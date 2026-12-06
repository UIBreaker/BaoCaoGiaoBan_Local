> **Cài đặt và cập nhật bản Windows:** xem [Hướng dẫn Windows](HUONG_DAN_WINDOWS.md).
> Mở `Khởi động.cmd`, chọn **[1] Setup** rồi **[2] Chạy Báo Cáo Giao Ban**. Địa chỉ LAN hiện tại là **https://giaoban-ttytbinhlong.local/**, dùng mDNS trên cùng mạng và CA nội bộ do IT cài trước cho thiết bị.
> Khi cập nhật máy đã sử dụng, sao lưu bằng **[3]** trước và giữ nguyên các thư mục `build/` và `.lan-trial/`. GitHub chỉ chứa mã nguồn, không chứa báo cáo, dữ liệu MySQL, mật khẩu hoặc chứng chỉ của máy chủ.

<div align="center">

<img src="client/public/hospital.jpg" alt="Trung Tâm Y Tế Khu Vực Bình Long" width="100%" style="max-height: 420px; object-fit: cover; border-radius: 14px; box-shadow: 0 8px 30px rgba(0,0,0,0.25);" />

<br/><br/>

<img src="client/public/logo.png" alt="Logo TTYT Bình Long" width="100px" height="100px" style="filter: drop-shadow(0 4px 10px rgba(0,0,0,0.15));" />

# 🏥 HỆ THỐNG QUẢN LÝ, TỔNG HỢP & TRÌNH CHIẾU BÁO CÁO GIAO BAN Y TẾ NỘI VIỆN
### **TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG — SỞ Y TẾ TỈNH BÌNH PHƯỚC**

<p align="center">
  <em>Giải pháp chuyển đổi số y tế vận hành trên hạ tầng mạng nội bộ (Local LAN), thay thế hoàn toàn báo cáo sổ sách truyền thống, phục vụ công tác giao ban chuyên môn hàng ngày cho 12 Khoa/Phòng & Phòng Kế Hoạch - Nghiệp Vụ.</em>
</p>

