$backupCrypto = Join-Path $PSScriptRoot 'backup-crypto.cjs'
$verifyRunner = Join-Path $PSScriptRoot 'operations\run.cjs'

function New-OperationsBackupStage([string] $runtime) {
    $stage = Join-Path ([IO.Path]::GetFullPath($runtime)) ('.backup-stage-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls.exe $stage '/inheritance:r' '/grant:r' ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Không bảo vệ được thư mục tạm của bản sao lưu.' }
    return $stage
}

function Remove-OperationsBackupStage([string] $runtime, [string] $stage) {
    $target = [IO.Path]::GetFullPath($stage)
    if ((Split-Path $target -Parent) -ne [IO.Path]::GetFullPath($runtime) -or
        (Split-Path $target -Leaf) -notmatch '^\.backup-stage-[a-f0-9]{32}$') { throw 'Sai vị trí thư mục tạm.' }
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
}

function Get-OperationsBackupFiles([string] $directory) {
    foreach ($item in Get-ChildItem -LiteralPath $directory -Force) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Thư mục dữ liệu chứa liên kết không hợp lệ.' }
        if ($item.PSIsContainer) { Get-OperationsBackupFiles $item.FullName } else { $item }
    }
}

function Get-OperationsMysqlVersion([string] $executable) {
    $version = & $executable --no-defaults --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '\bVer\s+(8\.4\.\d+)\b') { throw 'Chưa xác minh được phiên bản MySQL cục bộ. Hãy chạy Setup.' }
    return $Matches[1]
}

function Stop-OperationsForBackup([string] $runtime, [string] $node, [switch] $Confirmed) {
    $network = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties()
    if ($network.GetActiveTcpListeners() | Where-Object Port -in 3019, 33319) {
        if (!$Confirmed -and (Read-Host 'Gõ C để dừng dịch vụ trước khi sao lưu') -ne 'C') { return $false }
        & $node (Join-Path $runtime 'lan-trial\run.cjs') check | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Không xác minh được MySQL của bản Giao ban. Dịch vụ chưa bị dừng.' }
        & $node (Join-Path $runtime 'lan-trial\run.cjs') stop | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Không dừng được MySQL của bản Giao ban.' }
        $deadline = (Get-Date).AddSeconds(45)
        while ($network.GetActiveTcpListeners() | Where-Object Port -in 3019, 33319) {
            if ((Get-Date) -ge $deadline) { throw 'Dịch vụ chưa dừng xong. Hãy thử lại.' }
            Start-Sleep -Milliseconds 300
        }
    }
    if (Get-ChildItem -LiteralPath (Join-Path $runtime '.lan-trial\mysql-data') -Filter '*.pid' -File -Force) {
        throw 'MySQL còn tệp PID. Hãy khởi động Giao ban rồi tắt đúng cách trước khi thử lại.'
    }
    return $true
}

function Write-OperationsBackupZip([string] $runtime, [string] $stage, [string] $version) {
    $state = Join-Path $runtime '.lan-trial'
    $manifest = Join-Path $stage 'backup.json'
    $zip = Join-Path $stage 'payload.zip'
    [IO.File]::WriteAllText($manifest, (@{ format = 1; mysql = $version; database = 'hospital_report_restore_ops' } | ConvertTo-Json -Compress))
    $archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $manifest, 'backup.json')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $state 'config.json'), 'config.json')
        Get-OperationsBackupFiles (Join-Path $state 'mysql-data') | ForEach-Object {
            $name = $_.FullName.Substring($state.Length + 1).Replace('\','/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $name)
        }
    } finally { $archive.Dispose() }
    return $zip
}

