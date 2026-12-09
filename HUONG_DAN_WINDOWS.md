# Vận hành Giao ban Windows LAN 24/7

Node.js phục vụ HTTPS trực tiếp tại **https://giaoban-ttytbinhlong.local/**, không dùng Nginx. Một watchdog giám sát MySQL và web riêng; Windows Task Scheduler chạy watchdog bằng **SYSTEM / AtStartup**, không cần đăng nhập Windows.

## 1. Chuẩn bị và cài đặt

Yêu cầu: Windows 64-bit, PowerShell 5.1/.NET Framework 4.8, Node.js 24, MySQL Community 8.4 và Visual C++ runtime phù hợp. Máy chủ cần IP LAN ổn định, tắt sleep/hibernate và được cấp nguồn liên tục. Internet chỉ cần khi chuẩn bị các gói còn thiếu; có thể chuyển bộ cài, `node_modules` và bản build qua phương tiện nội bộ.

Mở **PowerShell bằng Run as Administrator** tại thư mục repository. Chuẩn bị thư viện và giao diện:

```powershell
npm.cmd ci --ignore-scripts
npm.cmd --prefix client ci --ignore-scripts
npm.cmd run build
```

Cài dịch vụ, thay đường dẫn MySQL và IP bằng giá trị thực tế:

```powershell
.\lan-trial\operations\Install-WindowsService.ps1 `
  -ApplicationDirectory $PWD.Path `
  -DataDirectory 'C:\BaoCaoGiaoBan_Data' `
  -Mysqld 'C:\Installers\mysql-8.4.13-winx64\bin\mysqld.exe' `
  -LanIp '192.168.1.9'
```

Installer tạo DB trống nếu chưa có dữ liệu, sao chép Node/MySQL vào thư mục dữ liệu, tạo CA/key có thể phục hồi, mở firewall trên card LAN đã chọn và đăng ký/bật tác vụ **`BaoCaoGiaoBan-24x7`**. Mật khẩu ban đầu nằm trong `C:\BaoCaoGiaoBan_Data\ops-logins.json`; chỉ cấp đúng tài khoản cho từng khoa.

`GIAOBAN_DATA_DIR` hoặc `-DataDirectory` cho phép chọn thư mục khác. **Dùng đường dẫn ASCII ngắn, trên ổ cục bộ, ngoài repo/build**, ví dụ `D:\GiaoBan_Data`; không dùng thư mục tên có dấu cho datadir MySQL Windows. Các tác vụ ghi nhớ đường dẫn được truyền khi cài; đổi biến môi trường tương tác không tự thay đường dẫn của tác vụ đã cài. Đích backup có thể dùng Unicode/UNC.

Kiểm tra trước mà không cài tác vụ:

```powershell
.\lan-trial\operations\Install-WindowsService.ps1 -DataDirectory 'C:\BaoCaoGiaoBan_Data' -PlanOnly
```

### Chuyển từ bản Windows cũ trong `build/restore-ops`

1. Tắt đúng dịch vụ cũ bằng menu/biểu tượng của bản cũ, giữ nguyên thư mục cũ.
2. Chạy installer mới từ repository đã cập nhật. Nó nhận diện dữ liệu cũ cổng 33319, **sao chép** sang thư mục dữ liệu mới; không lấy DB thử cổng 33317 và không xóa bản cũ.
3. Nếu báo **Legacy CA has no exportable signing key**, CA cũ được tạo với khóa không xuất được. Giữ bản cũ và phối hợp IT phân phối CA mới; chạy lại installer với `-RotateLegacyCa` để xác nhận thay CA. Không dùng cờ này nếu chỉ đang cập nhật thông thường.
4. Mở báo cáo, ảnh và kiểm tra tài khoản trên bản mới. Sau khi đã có backup mới và restore thử đạt, IT mới lưu trữ/thu hồi bản dữ liệu cũ.

Không chép `mysql-data` khi MySQL đang chạy.

## 2. Dữ liệu, HTTPS và truy cập

Tất cả dữ liệu bền vững nằm dưới thư mục dữ liệu:

```text
C:\BaoCaoGiaoBan_Data\
  mysql-data\                 DB, báo cáo, ảnh và nhật ký nghiệp vụ
  config.json                 thông tin kết nối/JWT sinh tự động
  office-tls\                 ca.pfx, server.pfx, passphrase.txt, hostname.txt
  giao-ban-lan-ca.cer          CA công khai để phân phối
  giao-ban-lan.mobileconfig    hồ sơ CA iPhone
  logs\                       log xoay vòng
  backups\                    đích sao lưu mặc định
  tools\                      Node/MySQL dùng bởi SYSTEM
  service.json                card/IP LAN đã chọn
  backup-status.json          kết quả backup gần nhất
```

