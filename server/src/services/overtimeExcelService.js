const ExcelJS = require('exceljs');
const {
  formatDateVN,
  roundHours,
  normalizeOvertimeEntry,
  calculateOvertimeHours,
  resolvePersonKey
} = require('../utils/overtimeUtils');

const TITLE_PREFIX_RE = /^(?:(?:thạc\s*sĩ|thạc\s*sỹ|bác\s*sĩ|bác\s*sỹ|điều\s*dưỡng|kỹ\s*thuật\s*viên|dược\s*sĩ|y\s*sĩ|nữ\s*hộ\s*sinh|cử\s*nhân|ths|bs\.?\s*ck\s*[12i]+|ck\s*[12i]+|bs|đd|dd|cn|ktv|ys|ds|nhs)\.?\s+)+/i;

function stripStaffTitlePrefix(name) {
  return String(name || '')
    .trim()
    .replace(TITLE_PREFIX_RE, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanWorkRemainder(text) {
  let out = String(text || '')
    .replace(/[+,;]+/g, ' ')
    .replace(/\(\s*(?:từ|tu)\s*\)/gi, ' ')
    .replace(/(?:^|[\s(.])(?:từ|tu)(?=$|[\s).,;:])/gi, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/^[\s\-–—:,;+./)]+|[\s\-–—:,;+./(]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove stray unbalanced leading/trailing parenthesis
  const opens = (out.match(/\(/g) || []).length;
  const closes = (out.match(/\)/g) || []).length;
  if (opens > closes) out = out.replace(/\(\s*$/, '').trim();
  if (closes > opens) out = out.replace(/^\s*\)/, '').trim();
  return out.replace(/^[\s\-–—:,;+./]+|[\s\-–—:,;+./]+$/g, '').trim();
}

/**
 * Extracts one or more time ranges from Vietnamese free-text overtime strings:
 * e.g. "4h( 7h-11h)", "4 giờ ( 17 giờ _ 21 giờ )", "07 -11H", "18-22h",
 * "KSK (11h-12h, 17h-18h)", "5h MLT (18h-21h, 01h-3h)", "7-11".
 */
function parseAllEmbeddedTimeRanges(text) {
  if (typeof text !== 'string' || !text.trim()) return { ranges: [], remainder: '' };
  const raw = text.trim();

  // Case 1: entire string is a bare numeric range like "7-11" or "13 - 17"
  const bareMatch = /^(\d{1,2})\s*[-–—~_]\s*(\d{1,2})$/.exec(raw);
  if (bareMatch) {
    const sh = Number(bareMatch[1]);
    const eh = Number(bareMatch[2]);
    if (sh >= 0 && sh <= 23 && eh >= 0 && eh <= 23 && sh !== eh) {
      const startTime = `${String(sh).padStart(2, '0')}:00`;
      const endTime = `${String(eh).padStart(2, '0')}:00`;
      const hours = calculateOvertimeHours(startTime, endTime);
      if (hours !== null) {
        return { ranges: [{ startTime, endTime, hours }], remainder: '' };
      }
    }
  }

  // Case 2: one or more ranges where at least one endpoint has a time unit (:, ., h, g, giờ, gio).
  // Minutes MUST attach directly to the unit with NO whitespace so "2h 10h-12h" never parses as "02:10-12:00",
  // and trailing "p"/"h" on minutes requires a non-letter boundary so "10h phụ" never strips "p" from "phụ".
  const ep = '(\\d{1,2})(?:(?:(:|\\.|h|g)(\\d{2})?(?:(?:phút|ph|p|h)(?![a-zA-ZÀ-ỹ]))?)|(?:\\s*(giờ|gio)(?![a-zA-ZÀ-ỹ])))?';
  const rangeRe = new RegExp(`(?:^|[^\\d])${ep}\\s*(?:[-–—~_]|đến|den|to)\\s*${ep}(?=$|[^\\d])`, 'gi');
  const ranges = [];
  let remainder = raw;
  let match;

  while ((match = rangeRe.exec(raw)) !== null) {
    const sh = Number(match[1]);
    const u1 = match[2] || match[4] || '';
    const smStr = match[3] || '';
    const eh = Number(match[5]);
    const u2 = match[6] || match[8] || '';
    const emStr = match[7] || '';

    if (!u1 && !u2) continue; // Ignore non-time ranges such as "20-30 tuổi"
    // Only allow dot as HH.MM when BOTH endpoints use dot with 2-digit minutes (e.g. 07.30-10.30),
    // preventing dates like "21.11-2h" from being misparsed as 21:11-02:00.
    if ((u1 === '.' || u2 === '.') && !(u1 === '.' && u2 === '.' && smStr.length === 2 && emStr.length === 2)) continue;

    const sm = smStr ? Number(smStr) : 0;
    const em = emStr ? Number(emStr) : 0;
    if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) continue;

    const startTime = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
    const endTime = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
    const hours = calculateOvertimeHours(startTime, endTime);
    if (hours === null) continue;

    ranges.push({ startTime, endTime, hours });
    const token = match[0].replace(/^[^\d]/, '');
    remainder = remainder.replace(token, ' ');
  }

  if (ranges.length === 0) return { ranges: [], remainder: '' };

  // Clean out leading/trailing summary duration like "4 giờ (...)", ":8h", "(3h)", or "từ "
  remainder = remainder
    .replace(/(?:^|[\s(:])\d+(?:[.,]\d+)?\s*(?:giờ|gio|h|g)(?=$|[\s),.\-–—:;])/gi, ' ');
  return { ranges, remainder: cleanWorkRemainder(remainder) };
}

function parseEmbeddedTimeRange(text) {
  const { ranges, remainder } = parseAllEmbeddedTimeRanges(text);
  if (ranges.length === 0) return null;
  return { ...ranges[0], remainder };
}

/**
 * Extracts duration when no start–end range is present:
 * e.g. "2 giờ", "02 giờ - Khám tai", "04h00", "2 giờ( phụ khám bệnh sáng)",
 * "3g MLT", "8H", "CVBP 2h", "7".
 */
function parseLeadingDuration(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const raw = text.trim();

  // 1. Duration written as HHhMM (e.g. "04h00", "02h30", "04g00 - Khám")
  const hhmmDur = /^(\d{1,2})\s*(?:h|g)\s*(\d{2})(?=$|[\s(\-–—:,;./])(.*)$/i.exec(raw);
  if (hhmmDur) {
    const h = Number(hhmmDur[1]);
    const m = Number(hhmmDur[2]);
    if (h >= 0 && h <= 24 && m >= 0 && m <= 59) {
      const hours = roundHours(h + m / 60);
      if (hours > 0 && hours <= 24) {
        return { hours, remainder: cleanWorkRemainder(hhmmDur[3]) };
      }
    }
  }

  // 2. Leading numeric duration with Unicode-safe boundary: "2 giờ", "4h phụ trực", "3g MLT", "2 giờ( phụ khám)"
  const leading = /^(\d+(?:[.,]\d+)?)\s*(?:giờ|gio|h|g)(?=$|[\s(\-–—:,;./])(.*)$/i.exec(raw);
  if (leading) {
    const hours = roundHours(Number(leading[1].replace(',', '.')));
    if (Number.isFinite(hours) && hours > 0 && hours <= 24) {
      return { hours, remainder: cleanWorkRemainder(leading[2]) };
    }
  }

  // 3. Embedded/trailing duration: "CVBP 2h", "MLT 3 giờ"
  const anywhere = /(?:^|[\s(\-–—:,;])(\d+(?:[.,]\d+)?)\s*(?:giờ|gio|h|g)(?=$|[\s)\-–—:,;./])/i.exec(raw);
  if (anywhere) {
    const hours = roundHours(Number(anywhere[1].replace(',', '.')));
    if (Number.isFinite(hours) && hours > 0 && hours <= 24) {
      const remainder = cleanWorkRemainder(raw.replace(anywhere[0], ' '));
      return { hours, remainder };
    }
  }

  // 4. Bare number representing hours (e.g. "7", "4.5")
  const bareNum = /^(\d+(?:[.,]\d+)?)$/.exec(raw);
  if (bareNum) {
    const hours = roundHours(Number(bareNum[1].replace(',', '.')));
    if (Number.isFinite(hours) && hours > 0 && hours <= 24) {
      return { hours, remainder: '' };
    }
  }

  return null;
}

/**
 * Normalizes a raw report overtime item into one or more display/export entries.
 * Multi-range strings like "5h MLT (18h-21h, 01h-3h)" expand into separate shift entries on the same date.
 */
function expandOvertimeEntry(rawItem, context = {}) {
  const normalized = normalizeOvertimeEntry(rawItem, context);
  if (!normalized) return [];

  // Re-resolve staff directory match if raw staffName had a title prefix ("BS Lương Đình Thắng")
  let staffName = normalized.staffName;
  let certificate = normalized.certificate;
  let staffId = normalized.staffId;
  const strippedName = stripStaffTitlePrefix(staffName);
  const staffDirectory = context.staffDirectory || [];

  if (staffDirectory.length > 0) {
    const exactMatch = staffDirectory.find(s =>
      String(s.full_name || s.name || '').trim().toLowerCase() === staffName.toLowerCase()
    );
    if (exactMatch) {
      staffName = exactMatch.full_name || exactMatch.name || staffName;
      certificate = certificate || exactMatch.certificate || '';
      staffId = staffId ?? exactMatch.id ?? null;
    } else if (strippedName && strippedName.toLowerCase() !== staffName.toLowerCase()) {
      const matched = staffDirectory.find(s =>
        String(s.full_name || s.name || '').trim().toLowerCase() === strippedName.toLowerCase()
      );
      if (matched) {
        staffName = matched.full_name || matched.name || strippedName;
        certificate = certificate || matched.certificate || '';
        staffId = staffId ?? matched.id ?? null;
      } else {
        staffName = strippedName;
      }
    }
  }

  const baseEntry = {
    ...normalized,
    staffId,
    staffName,
    certificate,
    rawTime: String(rawItem?.time || normalized.time || '').trim()
  };

  if (!normalized.isLegacyText || !normalized.time) {
    return [baseEntry];
  }

  const { ranges, remainder } = parseAllEmbeddedTimeRanges(normalized.time);
  if (ranges.length > 0) {
    const workContent = normalized.workContent || remainder;
    return ranges.map(r => ({
      ...baseEntry,
      startTime: r.startTime,
      endTime: r.endTime,
      hours: r.hours,
      workContent
    }));
  }

  const duration = parseLeadingDuration(normalized.time);
  if (duration) {
    return [{
      ...baseEntry,
      hours: duration.hours,
      workContent: normalized.workContent || duration.remainder
    }];
  }

  return [baseEntry];
}

function enrichOvertimeEntry(rawItem, context = {}) {
  const list = expandOvertimeEntry(rawItem, context);
  return list[0] || null;
}

function resolveCanonicalPersonKey(entry, staffDirectory = []) {
  return resolvePersonKey(entry, staffDirectory);
}

const UNIT_SHORT_LABELS = {
  lck: 'Khoa LCK',
  xn: 'Khoa Xét nghiệm',
  cdha: 'Khoa CĐHA',
  hscc_tnt: 'Khoa HSCC - TNT',
  noi: 'Khoa Nội',
  nhi: 'Khoa Nhi',
  nhiem: 'Khoa Nhiễm',
  san: 'Khoa Sản',
  yhct_phcn: 'Khoa YHCT - PHCN',
  ngoai_th: 'Khoa Ngoại TH',
  ctch: 'Khoa CTCH',
  gmhs: 'Khoa GMHS',
  admin: 'P. KHNV',
  khnv: 'P. KHNV'
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FF000000' } },
  left: { style: 'thin', color: { argb: 'FF000000' } },
  bottom: { style: 'thin', color: { argb: 'FF000000' } },
  right: { style: 'thin', color: { argb: 'FF000000' } }
};

function formatHHhMM(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm.trim();
  return `${m[1].padStart(2, '0')}h${m[2]}`;
}

function formatC08Hours(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '';
  const rounded = roundHours(Number(hours));
  const totalMinutes = Math.round(rounded * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const hStr = String(h).padStart(2, '0');
  return m === 0 ? `${hStr}h` : `${hStr}h${String(m).padStart(2, '0')}`;
}

function formatVietnameseFullDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || '').trim());
  if (!m) return `Ngày ...... tháng ...... năm ......`;
  return `Ngày ${m[3]} tháng ${m[2]} năm ${m[1]}`;
}

function buildDepartmentHeaderLabel(departmentCode, departmentName) {
  const code = String(departmentCode || '').trim().toLowerCase();
  if (code === 'admin' || code === 'khnv') return 'PHÒNG: KHNV';
  const rawName = String(departmentName || code || '').trim();
  const stripped = rawName.replace(/^khoa\s+/i, '').trim();
  return `KHOA: ${(stripped || rawName).toUpperCase()}`;
}

function buildUnitColumnLabel(departmentCode, departmentName) {
  const code = String(departmentCode || '').trim().toLowerCase();
  return UNIT_SHORT_LABELS[code] || departmentName || code;
}

function cloneThinBorder() {
  return {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } }
  };
}

