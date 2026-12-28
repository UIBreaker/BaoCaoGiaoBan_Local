import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FaAmbulance,
  FaCalendarCheck,
  FaCheck,
  FaCheckCircle,
  FaChevronDown,
  FaChevronUp,
  FaClock,
  FaEdit,
  FaExclamationCircle,
  FaFileExcel,
  FaFilePdf,
  FaHeartbeat,
  FaHospital,
  FaProcedures,
  FaSignOutAlt,
  FaSyncAlt,
  FaUserMd,
  FaUserNurse
} from 'react-icons/fa';
import { Badge, Button, Card } from '../ui';
import MedicalAuthBackground from './MedicalAuthBackground';
import { calculateOvertimeHours, roundHours } from '../../utils/overtimeUtils';
import { formatPatientAge } from '../../utils/medicalFormatters';
import './reportSuccessHub.css';

const playReportUplinkSuccessSound = () => {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, now);
    compressor.knee.setValueAtTime(14, now);
    compressor.ratio.setValueAtTime(4.5, now);
    compressor.attack.setValueAtTime(0.003, now);
    compressor.release.setValueAtTime(0.25, now);
    compressor.connect(ctx.destination);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.85, now);
    masterGain.connect(compressor);

    [130.81, 196.00, 261.63, 329.63].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.02);

      gain.gain.setValueAtTime(0.0001, now + 0.02);
      gain.gain.linearRampToValueAtTime(0.18 / (idx * 0.3 + 1), now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(now + 0.02);
      osc.stop(now + 3.5);
    });

    const fanfare = [523.25, 659.25, 783.99, 987.77, 1046.50, 1318.51];
    fanfare.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const chimeTime = now + 0.1 + idx * 0.09;
      osc.frequency.setValueAtTime(freq, chimeTime);

      gain.gain.setValueAtTime(0.0001, chimeTime);
      gain.gain.linearRampToValueAtTime(0.2 / (idx * 0.2 + 1), chimeTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, chimeTime + 2.2);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(chimeTime);
      osc.stop(chimeTime + 2.4);
    });
  } catch (e) {}
};

const confirmationTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'medium'
});

function resolveOvertimeEntryHours(entry) {
  if (!entry) return 0;
  if (entry.hours !== null && entry.hours !== undefined && !Number.isNaN(Number(entry.hours))) {
    return roundHours(Number(entry.hours));
  }
  const start = String(entry.startTime || entry.start_time || '').trim();
  const end = String(entry.endTime || entry.end_time || '').trim();
  return (start && end) ? (calculateOvertimeHours(start, end) || 0) : 0;
}

function formatOvertimeRange(entry) {
  const start = String(entry?.startTime || entry?.start_time || '').trim();
  const end = String(entry?.endTime || entry?.end_time || '').trim();
  if (start && end) return `${start} – ${end}`;
  return String(entry?.time || entry?.legacyTimeText || '').trim() || '—';
}

function isLongDetailText(value) {
  const str = String(value || '').trim();
  if (!str) return false;
  return str.length > 26 || str.split(',').filter(Boolean).length > 1;
}

