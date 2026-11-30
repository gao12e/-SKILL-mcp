. (Join-Path $PSScriptRoot 'ai-canvas-env.ps1')
$application = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'ai-canvas/app/ai-canvas-tauri.exe'))
$running = Get-Process -Name 'ai-canvas-tauri' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $application }
if (-not $running) {
    Start-Process -FilePath $application -WorkingDirectory (Join-Path $PSScriptRoot 'work') -WindowStyle Normal
}
& (Join-Path $PSScriptRoot 'start-video-archive.ps1')
