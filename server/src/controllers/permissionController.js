const pool = require('../config/db');
const officialDepartments = require('../config/officialDepartments');
const {
  PERMISSION_CATALOG,
  CATALOG_BY_KEY,
  normalizeActions,
  normalizeDepartmentScope,
  defaultPermissionsForUser,
  resolveEffectivePermissions
} = require('../config/permissionCatalog');

async function loadUserPermissions(executor, user) {
  if (!user || String(user.role || '').toLowerCase() === 'admin') {
    return defaultPermissionsForUser(user);
  }
  const source = user.source === 'system' ? 'system' : 'core';
  const accountId = Number(user.userId ?? user.id);
  if (!Number.isSafeInteger(accountId) || accountId < 1) {
    return defaultPermissionsForUser(user);
  }
  try {
    const [rows] = await executor.execute(
      'SELECT page_key, actions_json, department_scope FROM user_permissions WHERE account_source = ? AND account_id = ?',
      [source, accountId]
    );
    return resolveEffectivePermissions(user, rows);
  } catch (err) {
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return defaultPermissionsForUser(user);
    }
    throw err;
  }
}

const getCatalog = async (req, res) => {
  res.set('Cache-Control', 'no-store').json({
    success: true,
    data: {
      pages: PERMISSION_CATALOG,
      departments: officialDepartments
    }
  });
};

const getMyPermissions = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema();
    const permissions = await loadUserPermissions(pool, req.user);
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        permissions,
        pages: PERMISSION_CATALOG,
        departments: officialDepartments
      }
    });
  } catch (error) {
    next(error);
  }
};

const getPermissionsMatrix = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema();
    const fields = 'id, username, full_name, role, department_code, department_name, status, created_at';
    const [[coreUsers], [systemUsers], [permRows]] = await Promise.all([
      pool.query(`SELECT ${fields}, 'core' AS source FROM users WHERE deleted_at IS NULL ORDER BY id ASC`),
      pool.query(`SELECT ${fields}, 'system' AS source FROM system_users WHERE deleted_at IS NULL ORDER BY id ASC`),
      pool.query('SELECT account_source, account_id, page_key, actions_json, department_scope, updated_by, updated_at FROM user_permissions')
    ]);

    const rowsByKey = new Map();
    for (const row of permRows) {
      const key = `${row.account_source}:${row.account_id}`;
      if (!rowsByKey.has(key)) rowsByKey.set(key, []);
      rowsByKey.get(key).push(row);
    }

    const accounts = [...coreUsers, ...systemUsers].map(acc => {
      const key = `${acc.source}:${acc.id}`;
      const explicitRows = rowsByKey.get(key) || [];
      const userObj = {
        id: acc.id,
        source: acc.source,
        username: acc.username,
        role: acc.role,
        departmentCode: acc.department_code
      };
      const defaultPermissions = defaultPermissionsForUser(userObj);
      const effectivePermissions = resolveEffectivePermissions(userObj, explicitRows);
      const lastUpdated = explicitRows.reduce((latest, r) => {
        if (!r.updated_at) return latest;
        return !latest || String(r.updated_at) > String(latest) ? r.updated_at : latest;
      }, null);

      return {
        id: acc.id,
        source: acc.source,
        username: acc.username,
        full_name: acc.full_name || acc.department_name || acc.username,
        role: acc.role,
        department_code: acc.department_code,
        department_name: acc.department_name,
        status: acc.status,
        hasCustomOverrides: explicitRows.length > 0,
        lastPermissionUpdate: lastUpdated,
        defaultPermissions,
        permissions: effectivePermissions
      };
    });

    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        pages: PERMISSION_CATALOG,
        departments: officialDepartments,
        accounts
      }
    });
  } catch (error) {
    next(error);
  }
};

