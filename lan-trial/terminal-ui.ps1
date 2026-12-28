function Clear-GiaoBanActivity {
    if ($script:giaoBanActivityVisible) {
        Write-Host ("`r" + (' ' * $script:giaoBanActivityWidth) + "`r") -NoNewline
        $script:giaoBanActivityVisible = $false
    }
    try { [Console]::CursorVisible = $true } catch {}
}

function Write-GiaoBanActivity([string] $label, [datetime] $started) {
    if ([Console]::IsOutputRedirected) { return }
    $frames = @('⠋','⠙','⠹','⠸','⠼','⠴','⠦','⠧','⠇','⠏')
    $elapsed = (Get-Date) - $started
    $tick = [int]($elapsed.TotalMilliseconds / 95)
    $frame = $frames[$tick % $frames.Count]
    # Smooth bouncing pulse bar (10 cells)
    $barLen = 10
    $cycle = ($barLen - 2) * 2
    $pos = $tick % $cycle
    if ($pos -ge ($barLen - 2)) { $pos = $cycle - $pos }
    $pulse = ('·' * $pos) + '━━' + ('·' * ($barLen - 2 - $pos))
    $clock = '{0:mm\:ss}' -f $elapsed
    $text = "  $frame  [$pulse]  $label  ·  $clock"
    $width = 76
    try { $width = [math]::Max(1, [math]::Min(76, [Console]::WindowWidth - 2)) } catch {}
    if ($text.Length -gt $width) { $text = $text.Substring(0, $width) }
    try { [Console]::CursorVisible = $false } catch {}
    Write-Host ("`r" + $text.PadRight($width)) -NoNewline -ForegroundColor Cyan
    $script:giaoBanActivityVisible = $true
    $script:giaoBanActivityWidth = $width
}

function Write-GiaoBanDone([string] $label, [timespan] $elapsed, [bool] $Failed = $false) {
    Clear-GiaoBanActivity
    if ([Console]::IsOutputRedirected) { return }
    $clock = '{0:mm\:ss}' -f $elapsed
    if ($Failed) {
        Write-Host '  ✗  ' -ForegroundColor Red -NoNewline
        Write-Host $label -ForegroundColor White -NoNewline
        Write-Host "  ($clock)" -ForegroundColor DarkRed
    } else {
        Write-Host '  ✓  ' -ForegroundColor Green -NoNewline
        Write-Host $label -ForegroundColor Gray -NoNewline
        Write-Host "  ($clock)" -ForegroundColor DarkGray
    }
}

function ConvertTo-GiaoBanProcessArgument([string] $value) {
    if ($value.Length -and $value -notmatch '[\s"]') { return $value }
    $escaped = [regex]::Replace($value, '(\\*)"', '$1$1\"')
    $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
}

function Invoke-GiaoBanProcess([string] $executable, [string[]] $arguments, [string] $directory, [string] $log, [string] $label, [string] $StandardInput = '') {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $executable
    $info.Arguments = (($arguments | ForEach-Object { ConvertTo-GiaoBanProcessArgument $_ }) -join ' ')
    $info.WorkingDirectory = $directory
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $info.StandardErrorEncoding = [Text.UTF8Encoding]::new($false)
    if ($StandardInput.Length -gt 0) { $info.RedirectStandardInput = $true }
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $info
    $started = Get-Date
    try {
        [void]$process.Start()
        if ($StandardInput.Length -gt 0) {
            $bytes = [Text.UTF8Encoding]::new($false).GetBytes($StandardInput + "`n")
            try {
                $process.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
                $process.StandardInput.BaseStream.Flush()
            } finally {
                [Array]::Clear($bytes, 0, $bytes.Length)
                $process.StandardInput.Close()
            }
        }
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        while (!$process.WaitForExit(90)) { Write-GiaoBanActivity $label $started }
        $output = $stdout.GetAwaiter().GetResult()
        $errorOutput = $stderr.GetAwaiter().GetResult()
        $elapsed = (Get-Date) - $started
        if ($log) {
            $entry = ("`r`n[{0:yyyy-MM-dd HH:mm:ss}] {1}`r`n{2}{3}" -f (Get-Date), $label, $output, $errorOutput)
            if (Get-Command Add-OperationsLog -ErrorAction SilentlyContinue) { Add-OperationsLog $log $entry }
            else {
                [void][IO.Directory]::CreateDirectory((Split-Path $log -Parent))
                [IO.File]::AppendAllText($log, $entry, [Text.UTF8Encoding]::new($false))
            }
        }
        Write-GiaoBanDone $label $elapsed ($process.ExitCode -ne 0)
        return [pscustomobject]@{ ExitCode = $process.ExitCode; Output = $output; ErrorOutput = $errorOutput }
    } finally { Clear-GiaoBanActivity; $process.Dispose() }
}

