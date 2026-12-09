const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const source = require.resolve('./customFormController');
const realRequire = createRequire(source);
const departmentUser = { role: 'department', departmentCode: 'noi', username: 'noi.user' };
const allEdit = { form_id: 7, target_type: 'all', target_value: 'all', permission: 'edit' };

function fixture({ permissions = [allEdit], sourceName = 'clinical_cases', targetDepartment = 'noi', owner = 'noi.user' } = {}) {
  const calls = [];
  const writes = [];
  const form = { id: 7, code: 'brief', schema_json: '[]', tracker_config: JSON.stringify({ source: sourceName }), submissions_count: 1 };
  const rows = [
    { id: 99, form_id: 7, department_code: 'noi', submitted_by_user: 'noi.user', patient_name: 'OWN_CASE', submission_date: '2026-12-09', submission_data: '{"patient":"OWN_CASE"}', images: '[]', report_data: '{}', overtime_staff: '[{"staffName":"OWN_CASE"}]' },
    { id: 100, form_id: 7, department_code: 'nhi', submitted_by_user: 'nhi.user', patient_name: 'FOREIGN_CASE', submission_date: '2026-12-09', submission_data: '{"patient":"FOREIGN_CASE"}', images: '[]', report_data: '{}', overtime_staff: '[{"staffName":"FOREIGN_CASE"}]' }
  ];
  const pool = { execute: async (sql, params = []) => {
    calls.push({ sql, params: Array.from(params) });
    if (/^\s*(INSERT|UPDATE|DELETE)\b/.test(sql)) {
      writes.push({ sql, params: Array.from(params) });
      return [{ affectedRows: 1, insertId: 101 }];
    }
    if (sql.includes('FROM custom_form_permissions')) return [permissions];
    if (sql.includes('FROM custom_forms')) return [[form]];
    if (sql.includes('WHERE id = ? AND form_id = ?')) {
      return [[{ ...rows[0], department_code: targetDepartment, submitted_by_user: owner }]];
    }
    if (sql.includes('FROM custom_form_submissions') || /FROM (reports|transfer_cases|surgery_cases|death_cases|critical_cases)\b/.test(sql)) {
      let selected = rows;
      if (/\b(?:s|r)\.department_code = \?/.test(sql)) selected = selected.filter(row => params.includes(row.department_code));
      if (/s\.submitted_by_user = \?/.test(sql)) selected = selected.filter(row => params.includes(row.submitted_by_user));
      if (sql.includes('AND 1 = 0')) selected = [];
      return [selected];
    }
    throw new Error('Unexpected SQL: ' + sql);
  } };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
    module, Date, console,
    require: name => name === '../config/db' ? pool : realRequire(name)
  });
  async function invoke(handler, { user = departmentUser, query = {}, body = {}, params = {} } = {}) {
    const req = { user, query, body, params: { code: 'brief', submissionId: '99', ...params } };
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await module.exports[handler](req, res, error => { throw error; });
    return res;
  }
  return { invoke, calls, writes };
}

test('01/02: user view overrides all edit, including on the original owner\'s submission', async () => {
  for (const handler of ['submitFormData', 'updateFormSubmission', 'deleteFormSubmission']) {
    for (const reverse of [false, true]) {
      const permissions = [allEdit, { ...allEdit, target_type: 'user', target_value: 'noi.user', permission: 'view' }];
      const f = fixture({ permissions: reverse ? permissions.reverse() : permissions });
      assert.equal((await f.invoke(handler)).statusCode, 403, handler);
      assert.equal(f.writes.length, 0);
    }
  }
});

test('02: user edit overrides all view; department and role have precedence over all', async () => {
  for (const handler of ['submitFormData', 'updateFormSubmission', 'deleteFormSubmission']) {
    const allowed = fixture({ permissions: [
      { ...allEdit, permission: 'view' }, { ...allEdit, target_type: 'user', target_value: 'noi.user' }
    ] });
    assert.equal((await allowed.invoke(handler)).statusCode, 200, handler);
    assert.equal(allowed.writes.length, 1);
    for (const [target_type, target_value] of [['department', 'noi'], ['dept', 'noi'], ['role', 'department']]) {
      const denied = fixture({ permissions: [allEdit, { ...allEdit, target_type, target_value, permission: 'view' }] });
      assert.equal((await denied.invoke(handler)).statusCode, 403, handler);
      assert.equal(denied.writes.length, 0);
    }
  }
});

test('01: changing the submission ID cannot modify/delete another department, even with all edit', async () => {
  for (const handler of ['updateFormSubmission', 'deleteFormSubmission']) {
    const f = fixture({ targetDepartment: 'nhi', owner: 'noi.user' });
    assert.equal((await f.invoke(handler)).statusCode, 403);
    assert.equal(f.writes.length, 0);
    const admin = fixture({ targetDepartment: 'nhi' });
    assert.equal((await admin.invoke(handler, { user: { ...departmentUser, role: 'admin' } })).statusCode, 200);
    assert.equal(admin.writes.length, 1);
  }
});