function Expand-OperationsBackupZip([string] $zip, [string] $destination) {
    $root = [IO.Path]::GetFullPath($destination)
    $items = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        [long] $bytes = 0
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName
            if ($name -cnotmatch '^(backup\.json|config\.json|mysql-data/[A-Za-z0-9_#@.-]+(?:/[A-Za-z0-9_#@.-]+)*)$' -or
                !($items.Add($name)) -or ($name.Split('/') | Where-Object { $_ -match '\.$|^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)' })) {
                throw 'Tệp sao lưu có đường dẫn hoặc bản ghi không hợp lệ.'
            }
            if ($name -in 'backup.json','config.json' -and $entry.Length -gt 16384) { throw 'Phần cấu hình sao lưu không hợp lệ.' }
            $bytes += $entry.Length
        }
        $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
        if ($bytes -gt ($drive.AvailableFreeSpace - 64MB)) { throw 'Ổ đĩa không đủ chỗ để nhập bản sao lưu.' }
        foreach ($entry in $archive.Entries) {
            $target = [IO.Path]::GetFullPath((Join-Path $root $entry.FullName))
            if (!$target.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Tệp sao lưu vượt ra khỏi thư mục tạm.' }
            [IO.Directory]::CreateDirectory((Split-Path $target -Parent)) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
        }
    } finally { $archive.Dispose() }
}

function Import-OperationsBackupZip([string] $zip, [string] $runtime, [string] $stage, [string] $node, $current) {
    $candidate = Join-Path $stage 'candidate'
    $state = Join-Path $candidate '.lan-trial'
    Expand-OperationsBackupZip $zip $state
    $manifest = Get-Content -LiteralPath (Join-Path $state 'backup.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $configPath = Join-Path $state 'config.json'
    $config = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.format -ne 1 -or $manifest.database -ne 'hospital_report_restore_ops' -or
        $config.host -ne '127.0.0.1' -or $config.port -ne 33319 -or $config.database -ne 'hospital_report_restore_ops' -or
        $config.user -ne 'restore_ops_app' -or $config.password -cnotmatch '^[a-f0-9]{64}$' -or
        $config.rootPassword -cnotmatch '^[a-f0-9]{64}$') { throw 'Bản sao lưu không thuộc MySQL cục bộ của Giao ban.' }
    if ($manifest.mysql -ne (Get-OperationsMysqlVersion $current.executable)) { throw 'Phiên bản MySQL của bản sao lưu và máy này phải giống nhau.' }
    foreach ($file in 'mysql-data\auto.cnf','mysql-data\ibdata1','mysql-data\mysql.ibd') {
        if (!(Test-Path -LiteralPath (Join-Path $state $file) -PathType Leaf)) { throw "Bản sao lưu thiếu $file." }
    }
    $config.executable = $current.executable
    $random = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($random) } finally { $rng.Dispose() }
    $config.jwtSecret = [BitConverter]::ToString($random).Replace('-', '').ToLowerInvariant()
    [IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $state 'initialized'), 'ready')
    Remove-Item -LiteralPath (Join-Path $state 'backup.json')

    Write-Host 'Thao tác sẽ dừng dịch vụ và thay dữ liệu đang dùng. Dữ liệu cũ vẫn được giữ riêng trên máy này.'
    if ((Read-Host 'Gõ C để xác nhận nhập bản sao lưu') -ne 'C') { return }
    [void](Stop-OperationsForBackup $runtime $node -Confirmed)
    $runnerFolder = Join-Path $candidate 'lan-trial'
    [IO.Directory]::CreateDirectory($runnerFolder) | Out-Null
    Copy-Item -LiteralPath $verifyRunner -Destination (Join-Path $runnerFolder 'run.cjs')
    Copy-Item -LiteralPath (Join-Path $runtime 'lan-trial\config.cjs') -Destination (Join-Path $runnerFolder 'config.cjs')
    Write-Host 'Đang kiểm tra độc lập bản MySQL vừa giải mã...'
    & $node (Join-Path $runnerFolder 'run.cjs') verify-store
    if ($LASTEXITCODE -ne 0) { throw 'Bản MySQL trong tệp không qua kiểm tra. Dữ liệu đang dùng chưa được thay.' }

    $currentState = Join-Path ([IO.Path]::GetFullPath($runtime)) '.lan-trial'
    $before = Join-Path $runtime ('.lan-trial-before-restore-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N'))
    $tls = Join-Path $currentState 'office-tls'
    if (Test-Path -LiteralPath $tls -PathType Container) { Copy-Item -LiteralPath $tls -Destination (Join-Path $state 'office-tls') -Recurse }
    [IO.Directory]::Move($currentState, $before)
    try { [IO.Directory]::Move($state, $currentState) } catch {
        [IO.Directory]::Move($before, $currentState)
        throw
    }
    Write-Host 'Đã nhập bản sao lưu. Bấm Chay Bao Cao Giao Ban.cmd và đăng nhập bằng tài khoản của bản sao lưu.' -ForegroundColor Green
    Write-Host "Dữ liệu cũ được giữ tại $before"
}

