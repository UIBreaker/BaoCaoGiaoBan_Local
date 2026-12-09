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
> 1. Chuẩn bị thư viện và chạy `npm run build`.
> 2. Cài `lan-trial/operations/Install-WindowsService.ps1` bằng PowerShell Administrator theo hướng dẫn Windows để tự chạy bằng SYSTEM khi bật máy.
> 3. Truy cập trong mạng LAN tại: **`https://giaoban-ttytbinhlong.local/`** *(sử dụng mDNS nội bộ và chứng chỉ CA do IT cài sẵn trên thiết bị)*.

> [!WARNING]
> **Lưu ý khi cập nhật máy chủ đang vận hành:** Sao lưu trước khi cập nhật. Bản vận hành mới giữ DB, khóa HTTPS, cấu hình và log ngoài repository tại `C:\BaoCaoGiaoBan_Data` (hoặc `GIAOBAN_DATA_DIR`). Bản Windows cũ cần di chuyển bằng installer và kiểm tra backup/restore trước khi thu hồi dữ liệu trong `build/restore-ops`; không xóa bản cũ khi chưa hoàn tất di chuyển.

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
