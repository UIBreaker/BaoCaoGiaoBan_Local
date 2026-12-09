function Clear-GiaoBanActivity {
    if ($script:giaoBanActivityVisible) {
        Write-Host ("`r" + (' ' * $script:giaoBanActivityWidth) + "`r") -NoNewline
        $script:giaoBanActivityVisible = $false
    }
    try { [Console]::CursorVisible = $true } catch {}
}

function Write-GiaoBanActivity([string] $label, [datetime] $started) {
    if ([Console]::IsOutputRedirected) { return }
    $frames = @('◐','◓','◑','◒')
    $elapsed = (Get-Date) - $started
    $frame = $frames[([int]($elapsed.TotalMilliseconds / 180) % $frames.Count)]
    $text = '  {0}  {1}  ·  {2:mm\:ss}' -f $frame, $label, $elapsed
    $width = [math]::Max(1, [math]::Min(76, [Console]::WindowWidth - 2))
    if ($text.Length -gt $width) { $text = $text.Substring(0, $width) }
    try { [Console]::CursorVisible = $false } catch {}
    Write-Host ("`r" + $text.PadRight($width)) -NoNewline -ForegroundColor Cyan
    $script:giaoBanActivityVisible = $true
    $script:giaoBanActivityWidth = $width
}

function ConvertTo-GiaoBanProcessArgument([string] $value) {
    if ($value.Length -and $value -notmatch '[\s"]') { return $value }
    $escaped = [regex]::Replace($value, '(\\*)"', '$1$1\"')
    $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
}

function Invoke-GiaoBanProcess([string] $executable, [string[]] $arguments, [string] $directory, [string] $log, [string] $label) {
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
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $info
    $started = Get-Date
    try {
        [void]$process.Start()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        while (!$process.WaitForExit(120)) { Write-GiaoBanActivity $label $started }
        $output = $stdout.GetAwaiter().GetResult()
        $errorOutput = $stderr.GetAwaiter().GetResult()
        $entry = ("`r`n[{0:yyyy-MM-dd HH:mm:ss}] {1}`r`n{2}{3}" -f (Get-Date), $label, $output, $errorOutput)
        if (Get-Command Add-OperationsLog -ErrorAction SilentlyContinue) { Add-OperationsLog $log $entry }
        else { [IO.File]::AppendAllText($log,$entry,[Text.UTF8Encoding]::new($false)) }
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
    Write-Host ''
    Write-Host ('  ╭' + ('─' * $width) + '╮') -ForegroundColor DarkCyan
    Write-Host ('  │' + '   GIAO BAN BÌNH LONG'.PadRight($width) + '│') -ForegroundColor Cyan
    Write-Host ('  │' + '   TRUNG TÂM Y TẾ KHU VỰC BÌNH LONG'.PadRight($width) + '│') -ForegroundColor White
    Write-Host ('  ╰' + ('─' * $width) + '╯') -ForegroundColor DarkCyan
    Write-Host "  $subtitle" -ForegroundColor Gray
    Write-Host ''
}

function Write-GiaoBanStep([int] $step, [int] $total, [string] $label, [switch] $Compact) {
    Clear-GiaoBanActivity
    $script:giaoBanCurrentStep = "Bước $step/$total - $label"
    $completed = [math]::Floor(20 * ($step - 1) / $total)
    $percent = [math]::Floor(100 * ($step - 1) / $total)
    $bar = ('━' * $completed) + ('·' * (20 - $completed))
    if (!$Compact) { Write-Host '' }
    Write-Host ('  {0:00}/{1:00}  ' -f $step, $total) -ForegroundColor Cyan -NoNewline
    Write-Host $label -ForegroundColor White
    if (!$Compact) { Write-Host ('         {0}  {1,3}%' -f $bar, $percent) -ForegroundColor DarkCyan }
}

function Write-GiaoBanComplete([string] $label, [switch] $Compact) {
    Clear-GiaoBanActivity
    Write-Host ''
    Write-Host ('  ' + ('─' * 68)) -ForegroundColor DarkCyan
    Write-Host "  ✓  $label" -ForegroundColor Green
    if (!$Compact) { Write-Host ('     ' + ('━' * 20) + '  100%') -ForegroundColor Green }
    Write-Host ''
}

function Show-GiaoBanMenu([string] $launcher, [string] $runtime) {
    $actions = @{
        '1' = @{ Title = 'SETUP DỰ ÁN'; Command = '-Setup'; Description = 'Cài đặt và kiểm tra các thành phần cần thiết.' }
        '2' = @{ Title = 'CHẠY BÁO CÁO GIAO BAN'; Command = '-Start'; Description = 'Bật dịch vụ và mở địa chỉ Giao ban cho các khoa.' }
        '3' = @{ Title = 'SAO LƯU DỮ LIỆU'; Command = '-Backup'; Description = 'Tạo bản sao được bảo vệ bằng mật khẩu.' }
        '4' = @{ Title = 'NHẬP BẢN SAO LƯU'; Command = '-RestoreBackup'; Description = 'Kiểm tra và khôi phục dữ liệu từ bản sao.' }
    }
    $powershell = Join-Path $PSHOME 'powershell.exe'
    $interactive = ![Console]::IsInputRedirected -and ![Console]::IsOutputRedirected
    while ($true) {
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader 'BẢNG ĐIỀU KHIỂN MÁY CHỦ  /  LOCAL LAN'
        $ready = Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf
        $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        $running = ($listeners | Where-Object Port -eq 3019) -and ($listeners | Where-Object { $_.Port -eq 33319 -and $_.Address.ToString() -eq '127.0.0.1' })
        $state = if ($running) { 'DỊCH VỤ ĐANG CHẠY' } elseif ($ready) { 'ĐÃ CÀI ĐẶT · DỊCH VỤ ĐÃ TẮT' } else { 'CHƯA CÀI ĐẶT' }
        Write-Host "  ●  $state" -ForegroundColor $(if ($running) { 'Green' } else { 'Gray' })
        Write-Host ''
        foreach ($key in '1','2','3','4') {
            $action = $actions[$key]
            Write-Host "  [$key]  " -ForegroundColor Cyan -NoNewline
            Write-Host $action.Title -ForegroundColor White
            Write-Host "       $($action.Description)" -ForegroundColor DarkGray
            Write-Host ''
        }
        Write-Host ('  ' + ('─' * 68)) -ForegroundColor DarkCyan
        Write-Host '  [0]  Đóng bảng điều khiển' -ForegroundColor Gray
        do {
            Write-Host ''
            Write-Host '  Chọn tác vụ  ›  ' -ForegroundColor Cyan -NoNewline
            $line = [Console]::ReadLine()
            if ($null -eq $line) { return }
            $choice = $line.Trim()
            if ($choice -eq '0') { return }
            if (!$actions.ContainsKey($choice)) { Write-Host '  Nhập số từ 0 đến 4 rồi nhấn Enter.' -ForegroundColor Yellow }
        } until ($actions.ContainsKey($choice))
        $action = $actions[$choice]
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader $action.Title
        & $powershell -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File $launcher $action.Command
        Clear-GiaoBanActivity
        if ($LASTEXITCODE -ne 0) { Write-Host '  Thao tác chưa hoàn tất. Xem thông báo lỗi ở trên.' -ForegroundColor Red }
        Write-Host ''
        Write-Host '  Nhấn Enter để trở về bảng điều khiển.' -ForegroundColor DarkCyan
        if ($null -eq [Console]::ReadLine()) { return }
    }
}