function Get-OperationsBackupPassword([string] $message) {
    $secure = Read-Host $message -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secure.Dispose()
    }
}

function Run-OperationsBackup([string] $project, [string] $runtime, [switch] $Import) {
    if (!(Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf)) {
        throw 'Hãy bấm Setup du an.cmd trước khi sao lưu hoặc nhập dữ liệu.'
    }
    $node = Find-OperationsNode $project
    if (!$node) { throw 'Thiếu Node.js. Hãy bấm Setup du an.cmd.' }
    $config = Read-OperationsConfig $runtime $node
    if (!(Test-OperationsPackages $runtime $node)) { throw 'Thiếu thư viện. Hãy bấm Setup du an.cmd.' }
    $version = Get-OperationsMysqlVersion $config.executable
    Add-Type -AssemblyName System.Windows.Forms, System.IO.Compression, System.IO.Compression.FileSystem
    $dialog = if ($Import) { [Windows.Forms.OpenFileDialog]::new() } else { [Windows.Forms.SaveFileDialog]::new() }
    try {
        $dialog.Filter = 'Bản sao lưu Giao ban (*.giaoban)|*.giaoban'
        $dialog.DefaultExt = 'giaoban'
        if (!$Import) { $dialog.FileName = 'GiaoBan-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.giaoban' }
        if ($dialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { return }
        $file = $dialog.FileName
    } finally { $dialog.Dispose() }
    if ([IO.Path]::GetExtension($file) -ine '.giaoban') { throw 'Hãy chọn tên tệp có phần mở rộng .giaoban.' }
    $runtimeRoot = [IO.Path]::GetFullPath($runtime).TrimEnd('\') + '\'
    if (!$Import -and [IO.Path]::GetFullPath($file).StartsWith($runtimeRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Hãy lưu bản sao bên ngoài thư mục build\restore-ops.'
    }
    if (!$Import -and (Test-Path -LiteralPath $file)) { throw 'Tệp đã tồn tại. Hãy chọn tên mới để giữ bản sao lưu cũ.' }
    $password = Get-OperationsBackupPassword 'Nhập mật khẩu bản sao lưu (ít nhất 12 ký tự)'
    if ($password.Length -lt 12 -or $password.Length -gt 256) { throw 'Mật khẩu cần dài từ 12 đến 256 ký tự.' }
    if (!$Import -and $password -cne (Get-OperationsBackupPassword 'Nhập lại mật khẩu')) { throw 'Hai mật khẩu không giống nhau.' }

    $stage = New-OperationsBackupStage $runtime
    try {
        if ($Import) {
            Write-Host 'Đang giải mã và kiểm tra tệp sao lưu...'
            $zip = Join-Path $stage 'payload.zip'
            $password | & $node $backupCrypto decrypt $file $zip
            if ($LASTEXITCODE -ne 0) { throw 'Sai mật khẩu, tệp đã hỏng hoặc không phải bản sao lưu Giao ban.' }
            Import-OperationsBackupZip $zip $runtime $stage $node $config
        } else {
            if (!(Stop-OperationsForBackup $runtime $node)) { return }
            Write-Host 'Đang đóng gói và mã hóa dữ liệu MySQL cục bộ...'
            $zip = Write-OperationsBackupZip $runtime $stage $version
            $password | & $node $backupCrypto encrypt $zip $file
            if ($LASTEXITCODE -ne 0) { throw 'Không ghi được bản sao lưu mã hóa.' }
            Write-Host "Đã tạo bản sao lưu tại $file" -ForegroundColor Green
            Write-Host 'Giữ mật khẩu ở nơi riêng. Bấm Chay Bao Cao Giao Ban.cmd khi muốn bật lại dịch vụ.'
        }
    } finally {
        $password = $null
        Remove-OperationsBackupStage $runtime $stage
    }
}
