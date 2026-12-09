param([string] $ApplicationDirectory = (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent), [string] $DataDirectory = $env:GIAOBAN_DATA_DIR)
$ErrorActionPreference = 'Stop'
if (!$DataDirectory) { $DataDirectory = 'C:\BaoCaoGiaoBan_Data' }
$env:GIAOBAN_DATA_DIR = $DataDirectory
$node = Join-Path $DataDirectory 'tools\node\node.exe'
& $node (Join-Path $ApplicationDirectory 'lan-trial\operations\run.cjs') status
if ($LASTEXITCODE -ne 0) { Write-Warning 'Watchdog is not reachable. Check startup task state and logs.' }
foreach ($name in 'BaoCaoGiaoBan-24x7','BaoCaoGiaoBan-Backup') {
    Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue | Select-Object TaskName,State
    Get-ScheduledTaskInfo -TaskName $name -ErrorAction SilentlyContinue | Select-Object LastRunTime,LastTaskResult,NextRunTime
}
$file = Join-Path $DataDirectory 'backup-status.json'
if (Test-Path -LiteralPath $file) { Get-Content -LiteralPath $file }
