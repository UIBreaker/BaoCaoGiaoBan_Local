const pool = require('../config/db');
const { promisify } = require('node:util');
const compressSnapshot = promisify(require('node:zlib').gzip);

const safeVal = (v) => (v === undefined || v === null || v === '' ? null : v);
const safeJson = (v) => (v ? JSON.stringify(v) : null);

const safeImages = (imgVal) => {
  if (!imgVal) return null;
  if (Array.isArray(imgVal)) {
    return imgVal.length > 0 ? JSON.stringify(imgVal) : null;
  }
  if (typeof imgVal === 'string') {
    return imgVal.trim() ? imgVal : null;
  }
  return null;
};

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

const isReportLocked = (report) => {
  if (!report) return false;
  return Number(report.is_locked) === 1;
};

async function readSubmissionHistory(connection, reportId) {
  const [[history]] = await connection.execute(
    `SELECT CAST(MAX(id) AS CHAR) AS auditId,
       COALESCE(SUM(submission_kind = 'revision'), 0) AS revisionCount,
       COALESCE(MAX(submission_kind = 'initial'), 0) AS hasInitial
     FROM report_audit_logs WHERE report_id = ?`,
    [reportId]
  );
  return { auditId: history.auditId, revisionCount: Number(history.revisionCount), hasInitial: Number(history.hasInitial) === 1 };
}

const versionOf = (report, auditId) => report ? {
  id: report.id,
  auditId,
  updatedAt: report.updated_at instanceof Date ? report.updated_at.toISOString() : report.updated_at
} : null;

const caseTables = {
  transferCases: 'transfer_cases',
  surgeryCases: 'surgery_cases',
  deathCases: 'death_cases',
  criticalCases: 'critical_cases'
};

async function readReportSnapshot(connection, report, auditId) {
  const snapshot = {
    ...report,
    is_locked: Number(report.is_locked) === 1 ? 1 : 0,
    isLocked: Number(report.is_locked) === 1,
    version: versionOf(report, auditId)
  };
  for (const [field, table] of Object.entries(caseTables)) {
    const [rows] = await connection.query('SELECT * FROM ?? WHERE report_id = ? ORDER BY id ASC', [table, report.id]);
    snapshot[field] = rows.map(parseCaseImages);
  }
  return snapshot;
}

