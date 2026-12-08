<p align="center">
  <img src="client/public/logo.png" alt="Logo Trung tâm Y tế Khu vực Bình Long" width="88">
</p>

<h1 align="center">Báo cáo giao ban Bình Long</h1>

<p align="center">
  Trung tâm Y tế Khu vực Bình Long<br>
  <strong>Bản cài nội bộ trên Windows</strong>
</p>

<p align="center">
  <a href="#cài-đặt">Cài đặt</a> ·
  <a href="#sử-dụng">Sử dụng</a> ·
  <a href="#sao-lưu-và-khôi-phục">Sao lưu</a> ·
  <a href="#xử-lý-sự-cố">Xử lý sự cố</a>
</p>

---

Các khoa nộp báo cáo trực theo ngày. Phòng Kế hoạch Nghiệp vụ (KHNV) theo dõi tiến độ nộp, tổng hợp số liệu và trình chiếu giao ban. Một máy Windows chạy ứng dụng và lưu dữ liệu. Máy tính, điện thoại của các khoa truy cập qua trình duyệt trong cùng mạng nội bộ (LAN).

## Cài đặt

**Yêu cầu** — Windows 64-bit, mạng nội bộ và Internet trong lần đầu để tải các gói cài đặt còn thiếu.

1. **Giải nén** toàn bộ mã nguồn trên máy chủ. Kết nối máy vào Wi-Fi hoặc Ethernet mà các khoa sẽ dùng.
2. **Cài đặt** bằng cách bấm đúp `Khởi động.cmd`, nhập **1** rồi nhấn Enter. Nếu Windows hỏi quyền cài Microsoft Visual C++ cho MySQL, xác nhận để tiếp tục. Chờ thông báo **Setup thành công** hoặc **Máy này đã Setup Giao ban**.
3. **Khởi động** bằng cách quay lại menu, nhập **2** rồi nhấn Enter. Chọn đúng mạng nếu có nhiều lựa chọn. Chọn **Yes** nếu Windows hỏi quyền mở cổng TCP 3019 cho thiết bị cùng mạng.
4. **Mở trang** khi thấy **Web HTTPS đã sẵn sàng**. Gửi địa chỉ hiển thị cho các khoa, ví dụ `https://192.168.1.9:3019/`. Dịch vụ tiếp tục chạy nền sau khi đóng cửa sổ khởi động.

Mục **[2]** hiện IP và địa chỉ MAC của mạng đã chọn để tra cứu khi cần. Tên `.local` được phát lại theo IP hiện tại mỗi khi khởi động dịch vụ.

### Tên Giao ban dễ nhớ trong LAN

Chọn **[2] Chạy Báo Cáo Giao Ban** để mở **https://giaoban-ttytbinhlong.local/**. Máy chủ phát tên bằng mDNS trên card Wi-Fi hoặc Ethernet đã chọn. Thiết bị cùng mạng có hỗ trợ mDNS có thể tự tìm IP của máy chủ mà không cấu hình DNS trên router. Máy chủ cần duy trì cùng card mạng và IP trong phiên chạy; sau khi đổi mạng hoặc IP, tắt dịch vụ và chọn [2] để phát lại địa chỉ mới.

Màn hình [2] hiển thị bốn bước ngắn, loại kết nối **Wi-Fi/Ethernet**, tên mạng nếu Windows đọc được và IP hiện tại. Loại kết nối lấy từ loại card mạng thực tế, kể cả khi card đã đổi tên. Nếu có nhiều mạng nội bộ đang kết nối, chọn mạng mà các khoa dùng. Khi sẵn sàng, màn hình hiện link Giao ban, link IP dự phòng và QR cài chứng chỉ; chi tiết kỹ thuật lưu trong nhật ký, mở bằng **Xem nhật ký** ở logo cạnh đồng hồ.

Lần đầu Windows hỏi quyền mở HTTPS TCP 443/3019 và mDNS UDP 5353 cho chương trình Node.js trên mạng nội bộ. Với bản cài đã có từ trước, [2] bổ sung thư viện mDNS nếu thiếu, cần Internet trong lượt cập nhật này. Sau khi chuẩn bị đủ thư viện, các lượt chạy dùng LAN.

