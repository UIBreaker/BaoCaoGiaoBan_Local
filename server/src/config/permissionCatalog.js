const officialDepartments = require('./officialDepartments');

const OFFICIAL_DEPT_CODES = officialDepartments.map(d => d.code);
const OFFICIAL_DEPT_SET = new Set(OFFICIAL_DEPT_CODES);

/**
 * Single source of truth for every configurable page/module in the system.
 * Admin role always receives full access across all pages, actions, and departments.
 */
const PERMISSION_CATALOG = [
  {
    key: 'overtime',
    label: 'Nhân Sự Trực Thêm Giờ / Tăng Cường',
    group: 'Chuyên môn & Tổng hợp',
    route: '/overtime',
    description: 'Theo dõi danh sách nhân sự trực tăng cường hằng ngày/tháng và xuất Giấy báo làm thêm giờ (Mẫu C08-HD).',
    actions: [
      { key: 'view', label: 'Xem dữ liệu' },
      { key: 'edit', label: 'Điều tiết / Sớt giờ' },
      { key: 'export', label: 'Xuất Excel (C08-HD)' }
    ],
    supportsDepartmentScope: true
  },
  {
    key: 'department_report',
    label: 'Báo Cáo Giao Ban Khoa',
    group: 'Chuyên môn & Tổng hợp',
    route: '/report',
    description: 'Xem, nhập liệu, lưu nháp, nộp hoặc xóa báo cáo giao ban hằng ngày của khoa phòng.',
    actions: [
      { key: 'view', label: 'Xem báo cáo' },
      { key: 'edit', label: 'Nhập / Sửa / Nộp' },
      { key: 'delete', label: 'Xóa báo cáo' }
    ],
    supportsDepartmentScope: true
  },
  {
    key: 'admin_reports',
    label: 'Tổng Hợp Báo Cáo & Lịch Sử Nộp',
    group: 'Quản trị Giao ban',
    route: '/admin?tab=reports',
    description: 'Xem trạng thái nộp báo cáo 12 khoa, lịch sử nộp, lịch giao ban và xuất tổng hợp Excel.',
    actions: [
      { key: 'view', label: 'Xem tổng hợp' },
      { key: 'edit', label: 'Khóa sổ / Chuyển ngày' },
      { key: 'export', label: 'Xuất Excel tổng hợp' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_presentation',
    label: 'Trình Chiếu Giao Ban',
    group: 'Quản trị Giao ban',
    route: '/presentation',
    description: 'Mở chế độ trình chiếu giao ban toàn viện theo ngày.',
    actions: [
      { key: 'view', label: 'Xem trình chiếu' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_analytics',
    label: 'Số Liệu Thống Kê & Biểu Đồ',
    group: 'Quản trị Giao ban',
    route: '/admin?tab=analytics',
    description: 'Xem biểu đồ phân tích lượt khám, nhập viện, chuyển viện, tử vong toàn viện.',
    actions: [
      { key: 'view', label: 'Xem thống kê' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_archive',
    label: 'Kho Lưu Trữ Dữ Liệu',
    group: 'Quản trị Giao ban',
    route: '/admin?tab=data_archive',
    description: 'Tra cứu cây lưu trữ báo cáo theo năm/tháng/ngày và quản lý thùng rác lưu trữ.',
    actions: [
      { key: 'view', label: 'Xem kho lưu trữ' },
      { key: 'edit', label: 'Nhập / Xóa lưu trữ' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_staff',
    label: 'Quản Lý Nhân Sự',
    group: 'Hệ thống & Nhân sự',
    route: '/admin?tab=staff',
    description: 'Xem hoặc thêm/sửa/xóa danh sách nhân sự (Bác sĩ, Điều dưỡng, CCHN) của các khoa.',
    actions: [
      { key: 'view', label: 'Xem nhân sự' },
      { key: 'edit', label: 'Thêm / Sửa / Xóa' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_accounts',
    label: 'Quản Lý Tài Khoản',
    group: 'Hệ thống & Nhân sự',
    route: '/admin?tab=accounts',
    description: 'Xem danh sách tài khoản, duyệt đăng ký, khóa/mở khóa và cấp lại mật khẩu.',
    actions: [
      { key: 'view', label: 'Xem tài khoản' },
      { key: 'edit', label: 'Duyệt / Khóa / Cấp MK' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_permissions',
    label: 'Phân Quyền Chi Tiết',
    group: 'Hệ thống & Nhân sự',
    route: '/admin?tab=permissions',
    description: 'Cấu hình quyền truy cập trang, thao tác và phạm vi khoa cho từng tài khoản.',
    actions: [
      { key: 'view', label: 'Xem ma trận quyền' },
      { key: 'edit', label: 'Thay đổi phân quyền' }
    ],
    supportsDepartmentScope: false
  },
  {
    key: 'admin_database',
    label: 'Quản Trị CSDL & Nhật Ký',
    group: 'Hệ thống & Nhân sự',
    route: '/admin?tab=database',
    description: 'Xem thống kê cơ sở dữ liệu, dung lượng báo cáo và nhật ký kiểm toán.',
    actions: [
      { key: 'view', label: 'Xem CSDL & Logs' }
    ],
    supportsDepartmentScope: false
  }
];

const CATALOG_BY_KEY = Object.fromEntries(PERMISSION_CATALOG.map(p => [p.key, p]));

function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeDepartmentScope(rawScope, supportsDepartmentScope) {
  if (!supportsDepartmentScope) return 'all';
  if (rawScope === 'all' || rawScope === null || rawScope === undefined || rawScope === '') return 'all';
  const parsed = Array.isArray(rawScope) ? rawScope : parseJsonSafe(rawScope, null);
  if (Array.isArray(parsed)) {
    const valid = [...new Set(parsed.map(v => String(v || '').trim().toLowerCase()).filter(c => OFFICIAL_DEPT_SET.has(c)))];
    return valid.length === OFFICIAL_DEPT_CODES.length ? 'all' : valid;
  }
  const single = String(rawScope).trim().toLowerCase();
  if (OFFICIAL_DEPT_SET.has(single)) return [single];
  return [];
}

function normalizeActions(pageKey, rawActions) {
  const def = CATALOG_BY_KEY[pageKey];
  if (!def) return [];
  const allowed = new Set(def.actions.map(a => a.key));
  const list = Array.isArray(rawActions) ? rawActions : parseJsonSafe(rawActions, []);
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(a => String(a || '').trim().toLowerCase()).filter(a => allowed.has(a)))];
}

function defaultPermissionsForUser(user) {
  const role = String(user?.role || '').toLowerCase();
  const deptCode = String(user?.departmentCode || user?.department_code || '').trim().toLowerCase();

  if (role === 'admin') {
    const full = {};
    for (const item of PERMISSION_CATALOG) {
      full[item.key] = {
        actions: item.actions.map(a => a.key),
        departments: 'all',
        inherited: true
      };
    }
    return full;
  }

  const defaults = {};
  if (deptCode && deptCode !== 'personal' && OFFICIAL_DEPT_SET.has(deptCode)) {
    defaults.department_report = {
      actions: ['view', 'edit', 'delete'],
      departments: [deptCode],
      inherited: true
    };
  }
  return defaults;
}

function resolveEffectivePermissions(user, explicitRows = []) {
  const role = String(user?.role || '').toLowerCase();
  if (role === 'admin') {
    return defaultPermissionsForUser(user);
  }

  const effective = defaultPermissionsForUser(user);
  for (const row of explicitRows) {
    const def = CATALOG_BY_KEY[row.page_key];
    if (!def) continue;
    const actions = normalizeActions(row.page_key, row.actions_json);
    const departments = normalizeDepartmentScope(row.department_scope, def.supportsDepartmentScope);
    if (actions.length === 0 || (def.supportsDepartmentScope && Array.isArray(departments) && departments.length === 0)) {
      // Explicit empty override revokes even inherited defaults for this page.
      delete effective[row.page_key];
    } else {
      effective[row.page_key] = {
        actions,
        departments,
        inherited: false
      };
    }
  }
  return effective;
}

function hasPagePermission(user, pageKey, action = 'view', departmentCode = null) {
  if (!user) return false;
  if (String(user.role || '').toLowerCase() === 'admin') return true;
  const grant = user.permissions?.[pageKey];
  if (!grant || !Array.isArray(grant.actions)) return false;
  if (action && !grant.actions.includes(action)) return false;
  if (departmentCode) {
    const code = String(departmentCode).trim().toLowerCase();
    if (grant.departments === 'all') return true;
    return Array.isArray(grant.departments) && grant.departments.includes(code);
  }
  return true;
}

function getAllowedDepartments(user, pageKey, action = 'view') {
  if (!user) return [];
  if (String(user.role || '').toLowerCase() === 'admin') return [...OFFICIAL_DEPT_CODES];
  const grant = user.permissions?.[pageKey];
  if (!grant || !Array.isArray(grant.actions) || (action && !grant.actions.includes(action))) return [];
  if (grant.departments === 'all') return [...OFFICIAL_DEPT_CODES];
  return Array.isArray(grant.departments) ? grant.departments.filter(c => OFFICIAL_DEPT_SET.has(c)) : [];
}

function getEffectiveDepartmentNames() {
  return Object.fromEntries(officialDepartments.map(d => [d.code, d.name]));
}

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

module.exports = {
  PERMISSION_CATALOG,
  CATALOG_BY_KEY,
  OFFICIAL_DEPT_CODES,
  OFFICIAL_DEPT_SET,
  normalizeActions,
  normalizeDepartmentScope,
  defaultPermissionsForUser,
  resolveEffectivePermissions,
  hasPagePermission,
  getAllowedDepartments,
  getEffectiveDepartmentNames,
  loadUserPermissions
};
