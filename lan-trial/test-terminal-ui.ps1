$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
. (Join-Path $PSScriptRoot 'terminal-ui.ps1')
. (Join-Path $PSScriptRoot 'tray-icons.ps1')
. (Join-Path $PSScriptRoot 'prepare-operations.ps1')
$project = Split-Path $PSScriptRoot -Parent
$qa = Join-Path $project ('build\terminal-qa-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($qa)
$log = Join-Path $qa 'process.log'
$node = (Get-Command node.exe -ErrorAction Stop).Source
$values = @('', 'Tiếng Việt và khoảng trắng', 'C:\path with spaces\', 'quote"in"value', 'slash\"quote', 'a&b', "line one`nline two")
$arguments = @('-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', '--') + $values
$result = Invoke-GiaoBanProcess $node $arguments $project $log 'Argument test'
$actual = ConvertFrom-Json -InputObject $result.Output
if ($result.ExitCode -ne 0 -or $actual.Count -ne $values.Count) { throw 'Native argument count changed.' }
for ($i = 0; $i -lt $values.Count; $i++) {
    if ($actual[$i] -cne $values[$i]) { throw "Native argument changed at index $i." }
}
$result = Invoke-GiaoBanProcess $node @('-e', 'process.stderr.write("synthetic failure");process.exit(7)') $project $log 'Failure test'
if ($result.ExitCode -ne 7 -or !$result.ErrorOutput.Contains('synthetic failure')) { throw 'Failed process was reported incorrectly.' }
$result = Invoke-GiaoBanProcess $node @('-e', 'process.stdout.write("x".repeat(100000));process.stderr.write("y".repeat(100000))') $project $log 'Pipe drain test'
if ($result.ExitCode -ne 0 -or $result.Output.Length -ne 100000 -or $result.ErrorOutput.Length -ne 100000) { throw 'Process output was truncated or blocked.' }
if (![IO.File]::ReadAllText($log).Contains('synthetic failure')) { throw 'Diagnostic log missing failure.' }
$npm = Join-Path (Split-Path $node -Parent) 'node_modules\npm\bin\npm-cli.js'
$result = Invoke-GiaoBanProcess $node @($npm, '--version') $project $log 'npm compatibility test'
if ($result.ExitCode -ne 0 -or $result.Output.Trim() -notmatch '^\d+\.\d+\.\d+') { throw 'npm could not run through the progress helper.' }

$color = New-GiaoBanTrayIcon (Join-Path $project 'client\public\favicon.png')
$mono = New-GiaoBanTrayIcon (Join-Path $project 'client\public\favicon.png') -Monochrome
$colorImage = $color.ToBitmap()
$monoImage = $mono.ToBitmap()
try {
    $coloredPixels = 0
    for ($y = 0; $y -lt 32; $y++) {
        for ($x = 0; $x -lt 32; $x++) {
            $c = $colorImage.GetPixel($x, $y)
            $m = $monoImage.GetPixel($x, $y)
            if ($c.A -gt 0 -and [math]::Abs([int]$c.R - [int]$c.G) -gt 20) { $coloredPixels++ }
            if ($m.A -gt 0 -and ([math]::Abs([int]$m.R - [int]$m.G) -gt 1 -or [math]::Abs([int]$m.G - [int]$m.B) -gt 1)) {
                throw 'Stopped icon still contains colored pixels.'
            }
        }
    }
    if ($coloredPixels -lt 20) { throw 'Running icon lost the application colors.' }
    if ($colorImage.GetPixel(0,0).A -ne 0 -or $monoImage.GetPixel(0,0).A -ne 0) { throw 'Tray icon corners must be transparent.' }
    $colorImage.Save((Join-Path $qa 'running.png'))
    $monoImage.Save((Join-Path $qa 'stopped.png'))
} finally { $colorImage.Dispose(); $monoImage.Dispose(); $color.Dispose(); $mono.Dispose() }

$stubLauncher = Join-Path $qa 'stub-launcher.ps1'
$calledLog = Join-Path $qa 'called.txt'
[IO.File]::WriteAllText($stubLauncher, "param([switch]`$Stop); if (`$Stop) { [IO.File]::AppendAllText('$($calledLog.Replace("'","''"))', 'STOP' + `"``n`") }", [Text.UTF8Encoding]::new($true))
$psExe = Join-Path $PSHOME 'powershell.exe'
$uiScript = Join-Path $PSScriptRoot 'terminal-ui.ps1'

# When service is stopped, pressing 5 exits without invoking the launcher.
$stoppedMenu = Invoke-GiaoBanProcess $psExe @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ". '$($uiScript.Replace("'","''"))'; function Test-GiaoBanServiceRunning { `$false }; Show-GiaoBanMenu '$($stubLauncher.Replace("'","''"))' '$($qa.Replace("'","''"))'") $project $log 'Menu option 5 when stopped' -StandardInput "6`n5"
if ($stoppedMenu.ExitCode -ne 0 -or (Test-Path -LiteralPath $calledLog)) { throw 'Option 5 must exit without calling launcher when service is stopped.' }

# When service is running, pressing 5 invokes the launcher with -Stop.
$runningMenu = Invoke-GiaoBanProcess $psExe @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ". '$($uiScript.Replace("'","''"))'; function Test-GiaoBanServiceRunning { `$true }; Show-GiaoBanMenu '$($stubLauncher.Replace("'","''"))' '$($qa.Replace("'","''"))'") $project $log 'Menu option 5 when running' -StandardInput "5`n"
if ($runningMenu.ExitCode -ne 0 -or !(Test-Path -LiteralPath $calledLog) -or [IO.File]::ReadAllText($calledLog).Trim() -ne 'STOP') {
    throw 'Option 5 must invoke -Stop when service is running.'
}

Write-Output 'PASS: Windows quoting, Unicode, failure exit codes, async pipes, logs, menu option 5 and npm; running logo is colored, stopped logo is grayscale, corners are transparent.'
Write-Output $qa