Chỉ chạy một máy chủ Giao ban với tên này trong cùng mạng. Nếu phát hiện trùng tên, chương trình dừng và báo lỗi. Dùng biểu tượng Giao ban để tắt dịch vụ đúng cách, máy chủ gửi thông báo thu hồi tên mDNS.

HTTPS dùng CA nội bộ của máy chủ. Điện thoại và máy tính cần tin cậy CA theo hướng dẫn bên dưới để tránh cảnh báo chứng chỉ. Nếu Wi-Fi chặn multicast, các máy ở VLAN khác hoặc thiết bị không hỗ trợ mDNS, dùng link IP cổng 3019 được hiển thị trong terminal. Việc thử trên chính máy chủ xác nhận phát tên và mở trang; khả năng truy cập từ điện thoại thực tế cần kiểm tra trên thiết bị đó.

### Cập nhật mã nguồn trên máy đã có dữ liệu

1. Chọn **[3] Sao lưu dữ liệu**, rồi **Tắt dịch vụ** từ logo cạnh đồng hồ trước khi cập nhật.
2. Tải mã nguồn mới và chép đè vào thư mục dự án cũ. Giữ nguyên `build/` và `.lan-trial/`.
3. Chọn **[1] Setup dự án**. Setup so sánh nội dung tệp, cập nhật giao diện/API và dựng lại giao diện khi mã có thay đổi; giữ nguyên cấu hình DB, dữ liệu và CA. Nếu thư viện không đổi và đã đủ, bước dựng giao diện dùng thư viện sẵn có.
4. Chờ Setup thành công, chọn **[2]** rồi tải lại trang trên các máy khoa. Nếu cập nhật bị gián đoạn, chạy lại **[1]** để hoàn tất trước khi chọn [2].

### Quên mật khẩu qua SĐT Zalo

Tại trang đăng nhập, chọn **Quên mật khẩu**, nhập tên đăng nhập và SĐT Zalo rồi gửi yêu cầu. Số di động Việt Nam gồm 10 chữ số; có thể nhập đầu số +84 và khoảng trắng. Số này được lưu riêng theo yêu cầu cấp lại, giữ nguyên số điện thoại trong hồ sơ tài khoản.

Admin mở **Quản lý tài khoản → Yêu cầu cấp lại mật khẩu**, xem tài khoản cùng cột **Liên hệ Zalo** và bấm **Sao chép** để tìm, trao đổi trực tiếp trên Zalo. Nếu trình duyệt chặn clipboard, ô số sẽ được chọn sẵn để nhấn Ctrl+C. Yêu cầu cũ chưa có số vẫn được hiển thị. Khi mật khẩu được cấp lại hoặc đổi thành công, yêu cầu cùng số liên hệ được xóa khỏi mục chờ xử lý.

### Đăng nhập lần đầu

Bản cài mới tạo kho báo cáo trống, 12 tài khoản khoa và tài khoản quản trị **`Khnv`**. Lấy thông tin đăng nhập ban đầu tại `build\restore-ops\.lan-trial\ops-logins.json` trên máy chủ. Chỉ gửi cho mỗi khoa thông tin của tài khoản được cấp.

### Mở từ thiết bị của khoa

Để trình duyệt tin cậy HTTPS, dùng chứng chỉ công khai lấy từ **máy chủ Giao ban** qua kênh nội bộ do IT quản lý.

| Thiết bị | Tệp trong `build/restore-ops/` | Cách dùng |
| --- | --- | --- |
| Máy chủ Windows | `giao-ban-lan-ca.cer` | Xác nhận tin cậy nếu Windows hỏi lúc khởi động lần đầu. |
| Máy Windows khác | `giao-ban-lan-ca.cer` | Nhờ IT cài vào kho **Trusted Root Certification Authorities**. |
| Android | `giao-ban-lan-ca.cer` | Cài dưới dạng chứng chỉ CA trong phần cài đặt bảo mật của thiết bị. |
| iPhone | `giao-ban-lan.mobileconfig` | Cài hồ sơ, sau đó bật tin cậy hoàn toàn cho CA Giao ban trong **Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận**. |

Sau khi cài chứng chỉ, mở địa chỉ HTTPS mà máy chủ hiển thị. Nếu IP máy chủ đổi, chọn **[2] Chạy Báo Cáo Giao Ban** và gửi địa chỉ mới. Các thiết bị đã tin cậy CA của máy chủ này tiếp tục dùng chứng chỉ đã cài.

