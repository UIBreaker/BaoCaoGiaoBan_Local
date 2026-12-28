const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const {
  generateOvertimeC08Workbook,
  formatC08Hours,
  formatHHhMM,
  enrichOvertimeEntry,
  expandOvertimeEntry,
  resolveCanonicalPersonKey
} = require('./overtimeExcelService');

test('C08-HD exporter creates exact header, merges, same-day STT/date merges, totals, and signature block', async () => {
  const wb = await generateOvertimeC08Workbook([
    {
      departmentCode: 'noi',
      departmentName: 'Khoa Nội',
      people: [
        {
          staffName: 'Đinh Văn Thi',
          entries: [
            { reportDate: '2026-11-08', workContent: 'Triển khai BAĐT', startTime: '07:00', endTime: '11:00', hours: 4 },
            { reportDate: '2026-11-08', workContent: 'Triển khai BAĐT', startTime: '13:00', endTime: '17:00', hours: 4 },
            { reportDate: '2026-11-14', workContent: 'Triển khai BAĐT', startTime: '07:00', endTime: '11:00', hours: 4 }
          ]
        },
        {
          staffName: 'Lê Hoàng Anh Thư',
          entries: [
            { reportDate: '2026-11-01', workContent: 'Báo cáo bệnh truyền nhiễm', startTime: '07:00', endTime: '11:00', hours: 4 },
            { reportDate: '2026-11-07', workContent: 'Nhập biểu mẫu BAĐT', startTime: '13:00', endTime: '17:00', hours: 4 }
          ]
        }
      ]
    }
  ], { exportDate: '2026-12-03', departmentCode: 'noi', departmentName: 'Khoa Nội' });

  const buffer = await wb.xlsx.writeBuffer();
  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(buffer);
  const ws = parsed.getWorksheet('Trang tính1');
  assert.ok(ws, 'Worksheet Trang tính1 should exist');

  // Verify Person 1 header & structure
  assert.equal(ws.getCell('A1').value, 'TRUNG TÂM Y TẾ KV BÌNH LONG');
  assert.equal(ws.getCell('G1').value, 'Mẫu số : C08-HD');
  assert.equal(ws.getCell('A2').value, 'KHOA: NỘI');
  assert.equal(ws.getCell('A4').value, 'GIẤY BÁO LÀM THÊM GIỜ');
  assert.equal(ws.getCell('A5').value, 'Ngày 03 tháng 12 năm 2026');
  assert.equal(ws.getCell('A7').value, 'STT');
  assert.equal(ws.getCell('F7').value, 'Thời gian làm thêm');
  assert.equal(ws.getCell('F8').value, 'Từ giờ');
  assert.equal(ws.getCell('G8').value, 'Đến giờ');
  assert.equal(ws.getCell('H8').value, 'Tổng số giờ');
  assert.equal(ws.getCell('A9').value, 'A');
  assert.equal(ws.getCell('H9').value, '3');

  // Verify Person 1 data rows (rows 10..12)
  assert.equal(ws.getCell('A10').value, 1);
  assert.equal(ws.getCell('B10').value, 'Đinh Văn Thi');
  assert.equal(ws.getCell('C10').value, 'Khoa Nội');
  assert.equal(ws.getCell('D10').value, '08/11/2026');
  assert.equal(ws.getCell('F10').value, '07h00');
  assert.equal(ws.getCell('G10').value, '11h00');
  assert.equal(ws.getCell('H10').value, '04h');
  assert.equal(ws.getCell('A12').value, 2);
  assert.equal(ws.getCell('D12').value, '14/11/2026');

  // Verify merges: same-day A10:A11 & D10:D11, person B10:B12 & C10:C12, identical work E10:E12
  const merges = ws.model.merges;
  assert.ok(merges.includes('A10:A11'));
  assert.ok(merges.includes('D10:D11'));
  assert.ok(merges.includes('B10:B12'));
  assert.ok(merges.includes('C10:C12'));
  assert.ok(merges.includes('E10:E12'));

  // Verify total row (row 13) & signature block (rows 14..16)
  assert.equal(ws.getCell('A13').value, 'Tổng cộng');
  assert.equal(ws.getCell('H13').value, '12h');
  assert.equal(ws.getCell('A14').value, 'Người lập bảng');
  assert.equal(ws.getCell('C14').value, 'Xác nhận');
  assert.equal(ws.getCell('F14').value, 'Thủ trưởng đơn vị');
  assert.equal(ws.getCell('C15').value, '(của bộ phận, phòng ban');
  assert.equal(ws.getCell('C16').value, 'có người làm thêm)');

  // Verify Person 2 starts 10 blank rows after row 16 -> row 27
  assert.equal(ws.getCell('A27').value, 'TRUNG TÂM Y TẾ KV BÌNH LONG');
  assert.equal(ws.getCell('B36').value, 'Lê Hoàng Anh Thư');
  assert.equal(ws.getCell('H38').value, '08h');
  // Distinct work contents must NOT merge E36:E37
  assert.ok(!merges.includes('E36:E37'));
});

