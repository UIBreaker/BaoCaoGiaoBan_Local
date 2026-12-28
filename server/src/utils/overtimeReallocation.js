const {
  MAX_MONTHLY_OVERTIME_HOURS,
  EPSILON,
  roundHours,
  splitTimeRangeTail,
  doTimeRangesOverlap,
  resolvePersonKey,
  toISODateString
} = require('./overtimeUtils');

function entryKey(reportId, sourceEntryIndex, sourceSubIndex = 0) {
  return `${Number(reportId)}:${Number(sourceEntryIndex)}:${Number(sourceSubIndex)}`;
}

/**
 * Applies active C08-HD reallocations non-destructively on top of base report entries.
 * - Preserves total hours across the shift/department identically.
 * - Cuts transferred tail segments from original entries and emits recipient entries.
 */
function applyOvertimeReallocations(baseEntries = [], activeReallocations = []) {
  const bySource = new Map();
  for (const r of activeReallocations || []) {
    if (r.status && r.status !== 'active') continue;
    const key = entryKey(r.report_id ?? r.reportId, r.source_entry_index ?? r.sourceEntryIndex, r.source_sub_index ?? r.sourceSubIndex ?? 0);
    if (!bySource.has(key)) bySource.set(key, []);
    bySource.get(key).push(r);
  }

  const effectiveEntries = [];

  for (const base of baseEntries) {
    const key = entryKey(base.reportId, base.sourceEntryIndex, base.sourceSubIndex ?? 0);
    const transfers = (bySource.get(key) || [])
      .slice()
      .sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

    if (transfers.length === 0) {
      effectiveEntries.push({
        ...base,
        originalStartTime: base.startTime || '',
        originalEndTime: base.endTime || '',
        originalHours: base.hours,
        isReallocatedIn: false,
        reallocatedOutList: []
      });
      continue;
    }

    let curStart = base.startTime || '';
    let curEnd = base.endTime || '';
    let curHours = Number(base.hours) || 0;
    const outList = [];
    const receivedEntries = [];

    for (const tr of transfers) {
      const trHours = roundHours(Number(tr.transferred_hours ?? tr.transferredHours) || 0);
      if (trHours <= 0 || curHours <= EPSILON) continue;

      const appliedHours = Math.min(trHours, curHours);
      let trStart = String(tr.transferred_start_time ?? tr.transferredStartTime ?? '').trim();
      let trEnd = String(tr.transferred_end_time ?? tr.transferredEndTime ?? '').trim();

      if (curStart && curEnd) {
        const split = splitTimeRangeTail(curStart, curEnd, appliedHours);
        if (split) {
          curStart = split.remainingStart;
          curEnd = split.remainingEnd;
          curHours = split.remainingHours;
          // Always derive contiguous tail boundaries from split so retained & transferred slices never overlap.
          trStart = split.transferredStart;
          trEnd = split.transferredEnd;
        } else {
          curHours = roundHours(Math.max(0, curHours - appliedHours));
        }
      } else {
        curHours = roundHours(Math.max(0, curHours - appliedHours));
      }

      const outMeta = {
        reallocationId: tr.id,
        toStaffId: tr.to_staff_id ?? tr.toStaffId ?? null,
        toPersonKey: tr.to_person_key ?? tr.toPersonKey,
        toStaffName: tr.to_staff_name ?? tr.toStaffName,
        toCertificate: tr.to_certificate ?? tr.toCertificate ?? '',
        transferredStartTime: trStart,
        transferredEndTime: trEnd,
        transferredHours: appliedHours,
        reason: tr.reason || '',
        createdByName: tr.created_by_name ?? tr.createdByName ?? tr.created_by_username ?? '',
        createdAt: tr.created_at ?? tr.createdAt ?? null
      };
      outList.push(outMeta);

      receivedEntries.push({
        ...base,
        id: `${base.id}-r${tr.id}`,
        staffId: outMeta.toStaffId,
        staffName: outMeta.toStaffName,
        certificate: outMeta.toCertificate,
        personKey: outMeta.toPersonKey,
        startTime: trStart,
        endTime: trEnd,
        hours: appliedHours,
        rawTime: (trStart && trEnd) ? `${trStart} - ${trEnd}` : `${appliedHours} giờ`,
        workContent: tr.work_content ?? tr.workContent ?? base.workContent ?? '',
        isLegacyText: false,
        isReallocatedIn: true,
        reallocationId: tr.id,
        reallocatedFromName: base.staffName,
        reallocatedFromPersonKey: base.personKey,
        reallocationReason: outMeta.reason,
        reallocationCreatedBy: outMeta.createdByName,
        reallocationCreatedAt: outMeta.createdAt,
        reallocatedOutList: []
      });
    }

    if (curHours > EPSILON) {
      effectiveEntries.push({
        ...base,
        originalStartTime: base.startTime || '',
        originalEndTime: base.endTime || '',
        originalHours: base.hours,
        startTime: curStart,
        endTime: curEnd,
        hours: curHours,
        rawTime: (curStart && curEnd) ? `${curStart} - ${curEnd}` : `${curHours} giờ`,
        isReallocatedIn: false,
        reallocatedOutList: outList
      });
    }

    // Put received slices in chronological order after the retained portion
    for (const rec of receivedEntries.reverse()) {
      effectiveEntries.push(rec);
    }
  }

  return effectiveEntries;
}

