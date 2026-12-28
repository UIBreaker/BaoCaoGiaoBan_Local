const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./overtimeController');
const realRequire = createRequire(source);

function loadControllerWithPool(pool) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
    module,
    require: name => (name === '../config/db' ? pool : realRequire(name))
  });
  return module.exports;
}

test('exportOvertimeC08 blocks with 409 when >20h and succeeds once excess hours are reallocated', async () => {
  for (const withReallocation of [false, true]) {
    const pool = {
      execute: async sql => {
        if (/FROM staff_members/.test(sql)) {
          return [[
            { id: 1, full_name: 'Trần Đình Cường', department: 'ngoai_th', certificate: '1234/BP-CCHN', department_name: 'Khoa Ngoại tổng hợp' },
            { id: 2, full_name: 'Trần Đình Cường', department: 'san', certificate: '1234/BP-CCHN', department_name: 'Khoa Sản' },
            { id: 3, full_name: 'Lê Văn Bình', department: 'ngoai_th', certificate: '9999/BP-CCHN', department_name: 'Khoa Ngoại tổng hợp' }
          ]];
        }
        if (/FROM reports r/.test(sql)) {
          return [[
            {
              id: 10,
              department_code: 'ngoai_th',
              department_name: 'Khoa Ngoại tổng hợp',
              report_date: '2026-12-05',
              overtime_staff: JSON.stringify([
                { staffId: 1, staffName: 'Trần Đình Cường', startTime: '07:00', endTime: '19:00', hours: 12, workContent: 'Mổ cấp cứu' }
              ])
            },
            {
              id: 11,
              department_code: 'san',
              department_name: 'Khoa Sản',
              report_date: '2026-12-10',
              overtime_staff: JSON.stringify([
                { staffId: 2, staffName: 'Trần Đình Cường', startTime: '07:00', endTime: '17:00', hours: 10, workContent: 'Hỗ trợ mổ lấy thai' }
              ])
            }
          ]];
        }
        if (/FROM overtime_reallocations/.test(sql)) {
          return [withReallocation ? [{
            id: 1,
            report_id: 10,
            department_code: 'ngoai_th',
            report_date: '2026-12-05',
            month_key: '2026-12',
            source_entry_index: 0,
            source_sub_index: 0,
            from_person_key: 'cert:1234BPCCHN',
            from_staff_name: 'Trần Đình Cường',
            to_staff_id: 3,
            to_person_key: 'cert:9999BPCCHN',
            to_staff_name: 'Lê Văn Bình',
            to_certificate: '9999/BP-CCHN',
            original_start_time: '07:00',
            original_end_time: '19:00',
            transferred_start_time: '17:00',
            transferred_end_time: '19:00',
            transferred_hours: 2,
            work_content: 'Mổ cấp cứu',
            status: 'active'
          }] : []];
        }
        if (/FROM overtime_month_locks/.test(sql)) return [[]];
        return [[]];
      }
    };

    const ctrl = loadControllerWithPool(pool);
    const headers = {};
    const chunks = [];
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[k] = v; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; },
      write(chunk) { chunks.push(chunk); return true; },
      end() { this.ended = true; },
      on() { return this; },
      once() { return this; },
      emit() { return false; }
    };

    await ctrl.exportOvertimeC08(
      { user: { role: 'admin' }, query: { mode: 'monthly', month: '2026-12', department: 'all' } },
      res,
      err => { throw err; }
    );

    if (!withReallocation) {
      assert.equal(res.statusCode, 409);
      assert.equal(res.body.code, 'OVERTIME_QUOTA_EXCEEDED');
      assert.equal(res.body.overQuotaPeople.length, 1);
      assert.equal(res.body.overQuotaPeople[0].monthlyTotalHours, 22);
      assert.equal(res.body.overQuotaPeople[0].overBy, 2);
    } else {
      assert.equal(res.statusCode, 200);
      assert.equal(res.ended, true);
      assert.match(headers['Content-Disposition'], /Giay_Bao_Lam_Them_Gio_C08HD_TOAN_VIEN_2026-12\.xlsx/);
    }
  }
});

test('revertOvertimeReallocation enforces LIFO order with 409 when newer active slice exists on same shift', async () => {
  let rolledBack = 0;
  const connection = {
    beginTransaction: async () => {},
    execute: async sql => {
      if (/FROM overtime_reallocations WHERE id = \? FOR UPDATE/.test(sql)) {
        return [[{ id: 1, report_id: 10, department_code: 'noi', month_key: '2027-01', source_entry_index: 0, source_sub_index: 0, status: 'active' }]];
      }
      if (/FROM overtime_month_locks/.test(sql)) return [[]];
      if (/AND id > \?/.test(sql)) {
        return [[{ id: 2, to_staff_name: 'ĐD C', transferred_start_time: '17:00', transferred_end_time: '19:00' }]];
      }
      return [[]];
    },
    commit: async () => {},
    rollback: async () => { rolledBack++; },
    release: () => {}
  };
  const ctrl = loadControllerWithPool({ getConnection: async () => connection });
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; } };
  await ctrl.revertOvertimeReallocation(
    { params: { id: '1' }, user: { role: 'department', departmentCode: 'noi', username: 'lan.noi' } },
    res,
    err => { throw err; }
  );
  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /mới nhất trước/);
  assert.equal(rolledBack, 1);
});
