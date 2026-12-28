import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FaClock,
  FaCalendarAlt,
  FaChevronLeft,
  FaChevronRight,
  FaFileExcel,
  FaSearch,
  FaSync,
  FaHospital,
  FaUsers,
  FaExclamationTriangle,
  FaLock,
  FaUnlock,
  FaCut,
  FaUndo,
  FaHistory,
  FaCheckCircle,
  FaSignOutAlt,
  FaUser,
  FaLayerGroup,
  FaTable,
  FaAddressCard,
  FaTimes,
  FaShieldAlt,
  FaClipboardList
} from 'react-icons/fa';
import { AuthContext } from '../contexts/AuthContext';
import overtimeService from '../services/overtimeService';
import MedicalLoader from '../components/common/MedicalLoader';
import AccountHeader from '../components/common/AccountHeader';
import Footer from '../components/common/Footer';
import OvertimeReallocationModal from '../components/common/OvertimeReallocationModal';
import { todayInVietnam } from '../utils/vietnamDate';
import { hasPermission } from '../utils/permissions';
import './overtimePage.css';

function shiftISODate(isoDate, deltaDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
  if (!m) return todayInVietnam();
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

function formatDateVN(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (isoDate || '—');
}

function formatHHhMM(hhmm) {
  if (!hhmm) return '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  return m ? `${m[1].padStart(2, '0')}h${m[2]}` : hhmm;
}

function formatHours(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
  const rounded = Math.round(Number(hours) * 100) / 100;
  return `${rounded}h`;
}

const OvertimePage = ({ embedded = false }) => {
  const { user, logout, isAdmin } = useContext(AuthContext);
  const navigate = useNavigate();

  const today = useMemo(() => todayInVietnam(), []);
  const [mode, setMode] = useState('daily'); // 'daily' | 'monthly' | 'range'
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [startDate, setStartDate] = useState(today.slice(0, 8) + '01');
  const [endDate, setEndDate] = useState(today);
  const [selectedDepartment, setSelectedDepartment] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewLayout, setViewLayout] = useState('by_department'); // 'by_department' | 'by_person'

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [exportingDept, setExportingDept] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState('daily'); // 'daily' | 'monthly' | 'range'
  const [exportDay, setExportDay] = useState(today);
  const [exportMonth, setExportMonth] = useState(today.slice(0, 7));
  const [exportModalData, setExportModalData] = useState(null);
  const [loadingExportModal, setLoadingExportModal] = useState(false);
  const [exportModalError, setExportModalError] = useState('');
  const [exportDate, setExportDate] = useState(today);
  const [toast, setToast] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [reallocEntry, setReallocEntry] = useState(null);
  const [reallocContext, setReallocContext] = useState({ departmentStaff: [], daySlotsByPersonKey: {} });
  const [loadingReallocCtx, setLoadingReallocCtx] = useState(false);
  const [revertingId, setRevertingId] = useState(null);
  const [togglingLock, setTogglingLock] = useState(false);
  const [showReallocHistory, setShowReallocHistory] = useState(false);

  const canExport = isAdmin || hasPermission(user, 'overtime', 'export') || Boolean(data?.canExport);
  const canEditOvertime = isAdmin || hasPermission(user, 'overtime', 'edit') || Boolean(data?.canEdit);
  const canLockMonth = isAdmin || Boolean(data?.canLockMonth);
  const activeMonthKey = data?.range?.month || (mode === 'monthly' ? selectedMonth : (mode === 'daily' ? selectedDate.slice(0, 7) : endDate.slice(0, 7)));
  const isMonthLocked = Boolean(data?.monthLock?.isLocked);

  const queryParams = useMemo(() => {
    const base = {
      mode,
      department: selectedDepartment,
      search: searchQuery
    };
    if (mode === 'daily') base.date = selectedDate;
    else if (mode === 'monthly') base.month = selectedMonth;
    else {
      base.startDate = startDate;
      base.endDate = endDate;
    }
    return base;
  }, [mode, selectedDate, selectedMonth, startDate, endDate, selectedDepartment, searchQuery]);

  useEffect(() => {
    if (mode === 'range' && startDate > endDate) {
      setError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    overtimeService.getOverview(queryParams, controller.signal)
      .then(res => {
        if (controller.signal.aborted) return;
        setData(res.data);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(err.response?.data?.error || 'Không thể tải dữ liệu nhân sự trực tăng cường.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [queryParams, refreshTick]);

  const showToast = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(prev => (prev === message ? '' : prev)), 3600);
  }, []);

  const handleOpenReallocation = async (entry) => {
    if (!entry || loadingReallocCtx) return;
    setLoadingReallocCtx(true);
    setError('');
    try {
      const entryMonth = String(entry.reportDate || '').slice(0, 7) || activeMonthKey;
      const res = await overtimeService.getDepartmentLedger(entry.departmentCode, entryMonth);
      setReallocContext({
        departmentStaff: res?.data?.departmentStaff || [],
        daySlotsByPersonKey: res?.data?.daySlotsByPersonKey || {}
      });
      setReallocEntry(entry);
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể tải danh sách nhân sự khoa để sớt giờ.');
    } finally {
      setLoadingReallocCtx(false);
    }
  };

  const handleRevertReallocation = async (reallocId) => {
    if (!window.confirm('Hoàn tác lượt sớt giờ này về lại người trực gốc?')) return;
    setRevertingId(reallocId);
    setError('');
    try {
      const res = await overtimeService.revertReallocation(reallocId);
      showToast(res.message || 'Đã hoàn tác lượt sớt giờ.');
      setRefreshTick(t => t + 1);
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể hoàn tác lượt sớt giờ.');
    } finally {
      setRevertingId(null);
    }
  };

  const handleToggleMonthLock = async () => {
    if (!canLockMonth || togglingLock || !activeMonthKey) return;
    const nextLocked = !isMonthLocked;
    const label = activeMonthKey.split('-').reverse().join('/');
    if (!window.confirm(nextLocked
      ? `Khóa sổ bảng thêm giờ tháng ${label}? Sau khi khóa, các khoa sẽ không thể sớt hoặc hoàn tác giờ thêm trong tháng này nữa.`
      : `Mở khóa bảng thêm giờ tháng ${label} để cho phép điều tiết lại?`
    )) return;
    setTogglingLock(true);
    setError('');
    try {
      const res = await overtimeService.toggleMonthLock({ month: activeMonthKey, isLocked: nextLocked });
      showToast(res.message || (nextLocked ? 'Đã khóa sổ tháng.' : 'Đã mở khóa tháng.'));
      setRefreshTick(t => t + 1);
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể cập nhật trạng thái khóa tháng.');
    } finally {
      setTogglingLock(false);
    }
  };

  // Load exact per-department breakdown whenever the Export Modal is open (daily or monthly)
  useEffect(() => {
    if (!exportModalOpen || exportScope === 'range') return;
    const controller = new AbortController();
    setLoadingExportModal(true);
    const params = exportScope === 'daily'
      ? { mode: 'daily', date: exportDay, department: 'all' }
      : { mode: 'monthly', month: exportMonth, department: 'all' };
    overtimeService.getOverview(params, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) setExportModalData(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setExportModalData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingExportModal(false);
      });
    return () => controller.abort();
  }, [exportModalOpen, exportScope, exportDay, exportMonth]);

  const handleExportDepartment = async (deptCode, overrideOptions = null) => {
    if (!canExport || exportingDept) return;
    setExportingDept(deptCode);
    setError('');
    setExportModalError('');
    try {
      const targetMode = overrideOptions?.mode || mode;
      const params = {
        mode: targetMode,
        department: deptCode,
        exportDate: overrideOptions?.exportDate || exportDate
      };
      if (targetMode === 'daily') params.date = overrideOptions?.date || selectedDate;
      else if (targetMode === 'monthly') params.month = overrideOptions?.month || selectedMonth;
      else {
        params.startDate = overrideOptions?.startDate || startDate;
        params.endDate = overrideOptions?.endDate || endDate;
      }
      const filename = await overtimeService.exportC08Excel(params);
      showToast(`Đã xuất file ${filename}`);
      setExportModalOpen(false);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Xuất file Excel Mẫu C08-HD thất bại.';
      setError(msg);
      if (exportModalOpen) setExportModalError(msg);
    } finally {
      setExportingDept('');
    }
  };

  const openExportModal = (initialScope = 'daily') => {
    const activeDay = mode === 'daily' ? selectedDate : (mode === 'range' ? endDate : today);
    const activeMonth = mode === 'monthly'
      ? selectedMonth
      : (mode === 'daily' ? selectedDate.slice(0, 7) : endDate.slice(0, 7));
    setExportDay(activeDay);
    setExportMonth(activeMonth);
    setExportDate(initialScope === 'daily' ? activeDay : today);
    setExportScope(initialScope);
    setExportModalError('');
    setExportModalOpen(true);
  };

  const departmentsWithData = useMemo(
    () => (data?.byDepartment || []).filter(d => d.totalEntries > 0),
    [data]
  );

  const exportModalDepartments = useMemo(() => {
    const source = exportScope === 'range' ? data : exportModalData;
    const list = (source?.byDepartment || []).filter(d => d.totalEntries > 0);
    if (selectedDepartment !== 'all') {
      return list.filter(d => d.departmentCode === selectedDepartment);
    }
    return list;
  }, [exportScope, exportModalData, data, selectedDepartment]);

  const exportMonthLabel = useMemo(() => {
    const [y, m] = String(exportMonth || '').split('-');
    return y && m ? `Tháng ${m}/${y}` : exportMonth;
  }, [exportMonth]);

  const exportDayLabel = useMemo(() => `Ngày ${formatDateVN(exportDay)}`, [exportDay]);

  const summary = data?.summary || {
    totalEntries: 0,
    totalStaff: 0,
    totalHours: 0,
    departmentsWithOvertime: 0,
    overQuotaCount: 0,
    monthlyLimit: 20
  };

  const periodLabel = useMemo(() => {
    if (mode === 'daily') return `Ngày ${formatDateVN(selectedDate)}`;
    if (mode === 'monthly') {
      const [y, m] = selectedMonth.split('-');
      return `Tháng ${m}/${y}`;
    }
    return `Từ ${formatDateVN(startDate)} đến ${formatDateVN(endDate)}`;
  }, [mode, selectedDate, selectedMonth, startDate, endDate]);

  const content = (
    <div className={`ot-container${embedded ? ' is-embedded' : ''}`}>
      {/* Header Card */}
      <section className="ot-header-card">
        <div className="ot-title-wrap">
          <div className="ot-title-icon"><FaClock /></div>
          <div>
            <h2>Nhân Sự Trực Thêm Giờ / Tăng Cường</h2>
            <p>
              Số liệu đối chiếu trực tiếp 100% từ báo cáo giao ban các khoa • Kỳ xem: <strong>{periodLabel}</strong>
            </p>
          </div>
        </div>
        <div className="ot-header-actions">
          <button
            type="button"
            className="ot-btn"
            onClick={() => setRefreshTick(t => t + 1)}
            disabled={loading}
          >
            <FaSync /> Làm mới
          </button>
          {(data?.reallocations?.length || 0) > 0 && (
            <button
              type="button"
              className="ot-btn"
              onClick={() => setShowReallocHistory(v => !v)}
              style={{ borderColor: '#CBD5E1', background: showReallocHistory ? '#EFF6FF' : '#FFFFFF' }}
            >
              <FaHistory /> Lịch sử sớt giờ ({data.reallocations.length})
            </button>
          )}
          {canLockMonth && (
            <button
              type="button"
              className="ot-btn"
              disabled={togglingLock}
              onClick={handleToggleMonthLock}
              style={isMonthLocked
                ? { borderColor: '#FCA5A5', color: '#991B1B', background: '#FEF2F2' }
                : { borderColor: '#93C5FD', color: '#1E40AF', background: '#EFF6FF' }}
              title={isMonthLocked ? 'Mở khóa bảng thêm giờ tháng này' : 'Chốt sổ bảng thêm giờ cả tháng cho 12 khoa'}
            >
              {isMonthLocked ? <FaUnlock /> : <FaLock />}
              {togglingLock
                ? 'Đang xử lý...'
                : (isMonthLocked
                    ? `Đã khóa T${activeMonthKey.slice(5, 7)} (Mở khóa)`
                    : `Khóa sổ T${activeMonthKey.slice(5, 7)}`)}
            </button>
          )}
          {canExport && (
            <>
              <button
                type="button"
                className="ot-btn"
                onClick={() => openExportModal('daily')}
                disabled={Boolean(exportingDept)}
                title="Xuất Giấy báo làm thêm giờ theo ngày cho từng khoa (Mẫu C08-HD)"
                style={{ borderColor: '#10B981', color: '#047857', background: '#ECFDF5' }}
              >
                <FaFileExcel />
                Xuất C08-HD theo ngày
              </button>
              <button
                type="button"
                className="ot-btn ot-btn-excel"
                onClick={() => openExportModal('monthly')}
                disabled={Boolean(exportingDept)}
                title="Xuất Giấy báo làm thêm giờ theo tháng cho từng khoa (Mẫu C08-HD)"
              >
                <FaFileExcel />
                {exportingDept ? 'Đang xuất C08-HD...' : 'Xuất C08-HD theo tháng'}
              </button>
            </>
          )}
        </div>
      </section>

      {/* Filter Bar */}
      <form
        className="ot-filter-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setSearchQuery(searchInput.trim());
        }}
      >
        <div className="ot-mode-group" role="group" aria-label="Chế độ xem thời gian">
          <button type="button" aria-pressed={mode === 'daily'} onClick={() => setMode('daily')}>
            Theo ngày
          </button>
          <button type="button" aria-pressed={mode === 'monthly'} onClick={() => setMode('monthly')}>
            Theo tháng
          </button>
          <button type="button" aria-pressed={mode === 'range'} onClick={() => setMode('range')}>
            Khoảng ngày
          </button>
        </div>

        {mode === 'daily' && (
          <div className="ot-date-stepper">
            <button
              type="button"
              className="ot-icon-btn"
              title="Ngày trước"
              aria-label="Ngày trước"
              onClick={() => setSelectedDate(d => shiftISODate(d, -1))}
            >
              <FaChevronLeft />
            </button>
            <input
              type="date"
              className="ot-input"
              aria-label="Chọn ngày"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
            <button
              type="button"
              className="ot-icon-btn"
              title="Ngày sau"
              aria-label="Ngày sau"
              onClick={() => setSelectedDate(d => shiftISODate(d, 1))}
            >
              <FaChevronRight />
            </button>
          </div>
        )}

        {mode === 'monthly' && (
          <input
            type="month"
            className="ot-input"
            aria-label="Chọn tháng"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          />
        )}

        {mode === 'range' && (
          <div className="ot-date-stepper">
            <input
              type="date"
              className="ot-input"
              aria-label="Từ ngày"
              value={startDate}
              max={endDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <span style={{ color: '#64748B', fontWeight: 700 }}>→</span>
            <input
              type="date"
              className="ot-input"
              aria-label="Đến ngày"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        )}

        <select
          className="ot-select"
          aria-label="Lọc theo khoa phòng"
          value={selectedDepartment}
          onChange={(e) => setSelectedDepartment(e.target.value)}
        >
          <option value="all">Tất cả khoa ({data?.allowedDepartments?.length || 12})</option>
          {(data?.allowedDepartments || []).map(dept => (
            <option key={dept.code} value={dept.code}>{dept.name}</option>
          ))}
        </select>

        <div className="ot-search-box">
          <FaSearch />
          <input
            type="search"
            placeholder="Tìm họ tên, CCHN, nội dung công việc..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              if (!e.target.value.trim()) setSearchQuery('');
            }}
          />
        </div>

        <button type="submit" className="ot-btn ot-btn-primary">
          <FaSearch /> Lọc
        </button>
      </form>

      {toast && (
        <div className="ot-info-banner" role="status">
          <span><FaCheckCircle style={{ marginRight: 6 }} />{toast}</span>
        </div>
      )}

      {error && <div className="ot-error-banner" role="alert">{error}</div>}

      {isMonthLocked && (
        <div className="ot-info-banner" style={{ background: '#FEF2F2', borderColor: '#FCA5A5', color: '#991B1B' }}>
          <span>
            <FaLock style={{ marginRight: 6 }} />
            Bảng thêm giờ tháng <strong>{activeMonthKey.split('-').reverse().join('/')}</strong> đã được chốt sổ
            {data?.monthLock?.lockedBy ? ` bởi ${data.monthLock.lockedBy}` : ''}. Mọi thao tác sớt/hoàn tác giờ trong tháng này đang tạm khóa.
          </span>
        </div>
      )}

      {showReallocHistory && (data?.reallocations?.length || 0) > 0 && (
        <section className="ot-dept-section" style={{ marginBottom: '0.25rem' }}>
          <div className="ot-dept-head">
            <div className="ot-dept-title">
              <FaHistory style={{ color: '#2563EB' }} />
              <h3>Lịch Sử Điều Tiết / Sớt Giờ Tháng {activeMonthKey.split('-').reverse().join('/')}</h3>
              <span className="ot-badge blue">{data.reallocations.length} lượt</span>
            </div>
            <button type="button" className="ot-btn ot-btn-sm" onClick={() => setShowReallocHistory(false)}>
              <FaTimes /> Đóng
            </button>
          </div>
          <div className="ot-table-wrap">
            <table className="ot-table">
              <thead>
                <tr>
                  <th>Ngày trực</th>
                  <th>Khoa</th>
                  <th>Chuyển từ → Sang</th>
                  <th style={{ textAlign: 'center' }}>Khung giờ / Số giờ</th>
                  <th>Người thực hiện & Lý do</th>
                  <th style={{ textAlign: 'center' }}>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {data.reallocations.map(item => (
                  <tr key={item.id} style={{ opacity: item.status === 'reverted' ? 0.6 : 1 }}>
                    <td className="ot-mono">{formatDateVN(item.reportDate)}</td>
                    <td style={{ fontWeight: 700 }}>{item.departmentName}</td>
                    <td>
                      <strong>{item.fromStaffName}</strong> → <strong style={{ color: '#047857' }}>{item.toStaffName}</strong>
                    </td>
                    <td className="ot-mono" style={{ textAlign: 'center' }}>
                      {item.transferredStartTime}–{item.transferredEndTime} ({item.transferredHours}h)
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{item.createdByName}</div>
                      <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{item.reason}</div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {item.status === 'active' ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className="ot-badge green">Đang áp dụng</span>
                          {canEditOvertime && !isMonthLocked && (
                            <button
                              type="button"
                              className="ot-btn ot-btn-sm"
                              disabled={revertingId === item.id}
                              onClick={() => handleRevertReallocation(item.id)}
                              style={{ borderColor: '#FECACA', color: '#DC2626', background: '#FFF5F5' }}
                            >
                              <FaUndo size={10} /> Hoàn tác
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="ot-badge slate">Đã hoàn tác</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <section className="ot-kpi-grid" aria-label="Tổng quan tăng cường">
        <div className="ot-kpi-card">
          <div className="ot-kpi-icon blue"><FaClock /></div>
          <div>
            <div className="ot-kpi-value">{summary.totalEntries}</div>
            <div className="ot-kpi-label">Lượt trực thêm giờ</div>
          </div>
        </div>
        <div className="ot-kpi-card">
          <div className="ot-kpi-icon green"><FaUsers /></div>
          <div>
            <div className="ot-kpi-value">{summary.totalStaff}</div>
            <div className="ot-kpi-label">Nhân sự tham gia</div>
          </div>
        </div>
        <div className="ot-kpi-card">
          <div className="ot-kpi-icon amber"><FaCalendarAlt /></div>
          <div>
            <div className="ot-kpi-value">{formatHours(summary.totalHours)}</div>
            <div className="ot-kpi-label">Tổng số giờ trong kỳ</div>
          </div>
        </div>
        <div className="ot-kpi-card">
          <div className={`ot-kpi-icon ${summary.overQuotaCount > 0 ? 'red' : 'blue'}`}>
            {summary.overQuotaCount > 0 ? <FaExclamationTriangle /> : <FaHospital />}
          </div>
          <div>
            <div className="ot-kpi-value">
              {summary.departmentsWithOvertime} khoa
            </div>
            <div className="ot-kpi-label">
              {summary.overQuotaCount > 0
                ? `${summary.overQuotaCount} người vượt mức ${summary.monthlyLimit}h/tháng`
                : `Có phát sinh tăng cường`}
            </div>
          </div>
        </div>
      </section>

      {/* View Switcher */}
      <div className="ot-view-bar">
        <div className="ot-mode-group" role="group" aria-label="Cách hiển thị bảng">
          <button
            type="button"
            aria-pressed={viewLayout === 'by_department'}
            onClick={() => setViewLayout('by_department')}
          >
            <FaTable style={{ marginRight: 5 }} /> Chi tiết theo khoa
          </button>
          <button
            type="button"
            aria-pressed={viewLayout === 'by_person'}
            onClick={() => setViewLayout('by_person')}
          >
            <FaAddressCard style={{ marginRight: 5 }} /> Tổng hợp theo nhân sự (Mẫu C08-HD)
          </button>
        </div>

        {mode === 'daily' && !loading && summary.totalEntries === 0 && data?.latestOvertimeDate && data.latestOvertimeDate !== selectedDate && (
          <button
            type="button"
            className="ot-btn ot-btn-sm"
            onClick={() => setSelectedDate(data.latestOvertimeDate)}
          >
            <FaCalendarAlt /> Xem ngày gần nhất có dữ liệu ({formatDateVN(data.latestOvertimeDate)})
          </button>
        )}
      </div>

      {/* Main Data Content */}
      {loading ? (
        <MedicalLoader
          text="Đang tổng hợp dữ liệu trực thêm giờ từ báo cáo các khoa..."
          subtext="TTYT Khu Vực Bình Long"
          minHeight="300px"
        />
      ) : summary.totalEntries === 0 ? (
        <div className="ot-empty">
          <FaClock size={34} style={{ color: '#94A3B8' }} />
          <h3>Không có nhân sự trực thêm giờ trong kỳ {periodLabel}</h3>
          <p style={{ margin: '0 auto', maxWidth: 480, fontSize: '0.86rem' }}>
            Các khoa chưa ghi nhận nhân sự trực tăng cường/thêm giờ trong khoảng thời gian này hoặc không khớp từ khóa tìm kiếm.
          </p>
          {mode === 'daily' && data?.latestOvertimeDate && data.latestOvertimeDate !== selectedDate && (
            <div style={{ marginTop: '1rem' }}>
              <button
                type="button"
                className="ot-btn ot-btn-primary"
                onClick={() => setSelectedDate(data.latestOvertimeDate)}
              >
                <FaCalendarAlt /> Chuyển tới ngày {formatDateVN(data.latestOvertimeDate)}
              </button>
            </div>
          )}
        </div>
      ) : viewLayout === 'by_department' ? (
        <div key={`${mode}-by_department`} className="tab-stage-enter" style={{ display: 'grid', gap: '1rem' }}>
          {departmentsWithData.map(dept => (
            <section key={dept.departmentCode} className="ot-dept-section">
              <div className="ot-dept-head">
                <div className="ot-dept-title">
                  <FaHospital style={{ color: '#1D58CE' }} />
                  <h3>{dept.departmentName}</h3>
                  <span className="ot-badge blue">{dept.uniqueStaffCount} nhân sự</span>
                  <span className="ot-badge green">{dept.totalEntries} lượt • {formatHours(dept.totalHours)}</span>
                </div>
                {canExport && (
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    {mode === 'daily' && (
                      <button
                        type="button"
                        className="ot-btn ot-btn-excel ot-btn-sm"
                        disabled={Boolean(exportingDept)}
                        onClick={() => handleExportDepartment(dept.departmentCode, {
                          mode: 'daily',
                          date: selectedDate,
                          exportDate: selectedDate
                        })}
                        title={`Xuất Mẫu C08-HD đúng ngày ${formatDateVN(selectedDate)} của ${dept.departmentName}`}
                      >
                        <FaFileExcel />
                        {exportingDept === dept.departmentCode
                          ? 'Đang xuất...'
                          : `Xuất Ngày ${formatDateVN(selectedDate)}`}
                      </button>
                    )}
                    {mode === 'range' && (
                      <button
                        type="button"
                        className="ot-btn ot-btn-excel ot-btn-sm"
                        disabled={Boolean(exportingDept)}
                        onClick={() => handleExportDepartment(dept.departmentCode, {
                          mode: 'range',
                          startDate,
                          endDate
                        })}
                        title="Xuất Mẫu C08-HD theo khoảng ngày đang xem cho khoa này"
                      >
                        <FaFileExcel />
                        {exportingDept === dept.departmentCode ? 'Đang xuất...' : 'Xuất kỳ đang xem'}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`ot-btn ${mode === 'monthly' ? 'ot-btn-excel' : ''} ot-btn-sm`}
                      style={mode === 'monthly' ? undefined : { borderColor: '#10B981', color: '#047857', background: '#ECFDF5' }}
                      disabled={Boolean(exportingDept)}
                      onClick={() => handleExportDepartment(dept.departmentCode, {
                        mode: 'monthly',
                        month: mode === 'monthly' ? selectedMonth : (mode === 'daily' ? selectedDate.slice(0, 7) : endDate.slice(0, 7))
                      })}
                      title="Xuất trọn tháng Mẫu C08-HD cho riêng khoa này"
                    >
                      <FaFileExcel />
                      {exportingDept === dept.departmentCode
                        ? 'Đang xuất...'
                        : `Xuất Tháng ${(mode === 'monthly' ? selectedMonth : (mode === 'daily' ? selectedDate.slice(0, 7) : endDate.slice(0, 7))).split('-').reverse().join('/')}`}
                    </button>
                  </div>
                )}
              </div>

              <div className="ot-table-wrap">
                <table className="ot-table">
                  <thead>
                    <tr>
                      <th style={{ width: 46, textAlign: 'center' }}>STT</th>
                      <th style={{ width: 108 }}>Ngày trực</th>
                      <th style={{ minWidth: 185 }}>Họ và tên</th>
                      <th style={{ minWidth: 145 }}>Khung giờ</th>
                      <th style={{ width: 84, textAlign: 'center' }}>Số giờ</th>
                      <th style={{ minWidth: 220 }}>Nội dung công việc</th>
                      <th style={{ width: 120 }}>Lũy kế tháng</th>
                      <th style={{ width: 112 }}>Báo cáo</th>
                      {canEditOvertime && <th style={{ width: 118, textAlign: 'center' }}>Điều tiết</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {dept.entries.map((row, index) => {
                      const pct = Math.min(100, Math.round(((row.monthlyTotalHours || 0) / (summary.monthlyLimit || 20)) * 100));
                      const barColor = row.monthlyTotalHours > (summary.monthlyLimit || 20)
                        ? '#DC2626'
                        : row.monthlyTotalHours >= 16
                          ? '#D97706'
                          : '#16A34A';
                      const timeRangeLabel = row.startTime && row.endTime
                        ? `${formatHHhMM(row.startTime)} – ${formatHHhMM(row.endTime)}`
                        : (row.rawTime || '—');
                      const isOver = row.monthlyTotalHours > (summary.monthlyLimit || 20);
                      const canSplitRow = canEditOvertime && !isMonthLocked && !row.isReallocatedIn && row.startTime && row.endTime && Number(row.hours) > 0;

                      return (
                        <tr key={row.id} style={isOver ? { backgroundColor: '#FFF5F5' } : undefined}>
                          <td style={{ textAlign: 'center', fontWeight: 700, color: '#64748B' }}>{index + 1}</td>
                          <td className="ot-mono">{formatDateVN(row.reportDate)}</td>
                          <td>
                            <div style={{ fontWeight: 800, color: '#0F2C59' }}>{row.staffName}</div>
                            {row.certificate && (
                              <div style={{ fontSize: '0.73rem', color: '#64748B' }}>CCHN: {row.certificate}</div>
                            )}
                            {row.isReallocatedIn && (
                              <span className="ot-badge green" style={{ marginTop: 3, fontSize: '0.7rem' }}>
                                Nhận {row.hours}h từ {row.reallocatedFromName}
                              </span>
                            )}
                            {Array.isArray(row.reallocatedOutList) && row.reallocatedOutList.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                                {row.reallocatedOutList.map(out => (
                                  <span key={out.reallocationId} className="ot-badge amber" style={{ fontSize: '0.7rem' }}>
                                    Đã sớt {out.transferredHours}h → {out.toStaffName}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="ot-mono" style={{ color: '#1E40AF' }}>{timeRangeLabel}</span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="ot-badge blue ot-mono">{formatHours(row.hours)}</span>
                          </td>
                          <td style={{ color: row.workContent ? '#1E293B' : '#94A3B8' }}>
                            {row.workContent || '—'}
                          </td>
                          <td>
                            <div className="ot-quota-bar">
                              <span className="ot-mono" style={{ fontSize: '0.76rem', color: barColor }}>
                                {formatHours(row.monthlyTotalHours)} / {summary.monthlyLimit || 20}h
                              </span>
                              <div className="ot-quota-track">
                                <div className="ot-quota-fill" style={{ width: `${pct}%`, backgroundColor: barColor }} />
                              </div>
                            </div>
                          </td>
                          <td>
                            {row.isLocked ? (
                              <span className="ot-badge slate"><FaLock size={10} /> Khóa sổ</span>
                            ) : row.reportStatus === 'draft' ? (
                              <span className="ot-badge amber">Bản nháp</span>
                            ) : (
                              <span className="ot-badge green"><FaCheckCircle size={10} /> Đã nộp</span>
                            )}
                          </td>
                          {canEditOvertime && (
                            <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                              {row.isReallocatedIn && !isMonthLocked ? (
                                <button
                                  type="button"
                                  className="ot-btn ot-btn-sm"
                                  disabled={revertingId === row.reallocationId}
                                  onClick={() => handleRevertReallocation(row.reallocationId)}
                                  style={{ borderColor: '#FECACA', color: '#DC2626', background: '#FFF5F5' }}
                                >
                                  <FaUndo size={10} /> Hoàn tác
                                </button>
                              ) : canSplitRow ? (
                                <button
                                  type="button"
                                  className="ot-btn ot-btn-sm"
                                  disabled={loadingReallocCtx}
                                  onClick={() => handleOpenReallocation(row)}
                                  style={isOver
                                    ? { borderColor: '#DC2626', color: '#B91C1C', background: '#FEF2F2', fontWeight: 800 }
                                    : { borderColor: '#F59E0B', color: '#92400E', background: '#FFFBEB', fontWeight: 700 }}
                                >
                                  <FaCut size={10} /> {isOver ? 'Sớt giờ dư' : 'Sớt giờ'}
                                </button>
                              ) : (
                                <span style={{ color: '#94A3B8', fontSize: '0.75rem' }}>—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div key={`${mode}-by_person`} className="tab-stage-enter">
        <div className="ot-person-grid">
          {(data?.byPerson || []).map(person => {
            const overLimit = person.monthlyTotalHours > (summary.monthlyLimit || 20);
            return (
              <article key={`${person.departmentCode}:${person.personKey}`} className="ot-person-card">
                <div className="ot-person-head">
                  <div>
                    <h4>{person.staffName}</h4>
                    <div className="ot-person-sub">
                      {person.departmentName}
                      {person.certificate ? ` • CCHN: ${person.certificate}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`ot-badge ${overLimit ? 'red' : 'blue'} ot-mono`}>
                      Kỳ này: {formatHours(person.totalHours)}
                    </span>
                    <div style={{ fontSize: '0.72rem', marginTop: 4, fontWeight: 700, color: overLimit ? '#DC2626' : '#64748B' }}>
                      Tháng: {formatHours(person.monthlyTotalHours)}/{summary.monthlyLimit || 20}h
                    </div>
                  </div>
                </div>
                <div className="ot-table-wrap">
                  <table className="ot-table">
                    <thead>
                      <tr>
                        <th>Ngày</th>
                        <th>Thời gian</th>
                        <th style={{ textAlign: 'center' }}>Giờ</th>
                        <th>Nội dung công việc</th>
                      </tr>
                    </thead>
                    <tbody>
                      {person.entries.map(item => (
                        <tr key={item.id}>
                          <td className="ot-mono" style={{ whiteSpace: 'nowrap' }}>{formatDateVN(item.reportDate)}</td>
                          <td className="ot-mono" style={{ whiteSpace: 'nowrap', color: '#1E40AF' }}>
                            {item.startTime && item.endTime
                              ? `${formatHHhMM(item.startTime)}–${formatHHhMM(item.endTime)}`
                              : (item.rawTime || '—')}
                          </td>
                          <td className="ot-mono" style={{ textAlign: 'center' }}>{formatHours(item.hours)}</td>
                          <td style={{ color: item.workContent ? '#1E293B' : '#94A3B8' }}>{item.workContent || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
        </div>
        </div>
      )}

      {/* Reallocation Modal */}
      <OvertimeReallocationModal
        isOpen={Boolean(reallocEntry)}
        onClose={() => setReallocEntry(null)}
        entry={reallocEntry}
        departmentStaff={reallocContext.departmentStaff}
        daySlotsByPersonKey={reallocContext.daySlotsByPersonKey}
        onSuccess={(msg) => {
          showToast(msg);
          setRefreshTick(t => t + 1);
        }}
      />

      {/* Export by Department Modal (Daily & Monthly C08-HD) */}
      {exportModalOpen && (
        <div className="ot-modal-backdrop" onClick={() => !exportingDept && setExportModalOpen(false)}>
          <div className="ot-modal" role="dialog" aria-modal="true" aria-labelledby="ot-export-title" onClick={(e) => e.stopPropagation()}>
            <div className="ot-modal-head">
              <h3 id="ot-export-title"><FaFileExcel style={{ marginRight: 8 }} />Xuất Giấy Báo Làm Thêm Giờ (Mẫu C08-HD)</h3>
              <button
                type="button"
                onClick={() => !exportingDept && setExportModalOpen(false)}
                style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', fontSize: '1rem' }}
                aria-label="Đóng"
              >
                <FaTimes />
              </button>
            </div>
            <div className="ot-modal-body">
              {exportModalError && (
                <div
                  role="alert"
                  style={{
                    padding: '0.7rem 0.9rem',
                    borderRadius: 10,
                    background: '#FEF2F2',
                    border: '1.5px solid #FCA5A5',
                    color: '#991B1B',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    lineHeight: 1.45,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.5rem'
                  }}
                >
                  <FaExclamationTriangle style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{exportModalError}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div className="ot-mode-group" role="group" aria-label="Kỳ xuất C08-HD">
                  <button
                    type="button"
                    aria-pressed={exportScope === 'daily'}
                    onClick={() => { setExportModalError(''); setExportScope('daily'); setExportDate(exportDay); }}
                  >
                    Theo ngày
                  </button>
                  <button
                    type="button"
                    aria-pressed={exportScope === 'monthly'}
                    onClick={() => { setExportModalError(''); setExportScope('monthly'); setExportDate(today); }}
                  >
                    Theo tháng
                  </button>
                  {mode === 'range' && (
                    <button
                      type="button"
                      aria-pressed={exportScope === 'range'}
                      onClick={() => setExportScope('range')}
                    >
                      Khoảng ngày
                    </button>
                  )}
                </div>

                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 700, color: '#0F2C59' }}>
                  Ngày ký:
                  <input
                    type="date"
                    className="ot-input"
                    value={exportDate}
                    onChange={(e) => setExportDate(e.target.value)}
                  />
                </label>
              </div>

              {exportScope === 'daily' ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', padding: '0.65rem 0.85rem', background: '#ECFDF5', borderRadius: 10, border: '1px solid #A7F3D0' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.84rem', fontWeight: 800, color: '#065F46' }}>
                    <span>Chọn ngày:</span>
                    <button
                      type="button"
                      className="ot-icon-btn"
                      aria-label="Ngày trước"
                      onClick={() => {
                        const next = shiftISODate(exportDay, -1);
                        setExportDay(next);
                        setExportDate(next);
                      }}
                    >
                      <FaChevronLeft />
                    </button>
                    <input
                      type="date"
                      className="ot-input"
                      aria-label="Chọn ngày xuất C08-HD"
                      value={exportDay}
                      onChange={(e) => {
                        setExportDay(e.target.value);
                        setExportDate(e.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="ot-icon-btn"
                      aria-label="Ngày sau"
                      onClick={() => {
                        const next = shiftISODate(exportDay, 1);
                        setExportDay(next);
                        setExportDate(next);
                      }}
                    >
                      <FaChevronRight />
                    </button>
                  </div>
                  <span style={{ fontSize: '0.79rem', color: '#047857', fontWeight: 700 }}>
                    {loadingExportModal
                      ? 'Đang kiểm tra ngày...'
                      : `${exportModalDepartments.length} khoa có tăng cường ${exportDayLabel}`}
                  </span>
                </div>
              ) : exportScope === 'monthly' ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', padding: '0.65rem 0.85rem', background: '#EFF6FF', borderRadius: 10, border: '1px solid #BFDBFE' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 800, color: '#0F2C59' }}>
                    Chọn tháng xuất:
                    <input
                      type="month"
                      className="ot-input"
                      value={exportMonth}
                      onChange={(e) => setExportMonth(e.target.value)}
                    />
                  </label>
                  <span style={{ fontSize: '0.79rem', color: '#1E40AF', fontWeight: 700 }}>
                    {loadingExportModal
                      ? 'Đang tổng hợp tháng...'
                      : `${exportModalDepartments.length} khoa có tăng cường trong ${exportMonthLabel}`}
                  </span>
                </div>
              ) : (
                <div style={{ fontSize: '0.84rem', color: '#475569', padding: '0.5rem 0.75rem', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  Kỳ đang xem: <strong>{periodLabel}</strong>
                </div>
              )}

              <div style={{ fontSize: '0.81rem', color: '#526782' }}>
                Chọn <strong>từng khoa</strong> để xuất file Excel <strong>Mẫu C08-HD</strong> chuẩn 100% (mỗi nhân sự 1 phiếu, tự gộp ngày trùng &amp; nội dung công việc):
              </div>

              {exportScope !== 'range' && loadingExportModal ? (
                <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748B', fontSize: '0.86rem', fontWeight: 700 }}>
                  Đang nạp dữ liệu tăng cường {exportScope === 'daily' ? exportDayLabel : exportMonthLabel}...
                </div>
              ) : exportModalDepartments.length === 0 ? (
                <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748B', fontSize: '0.86rem', background: '#F8FAFC', borderRadius: 10, border: '1px dashed #CBD5E1' }}>
                  Không có khoa nào ghi nhận trực thêm giờ trong {exportScope === 'daily' ? exportDayLabel : exportScope === 'monthly' ? exportMonthLabel : periodLabel}.
                  {exportScope === 'daily' && exportModalData?.latestOvertimeDate && exportModalData.latestOvertimeDate !== exportDay && (
                    <div style={{ marginTop: '0.75rem' }}>
                      <button
                        type="button"
                        className="ot-btn ot-btn-sm"
                        onClick={() => {
                          setExportDay(exportModalData.latestOvertimeDate);
                          setExportDate(exportModalData.latestOvertimeDate);
                        }}
                      >
                        <FaCalendarAlt /> Chuyển tới ngày gần nhất ({formatDateVN(exportModalData.latestOvertimeDate)})
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                exportModalDepartments.map(dept => {
                  const exportOverride = exportScope === 'daily'
                    ? { mode: 'daily', date: exportDay, exportDate }
                    : exportScope === 'monthly'
                      ? { mode: 'monthly', month: exportMonth, exportDate }
                      : { mode: 'range', startDate, endDate, exportDate };
                  const btnLabel = exportScope === 'daily'
                    ? `Xuất ${exportDayLabel}`
                    : exportScope === 'monthly'
                      ? `Xuất ${exportMonthLabel}`
                      : 'Xuất C08-HD';

                  return (
                    <div key={dept.departmentCode} className="ot-export-dept-row">
                      <div>
                        <div style={{ fontWeight: 800, color: '#0F2C59', fontSize: '0.9rem' }}>{dept.departmentName}</div>
                        <div style={{ fontSize: '0.77rem', color: '#64748B' }}>
                          {dept.uniqueStaffCount} nhân sự • {dept.totalEntries} lượt • Tổng <strong>{formatHours(dept.totalHours)}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="ot-btn ot-btn-excel ot-btn-sm"
                        disabled={Boolean(exportingDept)}
                        onClick={() => handleExportDepartment(dept.departmentCode, exportOverride)}
                      >
                        <FaFileExcel />
                        {exportingDept === dept.departmentCode ? 'Đang xuất...' : btnLabel}
                      </button>
                    </div>
                  );
                })
              )}

              {exportModalDepartments.length > 1 && !(exportScope !== 'range' && loadingExportModal) && (
                <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '0.75rem', display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="ot-btn ot-btn-primary"
                    disabled={Boolean(exportingDept)}
                    onClick={() => handleExportDepartment(
                      'all',
                      exportScope === 'daily'
                        ? { mode: 'daily', date: exportDay, exportDate }
                        : exportScope === 'monthly'
                          ? { mode: 'monthly', month: exportMonth, exportDate }
                          : { mode: 'range', startDate, endDate, exportDate }
                    )}
                  >
                    <FaFileExcel />
                    {exportingDept === 'all'
                      ? 'Đang xuất toàn viện...'
                      : `Xuất tất cả ${exportModalDepartments.length} khoa (mỗi khoa 1 sheet)`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="ot-shell">
      <AccountHeader
        title="TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG"
        subtitle="Theo Dõi Nhân Sự Trực Thêm Giờ / Tăng Cường • Mẫu C08-HD"
        activePage="overtime"
      />

      <main style={{ flex: 1 }}>{content}</main>
      <Footer />
    </div>
  );
};

export default OvertimePage;
