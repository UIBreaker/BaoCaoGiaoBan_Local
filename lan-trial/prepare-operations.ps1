$operationsNode = 'node-v24.18.0-win-x64'

function Show-OperationsSetupResult([bool] $alreadyPrepared) {
    $result = if ($alreadyPrepared) { 'Máy này đã Setup Giao ban.' } else { 'Setup thành công.' }
    $next = 'Chọn [2] Chạy Báo Cáo Giao Ban trong menu để khởi động dịch vụ.'
    Write-GiaoBanComplete $result
    Write-Host "  $next"
    if ([Environment]::UserInteractive -and ![Console]::IsInputRedirected) {
        try {
            Add-Type -AssemblyName System.Windows.Forms
            [void][Windows.Forms.MessageBox]::Show("$result`n`n$next", 'Setup Giao ban',
                [Windows.Forms.MessageBoxButtons]::OK, [Windows.Forms.MessageBoxIcon]::Information)
        } catch {
            Write-Host 'Kết quả Setup đã được hiển thị trong cửa sổ này.'
            [void](Read-Host 'Nhấn Enter để đóng')
        }
    }
}

function Get-OperationsSha256([string] $path) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($path)
        try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '') }
        finally { $stream.Dispose() }
    } finally { $hash.Dispose() }
}

function Find-OperationsPackage([string] $project, [string] $package, [string] $entryPoint) {
    $folder = Join-Path $project '.lan-trial'
    $legacy = Join-Path $folder "$package\$entryPoint"
    if (Test-Path -LiteralPath $legacy -PathType Leaf) { $legacy }
    if (!(Test-Path -LiteralPath $folder -PathType Container)) { return }

    $published = Get-ChildItem -LiteralPath $folder -Filter "$package-unpack-*" -Directory -Force |
        Sort-Object LastWriteTime -Descending
    foreach ($stage in $published) {
        if (($stage.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            !(Test-Path -LiteralPath (Join-Path $stage.FullName '.setup-ready') -PathType Leaf)) { continue }
        $candidate = Join-Path $stage.FullName $entryPoint
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { $candidate }
    }
}

function Find-OperationsNode([string] $project) {
    $portable = @(Find-OperationsPackage $project $operationsNode 'node.exe')
    $system = (Get-Command node.exe -CommandType Application -TotalCount 1 -ErrorAction SilentlyContinue).Source
    foreach ($candidate in ($portable + $system)) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path (Split-Path $candidate -Parent) 'npm.cmd') -PathType Leaf) -and
            (& $candidate --version) -match '^v24\.') { return $candidate }
    }
}

function Get-OperationsZip([string] $project, [string] $package, [string] $url, [string] $sha256, [string] $entryPoint) {
    if ($package -notmatch '^[a-z0-9][a-z0-9.-]+$') { throw 'Tên gói cài đặt không hợp lệ.' }
    $folder = [IO.Path]::GetFullPath((Join-Path $project '.lan-trial'))
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $zip = Join-Path $folder "$package.zip"
    if (!(Test-Path -LiteralPath $zip -PathType Leaf)) {
        Write-Host "Đang tải $package..."
        $download = "$zip.part"
        try {
            $ProgressPreference = 'Continue'
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $download
            if ((Get-OperationsSha256 $download) -ne $sha256) {
                throw "Không xác minh được gói $package đã tải."
            }
            Move-Item -LiteralPath $download -Destination $zip
        } finally {
            if (Test-Path -LiteralPath $download) { Remove-Item -LiteralPath $download }
        }
    }
    if ((Get-OperationsSha256 $zip) -ne $sha256) {
        throw "Gói $package không đúng mã kiểm tra. Hãy bỏ tệp $zip và chạy lại Setup."
    }
    Write-Host "Đang giải nén $package..."
    $id = [guid]::NewGuid().ToString('N')
    $stage = Join-Path $folder "$package-unpack-$id"
    New-Item -ItemType Directory -Path $stage | Out-Null
    & tar.exe -xf $zip -C $stage --strip-components 1
    $executable = Join-Path $stage $entryPoint
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $executable -PathType Leaf)) {
        throw "Không giải nén được $package. Tệp ZIP đã được giữ để thử lại."
    }
    # Keep the verified package usable even when Windows blocks directory renames.
    [IO.File]::WriteAllText((Join-Path $stage '.setup-ready'), 'ready')
    return $executable
}

