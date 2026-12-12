param([switch]$Once)
$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
$taskScript = Join-Path $taskRoot 'canvas-video-archive.mjs'
. (Join-Path $taskRoot 'ai-canvas-env.ps1')
$app = Join-Path $taskRoot 'ai-canvas\app\AI Canvas\ai-canvas-tauri.exe'
$canvas = Get-Process -Name 'ai-canvas-tauri' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq $app } | Sort-Object StartTime -Descending | Select-Object -First 1
if (-not $canvas) { throw 'Open AI Canvas first.' }
$taskToken = ConvertTo-SecureString -String ((Get-Content -Raw -LiteralPath (Join-Path $taskRoot 'ai-canvas/connection/token.dpapi')).Trim())
$env:AI_CANVAS_MCP_TOKEN = [System.Net.NetworkCredential]::new('', $taskToken).Password
try {
    if ($Once) {
        & 'D:\app\nodejs\node.exe' $taskScript --once
        if ($LASTEXITCODE -ne 0) { throw 'Video archive scan failed.' }
    } else {
        Start-Process -FilePath 'D:\app\nodejs\node.exe' -ArgumentList @(('"' + $taskScript + '"'), $canvas.Id) -WorkingDirectory $taskRoot -WindowStyle Hidden
    }
} finally { Remove-Item Env:AI_CANVAS_MCP_TOKEN -ErrorAction SilentlyContinue }