function applyRowBorders(worksheet, rowNumber, fromCol = 1, toCol = 8) {
  const row = worksheet.getRow(rowNumber);
  for (let col = fromCol; col <= toCol; col++) {
    const cell = row.getCell(col);
    if (cell.value === undefined) cell.value = '';
    cell.border = cloneThinBorder();
  }
}

function estimateWrappedLines(text, charsPerLine = 32) {
  if (!text) return 1;
  return String(text)
    .split(/\r?\n/)
    .reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);
}

function renderPersonC08Block(worksheet, startRow, person, options) {
  const { departmentCode, departmentName, exportDate } = options;
  const fontBase = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };

  // Row +0: TRUNG TÂM Y TẾ KV BÌNH LONG | Mẫu số : C08-HD
  worksheet.mergeCells(startRow, 1, startRow, 3);
  const orgCell = worksheet.getCell(startRow, 1);
  orgCell.value = 'TRUNG TÂM Y TẾ KV BÌNH LONG';
  orgCell.font = { ...fontBase, bold: true };
  orgCell.alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells(startRow, 7, startRow, 8);
  const formNoCell = worksheet.getCell(startRow, 7);
  formNoCell.value = 'Mẫu số : C08-HD';
  formNoCell.font = { ...fontBase, bold: false, italic: true };
  formNoCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow).height = 20;

  // Row +1: KHOA: ... / PHÒNG: ...
  worksheet.mergeCells(startRow + 1, 1, startRow + 1, 3);
  const deptCell = worksheet.getCell(startRow + 1, 1);
  deptCell.value = buildDepartmentHeaderLabel(departmentCode, departmentName);
  deptCell.font = { ...fontBase, bold: true };
  deptCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  worksheet.getRow(startRow + 1).height = 20;

  // Row +2: blank
  worksheet.getRow(startRow + 2).height = 12;

  // Row +3: GIẤY BÁO LÀM THÊM GIỜ
  worksheet.mergeCells(startRow + 3, 1, startRow + 3, 8);
  const titleCell = worksheet.getCell(startRow + 3, 1);
  titleCell.value = 'GIẤY BÁO LÀM THÊM GIỜ';
  titleCell.font = { ...fontBase, size: 14, bold: true };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow + 3).height = 24;

  // Row +4: Ngày DD tháng MM năm YYYY
  worksheet.mergeCells(startRow + 4, 1, startRow + 4, 8);
  const dateCell = worksheet.getCell(startRow + 4, 1);
  dateCell.value = formatVietnameseFullDate(exportDate);
  dateCell.font = { ...fontBase, italic: true };
  dateCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow + 4).height = 20;

  // Row +5: blank
  worksheet.getRow(startRow + 5).height = 10;

  // Row +6 & +7: Table headers
  const h1 = startRow + 6;
  const h2 = startRow + 7;
  const h3 = startRow + 8;

  const topHeaders = [
    [1, 'STT'],
    [2, 'Họ và tên'],
    [3, 'Đơn vị'],
    [4, 'Ngày tháng'],
    [5, 'Nội dung công việc']
  ];
  for (const [col, label] of topHeaders) {
    worksheet.mergeCells(h1, col, h2, col);
    const cell = worksheet.getCell(h1, col);
    cell.value = label;
    cell.font = { ...fontBase, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  worksheet.mergeCells(h1, 6, h1, 8);
  const groupCell = worksheet.getCell(h1, 6);
  groupCell.value = 'Thời gian làm thêm';
  groupCell.font = { ...fontBase, bold: true };
  groupCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  const subHeaders = [
    [6, 'Từ giờ'],
    [7, 'Đến giờ'],
    [8, 'Tổng số giờ']
  ];
  for (const [col, label] of subHeaders) {
    const cell = worksheet.getCell(h2, col);
    cell.value = label;
    cell.font = { ...fontBase, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  applyRowBorders(worksheet, h1);
  applyRowBorders(worksheet, h2);
  worksheet.getRow(h1).height = 22;
  worksheet.getRow(h2).height = 24;

  // Row +8: A | B | C | D | E | 1 | 2 | 3
  const colCodes = ['A', 'B', 'C', 'D', 'E', '1', '2', '3'];
  colCodes.forEach((code, idx) => {
    const cell = worksheet.getCell(h3, idx + 1);
    cell.value = code;
    cell.font = { ...fontBase, size: 10, italic: false };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  applyRowBorders(worksheet, h3);
  worksheet.getRow(h3).height = 19;

  // Data rows
  const entries = [...(person.entries || [])].sort((a, b) =>
    String(a.reportDate || '').localeCompare(String(b.reportDate || '')) ||
    String(a.startTime || '').localeCompare(String(b.startTime || ''))
  );

  const dataStart = startRow + 9;
  const dataEnd = dataStart + Math.max(entries.length, 1) - 1;
  const unitLabel = buildUnitColumnLabel(departmentCode, departmentName);

  // Assign STT grouped by date (same date => same STT and vertically merged STT + Date)
  let dateCounter = 0;
  let prevDate = null;
  const dateSpans = [];
  const workSpans = [];

  entries.forEach((entry, idx) => {
    const rowNum = dataStart + idx;
    const entryDate = String(entry.reportDate || '');
    const workText = String(entry.workContent || '').trim();

    if (entryDate !== prevDate) {
      dateCounter += 1;
      dateSpans.push({ startRow: rowNum, endRow: rowNum, stt: dateCounter, dateText: formatDateVN(entryDate) });
      prevDate = entryDate;
    } else {
      dateSpans[dateSpans.length - 1].endRow = rowNum;
    }

    if (
      workSpans.length > 0 &&
      workText &&
      workSpans[workSpans.length - 1].text === workText &&
      workSpans[workSpans.length - 1].endRow === rowNum - 1
    ) {
      workSpans[workSpans.length - 1].endRow = rowNum;
    } else {
      workSpans.push({ startRow: rowNum, endRow: rowNum, text: workText });
    }

    const row = worksheet.getRow(rowNum);
    row.getCell(1).value = dateCounter;
    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

    row.getCell(2).value = idx === 0 ? person.staffName : '';
    row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    row.getCell(3).value = idx === 0 ? unitLabel : '';
    row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    row.getCell(4).value = formatDateVN(entryDate);
    row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };

    row.getCell(5).value = workText;
    row.getCell(5).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    const fromVal = entry.startTime ? formatHHhMM(entry.startTime) : '';
    const toVal = entry.endTime ? formatHHhMM(entry.endTime) : '';
    const hoursVal = entry.hours !== null && entry.hours !== undefined
      ? formatC08Hours(entry.hours)
      : (entry.rawTime || '');

    row.getCell(6).value = fromVal;
    row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };

    row.getCell(7).value = toVal;
    row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };

    row.getCell(8).value = hoursVal;
    row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };

    for (let c = 1; c <= 8; c++) {
      row.getCell(c).font = fontBase;
    }
    applyRowBorders(worksheet, rowNum);
    row.height = Math.max(22, estimateWrappedLines(workText, 30) * 16);
  });

  // Merge B (Name) and C (Unit) across all rows of this person
  if (dataEnd > dataStart) {
    worksheet.mergeCells(dataStart, 2, dataEnd, 2);
    worksheet.mergeCells(dataStart, 3, dataEnd, 3);
  }

  // Merge STT (A) and Date (D) for multi-shift same-day rows
  for (const span of dateSpans) {
    if (span.endRow > span.startRow) {
      worksheet.mergeCells(span.startRow, 1, span.endRow, 1);
      worksheet.mergeCells(span.startRow, 4, span.endRow, 4);
    }
  }

  // Merge consecutive identical work content cells in E (matching sample C08-HD)
  for (const span of workSpans) {
    if (span.text && span.endRow > span.startRow) {
      worksheet.mergeCells(span.startRow, 5, span.endRow, 5);
      // Rebalance row height when long work content spans multiple merged rows
      const neededTotalHeight = Math.max(22, estimateWrappedLines(span.text, 30) * 16);
      const count = span.endRow - span.startRow + 1;
      const perRow = Math.max(22, Math.ceil(neededTotalHeight / count));
      for (let r = span.startRow; r <= span.endRow; r++) {
        worksheet.getRow(r).height = perRow;
      }
    }
  }

  // Total row
  const totalRow = dataEnd + 1;
  worksheet.mergeCells(totalRow, 1, totalRow, 4);
  const totalLabel = worksheet.getCell(totalRow, 1);
  totalLabel.value = 'Tổng cộng';
  totalLabel.font = { ...fontBase, bold: true };
  totalLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  const totalHoursCell = worksheet.getCell(totalRow, 8);
  const summedHours = entries.reduce((acc, e) => acc + (Number(e.hours) || 0), 0);
  totalHoursCell.value = formatC08Hours(summedHours);
  totalHoursCell.font = { ...fontBase, bold: true };
  totalHoursCell.alignment = { horizontal: 'center', vertical: 'middle' };
  for (let c = 5; c <= 7; c++) {
    const emptyCell = worksheet.getCell(totalRow, c);
    emptyCell.value = '';
    emptyCell.font = fontBase;
  }
  applyRowBorders(worksheet, totalRow);
  worksheet.getRow(totalRow).height = 23;

  // Signature rows (NO borders, exact layout of C08-HD sample)
  return renderC08SignatureBlock(worksheet, totalRow + 1, fontBase);
}

function renderC08HeaderAndTableHead(worksheet, startRow, options, fontBase) {
  const { departmentCode, departmentName, exportDate } = options;

  // Row +0: TRUNG TÂM Y TẾ KV BÌNH LONG | Mẫu số : C08-HD
  worksheet.mergeCells(startRow, 1, startRow, 3);
  const orgCell = worksheet.getCell(startRow, 1);
  orgCell.value = 'TRUNG TÂM Y TẾ KV BÌNH LONG';
  orgCell.font = { ...fontBase, bold: true };
  orgCell.alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells(startRow, 7, startRow, 8);
  const formNoCell = worksheet.getCell(startRow, 7);
  formNoCell.value = 'Mẫu số : C08-HD';
  formNoCell.font = { ...fontBase, bold: false, italic: true };
  formNoCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow).height = 20;

  // Row +1: KHOA: ... / PHÒNG: ...
  worksheet.mergeCells(startRow + 1, 1, startRow + 1, 3);
  const deptCell = worksheet.getCell(startRow + 1, 1);
  deptCell.value = buildDepartmentHeaderLabel(departmentCode, departmentName);
  deptCell.font = { ...fontBase, bold: true };
  deptCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  worksheet.getRow(startRow + 1).height = 20;

  // Row +2: blank
  worksheet.getRow(startRow + 2).height = 12;

  // Row +3: GIẤY BÁO LÀM THÊM GIỜ
  worksheet.mergeCells(startRow + 3, 1, startRow + 3, 8);
  const titleCell = worksheet.getCell(startRow + 3, 1);
  titleCell.value = 'GIẤY BÁO LÀM THÊM GIỜ';
  titleCell.font = { ...fontBase, size: 14, bold: true };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow + 3).height = 24;

  // Row +4: Ngày DD tháng MM năm YYYY
  worksheet.mergeCells(startRow + 4, 1, startRow + 4, 8);
  const dateCell = worksheet.getCell(startRow + 4, 1);
  dateCell.value = formatVietnameseFullDate(exportDate);
  dateCell.font = { ...fontBase, italic: true };
  dateCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(startRow + 4).height = 20;

  // Row +5: blank
  worksheet.getRow(startRow + 5).height = 10;

  // Row +6 & +7: Table headers
  const h1 = startRow + 6;
  const h2 = startRow + 7;
  const h3 = startRow + 8;

  const topHeaders = [
    [1, 'STT'],
    [2, 'Họ và tên'],
    [3, 'Đơn vị'],
    [4, 'Ngày tháng'],
    [5, 'Nội dung công việc']
  ];
  for (const [col, label] of topHeaders) {
    worksheet.mergeCells(h1, col, h2, col);
    const cell = worksheet.getCell(h1, col);
    cell.value = label;
    cell.font = { ...fontBase, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  worksheet.mergeCells(h1, 6, h1, 8);
  const groupCell = worksheet.getCell(h1, 6);
  groupCell.value = 'Thời gian làm thêm';
  groupCell.font = { ...fontBase, bold: true };
  groupCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  for (const [col, label] of [[6, 'Từ giờ'], [7, 'Đến giờ'], [8, 'Tổng số giờ']]) {
    const cell = worksheet.getCell(h2, col);
    cell.value = label;
    cell.font = { ...fontBase, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  applyRowBorders(worksheet, h1);
  applyRowBorders(worksheet, h2);
  worksheet.getRow(h1).height = 22;
  worksheet.getRow(h2).height = 24;

  // Row +8: A | B | C | D | E | 1 | 2 | 3
  ['A', 'B', 'C', 'D', 'E', '1', '2', '3'].forEach((code, idx) => {
    const cell = worksheet.getCell(h3, idx + 1);
    cell.value = code;
    cell.font = { ...fontBase, size: 10, italic: false };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  applyRowBorders(worksheet, h3);
  worksheet.getRow(h3).height = 19;

  return startRow + 9;
}

function renderC08SignatureBlock(worksheet, sig1, fontBase) {
  const sig2 = sig1 + 1;
  const sig3 = sig1 + 2;

  worksheet.mergeCells(sig1, 1, sig1, 2);
  const s1 = worksheet.getCell(sig1, 1);
  s1.value = 'Người lập bảng';
  s1.font = { ...fontBase, bold: true };
  s1.alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells(sig1, 3, sig1, 5);
  const s2 = worksheet.getCell(sig1, 3);
  s2.value = 'Xác nhận';
  s2.font = { ...fontBase, bold: true };
  s2.alignment = { horizontal: 'center', vertical: 'middle' };

  worksheet.mergeCells(sig1, 6, sig1, 8);
  const s3 = worksheet.getCell(sig1, 6);
  s3.value = 'Thủ trưởng đơn vị';
  s3.font = { ...fontBase, bold: true };
  s3.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(sig1).height = 20;

  worksheet.mergeCells(sig2, 3, sig2, 5);
  const s2Sub1 = worksheet.getCell(sig2, 3);
  s2Sub1.value = '(của bộ phận, phòng ban';
  s2Sub1.font = { ...fontBase, italic: true };
  s2Sub1.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(sig2).height = 18;

  worksheet.mergeCells(sig3, 3, sig3, 5);
  const s2Sub2 = worksheet.getCell(sig3, 3);
  s2Sub2.value = 'có người làm thêm)';
  s2Sub2.font = { ...fontBase, italic: true };
  s2Sub2.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(sig3).height = 18;

  return sig3;
}

/**
 * Renders ONE consolidated C08-HD table for a single day of a department,
 * listing every staff member sequentially (STT 1, 2, 3...) and summing total department hours.
 * If one person has multiple shifts on that day, their STT/Name/Unit/Date cells merge vertically.
 */
function renderDailyDepartmentC08Block(worksheet, startRow, people, options) {
  const { departmentCode, departmentName } = options;
  const fontBase = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
  const unitLabel = buildUnitColumnLabel(departmentCode, departmentName);

  const dataStart = renderC08HeaderAndTableHead(worksheet, startRow, options, fontBase);
  let cursorRow = dataStart;
  let grandTotalHours = 0;

  people.forEach((person, personIdx) => {
    const entries = [...(person.entries || [])].sort((a, b) =>
      String(a.reportDate || '').localeCompare(String(b.reportDate || '')) ||
      String(a.startTime || '').localeCompare(String(b.startTime || ''))
    );
    if (entries.length === 0) return;

    const personStart = cursorRow;
    const workSpans = [];

    entries.forEach((entry, idx) => {
      const rowNum = cursorRow++;
      const workText = String(entry.workContent || '').trim();
      const entryDate = String(entry.reportDate || '');

      if (
        workSpans.length > 0 &&
        workText &&
        workSpans[workSpans.length - 1].text === workText &&
        workSpans[workSpans.length - 1].endRow === rowNum - 1
      ) {
        workSpans[workSpans.length - 1].endRow = rowNum;
      } else {
        workSpans.push({ startRow: rowNum, endRow: rowNum, text: workText });
      }

      const row = worksheet.getRow(rowNum);
      row.getCell(1).value = idx === 0 ? personIdx + 1 : '';
      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

      row.getCell(2).value = idx === 0 ? person.staffName : '';
      row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      row.getCell(3).value = idx === 0 ? unitLabel : '';
      row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

      row.getCell(4).value = idx === 0 ? formatDateVN(entryDate) : '';
      row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };

      row.getCell(5).value = workText;
      row.getCell(5).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      const fromVal = entry.startTime ? formatHHhMM(entry.startTime) : '';
      const toVal = entry.endTime ? formatHHhMM(entry.endTime) : '';
      const hoursVal = entry.hours !== null && entry.hours !== undefined
        ? formatC08Hours(entry.hours)
        : (entry.rawTime || '');

      if (entry.hours !== null && entry.hours !== undefined) {
        grandTotalHours = roundHours(grandTotalHours + Number(entry.hours));
      }

      row.getCell(6).value = fromVal;
      row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };

      row.getCell(7).value = toVal;
      row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };

      row.getCell(8).value = hoursVal;
      row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };

      for (let c = 1; c <= 8; c++) row.getCell(c).font = fontBase;
      applyRowBorders(worksheet, rowNum);
      row.height = Math.max(22, estimateWrappedLines(workText, 30) * 16);
    });

    const personEnd = cursorRow - 1;
    if (personEnd > personStart) {
      worksheet.mergeCells(personStart, 1, personEnd, 1);
      worksheet.mergeCells(personStart, 2, personEnd, 2);
      worksheet.mergeCells(personStart, 3, personEnd, 3);
      worksheet.mergeCells(personStart, 4, personEnd, 4);
    }

    for (const span of workSpans) {
      if (span.text && span.endRow > span.startRow) {
        worksheet.mergeCells(span.startRow, 5, span.endRow, 5);
        const needed = Math.max(22, estimateWrappedLines(span.text, 30) * 16);
        const perRow = Math.max(22, Math.ceil(needed / (span.endRow - span.startRow + 1)));
        for (let r = span.startRow; r <= span.endRow; r++) {
          worksheet.getRow(r).height = perRow;
        }
      }
    }
  });

  // Total row for the entire department on this day
  const totalRow = cursorRow;
  worksheet.mergeCells(totalRow, 1, totalRow, 4);
  const totalLabel = worksheet.getCell(totalRow, 1);
  totalLabel.value = 'Tổng cộng';
  totalLabel.font = { ...fontBase, bold: true };
  totalLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  for (let c = 5; c <= 7; c++) {
    const emptyCell = worksheet.getCell(totalRow, c);
    emptyCell.value = '';
    emptyCell.font = fontBase;
  }

  const totalHoursCell = worksheet.getCell(totalRow, 8);
  totalHoursCell.value = formatC08Hours(grandTotalHours);
  totalHoursCell.font = { ...fontBase, bold: true };
  totalHoursCell.alignment = { horizontal: 'center', vertical: 'middle' };
  applyRowBorders(worksheet, totalRow);
  worksheet.getRow(totalRow).height = 23;

  return renderC08SignatureBlock(worksheet, totalRow + 1, fontBase);
}

function configureWorksheet(worksheet) {
  worksheet.columns = [
    { key: 'stt', width: 6 },
    { key: 'name', width: 23 },
    { key: 'unit', width: 16 },
    { key: 'date', width: 13 },
    { key: 'work', width: 34 },
    { key: 'from', width: 10 },
    { key: 'to', width: 10 },
    { key: 'total', width: 13 }
  ];
  worksheet.views = [{ showGridLines: true }];
  worksheet.pageSetup = {
    paperSize: 9, // A4
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.45,
      right: 0.45,
      top: 0.5,
      bottom: 0.5,
      header: 0.2,
      footer: 0.2
    }
  };
}

