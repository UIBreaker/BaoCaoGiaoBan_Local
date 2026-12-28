const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { hasPagePermission, defaultPermissionsForUser, resolveEffectivePermissions } = require('../config/permissionCatalog');

const JWT_SECRET = process.env.JWT_SECRET;

async function fetchEffectivePermissions(user) {
  if (String(user.role || '').toLowerCase() === 'admin') {
    return defaultPermissionsForUser(user);
  }
  try {
    const [rows] = await pool.execute(
      'SELECT page_key, actions_json, department_scope FROM user_permissions WHERE account_source = ? AND account_id = ?',
      [user.source, user.userId]
    );
    return resolveEffectivePermissions(user, rows);
  } catch (err) {
    if (err?.code === 'ER_NO_SUCH_TABLE') {
      return defaultPermissionsForUser(user);
    }
    throw err;
  }
}

const auth = async (req, res, next) => {
  let decoded;
  try {
    const token = req.header('Authorization')?.replace(/^Bearer /, '');
    if (token) decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    // Invalid and expired tokens use the same response.
  }
  const invalidSession = () => res.status(401).json({
    success: false, error: 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.'
  });
  if (!Number.isSafeInteger(decoded?.userId) || typeof decoded.username !== 'string' ||
      !['core', 'system'].includes(decoded.source)) return invalidSession();

  try {
    const { source } = decoded;
    const table = source === 'system' ? 'system_users' : 'users';
    const [[user]] = await pool.query(
      "SELECT role, department_code, auth_version FROM ?? WHERE id = ? AND username = ? AND status = 'active' AND deleted_at IS NULL",
      [table, decoded.userId, decoded.username]
    );
    if (!user || user.auth_version !== (decoded.authVersion ?? 0)) return invalidSession();
    const baseUser = { ...decoded, source, role: user.role, departmentCode: user.department_code, authVersion: user.auth_version };
    baseUser.permissions = await fetchEffectivePermissions(baseUser);
    req.user = baseUser;
    next();
  } catch (error) {
    next(error);
  }
};

const adminOnly = (req, res, next) => {
  if (req.user?.role === 'admin') return next();
  res.status(403).json({ success: false, error: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này.' });
};

const requirePermission = (pageKey, action = 'view') => (req, res, next) => {
  if (hasPagePermission(req.user, pageKey, action)) return next();
  res.status(403).json({
    success: false,
    error: 'Tài khoản của bạn chưa được cấp quyền thực hiện chức năng này.'
  });
};

module.exports = { auth, adminOnly, requireAdmin: adminOnly, requirePermission };
