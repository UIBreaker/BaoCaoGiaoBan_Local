param([switch] $Menu, [switch] $Start, [switch] $Stop, [switch] $Tray, [switch] $Setup, [switch] $Backup, [switch] $RestoreBackup)

$ErrorActionPreference = 'Stop'
if (!$Tray) {
    if (![Console]::IsOutputRedirected) { try { & chcp.com 65001 > $null } catch {} }
    $utf8 = [Text.UTF8Encoding]::new($false)
    [Console]::InputEncoding = $utf8
    [Console]::OutputEncoding = $utf8
    $OutputEncoding = $utf8
}
$networkScript = Join-Path $PSScriptRoot 'restore-network.ps1'
. $networkScript
. (Join-Path $PSScriptRoot 'terminal-ui.ps1')
. (Join-Path $PSScriptRoot 'prepare-operations.ps1')
. (Join-Path $PSScriptRoot 'tray-icons.ps1')
$webPort = 3019
$project = Split-Path -Parent $PSScriptRoot
$restore = Join-Path $project 'build\restore-ops'
$runner = '.\lan-trial\operations\run.cjs'
$env:GIAOBAN_DATA_DIR = Get-OperationsDataDirectory $restore
$hostname = Join-Path $env:GIAOBAN_DATA_DIR 'office-tls\hostname.txt'

# Node validates the server against the bundled public LAN CA and connects directly.
$probe = @'
const https = require('node:https');
const { readFileSync } = require('node:fs');
const { X509Certificate } = require('node:crypto');
const ca = new X509Certificate(readFileSync(require('node:path').join(process.env.GIAOBAN_DATA_DIR, 'giao-ban-lan-ca.cer'))).toString();
const directIp = process.argv[2];
const options = { ca, agent: false, rejectUnauthorized: true, timeout: 15000 };
if (directIp) options.lookup = (host, opts, cb) => opts && opts.all ? cb(null, [{ address: directIp, family: 4 }]) : cb(null, directIp, 4);
const request = https.get(process.argv[1], options, response => {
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
        $logo = Join-Path $project 'client\public\favicon.png'
        $activeLogo = New-GiaoBanTrayIcon $logo
        $inactiveLogo = New-GiaoBanTrayIcon $logo -Monochrome
        $menu = [Windows.Forms.ContextMenuStrip]::new()
        $status = $menu.Items.Add('Đang kiểm tra Giao ban...')
        $status.Enabled = $false
        $open = $menu.Items.Add('Mở Giao ban')
        $trayState = @{ Url = $null }
        $open.Add_Click({ if ($trayState.Url) { Start-Process $trayState.Url } })
        $stop = $menu.Items.Add('Tắt dịch vụ')
        $menu.Items.Add([Windows.Forms.ToolStripSeparator]::new()) | Out-Null
        $menu.Items.Add('Chứng chỉ cho thiết bị').Add_Click({
            $publicCa = Join-Path $env:GIAOBAN_DATA_DIR 'giao-ban-lan-ca.cer'
            if (Test-Path -LiteralPath $publicCa) {
                $folder = Join-Path $env:GIAOBAN_DATA_DIR ('chung-chi-thiet-bi-' + (Get-OperationsSha256 $publicCa).Substring(0, 12))
                if (Test-Path -LiteralPath $folder) { Start-Process $folder }
            }
        })
        $menu.Items.Add('Xem nhật ký khởi động').Add_Click({
            $log = Join-Path $env:GIAOBAN_DATA_DIR 'logs\watchdog.log'
            if (Test-Path -LiteralPath $log) { Start-Process notepad.exe -ArgumentList ('"{0}"' -f $log) }
        })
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
                $icon.Icon = $inactiveLogo
                $icon.Text = 'Giao ban - Đang tắt dịch vụ'
            } elseif ($open.Enabled) {
                $icon.Icon = $activeLogo
                $namedMarker = Join-Path $env:GIAOBAN_DATA_DIR 'mdns-ready-ip.txt'
                $namedReady = (Test-Path -LiteralPath $namedMarker) -and
                    [IO.File]::ReadAllText($namedMarker).Trim() -eq $trayIp -and (Test-NamedWebListener $trayIp)
                if ($namedReady) {
                    try {
                        $resolved = @([Net.Dns]::GetHostAddresses('giaoban-ttytbinhlong.local') | Select-Object -ExpandProperty IPAddressToString -Unique)
                        $namedReady = $resolved.Count -eq 1 -and $resolved[0] -eq $trayIp
                    } catch { $namedReady = $false }
                }
                $trayState.Url = if ($namedReady) { 'https://giaoban-ttytbinhlong.local/' } else { "https://${trayIp}:${webPort}/" }
                $icon.Text = 'Giao ban - Đang chạy'
            } else {
                $icon.Icon = $inactiveLogo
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
                $node = Join-Path $env:GIAOBAN_DATA_DIR 'tools\node\node.exe'
                if (!(Test-Path -LiteralPath $node)) { $node = Find-OperationsNode $project }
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
        if ($activeLogo) { $activeLogo.Dispose() }
        if ($inactiveLogo) { $inactiveLogo.Dispose() }
        if ($menu) { $menu.Dispose() }
        $trayLock.ReleaseMutex()
        $trayLock.Dispose()
    }
}

