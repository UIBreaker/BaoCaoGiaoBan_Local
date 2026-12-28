import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FaTimes, FaCut, FaUserCheck, FaExclamationTriangle, FaSpinner, FaClock, FaCheckCircle } from 'react-icons/fa';
import overtimeService from '../../services/overtimeService';
import {
  MAX_MONTHLY_OVERTIME_HOURS,
  formatDateVN,
  roundHours,
  splitTimeRangeTail,
  doTimeRangesOverlap
} from '../../utils/overtimeUtils';

/**
 * Modal for non-destructive C08-HD hour reallocation (sớt giờ) from an existing shift
 * to a same-department colleague with live 5-rule safety verification.
 */
const OvertimeReallocationModal = ({
  isOpen,
  onClose,
  entry,
  departmentStaff = [],
  daySlotsByPersonKey = {},
  onSuccess
}) => {
  const [transferHours, setTransferHours] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [reason, setReason] = useState('Điều tiết giờ vượt trần 20h/tháng');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const maxHours = roundHours(Number(entry?.hours) || 0);
  const overBy = roundHours(Math.max(0, (Number(entry?.monthlyTotalHours) || 0) - MAX_MONTHLY_OVERTIME_HOURS));

  useEffect(() => {
    if (!isOpen || !entry) return;
    const suggested = overBy > 0 ? Math.min(overBy, maxHours) : maxHours;
    setTransferHours(String(roundHours(suggested)));
    setSelectedStaffId('');
    setReason('Điều tiết giờ vượt trần 20h/tháng');
    setError('');
  }, [isOpen, entry, overBy, maxHours]);

  const numericHours = roundHours(Number(transferHours) || 0);
  const splitPreview = useMemo(() => {
    if (!entry?.startTime || !entry?.endTime || !(numericHours > 0) || numericHours > maxHours) return null;
    return splitTimeRangeTail(entry.startTime, entry.endTime, numericHours);
  }, [entry, numericHours, maxHours]);

  const rankedStaff = useMemo(() => {
    if (!entry) return [];
    const shiftDate = String(entry.reportDate || '').slice(0, 10);
    return (departmentStaff || [])
      .filter(s => s.personKey !== entry.personKey)
      .map(s => {
        const slots = daySlotsByPersonKey[`${s.personKey}::${shiftDate}`] || [];
        const conflictingSlot = splitPreview
          ? slots.find(slot => doTimeRangesOverlap(splitPreview.transferredStart, splitPreview.transferredEnd, slot.startTime, slot.endTime))
          : null;
        const notEnoughQuota = numericHours > 0 && s.remainingHours + 1e-6 < numericHours;
        const disabledReason = conflictingSlot
          ? `Trùng giờ ${conflictingSlot.startTime}–${conflictingSlot.endTime}`
          : notEnoughQuota
            ? `Chỉ còn ${s.remainingHours}h`
            : '';
        return {
          ...s,
          eligible: !disabledReason && Boolean(splitPreview),
          disabledReason
        };
      })
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.remainingHours - a.remainingHours || a.fullName.localeCompare(b.fullName, 'vi'));
  }, [departmentStaff, daySlotsByPersonKey, entry, splitPreview, numericHours]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!entry || !splitPreview || !selectedStaffId) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await overtimeService.createReallocation({
        reportId: entry.reportId,
        sourceEntryIndex: entry.sourceEntryIndex,
        sourceSubIndex: entry.sourceSubIndex || 0,
        toStaffId: Number(selectedStaffId),
        transferHours: numericHours,
        reason
      });
      if (onSuccess) await onSuccess(res.message || 'Đã sớt giờ thành công.');
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Không thể sớt giờ.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !entry) return null;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Điều tiết / Sớt giờ làm thêm"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100020,
        backgroundColor: 'rgba(15, 44, 89, 0.62)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
      onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <div style={{
        width: '100%',
        maxWidth: '640px',
        maxHeight: '92vh',
        backgroundColor: '#FFFFFF',
        borderRadius: '16px',
        boxShadow: '0 24px 60px rgba(15, 44, 89, 0.28)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}>
        {/* Header */}
        <div style={{
          padding: '1rem 1.35rem',
          background: 'linear-gradient(135deg, #0F2C59, #1E40AF)',
          color: '#FFFFFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <FaCut />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: '800', color: '#FFFFFF' }}>
                Điều Tiết / Sớt Giờ Làm Thêm (Mẫu C08-HD)
              </h3>
              <div style={{ fontSize: '0.76rem', color: '#BFDBFE', marginTop: '2px' }}>
                Giữ nguyên báo cáo chuyên môn đã khóa 08:30 • Ghi nhận đầy đủ lịch sử
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng"
            style={{ background: 'none', border: 'none', color: '#FFFFFF', fontSize: '1.15rem', cursor: 'pointer' }}
          >
            <FaTimes />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '1.2rem 1.35rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Source Summary */}
          <div style={{
            padding: '0.85rem 1rem',
            borderRadius: '10px',
            backgroundColor: '#F8FAFC',
            border: '1.5px solid #E2E8F0',
            borderLeft: '4px solid #D97706',
            fontSize: '0.84rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
              <strong style={{ color: '#0F2C59', fontSize: '0.94rem' }}>{entry.staffName}</strong>
              <span style={{
                padding: '2px 8px',
                borderRadius: '999px',
                fontSize: '0.74rem',
                fontWeight: '800',
                backgroundColor: overBy > 0 ? '#FEE2E2' : '#EFF6FF',
                color: overBy > 0 ? '#B91C1C' : '#1E40AF'
              }}>
                Lũy kế tháng: {entry.monthlyTotalHours}/{MAX_MONTHLY_OVERTIME_HOURS}h{overBy > 0 ? ` (vượt ${overBy}h)` : ''}
              </span>
            </div>
            <div style={{ color: '#475569', marginTop: '0.35rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <span>🏥 <strong>{entry.departmentName}</strong></span>
              <span>📅 {formatDateVN(entry.reportDate)}</span>
              <span>⏰ <strong>{entry.startTime} – {entry.endTime}</strong> ({maxHours}h còn lại)</span>
            </div>
            {entry.workContent && (
              <div style={{ color: '#64748B', marginTop: '0.25rem', fontSize: '0.8rem' }}>
                Nội dung: {entry.workContent}
              </div>
            )}
          </div>

          {error && (
            <div role="alert" style={{
              padding: '0.7rem 0.9rem',
              borderRadius: '8px',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FCA5A5',
              color: '#991B1B',
              fontSize: '0.83rem',
              fontWeight: '700',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem'
            }}>
              <FaExclamationTriangle style={{ flexShrink: 0 }} /> {error}
            </div>
          )}

          {/* Step 1: Hours to transfer */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '800', color: '#0F2C59', marginBottom: '0.4rem' }}>
              1. Số giờ muốn sớt (tối đa {maxHours} giờ)
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <input
                type="number"
                step="0.25"
                min="0.25"
                max={maxHours}
                value={transferHours}
                onChange={(e) => setTransferHours(e.target.value)}
                required
                style={{
                  width: '120px',
                  height: '40px',
                  borderRadius: '8px',
                  border: '1.5px solid #CBD5E1',
                  padding: '0 0.7rem',
                  fontWeight: '800',
                  fontSize: '0.95rem',
                  fontFamily: "'Roboto Mono', monospace"
                }}
              />
              {overBy > 0 && overBy < maxHours && (
                <button
                  type="button"
                  onClick={() => setTransferHours(String(overBy))}
                  style={{
                    padding: '0.42rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid #F59E0B',
                    backgroundColor: '#FFFBEB',
                    color: '#92400E',
                    fontSize: '0.78rem',
                    fontWeight: '800',
                    cursor: 'pointer'
                  }}
                >
                  Đúng phần vượt ({overBy}h)
                </button>
              )}
              <button
                type="button"
                onClick={() => setTransferHours(String(maxHours))}
                style={{
                  padding: '0.42rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  color: '#334155',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                Toàn bộ ca ({maxHours}h)
              </button>
            </div>

            {splitPreview && (
              <div style={{
                marginTop: '0.6rem',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '0.6rem',
                fontSize: '0.78rem'
              }}>
                <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', backgroundColor: '#F1F5F9', border: '1px solid #CBD5E1' }}>
                  <div style={{ color: '#64748B', fontWeight: '700' }}>Người gốc giữ lại:</div>
                  <div style={{ fontWeight: '800', color: '#0F2C59', marginTop: '2px', fontFamily: "'Roboto Mono', monospace" }}>
                    {splitPreview.remainingHours > 0
                      ? `${splitPreview.remainingStart} – ${splitPreview.remainingEnd} (${splitPreview.remainingHours}h)`
                      : 'Chuyển toàn bộ (0h)'}
                  </div>
                </div>
                <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}>
                  <div style={{ color: '#047857', fontWeight: '700' }}>Người nhận được cộng:</div>
                  <div style={{ fontWeight: '800', color: '#065F46', marginTop: '2px', fontFamily: "'Roboto Mono', monospace" }}>
                    {splitPreview.transferredStart} – {splitPreview.transferredEnd} ({splitPreview.transferredHours}h)
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Select same-department colleague */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '800', color: '#0F2C59', marginBottom: '0.4rem' }}>
              2. Chọn đồng nghiệp nhận giờ (chỉ hiển thị nhân sự thuộc {entry.departmentName})
            </label>
            {rankedStaff.length === 0 ? (
              <div style={{ padding: '0.8rem', borderRadius: '8px', backgroundColor: '#F8FAFC', color: '#64748B', fontSize: '0.83rem' }}>
                Không tìm thấy nhân sự khác trong danh sách Quản lý nhân sự của khoa này.
              </div>
            ) : (
              <div style={{
                maxHeight: '220px',
                overflowY: 'auto',
                border: '1px solid #E2E8F0',
                borderRadius: '10px',
                padding: '0.4rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem'
              }}>
                {rankedStaff.map(person => {
                  const isSelected = String(selectedStaffId) === String(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      disabled={!person.eligible}
                      onClick={() => setSelectedStaffId(String(person.id))}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.6rem',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: isSelected ? '2px solid #2563EB' : '1px solid #E2E8F0',
                        backgroundColor: !person.eligible ? '#F8FAFC' : (isSelected ? '#EFF6FF' : '#FFFFFF'),
                        opacity: person.eligible ? 1 : 0.62,
                        cursor: person.eligible ? 'pointer' : 'not-allowed',
                        textAlign: 'left',
                        width: '100%'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: '800', fontSize: '0.85rem', color: isSelected ? '#1D4ED8' : '#0F2C59', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          {isSelected && <FaCheckCircle style={{ color: '#2563EB' }} />}
                          <span>{person.fullName}</span>
                          {person.position && (
                            <span style={{ fontSize: '0.7rem', fontWeight: '600', color: '#64748B' }}>• {person.position}</span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.73rem', color: '#64748B', marginTop: '2px' }}>
                          Đã trực tháng này: <strong>{person.monthlyHours}/{MAX_MONTHLY_OVERTIME_HOURS}h</strong>
                          {person.certificate ? ` • CCHN: ${person.certificate}` : ''}
                        </div>
                      </div>
                      <div style={{ flexShrink: 0, textAlign: 'right' }}>
                        {person.eligible ? (
                          <span style={{
                            fontSize: '0.74rem',
                            fontWeight: '800',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: '#DCFCE7',
                            color: '#166534',
                            border: '1px solid #BBF7D0'
                          }}>
                            Còn {person.remainingHours}h
                          </span>
                        ) : (
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: '#FEE2E2',
                            color: '#991B1B'
                          }}>
                            {person.disabledReason || 'Không đủ điều kiện'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 3: Reason */}
          <div>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '800', color: '#0F2C59', marginBottom: '0.35rem' }}>
              3. Lý do điều tiết (lưu vào lịch sử kiểm toán)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={255}
              placeholder="VD: Điều tiết giờ vượt trần 20h/tháng..."
              style={{
                width: '100%',
                height: '40px',
                borderRadius: '8px',
                border: '1.5px solid #CBD5E1',
                padding: '0 0.75rem',
                fontSize: '0.86rem',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', borderTop: '1px solid #E2E8F0', paddingTop: '0.9rem' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              style={{
                padding: '0.55rem 1.1rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#334155',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || !splitPreview || !selectedStaffId}
              style={{
                padding: '0.55rem 1.25rem',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: (submitting || !splitPreview || !selectedStaffId) ? '#94A3B8' : '#2563EB',
                color: '#FFFFFF',
                fontWeight: '800',
                cursor: (submitting || !splitPreview || !selectedStaffId) ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem'
              }}
            >
              {submitting ? <><FaSpinner className="spinner" /> Đang sớt giờ...</> : <><FaUserCheck /> Xác Nhận Sớt Giờ</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};

export default OvertimeReallocationModal;