function Write-GiaoBanHeader([string] $subtitle) {
    $script:giaoBanCurrentStep = $null
    Clear-GiaoBanActivity
    try {
        $Host.UI.RawUI.WindowTitle = 'Giao ban Bình Long | Máy chủ nội bộ'
        $Host.PrivateData.ProgressForegroundColor = 'Cyan'
        $Host.PrivateData.ProgressBackgroundColor = 'Black'
    } catch {}
    $width = 68
    $top = '  ╭' + ('─' * $width) + '╮'
    $mid = '  ├' + ('─' * $width) + '┤'
    $bot = '  ╰' + ('─' * $width) + '╯'
    $title = '   ✦  GIAO BAN BÌNH LONG'.PadRight($width)
    $org = '      TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG'.PadRight($width)
    $sub = ("   $subtitle").PadRight($width)
    Write-Host ''
    Write-Host $top -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host $title -ForegroundColor Cyan -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host $org -ForegroundColor White -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host $mid -ForegroundColor DarkCyan
    Write-Host '  │' -ForegroundColor DarkCyan -NoNewline
    Write-Host $sub -ForegroundColor Gray -NoNewline
    Write-Host '│' -ForegroundColor DarkCyan
    Write-Host $bot -ForegroundColor DarkCyan
    Write-Host ''
}

function Write-GiaoBanStep([int] $step, [int] $total, [string] $label, [switch] $Compact) {
    Clear-GiaoBanActivity
    $script:giaoBanCurrentStep = "Bước $step/$total - $label"
    $barWidth = 28
    $completed = [math]::Floor($barWidth * ($step - 1) / $total)
    $percent = [math]::Floor(100 * ($step - 1) / $total)
    $donePart = '━' * $completed
    $restPart = '─' * ($barWidth - $completed)
    if (!$Compact) { Write-Host '' }
    Write-Host ('  [{0:00}/{1:00}]  ' -f $step, $total) -ForegroundColor Cyan -NoNewline
    Write-Host $label -ForegroundColor White
    if (!$Compact) {
        Write-Host '           ' -NoNewline
        if ($donePart) { Write-Host $donePart -ForegroundColor Green -NoNewline }
        if ($restPart) { Write-Host $restPart -ForegroundColor DarkGray -NoNewline }
        Write-Host ('  {0,3}%' -f $percent) -ForegroundColor DarkCyan
    }
}

function Write-GiaoBanComplete([string] $label, [switch] $Compact) {
    Clear-GiaoBanActivity
    $width = 68
    Write-Host ''
    Write-Host ('  ╭' + ('─' * $width) + '╮') -ForegroundColor DarkGreen
    Write-Host '  │' -ForegroundColor DarkGreen -NoNewline
    Write-Host ("   ✓  $label").PadRight($width) -ForegroundColor Green -NoNewline
    Write-Host '│' -ForegroundColor DarkGreen
    if (!$Compact) {
        $bar = ('   ' + ('━' * 28) + '  100%').PadRight($width)
        Write-Host '  │' -ForegroundColor DarkGreen -NoNewline
        Write-Host $bar -ForegroundColor DarkGreen -NoNewline
        Write-Host '│' -ForegroundColor DarkGreen
    }
    Write-Host ('  ╰' + ('─' * $width) + '╯') -ForegroundColor DarkGreen
    Write-Host ''
}