export default function ReportSuccessHub({
  departmentName, reportDate, doctorName, nurseName, receipt,
  transferCases = [], surgeryCases = [], deathCases = [], criticalCases = [],
  overtimeStaff = [],
  onEdit, onExportPdf, onExportOvertime,
  exportingOvertime = false, overtimeExportNotice = '', overtimeExportError = '',
  onLogout
}) {
  const titleRef = useRef(null);
  const [expandedRoster, setExpandedRoster] = useState(false);
  const [expandedOvertime, setExpandedOvertime] = useState(false);
  const [expandedCases, setExpandedCases] = useState(false);

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
    playReportUplinkSuccessSound();
  }, []);

  const isRevision = receipt.revisionCount > 0;
  const formattedDate = reportDate ? reportDate.split('-').reverse().join('/') : '—';

  const overtimeSummary = useMemo(() => {
    const valid = (Array.isArray(overtimeStaff) ? overtimeStaff : []).filter(
      item => item && String(item.staffName || item.staff_name || item.name || '').trim()
    );
    const uniqueNames = [...new Set(valid.map(item => String(item.staffName || item.staff_name || item.name).trim()))];
    const totalHours = roundHours(valid.reduce((sum, item) => sum + resolveOvertimeEntryHours(item), 0));
    return {
      hasOvertime: valid.length > 0,
      entries: valid,
      staffCount: uniqueNames.length,
      totalHours
    };
  }, [overtimeStaff]);

  const caseGroups = useMemo(() => ([
    { key: 'transfer', title: 'Chuyển viện', tone: 'amber', items: transferCases || [] },
    { key: 'surgery', title: 'Phẫu thuật', tone: 'blue', items: surgeryCases || [] },
    { key: 'critical', title: 'Bệnh nặng theo dõi', tone: 'violet', items: criticalCases || [] },
    { key: 'death', title: 'Tử vong', tone: 'red', items: deathCases || [] }
  ]).filter(g => g.items.length > 0), [transferCases, surgeryCases, criticalCases, deathCases]);

  const totalClinicalCases =
    (transferCases?.length || 0) +
    (surgeryCases?.length || 0) +
    (criticalCases?.length || 0) +
    (deathCases?.length || 0);

  const hasLongRoster = isLongDetailText(doctorName) || isLongDetailText(nurseName);
  const isAnyExpanded = expandedRoster || expandedOvertime || expandedCases;

  const metrics = [
    { key: 'transfer', title: 'Chuyển viện', total: transferCases.length, Icon: FaAmbulance, tone: 'amber' },
    { key: 'surgery', title: 'Phẫu thuật', total: surgeryCases.length, Icon: FaProcedures, tone: 'blue' },
    { key: 'critical', title: 'Bệnh nặng', total: criticalCases.length, Icon: FaHeartbeat, tone: 'violet' },
    { key: 'death', title: 'Tử vong', total: deathCases.length, Icon: FaExclamationCircle, tone: 'red' }
  ];

  const details = [
    { key: 'dept', label: 'Khoa phòng', value: departmentName, Icon: FaHospital, clampable: false },
    { key: 'date', label: 'Ngày giao ban', value: formattedDate, Icon: FaCalendarCheck, clampable: false },
    { key: 'doctor', label: 'Bác sĩ trực', value: doctorName, Icon: FaUserMd, clampable: true },
    { key: 'nurse', label: 'Điều dưỡng trực', value: nurseName, Icon: FaUserNurse, clampable: true }
  ];

  return (
    <main
      className={`shift-receipt ${isRevision ? 'is-revision' : 'is-initial'} ${isAnyExpanded ? 'is-expanded' : 'is-compact'}`}
      aria-labelledby="report-confirmation-title"
    >
      <div className="shift-receipt-bg" aria-hidden="true">
        <MedicalAuthBackground />
      </div>
      <Card className="shift-receipt-card">
        <header className="shift-receipt-hero">
          <div className="shift-receipt-topbar">
            <div className="shift-receipt-brand">
              <img src="/logo.png" alt="" width="28" height="28" />
              <span>Trung tâm Y tế Khu vực Bình Long</span>
            </div>
            <span className="shift-receipt-status-pill">
              <span className="shift-receipt-status-dot" aria-hidden="true" />
              {isRevision ? `Bản cập nhật #${receipt.revisionCount}` : 'Đã đồng bộ giao ban'}
            </span>
          </div>

          <div className="shift-receipt-hero-body">
            <div className="shift-receipt-message">
              <div className="shift-receipt-title-row">
                <h1 id="report-confirmation-title" tabIndex={-1} ref={titleRef}>
                  {isRevision ? 'Nộp bản sửa thành công' : 'Nộp báo cáo thành công'}
                </h1>
                {isRevision && (
                  <Badge
                    tone="info"
                    className="shift-receipt-rev-badge"
                    title={!receipt.hasCompleteHistory ? 'Đếm từ khi hệ thống bắt đầu ghi nhận số lần nộp bản sửa.' : undefined}
                  >
                    <FaSyncAlt aria-hidden="true" /> Sửa {receipt.revisionCount} lần
                  </Badge>
                )}
              </div>
              <p className="shift-receipt-subtitle">
                Báo cáo ngày <strong>{formattedDate}</strong> của <strong>{departmentName}</strong> đã
                {isRevision ? ' được cập nhật đồng bộ' : ' lưu an toàn'} và sẵn sàng trình chiếu.
              </p>
            </div>

            <div className="shift-receipt-mark" aria-hidden="true">
              {isRevision ? <FaCheckCircle /> : <FaCheck />}
            </div>
          </div>
        </header>

        <div className="shift-receipt-content">
          {/* Clinical Metrics Strip + Optional Expandable Case List */}
          <div className="shift-receipt-section-bar">
            <span className="shift-receipt-section-label">Tổng quan ca lâm sàng đã lưu</span>
            {totalClinicalCases > 0 && (
              <button
                type="button"
                className="shift-receipt-more-btn"
                aria-expanded={expandedCases}
                onClick={() => setExpandedCases(prev => !prev)}
              >
                {expandedCases ? (
                  <>Thu gọn <FaChevronUp aria-hidden="true" /></>
                ) : (
                  <>Xem thêm ({totalClinicalCases} ca) <FaChevronDown aria-hidden="true" /></>
                )}
              </button>
            )}
          </div>

          <dl className="shift-receipt-grid shift-receipt-metrics" aria-label="Số ca đã lưu">
            {metrics.map(({ key, title, total, Icon, tone }) => (
              <div
                key={key}
                className={`shift-receipt-metric-card tone-${tone} ${total > 0 ? 'has-value' : 'is-zero'}`}
              >
                <dt>
                  <span className="shift-receipt-metric-icon"><Icon aria-hidden="true" /></span>
                  <span>{title}</span>
                </dt>
                <dd>{total} <span>ca</span></dd>
              </div>
            ))}
          </dl>

          {expandedCases && caseGroups.length > 0 && (
            <div className="shift-receipt-drawer" aria-label="Chi tiết danh sách ca bệnh đã nộp">
              {caseGroups.map(group => (
                <div key={group.key} className="shift-receipt-case-group">
                  <div className={`shift-receipt-case-heading tone-${group.tone}`}>
                    {group.title} ({group.items.length} ca)
                  </div>
                  <ul className="shift-receipt-case-list">
                    {group.items.map((item, idx) => {
                      const name = item.patient_name || item.patientName || 'Chưa rõ họ tên';
                      const age = formatPatientAge(item.birth_year || item.birthYear || item.age);
                      const summary = item.diagnosis || item.preoperative_diagnosis || item.preoperativeDiagnosis || item.reason || '';
                      return (
                        <li key={item.id || idx}>
                          <strong>{idx + 1}. {name}</strong>
                          {age && age !== '—' && <span className="shift-receipt-case-age"> ({age})</span>}
                          {summary && <span className="shift-receipt-case-diag"> — {summary}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {/* Shift Info Card (auto-clamps long doctor/nurse lists behind "Xem thêm") */}
          <div className="shift-receipt-details-wrap">
            <dl className="shift-receipt-grid shift-receipt-details" aria-label="Thông tin báo cáo">
              {details.map(({ key, label, value, Icon, clampable }) => (
                <div key={key} className="shift-receipt-detail-item">
                  <dt><Icon aria-hidden="true" /> {label}</dt>
                  <dd
                    className={clampable && !expandedRoster ? 'is-clamped' : ''}
                    title={clampable && !expandedRoster && value ? value : undefined}
                  >
                    {value || '—'}
                  </dd>
                </div>
              ))}
            </dl>
            {hasLongRoster && (
              <div className="shift-receipt-details-toggle">
                <button
                  type="button"
                  className="shift-receipt-more-btn"
                  aria-expanded={expandedRoster}
                  onClick={() => setExpandedRoster(prev => !prev)}
                >
                  {expandedRoster ? (
                    <>Thu gọn danh sách kíp trực <FaChevronUp aria-hidden="true" /></>
                  ) : (
                    <>Xem thêm danh sách bác sĩ / điều dưỡng <FaChevronDown aria-hidden="true" /></>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Conditional Daily Overtime Compact Bar + Expandable Table */}
          {overtimeSummary.hasOvertime && (
            <div className="shift-receipt-overtime-wrap" aria-label="Thông tin trực thêm giờ">
              <div className="shift-receipt-overtime">
                <div className="shift-receipt-overtime-info">
                  <span className="shift-receipt-overtime-icon" aria-hidden="true"><FaClock /></span>
                  <div className="shift-receipt-overtime-text">
                    <strong>
                      Trực thêm giờ ngày {formattedDate}: {overtimeSummary.staffCount} nhân sự
                      {overtimeSummary.totalHours > 0 ? ` • ${overtimeSummary.totalHours} giờ` : ''}
                    </strong>
                  </div>
                </div>
                <div className="shift-receipt-overtime-right">
                  <span className="shift-receipt-overtime-tag">Mẫu C08-HD</span>
                  <button
                    type="button"
                    className="shift-receipt-more-btn is-emerald"
                    aria-expanded={expandedOvertime}
                    onClick={() => setExpandedOvertime(prev => !prev)}
                  >
                    {expandedOvertime ? (
                      <>Thu gọn <FaChevronUp aria-hidden="true" /></>
                    ) : (
                      <>Xem thêm ({overtimeSummary.entries.length}) <FaChevronDown aria-hidden="true" /></>
                    )}
                  </button>
                </div>
              </div>

              {expandedOvertime && (
                <div className="shift-receipt-ot-table-wrap">
                  <table className="shift-receipt-ot-table">
                    <thead>
                      <tr>
                        <th>Họ và tên</th>
                        <th>Khung giờ</th>
                        <th>Số giờ</th>
                        <th>Nội dung công việc</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overtimeSummary.entries.map((item, idx) => {
                        const hrs = resolveOvertimeEntryHours(item);
                        return (
                          <tr key={item.id || idx}>
                            <td><strong>{item.staffName || item.staff_name || item.name}</strong></td>
                            <td className="is-mono">{formatOvertimeRange(item)}</td>
                            <td className="is-mono">{hrs > 0 ? `${hrs}h` : '—'}</td>
                            <td>{item.workContent || item.work_content || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Export Feedback Notices */}
          {overtimeExportNotice && (
            <div className="shift-receipt-feedback is-success" role="status" aria-live="polite">
              <FaCheckCircle aria-hidden="true" /> {overtimeExportNotice}
            </div>
          )}
          {overtimeExportError && (
            <div className="shift-receipt-feedback is-error" role="alert">
              <FaExclamationCircle aria-hidden="true" /> {overtimeExportError}
            </div>
          )}

          {/* Verification Meta Bar */}
          <div className="shift-receipt-meta">
            <span>Mã xác nhận <strong>#{receipt.id}</strong></span>
            <span>
              Đã lưu lúc{' '}
              <time dateTime={receipt.submittedAt}>
                {confirmationTime.format(new Date(receipt.submittedAt))}
              </time>
            </span>
          </div>

          {/* Action Bar */}
          <div className="shift-receipt-actions">
            <Button variant="primary" className="shift-receipt-pdf" onClick={onExportPdf}>
              <FaFilePdf aria-hidden="true" /> Xuất PDF báo cáo A4
            </Button>

            {overtimeSummary.hasOvertime && onExportOvertime && (
              <Button
                variant="success"
                className="shift-receipt-overtime-btn"
                loading={exportingOvertime}
                onClick={onExportOvertime}
              >
                <FaFileExcel aria-hidden="true" />
                {exportingOvertime ? 'Đang xuất Thêm Giờ...' : `Xuất Thêm Giờ (${formattedDate})`}
              </Button>
            )}

            <Button variant="secondary" className="shift-receipt-edit" onClick={onEdit}>
              <FaEdit aria-hidden="true" /> Quay lại sửa
            </Button>

            <Button variant="ghost" className="shift-receipt-logout" onClick={onLogout}>
              <FaSignOutAlt aria-hidden="true" /> Đăng xuất
            </Button>
          </div>
        </div>
      </Card>
    </main>
  );
}
