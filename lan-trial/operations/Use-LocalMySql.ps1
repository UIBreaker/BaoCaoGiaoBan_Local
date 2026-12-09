param([Parameter(Mandatory=$true)][string] $Mysqld)
$ErrorActionPreference = 'Stop'
$executable = (Resolve-Path -LiteralPath $Mysqld).ProviderPath
$version = & $executable --no-defaults --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch '8\.4\.\d+.*MySQL Community Server') {
    throw 'Select mysqld.exe from MySQL Community 8.4.'
}
$state = if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }
$file = Join-Path $state 'config.json'
$config = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
if ($config.host -ne '127.0.0.1' -or $config.port -ne 33319 -or $config.database -ne 'hospital_report_restore_ops' -or
    $config.user -ne 'restore_ops_app' -or !(Test-Path (Join-Path $state 'initialized')) -or
    !(Test-Path (Join-Path $state 'mysql-data\auto.cnf'))) { throw 'This is not the isolated operations data folder.' }
$config.executable = $executable
[IO.File]::WriteAllText($file, ($config | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
Write-Output 'Updated the local MySQL executable path for the operations copy.'
