. (Join-Path $PSScriptRoot 'runtime-env.ps1')
$application = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'blender/app/blender-4.5.9-windows-x64/blender.exe'))
$running = Get-Process -Name 'blender' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $application }
if (-not $running) {
    Start-Process -FilePath $application -WorkingDirectory (Join-Path $PSScriptRoot 'work/scenes') -WindowStyle Hidden
}
