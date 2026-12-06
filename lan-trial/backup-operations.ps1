$backupCrypto = Join-Path $PSScriptRoot 'backup-crypto.cjs'
$verifyRunner = Join-Path $PSScriptRoot 'operations\run.cjs'

function New-OperationsPrivateDirectory([string] $path) {
    New-Item -ItemType Directory -Path $path | Out-Null
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls.exe $path '/inheritance:r' '/grant:r' ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Không bảo vệ được thư mục của bản sao lưu.' }
}

function New-OperationsBackupStage([string] $runtime) {
    $stage = Join-Path ([IO.Path]::GetFullPath($runtime)) ('.backup-stage-' + [guid]::NewGuid().ToString('N'))
    New-OperationsPrivateDirectory $stage
    return $stage
}

function Remove-OperationsBackupStage([string] $runtime, [string] $stage) {
    $target = [IO.Path]::GetFullPath($stage)
    if ((Split-Path $target -Parent) -ne [IO.Path]::GetFullPath($runtime) -or
        (Split-Path $target -Leaf) -notmatch '^\.backup-stage-[a-f0-9]{32}$') { throw 'Sai vị trí thư mục tạm.' }
    if (Test-Path -LiteralPath $target) {
        $item = Get-Item -LiteralPath $target -Force
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Thư mục tạm không hợp lệ.' }
        Remove-Item -LiteralPath $target -Recurse -Force
    }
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
    if ($network.GetActiveTcpListeners() | Where-Object Port -in 3019, 3020, 33319) {
        if (!$Confirmed -and (Read-Host 'Gõ C để dừng dịch vụ trước khi sao lưu') -ne 'C') { return $false }
        & $node (Join-Path $runtime 'lan-trial\run.cjs') check | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Không xác minh được MySQL của bản Giao ban. Dịch vụ chưa bị dừng.' }
        & $node (Join-Path $runtime 'lan-trial\run.cjs') stop | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Không dừng được MySQL của bản Giao ban.' }
        $deadline = (Get-Date).AddSeconds(45)
        while ($network.GetActiveTcpListeners() | Where-Object Port -in 3019, 3020, 33319) {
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
    $files = @(Get-OperationsBackupFiles (Join-Path $state 'mysql-data'))
    $showProgress = ![Console]::IsOutputRedirected
    [IO.File]::WriteAllText($manifest, (@{ format = 1; mysql = $version; database = 'hospital_report_restore_ops' } | ConvertTo-Json -Compress))
    $archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $manifest, 'backup.json')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $state 'config.json'), 'config.json')
        for ($index = 0; $index -lt $files.Count; $index++) {
            $item = $files[$index]
            $name = $item.FullName.Substring($state.Length + 1).Replace('\','/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $item.FullName, $name)
            if ($showProgress) {
                $done = $index + 1
                Write-Progress -Activity 'Đóng gói MySQL' -Status "$done/$($files.Count) tệp" -PercentComplete (100 * $done / $files.Count)
            }
        }
    } finally {
        $archive.Dispose()
        if ($showProgress) { Write-Progress -Activity 'Đóng gói MySQL' -Completed }
    }
    return $zip
}

function Expand-OperationsBackupZip([string] $zip, [string] $destination) {
    $root = [IO.Path]::GetFullPath($destination)
    $items = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $showProgress = ![Console]::IsOutputRedirected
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
        $done = 0
        foreach ($entry in $archive.Entries) {
            $target = [IO.Path]::GetFullPath((Join-Path $root $entry.FullName))
            if (!$target.StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Tệp sao lưu vượt ra khỏi thư mục tạm.' }
            [IO.Directory]::CreateDirectory((Split-Path $target -Parent)) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
            $done++
            if ($showProgress) {
                Write-Progress -Activity 'Giải nén dữ liệu' -Status "$done/$($archive.Entries.Count) tệp" -PercentComplete (100 * $done / $archive.Entries.Count)
            }
        }
    } finally {
        $archive.Dispose()
        if ($showProgress) { Write-Progress -Activity 'Giải nén dữ liệu' -Completed }
    }
}