Thư mục được giới hạn ACL cho tài khoản cài đặt, SYSTEM và Administrators. **Không chia sẻ toàn bộ thư mục này cho khoa**: PFX, passphrase, config và backup có dữ liệu nhạy cảm. Chỉ phân phối `.cer`, hồ sơ `.mobileconfig` hoặc bộ cài CA công khai qua kênh IT xác minh.

CA không phụ thuộc kho chứng chỉ riêng của người cài. Watchdog chọn IP theo card đã cấu hình khi khởi động web. Web kiểm tra chứng chỉ mỗi 24 giờ, gia hạn khi còn dưới 14 ngày và nạp lại TLS mà không ngắt dịch vụ. Khi CA hết hạn cần thay CA và phân phối lại niềm tin. Giữ IP bằng DHCP reservation; nếu đổi IP khi web đang chạy, khởi động lại dịch vụ có kiểm soát. mDNS chỉ hoạt động giữa các thiết bị/VLAN cho phép multicast; URL IP cổng 3019 là dự phòng.

`git pull`, `npm run build` và cập nhật source không có đường dẫn ghi/xóa datadir hoặc khóa HTTPS. **Không đặt thư mục dữ liệu bên trong repo/build.** Cập nhật backend cần cửa sổ bảo trì: dừng watchdog, cập nhật/build, chạy lại installer nếu đổi vị trí code/cấu hình, rồi bật tác vụ.

## 3. Xem trạng thái, dừng và khởi động lại

```powershell
.\lan-trial\operations\Get-OperationsStatus.ps1 -DataDirectory 'C:\BaoCaoGiaoBan_Data'
Get-ScheduledTask -TaskName 'BaoCaoGiaoBan-24x7'
Get-Content 'C:\BaoCaoGiaoBan_Data\logs\watchdog.log' -Tail 30
```

`GET /api/health` trả **200** khi App và `SELECT 1` đều thành công, **503** khi DB lỗi/bận/hết thời gian chờ; không trả thông tin kết nối. Truy vấn có deadline 15 giây, chờ pool tối đa 3 giây, health query 2 giây; frontend chờ tối đa 25 giây.

Dừng có kiểm soát bằng PowerShell quản trị (đặt đúng thư mục dữ liệu):

```powershell
$env:GIAOBAN_DATA_DIR = 'C:\BaoCaoGiaoBan_Data'
& "$env:GIAOBAN_DATA_DIR\tools\node\node.exe" .\lan-trial\operations\run.cjs stop
Start-ScheduledTask -TaskName 'BaoCaoGiaoBan-24x7'
```

Watchdog từ chối instance thứ hai bằng khóa TCP loopback, kiểm tra UUID/datadir MySQL trước khi nhận lại một DB còn sống, và khóa riêng cho web. Crash MySQL không buộc web thoát; health chuyển 503 rồi trở lại 200 khi DB phục hồi. Backoff tăng tới 60 giây; sau 10 lỗi liên tiếp nghỉ 15 phút rồi thử lại. Tác vụ Windows khởi động lại watchdog nếu chính watchdog lỗi.

Log web/error/MySQL/watchdog/backup có giới hạn **10 MiB mỗi tệp, tối đa 14 tệp cho mỗi loại** (gồm tệp hiện tại). Không xoay/xóa redo log hoặc tệp dữ liệu InnoDB bằng script.

## 4. Hot backup hằng ngày

Cài lịch mặc định **23:00 giờ Việt Nam (+07:00)**, giữ 30 ngày sau lần backup mới thành công:

```powershell
.\lan-trial\operations\Install-BackupSchedule.ps1 `
  -DataDirectory 'C:\BaoCaoGiaoBan_Data' `
  -Destination 'D:\GiaoBan_Backup' -At '23:00'
Start-ScheduledTask -TaskName 'BaoCaoGiaoBan-Backup'
```

Nhập mật khẩu 12–256 ký tự và giữ một bản phục hồi riêng. Mật khẩu dùng bởi tác vụ được bảo vệ bằng **DPAPI LocalMachine + ACL**, không đặt trên command line. Gói `.giaoban` dùng AES-256-GCM; có SQL toàn bộ DB, tài khoản nghiệp vụ, ảnh trong DB, config, CA/private key máy chủ và manifest hash. `mysqldump --single-transaction` cho phép tiếp tục ghi dữ liệu; khóa backup của MySQL chỉ ngăn DDL trong lúc dump, không dừng web/MySQL. Tất cả bảng ứng dụng phải là InnoDB.

Đích NAS dùng UNC, không dùng ổ đĩa map theo phiên đăng nhập:

