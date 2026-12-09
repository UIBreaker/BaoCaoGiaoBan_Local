function Get-OperationsDataDirectory([string] $runtime = '') {
    $value = if ($env:GIAOBAN_DATA_DIR) { $env:GIAOBAN_DATA_DIR } else { 'C:\BaoCaoGiaoBan_Data' }
    if (![IO.Path]::IsPathRooted($value)) { throw 'GIAOBAN_DATA_DIR must be absolute.' }
    $directory = [IO.Path]::GetFullPath($value).TrimEnd('\')
    $projectRoot = [IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent)).TrimEnd('\')
    if ($directory -eq [IO.Path]::GetPathRoot($directory).TrimEnd('\') -or
        $directory -ieq $projectRoot -or $directory.StartsWith($projectRoot + '\', [StringComparison]::OrdinalIgnoreCase) -or
        ($runtime -and ($directory -ieq $runtime -or $directory.StartsWith($runtime.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)))) {
        throw 'Data must be outside the repository/application, not a drive root.'
    }
    # Junction ancestors must never redirect data into a deploy/build directory.
    $ancestor = $directory
    while (!(Test-Path -LiteralPath $ancestor)) { $ancestor = Split-Path $ancestor -Parent }
    if ((Get-Item -LiteralPath $ancestor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Data directory cannot use a junction ancestor.' }
    return $directory
}

function New-OperationsPrivateDirectory([string] $directory) {
    [void][IO.Directory]::CreateDirectory($directory)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $info = [IO.DirectoryInfo]::new($directory)
    $legacyAcl = !!$info.PSObject.Methods['GetAccessControl']
    $acl = if ($legacyAcl) { $info.GetAccessControl() } else { [IO.FileSystemAclExtensions]::GetAccessControl($info) }
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($rule) }
    $ids = @($sid.Value, 'S-1-5-18', 'S-1-5-32-544') | Select-Object -Unique
    foreach ($id in $ids) {
        $identity = [Security.Principal.SecurityIdentifier]::new($id)
        $rule = [Security.AccessControl.FileSystemAccessRule]::new($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
    }
    if ($legacyAcl) { $info.SetAccessControl($acl) } else { [IO.FileSystemAclExtensions]::SetAccessControl($info, $acl) }

}

function Limit-OperationsLog([string] $filename, [long] $maxBytes = 10MB, [int] $files = 14) {
    [void][IO.Directory]::CreateDirectory((Split-Path $filename -Parent))
    if (!(Test-Path -LiteralPath $filename) -or (Get-Item -LiteralPath $filename).Length -lt $maxBytes) { return }
    for ($index = $files - 1; $index -ge 1; $index--) {
        $target = "$filename.$index"
        if ($index -eq $files - 1 -and (Test-Path -LiteralPath $target)) { Remove-Item -LiteralPath $target }
        $source = if ($index -eq 1) { $filename } else { "$filename.$($index - 1)" }
        if (Test-Path -LiteralPath $source) { Move-Item -LiteralPath $source -Destination $target }
    }
}

function Add-OperationsLog([string] $filename, [string] $text) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    $offset = 0
    while ($offset -lt $bytes.Length) {
        Limit-OperationsLog $filename
        $size = if (Test-Path -LiteralPath $filename) { (Get-Item -LiteralPath $filename).Length } else { 0 }
        $length = [Math]::Min($bytes.Length - $offset, 10MB - $size)
        if ($length -le 0) { throw 'Log rotation failed.' }
        $stream = [IO.File]::Open($filename, 'Append', 'Write', 'Read')
        try { $stream.Write($bytes,$offset,$length) } finally { $stream.Dispose() }
        $offset += $length
    }
}
