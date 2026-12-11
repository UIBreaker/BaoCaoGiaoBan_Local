. (Join-Path $PSScriptRoot 'operations-paths.ps1')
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

function Expand-OperationsZipDotNet([string] $zip, [string] $stage, [string] $label) {
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $root = [IO.Path]::GetFullPath($stage).TrimEnd('\')
    $started = Get-Date
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $count = 0
        foreach ($entry in $archive.Entries) {
            $count++
            if (($count % 40) -eq 0 -and (Get-Command Write-GiaoBanActivity -ErrorAction SilentlyContinue)) {
                Write-GiaoBanActivity $label $started
            }
            $normalized = $entry.FullName.Replace('\', '/')
            $slash = $normalized.IndexOf('/')
            if ($slash -lt 0 -or $slash -eq ($normalized.Length - 1)) { continue }
            $relative = $normalized.Substring($slash + 1)
            if (!$relative -or $relative.EndsWith('/') -or $relative -match '(^|/)\.\.(/|$)') { continue }
            $target = [IO.Path]::GetFullPath((Join-Path $root $relative))
            if (!$target.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Đường dẫn trong gói ZIP không hợp lệ.' }
            [void][IO.Directory]::CreateDirectory((Split-Path $target -Parent))
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
        }
        if (Get-Command Write-GiaoBanDone -ErrorAction SilentlyContinue) {
            Write-GiaoBanDone $label ((Get-Date) - $started) $false
        }
    } finally {
        if (Get-Command Clear-GiaoBanActivity -ErrorAction SilentlyContinue) { Clear-GiaoBanActivity }
        $archive.Dispose()
    }
}

function Get-OperationsZip([string] $project, [string] $package, [string] $url, [string] $sha256, [string] $entryPoint) {
    if ($package -notmatch '^[a-z0-9][a-z0-9.-]+$') { throw 'Tên gói cài đặt không hợp lệ.' }
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}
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
    $id = [guid]::NewGuid().ToString('N')
    $stage = Join-Path $folder "$package-unpack-$id"
    New-Item -ItemType Directory -Path $stage | Out-Null
    $extractLog = Join-Path $folder 'setup-extract.log'
    $tar = Get-Command 'tar.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($tar) {
        if (Get-Command Invoke-GiaoBanProcess -ErrorAction SilentlyContinue) {
            $extract = Invoke-GiaoBanProcess $tar.Source @('-xf', $zip, '-C', $stage, '--strip-components', '1') $folder $extractLog "Giải nén gói $package"
            $extractCode = $extract.ExitCode
        } else {
            Write-Host '  Đang giải nén thành phần cài đặt...' -ForegroundColor Gray
            & $tar.Source -xf $zip -C $stage --strip-components 1
            $extractCode = $LASTEXITCODE
        }
    } else {
        # Older Windows 10 builds (<1803 / LTSC 2016) do not ship tar.exe; fall back to .NET ZipFile.
        Expand-OperationsZipDotNet $zip $stage "Giải nén gói $package"
        $extractCode = 0
    }
    $executable = Join-Path $stage $entryPoint
    if ($extractCode -ne 0 -or !(Test-Path -LiteralPath $executable -PathType Leaf)) {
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
    $npm = Join-Path $bin 'node_modules\npm\bin\npm-cli.js'
    if (!(Test-Path -LiteralPath $npm -PathType Leaf)) { throw 'Thiếu chương trình npm trong bộ Node.js. Hãy kiểm tra lại cài đặt Node.js.' }
    $log = Join-Path (Get-OperationsDataDirectory $runtime) 'logs\setup-tools.log'
    $previousPath = $env:Path
    $previousImport = $env:VITE_RESTORE_ARCHIVE_IMPORT
    Push-Location -LiteralPath $runtime
    try {
        $env:Path = "$bin;$previousPath"
        $result = Invoke-GiaoBanProcess $node @($npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel', 'error') $runtime $log 'Cài thư viện máy chủ'
        if ($result.ExitCode -ne 0) { throw "Không cài được thư viện máy chủ. Kiểm tra Internet và nhật ký $log." }
        if ($Client) {
            $result = Invoke-GiaoBanProcess $node @($npm, '--prefix', 'client', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel', 'error') $runtime $log 'Cài thư viện giao diện'
            if ($result.ExitCode -ne 0) { throw "Không cài được thư viện giao diện. Kiểm tra Internet và nhật ký $log." }
            $env:VITE_RESTORE_ARCHIVE_IMPORT = '1'
            $result = Invoke-GiaoBanProcess $node @($npm, '--prefix', 'client', 'run', 'build', '--silent', '--', '--logLevel', 'warn') $runtime $log 'Chuẩn bị giao diện Giao ban'
            if ($result.ExitCode -ne 0) { throw "Không tạo được giao diện Giao ban. Xem nhật ký $log." }
        }
    } finally {
        $env:Path = $previousPath
        $env:VITE_RESTORE_ARCHIVE_IMPORT = $previousImport
        Pop-Location
    }
}

function Write-OperationsMobileProfile([string] $runtime) {
    $ca = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path (Get-OperationsDataDirectory $runtime) 'giao-ban-lan-ca.cer')))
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
    [IO.File]::WriteAllText((Join-Path (Get-OperationsDataDirectory $runtime) 'giao-ban-lan.mobileconfig'), $xml)
}

