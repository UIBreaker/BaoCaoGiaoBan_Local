[CmdletBinding()]
param([string] $LanIp, [string] $DnsName, [string] $DataDirectory = $env:GIAOBAN_DATA_DIR, [switch] $Renew, [switch] $RotateCa)
$ErrorActionPreference = 'Stop'
if (!$DataDirectory) { $DataDirectory = 'C:\BaoCaoGiaoBan_Data' }
$DataDirectory = [IO.Path]::GetFullPath($DataDirectory)
if (!(Test-Path -LiteralPath (Join-Path $DataDirectory 'initialized'))) { throw 'Complete Setup first.' }
$address = $null
if ($LanIp) {
    if (![Net.IPAddress]::TryParse($LanIp, [ref] $address) -or $LanIp -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') { throw 'Supply a private LAN IPv4 address.' }
    $name = $LanIp
} else {
    if ($DnsName -notmatch '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]+$') { throw 'Supply a LAN IPv4 address or internal DNS name.' }
    $name = $DnsName.ToLowerInvariant()
}
$tls = Join-Path $DataDirectory 'office-tls'
[void][IO.Directory]::CreateDirectory($tls)
$lock = [IO.File]::Open((Join-Path $DataDirectory 'tls.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
function New-HexSecret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}
function Save-Bytes([string] $target, [byte[]] $bytes) {
    $temp = $target + '.new'
    [IO.File]::WriteAllBytes($temp, $bytes)
    Move-Item -LiteralPath $temp -Destination $target -Force
}
$ca = $null; $rsa = $null; $leaf = $null; $unsigned = $null
try {
    $passFile = Join-Path $tls 'passphrase.txt'
    $caFile = Join-Path $tls 'ca.pfx'
    $publicCa = Join-Path $DataDirectory 'giao-ban-lan-ca.cer'
    $pass = if (Test-Path -LiteralPath $passFile) { [IO.File]::ReadAllText($passFile).Trim() } else { New-HexSecret }
    if (!$RotateCa -and (Test-Path -LiteralPath (Join-Path $tls 'server.pfx')) -and
        (Test-Path -LiteralPath (Join-Path $tls 'hostname.txt')) -and [IO.File]::ReadAllText((Join-Path $tls 'hostname.txt')).Trim() -eq $name) {
        $existing = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $tls 'server.pfx'), $pass)
        try {
            $eku = $existing.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' } | Select-Object -First 1
            $sanExt = $existing.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' } | Select-Object -First 1
            $akiExt = $existing.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.35' } | Select-Object -First 1
            $hasLocalSan = $sanExt -and $sanExt.Format($false) -match 'giaoban-ttytbinhlong\.local'
            if ($existing.NotAfter -gt (Get-Date).AddDays(14) -and (Test-Path -LiteralPath $caFile) -and $hasLocalSan -and $akiExt -and (!$eku -or !$eku.Critical)) { return }
        }
        finally { $existing.Dispose() }
    }
    if ((Test-Path -LiteralPath $publicCa) -and !(Test-Path -LiteralPath $caFile) -and !$RotateCa) {
        throw 'Legacy CA has no exportable signing key. Preserve the old data; use -RotateCa explicitly and redistribute the new public CA before enabling scheduled backups.'
    }
    if (!(Test-Path -LiteralPath $caFile) -or $RotateCa) {
        $rootKey = [Security.Cryptography.RSACng]::new(3072)
        try {
            $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Giao Ban LAN CA', $rootKey, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $true, 0, $true))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::CrlSign, $true))
            $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($request.PublicKey, $false))
            $ca = $request.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddYears(5))
            Save-Bytes $caFile ($ca.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $pass))
            Save-Bytes $publicCa ($ca.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
            [IO.File]::WriteAllText($passFile, $pass)
        } finally { $rootKey.Dispose() }
    } else {
        $flags = [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet -bor [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::Exportable
        $ca = [Security.Cryptography.X509Certificates.X509Certificate2]::new($caFile, $pass, $flags)
    }
    if (!$ca.HasPrivateKey -or $ca.NotAfter -le (Get-Date).AddDays(14)) { throw 'CA key is unavailable or expiring; renew the CA and distribute public trust.' }
    $rsa = [Security.Cryptography.RSACng]::new(3072)
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=$name", $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
    $usage = [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($usage, $true))
    $oids = [Security.Cryptography.OidCollection]::new(); [void]$oids.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($oids, $false))
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($request.PublicKey, $false))
    $caSki = $ca.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.14' } | Select-Object -First 1
    $skiHex = if ($caSki) { ([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($caSki, $caSki.Critical)).SubjectKeyIdentifier } else { ([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($ca.PublicKey, $false)).SubjectKeyIdentifier }
    if ($skiHex -and ($skiHex.Length % 2 -eq 0)) {
        $skiBytes = New-Object byte[] ($skiHex.Length / 2)
        for ($i = 0; $i -lt $skiBytes.Length; $i++) { $skiBytes[$i] = [Convert]::ToByte($skiHex.Substring($i * 2, 2), 16) }
        $akiDer = [byte[]](0x30, ($skiBytes.Length + 2), 0x80, $skiBytes.Length) + $skiBytes
        $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509Extension]::new('2.5.29.35', $akiDer, $false))
    }
    $san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    if ($address) { $san.AddIpAddress($address) } else { $san.AddDnsName($name) }
    $san.AddDnsName('giaoban-ttytbinhlong.local'); $san.AddDnsName('giaoban.ttytbinhlong.internal')
    $request.CertificateExtensions.Add($san.Build())
    $serial = New-Object byte[] 16
    $serialRng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $serialRng.GetBytes($serial) } finally { $serialRng.Dispose() }
    $serial[0] = ($serial[0] -band 0x7F) -bor 0x01
    $expiry = [DateTimeOffset]::Now.AddDays(365)
    if ($expiry -gt $ca.NotAfter) { $expiry = [DateTimeOffset]$ca.NotAfter }
    $unsigned = $request.Create($ca, [DateTimeOffset]::Now.AddDays(-1), $expiry, $serial)
    $leaf = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($unsigned, $rsa)
    Save-Bytes (Join-Path $tls 'server.pfx') ($leaf.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $pass))
    [IO.File]::WriteAllText((Join-Path $tls 'hostname.txt'), $name)
    # A profile is derived exclusively from this public CA; no Windows user certificate store is required.
    $base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($publicCa))
    $id = [guid]::NewGuid().ToString()
    $profile = "<?xml version=`"1.0`" encoding=`"UTF-8`"?><plist version=`"1.0`"><dict><key>PayloadType</key><string>Configuration</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>vn.giaoban.lan</string><key>PayloadUUID</key><string>$id</string><key>PayloadDisplayName</key><string>Giao Ban LAN</string><key>PayloadContent</key><array><dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>vn.giaoban.lan.root</string><key>PayloadUUID</key><string>$([guid]::NewGuid())</string><key>PayloadDisplayName</key><string>Giao Ban LAN CA</string><key>PayloadCertificateFileName</key><string>giao-ban-lan-ca.cer</string><key>PayloadContent</key><data>$base64</data></dict></array></dict></plist>"
    [IO.File]::WriteAllText((Join-Path $DataDirectory 'giao-ban-lan.mobileconfig'), $profile, [Text.UTF8Encoding]::new($false))
    Write-Output "HTTPS ready for $name; public CA: $publicCa"
} finally {
    if ($unsigned) { $unsigned.Dispose() }; if ($leaf) { $leaf.Dispose() }; if ($rsa) { $rsa.Dispose() }; if ($ca) { $ca.Dispose() }
    $lock.Dispose()
}
