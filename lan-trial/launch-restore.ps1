param([switch] $Tray)

$ErrorActionPreference = 'Stop'
$networkScript = Join-Path $PSScriptRoot 'restore-network.ps1'
. $networkScript
. (Join-Path $PSScriptRoot 'prepare-operations.ps1')
$webPort = 3019
$project = Split-Path -Parent $PSScriptRoot
$restore = Join-Path $project 'build\restore-ops'
$runner = '.\lan-trial\run.cjs'
$hostname = Join-Path $restore '.lan-trial\office-tls\hostname.txt'

# Node validates the server against the bundled public LAN CA and connects directly.
$probe = @'
const https = require('node:https');
const { readFileSync } = require('node:fs');
const { X509Certificate } = require('node:crypto');
const ca = new X509Certificate(readFileSync('giao-ban-lan-ca.cer')).toString();
const request = https.get(process.argv[1], { ca, agent: false, rejectUnauthorized: true, timeout: 2000 }, response => {
  response.resume();
  if (response.statusCode !== 200) {
    console.error('HTTPS status:', response.statusCode);
    process.exitCode = 1;
  }
});
request.on('timeout', () => request.destroy(new Error('HTTPS timeout')));
request.on('error', error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
'@

function Get-RestoreWebAddress {
    if (Test-Path -LiteralPath $hostname -PathType Leaf) {
        $address = [IO.File]::ReadAllText($hostname).Trim()
        $parsed = $null
        if ([Net.IPAddress]::TryParse($address, [ref]$parsed) -and $parsed.ToString() -eq $address -and
            $address -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { return $address }
    }
}

function Test-WebListener([string] $ip) {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    return [bool]($listeners | Where-Object { $_.Port -eq $webPort -and $_.Address.ToString() -eq $ip })
}

function Show-RestoreTray {
    $firstTray = $false
    $trayLock = [Threading.Mutex]::new($true, 'GiaoBanRestoreTray3019', [ref] $firstTray)
    if (!$firstTray) {
        $trayLock.Dispose()
        return
    }

    try {
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        $menu = [Windows.Forms.ContextMenuStrip]::new()
        $status = $menu.Items.Add('Đang kiểm tra Giao ban...')
        $status.Enabled = $false
        $open = $menu.Items.Add('Mở Giao ban')
        $trayState = @{ Url = $null }
        $open.Add_Click({ if ($trayState.Url) { Start-Process $trayState.Url } })
        $stop = $menu.Items.Add('Tắt dịch vụ')
        $menu.Items.Add('Ẩn biểu tượng').Add_Click({ [Windows.Forms.Application]::ExitThread() })

        $icon = [Windows.Forms.NotifyIcon]::new()
        $icon.ContextMenuStrip = $menu
        $icon.Add_DoubleClick({ if ($open.Enabled -and $trayState.Url) { Start-Process $trayState.Url } })

        $timer = [Windows.Forms.Timer]::new()
        $timer.Interval = 3000
        $shutdown = @{ Process = $null }
        $refresh = {
            if ($shutdown.Process -and $shutdown.Process.HasExited) {
                $code = $shutdown.Process.ExitCode
                $shutdown.Process.Dispose()
                $shutdown.Process = $null
                if ($code -ne 0) {
                    [void][Windows.Forms.MessageBox]::Show('Không tắt được dịch vụ. Kiểm tra bản khôi phục bằng PowerShell.', 'Giao ban')
                }
            }
            $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
            $trayIp = Get-RestoreWebAddress
            $web = $listeners | Where-Object { $_.Port -eq $webPort -and $_.Address.ToString() -eq $trayIp }
            $mysql = $listeners | Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' }
            $open.Enabled = $web -and $mysql -and !$shutdown.Process
            $stop.Enabled = $mysql -and !$shutdown.Process
            if ($shutdown.Process) {
                $icon.Icon = [Drawing.SystemIcons]::Warning
                $icon.Text = 'Giao ban - Đang tắt dịch vụ'
            } elseif ($open.Enabled) {
                $icon.Icon = [Drawing.SystemIcons]::Information
                $trayState.Url = "https://${trayIp}:${webPort}/"
                $icon.Text = "Giao ban đang chạy - ${trayIp}:${webPort}"
            } else {
                $icon.Icon = [Drawing.SystemIcons]::Warning
                $icon.Text = if ($web -or $mysql) { 'Giao ban - Dịch vụ chưa sẵn sàng' } else { 'Giao ban - Dịch vụ đã tắt' }
            }
            $status.Text = $icon.Text
        }
        $stop.Add_Click({
            $answer = [Windows.Forms.MessageBox]::Show(
                'Tắt web Giao ban và MySQL của bản khôi phục? Máy tính và điện thoại sẽ mất truy cập cho đến khi chạy lại.',
                'Tắt dịch vụ Giao ban', [Windows.Forms.MessageBoxButtons]::YesNo,
                [Windows.Forms.MessageBoxIcon]::Question, [Windows.Forms.MessageBoxDefaultButton]::Button2
            )
            if ($answer -ne [Windows.Forms.DialogResult]::Yes) { return }
            try {
                $node = (Get-Command node.exe -CommandType Application -TotalCount 1).Source
                $shutdown.Process = Start-Process -FilePath $node -ArgumentList @($runner, 'stop') `
                    -WorkingDirectory $restore -WindowStyle Hidden -PassThru
                & $refresh
            } catch {
                [void][Windows.Forms.MessageBox]::Show('Không chạy được lệnh tắt dịch vụ.', 'Giao ban')
            }
        })

        & $refresh
        $timer.Add_Tick($refresh)
        $icon.Visible = $true
        $timer.Start()
        [Windows.Forms.Application]::Run()
    } finally {
        if ($shutdown.Process) { $shutdown.Process.Dispose() }
        if ($timer) { $timer.Dispose() }
        if ($icon) { $icon.Dispose() }
        if ($menu) { $menu.Dispose() }
        $trayLock.ReleaseMutex()
        $trayLock.Dispose()
    }
}

function Open-RestoredReport {
    $command = Get-Command node.exe -CommandType Application -TotalCount 1 -ErrorAction SilentlyContinue
    if (!$command -or (& $command.Source --version) -notmatch '^v24\.') {
        throw 'Hãy cài Node.js 24 LTS từ https://nodejs.org/en/download rồi chạy lại nút Giao ban.'
    }
    $node = $command.Source
    $network = Select-RestoreLanAddress
    $ip = $network.Address
    if (!(Test-Path -LiteralPath (Join-Path $restore '.lan-trial\initialized') -PathType Leaf)) {
        if (Test-Path -LiteralPath $restore) { throw "Thư mục $restore chưa có dữ liệu khôi phục hoàn chỉnh." }
        Write-Host 'Chưa có dữ liệu trên máy này. Chọn 1 để tạo máy chủ trống hoặc chọn 2 nếu muốn chuyển dữ liệu từ máy cũ.'
        $choice = Read-Host 'Chọn 1 hoặc 2'
        if ($choice -eq '2') {
            Write-Host "Chép thư mục build\restore-ops từ máy cũ vào $restore rồi bấm lại nút. Xem README.md để chuyển an toàn."
            return
        }
        if ($choice -ne '1') { throw 'Chưa chọn cách cài Giao ban.' }
        $busyPorts = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
            Where-Object Port -in 3019, 33319
        if ($busyPorts) { throw 'Cổng 3019 hoặc 33319 đã được sử dụng. Cần giải phóng trước khi tạo máy chủ mới.' }
        Initialize-OperationsRuntime $project $restore $node
        Write-Host "Tài khoản quản trị Khnv đã được tạo. Mật khẩu ban đầu nằm trong $restore\.lan-trial\ops-logins.json."
    }
    Set-Location -LiteralPath $restore
    & $node -e "require.resolve('mysql2/promise')" *> $null
    if ($LASTEXITCODE -ne 0) { Install-OperationsPackages $restore }
    $state = Join-Path $restore '.lan-trial'
    $config = Get-Content -LiteralPath (Join-Path $state 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($config.host -ne '127.0.0.1' -or $config.port -ne 33319 -or $config.database -ne 'hospital_report_restore_ops') {
        throw 'Cấu hình MySQL nằm ngoài bản Giao ban cục bộ.'
    }
    if (!$config.executable -or !(Test-Path -LiteralPath $config.executable -PathType Leaf)) {
        $mysql = Get-OperationsMySql $project
        & (Join-Path $restore 'Use-LocalMySql.ps1') -Mysqld $mysql
    }
    $url = "https://${ip}:${webPort}/"
    Write-Host "Mạng đang dùng $($network.Interface) ($ip)."

    if (!(Test-WebListener $ip)) {
        $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        $previous = Get-RestoreWebAddress
        $oldWeb = @($listeners | Where-Object Port -eq $webPort)
        if ($oldWeb | Where-Object { $_.Address.ToString() -ne $previous }) {
            throw "Cổng $webPort đang được ứng dụng khác sử dụng."
        }
        if ($listeners | Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' }) {
            Write-Host 'Đang dừng bản khôi phục trước khi chuyển địa chỉ LAN...'
            & $node $runner stop
            if ($LASTEXITCODE -ne 0) { throw 'Không dừng được MySQL của bản khôi phục.' }
            $deadline = (Get-Date).AddSeconds(15)
            do {
                $remaining = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
                    Where-Object Port -in $webPort, 33319
                if (!$remaining) { break }
                if ((Get-Date) -ge $deadline) { throw 'Bản khôi phục chưa dừng xong. Hãy chạy lại sau.' }
                Start-Sleep -Milliseconds 250
            } while ($true)
        } elseif ($oldWeb.Count) {
            throw 'Web cũ vẫn đang mở cổng. Hãy đợi dịch vụ dừng rồi chạy lại.'
        }
        if (!(Test-Path -LiteralPath (Join-Path $state 'office-tls') -PathType Container)) {
            & (Join-Path $restore 'Setup-OfficeHttps.ps1') -LanIp $ip
            Write-OperationsMobileProfile $restore
        } else {
            Update-RestoreCertificate $restore $ip
        }
        $publicCa = Join-Path $restore 'giao-ban-lan-ca.cer'
        $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($publicCa)
        if (!(Test-Path -LiteralPath "Cert:\CurrentUser\Root\$($certificate.Thumbprint)")) {
            Import-Certificate -FilePath $publicCa -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
        }

        Write-Host 'Đang khởi động MySQL cục bộ 127.0.0.1:33319 và web Giao ban từ dữ liệu đã khôi phục...'
        $webLog = Join-Path $restore '.lan-trial\launcher-web.log'
        $errorLog = Join-Path $restore '.lan-trial\launcher-errors.log'
        $service = Start-Process -FilePath $node -ArgumentList @($runner, 'start', $ip) -WorkingDirectory $restore `
            -WindowStyle Hidden -RedirectStandardOutput $webLog -RedirectStandardError $errorLog -PassThru
        $deadline = (Get-Date).AddSeconds(80)
        while (!(Test-WebListener $ip)) {
            if ($service.HasExited) { throw "Giao ban dừng khi khởi động. Xem $errorLog và .lan-trial\mysql.log." }
            if ((Get-Date) -ge $deadline) { throw "Giao ban chưa mở cổng $webPort. Xem $errorLog và .lan-trial\mysql.log." }
            Start-Sleep -Milliseconds 500
        }
    } else {
        Write-Host 'Giao ban đã chạy. Đang kiểm tra web HTTPS và MySQL cục bộ...'
    }
    & $node -e $probe $url
    if ($LASTEXITCODE -ne 0) { throw "Chưa xác minh được HTTPS tại $url." }

    & $node $runner check
    if ($LASTEXITCODE -ne 0) { throw 'Chưa xác minh được MySQL của bản khôi phục.' }

    if (!(Test-RestoreFirewall $network $node)) {
        Write-Host 'Windows sẽ hỏi một lần để cho phép các máy cùng mạng truy cập Giao ban. Chọn Yes ở hộp thoại UAC.'
        try {
            $firewall = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList @(
                '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $networkScript),
                '-EnableFirewallFor', $network.Id.ToString(), '-NodePath', ('"{0}"' -f $node)
            )
            if ($firewall.ExitCode -ne 0 -or !(Test-RestoreFirewall $network $node)) { throw 'Firewall chưa được xác minh.' }
        } catch {
            Write-Warning 'Giao ban đã chạy trên máy này. Windows chưa xác nhận mở cổng LAN. Bấm Chạy Báo Cáo Giao Ban lại và đồng ý ở hộp thoại UAC.'
        }
    }
    Write-Host 'MySQL cục bộ đã sẵn sàng.' -ForegroundColor Green
    Write-Host "Web HTTPS đã sẵn sàng tại $url" -ForegroundColor Green
    Write-Host "Địa chỉ gửi các khoa cùng mạng: $url" -ForegroundColor Cyan
    Write-Host 'Nhật ký khởi động nằm trong build\restore-ops\.lan-trial (mysql.log và launcher-web.log).'

    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @(
        '-NoLogo', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $PSCommandPath), '-Tray'
    )
    Start-Process $url
    Write-Host 'Có thể đóng cửa sổ này hoặc nhấn phím bất kỳ. Dịch vụ vẫn chạy nền. Xem biểu tượng Giao ban cạnh đồng hồ hoặc trong mục ^.'
}

if ($Tray) {
    Show-RestoreTray
    exit
}

$launchLock = [Threading.Mutex]::new($false, 'GiaoBanRestoreLauncher3019')
$ownsLock = $false
try {
    try { $ownsLock = $launchLock.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsLock = $true }
    if ($ownsLock) { Open-RestoredReport }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    Write-Host 'Nhấn phím bất kỳ để đóng cửa sổ.'
    exit 1
} finally {
    if ($ownsLock) { $launchLock.ReleaseMutex() }
    $launchLock.Dispose()
}