**Quét QR trên Android/iPhone:** khi chọn **[2]**, terminal hiện QR và link `http://<IP-LAN>:3020/`. Điện thoại cùng LAN quét QR bằng Camera hoặc Google Lens, mở trang bằng Chrome/Safari, chọn **Tải chứng chỉ Android** hoặc **Tải hồ sơ iPhone** rồi làm theo hướng dẫn. Trên iPhone cần bật tin cậy hoàn toàn cho CA sau khi cài hồ sơ. Đối chiếu SHA-256 trên trang với terminal máy chủ trước khi cài. Trang HTTP cổng 3020 chỉ phục vụ CA công khai, hồ sơ iPhone, QR và hướng dẫn, không có đăng nhập hoặc API báo cáo. Báo cáo tiếp tục dùng HTTPS `.local`. Trang tải chỉ mở trên IP LAN đã chọn, tường lửa giới hạn cùng subnet và tự dừng cùng dịch vụ Giao ban. QR được tạo tại máy, không cần Internet lúc sử dụng.

**Cài nhanh trên máy Windows của khoa:** chạy **[2]** trên máy chủ, chép riêng `Cai chung chi Giao ban.cmd` trong bộ chứng chỉ sang máy khoa rồi bấm đúp. Tệp đã chứa CA công khai của máy chủ, không cần cài dự án trên máy khoa. Windows có thể hỏi xác nhận cài CA. Trình cài báo nếu đã cài và tự mở trang sau khi xác minh HTTPS. CA được cài cho tài khoản Windows đang sử dụng.

Mục **[2]** xuất thư mục `build/restore-ops/chung-chi-thiet-bi-<mã CA>/` để IT cài trước cho thiết bị. Thư mục có chứng chỉ CA công khai `.cer`, hồ sơ iPhone `.mobileconfig` và `HUONG-DAN-IT.txt` kèm SHA-256. Lấy bộ này từ đúng máy chủ thực tế ở cơ quan. IT có thể cài CA một lần cho Windows/Android/iPhone, hoặc phân phối qua Group Policy và MDM khi đã có các hệ thống đó. Trên Android có hồ sơ công việc, cần kiểm tra trình duyệt thuộc phạm vi nhận CA.

### Dừng hoặc mở lại

- **Mở trang** bằng cách bấm đúp biểu tượng Giao ban cạnh đồng hồ Windows hoặc trong mục **^**.
- **Dừng dịch vụ** bằng cách bấm chuột phải vào biểu tượng, chọn **Tắt dịch vụ** rồi xác nhận.
- **Chạy lại** bằng cách chọn **[2] Chạy Báo Cáo Giao Ban** trong `Khởi động.cmd`.
- Khi dừng, web đóng cả hai cổng HTTPS và cho các kết nối còn mở tối đa 5 giây để kết thúc. Nếu chọn [2] ngay sau khi tắt, trình chạy sẽ đợi web cũ đóng cổng trước khi khởi động lại.

Logo Giao ban cạnh đồng hồ có màu khi dịch vụ chạy, chuyển đen trắng khi đang tắt hoặc đã dừng. Nhấp phải logo để mở trang, tắt dịch vụ, mở bộ chứng chỉ hoặc xem nhật ký khởi động. Sau khi cập nhật mã nguồn, chọn [2] để tự nạp lại biểu tượng cũ của đúng thư mục dự án.

Terminal hiển thị tiến độ theo bước, vòng chờ và thời gian thực. Địa chỉ truy cập cùng QR được giữ trên màn hình; thông tin kỹ thuật chuyển vào `build/restore-ops/.lan-trial/launcher-ui.log`. Chi tiết cài thư viện nằm trong `build/restore-ops/setup-tools.log`. Khi lỗi, terminal vẫn nêu bước đang thực hiện và thông báo lỗi.

## Sử dụng

### Tài khoản khoa

1. Đăng nhập và chọn đúng ngày trực.
2. Điền số liệu theo biểu mẫu của khoa. Thêm ca chuyển viện, phẫu thuật, ca nặng, tử vong và ảnh minh họa khi có mục tương ứng.
3. Kiểm tra số liệu, bấm **Nộp báo cáo giao ban ngay** rồi chọn **Đồng ý & Nộp báo cáo**. Có thể xem lại hoặc xuất PDF từ màn hình báo cáo.

