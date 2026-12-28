const assert = require('node:assert/strict');
const { test } = require('node:test');
const { splitTimeRangeTail, doTimeRangesOverlap, resolvePersonKey } = require('./overtimeUtils');
const { applyOvertimeReallocations, validateReallocationTransfer } = require('./overtimeReallocation');

test('splitTimeRangeTail cuts daytime and overnight shifts cleanly from the tail', () => {
  const day = splitTimeRangeTail('13:00', '17:00', 2);
  assert.deepEqual(day, {
    remainingStart: '13:00',
    remainingEnd: '15:00',
    remainingHours: 2,
    transferredStart: '15:00',
    transferredEnd: '17:00',
    transferredHours: 2
  });

  const night = splitTimeRangeTail('21:00', '07:00', 3);
  assert.deepEqual(night, {
    remainingStart: '21:00',
    remainingEnd: '04:00',
    remainingHours: 7,
    transferredStart: '04:00',
    transferredEnd: '07:00',
    transferredHours: 3
  });

  const full = splitTimeRangeTail('13:00', '17:00', 4);
  assert.equal(full.remainingHours, 0);
  assert.equal(full.remainingStart, '');
  assert.equal(full.transferredStart, '13:00');
  assert.equal(full.transferredEnd, '17:00');
});

test('doTimeRangesOverlap detects same-day & overnight collisions and allows back-to-back shifts', () => {
  assert.equal(doTimeRangesOverlap('13:00', '15:00', '15:00', '17:00'), false);
  assert.equal(doTimeRangesOverlap('13:00', '16:00', '15:00', '17:00'), true);
  assert.equal(doTimeRangesOverlap('21:00', '07:00', '23:00', '02:00'), true);
  assert.equal(doTimeRangesOverlap('07:00', '11:00', '17:00', '21:00'), false);
});

test('resolvePersonKey strips Vietnamese title prefixes for 2-specialty staff without CCHN', () => {
  const staffDir = [
    { id: 1, full_name: 'BS. Trần Đình Cường', department: 'ngoai_th', certificate: '' },
    { id: 2, full_name: 'Trần Đình Cường', department: 'san', certificate: '' }
  ];
  const k1 = resolvePersonKey({ staffName: 'BS. Trần Đình Cường' }, staffDir);
  const k2 = resolvePersonKey({ staffName: 'Trần Đình Cường' }, staffDir);
  assert.equal(k1, k2);
  assert.equal(k1, 'name:trần đình cường');
});

test('applyOvertimeReallocations conserves total hours and preserves audit metadata', () => {
  const baseEntries = [
    {
      id: '10-0-0',
      reportId: 10,
      sourceEntryIndex: 0,
      sourceSubIndex: 0,
      departmentCode: 'ngoai_th',
      departmentName: 'Khoa Ngoại tổng hợp',
      reportDate: '2026-12-18',
      staffId: 1,
      staffName: 'Trần Đình Cường',
      certificate: '1234/BP-CCHN',
      personKey: 'cert:1234BPCCHN',
      startTime: '13:00',
      endTime: '17:00',
      hours: 4,
      workContent: 'Phẫu thuật tăng cường'
    }
  ];

  const activeReallocations = [
    {
      id: 99,
      report_id: 10,
      source_entry_index: 0,
      source_sub_index: 0,
      to_staff_id: 3,
      to_person_key: 'cert:9999BPCCHN',
      to_staff_name: 'Lê Văn Bình',
      to_certificate: '9999/BP-CCHN',
      transferred_start_time: '15:00',
      transferred_end_time: '17:00',
      transferred_hours: 2,
      work_content: 'Phẫu thuật tăng cường',
      status: 'active'
    }
  ];

  const result = applyOvertimeReallocations(baseEntries, activeReallocations);
  assert.equal(result.length, 2);
  assert.equal(result[0].staffName, 'Trần Đình Cường');
  assert.equal(result[0].startTime, '13:00');
  assert.equal(result[0].endTime, '15:00');
  assert.equal(result[0].hours, 2);
  assert.equal(result[0].reallocatedOutList.length, 1);

  assert.equal(result[1].staffName, 'Lê Văn Bình');
  assert.equal(result[1].startTime, '15:00');
  assert.equal(result[1].endTime, '17:00');
  assert.equal(result[1].hours, 2);
  assert.equal(result[1].isReallocatedIn, true);
  assert.equal(result[1].reallocatedFromName, 'Trần Đình Cường');
});

