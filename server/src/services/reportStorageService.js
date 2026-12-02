const { readdir, stat, statfs } = require('node:fs/promises');
const path = require('node:path');

const caseFields = {
  transfer_cases: 'patient_name age address admission_time reason clinical_symptoms clinical_tests diagnosis initial_treatment progress_notes',
  surgery_cases: 'patient_name birth_year address admission_time reason clinical_symptoms clinical_tests preoperative_diagnosis consultation_order postoperative_diagnosis current_status',
  death_cases: 'patient_name age address admission_time reason admission_status clinical_symptoms medical_history clinical_tests diagnosis emergency_treatment final_outcome',
  critical_cases: 'patient_name age address admission_time medical_history clinical_symptoms clinical_tests diagnosis condition_summary treatment notes'
};

const textLength = (alias, fields) => fields.split(' ').map(field =>
  `COALESCE(OCTET_LENGTH(CAST(${alias}.${field} AS CHAR CHARACTER SET utf8mb4)), 0)`
).join(' + ');

const attachmentLength = `CASE
  WHEN c.images IS NULL OR TRIM(c.images) = '' THEN 0
  WHEN JSON_VALID(c.images) THEN
    CASE JSON_TYPE(c.images)
      WHEN 'ARRAY' THEN IF(JSON_LENGTH(c.images) > 0, OCTET_LENGTH(c.images), 0)
      WHEN 'OBJECT' THEN IF(JSON_CONTAINS_PATH(c.images, 'one', '$.url', '$.src'), OCTET_LENGTH(c.images), 0)
      WHEN 'STRING' THEN IF(TRIM(JSON_UNQUOTE(c.images)) <> '', OCTET_LENGTH(c.images), 0)
      ELSE 0
    END
  ELSE OCTET_LENGTH(c.images)
END`;

function reportStorageQuery(date) {
  const cases = Object.entries(caseFields).map(([table, fields]) => `
    SELECT c.report_id, SUM(${textLength('c', fields)}) AS textBytes,
      SUM(${attachmentLength}) AS imageBytes, COUNT(*) AS caseCount
    FROM ${table} c INNER JOIN selected_reports r ON r.id = c.report_id
    GROUP BY c.report_id`).join(' UNION ALL ');
  return `
    WITH selected_reports AS (
      SELECT id, report_date, department_code, status, doctor_name, nurse_name, overtime_staff, room, shift_time, report_data
      FROM reports ${date ? 'WHERE report_date = ?' : ''}
    ), case_storage AS (${cases}), case_totals AS (
      SELECT report_id, SUM(textBytes) AS textBytes, SUM(imageBytes) AS imageBytes, SUM(caseCount) AS caseCount
      FROM case_storage GROUP BY report_id
    ), report_storage AS (
      SELECT r.report_date AS date, r.department_code AS departmentCode, r.status, r.doctor_name AS doctorName,
        ${textLength('r', 'doctor_name nurse_name overtime_staff room shift_time report_data')} + COALESCE(c.textBytes, 0) AS textBytes,
        COALESCE(c.imageBytes, 0) AS imageBytes, COALESCE(c.caseCount, 0) AS caseCount
      FROM selected_reports r LEFT JOIN case_totals c ON c.report_id = r.id
    )`;
}

function byteTotals(row) {
  const textBytes = Number(row.textBytes) || 0;
  const imageBytes = Number(row.imageBytes) || 0;
  return { textBytes, imageBytes, totalBytes: textBytes + imageBytes };
}

async function getReportStorageByDay(connection) {
  const [rows] = await connection.query(reportStorageQuery() + `
    SELECT date, COUNT(*) AS reportCount, SUM(textBytes) AS textBytes, SUM(imageBytes) AS imageBytes
    FROM report_storage GROUP BY date ORDER BY date DESC`);
  return rows.map(row => ({ date: row.date, reportCount: Number(row.reportCount), ...byteTotals(row) }));
}

async function getDayDepartmentStorage(connection, date) {
  const [rows] = await connection.execute(reportStorageQuery(date) + ' SELECT * FROM report_storage', [date]);
  return rows.map(row => ({
    departmentCode: row.departmentCode, status: row.status, doctorName: row.doctorName,
    totalCasesCount: Number(row.caseCount), ...byteTotals(row)
  }));
}

async function directoryBytes(directory) {
  let bytes = 0n;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    try {
      if (entry.isDirectory()) bytes += await directoryBytes(filename);
      else if (entry.isFile()) bytes += (await stat(filename, { bigint: true })).size;
    } catch (error) {
      // MySQL can rotate a file between directory listing and stat.
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return bytes;
}

async function getDiskStorage(dataDirectory) {
  const [volume, mysqlBytes] = await Promise.all([statfs(dataDirectory, { bigint: true }), directoryBytes(dataDirectory)]);
  const blockSize = volume.frsize || volume.bsize;
  const totalBytes = Number(volume.blocks * blockSize);
  const freeBytes = Number(volume.bavail * blockSize);
  const usedBytes = Number((volume.blocks - volume.bfree) * blockSize);
  const percentage = bytes => totalBytes > 0 ? bytes / totalBytes * 100 : 0;
  const usagePercentage = percentage(usedBytes);
  return {
    drive: path.parse(dataDirectory).root,
    totalBytes, freeBytes, usedBytes, usagePercentage,
    mysqlBytes: Number(mysqlBytes),
    mysqlPercentage: percentage(Number(mysqlBytes)),
    statusLevel: usagePercentage >= 85 ? 'danger' : usagePercentage >= 70 ? 'warning' : 'safe'
  };
}

module.exports = { getReportStorageByDay, getDayDepartmentStorage, getDiskStorage };