### Tài khoản KHNV

1. Chọn ngày giao ban và kiểm tra khoa nào đã nộp.
2. Mở **Trình chiếu giao ban** để trình bày các báo cáo đã nộp của ngày đã chọn.
3. Dùng **Số liệu thống kê** để xem số liệu theo kỳ, **Lịch sử nộp báo cáo** để tra cứu và **Tổng hợp dữ liệu** để xem kho lưu trữ. Trang quản trị cũng hỗ trợ khóa sổ và quản lý tài khoản, nhân sự, biểu mẫu.

## Sao lưu và khôi phục

### Sao lưu toàn bộ dữ liệu

1. Mở `Khởi động.cmd`, chọn **[3] Sao lưu dữ liệu** và chọn nơi lưu tệp `.giaoban` bên ngoài `build\restore-ops`.
2. Đặt mật khẩu từ 12 đến 256 ký tự. Nếu dịch vụ đang chạy, xác nhận dừng để MySQL ghi xong dữ liệu trước khi sao lưu.
3. Chờ thông báo **Đã tạo bản sao lưu**. Chọn **[2] Chạy Báo Cáo Giao Ban** để mở lại dịch vụ. Giữ tệp và mật khẩu ở hai nơi riêng.

### Nhập bản sao lưu trên máy đích

1. Mở `Khởi động.cmd` và chọn **[1] Setup dự án** trên máy đích. Hai máy cần dùng cùng phiên bản MySQL.
2. Chọn **[4] Nhập bản sao lưu**, chọn tệp `.giaoban` và nhập mật khẩu.
3. Gõ **C** để xác nhận. Thao tác dừng dịch vụ và **thay toàn bộ dữ liệu đang dùng** bằng bản sao lưu sau khi kiểm tra MySQL. Dữ liệu cũ được giữ tại `build\restore-ops\.lan-trial-before-restore-*`.
4. Chọn **[2] Chạy Báo Cáo Giao Ban**, đăng nhập bằng tài khoản của bản sao lưu rồi mở thử báo cáo và ảnh của một ngày đã nộp.

| Phạm vi | Định dạng | Nơi nhập |
| --- | --- | --- |
| Toàn bộ tài khoản, báo cáo và ảnh trong MySQL | `.giaoban` có mã hóa | **[4] Nhập bản sao lưu** trong `Khởi động.cmd` |
| Báo cáo của một ngày | `.zip` | **Tổng hợp dữ liệu → Nạp báo cáo** trên bản cổng 3019 |

Giữ dữ liệu bệnh nhân, tệp sao lưu và thông tin đăng nhập trong kênh lưu trữ nội bộ được phép. GitHub chỉ dùng để lưu mã nguồn.

## Xử lý sự cố

| Hiện tượng | Kiểm tra |
| --- | --- |
| Setup báo thiếu thư viện hoặc MySQL | Kiểm tra Internet và bước báo lỗi, sau đó chọn lại **[1] Setup dự án**. |
| Máy chủ mở được, máy khoa không mở được | Kiểm tra IP hiện tại, mạng Wi-Fi/Ethernet đã chọn và cổng TCP 3019. Nhờ IT kiểm tra tường lửa, VLAN hoặc chế độ cách ly thiết bị trên Wi-Fi nếu cần. |
| Trình duyệt báo lỗi chứng chỉ | Dùng đúng địa chỉ HTTPS đang hiển thị và cài chứng chỉ công khai của máy chủ theo hướng dẫn ở trên. |
| Không thấy báo cáo trên trình chiếu | Kiểm tra ngày đã chọn và trạng thái **Đã nộp** của báo cáo. |
| Dịch vụ chưa mở được | Xem `mysql.log`, `launcher-web.log` và `launcher-errors.log` trong `build\restore-ops\.lan-trial`. |

## Dành cho người phát triển

Express phục vụ giao diện React đã build bằng Vite và API trên cùng địa chỉ. Báo cáo, tài khoản và ảnh đính kèm được lưu trong MySQL trên máy chủ.

| Thành phần | Bản cài Windows |
| --- | --- |
| Giao diện và API | React, Vite, Node.js 24, Express · HTTPS cổng `3019` |
| Cơ sở dữ liệu | MySQL Community 8.4.13 · `127.0.0.1:33319` |

