```markdown
<div align="center">

<img src="client/public/logo.png" alt="Logo Trung Tâm Y Tế Khu Vực Bình Long" width="96" />

# HỆ THỐNG QUẢN LÝ & TRÌNH CHIẾU BÁO CÁO GIAO BAN NỘI VIỆN
### Trung Tâm Y Tế Khu Vực Bình Long — Sở Y Tế Tỉnh Bình Phước

*Giải pháp chuyển đổi số công tác giao ban chuyên môn hàng ngày (07:30 – 08:30), vận hành 100% trên hạ tầng mạng nội bộ (Local LAN), phục vụ 12 Khoa/Phòng và Phòng Kế Hoạch - Nghiệp Vụ.*

<p>
  <a href="https://github.com/UIBreaker/Hospital-Report-System">
    <img src="https://img.shields.io/badge/Version-2.2.2%20Local-10B981?style=for-the-badge" alt="Version 2.2.2 Local" />
  </a>
  <img src="https://img.shields.io/badge/Deploy-On--Premise%20LAN-DC2626?style=for-the-badge" alt="On-Premise LAN" />
  <a href="https://github.com/UIBreaker">
    <img src="https://img.shields.io/badge/Author-Nguyen%20Vu%20Nhat%20Nam-0F2C59?style=for-the-badge&logo=github&logoColor=white" alt="Author" />
  </a>
  <a href="https://zalo.me/0916337266">
    <img src="https://img.shields.io/badge/Zalo-0916.337.266-0068FF?style=for-the-badge&logo=zalo&logoColor=white" alt="Zalo Support" />
  </a>
</p>

<p>
  <a href="#-tổng-quan-hệ-thống">Tổng quan</a> •
  <a href="#-kiến-trúc--tính-năng-chính">Tính năng</a> •
  <a href="#-nền-tảng-công-nghệ">Công nghệ</a> •
  <a href="#-cài-đặt--vận-hành-windows">Cài đặt & Cập nhật</a> •
  <a href="#-bảo-mật--dữ-liệu">Bảo mật</a> •
  <a href="#-hỗ-trợ-kỹ-thuật">Hỗ trợ</a>
</p>

<br />

<img src="client/public/hospital.jpg" alt="Trung Tâm Y Tế Khu Vực Bình Long" width="100%" />

</div>

---

> [!IMPORTANT]
> **Triển khai nhanh trên Windows:** Xem hướng dẫn đầy đủ tại **[HUONG_DAN_WINDOWS.md](HUONG_DAN_WINDOWS.md)**.
> 1. Mở tệp `Khởi động.cmd` tại thư mục gốc.
> 2. Chọn **`[1] Setup`** (lần đầu cài đặt) → chọn **`[2] Chạy Báo Cáo Giao Ban`**.
> 3. Truy cập trong mạng LAN tại: **`https://giaoban-ttytbinhlong.local/`** *(sử dụng mDNS nội bộ và chứng chỉ CA do IT cài sẵn trên thiết bị)*.

> [!WARNING]
> **Lưu ý khi cập nhật máy chủ đang vận hành:** Luôn sao lưu bằng tùy chọn **`[3]`** trước khi cập nhật và **giữ nguyên** hai thư mục `build/` và `.lan-trial/`. Repository này chỉ chứa mã nguồn — không lưu trữ báo cáo, dữ liệu MySQL, mật khẩu hay chứng chỉ của máy chủ.

---

## 📋 Tổng Quan Hệ Thống

Tại **Trung Tâm Y Tế Khu Vực Bình Long**, phiên giao ban chuyên môn ca trực sáng (**07:30 – 08:30**) là hoạt động trọng yếu nhằm đánh giá tình hình cấp cứu, tiếp nhận bệnh nhân, ca diễn biến nặng, phẫu thuật khẩn cấp và tử vong trong 24 giờ qua.

Hệ thống được xây dựng chuyên biệt cho mạng Intranet bệnh viện nhằm thay thế hoàn toàn quy trình báo cáo thủ công:

