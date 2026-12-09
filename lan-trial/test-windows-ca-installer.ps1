$ErrorActionPreference = 'Stop'
$template = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'windows-ca-installer.cmd'), [Text.Encoding]::UTF8)
$marker = '# GIAOBAN_CA_POWERSHELL'
$payload = $template.Substring($template.LastIndexOf($marker) + $marker.Length)
$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseInput($payload, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
foreach ($function in $ast.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    . ([scriptblock]::Create($function.Extent.Text))
}

function Get-TestHash([byte[]] $bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '') }
    finally { $sha.Dispose() }
}

function Assert-Rejected([scriptblock] $action) {
    $rejected = $false
    try { & $action } catch { $rejected = $true }
    if (!$rejected) { throw 'An invalid certificate was accepted.' }
}

# All certificates are synthetic and all store writes go to an in-memory double.
$rsa = [Security.Cryptography.RSA]::Create(2048)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Giao Ban LAN CA unit test', $rsa,
        [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $false, 0, $true))
    $valid = $request.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-3), [DateTimeOffset]::Now.AddDays(1))
    $expired = $request.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-3), [DateTimeOffset]::Now.AddDays(-1))
    $leafRequest = [Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=unit-test.local', $rsa,
        [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $leafRequest.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
    $leaf = $leafRequest.CreateSelfSigned([DateTimeOffset]::Now.AddDays(-1), [DateTimeOffset]::Now.AddDays(1))
    try {
        $bytes = $valid.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert)
        $public = Read-GiaoBanPublicCa $bytes (Get-TestHash $bytes)
        try {
            if ($public.HasPrivateKey) { throw 'Private key leaked into installer.' }
            $store = [pscustomobject]@{ Certificates = [Security.Cryptography.X509Certificates.X509Certificate2Collection]::new(); Adds = 0; Closes = 0 }
            $store | Add-Member ScriptMethod Open { param($flags) }
            $store | Add-Member ScriptMethod Close { $this.Closes++ }
            $store | Add-Member ScriptMethod Add { param($cert) $this.Adds++; [void]$this.Certificates.Add($cert) }
            Install-GiaoBanPublicCa $public $store
            Install-GiaoBanPublicCa $public $store
            if ($store.Adds -ne 1 -or $store.Closes -ne 2) { throw 'Install must be repeatable without duplicate certificates.' }
            $store | Add-Member ScriptMethod Add { param($cert) throw 'Denied by Windows policy' } -Force
            $store.Certificates.Clear()
            Assert-Rejected { Install-GiaoBanPublicCa $public $store }
            if ($store.Closes -ne 3) { throw 'Store was not closed after an installation failure.' }
        } finally { $public.Dispose() }
        Assert-Rejected { Read-GiaoBanPublicCa $bytes ('0' * 64) }
        Assert-Rejected { Read-GiaoBanPublicCa $bytes '__GIAOBAN_CA_SHA256__' }
        $expiredBytes = $expired.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert)
        Assert-Rejected { Read-GiaoBanPublicCa $expiredBytes (Get-TestHash $expiredBytes) }
        $leafBytes = $leaf.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert)
        Assert-Rejected { Read-GiaoBanPublicCa $leafBytes (Get-TestHash $leafBytes) }
        $invalid = [byte[]]@(1,2,3)
        Assert-Rejected { Read-GiaoBanPublicCa $invalid (Get-TestHash $invalid) }
    } finally { $valid.Dispose(); $expired.Dispose(); $leaf.Dispose() }
} finally { $rsa.Dispose() }

# Verify surgical removal of giaoban-ttytbinhlong.local ssl_cert_decisions without altering other Chrome settings.
$samplePref = '{"browser":{"check_default_browser":false},"profile":{"content_settings":{"exceptions":{"ssl_cert_decisions":{"https://other.example:443,*":{"setting":{"cert_exceptions_map":{"abc":1}}},"https://giaoban-ttytbinhlong.local:443,*":{"last_modified":"1337","setting":{"cert_exceptions_map":{"xyz":1}}}}}}}}'
$cleanedPref = Remove-GiaoBanSslDecision $samplePref
$parsed = $cleanedPref | ConvertFrom-Json
if ($parsed.profile.content_settings.exceptions.ssl_cert_decisions.'https://giaoban-ttytbinhlong.local:443,*') {
    throw 'Failed to remove giaoban-ttytbinhlong.local ssl_cert_decisions entry.'
}
if (!$parsed.profile.content_settings.exceptions.ssl_cert_decisions.'https://other.example:443,*') {
    throw 'Unrelated ssl_cert_decisions entry was removed.'
}
if ($parsed.browser.check_default_browser -ne $false) {
    throw 'Unrelated Chrome preference was modified.'
}
$onlyGiaoBan = '{"profile":{"content_settings":{"exceptions":{"ssl_cert_decisions":{"https://giaoban-ttytbinhlong.local:443,*":{"setting":{}}}}}}}'
$cleanedOnly = Remove-GiaoBanSslDecision $onlyGiaoBan
if (@(($cleanedOnly | ConvertFrom-Json).profile.content_settings.exceptions.ssl_cert_decisions.PSObject.Properties).Count -ne 0) {
    throw 'Single giaoban ssl_cert_decisions entry was not cleared.'
}
Write-Output 'PASS: first install, repeat install, policy rejection, hash mismatch, expired CA, non-CA, invalid bytes, and Chrome ssl_cert_decisions cleanup. No Windows trust store or database was changed.'