test('01: same-department edit remains available; personal accounts cannot edit another personal owner', async () => {
  for (const handler of ['updateFormSubmission', 'deleteFormSubmission']) {
    const f = fixture({ owner: 'another.noi.user' });
    assert.equal((await f.invoke(handler)).statusCode, 200);
    assert.match(f.writes[0].sql, /department_code = \?/);
    assert(f.writes[0].params.includes('noi'));
    const personal = fixture({ targetDepartment: 'personal', owner: 'another.personal.user' });
    assert.equal((await personal.invoke(handler, { user: { ...departmentUser, departmentCode: 'personal' } })).statusCode, 403);
    assert.equal(personal.writes.length, 0);
  }
});

test('01: submission lists and every named tracker source return only the authenticated department', async () => {
  for (const sourceName of ['clinical_cases', 'overtime_staff', 'examination_metrics', 'custom_submissions']) {
    for (const handler of ['getFormSubmissions', 'getTrackerData']) {
      const f = fixture({ sourceName });
      const res = await f.invoke(handler, { query: { date: '2026-12-09', department_code: 'all' } });
      assert.equal(res.statusCode, 200);
      assert(!JSON.stringify(res.body).includes('FOREIGN_CASE'), `${handler}: ${sourceName}`);
      const reads = f.calls.filter(call => /FROM (reports|transfer_cases|surgery_cases|death_cases|critical_cases|custom_form_submissions)\b/.test(call.sql));
      assert(reads.length > 0);
      assert(reads.every(call => /(?:s|r)\.department_code = \?/.test(call.sql) && call.params.includes('noi')));
    }
  }
});

test('01: universal clinical/overtime/linked feeds ignore all as a scope expansion and reject another department', async () => {
  for (const source of ['clinical_cases', 'clinical_stats', 'tracker_clinical_cases', 'tracker_clinical_stats', 'overtime_staff', 'tracker_overtime', 'linked_form', 'tracker_linked_form']) {
    for (const department_code of [undefined, 'all', 'noi']) {
      const f = fixture();
      const res = await f.invoke('getUniversalTrackerFeed', { query: { source, form_code: source.includes('linked') ? 'brief' : undefined, department_code } });
      assert.equal(res.statusCode, 200);
      assert(!JSON.stringify(res.body).includes('FOREIGN_CASE'), source);
    }
    const denied = fixture();
    assert.equal((await denied.invoke('getUniversalTrackerFeed', { query: { source, department_code: 'nhi' } })).statusCode, 403);
    assert.equal(denied.calls.length, 0);
    const admin = fixture();
    const res = await admin.invoke('getUniversalTrackerFeed', { user: { ...departmentUser, role: 'admin' }, query: { source, form_code: source.includes('linked') ? 'brief' : undefined } });
    assert.equal(res.statusCode, 200);
    assert(JSON.stringify(res.body).includes('FOREIGN_CASE'));
  }
});

test('01: form metadata, submissions and linked feeds deny users without a matching form permission', async () => {
  for (const handler of ['getFormByCode', 'getFormSubmissions', 'getTrackerData', 'getUniversalTrackerFeed']) {
    const f = fixture({ permissions: [{ ...allEdit, target_type: 'department', target_value: 'nhi' }] });
    assert.equal((await f.invoke(handler, { query: { source: 'linked_form', form_code: 'brief' } })).statusCode, 403, handler);
    assert(!f.calls.some(call => /FROM (reports|transfer_cases|custom_form_submissions)\b/.test(call.sql)));
  }
  const list = fixture({ permissions: [{ ...allEdit, target_type: 'department', target_value: 'nhi' }] });
  assert.equal((await list.invoke('getAllForms')).body.count, 0);
});

test('01: personal read queries require both department and owner; missing department fails closed', async () => {
  for (const handler of ['getFormSubmissions', 'getTrackerData', 'getUniversalTrackerFeed']) {
    const f = fixture({ sourceName: 'custom_submissions' });
    const res = await f.invoke(handler, { user: { ...departmentUser, departmentCode: 'personal' }, query: { source: 'linked_form', form_code: 'brief' } });
    assert.equal(res.statusCode, 200);
    const reads = f.calls.filter(call => /FROM custom_form_submissions\b/.test(call.sql));
    assert(reads.length > 0);
    assert(reads.every(call => /s\.submitted_by_user = \?/.test(call.sql) && call.params.includes('noi.user')));
    assert(!JSON.stringify(res.body).includes('FOREIGN_CASE'));
  }
  assert.equal((await fixture().invoke('getUniversalTrackerFeed', { user: { role: 'staff' } })).statusCode, 403);
});

test('04: backend submission and tracker defaults at 09/12/2026 06:30 +07 use 2026-12-09', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T06:30:00+07:00') });
  const submitted = fixture();
  assert.equal((await submitted.invoke('submitFormData')).statusCode, 200);
  assert.equal(submitted.writes[0].params[3], '2026-12-09');
  for (const handler of ['getTrackerData', 'getUniversalTrackerFeed']) {
    const f = fixture();
    assert.equal((await f.invoke(handler, { query: { source: 'clinical_cases' } })).body.targetDate, '2026-12-09');
  }
});
