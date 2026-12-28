const test = require('node:test');
const assert = require('node:assert/strict');
const {
  defaultPermissionsForUser,
  resolveEffectivePermissions,
  hasPagePermission,
  getAllowedDepartments
} = require('./permissionCatalog');

test('admin receives full access to every page, action, and all 12 departments', () => {
  const admin = { role: 'admin', departmentCode: 'admin' };
  admin.permissions = resolveEffectivePermissions(admin, []);
  assert.equal(hasPagePermission(admin, 'overtime', 'export', 'noi'), true);
  assert.equal(hasPagePermission(admin, 'admin_permissions', 'edit'), true);
  assert.equal(getAllowedDepartments(admin, 'overtime', 'export').length, 12);
});

test('department user inherits report permissions for own department only', () => {
  const user = { role: 'department', departmentCode: 'noi' };
  user.permissions = resolveEffectivePermissions(user, []);
  assert.equal(hasPagePermission(user, 'department_report', 'edit', 'noi'), true);
  assert.equal(hasPagePermission(user, 'department_report', 'view', 'san'), false);
  assert.equal(hasPagePermission(user, 'overtime', 'view', 'noi'), false);
  assert.deepEqual(getAllowedDepartments(user, 'department_report', 'view'), ['noi']);
});

test('personal account (mai90) granted overtime view+export can access all 12 departments for overtime only', () => {
  const mai90 = { role: 'staff', departmentCode: 'personal', username: 'mai90' };
  mai90.permissions = resolveEffectivePermissions(mai90, [
    { page_key: 'overtime', actions_json: '["view","export"]', department_scope: 'all' }
  ]);
  assert.equal(hasPagePermission(mai90, 'overtime', 'view', 'noi'), true);
  assert.equal(hasPagePermission(mai90, 'overtime', 'export', 'san'), true);
  assert.equal(getAllowedDepartments(mai90, 'overtime', 'export').length, 12);
  assert.equal(hasPagePermission(mai90, 'department_report', 'view', 'noi'), false);
  assert.equal(hasPagePermission(mai90, 'admin_accounts', 'view'), false);
});

test('scoped overtime grant restricts allowed departments and explicit empty row revokes inherited default', () => {
  const staff = { role: 'staff', departmentCode: 'xn' };
  staff.permissions = resolveEffectivePermissions(staff, [
    { page_key: 'overtime', actions_json: '["view"]', department_scope: '["xn","noi"]' },
    { page_key: 'department_report', actions_json: '[]', department_scope: '[]' }
  ]);
  assert.deepEqual(getAllowedDepartments(staff, 'overtime', 'view'), ['xn', 'noi']);
  assert.equal(hasPagePermission(staff, 'overtime', 'export', 'xn'), false);
  assert.equal(hasPagePermission(staff, 'department_report', 'view', 'xn'), false);
});
