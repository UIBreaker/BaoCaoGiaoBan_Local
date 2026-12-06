@echo off
setlocal
chcp 65001 >nul
title Cai chung chi Giao ban
set "GIAOBAN_CA_INSTALLER=%~f0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$text=[IO.File]::ReadAllText($env:GIAOBAN_CA_INSTALLER,[Text.Encoding]::UTF8); $marker='# GIAOBAN_CA_POWERSHELL'; & ([scriptblock]::Create($text.Substring($text.LastIndexOf($marker)+$marker.Length)))"
set "GIAOBAN_CA_RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %GIAOBAN_CA_RESULT%
# GIAOBAN_CA_POWERSHELL
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$url = 'https://giaoban-ttytbinhlong.local/'

function Read-GiaoBanPublicCa([byte[]] $bytes, [string] $expectedHash) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $actualHash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '') }
    finally { $sha.Dispose() }
    if ($expectedHash -cnotmatch '^[A-F0-9]{64}$' -or $actualHash -cne $expectedHash) {
        throw 'Chứng chỉ không khớp mã SHA-256 của máy chủ. Nhờ IT xuất lại bộ cài từ máy chủ Giao ban.'
    }
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($bytes)
    try {
        $basic = $certificate.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' } | Select-Object -First 1
        if ($certificate.HasPrivateKey -or $certificate.Subject -ne $certificate.Issuer -or !$basic -or
            $certificate.NotBefore -gt (Get-Date) -or $certificate.NotAfter -le (Get-Date)) {
            throw 'Chứng chỉ CA chưa hợp lệ hoặc đã hết hạn. Kiểm tra ngày giờ Windows và liên hệ IT.'
        }
        $constraints = [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($basic, $basic.Critical)
        if (!$constraints.CertificateAuthority) { throw 'Tệp cài chưa chứa chứng chỉ CA hợp lệ.' }
        return $certificate
    } catch {
        $certificate.Dispose()
        throw
    }
}

function Install-GiaoBanPublicCa($certificate, $store) {
    $store.Open([Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
    try {
        $installed = $store.Certificates.Find([Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint,
            $certificate.Thumbprint, $false)
        if ($installed.Count) {
            Write-Host 'Máy đã cài chứng chỉ Giao ban cho tài khoản Windows này.' -ForegroundColor Green
        } else {
            Write-Host 'Nếu Windows hỏi xác nhận cài CA, kiểm tra tên Giao Ban LAN CA rồi chọn Yes.' -ForegroundColor Yellow
            $store.Add($certificate)
        }
        if (!$store.Certificates.Find([Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint,
            $certificate.Thumbprint, $false).Count) {
            throw 'Windows chưa lưu chứng chỉ. Nhờ IT kiểm tra quyền cài CA trên máy này.'
        }
    } finally { $store.Close() }
}

try {
    Write-Host "`n  CÀI CHỨNG CHỈ GIAO BAN / BÌNH LONG`n" -ForegroundColor Cyan
    Write-Host '[1/3] Kiểm tra chứng chỉ của máy chủ'
    $certificate = Read-GiaoBanPublicCa ([Convert]::FromBase64String('__GIAOBAN_CA_BASE64__')) '__GIAOBAN_CA_SHA256__'
    try {
        Write-Host $certificate.Subject
        Write-Host 'SHA-256: __GIAOBAN_CA_SHA256__' -ForegroundColor Gray
        Write-Host "`n[2/3] Cài cho tài khoản Windows đang sử dụng"
        $store = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
        try { Install-GiaoBanPublicCa $certificate $store }
        finally { $store.Dispose() }
    } finally { $certificate.Dispose() }

    Write-Host "`n[3/3] Kiểm tra HTTPS trước khi mở Giao ban"
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $request = [Net.HttpWebRequest]::Create($url)
        $request.Proxy = $null
        $request.Timeout = 15000
        $request.ReadWriteTimeout = 15000
        $request.AllowAutoRedirect = $false
        $response = $request.GetResponse()
        try {
            if ([int]$response.StatusCode -ne 200) { throw 'Máy chủ chưa trả về trang đăng nhập.' }
        } finally { $response.Close() }
    } catch {
        Write-Host 'ĐÃ CÀI CA, CHƯA XÁC MINH ĐƯỢC TRANG GIAO BAN.' -ForegroundColor Yellow
        Write-Host 'Kết nối cùng mạng với máy chủ, kiểm tra dịch vụ đang chạy và ngày giờ Windows.'
        Write-Host 'Nếu đang dùng CA của máy chủ cũ hoặc ở nhà, nhờ IT lấy lại bộ cài từ máy chủ cơ quan.'
        Write-Host 'Đóng rồi mở lại Chrome/Edge. Nếu còn lỗi, gửi thông báo dưới đây cho IT.'
        Write-Host $_.Exception.Message
        exit 2
    }
    Write-Host "`nCÀI THÀNH CÔNG. Đang mở $url" -ForegroundColor Green
    Write-Host 'Nếu trình duyệt vẫn giữ cảnh báo cũ, đóng toàn bộ Chrome/Edge rồi mở lại.'
    Start-Process $url
    exit 0
} catch {
    Write-Host "`nCHƯA CÀI ĐƯỢC CHỨNG CHỈ." -ForegroundColor Red
    Write-Host $_.Exception.Message
    exit 1
}
