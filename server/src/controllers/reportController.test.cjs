const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./reportController');
const realRequire = createRequire(source);

test('06: deleting reports never borrows another connection and always releases on success, lock and error', async () => {
  for (const mode of ['success', 'locked', 'error', 'acquire-error', 'forbidden']) {
    let acquired = 0, released = 0, committed = 0, rolledBack = 0, error;
    const statements = [];
    const connection = {
      beginTransaction: async () => {},
      execute: async sql => {
        statements.push(sql);
        if (mode === 'error') throw new Error('synthetic DB failure');
        return [/^SELECT/.test(sql) ? [{ id: 1, is_locked: mode === 'locked' ? 1 : 0 }] : { affectedRows: 1 }];
      },
      commit: async () => { committed++; }, rollback: async () => { rolledBack++; }, release: () => { released++; }
    };
    const pool = {
      getConnection: async () => { acquired++; if (mode === 'acquire-error') throw new Error('no connection'); return connection; },
      query: async () => { throw new Error('must not borrow another pool connection'); }
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), { module, require: name => name === '../config/db' ? pool : realRequire(name) });
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; } };
    await module.exports.deleteReport({ params: { departmentCode: mode === 'forbidden' ? 'nhi' : 'noi', date: '2026-12-09' }, user: { role: 'department', departmentCode: 'noi' } }, res, value => { error = value; });
    assert.equal(acquired, mode === 'forbidden' ? 0 : 1);
    assert.equal(released, ['forbidden', 'acquire-error'].includes(mode) ? 0 : 1);
    assert.equal(committed, mode === 'success' ? 1 : 0);
    assert.equal(rolledBack, ['locked', 'error'].includes(mode) ? 1 : 0);
    assert.equal(Boolean(error), ['error', 'acquire-error'].includes(mode));
    assert(!statements.some(sql => /OPTIMIZE|ANALYZE/.test(sql)));
  }
});

test('createOrUpdateReport uses Mode B: allows morning submit >20h with warnings, still blocks malformed time fields', async () => {
  for (const scenario of ['over-quota-warning', 'missing-end-time']) {
    let rolledBack = 0, released = 0, committed = 0;
    const connection = {
      beginTransaction: async () => {},
      execute: async sql => {
        if (/FROM reports WHERE department_code = \? AND report_date = \? FOR UPDATE/.test(sql)) return [[]];
        if (/FROM staff_members/.test(sql)) {
          return [[
            { id: 1, full_name: 'BS. Nguyễn Văn An', department: 'noi', certificate: '3939/BP-CCHN', department_name: 'Khoa Nội' },
            { id: 2, full_name: 'BS. Nguyễn Văn An', department: 'hscc_tnt', certificate: '3939/BP-CCHN', department_name: 'Khoa HSCC' }
          ]];
        }
        if (/FROM overtime_reallocations/.test(sql)) return [[]];
        if (/FROM overtime_month_locks/.test(sql)) return [[]];
        if (/FROM reports r/.test(sql)) {
          return [[
            {
              id: 50,
              department_code: 'hscc_tnt',
              department_name: 'Khoa HSCC',
              report_date: '2026-12-08',
              overtime_staff: JSON.stringify([
                { staffId: 2, staffName: 'BS. Nguyễn Văn An', startTime: '07:00', endTime: '23:00', hours: 16 }
              ])
            }
          ]];
        }
        if (/INSERT INTO reports/.test(sql)) return [{ insertId: 77 }];
        if (/SELECT \* FROM reports WHERE id = \?/.test(sql)) return [[{ id: 77, updated_at: new Date('2026-12-20T01:00:00Z'), is_locked: 0 }]];
        if (/INSERT INTO report_audit_logs/.test(sql)) return [{ insertId: 99 }];
        if (/UNIX_TIMESTAMP/.test(sql)) return [[{ submittedEpoch: 1766192400 }]];
        return [[]];
      },
      query: async () => [[]],
      commit: async () => { committed++; },
      rollback: async () => { rolledBack++; },
      release: () => { released++; }
    };
    const pool = {
      getConnection: async () => connection,
      query: async () => { throw new Error('must not borrow another pool connection'); }
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), { module, require: name => name === '../config/db' ? pool : realRequire(name) });

    const res = {
      statusCode: 200,
      set() { return this; },
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; }
    };
    await module.exports.createOrUpdateReport({
      user: { role: 'department', departmentCode: 'noi', departmentName: 'Khoa Nội' },
      body: {
        departmentCode: 'noi',
        reportDate: '2026-12-20',
        doctorName: 'BS. Trực',
        overtimeStaff: scenario === 'over-quota-warning'
          ? [{ staffId: 1, staffName: 'BS. Nguyễn Văn An', workContent: 'Trực tăng cường', startTime: '17:00', endTime: '22:00' }]
          : [{ staffId: 1, staffName: 'BS. Nguyễn Văn An', workContent: 'Trực tăng cường', startTime: '17:00', endTime: '' }]
      }
    }, res, err => { throw err; });

    if (scenario === 'over-quota-warning') {
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.hasOverQuota, true);
      assert.equal(res.body.data.overtimeWarnings.length, 1);
      assert.equal(res.body.data.overtimeWarnings[0].totalHours, 21);
      assert.equal(committed, 1);
      assert.equal(rolledBack, 0);
    } else {
      assert.equal(res.statusCode, 400);
      assert.equal(res.body.success, false);
      assert.equal(committed, 0);
      assert.equal(rolledBack, 1);
    }
    assert.equal(released, 1);
  }
});

