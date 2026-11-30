const { createHash } = require('node:crypto');

const reportFields = 'department_code report_date doctor_name nurse_name overtime_staff room shift_time report_data status is_locked locked_at locked_by created_at updated_at'.split(' ');
const commonCaseFields = 'patient_name address admission_time clinical_symptoms clinical_tests created_at images';
const cases = {
  transferCases: ['transfer_cases', commonCaseFields + ' age reason diagnosis initial_treatment progress_notes'],
  surgeryCases: ['surgery_cases', commonCaseFields + ' birth_year reason preoperative_diagnosis consultation_order postoperative_diagnosis current_status'],
  deathCases: ['death_cases', commonCaseFields + ' age reason admission_status medical_history diagnosis emergency_treatment final_outcome'],
  criticalCases: ['critical_cases', commonCaseFields + ' age medical_history diagnosis condition_summary treatment notes'],
};
const formFields = 'submitted_by_user department_code submission_date submission_data status created_at updated_at'.split(' ');

function ensure(condition, message, status = 422) {
  if (!condition) throw Object.assign(new Error(message), { archiveStatus: status });
}

function jsonValue(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { throw Object.assign(new Error('Trường JSON trong tệp không hợp lệ.'), { archiveStatus: 422 }); }
}

function fieldsOf(row, fields, extra = []) {
  ensure(row && typeof row === 'object' && !Array.isArray(row) &&
    fields.every(field => Object.hasOwn(row, field)) &&
    Object.keys(row).every(field => fields.includes(field) || extra.includes(field)),
  'Tệp chứa bản ghi thiếu trường hoặc khác cấu trúc dữ liệu của bản local.');
  return Object.fromEntries(fields.map(field => {
    let value = row[field];
    if (['report_data', 'overtime_staff', 'images', 'submission_data'].includes(field) && value !== null) {
      value = jsonValue(value);
      ensure(value && typeof value === 'object', 'Dữ liệu JSON trong bản ghi không đúng định dạng.');
    } else {
      ensure(value === null || ['string', 'number'].includes(typeof value), 'Giá trị trong bản ghi không đúng định dạng.');
    }
    return [field, value];
  }));
}

function archiveData(input) {
  const { date } = input || {};
  ensure(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date, 'Ngày trong tệp không hợp lệ.');
  for (const field of ['reports', ...Object.keys(cases), 'customFormSubmissions', 'overtimeStaffList', 'imagesList']) {
    ensure(Array.isArray(input[field]), 'ZIP thiếu một phần dữ liệu gốc.');
  }
  ensure(input.reports.length > 0, 'ZIP không có báo cáo giao ban.');
  const reports = new Map();
  const departments = new Map();
  for (const row of input.reports) {
    const report = fieldsOf(row, reportFields, ['id', 'department_name']);
    ensure(Number.isSafeInteger(row.id) && !reports.has(row.id) &&
      typeof row.department_code === 'string' && /^[a-z0-9_\-]+$/i.test(row.department_code) && !departments.has(row.department_code) &&
      typeof row.department_name === 'string' && row.report_date === date &&
      ['draft', 'submitted'].includes(row.status) && [0, 1].includes(row.is_locked),
    'Báo cáo bị trùng khoa, sai ngày hoặc sai trạng thái.');
    reports.set(row.id, report);
    departments.set(row.department_code, row.department_name);
  }
  const clinical = {};
  for (const [key, [table, fieldList]] of Object.entries(cases)) {
    const ids = new Set();
    clinical[table] = input[key].map(row => {
      const data = fieldsOf(row, fieldList.split(' '), ['id', 'report_id', 'department_code', 'department_name']);
      ensure(Number.isSafeInteger(row.id) && !ids.has(row.id) && reports.get(row.report_id)?.department_code === row.department_code &&
        departments.get(row.department_code) === row.department_name, 'Ca bệnh bị trùng hoặc không liên kết đúng báo cáo.');
      ids.add(row.id);
      const images = Array.isArray(data.images) ? data.images : data.images ? [data.images] : [];
      ensure(images.every(image => /^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]+=*$/i.test(
        typeof image === 'string' ? image : image?.url || image?.src || ''
      )), 'Thiếu tệp ảnh hợp lệ trong ZIP. Ngày này chưa được nạp.');
      return { sourceReportId: row.report_id, data };
    });
  }
  const forms = input.customFormSubmissions.map(row => {
    const data = fieldsOf(row, formFields, ['id', 'form_id', 'form_code']);
    ensure(row.submission_date === date && typeof row.form_code === 'string' && row.form_code,
      'ZIP có phiếu tùy chỉnh sai ngày hoặc thiếu mã biểu mẫu để đối chiếu.');
    return { code: row.form_code, data };
  });
  return { date, reports, departments, clinical, forms };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

const digest = data => createHash('sha256').update(JSON.stringify(canonical(data))).digest('hex');
const values = data => Object.values(data).map(value => value && typeof value === 'object' ? JSON.stringify(value) : value);

async function existingDay(db, date, lock) {
  const tail = lock ? ' FOR UPDATE' : '';
  const [reports] = await db.query('SELECT * FROM reports WHERE report_date = ? ORDER BY id' + tail, [date]);
  const cases = {};
  const ids = reports.map(row => row.id);
  for (const table of Object.values(exports.caseTables)) {
    cases[table] = ids.length ? (await db.query(`SELECT * FROM ${table} WHERE report_id IN (?) ORDER BY id${tail}`, [ids]))[0] : [];
  }
  const [forms] = await db.query('SELECT * FROM custom_form_submissions WHERE submission_date = ? ORDER BY id' + tail, [date]);
  return { reports, cases, forms };
}