function sanitizeSheetName(name) {
  return String(name || 'C08-HD')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'C08-HD';
}

/**
 * Generates an Excel workbook strictly following Mẫu số : C08-HD.
 * - mode === 'daily': ONE consolidated C08-HD table per department listing all staff of that day with department total.
 * - mode === 'monthly' | 'range': ONE complete C08-HD form block per person stacked vertically (matching sample C08-HD).
 */
async function generateOvertimeC08Workbook(departmentGroups = [], options = {}) {
  const { exportDate = '', mode = 'monthly' } = options;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TTYT Khu Vực Bình Long - Hệ thống Báo cáo Giao ban';
  workbook.created = new Date();

  const nonEmpty = departmentGroups.filter(g => Array.isArray(g.people) && g.people.length > 0);
  const groupsToRender = nonEmpty.length > 0
    ? nonEmpty
    : [{
        departmentCode: options.departmentCode || 'all',
        departmentName: options.departmentName || 'Chưa có dữ liệu',
        people: []
      }];

  const usedNames = new Set();

  for (const group of groupsToRender) {
    let sheetName = groupsToRender.length === 1
      ? 'Trang tính1'
      : sanitizeSheetName(buildUnitColumnLabel(group.departmentCode, group.departmentName));
    let suffix = 2;
    while (usedNames.has(sheetName)) {
      sheetName = sanitizeSheetName(`${sheetName.slice(0, 27)} ${suffix++}`);
    }
    usedNames.add(sheetName);

    const worksheet = workbook.addWorksheet(sheetName);
    configureWorksheet(worksheet);

    if (group.people.length === 0) {
      renderPersonC08Block(worksheet, 1, {
        staffName: 'Không có nhân sự trực thêm giờ trong kỳ đã chọn',
        entries: [{ reportDate: exportDate, workContent: '', startTime: '', endTime: '', hours: 0 }]
      }, {
        departmentCode: group.departmentCode,
        departmentName: group.departmentName,
        exportDate
      });
      continue;
    }

    if (mode === 'daily') {
      renderDailyDepartmentC08Block(worksheet, 1, group.people, {
        departmentCode: group.departmentCode,
        departmentName: group.departmentName,
        exportDate
      });
      continue;
    }

    let cursorRow = 1;
    group.people.forEach((person, idx) => {
      const lastRow = renderPersonC08Block(worksheet, cursorRow, person, {
        departmentCode: group.departmentCode,
        departmentName: group.departmentName,
        exportDate
      });
      if (idx < group.people.length - 1) {
        // Keep 10 blank rows for signatures matching the C08-HD template spacing
        const spacerEnd = lastRow + 10;
        worksheet.getRow(spacerEnd).addPageBreak();
        cursorRow = spacerEnd + 1;
      }
    });
  }

  return workbook;
}

module.exports = {
  generateOvertimeC08Workbook,
  formatHHhMM,
  formatC08Hours,
  buildDepartmentHeaderLabel,
  buildUnitColumnLabel,
  stripStaffTitlePrefix,
  expandOvertimeEntry,
  enrichOvertimeEntry,
  parseAllEmbeddedTimeRanges,
  parseEmbeddedTimeRange,
  parseLeadingDuration,
  resolveCanonicalPersonKey
};