test('enrichOvertimeEntry accurately parses real legacy Vietnamese report formats', () => {
  const ctx = { reportDate: '2026-12-20', defaultDepartmentCode: 'san', defaultDepartmentName: 'Khoa Sản' };

  const a = enrichOvertimeEntry({ staffName: 'Dương Hoài Tâm', time: '4h( 7h-11h)' }, ctx);
  assert.equal(a.startTime, '07:00');
  assert.equal(a.endTime, '11:00');
  assert.equal(a.hours, 4);

  const b = enrichOvertimeEntry({ staffName: 'Phạm Quốc Quỳnh Như', time: '3h ( HTTT) Hút thai sót nhau' }, ctx);
  assert.equal(b.hours, 3);
  assert.equal(b.workContent, '( HTTT) Hút thai sót nhau');

  const c = enrichOvertimeEntry({ staffName: 'Trần Đình Cường', time: '3g MLT' }, ctx);
  assert.equal(c.hours, 3);
  assert.equal(c.workContent, 'MLT');

  const d = enrichOvertimeEntry({ staffName: 'Trần Văn Anh', time: '8H' }, ctx);
  assert.equal(d.hours, 8);
  assert.equal(d.startTime, '');

  // Unicode "giờ", HHhMM durations, underscore ranges, dot ranges, trailing p/h, multi-range splits, and title prefix dedup
  const e = enrichOvertimeEntry({ staffName: 'BS Lương Đình Thắng', time: '02 giờ - Khám tai' }, {
    ...ctx,
    staffDirectory: [{ id: 1, full_name: 'Lương Đình Thắng', department: 'hscc_tnt', certificate: '000146/BP-CCHN' }]
  });
  assert.equal(e.hours, 2);
  assert.equal(e.workContent, 'Khám tai');
  assert.equal(e.staffName, 'Lương Đình Thắng');
  assert.equal(resolveCanonicalPersonKey(e, []), 'cert:000146BPCCHN');

  // Exact staff_members full_name containing title prefix must be preserved, not truncated
  const roleDir = [
    { id: 1, full_name: 'Bác sĩ mô phỏng NOI', position: 'Bác sĩ', department: 'noi', certificate: '' },
    { id: 2, full_name: 'Điều dưỡng mô phỏng NOI', position: 'Điều dưỡng', department: 'noi', certificate: '' }
  ];
  const exactDoc = enrichOvertimeEntry({ staffId: 1, staffName: 'Bác sĩ mô phỏng NOI', startTime: '13:00', endTime: '17:00' }, {
    ...ctx,
    staffDirectory: roleDir
  });
  assert.equal(exactDoc.staffName, 'Bác sĩ mô phỏng NOI');
  assert.notEqual(
    resolveCanonicalPersonKey(exactDoc, roleDir),
    resolveCanonicalPersonKey({ staffId: 2, staffName: 'Điều dưỡng mô phỏng NOI' }, roleDir)
  );

  const f = enrichOvertimeEntry({ staffName: 'Dương Hoài Tâm', time: '4 giờ ( 7 giờ _ 11 giờ )' }, ctx);
  assert.equal(f.startTime, '07:00');
  assert.equal(f.endTime, '11:00');
  assert.equal(f.hours, 4);

  const g = enrichOvertimeEntry({ staffName: 'Đoàn Thị Ngọc Tú', time: '04h00' }, ctx);
  assert.equal(g.hours, 4);

  const h = enrichOvertimeEntry({ staffName: 'Đào Thị Thu Hương', time: '07.30-10.30' }, ctx);
  assert.equal(h.startTime, '07:30');
  assert.equal(h.endTime, '10:30');
  assert.equal(h.hours, 3);

  const j = enrichOvertimeEntry({ staffName: 'Lê Văn Đại', time: 'mổ lấy dụng cụ ( 14h30p - 16h30p)' }, ctx);
  assert.equal(j.startTime, '14:30');
  assert.equal(j.endTime, '16:30');
  assert.equal(j.hours, 2);

  const multi = expandOvertimeEntry({ staffName: 'Trần A', time: '5h MLT (18h-21h, 01h-3h)' }, ctx);
  assert.equal(multi.length, 2);
  assert.equal(multi[0].hours, 3);
  assert.equal(multi[1].hours, 2);

  // Leading duration separated by space before range must NOT merge into HH:MM
  const k = enrichOvertimeEntry({ staffName: 'Bác sĩ A', time: 'khám bệnh phòng 04h 07h-11h' }, ctx);
  assert.equal(k.startTime, '07:00');
  assert.equal(k.endTime, '11:00');
  assert.equal(k.hours, 4);
  assert.equal(k.workContent, 'khám bệnh phòng');

  const m = enrichOvertimeEntry({ staffName: 'Bác sĩ B', time: '2h 10h-12h' }, ctx);
  assert.equal(m.startTime, '10:00');
  assert.equal(m.endTime, '12:00');
  assert.equal(m.hours, 2);

  // "10h phụ..." must NOT eat "p" from "phụ"
  const n = enrichOvertimeEntry({ staffName: 'ĐD C', time: '7h- 10h phụ tua trực đông bệnh' }, ctx);
  assert.equal(n.startTime, '07:00');
  assert.equal(n.endTime, '10:00');
  assert.equal(n.hours, 3);
  assert.equal(n.workContent, 'phụ tua trực đông bệnh');

  assert.equal(formatHHhMM('7:00'), '07h00');
  assert.equal(formatC08Hours(4), '04h');
  assert.equal(formatC08Hours(4.5), '04h30');
});

