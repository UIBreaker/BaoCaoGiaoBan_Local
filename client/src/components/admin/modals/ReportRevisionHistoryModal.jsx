import React, { useEffect, useRef, useState } from 'react';
import { FaClock, FaExchangeAlt, FaFileAlt } from 'react-icons/fa';
import { Modal } from '../../ui';
import submissionHistoryService from '../../../services/submissionHistoryService';
import { formatShiftDate, formatSubmissionTime } from '../../../utils/submissionTime';
import { getLabel } from '../../../utils/medicalFormatters';

const textLabels = {
  report_date: 'Ngày trực khi nộp', doctor_name: 'Bác sĩ trực', nurse_name: 'Điều dưỡng trực',
  room: 'Phòng trực', shift_time: 'Giờ trực', patient_name: 'Họ tên người bệnh', age: 'Tuổi',
  birth_year: 'Năm sinh', address: 'Địa chỉ', admission_time: 'Giờ vào viện', reason: 'Lý do',
  diagnosis: 'Chẩn đoán', medical_history: 'Bệnh sử', clinical_symptoms: 'Triệu chứng lâm sàng',
  clinical_tests: 'Cận lâm sàng', condition_summary: 'Diễn biến', treatment: 'Điều trị',
  notes: 'Ghi chú', ghiChu: 'Ghi chú', images: 'Hình ảnh', initial_treatment: 'Xử trí ban đầu', progress_notes: 'Diễn biến',
  preoperative_diagnosis: 'Chẩn đoán trước mổ', postoperative_diagnosis: 'Chẩn đoán sau mổ',
  consultation_order: 'Chỉ định hội chẩn', current_status: 'Tình trạng hiện tại',
  admission_status: 'Tình trạng lúc vào viện', emergency_treatment: 'Xử trí cấp cứu', final_outcome: 'Kết quả'
};
const caseGroups = {
  transferCases: 'Ca chuyển viện', surgeryCases: 'Ca phẫu thuật',
  criticalCases: 'Ca bệnh nặng', deathCases: 'Ca tử vong / nặng về'
};
const caseMetadata = new Set(['id', 'report_id', 'created_at', 'updated_at']);
const parseJson = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
const canonicalJson = value => JSON.stringify(value, (_, item) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
});

function reportFields(report) {
  const fields = new Map();
  const add = (group, path, value) => {
    if (value === undefined) return;
    if (value && typeof value === 'object' && Object.keys(value).length) {
      Object.entries(value).forEach(([key, child]) => add(group, [...path, key], child));
      return;
    }
    const label = path.map(key => /^\d+$/.test(key) ? `Mục ${Number(key) + 1}` : (textLabels[key] || getLabel(key))).join(' / ');
    fields.set(JSON.stringify([group, ...path]), { group, label, value, isDate: path[0] === 'report_date' });
  };

  ['report_date', 'doctor_name', 'nurse_name', 'room', 'shift_time'].forEach(key => add('Thông tin ca trực', [key], report[key]));
  add('Thông tin ca trực', ['Nhân sự ngoài giờ'], parseJson(report.overtime_staff));
  const metrics = parseJson(report.report_data);
  if (metrics && typeof metrics === 'object' && Object.keys(metrics).length) {
    Object.entries(metrics).forEach(([key, value]) => add('Số liệu chuyên môn', [key], value));
  } else {
    add('Số liệu chuyên môn', ['Nội dung'], metrics);
  }
  Object.entries(caseGroups).forEach(([key, group]) => {
    (report[key] || []).forEach((item, position) => {
      const caseGroup = `${group} ${position + 1}`;
      Object.entries(item).filter(([field]) => field !== 'images' && !caseMetadata.has(field))
        .forEach(([field, value]) => add(caseGroup, [field], value));
      (item.images || []).forEach((image, index) => {
        fields.set(JSON.stringify([caseGroup, 'images', index]), {
          group: caseGroup, label: `Ảnh ${index + 1}`, value: image, isImage: true
        });
      });
    });
  });
  return fields;
}

const inlineImage = /^data:image\/(?:jpeg|png|gif|webp|bmp|avif);base64,[a-z0-9+/=\r\n]+$/i;

