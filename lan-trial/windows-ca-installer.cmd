@echo off
setlocal
chcp 65001 >nul
color 07
title Giao Ban Binh Long - Cai chung chi bao mat HTTPS (CA)
set "GIAOBAN_CA_INSTALLER=%~f0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$text=[IO.File]::ReadAllText($env:GIAOBAN_CA_INSTALLER,[Text.Encoding]::UTF8); $marker='# GIAOBAN_CA_POWERSHELL'; & ([scriptblock]::Create($text.Substring($text.LastIndexOf($marker)+$marker.Length)))"
set "GIAOBAN_CA_RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %GIAOBAN_CA_RESULT%
# GIAOBAN_CA_POWERSHELL
$ErrorActionPreference = 'Stop'
if (![Console]::IsOutputRedirected) { try { & chcp.com 65001 > $null } catch {} }
$utf8 = [Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$url = 'https://giaoban-ttytbinhlong.local/'

function Write-CaHeader {
    $w = 66
    Write-Host ''
    Write-Host ('  ╭' + ('─' * $w) + '╮') -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host ('   ✦  CÀI CHỨNG CHỈ BẢO MẬT HTTPS (CA)').PadRight($w) -ForegroundColor Cyan -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host ('      TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG').PadRight($w) -ForegroundColor White -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host ('  ├' + ('─' * $w) + '┤') -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host ('   Cài 1 lần duy nhất để xóa cảnh báo đỏ & "Not secure"').PadRight($w) -ForegroundColor Gray -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host ('  ╰' + ('─' * $w) + '╯') -ForegroundColor DarkCyan
    Write-Host ''
}

function Write-CaStep([int] $step, [int] $total, [string] $label) {
    $done = [math]::Floor(24 * ($step - 1) / $total)
    $pct = [math]::Floor(100 * ($step - 1) / $total)
    Write-Host ''
    Write-Host ('  [{0:00}/{1:00}]  ' -f $step, $total) -ForegroundColor Cyan -NoNewline
    Write-Host $label -ForegroundColor White
    Write-Host '           ' -NoNewline
    if ($done -gt 0) { Write-Host ('━' * $done) -ForegroundColor Green -NoNewline }
    if ($done -lt 24) { Write-Host ('─' * (24 - $done)) -ForegroundColor DarkGray -NoNewline }
    Write-Host ('  {0,3}%' -f $pct) -ForegroundColor DarkCyan
}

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
            Write-Host '  ✓  Máy đã cài chứng chỉ Giao ban cho tài khoản Windows này.' -ForegroundColor Green
        } else {
            Write-Host '  →  Nếu Windows hỏi xác nhận cài CA, kiểm tra tên Giao Ban LAN CA rồi chọn YES.' -ForegroundColor Yellow
            $store.Add($certificate)
            Write-Host '  ✓  Đã lưu chứng chỉ Giao Ban LAN CA vào Trusted Root (CurrentUser).' -ForegroundColor Green
        }
        if (!$store.Certificates.Find([Security.Cryptography.X509Certificates.X509FindType]::FindByThumbprint,
            $certificate.Thumbprint, $false).Count) {
            throw 'Windows chưa lưu chứng chỉ. Nhờ IT kiểm tra quyền cài CA trên máy này.'
        }
    } finally { $store.Close() }
}

