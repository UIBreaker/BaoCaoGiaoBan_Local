const pool = require('../config/db');
const { promisify } = require('node:util');
const compressSnapshot = promisify(require('node:zlib').gzip);
const { hasPagePermission } = require('../config/permissionCatalog');
const {
  MAX_MONTHLY_OVERTIME_HOURS,
  normalizeOvertimeEntry,
  parseJsonArraySafe,
  resolvePersonKey,
  roundHours,
  toISODateString,
  validateMonthlyOvertimeQuota
} = require('../utils/overtimeUtils');
const { applyOvertimeReallocations } = require('../utils/overtimeReallocation');

function getMonthBounds(dateStr) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(dateStr || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const start = `${match[1]}-${match[2]}-01`;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const endExclusive = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return {
    month: `${match[1]}-${match[2]}`,
    monthLabel: `${match[2]}/${match[1]}`,
    start,
    endExclusive
  };
}

async function loadMonthlyOvertimeContext(executor, reportDate, excludeDepartmentCode = '', excludeReportDate = '') {
  const bounds = getMonthBounds(reportDate);
  if (!bounds) return null;
  const [staffRows] = await executor.execute(
    `SELECT s.id, s.full_name, s.department, s.certificate, s.position,
            COALESCE(u.department_name, s.department) AS department_name
     FROM staff_members s
     LEFT JOIN users u ON s.department = u.department_code`
  );
  const [monthReports] = await executor.execute(
    `SELECT r.id, r.department_code,
            COALESCE(u.department_name, r.department_code) AS department_name,
            r.report_date, r.overtime_staff
     FROM reports r
     LEFT JOIN users u ON r.department_code = u.department_code
     WHERE r.report_date >= ? AND r.report_date < ? AND r.overtime_staff IS NOT NULL`,
    [bounds.start, bounds.endExclusive]
  );

  let activeReallocations = [];
  let monthLock = { monthKey: bounds.month, isLocked: false, lockedBy: null, lockedAt: null };
  try {
    const [reallocRows] = await executor.execute(
      `SELECT * FROM overtime_reallocations WHERE month_key = ? AND status = 'active' ORDER BY id ASC`,
      [bounds.month]
    );
    activeReallocations = reallocRows || [];
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  try {
    const [lockRows] = await executor.execute(
      `SELECT month_key, is_locked, locked_by, locked_at FROM overtime_month_locks WHERE month_key = ?`,
      [bounds.month]
    );
    if (lockRows && lockRows[0]) {
      monthLock = {
        monthKey: lockRows[0].month_key,
        isLocked: Number(lockRows[0].is_locked) === 1,
        lockedBy: lockRows[0].locked_by || null,
        lockedAt: lockRows[0].locked_at || null
      };
    }
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
  }

  const baseEntries = [];
  for (const report of monthReports) {
    const rDate = toISODateString(report.report_date);
    const rDept = String(report.department_code || '');
    if (excludeDepartmentCode && excludeReportDate && rDept === excludeDepartmentCode && rDate === excludeReportDate) {
      continue;
    }
    const items = parseJsonArraySafe(report.overtime_staff);
    items.forEach((rawItem, idx) => {
      const item = normalizeOvertimeEntry(rawItem, {
        reportDate: rDate,
        defaultDepartmentCode: rDept,
        defaultDepartmentName: report.department_name || rDept,
        staffDirectory: staffRows
      });
      if (!item || item.hours === null || !item.staffName) return;
      const personKey = resolvePersonKey(item, staffRows);
      if (!personKey) return;
      baseEntries.push({
        id: `${report.id || 0}-${idx}-0`,
        reportId: report.id || 0,
        sourceEntryIndex: idx,
        sourceSubIndex: 0,
        departmentCode: rDept,
        departmentName: report.department_name || item.departmentName || rDept,
        reportDate: rDate,
        staffId: item.staffId,
        staffName: item.staffName,
        certificate: item.certificate || '',
        personKey,
        startTime: item.startTime || '',
        endTime: item.endTime || '',
        hours: item.hours,
        workContent: item.workContent || ''
      });
    });
  }

  const effectiveEntries = applyOvertimeReallocations(baseEntries, activeReallocations);
  const usageByPersonKey = {};
  const daySlotsByPersonKey = {};

  for (const entry of effectiveEntries) {
    if (!entry.personKey || !(Number(entry.hours) > 0)) continue;
    if (!usageByPersonKey[entry.personKey]) {
      usageByPersonKey[entry.personKey] = {
        personKey: entry.personKey,
        staffName: entry.staffName,
        certificate: entry.certificate || '',
        hours: 0,
        entries: []
      };
    }
    usageByPersonKey[entry.personKey].hours = roundHours(usageByPersonKey[entry.personKey].hours + Number(entry.hours));
    usageByPersonKey[entry.personKey].entries.push({
      reportDate: entry.reportDate,
      departmentCode: entry.departmentCode,
      departmentName: entry.departmentName,
      startTime: entry.startTime,
      endTime: entry.endTime,
      hours: entry.hours
    });

    if (entry.reportDate === reportDate && entry.startTime && entry.endTime) {
      if (!daySlotsByPersonKey[entry.personKey]) daySlotsByPersonKey[entry.personKey] = [];
      daySlotsByPersonKey[entry.personKey].push({
        startTime: entry.startTime,
        endTime: entry.endTime,
        departmentName: entry.departmentName
      });
    }
  }

  return { ...bounds, staffDirectory: staffRows, usageByPersonKey, daySlotsByPersonKey, monthLock };
}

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
  const canEditDept = req.user.role === 'admin'
    || (req.user.permissions ? hasPagePermission(req.user, 'department_report', 'edit', req.body.departmentCode)
      : req.body.departmentCode === req.user.departmentCode);
  if (!canEditDept) {
    return res.status(403).json({ success: false, error: 'Không có quyền lưu báo cáo của khoa này.' });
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
      'SELECT id, is_locked, status, updated_at, overtime_staff FROM reports WHERE department_code = ? AND report_date = ? FOR UPDATE',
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

    const previousOvertimeList = parseJsonArraySafe(saved?.overtime_staff);
    const hasIncomingOvertime = Array.isArray(overtimeStaff) && overtimeStaff.length > 0;
    const hasPreviousOvertime = previousOvertimeList.length > 0;
    let sanitizedOvertime = null;
    let overtimeWarnings = [];

    if (hasIncomingOvertime || hasPreviousOvertime) {
      const overtimeCtx = await loadMonthlyOvertimeContext(connection, reportDate, departmentCode, reportDate);
      const defaultDeptName = overtimeCtx?.staffDirectory?.find(s => s.department === departmentCode)?.department_name
        || req.user?.departmentName
        || departmentCode;
      const normalizeForCompare = (list) => (list || [])
        .map(entry => normalizeOvertimeEntry(entry, {
          reportDate,
          defaultDepartmentCode: departmentCode,
          defaultDepartmentName: defaultDeptName,
          staffDirectory: overtimeCtx?.staffDirectory || []
        }))
        .filter(Boolean);

      const normalizedList = hasIncomingOvertime ? normalizeForCompare(overtimeStaff) : [];
      const normalizedPrev = hasPreviousOvertime ? normalizeForCompare(previousOvertimeList) : [];

      if (overtimeCtx?.monthLock?.isLocked) {
        const canonical = list => JSON.stringify(list.map(i => [
          i.staffName, i.departmentCode, i.startTime, i.endTime, i.hours, i.time, i.workContent
        ]));
        if (canonical(normalizedPrev) !== canonical(normalizedList)) {
          await connection.rollback();
          return res.status(403).json({
            success: false,
            error: `Bảng thêm giờ tháng ${overtimeCtx.monthLabel} đã được Admin khóa sổ, không thể thêm hoặc thay đổi danh sách trực thêm giờ.`
          });
        }
      }

      if (overtimeCtx && normalizedList.length > 0) {
        const check = validateMonthlyOvertimeQuota(
          normalizedList,
          overtimeCtx.usageByPersonKey,
          overtimeCtx.staffDirectory,
          {
            limit: MAX_MONTHLY_OVERTIME_HOURS,
            monthLabel: overtimeCtx.monthLabel,
            daySlotsByPersonKey: overtimeCtx.daySlotsByPersonKey
          }
        );
        // Mode B: block malformed/incomplete/overlapping entries, allow >20h morning submit with warning (blocked later at C08-HD export).
        if (check.fieldErrors.length > 0) {
          await connection.rollback();
          return res.status(400).json({
            success: false,
            error: check.fieldErrors.join(' '),
            overtimeFieldErrors: check.fieldErrors,
            overtimeViolations: check.violations
          });
        }
        overtimeWarnings = check.violations;
        sanitizedOvertime = normalizedList.map(({ isLegacyText, ...stored }) => stored);
      }
    }

    let reportId;
    if (existing.length > 0) {
      reportId = existing[0].id;
      const previousOvertimeJson = typeof existing[0].overtime_staff === 'string'
        ? existing[0].overtime_staff
        : safeJson(existing[0].overtime_staff);
      const nextOvertimeJson = safeJson(sanitizedOvertime);
      await connection.execute(
        `UPDATE reports 
         SET doctor_name = ?, nurse_name = ?, overtime_staff = ?, room = ?, shift_time = ?, report_data = ?, status = ?
         WHERE id = ?`,
        [
          safeVal(doctorName),
          safeVal(nurseName),
          nextOvertimeJson,
          safeVal(room),
          safeVal(shiftTime),
          JSON.stringify(reportData || {}),
          reportStatus,
          reportId
        ]
      );
      // If overtime entries changed on an unlocked report, revert stale reallocations attached to old indices.
      if (previousOvertimeJson !== nextOvertimeJson) {
        try {
          await connection.execute(
            `UPDATE overtime_reallocations
             SET status = 'reverted', reverted_at = NOW(), reverted_by = 'system:report_edited'
             WHERE report_id = ? AND status = 'active'`,
            [reportId]
          );
        } catch (err) {
          if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
        }
      }
      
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
          safeJson(sanitizedOvertime),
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
    const data = {
      id: reportId,
      overtimeWarnings,
      hasOverQuota: overtimeWarnings.length > 0
    };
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
    
    // Auth check: own/permitted department report access OR hospital-wide admin_reports viewer
    const canViewDept = req.user.role === 'admin'
      || (req.user.permissions
        ? (hasPagePermission(req.user, 'department_report', 'view', departmentCode)
          || hasPagePermission(req.user, 'admin_reports', 'view'))
        : req.user.departmentCode === departmentCode);
    if (!canViewDept) {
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
    
    if (req.user.role !== 'admin' && !hasPagePermission(req.user, 'admin_reports', 'view')) {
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
  let connection;
  try {
    const { departmentCode, date } = req.params;

    const canDeleteDept = req.user.role === 'admin'
      || (req.user.permissions ? hasPagePermission(req.user, 'department_report', 'delete', departmentCode)
        : req.user.departmentCode === departmentCode);
    if (!canDeleteDept) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }

    connection = await pool.getConnection();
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

    res.json({ success: true, message: 'Báo cáo và toàn bộ dữ liệu lâm sàng liên quan đã được xóa thành công!' });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally {
    connection?.release();
  }
};

const getOvertimeUsage = async (req, res, next) => {
  try {
    if (pool.ensureSchema) {
      await pool.ensureSchema(pool);
    }
    const date = String(req.query.date || '').trim();
    const excludeDepartment = String(req.query.excludeDepartment || '').trim();
    const excludeDate = String(req.query.excludeDate || '').trim();
    const ctx = await loadMonthlyOvertimeContext(pool, date, excludeDepartment, excludeDate);
    if (!ctx) {
      return res.status(400).json({ success: false, error: 'Ngày tra cứu không hợp lệ (YYYY-MM-DD).' });
    }
    res.set('Cache-Control', 'no-store').json({
      success: true,
      data: {
        month: ctx.month,
        monthLabel: ctx.monthLabel,
        limit: MAX_MONTHLY_OVERTIME_HOURS,
        monthLock: ctx.monthLock,
        usageByPersonKey: ctx.usageByPersonKey,
        daySlotsByPersonKey: ctx.daySlotsByPersonKey
      }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { createOrUpdateReport, getReport, getReportsByDate, deleteReport, getOvertimeUsage };
