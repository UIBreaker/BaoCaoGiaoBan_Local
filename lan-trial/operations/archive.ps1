param([ValidateSet('create','extract','read-secret','validate-tls')][string] $Action, [string] $Source, [string] $Target)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'read-secret') {
    Add-Type -AssemblyName System.Security
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($Source), $null, [Security.Cryptography.DataProtectionScope]::LocalMachine)
    try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Write([Text.Encoding]::UTF8.GetString($bytes)) }
    finally { [Array]::Clear($bytes, 0, $bytes.Length) }
    exit 0
}
if ($Action -eq 'validate-tls') {
    $pass = [IO.File]::ReadAllText((Join-Path $Source 'office-tls\passphrase.txt')).Trim()
    $flags = [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
    $ca = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $Source 'office-tls\ca.pfx'), $pass, $flags)
    $server = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $Source 'office-tls\server.pfx'), $pass, $flags)
    $public = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $Source 'giao-ban-lan-ca.cer'))
    $chain = [Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
        if (!$ca.HasPrivateKey -or !$server.HasPrivateKey -or $ca.Thumbprint -ne $public.Thumbprint) { throw 'Backup is missing matching private CA/server keys.' }
        [void]$chain.ChainPolicy.ExtraStore.Add($ca)
        $chain.ChainPolicy.RevocationMode = [Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
        $chain.ChainPolicy.VerificationFlags = [Security.Cryptography.X509Certificates.X509VerificationFlags]::AllowUnknownCertificateAuthority
        if (!$chain.Build($server) -or $chain.ChainElements[$chain.ChainElements.Count - 1].Certificate.Thumbprint -ne $ca.Thumbprint) { throw 'HTTPS chain validation failed.' }
    } finally { $chain.Dispose(); $ca.Dispose(); $server.Dispose(); $public.Dispose() }
    exit 0
}
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
if ($Action -eq 'create') {
    $root = [IO.Path]::GetFullPath($Source).TrimEnd('\')
    $zip = [IO.Compression.ZipFile]::Open($Target, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in [IO.Directory]::GetFiles($root,'*',[IO.SearchOption]::AllDirectories)) {
            if ((Get-Item -LiteralPath $file -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Cannot archive links.' }
            $name = $file.Substring($root.Length + 1).Replace('\','/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file,$name,[IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $zip.Dispose() }
    exit 0
}
$root = [IO.Path]::GetFullPath($Target).TrimEnd('\')
$allowedV2 = '^(manifest\.json|database\.sql|config\.json|service\.json|giao-ban-lan-ca\.cer|giao-ban-lan\.mobileconfig|office-tls/(server\.pfx|ca\.pfx|passphrase\.txt|hostname\.txt))$'
$allowedV1 = '^(backup\.json|config\.json|mysql-data/[A-Za-z0-9_./#@+=-]+)$'
$names = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$archive = [IO.Compression.ZipFile]::OpenRead($Source)
try {
    [long] $bytes = 0
    $isLegacyV1 = ($null -ne $archive.GetEntry('backup.json')) -and ($null -eq $archive.GetEntry('manifest.json'))
    if ($isLegacyV1) {
        if ($archive.Entries.Count -gt 5000) { throw 'Too many archive entries.' }
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName -match '(^|/)\.\.(/|$)' -or $entry.FullName.Contains('\') -or $entry.FullName.StartsWith('/')) { throw 'Invalid archive path.' }
            if ($entry.FullName.EndsWith('/')) {
                if ($entry.FullName -cnotmatch '^mysql-data/([A-Za-z0-9_./#@+=-]+/)*$') { throw 'Unexpected archive directory.' }
                continue
            }
            if ($entry.FullName -cnotmatch $allowedV1 -or $entry.FullName -match '\.pid$' -or !$names.Add($entry.FullName) -or (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) {
                throw 'Invalid or duplicate archive path.'
            }
            if ($entry.FullName -in 'backup.json','config.json' -and $entry.Length -gt 1MB) { throw 'Oversized backup metadata.' }
            $bytes += $entry.Length
        }
    } else {
        if ($archive.Entries.Count -gt 32) { throw 'Too many archive entries.' }
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName.EndsWith('/')) { if ($entry.FullName -cne 'office-tls/') { throw 'Unexpected archive directory.' }; continue }
            if ($entry.FullName -cnotmatch $allowedV2 -or !$names.Add($entry.FullName) -or (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) { throw 'Invalid or duplicate archive path.' }
            if ($entry.FullName -ne 'database.sql' -and $entry.Length -gt 16MB) { throw 'Oversized backup metadata.' }
            $bytes += $entry.Length
        }
    }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
    if ($bytes -gt ($drive.AvailableFreeSpace - 128MB)) { throw 'Not enough disk space to restore.' }
    foreach ($entry in $archive.Entries) {
        if ($entry.FullName.EndsWith('/')) { continue }
        $file = [IO.Path]::GetFullPath((Join-Path $root $entry.FullName))
        if (!$file.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive path escapes staging.' }
        [void][IO.Directory]::CreateDirectory((Split-Path $file -Parent))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file, $false)
    }
} finally { $archive.Dispose() }
