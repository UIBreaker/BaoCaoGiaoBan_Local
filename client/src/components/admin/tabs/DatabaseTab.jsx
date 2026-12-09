import { todayInVietnam } from '../../../utils/vietnamDate';
import React, { useEffect, useState } from 'react';
import { FaCalendarAlt, FaDatabase, FaFileAlt, FaHdd, FaImage, FaSync } from 'react-icons/fa';
import reportService from '../../../services/reportService';
import './databaseTab.css';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' });
const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

function formatBytes(bytes) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    unit++;
    value /= 1024;
  }
  return number.format(value) + ' ' + units[unit];
}

function Bytes({ value }) {
  return <span title={number.format(value) + ' byte'}>{formatBytes(value)}</span>;
}

const formatPercent = value => value > 0 && value < 0.01 ? '<0,01%' : number.format(value) + '%';
const displayDate = date => date.split('-').reverse().join('/');
const statuses = { submitted: 'Đã nộp', draft: 'Bản nháp', not_submitted: 'Chưa nộp' };

function Metric({ label, value, detail, Icon = FaFileAlt, tone = 'blue' }) {
  return (
    <div className={`db-metric db-metric-${tone}`}>
      <span className="db-metric-icon"><Icon aria-hidden="true" /></span>
      <div>
        <span className="db-metric-label">{label}</span>
        <strong className="db-metric-value">{value}</strong>
        {detail && <small>{detail}</small>}
      </div>
    </div>
  );
}

