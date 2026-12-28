import { yesterdayInVietnam } from '../../../utils/vietnamDate';
import React, { useState, useEffect, useMemo } from 'react';
import {
  FaHistory, FaCalendarAlt, FaCheckCircle, FaClock, FaSearch, FaEye, FaLock, FaFileAlt, FaSync, FaExchangeAlt, FaPrint
} from 'react-icons/fa';
import submissionHistoryService from '../../../services/submissionHistoryService';
import MedicalLoader from '../../common/MedicalLoader';
import MoveReportModal from '../modals/MoveReportModal';
import ReportRevisionHistoryModal from '../modals/ReportRevisionHistoryModal';
import { formatShiftDate as formatDateVN, formatSubmissionTime as formatTimeVN } from '../../../utils/submissionTime';
import './submissionHistory.css';

const SubmissionHistoryTab = ({ onViewReportDetail, onPrintReport }) => {
  const yesterday = useMemo(() => yesterdayInVietnam(), []);

  const [filterDate, setFilterDate] = useState(yesterday);
  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState(yesterday);
  const [endDate, setEndDate] = useState(yesterday);

  const [selectedStatus, setSelectedStatus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [search, setSearch] = useState('');
  const [requestNumber, setRequestNumber] = useState(0);
  const [loadError, setLoadError] = useState('');

  const [loading, setLoading] = useState(true);
  const [shiftData, setShiftData] = useState({ history: [], matrix12Depts: [], summary: null });

  const [moveModalData, setMoveModalData] = useState({
    isOpen: false,
    departmentCode: '',
    departmentName: '',
    currentDate: '',
    doctorName: '',
    nurseName: ''
  });
  const [revisionModalReport, setRevisionModalReport] = useState(null);

  const refresh = () => setRequestNumber(number => number + 1);

  useEffect(() => {
    const dates = useDateRange ? { startDate, endDate } : { date: filterDate };
    if (Object.values(dates).some(date => !date) || (useDateRange && startDate > endDate)) {
      setLoadError('Chọn ngày hoặc khoảng ngày hợp lệ.');
      setLoading(false);
      return;
    }

    const request = new AbortController();
    setLoading(true);
    setLoadError('');
    const params = { ...dates, searchTerm: search, status: selectedStatus };
    submissionHistoryService.getShiftReportHistory(params, request.signal)
      .then(({ data }) => {
        if (!request.signal.aborted) setShiftData(data);
      })
      .catch(error => {
        if (!request.signal.aborted) setLoadError(error.response?.data?.error || 'Không tải được lịch sử nộp báo cáo.');
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [filterDate, useDateRange, startDate, endDate, selectedStatus, search, requestNumber]);

  const handleSearchSubmit = event => {
    event.preventDefault();
    setSearch(searchTerm.trim());
    refresh();
  };

  return (
    <div className="submission-history">
      <header className="submission-heading">
        <span className="submission-heading-icon"><FaHistory /></span>
        <div>
          <h2>Lịch sử nộp báo cáo</h2>
          <p>Tra cứu theo ngày trực. Thời gian nộp hiển thị theo giờ Việt Nam (UTC+7).</p>
        </div>
      </header>

      <form className="submission-filters submission-panel" onSubmit={handleSearchSubmit}>
        <div className="submission-date-mode" aria-label="Bộ lọc ngày">
          <button type="button" aria-pressed={!useDateRange} onClick={() => setUseDateRange(false)}>Một ngày</button>
          <button type="button" aria-pressed={useDateRange} onClick={() => setUseDateRange(true)}>Khoảng ngày</button>
        </div>
        {useDateRange ? <>
          <label>Từ ngày <input type="date" required value={startDate} max={endDate || undefined} onChange={e => setStartDate(e.target.value)} /></label>
          <label>Đến ngày <input type="date" required value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} /></label>
        </> : <label>Ngày trực <input type="date" required value={filterDate} onChange={e => setFilterDate(e.target.value)} /></label>}
        <label>Trạng thái
          <select value={selectedStatus} onChange={e => setSelectedStatus(e.target.value)}>
            <option value="all">Tất cả</option>
            <option value="submitted">Đã nộp</option>
            <option value="draft">Bản nháp</option>
          </select>
        </label>
        <label className="submission-search">Tìm kiếm
          <input type="search" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Tên khoa, bác sĩ, điều dưỡng…" />
        </label>
        <button className="submission-primary" type="submit"><FaSearch /> Tìm</button>
        <button type="button" onClick={refresh}><FaSync /> Làm mới</button>
      </form>

      {loadError && <p role="alert" className="submission-error">{loadError}</p>}

      {!loading && !loadError && !useDateRange && shiftData.matrix12Depts.length > 0 && (
        <section className="submission-panel submission-progress">
          <div className="submission-section-heading">
            <div><h3><FaCalendarAlt /> Tiến độ nộp theo khoa</h3><p>Ca trực {formatDateVN(shiftData.summary.targetDate)}</p></div>
            <span className="submission-badge submitted">{shiftData.summary.totalSubmitted}/{shiftData.summary.totalDepts} khoa đã nộp</span>
          </div>
          <progress aria-label="Tiến độ khoa đã nộp" value={shiftData.summary.totalSubmitted} max={shiftData.summary.totalDepts} />
          <ul className="submission-grid">
            {shiftData.matrix12Depts.map(dept => (
              <li key={dept.departmentCode} className={dept.status || 'pending'}>
                <strong>{dept.departmentName}</strong>
                <span>{dept.status === 'submitted' ? <FaCheckCircle /> : <FaClock />}
                  {dept.status === 'submitted' ? 'Đã nộp' : dept.status === 'draft' ? 'Có bản nháp' : 'Chưa nộp'}
                </span>
                {dept.status === 'submitted' && dept.submittedAt && <time dateTime={dept.submittedAt}>{formatTimeVN(dept.submittedAt)}</time>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="submission-panel submission-list">
        <div className="submission-section-heading">
          <div><h3><FaFileAlt /> Báo cáo theo ca trực</h3><p>Mở lịch sử để xem các lượt đã nộp và đối chiếu nội dung.</p></div>
          {!loading && !loadError && <span className="submission-badge">{shiftData.history.length} báo cáo</span>}
        </div>
        {loading ? <MedicalLoader /> : !loadError && (shiftData.history.length ? (
          <div className="submission-table-scroll">
            <table className="submission-table">
              <thead><tr><th>Khoa và kíp trực</th><th>Ngày trực</th><th>Thời điểm nộp</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
              <tbody>
                {shiftData.history.map(item => (
                  <tr key={item.id}>
                    <td data-label="Khoa và kíp trực">
                      <strong>{item.departmentName}</strong>
                      {item.doctorName && <small>BS. {item.doctorName}</small>}
                      {item.nurseName && <small>ĐD. {item.nurseName}</small>}
                    </td>
                    <td data-label="Ngày trực"><time dateTime={item.reportDate}>{formatDateVN(item.reportDate)}</time></td>
                    <td data-label="Thời điểm nộp">
                      <div>
                        {item.firstSubmittedAt ? <><small>Lần đầu</small><time dateTime={item.firstSubmittedAt}>{formatTimeVN(item.firstSubmittedAt)}</time></>
                          : <small>{item.status === 'draft' ? 'Chưa nộp' : 'Chưa có mốc nộp lần đầu'}</small>}
                        {item.editCount > 0 && item.lastSubmittedAt && <div className="submission-last"><small>Gần nhất</small><time dateTime={item.lastSubmittedAt}>{formatTimeVN(item.lastSubmittedAt)}</time></div>}
                      </div>
                    </td>
                    <td data-label="Trạng thái">
                      <div>
                        <span className={`submission-badge ${item.status || 'pending'}`}>{item.status === 'submitted' ? 'Đã nộp' : 'Bản nháp'}</span>
                        {item.isLocked && <small><FaLock /> Đã khóa</small>}
                        {item.editCount > 0 && <small>{item.editCount} lượt nộp lại{!item.firstSubmittedAt && ' ghi nhận'}</small>}
                        {item.caseCounts.total > 0 && <small>{item.caseCounts.total} ca đặc biệt</small>}
                      </div>
                    </td>
                    <td data-label="Thao tác">
                      <div className="submission-actions">
                        <button type="button" className="submission-primary" onClick={() => setRevisionModalReport(item)}><FaHistory /> Lịch sử</button>
                        <button type="button" onClick={() => onViewReportDetail?.(item.departmentCode, item.reportDate)} title="Xem báo cáo hiện tại"><FaEye /> Xem</button>
                        <button type="button" onClick={() => setMoveModalData({
                          isOpen: true, departmentCode: item.departmentCode, departmentName: item.departmentName,
                          currentDate: item.reportDate, doctorName: item.doctorName, nurseName: item.nurseName
                        })}><FaExchangeAlt /> Chuyển ngày</button>
                        <button type="button" onClick={() => onPrintReport?.(item.departmentCode, item.reportDate)}><FaPrint /> In</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="submission-empty">Không có báo cáo phù hợp với bộ lọc.</p>)}
      </section>

      <MoveReportModal
        isOpen={moveModalData.isOpen}
        onClose={() => setMoveModalData(prev => ({ ...prev, isOpen: false }))}
        departmentCode={moveModalData.departmentCode}
        departmentName={moveModalData.departmentName}
        currentDate={moveModalData.currentDate}
        doctorName={moveModalData.doctorName}
        nurseName={moveModalData.nurseName}
        onSuccess={refresh}
      />

      {revisionModalReport && <ReportRevisionHistoryModal
        onClose={() => setRevisionModalReport(null)}
        report={revisionModalReport}
      />}
    </div>
  );
};

export default SubmissionHistoryTab;