/**
 * Validates a proposed reallocation against all 5 safety rules:
 * 1. Month not locked
 * 2. Recipient belongs to the exact originating department (and != source person)
 * 3. Continuous tail split & hour conservation (0 < transferHours <= remainingHours)
 * 4. No time overlap for recipient on the same shift date (across all departments)
 * 5. Recipient monthly total across all 12 departments stays <= 20h
 */
function validateReallocationTransfer({
  sourceEntry,
  targetStaff,
  transferHours,
  effectiveMonthEntries = [],
  staffDirectory = [],
  isMonthLocked = false,
  limit = MAX_MONTHLY_OVERTIME_HOURS
}) {
  if (isMonthLocked) {
    return { valid: false, statusCode: 403, error: 'Bảng thêm giờ tháng này đã được Admin khóa sổ, không thể điều tiết thêm.' };
  }
  if (!sourceEntry || sourceEntry.isReallocatedIn) {
    return { valid: false, statusCode: 400, error: 'Chỉ có thể điều tiết từ ca trực gốc còn giờ.' };
  }
  if (!sourceEntry.startTime || !sourceEntry.endTime || !(Number(sourceEntry.hours) > 0)) {
    return { valid: false, statusCode: 400, error: 'Ca trực này chưa có khung giờ Từ giờ – Đến giờ chuẩn nên không thể tách giờ tự động.' };
  }
  if (!targetStaff || !targetStaff.full_name) {
    return { valid: false, statusCode: 400, error: 'Vui lòng chọn nhân sự nhận giờ hợp lệ từ Quản lý nhân sự.' };
  }

  // Rule 1: Same originating department
  if (String(targetStaff.department || '').trim().toLowerCase() !== String(sourceEntry.departmentCode || '').trim().toLowerCase()) {
    return {
      valid: false,
      statusCode: 400,
      error: `Chỉ được sớt giờ sang nhân sự cùng khoa phát sinh (${sourceEntry.departmentName || sourceEntry.departmentCode}).`
    };
  }

  const fromKey = sourceEntry.personKey || resolvePersonKey(sourceEntry, staffDirectory);
  const toKey = resolvePersonKey(
    { staffId: targetStaff.id, staffName: targetStaff.full_name, certificate: targetStaff.certificate },
    staffDirectory
  );
  if (!toKey || toKey === fromKey) {
    return { valid: false, statusCode: 400, error: 'Nhân sự nhận giờ phải khác với nhân sự chuyển giờ.' };
  }

  // Rule 2 & 3: Continuous split & hour conservation
  const requested = roundHours(Number(transferHours));
  const remaining = roundHours(Number(sourceEntry.hours) || 0);
  if (!Number.isFinite(requested) || requested <= 0 || requested > remaining + EPSILON) {
    return { valid: false, statusCode: 400, error: `Số giờ sớt phải lớn hơn 0 và không vượt quá ${remaining} giờ còn lại của ca.` };
  }

  const split = splitTimeRangeTail(sourceEntry.startTime, sourceEntry.endTime, requested);
  if (!split) {
    return { valid: false, statusCode: 400, error: 'Không thể tách mốc giờ liền mạch cho ca trực này.' };
  }

  const shiftDate = toISODateString(sourceEntry.reportDate);
  let recipientMonthHours = 0;

  // Rule 4 & 5: Same-day overlap check + hospital-wide 20h/month cap
  for (const entry of effectiveMonthEntries) {
    if (entry.personKey !== toKey) continue;
    recipientMonthHours = roundHours(recipientMonthHours + (Number(entry.hours) || 0));

    if (toISODateString(entry.reportDate) === shiftDate && entry.startTime && entry.endTime) {
      if (doTimeRangesOverlap(split.transferredStart, split.transferredEnd, entry.startTime, entry.endTime)) {
        return {
          valid: false,
          statusCode: 400,
          error: `${targetStaff.full_name} đã có ca làm thêm khung ${entry.startTime}–${entry.endTime} ngày ${shiftDate} (trùng với khung ${split.transferredStart}–${split.transferredEnd}).`
        };
      }
    }
  }

  const projectedTotal = roundHours(recipientMonthHours + split.transferredHours);
  if (projectedTotal > limit + EPSILON) {
    const canTake = roundHours(Math.max(0, limit - recipientMonthHours));
    return {
      valid: false,
      statusCode: 400,
      error: `${targetStaff.full_name} hiện đã có ${recipientMonthHours}h/${limit}h trong tháng, chỉ có thể nhận tối đa ${canTake}h (không thể nhận ${split.transferredHours}h).`
    };
  }

  return {
    valid: true,
    fromPersonKey: fromKey,
    toPersonKey: toKey,
    split,
    recipientMonthHours,
    projectedRecipientTotal: projectedTotal
  };
}

module.exports = {
  entryKey,
  applyOvertimeReallocations,
  validateReallocationTransfer
};