| Tiêu chí | Quy trình cũ (Sổ sách / Excel rời) | Hệ thống Giao Ban Nội Viện (Local LAN) |
| :--- | :--- | :--- |
| **Tổng hợp số liệu** | Mất 45 – 60 phút mỗi sáng, dễ sai lệch giữa các tua trực | Tự động tổng hợp toàn viện **Real-time** từ 12 Khoa/Phòng |
| **Hình ảnh cận lâm sàng** | Không thể đính kèm X-quang, CT Scanner, siêu âm | Tải lên, nén tự động và lưu trực tiếp tại máy chủ nội bộ |
| **Kiểm soát dữ liệu** | Không có cơ chế khóa sổ chống chỉnh sửa hồi cứu | Ma trận theo dõi 12 khoa & **khóa sổ giao ban lúc 08:30** |
| **Trình chiếu & In ấn** | Ghép file thủ công, dễ vỡ bố cục khi in | Trình chiếu hội trường thông minh, xuất **Excel 3 Sheet** chuẩn BYT & **PDF A4** với 1 click |
| **Hạ tầng & Bảo mật** | Phụ thuộc trao đổi file thủ công | Vận hành **100% mạng LAN**, không phụ thuộc Internet, bảo vệ dữ liệu bệnh nhân |

---

## 🏗️ Kiến Trúc & Tính Năng Chính

```mermaid
flowchart LR
    Server["🖥️ Máy Chủ Nội Bộ<br/>TTYT Bình Long (LAN)"]

    subgraph Khoa["12 Khoa / Phòng Chuyên Môn"]
        B1["Biểu mẫu động & Tự động tính toán"]
        B2["4 nhóm ca bệnh & Ảnh cận lâm sàng"]
        B3["In phiếu giao ban khoa chuẩn A4"]
    end

    subgraph Admin["Phòng Kế Hoạch - Nghiệp Vụ"]
        C1["Ma trận 12 khoa & Khóa sổ 08:30"]
        C2["Trình chiếu hội trường (Auto-Scale)"]
        C3["Xuất Excel 3 Sheet BYT & PDF toàn viện"]
        C4["Giám sát ổ cứng & Sao lưu dữ liệu Local"]
        C5["Quản lý 185+ nhân sự & Phân quyền"]
    end

    Server --> Khoa
    Server --> Admin

```

### 1. Phân hệ 12 Khoa / Phòng Chuyên Môn

* **Biểu mẫu điện tử chuyên khoa:** Nhập liệu trực quan trên trình duyệt, tự động kiểm tra logic và tính tổng số liệu ca trực.
* **Quản lý 4 nhóm ca bệnh trọng điểm:** Ghi nhận chi tiết ca cấp cứu, diễn biến nặng, phẫu thuật khẩn cấp, tử vong kèm hình ảnh cận lâm sàng lưu trên ổ cứng máy chủ (`/uploads`).
* **In phiếu giao ban chuẩn A4:** Tự động căn chỉnh tỷ lệ, phân trang thông minh, không tràn viền hay cắt ngang dòng.

### 2. Phân hệ Phòng Kế Hoạch - Nghiệp Vụ (Admin)

* **Ma trận giám sát & Khóa sổ:** Theo dõi trạng thái nộp báo cáo của 12 khoa theo thời gian thực và khóa sổ chống chỉnh sửa sau 08:30.
* **Trình chiếu hội trường thông minh:** Chế độ toàn màn hình tối ưu cho máy chiếu/TV lớn với tính năng tự động căn chỉnh cỡ chữ (**Auto-Scale Font**).
* **Xuất báo cáo chuẩn hóa:** Tạo file **Excel 3 Sheet** chuẩn định dạng Bộ Y Tế và xuất **PDF tổng hợp toàn viện** trực tiếp trên máy trạm.
* **Quản trị nhân sự & Hệ thống:** Quản lý danh mục **185+ nhân sự**, phân quyền tài khoản theo từng khoa/phòng, theo dõi dung lượng đĩa và sao lưu CSDL định kỳ.

---

## 🛠️ Nền Tảng Công Nghệ