function Test-GiaoBanIsAdmin {
    try {
        $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
        return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch { return $false }
}

function Test-GiaoBanServerChainMatchesCa($serverCert, [string] $expectedCaThumbprint) {
    if (!$serverCert -or !$expectedCaThumbprint) { return $false }
    $x509 = [Security.Cryptography.X509Certificates.X509Certificate2]::new($serverCert)
    $chain = [Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
        $chain.ChainPolicy.RevocationMode = [Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
        if (!$chain.Build($x509) -or $chain.ChainElements.Count -eq 0) { return $false }
        $root = $chain.ChainElements[$chain.ChainElements.Count - 1].Certificate
        return ($root.Thumbprint -ieq $expectedCaThumbprint)
    } finally {
        $chain.Dispose()
        $x509.Dispose()
    }
}

function Find-JsonObjectEnd([string] $text, [int] $openIndex) {
    $depth = 0
    $inString = $false
    $escaped = $false
    for ($i = $openIndex; $i -lt $text.Length; $i++) {
        $ch = $text[$i]
        if ($inString) {
            if ($escaped) { $escaped = $false }
            elseif ($ch -eq '\') { $escaped = $true }
            elseif ($ch -eq '"') { $inString = $false }
            continue
        }
        if ($ch -eq '"') { $inString = $true }
        elseif ($ch -eq '{') { $depth++ }
        elseif ($ch -eq '}') {
            $depth--
            if ($depth -eq 0) { return $i }
        }
    }
    return -1
}

function Remove-GiaoBanSslDecision([string] $jsonText) {
    # Surgically remove only giaoban-ttytbinhlong.local / .internal entries inside ssl_cert_decisions
    # without re-serializing or touching any other Chrome/Edge preference bytes.
    $needle = '"ssl_cert_decisions"'
    $idx = $jsonText.IndexOf($needle, [StringComparison]::Ordinal)
    if ($idx -lt 0) { return $jsonText }
    $openBrace = $jsonText.IndexOf('{', $idx + $needle.Length)
    if ($openBrace -lt 0) { return $jsonText }
    $closeBrace = Find-JsonObjectEnd $jsonText $openBrace
    if ($closeBrace -lt 0) { return $jsonText }

    $section = $jsonText.Substring($openBrace, $closeBrace - $openBrace + 1)
    if ($section -notmatch 'giaoban-ttytbinhlong\.local|giaoban\.ttytbinhlong\.internal') { return $jsonText }

    $inner = $section.Substring(1, $section.Length - 2)
    $entries = [Collections.Generic.List[string]]::new()
    $pos = 0
    while ($pos -lt $inner.Length) {
        while ($pos -lt $inner.Length -and ($inner[$pos] -match '[\s,]')) { $pos++ }
        if ($pos -ge $inner.Length) { break }
        if ($inner[$pos] -ne '"') { return $jsonText }
        $keyStart = $pos
        $pos++
        $esc = $false
        while ($pos -lt $inner.Length) {
            if ($esc) { $esc = $false }
            elseif ($inner[$pos] -eq '\') { $esc = $true }
            elseif ($inner[$pos] -eq '"') { $pos++; break }
            $pos++
        }
        $keyText = $inner.Substring($keyStart, $pos - $keyStart)
        $valOpen = $inner.IndexOf('{', $pos)
        if ($valOpen -lt 0) { return $jsonText }
        $valClose = Find-JsonObjectEnd $inner $valOpen
        if ($valClose -lt 0) { return $jsonText }
        $entryText = $inner.Substring($keyStart, $valClose - $keyStart + 1)
        if ($keyText -notmatch 'giaoban-ttytbinhlong\.local|giaoban\.ttytbinhlong\.internal') {
            $entries.Add($entryText)
        }
        $pos = $valClose + 1
    }

    $rebuilt = '{' + ($entries -join ',') + '}'
    $updated = $jsonText.Substring(0, $openBrace) + $rebuilt + $jsonText.Substring($closeBrace + 1)
    # Validate result parses as valid JSON before returning.
    try { [void]($updated | ConvertFrom-Json) } catch { return $jsonText }
    return $updated
}

function Clear-GiaoBanChromiumExceptions {
    $browsers = @(
        @{ Name = 'Google Chrome'; Process = 'chrome'; UserData = (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data') },
        @{ Name = 'Microsoft Edge'; Process = 'msedge'; UserData = (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data') },
        @{ Name = 'Cốc Cốc'; Process = 'browser'; UserData = (Join-Path $env:LOCALAPPDATA 'CocCoc\Browser\User Data') },
        @{ Name = 'Brave'; Process = 'brave'; UserData = (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data') }
    )
    $running = @($browsers | Where-Object { Get-Process -Name $_.Process -ErrorAction SilentlyContinue })
    $restarted = $false
    if ($running.Count) {
        $names = ($running | ForEach-Object { $_.Name }) -join ', '
        Write-Host "  !  Phát hiện trình duyệt đang mở: $names" -ForegroundColor Yellow
        Write-Host '     Trình duyệt đang giữ ngoại lệ "Not secure" của lần vào trước.' -ForegroundColor Gray
        $reply = Read-Host '  →  Nhấn [Enter] để khởi động lại trình duyệt và XÓA HẲN "Not secure" (gõ K để bỏ qua)'
        if ($reply -ine 'K') {
            foreach ($b in $running) {
                $procs = @(Get-Process -Name $b.Process -ErrorAction SilentlyContinue)
                foreach ($p in $procs) { try { [void]$p.CloseMainWindow() } catch {} }
            }
            $deadline = (Get-Date).AddSeconds(4)
            while ((Get-Date) -lt $deadline) {
                $left = @($running | ForEach-Object { Get-Process -Name $_.Process -ErrorAction SilentlyContinue })
                if (!$left.Count) { break }
                Start-Sleep -Milliseconds 200
            }
            foreach ($b in $running) {
                Get-Process -Name $b.Process -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
            }
            Start-Sleep -Milliseconds 600
            $restarted = $true
        }
    }

    $cleaned = 0
    foreach ($b in $browsers) {
        if (!(Test-Path -LiteralPath $b.UserData -PathType Container)) { continue }
        if (Get-Process -Name $b.Process -ErrorAction SilentlyContinue) { continue }
        $prefFiles = @(Get-ChildItem -LiteralPath $b.UserData -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' } |
            ForEach-Object { Join-Path $_.FullName 'Preferences' } |
            Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
        foreach ($pref in $prefFiles) {
            try {
                $raw = [IO.File]::ReadAllText($pref, [Text.Encoding]::UTF8)
                $next = Remove-GiaoBanSslDecision $raw
                if ($next -cne $raw) {
                    $tmp = $pref + '.giaoban.tmp'
                    [IO.File]::WriteAllText($tmp, $next, [Text.UTF8Encoding]::new($false))
                    Move-Item -LiteralPath $tmp -Destination $pref -Force
                    $cleaned++
                }
            } catch {}
        }
    }
    return [pscustomobject]@{ Restarted = $restarted; CleanedProfiles = $cleaned; HadRunningBrowser = ($running.Count -gt 0) }
}

try {
    if (![Console]::IsOutputRedirected) { Clear-Host }
    Write-CaHeader

    Write-CaStep 1 4 'Kiểm tra tính toàn vẹn chứng chỉ máy chủ'
    $certificate = Read-GiaoBanPublicCa ([Convert]::FromBase64String('__GIAOBAN_CA_BASE64__')) '__GIAOBAN_CA_SHA256__'
    $expectedCaThumbprint = $certificate.Thumbprint
    try {
        Write-Host ("  ✓  Chứng chỉ : $($certificate.Subject)") -ForegroundColor Green
        Write-Host ("  ✓  Hiệu lực  : đến $($certificate.NotAfter.ToString('dd/MM/yyyy'))") -ForegroundColor Gray
        Write-Host '  ✓  SHA-256   : __GIAOBAN_CA_SHA256__' -ForegroundColor DarkGray

        Write-CaStep 2 4 'Cài chứng chỉ CA vào Windows (Trusted Root)'
        $store = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'CurrentUser')
        try { Install-GiaoBanPublicCa $certificate $store }
        finally { $store.Dispose() }
        if (Test-GiaoBanIsAdmin) {
            try {
                $machineStore = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'LocalMachine')
                try { Install-GiaoBanPublicCa $certificate $machineStore }
                finally { $machineStore.Dispose() }
            } catch {}
        }
    } finally { $certificate.Dispose() }

    Write-CaStep 3 4 'Xác minh kết nối HTTPS tới máy chủ Giao ban'
    try { & ipconfig.exe /flushdns > $null 2>&1 } catch {}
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
            if (!(Test-GiaoBanServerChainMatchesCa $request.ServicePoint.Certificate $expectedCaThumbprint)) {
                throw 'Tệp cài CA này là của máy chủ CŨ, không khớp với chứng chỉ máy chủ đang chạy! Hãy xóa tệp này và tải lại tệp mới nhất từ máy chủ Giao ban.'
            }
            Write-Host "  ✓  Kết nối $url hợp lệ và khớp đúng CA máy chủ (HTTPS 200 OK)" -ForegroundColor Green
        } finally { $response.Close() }
    } catch {
        Write-Host ''
        Write-Host '  !  ĐÃ CÀI CA, NHƯNG CHƯA XÁC MINH KHỚP VỚI MÁY CHỦ GIAO BAN.' -ForegroundColor Yellow
        Write-Host ("     Chi tiết: $($_.Exception.Message)") -ForegroundColor Red
        Write-Host '     Kiểm tra: đúng mạng LAN/Wi-Fi, dịch vụ đang chạy, đúng ngày giờ Windows,' -ForegroundColor Gray
        Write-Host '     và đảm bảo tệp Cai chung chi Giao ban.cmd được tải từ ĐÚNG máy chủ hiện tại.' -ForegroundColor Gray
        exit 2
    }

    Write-CaStep 4 4 'Làm mới trình duyệt để xóa chữ đỏ "Not secure"'
    $browserClean = Clear-GiaoBanChromiumExceptions
    if ($browserClean.CleanedProfiles -gt 0) {
        Write-Host ("  ✓  Đã xóa ngoại lệ 'Not secure' cũ trong $($browserClean.CleanedProfiles) hồ sơ trình duyệt.") -ForegroundColor Green
    } elseif ($browserClean.Restarted) {
        Write-Host '  ✓  Đã làm mới phiên trình duyệt thành công.' -ForegroundColor Green
    } elseif ($browserClean.HadRunningBrowser) {
        Write-Host '  !  Bạn đã chọn giữ trình duyệt đang mở. Nếu còn thấy chữ đỏ "Not secure":' -ForegroundColor Yellow
        Write-Host '     Bấm vào chữ "Not secure" trên thanh địa chỉ → chọn "Re-enable warnings" → bấm F5.' -ForegroundColor White
    } else {
        Write-Host '  ✓  Trình duyệt đã sẵn sàng kết nối bảo mật.' -ForegroundColor Green
    }

    $w = 66
    Write-Host ''
    Write-Host ('  ╭' + ('─' * $w) + '╮') -ForegroundColor DarkGreen
    Write-Host '  │' -ForegroundColor DarkGreen -NoNewline
    Write-Host ('   ✓  CÀI ĐẶT CHỨNG CHỈ THÀNH CÔNG · KẾT NỐI HTTPS AN TOÀN').PadRight($w) -ForegroundColor Green -NoNewline
    Write-Host '│' -ForegroundColor DarkGreen
    Write-Host '  │' -ForegroundColor DarkGreen -NoNewline
    Write-Host ('   ━━━━━━━━━━━━━━━━━━━━━━━━  100%').PadRight($w) -ForegroundColor DarkGreen -NoNewline
    Write-Host '│' -ForegroundColor DarkGreen
    Write-Host ('  ╰' + ('─' * $w) + '╯') -ForegroundColor DarkGreen
    Write-Host ''
    Write-Host "  Đang mở $url ..." -ForegroundColor Cyan
    Start-Process $url
    exit 0
} catch {
    Write-Host ''
    Write-Host '  ✗  CHƯA CÀI ĐƯỢC CHỨNG CHỈ.' -ForegroundColor Red
    Write-Host "     $($_.Exception.Message)" -ForegroundColor Gray
    exit 1
}