function Export-OperationsDeviceTrust([string] $runtime) {
    $codeRoot = (Resolve-Path -LiteralPath $runtime).Path
    $runtime = Get-OperationsDataDirectory $runtime
    $publicCa = Join-Path $runtime 'giao-ban-lan-ca.cer'
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($publicCa)
    try {
        $basic = $certificate.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' } | Select-Object -First 1
        if (!$basic -or $certificate.HasPrivateKey -or $certificate.Subject -ne $certificate.Issuer -or
            $certificate.NotBefore -gt (Get-Date) -or $certificate.NotAfter -le (Get-Date)) {
            throw 'Chứng chỉ CA của máy chủ chưa hợp lệ để cấp cho thiết bị.'
        }
        $constraints = [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($basic, $basic.Critical)
        if (!$constraints.CertificateAuthority) { throw 'Tệp được chọn chưa phải chứng chỉ CA.' }
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $hash = [BitConverter]::ToString($sha.ComputeHash($certificate.RawData)).Replace('-', '') }
        finally { $sha.Dispose() }
        $folder = Join-Path $runtime ('chung-chi-thiet-bi-' + $hash.Substring(0, 12))
        if (Test-Path -LiteralPath $folder) {
            if ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Thư mục xuất CA không hợp lệ.' }
        } else {
            New-Item -ItemType Directory -Path $folder | Out-Null
        }
        foreach ($name in 'giao-ban-lan-ca.cer','giao-ban-lan.mobileconfig','HUONG-DAN-IT.txt','Cai chung chi Giao ban.cmd') {
            $target = Join-Path $folder $name
            if ((Test-Path -LiteralPath $target) -and ((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw 'Tệp trong bộ CA thiết bị chứa liên kết không hợp lệ.'
            }
        }
        [IO.File]::WriteAllBytes((Join-Path $folder 'giao-ban-lan-ca.cer'), $certificate.RawData)
        $installer = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'windows-ca-installer.cmd'), [Text.Encoding]::UTF8)
        $installer = $installer.Replace('__GIAOBAN_CA_BASE64__', [Convert]::ToBase64String($certificate.RawData)).Replace('__GIAOBAN_CA_SHA256__', $hash)
        [IO.File]::WriteAllText((Join-Path $folder 'Cai chung chi Giao ban.cmd'),
            [regex]::Replace($installer, '\r?\n', "`r`n"), [Text.UTF8Encoding]::new($false))
        $mobile = Join-Path $folder 'giao-ban-lan.mobileconfig'
        $profile = Join-Path $runtime 'giao-ban-lan.mobileconfig'
        if (!(Test-Path -LiteralPath $profile)) { Write-OperationsMobileProfile $codeRoot }
        Copy-Item -LiteralPath $profile -Destination $mobile -Force
        $guide = @"
CÀI TRƯỚC CHỨNG CHỈ GIAO BAN CHO THIẾT BỊ

Bộ này lấy từ CA của máy chủ đã xuất tệp. IT đối chiếu SHA-256 với máy chủ Giao ban thực tế ở cơ quan trước khi cài.
Link sử dụng sau khi cài
https://giaoban-ttytbinhlong.local/

SHA-256 của giao-ban-lan-ca.cer
$hash
CA có hiệu lực đến $($certificate.NotAfter.ToString('dd/MM/yyyy'))

WINDOWS CÀI MỘT LẦN
1. IT chép riêng tệp Cai chung chi Giao ban.cmd từ đúng máy chủ cơ quan sang máy khoa. Chứng chỉ công khai đã nằm trong tệp này.
2. Đăng nhập bằng tài khoản Windows người dùng sẽ sử dụng, bấm đúp tệp .cmd. Không cần cài Node.js hoặc dự án trên máy khoa.
3. Nếu Windows hỏi xác nhận cài CA, kiểm tra tên Giao Ban LAN CA rồi chọn Yes.
4. Trình cài kiểm tra SHA-256, hiệu lực CA và cài vào Trusted Root Certification Authorities của tài khoản Windows hiện tại.
5. Trình cài báo nếu CA đã có, kiểm tra HTTPS với xác thực chứng chỉ bình thường rồi tự mở Giao ban khi xác minh được.
6. Nếu Chrome/Edge còn giữ cảnh báo cũ, đóng toàn bộ trình duyệt rồi mở lại. Dùng tài khoản Windows khác cần chạy lại tệp cài.
Máy khoa cần cùng LAN có mDNS, ngày giờ đúng và dịch vụ Giao ban đang chạy. Nếu chính sách cơ quan chặn cài CA, nhờ IT phân phối qua Group Policy.
Có thể cài cho toàn bộ tài khoản của máy bằng cách mở giao-ban-lan-ca.cer, chọn Install Certificate → Local Machine → Trusted Root Certification Authorities với quyền quản trị.

ANDROID CÀI MỘT LẦN
1. IT chuyển giao-ban-lan-ca.cer vào điện thoại qua kênh nội bộ.
2. Vào cài đặt bảo mật, tìm Install a certificate hoặc Cài chứng chỉ.
3. Chọn CA certificate / Chứng chỉ CA, xác nhận khóa màn hình và chọn tệp .cer.
4. Mở link Giao ban trên Chrome khi điện thoại cùng mạng LAN có mDNS.
Tên mục cài đặt tùy hãng và phiên bản Android. Thiết bị do cơ quan quản lý có thể yêu cầu IT cấp quyền.

IPHONE VÀ IPAD CÀI MỘT LẦN
1. Chuyển giao-ban-lan.mobileconfig qua kênh nội bộ đã xác minh, mở bằng Safari hoặc ứng dụng Tệp.
2. Vào Cài đặt, mở Hồ sơ đã tải về và cài hồ sơ Giao Ban LAN.
3. Vào Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận.
4. Bật tin cậy hoàn toàn cho CA Giao Ban LAN rồi kiểm tra link trên Safari.

KHI CÓ ACTIVE DIRECTORY
IT mở Group Policy Management, tạo GPO áp dụng cho các máy của khoa.
Vào Computer Configuration → Policies → Windows Settings → Security Settings → Public Key Policies → Trusted Root Certification Authorities.
Import giao-ban-lan-ca.cer, áp dụng GPO và cập nhật chính sách trên máy nhận.
Kiểm tra CA có trong certlm.msc và mở link Giao ban từ máy mới.

KHI CÓ MDM
IT tạo Trusted Certificate profile cho nền tảng tương ứng, tải giao-ban-lan-ca.cer lên và gán cho nhóm thiết bị sử dụng Giao ban.
Trên Android Enterprise, kiểm tra Chrome thuộc đúng phạm vi quản lý nhận CA, ví dụ hồ sơ công việc.
Trên iOS, CA được MDM hoặc Apple Configurator cài sẽ được tin cậy SSL tự động.

KIỂM TRA TRƯỚC KHI BÀN GIAO
Thiết bị nhận CA phải mở đúng link .local trên mạng có mDNS.
Nếu xuất hiện lỗi HTTPS, IT đối chiếu CA với máy chủ và kiểm tra ngày giờ thiết bị.
Khi thay máy chủ hoặc tạo lại CA, xuất bộ mới trên máy chủ đó và triển khai lại cho các thiết bị.

TÀI LIỆU IT
https://learn.microsoft.com/en-us/windows-server/identity/ad-cs/distribute-certificates-group-policy
https://learn.microsoft.com/en-us/intune/device-configuration/certificates/trusted-root-profiles
https://support.apple.com/102390
"@
        [IO.File]::WriteAllText((Join-Path $folder 'HUONG-DAN-IT.txt'), $guide, [Text.UTF8Encoding]::new($true))
        return $folder
    } finally { $certificate.Dispose() }
}