function Test-GiaoBanServiceRunning {
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    return [bool]((($listeners | Where-Object Port -eq 3019) -and ($listeners | Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' })) -or
                  ($listeners | Where-Object { $_.Port -eq 33320 -and $_.Address.ToString() -eq '127.0.0.1' }))
}

function Show-GiaoBanMenu([string] $launcher, [string] $runtime) {
    $actions = @{
        '1' = @{ Title = 'SETUP DỰ ÁN'; Tag = 'CÀI ĐẶT'; Command = '-Setup'; Description = 'Chuẩn bị Node.js, MySQL, giao diện và cập nhật mã nguồn.' }
        '2' = @{ Title = 'CHẠY BÁO CÁO GIAO BAN'; Tag = 'KHỞI ĐỘNG'; Command = '-Start'; Description = 'Bật HTTPS nội bộ, hiện chi tiết Wi-Fi/Ethernet và mở trang.' }
        '3' = @{ Title = 'SAO LƯU DỮ LIỆU'; Tag = 'BẢO VỆ'; Command = '-Backup'; Description = 'Đóng gói và mã hóa toàn bộ cơ sở dữ liệu bằng mật khẩu.' }
        '4' = @{ Title = 'NHẬP BẢN SAO LƯU'; Tag = 'KHÔI PHỤC'; Command = '-RestoreBackup'; Description = 'Giải mã, xác minh MySQL và khôi phục từ tệp .giaoban.' }
    }
    $powershell = Join-Path $PSHOME 'powershell.exe'
    $interactive = ![Console]::IsInputRedirected -and ![Console]::IsOutputRedirected
    while ($true) {
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader 'BẢNG ĐIỀU KHIỂN MÁY CHỦ  ·  MẠNG NỘI BỘ (LAN)'
        $dataDir = if (Get-Command Get-OperationsDataDirectory -ErrorAction SilentlyContinue) {
            try { Get-OperationsDataDirectory $runtime } catch { $env:GIAOBAN_DATA_DIR }
        } else { $env:GIAOBAN_DATA_DIR }
        $ready = ($dataDir -and (Test-Path -LiteralPath (Join-Path $dataDir 'initialized') -PathType Leaf)) -or
                 (Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf)
        $running = Test-GiaoBanServiceRunning
        if ($running) {
            Write-Host '  ●  DỊCH VỤ ĐANG CHẠY' -ForegroundColor Green -NoNewline
            Write-Host '   ·   https://giaoban-ttytbinhlong.local/' -ForegroundColor DarkCyan
        } elseif ($ready) {
            Write-Host '  ●  ĐÃ CÀI ĐẶT' -ForegroundColor Yellow -NoNewline
            Write-Host '   ·   Dịch vụ đang tắt (chọn [2] để bật)' -ForegroundColor Gray
        } else {
            Write-Host '  ○  CHƯA CÀI ĐẶT' -ForegroundColor DarkGray -NoNewline
            Write-Host '   ·   Chọn [1] để thiết lập máy chủ lần đầu' -ForegroundColor Gray
        }
        $actions['5'] = if ($running) {
            @{ Title = 'DỪNG DỊCH VỤ'; Tag = 'TẮT DỊCH VỤ'; Command = '-Stop'; Description = 'Tắt web Giao ban, HTTPS nội bộ và MySQL an toàn.' }
        } else {
            @{ Title = 'THOÁT'; Tag = 'ĐÓNG'; Command = $null; Description = 'Dịch vụ đang tắt. Chọn [5] để đóng bảng điều khiển.' }
        }
        Write-Host ''
        foreach ($key in '1','2','3','4','5') {
            $action = $actions[$key]
            Write-Host "  [$key]  " -ForegroundColor Cyan -NoNewline
            Write-Host $action.Title.PadRight(26) -ForegroundColor White -NoNewline
            Write-Host "[$($action.Tag)]" -ForegroundColor DarkCyan
            Write-Host "       $($action.Description)" -ForegroundColor DarkGray
            Write-Host ''
        }
        Write-Host ('  ' + ('─' * 70)) -ForegroundColor DarkCyan
        Write-Host '  [0]  Đóng bảng điều khiển' -ForegroundColor Gray
        do {
            Write-Host ''
            Write-Host '  Chọn tác vụ (0–5)  ›  ' -ForegroundColor Cyan -NoNewline
            $line = [Console]::ReadLine()
            if ($null -eq $line) { return }
            $choice = $line.Trim()
            if ($choice -eq '0' -or ($choice -eq '5' -and !$running)) { return }
            if (!$actions.ContainsKey($choice)) { Write-Host '  Nhập số từ 0 đến 5 rồi nhấn Enter.' -ForegroundColor Yellow }
        } until ($actions.ContainsKey($choice))
        $action = $actions[$choice]
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader "$($action.Title)  ·  $($action.Tag)"
        & $powershell -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File $launcher $action.Command
        Clear-GiaoBanActivity
        if ($LASTEXITCODE -ne 0) {
            Write-Host ''
            Write-Host '  ✗  Thao tác chưa hoàn tất. Xem thông báo lỗi ở trên.' -ForegroundColor Red
        }
        Write-Host ''
        Write-Host ('  ' + ('─' * 70)) -ForegroundColor DarkGray
        Write-Host '  Nhấn Enter để trở về bảng điều khiển...' -ForegroundColor DarkCyan -NoNewline
        if ($null -eq [Console]::ReadLine()) { return }
    }
}
