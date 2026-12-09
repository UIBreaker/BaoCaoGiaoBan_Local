param([Parameter(Mandatory=$true)][string] $ApplicationDirectory, [Parameter(Mandatory=$true)][string] $DataDirectory, [Parameter(Mandatory=$true)][string] $NodePath)
$ErrorActionPreference = 'Stop'
$env:GIAOBAN_DATA_DIR = [IO.Path]::GetFullPath($DataDirectory)
$env:GIAOBAN_PROFILE = 'operations'
Set-Location -LiteralPath $ApplicationDirectory
. (Join-Path $ApplicationDirectory 'lan-trial\operations-paths.ps1')
$log = Join-Path $DataDirectory 'logs\watchdog-bootstrap.log'
try {
    & $NodePath (Join-Path $ApplicationDirectory 'lan-trial\operations\run.cjs') start 2>&1 | ForEach-Object { Add-OperationsLog $log ($_.ToString() + [Environment]::NewLine) }
    exit $LASTEXITCODE
} catch { Add-OperationsLog $log ($_.Exception.Message + [Environment]::NewLine); exit 1 }