function Start-RestoreTray {
    # ZIP downloads can preserve old timestamps; reload only our own tray.
    $session = (Get-Process -Id $PID).SessionId
    $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $pattern = '(?i)-File\s+"' + [regex]::Escape($PSCommandPath) + '"\s+-Tray\s*$'
    try {
        foreach ($candidate in Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
            Where-Object { $_.SessionId -eq $session -and $_.CommandLine -match $pattern -and $_.CreationDate }) {
            if ((Invoke-CimMethod -InputObject $candidate -MethodName GetOwnerSid -ErrorAction Stop).Sid -ne $userSid) { continue }
            $current = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $candidate.ProcessId)
            if ($current.CreationDate -eq $candidate.CreationDate -and $current.CommandLine -eq $candidate.CommandLine) {
                Stop-Process -Id $candidate.ProcessId -ErrorAction Stop
            }
        }
    } catch { Write-Warning 'Chưa tải lại được biểu tượng cũ. Chọn Ẩn biểu tượng rồi chạy lại [2].' }
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @(
        '-NoLogo', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $PSCommandPath), '-Tray'
    )
}

function Ensure-LocalMachineCaTrust([string] $publicCa) {
    if (!(Test-Path -LiteralPath $publicCa -PathType Leaf)) { return [pscustomobject]@{ Trusted = $false; NewlyInstalled = $false } }
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($publicCa)
    try {
        $thumb = $certificate.Thumbprint
        if ((Test-Path -LiteralPath "Cert:\CurrentUser\Root\$thumb") -or (Test-Path -LiteralPath "Cert:\LocalMachine\Root\$thumb")) {
            return [pscustomobject]@{ Trusted = $true; NewlyInstalled = $false }
        }
        Write-Host '  Đang cài chứng chỉ CA nội bộ vào Windows cho máy chủ này (chọn Yes nếu được hỏi)...' -ForegroundColor Yellow
        try {
            Import-Certificate -FilePath $publicCa -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
        } catch {}
        try {
            $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
            if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
                Import-Certificate -FilePath $publicCa -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
            }
        } catch {}
        $trusted = [bool]((Test-Path -LiteralPath "Cert:\CurrentUser\Root\$thumb") -or (Test-Path -LiteralPath "Cert:\LocalMachine\Root\$thumb"))
        return [pscustomobject]@{ Trusted = $trusted; NewlyInstalled = $trusted }
    } finally {
        $certificate.Dispose()
    }
}

