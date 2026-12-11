param([guid] $EnableFirewallFor = [guid]::Empty, [string] $NodePath, [guid] $RegisterNameFor = [guid]::Empty)

function Get-RestoreWifiInfo([string] $adapterName) {
    try {
        $lines = & netsh.exe wlan show interfaces 2>$null
        if ($LASTEXITCODE -ne 0 -or !$lines) { return $null }
        $current = $null
        $blocks = @()
        foreach ($line in $lines) {
            if ($line -match '^\s*Name\s*:\s*(.+)$') {
                if ($current) { $blocks += $current }
                $current = @{ Name = $Matches[1].Trim(); Ssid = $null; Signal = $null; Radio = $null; State = $null }
            } elseif ($current) {
                if ($line -match '^\s*SSID\s*:\s*(.+)$' -and $line -notmatch '^\s*BSSID') { $current.Ssid = $Matches[1].Trim() }
                elseif ($line -match '^\s*Signal\s*:\s*(.+)$') { $current.Signal = $Matches[1].Trim() }
                elseif ($line -match '^\s*Radio type\s*:\s*(.+)$') { $current.Radio = $Matches[1].Trim() }
                elseif ($line -match '^\s*State\s*:\s*(.+)$') { $current.State = $Matches[1].Trim() }
            }
        }
        if ($current) { $blocks += $current }
        $match = $blocks | Where-Object { $_.Name -ieq $adapterName } | Select-Object -First 1
        if (!$match -and $blocks.Count -eq 1) { $match = $blocks[0] }
        if ($match) { return [pscustomobject]$match }
    } catch {}
    return $null
}

function ConvertTo-Ipv4SubnetMask([int] $prefixLength) {
    if ($prefixLength -lt 0 -or $prefixLength -gt 32) { return $null }
    $mask = if ($prefixLength -eq 0) { [uint32]0 } else { ([uint32]::MaxValue -shl (32 - $prefixLength)) -band [uint32]::MaxValue }
    return '{0}.{1}.{2}.{3}' -f (($mask -shr 24) -band 255), (($mask -shr 16) -band 255), (($mask -shr 8) -band 255), ($mask -band 255)
}

function ConvertTo-RestoreMac([byte[]] $bytes) {
    if (!$bytes -or !$bytes.Length) { return $null }
    return (($bytes | ForEach-Object { $_.ToString('X2') }) -join '-')
}

function ConvertTo-RestoreLinkSpeed([long] $bitsPerSecond) {
    if ($bitsPerSecond -le 0) { return $null }
    if ($bitsPerSecond -ge 1000000000) { return ('{0:0.##} Gbps' -f ($bitsPerSecond / 1000000000)) }
    if ($bitsPerSecond -ge 1000000) { return ('{0:0.#} Mbps' -f ($bitsPerSecond / 1000000)) }
    return "$bitsPerSecond bps"
}

function Get-RestoreLanAddressesFromNetAdapter([switch] $IncludeVirtual) {
    $ignoredDesc = 'Loopback|Tailscale|ZeroTier|WireGuard|TAP-Windows|Wintun|OpenVPN|Npcap|VirtualBox Host-Only|VMware Virtual Ethernet Adapter for VMnet|WSL|Bluetooth|Hyper-V Virtual Ethernet Adapter #|KM-TEST'
    $raw = @()
    try {
        $raw = if ($IncludeVirtual) {
            @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object {
                $_.Status -eq 'Up' -and $_.InterfaceType -in 6, 71, 62, 117 -and $_.InterfaceDescription -notmatch $ignoredDesc
            })
        } else {
            @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object {
                $_.Status -eq 'Up' -and $_.InterfaceType -in 6, 71, 62, 117
            })
        }
    } catch { return @() }
    foreach ($adapter in $raw) {
        $kind = if ($adapter.InterfaceType -eq 71) { 'Wi-Fi' } else { 'Ethernet' }
        $profile = Get-NetConnectionProfile -InterfaceIndex $adapter.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1
        $ips = @(Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue)
        if (!$ips.Count) {
            $ips = @(Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.PrefixOrigin -ne 'WellKnown' })
        }
        foreach ($address in $ips) {
            if (!$address.SkipAsSource -and $address.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
                [pscustomobject]@{
                    Interface = $adapter.Name
                    Description = $adapter.InterfaceDescription
                    LinkSpeed = $adapter.LinkSpeed
                    Kind = $kind
                    NetworkName = $profile.Name
                    Id = [guid] $adapter.InterfaceGuid
                    Index = $adapter.ifIndex
                    Mac = $adapter.MacAddress
                    Address = $address.IPAddress
                    PrefixLength = $address.PrefixLength
                }
            }
        }
    }
}