function Get-OperationsMySql([string] $project) {
    $package = 'mysql-8.4.13-winx64'
    $binary = Find-OperationsPackage $project $package 'bin\mysqld.exe' | Select-Object -First 1
    if ($binary) { return $binary }
    Get-OperationsZip $project $package "https://cdn.mysql.com/Downloads/MySQL-8.4/$package.zip" `
        'E9CD98B1D23F122987B1AFCA26AD942EFEC5891481103D48AE3CDE237FA3EA54' 'bin\mysqld.exe'
}

function Confirm-OperationsMySql([string] $mysql, [string] $project) {
    $version = $null
    try { $version = & $mysql --no-defaults --version } catch {}
    if ($LASTEXITCODE -eq 0 -and $version -match '8\.4\.\d+.*MySQL Community Server') { return $false }
    $vc = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64' -ErrorAction SilentlyContinue
    if (!$vc -or $vc.Installed -ne 1 -or $vc.Minor -lt 29) {
        $folder = Join-Path $project '.lan-trial'
        New-Item -ItemType Directory -Path $folder -Force | Out-Null
        $installer = Join-Path $folder 'vc_redist.x64.exe'
        Write-Host 'Đang tải Microsoft Visual C++ Redistributable cho MySQL...'
        Invoke-WebRequest -UseBasicParsing -Uri 'https://aka.ms/vc14/vc_redist.x64.exe' -OutFile $installer
        Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
        $signature = Get-AuthenticodeSignature -LiteralPath $installer
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -ne 'Microsoft Corporation') {
            throw 'Chữ ký của gói Microsoft Visual C++ không hợp lệ.'
        }
        Write-Host 'Nếu Windows hỏi quyền cài Microsoft Visual C++, chọn Yes.'
        $setup = Start-Process -FilePath $installer -Verb RunAs -WindowStyle Hidden -Wait -PassThru `
            -ArgumentList '/install', '/quiet', '/norestart'
        if ($setup.ExitCode -notin 0, 3010) { throw "Microsoft Visual C++ cài không thành công (mã $($setup.ExitCode))." }
        if ($setup.ExitCode -eq 3010) { throw 'Windows yêu cầu khởi động lại sau khi cài Visual C++. Sau đó bấm Setup lại.' }
        $version = & $mysql --no-defaults --version
        if ($LASTEXITCODE -eq 0 -and $version -match '8\.4\.\d+.*MySQL Community Server') { return $true }
    }
    throw 'Không chạy được MySQL Community 8.4. Kiểm tra gói MySQL hoặc Visual C++ trên Windows rồi bấm Setup lại.'
}

function Install-OperationsPackages([string] $runtime, [string] $node, [switch] $Client) {
    $bin = Split-Path $node -Parent
    $npm = Join-Path $bin 'npm.cmd'
    $previousPath = $env:Path
    $previousImport = $env:VITE_RESTORE_ARCHIVE_IMPORT
    Push-Location -LiteralPath $runtime
    try {
        $env:Path = "$bin;$previousPath"
        Write-Host '  Đang cài thư viện máy chủ...'
        & $npm ci --ignore-scripts --no-audit --no-fund --loglevel error
        if ($LASTEXITCODE -ne 0) { throw 'Không cài được thư viện máy chủ. Hãy kiểm tra Internet và thử lại.' }
        if ($Client) {
            Write-Host '  Đang cài thư viện giao diện...'
            & $npm --prefix client ci --ignore-scripts --no-audit --no-fund --loglevel error
            if ($LASTEXITCODE -ne 0) { throw 'Không cài được thư viện giao diện. Hãy kiểm tra Internet và thử lại.' }
            $env:VITE_RESTORE_ARCHIVE_IMPORT = '1'
            Write-Host '  Đang dựng giao diện Giao ban...'
            & $npm --prefix client run build --silent -- --logLevel warn
            if ($LASTEXITCODE -ne 0) { throw 'Không tạo được giao diện Giao ban.' }
        }
    } finally {
        $env:Path = $previousPath
        $env:VITE_RESTORE_ARCHIVE_IMPORT = $previousImport
        Pop-Location
    }
}

