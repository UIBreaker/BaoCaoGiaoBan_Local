const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { resolveEffectivePermissions } = require('./permissionCatalog');

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

function loadControllerWithPool(relPath, pool) {
  const resolved = require.resolve(relPath);
  const localRequire = createRequire(resolved);
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(resolved, 'utf8'), {
    module: mod,
    exports: mod.exports,
    require: name => (name === '../config/db' ? pool : localRequire(name)),
    console,
    process,
    Buffer
  });
  return mod.exports;
}

test('requirePermission middleware enforces page + action granularity and admin bypass', () => {
  const { requirePermission, adminOnly } = loadControllerWithPool('../middleware/auth', {});
  const viewer = {
    role: 'staff',
    departmentCode: 'personal',
    permissions: resolveEffectivePermissions(
      { role: 'staff', departmentCode: 'personal' },
      [
        { page_key: 'overtime', actions_json: '["view"]', department_scope: '["noi","san"]' },
        { page_key: 'admin_staff', actions_json: '["view"]', department_scope: null }
      ]
    )
  };
  const admin = { role: 'admin', departmentCode: 'admin', permissions: resolveEffectivePermissions({ role: 'admin' }, []) };

  // Allowed: overtime:view
  let nextCalled = false;
  let res = makeRes();
  requirePermission('overtime', 'view')({ user: viewer }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  // Blocked: overtime:export (only view granted)
  nextCalled = false;
  res = makeRes();
  requirePermission('overtime', 'export')({ user: viewer }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);

  // Blocked: admin_staff:edit (only view granted)
  nextCalled = false;
  res = makeRes();
  requirePermission('admin_staff', 'edit')({ user: viewer }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);

  // Blocked: adminOnly for non-admin
  nextCalled = false;
  res = makeRes();
  adminOnly({ user: viewer }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);

  // Allowed: admin bypasses all
  nextCalled = false;
  res = makeRes();
  requirePermission('admin_permissions', 'edit')({ user: admin }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('reportController enforces view/edit/delete permissions and lets admin_reports viewers inspect department reports', async () => {
  const fakeConnection = {
    query: async () => [[]],
    execute: async () => [[]],
    commit: async () => {},
    rollback: async () => {},
    release: () => {}
  };
  const pool = { getConnection: async () => fakeConnection };
  const reportController = loadControllerWithPool('../controllers/reportController', pool);

  // 1. User with admin_reports:view (no department_report) CAN view any department report, CANNOT edit/delete
  const observer = {
    role: 'staff',
    departmentCode: 'personal',
    permissions: resolveEffectivePermissions(
      { role: 'staff', departmentCode: 'personal' },
      [{ page_key: 'admin_reports', actions_json: '["view"]', department_scope: null }]
    )
  };
  let res = makeRes();
  await reportController.getReport({ params: { departmentCode: 'noi', date: '2026-12-20' }, user: observer }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);

  res = makeRes();
  await reportController.createOrUpdateReport({ body: { departmentCode: 'noi', reportDate: '2026-12-20' }, user: observer }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 403);

  res = makeRes();
  await reportController.deleteReport({ params: { departmentCode: 'noi', date: '2026-12-20' }, user: observer }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 403);

  // 2. Department user downgraded to view-only CANNOT submit or delete own department
  const readOnlyNoi = {
    role: 'department',
    departmentCode: 'noi',
    permissions: resolveEffectivePermissions(
      { role: 'department', departmentCode: 'noi' },
      [{ page_key: 'department_report', actions_json: '["view"]', department_scope: '["noi"]' }]
    )
  };
  res = makeRes();
  await reportController.getReport({ params: { departmentCode: 'noi', date: '2026-12-20' }, user: readOnlyNoi }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 200);

  res = makeRes();
  await reportController.getReport({ params: { departmentCode: 'san', date: '2026-12-20' }, user: readOnlyNoi }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 403);

  res = makeRes();
  await reportController.createOrUpdateReport({ body: { departmentCode: 'noi', reportDate: '2026-12-20' }, user: readOnlyNoi }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 403);

  res = makeRes();
  await reportController.deleteReport({ params: { departmentCode: 'noi', date: '2026-12-20' }, user: readOnlyNoi }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 403);
});

test('staffController.getStaffByDepartment honors ?department= for granted departments only', async () => {
  const queriedDepts = [];
  const pool = {
    query: async (_sql, params) => {
      queriedDepts.push(params[0]);
      return [[{ id: 1, full_name: 'BS Test', position: 'Bác sĩ', department: params[0] }]];
    }
  };
  const staffController = loadControllerWithPool('../controllers/staffController', pool);

  // Personal user granted department_report for 'noi' can fetch staff for 'noi', but NOT 'san'
  const delegatedUser = {
    role: 'staff',
    departmentCode: 'personal',
    permissions: resolveEffectivePermissions(
      { role: 'staff', departmentCode: 'personal' },
      [{ page_key: 'department_report', actions_json: '["view","edit"]', department_scope: '["noi"]' }]
    )
  };

  let res = makeRes();
  await staffController.getStaffByDepartment({ query: { department: 'noi' }, user: delegatedUser }, res, err => { if (err) throw err; });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.department, 'noi');

  res = makeRes();
  await staffController.getStaffByDepartment({ query: { department: 'san' }, user: delegatedUser }, res, err => { if (err) throw err; });
  assert.equal(res.body.department, 'personal');
});

test('permissionController.updateAccountPermissions persists revocations and rejects admin modification', async () => {
  const storedRows = [];
  const conn = {
    beginTransaction: async () => {},
    execute: async (sql, params) => {
      if (sql.startsWith('DELETE FROM user_permissions')) {
        storedRows.length = 0;
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('INSERT INTO user_permissions')) {
        storedRows.push({
          page_key: params[3],
          actions_json: params[4],
          department_scope: params[5]
        });
        return [{ affectedRows: 1 }];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    commit: async () => {},
    rollback: async () => {},
    release: () => {}
  };
  const accounts = {
    1: { id: 1, username: 'admin', role: 'admin', department_code: 'admin', status: 'active' },
    2: { id: 2, username: 'noi', role: 'department', department_code: 'noi', status: 'active' }
  };
  const pool = {
    query: async (_sql, params) => [[accounts[params[1]]]],
    execute: async (sql) => {
      if (sql.includes('FROM user_permissions')) return [storedRows];
      return [[]];
    },
    getConnection: async () => conn
  };
  const permController = loadControllerWithPool('../controllers/permissionController', pool);

  // Rejects modifying admin account
  let res = makeRes();
  await permController.updateAccountPermissions(
    { params: { source: 'core', id: '1' }, body: { permissions: {} }, user: { username: 'admin' } },
    res,
    err => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 400);

  // Revokes inherited department_report for 'noi' and grants overtime:view for ['noi','san']
  res = makeRes();
  await permController.updateAccountPermissions(
    {
      params: { source: 'core', id: '2' },
      body: {
        permissions: {
          overtime: { actions: ['view'], departments: ['noi', 'san'] }
        }
      },
      user: { username: 'admin' }
    },
    res,
    err => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.hasCustomOverrides, true);
  assert.equal(res.body.data.permissions.department_report, undefined);
  assert.deepEqual(res.body.data.permissions.overtime.actions, ['view']);
  assert.deepEqual(res.body.data.permissions.overtime.departments, ['noi', 'san']);
});

test('overtimeController.exportDepartmentDailyOvertime enforces department scope, date validation, and streams C08-HD xlsx', async () => {
  const { PassThrough } = require('node:stream');
  let periodRows = [
    {
      id: 42,
      department_code: 'noi',
      report_date: '2026-12-20',
      doctor_name: 'BS A',
      nurse_name: 'DD B',
      status: 'submitted',
      is_locked: 0,
      overtime_staff: JSON.stringify([
        { staffName: 'Nguyễn Văn A', startTime: '17:00', endTime: '21:00', hours: 4, workContent: 'Trực tăng cường khoa Nội' }
      ]),
      updated_at: '2026-12-20T08:00:00Z',
      department_name: 'Khoa Nội'
    }
  ];
  const pool = {
    execute: async (sql) => {
      if (sql.includes('FROM staff_members')) return [[]];
      return [periodRows];
    }
  };
  const overtimeController = loadControllerWithPool('../controllers/overtimeController', pool);

  const noiUser = {
    role: 'department',
    departmentCode: 'noi',
    permissions: resolveEffectivePermissions({ role: 'department', departmentCode: 'noi' }, [])
  };

  // Invalid date -> 400
  let res = makeRes();
  await overtimeController.exportDepartmentDailyOvertime(
    { params: { departmentCode: 'noi', date: '2026-02-31' }, user: noiUser },
    res,
    err => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 400);

  // Other department -> 403
  res = makeRes();
  await overtimeController.exportDepartmentDailyOvertime(
    { params: { departmentCode: 'san', date: '2026-12-20' }, user: noiUser },
    res,
    err => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 403);

  // Own department with overtime -> streams Excel workbook
  const stream = new PassThrough();
  const chunks = [];
  stream.on('data', c => chunks.push(c));
  const streamHeaders = {};
  stream.setHeader = (k, v) => { streamHeaders[k] = v; };
  stream.status = (code) => { stream.statusCode = code; return stream; };
  stream.json = (body) => { stream.body = body; return stream; };

  await overtimeController.exportDepartmentDailyOvertime(
    { params: { departmentCode: 'noi', date: '2026-12-20' }, user: noiUser },
    stream,
    err => { if (err) throw err; }
  );
  assert.match(streamHeaders['Content-Disposition'], /Giay_Bao_Lam_Them_Gio_C08HD_NOI_2026-12-20\.xlsx/);
  assert.ok(Buffer.concat(chunks).length > 500);

  // Empty overtime -> 404
  periodRows = [];
  res = makeRes();
  await overtimeController.exportDepartmentDailyOvertime(
    { params: { departmentCode: 'noi', date: '2026-12-20' }, user: noiUser },
    res,
    err => { if (err) throw err; }
  );
  assert.equal(res.statusCode, 404);
});
