export const MAX_MONTHLY_OVERTIME_HOURS = 20;
const EPSILON = 1e-6;
const TITLE_PREFIX_RE = /^(?:(?:thạc\s*sĩ|thạc\s*sỹ|bác\s*sĩ|bác\s*sỹ|điều\s*dưỡng|kỹ\s*thuật\s*viên|dược\s*sĩ|y\s*sĩ|nữ\s*hộ\s*sinh|cử\s*nhân|ths|bs\.?\s*ck\s*[12i]+|ck\s*[12i]+|bs|đd|dd|cn|ktv|ys|ds|nhs)\.?\s+)+/i;

export function normalizeText(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function stripStaffTitlePrefix(name) {
  return String(name || '')
    .trim()
    .replace(TITLE_PREFIX_RE, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCertificate(value) {
  return String(value || '')
    .trim()
    .replace(/[\s\-_/.,]+/g, '')
    .toUpperCase();
}

export function formatDateVN(dateStr) {
  if (!dateStr) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(dateStr);
}

export function parseTimeToMinutes(value) {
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

export function formatMinutesToHHMM(totalMinutes) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeHHMM(value) {
  const minutes = parseTimeToMinutes(value);
  return minutes === null ? '' : formatMinutesToHHMM(minutes);
}

/**
 * Parses flexible 24-hour input into canonical HH:mm.
 * When allowHourOnly is true (e.g. on blur), "13" becomes "13:00".
 */
export function parseFlexibleTime24(value, { allowHourOnly = false } = {}) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim();
  if (!cleaned) return '';

  // HH:mm or H:mm or HHhMM or Hh
  const sepMatch = /^(\d{1,2})\s*[:hHgG.]\s*(\d{0,2})$/.exec(cleaned);
  if (sepMatch) {
    const h = Number(sepMatch[1]);
    const mStr = sepMatch[2];
    if (mStr === '' && !allowHourOnly && !/[hHgG]/.test(cleaned)) return '';
    const m = mStr === '' ? 0 : Number(mStr);
    if (mStr.length === 1 && !allowHourOnly) return '';
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return formatMinutesToHHMM(h * 60 + m);
    }
    return '';
  }

  // Compact 4 digits: "1300" -> "13:00", "0730" -> "07:30"
  const fourDigit = /^(\d{2})(\d{2})$/.exec(cleaned);
  if (fourDigit) {
    const h = Number(fourDigit[1]);
    const m = Number(fourDigit[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return formatMinutesToHHMM(h * 60 + m);
    }
    return '';
  }

  // Hour only on blur: "13" -> "13:00", "7" -> "07:00"
  if (allowHourOnly && /^\d{1,2}$/.test(cleaned)) {
    const h = Number(cleaned);
    if (h >= 0 && h <= 23) {
      return formatMinutesToHHMM(h * 60);
    }
  }

  return '';
}

export function roundHours(hours) {
  return Math.round(hours * 100) / 100;
}

export function calculateOvertimeHours(startTime, endTime) {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null || start === end) return null;
  const diffMinutes = end > start ? (end - start) : (end + 1440 - start);
  return roundHours(diffMinutes / 60);
}

export function isOvernightRange(startTime, endTime) {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  return start !== null && end !== null && end < start;
}

export function splitTimeRangeTail(startTime, endTime, transferHours) {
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

export function doTimeRangesOverlap(startA, endA, startB, endB) {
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

export function parseLegacyTimeRange(timeStr) {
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

export function formatHoursText(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
  const rounded = roundHours(Number(hours));
  return `${rounded} giờ`;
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

export function findMatchingStaffRows(entry, staffDirectory = []) {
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
 * Returns unique department options for a staff member (handles 1 or 2+ specialties in staff_members).
 */
export function getStaffDepartments(entry, staffDirectory = []) {
  const matched = findMatchingStaffRows(entry, staffDirectory);
  const seen = new Set();
  const list = [];
  for (const row of matched) {
    const code = row.department || '';
    if (!code || seen.has(code)) continue;
    seen.add(code);
    list.push({
      staffId: row.id,
      departmentCode: code,
      departmentName: row.department_name || code,
      certificate: row.certificate || ''
    });
  }
  return list;
}

export function resolvePersonKey(entry, staffDirectory = []) {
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

export function hydrateOvertimeEntry(raw, options = {}) {
  const {
    reportDate = '',
    defaultDepartmentCode = '',
    defaultDepartmentName = '',
    staffDirectory = []
  } = options;
  if (!raw || typeof raw !== 'object') {
    return {
      id: `ot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      staffId: null,
      staffName: '',
      certificate: '',
      departmentCode: '',
      departmentName: '',
      date: String(reportDate || '').slice(0, 10),
      workContent: '',
      startTime: '',
      endTime: '',
      hours: null,
      time: '',
      legacyTimeText: ''
    };
  }

  const staffName = String(raw.staffName || raw.staff_name || raw.name || '').trim();
  const workContent = String(raw.workContent ?? raw.work_content ?? raw.note ?? raw.notes ?? '').trim();
  const rawTime = String(raw.time || '').trim();

  let startTime = normalizeHHMM(raw.startTime || raw.start_time || '');
  let endTime = normalizeHHMM(raw.endTime || raw.end_time || '');
  let hours = (startTime && endTime) ? calculateOvertimeHours(startTime, endTime) : null;
  let legacyTimeText = '';

  if (!startTime && !endTime && rawTime) {
    const parsed = parseLegacyTimeRange(rawTime);
    if (parsed) {
      startTime = parsed.startTime;
      endTime = parsed.endTime;
      hours = parsed.hours;
    } else {
      legacyTimeText = rawTime;
    }
  }

  const depts = getStaffDepartments({ ...raw, staffName }, staffDirectory);
  const preferredCode = String(raw.departmentCode || raw.department_code || '').trim();
  const chosenDept = (preferredCode && depts.find(d => d.departmentCode === preferredCode))
    || (defaultDepartmentCode && depts.find(d => d.departmentCode === defaultDepartmentCode))
    || depts[0]
    || null;

  return {
    id: raw.id || `ot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    staffId: raw.staffId ?? raw.staff_id ?? chosenDept?.staffId ?? null,
    staffName,
    certificate: String(raw.certificate || chosenDept?.certificate || '').trim(),
    departmentCode: preferredCode || chosenDept?.departmentCode || (staffName ? defaultDepartmentCode : ''),
    departmentName: String(raw.departmentName || raw.department_name || '').trim()
      || chosenDept?.departmentName
      || (staffName ? (defaultDepartmentName || defaultDepartmentCode) : ''),
    date: String(reportDate || raw.date || '').slice(0, 10),
    workContent,
    startTime,
    endTime,
    hours,
    time: (startTime && endTime) ? `${startTime} - ${endTime}` : legacyTimeText,
    legacyTimeText
  };
}

export function serializeOvertimeEntries(entries = [], options = {}) {
  const { reportDate = '', defaultDepartmentCode = '', defaultDepartmentName = '', staffDirectory = [] } = options;
  return (entries || [])
    .map(raw => {
      const item = hydrateOvertimeEntry(raw, { reportDate, defaultDepartmentCode, defaultDepartmentName, staffDirectory });
      if (!item.staffName && !item.workContent && !item.startTime && !item.endTime && !item.legacyTimeText) {
        return null;
      }
      const hours = (item.startTime && item.endTime) ? calculateOvertimeHours(item.startTime, item.endTime) : null;
      const time = (item.startTime && item.endTime) ? `${item.startTime} - ${item.endTime}` : item.legacyTimeText;
      return {
        staffId: item.staffId ?? null,
        staffName: item.staffName,
        certificate: item.certificate || '',
        departmentCode: item.departmentCode || '',
        departmentName: item.departmentName || '',
        date: String(reportDate || item.date || '').slice(0, 10),
        workContent: item.workContent || '',
        startTime: item.startTime || '',
        endTime: item.endTime || '',
        hours,
        time
      };
    })
    .filter(Boolean);
}

/**
 * Computes per-row validation & monthly 20h totals on the client.
 */
export function evaluateOvertimeRows(entries = [], usageByPersonKey = {}, staffDirectory = [], options = {}) {
  const { limit = MAX_MONTHLY_OVERTIME_HOURS, reportDate = '', daySlotsByPersonKey = {} } = options;
  const monthMatch = /^(\d{4})-(\d{2})/.exec(String(reportDate || ''));
  const monthLabel = monthMatch ? `${monthMatch[2]}/${monthMatch[1]}` : '';

  const addedByKey = {};
  const seenSlotsByKey = {};
  const rowStates = entries.map((raw, index) => {
    const startTime = normalizeHHMM(raw?.startTime || '');
    const endTime = normalizeHHMM(raw?.endTime || '');
    const hours = (startTime && endTime) ? calculateOvertimeHours(startTime, endTime) : null;
    const isLegacyText = Boolean(!startTime && !endTime && raw?.legacyTimeText);
    const hasAnyInput = Boolean(raw?.staffName?.trim() || raw?.workContent?.trim() || startTime || endTime || isLegacyText);

    const blockingErrors = [];
    if (hasAnyInput) {
      if (!raw?.staffName?.trim()) blockingErrors.push('Chưa chọn nhân sự');
      if (!isLegacyText) {
        if (!startTime || !endTime) {
          blockingErrors.push('Chọn đủ Từ giờ & Đến giờ');
        } else if (hours === null || hours <= 0) {
          blockingErrors.push('Đến giờ phải khác Từ giờ');
        }
      }
    }

    const personKey = raw?.staffName?.trim() ? resolvePersonKey(raw, staffDirectory) : '';
    if (personKey && startTime && endTime && hours !== null && hours > 0) {
      const prevSlots = seenSlotsByKey[personKey] || [];
      const inReportConflict = prevSlots.find(slot => doTimeRangesOverlap(startTime, endTime, slot.startTime, slot.endTime));
      if (inReportConflict) {
        blockingErrors.push(`Trùng khung giờ với dòng #${inReportConflict.index + 1} (${inReportConflict.startTime}–${inReportConflict.endTime})`);
      }
      const otherDeptSlots = daySlotsByPersonKey[personKey] || [];
      const crossDeptConflict = otherDeptSlots.find(slot => doTimeRangesOverlap(startTime, endTime, slot.startTime, slot.endTime));
      if (crossDeptConflict) {
        blockingErrors.push(`Trùng khung giờ với ${crossDeptConflict.departmentName || 'khoa khác'} (${crossDeptConflict.startTime}–${crossDeptConflict.endTime})`);
      }
      if (!seenSlotsByKey[personKey]) seenSlotsByKey[personKey] = [];
      seenSlotsByKey[personKey].push({ index, startTime, endTime });
    }

    if (personKey && hours !== null) {
      addedByKey[personKey] = roundHours((addedByKey[personKey] || 0) + hours);
    }

    return { index, personKey, hours, isLegacyText, hasAnyInput, blockingErrors, errors: [...blockingErrors] };
  });

  const violations = [];
  const personTotals = {};
  const seenViolationKeys = new Set();

  for (const state of rowStates) {
    if (!state.personKey) continue;
    if (!personTotals[state.personKey]) {
      const existingHours = usageByPersonKey[state.personKey]?.hours || 0;
      const currentHours = addedByKey[state.personKey] || 0;
      const totalHours = roundHours(existingHours + currentHours);
      const exceeded = totalHours > limit + EPSILON;
      const overBy = exceeded ? roundHours(totalHours - limit) : 0;
      personTotals[state.personKey] = { existingHours, currentHours, totalHours, limit, exceeded, overBy };
    }
    const summary = personTotals[state.personKey];
    state.monthly = summary;
    if (summary.exceeded) {
      state.errors.push(`Vượt ${limit}h/tháng (${summary.totalHours}h/${limit}h)`);
      if (!seenViolationKeys.has(state.personKey)) {
        seenViolationKeys.add(state.personKey);
        const name = entries[state.index]?.staffName || 'Nhân sự';
        violations.push(
          `${name} vượt hạn mức ${limit} giờ${monthLabel ? ` tháng ${monthLabel}` : ''}: đã trực ${summary.existingHours}h + báo cáo này ${summary.currentHours}h = ${summary.totalHours}h (vượt ${summary.overBy}h).`
        );
      }
    }
  }

  const fieldErrors = rowStates
    .filter(s => s.blockingErrors.length > 0)
    .map(s => `Dòng thêm giờ #${s.index + 1}: ${s.blockingErrors.join(', ')}.`);

  return {
    valid: fieldErrors.length === 0 && violations.length === 0,
    rowStates,
    personTotals,
    fieldErrors,
    violations
  };
}
