const assert = require('node:assert/strict');
const { test } = require('node:test');

test('client overtimeUtils calculates hours, detects 2 specialties, and enforces 20h monthly quota', async () => {
  const {
    calculateOvertimeHours,
    parseFlexibleTime24,
    splitTimeRangeTail,
    doTimeRangesOverlap,
    resolvePersonKey,
    getStaffDepartments,
    hydrateOvertimeEntry,
    evaluateOvertimeRows,
    serializeOvertimeEntries
  } = await import('./overtimeUtils.js');

  assert.equal(calculateOvertimeHours('13:00', '17:00'), 4);
  assert.equal(calculateOvertimeHours('17:00', '21:00'), 4);
  assert.equal(calculateOvertimeHours('21:00', '07:00'), 10);
  assert.equal(calculateOvertimeHours('17:00', '17:00'), null);

  assert.deepEqual(splitTimeRangeTail('13:00', '17:00', 2), {
    remainingStart: '13:00',
    remainingEnd: '15:00',
    remainingHours: 2,
    transferredStart: '15:00',
    transferredEnd: '17:00',
    transferredHours: 2
  });
  assert.equal(doTimeRangesOverlap('13:00', '15:00', '15:00', '17:00'), false);
  assert.equal(doTimeRangesOverlap('13:00', '16:00', '15:00', '17:00'), true);
  assert.equal(
    resolvePersonKey({ staffName: 'BS. Trần Đình Cường' }, []),
    resolvePersonKey({ staffName: 'Trần Đình Cường' }, [])
  );
  const roleCollisionDir = [
    { id: 20, full_name: 'Bác sĩ mô phỏng NOI', position: 'Bác sĩ', department: 'noi', certificate: '' },
    { id: 21, full_name: 'Điều dưỡng mô phỏng NOI', position: 'Điều dưỡng', department: 'noi', certificate: '' }
  ];
  assert.notEqual(
    resolvePersonKey({ staffId: 20, staffName: 'Bác sĩ mô phỏng NOI' }, roleCollisionDir),
    resolvePersonKey({ staffId: 21, staffName: 'Điều dưỡng mô phỏng NOI' }, roleCollisionDir)
  );

  assert.equal(parseFlexibleTime24('13:00'), '13:00');
  assert.equal(parseFlexibleTime24('17:00'), '17:00');
  assert.equal(parseFlexibleTime24('1300'), '13:00');
  assert.equal(parseFlexibleTime24('13h30'), '13:30');
  assert.equal(parseFlexibleTime24('13h'), '13:00');
  assert.equal(parseFlexibleTime24('13', { allowHourOnly: true }), '13:00');
  assert.equal(parseFlexibleTime24('25:00', { allowHourOnly: true }), '');

  const allStaff = [
    { id: 10, full_name: 'BS. Nguyễn Văn An', department: 'noi', department_name: 'Khoa Nội', certificate: '3939/BP-CCHN' },
    { id: 11, full_name: 'BS. Nguyễn Văn An', department: 'hscc_tnt', department_name: 'Khoa HSCC', certificate: '3939/BP-CCHN' }
  ];

  const depts = getStaffDepartments({ staffId: 10, staffName: 'BS. Nguyễn Văn An' }, allStaff);
  assert.equal(depts.length, 2);

  // Hydrating a legacy text row auto-fills start/end/hours & staff's department
  const hydrated = hydrateOvertimeEntry(
    { staffName: 'BS. Nguyễn Văn An', time: '17h - 21h' },
    { reportDate: '2026-12-21', defaultDepartmentCode: 'hscc_tnt', defaultDepartmentName: 'Khoa HSCC', staffDirectory: allStaff }
  );
  assert.equal(hydrated.startTime, '17:00');
  assert.equal(hydrated.endTime, '21:00');
  assert.equal(hydrated.hours, 4);
  assert.equal(hydrated.departmentCode, 'hscc_tnt');
  assert.equal(hydrated.departmentName, 'Khoa HSCC');

  // Monthly usage already has 18h from other days -> adding 4h = 22h -> invalid
  const usage = { 'cert:3939BPCCHN': { hours: 18 } };
  const evaluated = evaluateOvertimeRows([hydrated], usage, allStaff, { reportDate: '2026-12-21' });
  assert.equal(evaluated.valid, false);
  assert.equal(evaluated.violations.length, 1);
  assert.equal(evaluated.rowStates[0].monthly.totalHours, 22);

  // Reducing to 17:00 - 19:00 (2h) -> 20h exact -> valid
  const okRow = { ...hydrated, endTime: '19:00', hours: 2, time: '17:00 - 19:00' };
  const okEval = evaluateOvertimeRows([okRow], usage, allStaff, { reportDate: '2026-12-21' });
  assert.equal(okEval.valid, true);

  const serialized = serializeOvertimeEntries([okRow], {
    reportDate: '2026-12-21',
    defaultDepartmentCode: 'hscc_tnt',
    defaultDepartmentName: 'Khoa HSCC',
    staffDirectory: allStaff
  });
  assert.equal(serialized[0].date, '2026-12-21');
  assert.equal(serialized[0].time, '17:00 - 19:00');
  assert.equal(serialized[0].hours, 2);

  // Same-day overlap within report and across departments must produce blocking fieldErrors even if >20h
  const overlapEval = evaluateOvertimeRows(
    [
      { staffId: 10, staffName: 'BS. Nguyễn Văn An', startTime: '13:00', endTime: '17:00' },
      { staffId: 10, staffName: 'BS. Nguyễn Văn An', startTime: '15:00', endTime: '19:00' }
    ],
    usage,
    allStaff,
    {
      reportDate: '2026-12-21',
      daySlotsByPersonKey: { 'cert:3939BPCCHN': [{ startTime: '12:00', endTime: '14:00', departmentName: 'Khoa HSCC' }] }
    }
  );
  assert.equal(overlapEval.fieldErrors.length, 2);
  assert.match(overlapEval.fieldErrors[0], /Khoa HSCC/);
  assert.match(overlapEval.fieldErrors[1], /dòng #1/);
});
