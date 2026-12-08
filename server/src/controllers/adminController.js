const { getReportStorageByDay, getDayDepartmentStorage, getDiskStorage } = require('../services/reportStorageService');
const { database, data: mysqlDataDir } = require('../../../lan-trial/config.cjs');
const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const { ageDays, todayInVietnam, manualTrashDates, restoredDates, deletedDates } = require('./archiveTrashController');

const parseCaseImages = (caseItem) => {
  if (!caseItem) return caseItem;
  let images = caseItem.images;
  if (typeof images === 'string') {
    try {
      images = JSON.parse(images);
    } catch (e) {
      images = [images];
    }
  }
  return {
    ...caseItem,
    images: Array.isArray(images) ? images : (images ? [images] : [])
  };
};

const DEPARTMENT_ORDER = [
  'lck',
  'xn',
  'cdha',
  'hscc_tnt',
  'noi',
  'nhi',
  'nhiem',
  'san',
  'yhct_phcn',
  'ngoai_th',
  'ctch',
  'gmhs'
];

const OFFICIAL_DEPARTMENTS = require('../config/officialDepartments');

const getPresentationData = async (req, res, next) => {
  try {
    const { date } = req.params;

    const [reports] = await pool.execute(
      `SELECT r.*, u.department_name 
       FROM reports r
       JOIN users u ON r.department_code = u.department_code
       WHERE r.report_date = ? AND r.status = 'submitted'`,
      [date]
    );

    if (!reports || reports.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const reportIds = reports.map(r => r.id);
    const placeholders = reportIds.map(() => '?').join(',');

    // Parallel Batch Queries (Replaces 48 round trips with 4 single queries)
    const [
      [allTransfers],
      [allSurgeries],
      [allDeaths],
      [allCriticals]
    ] = await Promise.all([
      pool.query(`SELECT * FROM transfer_cases WHERE report_id IN (${placeholders})`, reportIds),
      pool.query(`SELECT * FROM surgery_cases WHERE report_id IN (${placeholders})`, reportIds),
      pool.query(`SELECT * FROM death_cases WHERE report_id IN (${placeholders}) ORDER BY id ASC`, reportIds),
      pool.query(`SELECT * FROM critical_cases WHERE report_id IN (${placeholders}) ORDER BY id ASC`, reportIds)
    ]);

    // In-memory Grouping by report_id (O(1) lookups)
    const transfersByReportId = new Map();
    const surgeriesByReportId = new Map();
    const deathsByReportId = new Map();
    const criticalsByReportId = new Map();

    (allTransfers || []).forEach(t => {
      if (!transfersByReportId.has(t.report_id)) transfersByReportId.set(t.report_id, []);
      transfersByReportId.get(t.report_id).push(parseCaseImages(t));
    });

    (allSurgeries || []).forEach(s => {
      if (!surgeriesByReportId.has(s.report_id)) surgeriesByReportId.set(s.report_id, []);
      surgeriesByReportId.get(s.report_id).push(parseCaseImages(s));
    });

    (allDeaths || []).forEach(d => {
      if (!deathsByReportId.has(d.report_id)) deathsByReportId.set(d.report_id, []);
      deathsByReportId.get(d.report_id).push(parseCaseImages(d));
    });

    (allCriticals || []).forEach(c => {
      if (!criticalsByReportId.has(c.report_id)) criticalsByReportId.set(c.report_id, []);
      criticalsByReportId.get(c.report_id).push(parseCaseImages(c));
    });

    const presentationData = reports.map(report => {
      let overtimeStaff = report.overtime_staff;
      if (typeof overtimeStaff === 'string') {
        try { overtimeStaff = JSON.parse(overtimeStaff); } catch (e) { overtimeStaff = []; }
      }

      return {
        ...report,
        overtime_staff: overtimeStaff,
        transferCases: transfersByReportId.get(report.id) || [],
        transfer_cases: transfersByReportId.get(report.id) || [],
        surgeryCases: surgeriesByReportId.get(report.id) || [],
        surgery_cases: surgeriesByReportId.get(report.id) || [],
        deathCases: deathsByReportId.get(report.id) || [],
        death_cases: deathsByReportId.get(report.id) || [],
        criticalCases: criticalsByReportId.get(report.id) || [],
        critical_cases: criticalsByReportId.get(report.id) || []
      };
    });

    // Sort by official 12-department sequence
    presentationData.sort((a, b) => {
      const idxA = DEPARTMENT_ORDER.indexOf(a.department_code);
      const idxB = DEPARTMENT_ORDER.indexOf(b.department_code);
      return (idxA !== -1 ? idxA : 999) - (idxB !== -1 ? idxB : 999);
    });

    res.json({ success: true, data: presentationData });
  } catch (error) {
    next(error);
  }
};

const getDepartmentStatus = async (req, res, next) => {
  try {
    const { date } = req.params;

    if (pool.ensureSchema) {
      try { await pool.ensureSchema(); } catch (e) {}
    }

    let users = [];
    try {
      const [dbUsers] = await pool.execute(
        "SELECT department_code, department_name FROM users WHERE role = 'department'"
      );
      users = dbUsers || [];
    } catch (userErr) {
      users = [];
    }

    // Merge DB users with official 12-department definitions so all 12 are always present
    const deptMap = new Map();
    OFFICIAL_DEPARTMENTS.forEach(d => {
      deptMap.set(d.code, { department_code: d.code, department_name: d.name });
    });
    users.forEach(u => {
      deptMap.set(u.department_code, { department_code: u.department_code, department_name: u.department_name });
    });
    const allDepts = Array.from(deptMap.values());

    let reports = [];
    try {
      const [res] = await pool.execute(
        'SELECT id, department_code, doctor_name, status, is_locked, locked_at, locked_by FROM reports WHERE report_date = ?',
        [date]
      );
      reports = res || [];
    } catch (e) {
      try {
        const [res] = await pool.execute(
          'SELECT id, department_code, doctor_name, status FROM reports WHERE report_date = ?',
          [date]
        );
        reports = (res || []).map(r => ({ ...r, is_locked: 0, locked_at: null, locked_by: null }));
      } catch (e2) {
        reports = [];
      }
    }

    const reportMap = {};
    const reportInfoMap = {};
    reports.forEach(r => {
      reportMap[r.department_code] = r.status;
      reportInfoMap[r.department_code] = {
        id: r.id,
        doctorName: r.doctor_name,
        isLocked: Boolean(r.is_locked),
        lockedAt: r.locked_at,
        lockedBy: r.locked_by
      };
    });

    const reportIds = reports.map(r => r.id).filter(Boolean);
    let transferCounts = {}, surgeryCounts = {}, deathCounts = {}, criticalCounts = {};

    if (reportIds.length > 0) {
      try {
        const placeholders = reportIds.map(() => '?').join(',');
        const [
          [tcRows],
          [scRows],
          [dcRows],
          [ccRows]
        ] = await Promise.all([
          pool.query(`SELECT report_id, COUNT(*) as cnt FROM transfer_cases WHERE report_id IN (${placeholders}) GROUP BY report_id`, reportIds),
          pool.query(`SELECT report_id, COUNT(*) as cnt FROM surgery_cases WHERE report_id IN (${placeholders}) GROUP BY report_id`, reportIds),
          pool.query(`SELECT report_id, COUNT(*) as cnt FROM death_cases WHERE report_id IN (${placeholders}) GROUP BY report_id`, reportIds),
          pool.query(`SELECT report_id, COUNT(*) as cnt FROM critical_cases WHERE report_id IN (${placeholders}) GROUP BY report_id`, reportIds)
        ]);

        (tcRows || []).forEach(r => { transferCounts[r.report_id] = r.cnt; });
        (scRows || []).forEach(r => { surgeryCounts[r.report_id] = r.cnt; });
        (dcRows || []).forEach(r => { deathCounts[r.report_id] = r.cnt; });
        (ccRows || []).forEach(r => { criticalCounts[r.report_id] = r.cnt; });
      } catch (countErr) {
        console.warn('Could not query case counts:', countErr.message);
      }
    }

    const statusData = allDepts.map(user => {
      const info = reportInfoMap[user.department_code] || {};
      const rId = info.id;
      return {
        departmentCode: user.department_code,
        departmentName: user.department_name,
        status: reportMap[user.department_code] || 'not_submitted',
        doctorName: info.doctorName || '',
        isLocked: info.isLocked || false,
        lockedAt: info.lockedAt || null,
        lockedBy: info.lockedBy || null,
        transferCasesCount: rId ? (transferCounts[rId] || 0) : 0,
        surgeryCasesCount: rId ? (surgeryCounts[rId] || 0) : 0,
        deathCasesCount: rId ? (deathCounts[rId] || 0) : 0,
        criticalCasesCount: rId ? (criticalCounts[rId] || 0) : 0
      };
    });

    // Sort by official 12-department sequence
    statusData.sort((a, b) => {
      const idxA = DEPARTMENT_ORDER.indexOf(a.departmentCode);
      const idxB = DEPARTMENT_ORDER.indexOf(b.departmentCode);
      return (idxA !== -1 ? idxA : 999) - (idxB !== -1 ? idxB : 999);
    });

    res.json({ success: true, data: statusData });
  } catch (error) {
    next(error);
  }
};

const getReportCalendar = async (req, res, next) => {
  try {
    const { month } = req.query;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
      return res.status(400).json({ success: false, error: 'Tháng không hợp lệ.' });
    }
    const [year, monthNumber] = month.split('-').map(Number);
    const nextMonth = monthNumber === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`;
    const [rows] = await pool.execute(
      `SELECT DATE_FORMAT(report_date, '%Y-%m-%d') AS date,
              COUNT(*) AS submitted_count,
              SUM(CASE WHEN is_locked = 1 THEN 1 ELSE 0 END) AS locked_count
       FROM reports
       WHERE status = 'submitted' AND report_date >= ? AND report_date < ?
       GROUP BY report_date ORDER BY report_date`,
      [`${month}-01`, nextMonth]
    );
    const [latestRows, manualTrash, restored, deleted] = await Promise.all([
      pool.execute("SELECT DATE_FORMAT(MAX(report_date), '%Y-%m-%d') AS latest_date FROM reports WHERE status = 'submitted' AND report_date <= ?", [todayInVietnam()]).then(result => result[0]),
      manualTrashDates(pool), restoredDates(pool), deletedDates(pool, `${month}-01`, nextMonth)
    ]);
    const days = rows.map(row => ({
      date: row.date,
      submittedCount: Number(row.submitted_count) || 0,
      lockedCount: Number(row.locked_count) || 0,
      storageStatus: manualTrash.has(row.date) || (ageDays(row.date) > 365 && !restored.has(row.date)) ? 'trash' : 'active'
    }));
    const existingDates = new Set(days.map(day => day.date));
    for (const record of deleted) {
      if (!existingDates.has(record.date)) days.push({ date: record.date, submittedCount: 0, lockedCount: 0, storageStatus: 'deleted', deletedAt: record.deletedAt, deletedReportCount: Number(record.reportCount) || 0 });
    }
    days.sort((a, b) => a.date.localeCompare(b.date));
    return res.json({ success: true, data: {
      month,
      latestReportDate: latestRows[0]?.latest_date || null,
      days
    } });
  } catch (error) {
    next(error);
  }
};

async function withStorageSnapshot(read) {
  const connection = await pool.getConnection();
  try {
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const data = await read(connection);
    await connection.commit();
    return data;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

const getDatabaseStats = async (req, res, next) => {
  try {
    const [physicalStorage, stats] = await Promise.all([
      getDiskStorage(mysqlDataDir),
      withStorageSnapshot(async connection => {
        const days = await getReportStorageByDay(connection);
        const reportStorage = days.reduce((total, day) => ({
          reportCount: total.reportCount + day.reportCount,
          textBytes: total.textBytes + day.textBytes,
          imageBytes: total.imageBytes + day.imageBytes,
          totalBytes: total.totalBytes + day.totalBytes
        }), { reportCount: 0, textBytes: 0, imageBytes: 0, totalBytes: 0 });

        const [tableStats] = await connection.query(`
          SELECT TABLE_NAME AS tableName, DATA_LENGTH AS dataBytes, INDEX_LENGTH AS indexBytes
          FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
          ORDER BY (DATA_LENGTH + INDEX_LENGTH) DESC, TABLE_NAME`);
        const tables = [];
        for (const { tableName, dataBytes, indexBytes } of tableStats) {
          const [[{ total }]] = await connection.query('SELECT COUNT(*) AS total FROM ??', [tableName]);
          const sizeBytes = Number(dataBytes) + Number(indexBytes);
          tables.push({ tableName, rowsCount: Number(total), dataBytes: Number(dataBytes), indexBytes: Number(indexBytes), sizeBytes });
        }
        return {
          reportStorage, tables, totalRows: tables.reduce((sum, table) => sum + table.rowsCount, 0),
          imageDays: days.filter(day => day.imageBytes > 0).map(({ date, imageBytes }) => ({ date, imageBytes }))
        };
      })
    ]);
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: { databaseName: database, physicalStorage, ...stats }
    });
  } catch (error) {
    next(error);
  }
};

const getReportsPayloadSize = async (req, res, next) => {
  const date = req.query.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    return res.status(400).json({ success: false, error: 'Ngày báo cáo phải theo định dạng YYYY-MM-DD và hợp lệ.' });
  }
  try {
    const data = await withStorageSnapshot(async connection => {
      const rows = await getDayDepartmentStorage(connection, date);
      const [users] = await connection.query("SELECT department_code, department_name FROM users WHERE role = 'department' ORDER BY id");
      const names = new Map(OFFICIAL_DEPARTMENTS.map(dept => [dept.code, dept.name]));
      const byDepartment = new Map(rows.map(row => [row.departmentCode, row]));
      for (const user of users) {
        if (byDepartment.has(user.department_code) && !names.has(user.department_code)) {
          names.set(user.department_code, user.department_name);
        }
      }
      for (const row of rows) {
        if (!names.has(row.departmentCode)) names.set(row.departmentCode, row.departmentCode);
      }

      const departments = Array.from(names, ([departmentCode, departmentName]) => ({
        departmentCode, departmentName, status: 'not_submitted', doctorName: null,
        textBytes: 0, imageBytes: 0, totalBytes: 0, totalCasesCount: 0,
        ...byDepartment.get(departmentCode)
      })).sort((a, b) => b.totalBytes - a.totalBytes);
      const totals = rows.reduce((sum, row) => ({
        grandTotalTextBytes: sum.grandTotalTextBytes + row.textBytes,
        grandTotalImageBytes: sum.grandTotalImageBytes + row.imageBytes,
        grandTotalBytes: sum.grandTotalBytes + row.totalBytes,
        submittedCount: sum.submittedCount + Number(row.status === 'submitted')
      }), { grandTotalTextBytes: 0, grandTotalImageBytes: 0, grandTotalBytes: 0, submittedCount: 0 });

      return { date, departments, totalDepartmentsCount: departments.length, ...totals };
    });
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const { generateHospitalExcelReport } = require('../services/excelExportService');

const exportReports = async (req, res, next) => {
  try {
    const date = req.query.date || req.params.date;
    if (!date) {
      return res.status(400).json({ success: false, error: 'Thiếu tham số ngày báo cáo (date=YYYY-MM-DD)' });
    }

    const [deptUsers] = await pool.execute(
      "SELECT department_code, department_name FROM users WHERE role = 'department'"
    );

    const [reports] = await pool.execute(
      `SELECT r.*, u.department_name 
       FROM reports r
       JOIN users u ON r.department_code = u.department_code
       WHERE r.report_date = ?`,
      [date]
    );

    const detailedReports = [];
    for (const report of reports) {
      const [transferCases] = await pool.execute(
        'SELECT * FROM transfer_cases WHERE report_id = ? ORDER BY id ASC',
        [report.id]
      );
      const [surgeryCases] = await pool.execute(
        'SELECT * FROM surgery_cases WHERE report_id = ? ORDER BY id ASC',
        [report.id]
      );
      const [deathCases] = await pool.execute(
        'SELECT * FROM death_cases WHERE report_id = ? ORDER BY id ASC',
        [report.id]
      );
      const [criticalCases] = await pool.execute(
        'SELECT * FROM critical_cases WHERE report_id = ? ORDER BY id ASC',
        [report.id]
      );

      let overtimeStaff = report.overtime_staff;
      if (typeof overtimeStaff === 'string') {
        try { overtimeStaff = JSON.parse(overtimeStaff); } catch (e) { overtimeStaff = []; }
      }

      let reportData = report.report_data;
      if (typeof reportData === 'string') {
        try { reportData = JSON.parse(reportData); } catch (e) { reportData = {}; }
      }

      detailedReports.push({
        ...report,
        report_data: reportData,
        overtime_staff: overtimeStaff,
        transferCases: (transferCases || []).map(parseCaseImages),
        surgeryCases: (surgeryCases || []).map(parseCaseImages),
        deathCases: (deathCases || []).map(parseCaseImages),
        criticalCases: (criticalCases || []).map(parseCaseImages)
      });
    }

    const workbook = await generateHospitalExcelReport(date, deptUsers, detailedReports);
    const filename = `Bao_Cao_Giao_Ban_Tong_Hop_${date}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    next(error);
  }
};

