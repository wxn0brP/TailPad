param(
	[string]$Port = $env:PORT
)

if (-not $Port) { $Port = 8080 }
$Port = [int]$Port

Set-Location $PSScriptRoot
$root = [IO.Path]::GetFullPath($PSScriptRoot)
if (-not $root.EndsWith([IO.Path]::DirectorySeparatorChar)) {
	$root += [IO.Path]::DirectorySeparatorChar
}

$url = "http://localhost:$Port/"

$mime = @{
	".html"  = "text/html; charset=utf-8"
	".js"    = "text/javascript; charset=utf-8"
	".css"   = "text/css; charset=utf-8"
	".json"  = "application/json; charset=utf-8"
	".map"   = "application/json; charset=utf-8"
	".txt"   = "text/plain; charset=utf-8"
	".svg"   = "image/svg+xml"
	".png"   = "image/png"
	".jpg"   = "image/jpeg"
	".jpeg"  = "image/jpeg"
	".gif"   = "image/gif"
	".webp"  = "image/webp"
	".mp3"   = "audio/mpeg"
	".ogg"   = "audio/ogg"
	".wav"   = "audio/wav"
	".woff"  = "font/woff"
	".woff2" = "font/woff2"
}

$listener = [Net.HttpListener]::new()
$listener.Prefixes.Add($url)
$listener.Start()

Write-Host "Game running at $url"
Write-Host "Press Ctrl+C to stop the server"
Start-Process $url

try {
	while ($listener.IsListening) {
		$context = $listener.GetContext()
		try {
			$relative = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart("/")
			if ([string]::IsNullOrEmpty($relative)) { $relative = "index.html" }
			$file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative))
			if (-not $file.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
				$context.Response.StatusCode = 403
				continue
			}
			if (-not [IO.File]::Exists($file)) {
				$context.Response.StatusCode = 404
				continue
			}
			$extension = [IO.Path]::GetExtension($file).ToLowerInvariant()
			if ($mime.ContainsKey($extension)) {
				$context.Response.ContentType = $mime[$extension]
			} else {
				$context.Response.ContentType = "application/octet-stream"
			}
			$bytes = [IO.File]::ReadAllBytes($file)
			$context.Response.ContentLength64 = $bytes.Length
			$context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
		}
		catch {
			$context.Response.StatusCode = 500
		}
		finally {
			$context.Response.Close()
		}
	}
}
finally {
	$listener.Stop()
	$listener.Close()
}
