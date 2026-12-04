[CmdletBinding()]
param(
    [switch]$NoBrowser,
    [ValidateRange(1, 65535)][int]$Port
)

$ErrorActionPreference = 'Stop'
$firstPort = 18620
$lastPort = 18635
$health = 'shanhe-xunwei-ok'
$root = @(
    (Join-Path $PSScriptRoot 'app')
    $PSScriptRoot
    (Join-Path $PSScriptRoot 'dist')
    if ([IO.Path]::GetFileName($PSScriptRoot) -ieq 'launcher') { Join-Path (Split-Path $PSScriptRoot -Parent) 'dist' }
) | Where-Object { [IO.File]::Exists((Join-Path $_ 'index.html')) } | Select-Object -First 1
if (-not $root) {
    Write-Host '找不到离线页面。请解压整个文件夹，并在文件夹内双击启动程序。' -ForegroundColor Yellow
    exit 1
}
$root = [IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
if ([IO.File]::GetAttributes($root) -band [IO.FileAttributes]::ReparsePoint) {
    Write-Host '离线页面目录是链接。请解压整个文件夹后再启动山河寻味。' -ForegroundColor Yellow
    exit 1
}

function Open-Atlas([string]$Url) {
    try { Start-Process $Url }
    catch { Write-Host "无法自动打开默认浏览器。请在浏览器地址栏输入 $Url" -ForegroundColor Yellow }
}

function Test-Atlas([int]$Candidate) {
    try {
        $response = $probe.GetAsync("http://127.0.0.1:$Candidate/__shanhe_health").GetAwaiter().GetResult()
        try { return ([int]$response.StatusCode -eq 200 -and $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() -ceq $health) }
        finally { $response.Dispose() }
    } catch { return $false }
}

function Open-Listener([int]$Candidate) {
    $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Candidate)
    try {
        $socket.ExclusiveAddressUse = $true
        $socket.Start()
        return $socket
    } catch [Net.Sockets.SocketException] {
        $socket.Stop()
        return $null
    }
}

function Save-Port([string]$File, [int]$Value) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($File))
    $pending = $File + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [IO.File]::WriteAllText($pending, [string]$Value, [Text.Encoding]::ASCII)
        [IO.File]::Move($pending, $File)
    } finally { [IO.File]::Delete($pending) }
}

