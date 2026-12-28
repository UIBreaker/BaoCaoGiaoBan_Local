const pool = require('../config/db');
const officialDepartments = require('../config/officialDepartments');
const { getAllowedDepartments, hasPagePermission } = require('../config/permissionCatalog');
const {
  MAX_MONTHLY_OVERTIME_HOURS,
  EPSILON,
  parseJsonArraySafe,
  roundHours,
  toISODateString
} = require('../utils/overtimeUtils');
const {
  applyOvertimeReallocations,
  validateReallocationTransfer
} = require('../utils/overtimeReallocation');
const { todayInVietnam } = require('../utils/vietnamDate');
const {
  generateOvertimeC08Workbook,
  expandOvertimeEntry,
  enrichOvertimeEntry,
  parseEmbeddedTimeRange,
  parseLeadingDuration,
  resolveCanonicalPersonKey
} = require('../services/overtimeExcelService');

const DEPT_NAME_BY_CODE = Object.fromEntries(officialDepartments.map(d => [d.code, d.name]));

function canAccessDepartmentLedger(user, deptCode, requireEdit = false) {
  if (!user || !DEPT_NAME_BY_CODE[deptCode]) return false;
  if (user.role === 'admin') return true;
  if (requireEdit) {
    if (hasPagePermission(user, 'overtime', 'edit', deptCode)) return true;
    if (user.permissions) return hasPagePermission(user, 'department_report', 'edit', deptCode);
    return String(user.departmentCode || '').trim().toLowerCase() === deptCode;
  }
  if (hasPagePermission(user, 'overtime', 'view', deptCode) || hasPagePermission(user, 'overtime', 'edit', deptCode)) {
    return true;
  }
  if (user.permissions) {
    return hasPagePermission(user, 'department_report', 'view', deptCode)
      || hasPagePermission(user, 'department_report', 'edit', deptCode);
  }
  return String(user.departmentCode || '').trim().toLowerCase() === deptCode;
}

