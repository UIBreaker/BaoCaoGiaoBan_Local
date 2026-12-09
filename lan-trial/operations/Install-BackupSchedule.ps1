[CmdletBinding(SupportsShouldProcess=$true)]
param([string] $ApplicationDirectory = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent),
      [string] $DataDirectory = $(if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }),
      [string] $Destination, [ValidatePattern('^([01][0-9]|2[0-3]):[0-5][0-9]$')][string] $At = '23:00', [PSCredential] $NasCredential, [switch] $PlanOnly)
$ErrorActionPreference = 'Stop'
$ApplicationDirectory = [IO.Path]::GetFullPath($ApplicationDirectory)
$env:GIAOBAN_DATA_DIR = $DataDirectory
. (Join-Path $ApplicationDirectory 'lan-trial\operations-paths.ps1')
$DataDirectory = Get-OperationsDataDirectory $ApplicationDirectory
if (!$Destination) { $Destination = Join-Path $DataDirectory 'backups' }
if (![IO.Path]::IsPathRooted($Destination)) { throw 'Destination must be an absolute local or UNC path.' }
$key = Join-Path $DataDirectory 'backup-password.dpapi'
$script = Join-Path $ApplicationDirectory 'lan-trial\backup-operations.ps1'
foreach ($value in @($script,$ApplicationDirectory,$DataDirectory,$Destination,$key)) { if ($value.Contains('"')) { throw 'Quotes are not allowed in backup paths.' } }
$arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Action create -ApplicationDirectory "{1}" -DataDirectory "{2}" -Destination "{3}" -PasswordFile "{4}"' -f $script,$ApplicationDirectory,$DataDirectory,$Destination,$key
$nasKey = Join-Path $DataDirectory 'backup-nas.dpapi'
if ($NasCredential) { $arguments += ' -NasCredentialFile "' + $nasKey + '"' }
$plan = [pscustomobject]@{ TaskName='BaoCaoGiaoBan-Backup'; UserId='SYSTEM'; At=$At; TimeZone='+07:00'; RetentionDays=30; MultipleInstances='IgnoreNew'; Arguments=$arguments }
if ($PlanOnly) { return $plan }
if (!$PSCmdlet.ShouldProcess($Destination, 'Store a machine-protected backup password and schedule daily SYSTEM hot backup')) { return }
$identity = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run PowerShell as Administrator.' }
if (!(Test-Path -LiteralPath (Join-Path $DataDirectory 'office-tls\ca.pfx'))) { throw 'Exportable CA recovery key is required before scheduling backups.' }
New-OperationsPrivateDirectory $DataDirectory
$secure = Read-Host 'Backup password (12–256 characters; keep a separate recovery copy)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    if ($password.Length -lt 12 -or $password.Length -gt 256) { throw 'Password must contain 12–256 characters.' }
    Add-Type -AssemblyName System.Security
    $bytes = [Text.Encoding]::UTF8.GetBytes($password)
    try { [IO.File]::WriteAllBytes($key, [Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)) }
    finally { [Array]::Clear($bytes,0,$bytes.Length); $password=$null }
} finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
[IO.File]::WriteAllText((Join-Path $DataDirectory 'backup-settings.json'), (@{ destination=$Destination; retentionDays=30; at=$At } | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
if ($NasCredential) {
    if ($Destination -notmatch '^\\\\[^\\]+\\[^\\]+') { throw 'NAS credentials require a UNC destination.' }
    $secret = $NasCredential.GetNetworkCredential().Password
    $bytes = [Text.Encoding]::UTF8.GetBytes((@{ user=$NasCredential.UserName; password=$secret } | ConvertTo-Json -Compress))
    try { [IO.File]::WriteAllBytes($nasKey, [Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine)) }
    finally { [Array]::Clear($bytes,0,$bytes.Length); $secret=$null }
}
$action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument $arguments -WorkingDirectory $ApplicationDirectory
$trigger = New-ScheduledTaskTrigger -Daily -At ([DateTime]::Today.Add([TimeSpan]::Parse($At)))
$vnNow = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTimeOffset]::Now, 'SE Asia Standard Time')
$boundary = [DateTime]::SpecifyKind($vnNow.Date.Add([TimeSpan]::Parse($At)), [DateTimeKind]::Unspecified)
$trigger.StartBoundary = [DateTimeOffset]::new($boundary, [TimeSpan]::FromHours(7)).ToString("yyyy-MM-dd'T'HH:mm:sszzz")
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $plan.TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Write-Output 'Daily hot backup scheduled. Test it with Start-ScheduledTask BaoCaoGiaoBan-Backup and inspect backup-status.json. NAS must grant the server SYSTEM computer account access; mapped drives are not available.'
