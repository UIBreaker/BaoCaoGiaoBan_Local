const pool = require('../config/db');
const { promisify } = require('node:util');
const decompressSnapshot = promisify(require('node:zlib').gunzip);

const DEPARTMENT_NAMES = {
  lck: 'Khoa Liên Chuyên Khoa',
  xn: 'Khoa Xét Nghiệm',
  cdha: 'Khoa Chẩn Đoán Hình Ảnh',
  hscc_tnt: 'Khoa Hồi Sức Cấp Cứu - Thận Nhân Tạo',
  noi: 'Khoa Nội Tổng Hợp',
  nhi: 'Khoa Nhi',
  nhiem: 'Khoa Nhiễm',
  san: 'Khoa Phụ Sản',
  yhct_phcn: 'Khoa Y Học Cổ Truyền - PHCN',
  ngoai_th: 'Khoa Ngoại Tổng Hợp',
  ctch: 'Khoa Chấn Thương Chỉnh Hình',
  gmhs: 'Khoa Gây Mê Hồi Sức'
};

const CORE_12_DEPTS = [
  'hscc_tnt', 'noi', 'ngoai_th', 'ctch', 'san', 'nhi', 'nhiem', 'gmhs', 'yhct_phcn', 'cdha', 'xn', 'lck'
];

const isoTimestamp = (epoch) => epoch == null ? null : new Date(Number(epoch) * 1000).toISOString();
const vietnamToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const isDate = (date) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
  && new Date(`${date}T00:00:00Z`).toJSON()?.slice(0, 10) === date;

