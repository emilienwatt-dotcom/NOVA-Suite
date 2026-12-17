$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$method=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op,[type]$typ){
    $task=$method.MakeGenericMethod(@($typ)).Invoke($null,@($op))
    $task.GetAwaiter().GetResult()
}
Add-Type -AssemblyName System.Drawing
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if(!$engine){throw 'No local OCR language is installed.'}
function Read-Lines([IO.MemoryStream]$memory,[double]$scaleX,[double]$scaleY) {
    $memory.Position=0
    $stream=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
    try {
        $decoder=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap=Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        try {
            $result=Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
            foreach($line in $result.Lines){
                $words=@(foreach($word in $line.Words){
                    $b=$word.BoundingRect
                    @{text=$word.Text;x=$scaleX*$b.X/$bitmap.PixelWidth;y=$scaleY*$b.Y/$bitmap.PixelHeight;w=$scaleX*$b.Width/$bitmap.PixelWidth;h=$scaleY*$b.Height/$bitmap.PixelHeight}
                })
                @{text=$line.Text;words=$words}
            }
        } finally {$bitmap.Dispose()}
    } finally {$stream.Dispose()}
}
$imageBytes=[IO.File]::ReadAllBytes($env:NOVA_OCR_IMAGE)
$main=@(Read-Lines ([IO.MemoryStream]::new($imageBytes)) 1 1)
# The small top bar can be missed in a full-frame OCR pass at 1280x800.
# OCR the enlarged original top-left pixels and map their coordinates back.
$sourceStream=[IO.MemoryStream]::new($imageBytes)
$source=[Drawing.Bitmap]::new($sourceStream)
try {
    $width=[int]($source.Width*.31)
    $height=[int]($source.Height*.05)
    $crop=[Drawing.Bitmap]::new($width*3,$height*3)
    try {
        $graphics=[Drawing.Graphics]::FromImage($crop)
        try {
            $graphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.DrawImage($source,[Drawing.Rectangle]::new(0,0,$crop.Width,$crop.Height),
                [Drawing.Rectangle]::new(0,0,$width,$height),[Drawing.GraphicsUnit]::Pixel)
        } finally {$graphics.Dispose()}
        $enlarged=[IO.MemoryStream]::new()
        $crop.Save($enlarged,[Drawing.Imaging.ImageFormat]::Png)
        $top=@(Read-Lines $enlarged ($width/$source.Width) ($height/$source.Height))
        $hasAnchor=@($top | Where-Object {
            $_.words | Where-Object {$_.text -ieq "Activities" -and $_.x -lt .09 -and $_.y -lt .035}
        }).Count -gt 0
        if($hasAnchor) {
            $main=@($main | Where-Object {
                -not @($_.words | Where-Object {$_.x -lt .30 -and $_.y -lt .035}).Count
            }) + $top
        }
    } finally {$crop.Dispose()}
} finally {$source.Dispose();$sourceStream.Dispose()}
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
@{lines=$main} | ConvertTo-Json -Depth 8 -Compress
