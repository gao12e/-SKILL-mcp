. (Join-Path $PSScriptRoot 'ai-canvas-env.ps1')
foreach ($folder in @($env:TEMP, $env:WEBVIEW2_USER_DATA_FOLDER, (Join-Path $PSScriptRoot 'work'))) {
    [void][IO.Directory]::CreateDirectory($folder)
}
$application = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'ai-canvas/app/AI Canvas/ai-canvas-tauri.exe'))
$running = Get-Process -Name 'ai-canvas-tauri' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $application }
if (-not $running) {
    $proxyUrl = 'http://127.0.0.1:7897'
    $proxyAvailable = $false
    $proxyClient = [System.Net.Sockets.TcpClient]::new()
    try {
        $proxyConnect = $proxyClient.BeginConnect('127.0.0.1', 7897, $null, $null)
        $proxyAvailable = $proxyConnect.AsyncWaitHandle.WaitOne(500) -and $proxyClient.Connected
    } catch {
        $proxyAvailable = $false
    } finally {
        $proxyClient.Close()
    }
    if (-not $proxyAvailable) { $proxyUrl = $null }

    $startParameters = @{
        FilePath = $application
        WorkingDirectory = Join-Path $PSScriptRoot 'work'
        WindowStyle = 'Normal'
    }

    if ($proxyUrl) {
        $previousHttpProxy = [System.Environment]::GetEnvironmentVariable('HTTP_PROXY', 'Process')
        $previousHttpsProxy = [System.Environment]::GetEnvironmentVariable('HTTPS_PROXY', 'Process')
        $previousNoProxy = [System.Environment]::GetEnvironmentVariable('NO_PROXY', 'Process')
        $noProxyEntries = @('127.0.0.1', 'localhost', '::1', 'asset.localhost', 'tauri.localhost', 'plugin-ui.localhost')
        if ($previousNoProxy) {
            $noProxyEntries += $previousNoProxy.Split(',')
        }

        try {
            $env:HTTP_PROXY = $proxyUrl
            $env:HTTPS_PROXY = $proxyUrl
            $env:NO_PROXY = ($noProxyEntries | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique) -join ','
            Start-Process @startParameters
        } finally {
            if ($null -eq $previousHttpProxy) {
                Remove-Item Env:HTTP_PROXY -ErrorAction SilentlyContinue
            } else {
                $env:HTTP_PROXY = $previousHttpProxy
            }

            if ($null -eq $previousHttpsProxy) {
                Remove-Item Env:HTTPS_PROXY -ErrorAction SilentlyContinue
            } else {
                $env:HTTPS_PROXY = $previousHttpsProxy
            }

            if ($null -eq $previousNoProxy) {
                Remove-Item Env:NO_PROXY -ErrorAction SilentlyContinue
            } else {
                $env:NO_PROXY = $previousNoProxy
            }
        }
    } else {
        Start-Process @startParameters
    }
}
$log = Join-Path $PSScriptRoot 'work\canvas-start.log'
try {
    & (Join-Path $PSScriptRoot 'work\grok-direct\start.ps1')
} catch {
    $bridgeError = $_
    Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) DIRECT_START_FAILED" -Encoding UTF8
}
try {
    & (Join-Path $PSScriptRoot 'start-video-archive.ps1')
} catch {
    Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) ARCHIVE_START_FAILED" -Encoding UTF8
}
if ($bridgeError) { throw $bridgeError }