function getMonthRange(monthStr) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthStr || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    month: `${m[1]}-${m[2]}`,
    startDate: `${m[1]}-${m[2]}-01`,
    endDate: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`
  };
}

function resolveDateRange(query = {}) {
  const mode = ['daily', 'monthly', 'range'].includes(query.mode) ? query.mode : 'daily';
  const today = todayInVietnam();

  if (mode === 'monthly') {
    const monthStr = /^\d{4}-\d{2}$/.test(String(query.month || '').trim())
      ? String(query.month).trim()
      : today.slice(0, 7);
    const mr = getMonthRange(monthStr);
    if (!mr) return { error: 'Tháng tra cứu không hợp lệ (YYYY-MM).' };
    return {
      mode,
      month: mr.month,
      startDate: mr.startDate,
      endDate: mr.endDate,
      monthBoundsStart: mr.startDate,
      monthBoundsEnd: mr.endDate
    };
  }

  if (mode === 'range') {
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(query.startDate || '').trim())
      ? String(query.startDate).trim()
      : today;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(query.endDate || '').trim())
      ? String(query.endDate).trim()
      : startDate;
    if (startDate > endDate) return { error: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' };
    const startMr = getMonthRange(startDate.slice(0, 7));
    const endMr = getMonthRange(endDate.slice(0, 7));
    return {
      mode,
      month: endMr.month,
      startDate,
      endDate,
      monthBoundsStart: startMr.startDate,
      monthBoundsEnd: endMr.endDate
    };
  }

  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(query.date || '').trim())
    ? String(query.date).trim()
    : today;
  const mr = getMonthRange(date.slice(0, 7));
  return {
    mode: 'daily',
    date,
    month: mr.month,
    startDate: date,
    endDate: date,
    monthBoundsStart: mr.startDate,
    monthBoundsEnd: mr.endDate
  };
}

function expandReportRows(reports = [], staffDirectory = []) {
  const list = [];
  for (const rep of reports) {
    const deptCode = rep.department_code;
    const deptName = DEPT_NAME_BY_CODE[deptCode] || rep.department_name || deptCode;
    const rDate = toISODateString(rep.report_date);
    const items = parseJsonArraySafe(rep.overtime_staff);
    items.forEach((rawItem, idx) => {
      const expanded = expandOvertimeEntry(rawItem, {
        reportDate: rDate,
        defaultDepartmentCode: deptCode,
        defaultDepartmentName: deptName,
        staffDirectory
      });
      expanded.forEach((enriched, subIdx) => {
        if (!enriched || !enriched.staffName) return;
        const personKey = resolveCanonicalPersonKey(enriched, staffDirectory) || `name:${enriched.staffName.toLowerCase()}`;
        list.push({
          id: `${rep.id}-${idx}-${subIdx}`,
          reportId: rep.id,
          sourceEntryIndex: idx,
          sourceSubIndex: subIdx,
          reportDate: rDate,
          reportStatus: rep.status || 'submitted',
          isLocked: Number(rep.is_locked) === 1,
          updatedAt: rep.updated_at || null,
          doctorName: rep.doctor_name || '',
          nurseName: rep.nurse_name || '',
          departmentCode: deptCode,
          departmentName: deptName,
          staffId: enriched.staffId ?? null,
          staffName: enriched.staffName,
          certificate: enriched.certificate || '',
          personKey,
          startTime: enriched.startTime || '',
          endTime: enriched.endTime || '',
          hours: enriched.hours,
          rawTime: enriched.rawTime || '',
          workContent: enriched.workContent || '',
          isLegacyText: Boolean(enriched.isLegacyText)
        });
      });
    });
  }
  return list;
}

async function fetchReallocationsAndLock(executor, startDate, endDate, monthKey) {
  let reallocRows = [];
  let monthLock = { monthKey, isLocked: false, lockedBy: null, lockedAt: null, note: null };

  try {
    const [rows] = await executor.execute(
      `SELECT * FROM overtime_reallocations
       WHERE (month_key = ? OR (report_date >= ? AND report_date <= ?))
       ORDER BY created_at DESC, id DESC`,
      [monthKey, startDate, endDate]
    );
    reallocRows = rows || [];
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  try {
    const [lockRows] = await executor.execute(
      `SELECT month_key, is_locked, locked_by, locked_at, unlocked_by, unlocked_at, note
       FROM overtime_month_locks WHERE month_key = ?`,
      [monthKey]
    );
    if (lockRows && lockRows[0]) {
      monthLock = {
        monthKey: lockRows[0].month_key,
        isLocked: Number(lockRows[0].is_locked) === 1,
        lockedBy: lockRows[0].locked_by || null,
        lockedAt: lockRows[0].locked_at || null,
        unlockedBy: lockRows[0].unlocked_by || null,
        unlockedAt: lockRows[0].unlocked_at || null,
        note: lockRows[0].note || null
      };
    }
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  return { reallocRows, monthLock };
}

function formatReallocationRow(r) {
  return {
    id: r.id,
    reportId: r.report_id,
    departmentCode: r.department_code,
    departmentName: DEPT_NAME_BY_CODE[r.department_code] || r.department_code,
    reportDate: toISODateString(r.report_date),
    monthKey: r.month_key,
    sourceEntryIndex: r.source_entry_index,
    sourceSubIndex: r.source_sub_index,
    fromPersonKey: r.from_person_key,
    fromStaffName: r.from_staff_name,
    fromCertificate: r.from_certificate || '',
    toStaffId: r.to_staff_id,
    toPersonKey: r.to_person_key,
    toStaffName: r.to_staff_name,
    toCertificate: r.to_certificate || '',
    originalStartTime: r.original_start_time,
    originalEndTime: r.original_end_time,
    transferredStartTime: r.transferred_start_time,
    transferredEndTime: r.transferred_end_time,
    transferredHours: roundHours(Number(r.transferred_hours) || 0),
    workContent: r.work_content || '',
    reason: r.reason || '',
    createdByUsername: r.created_by_username,
    createdByName: r.created_by_name || r.created_by_username,
    status: r.status,
    revertedAt: r.reverted_at || null,
    revertedBy: r.reverted_by || null,
    createdAt: r.created_at || null
  };
}

async function queryOvertimeDataset(range, allowedDepts, requestedDept = 'all', search = '', executor = pool) {
  if (allowedDepts.length === 0) {
    return {
      records: [],
      byDepartment: [],
      byPerson: [],
      overQuotaPeople: [],
      reallocations: [],
      monthLock: { monthKey: range.month, isLocked: false, lockedBy: null, lockedAt: null },
      summary: {
        totalEntries: 0,
        totalStaff: 0,
        totalHours: 0,
        reportedDepartments: 0,
        departmentsWithOvertime: 0,
        overQuotaCount: 0,
        monthlyLimit: MAX_MONTHLY_OVERTIME_HOURS
      }
    };
  }

  const targetDepts = requestedDept && requestedDept !== 'all'
    ? allowedDepts.filter(d => d === requestedDept)
    : allowedDepts;

  if (targetDepts.length === 0) {
    return { forbidden: true };
  }

  const placeholders = targetDepts.map(() => '?').join(',');
  const [staffDirectory] = await executor.execute(
    `SELECT s.id, s.full_name, s.department, s.certificate, s.position,
            COALESCE(u.department_name, s.department) AS department_name
     FROM staff_members s
     LEFT JOIN users u ON s.department = u.department_code`
  );

  const [periodReports] = await executor.execute(
    `SELECT r.id, r.department_code, r.report_date, r.doctor_name, r.nurse_name,
            r.status, r.is_locked, r.overtime_staff, r.updated_at,
            COALESCE(u.department_name, r.department_code) AS department_name
     FROM reports r
     LEFT JOIN users u ON r.department_code = u.department_code AND u.role = 'department' AND u.deleted_at IS NULL
     WHERE r.report_date >= ? AND r.report_date <= ?
       AND r.department_code IN (${placeholders})
     ORDER BY r.report_date ASC, r.department_code ASC`,
    [range.startDate, range.endDate, ...targetDepts]
  );

  const [monthReports] = await executor.execute(
    `SELECT r.id, r.department_code, r.report_date, r.overtime_staff,
            COALESCE(u.department_name, r.department_code) AS department_name
     FROM reports r
     LEFT JOIN users u ON r.department_code = u.department_code AND u.role = 'department' AND u.deleted_at IS NULL
     WHERE r.report_date >= ? AND r.report_date <= ? AND r.overtime_staff IS NOT NULL`,
    [range.monthBoundsStart, range.monthBoundsEnd]
  );

  const { reallocRows, monthLock } = await fetchReallocationsAndLock(
    executor,
    range.monthBoundsStart,
    range.monthBoundsEnd,
    range.month
  );
  const activeReallocs = reallocRows.filter(r => r.status === 'active');

  // 1. Hospital-wide monthly totals AFTER reallocations (accurate 20h quota per human per month across all 12 depts)
  const monthBase = expandReportRows(monthReports, staffDirectory);
  const monthEffective = applyOvertimeReallocations(monthBase, activeReallocs);
  const monthlyHoursByMonthAndPerson = {};
  const monthlyHoursByPerson = {};
  for (const entry of monthEffective) {
    if (!entry.personKey) continue;
    const entryMonth = String(entry.reportDate || '').slice(0, 7);
    const mpKey = `${entryMonth}::${entry.personKey}`;
    monthlyHoursByMonthAndPerson[mpKey] = roundHours(
      (monthlyHoursByMonthAndPerson[mpKey] || 0) + (Number(entry.hours) || 0)
    );
    if (entryMonth === range.month) {
      monthlyHoursByPerson[entry.personKey] = roundHours(
        (monthlyHoursByPerson[entry.personKey] || 0) + (Number(entry.hours) || 0)
      );
    }
  }

  // 2. Period entries AFTER reallocations
  const periodBase = expandReportRows(periodReports, staffDirectory);
  const periodEffective = applyOvertimeReallocations(periodBase, activeReallocs);

  const deptStatsMap = new Map();
  for (const code of targetDepts) {
    deptStatsMap.set(code, {
      departmentCode: code,
      departmentName: DEPT_NAME_BY_CODE[code] || code,
      reportedDays: new Set(),
      totalEntries: 0,
      staffKeys: new Set(),
      totalHours: 0,
      entries: []
    });
  }
  for (const rep of periodReports) {
    const bucket = deptStatsMap.get(rep.department_code);
    if (bucket) bucket.reportedDays.add(toISODateString(rep.report_date));
  }

  const normalizedSearch = String(search || '').trim().toLowerCase();
  const records = [];

  for (const entry of periodEffective) {
    const entryMonth = String(entry.reportDate || '').slice(0, 7);
    const record = {
      ...entry,
      monthlyTotalHours: monthlyHoursByMonthAndPerson[`${entryMonth}::${entry.personKey}`] ?? roundHours(Number(entry.hours) || 0)
    };

    if (normalizedSearch) {
      const hay = `${record.staffName} ${record.certificate} ${record.workContent} ${record.departmentName} ${record.rawTime} ${record.reallocatedFromName || ''}`.toLowerCase();
      if (!hay.includes(normalizedSearch)) continue;
    }

    records.push(record);
    const bucket = deptStatsMap.get(record.departmentCode);
    if (bucket) {
      bucket.totalEntries += 1;
      bucket.staffKeys.add(record.personKey);
      bucket.totalHours = roundHours(bucket.totalHours + (Number(record.hours) || 0));
      bucket.entries.push(record);
    }
  }

  const personMap = new Map();
  for (const rec of records) {
    const key = `${rec.departmentCode}::${rec.personKey}`;
    if (!personMap.has(key)) {
      personMap.set(key, {
        personKey: rec.personKey,
        staffName: rec.staffName,
        certificate: rec.certificate,
        departmentCode: rec.departmentCode,
        departmentName: rec.departmentName,
        totalHours: 0,
        monthlyTotalHours: rec.monthlyTotalHours,
        entries: []
      });
    }
    const group = personMap.get(key);
    group.totalHours = roundHours(group.totalHours + (Number(rec.hours) || 0));
    group.entries.push(rec);
  }

  const deptOrderIndex = Object.fromEntries(officialDepartments.map((d, i) => [d.code, i]));
  const byPerson = [...personMap.values()].sort((a, b) =>
    (deptOrderIndex[a.departmentCode] ?? 99) - (deptOrderIndex[b.departmentCode] ?? 99)
  );

  const byDepartment = [...deptStatsMap.values()].map(d => ({
    departmentCode: d.departmentCode,
    departmentName: d.departmentName,
    reportedDaysCount: d.reportedDays.size,
    totalEntries: d.totalEntries,
    uniqueStaffCount: d.staffKeys.size,
    totalHours: d.totalHours,
    entries: d.entries
  }));

  const uniquePeople = new Set(records.map(r => r.personKey));
  const overQuotaMap = new Map();
  for (const r of records) {
    const rMonth = String(r.reportDate || '').slice(0, 7);
    const oqKey = `${rMonth}::${r.personKey}`;
    if (r.monthlyTotalHours > MAX_MONTHLY_OVERTIME_HOURS + EPSILON && !overQuotaMap.has(oqKey)) {
      overQuotaMap.set(oqKey, {
        personKey: r.personKey,
        monthKey: rMonth,
        staffName: r.staffName,
        certificate: r.certificate || '',
        departmentCode: r.departmentCode,
        departmentName: r.departmentName,
        monthlyTotalHours: r.monthlyTotalHours,
        limit: MAX_MONTHLY_OVERTIME_HOURS,
        overBy: roundHours(r.monthlyTotalHours - MAX_MONTHLY_OVERTIME_HOURS)
      });
    }
  }
  const overQuotaPeople = [...overQuotaMap.values()];

  const targetDeptSet = new Set(targetDepts);
  const scopedReallocations = reallocRows
    .filter(r => targetDeptSet.has(r.department_code))
    .map(formatReallocationRow);

  return {
    records,
    byDepartment,
    byPerson,
    overQuotaPeople,
    reallocations: scopedReallocations,
    monthLock,
    staffDirectory,
    monthEffective,
    monthlyHoursByPerson,
    summary: {
      totalEntries: records.length,
      totalStaff: uniquePeople.size,
      totalHours: roundHours(records.reduce((sum, r) => sum + (Number(r.hours) || 0), 0)),
      reportedDepartments: byDepartment.filter(d => d.reportedDaysCount > 0).length,
      departmentsWithOvertime: byDepartment.filter(d => d.totalEntries > 0).length,
      overQuotaCount: overQuotaPeople.length,
      monthlyLimit: MAX_MONTHLY_OVERTIME_HOURS
    }
  };
}

function buildQuotaBlockPayload(overQuotaPeople, monthKey) {
  const monthLabel = monthKey ? monthKey.split('-').reverse().join('/') : '';
  const names = overQuotaPeople
    .map(p => `${p.staffName} (${p.monthlyTotalHours}h/${p.limit}h, vượt ${p.overBy}h)`)
    .join('; ');
  return {
    success: false,
    code: 'OVERTIME_QUOTA_EXCEEDED',
    error: `Không thể xuất Giấy báo C08-HD${monthLabel ? ` tháng ${monthLabel}` : ''} vì còn ${overQuotaPeople.length} nhân sự vượt quá ${MAX_MONTHLY_OVERTIME_HOURS} giờ/tháng: ${names}. Vui lòng sớt phần giờ dư sang đồng nghiệp cùng khoa trước khi xuất.`,
    overQuotaPeople
  };
}

const getOvertimeOverview = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const allowedDepts = getAllowedDepartments(req.user, 'overtime', 'view');
    const range = resolveDateRange(req.query);
    if (range.error) {
      return res.status(400).json({ success: false, error: range.error });
    }

    const requestedDept = String(req.query.department || 'all').trim().toLowerCase();
    const search = String(req.query.search || '').trim();
    const dataset = await queryOvertimeDataset(range, allowedDepts, requestedDept, search);
    if (dataset.forbidden) {
      return res.status(403).json({ success: false, error: 'Tài khoản không có quyền xem dữ liệu khoa này.' });
    }

    let latestOvertimeDate = null;
    if (allowedDepts.length > 0) {
      const ph = allowedDepts.map(() => '?').join(',');
      const [[latest]] = await pool.execute(
        `SELECT MAX(report_date) AS latestDate FROM reports WHERE overtime_staff IS NOT NULL AND department_code IN (${ph})`,
        allowedDepts
      );
      if (latest?.latestDate) latestOvertimeDate = toISODateString(latest.latestDate);
    }

    const { staffDirectory, monthEffective, monthlyHoursByPerson, ...publicDataset } = dataset;
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        range,
        latestOvertimeDate,
        allowedDepartments: allowedDepts.map(code => ({ code, name: DEPT_NAME_BY_CODE[code] || code })),
        canExport: req.user.role === 'admin' || Boolean(req.user.permissions?.overtime?.actions?.includes('export')),
        canEdit: req.user.role === 'admin' || Boolean(req.user.permissions?.overtime?.actions?.includes('edit')),
        canLockMonth: req.user.role === 'admin',
        ...publicDataset
      }
    });
  } catch (error) {
    next(error);
  }
};

const getDepartmentOvertimeLedger = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const deptCode = String(req.query.departmentCode || req.user.departmentCode || '').trim().toLowerCase();
    if (!DEPT_NAME_BY_CODE[deptCode]) {
      return res.status(400).json({ success: false, error: 'Mã khoa không hợp lệ.' });
    }
    if (!canAccessDepartmentLedger(req.user, deptCode, false)) {
      return res.status(403).json({ success: false, error: 'Tài khoản không có quyền xem bảng điều tiết thêm giờ của khoa này.' });
    }

    const monthStr = /^\d{4}-\d{2}$/.test(String(req.query.month || '').trim())
      ? String(req.query.month).trim()
      : todayInVietnam().slice(0, 7);
    const range = resolveDateRange({ mode: 'monthly', month: monthStr });
    if (range.error) {
      return res.status(400).json({ success: false, error: range.error });
    }

    const dataset = await queryOvertimeDataset(range, [deptCode], deptCode, '');
    const daySlotsByPersonKey = {};
    for (const entry of dataset.monthEffective || []) {
      if (!entry.personKey || !entry.startTime || !entry.endTime) continue;
      const dKey = `${entry.personKey}::${entry.reportDate}`;
      if (!daySlotsByPersonKey[dKey]) daySlotsByPersonKey[dKey] = [];
      daySlotsByPersonKey[dKey].push({
        startTime: entry.startTime,
        endTime: entry.endTime,
        departmentName: entry.departmentName
      });
    }

    const departmentStaff = (dataset.staffDirectory || [])
      .filter(s => String(s.department || '').trim().toLowerCase() === deptCode)
      .map(s => {
        const personKey = resolveCanonicalPersonKey(
          { staffId: s.id, staffName: s.full_name, certificate: s.certificate },
          dataset.staffDirectory
        );
        const monthlyHours = dataset.monthlyHoursByPerson?.[personKey] || 0;
        return {
          id: s.id,
          fullName: s.full_name,
          position: s.position || '',
          certificate: s.certificate || '',
          departmentCode: deptCode,
          departmentName: DEPT_NAME_BY_CODE[deptCode] || deptCode,
          personKey,
          monthlyHours,
          remainingHours: roundHours(Math.max(0, MAX_MONTHLY_OVERTIME_HOURS - monthlyHours))
        };
      })
      .sort((a, b) => b.remainingHours - a.remainingHours || a.fullName.localeCompare(b.fullName, 'vi'));

    const canReallocate = canAccessDepartmentLedger(req.user, deptCode, true) && !dataset.monthLock.isLocked;

    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        departmentCode: deptCode,
        departmentName: DEPT_NAME_BY_CODE[deptCode] || deptCode,
        month: range.month,
        monthLock: dataset.monthLock,
        canReallocate,
        summary: dataset.summary,
        entries: dataset.records,
        byPerson: dataset.byPerson,
        overQuotaPeople: dataset.overQuotaPeople,
        reallocations: dataset.reallocations,
        departmentStaff,
        daySlotsByPersonKey
      }
    });
  } catch (error) {
    next(error);
  }
};

const createOvertimeReallocation = async (req, res, next) => {
  let connection;
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const {
      reportId,
      sourceEntryIndex,
      sourceSubIndex = 0,
      toStaffId,
      transferHours,
      reason = ''
    } = req.body || {};

    if (!reportId || sourceEntryIndex === undefined || sourceEntryIndex === null || !toStaffId) {
      return res.status(400).json({ success: false, error: 'Thiếu thông tin ca trực hoặc nhân sự nhận giờ.' });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [[report]] = await connection.execute(
      `SELECT id, department_code, report_date, overtime_staff FROM reports WHERE id = ? FOR UPDATE`,
      [Number(reportId)]
    );
    if (!report) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Không tìm thấy báo cáo ca trực gốc.' });
    }

    const deptCode = String(report.department_code || '').trim().toLowerCase();
    if (!canAccessDepartmentLedger(req.user, deptCode, true)) {
      await connection.rollback();
      return res.status(403).json({ success: false, error: 'Tài khoản không có quyền điều tiết giờ thêm cho khoa này.' });
    }

    const reportDate = toISODateString(report.report_date);
    const monthKey = reportDate.slice(0, 7);
    const mr = getMonthRange(monthKey);

    const [staffDirectory] = await connection.execute(
      `SELECT s.id, s.full_name, s.department, s.certificate, s.position,
              COALESCE(u.department_name, s.department) AS department_name
       FROM staff_members s
       LEFT JOIN users u ON s.department = u.department_code`
    );
    const targetStaff = staffDirectory.find(s => String(s.id) === String(toStaffId));

    const [monthReports] = await connection.execute(
      `SELECT r.id, r.department_code, r.report_date, r.overtime_staff,
              COALESCE(u.department_name, r.department_code) AS department_name
       FROM reports r
       LEFT JOIN users u ON r.department_code = u.department_code AND u.role = 'department' AND u.deleted_at IS NULL
       WHERE r.report_date >= ? AND r.report_date <= ? AND r.overtime_staff IS NOT NULL`,
      [mr.startDate, mr.endDate]
    );

    const { reallocRows, monthLock } = await fetchReallocationsAndLock(connection, mr.startDate, mr.endDate, monthKey);
    const activeReallocs = reallocRows.filter(r => r.status === 'active');

    const monthBase = expandReportRows(monthReports, staffDirectory);
    const monthEffective = applyOvertimeReallocations(monthBase, activeReallocs);

    const sourceEntry = monthEffective.find(
      e => !e.isReallocatedIn
        && Number(e.reportId) === Number(reportId)
        && Number(e.sourceEntryIndex) === Number(sourceEntryIndex)
        && Number(e.sourceSubIndex) === Number(sourceSubIndex)
    );

    if (!sourceEntry) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Ca trực gốc này đã chuyển hết giờ hoặc không tồn tại.' });
    }

    const validation = validateReallocationTransfer({
      sourceEntry,
      targetStaff,
      transferHours,
      effectiveMonthEntries: monthEffective,
      staffDirectory,
      isMonthLocked: monthLock.isLocked,
      limit: MAX_MONTHLY_OVERTIME_HOURS
    });

    if (!validation.valid) {
      await connection.rollback();
      return res.status(validation.statusCode || 400).json({ success: false, error: validation.error });
    }

    const cleanReason = String(reason || '').trim().slice(0, 255) || 'Điều tiết giờ vượt trần 20h/tháng';
    const [insertRes] = await connection.execute(
      `INSERT INTO overtime_reallocations (
        report_id, department_code, report_date, month_key,
        source_entry_index, source_sub_index,
        from_person_key, from_staff_name, from_certificate,
        to_staff_id, to_person_key, to_staff_name, to_certificate,
        original_start_time, original_end_time,
        transferred_start_time, transferred_end_time, transferred_hours,
        work_content, reason, created_by_username, created_by_name, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      [
        Number(reportId),
        deptCode,
        reportDate,
        monthKey,
        Number(sourceEntryIndex),
        Number(sourceSubIndex),
        validation.fromPersonKey,
        sourceEntry.staffName,
        sourceEntry.certificate || null,
        targetStaff.id,
        validation.toPersonKey,
        targetStaff.full_name,
        targetStaff.certificate || null,
        sourceEntry.originalStartTime || sourceEntry.startTime,
        sourceEntry.originalEndTime || sourceEntry.endTime,
        validation.split.transferredStart,
        validation.split.transferredEnd,
        validation.split.transferredHours,
        sourceEntry.workContent || null,
        cleanReason,
        req.user.username || 'unknown',
        req.user.full_name || req.user.departmentName || req.user.username || 'unknown'
      ]
    );

    const [[created]] = await connection.execute(
      'SELECT * FROM overtime_reallocations WHERE id = ?',
      [insertRes.insertId]
    );
    await connection.commit();

    res.status(201).json({
      success: true,
      message: `Đã sớt ${validation.split.transferredHours}h (${validation.split.transferredStart}–${validation.split.transferredEnd}) từ ${sourceEntry.staffName} sang ${targetStaff.full_name}.`,
      data: formatReallocationRow(created)
    });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const revertOvertimeReallocation = async (req, res, next) => {
  let connection;
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Mã lượt điều tiết không hợp lệ.' });
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [[row]] = await connection.execute(
      'SELECT * FROM overtime_reallocations WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!row) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Không tìm thấy lượt sớt giờ này.' });
    }
    if (row.status !== 'active') {
      await connection.rollback();
      return res.status(400).json({ success: false, error: 'Lượt sớt giờ này đã được hoàn tác trước đó.' });
    }

    const deptCode = String(row.department_code || '').trim().toLowerCase();
    if (!canAccessDepartmentLedger(req.user, deptCode, true)) {
      await connection.rollback();
      return res.status(403).json({ success: false, error: 'Tài khoản không có quyền hoàn tác lượt sớt giờ của khoa này.' });
    }

    const [lockRows] = await connection.execute(
      'SELECT is_locked FROM overtime_month_locks WHERE month_key = ?',
      [row.month_key]
    );
    if (lockRows && lockRows[0] && Number(lockRows[0].is_locked) === 1) {
      await connection.rollback();
      return res.status(403).json({ success: false, error: `Bảng thêm giờ tháng ${row.month_key} đã khóa sổ, không thể hoàn tác.` });
    }

    // Safe LIFO order: prevent reverting an earlier chained slice while a newer slice from the same shift is still active.
    const [newerActive] = await connection.execute(
      `SELECT id, to_staff_name, transferred_start_time, transferred_end_time
       FROM overtime_reallocations
       WHERE report_id = ? AND source_entry_index = ? AND source_sub_index = ?
         AND status = 'active' AND id > ?
       ORDER BY id DESC LIMIT 1`,
      [row.report_id, row.source_entry_index, row.source_sub_index, id]
    );
    if (newerActive && newerActive[0]) {
      const latest = newerActive[0];
      await connection.rollback();
      return res.status(409).json({
        success: false,
        error: `Ca trực này có nhiều lượt sớt nối tiếp. Vui lòng hoàn tác lượt mới nhất trước (${latest.to_staff_name}, ${latest.transferred_start_time}–${latest.transferred_end_time}) để giữ mốc giờ liên tục, không bị chồng lấn.`
      });
    }

    await connection.execute(
      `UPDATE overtime_reallocations
       SET status = 'reverted', reverted_at = NOW(), reverted_by = ?
       WHERE id = ?`,
      [req.user.username || 'unknown', id]
    );
    await connection.commit();

    res.json({
      success: true,
      message: `Đã hoàn tác lượt sớt ${Number(row.transferred_hours)}h từ ${row.from_staff_name} sang ${row.to_staff_name}.`
    });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const toggleOvertimeMonthLock = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const monthStr = String(req.body?.month || '').trim();
    if (!getMonthRange(monthStr)) {
      return res.status(400).json({ success: false, error: 'Tháng khóa sổ không hợp lệ (YYYY-MM).' });
    }
    const isLocked = Boolean(req.body?.isLocked);
    const note = String(req.body?.note || '').trim().slice(0, 255) || null;
    const actor = req.user.full_name || req.user.username || 'Admin';

    if (isLocked) {
      await pool.execute(
        `INSERT INTO overtime_month_locks (month_key, is_locked, locked_by, locked_at, note)
         VALUES (?, 1, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE is_locked = 1, locked_by = VALUES(locked_by), locked_at = NOW(), note = VALUES(note)`,
        [monthStr, actor, note]
      );
    } else {
      await pool.execute(
        `INSERT INTO overtime_month_locks (month_key, is_locked, unlocked_by, unlocked_at, note)
         VALUES (?, 0, ?, NOW(), ?)
         ON DUPLICATE KEY UPDATE is_locked = 0, unlocked_by = VALUES(unlocked_by), unlocked_at = NOW(), note = VALUES(note)`,
        [monthStr, actor, note]
      );
    }

    const [[lockRow]] = await pool.execute('SELECT * FROM overtime_month_locks WHERE month_key = ?', [monthStr]);
    res.json({
      success: true,
      message: isLocked
        ? `Đã khóa sổ bảng thêm giờ tháng ${monthStr.split('-').reverse().join('/')}.`
        : `Đã mở khóa bảng thêm giờ tháng ${monthStr.split('-').reverse().join('/')}.`,
      data: {
        monthKey: lockRow.month_key,
        isLocked: Number(lockRow.is_locked) === 1,
        lockedBy: lockRow.locked_by || null,
        lockedAt: lockRow.locked_at || null,
        unlockedBy: lockRow.unlocked_by || null,
        unlockedAt: lockRow.unlocked_at || null,
        note: lockRow.note || null
      }
    });
  } catch (error) {
    next(error);
  }
};