const getAllAccounts = async (req, res, next) => {
  try {
    const [users] = await pool.execute(
      'SELECT id, username, full_name, department_code, department_name, role, created_at, reset_requested, reset_requested_at, reset_zalo_phone, status FROM users WHERE deleted_at IS NULL'
    );

    users.sort((a, b) => {
      if (a.role === 'admin' && b.role !== 'admin') return -1;
      if (b.role === 'admin' && a.role !== 'admin') return 1;
      const idxA = DEPARTMENT_ORDER.indexOf(a.department_code);
      const idxB = DEPARTMENT_ORDER.indexOf(b.department_code);
      return (idxA !== -1 ? idxA : 999) - (idxB !== -1 ? idxB : 999);
    });

    res.json({ success: true, data: users });
  } catch (error) {
    next(error);
  }
};

const updateAccountPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || String(newPassword).trim() === '') {
      return res.status(400).json({ success: false, error: 'Mật khẩu mới không được để trống' });
    }

    const [existing] = await pool.execute('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản người dùng' });
    }

    const password_hash = await bcrypt.hash(String(newPassword).trim(), 10);
    const [updated] = await pool.execute(
      'UPDATE users SET password_hash = ?, must_change_password = 0, reset_requested = 0, reset_requested_at = NULL, reset_zalo_phone = NULL, auth_version = auth_version + 1 WHERE id = ? AND auth_version = ? AND deleted_at IS NULL',
      [password_hash, id, existing[0].auth_version]
    );
    if (!updated.affectedRows) return res.status(409).json({ success: false, error: 'Tài khoản vừa thay đổi. Vui lòng thử lại.' });

    res.json({
      success: true,
      message: `Đã cập nhật mật khẩu thành công cho tài khoản "${existing[0].username}" (${existing[0].department_name})!`
    });
  } catch (error) {
    next(error);
  }
};

const updateAccountDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { username, department_name, department_code, role, newPassword } = req.body;

    const [existing] = await pool.execute('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, error: 'Không tìm thấy tài khoản' });
    }

    let query = 'UPDATE users SET username = ?, department_name = ?, department_code = ?, role = ?';
    const params = [
      username || existing[0].username,
      department_name || existing[0].department_name,
      department_code || existing[0].department_code,
      role || existing[0].role
    ];

    if (newPassword && String(newPassword).trim() !== '') {
      const password_hash = await bcrypt.hash(String(newPassword).trim(), 10);
      query += ', password_hash = ?, must_change_password = 0, reset_requested = 0, reset_requested_at = NULL, reset_zalo_phone = NULL, auth_version = auth_version + 1';
      params.push(password_hash);
    }

    query += ' WHERE id = ? AND deleted_at IS NULL';
    params.push(id);

    await pool.execute(query, params);

    const [updated] = await pool.execute('SELECT id, username, department_code, department_name, role FROM users WHERE id = ?', [id]);

    res.json({
      success: true,
      message: `Đã cập nhật thông tin tài khoản "${updated[0].username}" thành công!`,
      data: updated[0]
    });
  } catch (error) {
    next(error);
  }
};

const createAccount = async (req, res, next) => {
  try {
    const { username, password, department_code, department_name, role } = req.body;

    if (!username || !password || !department_code || !department_name) {
      return res.status(400).json({ success: false, error: 'Vui lòng điền đầy đủ thông tin tài khoản và mật khẩu' });
    }

    const [existing] = await pool.execute('SELECT id FROM users WHERE username = ?', [username]);
    if (existing.length > 0) {
      return res.status(400).json({ success: false, error: 'Tên đăng nhập đã tồn tại trên hệ thống' });
    }

    const password_hash = await bcrypt.hash(String(password).trim(), 10);
    const [result] = await pool.execute(
      'INSERT INTO users (username, password_hash, department_code, department_name, role) VALUES (?, ?, ?, ?, ?)',
      [username.trim(), password_hash, department_code.trim(), department_name.trim(), role || 'department']
    );

    res.json({
      success: true,
      message: `Đã tạo tài khoản "${username}" thành công!`,
      data: { id: result.insertId, username, department_code, department_name, role: role || 'department' }
    });
  } catch (error) {
    next(error);
  }
};