function Write-OperationsMobileProfile([string] $runtime) {
    $ca = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $runtime 'giao-ban-lan-ca.cer')))
    $rootId = [guid]::NewGuid()
    $profileId = [guid]::NewGuid()
    $xml = @"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>vn.giaoban.lan.$profileId</string>
<key>PayloadUUID</key><string>$profileId</string>
<key>PayloadDisplayName</key><string>Giao Ban LAN</string>
<key>PayloadContent</key><array><dict>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadIdentifier</key><string>vn.giaoban.lan.$profileId.root</string>
<key>PayloadUUID</key><string>$rootId</string>
<key>PayloadDisplayName</key><string>Giao Ban LAN CA</string>
<key>PayloadCertificateFileName</key><string>giao-ban-lan-ca.cer</string>
<key>PayloadContent</key><data>$ca</data>
</dict></array></dict></plist>
"@
    [IO.File]::WriteAllText((Join-Path $runtime 'giao-ban-lan.mobileconfig'), $xml)
}

function Initialize-OperationsRuntime([string] $project, [string] $runtime, [string] $node, [string] $mysql) {
    if (Test-Path -LiteralPath $runtime) { throw "Thư mục $runtime đã tồn tại nhưng chưa có dữ liệu hoàn chỉnh. Hãy kiểm tra bản sao trước khi chạy." }
    $parent = [IO.Path]::GetFullPath((Join-Path $project 'build'))
    if ([IO.Path]::GetFullPath($runtime) -ne (Join-Path $parent 'restore-ops')) { throw 'Sai thư mục tạo máy chủ Giao ban.' }
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
    $stage = Join-Path $parent ('restore-ops-setup-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    & icacls.exe $stage '/inheritance:r' '/grant:r' ("*${user}:(OI)(CI)F") '*S-1-5-18:(OI)(CI)F' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Không giới hạn được quyền của thư mục dữ liệu Giao ban.' }

    foreach ($dir in 'client','server','database','lan-trial') {
        New-Item -ItemType Directory -Path (Join-Path $stage $dir) | Out-Null
    }
    foreach ($file in 'package.json','package-lock.json','database/schema.sql','lan-trial/schema-extension.sql',
        'client/package.json','client/package-lock.json','client/index.html','client/vite.config.js','client/jsconfig.json') {
        Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $stage $file)
    }
    foreach ($dir in 'server/src','client/src','client/public') {
        Copy-Item -LiteralPath (Join-Path $project $dir) -Destination (Join-Path $stage $dir) -Recurse
    }
    $tools = Join-Path $project 'lan-trial/operations'
    foreach ($file in 'config.cjs','run.cjs','mdns.cjs') {
        Copy-Item -LiteralPath (Join-Path $tools $file) -Destination (Join-Path $stage "lan-trial/$file")
    }
    foreach ($file in 'provision.cjs','Setup-OfficeHttps.ps1','Use-LocalMySql.ps1') {
        Copy-Item -LiteralPath (Join-Path $tools $file) -Destination (Join-Path $stage $file)
    }
    try {
        Install-OperationsPackages $stage $node -Client
        Write-GiaoBanStep 5 5 'Khởi tạo MySQL và tài khoản'
        Write-Host 'Đang tạo MySQL cục bộ và tài khoản quản trị cho kho trống...'
        & $node (Join-Path $stage 'lan-trial/run.cjs') init $mysql
        if ($LASTEXITCODE -ne 0) { throw 'Không khởi tạo được MySQL cục bộ.' }
        [IO.Directory]::Move($stage, $runtime)
    } catch {
        throw "$($_.Exception.Message) Thư mục thiết lập để kiểm tra nằm ở $stage."
    }
}

function Read-OperationsConfig([string] $runtime, [string] $node) {
    Push-Location -LiteralPath $runtime
    try {
        & $node -e "require('./lan-trial/config.cjs').readConfig()" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Cấu hình MySQL của bản cục bộ không hợp lệ.' }
        if (!(Test-Path -LiteralPath '.lan-trial\mysql-data\auto.cnf' -PathType Leaf)) {
            throw 'Thiếu thư mục dữ liệu MySQL của bản cục bộ.'
        }
        $config = Get-Content -LiteralPath '.lan-trial\config.json' -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($config.host -ne '127.0.0.1' -or $config.port -ne 33319 -or $config.database -ne 'hospital_report_restore_ops') {
            throw 'Cấu hình MySQL nằm ngoài bản Giao ban cục bộ.'
        }
        return $config
    } finally { Pop-Location }
}

