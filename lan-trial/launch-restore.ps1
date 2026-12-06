param([switch] $Menu, [switch] $Start, [switch] $Tray, [switch] $Setup, [switch] $Backup, [switch] $RestoreBackup)

$ErrorActionPreference = 'Stop'
if (!$Tray) {
    $utf8 = [Text.UTF8Encoding]::new($false)
    [Console]::InputEncoding = $utf8
    [Console]::OutputEncoding = $utf8
    $OutputEncoding = $utf8
}
$networkScript = Join-Path $PSScriptRoot 'restore-network.ps1'
. $networkScript
. (Join-Path $PSScriptRoot 'terminal-ui.ps1')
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
const request = https.get(process.argv[1], { ca, agent: false, rejectUnauthorized: true, timeout: 15000 }, response => {
  response.resume();
  if (response.statusCode !== 200) {
    console.error('HTTPS status:', response.statusCode);
    process.exitCode = 1;
  }
});
const deadline = setTimeout(() => request.destroy(new Error('HTTPS verification deadline')), 20000);
request.once('close', () => clearTimeout(deadline));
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

function Test-NamedWebListener([string] $ip) {
    return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object { $_.Port -eq 443 -and $_.Address.ToString() -eq $ip })
}

function Test-CertificateListener([string] $ip) {
    return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object { $_.Port -eq 3020 -and $_.Address.ToString() -eq $ip })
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
                $namedMarker = Join-Path $restore '.lan-trial\mdns-ready-ip.txt'
                $namedReady = (Test-Path -LiteralPath $namedMarker) -and
                    [IO.File]::ReadAllText($namedMarker).Trim() -eq $trayIp -and (Test-NamedWebListener $trayIp)
                if ($namedReady) {
                    try {
                        $resolved = @([Net.Dns]::GetHostAddresses('giaoban-ttytbinhlong.local') | Select-Object -ExpandProperty IPAddressToString -Unique)
                        $namedReady = $resolved.Count -eq 1 -and $resolved[0] -eq $trayIp
                    } catch { $namedReady = $false }
                }
                $trayState.Url = if ($namedReady) { 'https://giaoban-ttytbinhlong.local/' } else { "https://${trayIp}:${webPort}/" }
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
                $node = Find-OperationsNode $project
                if (!$node) { throw 'Thiếu Node.js. Hãy mở Khởi động và chọn [1] Setup dự án.' }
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
    Write-GiaoBanStep 1 4 'Kiểm tra chương trình và MySQL cục bộ'
    if (!(Test-Path -LiteralPath (Join-Path $restore '.lan-trial\initialized') -PathType Leaf)) {
        throw 'Máy này chưa Setup Giao ban. Hãy chọn [1] Setup dự án trước.'
    }
    $node = Find-OperationsNode $project
    if (!$node) { throw 'Thiếu Node.js. Hãy chọn [1] Setup dự án.' }
    $config = Read-OperationsConfig $restore $node
    if (!$config.executable -or !(Test-Path -LiteralPath $config.executable -PathType Leaf) -or
        !(Test-Path -LiteralPath (Join-Path $restore 'client\dist\index.html') -PathType Leaf) -or
        !(Test-OperationsPackages $restore $node)) {
        throw 'Bản Giao ban thiếu MySQL hoặc thư viện. Hãy chọn [1] Setup dự án.'
    }
    Write-GiaoBanStep 2 4 'Chọn mạng và chuẩn bị HTTPS'
    $network = Select-RestoreLanAddress
    $ip = $network.Address
    Set-Location -LiteralPath $restore
    $state = Join-Path $restore '.lan-trial'
    $url = "https://${ip}:${webPort}/"
    Write-Host "Mạng đang dùng $($network.Interface) ($ip)."
    $namedMarker = Join-Path $state 'mdns-ready-ip.txt'

    $mdnsReady = (Test-Path -LiteralPath $namedMarker) -and [IO.File]::ReadAllText($namedMarker).Trim() -eq $ip
    $mdnsPackageReady = Test-Path -LiteralPath (Join-Path $restore 'node_modules\@homebridge\ciao\package.json')
    if (!(Test-RestoreFirewall $network $node)) {
        Write-Host 'Windows sẽ hỏi một lần để cho phép các máy cùng mạng truy cập Giao ban. Chọn Yes ở hộp thoại UAC.'
        try {
            $firewall = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList @(
                '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $networkScript),
                '-EnableFirewallFor', $network.Id.ToString(), '-NodePath', ('"{0}"' -f $node)
            )
            if ($firewall.ExitCode -ne 0 -or !(Test-RestoreFirewall $network $node)) { throw 'Firewall chưa được xác minh.' }
        } catch {
            throw 'Windows chưa xác nhận mở HTTPS và mDNS. Chạy lại [2] và đồng ý ở hộp thoại UAC.'
        }
    }

    if (!(Test-WebListener $ip) -or !(Test-NamedWebListener $ip) -or !(Test-CertificateListener $ip) -or !$mdnsReady -or !$mdnsPackageReady -or
        !([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
            Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' })) {
        $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        $previous = Get-RestoreWebAddress
        $oldWeb = @($listeners | Where-Object Port -eq $webPort)
        if ($oldWeb | Where-Object { $_.Address.ToString() -ne $previous }) {
            throw "Cổng $webPort đang được ứng dụng khác sử dụng."
        }
        if ($listeners | Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' }) {
            & $node $runner check
            if ($LASTEXITCODE -ne 0) { throw 'Chưa xác minh được MySQL cục bộ để chuyển dịch vụ sang tên Giao ban.' }
            for ($attempt = 0; $attempt -lt 20; $attempt++) {
                $busy = @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpConnections() |
                    Where-Object { $_.State -eq 'Established' -and $_.LocalEndPoint.Port -in 3019,443 -and
                        $_.LocalEndPoint.Address.ToString() -in @($ip, $previous) })
                if (!$busy.Count) { break }
                Start-Sleep -Milliseconds 500
            }
            if ($busy.Count) { throw 'Giao ban đang có kết nối. Đợi các khoa hoàn tất rồi chạy lại [2] để bật tên Giao ban.' }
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
            Write-Host 'Đang đợi web hoàn tất dừng các kết nối HTTPS cũ...'
            $deadline = (Get-Date).AddSeconds(10)
            while (Test-WebListener $previous) {
                if ((Get-Date) -ge $deadline) {
                    throw 'Web cũ chưa dừng được sau 10 giây. Kiểm tra tiến trình Giao ban giữ cổng 3019 trước khi chạy lại.'
                }
                Start-Sleep -Milliseconds 250
            }
        }
        if (!(Test-Path -LiteralPath (Join-Path $state 'office-tls') -PathType Container)) {
            & (Join-Path $restore 'Setup-OfficeHttps.ps1') -LanIp $ip
            Write-OperationsMobileProfile $restore
        } else {
            Update-RestoreCertificate $restore $ip
        }
        foreach ($file in 'run.cjs','mdns.cjs','certificates.cjs') {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot "operations\$file") -Destination (Join-Path $restore "lan-trial\$file")
        }
        foreach ($file in 'package.json','package-lock.json') {
            Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $restore $file)
        }
        & $node -e "try { require('./node_modules/@homebridge/ciao'); require('./node_modules/qrcode') } catch { process.exit(1) }"
        if ($LASTEXITCODE -ne 0) { Install-OperationsPackages $restore $node }
        if (Test-Path -LiteralPath $namedMarker) { Remove-Item -LiteralPath $namedMarker }
        if (Test-NamedWebListener $ip) {
            throw 'Cổng HTTPS 443 đang được dùng. Kiểm tra dịch vụ đang dùng cổng này trước khi chạy lại.'
        }
        if (Test-CertificateListener $ip) {
            throw 'Cổng 3020 đang được dùng. Nhờ IT kiểm tra trước khi mở trang tải chứng chỉ.'
        }
        $publicCa = Join-Path $restore 'giao-ban-lan-ca.cer'
        $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($publicCa)
        if (!(Test-Path -LiteralPath "Cert:\CurrentUser\Root\$($certificate.Thumbprint)")) {
            Import-Certificate -FilePath $publicCa -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
        }

        Write-GiaoBanStep 3 4 'Khởi động MySQL và web Giao ban'
        Write-Host 'Đang đợi MySQL cục bộ 127.0.0.1:33319 và web HTTPS sẵn sàng...'
        $webLog = Join-Path $restore '.lan-trial\launcher-web.log'
        $errorLog = Join-Path $restore '.lan-trial\launcher-errors.log'
        $arguments = @($runner, 'start', $ip, 'giaoban-ttytbinhlong.local')
        $service = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $restore `
            -WindowStyle Hidden -RedirectStandardOutput $webLog -RedirectStandardError $errorLog -PassThru
        $deadline = (Get-Date).AddSeconds(80)
        $started = Get-Date
        $showWait = ![Console]::IsOutputRedirected
        while (!(Test-WebListener $ip) -or !(Test-NamedWebListener $ip) -or !(Test-CertificateListener $ip) -or !(Test-Path -LiteralPath $namedMarker)) {
            if ($service.HasExited) { throw "Giao ban dừng khi khởi động. Xem $errorLog và .lan-trial\mysql.log." }
            if ((Get-Date) -ge $deadline) { throw "Giao ban chưa mở cổng $webPort. Xem $errorLog và .lan-trial\mysql.log." }
            if ($showWait) {
                $elapsed = [int]((Get-Date) - $started).TotalSeconds
                Write-Progress -Activity 'Khởi động Giao ban' -Status "Đang đợi dịch vụ · $elapsed giây"
            }
            Start-Sleep -Milliseconds 500
        }
        if ($showWait) { Write-Progress -Activity 'Khởi động Giao ban' -Completed }
    } else {
        Write-GiaoBanStep 3 4 'Kiểm tra web và MySQL đang chạy'
    }
    $url = 'https://giaoban-ttytbinhlong.local/'
    Write-GiaoBanStep 4 4 'Xác minh HTTPS và chuẩn bị mở trình duyệt'
    & $node -e $probe $url
    if ($LASTEXITCODE -ne 0) { throw "Chưa xác minh được HTTPS tại $url." }

    & $node $runner check
    if ($LASTEXITCODE -ne 0) { throw 'Chưa xác minh được MySQL của bản khôi phục.' }

    Write-Host 'MySQL cục bộ đã sẵn sàng.' -ForegroundColor Green
    Write-Host "Web HTTPS đã sẵn sàng tại $url" -ForegroundColor Green
    Write-Host "Địa chỉ các khoa cùng LAN: $url" -ForegroundColor Cyan
    Write-Host "mDNS đang phát tên theo IP $ip trên $($network.Interface)." -ForegroundColor Green
    Write-Host "Card mạng $($network.Interface) · MAC $($network.Mac)" -ForegroundColor Gray
    Write-Host 'Thiết bị cần hỗ trợ mDNS và tin cậy CA nội bộ để HTTPS được xác nhận.' -ForegroundColor Gray
    try {
        $deviceTrust = Export-OperationsDeviceTrust $restore
        Write-Host "Bộ CA cho IT cài trước trên thiết bị: $deviceTrust" -ForegroundColor Cyan
        Write-Host "Tệp cài Windows cho máy khoa: $(Join-Path $deviceTrust 'Cai chung chi Giao ban.cmd')" -ForegroundColor Cyan
    } catch {
        Write-Warning "Chưa xuất được bộ CA cho thiết bị. Kiểm tra giao-ban-lan-ca.cer trên máy chủ. $($_.Exception.Message)"
    }
    Write-Host 'QUÉT QR TRÊN ĐIỆN THOẠI ĐỂ TẢI CHỨNG CHỈ' -ForegroundColor Cyan
    & $node '.\lan-trial\certificates.cjs' $ip
    if ($LASTEXITCODE -ne 0) { throw 'Chưa xác minh được trang tải CA trong LAN. Kiểm tra cổng 3020 và nhật ký dịch vụ.' }
    Write-Host 'Trang HTTP chỉ tải CA công khai. Chọn Android hoặc iPhone, đối chiếu mã SHA-256 rồi xác nhận cài trên điện thoại.' -ForegroundColor Gray
    Write-Host 'Nhật ký khởi động nằm trong build\restore-ops\.lan-trial (mysql.log và launcher-web.log).'

    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @(
        '-NoLogo', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $PSCommandPath), '-Tray'
    )
    Start-Process $url
    Write-GiaoBanComplete 'Web HTTPS đã sẵn sàng'
    Write-Host 'Dịch vụ chạy nền. Dùng biểu tượng Giao ban cạnh đồng hồ hoặc trong mục ^ để dừng.'
    Write-Host 'Nếu đổi mạng hoặc IP, tắt dịch vụ rồi chọn [2] để phát lại tên mDNS.' -ForegroundColor Gray
}

if ($Menu) {
    Show-GiaoBanMenu $PSCommandPath $restore
    exit 0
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
    if (!$ownsLock) { throw 'Một cửa sổ Setup hoặc khởi động Giao ban đang chạy.' }
    if ($Backup -or $RestoreBackup) {
        . (Join-Path $PSScriptRoot 'backup-operations.ps1')
        Run-OperationsBackup $project $restore -Import:$RestoreBackup
    } elseif ($Setup) {
        Prepare-OperationsProject $project $restore
    } else {
        Open-RestoredReport
    }
} catch {
    $stage = if ($script:giaoBanCurrentStep) { " · $script:giaoBanCurrentStep" } else { '' }
    $failure = if ($Setup) { 'SETUP CHƯA HOÀN TẤT' } else { 'CHƯA HOÀN TẤT' }
    Write-Host ""
    Write-Host "  $failure$stage" -ForegroundColor Red
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($ownsLock) { $launchLock.ReleaseMutex() }
    $launchLock.Dispose()
}
