. (Join-Path $PSScriptRoot 'ai-canvas-env.ps1')
$secretPath = Join-Path $PSScriptRoot 'ai-canvas/connection/token.dpapi'
$encryptedToken = (Get-Content -Raw -LiteralPath $secretPath).Trim()
$secureToken = ConvertTo-SecureString -String $encryptedToken
$credential = [System.Net.NetworkCredential]::new('', $secureToken)
$env:AI_CANVAS_MCP_TOKEN = $credential.Password
# MCP only connects to a manually opened AI Canvas; it must not launch the application.
& 'D:\app\nodejs\node.exe' (Join-Path $PSScriptRoot 'ai-canvas/app/AI Canvas/ai-canvas-mcp.mjs') --port 27149
exit $LASTEXITCODE
