const MAX_MONTHLY_OVERTIME_HOURS = 20;
const EPSILON = 1e-6;
const TITLE_PREFIX_RE = /^(?:(?:thạc\s*sĩ|thạc\s*sỹ|bác\s*sĩ|bác\s*sỹ|điều\s*dưỡng|kỹ\s*thuật\s*viên|dược\s*sĩ|y\s*sĩ|nữ\s*hộ\s*sinh|cử\s*nhân|ths|bs\.?\s*ck\s*[12i]+|ck\s*[12i]+|bs|đd|dd|cn|ktv|ys|ds|nhs)\.?\s+)+/i;

function normalizeText(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function stripStaffTitlePrefix(name) {
  return String(name || '')
    .trim()
    .replace(TITLE_PREFIX_RE, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeCertificate(value) {
  return String(value || '')
    .trim()
    .replace(/[\s\-_/.,]+/g, '')
    .toUpperCase();
}

function formatDateVN(dateStr) {
  if (!dateStr) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(dateStr);
}

function parseTimeToMinutes(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function formatMinutesToHHMM(totalMinutes) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function normalizeHHMM(value) {
  const minutes = parseTimeToMinutes(value);
  return minutes === null ? '' : formatMinutesToHHMM(minutes);
}

function roundHours(hours) {
  return Math.round(hours * 100) / 100;
}

function calculateOvertimeHours(startTime, endTime) {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null || start === end) return null;
  const diffMinutes = end > start ? (end - start) : (end + 1440 - start);
  return roundHours(diffMinutes / 60);
}

/**
 * Splits transferHours cleanly off the tail of [startTime, endTime] (handles overnight ranges).
 */
function splitTimeRangeTail(startTime, endTime, transferHours) {
  const startMin = parseTimeToMinutes(startTime);
  const endMinRaw = parseTimeToMinutes(endTime);
  if (startMin === null || endMinRaw === null || startMin === endMinRaw) return null;
  const totalMin = endMinRaw > startMin ? (endMinRaw - startMin) : (endMinRaw + 1440 - startMin);
  const transferMin = Math.round(Number(transferHours) * 60);
  if (!Number.isFinite(transferMin) || transferMin <= 0 || transferMin > totalMin) return null;

  const remainingMin = totalMin - transferMin;
  const splitPointMin = startMin + remainingMin;
  const transferredStart = formatMinutesToHHMM(splitPointMin);
  const transferredEnd = formatMinutesToHHMM(startMin + totalMin);

  return {
    remainingStart: remainingMin > 0 ? formatMinutesToHHMM(startMin) : '',
    remainingEnd: remainingMin > 0 ? transferredStart : '',
    remainingHours: roundHours(remainingMin / 60),
    transferredStart,
    transferredEnd,
    transferredHours: roundHours(transferMin / 60)
  };
}

/**
 * Checks whether two HH:mm intervals on the same shift date overlap (handles overnight shifts).
 */
function doTimeRangesOverlap(startA, endA, startB, endB) {
  const sA = parseTimeToMinutes(startA);
  const eARaw = parseTimeToMinutes(endA);
  const sB = parseTimeToMinutes(startB);
  const eBRaw = parseTimeToMinutes(endB);
  if (sA === null || eARaw === null || sB === null || eBRaw === null) return false;
  if (sA === eARaw || sB === eBRaw) return false;
  const eA = eARaw > sA ? eARaw : eARaw + 1440;
  const eB = eBRaw > sB ? eBRaw : eBRaw + 1440;
  return sA < eB && sB < eA;
}

function parseLegacyTimeRange(timeStr) {
  if (typeof timeStr !== 'string' || !timeStr.trim()) return null;
  const cleaned = timeStr.trim();
  const match = /^(\d{1,2})\s*(?:[:hHgG])\s*(\d{0,2})\s*(?:[-–—~]|đến|den|to)\s*(\d{1,2})\s*(?:[:hHgG])\s*(\d{0,2})$/i.exec(cleaned);
  if (!match) return null;

  const sh = Number(match[1]);
  const sm = match[2] === '' ? 0 : Number(match[2]);
  const eh = Number(match[3]);
  const em = match[4] === '' ? 0 : Number(match[4]);

  if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) {
    return null;
  }
  const startTime = formatMinutesToHHMM(sh * 60 + sm);
  const endTime = formatMinutesToHHMM(eh * 60 + em);
  const hours = calculateOvertimeHours(startTime, endTime);
  if (hours === null) return null;
  return { startTime, endTime, hours };
}

function formatHoursLabel(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
  const rounded = roundHours(Number(hours));
  return Number.isInteger(rounded) ? `${rounded} giờ` : `${rounded} giờ`;
}

function hasDistinctStrippedCollision(stripped, staffDirectory = []) {
  if (!stripped || !Array.isArray(staffDirectory) || staffDirectory.length < 2) return false;
  const sameStripped = staffDirectory.filter(s =>
    normalizeText(stripStaffTitlePrefix(s.full_name || s.name)) === stripped
  );
  if (sameStripped.length < 2) return false;

  const positions = new Set(sameStripped.map(s => normalizeText(s.position)).filter(Boolean));
  if (positions.size > 1) return true;

  // Two distinct full names within the same department cannot be the same person's second specialty.
  const namesByDept = new Map();
  for (const row of sameStripped) {
    const dept = normalizeText(row.department);
    const full = normalizeText(row.full_name || row.name);
    if (!dept || !full) continue;
    if (!namesByDept.has(dept)) namesByDept.set(dept, new Set());
    namesByDept.get(dept).add(full);
    if (namesByDept.get(dept).size > 1) return true;
  }
  return false;
}

function findMatchingStaffRows(entry, staffDirectory = []) {
  if (!Array.isArray(staffDirectory) || staffDirectory.length === 0 || !entry) return [];

  const staffId = entry.staffId ?? entry.staff_id;
  const certKey = normalizeCertificate(entry.certificate);
  const nameKey = normalizeText(entry.staffName || entry.staff_name || entry.name);

  let directRow = null;
  if (staffId !== undefined && staffId !== null && staffId !== '') {
    directRow = staffDirectory.find(s => String(s.id) === String(staffId)) || null;
  }

  const resolvedCert = certKey || normalizeCertificate(directRow?.certificate);
  if (resolvedCert) {
    const byCert = staffDirectory.filter(s => normalizeCertificate(s.certificate) === resolvedCert);
    if (byCert.length > 0) return byCert;
  }

  const resolvedName = nameKey || normalizeText(directRow?.full_name || directRow?.name);
  if (resolvedName) {
    const byName = staffDirectory.filter(s => normalizeText(s.full_name || s.name) === resolvedName);
    if (byName.length > 0) return byName;
    const stripped = normalizeText(stripStaffTitlePrefix(resolvedName));
    if (stripped && !hasDistinctStrippedCollision(stripped, staffDirectory)) {
      const byStripped = staffDirectory.filter(s => normalizeText(stripStaffTitlePrefix(s.full_name || s.name)) === stripped);
      if (byStripped.length > 0) return byStripped;
    }
  }

  return directRow ? [directRow] : [];
}

/**
 * Unique identity per human across all specialties/departments:
 * 1. Normalized CCHN (certificate) if present on entry or any matched staff_members row.
 * 2. Fallback to normalized title-stripped full name (keeping exact name when distinct roles/people collide).
 */
function resolvePersonKey(entry, staffDirectory = []) {
  const matchedRows = findMatchingStaffRows(entry, staffDirectory);
  const entryCert = normalizeCertificate(entry?.certificate);
  const dirCert = matchedRows.map(r => normalizeCertificate(r.certificate)).find(Boolean);
  const cert = entryCert || dirCert;
  if (cert) return `cert:${cert}`;

  const rawName = entry?.staffName || entry?.staff_name || entry?.name || matchedRows[0]?.full_name || '';
  const exact = normalizeText(rawName);
  const stripped = normalizeText(stripStaffTitlePrefix(rawName));
  const name = (stripped && !hasDistinctStrippedCollision(stripped, staffDirectory)) ? stripped : exact;
  return name ? `name:${name}` : '';
}

function normalizeOvertimeEntry(raw, options = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const {
    reportDate = '',
    defaultDepartmentCode = '',
    defaultDepartmentName = '',
    staffDirectory = []
  } = options;

  const staffName = String(raw.staffName || raw.staff_name || raw.name || '').trim();
  const workContent = String(raw.workContent ?? raw.work_content ?? raw.note ?? raw.notes ?? '').trim();
  const rawTime = String(raw.time || '').trim();

  let startTime = normalizeHHMM(raw.startTime || raw.start_time || '');
  let endTime = normalizeHHMM(raw.endTime || raw.end_time || '');
  let hours = (startTime && endTime) ? calculateOvertimeHours(startTime, endTime) : null;

  if (!startTime && !endTime && rawTime) {
    const parsed = parseLegacyTimeRange(rawTime);
    if (parsed) {
      startTime = parsed.startTime;
      endTime = parsed.endTime;
      hours = parsed.hours;
    }
  }

  const isLegacyText = Boolean(!startTime && !endTime && rawTime);
  const time = (startTime && endTime) ? `${startTime} - ${endTime}` : rawTime;

  const matchedRows = findMatchingStaffRows({ ...raw, staffName }, staffDirectory);
  let matchedRow = null;
  const preferredDeptCode = String(raw.departmentCode || raw.department_code || '').trim();
  if (matchedRows.length > 0) {
    matchedRow = matchedRows.find(r => String(r.id) === String(raw.staffId ?? raw.staff_id))
      || (preferredDeptCode ? matchedRows.find(r => r.department === preferredDeptCode) : null)
      || (defaultDepartmentCode ? matchedRows.find(r => r.department === defaultDepartmentCode) : null)
      || matchedRows[0];
  }

  const departmentCode = preferredDeptCode || matchedRow?.department || defaultDepartmentCode || '';
  const departmentName = String(raw.departmentName || raw.department_name || '').trim()
    || matchedRow?.department_name
    || defaultDepartmentName
    || departmentCode;
  const certificate = String(raw.certificate || matchedRow?.certificate || '').trim();
  const staffId = raw.staffId ?? raw.staff_id ?? matchedRow?.id ?? null;

  if (!staffName && !workContent && !startTime && !endTime && !rawTime) {
    return null;
  }

  return {
    staffId,
    staffName,
    certificate,
    departmentCode,
    departmentName,
    date: String(reportDate || raw.date || '').slice(0, 10),
    workContent,
    startTime,
    endTime,
    hours,
    time,
    isLegacyText
  };
}

function parseJsonArraySafe(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toISODateString(value) {
  if (!value) return '';
  if (value instanceof Date) {
    // Use local date parts because mysql2 returns DATE columns as local-midnight Date objects.
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

/**
 * Aggregates monthly overtime hours per personKey across all reports in the month.
 */
function computeMonthlyOvertimeUsage(reports = [], staffDirectory = [], options = {}) {
  const { excludeDepartmentCode = '', excludeReportDate = '' } = options;
  const usage = {};

  for (const report of reports) {
    const rDate = toISODateString(report.report_date);
    const rDept = String(report.department_code || '');
    if (excludeDepartmentCode && excludeReportDate && rDept === excludeDepartmentCode && rDate === excludeReportDate) {
      continue;
    }

    const items = parseJsonArraySafe(report.overtime_staff);
    for (const rawItem of items) {
      const item = normalizeOvertimeEntry(rawItem, {
        reportDate: rDate,
        defaultDepartmentCode: rDept,
        defaultDepartmentName: report.department_name || rDept,
        staffDirectory
      });
      if (!item || item.hours === null || !item.staffName) continue;

      const key = resolvePersonKey(item, staffDirectory);
      if (!key) continue;

      if (!usage[key]) {
        usage[key] = {
          personKey: key,
          staffName: item.staffName,
          certificate: item.certificate || '',
          hours: 0,
          entries: []
        };
      }
      usage[key].hours = roundHours(usage[key].hours + item.hours);
      usage[key].entries.push({
        reportDate: rDate,
        departmentCode: rDept,
        departmentName: report.department_name || item.departmentName || rDept,
        startTime: item.startTime,
        endTime: item.endTime,
        hours: item.hours
      });
    }
  }

  return usage;
}

/**
 * Validates incoming overtime rows for completeness and the 20h/month cap.
 */
function validateMonthlyOvertimeQuota(normalizedEntries = [], existingUsageMap = {}, staffDirectory = [], options = {}) {
  const { limit = MAX_MONTHLY_OVERTIME_HOURS, monthLabel = '', daySlotsByPersonKey = {} } = options;
  const fieldErrors = [];
  const addedByKey = {};
  const seenSlotsByKey = {};

  normalizedEntries.forEach((entry, index) => {
    const rowNo = index + 1;
    if (!entry.staffName) {
      fieldErrors.push(`Dòng thêm giờ #${rowNo}: Vui lòng chọn họ và tên nhân sự.`);
      return;
    }
    if (!entry.isLegacyText) {
      if (!entry.startTime || !entry.endTime) {
        fieldErrors.push(`Dòng thêm giờ #${rowNo} (${entry.staffName}): Vui lòng chọn đầy đủ Từ giờ và Đến giờ.`);
        return;
      }
      if (entry.hours === null || entry.hours <= 0) {
        fieldErrors.push(`Dòng thêm giờ #${rowNo} (${entry.staffName}): Giờ kết thúc phải khác giờ bắt đầu.`);
        return;
      }
    }

    if (entry.hours !== null) {
      const key = resolvePersonKey(entry, staffDirectory);
      if (!key) return;

      if (entry.startTime && entry.endTime) {
        const inReportConflict = (seenSlotsByKey[key] || []).find(slot =>
          doTimeRangesOverlap(entry.startTime, entry.endTime, slot.startTime, slot.endTime)
        );
        if (inReportConflict) {
          fieldErrors.push(`Dòng thêm giờ #${rowNo} (${entry.staffName}): Trùng khung giờ ${entry.startTime}–${entry.endTime} với dòng #${inReportConflict.rowNo} (${inReportConflict.startTime}–${inReportConflict.endTime}).`);
          return;
        }
        const crossDeptConflict = (daySlotsByPersonKey[key] || []).find(slot =>
          doTimeRangesOverlap(entry.startTime, entry.endTime, slot.startTime, slot.endTime)
        );
        if (crossDeptConflict) {
          fieldErrors.push(`Dòng thêm giờ #${rowNo} (${entry.staffName}): Trùng khung giờ ${entry.startTime}–${entry.endTime} với ca đã trực tại ${crossDeptConflict.departmentName || 'khoa khác'} (${crossDeptConflict.startTime}–${crossDeptConflict.endTime}).`);
          return;
        }
        if (!seenSlotsByKey[key]) seenSlotsByKey[key] = [];
        seenSlotsByKey[key].push({ rowNo, startTime: entry.startTime, endTime: entry.endTime });
      }

      if (!addedByKey[key]) {
        addedByKey[key] = {
          personKey: key,
          staffName: entry.staffName,
          certificate: entry.certificate || '',
          currentHours: 0
        };
      }
      addedByKey[key].currentHours = roundHours(addedByKey[key].currentHours + entry.hours);
    }
  });

  const violations = [];
  for (const item of Object.values(addedByKey)) {
    const existingHours = existingUsageMap[item.personKey]?.hours || 0;
    const totalHours = roundHours(existingHours + item.currentHours);
    if (totalHours > limit + EPSILON) {
      const overBy = roundHours(totalHours - limit);
      violations.push({
        personKey: item.personKey,
        staffName: item.staffName,
        certificate: item.certificate,
        existingHours,
        currentHours: item.currentHours,
        totalHours,
        limit,
        overBy,
        message: `${item.staffName}${item.certificate ? ` (CCHN: ${item.certificate})` : ''} vượt quá ${limit} giờ thêm giờ${monthLabel ? ` tháng ${monthLabel}` : ''}: đã trực ${existingHours}h + ca này ${item.currentHours}h = ${totalHours}h (vượt ${overBy}h).`
      });
    }
  }

  return {
    valid: fieldErrors.length === 0 && violations.length === 0,
    fieldErrors,
    violations
  };
}

module.exports = {
  MAX_MONTHLY_OVERTIME_HOURS,
  EPSILON,
  normalizeText,
  stripStaffTitlePrefix,
  normalizeCertificate,
  formatDateVN,
  parseTimeToMinutes,
  formatMinutesToHHMM,
  normalizeHHMM,
  roundHours,
  calculateOvertimeHours,
  splitTimeRangeTail,
  doTimeRangesOverlap,
  parseLegacyTimeRange,
  formatHoursLabel,
  findMatchingStaffRows,
  resolvePersonKey,
  normalizeOvertimeEntry,
  parseJsonArraySafe,
  toISODateString,
  computeMonthlyOvertimeUsage,
  validateMonthlyOvertimeQuota
};
