$ErrorActionPreference = 'Stop'
$repoRoot = $PSScriptRoot
$skillSourceRoot = Join-Path $env:USERPROFILE '.codex\skills'
$mcpSourceRoot = 'D:\bus\manju\zhu_zi\MCP'
$skillFolders = @('ai-canvas-request-recovery','grok-video','canvas-storyboard-prep','novel-drama-script')
$mcpFiles = @(
    'ai-canvas-mcp.ps1','ai-canvas-env.ps1','start-ai-canvas.ps1',
    'blender-mcp.ps1','start-blender.ps1','verify-mcp.py',
    'canvas-video-archive.mjs','canvas-video-archive.test.mjs','start-video-archive.ps1',
    'work/grok-direct/direct.mjs','work/grok-direct/direct.test.mjs',
    'work/grok-direct/launcher.test.mjs','work/grok-direct/start.ps1',
    [regex]::Unescape('\u542f\u52a8AI\u753b\u5e03.cmd')
)

foreach ($folder in $skillFolders) {
    $source = Join-Path $skillSourceRoot $folder
    if (-not (Test-Path -LiteralPath $source)) { throw "Skill source is missing: $folder" }
    $destination = Join-Path (Join-Path $repoRoot 'skills') $folder
    if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Recurse -Force }
    Copy-Item -LiteralPath $source -Destination $destination -Recurse -Force
}
Get-ChildItem -LiteralPath $repoRoot -File -Recurse | Where-Object { $_.FullName -notmatch '[\\/]\.git[\\/]' } | ForEach-Object {
    $content = [IO.File]::ReadAllText($_.FullName)
    $lineFeed = [string][char]10
    $content = $content.Replace(([string][char]13 + [string][char]10), $lineFeed).Replace([string][char]13, $lineFeed).TrimEnd() + $lineFeed
    [IO.File]::WriteAllText($_.FullName, $content, [Text.UTF8Encoding]::new($false))
}
foreach ($file in $mcpFiles) {
    $source = Join-Path $mcpSourceRoot $file
    $destination = Join-Path (Join-Path $repoRoot 'mcp') $file
    if (Test-Path -LiteralPath $source) {
        [void][IO.Directory]::CreateDirectory((Split-Path $destination))
        Copy-Item -LiteralPath $source -Destination $destination -Force
    } elseif (Test-Path -LiteralPath $destination) {
        Remove-Item -LiteralPath $destination -Force
    }
}

git -C $repoRoot add --all
if ($LASTEXITCODE -ne 0) { throw 'git add failed' }
git -C $repoRoot diff --cached --quiet
$diffState = $LASTEXITCODE
if ($diffState -eq 0) {
    git -C $repoRoot push --set-upstream origin main
    if ($LASTEXITCODE -ne 0) { throw 'GitHub push failed. Local commits remain available for retry.' }
    Write-Output 'No new skill or MCP source changes. Existing commits are pushed or already up to date.'
    exit 0
}
if ($diffState -ne 1) { throw 'Could not inspect staged changes' }

$staged = @(git -C $repoRoot -c core.quotePath=false diff --cached --name-only)
if ($LASTEXITCODE -ne 0) { throw 'Could not list staged paths' }
$allowed = $staged | Where-Object {
    $_ -eq '.gitignore' -or $_ -eq '.gitattributes' -or $_ -eq 'README.md' -or $_ -eq 'sync-and-push.ps1' -or $_ -match '^skills/' -or
        ($_.StartsWith('mcp/') -and $mcpFiles -contains $_.Substring(4))
}
if ($allowed.Count -ne $staged.Count) { throw 'Unexpected path outside the approved skills/MCP sync scope' }

$credentialPattern = '(?i)(api[_-]?key|access[_-]?token|secret|password|authorization)\s*[:=]\s*["'']?[A-Za-z0-9_\-]{24,}'
foreach ($relativePath in $staged) {
    $sensitiveExtension = @('.env','.key','.pem','.p12','.pfx') | Where-Object { $relativePath.EndsWith($_, [StringComparison]::OrdinalIgnoreCase) }
    if ($sensitiveExtension) { throw "Sensitive file type is staged: $relativePath" }
    if ((git -C $repoRoot diff --cached --name-status -- $relativePath) -match '^D\s') { continue }
    $fullPath = Join-Path $repoRoot $relativePath
    if ((Get-Item -LiteralPath $fullPath).Length -gt 2000000) { throw "File exceeds the 2 MB review limit: $relativePath" }
    if (Select-String -LiteralPath $fullPath -Pattern $credentialPattern -Quiet -ErrorAction SilentlyContinue) {
        throw "Possible credential assignment found in staged file: $relativePath"
    }
}
git -C $repoRoot diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'Staged whitespace validation failed' }

$stagedStat = git -C $repoRoot diff --cached --stat
Write-Output $stagedStat
git -C $repoRoot commit -m 'Sync AI drama skills and MCP sources'
if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
git -C $repoRoot push --set-upstream origin main
if ($LASTEXITCODE -ne 0) { throw 'git push failed. The local commit is preserved for a later push.' }
