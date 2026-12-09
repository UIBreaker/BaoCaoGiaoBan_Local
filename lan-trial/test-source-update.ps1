$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'prepare-operations.ps1')
$qa = Join-Path (Split-Path $PSScriptRoot -Parent) ('build\source-update-qa-' + [guid]::NewGuid().ToString('N'))
$project = Join-Path $qa 'source'
$runtime = Join-Path $qa 'runtime'
$env:GIAOBAN_DATA_DIR = Join-Path ([IO.Path]::GetTempPath()) ('giaoban-source-test-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($env:GIAOBAN_DATA_DIR)
$guardCalls = 0
# Isolate filesystem behavior; this test never opens a database or uses real credentials.
function Read-OperationsConfig([string] $target, [string] $node) {
    if ($target -ne $runtime) { throw 'Unexpected test runtime' }
    $script:guardCalls++
}
function Test-OperationsRuntimeListening { return $script:activeTestService }
$files = @('package.json','package-lock.json','client/package.json','client/package-lock.json',
    'client/index.html','client/vite.config.js','client/jsconfig.json','server/src/controller.js','client/src/Main.jsx','client/public/logo.txt')
foreach ($relative in $files) {
    foreach ($root in $project,$runtime) {
        $target = Join-Path $root $relative
        [void][IO.Directory]::CreateDirectory((Split-Path $target -Parent))
        [IO.File]::WriteAllText($target, 'synthetic source')
    }
}
foreach ($relative in '.lan-trial/config.json','.lan-trial/mysql-data/report-data.txt','giao-ban-lan-ca.cer') {
    $target = Join-Path $runtime $relative
    [void][IO.Directory]::CreateDirectory((Split-Path $target -Parent))
    [IO.File]::WriteAllText($target, 'private sentinel')
}
$code = Join-Path $runtime 'server/src/controller.js'
[IO.File]::WriteAllText($code, 'old source')
$pending = Join-Path $env:GIAOBAN_DATA_DIR 'source-update-pending'
try {
    $script:activeTestService = $true
    $rejected = $false
    try { Update-OperationsApplicationSource $project $runtime 'unused' | Out-Null }
    catch { if ($_.Exception.Message -notlike '*Tắt dịch vụ*') { throw }; $rejected = $true }
    if (!$rejected -or [IO.File]::ReadAllText($code) -ne 'old source' -or (Test-Path -LiteralPath $pending)) {
        throw 'Running service must be rejected before copying files.'
    }
} finally { $script:activeTestService = $false }
$updated = Update-OperationsApplicationSource $project $runtime 'unused'
if (!$updated.Changed -or $updated.DependenciesChanged -or [IO.File]::ReadAllText($code) -ne 'synthetic source') { throw 'Source copy failed.' }
$retry = Update-OperationsApplicationSource $project $runtime 'unused'
if (!$retry.Changed) { throw 'Interrupted build must be retried even after all source files were copied.' }
Remove-Item -LiteralPath $pending
if ((Update-OperationsApplicationSource $project $runtime 'unused').Changed) { throw 'Unchanged source should not rebuild.' }
[IO.File]::WriteAllText((Join-Path $project 'package.json'), 'changed synthetic dependencies')
$updated = Update-OperationsApplicationSource $project $runtime 'unused'
if (!$updated.DependenciesChanged -or !(Update-OperationsApplicationSource $project $runtime 'unused').DependenciesChanged) {
    throw 'Dependency changes must survive a retry.'
}
foreach ($relative in '.lan-trial/config.json','.lan-trial/mysql-data/report-data.txt','giao-ban-lan-ca.cer') {
    if ([IO.File]::ReadAllText((Join-Path $runtime $relative)) -ne 'private sentinel') { throw 'Private runtime file was changed.' }
}
if ($guardCalls -ne 6) { throw 'Every source update must call the configuration guard.' }
'PASS: active-service protection, source copy, build/dependency retry, unchanged source, guard invocation and private data/config/CA preservation.'