test('validateReallocationTransfer enforces all 5 rules (lock, same dept, split, overlap, 20h cap)', () => {
  const staffDirectory = [
    { id: 1, full_name: 'Trần Đình Cường', department: 'ngoai_th', certificate: '1234/BP-CCHN' },
    { id: 2, full_name: 'Trần Đình Cường', department: 'san', certificate: '1234/BP-CCHN' },
    { id: 3, full_name: 'Lê Văn Bình', department: 'ngoai_th', certificate: '9999/BP-CCHN' },
    { id: 4, full_name: 'Nguyễn Thị Hoa', department: 'san', certificate: '8888/BP-CCHN' }
  ];
  const sourceEntry = {
    reportId: 10,
    departmentCode: 'ngoai_th',
    departmentName: 'Khoa Ngoại TH',
    reportDate: '2026-12-18',
    staffId: 1,
    staffName: 'Trần Đình Cường',
    personKey: 'cert:1234BPCCHN',
    startTime: '13:00',
    endTime: '17:00',
    hours: 4,
    isReallocatedIn: false
  };

  // Rule 1: Month locked
  const locked = validateReallocationTransfer({ sourceEntry, targetStaff: staffDirectory[2], transferHours: 2, isMonthLocked: true, staffDirectory });
  assert.equal(locked.valid, false);
  assert.equal(locked.statusCode, 403);

  // Rule 2: Different department (San cannot receive an Ngoai TH shift!)
  const crossDept = validateReallocationTransfer({ sourceEntry, targetStaff: staffDirectory[3], transferHours: 2, staffDirectory });
  assert.equal(crossDept.valid, false);

  // Rule 2b: Same person via second specialty ID
  const selfTransfer = validateReallocationTransfer({ sourceEntry, targetStaff: staffDirectory[0], transferHours: 2, staffDirectory });
  assert.equal(selfTransfer.valid, false);

  // Rule 4: Same-day time overlap (Lê Văn Bình already works 14:00-16:00 on 2026-12-18)
  const overlap = validateReallocationTransfer({
    sourceEntry,
    targetStaff: staffDirectory[2],
    transferHours: 2,
    staffDirectory,
    effectiveMonthEntries: [
      { personKey: 'cert:9999BPCCHN', reportDate: '2026-12-18', startTime: '14:00', endTime: '16:00', hours: 2 }
    ]
  });
  assert.equal(overlap.valid, false);
  assert.match(overlap.error, /trùng/i);

  // Rule 5: Recipient > 20h/month
  const over20 = validateReallocationTransfer({
    sourceEntry,
    targetStaff: staffDirectory[2],
    transferHours: 2,
    staffDirectory,
    effectiveMonthEntries: [
      { personKey: 'cert:9999BPCCHN', reportDate: '2026-12-05', startTime: '07:00', endTime: '23:00', hours: 16 },
      { personKey: 'cert:9999BPCCHN', reportDate: '2026-12-06', startTime: '07:00', endTime: '10:00', hours: 3 }
    ]
  });
  assert.equal(over20.valid, false);
  assert.match(over20.error, /tối đa 1h/);

  // Happy path: Lê Văn Bình has 18h on other days -> receiving 2h = 20h exact -> valid!
  const ok = validateReallocationTransfer({
    sourceEntry,
    targetStaff: staffDirectory[2],
    transferHours: 2,
    staffDirectory,
    effectiveMonthEntries: [
      { personKey: 'cert:9999BPCCHN', reportDate: '2026-12-05', startTime: '07:00', endTime: '17:00', hours: 10 },
      { personKey: 'cert:9999BPCCHN', reportDate: '2026-12-06', startTime: '07:00', endTime: '15:00', hours: 8 }
    ]
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.projectedRecipientTotal, 20);
  assert.equal(ok.split.transferredStart, '15:00');
  assert.equal(ok.split.transferredEnd, '17:00');
});
