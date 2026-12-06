[CmdletBinding(DefaultParameterSetName='Dns')]
param(
    [Parameter(Mandatory=$true, ParameterSetName='Dns')][string] $DnsName,
    [Parameter(Mandatory=$true, ParameterSetName='IPv4')][string] $LanIp
)
$ErrorActionPreference = 'Stop'
$address = $null
if ($PSCmdlet.ParameterSetName -eq 'IPv4') {
    if (![Net.IPAddress]::TryParse($LanIp, [ref] $address) -or $address.AddressFamily -ne 'InterNetwork' -or
        $address.ToString() -ne $LanIp -or $LanIp -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
        throw 'Supply a private LAN IPv4 address.'
    }
    $commonName = $LanIp
} else {
    if ($DnsName -notmatch '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$' -or
        $DnsName -match '^\d+\.\d+\.\d+\.\d+$') { throw 'Supply an internal DNS hostname.' }
    $commonName = $DnsName.ToLowerInvariant()
}
$state = Join-Path $PSScriptRoot '.lan-trial'
if (!(Test-Path (Join-Path $state 'initialized'))) { throw 'Copy and configure the operations instance first.' }
$tls = Join-Path $state 'office-tls'
New-Item -ItemType Directory -Path $tls -ErrorAction Stop | Out-Null
$id = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $tls '/inheritance:r' '/grant:r' ('*'+$id+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict the TLS directory.' }
$certParams = @{
    KeyAlgorithm = 'RSA'; KeyLength = 3072; HashAlgorithm = 'SHA256'; CertStoreLocation = 'Cert:\CurrentUser\My'
}
$rootParams = @{
    Type = 'Custom'; Subject = "CN=Giao Ban LAN CA $commonName"; KeyUsage = @('CertSign','CRLSign')
    KeyExportPolicy = 'NonExportable'; TextExtension = @('2.5.29.19={critical}{text}ca=1&pathlength=0'); NotAfter = (Get-Date).AddYears(5)
}
$root = New-SelfSignedCertificate @certParams @rootParams
$serverParams = @{
    Type = 'SSLServerAuthentication'; Subject = "CN=$commonName"; Signer = $root
    KeyExportPolicy = 'Exportable'; NotAfter = (Get-Date).AddDays(365)
}
if ($null -ne $address) {
    $serverParams.TextExtension = @("2.5.29.17={text}IPAddress=$commonName&DNS=giaoban.ttytbinhlong.internal&DNS=giaoban-ttytbinhlong.local")
} else {
    $serverParams.DnsName = $commonName
}
$server = New-SelfSignedCertificate @certParams @serverParams
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$passphrase = [BitConverter]::ToString($bytes).Replace('-', '')
$secure = ConvertTo-SecureString -String $passphrase -AsPlainText -Force
Export-PfxCertificate -Cert $server -FilePath (Join-Path $tls 'server.pfx') -Password $secure | Out-Null
$publicCa = Join-Path $PSScriptRoot 'giao-ban-lan-ca.cer'
Export-Certificate -Cert $root -FilePath $publicCa | Out-Null
[IO.File]::WriteAllText((Join-Path $tls 'hostname.txt'), $commonName)
[IO.File]::WriteAllText((Join-Path $tls 'passphrase.txt'), $passphrase)
Write-Output "HTTPS certificate prepared for $commonName. Distribute only $publicCa to approved devices."