function Get-RestoreLanAddressesFromDotNet {
    # Fallback via Win32 IP Helper API for VMs, USB LAN, Hyper-V switches, or stripped Windows 10 builds where NetAdapter CIM returns empty.
    $ignoredDesc = 'Loopback|Tailscale|ZeroTier|WireGuard|TAP-Windows|Wintun|OpenVPN|Npcap|VirtualBox Host-Only|VMware Virtual Ethernet Adapter for VMnet|WSL|Bluetooth|KM-TEST'
    foreach ($nic in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($nic.OperationalStatus -ne [Net.NetworkInformation.OperationalStatus]::Up) { continue }
        $typeName = $nic.NetworkInterfaceType.ToString()
        if ($typeName -notin 'Ethernet','GigabitEthernet','FastEthernetT','FastEthernetFx','Ethernet3Megabit','Wireless80211') { continue }
        if ($nic.Description -match $ignoredDesc) { continue }
        $kind = if ($typeName -eq 'Wireless80211') { 'Wi-Fi' } else { 'Ethernet' }
        $props = $nic.GetIPProperties()
        $ifIndex = 0
        try { $ifIndex = $props.GetIPv4Properties().Index } catch {}
        $profile = if ($ifIndex -gt 0) { Get-NetConnectionProfile -InterfaceIndex $ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1 } else { $null }
        $parsedGuid = [guid]::Empty
        if (![guid]::TryParse($nic.Id, [ref]$parsedGuid)) { continue }
        $mac = ConvertTo-RestoreMac ($nic.GetPhysicalAddress().GetAddressBytes())
        foreach ($uni in $props.UnicastAddresses) {
            if ($uni.Address.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { continue }
            $ipText = $uni.Address.IPAddressToString
            if ($ipText -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
                [pscustomobject]@{
                    Interface = $nic.Name
                    Description = $nic.Description
                    LinkSpeed = (ConvertTo-RestoreLinkSpeed $nic.Speed)
                    Kind = $kind
                    NetworkName = if ($profile) { $profile.Name } else { $null }
                    Id = $parsedGuid
                    Index = $ifIndex
                    Mac = $mac
                    Address = $ipText
                    PrefixLength = $uni.PrefixLength
                }
            }
        }
    }
}

function Get-RestoreLanAddresses {
    $physical = @(Get-RestoreLanAddressesFromNetAdapter)
    if ($physical.Count) { return $physical }

    $netCmd = Get-Command Get-NetAdapter -ErrorAction SilentlyContinue
    $isMocked = $netCmd -and !$netCmd.ModuleName
    if ($isMocked) { return @() }

    $allAdapters = @(Get-RestoreLanAddressesFromNetAdapter -IncludeVirtual)
    if ($allAdapters.Count) { return $allAdapters }

    return @(Get-RestoreLanAddressesFromDotNet)
}

function Select-RestoreLanAddress {
    $addresses = @(Get-RestoreLanAddresses)
    if (!$addresses.Count) {
        $diag = @()
        try {
            $diag = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
                Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } |
                ForEach-Object {
                    $v4 = @($_.GetIPProperties().UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.Address.IPAddressToString })
                    if ($v4.Count) { "$($_.Name) ($($_.NetworkInterfaceType)): $($v4 -join ', ')" }
                })
        } catch {}
        $hint = if ($diag.Count) { " Card đang hoạt động: $($diag -join ' | ')." } else { '' }
        throw "Chưa tìm thấy IPv4 nội bộ trên Wi-Fi hoặc Ethernet. Hãy kết nối mạng rồi chạy lại.$hint"
    }
    if ($addresses.Count -eq 1) { return $addresses[0] }

    Write-Host '  Máy đang kết nối nhiều mạng. Chọn mạng mà các khoa sẽ dùng:' -ForegroundColor Yellow
    for ($index = 0; $index -lt $addresses.Count; $index++) {
        $network = $addresses[$index]
        $wifi = if ($network.Kind -eq 'Wi-Fi') { Get-RestoreWifiInfo $network.Interface } else { $null }
        $displayName = if ($wifi -and $wifi.Ssid) { $wifi.Ssid } elseif ($network.NetworkName) { $network.NetworkName } else { '(Không có tên profile)' }
        Write-Host ('  [{0}] {1} | Tên mạng: {2} | Card: {3} | IP: {4}' -f ($index + 1), $network.Kind, $displayName, $network.Interface, $network.Address)
    }
    $number = 0
    do {
        $answer = Read-Host '  Nhập số tương ứng'
        if (!$answer) { throw 'Chưa chọn mạng LAN.' }
    } until ([int]::TryParse($answer, [ref] $number) -and $number -ge 1 -and $number -le $addresses.Count)
    return $addresses[$number - 1]
}