function FieldValue({ field }) {
  if (!field) return <span className="version-muted">Không có trường</span>;
  const { value, isDate, isImage } = field;
  if (isImage) {
    const source = typeof value === 'string' ? value : value?.url;
    const url = typeof source === 'string' ? source : '';
    const name = typeof value?.name === 'string' && value.name ? value.name : 'Ảnh đính kèm';
    return inlineImage.test(url) ? (
      <a className="version-image-link" href={url} download={name} title="Tải ảnh đã lưu">
        <img className="version-image" src={url} alt="Ảnh trong lượt nộp" />{name}
      </a>
    ) : <span>{name}<small className="version-muted">{url && !url.startsWith('data:') ? url : 'Không có ảnh xem trước'}</small></span>;
  }
  if (value === null || value === '' || (typeof value === 'object' && !Object.keys(value).length)) {
    return <span className="version-muted" title={JSON.stringify(value)}>Trống</span>;
  }
  if (typeof value === 'string' && inlineImage.test(value)) {
    return <a href={value} download="anh-bao-cao" title="Tải ảnh đã lưu"><img className="version-image" src={value} alt="Ảnh trong lượt nộp" /></a>;
  }
  if (typeof value === 'string' && value.startsWith('data:')) return <span>Tệp đính kèm</span>;
  return <span title={typeof value === 'number' ? 'Kiểu số' : undefined}>{isDate ? formatShiftDate(value) : String(value)}</span>;
}

