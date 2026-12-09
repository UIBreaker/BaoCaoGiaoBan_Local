[CmdletBinding(SupportsShouldProcess=$true)]
param(
    [string] $ApplicationDirectory = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent),
    [string] $DataDirectory = $(if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }),
    [string] $NodePath = (Get-Command node.exe -ErrorAction Stop).Source,
    [string] $Mysqld, [string] $LanIp, [switch] $RotateLegacyCa, [switch] $PlanOnly
)
$ErrorActionPreference = 'Stop'
$ApplicationDirectory = [IO.Path]::GetFullPath($ApplicationDirectory)
$env:GIAOBAN_DATA_DIR = $DataDirectory
. (Join-Path $ApplicationDirectory 'lan-trial\prepare-operations.ps1')
. (Join-Path $ApplicationDirectory 'lan-trial\restore-network.ps1') -NodePath $NodePath
$DataDirectory = Get-OperationsDataDirectory $ApplicationDirectory
if ($DataDirectory -match '[^\x20-\x7e]') { throw 'Use a short ASCII data path such as C:\BaoCaoGiaoBan_Data.' }
$runner = Join-Path $ApplicationDirectory 'lan-trial\operations\Start-WindowsWatchdog.ps1'
$systemNode = Join-Path $DataDirectory 'tools\node\node.exe'
foreach ($value in @($runner, $ApplicationDirectory, $DataDirectory, $systemNode)) { if ($value.Contains('"')) { throw 'Quotes are not allowed in installation paths.' } }
$arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -ApplicationDirectory "{1}" -DataDirectory "{2}" -NodePath "{3}"' -f $runner,$ApplicationDirectory,$DataDirectory,$systemNode
$plan = [pscustomobject]@{ TaskName='BaoCaoGiaoBan-24x7'; UserId='SYSTEM'; LogonType='ServiceAccount'; Trigger='AtStartup'; MultipleInstances='IgnoreNew'; ExecutionTimeLimit='PT0S'; Arguments=$arguments; DataDirectory=$DataDirectory }
if ($PlanOnly) { return $plan }
if (!$PSCmdlet.ShouldProcess($DataDirectory, 'Prepare persistent data/tools and install the SYSTEM startup watchdog')) { return }
$identity = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this installer in PowerShell as Administrator.' }
if (Test-OperationsRuntimeListening) { throw 'Stop the current Giao ban service before installing/updating its startup task.' }
if (!(Test-Path -LiteralPath (Join-Path $ApplicationDirectory 'client\dist\index.html'))) { throw 'Run npm run build first.' }
Copy-OperationsLegacyData $ApplicationDirectory
# SYSTEM executes this code: ordinary local users must not be able to replace it.
New-OperationsPrivateDirectory $ApplicationDirectory
New-OperationsPrivateDirectory $DataDirectory
$configFile = Join-Path $DataDirectory 'config.json'
if (!$Mysqld -and (Test-Path -LiteralPath $configFile)) { $Mysqld = (Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json).executable }
if (!$Mysqld) { $Mysqld = Get-OperationsMySql $ApplicationDirectory }
$Mysqld = (Resolve-Path -LiteralPath $Mysqld).Path
$version = & $Mysqld --no-defaults --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch '\b8\.4\.\d+.*MySQL Community Server') { throw 'Select MySQL Community 8.4.' }
$mysqlHome = Split-Path (Split-Path $Mysqld -Parent) -Parent
$mysqlTarget = Join-Path $DataDirectory 'tools\mysql-8.4'
if ([IO.Path]::GetFullPath($mysqlHome) -ine [IO.Path]::GetFullPath($mysqlTarget)) {
    [void][IO.Directory]::CreateDirectory($mysqlTarget)
    Copy-Item -Path (Join-Path $mysqlHome '*') -Destination $mysqlTarget -Recurse -Force
}
[void][IO.Directory]::CreateDirectory((Split-Path $systemNode -Parent))
if ([IO.Path]::GetFullPath($NodePath) -ine [IO.Path]::GetFullPath($systemNode)) { Copy-Item -LiteralPath $NodePath -Destination $systemNode -Force }
$Mysqld = Join-Path $mysqlTarget 'bin\mysqld.exe'
if (!(Test-Path -LiteralPath (Join-Path $DataDirectory 'initialized'))) {
    & $systemNode (Join-Path $ApplicationDirectory 'lan-trial\operations\run.cjs') init $Mysqld
    if ($LASTEXITCODE -ne 0) { throw 'Database initialization failed; inspect external data before retrying.' }
} else {
    & (Join-Path $ApplicationDirectory 'lan-trial\operations\Use-LocalMySql.ps1') -Mysqld $Mysqld
}
$network = if ($LanIp) { Get-RestoreLanAddresses | Where-Object Address -eq $LanIp | Select-Object -First 1 } else { Select-RestoreLanAddress }
if (!$network) { throw 'Select a private IPv4 address on this host.' }
& (Join-Path $ApplicationDirectory 'lan-trial\operations\Setup-OfficeHttps.ps1') -LanIp $network.Address -DataDirectory $DataDirectory -RotateCa:$RotateLegacyCa
[IO.File]::WriteAllText((Join-Path $DataDirectory 'service.json'), (@{ ip=$network.Address; mac=$network.Mac } | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
& (Join-Path $ApplicationDirectory 'lan-trial\restore-network.ps1') -EnableFirewallFor $network.Id -NodePath $systemNode
if (!$?) { throw 'Firewall setup failed.' }
$action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument $arguments -WorkingDirectory $ApplicationDirectory
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $plan.TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $plan.TaskName
Write-Output "Installed $($plan.TaskName) as SYSTEM at startup. Data: $DataDirectory. Inspect logs\watchdog.log and /api/health."