function Write-RestoreNetworkSummary($network, [string] $dataDir, [string] $url, [string] $deviceTrust = '', [bool] $caTrusted = $false) {
    $wifi = if ($network.Kind -eq 'Wi-Fi') { Get-RestoreWifiInfo $network.Interface } else { $null }
    $cim = $null
    try {
        $cim = Get-CimInstance -ClassName Win32_NetworkAdapterConfiguration `
            -Filter ('InterfaceIndex = {0} AND IPEnabled = TRUE' -f [int] $network.Index) -OperationTimeoutSec 3 -ErrorAction Stop |
            Select-Object -First 1
    } catch {}
    $gateway = $null
    $dnsServers = @()
    try {
        $ipCfg = Get-NetIPConfiguration -InterfaceIndex $network.Index -ErrorAction Stop
        if ($ipCfg.IPv4DefaultGateway) { $gateway = ($ipCfg.IPv4DefaultGateway | Select-Object -First 1).NextHop }
        if ($ipCfg.DNSServer) {
            $dnsServers = @($ipCfg.DNSServer | Where-Object { $_.AddressFamily -eq 2 } | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ } | Select-Object -Unique)
        }
    } catch {}
    if (!$gateway -and $cim -and $cim.DefaultIPGateway) {
        $gateway = $cim.DefaultIPGateway | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1
    }
    if (!$dnsServers.Count -and $cim -and $cim.DNSServerSearchOrder) {
        $dnsServers = @($cim.DNSServerSearchOrder | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -Unique)
    }

    $kindLabel = if ($network.Kind -eq 'Wi-Fi') { 'Wi-Fi (Không dây)' } else { 'Ethernet (Mạng dây)' }
    $netName = if ($wifi -and $wifi.Ssid) { $wifi.Ssid } elseif ($network.NetworkName) { $network.NetworkName } else { 'Không xác định' }
    if ($wifi -and $wifi.Signal) {
        $extra = @($wifi.Signal)
        if ($wifi.Radio) { $extra += $wifi.Radio }
        $netName = "$netName ($($extra -join ' · '))"
    }
    $subnetMask = if ($network.PrefixLength) { ConvertTo-Ipv4SubnetMask ([int]$network.PrefixLength) } elseif ($cim -and $cim.IPSubnet) { $cim.IPSubnet | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1 } else { $null }
    $ipDisplay = if ($network.PrefixLength -and $subnetMask) { "$($network.Address) /$($network.PrefixLength) ($subnetMask)" } elseif ($subnetMask) { "$($network.Address) ($subnetMask)" } else { $network.Address }
    $cardDisplay = if ($network.Description) { "$($network.Interface) — $($network.Description)" } else { $network.Interface }
    $mac = if ($network.Mac) { $network.Mac } elseif ($cim -and $cim.MACAddress) { $cim.MACAddress } else { 'Không đọc được' }
    $dhcpDisplay = if ($cim) {
        if ($cim.DHCPEnabled) {
            if ($cim.DHCPServer -and $cim.DHCPServer -ne '255.255.255.255') { "Bật (Máy cấp: $($cim.DHCPServer))" } else { 'Bật (Tự động)' }
        } else { 'Tắt (IP tĩnh)' }
    } else { 'Không đọc được' }
    $dnsDisplay = if ($dnsServers.Count) { $dnsServers -join ', ' } else { 'Không có' }

    $boxWidth = 68
    function Write-InfoRow([string] $k, [string] $v, [ConsoleColor] $valColor = 'White') {
        Write-Host '  │  ' -ForegroundColor DarkCyan -NoNewline
        Write-Host ($k.PadRight(18)) -ForegroundColor Gray -NoNewline
        Write-Host ': ' -ForegroundColor DarkGray -NoNewline
        $maxVal = $boxWidth - 22
        $shown = if ($v.Length -gt $maxVal) { $v.Substring(0, $maxVal - 1) + '…' } else { $v }
        Write-Host ($shown.PadRight($maxVal)) -ForegroundColor $valColor -NoNewline
        Write-Host '│' -ForegroundColor DarkCyan
    }

    Write-Host ('  ╭─ THÔNG TIN MẠNG ĐANG PHỤC VỤ ' + ('─' * ($boxWidth - 30)) + '╮') -ForegroundColor DarkCyan
    Write-InfoRow 'Loại kết nối' $kindLabel 'Cyan'
    Write-InfoRow 'Tên mạng' $netName 'White'
    Write-InfoRow 'Card mạng' $cardDisplay 'Gray'
    if ($network.LinkSpeed) { Write-InfoRow 'Tốc độ liên kết' $network.LinkSpeed 'Gray' }
    Write-InfoRow 'Địa chỉ IPv4' $ipDisplay 'Green'
    Write-InfoRow 'Địa chỉ MAC' $mac 'Gray'
    Write-InfoRow 'Gateway / Router' $(if ($gateway) { $gateway } else { 'Không có' }) 'Gray'
    Write-InfoRow 'Chế độ DHCP' $dhcpDisplay 'Gray'
    Write-InfoRow 'Máy chủ DNS' $dnsDisplay 'Gray'
    Write-Host ('  ╰' + ('─' * $boxWidth) + '╯') -ForegroundColor DarkCyan
    Write-Host ''
    Write-Host ('  ╭─ ĐỊA CHỈ TRUY CẬP & CHỨNG CHỈ CA ' + ('─' * ($boxWidth - 34)) + '╮') -ForegroundColor DarkCyan
    Write-InfoRow 'Trang chính' $url 'Green'
    Write-InfoRow 'Link IP dự phòng' "https://$($network.Address):3019/" 'White'
    Write-InfoRow 'Tải chứng chỉ CA' "http://$($network.Address):3020/" 'Yellow'

    $publicCa = Join-Path $dataDir 'giao-ban-lan-ca.cer'
    if (Test-Path -LiteralPath $publicCa -PathType Leaf) {
        $sha = Get-OperationsSha256 $publicCa
        $trustText = if ($caTrusted) { '✓ Đã tin cậy trên máy chủ này' } else { 'Chưa cài vào Windows' }
        Write-InfoRow 'Trạng thái CA' $trustText $(if ($caTrusted) { 'Green' } else { 'Yellow' })
        Write-InfoRow 'SHA-256 (1/2)' $sha.Substring(0, 32) 'DarkGray'
        Write-InfoRow 'SHA-256 (2/2)' $sha.Substring(32) 'DarkGray'
    }
    Write-Host ('  ╰' + ('─' * $boxWidth) + '╯') -ForegroundColor DarkCyan
    if ($deviceTrust) {
        Write-Host ("  Bộ chứng chỉ IT  : $deviceTrust") -ForegroundColor DarkGray
    }
}

function Test-RestoreNamedDns($network) {
    $name = 'giaoban.ttytbinhlong.internal'
    Write-Host ''
    Write-Host "  TÊN GIAO BAN  https://$name/" -ForegroundColor Cyan
    Write-Host "  Bản ghi DNS cần có  $name → $($network.Address)"
    try {
        $gateway = (Get-NetIPConfiguration -InterfaceIndex $network.Index -ErrorAction Stop).IPv4DefaultGateway.NextHop
        if ($gateway) { Write-Host "  Gateway/router  $gateway" }
    } catch { Write-Host '  Chưa đọc được gateway của card mạng.' -ForegroundColor Gray }
    try {
        $servers = @((Get-DnsClientServerAddress -InterfaceIndex $network.Index -AddressFamily IPv4 -ErrorAction Stop).ServerAddresses | Select-Object -Unique)
        if (!$servers.Count) { throw 'Card mạng chưa có DNS IPv4.' }
        $valid = $true
        foreach ($server in $servers) {
            try {
                $records = @(Resolve-DnsName -Name $name -Type A -Server $server -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction Stop)
                $addresses = @($records | Where-Object Type -eq 'A' | Select-Object -ExpandProperty IPAddress -Unique)
                if ($addresses.Count -ne 1 -or $addresses[0] -ne $network.Address) { throw 'Bản ghi A chưa khớp IP hiện tại.' }
                $v6 = @(Resolve-DnsName -Name $name -Type AAAA -Server $server -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction SilentlyContinue)
                if ($v6 | Where-Object Type -eq 'AAAA') { throw 'Tên này có IPv6 chưa được phục vụ.' }
                Write-Host "  DNS $server đã trỏ đúng IP." -ForegroundColor Green
            } catch {
                $valid = $false
                Write-Host "  DNS $server chưa xác nhận đúng tên Giao ban." -ForegroundColor Yellow
            }
        }
        if ($valid) {
            $resolved = @([Net.Dns]::GetHostAddresses($name) | ForEach-Object { $_.ToString() } | Select-Object -Unique)
            if ($resolved.Count -eq 1 -and $resolved[0] -eq $network.Address) { return $true }
            Write-Host '  Bộ phân giải trên Windows chưa trỏ đúng IP. Kiểm tra bộ nhớ đệm DNS hoặc hosts.' -ForegroundColor Yellow
        }
    } catch {
        Write-Host '  Chưa đọc được DNS của card mạng đã chọn.' -ForegroundColor Yellow
    }
    Write-Host '  Quản trị mạng cần thêm bản ghi A ở trên và cấp DNS đó cho các máy khoa qua DHCP.' -ForegroundColor Yellow
    Write-Host '  Tên trên máy chủ dùng ánh xạ cục bộ. Máy khoa cần DNS nội bộ này để mở cùng tên.' -ForegroundColor Gray
    return $false
}

function Get-RestoreHostsContent([string] $content, [string] $ip) {
    $parsed = $null
    if ($ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or
        ![Net.IPAddress]::TryParse($ip, [ref] $parsed) -or $parsed.ToString() -ne $ip) { throw 'IP nội bộ không hợp lệ.' }
    $name = 'giaoban.ttytbinhlong.internal'
    $owned = '(?m)^[ \t]*[0-9.]+[ \t]+giaoban\.ttytbinhlong\.internal[ \t]+#[ \t]*GiaoBan-Local-Name[ \t]*\r?$\n?'
    $remaining = [regex]::Replace($content, $owned, '')
    foreach ($line in ($remaining -split '\r?\n')) {
        $fields = @(($line -split '#', 2)[0].Trim() -split '\s+')
        if ($fields.Count -gt 1 -and $name -in $fields[1..($fields.Count - 1)]) {
            if ($fields[0] -ne $ip) { throw 'hosts đã có cấu hình riêng cho tên Giao ban trỏ sang IP khác. Nhờ IT kiểm tra dòng đó trước.' }
            return $remaining
        }
    }
    if ($remaining -and !$remaining.EndsWith("`n")) { $remaining += "`r`n" }
    return $remaining + "$ip`t$name`t# GiaoBan-Local-Name`r`n"
}

function Set-RestoreServerName($network) {
    $path = Join-Path ([Environment]::SystemDirectory) 'drivers\etc\hosts'
    if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Tệp hosts là liên kết. Nhờ IT kiểm tra trước khi cấu hình tên Giao ban.'
    }
    $stream = [IO.File]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::Read)
    try {
        $bytes = New-Object byte[] $stream.Length
        $null = $stream.Read($bytes, 0, $bytes.Length)
        if ($bytes.Length -ge 2 -and (($bytes[0] -eq 255 -and $bytes[1] -eq 254) -or ($bytes[0] -eq 254 -and $bytes[1] -eq 255))) {
            throw 'Tệp hosts dùng UTF-16. Nhờ IT chuyển sang UTF-8 trước khi cấu hình tên Giao ban.'
        }
        $encoding = [Text.Encoding]::GetEncoding(28591)
        $content = $encoding.GetString($bytes)
        $updated = Get-RestoreHostsContent $content $network.Address
        if ($updated -ne $content) {
            [IO.File]::WriteAllBytes($path + '.giaoban-before-' + [guid]::NewGuid().ToString('N'), $bytes)
            $next = $encoding.GetBytes($updated)
            try {
                $stream.Position = 0
                $stream.Write($next, 0, $next.Length)
                $stream.SetLength($next.Length)
                $stream.Flush()
            } catch {
                $stream.Position = 0
                $stream.Write($bytes, 0, $bytes.Length)
                $stream.SetLength($bytes.Length)
                throw
            }
        }
    } finally { $stream.Dispose() }
    Clear-DnsClientCache
}