function Initialize-OperationsRuntime([string] $project, [string] $runtime, [string] $node, [string] $mysql, [switch] $CodeOnly) {
    if (Test-Path -LiteralPath $runtime) { throw "Application folder already exists: $runtime" }
    $parent = [IO.Path]::GetFullPath((Join-Path $project 'build'))
    if ([IO.Path]::GetFullPath($runtime) -ne (Join-Path $parent 'restore-ops')) { throw 'Unexpected application directory.' }
    [void][IO.Directory]::CreateDirectory($parent)
    $stage = Join-Path $parent ('restore-ops-setup-' + [guid]::NewGuid().ToString('N'))
    New-OperationsPrivateDirectory $stage
    foreach ($dir in 'client','server') { [void][IO.Directory]::CreateDirectory((Join-Path $stage $dir)) }
    foreach ($file in 'package.json','package-lock.json','client/package.json','client/package-lock.json','client/index.html','client/vite.config.js','client/jsconfig.json') {
        Copy-Item -LiteralPath (Join-Path $project $file) -Destination (Join-Path $stage $file)
    }
    foreach ($dir in 'server/src','client/src','client/public','database','lan-trial') {
        Copy-Item -LiteralPath (Join-Path $project $dir) -Destination (Join-Path $stage $dir) -Recurse
    }
    Install-OperationsPackages $stage $node -Client
    if (!$CodeOnly) {
        $initLog = Join-Path (Get-OperationsDataDirectory $runtime) 'logs\setup-init.log'
        $init = Invoke-GiaoBanProcess $node @((Join-Path $stage 'lan-trial/operations/run.cjs'), 'init', $mysql) $stage $initLog 'Khởi tạo MySQL 8.4 và tài khoản mặc định'
        if ($init.ExitCode -ne 0) { throw "Không khởi tạo được MySQL cục bộ. Xem nhật ký $initLog." }
    }
    [IO.Directory]::Move($stage, $runtime)
}

