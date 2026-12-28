import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FaTimes,
  FaCut,
  FaUndo,
  FaLock,
  FaCheckCircle,
  FaExclamationTriangle,
  FaHistory,
  FaClock,
  FaSpinner
} from 'react-icons/fa';
import overtimeService from '../../services/overtimeService';
import OvertimeReallocationModal from './OvertimeReallocationModal';
import { MAX_MONTHLY_OVERTIME_HOURS, formatDateVN } from '../../utils/overtimeUtils';

/**
 * Self-service Monthly Overtime Reallocation Drawer for Department users on /report.
 * Allows departments to reallocate excess >20h shifts after the 08:30 clinical lock without calling Admin.
 */
const OvertimeMonthlyDrawer = ({
  isOpen,
  onClose,
  departmentCode,
  departmentName,
  initialMonth,
  onChanged
}) => {
  const [month, setMonth] = useState(initialMonth || new Date().toISOString().slice(0, 7));
  const [tab, setTab] = useState('entries'); // 'entries' | 'history'
  const [loading, setLoading] = useState(false);
  const [ledger, setLedger] = useState(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [activeEntry, setActiveEntry] = useState(null);
  const [revertingId, setRevertingId] = useState(null);

  useEffect(() => {
    if (initialMonth) setMonth(initialMonth);
  }, [initialMonth]);

  const loadLedger = useCallback(async () => {
    if (!isOpen || !departmentCode || !month) return;
    setLoading(true);
    setError('');
    try {
      const res = await overtimeService.getDepartmentLedger(departmentCode, month);
      if (res?.success) setLedger(res.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể tải bảng điều tiết thêm giờ tháng này.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, departmentCode, month]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const handleReallocationSuccess = async (message) => {
    setToast(message);
    await loadLedger();
    if (onChanged) onChanged();
  };

  const handleRevert = async (reallocId) => {
    if (!window.confirm('Hoàn tác lượt sớt giờ này về lại người trực ban đầu?')) return;
    setRevertingId(reallocId);
    setError('');
    try {
      const res = await overtimeService.revertReallocation(reallocId);
      setToast(res.message || 'Đã hoàn tác lượt sớt giờ.');
      await loadLedger();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.response?.data?.error || 'Không thể hoàn tác lượt sớt giờ.');
    } finally {
      setRevertingId(null);
    }
  };

  if (!isOpen) return null;

  const isMonthLocked = Boolean(ledger?.monthLock?.isLocked);
  const canReallocate = Boolean(ledger?.canReallocate);
  const overQuotaPeople = ledger?.overQuotaPeople || [];
  const entries = ledger?.entries || [];
  const reallocations = ledger?.reallocations || [];

  const drawer = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Điều tiết thêm giờ tháng"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100010,
        backgroundColor: 'rgba(15, 44, 89, 0.58)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        justifyContent: 'flex-end'
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        width: '100%',
        maxWidth: '900px',
        height: '100%',
        backgroundColor: '#FFFFFF',
        boxShadow: '-12px 0 40px rgba(15, 44, 89, 0.22)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}>
        {/* Top Header */}
        <div style={{
          padding: '1.1rem 1.4rem',
          background: 'linear-gradient(135deg, #0F2C59, #1E3A8A)',
          color: '#FFFFFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem'
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: '900', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FaClock /> Điều Tiết Thêm Giờ Tháng (C08-HD) — {departmentName || departmentCode}
            </h3>
            <p style={{ margin: '3px 0 0 0', fontSize: '0.78rem', color: '#BFDBFE' }}>
              Sớt phần giờ vượt trần 20h sang đồng nghiệp cùng khoa mà không cần mở khóa báo cáo giao ban 08:30
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            style={{ background: 'rgba(255,255,255,0.14)', border: 'none', color: '#FFFFFF', width: '34px', height: '34px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <FaTimes />
          </button>
        </div>

        {/* Controls Bar */}
        <div style={{
          padding: '0.85rem 1.4rem',
          backgroundColor: '#F8FAFC',
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <label style={{ fontSize: '0.82rem', fontWeight: '800', color: '#334155' }}>Tháng:</label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              style={{ height: '36px', borderRadius: '8px', border: '1.5px solid #CBD5E1', padding: '0 0.6rem', fontWeight: '700', fontSize: '0.86rem' }}
            />
            {isMonthLocked ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '4px 10px', borderRadius: '999px', backgroundColor: '#FEE2E2', color: '#991B1B', fontSize: '0.76rem', fontWeight: '800' }}>
                <FaLock size={11} /> Admin đã khóa sổ tháng {month.split('-').reverse().join('/')}
              </span>
            ) : (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '4px 10px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#166534', fontSize: '0.76rem', fontWeight: '800' }}>
                <FaCheckCircle size={11} /> Đang mở điều tiết tháng
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button
              type="button"
              onClick={() => setTab('entries')}
              style={{
                padding: '0.4rem 0.85rem',
                borderRadius: '8px',
                border: tab === 'entries' ? '1.5px solid #2563EB' : '1px solid #CBD5E1',
                backgroundColor: tab === 'entries' ? '#EFF6FF' : '#FFFFFF',
                color: tab === 'entries' ? '#1D4ED8' : '#475569',
                fontWeight: '800',
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
            >
              Danh sách ca ({entries.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              style={{
                padding: '0.4rem 0.85rem',
                borderRadius: '8px',
                border: tab === 'history' ? '1.5px solid #2563EB' : '1px solid #CBD5E1',
                backgroundColor: tab === 'history' ? '#EFF6FF' : '#FFFFFF',
                color: tab === 'history' ? '#1D4ED8' : '#475569',
                fontWeight: '800',
                fontSize: '0.8rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <FaHistory size={11} /> Lịch sử sớt giờ ({reallocations.length})
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.1rem 1.4rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {toast && (
            <div style={{ padding: '0.65rem 0.9rem', borderRadius: '8px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', fontSize: '0.83rem', fontWeight: '700' }}>
              ✅ {toast}
            </div>
          )}
          {error && (
            <div role="alert" style={{ padding: '0.65rem 0.9rem', borderRadius: '8px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: '0.83rem', fontWeight: '700' }}>
              ⚠️ {error}
            </div>
          )}

          {overQuotaPeople.length > 0 && (
            <div style={{
              padding: '0.8rem 1rem',
              borderRadius: '10px',
              backgroundColor: '#FEF2F2',
              border: '1.5px solid #FCA5A5',
              color: '#991B1B',
              fontSize: '0.83rem'
            }}>
              <div style={{ fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.35rem' }}>
                <FaExclamationTriangle /> Cần sớt phần giờ vượt trần 20h trước khi xuất Giấy báo Mẫu C08-HD:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {overQuotaPeople.map(p => (
                  <span key={p.personKey} style={{ backgroundColor: '#FFFFFF', border: '1px solid #FCA5A5', padding: '3px 9px', borderRadius: '999px', fontWeight: '800', fontSize: '0.78rem' }}>
                    {p.staffName}: {p.monthlyTotalHours}/{p.limit}h (vượt {p.overBy}h)
                  </span>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: '#64748B' }}>
              <FaSpinner className="spinner" size={24} />
              <div style={{ marginTop: '0.5rem', fontWeight: '700' }}>Đang tải dữ liệu thêm giờ tháng...</div>
            </div>
          ) : tab === 'entries' ? (
            entries.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem', color: '#94A3B8', fontStyle: 'italic' }}>
                Khoa chưa có lượt trực thêm giờ nào trong tháng {month.split('-').reverse().join('/')}.
              </div>
            ) : (
              <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F8FAFC', color: '#0F2C59', borderBottom: '1.5px solid #CBD5E1' }}>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'left' }}>Ngày</th>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'left' }}>Nhân sự</th>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'center' }}>Khung giờ</th>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'center' }}>Số giờ</th>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'center' }}>Lũy kế tháng</th>
                      <th style={{ padding: '0.6rem 0.65rem', textAlign: 'right' }}>Điều tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((row) => {
                      const exceeded = row.monthlyTotalHours > MAX_MONTHLY_OVERTIME_HOURS;
                      const canSplitThis = canReallocate && !row.isReallocatedIn && row.startTime && row.endTime && Number(row.hours) > 0;
                      return (
                        <tr key={row.id} style={{ borderBottom: '1px solid #F1F5F9', backgroundColor: exceeded ? '#FFF5F5' : '#FFFFFF' }}>
                          <td style={{ padding: '0.6rem 0.65rem', fontWeight: '700', whiteSpace: 'nowrap' }}>{formatDateVN(row.reportDate)}</td>
                          <td style={{ padding: '0.6rem 0.65rem' }}>
                            <div style={{ fontWeight: '800', color: '#0F2C59' }}>{row.staffName}</div>
                            {row.workContent && <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{row.workContent}</div>}
                            {row.isReallocatedIn && (
                              <span style={{ display: 'inline-block', marginTop: '3px', fontSize: '0.7rem', fontWeight: '800', color: '#047857', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', padding: '1px 6px', borderRadius: '6px' }}>
                                Nhận {row.hours}h từ {row.reallocatedFromName}
                              </span>
                            )}
                            {Array.isArray(row.reallocatedOutList) && row.reallocatedOutList.length > 0 && (
                              <div style={{ marginTop: '3px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {row.reallocatedOutList.map(out => (
                                  <span key={out.reallocationId} style={{ fontSize: '0.7rem', fontWeight: '700', color: '#92400E', backgroundColor: '#FEF3C7', border: '1px solid #FDE68A', padding: '1px 6px', borderRadius: '6px' }}>
                                    Đã sớt {out.transferredHours}h → {out.toStaffName}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.6rem 0.65rem', textAlign: 'center', fontFamily: "'Roboto Mono', monospace", fontWeight: '700', whiteSpace: 'nowrap' }}>
                            {row.startTime && row.endTime ? `${row.startTime} – ${row.endTime}` : (row.rawTime || '—')}
                          </td>
                          <td style={{ padding: '0.6rem 0.65rem', textAlign: 'center', fontWeight: '800', color: '#1E40AF' }}>
                            {row.hours !== null ? `${row.hours}h` : '—'}
                          </td>
                          <td style={{ padding: '0.6rem 0.65rem', textAlign: 'center' }}>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '999px',
                              fontWeight: '800',
                              fontSize: '0.74rem',
                              backgroundColor: exceeded ? '#FEE2E2' : '#DCFCE7',
                              color: exceeded ? '#B91C1C' : '#166534'
                            }}>
                              {row.monthlyTotalHours}/{MAX_MONTHLY_OVERTIME_HOURS}h
                            </span>
                          </td>
                          <td style={{ padding: '0.6rem 0.65rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {row.isReallocatedIn && canReallocate ? (
                              <button
                                type="button"
                                disabled={revertingId === row.reallocationId}
                                onClick={() => handleRevert(row.reallocationId)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  padding: '0.3rem 0.65rem',
                                  borderRadius: '7px',
                                  border: '1px solid #FECACA',
                                  backgroundColor: '#FFF5F5',
                                  color: '#DC2626',
                                  fontSize: '0.74rem',
                                  fontWeight: '700',
                                  cursor: 'pointer'
                                }}
                              >
                                <FaUndo size={10} /> Hoàn tác
                              </button>
                            ) : canSplitThis ? (
                              <button
                                type="button"
                                onClick={() => setActiveEntry(row)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  padding: '0.32rem 0.7rem',
                                  borderRadius: '7px',
                                  border: exceeded ? '1px solid #DC2626' : '1px solid #F59E0B',
                                  backgroundColor: exceeded ? '#FEF2F2' : '#FFFBEB',
                                  color: exceeded ? '#B91C1C' : '#92400E',
                                  fontSize: '0.75rem',
                                  fontWeight: '800',
                                  cursor: 'pointer'
                                }}
                              >
                                <FaCut size={10} /> {exceeded ? 'Sớt giờ dư' : 'Sớt giờ'}
                              </button>
                            ) : (
                              <span style={{ color: '#94A3B8', fontSize: '0.74rem' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            /* History Tab */
            reallocations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem', color: '#94A3B8', fontStyle: 'italic' }}>
                Chưa có lượt điều tiết/sớt giờ nào trong tháng này.
              </div>
            ) : (
              <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#F8FAFC', color: '#0F2C59', borderBottom: '1.5px solid #CBD5E1' }}>
                      <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Ngày trực</th>
                      <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Chuyển từ → Sang</th>
                      <th style={{ padding: '0.55rem 0.65rem', textAlign: 'center' }}>Khung giờ / Số giờ</th>
                      <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>Người thực hiện & Lý do</th>
                      <th style={{ padding: '0.55rem 0.65rem', textAlign: 'center' }}>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reallocations.map(item => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #F1F5F9', opacity: item.status === 'reverted' ? 0.62 : 1 }}>
                        <td style={{ padding: '0.55rem 0.65rem', fontWeight: '700', whiteSpace: 'nowrap' }}>{formatDateVN(item.reportDate)}</td>
                        <td style={{ padding: '0.55rem 0.65rem' }}>
                          <strong>{item.fromStaffName}</strong> → <strong style={{ color: '#047857' }}>{item.toStaffName}</strong>
                        </td>
                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'center', fontFamily: "'Roboto Mono', monospace", fontWeight: '700' }}>
                          {item.transferredStartTime}–{item.transferredEndTime} ({item.transferredHours}h)
                        </td>
                        <td style={{ padding: '0.55rem 0.65rem' }}>
                          <div style={{ fontWeight: '700', color: '#334155' }}>{item.createdByName}</div>
                          <div style={{ fontSize: '0.73rem', color: '#64748B' }}>{item.reason}</div>
                        </td>
                        <td style={{ padding: '0.55rem 0.65rem', textAlign: 'center' }}>
                          {item.status === 'active' ? (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span style={{ padding: '2px 7px', borderRadius: '999px', backgroundColor: '#DCFCE7', color: '#166534', fontWeight: '800', fontSize: '0.72rem' }}>Đang áp dụng</span>
                              {canReallocate && (
                                <button
                                  type="button"
                                  disabled={revertingId === item.id}
                                  onClick={() => handleRevert(item.id)}
                                  style={{ border: '1px solid #FECACA', backgroundColor: '#FFF5F5', color: '#DC2626', borderRadius: '6px', padding: '2px 6px', fontSize: '0.72rem', fontWeight: '700', cursor: 'pointer' }}
                                >
                                  Hoàn tác
                                </button>
                              )}
                            </div>
                          ) : (
                            <span style={{ padding: '2px 7px', borderRadius: '999px', backgroundColor: '#F1F5F9', color: '#64748B', fontWeight: '700', fontSize: '0.72rem' }}>
                              Đã hoàn tác
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </div>

      <OvertimeReallocationModal
        isOpen={Boolean(activeEntry)}
        onClose={() => setActiveEntry(null)}
        entry={activeEntry}
        departmentStaff={ledger?.departmentStaff || []}
        daySlotsByPersonKey={ledger?.daySlotsByPersonKey || {}}
        onSuccess={handleReallocationSuccess}
      />
    </div>
  );

  return createPortal(drawer, document.body);
};

export default OvertimeMonthlyDrawer;
