[CmdletBinding()]
param([ValidateSet('create','restore')][string] $Action, [string] $ApplicationDirectory,
      [string] $DataDirectory = $env:GIAOBAN_DATA_DIR, [string] $Destination, [string] $BackupFile, [string] $Mysqld, [string] $PasswordFile, [string] $NasCredentialFile)

if (!$ApplicationDirectory) { $ApplicationDirectory = Split-Path $PSScriptRoot -Parent }
. (Join-Path $PSScriptRoot 'operations-paths.ps1')

function Invoke-OperationsBackup([string] $runtime, [string] $action, [string] $argument, [string] $extra = '', [string] $password = '', [string] $NodePath = '') {
    $data = if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }
    $node = if ($NodePath -and (Test-Path -LiteralPath $NodePath -PathType Leaf)) { $NodePath } else { Join-Path $data 'tools\node\node.exe' }
    if (!(Test-Path -LiteralPath $node -PathType Leaf)) {
        if (Get-Command Find-OperationsNode -ErrorAction SilentlyContinue) {
            $node = Find-OperationsNode (Split-Path $PSScriptRoot -Parent)
        }
    }
    if (!$node -or !(Test-Path -LiteralPath $node -PathType Leaf)) { $node = (Get-Command node.exe -ErrorAction Stop).Source }
    $arguments = @((Join-Path $runtime 'lan-trial\operations\backup.cjs'), $action, $argument)
    if ($extra) { $arguments += $extra }
    # Windows PowerShell 5.1 otherwise converts native stdin to ASCII.
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    if ($password) { $password | & $node @arguments } else { & $node @arguments }
    if ($LASTEXITCODE -ne 0) { throw 'Sao lưu/khôi phục thất bại. Kiểm tra mật khẩu, tệp bản sao hoặc nhật ký logs\backup.log.' }
}

function Get-OperationsBackupPassword([string] $prompt) {
    $secure = Read-Host $prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
}

function Run-OperationsBackup([string] $project, [string] $runtime, [switch] $Import) {
    $ErrorActionPreference = 'Stop'
    $data = Get-OperationsDataDirectory $runtime
    if (!(Test-Path -LiteralPath (Join-Path $data 'initialized') -PathType Leaf)) {
        throw 'Máy này chưa Setup Giao ban. Hãy chọn [1] Setup dự án trước.'
    }
    $node = Join-Path $data 'tools\node\node.exe'
    if (!(Test-Path -LiteralPath $node -PathType Leaf)) { $node = Find-OperationsNode $project }
    if (!$node) { throw 'Thiếu Node.js. Hãy chọn [1] Setup dự án.' }
    $config = Read-OperationsConfig $runtime $node
    foreach ($file in 'archive.ps1','backup.cjs') {
        $src = Join-Path $PSScriptRoot "operations\$file"
        $dst = Join-Path $runtime "lan-trial\operations\$file"
        if ((Test-Path -LiteralPath $src -PathType Leaf) -and (Test-Path -LiteralPath (Split-Path $dst -Parent) -PathType Container)) {
            Copy-Item -LiteralPath $src -Destination $dst -Force
        }
    }
    Add-Type -AssemblyName System.Windows.Forms
    Write-GiaoBanStep 1 3 $(if ($Import) { 'Chọn tệp sao lưu và nhập mật khẩu' } else { 'Chọn thư mục lưu và đặt mật khẩu' })
    if ($Import) {
        $dialog = [Windows.Forms.OpenFileDialog]::new()
        $dialog.Filter = 'Bản sao lưu Giao ban (*.giaoban)|*.giaoban'
        $dialog.Title = 'Chọn tệp sao lưu Giao ban (.giaoban)'
    } else {
        $dialog = [Windows.Forms.FolderBrowserDialog]::new()
        $dialog.Description = 'Chọn thư mục lưu bản sao lưu (ổ đĩa nội bộ, USB hoặc NAS)'
    }
    try {
        if ($dialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) {
            Write-Host '  Đã hủy thao tác.' -ForegroundColor Yellow
            return
        }
        $argument = if ($Import) { $dialog.FileName } else { $dialog.SelectedPath }
    } finally { $dialog.Dispose() }
    $password = Get-OperationsBackupPassword '  Mật khẩu bản sao lưu (12–256 ký tự)'
    if ($password.Length -lt 12 -or $password.Length -gt 256) { throw 'Mật khẩu bản sao lưu phải dài từ 12 đến 256 ký tự.' }
    if ($Import) {
        if ((Read-Host '  Khôi phục cần dừng dịch vụ, dữ liệu cũ sẽ được giữ lại. Gõ C để tiếp tục') -ine 'C') {
            Write-Host '  Đã hủy khôi phục.' -ForegroundColor Yellow
            return
        }
        Write-GiaoBanStep 2 3 'Dừng dịch vụ và giải phóng cổng MySQL'
        $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        $logFile = Join-Path $data 'logs\backup-ui.log'
        if ($listeners | Where-Object Port -eq 33320) {
            $stopResult = Invoke-GiaoBanProcess $node @((Join-Path $runtime 'lan-trial\operations\run.cjs'), 'stop') $runtime $logFile 'Dừng dịch vụ Giao ban an toàn'
            if ($stopResult.ExitCode -ne 0) { throw 'Không dừng được dịch vụ Giao ban. Hãy tắt từ biểu tượng cạnh đồng hồ rồi thử lại.' }
        }
        $waitStart = Get-Date
        $deadline = $waitStart.AddSeconds(20)
        while ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -in 33319, 33320, 33321, 3019) {
            if ((Get-Date) -ge $deadline) { throw 'Dịch vụ hoặc MySQL vẫn đang chiếm cổng 33319/3019. Hãy tắt dịch vụ trước khi khôi phục.' }
            Write-GiaoBanActivity 'Đợi MySQL và HTTPS đóng cổng' $waitStart
            Start-Sleep -Milliseconds 200
        }
        Clear-GiaoBanActivity
        Write-GiaoBanStep 3 3 'Giải mã, xác minh MySQL và khôi phục dữ liệu'
        $result = Invoke-GiaoBanProcess $node @((Join-Path $runtime 'lan-trial\operations\backup.cjs'), 'restore', $argument, $config.executable) $runtime $logFile 'Giải mã & khôi phục cơ sở dữ liệu MySQL' -StandardInput $password
        if ($result.ExitCode -ne 0) {
            $detail = ($result.ErrorOutput -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 3) -join ' '
            throw $(if ($detail) { "Khôi phục thất bại: $detail" } else { 'Khôi phục thất bại. Kiểm tra lại mật khẩu hoặc tệp sao lưu.' })
        }
        Write-GiaoBanComplete 'ĐÃ NHẬP BẢN SAO LƯU THÀNH CÔNG'
        $preserved = ($result.Output -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
        if ($preserved) { Write-Host "  $preserved" -ForegroundColor Gray }
        Write-Host '  Chọn [2] Chạy Báo Cáo Giao Ban để khởi động lại dịch vụ với dữ liệu mới.' -ForegroundColor Cyan
    } else {
        if ($password -cne (Get-OperationsBackupPassword '  Nhập lại mật khẩu')) { throw 'Hai mật khẩu không giống nhau.' }
        $logFile = Join-Path $data 'logs\backup-ui.log'
        Write-GiaoBanStep 2 3 'Kết nối MySQL và trích xuất dữ liệu an toàn'
        Write-GiaoBanStep 3 3 'Đóng gói và mã hóa AES-256-GCM tệp .giaoban'
        $result = Invoke-GiaoBanProcess $node @((Join-Path $runtime 'lan-trial\operations\backup.cjs'), 'create', $argument) $runtime $logFile 'Sao lưu & mã hóa cơ sở dữ liệu (.giaoban)' -StandardInput $password
        if ($result.ExitCode -ne 0) {
            $detail = ($result.ErrorOutput -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 3) -join ' '
            throw $(if ($detail) { "Sao lưu thất bại: $detail" } else { 'Sao lưu thất bại. Xem nhật ký logs\backup.log.' })
        }
        Write-GiaoBanComplete 'ĐÃ TẠO BẢN SAO LƯU THÀNH CÔNG'
        $saved = ($result.Output -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 1)
        if ($saved) { Write-Host "  Tệp sao lưu : $saved" -ForegroundColor Green }
        Write-Host '  Lưu giữ tệp .giaoban và mật khẩu ở hai nơi riêng biệt.' -ForegroundColor Gray
    }
}

