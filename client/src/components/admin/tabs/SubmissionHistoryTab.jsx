import { yesterdayInVietnam } from '../../../utils/vietnamDate';
import React, { useState, useEffect, useMemo } from 'react';
import {
  FaHistory, FaCalendarAlt, FaHospital, FaCheckCircle, FaClock, FaSearch, FaEye, FaLock, FaFileAlt, FaTimes, FaSync, FaUser, FaLayerGroup, FaWpforms, FaExchangeAlt, FaPrint
} from 'react-icons/fa';
import submissionHistoryService from '../../../services/submissionHistoryService';
import MedicalLoader from '../../common/MedicalLoader';
import CountUpNumber from '../../common/CountUpNumber';
import MoveReportModal from '../modals/MoveReportModal';
import ReportRevisionHistoryModal from '../modals/ReportRevisionHistoryModal';

import { formatShiftDate as formatDateVN, formatSubmissionTime as formatTimeVN } from '../../../utils/submissionTime';
import './submissionHistory.css';

const SubmissionHistoryTab = ({ onViewReportDetail, onPrintReport }) => {
  // Sub-Tab: 'shift_reports' (12 Khoa) | 'custom_forms' (Biểu Mẫu Tùy Chỉnh)
  const [subTab, setSubTab] = useState('shift_reports');

  // Common Date Filter
  const yesterday = useMemo(() => yesterdayInVietnam(), []);

  const [filterDate, setFilterDate] = useState(yesterday);
  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState(yesterday);
  const [endDate, setEndDate] = useState(yesterday);

  // Search & Filter State
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedFormCode, setSelectedFormCode] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [search, setSearch] = useState('');
  const [requestNumber, setRequestNumber] = useState(0);
  const [loadError, setLoadError] = useState('');

  // Data State
  const [loading, setLoading] = useState(true);
  const [shiftData, setShiftData] = useState({ history: [], matrix12Depts: [], summary: null });
  const [customData, setCustomData] = useState({ history: [], formsList: [], summary: null });

  // Detail Modal for Custom Form Submissions
  const [viewingCustomSubmission, setViewingCustomSubmission] = useState(null);

  // Move Report Modal & Revision History Modal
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
    const params = { ...dates, searchTerm: search };
    const result = subTab === 'shift_reports'
      ? submissionHistoryService.getShiftReportHistory({ ...params, status: selectedStatus }, request.signal)
      : submissionHistoryService.getCustomFormsHistory({ ...params, formCode: selectedFormCode }, request.signal);
    result.then(({ data }) => {
      if (request.signal.aborted) return;
      if (subTab === 'shift_reports') setShiftData(data);
      else setCustomData(data);
    }).catch(error => {
      if (!request.signal.aborted) setLoadError(error.response?.data?.error || 'Không tải được lịch sử nộp báo cáo.');
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [subTab, filterDate, useDateRange, startDate, endDate, selectedStatus, selectedFormCode, search, requestNumber]);

  const handleSearchSubmit = event => {
    event.preventDefault();
    setSearch(searchTerm.trim());
    refresh();
  };

  // Render Preset / Avatar Helper
  const renderAvatarThumb = (avatarUrl, name = '', size = 28) => {
    if (!avatarUrl) {
      return (
        <div style={{ width: `${size}px`, height: `${size}px`, borderRadius: '50%', backgroundColor: '#EFF6FF', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${size * 0.45}px`, flexShrink: 0 }}>
          <FaUser />
        </div>
      );
    }
    if (avatarUrl.startsWith('preset_')) {
      const icons = {
        preset_doc_m: '👨‍⚕️',
        preset_doc_f: '👩‍⚕️',
        preset_nurse_m: '🧑‍⚕️',
        preset_nurse_f: '👩‍⚕️',
        preset_surgeon: '😷',
        preset_admin: '🏛️',
        preset_tech: '🔬',
        preset_hospital: '🏥'
      };
      return (
        <div style={{ width: `${size}px`, height: `${size}px`, borderRadius: '50%', backgroundColor: '#EFF6FF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${size * 0.6}px`, flexShrink: 0 }}>
          {icons[avatarUrl] || '👨‍⚕️'}
        </div>
      );
    }
    return (
      <img
        src={avatarUrl}
        alt={name || 'Avatar'}
        style={{ width: `${size}px`, height: `${size}px`, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '1px solid #CBD5E1' }}
        onError={(e) => { e.target.style.display = 'none'; }}
      />
    );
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

      <nav className="submission-tabs" aria-label="Loại báo cáo">
        <button type="button" aria-pressed={subTab === 'shift_reports'} onClick={() => setSubTab('shift_reports')}>
          <FaHospital /> Báo cáo giao ban
        </button>
        <button type="button" aria-pressed={subTab === 'custom_forms'} onClick={() => setSubTab('custom_forms')}>
          <FaWpforms /> Biểu mẫu tùy chỉnh
        </button>
      </nav>

      <form className="submission-filters submission-panel" onSubmit={handleSearchSubmit}>
        <div className="submission-date-mode" aria-label="Bộ lọc ngày">
          <button type="button" aria-pressed={!useDateRange} onClick={() => setUseDateRange(false)}>Một ngày</button>
          <button type="button" aria-pressed={useDateRange} onClick={() => setUseDateRange(true)}>Khoảng ngày</button>
        </div>
        {useDateRange ? <>
          <label>Từ ngày <input type="date" required value={startDate} max={endDate || undefined} onChange={e => setStartDate(e.target.value)} /></label>
          <label>Đến ngày <input type="date" required value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} /></label>
        </> : <label>{subTab === 'shift_reports' ? 'Ngày trực' : 'Ngày ghi nhận'} <input type="date" required value={filterDate} onChange={e => setFilterDate(e.target.value)} /></label>}
        {subTab === 'custom_forms' && customData.formsList.length > 0 && (
          <label>Biểu mẫu
            <select value={selectedFormCode} onChange={e => setSelectedFormCode(e.target.value)}>
              <option value="all">Tất cả biểu mẫu</option>
              {customData.formsList.map(form => <option key={form.id} value={form.code}>{form.title}</option>)}
            </select>
          </label>
        )}
        {subTab === 'shift_reports' && <label>Trạng thái
          <select value={selectedStatus} onChange={e => setSelectedStatus(e.target.value)}>
            <option value="all">Tất cả</option>
            <option value="submitted">Đã nộp</option>
            <option value="draft">Bản nháp</option>
          </select>
        </label>}
        <label className="submission-search">Tìm kiếm
          <input type="search" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Tên khoa, bác sĩ, điều dưỡng…" />
        </label>
        <button className="submission-primary" type="submit"><FaSearch /> Tìm</button>
        <button type="button" onClick={refresh}><FaSync /> Làm mới</button>
      </form>

      {loadError && <p role="alert" className="submission-error">{loadError}</p>}

      {subTab === 'shift_reports' && (
        <>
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
        </>
      )}

      {subTab === 'custom_forms' && !loadError && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Summary KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid #E2E8F0', padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 14px rgba(15,44,89,0.04)' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', backgroundColor: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}>
                <FaWpforms />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: '800', textTransform: 'uppercase' }}>TỔNG BẢN GHI THEO BỘ LỌC</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#0F2C59' }}>{customData.summary?.totalSubmissions || 0}</div>
              </div>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid #E2E8F0', padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 14px rgba(15,44,89,0.04)' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', backgroundColor: '#EFF6FF', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}>
                <FaCalendarAlt />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: '800', textTransform: 'uppercase' }}>NỘP TRONG HÔM NAY</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#2563EB' }}>{customData.summary?.todaySubmissionsCount || 0}</div>
              </div>
            </div>

            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid #E2E8F0', padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 14px rgba(15,44,89,0.04)' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', backgroundColor: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}>
                <FaLayerGroup />
              </div>
              <div>
                <div style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: '800', textTransform: 'uppercase' }}>MẪU BIỂU MẪU ĐANG CHẠY</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#D97706' }}>{customData.summary?.totalFormsActive || 0}</div>
              </div>
            </div>
          </div>

          {/* Custom Forms Log Table */}
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '20px',
            border: '1.5px solid #E2E8F0',
            boxShadow: '0 4px 16px rgba(15, 44, 89, 0.04)',
            overflow: 'hidden'
          }}>
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#F8FAFC' }}>
              <div style={{ fontSize: '0.95rem', fontWeight: '900', color: '#0F2C59' }}>
                DÒNG THỜI GIAN CÁC BẢN GHI BIỂU MẪU TÙY CHỈNH ({customData.history?.length || 0} bản ghi)
              </div>
              <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: '700' }}>
                Ghi nhận theo thời gian thực từ các cán bộ / khoa phòng
              </span>
            </div>

            {loading ? (
              <MedicalLoader text="Đang tải lịch sử biểu mẫu..." minHeight="240px" />
            ) : customData.history?.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#94A3B8' }}>
                <FaWpforms style={{ fontSize: '2.5rem', marginBottom: '0.5rem', opacity: 0.5 }} />
                <p style={{ margin: 0, fontWeight: '700' }}>Chưa có bản ghi biểu mẫu tùy chỉnh nào theo bộ lọc.</p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F1F5F9', color: '#0F2C59', borderBottom: '2px solid #CBD5E1', textAlign: 'left' }}>
                      <th style={{ padding: '0.75rem 1rem', width: '22%' }}>Thời Gian Nộp</th>
                      <th style={{ padding: '0.75rem 1rem', width: '28%' }}>Tên Biểu Mẫu</th>
                      <th style={{ padding: '0.75rem 1rem', width: '25%' }}>Người Nộp & Khoa Phòng</th>
                      <th style={{ padding: '0.75rem 1rem', width: '13%' }}>Ngày Báo Cáo</th>
                      <th style={{ padding: '0.75rem 1rem', width: '12%', textAlign: 'center' }}>Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customData.history.map((sub, idx) => (
                      <tr
                        key={sub.id}
                        style={{
                          backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                          borderBottom: '1px solid #E2E8F0'
                        }}
                      >
                        {/* 1. Time */}
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <div style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.88rem' }}>
                            {formatTimeVN(sub.created_at)}
                          </div>
                        </td>

                        {/* 2. Form Title & Code */}
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <div style={{ fontWeight: '900', color: '#0F2C59', fontSize: '0.92rem' }}>
                            {sub.form_title}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '2px' }}>
                            <span style={{ fontSize: '0.74rem', fontFamily: 'monospace', color: '#2563EB', fontWeight: '700' }}>
                              /{sub.form_code}
                            </span>
                            <span style={{ backgroundColor: '#F1F5F9', color: '#475569', padding: '1px 5px', borderRadius: '4px', fontSize: '0.7rem' }}>
                              {sub.form_type === 'tracker' ? 'Data Tracker' : 'Phiếu Nhập'}
                            </span>
                          </div>
                        </td>

                        {/* 3. Submitter */}
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                            {renderAvatarThumb(sub.avatar_url, sub.submitted_by_name, 30)}
                            <div>
                              <div style={{ fontWeight: '800', color: '#0F2C59' }}>
                                {sub.submitted_by_name || sub.submitted_by_user}
                              </div>
                              <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                @{sub.submitted_by_user} {sub.department_name ? `• ${sub.department_name}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 4. Report Date */}
                        <td style={{ padding: '0.75rem 1rem' }}>
                          <span style={{ backgroundColor: '#ECFDF5', color: '#047857', padding: '0.25rem 0.65rem', borderRadius: '8px', fontWeight: '800', fontSize: '0.82rem' }}>
                            {formatDateVN(sub.submission_date)}
                          </span>
                        </td>

                        {/* 5. Action */}
                        <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => setViewingCustomSubmission(sub)}
                            style={{
                              backgroundColor: '#10B981',
                              color: '#FFFFFF',
                              border: 'none',
                              borderRadius: '8px',
                              padding: '0.4rem 0.8rem',
                              fontWeight: '800',
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              boxShadow: '0 2px 6px rgba(16, 185, 129, 0.25)'
                            }}
                          >
                            <FaEye /> Xem Bản Ghi
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: XEM CHI TIẾT BẢN GHI CUSTOM FORM SUBMISSION                       */}
      {/* ========================================================================= */}
      {viewingCustomSubmission && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 44, 89, 0.8)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem',
          zIndex: 99999
        }}>
          <div style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '24px',
            maxWidth: '680px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '2rem',
            boxShadow: '0 25px 60px rgba(0,0,0,0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1.5px solid #F1F5F9', paddingBottom: '0.85rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '900', color: '#0F2C59' }}>
                  {viewingCustomSubmission.form_title}
                </h3>
                <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '2px' }}>
                  Mã form: <strong>/{viewingCustomSubmission.form_code}</strong> • Nộp lúc: {formatTimeVN(viewingCustomSubmission.created_at)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingCustomSubmission(null)}
                style={{ backgroundColor: '#F1F5F9', border: 'none', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#64748B' }}
              >
                <FaTimes />
              </button>
            </div>

            {/* Submitter Info Card */}
            <div style={{ backgroundColor: '#F8FAFC', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '0.85rem 1.15rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                {renderAvatarThumb(viewingCustomSubmission.avatar_url, viewingCustomSubmission.submitted_by_name, 34)}
                <div>
                  <div style={{ fontWeight: '800', color: '#0F2C59', fontSize: '0.9rem' }}>
                    {viewingCustomSubmission.submitted_by_name} (@{viewingCustomSubmission.submitted_by_user})
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                    {viewingCustomSubmission.department_name || 'Tài khoản cá nhân'}
                  </div>
                </div>
              </div>
              <span style={{ backgroundColor: '#ECFDF5', color: '#047857', padding: '0.25rem 0.65rem', borderRadius: '8px', fontWeight: '800', fontSize: '0.8rem' }}>
                Ngày: {formatDateVN(viewingCustomSubmission.submission_date)}
              </span>
            </div>

            {/* Form Data Fields */}
            <div>
              <h4 style={{ margin: '0 0 0.65rem 0', fontSize: '0.92rem', fontWeight: '800', color: '#0F2C59' }}>
                Dữ Liệu Đã Điền Trong Bản Ghi:
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {(() => {
                  let parsed = {};
                  try {
                    parsed = typeof viewingCustomSubmission.submission_data === 'string'
                      ? JSON.parse(viewingCustomSubmission.submission_data)
                      : viewingCustomSubmission.submission_data;
                  } catch {
                    parsed = {};
                  }

                  const entries = Object.entries(parsed || {}).filter(([k]) => k !== '_id');
                  if (entries.length === 0) {
                    return <div style={{ color: '#94A3B8', fontStyle: 'italic' }}>Không có dữ liệu chi tiết.</div>;
                  }

                  return entries.map(([key, val]) => (
                    <div
                      key={key}
                      style={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '10px',
                        padding: '0.65rem 0.85rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.2rem'
                      }}
                    >
                      <div style={{ fontSize: '0.78rem', fontWeight: '800', color: '#2563EB', textTransform: 'uppercase' }}>
                        {key}
                      </div>
                      <div style={{ fontSize: '0.9rem', color: '#0F2C59', fontWeight: '600' }}>
                        {typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val || '—')}
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #F1F5F9', paddingTop: '1rem' }}>
              <button
                type="button"
                onClick={() => setViewingCustomSubmission(null)}
                style={{
                  backgroundColor: '#0F2C59',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '0.6rem 1.5rem',
                  fontWeight: '800',
                  fontSize: '0.86rem',
                  cursor: 'pointer'
                }}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Chuyển Ngày Báo Cáo */}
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

      {/* Modal Lịch Sử Chỉnh Sửa Chi Tiết (Timeline) */}
      {revisionModalReport && <ReportRevisionHistoryModal
        onClose={() => setRevisionModalReport(null)}
        report={revisionModalReport}
      />}

    </div>
  );
};

export default SubmissionHistoryTab;