const getShiftReportHistory = async (req, res, next) => {
  let connection;
  try {
    const { date, startDate, endDate, departmentCode, searchTerm, status } = req.query;
    const targetDate = date ?? vietnamToday();
    const ranged = startDate != null || endDate != null;
    if (!isDate(targetDate) || (ranged && (!isDate(startDate) || !isDate(endDate) || startDate > endDate))) {
      return res.status(400).json({ success: false, error: 'Chọn ngày trực hoặc khoảng ngày hợp lệ.' });
    }

    const conditions = [ranged ? 'r.report_date BETWEEN ? AND ?' : 'r.report_date = ?'];
    const params = ranged ? [startDate, endDate] : [targetDate];
    if (typeof departmentCode === 'string' && departmentCode !== 'all') {
      conditions.push('r.department_code = ?');
      params.push(departmentCode);
    }
    if (['submitted', 'draft'].includes(status)) {
      conditions.push('r.status = ?');
      params.push(status);
    }
    if (typeof searchTerm === 'string' && searchTerm.trim()) {
      const term = `%${searchTerm.trim()}%`;
      const matchingCodes = Object.keys(DEPARTMENT_NAMES).filter(code =>
        DEPARTMENT_NAMES[code].toLocaleLowerCase('vi').includes(searchTerm.trim().toLocaleLowerCase('vi')));
      const departmentMatch = matchingCodes.length ? ` OR r.department_code IN (${matchingCodes.map(() => '?').join(',')})` : '';
      conditions.push(`(r.doctor_name LIKE ? OR r.nurse_name LIKE ? OR r.department_code LIKE ?${departmentMatch})`);
      params.push(term, term, term, ...matchingCodes);
    }

    connection = await pool.getConnection();
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const [rows] = await connection.execute(`
      SELECT r.id, r.department_code, r.report_date, r.doctor_name, r.nurse_name, r.status, r.is_locked,
        UNIX_TIMESTAMP(r.created_at) AS created_epoch,
        (SELECT COUNT(*) FROM surgery_cases sc WHERE sc.report_id = r.id) AS surgery_count,
        (SELECT COUNT(*) FROM transfer_cases tc WHERE tc.report_id = r.id) AS transfer_count,
        (SELECT COUNT(*) FROM critical_cases cc WHERE cc.report_id = r.id) AS critical_count,
        (SELECT COUNT(*) FROM death_cases dc WHERE dc.report_id = r.id) AS death_count
      FROM reports r WHERE ${conditions.join(' AND ')}
      ORDER BY r.report_date DESC, r.id DESC
    `, params);

    const logsByReport = new Map(rows.map(row => [row.id, []]));
    if (rows.length) {
      const [logs] = await connection.execute(`
        SELECT CAST(a.id AS CHAR) AS id, a.report_id, a.changes_summary, a.submission_kind,
          a.report_snapshot IS NOT NULL AS has_snapshot, UNIX_TIMESTAMP(a.created_at) AS epoch
        FROM report_audit_logs a JOIN reports r ON r.id = a.report_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY a.id
      `, params);
      for (const log of logs) {
        logsByReport.get(log.report_id)?.push({
          id: log.id,
          changesSummary: log.changes_summary || '',
          submissionKind: log.submission_kind,
          hasSnapshot: Boolean(log.has_snapshot),
          createdAt: isoTimestamp(log.epoch)
        });
      }
    }

    const history = rows.map(row => {
      const revisionLogs = logsByReport.get(row.id);
      const submissions = revisionLogs.filter(log => log.submissionKind);
      const caseCounts = {
        surgery: Number(row.surgery_count),
        transfer: Number(row.transfer_count),
        critical: Number(row.critical_count),
        death: Number(row.death_count)
      };
      caseCounts.total = Object.values(caseCounts).reduce((sum, count) => sum + count, 0);
      return {
        id: row.id,
        departmentCode: row.department_code,
        departmentName: DEPARTMENT_NAMES[row.department_code] || row.department_code,
        reportDate: row.report_date,
        doctorName: row.doctor_name || '',
        nurseName: row.nurse_name || '',
        isLocked: Boolean(row.is_locked),
        status: row.status,
        createdAt: isoTimestamp(row.created_epoch),
        firstSubmittedAt: submissions.find(log => log.submissionKind === 'initial')?.createdAt ?? null,
        lastSubmittedAt: submissions.at(-1)?.createdAt ?? null,
        editCount: submissions.filter(log => log.submissionKind === 'revision').length,
        revisionLogs,
        caseCounts
      };
    });
    history.sort((left, right) =>
      (right.lastSubmittedAt || right.createdAt || '').localeCompare(left.lastSubmittedAt || left.createdAt || ''));

    const [dateReports] = ranged ? [[]] : await connection.execute(`
      SELECT r.department_code, r.status, r.doctor_name,
        (SELECT UNIX_TIMESTAMP(a.created_at) FROM report_audit_logs a
         WHERE a.report_id = r.id AND a.submission_kind IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS submitted_epoch
      FROM reports r WHERE r.report_date = ?
    `, [targetDate]);
    await connection.commit();
    const reportsByDept = new Map(dateReports.map(row => [row.department_code, row]));
    const matrix12Depts = ranged ? [] : CORE_12_DEPTS.map(code => {
      const report = reportsByDept.get(code);
      return {
        departmentCode: code,
        departmentName: DEPARTMENT_NAMES[code],
        status: report?.status ?? null,
        doctorName: report?.doctor_name ?? null,
        submittedAt: isoTimestamp(report?.submitted_epoch)
      };
    });
    const totalSubmitted = matrix12Depts.filter(dept => dept.status === 'submitted').length;
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        history,
        matrix12Depts,
        summary: { targetDate, totalSubmitted, totalDepts: matrix12Depts.length }
      }
    });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const getShiftReportVersion = async (req, res, next) => {
  try {
    const { reportId, versionId } = req.params;
    if (!/^\d{1,10}$/.test(reportId) || !/^\d{1,20}$/.test(versionId)) {
      return res.status(400).json({ success: false, error: 'Mã báo cáo hoặc lượt nộp không hợp lệ.' });
    }
    const [[version]] = await pool.execute(`
      SELECT a.report_snapshot, UNIX_TIMESTAMP(a.created_at) AS epoch
      FROM report_audit_logs a JOIN reports r ON r.id = a.report_id
      WHERE a.report_id = ? AND a.id = ? AND a.submission_kind IS NOT NULL AND a.report_snapshot IS NOT NULL
    `, [reportId, versionId]);
    if (!version) {
      return res.status(404).json({ success: false, error: 'Lượt nộp này không có nội dung lưu trữ.' });
    }
    const report = JSON.parse((await decompressSnapshot(version.report_snapshot)).toString('utf8'));
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: { id: versionId, submittedAt: isoTimestamp(version.epoch), report }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/submission-history/custom-forms
 * Lịch sử nộp Bản Ghi Biểu Mẫu Tùy Chỉnh (Custom Forms)
 */
const getCustomFormsHistory = async (req, res, next) => {
  try {
    const { date, startDate, endDate, formCode, formId, username, departmentCode, searchTerm } = req.query;

    let whereClauses = [];
    let queryParams = [];

    // Date filtering
    if (startDate && endDate) {
      whereClauses.push('cfs.submission_date BETWEEN ? AND ?');
      queryParams.push(startDate, endDate);
    } else if (date) {
      whereClauses.push('cfs.submission_date = ?');
      queryParams.push(date);
    }

    // Form filter
    if (formId && formId !== 'all') {
      whereClauses.push('cfs.form_id = ?');
      queryParams.push(formId);
    } else if (formCode && formCode !== 'all') {
      whereClauses.push('cf.code = ?');
      queryParams.push(formCode);
    }

    // Submitter username
    if (username && username.trim()) {
      whereClauses.push('cfs.submitted_by_user = ?');
      queryParams.push(username.trim());
    }

    // Department filter
    if (departmentCode && departmentCode !== 'all') {
      whereClauses.push('cfs.department_code = ?');
      queryParams.push(departmentCode);
    }

    // Search term
    if (searchTerm && searchTerm.trim()) {
      const term = `%${searchTerm.trim()}%`;
      whereClauses.push('(cf.title LIKE ? OR cf.code LIKE ? OR cfs.submitted_by_user LIKE ? OR su.full_name LIKE ? OR u.full_name LIKE ?)');
      queryParams.push(term, term, term, term, term);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const sql = `
      SELECT 
        cfs.id,
        cfs.form_id,
        cf.code AS form_code,
        cf.title AS form_title,
        cf.form_type,
        cf.theme_color,
        cfs.submitted_by_user,
        COALESCE(su.full_name, u.full_name, cfs.submitted_by_user) AS submitted_by_name,
        cfs.department_code,
        COALESCE(su.department_name, u.department_name, cfs.department_code) AS department_name,
        COALESCE(su.avatar_url, u.avatar_url, '') AS avatar_url,
        cfs.submission_date,
        cfs.status,
        cfs.submission_data,
        UNIX_TIMESTAMP(cfs.created_at) AS created_epoch,
        UNIX_TIMESTAMP(cfs.updated_at) AS updated_epoch
      FROM custom_form_submissions cfs
      JOIN custom_forms cf ON cfs.form_id = cf.id
      LEFT JOIN system_users su ON cfs.submitted_by_user = su.username
      LEFT JOIN users u ON cfs.submitted_by_user = u.username
      ${whereSql}
      ORDER BY cfs.created_at DESC
    `;

    const [rows] = await pool.execute(sql, queryParams);

    // List of active custom forms for dropdown filter
    const [formsList] = await pool.execute(
      `SELECT cf.id, cf.code, cf.title, cf.form_type, cf.theme_color,
              (SELECT COUNT(*) FROM custom_form_submissions cfs WHERE cfs.form_id = cf.id) AS total_submissions
       FROM custom_forms cf
       WHERE cf.is_active = 1
       ORDER BY cf.title ASC`
    );

    // Today's total count
    const today = new Date().toISOString().split('T')[0];
    const [todayCount] = await pool.execute(
      'SELECT COUNT(*) AS count FROM custom_form_submissions WHERE submission_date = ?',
      [today]
    );

    res.json({
      success: true,
      data: {
        history: rows.map(({ created_epoch, updated_epoch, ...row }) => ({
          ...row, created_at: isoTimestamp(created_epoch), updated_at: isoTimestamp(updated_epoch)
        })),
        formsList,
        summary: {
          totalSubmissions: rows.length,
          todaySubmissionsCount: todayCount[0]?.count || 0,
          totalFormsActive: formsList.length
        }
      }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getShiftReportHistory,
  getShiftReportVersion,
  getCustomFormsHistory
};