function VersionContents({ reports }) {
  const comparing = reports.length === 2;
  const before = reportFields(reports[0].report);
  const after = comparing ? reportFields(reports[1].report) : new Map();
  const groups = new Map();
  let changed = 0;
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const left = before.get(key);
    const right = after.get(key);
    if (comparing && left && right && canonicalJson(left.value) === canonicalJson(right.value)) continue;
    const { group, label } = left || right;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ key, label, left, right });
    changed++;
  }

  if (comparing && !changed) return <p className="version-note" role="status">Nội dung hai lượt nộp giống nhau.</p>;
  return (
    <section className="version-result">
      <h4>{comparing ? `${changed} trường thay đổi` : 'Nội dung lượt nộp'}</h4>
      {comparing && <p className="version-muted">Các ca bệnh được đối chiếu theo vị trí trong mỗi lượt. Thay đổi thứ tự ca cũng sẽ xuất hiện trong kết quả.</p>}
      {[...groups].map(([group, rows]) => (
        <div key={group} className="version-group">
          <h5>{group}</h5>
          <table>
            <thead><tr><th scope="col">Trường dữ liệu</th><th scope="col">{comparing ? 'Bản đối chiếu' : 'Giá trị'}</th>{comparing && <th scope="col">Bản so sánh</th>}</tr></thead>
            <tbody>{rows.map(({ key, label, left, right }) => (
              <tr key={key}>
                <th scope="row">{label}</th><td><FieldValue field={left} /></td>
                {comparing && <td className="version-after"><FieldValue field={right} /></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

export default function ReportRevisionHistoryModal({ onClose, report }) {
  let revisionNumber = 0;
  const submissions = report.revisionLogs.filter(log => log.submissionKind).map(log => ({
    ...log,
    label: log.submissionKind === 'initial' ? 'Nộp lần đầu'
      : `${report.firstSubmittedAt ? 'Nộp lại lần' : 'Nộp lại · mốc ghi nhận'} ${++revisionNumber}`
  }));
  const oldLogs = report.revisionLogs.filter(log => !log.submissionKind);
  const stored = submissions.filter(log => log.hasSnapshot);
  const [before, setBefore] = useState(stored.at(-2)?.id || '');
  const [after, setAfter] = useState(stored.at(-1)?.id || '');
  const [selection, setSelection] = useState([]);
  const [loaded, setLoaded] = useState(null);
  const [error, setError] = useState('');
  const resultRef = useRef(null);

  useEffect(() => {
    if (!selection.length) return;
    const request = new AbortController();
    Promise.all(selection.map(versionId => submissionHistoryService.getShiftReportVersion(report.id, versionId, request.signal)))
      .then(results => { if (!request.signal.aborted) setLoaded(results.map(result => result.data)); })
      .catch(error => { if (!request.signal.aborted) setError(error.response?.data?.error || 'Không tải được nội dung lượt nộp.'); });
    return () => request.abort();
  }, [report.id, selection]);

  useEffect(() => {
    if (loaded || error) resultRef.current?.scrollIntoView({ block: 'nearest' });
  }, [loaded, error]);

  const show = (...ids) => {
    setLoaded(null);
    setError('');
    setSelection(ids);
  };
  const options = stored.map(log => <option key={log.id} value={log.id}>{log.label} · {formatSubmissionTime(log.createdAt)}</option>);
  const canCompare = stored.length >= 2;
  const showCompare = () => show(before, after);

  return (
    <Modal isOpen onClose={onClose} title="Lịch sử các lượt nộp"
      description={`${report.departmentName} · Ca trực ${formatShiftDate(report.reportDate)} · Giờ Việt Nam (UTC+7)`}
      maxWidth="900px">
      <div className="version-history">
        {submissions.length ? (
          <ol className="version-timeline">
            {[...submissions].reverse().map(log => (
              <li key={log.id}>
                <span className="version-dot" aria-hidden="true"><FaClock /></span>
                <div><strong>{log.label}</strong><time dateTime={log.createdAt}>{formatSubmissionTime(log.createdAt)}</time>
                  {!log.hasSnapshot && <small>Chỉ có mốc thời gian</small>}
                </div>
                {log.hasSnapshot && <button type="button" className={selection.length === 1 && selection[0] === log.id ? 'submission-primary' : ''}
                  onClick={() => show(log.id)} aria-label={`Xem ${log.label.toLocaleLowerCase('vi')}`}><FaFileAlt /> Xem bản nộp</button>}
              </li>
            ))}
          </ol>
        ) : <p className="version-note">Chưa có lượt nộp với thời điểm được xác định trong nhật ký.</p>}
        {((report.status === 'submitted' && !report.firstSubmittedAt) || submissions.some(log => !log.hasSnapshot)) && <p className="version-note">
          Nội dung các lượt nộp cũ chưa được lưu riêng. Bạn có thể xem báo cáo hiện tại từ danh sách.
        </p>}
        {canCompare && <section className="version-compare">
          <h4><FaExchangeAlt /> Đối chiếu hai lượt nộp</h4>
          <div>
            <div className="version-compare-field">
              <label htmlFor="history-compare-before">Bản đối chiếu</label>
              <select id="history-compare-before" value={before} onChange={e => setBefore(e.target.value)}>{options}</select>
            </div>
            <div className="version-compare-field">
              <label htmlFor="history-compare-after">Bản so sánh</label>
              <select id="history-compare-after" value={after} onChange={e => setAfter(e.target.value)}>{options}</select>
            </div>
            <button type="button" className="submission-primary" disabled={before === after} onClick={showCompare}>Đối chiếu</button>
          </div>
        </section>}
        {selection.length > 0 && <div ref={resultRef}>{error ? <p className="submission-error" role="alert">{error}</p> : loaded ? <>
          <p className="version-note">
            {loaded.map((version, index) => <span key={version.id}>
              {loaded.length === 2 && (index === 0 ? 'Bản đối chiếu · ' : 'Bản so sánh · ')}
              <strong>{submissions.find(log => log.id === version.id)?.label}</strong> · {formatSubmissionTime(version.submittedAt)}
            </span>)}
          </p>
          <VersionContents reports={loaded} />
        </> : <p role="status" className="version-note">Đang tải nội dung lượt nộp…</p>}</div>}
        {(report.createdAt || oldLogs.length > 0) && <details className="version-log">
          <summary>Nhật ký bản ghi</summary>
          {report.createdAt && <p><time dateTime={report.createdAt}>{formatSubmissionTime(report.createdAt)}</time> · Tạo bản ghi</p>}
          {oldLogs.map(log => <p key={log.id}><time dateTime={log.createdAt}>{formatSubmissionTime(log.createdAt)}</time> · {log.changesSummary || 'Thao tác trên báo cáo'}</p>)}
        </details>}
      </div>
    </Modal>
  );
}
