import { yesterdayInVietnam } from './vietnamDate.js';
import { DEPARTMENT_ORDER } from '../constants/medicalDictionary.js';

const ADMIN_TAB_PERMISSION_MAP = {
  reports: 'admin_reports',
  history: 'admin_reports',
  data_archive: 'admin_archive',
  archive_trash: 'admin_archive',
  analytics: 'admin_analytics',
  overtime: 'overtime',
  permissions: 'admin_permissions',
  staff: 'admin_staff',
  database: 'admin_database',
  accounts: 'admin_accounts'
};

export function hasPermission(user, pageKey, action = 'view', departmentCode = null) {
  if (!user) return false;
  if (String(user.role || '').toLowerCase() === 'admin') return true;
  const grant = user.permissions?.[pageKey];
  if (!grant || !Array.isArray(grant.actions) || grant.actions.length === 0) return false;
  if (action && !grant.actions.includes(action)) return false;
  if (departmentCode) {
    const code = String(departmentCode).trim().toLowerCase();
    if (grant.departments === 'all') return true;
    return Array.isArray(grant.departments) && grant.departments.includes(code);
  }
  return true;
}

export function getAllowedDepartments(user, pageKey, action = 'view') {
  if (!user) return [];
  if (String(user.role || '').toLowerCase() === 'admin') return [...DEPARTMENT_ORDER];
  const grant = user.permissions?.[pageKey];
  if (!grant || !Array.isArray(grant.actions) || grant.actions.length === 0) return [];
  if (action && !grant.actions.includes(action)) return [];
  if (grant.departments === 'all') return [...DEPARTMENT_ORDER];
  return Array.isArray(grant.departments)
    ? grant.departments.filter(code => DEPARTMENT_ORDER.includes(code))
    : [];
}

export function getAllowedAdminTabs(user) {
  if (!user) return [];
  if (String(user.role || '').toLowerCase() === 'admin') {
    return Object.keys(ADMIN_TAB_PERMISSION_MAP);
  }
  return Object.entries(ADMIN_TAB_PERMISSION_MAP)
    .filter(([, permKey]) => hasPermission(user, permKey, 'view'))
    .map(([tabKey]) => tabKey);
}

export function hasAnyAdminPanelAccess(user) {
  if (!user) return false;
  if (String(user.role || '').toLowerCase() === 'admin') return true;
  const adminOnlyPermKeys = [
    'admin_reports',
    'admin_archive',
    'admin_analytics',
    'admin_permissions',
    'admin_staff',
    'admin_database',
    'admin_accounts'
  ];
  return adminOnlyPermKeys.some(key => hasPermission(user, key, 'view'));
}

export function getDefaultLandingRoute(user) {
  if (!user) return '/';
  if (String(user.role || '').toLowerCase() === 'admin') return '/admin';
  if (hasPermission(user, 'department_report', 'view')) return '/report';
  if (hasPermission(user, 'overtime', 'view')) return '/overtime';
  if (hasAnyAdminPanelAccess(user)) return '/admin';
  if (hasPermission(user, 'admin_presentation', 'view')) return `/presentation/${yesterdayInVietnam()}`;
  return '/report';
}