const createOrUpdateReport = async (req, res, next) => {
  if (req.user.role !== 'admin' && req.body.departmentCode !== req.user.departmentCode) {
    return res.status(403).json({ success: false, error: 'Không thể lưu báo cáo của khoa khác.' });
  }
  const connection = await pool.getConnection();
  try {
    if (pool.ensureSchema) {
      await pool.ensureSchema(connection);
    }
    await connection.beginTransaction();
    const {
      departmentCode,
      reportDate,
      doctorName,
      nurseName,
      overtimeStaff,
      room,
      shiftTime,
      reportData,
      status = 'submitted',
      expectedVersion,
      transferCases,
      surgeryCases,
      deathCases,
      criticalCases
    } = req.body;

    // Check if report exists
    const [existing] = await connection.execute(
      'SELECT id, is_locked, status, updated_at FROM reports WHERE department_code = ? AND report_date = ? FOR UPDATE',
      [departmentCode, reportDate]
    );

    // Permission and lock check
    if (existing.length > 0 && isReportLocked(existing[0])) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        error: 'Báo cáo đã khóa sổ. Vui lòng mở khóa sổ của khoa trước khi sửa số liệu.',
        isLocked: true
      });
    }

    const saved = existing[0];
    const history = saved ? await readSubmissionHistory(connection, saved.id)
      : { auditId: null, revisionCount: 0, hasInitial: false };
    const version = versionOf(saved, history.auditId);
    if (expectedVersion !== undefined && (
      (expectedVersion === null) !== (version === null) ||
      (version && (expectedVersion?.id !== version.id || expectedVersion?.auditId !== version.auditId ||
        expectedVersion?.updatedAt !== version.updatedAt))
    )) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        error: 'Báo cáo đã thay đổi trên máy chủ. Hãy tải lại bản mới nhất trước khi nộp.'
      });
    }
    const reportStatus = status || 'submitted';
    const hasPriorSubmission = saved?.status === 'submitted' || history.hasInitial || history.revisionCount > 0;
    const submissionKind = reportStatus === 'submitted' ? (hasPriorSubmission ? 'revision' : 'initial') : null;

    let reportId;
    if (existing.length > 0) {
      reportId = existing[0].id;
      await connection.execute(
        `UPDATE reports 
         SET doctor_name = ?, nurse_name = ?, overtime_staff = ?, room = ?, shift_time = ?, report_data = ?, status = ?
         WHERE id = ?`,
        [
          safeVal(doctorName),
          safeVal(nurseName),
          safeJson(overtimeStaff),
          safeVal(room),
          safeVal(shiftTime),
          JSON.stringify(reportData || {}),
          reportStatus,
          reportId
        ]
      );
      
      // Delete old sub-records before re-inserting
      await connection.execute('DELETE FROM transfer_cases WHERE report_id = ?', [reportId]);
      await connection.execute('DELETE FROM surgery_cases WHERE report_id = ?', [reportId]);
      await connection.execute('DELETE FROM death_cases WHERE report_id = ?', [reportId]);
      await connection.execute('DELETE FROM critical_cases WHERE report_id = ?', [reportId]);
    } else {
      const [result] = await connection.execute(
        `INSERT INTO reports (department_code, report_date, doctor_name, nurse_name, overtime_staff, room, shift_time, report_data, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          safeVal(departmentCode),
          safeVal(reportDate),
          safeVal(doctorName),
          safeVal(nurseName),
          safeJson(overtimeStaff),
          safeVal(room),
          safeVal(shiftTime),
          JSON.stringify(reportData || {}),
          reportStatus
        ]
      );
      reportId = result.insertId;
    }

    // Insert new transfer cases
    if (transferCases && Array.isArray(transferCases) && transferCases.length > 0) {
      for (const tc of transferCases) {
        const values = [
          safeVal(tc.patientName || tc.patient_name),
          safeVal(tc.age),
          safeVal(tc.address),
          safeVal(tc.admissionTime || tc.admission_time),
          safeVal(tc.reason),
          safeVal(tc.clinicalSymptoms || tc.clinical_symptoms),
          safeVal(tc.clinicalTests || tc.clinical_tests),
          safeVal(tc.diagnosis),
          safeVal(tc.initialTreatment || tc.initial_treatment),
          safeVal(tc.progressNotes || tc.progress_notes),
          safeImages(tc.images || tc.image_url || tc.imageUrl)
        ];
        if (tc.id || values.some(value => value !== null)) {
          await connection.execute(
            `INSERT INTO transfer_cases 
             (report_id, patient_name, age, address, admission_time, reason, clinical_symptoms, clinical_tests, diagnosis, initial_treatment, progress_notes, images)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [reportId, ...values]
          );
        }
      }
    }

    // Insert new surgery cases (Bệnh mổ)
    if (surgeryCases && Array.isArray(surgeryCases) && surgeryCases.length > 0) {
      for (const sc of surgeryCases) {
        const values = [
          safeVal(sc.patientName || sc.patient_name),
          safeVal(sc.birthYear || sc.birth_year || sc.age),
          safeVal(sc.address),
          safeVal(sc.admissionTime || sc.admission_time),
          safeVal(sc.reason),
          safeVal(sc.clinicalSymptoms || sc.clinical_symptoms),
          safeVal(sc.clinicalTests || sc.clinical_tests),
          safeVal(sc.preoperativeDiagnosis || sc.preoperative_diagnosis),
          safeVal(sc.consultationOrder || sc.consultation_order),
          safeVal(sc.postoperativeDiagnosis || sc.postoperative_diagnosis),
          safeVal(sc.currentStatus || sc.current_status),
          safeImages(sc.images || sc.image_url || sc.imageUrl)
        ];
        if (sc.id || values.some(value => value !== null)) {
          await connection.execute(
            `INSERT INTO surgery_cases 
             (report_id, patient_name, birth_year, address, admission_time, reason, clinical_symptoms, clinical_tests, preoperative_diagnosis, consultation_order, postoperative_diagnosis, current_status, images)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [reportId, ...values]
          );
        }
      }
    }

    // Insert new death cases (Bệnh tử vong)
    if (deathCases && Array.isArray(deathCases) && deathCases.length > 0) {
      for (const dc of deathCases) {
        const values = [
          safeVal(dc.patientName || dc.patient_name),
          safeVal(dc.age),
          safeVal(dc.address),
          safeVal(dc.admissionTime || dc.admission_time),
          safeVal(dc.reason),
          safeVal(dc.admissionStatus || dc.admission_status),
          safeVal(dc.clinicalSymptoms || dc.clinical_symptoms),
          safeVal(dc.medicalHistory || dc.medical_history),
          safeVal(dc.clinicalTests || dc.clinical_tests),
          safeVal(dc.diagnosis),
          safeVal(dc.emergencyTreatment || dc.emergency_treatment),
          safeVal(dc.finalOutcome || dc.final_outcome),
          safeImages(dc.images || dc.image_url || dc.imageUrl)
        ];
        if (dc.id || values.some(value => value !== null)) {
          await connection.execute(
            `INSERT INTO death_cases 
             (report_id, patient_name, age, address, admission_time, reason, admission_status, clinical_symptoms, medical_history, clinical_tests, diagnosis, emergency_treatment, final_outcome, images)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [reportId, ...values]
          );
        }
      }
    }

    // Insert new critical cases (Bệnh nặng theo dõi)
    if (criticalCases && Array.isArray(criticalCases) && criticalCases.length > 0) {
      for (const cc of criticalCases) {
        const values = [
          safeVal(cc.patientName || cc.patient_name),
          safeVal(cc.age),
          safeVal(cc.address),
          safeVal(cc.admissionTime || cc.admission_time),
          safeVal(cc.medicalHistory || cc.medical_history),
          safeVal(cc.clinicalSymptoms || cc.clinical_symptoms),
          safeVal(cc.clinicalTests || cc.clinical_tests),
          safeVal(cc.diagnosis),
          safeVal(cc.conditionSummary || cc.condition_summary),
          safeVal(cc.treatment),
          safeVal(cc.notes),
          safeImages(cc.images || cc.image_url || cc.imageUrl)
        ];
        if (cc.id || values.some(value => value !== null && value !== 'Bàn giao tua sau theo dõi tiếp')) {
          await connection.execute(
            `INSERT INTO critical_cases 
             (report_id, patient_name, age, address, admission_time, medical_history, clinical_symptoms, clinical_tests, diagnosis, condition_summary, treatment, notes, images)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [reportId, ...values]
          );
        }
      }
    }

    const clientIp = req.socket?.remoteAddress?.slice(0, 45);
    const actionType = saved ? 'UPDATE' : 'CREATE';
    const description = submissionKind === 'initial' ? 'Nộp báo cáo lần đầu'
      : submissionKind === 'revision' ? 'Cập nhật chỉnh sửa báo cáo' : 'Lưu bản nháp';
    let snapshot;
    if (submissionKind || expectedVersion !== undefined) {
      const [[report]] = await connection.execute('SELECT * FROM reports WHERE id = ?', [reportId]);
      snapshot = await readReportSnapshot(connection, report, null);
    }
    const storedSnapshot = submissionKind ? await compressSnapshot(JSON.stringify(snapshot)) : null;
    const [audit] = await connection.execute(
      `INSERT INTO report_audit_logs
       (report_id, department_code, report_date, action_type, doctor_name, nurse_name, ip_address, changes_summary, submission_kind, report_snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [reportId, departmentCode, reportDate, actionType, safeVal(String(doctorName ?? '').slice(0, 150)),
        safeVal(String(nurseName ?? '').slice(0, 150)), safeVal(clientIp),
        `${description} bởi BS. ${doctorName || 'N/A'}, ĐD. ${nurseName || 'N/A'}`, submissionKind, storedSnapshot]
    );
    const data = { id: reportId };
    const auditId = String(audit.insertId);
    if (expectedVersion !== undefined) {
      snapshot.version.auditId = auditId;
      data.report = snapshot;
    }
    if (submissionKind) {
      const [[{ submittedEpoch }]] = await connection.execute(
        'SELECT UNIX_TIMESTAMP(created_at) AS submittedEpoch FROM report_audit_logs WHERE id = ?', [auditId]
      );
      data.receipt = {
        id: auditId,
        submittedAt: new Date(Number(submittedEpoch) * 1000).toISOString(),
        revisionCount: history.revisionCount + Number(submissionKind === 'revision'),
        hasCompleteHistory: history.hasInitial || submissionKind === 'initial'
      };
    }
    await connection.commit();
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

const getReport = async (req, res, next) => {
  let connection;
  try {
    const { departmentCode, date } = req.params;
    
    // Auth check: normal user can only get their own dept, admin can get any
    if (req.user.role !== 'admin' && req.user.departmentCode !== departmentCode) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }

    connection = await pool.getConnection();
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const [[report]] = await connection.execute(
      'SELECT * FROM reports WHERE department_code = ? AND report_date = ?',
      [departmentCode, date]
    );

    let data = null;
    if (report) {
      const history = await readSubmissionHistory(connection, report.id);
      data = await readReportSnapshot(connection, report, history.auditId);
    }
    await connection.commit();
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const getReportsByDate = async (req, res, next) => {
  try {
    const { date } = req.params;
    
    if (req.user.role !== 'admin') {
       return res.status(403).json({ success: false, error: 'Access denied' });
    }

    const [reports] = await pool.execute(
      'SELECT * FROM reports WHERE report_date = ?',
      [date]
    );

    res.json({ success: true, data: reports });
  } catch (error) {
    next(error);
  }
};

const deleteReport = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { departmentCode, date } = req.params;

    if (req.user.role !== 'admin' && req.user.departmentCode !== departmentCode) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }

    await connection.beginTransaction();

    // 1. Tìm các report ID tương ứng
    const [reports] = await connection.execute(
      'SELECT id, is_locked, report_date FROM reports WHERE department_code = ? AND report_date = ? FOR UPDATE',
      [departmentCode, date]
    );

    if (reports.length > 0 && isReportLocked(reports[0])) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        error: 'Báo cáo đã khóa sổ. Vui lòng mở khóa sổ của khoa trước khi xóa.'
      });
    }

    for (const r of reports) {
      await connection.execute('DELETE FROM transfer_cases WHERE report_id = ?', [r.id]);
      await connection.execute('DELETE FROM surgery_cases WHERE report_id = ?', [r.id]);
      await connection.execute('DELETE FROM death_cases WHERE report_id = ?', [r.id]);
      await connection.execute('DELETE FROM critical_cases WHERE report_id = ?', [r.id]);
    }

    // 2. Dọn sạch các bản ghi mồ côi (nếu có)
    await connection.execute('DELETE FROM transfer_cases WHERE report_id NOT IN (SELECT id FROM reports)');
    await connection.execute('DELETE FROM surgery_cases WHERE report_id NOT IN (SELECT id FROM reports)');
    await connection.execute('DELETE FROM death_cases WHERE report_id NOT IN (SELECT id FROM reports)');
    await connection.execute('DELETE FROM critical_cases WHERE report_id NOT IN (SELECT id FROM reports)');

    // 3. Xóa báo cáo chính
    await connection.execute(
      'DELETE FROM reports WHERE department_code = ? AND report_date = ?',
      [departmentCode, date]
    );

    await connection.commit();

    // 4. Thu hồi dung lượng đĩa và làm mới chỉ số InnoDB
    try {
      await pool.query('OPTIMIZE TABLE death_cases, transfer_cases, critical_cases, surgery_cases, reports');
      await pool.query('ANALYZE TABLE death_cases, transfer_cases, critical_cases, surgery_cases, reports, users, staff_members');
    } catch (optErr) {
      // Bỏ qua lỗi optimize nếu môi trường cloud hạn chế
    }

    res.json({ success: true, message: 'Báo cáo và toàn bộ dữ liệu lâm sàng liên quan đã được xóa và giải phóng dung lượng thành công!' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

module.exports = { createOrUpdateReport, getReport, getReportsByDate, deleteReport };