function Test-OperationsPackages([string] $runtime, [string] $node) {
    Push-Location -LiteralPath $runtime
    try {
        & $node -e "for (const name of Object.keys(require('./package.json').dependencies)) { try { require.resolve(name) } catch { process.exit(1) } }"
        return $LASTEXITCODE -eq 0
    } finally { Pop-Location }
}

function Prepare-OperationsProject([string] $project, [string] $runtime) {
    Write-Host ""
    Write-Host '  Tiến độ tính theo số bước đã hoàn tất.' -ForegroundColor Gray
    Write-GiaoBanStep 1 5 'Kiểm tra máy và thư mục dự án'
    if (![Environment]::Is64BitOperatingSystem) { throw 'Setup cần Windows 64-bit.' }
    $installed = Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf
    if (!$installed -and (Test-Path -LiteralPath $runtime)) {
        throw "Thư mục $runtime chưa có dữ liệu hoàn chỉnh. Hãy kiểm tra bản sao đang chép rồi chạy lại Setup."
    }
    if (!$installed -and ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object Port -in 3019, 33319)) { throw 'Cổng 3019 hoặc 33319 đang được dùng. Hãy dừng đúng bản Giao ban trước khi cài kho mới.' }

    $changed = !$installed
    Write-GiaoBanStep 2 5 'Chuẩn bị Node.js và npm'
    $node = Find-OperationsNode $project
    if (!$node) {
        $node = Get-OperationsZip $project $operationsNode "https://nodejs.org/dist/v24.18.0/$operationsNode.zip" `
            '0AE68406B42D7725661DA979B1403EC9926DA205C6770827F33AAC9D8F26E821' 'node.exe'
        if (!(Find-OperationsNode $project)) { throw 'Gói Node.js thiếu npm hoặc không chạy được.' }
        $changed = $true
    } else {
        Write-Host '  Node.js và npm đã có sẵn.'
    }

    Write-GiaoBanStep 3 5 'Kiểm tra MySQL và Visual C++'
    if ($installed) {
        $config = Read-OperationsConfig $runtime $node
        $mysql = $config.executable
        if (!$mysql -or !(Test-Path -LiteralPath $mysql -PathType Leaf)) {
            $mysql = Get-OperationsMySql $project
        }
        if (Confirm-OperationsMySql $mysql $project) { $changed = $true }
        if ($mysql -ne $config.executable) {
            & (Join-Path $runtime 'Use-LocalMySql.ps1') -Mysqld $mysql
            $changed = $true
        }
        Write-GiaoBanStep 4 5 'Kiểm tra thư viện và giao diện'
        if (!(Test-Path -LiteralPath (Join-Path $runtime 'client\dist\index.html') -PathType Leaf)) {
            Install-OperationsPackages $runtime $node -Client
            $changed = $true
        } elseif (!(Test-OperationsPackages $runtime $node)) {
            Install-OperationsPackages $runtime $node
            $changed = $true
        } else {
            Write-Host '  Thư viện và giao diện đã có sẵn.'
        }
        Write-GiaoBanStep 5 5 'Kiểm tra cấu hình dữ liệu'
    } else {
        $mysql = Get-OperationsMySql $project
        [void](Confirm-OperationsMySql $mysql $project)
        Write-GiaoBanStep 4 5 'Cài thư viện và dựng giao diện'
        Initialize-OperationsRuntime $project $runtime $node $mysql
        Write-Host "Tài khoản quản trị Khnv đã được tạo. Mật khẩu ban đầu nằm trong $runtime\.lan-trial\ops-logins.json."
    }
    [void](Read-OperationsConfig $runtime $node)
    if (!(Test-OperationsPackages $runtime $node) -or
        !(Test-Path -LiteralPath (Join-Path $runtime 'client\dist\index.html') -PathType Leaf)) {
        throw 'Setup chưa tạo đủ thư viện hoặc giao diện.'
    }
    Show-OperationsSetupResult (!$changed)
}