```powershell
.\lan-trial\operations\Install-BackupSchedule.ps1 `
  -Destination '\\NAS\GiaoBanBackup' -At '12:30' `
  -NasCredential (Get-Credential)
```

Có thể bỏ `-NasCredential` nếu NAS/domain đã cấp quyền cho tài khoản máy chủ chạy SYSTEM (`DOMAIN\SERVER$`). Nếu truyền credential, thông tin SMB cũng được lưu bằng DPAPI + ACL và chỉ dựng kết nối trong phiên tác vụ.

Kiểm tra **thật** sau khi tạo lịch:

```powershell
Get-ScheduledTaskInfo -TaskName 'BaoCaoGiaoBan-Backup'
Get-Content 'C:\BaoCaoGiaoBan_Data\backup-status.json'
Get-Content 'C:\BaoCaoGiaoBan_Data\logs\backup.log' -Tail 20
```

Phải thấy `status=success`, file backup mới và `LastTaskResult=0`. Lỗi dump, NAS, mã hóa hoặc đĩa đầy trả mã thoát khác 0 và ghi trạng thái lỗi. Không xóa bản tốt cũ khi backup mới thất bại. Log không thay thế giám sát của IT: cần kiểm tra lần backup thành công gần nhất và diễn tập phục hồi định kỳ.

Backup thủ công không dừng dịch vụ: dùng mục [3] trong `Khởi động.cmd`, hoặc gọi `backup-operations.ps1 -Action create -DataDirectory ... -Destination ...`.

## 5. Khôi phục khi đổi máy

1. Chuẩn bị cùng source/version, thư viện, build, Node và MySQL Community 8.4 trên máy đích. Không bật watchdog trên máy đích trước khi restore.
2. Chuyển `.giaoban` và nhập mật khẩu đã giữ riêng. DPAPI của máy cũ không dùng để lấy mật khẩu trên máy mới.
3. Trong PowerShell quản trị:

```powershell
.\lan-trial\backup-operations.ps1 -Action restore `
  -ApplicationDirectory $PWD.Path -DataDirectory 'C:\BaoCaoGiaoBan_Data' `
  -BackupFile 'D:\Backup\GiaoBan-....giaoban' `
  -Mysqld 'C:\Installers\mysql-8.4.13-winx64\bin\mysqld.exe'
```

Restore yêu cầu watchdog/MySQL cũ đã dừng. Script kiểm tra mã hóa, đường dẫn và hash, dựng MySQL ứng viên để import/đọc lại trước khi chuyển sang dữ liệu khôi phục. Bản đang có được giữ trong `recovery-before-*`; khi chuyển tệp lỗi, script quay lại vị trí cũ. Đảm bảo đủ dung lượng cho SQL giải nén, DB ứng viên và bản DB cũ.

4. Chạy `Install-WindowsService.ps1` với IP/card của máy đích; CA/key từ backup được giữ, không dùng `-RotateLegacyCa`. Kiểm tra HTTPS bằng CA cũ, đăng nhập, mở báo cáo và ảnh; phiên JWT cũ bị thu hồi.
5. Cài lại lịch backup trên máy mới và thử backup/restore. Sau nghiệm thu, IT có thể lưu trữ bản `recovery-before-*`; script không tự xóa bản DB cũ này.

Định dạng hot backup mới là **format 2**. Các gói cold backup format 1 cũ cần công cụ phiên bản cũ để khôi phục vào bản cũ, sau đó di chuyển dữ liệu bằng quy trình nâng cấp ở trên; không đổi đuôi tệp để nạp trực tiếp.

## 6. Kiểm thử và nghiệm thu tại cơ quan

```powershell
npm.cmd run test:unit
npm.cmd run build
node .\lan-trial\operations\integration.cjs 'C:\Installers\mysql-8.4.13-winx64\bin\mysqld.exe' 'D:\GiaoBan_Test'
```

Integration tạo **thư mục mới riêng**, kiểm tra cổng trống rồi chạy DB giả; thử health 200/503, crash Node/MySQL, chống instance trùng, hot backup khi vẫn ghi DB, restore và HTTPS bằng CA gốc. Không chạy trên thư mục dữ liệu thật. Máy thử cần đủ đĩa và cổng 3019/33319–33322 trống.

Trước Go-Live, IT phải reboot máy chủ để xác nhận tác vụ SYSTEM chạy trước khi đăng nhập, thử từ thiết bị khoa khi ngắt WAN, kiểm tra NAS dưới tài khoản tác vụ, và đo tải đồng thời 12 khoa. Các bước này xác minh phần cứng, tài khoản Windows và mạng thực tế, không thể thay bằng unit test.
