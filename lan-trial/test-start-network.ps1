$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'restore-network.ps1')
. (Join-Path $PSScriptRoot 'terminal-ui.ps1')
# Synthetic adapters only: never opens a database or modifies network settings.
function Get-NetAdapter {
    param([switch] $Physical)
    @(
        [pscustomobject]@{ Name='Renamed Ethernet'; Status='Up'; InterfaceType=71; ifIndex=1; InterfaceGuid='11111111-1111-1111-1111-111111111111'; MacAddress='00-11-22-33-44-55' },
        [pscustomobject]@{ Name='Renamed Wi-Fi'; Status='Up'; InterfaceType=6; ifIndex=2; InterfaceGuid='22222222-2222-2222-2222-222222222222'; MacAddress='00-11-22-33-44-66' },
        [pscustomobject]@{ Name='Disconnected'; Status='Down'; InterfaceType=71; ifIndex=3 }
    )
}
function Get-NetConnectionProfile {
    param($InterfaceIndex, $ErrorAction)
    if ($InterfaceIndex -eq 1) { [pscustomobject]@{ Name='Wi-Fi noi bo' } }
    # A working Ethernet adapter may have no readable connection profile.
}
function Get-NetIPAddress {
    param($InterfaceIndex, $AddressFamily, $AddressState, $ErrorAction)
    if ($InterfaceIndex -eq 1) {
        [pscustomobject]@{ SkipAsSource=$false; IPAddress='192.168.1.20' }
        [pscustomobject]@{ SkipAsSource=$true; IPAddress='192.168.1.21' }
        [pscustomobject]@{ SkipAsSource=$false; IPAddress='169.254.1.2' }
        [pscustomobject]@{ SkipAsSource=$false; IPAddress='203.0.113.2' }
    } else { [pscustomobject]@{ SkipAsSource=$false; IPAddress='10.0.0.20' } }
}
$networks = @(Get-RestoreLanAddresses)
if ($networks.Count -ne 2) { throw 'Only preferred private LAN addresses may be selected.' }
if ($networks[0].Kind -ne 'Wi-Fi' -or $networks[0].NetworkName -ne 'Wi-Fi noi bo' -or $networks[0].Interface -ne 'Renamed Ethernet') { throw 'Wi-Fi must be detected by adapter type, not its name.' }
if ($networks[1].Kind -ne 'Ethernet' -or $networks[1].NetworkName) { throw 'Ethernet must work without a network profile.' }
function Read-Host { param($Prompt); return '2' }
$selected = Select-RestoreLanAddress 6>$null
if ($selected.Address -ne '10.0.0.20' -or $selected.Kind -ne 'Ethernet') { throw 'Multiple networks must preserve the user selection.' }
$compact = (Write-GiaoBanStep 2 4 'Preparing network' -Compact 6>&1 | Out-String)
$normal = (Write-GiaoBanStep 2 4 'Preparing network' 6>&1 | Out-String)
if ($compact -notmatch '02/04' -or $compact.Contains('%') -or !$normal.Contains('25%')) { throw 'Only compact startup may omit duplicate progress bars.' }
if ($script:giaoBanCurrentStep -ne 'Bước 2/4 - Preparing network') { throw 'Compact output must retain the error step context.' }
function Get-NetAdapter { param([switch] $Physical) }
$rejected = $false
try { Select-RestoreLanAddress | Out-Null } catch { $rejected = $true }
if (!$rejected) { throw 'No LAN adapter must stop startup.' }
Write-Host 'PASS: network kind, profile, private IP filtering, adapter selection, compact progress, and no-network guard.'