function Clear-ServerBrowserNotSecure([bool] $NewlyInstalled) {
    if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { return }
    # Reuse the verified surgical ssl_cert_decisions helper from windows-ca-installer.cmd.
    $tplPath = Join-Path $PSScriptRoot 'windows-ca-installer.cmd'
    if (!(Test-Path -LiteralPath $tplPath -PathType Leaf)) { return }
    try {
        $rawTpl = [IO.File]::ReadAllText($tplPath, [Text.Encoding]::UTF8)
        $marker = '# GIAOBAN_CA_POWERSHELL'
        $payload = $rawTpl.Substring($rawTpl.LastIndexOf($marker) + $marker.Length)
        $ast = [Management.Automation.Language.Parser]::ParseInput($payload, [ref]$null, [ref]$null)
        foreach ($fn in $ast.FindAll({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in 'Find-JsonObjectEnd','Remove-GiaoBanSslDecision','Clear-GiaoBanChromiumExceptions' }, $false)) {
            . ([scriptblock]::Create($fn.Extent.Text))
        }
    } catch { return }

    $userDataRoots = @(
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'),
        (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'),
        (Join-Path $env:LOCALAPPDATA 'CocCoc\Browser\User Data'),
        (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\User Data')
    )
    $hasStaleDecision = $false
    foreach ($root in $userDataRoots) {
        if (!(Test-Path -LiteralPath $root -PathType Container)) { continue }
        foreach ($dir in Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' }) {
            $pref = Join-Path $dir.FullName 'Preferences'
            if (!(Test-Path -LiteralPath $pref -PathType Leaf)) { continue }
            try {
                $content = [IO.File]::ReadAllText($pref, [Text.Encoding]::UTF8)
                if ($content -match '"ssl_cert_decisions"' -and $content -match 'giaoban-ttytbinhlong\.local|giaoban\.ttytbinhlong\.internal') {
                    $hasStaleDecision = $true
                    break
                }
            } catch {}
        }
        if ($hasStaleDecision) { break }
    }
    $runningBrowser = [bool](Get-Process -Name chrome, msedge, brave, browser -ErrorAction SilentlyContinue)
    if ($hasStaleDecision -or ($NewlyInstalled -and $runningBrowser)) {
        Write-Host ''
        $clean = Clear-GiaoBanChromiumExceptions
        if ($clean.CleanedProfiles -gt 0 -or $clean.Restarted) {
            Write-Host '  ✓  Đã xóa trạng thái "Không bảo mật" cũ và làm mới trình duyệt.' -ForegroundColor Green
        }
    }
}

function Open-RestoredReport {
    Write-GiaoBanStep 1 4 'Kiểm tra hệ thống và chọn mạng nội bộ' -Compact
    if (!(Test-Path -LiteralPath (Join-Path $env:GIAOBAN_DATA_DIR 'initialized'))) { throw 'Máy này chưa Setup Giao ban. Hãy chọn [1] Setup dự án trước.' }
    $node = Join-Path $env:GIAOBAN_DATA_DIR 'tools\node\node.exe'
    if (!(Test-Path -LiteralPath $node)) { $node = Find-OperationsNode $project }
    if (!$node) { throw 'Thiếu Node.js. Hãy chọn [1] Setup dự án.' }
    [void](Read-OperationsConfig $restore $node)
    $network = Select-RestoreLanAddress
    $ip = $network.Address
    Set-Location -LiteralPath $restore
    $uiLog = Join-Path $env:GIAOBAN_DATA_DIR 'logs\launcher-ui.log'
    $publicCa = Join-Path $env:GIAOBAN_DATA_DIR 'giao-ban-lan-ca.cer'
    $caPfx = Join-Path $env:GIAOBAN_DATA_DIR 'office-tls\ca.pfx'

    $watchdogRunning = [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq 33320)
    if ($watchdogRunning) {
        $currentHostIp = Get-RestoreWebAddress
        if ($currentHostIp -ne $ip -or !(Test-WebListener $ip) -or !(Test-NamedWebListener $ip)) {
            Write-Host "  Phát hiện đổi mạng/IP ($currentHostIp -> $ip). Đang khởi động lại dịch vụ trên mạng mới..." -ForegroundColor Yellow
            & $node $runner stop | Out-Null
            if ($LASTEXITCODE -ne 0) { throw 'Không dừng được dịch vụ cũ để chuyển sang mạng mới.' }
            $watchdogRunning = $false
        }
    }

    $caTrust = [pscustomobject]@{ Trusted = $false; NewlyInstalled = $false }
    if (!$watchdogRunning) {
        foreach ($file in 'Setup-OfficeHttps.ps1','archive.ps1','backup.cjs','certificates.cjs','mdns.cjs','run.cjs','watchdog.cjs') {
            $src = Join-Path $PSScriptRoot "operations\$file"
            $dst = Join-Path $restore "lan-trial\operations\$file"
            if ((Test-Path -LiteralPath $src -PathType Leaf) -and (Test-Path -LiteralPath (Split-Path $dst -Parent) -PathType Container)) {
                Copy-Item -LiteralPath $src -Destination $dst -Force
            }
        }
        $caTplSrc = Join-Path $PSScriptRoot 'windows-ca-installer.cmd'
        $caTplDst = Join-Path $restore 'lan-trial\windows-ca-installer.cmd'
        if ((Test-Path -LiteralPath $caTplSrc -PathType Leaf) -and (Test-Path -LiteralPath (Split-Path $caTplDst -Parent) -PathType Container)) {
            Copy-Item -LiteralPath $caTplSrc -Destination $caTplDst -Force
        }
        if (!(Test-RestoreFirewall $network $node)) {
            Write-Host '  Windows cần xác nhận mở cổng nội bộ (443, 3019, 3020, mDNS 5353). Chọn Yes khi được hỏi.' -ForegroundColor Yellow
            $firewall = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList @(
                '-NoProfile','-ExecutionPolicy','Bypass','-File',('"{0}"' -f $networkScript),'-EnableFirewallFor',$network.Id.ToString(),'-NodePath',('"{0}"' -f $node))
            if ($firewall.ExitCode -ne 0) { throw 'Chưa mở được tường lửa nội bộ (UAC). Hãy chạy lại [2] và chọn Yes.' }
        }
        $needRotate = (Test-Path -LiteralPath $publicCa) -and !(Test-Path -LiteralPath $caPfx) -and
            (!(Test-Path -LiteralPath (Join-Path $env:GIAOBAN_DATA_DIR 'office-tls\server.pfx')) -or (Get-RestoreWebAddress) -ne $ip)
        $psExe = Join-Path $PSHOME 'powershell.exe'
        $tlsArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $restore 'lan-trial\operations\Setup-OfficeHttps.ps1'),
            '-LanIp', $ip, '-DataDirectory', $env:GIAOBAN_DATA_DIR, '-Renew')
        if ($needRotate) {
            Write-Host '  CA cũ không có khóa ký di động; đang tạo CA mới tương thích sao lưu & chuyển máy...' -ForegroundColor Yellow
            $tlsArgs += '-RotateCa'
        }
        $tlsResult = Invoke-GiaoBanProcess $psExe $tlsArgs $restore $uiLog "Chuẩn bị chứng chỉ HTTPS cho $ip"
        if ($tlsResult.ExitCode -ne 0) { throw "Chưa tạo được chứng chỉ HTTPS cho $ip. Xem nhật ký $uiLog." }
        $caTrust = Ensure-LocalMachineCaTrust $publicCa
        [IO.File]::WriteAllText((Join-Path $env:GIAOBAN_DATA_DIR 'service.json'), (@{ ip=$ip; mac=$network.Mac; interface=$network.Interface; kind=$network.Kind } | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
        Limit-OperationsLog (Join-Path $env:GIAOBAN_DATA_DIR 'logs\bootstrap.log')
        Start-Process -FilePath $node -ArgumentList @($runner,'start',$ip,'giaoban-ttytbinhlong.local') -WorkingDirectory $restore `
            -WindowStyle Hidden -RedirectStandardOutput (Join-Path $env:GIAOBAN_DATA_DIR 'logs\bootstrap-out.log') -RedirectStandardError (Join-Path $env:GIAOBAN_DATA_DIR 'logs\bootstrap.log') | Out-Null
    } else {
        $caTrust = Ensure-LocalMachineCaTrust $publicCa
    }
    Write-GiaoBanStep 2 4 'Đợi watchdog, MySQL và HTTPS sẵn sàng' -Compact
    $deadline = (Get-Date).AddSeconds(90)
    $started = Get-Date
    while (!(Test-Path -LiteralPath (Join-Path $env:GIAOBAN_DATA_DIR 'mdns-ready-ip.txt')) -or !(Test-WebListener $ip) -or !(Test-NamedWebListener $ip)) {
        if ((Get-Date) -ge $deadline) { throw "HTTPS chưa sẵn sàng trên $ip. Xem nhật ký logs\watchdog.log và logs\error.log trong $env:GIAOBAN_DATA_DIR." }
        Write-GiaoBanActivity 'Khởi động MySQL, HTTPS và mDNS (.local)' $started
        Start-Sleep -Milliseconds 120
    }
    Write-GiaoBanDone 'MySQL, HTTPS và tên miền .local đã sẵn sàng' ((Get-Date) - $started)
    Write-GiaoBanStep 3 4 'Kiểm tra HTTPS và MySQL' -Compact
    $url = 'https://giaoban-ttytbinhlong.local/'
    $openUrl = $url
    $localMdnsUnsupported = $false
    $result = Invoke-GiaoBanProcess $node @('-e',$probe,($url + 'api/health')) $restore $uiLog 'Healthcheck App + MySQL (.local)'
    if ($result.ExitCode -ne 0) {
        $errDetail = ($result.ErrorOutput -replace '\s+', ' ').Trim()
        # Windows 10 pre-1803 lacks a built-in OS .local mDNS client even though the server broadcasts mDNS to the LAN.
        if ($errDetail -match 'ENOTFOUND|EAI_AGAIN') {
            $namedDirect = Invoke-GiaoBanProcess $node @('-e',$probe,($url + 'api/health'),$ip) $restore $uiLog "Healthcheck HTTPS 443 trực tiếp ($ip)"
            $ipDirect = Invoke-GiaoBanProcess $node @('-e',$probe,"https://${ip}:${webPort}/api/health") $restore $uiLog "Healthcheck HTTPS ${webPort} ($ip)"
            if ($namedDirect.ExitCode -ne 0 -or $ipDirect.ExitCode -ne 0) {
                $detail2 = (($namedDirect.ErrorOutput + ' ' + $ipDirect.ErrorOutput) -replace '\s+', ' ').Trim()
                throw "Kiểm tra kết nối trực tiếp trên $ip thất bại ($detail2). Xem nhật ký trong $env:GIAOBAN_DATA_DIR\logs."
            }
            $localMdnsUnsupported = $true
            $openUrl = "https://${ip}:${webPort}/"
        } else {
            throw "Kiểm tra kết nối $url thất bại ($errDetail). Xem nhật ký trong $env:GIAOBAN_DATA_DIR\logs."
        }
    }
    Write-GiaoBanStep 4 4 'Xuất bộ chứng chỉ và mở trình duyệt' -Compact
    $deviceTrust = Export-OperationsDeviceTrust $restore
    Write-GiaoBanComplete 'GIAO BAN ĐÃ SẴN SÀNG' -Compact
    Write-RestoreNetworkSummary $network $env:GIAOBAN_DATA_DIR $url $deviceTrust $caTrust.Trusted
    if ($localMdnsUnsupported) {
        Write-Host ''
        Write-Host '  Lưu ý: Windows 10 bản cũ trên máy chủ này chưa tự phân giải tên .local.' -ForegroundColor Yellow
        Write-Host "  Máy chủ sẽ mở bằng $openUrl — các máy khoa Windows 10 mới/11 & điện thoại" -ForegroundColor Gray
        Write-Host "  vẫn truy cập bình thường qua $url (hoặc $openUrl)." -ForegroundColor Gray
    }
    if ($caTrust.Trusted) {
        Clear-ServerBrowserNotSecure $caTrust.NewlyInstalled
    } else {
        Write-Host ''
        Write-Host "  Cảnh báo: Chưa cài được CA vào Windows. Chạy $deviceTrust\Cai chung chi Giao ban.cmd" -ForegroundColor Yellow
    }
    Start-RestoreTray
    Start-Process $openUrl
    Write-Host ''
    Write-Host '  Dịch vụ chạy nền sau khi đóng cửa sổ này. Nhấp phải logo Giao ban cạnh đồng hồ để tắt.' -ForegroundColor Gray
}

function Stop-RestoredReport {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    $watchdog = $listeners | Where-Object { $_.Port -eq 33320 -and $_.Address.ToString() -eq '127.0.0.1' }
    if (!$watchdog) {
        if ($listeners | Where-Object Port -in 33319, 33321, 3019) {
            throw 'Không tìm thấy watchdog (cổng 33320), nhưng web hoặc MySQL vẫn đang chiếm cổng.'
        }
        Write-Host '  Dịch vụ hiện đang tắt.' -ForegroundColor Yellow
        return
    }
    $node = Join-Path $env:GIAOBAN_DATA_DIR 'tools\node\node.exe'
    if (!(Test-Path -LiteralPath $node -PathType Leaf)) { $node = Find-OperationsNode $project }
    if (!$node) { throw 'Thiếu Node.js. Hãy chọn [1] Setup dự án.' }
    $uiLog = Join-Path $env:GIAOBAN_DATA_DIR 'logs\launcher-ui.log'
    Write-GiaoBanStep 1 2 'Gửi lệnh tắt web, HTTPS và MySQL an toàn' -Compact
    $stopResult = Invoke-GiaoBanProcess $node @((Join-Path $restore 'lan-trial\operations\run.cjs'), 'stop') $restore $uiLog 'Dừng dịch vụ Giao ban an toàn'
    if ($stopResult.ExitCode -ne 0) {
        $detail = ($stopResult.ErrorOutput -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 3) -join ' '
        throw $(if ($detail) { "Không dừng được dịch vụ Giao ban: $detail" } else { 'Không dừng được dịch vụ Giao ban. Xem nhật ký logs\watchdog.log.' })
    }
    Write-GiaoBanStep 2 2 'Xác nhận đã giải phóng các cổng dịch vụ' -Compact
    $waitStart = Get-Date
    $deadline = $waitStart.AddSeconds(20)
    while ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -in 33319, 33320, 33321, 3019) {
        if ((Get-Date) -ge $deadline) { throw 'Dịch vụ hoặc MySQL vẫn đang chiếm cổng 33319/3019. Xem nhật ký logs\watchdog.log.' }
        Write-GiaoBanActivity 'Đợi MySQL và HTTPS đóng cổng' $waitStart
        Start-Sleep -Milliseconds 200
    }
    Write-GiaoBanDone 'Đã giải phóng cổng MySQL và HTTPS' ((Get-Date) - $waitStart)
    Write-GiaoBanComplete 'ĐÃ DỪNG DỊCH VỤ GIAO BAN' -Compact
    Write-Host '  Máy tính và điện thoại sẽ ngừng truy cập cho đến khi bạn chọn [2] để chạy lại.' -ForegroundColor Gray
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
    } elseif ($Stop) {
        Stop-RestoredReport
    } else {
        Open-RestoredReport
    }
} catch {
    Clear-GiaoBanActivity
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