function Copy-OperationsLegacyData([string] $runtime) {
    $legacyRuntime = $runtime
    $legacy = Join-Path $legacyRuntime '.lan-trial'
    $legacyConfig = Join-Path $legacy 'config.json'
    if (!(Test-Path -LiteralPath $legacyConfig) -or (Get-Content -LiteralPath $legacyConfig -Raw | ConvertFrom-Json).port -ne 33319) {
        $legacyRuntime = Join-Path $runtime 'build\restore-ops'
        $legacy = Join-Path $legacyRuntime '.lan-trial'
    }
    $target = Get-OperationsDataDirectory $runtime
    if ((Test-Path -LiteralPath (Join-Path $target 'initialized')) -or !(Test-Path -LiteralPath (Join-Path $legacy 'initialized'))) { return }
    if (Test-Path -LiteralPath $target) { throw 'External data folder already exists but is incomplete. Inspect it before migration.' }
    if (Test-OperationsRuntimeListening) { throw 'Stop the legacy web/MySQL before migrating its data.' }
    $stage = $target + '.migrate-' + [guid]::NewGuid().ToString('N')
    New-OperationsPrivateDirectory $stage
    foreach ($item in Get-ChildItem -LiteralPath $legacy -Force -Recurse) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Legacy data contains a junction.' }
    }
    Copy-Item -Path (Join-Path $legacy '*') -Destination $stage -Recurse -Force
    [void][IO.Directory]::CreateDirectory((Join-Path $stage 'logs'))
    foreach ($log in Get-ChildItem -LiteralPath $stage -Filter '*.log' -File) { Move-Item -LiteralPath $log.FullName -Destination (Join-Path $stage 'logs') }
    foreach ($name in 'giao-ban-lan-ca.cer','giao-ban-lan.mobileconfig') {
        if (Test-Path -LiteralPath (Join-Path $legacyRuntime $name)) { Copy-Item -LiteralPath (Join-Path $legacyRuntime $name) -Destination (Join-Path $stage $name) }
    }
    if (!(Test-Path -LiteralPath (Join-Path $stage 'mysql-data\auto.cnf'))) { throw 'Legacy database UUID is missing; original data remains untouched.' }
    $config = Get-Content -LiteralPath (Join-Path $stage 'config.json') -Raw | ConvertFrom-Json
    if ($config.database -ne 'hospital_report_restore_ops' -or $config.port -ne 33319) { throw 'Unexpected legacy database.' }
    [IO.Directory]::Move($stage, $target)
    Write-Host "Data copied to $target. The legacy copy is preserved. Exportable CA material is required before enabling automatic backup."
}

