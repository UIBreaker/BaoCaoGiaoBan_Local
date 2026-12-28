const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function loadPermissionsModule() {
  const fileUrl = pathToFileURL(path.resolve(__dirname, './permissions.js')).href;
  return import(fileUrl);
}

test('client permissions helpers enforce actions, department scopes, admin tabs, and valid landing routes', async () => {
  const {
    hasPermission,
    getAllowedDepartments,
    getAllowedAdminTabs,
    hasAnyAdminPanelAccess,
    getDefaultLandingRoute
  } = await loadPermissionsModule();

  // Admin
  const admin = { role: 'admin', departmentCode: 'admin', permissions: {} };
  assert.equal(hasPermission(admin, 'admin_permissions', 'edit'), true);
  assert.equal(getAllowedDepartments(admin, 'department_report', 'view').length, 12);
  assert.equal(getAllowedAdminTabs(admin).length, 10);
  assert.equal(getDefaultLandingRoute(admin), '/admin');

  // Presentation-only user lands on valid /presentation/YYYY-MM-DD route (not broken /presentation)
  const presenter = {
    role: 'staff',
    departmentCode: 'personal',
    permissions: { admin_presentation: { actions: ['view'], departments: 'all' } }
  };
  assert.equal(hasAnyAdminPanelAccess(presenter), false);
  assert.match(getDefaultLandingRoute(presenter), /^\/presentation\/\d{4}-\d{2}-\d{2}$/);

  // Scoped department user
  const scopedUser = {
    role: 'staff',
    departmentCode: 'personal',
    permissions: {
      department_report: { actions: ['view'], departments: ['noi', 'san'] },
      overtime: { actions: ['view', 'export'], departments: 'all' },
      admin_analytics: { actions: ['view'], departments: 'all' }
    }
  };
  assert.equal(hasPermission(scopedUser, 'department_report', 'view', 'noi'), true);
  assert.equal(hasPermission(scopedUser, 'department_report', 'view', 'nhi'), false);
  assert.equal(hasPermission(scopedUser, 'department_report', 'edit', 'noi'), false);
  assert.deepEqual(getAllowedDepartments(scopedUser, 'department_report', 'view'), ['noi', 'san']);
  assert.equal(hasAnyAdminPanelAccess(scopedUser), true);
  assert.deepEqual(getAllowedAdminTabs(scopedUser), ['analytics', 'overtime']);
  assert.equal(getDefaultLandingRoute(scopedUser), '/report');
});
