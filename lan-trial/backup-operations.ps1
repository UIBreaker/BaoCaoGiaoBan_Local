[CmdletBinding()]
param([ValidateSet('create','restore')][string] $Action, [string] $ApplicationDirectory,
      [string] $DataDirectory = $env:GIAOBAN_DATA_DIR, [string] $Destination, [string] $BackupFile, [string] $Mysqld, [string] $PasswordFile, [string] $NasCredentialFile)

if (!$ApplicationDirectory) { $ApplicationDirectory = Split-Path $PSScriptRoot -Parent }
. (Join-Path $PSScriptRoot 'operations-paths.ps1')

function Invoke-OperationsBackup([string] $runtime, [string] $action, [string] $argument, [string] $extra = '', [string] $password = '') {
    $data = if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }
    $node = Join-Path $data 'tools\node\node.exe'
    if (!(Test-Path -LiteralPath $node)) { $node = (Get-Command node.exe -ErrorAction Stop).Source }
    $arguments = @((Join-Path $runtime 'lan-trial\operations\backup.cjs'), $action, $argument)
    if ($extra) { $arguments += $extra }
    # Windows PowerShell 5.1 otherwise converts native stdin to ASCII.
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    if ($password) { $password | & $node @arguments } else { & $node @arguments }
    if ($LASTEXITCODE -ne 0) { throw 'Backup/restore failed. Inspect logs\backup.log and backup-status.json; the backup job returns a failure exit code.' }
}

function Get-OperationsBackupPassword([string] $prompt) {
    $secure = Read-Host $prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
}

function Run-OperationsBackup([string] $project, [string] $runtime, [switch] $Import) {
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    if ($Import) {
        $dialog = [Windows.Forms.OpenFileDialog]::new(); $dialog.Filter = 'Giao ban hot backup (*.giaoban)|*.giaoban'
    } else { $dialog = [Windows.Forms.FolderBrowserDialog]::new(); $dialog.Description = 'Backup destination (local disk or NAS)' }
    try {
        if ($dialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { return }
        $argument = if ($Import) { $dialog.FileName } else { $dialog.SelectedPath }
    } finally { $dialog.Dispose() }
    $password = Get-OperationsBackupPassword 'Mật khẩu bản sao lưu (12–256 ký tự)'
    if ($Import) {
        if ((Read-Host 'Khôi phục cần dừng dịch vụ, giữ lại dữ liệu cũ. Gõ C để tiếp tục') -ne 'C') { return }
        $data = Get-OperationsDataDirectory $runtime
        $node = Find-OperationsNode $project
        $config = Read-OperationsConfig $runtime $node
        if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq 33320) {
            & $node (Join-Path $runtime 'lan-trial\operations\run.cjs') stop
            if ($LASTEXITCODE -ne 0) { throw 'Could not stop watchdog safely.' }
        }
        Invoke-OperationsBackup $runtime 'restore' $argument $config.executable $password
    } else {
        if ($password -cne (Get-OperationsBackupPassword 'Nhập lại mật khẩu')) { throw 'Passwords differ.' }
        Invoke-OperationsBackup $runtime 'create' $argument '' $password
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
