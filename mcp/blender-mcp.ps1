. (Join-Path $PSScriptRoot 'runtime-env.ps1')
# MCP only connects to a manually opened Blender; it must not launch the application.
& (Join-Path $PSScriptRoot 'blender/venv/Scripts/mcp-for-blender.exe')
exit $LASTEXITCODE