test('C08-HD daily single-department export consolidates ALL staff of that day into ONE table with exact department total', async () => {
  const wb = await generateOvertimeC08Workbook([
    {
      departmentCode: 'cdha',
      departmentName: 'Chẩn đoán hình ảnh',
      people: [
        {
          staffName: 'Trần Văn Anh',
          entries: [
            { reportDate: '2026-12-20', workContent: '', startTime: '', endTime: '', hours: 8 }
          ]
        },
        {
          staffName: 'Lê Ngọc Tuấn',
          entries: [
            { reportDate: '2026-12-20', workContent: 'Trực tăng cường', startTime: '07:00', endTime: '11:00', hours: 4 },
            { reportDate: '2026-12-20', workContent: 'Trực tăng cường', startTime: '13:00', endTime: '16:00', hours: 3 }
          ]
        },
        {
          staffName: 'Lê Thị Thảo',
          entries: [
            { reportDate: '2026-12-20', workContent: '', startTime: '', endTime: '', hours: 7 }
          ]
        }
      ]
    }
  ], { mode: 'daily', exportDate: '2026-12-20', departmentCode: 'cdha', departmentName: 'Chẩn đoán hình ảnh' });

  const buf = await wb.xlsx.writeBuffer();
  const parsed = new ExcelJS.Workbook();
  await parsed.xlsx.load(buf);
  const ws = parsed.getWorksheet('Trang tính1');

  assert.equal(ws.getCell('A2').value, 'KHOA: CHẨN ĐOÁN HÌNH ẢNH');
  assert.equal(ws.getCell('A5').value, 'Ngày 20 tháng 12 năm 2026');

  // Person 1 (1 shift -> row 10)
  assert.equal(ws.getCell('A10').value, 1);
  assert.equal(ws.getCell('B10').value, 'Trần Văn Anh');
  assert.equal(ws.getCell('C10').value, 'Khoa CĐHA');
  assert.equal(ws.getCell('D10').value, '20/12/2026');
  assert.equal(ws.getCell('H10').value, '08h');

  // Person 2 (2 shifts -> rows 11..12, vertically merged STT/Name/Unit/Date/Work)
  assert.equal(ws.getCell('A11').value, 2);
  assert.equal(ws.getCell('B11').value, 'Lê Ngọc Tuấn');
  assert.equal(ws.getCell('F11').value, '07h00');
  assert.equal(ws.getCell('G11').value, '11h00');
  assert.equal(ws.getCell('H11').value, '04h');
  assert.equal(ws.getCell('F12').value, '13h00');
  assert.equal(ws.getCell('G12').value, '16h00');
  assert.equal(ws.getCell('H12').value, '03h');

  // Person 3 (1 shift -> row 13)
  assert.equal(ws.getCell('A13').value, 3);
  assert.equal(ws.getCell('B13').value, 'Lê Thị Thảo');
  assert.equal(ws.getCell('H13').value, '07h');

  const merges = ws.model.merges;
  assert.ok(merges.includes('A11:A12'));
  assert.ok(merges.includes('B11:B12'));
  assert.ok(merges.includes('C11:C12'));
  assert.ok(merges.includes('D11:D12'));
  assert.ok(merges.includes('E11:E12'));

  // Consolidated department total row (row 14): 8 + 4 + 3 + 7 = 22h
  assert.equal(ws.getCell('A14').value, 'Tổng cộng');
  assert.equal(ws.getCell('H14').value, '22h');
  assert.equal(ws.getCell('E14').value, '');
  assert.equal(ws.getCell('F14').value, '');
  assert.equal(ws.getCell('G14').value, '');
  assert.equal(ws.getCell('A15').value, 'Người lập bảng');
  assert.equal(ws.getCell('C15').value, 'Xác nhận');
  assert.equal(ws.getCell('F15').value, 'Thủ trưởng đơn vị');
  // Must NOT spawn duplicate C08-HD blocks below row 17 for daily mode
  assert.equal(ws.getCell('A25').value, null);
});