| Thư mục | Nội dung |
| --- | --- |
| [`client/`](client/) | Giao diện đăng nhập, nhập báo cáo, quản trị và trình chiếu. |
| [`server/`](server/) | API, xác thực, truy vấn dữ liệu và xử lý báo cáo. |
| [`database/`](database/) | Schema MySQL ban đầu. |
| [`lan-trial/`](lan-trial/) | Script chạy LAN, SQL bổ sung, dữ liệu mẫu và kiểm thử. |
| [`lan-trial/operations/`](lan-trial/operations/) | Cấu hình và trình chạy của bản cài Windows cổng 3019. |
| `build/restore-ops/` | Bản chạy và dữ liệu cổng 3019 do Setup chuẩn bị trên máy. |

<details>
<summary>Chạy bản thử HTTP cổng 3017 với dữ liệu mô phỏng</summary>

Bản thử dùng thư mục `.lan-trial` ở gốc dự án và MySQL riêng tại `127.0.0.1:33317`. Cài Node.js 24 và giải nén gói MySQL Community 8.4.13 cho Windows vào `.lan-trial\mysql-8.4.13-winx64`. Mở PowerShell tại thư mục gốc.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd --prefix client ci --ignore-scripts
npm.cmd run build

# Khởi tạo một lần với MySQL dành riêng cho bản thử.
$mysqld = Join-Path $PWD '.lan-trial\mysql-8.4.13-winx64\bin\mysqld.exe'
node .\lan-trial\run.cjs init $mysqld

Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceAlias, IPAddress
$lanIp = '192.168.1.9' # Đổi thành IPv4 thực tế của máy.
npm.cmd start -- $lanIp
```

Giữ cửa sổ chạy dịch vụ mở và vào `http://192.168.1.9:3017/` theo IP thực tế. Xem ngày mẫu và mật khẩu của `lan.noi`, `lan.nhi` và `lan.khnv` trong `.lan-trial\test-accounts.json`. Ngày mẫu có báo cáo nháp của Khoa Nội và báo cáo đã nộp của Khoa Nhi.

Mở PowerShell thứ hai tại thư mục gốc để kiểm tra, bổ sung dữ liệu mẫu còn thiếu hoặc dừng dịch vụ.

```powershell
node .\lan-trial\run.cjs check
node .\lan-trial\run.cjs seed
node .\lan-trial\run.cjs stop
```

Để chuyển bản thử sang máy khác, dừng dịch vụ rồi sao chép cả thư mục `.lan-trial` qua nơi lưu trữ riêng. Trên máy mới, cài Node.js 24, giải nén mã nguồn vào thư mục chưa có dữ liệu thử rồi chạy lệnh sau và chọn thư mục sao lưu.

```powershell
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File .\lan-trial\launch.ps1
```

</details>

<details>
<summary>Kiểm thử bản 3017 bằng Playwright</summary>

Chạy khi bản thử 3017 đang mở. Dùng một ngày thử khác ngày mẫu và chưa có báo cáo cần giữ. Thay địa chỉ IP và ngày trong ví dụ dưới đây bằng thông tin của máy thử.

```powershell
npx.cmd playwright install chromium
npm.cmd test -- flow 192.168.1.9 2026-11-23

# Dừng rồi mở lại bản thử 3017, sau đó chạy với cùng IP và ngày.
npm.cmd test -- persist 192.168.1.9 2026-11-23
```

`flow` thử đăng nhập, nộp báo cáo kèm ảnh, xem trạng thái và trình chiếu. `persist` kiểm tra báo cáo và ảnh sau khi khởi động lại. Nhật ký MySQL và ảnh kiểm thử nằm trong `.lan-trial/`.

Khi kiểm tra tại nơi sử dụng, dùng thêm một máy tính hoặc điện thoại cùng LAN. Ngắt Internet trong khi giữ mạng nội bộ, mở mới trang và thử nộp báo cáo mô phỏng rồi mở trình chiếu bằng tài khoản KHNV.

</details>

## Hỗ trợ

Phát triển bởi **Nguyễn Vũ Nhật Nam**. [Liên hệ hỗ trợ qua Zalo](https://zalo.me/0916337266)