if ($RegisterNameFor -ne [guid]::Empty) {
    $ErrorActionPreference = 'Stop'
    $selected = Get-RestoreLanAddresses | Where-Object Id -eq $RegisterNameFor | Select-Object -First 1
    if (!$selected) { throw 'Card mạng đã thay đổi. Chọn lại mạng trong [2].' }
    Set-RestoreServerName $selected
    return
}

function Write-RestoreDhcpGuide($network) {
    $config = $null
    try {
        $config = Get-CimInstance -ClassName Win32_NetworkAdapterConfiguration `
            -Filter ('InterfaceIndex = {0} AND IPEnabled = TRUE' -f [int] $network.Index) -OperationTimeoutSec 3 -ErrorAction Stop |
            Select-Object -First 1
    } catch {
        # Network details are optional for showing the guide.
    }
    $gateway = $config.DefaultIPGateway | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1
    $mac = if ($network.Mac) { $network.Mac } elseif ($config.MACAddress) { $config.MACAddress } else { 'Xem Physical Address trong ipconfig /all' }
    $management = if ($gateway) { $gateway } else { 'Xem Default Gateway trong ipconfig /all' }

    Write-Host ''
    Write-Host '  GIỮ IP CHO MÁY CHỦ · DHCP RESERVATION' -ForegroundColor Cyan
    Write-Host "  IP cần giữ       $($network.Address)"
    Write-Host "  MAC $($network.Interface)       $mac"
    Write-Host "  Địa chỉ router   $management"
    if ($config.DHCPServer -and $config.DHCPServer -ne '255.255.255.255') {
        Write-Host "  Máy cấp DHCP     $($config.DHCPServer)"
    }
    Write-Host '  1. Nếu Wi-Fi dùng MAC ngẫu nhiên, tắt tùy chọn đó cho mạng này rồi chạy [2] để lấy lại MAC.' -ForegroundColor Gray
    Write-Host '  2. Đăng nhập thiết bị cấp DHCP. Vào DHCP Server → Address Reservation (hoặc Static DHCP).' -ForegroundColor Gray
    Write-Host '  3. Thêm MAC và IP ở trên rồi lưu. Trên Windows, dùng chế độ IP tự động (DHCP).' -ForegroundColor Gray
    Write-Host '  4. Khi có thể khởi động lại máy, chạy [2] và kiểm tra địa chỉ Giao ban vẫn giữ nguyên.' -ForegroundColor Gray
}

function Update-RestoreCertificate([string] $restore, [string] $ip, [switch] $RotateCa) {
    & (Join-Path $restore 'lan-trial\operations\Setup-OfficeHttps.ps1') -LanIp $ip -DataDirectory (Get-OperationsDataDirectory $restore) -Renew -RotateCa:$RotateCa
}

function Get-RestoreFirewallName([guid] $adapter) { 'GiaoBan-Restore-LAN-3019-' + $adapter.ToString('N') }

function Test-RestoreFirewall($network, [string] $node) {
    $mdns = Get-NetFirewallRule -Name ('GiaoBan-mDNS-' + $network.Id.ToString('N')) -ErrorAction SilentlyContinue
    if (!$mdns -or $mdns.Enabled -ne 'True' -or $mdns.Direction -ne 'Inbound' -or $mdns.Action -ne 'Allow') { return $false }
    $mdnsPort = $mdns | Get-NetFirewallPortFilter
    if ($mdnsPort.Protocol -ne 'UDP' -or $mdnsPort.LocalPort -ne '5353' -or
        ($mdns | Get-NetFirewallAddressFilter).RemoteAddress -ne 'LocalSubnet4' -or
        ($mdns | Get-NetFirewallApplicationFilter).Program -ne $node -or
        ($mdns | Get-NetFirewallInterfaceFilter).InterfaceAlias -ne $network.Interface) { return $false }
    $rule = Get-NetFirewallRule -Name (Get-RestoreFirewallName $network.Id) -ErrorAction SilentlyContinue
    if (!$rule -or $rule.Enabled -ne 'True' -or $rule.Direction -ne 'Inbound' -or $rule.Action -ne 'Allow' -or $rule.Profile -ne 'Any') { return $false }
    $ports = $rule | Get-NetFirewallPortFilter
    $addresses = $rule | Get-NetFirewallAddressFilter
    return ($ports.Protocol -eq 'TCP' -and @($ports.LocalPort).Count -eq 3 -and
        '3019' -in $ports.LocalPort -and '443' -in $ports.LocalPort -and '3020' -in $ports.LocalPort -and
        $addresses.RemoteAddress -eq 'LocalSubnet4' -and ($rule | Get-NetFirewallInterfaceFilter).InterfaceAlias -eq $network.Interface -and
        ($rule | Get-NetFirewallApplicationFilter).Program -eq $node)
}

if ($EnableFirewallFor -ne [guid]::Empty) {
    $ErrorActionPreference = 'Stop'
    $network = Get-RestoreLanAddresses | Where-Object Id -eq $EnableFirewallFor | Select-Object -First 1
    if (!$network -or !(Test-Path -LiteralPath $NodePath -PathType Leaf) -or (Split-Path -Leaf $NodePath) -ne 'node.exe') {
        throw 'Không xác minh được card mạng LAN hoặc đường dẫn Node.js.'
    }
    if (!(Test-RestoreFirewall $network $NodePath)) {
        $name = Get-RestoreFirewallName $network.Id
        if (Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue) { Remove-NetFirewallRule -Name $name }
        New-NetFirewallRule -Name $name -DisplayName 'Giao ban HTTPS va tai chung chi LAN' -Direction Inbound -Action Allow `
            -Protocol TCP -LocalPort 3019,443,3020 -RemoteAddress LocalSubnet4 -InterfaceAlias $network.Interface -Program $NodePath | Out-Null
        $mdnsName = 'GiaoBan-mDNS-' + $network.Id.ToString('N')
        if (Get-NetFirewallRule -Name $mdnsName -ErrorAction SilentlyContinue) { Remove-NetFirewallRule -Name $mdnsName }
        New-NetFirewallRule -Name $mdnsName -DisplayName 'Giao ban mDNS LAN' -Direction Inbound -Action Allow `
            -Protocol UDP -LocalPort 5353 -RemoteAddress LocalSubnet4 -InterfaceAlias $network.Interface -Program $NodePath | Out-Null
    }
}
