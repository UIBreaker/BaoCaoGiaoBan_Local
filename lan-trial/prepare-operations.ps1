function Get-OperationsMySql([string] $project) {
    $folder = Join-Path $project '.lan-trial'
    $package = 'mysql-8.4.13-winx64'
    $binary = Join-Path $folder "$package\bin\mysqld.exe"
    if (Test-Path -LiteralPath $binary -PathType Leaf) { return $binary }

    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $zip = Join-Path $folder "$package.zip"
    if (!(Test-Path -LiteralPath $zip -PathType Leaf)) {
        Write-Host 'Đang tải MySQL Community 8.4.13 cho lần chạy đầu...'
        $download = "$zip.part"
        try {
            $ProgressPreference = 'SilentlyContinue'
            Invoke-WebRequest -UseBasicParsing -Uri "https://cdn.mysql.com/Downloads/MySQL-8.4/$package.zip" -OutFile $download
            if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne 'E9CD98B1D23F122987B1AFCA26AD942EFEC5891481103D48AE3CDE237FA3EA54') {
                throw 'Không xác minh được gói MySQL đã tải.'
            }
            Move-Item -LiteralPath $download -Destination $zip
        } finally {
            if (Test-Path -LiteralPath $download) { Remove-Item -LiteralPath $download }
        }
    }
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne 'E9CD98B1D23F122987B1AFCA26AD942EFEC5891481103D48AE3CDE237FA3EA54') {
        throw "Gói MySQL không đúng mã kiểm tra. Hãy tải lại $zip."
    }
    Write-Host 'Đang giải nén MySQL cục bộ...'
    & tar.exe -xf $zip -C $folder
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $binary -PathType Leaf)) { throw 'Không giải nén được MySQL.' }
    return $binary
}

function Install-OperationsPackages([string] $runtime, [switch] $Client) {
    Push-Location -LiteralPath $runtime
    try {
        & npm.cmd ci --ignore-scripts
        if ($LASTEXITCODE -ne 0) { throw 'Không cài được thư viện máy chủ. Hãy kiểm tra Internet và thử lại.' }
        if ($Client) {
            & npm.cmd --prefix client ci --ignore-scripts
            if ($LASTEXITCODE -ne 0) { throw 'Không cài được thư viện giao diện. Hãy kiểm tra Internet và thử lại.' }
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Không tạo được giao diện Giao ban.' }
        }
    } finally { Pop-Location }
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

function Initialize-OperationsRuntime([string] $project, [string] $runtime, [string] $node) {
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
    foreach ($file in 'config.cjs','run.cjs') {
        Copy-Item -LiteralPath (Join-Path $tools $file) -Destination (Join-Path $stage "lan-trial/$file")
    }
    foreach ($file in 'provision.cjs','Setup-OfficeHttps.ps1','Use-LocalMySql.ps1') {
        Copy-Item -LiteralPath (Join-Path $tools $file) -Destination (Join-Path $stage $file)
    }
    $previous = $env:VITE_RESTORE_ARCHIVE_IMPORT
    try {
        $env:VITE_RESTORE_ARCHIVE_IMPORT = '1'
        Install-OperationsPackages $stage -Client
        $mysql = Get-OperationsMySql $project
        Write-Host 'Đang tạo MySQL cục bộ và tài khoản quản trị cho kho trống...'
        & $node (Join-Path $stage 'lan-trial/run.cjs') init $mysql
        if ($LASTEXITCODE -ne 0) { throw 'Không khởi tạo được MySQL cục bộ.' }
        [IO.Directory]::Move($stage, $runtime)
    } catch {
        throw "$($_.Exception.Message) Thư mục thiết lập để kiểm tra nằm ở $stage."
    } finally {
        $env:VITE_RESTORE_ARCHIVE_IMPORT = $previous
    }
}