const getAuditLogs = async (req, res, next) => {
  try {
    const { date, departmentCode } = req.query;
    let sql = `
      SELECT a.id, a.report_id, a.department_code, a.report_date, a.action_type,
        a.doctor_name, a.nurse_name, a.ip_address, a.changes_summary, a.created_at,
        a.submission_kind, u.department_name
      FROM report_audit_logs a
      LEFT JOIN users u ON a.department_code = u.department_code
      WHERE 1=1
    `;
    const params = [];
    if (date) {
      sql += ' AND a.report_date = ?';
      params.push(date);
    }
    if (departmentCode) {
      sql += ' AND a.department_code = ?';
      params.push(departmentCode);
    }
    sql += ' ORDER BY a.created_at DESC LIMIT 100';

    const [logs] = await pool.execute(sql, params);
    res.json({ success: true, data: logs });
  } catch (error) {
    next(error);
  }
};

const toggleReportLock = async (req, res, next) => {
  try {
    const { departmentCode, date } = req.params;
    const { isLocked } = req.body;

    const [existing] = await pool.execute(
      'SELECT id, is_locked, doctor_name, nurse_name FROM reports WHERE department_code = ? AND report_date = ?',
      [departmentCode, date]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        error: `Khoa phòng này chưa nộp báo cáo cho ngày ${date}, không thể thực hiện khóa/mở khóa.`
      });
    }

    const report = existing[0];
    const newLockedStatus = isLocked !== undefined ? (isLocked ? 1 : 0) : (report.is_locked ? 0 : 1);
    const adminUser = req.user?.username || req.user?.doctor_name || 'Admin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null;

    await pool.execute(
      `UPDATE reports 
       SET is_locked = ?, locked_at = ${newLockedStatus ? 'NOW()' : 'NULL'}, locked_by = ? 
       WHERE id = ?`,
      [newLockedStatus, newLockedStatus ? adminUser : null, report.id]
    );

    // Write audit log
    try {
      const actionSummary = `[${newLockedStatus ? 'KHÓA SỔ GIAO BAN' : 'MỞ KHÓA BÁO CÁO'}] Admin "${adminUser}" đã ${newLockedStatus ? 'khóa sổ' : 'mở khóa'} báo cáo khoa ${departmentCode} ngày ${date}`;
      await pool.execute(
        `INSERT INTO report_audit_logs 
         (report_id, department_code, report_date, action_type, doctor_name, ip_address, changes_summary)
         VALUES (?, ?, ?, 'UPDATE', ?, ?, ?)`,
        [report.id, departmentCode, date, adminUser, clientIp, actionSummary]
      );
    } catch (auditErr) {
      console.warn('Audit log write warning:', auditErr.message);
    }

    res.json({
      success: true,
      isLocked: Boolean(newLockedStatus),
      message: newLockedStatus 
        ? `Đã KHÓA SỔ báo cáo khoa ${departmentCode} ngày ${date} thành công!` 
        : `Đã MỞ KHÓA báo cáo khoa ${departmentCode} ngày ${date} thành công! Khoa phòng có thể chỉnh sửa lại số liệu.`
    });
  } catch (error) {
    next(error);
  }
};

