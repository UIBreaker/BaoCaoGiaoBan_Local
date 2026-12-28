import { todayInVietnam } from '../../utils/vietnamDate';
import pdfScriptUrl from 'html2pdf.js/dist/html2pdf.bundle.min.js?url';
import React, { useRef, useState } from 'react';
import { FaPrint, FaTimes, FaFilePdf, FaSpinner, FaDownload } from 'react-icons/fa';
import { translateFieldKey, formatPatientAge, formatDateDDMMYYYY } from '../../utils/medicalFormatters';
import { calculateOvertimeHours, roundHours } from '../../utils/overtimeUtils';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

// Exact A4 printable geometry at 96 DPI:
// 210mm - 24mm (12mm left/right) = 186mm => 703px
// 297mm - 12mm (top) - 16mm (bottom w/ footer) = 269mm => 1016px
const PDF_MARGIN_TOP_MM = 12;
const PDF_MARGIN_SIDE_MM = 12;
const PDF_MARGIN_BOTTOM_MM = 16;
const PDF_CONTENT_WIDTH_MM = 210 - PDF_MARGIN_SIDE_MM * 2; // 186mm
const PDF_CONTENT_HEIGHT_MM = 297 - PDF_MARGIN_TOP_MM - PDF_MARGIN_BOTTOM_MM; // 269mm
const PDF_CAPTURE_WIDTH_PX = 704;
const PDF_PAGE_HEIGHT_PX = PDF_CAPTURE_WIDTH_PX * (PDF_CONTENT_HEIGHT_MM / PDF_CONTENT_WIDTH_MM);

const BORDER_LINE = '#64748B';
const BORDER_SUBTLE = '#CBD5E1';
const NAVY = '#0F2C59';

const CELL = {
  border: `1px solid ${BORDER_LINE}`,
  padding: '5px 8px 7px 8px',
  verticalAlign: 'top',
  fontSize: '12.5px',
  lineHeight: '1.45',
  wordBreak: 'break-word',
  overflowWrap: 'anywhere',
  boxSizing: 'border-box',
  color: '#0F172A'
};
const CELL_MID = { ...CELL, verticalAlign: 'middle' };
const CELL_CENTER = { ...CELL_MID, textAlign: 'center' };
const TH_BASE = {
  border: `1px solid ${BORDER_LINE}`,
  padding: '5px 6px 8px 6px',
  textAlign: 'center',
  fontSize: '12px',
  fontWeight: '700',
  verticalAlign: 'middle',
  lineHeight: '1.35',
  boxSizing: 'border-box'
};

function formatTimeRangeLabel(entry) {
  if (!entry) return '—';
  const start = String(entry.startTime || entry.start_time || '').trim();
  const end = String(entry.endTime || entry.end_time || '').trim();
  if (start && end) return `${start} – ${end}`;
  return String(entry.time || entry.legacyTimeText || '').trim() || '—';
}

function resolveEntryHours(entry) {
  if (!entry) return null;
  if (entry.hours !== null && entry.hours !== undefined && !Number.isNaN(Number(entry.hours))) {
    return roundHours(Number(entry.hours));
  }
  const start = String(entry.startTime || entry.start_time || '').trim();
  const end = String(entry.endTime || entry.end_time || '').trim();
  if (start && end) return calculateOvertimeHours(start, end);
  return null;
}

/**
 * Walks direct printable sections and table rows on the off-screen clone,
 * pushing any element that would straddle a page boundary cleanly to the next page
 * so text lines and table rows are never sliced in half during PDF rasterization.
 */
function paginateCloneForA4(cloneRoot, pageHeightPx) {
  const EDGE_BUFFER = 14;
  const NEXT_PAGE_OFFSET = 8;

  const crossesBoundary = (relTop, relBottom) => {
    const startPage = Math.floor(relTop / pageHeightPx);
    const pageBottomLimit = (startPage + 1) * pageHeightPx - EDGE_BUFFER;
    return relBottom > pageBottomLimit ? startPage : -1;
  };

  const pushToNextPage = (el, relTop, startPage) => {
    const nextPageTop = Math.ceil((startPage + 1) * pageHeightPx) + NEXT_PAGE_OFFSET;
    const gap = Math.max(0, Math.ceil(nextPageTop - relTop));
    if (gap <= 0) return false;
    const currentMargin = parseFloat(window.getComputedStyle(el).marginTop) || 0;
    el.style.marginTop = `${currentMargin + gap}px`;
    return true;
  };

  const pushElementIfNeeded = (el, rootTop) => {
    const rect = el.getBoundingClientRect();
    const height = rect.height;
    if (height <= 0 || height > pageHeightPx * 0.9) return false;
    const relTop = rect.top - rootTop;
    const relBottom = rect.bottom - rootTop;
    const startPage = crossesBoundary(relTop, relBottom);
    return startPage >= 0 ? pushToNextPage(el, relTop, startPage) : false;
  };

  const splitTableAcrossPages = (initialTable) => {
    const origHead = initialTable.querySelector('thead');
    let currentTable = initialTable;
    for (let guard = 0; guard < 20; guard++) {
      const rows = Array.from(currentTable.querySelectorAll('tbody > tr'));
      let splitAt = -1;
      let splitGap = 0;
      const rootTop = cloneRoot.getBoundingClientRect().top;

      for (let i = 1; i < rows.length; i++) {
        const rRect = rows[i].getBoundingClientRect();
        if (rRect.height <= 0 || rRect.height > pageHeightPx * 0.85) continue;
        const relTop = rRect.top - rootTop;
        const relBottom = rRect.bottom - rootTop;
        const startPage = crossesBoundary(relTop, relBottom);
        if (startPage >= 0) {
          splitAt = i;
          splitGap = Math.max(0, Math.ceil((startPage + 1) * pageHeightPx + NEXT_PAGE_OFFSET - relTop));
          break;
        }
      }
      if (splitAt < 0) break;

      const contTable = currentTable.cloneNode(false);
      contTable.style.marginTop = `${splitGap}px`;
      if (origHead) contTable.appendChild(origHead.cloneNode(true));
      const contBody = document.createElement('tbody');
      for (let j = splitAt; j < rows.length; j++) {
        contBody.appendChild(rows[j]);
      }
      contTable.appendChild(contBody);
      currentTable.parentNode.insertBefore(contTable, currentTable.nextSibling);
      currentTable = contTable;
    }
  };

  const blocks = cloneRoot.querySelectorAll('[data-pdf-block]');
  for (const block of blocks) {
    const rootTop = cloneRoot.getBoundingClientRect().top;
    const kind = block.getAttribute('data-pdf-block');

    if (kind === 'section') {
      const rect = block.getBoundingClientRect();
      if (rect.height <= pageHeightPx * 0.88) {
        pushElementIfNeeded(block, rootTop);
        continue;
      }
      const head = block.querySelector('[data-pdf-head]');
      const firstRow = block.querySelector('tbody tr');
      if (head) {
        const hRect = head.getBoundingClientRect();
        const combinedBottom = firstRow ? firstRow.getBoundingClientRect().bottom : hRect.bottom;
        const relTop = hRect.top - rootTop;
        const startPage = crossesBoundary(relTop, combinedBottom - rootTop);
        if (startPage >= 0 && (combinedBottom - hRect.top) < pageHeightPx * 0.5) {
          pushToNextPage(block, relTop, startPage);
        }
      }
      const tables = Array.from(block.querySelectorAll('table[data-pdf-splittable]'));
      for (const table of tables) {
        splitTableAcrossPages(table);
      }
    } else {
      pushElementIfNeeded(block, rootTop);
    }
  }
}

