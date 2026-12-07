function New-GiaoBanTrayIcon([string] $logo, [switch] $Monochrome) {
    Add-Type -AssemblyName System.Drawing
    if (!('GiaoBanIconNative' -as [type])) {
        Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class GiaoBanIconNative {
    [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr icon);
}
'@
    }
    $source = [Drawing.Image]::FromFile($logo)
    $bitmap = [Drawing.Bitmap]::new(32, 32, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $clip = [Drawing.Drawing2D.GraphicsPath]::new()
    $attributes = [Drawing.Imaging.ImageAttributes]::new()
    try {
        $graphics.Clear([Drawing.Color]::Transparent)
        $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $clip.AddEllipse(0, 0, 32, 32)
        $graphics.SetClip($clip)
        if ($Monochrome) {
            $matrix = [Drawing.Imaging.ColorMatrix]::new([single[][]]@(
                [single[]]@(0.299,0.299,0.299,0,0), [single[]]@(0.587,0.587,0.587,0,0),
                [single[]]@(0.114,0.114,0.114,0,0), [single[]]@(0,0,0,1,0), [single[]]@(0,0,0,0,1)))
            $attributes.SetColorMatrix($matrix)
        }
        $graphics.DrawImage($source, [Drawing.Rectangle]::new(0,0,32,32), 0,0,$source.Width,$source.Height,
            [Drawing.GraphicsUnit]::Pixel, $attributes)
        $handle = $bitmap.GetHicon()
        $borrowed = [Drawing.Icon]::FromHandle($handle)
        try { return [Drawing.Icon]$borrowed.Clone() }
        finally { $borrowed.Dispose(); [void][GiaoBanIconNative]::DestroyIcon($handle) }
    } finally {
        $attributes.Dispose(); $clip.Dispose(); $graphics.Dispose(); $bitmap.Dispose(); $source.Dispose()
    }
}
