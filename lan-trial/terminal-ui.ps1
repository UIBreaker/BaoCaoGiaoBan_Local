function Write-GiaoBanHeader([string] $subtitle) {
    $border = '═' * 54
    $title = '  >_  BÁO CÁO GIAO BAN  /  BÌNH LONG'
    Write-Host ''
    Write-Host "  ╔$border╗" -ForegroundColor DarkCyan
    Write-Host ('  ║{0}║' -f $title.PadRight(54)) -ForegroundColor Cyan
    Write-Host "  ╚$border╝" -ForegroundColor DarkCyan
    Write-Host "  $subtitle" -ForegroundColor Gray
    Write-Host ''
}

function Write-GiaoBanStep([int] $step, [int] $total, [string] $label) {
    $script:giaoBanCurrentStep = "Bước $step/$total - $label"
    $completed = [math]::Floor(22 * ($step - 1) / $total)
    $percent = [math]::Floor(100 * ($step - 1) / $total)
    $bar = ('█' * $completed) + ('░' * (22 - $completed))
    Write-Host ''
    Write-Host ('  [{0}] {1,3}%   [{2}/{3}] {4}' -f $bar, $percent, $step, $total, $label) -ForegroundColor Cyan
}

function Write-GiaoBanComplete([string] $label) {
    Write-Host ''
    Write-Host ('  [{0}] 100%   {1}' -f ('█' * 22), $label) -ForegroundColor Green
}

function Show-GiaoBanMenu([string] $launcher, [string] $runtime) {
    $actions = @{
        '1' = @{ Title = 'Setup dự án'; Command = '-Setup'; Description = 'Cài thành phần và chuẩn bị MySQL.' }
        '2' = @{ Title = 'Chạy Báo Cáo Giao Ban'; Command = '-Start'; Description = 'Bật dịch vụ, mở trình duyệt và hiện cách giữ IP.' }
        '3' = @{ Title = 'Sao lưu dữ liệu'; Command = '-Backup'; Description = 'Tạo bản sao .giaoban có mã hóa.' }
        '4' = @{ Title = 'Nhập bản sao lưu'; Command = '-RestoreBackup'; Description = 'Kiểm tra tệp .giaoban trước khi thay dữ liệu.' }
    }
    $powershell = Join-Path $PSHOME 'powershell.exe'
    $interactive = ![Console]::IsInputRedirected -and ![Console]::IsOutputRedirected
    while ($true) {
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader 'Bảng điều khiển máy chủ LAN'
        $ready = Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf
        $state = if ($ready) { 'Kho dữ liệu đã chuẩn bị' } else { 'Chưa Setup' }
        Write-Host "  TRẠNG THÁI   $state" -ForegroundColor $(if ($ready) { 'Green' } else { 'Yellow' })
        Write-Host ''
        foreach ($key in '1','2','3','4') {
            $action = $actions[$key]
            Write-Host "  [$key]  " -ForegroundColor Cyan -NoNewline
            Write-Host $action.Title -ForegroundColor White
            Write-Host "       $($action.Description)" -ForegroundColor Gray
        }
        Write-Host '  [0]  Thoát menu' -ForegroundColor DarkCyan
        do {
            Write-Host ''
            Write-Host '  Nhập số rồi nhấn Enter  ›  ' -ForegroundColor Cyan -NoNewline
            $line = [Console]::ReadLine()
            if ($null -eq $line) { return }
            $choice = $line.Trim()
            if ($choice -eq '0') { return }
            if (!$actions.ContainsKey($choice)) { Write-Host '  Chọn một số từ 0 đến 4.' -ForegroundColor Yellow }
        } until ($actions.ContainsKey($choice))
        $action = $actions[$choice]
        if ($interactive) { Clear-Host }
        Write-GiaoBanHeader $action.Title
        & $powershell -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File $launcher $action.Command
        if ($LASTEXITCODE -ne 0) { Write-Host '  Thao tác chưa hoàn tất. Xem thông báo ở trên.' -ForegroundColor Red }
        Write-Host ''
        Write-Host '  Nhấn Enter để quay lại menu.' -ForegroundColor Cyan
        if ($null -eq [Console]::ReadLine()) { return }
    }
}