exports.caseTables = Object.fromEntries(Object.entries(cases).map(([key, [table]]) => [key, table]));

async function requireReferences(db, data) {
  const [rows] = await db.query('SELECT department_code, department_name FROM users WHERE department_code IN (?)', [[...data.departments.keys()]]);
  for (const [code, name] of data.departments) {
    const matches = rows.filter(row => row.department_code === code);
    ensure(matches.length === 1 && matches[0].department_name === name, 'Tên hoặc mã khoa trong ZIP chưa khớp danh mục khoa trên máy này.');
  }
  const formIds = new Map();
  for (const code of new Set(data.forms.map(form => form.code))) {
    const [rows] = await db.query('SELECT id, code FROM custom_forms WHERE code = ? FOR SHARE', [code]);
    ensure(rows.length === 1 && rows[0].code === code, 'Máy này thiếu biểu mẫu tùy chỉnh tương ứng trong ZIP.');
    formIds.set(code, rows[0].id);
  }
  return formIds;
}

async function insertAndVerify(db, table, data, id) {
  const fields = Object.keys(data);
  if (id === undefined) {
    const [result] = await db.query(`INSERT INTO ${table} (${fields.join(',')}) VALUES (?)`, [values(data)]);
    id = result.insertId;
  } else {
    await db.query(`UPDATE ${table} SET ${fields.map(field => field + ' = ?').join(',')} WHERE id = ?`, [...values(data), id]);
  }
  const [rows] = await db.query(`SELECT ${fields.join(',')} FROM ${table} WHERE id = ?`, [id]);
  ensure(rows.length === 1 && digest(fieldsOf(rows[0], fields)) === digest(data),
    'Dữ liệu đọc lại không khớp ZIP. Toàn bộ lượt nạp đã được hủy.');
  return id;
}

async function writeDay(db, data, before, formIds, actor) {
  const ids = before.reports.map(row => row.id);
  if (ids.length) {
    for (const table of Object.keys(data.clinical)) await db.query(`DELETE FROM ${table} WHERE report_id IN (?)`, [ids]);
  }
  await db.query('DELETE FROM custom_form_submissions WHERE submission_date = ?', [data.date]);
  const removed = before.reports.filter(row => !data.departments.has(row.department_code)).map(row => row.id);
  if (removed.length) await db.query('DELETE FROM reports WHERE id IN (?)', [removed]);
  const existingIds = new Map(before.reports.map(row => [row.department_code, row.id]));
  const mapped = new Map();
  for (const [sourceId, row] of data.reports) {
    mapped.set(sourceId, await insertAndVerify(db, 'reports', row, existingIds.get(row.department_code)));
  }
  for (const [table, rows] of Object.entries(data.clinical)) {
    for (const row of rows) await insertAndVerify(db, table, { ...row.data, report_id: mapped.get(row.sourceReportId) });
  }
  for (const form of data.forms) {
    await insertAndVerify(db, 'custom_form_submissions', { ...form.data, form_id: formIds.get(form.code) });
  }
  // A reimported day must appear in the archive, including a day older than its retention threshold.
  await db.query('DELETE FROM archive_trash_days WHERE report_date = ?', [data.date]);
  await db.query('DELETE FROM archive_deleted_days WHERE report_date = ?', [data.date]);
  await db.query('INSERT IGNORE INTO archive_trash_exceptions (report_date, restored_by) VALUES (?, ?)', [data.date, actor]);
}

exports.importArchiveDay = async (req, res) => {
  let db;
  try {
    const data = archiveData(req.body?.archive);
    const token = req.body?.token;
    ensure(token === undefined || /^[a-f0-9]{64}$/.test(token), 'Cần xem trước trước khi nạp.', 400);
    const pool = require('../config/db');
    db = await pool.getConnection();
    await db.beginTransaction();
    const before = await existingDay(db, data.date, Boolean(token));
    const formIds = await requireReferences(db, data);
    const confirmation = digest({ before, archive: req.body.archive });
    const result = {
      date: data.date,
      reports: data.reports.size,
      submitted: [...data.reports.values()].filter(row => row.status === 'submitted').length,
      cases: Object.values(data.clinical).reduce((total, rows) => total + rows.length, 0),
      forms: data.forms.length,
      images: req.body.archive.imagesList.length,
      localReports: before.reports.length,
      localForms: before.forms.length,
    };
    if (!token) {
      await db.rollback();
      return res.json({ success: true, data: { ...result, token: confirmation } });
    }
    ensure(token === confirmation, 'Dữ liệu đã thay đổi kể từ lúc xem trước. Hãy chọn lại tệp.', 409);
    await writeDay(db, data, before, formIds, String(req.user?.username || 'admin').slice(0, 150));
    await db.commit();
    return res.json({ success: true, data: result });
  } catch (error) {
    if (db) await db.rollback();
    if (!error.archiveStatus) console.error('archive import:', error.code || error.name);
    return res.status(error.archiveStatus || 500).json({ success: false, error: error.archiveStatus ? error.message : 'Không thể nạp báo cáo. Dữ liệu ngày này chưa bị thay đổi.' });
  } finally {
    db?.release();
  }
};