test('workContent cleanup strips stray parentheses, trailing từ, and summary duration tags cleanly', () => {
  const ctx = { reportDate: '2026-12-18', defaultDepartmentCode: 'ctch', defaultDepartmentName: 'Chấn thương chỉnh hình' };
  assert.equal(enrichOvertimeEntry({ staffName: 'A', time: 'khám PK :8h ( 7h-11h + 13h-17h )' }, ctx).workContent, 'khám PK');
  assert.equal(enrichOvertimeEntry({ staffName: 'A', time: 'MỔ KHX TỪ 19H - 22H' }, ctx).workContent, 'MỔ KHX');
  assert.equal(enrichOvertimeEntry({ staffName: 'A', time: 'Mổ Nối gân : Nguyễn đức Long ( 10h-12h' }, ctx).workContent, 'Mổ Nối gân : Nguyễn đức Long');
  assert.equal(enrichOvertimeEntry({ staffName: 'A', time: 'mổ viêm phúc mạc ruột thừa 2h (từ 11h - 13h)' }, ctx).workContent, 'mổ viêm phúc mạc ruột thừa');
  assert.equal(enrichOvertimeEntry({ staffName: 'A', time: '8 giờ : (7 giờ _ 11 giờ )(13 giờ _ 17 giờ' }, ctx).workContent, '');
  // Date "21.11-2h" must NOT misparse 21.11 as 21:11; should fall back to leading 4h cleanly
  const dateSafe = enrichOvertimeEntry({ staffName: 'Lê Thị Trang', time: '4h( Chuyển viện 22 21.11-2h 22.11)' }, ctx);
  assert.equal(dateSafe.hours, 4);
});