function Read-OperationsConfig([string] $runtime, [string] $node) {
    $data = Get-OperationsDataDirectory $runtime
    $config = Get-Content -LiteralPath (Join-Path $data 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($config.host -ne '127.0.0.1' -or $config.port -ne 33319 -or $config.database -ne 'hospital_report_restore_ops' -or
        !(Test-Path -LiteralPath (Join-Path $data 'mysql-data\auto.cnf'))) { throw 'Invalid external MySQL configuration.' }
    return $config
}

function Test-OperationsPackages([string] $runtime, [string] $node) {
    Push-Location -LiteralPath $runtime
    try {
        & $node -e "for (const name of Object.keys(require('./package.json').dependencies)) { try { require.resolve(name) } catch { process.exit(1) } }"
        return $LASTEXITCODE -eq 0
    } finally { Pop-Location }
}

function Test-OperationsRuntimeListening {
    return [bool]([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object Port -in 3019,33319,33320)
}

function Update-OperationsApplicationSource([string] $project, [string] $runtime, [string] $node) {
    [void](Read-OperationsConfig $runtime $node)
    $pending = Join-Path (Get-OperationsDataDirectory $runtime) 'source-update-pending'
    $files = @('package.json', 'package-lock.json', 'client/package.json', 'client/package-lock.json',
        'client/index.html', 'client/vite.config.js', 'client/jsconfig.json')
    foreach ($directory in 'server/src', 'client/src', 'client/public', 'lan-trial', 'database') {
        $files += Get-ChildItem -LiteralPath (Join-Path $project $directory) -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -notmatch '\.test\.' } |
            ForEach-Object { $_.FullName.Substring($project.TrimEnd('\').Length + 1) }
    }
    $changed = @($files | Where-Object {
        $target = Join-Path $runtime $_
        !(Test-Path -LiteralPath $target -PathType Leaf) -or
            (Get-OperationsSha256 (Join-Path $project $_)) -ne (Get-OperationsSha256 $target)
    })
    if (!$changed.Count -and !(Test-Path -LiteralPath $pending)) { return [pscustomobject]@{ Changed = $false; DependenciesChanged = $false } }
    if (Test-OperationsRuntimeListening) {
        throw 'Có mã nguồn mới. Hãy chọn Tắt dịch vụ ở logo cạnh đồng hồ, rồi chạy lại [1] để cập nhật an toàn.'
    }
    $dependenciesChanged = [bool]($changed | Where-Object { $_ -in 'package.json','package-lock.json','client/package.json','client/package-lock.json' })
    if ((Test-Path -LiteralPath $pending) -and [IO.File]::ReadAllText($pending) -eq 'dependencies') { $dependenciesChanged = $true }
    [IO.File]::WriteAllText($pending, $(if ($dependenciesChanged) { 'dependencies' } else { 'build' }))
    Write-Host '  Đang cập nhật mã giao diện và API; dữ liệu được giữ nguyên.' -ForegroundColor Cyan
    foreach ($relative in $changed) {
        $target = Join-Path $runtime $relative
        [void][IO.Directory]::CreateDirectory((Split-Path $target -Parent))
        Copy-Item -LiteralPath (Join-Path $project $relative) -Destination $target -Force
    }
    return [pscustomobject]@{
        Changed = $true
        DependenciesChanged = $dependenciesChanged
    }
}

function Prepare-OperationsProject([string] $project, [string] $runtime) {
    Write-GiaoBanStep 1 5 'Kiểm tra máy và thư mục dự án'
    if (![Environment]::Is64BitOperatingSystem) { throw 'Setup cần Windows 64-bit.' }
    $env:GIAOBAN_DATA_DIR = Get-OperationsDataDirectory $runtime
    Copy-OperationsLegacyData $runtime
    $installed = Test-Path -LiteralPath (Join-Path $env:GIAOBAN_DATA_DIR 'initialized') -PathType Leaf
    if (!$installed -and (Test-Path -LiteralPath $runtime)) {
        if (Test-Path -LiteralPath (Join-Path $runtime '.lan-trial\initialized') -PathType Leaf) {
            throw "Thư mục $runtime còn dữ liệu cũ chưa chuyển sang $env:GIAOBAN_DATA_DIR. Hãy tắt dịch vụ rồi chạy lại [1]."
        }
        # Cleanly archive a stale build\restore-ops copied from another machine so Setup can initialize fresh.
        $stale = $runtime + '.copied-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
        Write-Host "  Phát hiện thư mục build cũ từ máy khác; chuyển sang $stale và cài mới..." -ForegroundColor Yellow
        [IO.Directory]::Move($runtime, $stale)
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
        if (!(Test-Path -LiteralPath $runtime)) { Initialize-OperationsRuntime $project $runtime $node (Get-OperationsMySql $project) -CodeOnly }
        $config = Read-OperationsConfig $runtime $node
        $mysql = $config.executable
        if (!$mysql -or !(Test-Path -LiteralPath $mysql -PathType Leaf)) {
            $mysql = Get-OperationsMySql $project
        }
        if (Confirm-OperationsMySql $mysql $project) { $changed = $true }
        if ($mysql -ne $config.executable) {
            & (Join-Path $runtime 'lan-trial\operations\Use-LocalMySql.ps1') -Mysqld $mysql
            $changed = $true
        }
        Write-GiaoBanStep 4 5 'Kiểm tra thư viện và giao diện'
        $source = Update-OperationsApplicationSource $project $runtime $node
        if ($source.Changed) { $changed = $true }
        if ($source.DependenciesChanged -or !(Test-Path -LiteralPath (Join-Path $runtime 'client\dist\index.html') -PathType Leaf) -or
            ($source.Changed -and !(Test-Path -LiteralPath (Join-Path $runtime 'client\node_modules\vite\bin\vite.js')))) {
            Install-OperationsPackages $runtime $node -Client
            $changed = $true
        } elseif (!(Test-OperationsPackages $runtime $node)) {
            Install-OperationsPackages $runtime $node -Client:$source.Changed
            $changed = $true
        } elseif ($source.Changed) {
            $bin = Split-Path $node -Parent
            $npm = Join-Path $bin 'node_modules\npm\bin\npm-cli.js'
            $log = Join-Path (Get-OperationsDataDirectory $runtime) 'logs\setup-tools.log'
            $previousPath = $env:Path
            $previousImport = $env:VITE_RESTORE_ARCHIVE_IMPORT
            try {
                $env:Path = "$bin;$previousPath"
                $env:VITE_RESTORE_ARCHIVE_IMPORT = '1'
                $build = Invoke-GiaoBanProcess $node @($npm, '--prefix', 'client', 'run', 'build', '--silent', '--', '--logLevel', 'warn') $runtime $log 'Cập nhật giao diện Giao ban'
                if ($build.ExitCode -ne 0) { throw "Chưa dựng được giao diện mới. Xem nhật ký $log rồi chạy lại [1]." }
            } finally {
                $env:Path = $previousPath
                $env:VITE_RESTORE_ARCHIVE_IMPORT = $previousImport
            }
        } else {
            Write-Host '  Thư viện và giao diện đã có sẵn.'
        }
        Write-GiaoBanStep 5 5 'Kiểm tra cấu hình dữ liệu'
    } else {
        $mysql = Get-OperationsMySql $project
        [void](Confirm-OperationsMySql $mysql $project)
        Write-GiaoBanStep 4 5 'Cài thư viện và dựng giao diện'
        Initialize-OperationsRuntime $project $runtime $node $mysql
        Write-Host "Tài khoản quản trị Khnv đã được tạo. Mật khẩu ban đầu nằm trong $env:GIAOBAN_DATA_DIR\ops-logins.json."
    }
    [void](Read-OperationsConfig $runtime $node)
    if (!(Test-OperationsPackages $runtime $node) -or
        !(Test-Path -LiteralPath (Join-Path $runtime 'client\dist\index.html') -PathType Leaf)) {
        throw 'Setup chưa tạo đủ thư viện hoặc giao diện.'
    }
    if ($installed -and $source.Changed) { Remove-Item -LiteralPath (Join-Path (Get-OperationsDataDirectory $runtime) 'source-update-pending') -ErrorAction Stop }
    Show-OperationsSetupResult (!$changed)
}