$serve = {
    param([Net.Sockets.TcpClient]$Client, [string]$Root, [string]$Health)
    $ErrorActionPreference = 'Stop'
    $mime = @{
        '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
        '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'
        '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'; '.gif' = 'image/gif'
        '.ico' = 'image/x-icon'; '.woff' = 'font/woff'; '.woff2' = 'font/woff2'; '.ttf' = 'font/ttf'
        '.txt' = 'text/plain; charset=utf-8'; '.md' = 'text/markdown; charset=utf-8'
    }

    function Read-Request {
        $buffer = [byte[]]::new(16384)
        $length = 0
        $clock = [Diagnostics.Stopwatch]::StartNew()
        while ($length -lt $buffer.Length) {
            $remaining = 3000 - [int]$clock.ElapsedMilliseconds
            if ($remaining -le 0) { return }
            $stream.ReadTimeout = $remaining
            $count = $stream.Read($buffer, $length, $buffer.Length - $length)
            if ($count -eq 0) { return }
            $length += $count
            $header = [Text.Encoding]::UTF8.GetString($buffer, 0, $length)
            $end = $header.IndexOf("`r`n`r`n", [StringComparison]::Ordinal)
            if ($end -ge 0) {
                return $header.Substring(0, $header.IndexOf("`r`n", [StringComparison]::Ordinal)).Split(' ')
            }
        }
    }

    function Send-Header([string]$Status, [string]$Type, [long]$Length, [string]$Cache) {
        $policy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'"
        $header = "HTTP/1.1 $Status`r`nContent-Type: $Type`r`nContent-Length: $Length`r`nConnection: close`r`nCache-Control: $Cache`r`n"
        $header += "Content-Security-Policy: $policy`r`nX-Content-Type-Options: nosniff`r`n"
        if ($Status.StartsWith('405')) { $header += "Allow: GET, HEAD`r`n" }
        $bytes = [Text.Encoding]::ASCII.GetBytes($header + "`r`n")
        $stream.Write($bytes, 0, $bytes.Length)
    }

    function Send-Text([string]$Status, [string]$Body) {
        $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
        Send-Header $Status 'text/plain; charset=utf-8' $bytes.Length 'no-cache'
        if (-not $head) { $stream.Write($bytes, 0, $bytes.Length) }
    }

    function Test-ReparsePoint([string]$File) {
        try { return [bool]([IO.File]::GetAttributes($File) -band [IO.FileAttributes]::ReparsePoint) }
        catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] { return $false }
    }

    try {
        $Client.SendTimeout = 5000
        $stream = $Client.GetStream()
        $request = @(Read-Request)
        if ($request.Length -eq 0) { return }
        $head = $request[0] -ceq 'HEAD'
        if ($request.Length -ne 3 -or $request[2] -cnotin 'HTTP/1.1', 'HTTP/1.0') {
            Send-Text '400 Bad Request' 'Bad Request'; return
        }
        if ($request[0] -cne 'GET' -and -not $head) { Send-Text '405 Method Not Allowed' 'Method Not Allowed'; return }
        $urlPath = [Uri]::UnescapeDataString($request[1].Split('?')[0]).Replace('\', '/')
        if ($urlPath -ceq '/__shanhe_health') { Send-Text '200 OK' $Health; return }
        try {
            if (-not $urlPath.StartsWith('/') -or $urlPath.StartsWith('//')) { throw [UnauthorizedAccessException]::new() }
            $relative = $urlPath.Substring(1)
            $file = [IO.Path]::GetFullPath([IO.Path]::Combine($Root, $relative.Replace('/', '\')))
            if ($relative.Length -gt 0 -and -not $file.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase)) {
                throw [UnauthorizedAccessException]::new()
            }
            $current = $Root
            foreach ($segment in $relative.Split('/', [StringSplitOptions]::RemoveEmptyEntries)) {
                if ($segment.EndsWith('.') -or $segment.EndsWith(' ') -or $segment.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
                    $segment -match '^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(\.|$)') {
                    throw [UnauthorizedAccessException]::new()
                }
                $current = [IO.Path]::Combine($current, $segment)
                if (Test-ReparsePoint $current) { throw [UnauthorizedAccessException]::new() }
            }
            if ($relative.Length -eq 0 -or -not [IO.Path]::HasExtension($file.TrimEnd('\'))) { $file = [IO.Path]::Combine($Root, 'index.html') }
            if (Test-ReparsePoint $file) { throw [UnauthorizedAccessException]::new() }
        } catch [ArgumentException], [UnauthorizedAccessException], [NotSupportedException], [IO.PathTooLongException] {
            Send-Text '403 Forbidden' 'Forbidden'; return
        }

        if (-not [IO.File]::Exists($file)) { Send-Text '404 Not Found' 'Not Found'; return }
        $type = $mime[[IO.Path]::GetExtension($file)]
        if (-not $type) { $type = 'application/octet-stream' }
        $cache = 'no-cache'
        if (-not $type.StartsWith('text/html') -and $urlPath -match '^/(assets|media)/') { $cache = 'public, max-age=3600' }
        $data = [IO.File]::OpenRead($file)
        try {
            Send-Header '200 OK' $type $data.Length $cache
            if (-not $head) { $data.CopyTo($stream) }
        } finally { $data.Dispose() }
    } catch [IO.IOException], [Net.Sockets.SocketException], [ObjectDisposedException] { }
    finally { $Client.Dispose() }
}

$connections = [Collections.Generic.List[object]]::new()
$listener = $null
$startup = $null
$pool = $null
$probe = $null
$probeHandler = $null
$locked = $false
$reuse = $false
try {
    if ($PSBoundParameters.ContainsKey('Port')) {
        $listener = Open-Listener $Port
        if (-not $listener) { throw "本机端口 $Port 正被其他程序使用。" }
    } else {
        Add-Type -AssemblyName System.Net.Http
        $probeHandler = [Net.Http.HttpClientHandler]::new()
        $probeHandler.UseProxy = $false
        $probeHandler.AllowAutoRedirect = $false
        $probe = [Net.Http.HttpClient]::new($probeHandler, $false)
        $probe.Timeout = [TimeSpan]::FromMilliseconds(250)
        $probe.MaxResponseContentBufferSize = 4096
        $startup = [Threading.Mutex]::new($false, 'Local\ShanheXunwei.PortSelection')
        try { $locked = $startup.WaitOne([TimeSpan]::FromSeconds(10)) }
        catch [Threading.AbandonedMutexException] { $locked = $true }
        if (-not $locked) { throw '另一个山河寻味正在启动，请稍后重试。' }
        $local = $env:LOCALAPPDATA
        if (-not $local) { $local = [Environment]::GetFolderPath('LocalApplicationData') }
        $state = Join-Path $local 'ShanheXunwei\port.txt'
        if ([IO.File]::Exists($state)) {
            $saved = [IO.File]::ReadAllText($state).Trim()
            if ($saved -notmatch '^\d{5}$' -or [int]$saved -lt $firstPort -or [int]$saved -gt $lastPort) {
                throw "访问端口记录无法读取，请保留原访问地址并检查端口记录：$state"
            }
            $Port = [int]$saved
            $reuse = Test-Atlas $Port
            if (-not $reuse) {
                $listener = Open-Listener $Port
                if (-not $listener) {
                    throw "本机端口 $Port 正被其他程序使用。请关闭占用该端口的程序后重试。山河寻味已保留原访问地址，以便继续读取浏览器中的个人数据。"
                }
            }
        } else {
            foreach ($candidate in $firstPort..$lastPort) {
                if (Test-Atlas $candidate) { $Port = $candidate; $reuse = $true; break }
            }
            if (-not $reuse) {
                foreach ($candidate in $firstPort..$lastPort) {
                    $listener = Open-Listener $candidate
                    if ($listener) { $Port = $candidate; break }
                }
                if (-not $listener) { throw '本机端口 18620–18635 均被占用。请关闭占用端口的程序后重试。' }
            }
            Save-Port $state $Port
        }
    }

    $url = "http://127.0.0.1:$Port/"
    if ($reuse) {
        if (-not $NoBrowser) { Open-Atlas $url }
        exit 0
    }

    $pool = [RunspaceFactory]::CreateRunspacePool(1, 12)
    $pool.Open()
    Write-Host "山河寻味已启动：$url"
    Write-Host '关闭此窗口即可停止服务。'
    if (-not $NoBrowser) {
        $opening = [PowerShell]::Create()
        $opening.RunspacePool = $pool
        [void]$opening.AddScript(${function:Open-Atlas}).AddArgument($url)
        $connections.Add(@{ Client = $null; Worker = $opening; Result = $opening.BeginInvoke() })
    }
    if ($locked) { $startup.ReleaseMutex(); $locked = $false }

    while ($true) {
        for ($index = $connections.Count - 1; $index -ge 0; $index--) {
            $operation = $connections[$index]
            if ($operation.Result.IsCompleted) {
                try {
                    [void]$operation.Worker.EndInvoke($operation.Result)
                    foreach ($message in $operation.Worker.Streams.Information) { Write-Host $message.MessageData }
                } catch { Write-Verbose $_ }
                finally { $operation.Worker.Dispose(); $connections.RemoveAt($index) }
            }
        }
        if ($connections.Count -ge 12 -or -not $listener.Pending()) { Start-Sleep -Milliseconds 20; continue }
        $client = $listener.AcceptTcpClient()
        $worker = [PowerShell]::Create()
        $worker.RunspacePool = $pool
        [void]$worker.AddScript($serve).AddArgument($client).AddArgument($root).AddArgument($health)
        $connections.Add(@{ Client = $client; Worker = $worker; Result = $worker.BeginInvoke() })
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Yellow
    exit 1
} finally {
    if ($locked) { $startup.ReleaseMutex() }
    if ($startup) { $startup.Dispose() }
    if ($probe) { $probe.Dispose() }
    if ($probeHandler) { $probeHandler.Dispose() }
    if ($listener) { $listener.Stop() }
    foreach ($operation in $connections) {
        if ($operation.Client) { $operation.Client.Dispose() }
        $operation.Worker.Dispose()
    }
    if ($pool) { $pool.Dispose() }
}
