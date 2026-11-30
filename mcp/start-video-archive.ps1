param([switch]$Once)
$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
$taskScript = Join-Path $taskRoot 'canvas-video-archive.mjs'
. (Join-Path $taskRoot 'ai-canvas-env.ps1')
$taskToken = ConvertTo-SecureString -String ((Get-Content -Raw -LiteralPath (Join-Path $taskRoot 'ai-canvas/connection/token.dpapi')).Trim())
$env:AI_CANVAS_MCP_TOKEN = [System.Net.NetworkCredential]::new('', $taskToken).Password
try {
    if ($Once) { & 'D:\app\nodejs\node.exe' $taskScript --once }
    else { Start-Process -FilePath 'D:\app\nodejs\node.exe' -ArgumentList @('"' + $taskScript + '"') -WorkingDirectory $taskRoot -WindowStyle Hidden }
} finally { Remove-Item Env:AI_CANVAS_MCP_TOKEN -ErrorAction SilentlyContinue }
