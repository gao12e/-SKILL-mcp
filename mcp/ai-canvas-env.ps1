$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Text.UTF8Encoding]::new($false)
$env:TEMP = Join-Path $PSScriptRoot 'tmp'
$env:TMP = $env:TEMP
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $PSScriptRoot 'ai-canvas/data/webview'
# Keep Windows AppData resolution unchanged. Project location is managed by the app.

function Start-McpHostIfNeeded {
    param([int]$Port, [string]$Executable, [string]$WorkingDirectory)
    $started = $false
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        $client = [Net.Sockets.TcpClient]::new()
        try {
            $pending = $client.ConnectAsync('127.0.0.1', $Port)
            if ($pending.Wait(300) -and $client.Connected) { return }
        } catch {} finally { $client.Dispose() }
        if (-not $started) {
            Start-Process -FilePath $Executable -WorkingDirectory $WorkingDirectory -WindowStyle Hidden
            $started = $true
        }
        Start-Sleep -Milliseconds 500
    }
    throw 'AI Canvas MCP did not start.'
}