test('createOrUpdateReport blocks overtime_staff mutations with 403 when month is locked, but allows clinical edits with unchanged overtime', async () => {
  for (const mutateOvertime of [true, false]) {
    let rolledBack = 0, committed = 0;
    const savedOt = [{ staffId: 1, staffName: 'BS. An', departmentCode: 'noi', departmentName: 'Khoa Nội', startTime: '13:00', endTime: '17:00', hours: 4, time: '13:00 - 17:00', workContent: 'Trực' }];
    const connection = {
      beginTransaction: async () => {},
      execute: async sql => {
        if (/FROM reports WHERE department_code = \? AND report_date = \? FOR UPDATE/.test(sql)) {
          return [[{ id: 10, is_locked: 0, status: 'submitted', updated_at: new Date('2026-12-20T01:00:00Z'), overtime_staff: JSON.stringify(savedOt) }]];
        }
        if (/UNIX_TIMESTAMP/.test(sql)) return [[{ submittedEpoch: 1766192400 }]];
        if (/FROM report_audit_logs/.test(sql)) return [[{ auditId: '1', revisionCount: 0, hasInitial: 1 }]];
        if (/FROM staff_members/.test(sql)) return [[{ id: 1, full_name: 'BS. An', department: 'noi', certificate: '', position: 'Bác sĩ', department_name: 'Khoa Nội' }]];
        if (/FROM overtime_month_locks/.test(sql)) return [[{ month_key: '2026-12', is_locked: 1, locked_by: 'admin', locked_at: new Date() }]];
        if (/FROM overtime_reallocations/.test(sql)) return [[]];
        if (/FROM reports r/.test(sql)) return [[]];
        if (/SELECT \* FROM reports WHERE id = \?/.test(sql)) return [[{ id: 10, updated_at: new Date('2026-12-20T01:00:00Z'), is_locked: 0 }]];
        if (/INSERT INTO report_audit_logs/.test(sql)) return [{ insertId: 101 }];
        return [[]];
      },
      query: async () => [[]],
      commit: async () => { committed++; },
      rollback: async () => { rolledBack++; },
      release: () => {}
    };
    const pool = { getConnection: async () => connection, query: async () => [[]] };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), { module, require: name => name === '../config/db' ? pool : realRequire(name) });
    const res = { statusCode: 200, set() { return this; }, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; } };

    await module.exports.createOrUpdateReport({
      user: { role: 'department', departmentCode: 'noi', departmentName: 'Khoa Nội' },
      body: {
        departmentCode: 'noi',
        reportDate: '2026-12-20',
        doctorName: 'BS. An',
        overtimeStaff: mutateOvertime ? [...savedOt, { staffName: 'BS. Mới', startTime: '18:00', endTime: '20:00' }] : savedOt
      }
    }, res, err => { throw err; });

    if (mutateOvertime) {
      assert.equal(res.statusCode, 403);
      assert.match(res.body.error, /khóa sổ/i);
      assert.equal(rolledBack, 1);
      assert.equal(committed, 0);
    } else {
      assert.equal(res.statusCode, 200);
      assert.equal(committed, 1);
      assert.equal(rolledBack, 0);
    }
  }
});