| Tầng hệ thống | Công nghệ | Chi tiết triển khai |
| --- | --- | --- |
| **Frontend Client** | `React 18.3` · `Vite 6` · `React Router v6` | SPA tải trang < 50ms trong mạng LAN; tách chunk (`React.lazy` + `Suspense`) giảm 65% dung lượng nạp ban đầu; đóng gói `React Icons` hoàn toàn offline. |
| **Xuất báo cáo** | `ExcelJS 4.4` · `html2pdf.js` · `jsPDF` | Xử lý xuất Excel 3 Sheet và in PDF A4 ngay trên máy trạm, không gây tải cho máy chủ nội bộ. |
| **Backend API** | `Node.js 20 LTS` · `Express 5` · `Multer` | Kiến trúc phân lớp (Controller – Service – Model – Middleware); tự động nén và lưu ảnh cục bộ theo tiêu chuẩn bảo mật y tế. |
| **Cơ sở dữ liệu** | `MySQL 8.4 Local` · `MySQL2 Pool` | Thiết kế chuẩn hóa 3NF, ràng buộc `ON DELETE CASCADE`, độ trễ truy vấn < 2ms, hỗ trợ sao lưu `.sql` định kỳ sang ổ dự phòng/NAS. |
| **Bảo mật** | `JWT` · `Bcrypt` · `Internal CA (HTTPS)` | Phân quyền đa tầng theo khoa/phòng, mã hóa mật khẩu một chiều (`salt rounds = 10`), mã hóa kết nối LAN qua HTTPS. |
| **Vận hành** | `PM2` · `Nginx Reverse Proxy` · `mDNS` | Chạy ngầm 24/7, tự động khôi phục khi mất điện, định tuyến tên miền nội bộ `giaoban-ttytbinhlong.local`. |

---

## 🚀 Cài Đặt & Vận Hành (Windows)

### Cài đặt mới lần đầu

1. Tải mã nguồn về máy chủ nội bộ.
2. Mở tệp **`Khởi động.cmd`** tại thư mục gốc.
3. Chọn **`[1] Setup`** để khởi tạo môi trường và cấu hình dịch vụ.
4. Chọn **`[2] Chạy Báo Cáo Giao Ban`** để khởi động hệ thống.
5. Truy cập từ trình duyệt trên các máy cùng mạng LAN:
```text
[https://giaoban-ttytbinhlong.local/](https://giaoban-ttytbinhlong.local/)

```



### Cập nhật phiên bản trên máy đang sử dụng

1. Mở **`Khởi động.cmd`** và chọn **`[3]`** để sao lưu toàn bộ dữ liệu hiện tại.
2. Cập nhật mã nguồn mới, **giữ nguyên** các thư mục `build/` và `.lan-trial/`.
3. Khởi động lại dịch vụ bằng tùy chọn **`[2]`**.

> Xem hướng dẫn chi tiết về cài đặt chứng chỉ CA, xử lý sự cố và cấu hình máy chủ tại **[HUONG_DAN_WINDOWS.md](https://www.google.com/search?q=HUONG_DAN_WINDOWS.md)**.

---

## 🔒 Bảo Mật & Dữ Liệu

* **Cô lập hoàn toàn trong mạng LAN:** Hệ thống không kết nối dịch vụ đám mây bên ngoài, đảm bảo an toàn thông tin bệnh nhân theo **Thông tư 54/BYT**.
* **Tách biệt mã nguồn và dữ liệu vận hành:** GitHub chỉ lưu mã nguồn; toàn bộ báo cáo, hình ảnh (`/uploads`), cơ sở dữ liệu MySQL, mật khẩu và chứng chỉ CA chỉ tồn tại trên máy chủ vật lý của bệnh viện.
* **Sao lưu chủ động:** Hỗ trợ sao lưu nhanh qua menu `[3]` và xuất file `.sql` sang ổ đĩa dự phòng/NAS nội bộ.

---

## 📞 Hỗ Trợ Kỹ Thuật

| Thông tin | Chi tiết |
| --- | --- |
| **Tác giả phát triển** | Nguyễn Vũ Nhật Nam ([@UIBreaker](https://github.com/UIBreaker)) |
| **Hỗ trợ kỹ thuật (Zalo)** | [0916.337.266](https://zalo.me/0916337266) |
| **Đơn vị triển khai** | Trung Tâm Y Tế Khu Vực Bình Long — Sở Y Tế Tỉnh Bình Phước |

---
