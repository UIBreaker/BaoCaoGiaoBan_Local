const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  calculateOvertimeHours,
  parseLegacyTimeRange,
  resolvePersonKey,
  normalizeOvertimeEntry,
  computeMonthlyOvertimeUsage,
  validateMonthlyOvertimeQuota
} = require('./overtimeUtils');

test('calculateOvertimeHours handles daytime, fractional, overnight, and rejects invalid/zero ranges', () => {
  assert.equal(calculateOvertimeHours('17:00', '21:00'), 4);
  assert.equal(calculateOvertimeHours('17:30', '20:00'), 2.5);
  assert.equal(calculateOvertimeHours('21:00', '07:00'), 10);
  assert.equal(calculateOvertimeHours('22:30', '06:00'), 7.5);
  assert.equal(calculateOvertimeHours('17:00', '17:00'), null);
  assert.equal(calculateOvertimeHours('25:00', '21:00'), null);
  assert.equal(calculateOvertimeHours('', '21:00'), null);
});

test('parseLegacyTimeRange parses common Vietnamese free-text time ranges and leaves non-ranges as null', () => {
  assert.deepEqual(parseLegacyTimeRange('17h - 21h'), { startTime: '17:00', endTime: '21:00', hours: 4 });
  assert.deepEqual(parseLegacyTimeRange('7h30–11h30'), { startTime: '07:30', endTime: '11:30', hours: 4 });
  assert.deepEqual(parseLegacyTimeRange('21:00 - 07:00'), { startTime: '21:00', endTime: '07:00', hours: 10 });
  assert.equal(parseLegacyTimeRange('trực tăng cường ca đêm'), null);
});

test('resolvePersonKey aggregates 2-specialty staff by CCHN or normalized name, and separates distinct people with different CCHNs', () => {
  const staffDirectory = [
    { id: 1, full_name: 'BS. Nguyễn Văn An', department: 'noi', department_name: 'Khoa Nội', certificate: '3939/BP-CCHN' },
    { id: 2, full_name: 'BS. Nguyễn Văn An', department: 'hscc_tnt', department_name: 'Khoa HSCC', certificate: '3939/BP-CCHN' },
    { id: 3, full_name: 'ĐD. Trần Thị Bình', department: 'nhi', department_name: 'Khoa Nhi', certificate: '' },
    { id: 4, full_name: 'ĐD. Trần Thị Bình', department: 'nhiem', department_name: 'Khoa Nhiễm', certificate: '' },
    { id: 5, full_name: 'BS. Lê Minh', department: 'noi', department_name: 'Khoa Nội', certificate: '1111/BP-CCHN' },
    { id: 6, full_name: 'BS. Lê Minh', department: 'san', department_name: 'Khoa Sản', certificate: '2222/BP-CCHN' }
  ];

  // Same doctor across 2 specialties (same CCHN) -> same key
  const k1 = resolvePersonKey({ staffId: 1, staffName: 'BS. Nguyễn Văn An' }, staffDirectory);
  const k2 = resolvePersonKey({ staffId: 2, staffName: 'BS. Nguyễn Văn An' }, staffDirectory);
  assert.equal(k1, k2);
  assert.equal(k1, 'cert:3939BPCCHN');

  // Same nurse across 2 specialties (no CCHN, same name) -> same key (title prefix stripped)
  const k3 = resolvePersonKey({ staffId: 3, staffName: 'ĐD. Trần Thị Bình' }, staffDirectory);
  const k4 = resolvePersonKey({ staffId: 4, staffName: 'ĐD. Trần Thị Bình' }, staffDirectory);
  assert.equal(k3, k4);
  assert.equal(k3, 'name:trần thị bình');

  // Two different doctors with same name but different CCHNs -> distinct keys
  const k5 = resolvePersonKey({ staffId: 5, staffName: 'BS. Lê Minh' }, staffDirectory);
  const k6 = resolvePersonKey({ staffId: 6, staffName: 'BS. Lê Minh' }, staffDirectory);
  assert.notEqual(k5, k6);

  // Doctor vs Nurse with same stripped name and no CCHN -> distinct keys (must NOT merge!)
  const roleCollisionDir = [
    { id: 10, full_name: 'Bác sĩ mô phỏng NOI', position: 'Bác sĩ', department: 'noi', certificate: '' },
    { id: 11, full_name: 'Điều dưỡng mô phỏng NOI', position: 'Điều dưỡng', department: 'noi', certificate: '' }
  ];
  const kDoc = resolvePersonKey({ staffId: 10, staffName: 'Bác sĩ mô phỏng NOI' }, roleCollisionDir);
  const kNurse = resolvePersonKey({ staffId: 11, staffName: 'Điều dưỡng mô phỏng NOI' }, roleCollisionDir);
  assert.notEqual(kDoc, kNurse);
  assert.equal(kDoc, 'name:bác sĩ mô phỏng noi');
  assert.equal(kNurse, 'name:điều dưỡng mô phỏng noi');
});