const exportOvertimeC08 = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const allowedDepts = getAllowedDepartments(req.user, 'overtime', 'export');
    if (allowedDepts.length === 0) {
      return res.status(403).json({ success: false, error: 'Tài khoản chưa được cấp quyền xuất dữ liệu tăng cường.' });
    }

    const range = resolveDateRange(req.query);
    if (range.error) {
      return res.status(400).json({ success: false, error: range.error });
    }

    const requestedDept = String(req.query.department || 'all').trim().toLowerCase();
    const exportDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.exportDate || '').trim())
      ? String(req.query.exportDate).trim()
      : todayInVietnam();

    const dataset = await queryOvertimeDataset(range, allowedDepts, requestedDept, '');
    if (dataset.forbidden) {
      return res.status(403).json({ success: false, error: 'Tài khoản không có quyền xuất dữ liệu khoa này.' });
    }

    // Mode B Export Gate: block C08-HD export if any person in the exported scope still exceeds 20h/month.
    if (dataset.overQuotaPeople && dataset.overQuotaPeople.length > 0) {
      return res.status(409).json(buildQuotaBlockPayload(dataset.overQuotaPeople, range.month));
    }

    const groupsByDept = new Map();
    for (const person of dataset.byPerson) {
      if (!groupsByDept.has(person.departmentCode)) {
        groupsByDept.set(person.departmentCode, {
          departmentCode: person.departmentCode,
          departmentName: person.departmentName,
          people: []
        });
      }
      groupsByDept.get(person.departmentCode).people.push(person);
    }

    const orderedGroups = officialDepartments
      .map(d => groupsByDept.get(d.code))
      .filter(Boolean);

    const workbook = await generateOvertimeC08Workbook(orderedGroups, {
      mode: range.mode,
      exportDate,
      departmentCode: requestedDept !== 'all' ? requestedDept : 'all',
      departmentName: requestedDept !== 'all' ? (DEPT_NAME_BY_CODE[requestedDept] || requestedDept) : 'Toàn viện'
    });

    const periodTag = range.mode === 'monthly'
      ? range.month
      : (range.startDate === range.endDate ? range.startDate : `${range.startDate}_den_${range.endDate}`);
    const deptTag = requestedDept !== 'all' ? requestedDept.toUpperCase() : 'TOAN_VIEN';
    const filename = `Giay_Bao_Lam_Them_Gio_C08HD_${deptTag}_${periodTag}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

function isValidISODate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const exportDepartmentDailyOvertime = async (req, res, next) => {
  try {
    if (pool.ensureSchema) await pool.ensureSchema(pool);
    const deptCode = String(req.params.departmentCode || '').trim().toLowerCase();
    const date = String(req.params.date || '').trim();

    if (!DEPT_NAME_BY_CODE[deptCode]) {
      return res.status(400).json({ success: false, error: 'Mã khoa không hợp lệ.' });
    }
    if (!isValidISODate(date)) {
      return res.status(400).json({ success: false, error: 'Ngày xuất thêm giờ không hợp lệ (YYYY-MM-DD).' });
    }

    const canExport = req.user.role === 'admin'
      || hasPagePermission(req.user, 'overtime', 'export', deptCode)
      || (req.user.permissions
        ? hasPagePermission(req.user, 'department_report', 'view', deptCode)
        : String(req.user.departmentCode || '').trim().toLowerCase() === deptCode);

    if (!canExport) {
      return res.status(403).json({
        success: false,
        error: 'Tài khoản không có quyền xuất giấy báo làm thêm giờ của khoa này.'
      });
    }

    const range = resolveDateRange({ mode: 'daily', date });
    const dataset = await queryOvertimeDataset(range, [deptCode], deptCode, '');
    if (!dataset.byPerson || dataset.byPerson.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Báo cáo ngày này không có nhân sự trực thêm giờ để xuất.'
      });
    }

    // Mode B Export Gate: block daily C08-HD export if any staff in this day exceeds 20h/month.
    if (dataset.overQuotaPeople && dataset.overQuotaPeople.length > 0) {
      return res.status(409).json(buildQuotaBlockPayload(dataset.overQuotaPeople, range.month));
    }

    const deptName = DEPT_NAME_BY_CODE[deptCode] || deptCode;
    const workbook = await generateOvertimeC08Workbook(
      [{ departmentCode: deptCode, departmentName: deptName, people: dataset.byPerson }],
      {
        mode: 'daily',
        exportDate: date,
        departmentCode: deptCode,
        departmentName: deptName
      }
    );

    const filename = `Giay_Bao_Lam_Them_Gio_C08HD_${deptCode.toUpperCase()}_${date}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getOvertimeOverview,
  getDepartmentOvertimeLedger,
  createOvertimeReallocation,
  revertOvertimeReallocation,
  toggleOvertimeMonthLock,
  exportOvertimeC08,
  exportDepartmentDailyOvertime,
  enrichOvertimeEntry,
  parseEmbeddedTimeRange,
  parseLeadingDuration
};
