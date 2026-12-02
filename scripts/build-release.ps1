param([string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$project = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$manifest = Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json
$version = $manifest.version
if ($version -notmatch '^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$') { throw 'Invalid release version' }
$nodeVersion = ([IO.File]::ReadAllText((Join-Path $project '.node-version'))).Trim()
if ($nodeVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid Node.js version' }
$nodeMajor = ($nodeVersion -split '\.')[0]
$nodeIndex = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 60
$latestSecurity = $nodeIndex | Where-Object { $_.version -match "^v$nodeMajor\." -and $_.security } | Select-Object -First 1
if (-not $latestSecurity -or [version]$nodeVersion -lt [version]$latestSecurity.version.TrimStart('v')) { throw 'Pinned Node.js is older than its latest security release' }
$bundleName = "discord-nico-overlay-v$version-windows-x64"
$cache = Join-Path $project '.cache'
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $project 'dist' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $cache, $OutputDirectory | Out-Null

$archiveName = "node-v$nodeVersion-win-x64.zip"
$archive = Join-Path $cache $archiveName
$releaseBase = "https://nodejs.org/dist/v$nodeVersion"
$checksums = (Invoke-WebRequest -UseBasicParsing -Uri "$releaseBase/SHASUMS256.txt" -TimeoutSec 60).Content
if ($checksums -is [byte[]]) { $checksums = [Text.Encoding]::UTF8.GetString($checksums) }
$expectedLine = ($checksums -split "`n" | Where-Object { $_ -match ("^([a-fA-F0-9]{64})\s+" + [regex]::Escape($archiveName) + '\s*$') })
if (@($expectedLine).Count -ne 1) { throw 'Official Node.js checksum not found' }
$expectedHash = ($expectedLine -split '\s+')[0].ToLowerInvariant()
if (-not (Test-Path -LiteralPath $archive)) {
  Write-Host "Downloading official Node.js $nodeVersion..."
  Invoke-WebRequest -UseBasicParsing -Uri "$releaseBase/$archiveName" -OutFile $archive -TimeoutSec 60
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
  throw 'Node.js checksum mismatch. The archive was not used.'
}
$nodeCache = Join-Path $cache "node-v$nodeVersion-win-x64"
Expand-Archive -LiteralPath $archive -DestinationPath $cache -Force
if (-not (Test-Path -LiteralPath (Join-Path $nodeCache 'node.exe'))) { throw 'Node.js runtime is missing' }
$nodeSignature = Get-AuthenticodeSignature -LiteralPath (Join-Path $nodeCache 'node.exe')
if ($nodeSignature.Status -ne 'Valid' -or $nodeSignature.SignerCertificate.Subject -notmatch 'O=OpenJS Foundation') { throw 'Invalid official Node.js signature' }

$stageRoot = Join-Path $cache ('staging-' + [guid]::NewGuid().ToString('N'))
$bundle = Join-Path $stageRoot $bundleName
New-Item -ItemType Directory -Path $bundle | Out-Null
$files = @('server.mjs','launcher.mjs','package.json','package-lock.json','.node-version','Start.cmd','Stop.cmd',
  'README.md','COMMANDS.md','CHANGELOG.md','LICENSE','THIRD_PARTY_NOTICES.md','SECURITY.md')
foreach ($file in $files) { Copy-Item -LiteralPath (Join-Path $project $file) -Destination $bundle }
foreach ($folder in @('public','src')) { Copy-Item -LiteralPath (Join-Path $project $folder) -Destination $bundle -Recurse }
New-Item -ItemType Directory -Path (Join-Path $bundle 'runtime'), (Join-Path $bundle 'licenses'), (Join-Path $bundle 'node_modules') | Out-Null
Copy-Item -LiteralPath (Join-Path $nodeCache 'node.exe') -Destination (Join-Path $bundle 'runtime\node.exe')
Copy-Item -LiteralPath (Join-Path $nodeCache 'LICENSE') -Destination (Join-Path $bundle 'licenses\NODE-LICENSE.txt')
$playwright = Join-Path $project 'node_modules\playwright-core'
if (-not (Test-Path -LiteralPath (Join-Path $playwright 'package.json'))) { throw 'Run npm ci before building' }
Copy-Item -LiteralPath $playwright -Destination (Join-Path $bundle 'node_modules') -Recurse
foreach ($notice in @('LICENSE','NOTICE','ThirdPartyNotices.txt')) {
  if (-not (Test-Path -LiteralPath (Join-Path $playwright $notice))) { throw "Missing Playwright notice: $notice" }
  Copy-Item -LiteralPath (Join-Path $playwright $notice) -Destination (Join-Path $bundle "licenses\PLAYWRIGHT-$notice")
}
$lottie = Join-Path $project 'node_modules\lottie-web'
$lottieTarget = Join-Path $bundle 'node_modules\lottie-web'
New-Item -ItemType Directory -Path (Join-Path $lottieTarget 'build\player') | Out-Null
Copy-Item -LiteralPath (Join-Path $lottie 'build\player\lottie_light_canvas.min.js') -Destination (Join-Path $lottieTarget 'build\player')
Copy-Item -LiteralPath (Join-Path $lottie 'package.json') -Destination $lottieTarget
Copy-Item -LiteralPath (Join-Path $lottie 'LICENSE.md') -Destination $lottieTarget
Copy-Item -LiteralPath (Join-Path $lottie 'LICENSE.md') -Destination (Join-Path $bundle 'licenses\LOTTIE-LICENSE.md')

# CMD uses Windows newlines, and never needs npm or a PATH-installed Node.js.
foreach ($cmd in @('Start.cmd','Stop.cmd')) {
  $cmdPath = Join-Path $bundle $cmd
  $cmdText = [IO.File]::ReadAllText($cmdPath) -replace '\r?\n', "`r`n"
  [IO.File]::WriteAllText($cmdPath, $cmdText, [Text.Encoding]::ASCII)
}
$info = [ordered]@{ app = $manifest.name; version = $version; platform = 'windows-x64'; nodeVersion = $nodeVersion;
  nodeArchiveSha256 = $expectedHash; dependencies = $manifest.dependencies }
[IO.File]::WriteAllText((Join-Path $bundle 'BUILD-INFO.json'), ($info | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
$zip = Join-Path $OutputDirectory "$bundleName.zip"
Compress-Archive -LiteralPath $bundle -DestinationPath $zip -CompressionLevel Optimal -Force
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $OutputDirectory 'SHA256SUMS.txt'), "$hash  $bundleName.zip`n", [Text.Encoding]::ASCII)
Write-Host "Built $zip"
Write-Host "SHA256 $hash"
