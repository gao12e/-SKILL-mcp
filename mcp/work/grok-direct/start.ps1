param([int]$WatchPid)
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
$appPath = Join-Path $root 'ai-canvas\app\AI Canvas\ai-canvas-tauri.exe'
$canvas = Get-Process -Name 'ai-canvas-tauri' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $appPath -and (-not $WatchPid -or $_.Id -eq $WatchPid) } |
    Sort-Object StartTime -Descending | Select-Object -First 1
if (-not $canvas) { throw 'Open AI Canvas first.' }

$entry = Join-Path $PSScriptRoot 'direct.mjs'
$nodePath = 'D:\app\nodejs\node.exe'
$port = if ($env:AI_CANVAS_GROK_PORT) { [int]$env:AI_CANVAS_GROK_PORT } else { 19736 }
if ($port -lt 1024 -or $port -gt 65535) { throw 'Invalid bridge port.' }

function Get-BridgeListener {
    $socket = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -in @('127.0.0.1', '0.0.0.0', '::') } | Select-Object -First 1
    if (-not $socket) { return }
    $worker = Get-CimInstance Win32_Process -Filter "ProcessId=$($socket.OwningProcess)"
    if (-not $worker) { return }
    if ($worker.ExecutablePath -ne $nodePath -or $worker.CommandLine -notmatch ('"' + [regex]::Escape($entry) + '" (\d+)\s*$')) {
        throw "Port $port is already in use by another application."
    }
    if ([int]$Matches[1] -eq $canvas.Id) { return $worker.ProcessId }
    # A previous canvas is closing. Its own worker releases the port.
    return -1
}

if ($WatchPid) {
    # One supervisor per manually opened canvas. Never launch the canvas here.
    $mutex = [Threading.Mutex]::new($false, "Local\CanvasGrok-$WatchPid-$port")
    try {
        try { $owner = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owner = $true }
        if (-not $owner) { return }
        while (-not $canvas.HasExited) {
            $workerId = Get-BridgeListener
            if ($workerId -eq -1) { Start-Sleep -Milliseconds 200; continue }
            if ($canvas.HasExited) { break }
            if ($workerId) {
                $worker = Get-Process -Id $workerId -ErrorAction SilentlyContinue
            } else {
                $worker = Start-Process -FilePath $nodePath -ArgumentList @('--use-system-ca', ('"' + $entry + '"'), $WatchPid) `
                    -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
            }
            if ($worker) {
                while (-not $canvas.HasExited -and -not $worker.WaitForExit(1000)) {}
                $worker.Dispose()
            }
            if (-not $canvas.HasExited) { Start-Sleep -Seconds 1 }
        }
    } finally {
        if ($owner) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
    return
}

Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" `
    -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'), '-WatchPid', $canvas.Id) `
    -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
$deadline = [DateTime]::UtcNow.AddSeconds(15)
while ([DateTime]::UtcNow -lt $deadline -and -not $canvas.HasExited) {
    $workerId = Get-BridgeListener
    if ($workerId -gt 0) {
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2
            if ($health.service -eq 'canvas-grok-direct' -and $health.canvasPid -eq $canvas.Id -and $health.pid -eq $workerId) { return }
        } catch { }
    }
    Start-Sleep -Milliseconds 200
}
throw "Grok direct service did not become ready on port $port."