test('20h monthly cap aggregates across 2 departments, excludes current edited report, and blocks > 20h', () => {
  const staffDirectory = [
    { id: 1, full_name: 'BS. Nguyễn Văn An', department: 'noi', department_name: 'Khoa Nội', certificate: '3939/BP-CCHN' },
    { id: 2, full_name: 'BS. Nguyễn Văn An', department: 'hscc_tnt', department_name: 'Khoa HSCC', certificate: '3939/BP-CCHN' }
  ];

  const existingReports = [
    {
      department_code: 'noi',
      department_name: 'Khoa Nội',
      report_date: '2026-12-05',
      overtime_staff: JSON.stringify([
        { staffId: 1, staffName: 'BS. Nguyễn Văn An', startTime: '07:00', endTime: '17:00', hours: 10, time: '07:00 - 17:00' }
      ])
    },
    {
      department_code: 'hscc_tnt',
      department_name: 'Khoa HSCC',
      report_date: '2026-12-10',
      // Legacy text format still counts towards 20h cap!
      overtime_staff: JSON.stringify([
        { staffName: 'BS. Nguyễn Văn An', time: '17h - 23h' }
      ])
    },
    {
      department_code: 'noi',
      department_name: 'Khoa Nội',
      report_date: '2026-12-20',
      // Current day being edited — must be excluded to avoid double counting
      overtime_staff: JSON.stringify([
        { staffId: 1, staffName: 'BS. Nguyễn Văn An', startTime: '17:00', endTime: '21:00', hours: 4 }
      ])
    }
  ];

  const usage = computeMonthlyOvertimeUsage(existingReports, staffDirectory, {
    excludeDepartmentCode: 'noi',
    excludeReportDate: '2026-12-20'
  });

  // 10h (Noi) + 6h (HSCC legacy text) = 16h
  assert.equal(usage['cert:3939BPCCHN'].hours, 16);

  // Adding 4h -> 20h exactly -> allowed
  const okEntries = [
    normalizeOvertimeEntry(
      { staffId: 1, staffName: 'BS. Nguyễn Văn An', workContent: 'Trực tăng cường', startTime: '17:00', endTime: '21:00' },
      { reportDate: '2026-12-20', defaultDepartmentCode: 'noi', staffDirectory }
    )
  ];
  const okResult = validateMonthlyOvertimeQuota(okEntries, usage, staffDirectory, { monthLabel: '12/2026' });
  assert.equal(okResult.valid, true);
  assert.equal(okResult.violations.length, 0);

  // Adding 5h -> 21h -> blocked!
  const badEntries = [
    normalizeOvertimeEntry(
      { staffId: 2, staffName: 'BS. Nguyễn Văn An', workContent: 'Trực tăng cường', startTime: '17:00', endTime: '22:00' },
      { reportDate: '2026-12-20', defaultDepartmentCode: 'noi', staffDirectory }
    )
  ];
  const badResult = validateMonthlyOvertimeQuota(badEntries, usage, staffDirectory, { monthLabel: '12/2026' });
  assert.equal(badResult.valid, false);
  assert.equal(badResult.violations.length, 1);
  assert.equal(badResult.violations[0].totalHours, 21);
  assert.equal(badResult.violations[0].overBy, 1);
});

test('unparseable legacy text row is preserved safely without throwing false validation error', () => {
  const entry = normalizeOvertimeEntry(
    { staffName: 'BS. Cũ', time: 'Tăng cường theo phân công' },
    { reportDate: '2026-12-01', defaultDepartmentCode: 'noi', defaultDepartmentName: 'Khoa Nội' }
  );
  assert.equal(entry.isLegacyText, true);
  assert.equal(entry.hours, null);
  assert.equal(entry.time, 'Tăng cường theo phân công');
  const check = validateMonthlyOvertimeQuota([entry], {}, []);
  assert.equal(check.valid, true);
});

test('validateMonthlyOvertimeQuota rejects same-day overlapping shifts within report and across departments', () => {
  const staffDirectory = [
    { id: 1, full_name: 'BS. Nguyễn Văn An', department: 'noi', certificate: '3939/BP-CCHN' },
    { id: 2, full_name: 'BS. Nguyễn Văn An', department: 'hscc_tnt', certificate: '3939/BP-CCHN' }
  ];
  const entries = [
    normalizeOvertimeEntry({ staffId: 1, staffName: 'BS. Nguyễn Văn An', startTime: '13:00', endTime: '17:00' }, { reportDate: '2026-12-20', defaultDepartmentCode: 'noi', staffDirectory }),
    normalizeOvertimeEntry({ staffId: 1, staffName: 'BS. Nguyễn Văn An', startTime: '15:00', endTime: '19:00' }, { reportDate: '2026-12-20', defaultDepartmentCode: 'noi', staffDirectory })
  ];
  const res1 = validateMonthlyOvertimeQuota(entries, {}, staffDirectory, { monthLabel: '12/2026' });
  assert.equal(res1.valid, false);
  assert.equal(res1.fieldErrors.length, 1);
  assert.match(res1.fieldErrors[0], /Trùng khung giờ.*dòng #1/);

  const res2 = validateMonthlyOvertimeQuota([entries[0]], {}, staffDirectory, {
    monthLabel: '12/2026',
    daySlotsByPersonKey: { 'cert:3939BPCCHN': [{ startTime: '16:00', endTime: '20:00', departmentName: 'Khoa HSCC' }] }
  });
  assert.equal(res2.valid, false);
  assert.match(res2.fieldErrors[0], /Khoa HSCC/);
});