[![Version](https://img.shields.io/badge/Version-2.2.2%20Local-10B981?style=for-the-badge&logo=semver&logoColor=white)](https://github.com/UIBreaker/Hospital-Report-System)
[![Author](https://img.shields.io/badge/Author-Nguyen%20Vu%20Nhat%20Nam-0F2C59?style=for-the-badge&logo=github&logoColor=white)](https://github.com/UIBreaker)
[![Zalo Support](https://img.shields.io/badge/Zalo-0916.337.266-0284C7?style=for-the-badge&logo=zalo&logoColor=white)](https://zalo.me/0916337266)
[![Deployment](https://img.shields.io/badge/Deploy-On--Premise%20LAN-DC2626?style=for-the-badge&logo=serverfault&logoColor=white)](#)

<br/>

[![React](https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.x-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20.x%20LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express.js](https://img.shields.io/badge/Express.js-5.x-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![MySQL](https://img.shields.io/badge/MySQL-8.4%20Local%20Server-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Local Storage](https://img.shields.io/badge/Storage-Local%20NAS%20%2F%20Uploads-059669?style=flat-square&logo=files&logoColor=white)](#)
[![PM2](https://img.shields.io/badge/PM2-Process%20Manager-2B037A?style=flat-square&logo=pm2&logoColor=white)](https://pm2.keymetrics.io/)
[![Nginx](https://img.shields.io/badge/Nginx-Reverse%20Proxy-009639?style=flat-square&logo=nginx&logoColor=white)](https://nginx.org/)
[![ExcelJS](https://img.shields.io/badge/ExcelJS-4.4.x-107C41?style=flat-square&logo=microsoftexcel&logoColor=white)](https://github.com/exceljs/exceljs)
[![html2pdf](https://img.shields.io/badge/html2pdf.js-0.10.x-DC2626?style=flat-square&logo=adobeacrobatreader&logoColor=white)](https://ekoopmans.github.io/html2pdf.js/)

</div>

---

## 1. 🌟 Giới Thiệu & Bối Cảnh Hệ Thống

Tại **Trung Tâm Y Tế Khu Vực Bình Long**, công tác **Giao ban chuyên môn ca trực sáng (07:30 - 08:30)** là hoạt động mang tính sống còn để đánh giá tình hình cấp cứu, tiếp nhận bệnh nhân, theo dõi diễn biến chuyển biến nặng, phẫu thuật khẩn cấp và tử vong trong 24 giờ qua.

**Hệ Thống Quản Lý Báo Cáo Giao Ban Nội Viện (Local Intranet)** được xây dựng chuyên biệt cho hạ tầng mạng nội bộ bệnh viện nhằm giải quyết triệt để các tồn đọng của quy trình thủ công:
- ❌ **Thực trạng cũ:** Báo cáo bằng sổ viết tay hoặc nhập file Excel rời rạc qua mạng nội bộ, tốn 45-60 phút tổng hợp, dễ sai lệch số liệu giữa các tua trực, không đính kèm được hình ảnh cận lâm sàng (X-quang, CT Scanner, siêu âm), thiếu cơ chế khóa sổ chống chỉnh sửa hồi cứu.
- ✅ **Giải pháp mới:** 12 Khoa/Phòng truy cập trực tiếp qua trình duyệt trong mạng LAN bệnh viện để nhập liệu trên biểu mẫu điện tử chuyên khoa; hệ thống tự động tổng hợp số liệu toàn viện theo thời gian thực (Real-time), **không phụ thuộc đường truyền Internet**, bảo mật tuyệt đối dữ liệu bệnh nhân nội bộ; hỗ trợ **Trình chiếu hội trường thông minh**, **Xuất file Excel 3 Sheet** chuẩn định dạng Bộ Y Tế và **In/Xuất PDF chuẩn A4** chỉ với 1 cú click.

---

## 2. 🛡️ Nền Tảng Công Nghệ & Hạ Tầng Nội Bộ (Tech Stack)

### **Frontend Client**
- **React 18.3 & Vite 6 (Rolldown Engine):** Tối ưu hóa thời gian biên dịch Bundle (<800ms), tải trang tức thì (<50ms) qua mạng nội bộ LAN.
- **Code Splitting & Lazy Loading (`React.lazy` + `Suspense`):** Tách nhỏ mã nguồn trang quản trị thành các chunk độc lập (`ReportsTab`, `StaffTab`, `DatabaseTab`, `AccountsTab`), giảm 65% dung lượng nạp ban đầu.
- **React Router v6:** Điều hướng Single Page Application (SPA) mượt mà với Route Guards bảo vệ phân quyền Admin/Department.
- **ExcelJS Client Engine:** Tạo và định dạng trực tiếp file Excel 3 Sheet chuyên nghiệp ngay trên máy trạm của điều dưỡng/bác sĩ mà không gây tải cho máy chủ nội bộ.
- **html2pdf.js & jsPDF Engine:** Bộ xuất bản in A4 y tế chuẩn tỷ lệ phân trang thông minh, chống tràn viền và chống cắt đứt dòng chữ.
- **React Icons:** Bộ biểu tượng vector sắc nét được đóng gói cục bộ (Offline-ready, không cần tải font từ CDN bên ngoài).

### **Backend RESTful API & Lưu Trữ Nội Bộ**
- **Node.js 20 LTS & Express.js 5:** Khung kiến trúc API tách lớp chuẩn mực (Controller - Service - Model - Middleware).
- **MySQL2 Connection Pool:** Quản lý kết nối cơ sở dữ liệu cục bộ tốc độ cao, độ trễ truy vấn <2ms trong mạng LAN.
- **JSON Web Token (JWT) & Bcrypt:** Xác thực phân quyền đa tầng theo từng khoa phòng, mã hóa mật khẩu một chiều với salt rounds = 10.
- **Multer & Local File Storage (`/uploads`):** Tiếp nhận, nén tự động và lưu trữ hình ảnh cận lâm sàng độ phân giải cao trực tiếp trên ổ cứng máy chủ vật lý của bệnh viện, đảm bảo an toàn thông tin y tế (HIPAA/Thông tư 54 BYT).

### **Cơ Sở Dữ Liệu & Triển Khai Máy Chủ Bệnh Viện (On-Premise)**
- **MySQL 8.4 Local Server:** CSDL quan hệ chuẩn hóa mức 3NF, ràng buộc khóa ngoại `ON DELETE CASCADE`, hỗ trợ sao lưu tự động định kỳ (Auto-Backup `.sql`) sang ổ đĩa dự phòng/NAS bệnh viện.
- **PM2 Process Manager & Nginx Reverse Proxy:** Quản lý tiến trình chạy ngầm 24/7, tự động khởi động lại khi máy chủ mất điện đột ngột, định tuyến tên miền nội bộ thân thiện (ví dụ: `http://giaoban.benhvienbinhlong.local` hoặc IP nội bộ cố định).

---

## 3. ⚡ Tính Năng Kỹ Thuật Nổi Bật

```mermaid
graph TD
    A[Máy Chủ Nội Bộ TTYT Bình Long - LAN] --> B[12 Khoa Phòng Chuyên Môn]
    A --> C[Phòng Kế Hoạch Nghiệp Vụ - Admin]

    B --> B1[Biểu mẫu động chuyên khoa & Tự động tính toán]
    B --> B2[Quản lý 4 nhóm ca bệnh & Lưu ảnh lên Server nội bộ]
    B --> B3[In phiếu giao ban khoa phòng chuẩn A4]

    C --> C1[Ma trận theo dõi 12 khoa & Khóa sổ 08:30]
    C --> C2[Trình chiếu giao ban hội trường Auto-Scale Font]
    C --> C3[Xuất Excel 3 Sheet chuẩn BYT & PDF toàn viện]
    C --> C4[Giám sát ổ cứng Server & Sao lưu dữ liệu Local]
    C --> C5[Quản lý 185+ nhân sự & Phân quyền tài khoản]

```