const toggleLockAllReports = async (req, res, next) => {
  try {
    const { date } = req.params;
    const { isLocked } = req.body;
    if (isLocked !== true) {
      return res.status(400).json({ success: false, error: 'Chỉ có thể mở khóa từng khoa trong chi tiết báo cáo.' });
    }
    const adminUser = req.user?.username || 'Admin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null;

    const [result] = await pool.execute(
      `UPDATE reports 
       SET is_locked = 1, locked_at = NOW(), locked_by = ?
       WHERE report_date = ? AND status = 'submitted' AND is_locked = 0`,
      [adminUser, date]
    );

    // Write audit log
    try {
      const actionSummary = `[KHÓA SỔ TOÀN VIỆN] Admin "${adminUser}" đã khóa các báo cáo đã nộp ngày ${date} (${result.affectedRows} khoa)`;
      await pool.execute(
        `INSERT INTO report_audit_logs 
         (report_id, department_code, report_date, action_type, doctor_name, ip_address, changes_summary)
         VALUES (0, 'ALL', ?, 'UPDATE', ?, ?, ?)`,
        [date, adminUser, clientIp, actionSummary]
      );
    } catch (auditErr) {}

    res.json({
      success: true,
      affectedRows: result.affectedRows,
      isLocked: true,
      message: `Đã KHÓA SỔ cho ${result.affectedRows} báo cáo ngày ${date}!`
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/reports/check-target-date
 * Kiểm tra xem ngày đích có thể nhận báo cáo chuyển đến hay không
 * Query: departmentCode, targetDate
 */
const checkTargetDate = async (req, res, next) => {
  try {
    const { departmentCode, targetDate } = req.query;

    if (!departmentCode || !targetDate) {
      return res.status(400).json({ success: false, error: 'Thiếu thông tin khoa phòng hoặc ngày đích.' });
    }

    // 1. Kiểm tra xem khoa này đã nộp báo cáo ở ngày đích chưa
    const [existingReport] = await pool.execute(
      'SELECT id, doctor_name, nurse_name, created_at FROM reports WHERE department_code = ? AND report_date = ?',
      [departmentCode, targetDate]
    );

    if (existingReport.length > 0) {
      return res.json({
        success: true,
        canMove: false,
        isExisting: true,
        isLocked: false,
        reason: `Khoa đã có báo cáo nộp ở ngày ${targetDate} (BS: ${existingReport[0].doctor_name || '—'}). Không thể chuyển đè lên.`
      });
    }

    // 2. Kiểm tra xem ngày đích có đang bị khóa sổ không
    const [lockedReports] = await pool.execute(
      'SELECT COUNT(*) as locked_count FROM reports WHERE report_date = ? AND is_locked = 1',
      [targetDate]
    );
    const lockedCount = Number(lockedReports[0]?.locked_count || 0);

    if (lockedCount > 0) {
      return res.json({
        success: true,
        canMove: false,
        isExisting: false,
        isLocked: true,
        reason: `Ngày ${targetDate} hiện đang bị KHÓA SỔ GIAO BAN (${lockedCount} khoa đang khóa). Bắt buộc Admin phải mở khóa ngày đó trước khi chuyển.`
      });
    }

    // 3. Đủ điều kiện chuyển
    return res.json({
      success: true,
      canMove: true,
      isExisting: false,
      isLocked: false,
      reason: `Ngày ${targetDate} hoàn toàn trống và chưa khóa sổ. Đủ điều kiện chuyển báo cáo!`
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/reports/move-date
 * Chuyển báo cáo của khoa từ fromDate sang toDate
 * Body: { departmentCode, fromDate, toDate }
 */
const moveReportDate = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { departmentCode, fromDate, toDate } = req.body;
    const adminUser = req.user?.username || req.user?.doctor_name || 'Admin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || null;

    if (!departmentCode || !fromDate || !toDate) {
      return res.status(400).json({ success: false, error: 'Vui lòng cung cấp đầy đủ Mã khoa, Ngày nguồn và Ngày đích.' });
    }

    if (fromDate === toDate) {
      return res.status(400).json({ success: false, error: 'Ngày đích phải khác ngày hiện tại của báo cáo.' });
    }

    await connection.beginTransaction();

    // 1. Kiểm tra báo cáo nguồn
    const [sourceReports] = await connection.execute(
      'SELECT id, department_code, report_date, doctor_name, nurse_name, is_locked FROM reports WHERE department_code = ? AND report_date = ? FOR UPDATE',
      [departmentCode, fromDate]
    );

    if (sourceReports.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: `Không tìm thấy báo cáo của khoa ${departmentCode} vào ngày ${fromDate}.` });
    }

    const sourceReport = sourceReports[0];
    if (Number(sourceReport.is_locked) === 1) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        error: 'Báo cáo đã khóa sổ. Vui lòng mở khóa sổ của khoa trước khi chuyển ngày.'
      });
    }

    // 2. Kiểm tra ngày đích: đã có báo cáo của khoa này chưa?
    const [targetExisting] = await connection.execute(
      'SELECT id FROM reports WHERE department_code = ? AND report_date = ?',
      [departmentCode, toDate]
    );

    if (targetExisting.length > 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        error: `Khoa ${departmentCode} đã có báo cáo nộp ở ngày đích (${toDate}). Không được phép chuyển đè làm mất dữ liệu.`
      });
    }

    // 3. Kiểm tra ngày đích có bị khóa sổ không
    const [lockedCheck] = await connection.execute(
      'SELECT COUNT(*) as locked_count FROM reports WHERE report_date = ? AND is_locked = 1',
      [toDate]
    );
    if (Number(lockedCheck[0]?.locked_count || 0) > 0) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        error: `Ngày đích (${toDate}) đang bị KHÓA SỔ GIAO BAN. Vui lòng mở khóa sổ ngày đó trước khi chuyển.`
      });
    }

    // 4. Thực hiện chuyển ngày trong reports
    await connection.execute(
      'UPDATE reports SET report_date = ?, updated_at = NOW() WHERE id = ?',
      [toDate, sourceReport.id]
    );

    // 5. Cập nhật report_date trong report_audit_logs của report_id này
    await connection.execute(
      'UPDATE report_audit_logs SET report_date = ? WHERE report_id = ?',
      [toDate, sourceReport.id]
    );

    // 6. Ghi lại Audit Log hành động chuyển ngày
    const actionSummary = `[CHUYỂN NGÀY BÁO CÁO] Admin "${adminUser}" đã chuyển báo cáo khoa ${departmentCode} từ ngày ${fromDate} sang ngày ${toDate}. Kíp trực ban đầu: BS. ${sourceReport.doctor_name || '—'}, ĐD. ${sourceReport.nurse_name || '—'}`;
    await connection.execute(
      `INSERT INTO report_audit_logs 
       (report_id, department_code, report_date, action_type, doctor_name, ip_address, changes_summary)
       VALUES (?, ?, ?, 'UPDATE', ?, ?, ?)`,
      [sourceReport.id, departmentCode, toDate, adminUser, clientIp, actionSummary]
    );

    await connection.commit();

    res.json({
      success: true,
      message: `Đã chuyển báo cáo khoa ${departmentCode} từ ngày ${fromDate} sang ngày ${toDate} thành công!`,
      data: {
        reportId: sourceReport.id,
        departmentCode,
        fromDate,
        toDate
      }
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

module.exports = { 
  getPresentationData, 
  getDepartmentStatus, 
  getReportCalendar,
  getDatabaseStats, 
  getReportsPayloadSize,
  getAuditLogs,
  exportReports,
  getAllAccounts,
  updateAccountPassword,
  updateAccountDetails,
  createAccount,
  toggleReportLock,
  toggleLockAllReports,
  checkTargetDate,
  moveReportDate
};