if ($Action) {
    $ErrorActionPreference = 'Stop'
    try {
        $env:GIAOBAN_DATA_DIR = if ($DataDirectory) { $DataDirectory } else { 'C:\BaoCaoGiaoBan_Data' }
        if ($NasCredentialFile) {
            if ($Destination -notmatch '^(\\\\[^\\]+\\[^\\]+)') { throw 'NAS credentials require a UNC destination.' }
            $share = $Matches[1]
            Add-Type -AssemblyName System.Security
            $secret = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($NasCredentialFile),$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)
            try { $credentials = [Text.Encoding]::UTF8.GetString($secret) | ConvertFrom-Json }
            finally { [Array]::Clear($secret,0,$secret.Length) }
            $secure = ConvertTo-SecureString $credentials.password -AsPlainText -Force
            $credential = [PSCredential]::new($credentials.user,$secure)
            $credentials=$null
            New-PSDrive -Name GiaoBanBackup -PSProvider FileSystem -Root $share -Credential $credential -Scope Script -ErrorAction Stop | Out-Null
        }
        if ($Action -eq 'create') {
            if (!$Destination) { $Destination = Join-Path $env:GIAOBAN_DATA_DIR 'backups' }
            if ($PasswordFile) { Invoke-OperationsBackup $ApplicationDirectory 'create' $Destination $PasswordFile }
            else { Invoke-OperationsBackup $ApplicationDirectory 'create' $Destination '' (Get-OperationsBackupPassword 'Backup password') }
        } else {
            if (!$Mysqld -or !$BackupFile) { throw 'Restore requires -Mysqld and -BackupFile; stop the watchdog first.' }
            Invoke-OperationsBackup $ApplicationDirectory 'restore' $BackupFile $Mysqld (Get-OperationsBackupPassword 'Backup password')
        }
    } catch {
        $entry = @{ status='failed'; action=$Action; time=[DateTime]::UtcNow.ToString('o'); error=$_.Exception.Message } | ConvertTo-Json -Compress
        try {
            Add-OperationsLog (Join-Path $env:GIAOBAN_DATA_DIR 'logs\backup-job.log') ($entry + [Environment]::NewLine)
            [IO.File]::WriteAllText((Join-Path $env:GIAOBAN_DATA_DIR 'backup-status.json'), $entry)
        } catch { [Console]::Error.WriteLine('Could not write backup failure status.') }
        [Console]::Error.WriteLine($_.Exception.Message); exit 1
    } finally {
        if (Get-PSDrive -Name GiaoBanBackup -ErrorAction SilentlyContinue) { Remove-PSDrive -Name GiaoBanBackup }
    }
}
