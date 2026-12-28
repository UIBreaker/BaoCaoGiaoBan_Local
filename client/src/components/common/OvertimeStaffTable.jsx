import React, { useMemo, useState, useRef, useEffect } from 'react';
import { FaClock, FaPlus, FaTrash, FaExclamationTriangle, FaMoon, FaCalendarAlt, FaBuilding, FaCut } from 'react-icons/fa';
import StaffSelectCombobox from './StaffSelectCombobox';
import {
  MAX_MONTHLY_OVERTIME_HOURS,
  calculateOvertimeHours,
  isOvernightRange,
  formatDateVN,
  formatHoursText,
  getStaffDepartments,
  evaluateOvertimeRows,
  roundHours,
  parseFlexibleTime24,
  splitTimeRangeTail,
  doTimeRangesOverlap,
  resolvePersonKey
} from '../../utils/overtimeUtils';

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_STEP = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

/**
 * Pure 24-hour HH:mm input (00:00 - 23:59) with optional click picker.
 * Avoids Vietnamese Chrome/Edge native <input type="time"> forcing 12-hour SA/CH mode.
 */
const Time24Input = ({ value = '', onChange, placeholder = '13:00', ariaLabel, hasError = false }) => {
  const [draft, setDraft] = useState(value || '');
  const [open, setOpen] = useState(false);
  const [invalidDraft, setInvalidDraft] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    setDraft(value || '');
    setInvalidDraft(false);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const [selectedHour, selectedMinute] = (value && /^\d{2}:\d{2}$/.test(value))
    ? value.split(':')
    : ['', '00'];

  const handleTyping = (e) => {
    const raw = e.target.value;
    setDraft(raw);
    if (!raw.trim()) {
      setInvalidDraft(false);
      onChange('');
      return;
    }
    const parsed = parseFlexibleTime24(raw, { allowHourOnly: false });
    if (parsed) {
      setInvalidDraft(false);
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    if (!draft.trim()) {
      setInvalidDraft(false);
      onChange('');
      return;
    }
    const parsed = parseFlexibleTime24(draft, { allowHourOnly: true });
    if (parsed) {
      setDraft(parsed);
      setInvalidDraft(false);
      onChange(parsed);
    } else {
      setInvalidDraft(true);
    }
  };

  const pickHour = (hh) => {
    const next = `${hh}:${selectedMinute || '00'}`;
    setDraft(next);
    setInvalidDraft(false);
    onChange(next);
  };

  const pickMinute = (mm) => {
    const next = `${selectedHour || '00'}:${mm}`;
    setDraft(next);
    setInvalidDraft(false);
    onChange(next);
    setOpen(false);
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          inputMode="numeric"
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={draft}
          onChange={handleTyping}
          onBlur={handleBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleBlur();
              setOpen(false);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          style={{
            width: '100%',
            minWidth: 0,
            height: '38px',
            borderRadius: '7px',
            border: (hasError || invalidDraft) ? '1.5px solid #EF4444' : '1px solid #CBD5E1',
            backgroundColor: '#FFFFFF',
            padding: '0.25rem 2rem 0.25rem 0.55rem',
            fontSize: '0.88rem',
            fontWeight: '700',
            color: '#0F2C59',
            fontFamily: "'Roboto Mono', monospace",
            boxSizing: 'border-box'
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen(prev => !prev)}
          aria-label={`Chọn ${ariaLabel}`}
          title="Chọn giờ 24h (00:00 - 23:59)"
          style={{
            position: 'absolute',
            right: '4px',
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: open ? '#EFF6FF' : 'transparent',
            color: open ? '#2563EB' : '#64748B',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: 0,
            minHeight: 0
          }}
        >
          <FaClock size={13} />
        </button>
      </div>

      {invalidDraft && (
        <div style={{ fontSize: '0.68rem', color: '#DC2626', fontWeight: '700', marginTop: '2px' }}>
          Nhập 24h (VD: 13:00)
        </div>
      )}

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 9999,
            backgroundColor: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: '10px',
            boxShadow: '0 12px 28px rgba(15, 44, 89, 0.16)',
            padding: '0.5rem',
            width: '180px',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.45rem'
          }}
        >
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748B', textAlign: 'center', marginBottom: '4px' }}>
              Giờ (00–23)
            </div>
            <div style={{ maxHeight: '175px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {HOURS_24.map(hh => {
                const active = selectedHour === hh;
                return (
                  <button
                    key={hh}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); pickHour(hh); }}
                    style={{
                      padding: '4px 0',
                      minHeight: 0,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: active ? '#2563EB' : '#F8FAFC',
                      color: active ? '#FFFFFF' : '#0F2C59',
                      fontWeight: active ? '800' : '600',
                      fontSize: '0.82rem',
                      fontFamily: "'Roboto Mono', monospace",
                      cursor: 'pointer'
                    }}
                  >
                    {hh}h
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748B', textAlign: 'center', marginBottom: '4px' }}>
              Phút
            </div>
            <div style={{ maxHeight: '175px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {MINUTES_STEP.map(mm => {
                const active = selectedMinute === mm && Boolean(selectedHour);
                return (
                  <button
                    key={mm}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); pickMinute(mm); }}
                    style={{
                      padding: '4px 0',
                      minHeight: 0,
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: active ? '#2563EB' : '#F8FAFC',
                      color: active ? '#FFFFFF' : '#0F2C59',
                      fontWeight: active ? '800' : '600',
                      fontSize: '0.82rem',
                      fontFamily: "'Roboto Mono', monospace",
                      cursor: 'pointer'
                    }}
                  >
                    :{mm}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const thReadOnlyStyle = {
  border: '1px solid #CBD5E1',
  padding: '0.5rem 0.6rem',
  backgroundColor: '#F1F5F9',
  color: '#0F2C59',
  fontWeight: '800',
  fontSize: '0.79rem',
  textAlign: 'center',
  verticalAlign: 'middle'
};

const tdReadOnlyStyle = {
  border: '1px solid #E2E8F0',
  padding: '0.5rem 0.6rem',
  verticalAlign: 'middle',
  fontSize: '0.84rem'
};

const fieldLabelStyle = {
  display: 'block',
  fontSize: '0.76rem',
  fontWeight: '800',
  color: '#334155',
  marginBottom: '0.35rem',
  letterSpacing: '0.1px'
};

/**
 * Overtime / Reinforced Staff Editor & Viewer (7 official fields):
 * Họ và tên | Đơn vị (Khoa) | Ngày tháng | Nội dung công việc | Thời gian làm thêm (Từ giờ | Đến giờ | Tổng số giờ)
 * - Edit mode: Structured 2-row responsive cards (zero overflow at any container width)
 * - Read-only mode: Clean 7-column merged-header table inside horizontal scroll wrapper
 */
const OvertimeStaffTable = ({
  rows = [],
  onChange,
  reportDate = '',
  allStaff = [],
  currentDepartmentCode = '',
  currentDepartmentName = '',
  usageByPersonKey = {},
  daySlotsByPersonKey = {},
  readOnly = false,
  compact = false
}) => {
  const sortedStaff = useMemo(() => {
    if (!Array.isArray(allStaff)) return [];
    if (!currentDepartmentCode) return allStaff;
    return [...allStaff].sort((a, b) => {
      const aOwn = a.department === currentDepartmentCode ? 0 : 1;
      const bOwn = b.department === currentDepartmentCode ? 0 : 1;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'vi');
    });
  }, [allStaff, currentDepartmentCode]);

  const evaluation = useMemo(
    () => evaluateOvertimeRows(rows, usageByPersonKey, allStaff, { limit: MAX_MONTHLY_OVERTIME_HOURS, reportDate, daySlotsByPersonKey }),
    [rows, usageByPersonKey, allStaff, reportDate, daySlotsByPersonKey]
  );

  const reportTotalHours = useMemo(() => {
    const sum = evaluation.rowStates.reduce((acc, s) => acc + (s.hours || 0), 0);
    return roundHours(sum);
  }, [evaluation.rowStates]);

  const monthLabel = useMemo(() => {
    const m = /^(\d{4})-(\d{2})/.exec(String(reportDate || ''));
    return m ? `${m[2]}/${m[1]}` : '';
  }, [reportDate]);

  const handleAddRow = () => {
    if (readOnly || !onChange) return;
    onChange([
      ...(rows || []),
      {
        id: `ot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        staffId: null,
        staffName: '',
        certificate: '',
        departmentCode: '',
        departmentName: '',
        date: reportDate,
        workContent: '',
        startTime: '',
        endTime: '',
        hours: null,
        time: '',
        legacyTimeText: ''
      }
    ]);
  };

  const updateRow = (index, patch) => {
    if (readOnly || !onChange) return;
    const next = (rows || []).map((row, i) => {
      if (i !== index) return row;
      const merged = { ...row, ...patch, date: reportDate };
      const hours = (merged.startTime && merged.endTime)
        ? calculateOvertimeHours(merged.startTime, merged.endTime)
        : null;
      const time = (merged.startTime && merged.endTime)
        ? `${merged.startTime} - ${merged.endTime}`
        : (merged.legacyTimeText || '');
      return { ...merged, hours, time };
    });
    onChange(next);
  };

  const handleSelectStaff = (index, staffObj, typedName) => {
    if (!typedName) {
      updateRow(index, {
        staffId: null,
        staffName: '',
        certificate: '',
        departmentCode: '',
        departmentName: ''
      });
      return;
    }

    if (staffObj) {
      updateRow(index, {
        staffId: staffObj.id,
        staffName: staffObj.full_name,
        certificate: staffObj.certificate || '',
        departmentCode: staffObj.department || currentDepartmentCode,
        departmentName: staffObj.department_name || staffObj.department || currentDepartmentName
      });
      return;
    }

    const depts = getStaffDepartments({ staffName: typedName }, allStaff);
    const chosen = depts.find(d => d.departmentCode === currentDepartmentCode) || depts[0] || null;
    updateRow(index, {
      staffId: chosen?.staffId ?? null,
      staffName: typedName,
      certificate: chosen?.certificate || '',
      departmentCode: chosen?.departmentCode || currentDepartmentCode,
      departmentName: chosen?.departmentName || currentDepartmentName || currentDepartmentCode
    });
  };

  const handleRemoveRow = (index) => {
    if (readOnly || !onChange) return;
    onChange((rows || []).filter((_, i) => i !== index));
  };

  // 1-click split: trim the over-quota portion off the tail and insert a ready-to-assign row for a same-department colleague.
  const handleSplitExcess = (index) => {
    if (readOnly || !onChange) return;
    const row = rows[index];
    const state = evaluation.rowStates[index];
    if (!row || !state?.monthly?.exceeded || !row.startTime || !row.endTime || !(state.hours > 0)) return;

    const transferHours = roundHours(Math.min(state.monthly.overBy, state.hours));
    const split = splitTimeRangeTail(row.startTime, row.endTime, transferHours);
    if (!split) return;

    const next = [...rows];
    if (split.remainingHours > 0) {
      next[index] = {
        ...row,
        startTime: split.remainingStart,
        endTime: split.remainingEnd,
        hours: split.remainingHours,
        time: `${split.remainingStart} - ${split.remainingEnd}`,
        legacyTimeText: ''
      };
      next.splice(index + 1, 0, {
        id: `ot_split_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        staffId: null,
        staffName: '',
        certificate: '',
        departmentCode: row.departmentCode || currentDepartmentCode,
        departmentName: row.departmentName || currentDepartmentName,
        date: reportDate,
        workContent: row.workContent || '',
        startTime: split.transferredStart,
        endTime: split.transferredEnd,
        hours: split.transferredHours,
        time: `${split.transferredStart} - ${split.transferredEnd}`,
        legacyTimeText: '',
        splitFromName: row.staffName
      });
    } else {
      // Entire shift is over the 20h limit: keep times/work content and clear staff so user picks a colleague.
      next[index] = {
        ...row,
        staffId: null,
        staffName: '',
        certificate: '',
        departmentCode: row.departmentCode || currentDepartmentCode,
        departmentName: row.departmentName || currentDepartmentName,
        splitFromName: row.staffName
      };
    }
    onChange(next);
  };

  // Computes top eligible same-department colleagues for quick 1-click assignment on a split row.
  const getQuickCandidates = (row, rowIndex) => {
    const deptCode = row.departmentCode || currentDepartmentCode;
    if (!deptCode || !row.startTime || !row.endTime || !(row.hours > 0)) return [];
    const seen = new Set();
    const candidates = [];

    for (const s of allStaff || []) {
      if (String(s.department || '').toLowerCase() !== String(deptCode).toLowerCase()) continue;
      const pKey = resolvePersonKey({ staffId: s.id, staffName: s.full_name, certificate: s.certificate }, allStaff);
      if (!pKey || seen.has(pKey)) continue;
      seen.add(pKey);

      const used = evaluation.personTotals?.[pKey]?.totalHours ?? (usageByPersonKey[pKey]?.hours || 0);
      const remaining = roundHours(MAX_MONTHLY_OVERTIME_HOURS - used);
      if (remaining + 1e-6 < row.hours) continue;

      const existingSlots = [
        ...(daySlotsByPersonKey[pKey] || []),
        ...rows
          .filter((r, i) => i !== rowIndex && r.startTime && r.endTime && resolvePersonKey(r, allStaff) === pKey)
          .map(r => ({ startTime: r.startTime, endTime: r.endTime }))
      ];
      const hasOverlap = existingSlots.some(slot => doTimeRangesOverlap(row.startTime, row.endTime, slot.startTime, slot.endTime));
      if (hasOverlap) continue;

      candidates.push({ staff: s, remainingHours: remaining });
    }

    return candidates
      .sort((a, b) => b.remainingHours - a.remainingHours || String(a.staff.full_name).localeCompare(String(b.staff.full_name), 'vi'))
      .slice(0, 6);
  };

  const displayDate = formatDateVN(reportDate);

  return (
    <div style={{
      backgroundColor: readOnly ? '#FFFFFF' : '#F8FAFC',
      borderRadius: compact ? '12px' : '14px',
      border: evaluation.violations.length > 0 ? '1.5px solid #FCA5A5' : '1.5px solid #E2E8F0',
      borderLeft: `5px solid ${evaluation.violations.length > 0 ? '#DC2626' : '#D97706'}`,
      padding: compact ? '1rem' : '1.25rem',
      boxSizing: 'border-box',
      width: '100%'
    }}>
      {/* Section Header */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '0.85rem',
        flexWrap: 'wrap',
        gap: '0.6rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', minWidth: 0 }}>
          <label style={{
            margin: 0,
            fontWeight: '800',
            color: '#0F2C59',
            display: 'flex',
            alignItems: 'center',
            gap: '0.45rem',
            fontSize: compact ? '0.88rem' : '0.94rem'
          }}>
            <FaClock style={{ color: '#D97706', flexShrink: 0 }} />
            <span>Nhân Sự Trực Thêm Giờ / Tăng Cường ({rows.length})</span>
          </label>
          <span style={{
            fontSize: '0.73rem',
            fontWeight: '700',
            padding: '2px 9px',
            borderRadius: '999px',
            backgroundColor: '#EFF6FF',
            color: '#1E40AF',
            border: '1px solid #BFDBFE',
            whiteSpace: 'nowrap'
          }}>
            Tối đa {MAX_MONTHLY_OVERTIME_HOURS}h/người/tháng{monthLabel ? ` (${monthLabel})` : ''}
          </span>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleAddRow}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.82rem',
              padding: '0.38rem 0.9rem',
              border: '1px solid #FDE68A',
              borderRadius: '8px',
              backgroundColor: '#FFFBEB',
              color: '#92400E',
              fontWeight: '800',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <FaPlus /> Thêm tăng cường
          </button>
        )}
      </div>

      {/* Exceeded 20h Quota Alert (Mode B: warning on morning submit, blocked at C08-HD export) */}
      {evaluation.violations.length > 0 && (
        <div
          role="alert"
          style={{
            marginBottom: '0.9rem',
            padding: '0.75rem 1rem',
            borderRadius: '10px',
            backgroundColor: '#FEF2F2',
            border: '1.5px solid #FCA5A5',
            color: '#991B1B',
            fontSize: '0.83rem'
          }}
        >
          <div style={{ fontWeight: '800', display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem' }}>
            <FaExclamationTriangle style={{ flexShrink: 0 }} />
            <span>Cảnh báo vượt hạn mức {MAX_MONTHLY_OVERTIME_HOURS} giờ/tháng (tính gộp toàn viện kể cả 2 chuyên khoa):</span>
          </div>
          <ul style={{ margin: '0 0 0.45rem 0', paddingLeft: '1.25rem', lineHeight: '1.5' }}>
            {evaluation.violations.map((msg, i) => (
              <li key={i} style={{ fontWeight: '600' }}>{msg}</li>
            ))}
          </ul>
          <div style={{ fontSize: '0.78rem', color: '#7F1D1D', fontWeight: '600' }}>
            💡 Bấm nút <strong>"Tách giờ dư"</strong> ngay trên thẻ bên dưới để chuyển nhanh sang đồng nghiệp cùng khoa, hoặc vẫn có thể nộp báo cáo giao ban sáng rồi điều tiết sau tại mục <strong>Điều tiết thêm giờ tháng</strong> (chỉ chặn khi xuất Giấy báo Mẫu C08-HD).
          </div>
        </div>
      )}

      {/* Empty State */}
      {rows.length === 0 ? (
        <p style={{ color: '#94A3B8', fontSize: '0.85rem', fontStyle: 'italic', margin: 0 }}>
          {readOnly
            ? 'Không có nhân sự trực thêm giờ / tăng cường.'
            : 'Chưa có nhân sự trực thêm giờ (Bấm "+ Thêm tăng cường" nếu ca trực có nhân sự hỗ trợ ngoài giờ).'}
        </p>
      ) : readOnly ? (
        /* READ-ONLY MODE: Clean 7-column merged-header table matching official print template */
        <div style={{ width: '100%', overflowX: 'auto', borderRadius: '10px', border: '1px solid #CBD5E1' }}>
          <table style={{ width: '100%', minWidth: '680px', borderCollapse: 'collapse', backgroundColor: '#FFFFFF' }}>
            <thead>
              <tr>
                <th rowSpan={2} style={{ ...thReadOnlyStyle, width: '21%' }}>Họ và tên</th>
                <th rowSpan={2} style={{ ...thReadOnlyStyle, width: '17%' }}>Đơn vị<br />(Khoa)</th>
                <th rowSpan={2} style={{ ...thReadOnlyStyle, width: '11%' }}>Ngày tháng</th>
                <th rowSpan={2} style={{ ...thReadOnlyStyle, width: '23%' }}>Nội dung công việc</th>
                <th colSpan={3} style={{ ...thReadOnlyStyle, backgroundColor: '#FEF3C7', color: '#92400E' }}>
                  Thời gian làm thêm
                </th>
              </tr>
              <tr>
                <th style={{ ...thReadOnlyStyle, width: '8%', backgroundColor: '#FFFBEB', color: '#92400E' }}>Từ giờ</th>
                <th style={{ ...thReadOnlyStyle, width: '8%', backgroundColor: '#FFFBEB', color: '#92400E' }}>Đến giờ</th>
                <th style={{ ...thReadOnlyStyle, width: '12%', backgroundColor: '#FFFBEB', color: '#92400E' }}>Tổng số giờ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const state = evaluation.rowStates[idx] || {};
                const exceeded = Boolean(state.monthly?.exceeded);
                return (
                  <tr key={row.id || idx} style={{ backgroundColor: exceeded ? '#FEF2F2' : (idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA') }}>
                    <td style={tdReadOnlyStyle}>
                      <div style={{ fontWeight: '700', color: '#0F2C59' }}>{row.staffName || '—'}</div>
                      {row.certificate && <div style={{ fontSize: '0.72rem', color: '#64748B' }}>CCHN: {row.certificate}</div>}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, fontWeight: '600', color: '#1E40AF' }}>
                      {row.departmentName || currentDepartmentName || '—'}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, textAlign: 'center', fontWeight: '700', color: '#334155', whiteSpace: 'nowrap' }}>
                      {displayDate}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, color: '#334155' }}>
                      {row.workContent || '—'}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, textAlign: 'center', fontWeight: '700', fontFamily: "'Roboto Mono', monospace" }}>
                      {row.startTime || '—'}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, textAlign: 'center', fontWeight: '700', fontFamily: "'Roboto Mono', monospace" }}>
                      {row.endTime || '—'}
                    </td>
                    <td style={{ ...tdReadOnlyStyle, textAlign: 'center', fontWeight: '800', color: exceeded ? '#DC2626' : '#0F2C59' }}>
                      {state.isLegacyText ? row.legacyTimeText : formatHoursText(state.hours)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <td colSpan={6} style={{ ...tdReadOnlyStyle, textAlign: 'right', fontWeight: '800', color: '#0F2C59' }}>
                  Tổng số giờ làm thêm ngày {displayDate}:
                </td>
                <td style={{ ...tdReadOnlyStyle, textAlign: 'center', fontWeight: '900', color: '#1E40AF', fontFamily: "'Roboto Mono', monospace" }}>
                  {formatHoursText(reportTotalHours)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        /* EDITABLE MODE: Spacious 2-row cards matching the hospital form design (zero overflow) */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {rows.map((row, idx) => {
            const state = evaluation.rowStates[idx] || {};
            const staffDepts = getStaffDepartments(row, allStaff);
            const hasMultipleDepts = staffDepts.length > 1;
            const exceeded = Boolean(state.monthly?.exceeded);
            const nearLimit = !exceeded && state.monthly && state.monthly.totalHours >= 16;
            const overnight = isOvernightRange(row.startTime, row.endTime);

            return (
              <div
                key={row.id || idx}
                style={{
                  backgroundColor: exceeded ? '#FFF5F5' : '#FFFFFF',
                  borderRadius: '12px',
                  border: exceeded ? '1.5px solid #FCA5A5' : '1.5px solid #E2E8F0',
                  boxShadow: '0 2px 8px rgba(15, 44, 89, 0.04)',
                  padding: '0.9rem 1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.8rem',
                  boxSizing: 'border-box',
                  width: '100%'
                }}
              >
                {/* Card Top Strip: Badge + Date + Monthly Quota + Delete */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  paddingBottom: '0.6rem',
                  borderBottom: '1px solid #F1F5F9'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      height: '26px',
                      padding: '0 0.55rem',
                      borderRadius: '7px',
                      backgroundColor: exceeded ? '#FEE2E2' : '#FFFBEB',
                      border: `1px solid ${exceeded ? '#FCA5A5' : '#FDE68A'}`,
                      color: exceeded ? '#B91C1C' : '#92400E',
                      fontSize: '0.75rem',
                      fontWeight: '900'
                    }}>
                      TC {idx + 1}
                    </span>

                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontSize: '0.76rem',
                      fontWeight: '700',
                      color: '#334155',
                      backgroundColor: '#F1F5F9',
                      padding: '3px 9px',
                      borderRadius: '7px'
                    }}>
                      <FaCalendarAlt style={{ color: '#2563EB', fontSize: '0.72rem' }} />
                      Ngày tháng: {displayDate}
                    </span>

                    {overnight && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem',
                        fontSize: '0.72rem',
                        fontWeight: '700',
                        color: '#4338CA',
                        backgroundColor: '#EEF2FF',
                        border: '1px solid #C7D2FE',
                        padding: '2px 8px',
                        borderRadius: '999px'
                      }}>
                        <FaMoon size={10} /> Ca qua đêm
                      </span>
                    )}

                    {state.monthly && (
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: '800',
                        padding: '2px 9px',
                        borderRadius: '999px',
                        backgroundColor: exceeded ? '#FEE2E2' : (nearLimit ? '#FEF3C7' : '#DCFCE7'),
                        color: exceeded ? '#B91C1C' : (nearLimit ? '#92400E' : '#166534'),
                        border: `1px solid ${exceeded ? '#FCA5A5' : (nearLimit ? '#FDE68A' : '#BBF7D0')}`,
                        whiteSpace: 'nowrap'
                      }}>
                        {exceeded
                          ? `Vượt hạn mức: ${state.monthly.totalHours}/${MAX_MONTHLY_OVERTIME_HOURS}h`
                          : `Lũy kế tháng: ${state.monthly.totalHours}/${MAX_MONTHLY_OVERTIME_HOURS}h`}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    {exceeded && row.startTime && row.endTime && state.hours > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSplitExcess(idx)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.32rem 0.72rem',
                          borderRadius: '7px',
                          border: '1px solid #F59E0B',
                          backgroundColor: '#FEF3C7',
                          color: '#92400E',
                          fontSize: '0.76rem',
                          fontWeight: '800',
                          cursor: 'pointer'
                        }}
                        title="Tự động cắt phần giờ vượt 20h sang dòng mới cho đồng nghiệp cùng khoa"
                      >
                        <FaCut size={11} /> Tách {roundHours(Math.min(state.monthly.overBy, state.hours))}h dư
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(idx)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.3rem 0.65rem',
                        borderRadius: '7px',
                        border: '1px solid #FECACA',
                        backgroundColor: '#FFF5F5',
                        color: '#DC2626',
                        fontSize: '0.76rem',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                      title="Xóa dòng thêm giờ này"
                    >
                      <FaTrash size={11} /> Xóa
                    </button>
                  </div>
                </div>

                {/* Quick colleague suggestion strip after 1-click split */}
                {!row.staffName && row.splitFromName && (() => {
                  const quickCandidates = getQuickCandidates(row, idx);
                  return (
                    <div style={{
                      padding: '0.55rem 0.75rem',
                      borderRadius: '8px',
                      backgroundColor: '#EFF6FF',
                      border: '1px solid #BFDBFE',
                      fontSize: '0.77rem'
                    }}>
                      <div style={{ fontWeight: '800', color: '#1E40AF', marginBottom: quickCandidates.length > 0 ? '0.4rem' : 0 }}>
                        ✂️ Phần giờ tách từ {row.splitFromName} ({row.startTime}–{row.endTime}, {formatHoursText(row.hours)}) — Chọn nhanh đồng nghiệp cùng khoa còn đủ hạn mức:
                      </div>
                      {quickCandidates.length > 0 ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                          {quickCandidates.map(({ staff, remainingHours }) => (
                            <button
                              key={staff.id}
                              type="button"
                              onClick={() => handleSelectStaff(idx, staff, staff.full_name)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.28rem 0.65rem',
                                borderRadius: '999px',
                                border: '1px solid #93C5FD',
                                backgroundColor: '#FFFFFF',
                                color: '#0F2C59',
                                fontSize: '0.75rem',
                                fontWeight: '700',
                                cursor: 'pointer'
                              }}
                            >
                              <span>{staff.full_name}</span>
                              <span style={{ color: '#16A34A', fontWeight: '800' }}>còn {remainingHours}h</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div style={{ color: '#991B1B', fontWeight: '600', marginTop: '0.25rem' }}>
                          Chưa tìm thấy nhân sự cùng khoa còn đủ {row.hours}h (hoặc không trùng khung giờ). Bạn có thể chọn thủ công ở ô Họ và tên bên dưới.
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Row 1: Họ và tên + Đơn vị (Khoa) */}
                <div
                  className="overtime-entry-row1"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)',
                    gap: '0.85rem',
                    alignItems: 'start'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <label style={fieldLabelStyle}>
                      Họ và tên <span style={{ color: '#DC2626' }}>*</span>
                    </label>
                    <StaffSelectCombobox
                      placeholder="Gõ số (1, 2...), họ tên hoặc tên khoa..."
                      value={row.staffName || ''}
                      selectedStaffId={row.staffId}
                      onChange={(val) => {
                        if (!val) handleSelectStaff(idx, null, '');
                      }}
                      onSelectStaff={(staffObj, name) => handleSelectStaff(idx, staffObj, name)}
                      allStaff={sortedStaff}
                      type="all"
                      showDepartment
                      listTitle="Nhân sự toàn viện"
                    />
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <label style={fieldLabelStyle}>
                      Đơn vị (Khoa)
                      {hasMultipleDepts && (
                        <span style={{ marginLeft: '0.4rem', fontSize: '0.7rem', color: '#B45309', fontWeight: '700' }}>
                          ({staffDepts.length} chuyên khoa · gộp 20h)
                        </span>
                      )}
                    </label>
                    {hasMultipleDepts ? (
                      <select
                        className="form-control"
                        value={row.departmentCode || staffDepts[0].departmentCode}
                        onChange={(e) => {
                          const picked = staffDepts.find(d => d.departmentCode === e.target.value);
                          if (picked) {
                            updateRow(idx, {
                              staffId: picked.staffId,
                              departmentCode: picked.departmentCode,
                              departmentName: picked.departmentName,
                              certificate: picked.certificate || row.certificate
                            });
                          }
                        }}
                        style={{
                          width: '100%',
                          height: '44px',
                          fontSize: '0.88rem',
                          padding: '0 0.75rem',
                          borderRadius: '8px',
                          border: '1.5px solid #F59E0B',
                          backgroundColor: '#FFFBEB',
                          color: '#0F2C59',
                          fontWeight: '700'
                        }}
                      >
                        {staffDepts.map(d => (
                          <option key={d.departmentCode} value={d.departmentCode}>
                            {d.departmentName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div style={{
                        height: '44px',
                        padding: '0 0.8rem',
                        borderRadius: '8px',
                        border: '1.5px solid #E2E8F0',
                        backgroundColor: '#F1F5F9',
                        color: row.departmentName ? '#0F2C59' : '#94A3B8',
                        fontWeight: row.departmentName ? '700' : '500',
                        fontSize: '0.88rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        overflow: 'hidden',
                        boxSizing: 'border-box'
                      }}>
                        <FaBuilding style={{ color: '#64748B', fontSize: '0.82rem', flexShrink: 0 }} />
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {row.departmentName || 'Tự điền theo nhân sự'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 2: Nội dung công việc + Thời gian làm thêm (Từ giờ / Đến giờ / Tổng số giờ) */}
                <div
                  className="overtime-entry-row2"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1.15fr) minmax(0, 1.35fr)',
                    gap: '0.85rem',
                    alignItems: 'stretch'
                  }}
                >
                  <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <label style={fieldLabelStyle}>Nội dung công việc</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="VD: Trực cấp cứu, hỗ trợ phẫu thuật, khám tăng cường..."
                      value={row.workContent || ''}
                      onChange={(e) => updateRow(idx, { workContent: e.target.value })}
                      style={{
                        width: '100%',
                        height: '42px',
                        fontSize: '0.88rem',
                        borderRadius: '8px',
                        padding: '0.45rem 0.75rem',
                        border: '1.5px solid #CBD5E1',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  {/* Grouped Thời gian làm thêm panel */}
                  <div style={{
                    minWidth: 0,
                    backgroundColor: '#FFFBEB',
                    border: '1px solid #FDE68A',
                    borderRadius: '10px',
                    padding: '0.5rem 0.7rem',
                    boxSizing: 'border-box'
                  }}>
                    <div style={{
                      fontSize: '0.72rem',
                      fontWeight: '800',
                      color: '#92400E',
                      textTransform: 'uppercase',
                      letterSpacing: '0.35px',
                      marginBottom: '0.4rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center'
                    }}>
                      <span>Thời gian làm thêm</span>
                      {state.isLegacyText && (
                        <span style={{ textTransform: 'none', color: '#B45309' }}>
                          Dữ liệu cũ: {row.legacyTimeText}
                        </span>
                      )}
                    </div>

                    <div
                      className="overtime-time-fields"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(88px, 0.85fr)',
                        gap: '0.55rem',
                        alignItems: 'end'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '700', color: '#78350F', marginBottom: '0.2rem' }}>
                          Từ giờ (24h)
                        </label>
                        <Time24Input
                          ariaLabel={`Từ giờ dòng ${idx + 1}`}
                          placeholder="13:00"
                          value={row.startTime || ''}
                          hasError={Boolean(!row.startTime && state.hasAnyInput && !state.isLegacyText)}
                          onChange={(val) => updateRow(idx, { startTime: val, legacyTimeText: '' })}
                        />
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '700', color: '#78350F', marginBottom: '0.2rem' }}>
                          Đến giờ (24h)
                        </label>
                        <Time24Input
                          ariaLabel={`Đến giờ dòng ${idx + 1}`}
                          placeholder="17:00"
                          value={row.endTime || ''}
                          hasError={Boolean(!row.endTime && state.hasAnyInput && !state.isLegacyText)}
                          onChange={(val) => updateRow(idx, { endTime: val, legacyTimeText: '' })}
                        />
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: '700', color: '#78350F', marginBottom: '0.2rem', textAlign: 'center' }}>
                          Tổng số giờ
                        </label>
                        <div style={{
                          height: '38px',
                          borderRadius: '7px',
                          border: `1.5px solid ${exceeded ? '#FCA5A5' : '#BFDBFE'}`,
                          backgroundColor: exceeded ? '#FEE2E2' : '#EFF6FF',
                          color: exceeded ? '#B91C1C' : '#0F2C59',
                          fontWeight: '900',
                          fontSize: '0.88rem',
                          fontFamily: "'Roboto Mono', monospace",
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          whiteSpace: 'nowrap',
                          padding: '0 0.4rem',
                          boxSizing: 'border-box'
                        }}>
                          {state.isLegacyText ? '—' : formatHoursText(state.hours)}
                        </div>
                      </div>
                    </div>

                    {state.blockingErrors?.length > 0 && (
                      <div style={{ fontSize: '0.73rem', color: '#DC2626', fontWeight: '700', marginTop: '0.35rem' }}>
                        ⚠️ {state.blockingErrors.join(' • ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Summary Bar */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            padding: '0.65rem 1rem',
            borderRadius: '10px',
            backgroundColor: '#EFF6FF',
            border: '1px solid #BFDBFE'
          }}>
            <span style={{ fontSize: '0.84rem', fontWeight: '800', color: '#0F2C59' }}>
              Tổng số giờ làm thêm trong báo cáo ngày {displayDate}
            </span>
            <span style={{
              fontSize: '0.94rem',
              fontWeight: '900',
              color: '#1E40AF',
              fontFamily: "'Roboto Mono', monospace",
              backgroundColor: '#FFFFFF',
              padding: '0.2rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid #BFDBFE'
            }}>
              {formatHoursText(reportTotalHours)}
            </span>
          </div>
        </div>
      )}

      {!readOnly && (
        <small style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '0.65rem', display: 'block', lineHeight: '1.45' }}>
          💡 Chọn nhân sự từ Quản lý nhân sự để tự điền Đơn vị (Khoa). Nhân sự có 2 chuyên khoa có thể chọn đúng chuyên khoa làm thêm nhưng tổng giờ vẫn tự cộng dồn toàn viện (tối đa {MAX_MONTHLY_OVERTIME_HOURS}h/tháng). Hỗ trợ ca qua đêm (vd: 21:00 → 07:00 = 10 giờ).
        </small>
      )}
    </div>
  );
};

export default OvertimeStaffTable;