export default function DatabaseTab({ date }) {
  const [selectedDate, setSelectedDate] = useState(() => date || todayInVietnam());
  const [refresh, setRefresh] = useState(0);
  const [overview, setOverview] = useState(null);
  const [daily, setDaily] = useState(null);
  const [overviewError, setOverviewError] = useState('');
  const [dailyError, setDailyError] = useState('');
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingDaily, setLoadingDaily] = useState(true);
  const [lastChecked, setLastChecked] = useState('');

  useEffect(() => { if (date) setSelectedDate(date); }, [date]);

  useEffect(() => {
    let current = true;
    setLoadingOverview(true);
    setOverviewError('');
    reportService.getDatabaseStats()
      .then(result => {
        if (!result.success) throw new Error();
        if (current) {
          setOverview(result.data);
          setLastChecked(time.format(new Date()));
        }
      })
      .catch(() => { if (current) setOverviewError('Chưa tải được dung lượng tổng hợp và thông số ổ đĩa.'); })
      .finally(() => { if (current) setLoadingOverview(false); });
    return () => { current = false; };
  }, [refresh]);

  useEffect(() => {
    let current = true;
    setLoadingDaily(true);
    setDailyError('');
    reportService.getReportsPayloadSize(selectedDate)
      .then(result => {
        if (!result.success) throw new Error();
        if (current) setDaily(result.data);
      })
      .catch(() => { if (current) setDailyError('Chưa tải được dung lượng cho ngày đã chọn.'); })
      .finally(() => { if (current) setLoadingDaily(false); });
    return () => { current = false; };
  }, [selectedDate, refresh]);

  const busy = loadingOverview || loadingDaily;
  const disk = overview?.physicalStorage;
  const totals = overview?.reportStorage;
  const imageDays = overview?.imageDays || [];
  const day = daily?.date === selectedDate ? daily : null;

  return (
    <section className="db-dashboard" aria-labelledby="database-title">
      <header className="db-panel db-toolbar">
        <div className="db-title">
          <span className="db-metric-icon"><FaDatabase aria-hidden="true" /></span>
          <div><h2 id="database-title">Dung lượng cơ sở dữ liệu</h2><p>MySQL Local · Báo cáo giao ban toàn viện</p></div>
        </div>
        <div className="db-toolbar-actions">
          {lastChecked && <small>Cập nhật {lastChecked}</small>}
          <button type="button" className="db-refresh" disabled={busy} onClick={() => setRefresh(count => count + 1)}>
            <FaSync aria-hidden="true" className={busy ? 'spinner' : undefined} /> Làm mới dữ liệu
          </button>
        </div>
      </header>

      {overviewError && <p className="db-alert" role="alert">{overviewError}</p>}
      {!overview && loadingOverview && <p className="db-loading" role="status">Đang tổng hợp dữ liệu…</p>}
      {totals && (
        <div className="db-grid db-overview">
          <Metric label="Dung lượng báo cáo tích lũy" Icon={FaDatabase} value={<Bytes value={totals.totalBytes} />}
            detail={<>Văn bản <Bytes value={totals.textBytes} /> · Ảnh <Bytes value={totals.imageBytes} /></>} />
          <Metric label="Bản ghi báo cáo" Icon={FaFileAlt} tone="violet" value={number.format(totals.reportCount)}
            detail="Tất cả ngày còn lưu, gồm cả bản nháp" />
          <Metric label="Tệp dữ liệu MySQL Giao ban" Icon={FaHdd} tone="green" value={<Bytes value={disk.mysqlBytes} />}
            detail={formatPercent(disk.mysqlPercentage) + ' tổng dung lượng ổ đĩa'} />
        </div>
      )}

      {disk && (
        <section className="db-panel db-disk" aria-labelledby="db-disk-title">
          <div className="db-section-heading">
            <h3 id="db-disk-title"><FaHdd aria-hidden="true" /> Ổ đĩa chứa MySQL <span>{disk.drive}</span></h3>
            <span className={`db-disk-status db-disk-${disk.statusLevel}`}>Ổ đĩa đã dùng {formatPercent(disk.usagePercentage)}</span>
          </div>
          <progress className={`db-disk-progress db-disk-${disk.statusLevel}`} max="100" value={disk.usagePercentage} aria-label="Tỷ lệ dung lượng ổ đĩa đã dùng" />
          <dl className="db-disk-values">
            <div><dt>Tổng dung lượng ổ đĩa</dt><dd><Bytes value={disk.totalBytes} /></dd></div>
            <div><dt>Đã dùng trên toàn ổ</dt><dd><Bytes value={disk.usedBytes} /></dd></div>
            <div><dt>Còn trống khả dụng</dt><dd className="db-available"><Bytes value={disk.freeBytes} /></dd></div>
          </dl>
        </section>
      )}

      <section className="db-panel db-day" aria-labelledby="db-day-title">
        <div className="db-section-heading db-day-heading">
          <div>
            <h3 id="db-day-title"><FaCalendarAlt aria-hidden="true" /> Dung lượng báo cáo theo ngày</h3>
            <p>Văn bản tính theo byte UTF-8. Hình ảnh tính theo dữ liệu đính kèm được lưu trong MySQL.</p>
          </div>
          <div className="db-date-controls">
            <label>Ngày báo cáo
              <input type="date" value={selectedDate} onChange={event => {
                if (event.target.value) setSelectedDate(event.target.value);
              }} />
            </label>
            <label>Các ngày có ảnh
              <select value={imageDays.some(entry => entry.date === selectedDate) ? selectedDate : ''}
                disabled={!imageDays.length} onChange={event => setSelectedDate(event.target.value)}>
                <option value="" disabled>{imageDays.length ? `Chọn trong ${number.format(imageDays.length)} ngày` : 'Chưa có ngày lưu ảnh'}</option>
                {imageDays.map(entry => (
                  <option key={entry.date} value={entry.date}>{displayDate(entry.date)} · {formatBytes(entry.imageBytes)}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {dailyError ? <p className="db-alert" role="alert">{dailyError}</p> : loadingDaily || !day ? (
          <p className="db-loading" role="status">Đang tính dung lượng ngày {displayDate(selectedDate)}…</p>
        ) : (
          <>
            <div className="db-grid db-day-metrics">
              <Metric label="Tổng dung lượng ngày" value={<Bytes value={day.grandTotalBytes} />} Icon={FaDatabase} />
              <Metric label="Dung lượng văn bản" value={<Bytes value={day.grandTotalTextBytes} />} />
              <Metric label="Dung lượng hình ảnh" value={<Bytes value={day.grandTotalImageBytes} />} Icon={FaImage} tone="violet" />
              <Metric label="Số khoa đã nộp" value={day.submittedCount + '/' + day.totalDepartmentsCount} tone="green" />
            </div>
            <div className="db-table-wrap">
              <table className="db-table" aria-label="Dung lượng theo khoa">
                <thead><tr>
                  <th scope="col">Khoa / phòng</th><th scope="col">Trạng thái</th><th scope="col">Ca đặc biệt</th>
                  <th scope="col">Văn bản</th><th scope="col">Hình ảnh</th><th scope="col">Tổng dung lượng</th><th scope="col">Tỷ trọng</th>
                </tr></thead>
                <tbody>
                  {day.departments.map(dept => (
                    <tr key={dept.departmentCode}>
                      <th scope="row">{dept.departmentName}{dept.doctorName && <small>BS. {dept.doctorName}</small>}</th>
                      <td><span className={`db-status db-status-${dept.status}`}>{statuses[dept.status] || 'Đã lưu'}</span></td>
                      <td>{dept.totalCasesCount}</td>
                      <td><Bytes value={dept.textBytes} /></td>
                      <td className={dept.imageBytes > 0 ? 'db-image-bytes' : undefined}><Bytes value={dept.imageBytes} /></td>
                      <td><strong><Bytes value={dept.totalBytes} /></strong></td>
                      <td>{dept.totalBytes ? formatPercent(dept.totalBytes / day.grandTotalBytes * 100) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {overview?.tables.length > 0 && (
        <details className="db-panel db-schema">
          <summary>Chi tiết MySQL · {number.format(overview.totalRows)} dòng trong {overview.tables.length} bảng</summary>
          <p>Dung lượng cấp phát theo thống kê MySQL.</p>
          <div className="db-table-wrap">
            <table className="db-table" aria-label="Dung lượng cấp phát theo bảng">
              <thead><tr><th scope="col">Bảng</th><th scope="col">Số dòng</th><th scope="col">Dữ liệu</th><th scope="col">Chỉ mục</th><th scope="col">Cấp phát</th></tr></thead>
              <tbody>
                {overview.tables.map(table => (
                  <tr key={table.tableName}>
                    <th scope="row"><code>{table.tableName}</code></th><td>{number.format(table.rowsCount)}</td>
                    <td><Bytes value={table.dataBytes} /></td><td><Bytes value={table.indexBytes} /></td><td><Bytes value={table.sizeBytes} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