const updateAccountPermissions = async (req, res, next) => {
  const source = req.params.source === 'system' ? 'system' : (req.params.source === 'core' ? 'core' : null);
  const accountId = Number(req.params.id);
  if (!source || !Number.isSafeInteger(accountId) || accountId < 1) {
    return res.status(400).json({ success: false, error: 'Thông tin tài khoản không hợp lệ.' });
  }

  const incoming = req.body?.permissions;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return res.status(400).json({ success: false, error: 'Dữ liệu phân quyền không hợp lệ.' });
  }

  let connection;
  try {
    if (pool.ensureSchema) await pool.ensureSchema();
    const table = source === 'system' ? 'system_users' : 'users';
    const [[account]] = await pool.query(
      'SELECT id, username, role, department_code, status FROM ?? WHERE id = ? AND deleted_at IS NULL',
      [table, accountId]
    );
    if (!account) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    }
    if (String(account.role).toLowerCase() === 'admin') {
      return res.status(400).json({
        success: false,
        error: 'Tài khoản Quản trị viên (Admin) luôn có toàn quyền hệ thống và không cần chỉnh sửa tại đây.'
      });
    }

    const defaults = defaultPermissionsForUser({
      role: account.role,
      departmentCode: account.department_code
    });

    const rowsToPersist = [];
    for (const page of PERMISSION_CATALOG) {
      const def = CATALOG_BY_KEY[page.key];
      const spec = incoming[page.key];
      const defaultSpec = defaults[page.key];

      if (!spec || typeof spec !== 'object') {
        if (defaultSpec) {
          // Explicitly revoke inherited default permission
          rowsToPersist.push({
            pageKey: page.key,
            actions: [],
            departmentScope: def.supportsDepartmentScope ? '[]' : null
          });
        }
        continue;
      }

      const actions = normalizeActions(page.key, spec.actions);
      const scope = normalizeDepartmentScope(spec.departments, def.supportsDepartmentScope);
      const effectiveEmpty = actions.length === 0 || (def.supportsDepartmentScope && Array.isArray(scope) && scope.length === 0);

      if (effectiveEmpty) {
        if (defaultSpec) {
          rowsToPersist.push({
            pageKey: page.key,
            actions: [],
            departmentScope: def.supportsDepartmentScope ? '[]' : null
          });
        }
        continue;
      }

      // Skip storing redundant row if identical to inherited default
      if (defaultSpec) {
        const sameActions = defaultSpec.actions.length === actions.length &&
          defaultSpec.actions.every(a => actions.includes(a));
        const sameScope = (defaultSpec.departments === 'all' && scope === 'all') ||
          (Array.isArray(defaultSpec.departments) && Array.isArray(scope) &&
            defaultSpec.departments.length === scope.length &&
            defaultSpec.departments.every(d => scope.includes(d)));
        if (sameActions && sameScope) continue;
      }

      rowsToPersist.push({
        pageKey: page.key,
        actions,
        departmentScope: def.supportsDepartmentScope
          ? (scope === 'all' ? 'all' : JSON.stringify(scope))
          : null
      });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    await connection.execute(
      'DELETE FROM user_permissions WHERE account_source = ? AND account_id = ?',
      [source, accountId]
    );
    for (const row of rowsToPersist) {
      await connection.execute(
        `INSERT INTO user_permissions
         (account_source, account_id, username, page_key, actions_json, department_scope, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          source,
          accountId,
          account.username,
          row.pageKey,
          JSON.stringify(row.actions),
          row.departmentScope,
          req.user.username
        ]
      );
    }
    await connection.commit();

    const updated = await loadUserPermissions(pool, {
      id: account.id,
      source,
      role: account.role,
      departmentCode: account.department_code
    });

    res.set('Cache-Control', 'no-store').json({
      success: true,
      message: `Đã lưu phân quyền cho tài khoản "${account.username}".`,
      data: {
        id: account.id,
        source,
        username: account.username,
        hasCustomOverrides: rowsToPersist.length > 0,
        permissions: updated
      }
    });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const resetAccountPermissions = async (req, res, next) => {
  const source = req.params.source === 'system' ? 'system' : (req.params.source === 'core' ? 'core' : null);
  const accountId = Number(req.params.id);
  if (!source || !Number.isSafeInteger(accountId) || accountId < 1) {
    return res.status(400).json({ success: false, error: 'Thông tin tài khoản không hợp lệ.' });
  }
  try {
    if (pool.ensureSchema) await pool.ensureSchema();
    const table = source === 'system' ? 'system_users' : 'users';
    const [[account]] = await pool.query(
      'SELECT id, username, role, department_code FROM ?? WHERE id = ? AND deleted_at IS NULL',
      [table, accountId]
    );
    if (!account) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản.' });
    }
    await pool.execute(
      'DELETE FROM user_permissions WHERE account_source = ? AND account_id = ?',
      [source, accountId]
    );
    const defaults = defaultPermissionsForUser({
      role: account.role,
      departmentCode: account.department_code
    });
    res.set('Cache-Control', 'no-store').json({
      success: true,
      message: `Đã đặt lại quyền mặc định cho tài khoản "${account.username}".`,
      data: {
        id: account.id,
        source,
        username: account.username,
        hasCustomOverrides: false,
        permissions: defaults
      }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  loadUserPermissions,
  getCatalog,
  getMyPermissions,
  getPermissionsMatrix,
  updateAccountPermissions,
  resetAccountPermissions
};