const DepartmentPrintView = ({
  reportDate = '', departmentName = '', departmentCode = '',
  doctorName = '', nurseName = '', overtimeStaff = [],
  room = '', shiftTime = '', formData = {},
  transferCases = [], surgeryCases = [], deathCases = [], criticalCases = [],
  onClose
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const docRef = useRef(null);

  const safeArr = (v) => {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
      try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; }
    }
    return [];
  };

  const safeOvertime = safeArr(overtimeStaff).filter(
    item => item && String(item.staffName || item.staff_name || item.name || '').trim()
  );
  const safeSurgeryCases = safeArr(surgeryCases);
  const safeTransferCases = safeArr(transferCases);
  const safeCriticalCases = safeArr(criticalCases);
  const safeDeathCases = safeArr(deathCases);

  const totalOvertimeHours = roundHours(
    safeOvertime.reduce((sum, item) => sum + (resolveEntryHours(item) || 0), 0)
  );

  const dateStr = reportDate || todayInVietnam();
  const formattedDateVN = formatDateDDMMYYYY(dateStr);
  const dateObj = new Date(dateStr + 'T00:00:00');
  const dayName = isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleDateString('vi-VN', { weekday: 'long' });
  const fullDateVN = isNaN(dateObj.getTime())
    ? formattedDateVN
    : `${dayName.charAt(0).toUpperCase() + dayName.slice(1)}, ngày ${dateObj.getDate()} tháng ${dateObj.getMonth() + 1} năm ${dateObj.getFullYear()}`;
  const [printYear, printMonth, printDay] = todayInVietnam().split('-').map(Number);
  const printDateStr = `Bình Long, ngày ${printDay} tháng ${printMonth} năm ${printYear}`;
  const cleanDeptName = departmentName
    .replace(/Khoa\s*/gi, '')
    .replace(/[^a-zA-Z0-9\u00C0-\u1EF9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const asciiDeptCode = (departmentCode || 'KHOA').toUpperCase().replace(/[^A-Z0-9_-]/g, '');

  const handlePrint = () => window.print();

  const handleDownloadPDF = async () => {
    const sourceEl = docRef.current || document.querySelector('.printable-department-document');
    if (!sourceEl || downloadingPdf) return;
    setDownloadingPdf(true);

    let sandboxHost = null;
    try {
      let html2pdfModule;
      try {
        const mod = await import('html2pdf.js');
        html2pdfModule = mod.default || mod;
      } catch {
        if (window.html2pdf) {
          html2pdfModule = window.html2pdf;
        } else {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = pdfScriptUrl;
            script.onload = resolve;
            script.onerror = () => reject(new Error('Load fail'));
            document.head.appendChild(script);
          });
          html2pdfModule = window.html2pdf;
        }
      }

      // Render an isolated off-screen clone at exact A4 printable width so fixed modal
      // scroll/backdrop/flex transforms never clip or offset html2canvas capture.
      sandboxHost = document.createElement('div');
      sandboxHost.setAttribute('aria-hidden', 'true');
      sandboxHost.style.cssText = [
        'position: fixed',
        'top: 0',
        'left: -10000px',
        `width: ${PDF_CAPTURE_WIDTH_PX}px`,
        'background: #FFFFFF',
        'z-index: -1',
        'pointer-events: none',
        'overflow: visible'
      ].join(';');

      const clone = sourceEl.cloneNode(true);
      clone.classList.add('is-pdf-capturing');
      clone.style.width = `${PDF_CAPTURE_WIDTH_PX}px`;
      clone.style.maxWidth = `${PDF_CAPTURE_WIDTH_PX}px`;
      clone.style.minHeight = 'auto';
      clone.style.padding = '0 0 28px 0';
      clone.style.margin = '0';
      clone.style.borderRadius = '0';
      clone.style.boxShadow = 'none';
      sandboxHost.appendChild(clone);
      document.body.appendChild(sandboxHost);

      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      const imgs = Array.from(clone.querySelectorAll('img'));
      await Promise.all(
        imgs.map(img => (img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })))
      );

      // Apply exact DOM-measured pagination before rasterizing so no row or heading is sliced.
      paginateCloneForA4(clone, PDF_PAGE_HEIGHT_PX);

      const opt = {
        margin: [PDF_MARGIN_TOP_MM, PDF_MARGIN_SIDE_MM, PDF_MARGIN_BOTTOM_MM, PDF_MARGIN_SIDE_MM],
        filename: `BaoCaoGiaoBan_${cleanDeptName || asciiDeptCode}_${formattedDateVN.replace(/\//g, '-')}.pdf`,
        image: { type: 'png', quality: 1 },
        html2canvas: {
          scale: 2.5,
          useCORS: true,
          logging: false,
          backgroundColor: '#FFFFFF',
          scrollX: 0,
          scrollY: 0,
          width: PDF_CAPTURE_WIDTH_PX,
          windowWidth: PDF_CAPTURE_WIDTH_PX
        },
        jsPDF: {
          unit: 'mm',
          format: 'a4',
          orientation: 'portrait',
          compress: true
        },
        pagebreak: { mode: ['css'] }
      };

      await html2pdfModule()
        .set(opt)
        .from(clone)
        .toPdf()
        .get('pdf')
        .then((pdf) => {
          const totalPages = pdf.internal.getNumberOfPages();
          const pageW = pdf.internal.pageSize.getWidth();
          const pageH = pdf.internal.pageSize.getHeight();
          for (let i = 1; i <= totalPages; i++) {
            pdf.setPage(i);
            pdf.setDrawColor(203, 213, 225);
            pdf.setLineWidth(0.25);
            pdf.line(PDF_MARGIN_SIDE_MM, pageH - 11, pageW - PDF_MARGIN_SIDE_MM, pageH - 11);
            pdf.setFontSize(8.5);
            pdf.setTextColor(100, 116, 139);
            // ASCII-only footer avoids jsPDF built-in Helvetica Unicode diacritic garbling.
            pdf.text(`TTYT Khu vuc Binh Long  |  BCGB ${asciiDeptCode}  |  ${formattedDateVN}`, PDF_MARGIN_SIDE_MM, pageH - 6.8);
            pdf.text(`Trang ${i} / ${totalPages}`, pageW - PDF_MARGIN_SIDE_MM, pageH - 6.8, { align: 'right' });
          }
        })
        .save();
    } catch (err) {
      console.error('PDF failed:', err);
      alert('Không thể tạo PDF tự động. Trình duyệt sẽ mở hộp thoại In để lưu PDF.');
      window.print();
    } finally {
      if (sandboxHost && sandboxHost.parentNode) {
        sandboxHost.parentNode.removeChild(sandboxHost);
      }
      setDownloadingPdf(false);
    }
  };

  const buildMetrics = () => {
    const rawData = typeof formData === 'string' ? JSON.parse(formData || '{}') : (formData || {});
    const sections = [];
    const generalMetrics = [];
    const notes = [];
    Object.entries(rawData).forEach(([k, v]) => {
      if (v === null || v === undefined || v === '' || k === '_id') return;
      if (k === 'noiDungTruyenMau' && rawData.truyenMau) return;
      if (k === 'themGio' || k === 'tinhHinhChung' || k === 'ghiChu' || k === 'dienBien' || k === 'truyenMau' || k === 'noiDungTruyenMau') {
        notes.push({ label: translateFieldKey(k), value: String(v) });
        return;
      }
      if (typeof v === 'object' && !Array.isArray(v)) {
        const subItems = [];
        Object.entries(v).forEach(([subK, subV]) => {
          if (subV !== null && subV !== undefined && subV !== '' && subK !== '_id') {
            subItems.push({ label: translateFieldKey(subK, k), value: String(subV) });
          }
        });
        if (subItems.length > 0) sections.push({ title: translateFieldKey(k), items: subItems });
      } else if (Array.isArray(v)) {
        if (v.length > 0 && typeof v[0] === 'object') {
          const listItems = [];
          v.forEach(item => {
            if (item && item.name) {
              listItems.push({
                label: item.name,
                value: `Tổng: ${item.tongSo || 0} | BHYT: ${item.baoHiem || 0} | NT: ${item.noiTru || 0}`
              });
            }
          });
          if (listItems.length > 0) sections.push({ title: translateFieldKey(k), items: listItems });
        }
      } else {
        generalMetrics.push({ label: translateFieldKey(k), value: String(v) });
      }
    });
    return { generalMetrics, sections, notes };
  };

  const { generalMetrics, sections, notes } = buildMetrics();

  let sectionIndex = 0;
  const nextRoman = () => ROMAN[sectionIndex++] || String(sectionIndex);
  const metricsRoman = nextRoman();
  const overtimeRoman = safeOvertime.length > 0 ? nextRoman() : null;
  const surgeryRoman = safeSurgeryCases.length > 0 ? nextRoman() : null;
  const transferRoman = safeTransferCases.length > 0 ? nextRoman() : null;
  const criticalRoman = safeCriticalCases.length > 0 ? nextRoman() : null;
  const deathRoman = safeDeathCases.length > 0 ? nextRoman() : null;

  const TABLE_STYLE = {
    width: '100%',
    borderCollapse: 'collapse',
    border: `1px solid ${BORDER_LINE}`,
    fontSize: '12.5px',
    tableLayout: 'fixed',
    marginBottom: '0'
  };

  const displayDepartmentLabel = /^(khoa|phòng)\b/i.test(departmentName.trim())
    ? departmentName.trim()
    : `Khoa ${departmentName.trim()}`;

  const renderSectionHeading = (roman, title, countLabel, accentColor, bgTint) => (
    <table
      data-pdf-head="true"
      style={{
        width: '100%',
        borderCollapse: 'collapse',
        marginBottom: '0',
        borderTop: `1px solid ${BORDER_LINE}`,
        borderRight: `1px solid ${BORDER_LINE}`,
        borderLeft: `4px solid ${accentColor}`,
        borderBottom: 'none',
        backgroundColor: bgTint
      }}
    >
      <tbody>
        <tr>
          <td style={{ padding: '4px 10px 8px 10px', fontSize: '12.5px', fontWeight: '700', color: accentColor, textTransform: 'uppercase', letterSpacing: '0.3px', verticalAlign: 'middle' }}>
            {roman}. {title}
          </td>
          {countLabel && (
            <td style={{ padding: '4px 10px 8px 10px', fontSize: '11.5px', fontWeight: '700', color: accentColor, textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'middle', width: '160px' }}>
              {countLabel}
            </td>
          )}
        </tr>
      </tbody>
    </table>
  );

  const render2ColRows = (items, evenBg = '#FFFFFF', oddBg = '#F8FAFC') => (
    Array.from({ length: Math.ceil(items.length / 2) }, (_, rowIdx) => {
      const left = items[rowIdx * 2];
      const right = items[rowIdx * 2 + 1];
      return (
        <tr key={rowIdx} style={{ backgroundColor: rowIdx % 2 === 0 ? evenBg : oddBg }}>
          <td style={{ ...CELL_MID, width: '36%', color: '#334155' }}>{left.label}</td>
          <td style={{ ...CELL_CENTER, width: '14%', fontWeight: '700', color: NAVY }}>{left.value}</td>
          {right ? (
            <>
              <td style={{ ...CELL_MID, width: '36%', color: '#334155' }}>{right.label}</td>
              <td style={{ ...CELL_CENTER, width: '14%', fontWeight: '700', color: NAVY }}>{right.value}</td>
            </>
          ) : (
            <>
              <td style={{ ...CELL_MID, width: '36%', backgroundColor: '#FAFBFD' }}></td>
              <td style={{ ...CELL_MID, width: '14%', backgroundColor: '#FAFBFD' }}></td>
            </>
          )}
        </tr>
      );
    })
  );

  const summaryKpis = [
    { label: 'Chuyển viện', count: safeTransferCases.length, accent: '#B45309', tint: '#FFFBEB' },
    { label: 'Phẫu thuật', count: safeSurgeryCases.length, accent: '#1D4ED8', tint: '#EFF6FF' },
    { label: 'Bệnh nặng', count: safeCriticalCases.length, accent: '#6D28D9', tint: '#F5F3FF' },
    { label: 'Tử vong', count: safeDeathCases.length, accent: '#DC2626', tint: '#FEF2F2' }
  ];

  return (
    <div
      className="department-print-modal-backdrop"
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, width: '100vw', height: '100vh',
        backgroundColor: 'rgba(15, 23, 42, 0.86)', backdropFilter: 'blur(6px)',
        zIndex: 99999, overflowY: 'auto', padding: '1rem 1rem 3.5rem',
        display: 'flex', flexDirection: 'column', alignItems: 'center', boxSizing: 'border-box'
      }}
    >
      <style>{`
        @page { size: A4 portrait; margin: 12mm 12mm 14mm 12mm; }
        .printable-department-document {
          width: 210mm;
          max-width: 100%;
          min-height: 297mm;
          background-color: #FFFFFF;
          color: #0F172A;
          padding: 12mm 12mm 16mm 12mm;
          box-sizing: border-box;
          border-radius: 4px;
          box-shadow: 0 20px 55px rgba(0, 0, 0, 0.48);
          font-family: 'Times New Roman', 'Liberation Serif', Georgia, serif;
          font-size: 13px;
          line-height: 1.48;
          -webkit-font-smoothing: antialiased;
        }
        @media print {
          body { background: #fff !important; color: #000 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .no-print { display: none !important; }
          .department-print-modal-backdrop { background: none !important; backdrop-filter: none !important; padding: 0 !important; margin: 0 !important; position: static !important; overflow: visible !important; height: auto !important; width: 100% !important; }
          .printable-department-document { box-shadow: none !important; border-radius: 0 !important; padding: 0 !important; min-height: auto !important; max-width: 100% !important; width: 100% !important; }
        }
        .printable-department-document tr,
        .printable-department-document .patient-card,
        .printable-department-document .patient-case-box,
        .printable-department-document [data-pdf-block="atomic"] {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
        }
        .printable-department-document [data-pdf-head="true"],
        .printable-department-document thead {
          page-break-after: avoid !important;
          break-after: avoid !important;
        }
        .printable-department-document table { border-collapse: collapse; }
        .printable-department-document thead { display: table-header-group; }
        .printable-department-document.is-pdf-capturing td,
        .printable-department-document.is-pdf-capturing th {
          padding-top: 4px !important;
          padding-bottom: 8px !important;
        }
        @media (max-width: 820px) {
          .printable-department-document { padding: 14px; min-height: auto; }
        }
      `}</style>

      {/* Preview Control Bar */}
      <div
        className="no-print"
        style={{
          position: 'sticky', top: 0,
          background: 'linear-gradient(135deg, #0F2C59 0%, #1E3A8A 100%)',
          color: '#FFFFFF',
          padding: '0.68rem 1.1rem',
          borderRadius: '12px',
          border: '1px solid rgba(255,255,255,0.16)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem',
          width: '100%', maxWidth: '210mm', marginBottom: '1rem',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)', zIndex: 100
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
          <div style={{
            width: '36px', height: '36px', borderRadius: '9px',
            backgroundColor: 'rgba(56, 189, 248, 0.16)', border: '1px solid rgba(56, 189, 248, 0.3)',
            display: 'grid', placeItems: 'center', flexShrink: 0
          }}>
            <FaFilePdf style={{ fontSize: '1.1rem', color: '#38BDF8' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: '800', fontSize: '0.9rem', letterSpacing: '0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              BÁO CÁO GIAO BAN A4 — {departmentName.toUpperCase()}
            </div>
            <div style={{ fontSize: '0.74rem', color: '#BFDBFE' }}>
              Ngày trực: <strong style={{ color: '#FFFFFF' }}>{formattedDateVN}</strong>{dayName ? ` (${dayName})` : ''} • Khổ giấy A4 chuẩn in ấn
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={downloadingPdf}
            style={{
              backgroundColor: '#0284C7', color: '#FFFFFF', border: 'none', borderRadius: '8px',
              padding: '0.48rem 0.95rem', fontWeight: '700', fontSize: '0.82rem',
              cursor: downloadingPdf ? 'not-allowed' : 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              boxShadow: '0 2px 8px rgba(2, 132, 199, 0.35)'
            }}
          >
            {downloadingPdf ? <><FaSpinner className="spinner" /> Đang xuất PDF...</> : <><FaDownload /> Tải PDF A4</>}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            style={{
              backgroundColor: '#059669', color: '#FFFFFF', border: 'none', borderRadius: '8px',
              padding: '0.48rem 0.95rem', fontWeight: '700', fontSize: '0.82rem',
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem'
            }}
          >
            <FaPrint /> In ấn
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{
                backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.25)', borderRadius: '8px',
                padding: '0.48rem 0.78rem', fontWeight: '600', fontSize: '0.82rem',
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.32rem'
              }}
            >
              <FaTimes /> Đóng
            </button>
          )}
        </div>
      </div>

      {/* A4 Document Sheet (100% table-based layout for deterministic html2canvas & print rendering) */}
      <div ref={docRef} className="printable-department-document">

        {/* Official Dual-Column Administrative Header */}
        <div data-pdf-block="atomic" style={{ borderBottom: `2.5px solid ${NAVY}`, paddingBottom: '10px', marginBottom: '14px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                <td style={{ width: '52%', verticalAlign: 'top', paddingRight: '10px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ width: '48px', verticalAlign: 'top', paddingRight: '8px' }}>
                          <img
                            src="/logo.png"
                            alt=""
                            width="42"
                            height="42"
                            style={{ display: 'block', width: '42px', height: '42px', objectFit: 'contain' }}
                          />
                        </td>
                        <td style={{ verticalAlign: 'top' }}>
                          <div style={{ fontSize: '11.5px', textTransform: 'uppercase', color: '#334155', fontWeight: '600', lineHeight: 1.35 }}>
                            SỞ Y TẾ THÀNH PHỐ ĐỒNG NAI
                          </div>
                          <div style={{ fontSize: '13px', fontWeight: '700', textTransform: 'uppercase', color: NAVY, lineHeight: 1.35 }}>
                            TTYT KHU VỰC BÌNH LONG
                          </div>
                          <div style={{ marginTop: '4px', fontSize: '12.5px', fontWeight: '700', color: '#1E3A8A' }}>
                            {displayDepartmentLabel}
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
                <td style={{ width: '48%', verticalAlign: 'top', textAlign: 'center', paddingLeft: '8px' }}>
                  <div style={{ fontSize: '12px', fontWeight: '700', textTransform: 'uppercase', color: '#0F172A', lineHeight: 1.35 }}>
                    CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: '700', color: '#0F172A', lineHeight: 1.35 }}>
                    Độc lập - Tự do - Hạnh phúc
                  </div>
                  <div style={{ width: '126px', height: '1px', backgroundColor: '#0F172A', margin: '4px auto 6px' }} />
                  <div style={{ fontSize: '12px', fontStyle: 'italic', color: '#334155' }}>
                    {printDateStr}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Document Title */}
        <div data-pdf-block="atomic" style={{ textAlign: 'center', marginBottom: '14px' }}>
          <div style={{ fontSize: '19px', fontWeight: '700', color: NAVY, textTransform: 'uppercase', letterSpacing: '0.6px', lineHeight: 1.3 }}>
            PHIẾU BÁO CÁO GIAO BAN CHUYÊN MÔN
          </div>
          <div style={{ fontSize: '13.5px', fontStyle: 'italic', color: '#334155', marginTop: '4px' }}>
            Ca trực ngày: <strong style={{ fontStyle: 'normal', color: '#0F172A' }}>{fullDateVN}</strong>
            {(room || shiftTime) && (
              <span style={{ fontStyle: 'normal', color: '#475569' }}>
                {' '}— {[room, shiftTime].filter(Boolean).join(' • ')}
              </span>
            )}
          </div>
        </div>

        {/* Shift Roster + Clinical KPI Summary */}
        <div data-pdf-block="atomic" style={{ marginBottom: '14px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', border: `1.5px solid ${NAVY}`, marginBottom: '8px' }}>
            <tbody>
              <tr>
                <td style={{ ...CELL_MID, width: '19%', fontWeight: '700', backgroundColor: '#F1F5F9', color: NAVY }}>
                  Bác sĩ trực
                </td>
                <td style={{ ...CELL_MID, width: '31%', fontWeight: '700', color: '#1E3A8A' }}>
                  {doctorName || '—'}
                </td>
                <td style={{ ...CELL_MID, width: '20%', fontWeight: '700', backgroundColor: '#F1F5F9', color: NAVY }}>
                  Điều dưỡng trực
                </td>
                <td style={{ ...CELL_MID, width: '30%', fontWeight: '700', color: '#065F46' }}>
                  {nurseName || '—'}
                </td>
              </tr>
              <tr>
                <td style={{ ...CELL_MID, fontWeight: '700', backgroundColor: '#F8FAFC', color: '#334155' }}>
                  Phòng / Ca trực
                </td>
                <td style={CELL_MID}>
                  {room ? `${room}${shiftTime ? ` • ${shiftTime}` : ''}` : (shiftTime || '—')}
                </td>
                <td style={{ ...CELL_MID, fontWeight: '700', backgroundColor: '#F8FAFC', color: '#334155' }}>
                  Trực tăng cường
                </td>
                <td style={CELL_MID}>
                  {safeOvertime.length > 0
                    ? <strong style={{ color: '#047857' }}>{safeOvertime.length} lượt{totalOvertimeHours > 0 ? ` (${totalOvertimeHours} giờ)` : ''}</strong>
                    : <span style={{ color: '#64748B' }}>Không phát sinh</span>}
                </td>
              </tr>
            </tbody>
          </table>

          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                {summaryKpis.map((kpi) => {
                  const active = kpi.count > 0;
                  return (
                    <td
                      key={kpi.label}
                      style={{
                        width: '25%',
                        border: `1px solid ${BORDER_LINE}`,
                        borderTop: `3px solid ${active ? kpi.accent : BORDER_SUBTLE}`,
                        backgroundColor: active ? kpi.tint : '#F8FAFC',
                        padding: '7px 8px',
                        textAlign: 'center',
                        verticalAlign: 'middle'
                      }}
                    >
                      <div style={{ fontSize: '11px', textTransform: 'uppercase', fontWeight: '700', color: active ? kpi.accent : '#64748B', letterSpacing: '0.25px' }}>
                        {kpi.label}
                      </div>
                      <div style={{ fontSize: '17px', fontWeight: '700', color: active ? kpi.accent : '#475569', lineHeight: 1.25, marginTop: '2px' }}>
                        {kpi.count} <span style={{ fontSize: '12px', fontWeight: '400' }}>ca</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section I: Professional Activities & Metrics */}
        <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
          {renderSectionHeading(metricsRoman, 'Hoạt Động Chuyên Môn Tại Khoa', null, NAVY, '#EFF6FF')}
          {generalMetrics.length > 0 && (
            <table data-pdf-splittable="true" style={TABLE_STYLE}>
              <tbody>{render2ColRows(generalMetrics, '#FFFFFF', '#F8FAFC')}</tbody>
            </table>
          )}
          {sections.length > 0 && (
            <table data-pdf-splittable="true" style={{ ...TABLE_STYLE, borderTop: generalMetrics.length > 0 ? 'none' : `1px solid ${BORDER_LINE}` }}>
              <tbody>
                {sections.map((sec, sIdx) => (
                  <React.Fragment key={sIdx}>
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          ...CELL_MID,
                          backgroundColor: '#F1F5F9',
                          fontWeight: '700',
                          color: '#1E3A8A',
                          textTransform: 'uppercase',
                          fontSize: '11.8px',
                          letterSpacing: '0.2px',
                          padding: '4px 8px 7px 8px'
                        }}
                      >
                        ▪ {sec.title}
                      </td>
                    </tr>
                    {render2ColRows(sec.items, '#FFFFFF', '#F8FAFC')}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
          {notes.length > 0 && (
            <table data-pdf-splittable="true" style={{ ...TABLE_STYLE, borderTop: (generalMetrics.length > 0 || sections.length > 0) ? 'none' : `1px solid ${BORDER_LINE}` }}>
              <tbody>
                {notes.map((n, nIdx) => (
                  <tr key={nIdx} style={{ backgroundColor: '#FFFBEB' }}>
                    <td style={{ ...CELL, width: '25%', fontWeight: '700', color: '#92400E', borderLeft: '3px solid #D97706' }}>
                      {n.label}
                    </td>
                    <td style={{ ...CELL, width: '75%', color: '#451A03', whiteSpace: 'pre-line' }}>
                      {n.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {generalMetrics.length === 0 && sections.length === 0 && notes.length === 0 && (
            <div style={{ padding: '8px 10px', fontSize: '12.5px', color: '#64748B', fontStyle: 'italic', border: `1px solid ${BORDER_LINE}` }}>
              Không có dữ liệu số liệu chuyên môn ghi nhận trong ca trực.
            </div>
          )}
        </div>

        {/* Dedicated Overtime Table */}
        {safeOvertime.length > 0 && (
          <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
            {renderSectionHeading(
              overtimeRoman,
              'Danh Sách Nhân Sự Trực Thêm Giờ / Tăng Cường',
              `${safeOvertime.length} lượt${totalOvertimeHours > 0 ? ` • Tổng ${totalOvertimeHours} giờ` : ''}`,
              '#047857',
              '#ECFDF5'
            )}
            <table data-pdf-splittable="true" style={TABLE_STYLE}>
              <thead>
                <tr>
                  <th style={{ ...TH_BASE, width: '7%', backgroundColor: '#ECFDF5', color: '#065F46' }}>STT</th>
                  <th style={{ ...TH_BASE, width: '27%', backgroundColor: '#ECFDF5', color: '#065F46', textAlign: 'left' }}>Họ và tên</th>
                  <th style={{ ...TH_BASE, width: '19%', backgroundColor: '#ECFDF5', color: '#065F46' }}>Khung giờ</th>
                  <th style={{ ...TH_BASE, width: '12%', backgroundColor: '#ECFDF5', color: '#065F46' }}>Số giờ</th>
                  <th style={{ ...TH_BASE, width: '35%', backgroundColor: '#ECFDF5', color: '#065F46', textAlign: 'left' }}>Nội dung công việc</th>
                </tr>
              </thead>
              <tbody>
                {safeOvertime.map((item, idx) => {
                  const hours = resolveEntryHours(item);
                  return (
                    <tr key={item.id || idx} style={{ backgroundColor: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}>
                      <td style={CELL_CENTER}>{idx + 1}</td>
                      <td style={CELL_MID}>
                        <div style={{ fontWeight: '700' }}>{item.staffName || item.staff_name || item.name}</div>
                        {item.certificate && (
                          <div style={{ fontSize: '11px', color: '#64748B' }}>CCHN: {item.certificate}</div>
                        )}
                      </td>
                      <td style={CELL_CENTER}>{formatTimeRangeLabel(item)}</td>
                      <td style={{ ...CELL_CENTER, fontWeight: '700', color: '#065F46' }}>
                        {hours !== null ? `${hours} giờ` : '—'}
                      </td>
                      <td style={CELL_MID}>{item.workContent || item.work_content || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Surgery Cases */}
        {safeSurgeryCases.length > 0 && (
          <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
            {renderSectionHeading(surgeryRoman, 'Danh Sách Ca Phẫu Thuật', `${safeSurgeryCases.length} ca`, '#1D4ED8', '#EFF6FF')}
            <table data-pdf-splittable="true" style={TABLE_STYLE}>
              <thead>
                <tr>
                  <th style={{ ...TH_BASE, width: '5%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>STT</th>
                  <th style={{ ...TH_BASE, width: '17%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>Họ tên / Tuổi / ĐC</th>
                  <th style={{ ...TH_BASE, width: '11%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>Giờ vào / Lý do</th>
                  <th style={{ ...TH_BASE, width: '23%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>Lâm sàng & CLS</th>
                  <th style={{ ...TH_BASE, width: '17%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>CĐ trước mổ</th>
                  <th style={{ ...TH_BASE, width: '17%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>Lệnh mổ & Sau mổ</th>
                  <th style={{ ...TH_BASE, width: '10%', backgroundColor: '#EFF6FF', color: '#1E3A8A' }}>Hiện tại</th>
                </tr>
              </thead>
              <tbody>
                {safeSurgeryCases.map((sc, i) => (
                  <tr key={i} className="patient-card" style={{ backgroundColor: i % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}>
                    <td style={CELL_CENTER}>{i + 1}</td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{sc.patient_name || sc.patientName || '—'}</div>
                      <div style={{ fontSize: '11.5px', color: '#334155' }}>{formatPatientAge(sc.birth_year || sc.birthYear || sc.age)}</div>
                      {sc.address && <div style={{ fontSize: '11px', color: '#64748B' }}>{sc.address}</div>}
                    </td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{sc.admission_time || sc.admissionTime || '—'}</div>
                      {sc.reason && <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px' }}>{sc.reason}</div>}
                    </td>
                    <td style={CELL}>
                      {(sc.clinical_symptoms || sc.clinicalSymptoms) && (
                        <div><strong>LS:</strong> {sc.clinical_symptoms || sc.clinicalSymptoms}</div>
                      )}
                      {(sc.clinical_tests || sc.clinicalTests) && (
                        <div style={{ marginTop: '3px' }}><strong>CLS:</strong> {sc.clinical_tests || sc.clinicalTests}</div>
                      )}
                    </td>
                    <td style={CELL}>{sc.preoperative_diagnosis || sc.preoperativeDiagnosis || '—'}</td>
                    <td style={CELL}>
                      {(sc.consultation_order || sc.consultationOrder) && (
                        <div><strong>Lệnh:</strong> {sc.consultation_order || sc.consultationOrder}</div>
                      )}
                      {(sc.postoperative_diagnosis || sc.postoperativeDiagnosis) && (
                        <div style={{ marginTop: '3px' }}><strong>Sau mổ:</strong> {sc.postoperative_diagnosis || sc.postoperativeDiagnosis}</div>
                      )}
                    </td>
                    <td style={CELL}>{sc.current_status || sc.currentStatus || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Transfer Cases */}
        {safeTransferCases.length > 0 && (
          <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
            {renderSectionHeading(transferRoman, 'Danh Sách Ca Chuyển Viện', `${safeTransferCases.length} ca`, '#B45309', '#FFFBEB')}
            <table data-pdf-splittable="true" style={TABLE_STYLE}>
              <thead>
                <tr>
                  <th style={{ ...TH_BASE, width: '5%', backgroundColor: '#FEF3C7', color: '#92400E' }}>STT</th>
                  <th style={{ ...TH_BASE, width: '18%', backgroundColor: '#FEF3C7', color: '#92400E' }}>Họ tên / Tuổi / ĐC</th>
                  <th style={{ ...TH_BASE, width: '12%', backgroundColor: '#FEF3C7', color: '#92400E' }}>Giờ vào / Lý do</th>
                  <th style={{ ...TH_BASE, width: '24%', backgroundColor: '#FEF3C7', color: '#92400E' }}>Lâm sàng & CLS</th>
                  <th style={{ ...TH_BASE, width: '21%', backgroundColor: '#FEF3C7', color: '#92400E' }}>Chẩn đoán & Xử trí</th>
                  <th style={{ ...TH_BASE, width: '20%', backgroundColor: '#FEF3C7', color: '#92400E' }}>Diễn biến chuyển viện</th>
                </tr>
              </thead>
              <tbody>
                {safeTransferCases.map((tc, i) => (
                  <tr key={i} className="patient-card" style={{ backgroundColor: i % 2 === 0 ? '#FFFFFF' : '#FFFDF5' }}>
                    <td style={CELL_CENTER}>{i + 1}</td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{tc.patient_name || tc.patientName || '—'}</div>
                      <div style={{ fontSize: '11.5px', color: '#334155' }}>{formatPatientAge(tc.age)}</div>
                      {tc.address && <div style={{ fontSize: '11px', color: '#64748B' }}>{tc.address}</div>}
                    </td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{tc.admission_time || tc.admissionTime || '—'}</div>
                      {tc.reason && <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px' }}>{tc.reason}</div>}
                    </td>
                    <td style={CELL}>
                      {(tc.clinical_symptoms || tc.clinicalSymptoms) && (
                        <div><strong>LS:</strong> {tc.clinical_symptoms || tc.clinicalSymptoms}</div>
                      )}
                      {(tc.clinical_tests || tc.clinicalTests) && (
                        <div style={{ marginTop: '3px' }}><strong>CLS:</strong> {tc.clinical_tests || tc.clinicalTests}</div>
                      )}
                    </td>
                    <td style={CELL}>
                      <div><strong>CĐ:</strong> {tc.diagnosis || '—'}</div>
                      {(tc.initial_treatment || tc.initialTreatment) && (
                        <div style={{ marginTop: '3px' }}><strong>XT:</strong> {tc.initial_treatment || tc.initialTreatment}</div>
                      )}
                    </td>
                    <td style={CELL}>{tc.progress_notes || tc.progressNotes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Critical Cases */}
        {safeCriticalCases.length > 0 && (
          <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
            {renderSectionHeading(criticalRoman, 'Bệnh Nhân Nặng Cần Theo Dõi', `${safeCriticalCases.length} ca`, '#6D28D9', '#F5F3FF')}
            <table data-pdf-splittable="true" style={TABLE_STYLE}>
              <thead>
                <tr>
                  <th style={{ ...TH_BASE, width: '5%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>STT</th>
                  <th style={{ ...TH_BASE, width: '17%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>Họ tên / Tuổi / ĐC</th>
                  <th style={{ ...TH_BASE, width: '12%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>Giờ vào / Tiền sử</th>
                  <th style={{ ...TH_BASE, width: '23%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>Lâm sàng, Sinh hiệu & CLS</th>
                  <th style={{ ...TH_BASE, width: '22%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>Chẩn đoán & Diễn biến</th>
                  <th style={{ ...TH_BASE, width: '21%', backgroundColor: '#EDE9FE', color: '#5B21B6' }}>Xử trí & Bàn giao</th>
                </tr>
              </thead>
              <tbody>
                {safeCriticalCases.map((cc, i) => (
                  <tr key={i} className="patient-card" style={{ backgroundColor: i % 2 === 0 ? '#FFFFFF' : '#FCFAFF' }}>
                    <td style={CELL_CENTER}>{i + 1}</td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{cc.patient_name || cc.patientName || '—'}</div>
                      <div style={{ fontSize: '11.5px', color: '#334155' }}>{formatPatientAge(cc.age)}</div>
                      {cc.address && <div style={{ fontSize: '11px', color: '#64748B' }}>{cc.address}</div>}
                    </td>
                    <td style={CELL}>
                      <div style={{ fontWeight: '700' }}>{cc.admission_time || cc.admissionTime || '—'}</div>
                      {(cc.medical_history || cc.medicalHistory) && (
                        <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px' }}>{cc.medical_history || cc.medicalHistory}</div>
                      )}
                    </td>
                    <td style={CELL}>
                      {(cc.clinical_symptoms || cc.clinicalSymptoms) && (
                        <div><strong>LS:</strong> {cc.clinical_symptoms || cc.clinicalSymptoms}</div>
                      )}
                      {(cc.clinical_tests || cc.clinicalTests) && (
                        <div style={{ marginTop: '3px' }}><strong>CLS:</strong> {cc.clinical_tests || cc.clinicalTests}</div>
                      )}
                    </td>
                    <td style={CELL}>
                      <div><strong>CĐ:</strong> {cc.diagnosis || '—'}</div>
                      {(cc.condition_summary || cc.conditionSummary) && (
                        <div style={{ marginTop: '3px', fontSize: '11.5px', color: '#475569' }}>{cc.condition_summary || cc.conditionSummary}</div>
                      )}
                    </td>
                    <td style={CELL}>
                      <div><strong>XT:</strong> {cc.treatment || '—'}</div>
                      {cc.notes && (
                        <div style={{ marginTop: '3px', color: '#5B21B6', fontSize: '11.5px' }}><strong>Lưu ý:</strong> {cc.notes}</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Death Cases */}
        {safeDeathCases.length > 0 && (
          <div data-pdf-block="section" style={{ marginBottom: '14px' }}>
            {renderSectionHeading(deathRoman, 'Hồ Sơ Bệnh Nhân Tử Vong', `${safeDeathCases.length} trường hợp`, '#B91C1C', '#FEF2F2')}
            {safeDeathCases.map((dc, i) => (
              <table
                key={i}
                data-pdf-block="atomic"
                style={{ ...TABLE_STYLE, marginTop: i > 0 ? '8px' : '0' }}
                className="patient-case-box"
              >
                <thead>
                  <tr>
                    <th
                      colSpan={2}
                      style={{
                        ...TH_BASE,
                        backgroundColor: '#FEE2E2',
                        color: '#991B1B',
                        textAlign: 'left',
                        padding: '6.5px 9px'
                      }}
                    >
                      Ca tử vong #{i + 1}: {dc.patient_name || dc.patientName || '—'} ({formatPatientAge(dc.age)})
                      {dc.address ? ` — ${dc.address}` : ''} | Giờ vào: {dc.admission_time || dc.admissionTime || '—'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Tình trạng lúc vào viện', dc.admission_status || dc.admissionStatus],
                    ['Tiền sử bệnh', dc.medical_history || dc.medicalHistory],
                    ...(dc.clinical_symptoms || dc.clinicalSymptoms ? [['Lâm sàng & Sinh hiệu', dc.clinical_symptoms || dc.clinicalSymptoms]] : []),
                    ['Cận lâm sàng / ECG', dc.clinical_tests || dc.clinicalTests],
                    ['Chẩn đoán tử vong', dc.diagnosis],
                    ['Xử trí cấp cứu', dc.emergency_treatment || dc.emergencyTreatment],
                    ['Kết quả & Kết luận', dc.final_outcome || dc.finalOutcome]
                  ].map(([label, val], rIdx) => {
                    const isDiag = label === 'Chẩn đoán tử vong';
                    return (
                      <tr key={rIdx} style={{ backgroundColor: rIdx % 2 === 0 ? '#FFFFFF' : '#FFF8F8' }}>
                        <td style={{ ...CELL, width: '26%', fontWeight: '700', backgroundColor: '#FFF5F5', color: isDiag ? '#991B1B' : '#7F1D1D' }}>
                          {label}
                        </td>
                        <td style={{ ...CELL, width: '74%', fontWeight: isDiag ? '700' : '400', color: isDiag ? '#B91C1C' : '#0F172A' }}>
                          {val || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}
          </div>
        )}

        {/* Formal Administrative Signature Block (Table-based for deterministic PDF alignment) */}
        <div
          data-pdf-block="atomic"
          style={{
            marginTop: '20px',
            paddingTop: '12px',
            borderTop: `1px solid ${BORDER_SUBTLE}`
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                <td style={{ width: '50%', textAlign: 'center', verticalAlign: 'top', padding: '0 12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: '700', textTransform: 'uppercase', color: NAVY }}>
                    ĐIỀU DƯỠNG TRỰC
                  </div>
                  <div style={{ fontSize: '11.5px', fontStyle: 'italic', color: '#64748B', marginTop: '2px' }}>
                    (Ký và ghi rõ họ tên)
                  </div>
                  <div style={{ height: '64px' }} />
                  <div style={{ fontSize: '13.5px', fontWeight: '700', color: '#0F172A' }}>
                    {nurseName || '...................................................'}
                  </div>
                </td>
                <td style={{ width: '50%', textAlign: 'center', verticalAlign: 'top', padding: '0 12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: '700', textTransform: 'uppercase', color: NAVY }}>
                    BÁC SĨ TRỰC
                  </div>
                  <div style={{ fontSize: '11.5px', fontStyle: 'italic', color: '#64748B', marginTop: '2px' }}>
                    (Ký và ghi rõ họ tên)
                  </div>
                  <div style={{ height: '64px' }} />
                  <div style={{ fontSize: '13.5px', fontWeight: '700', color: '#0F172A' }}>
                    {doctorName || '...................................................'}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
};

export default DepartmentPrintView;
