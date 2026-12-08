param([guid] $EnableFirewallFor = [guid]::Empty, [string] $NodePath, [guid] $RegisterNameFor = [guid]::Empty)

function Get-RestoreLanAddresses {
    foreach ($adapter in Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceType -in 6, 71 }) {
        $kind = if ($adapter.InterfaceType -eq 71) { 'Wi-Fi' } else { 'Ethernet' }
        $profile = Get-NetConnectionProfile -InterfaceIndex $adapter.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1
        foreach ($address in Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue) {
            if (!$address.SkipAsSource -and $address.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
                [pscustomobject]@{
                    Interface = $adapter.Name
                    Kind = $kind
                    NetworkName = $profile.Name
                    Id = [guid] $adapter.InterfaceGuid
                    Index = $adapter.ifIndex
                    Mac = $adapter.MacAddress
                    Address = $address.IPAddress
                }
            }
        }
    }
}

function Select-RestoreLanAddress {
    $addresses = @(Get-RestoreLanAddresses)
    if (!$addresses.Count) { throw 'Chưa tìm thấy IPv4 nội bộ trên Wi-Fi hoặc Ethernet. Hãy kết nối mạng rồi chạy lại.' }
    if ($addresses.Count -eq 1) { return $addresses[0] }

    Write-Host 'Máy đang kết nối nhiều mạng. Chọn mạng mà các khoa sẽ dùng.'
    for ($index = 0; $index -lt $addresses.Count; $index++) {
        $network = $addresses[$index]
        Write-Host ('  [{0}] {1} | {2} | {3} | {4}' -f ($index + 1), $network.Kind, $network.NetworkName, $network.Interface, $network.Address)
    }
    $number = 0
    do {
        $answer = Read-Host 'Nhập số tương ứng'
        if (!$answer) { throw 'Chưa chọn mạng LAN.' }
    } until ([int]::TryParse($answer, [ref] $number) -and $number -ge 1 -and $number -le $addresses.Count)
    return $addresses[$number - 1]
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

function Update-RestoreCertificate([string] $restore, [string] $ip) {
    Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
    Import-Module (Join-Path $PSHOME 'Modules\PKI\PKI.psd1')
    $tls = Join-Path $restore '.lan-trial\office-tls'
    $hostname = Join-Path $tls 'hostname.txt'
    $pfx = Join-Path $tls 'server.pfx'
    if (!(Test-Path -LiteralPath (Join-Path $tls 'passphrase.txt') -PathType Leaf)) {
        throw 'Chưa thiết lập HTTPS cho bản khôi phục trên máy này.'
    }
    $secret = [IO.File]::ReadAllText((Join-Path $tls 'passphrase.txt')).Trim()
    $password = ConvertTo-SecureString $secret -AsPlainText -Force
    if ((Test-Path -LiteralPath $pfx) -and (Test-Path -LiteralPath $hostname) -and
        [IO.File]::ReadAllText($hostname).Trim() -eq $ip) {
        $leaf = (Get-PfxData -FilePath $pfx -Password $password).EndEntityCertificates[0]
        if ($leaf.NotAfter -gt (Get-Date).AddDays(14) -and
            $leaf.DnsNameList.Unicode -contains 'giaoban.ttytbinhlong.internal' -and
            $leaf.DnsNameList.Unicode -contains 'giaoban-ttytbinhlong.local') { return }
    }

    $ca = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $restore 'giao-ban-lan-ca.cer'))
    $signer = Get-Item -LiteralPath "Cert:\CurrentUser\My\$($ca.Thumbprint)" -ErrorAction SilentlyContinue
    if (!$signer -or !$signer.HasPrivateKey -or $signer.NotAfter -le (Get-Date).AddDays(14)) {
        throw 'Không tìm thấy khóa ký CA còn hiệu lực trong tài khoản Windows này. Hãy dùng tài khoản đã thiết lập HTTPS hoặc cấp lại CA cho máy chủ này.'
    }

    Write-Host "Đang cấp chứng chỉ HTTPS cho $ip bằng CA hiện tại."
    $expiry = (Get-Date).AddDays(365)
    if ($signer.NotAfter -lt $expiry) { $expiry = $signer.NotAfter }
    $leaf = New-SelfSignedCertificate -Type SSLServerAuthentication -Subject "CN=$ip" -Signer $signer `
        -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -CertStoreLocation 'Cert:\CurrentUser\My' `
        -KeyExportPolicy Exportable -NotAfter $expiry -TextExtension @("2.5.29.17={text}IPAddress=$ip&DNS=giaoban.ttytbinhlong.internal&DNS=giaoban-ttytbinhlong.local")
    $tempPfx = Join-Path $tls ('server-' + [guid]::NewGuid().ToString('N') + '.pfx')
    try {
        Export-PfxCertificate -Cert $leaf -FilePath $tempPfx -Password $password | Out-Null
        Move-Item -LiteralPath $tempPfx -Destination $pfx -Force
        [IO.File]::WriteAllText($hostname, $ip)
    } finally {
        if (Test-Path -LiteralPath $tempPfx) { Remove-Item -LiteralPath $tempPfx }
    }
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
