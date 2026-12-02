import React, { useEffect, useRef } from 'react';
import { FaAmbulance, FaCheck, FaEdit, FaFilePdf, FaHeartbeat, FaProcedures, FaSignOutAlt } from 'react-icons/fa';
import { Badge, Button, Card } from '../ui';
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

    // Warm Ambient Pad (C3, G3, C4, E4)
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

    // High Uplink Crystal Chimes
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

export default function ReportSuccessHub({
  departmentName, reportDate, doctorName, nurseName, receipt,
  transferCases, surgeryCases, deathCases, criticalCases,
  onEdit, onExportPdf, onLogout
}) {
  const titleRef = useRef(null);
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
    playReportUplinkSuccessSound();
  }, []);
  const isRevision = receipt.revisionCount > 0;
  const metrics = [
    { title: 'Chuyển viện', total: transferCases.length, Icon: FaAmbulance },
    { title: 'Phẫu thuật', total: surgeryCases.length, Icon: FaProcedures },
    { title: 'Bệnh nặng theo dõi', total: criticalCases.length, Icon: FaHeartbeat },
    { title: 'Tử vong', total: deathCases.length, Icon: FaHeartbeat }
  ];
  const details = [
    ['Khoa', departmentName],
    ['Ngày trực giao ban', reportDate?.split('-').reverse().join('/')],
    ['Bác sĩ trực', doctorName],
    ['Điều dưỡng trực', nurseName]
  ];

  return (
    <main className="shift-receipt" aria-labelledby="report-confirmation-title">
      <Card className="shift-receipt-card">
        <header className="shift-receipt-hero">
          <div className="shift-receipt-brand">
            <img src="/logo.png" alt="" width="36" height="36" />
            <span>Trung tâm Y tế Khu vực Bình Long</span>
          </div>
          <div className="shift-receipt-mark" aria-hidden="true"><FaCheck /></div>
          <div className="shift-receipt-message">
            <p className="shift-receipt-label">Đồng bộ báo cáo ca trực</p>
            <h1 id="report-confirmation-title" tabIndex={-1} ref={titleRef}>
              {isRevision ? 'Nộp bản sửa thành công' : 'Nộp báo cáo thành công'}
            </h1>
            <p>Báo cáo của <strong>{departmentName}</strong> đã được lưu và sẵn sàng để trình chiếu.</p>
            {isRevision && (
              <div className="shift-receipt-revision">
                <Badge tone="success"><FaEdit aria-hidden="true" /> Đã nộp bản sửa {receipt.revisionCount} lần</Badge>
                {!receipt.hasCompleteHistory && <small>Đếm từ khi hệ thống bắt đầu ghi nhận số lần nộp bản sửa.</small>}
              </div>
            )}
          </div>
        </header>

        <div className="shift-receipt-content">
          <dl className="shift-receipt-grid shift-receipt-metrics" aria-label="Số ca đã lưu">
            {metrics.map(({ title, total, Icon }) => (
              <div key={title}>
                <dt><span className="shift-receipt-metric-icon"><Icon aria-hidden="true" /></span> {title}</dt>
                <dd>{total} <span>ca</span></dd>
              </div>
            ))}
          </dl>
          <dl className="shift-receipt-grid shift-receipt-details" aria-label="Thông tin báo cáo">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || '—'}</dd>
              </div>
            ))}
          </dl>
          <div className="shift-receipt-meta">
            <span>Mã xác nhận <strong>#{receipt.id}</strong></span>
            <span>Đã lưu lúc <time dateTime={receipt.submittedAt}>{confirmationTime.format(new Date(receipt.submittedAt))}</time></span>
          </div>
          <div className="shift-receipt-actions">
            <Button className="shift-receipt-edit" onClick={onEdit}><FaEdit aria-hidden="true" /> Quay lại sửa</Button>
            <Button variant="secondary" onClick={onExportPdf}><FaFilePdf aria-hidden="true" /> Xuất PDF báo cáo A4</Button>
            <Button variant="ghost" className="shift-receipt-logout" onClick={onLogout}><FaSignOutAlt aria-hidden="true" /> Đăng xuất</Button>
          </div>
        </div>
      </Card>
    </main>
  );
}