function Move-OperationsRestoreItem([string] $source, [string] $destination) {
    if ((Get-Item -LiteralPath $source -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Thư mục hoặc tệp nhập bản sao lưu chứa liên kết không hợp lệ.'
    }
    for ($attempt = 0; ; $attempt++) {
        if (Test-Path -LiteralPath $destination) { throw "Vị trí đích đã tồn tại: $destination" }
        try {
            Move-Item -LiteralPath $source -Destination $destination -ErrorAction Stop
            return
        } catch {
            if ($attempt -ge 7 -or !(Test-Path -LiteralPath $source)) { throw }
            Start-Sleep -Milliseconds 350
        }
    }
}

function Switch-OperationsBackupData([string] $runtime, [string] $stage) {
    $root = (Resolve-Path -LiteralPath $runtime).Path
    $stage = (Resolve-Path -LiteralPath $stage).Path
    if ((Split-Path $stage -Parent) -ine $root -or (Split-Path $stage -Leaf) -notmatch '^\.backup-stage-[a-f0-9]{32}$') {
        throw 'Sai vị trí thư mục chứa bản sao lưu đã kiểm tra.'
    }
    $candidate = Join-Path $stage 'candidate'
    $incoming = Join-Path $candidate '.lan-trial'
    $active = Join-Path $root '.lan-trial'
    foreach ($directory in @($root, $stage, $candidate, $incoming, $active)) {
        $item = Get-Item -LiteralPath $directory -Force
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Thư mục của bản sao lưu không hợp lệ.'
        }
    }
    $before = Join-Path $root ('.lan-trial-before-restore-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N'))
    New-OperationsPrivateDirectory $before
    $completed = [Collections.Generic.List[object]]::new()
    try {
        # Hold the startup marker until both the database and its matching config are in place.
        foreach ($name in 'initialized','mysql-data','config.json','ops-logins.json') {
            $source = Join-Path $active $name
            if ($name -eq 'ops-logins.json' -and !(Test-Path -LiteralPath $source)) { continue }
            $destination = Join-Path $before $name
            Move-OperationsRestoreItem $source $destination
            $completed.Add(@{ Source = $source; Destination = $destination })
        }
        foreach ($name in 'mysql-data','config.json','initialized') {
            $source = Join-Path $incoming $name
            $destination = Join-Path $active $name
            Move-OperationsRestoreItem $source $destination
            $completed.Add(@{ Source = $source; Destination = $destination })
        }
    } catch {
        $reason = $_.Exception.Message
        for ($index = $completed.Count - 1; $index -ge 0; $index--) {
            $move = $completed[$index]
            try { Move-OperationsRestoreItem $move.Destination $move.Source }
            catch { throw "Chưa khôi phục được vị trí dữ liệu cũ. Giữ nguyên thư mục $before để kiểm tra. Lỗi: $($_.Exception.Message)" }
        }
        throw "Dữ liệu cũ vẫn ở vị trí ban đầu. Hãy đóng ứng dụng đang mở thư mục dữ liệu rồi thử lại. Lỗi: $reason"
    }
    return $before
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

    Write-GiaoBanStep 3 4 'Xác nhận và kiểm tra bản MySQL'
    Write-Host 'Thao tác sẽ dừng dịch vụ và thay dữ liệu đang dùng. Dữ liệu cũ vẫn được giữ riêng trên máy này.'
    if ((Read-Host 'Gõ C để xác nhận nhập bản sao lưu') -ne 'C') {
        Write-Host 'Đã hủy nhập bản sao lưu.' -ForegroundColor Yellow
        return
    }
    [void](Stop-OperationsForBackup $runtime $node -Confirmed)
    $runnerFolder = Join-Path $candidate 'lan-trial'
    [IO.Directory]::CreateDirectory($runnerFolder) | Out-Null
    Copy-Item -LiteralPath $verifyRunner -Destination (Join-Path $runnerFolder 'run.cjs')
    Copy-Item -LiteralPath (Join-Path $runtime 'lan-trial\config.cjs') -Destination (Join-Path $runnerFolder 'config.cjs')
    Write-Host 'Đang kiểm tra độc lập bản MySQL vừa giải mã...'
    & $node (Join-Path $runnerFolder 'run.cjs') verify-store
    if ($LASTEXITCODE -ne 0) { throw 'Bản MySQL trong tệp không qua kiểm tra. Dữ liệu đang dùng chưa được thay.' }

    Write-GiaoBanStep 4 4 'Chuyển sang dữ liệu đã kiểm tra'
    $before = Switch-OperationsBackupData $runtime $stage
    Write-GiaoBanComplete 'Đã nhập bản sao lưu'
    Write-Host 'Chọn [2] để chạy dịch vụ và đăng nhập bằng tài khoản của bản sao lưu.'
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
    Write-GiaoBanStep 1 4 'Chọn tệp và nhập mật khẩu'
    if (!(Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf)) {
        throw 'Hãy chọn [1] Setup dự án trước khi sao lưu hoặc nhập dữ liệu.'
    }
    $node = Find-OperationsNode $project
    if (!$node) { throw 'Thiếu Node.js. Hãy chọn [1] Setup dự án.' }
    $config = Read-OperationsConfig $runtime $node
    if (!(Test-OperationsPackages $runtime $node)) { throw 'Thiếu thư viện. Hãy chọn [1] Setup dự án.' }
    $version = Get-OperationsMysqlVersion $config.executable
    Add-Type -AssemblyName System.Windows.Forms, System.IO.Compression, System.IO.Compression.FileSystem
    $dialog = if ($Import) { [Windows.Forms.OpenFileDialog]::new() } else { [Windows.Forms.SaveFileDialog]::new() }
    try {
        $dialog.Filter = 'Bản sao lưu Giao ban (*.giaoban)|*.giaoban'
        $dialog.DefaultExt = 'giaoban'
        $dialog.RestoreDirectory = $true
        if (!$Import) { $dialog.FileName = 'GiaoBan-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.giaoban' }
        if ($dialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) {
            Write-Host 'Đã hủy thao tác.' -ForegroundColor Yellow
            return
        }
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
            Write-GiaoBanStep 2 4 'Giải mã và kiểm tra tệp sao lưu'
            $zip = Join-Path $stage 'payload.zip'
            $password | & $node $backupCrypto decrypt $file $zip
            if ($LASTEXITCODE -ne 0) { throw 'Sai mật khẩu, tệp đã hỏng hoặc không phải bản sao lưu Giao ban.' }
            Import-OperationsBackupZip $zip $runtime $stage $node $config
        } else {
            Write-GiaoBanStep 2 4 'Xác nhận và đợi MySQL dừng'
            if (!(Stop-OperationsForBackup $runtime $node)) {
                Write-Host 'Đã hủy sao lưu.' -ForegroundColor Yellow
                return
            }
            Write-GiaoBanStep 3 4 'Đóng gói dữ liệu MySQL cục bộ'
            $zip = Write-OperationsBackupZip $runtime $stage $version
            Write-GiaoBanStep 4 4 'Mã hóa và ghi tệp sao lưu'
            $password | & $node $backupCrypto encrypt $zip $file
            if ($LASTEXITCODE -ne 0) { throw 'Không ghi được bản sao lưu mã hóa.' }
            Write-GiaoBanComplete 'Đã tạo bản sao lưu'
            Write-Host $file
            Write-Host 'Giữ mật khẩu ở nơi riêng. Chọn [2] khi muốn bật lại dịch vụ.'
        }
    } finally {
        $password = $null
        Remove-OperationsBackupStage $runtime $stage
    }
}
