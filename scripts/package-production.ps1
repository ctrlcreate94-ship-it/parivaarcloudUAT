param(
  [string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$releaseFolder = Join-Path $projectRoot 'release'
if (-not $OutputPath) {
  $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
  $OutputPath = Join-Path $releaseFolder "ParivaarCloud-Release-$stamp.zip"
}
$OutputPath = [IO.Path]::GetFullPath($OutputPath)
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $OutputPath) | Out-Null

Push-Location $projectRoot
try {
  $previousNodeEnv = $env:NODE_ENV
  $env:NODE_ENV = 'production'
  try {
    & npm run build
    $buildExitCode = $LASTEXITCODE
  }
  finally {
    if ($null -eq $previousNodeEnv) { Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue }
    else { $env:NODE_ENV = $previousNodeEnv }
  }
  if ($buildExitCode -ne 0) { throw "Production build failed with exit code $buildExitCode." }

  $tempRoot = [IO.Path]::GetFullPath($env:TEMP)
  $stage = Join-Path $tempRoot "ParivaarCloud-release-$([guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Force -Path "$stage\dist", "$stage\server", "$stage\public" | Out-Null
  Copy-Item -Path (Join-Path $projectRoot 'dist\*') -Destination "$stage\dist" -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'server\index.mjs') -Destination "$stage\server\index.mjs"
  Copy-Item -Path (Join-Path $projectRoot 'public\*') -Destination "$stage\public" -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $projectRoot 'package.json') -Destination "$stage\package.json"
  Copy-Item -LiteralPath (Join-Path $projectRoot 'package-lock.json') -Destination "$stage\package-lock.json"
  if (Test-Path -LiteralPath $OutputPath) { Remove-Item -LiteralPath $OutputPath -Force }
  Compress-Archive -Path "$stage\*" -DestinationPath $OutputPath -CompressionLevel Optimal
  Write-Output "Release package created: $OutputPath"
}
finally {
  Pop-Location
  if ($stage -and (Test-Path -LiteralPath $stage)) {
    $resolvedStage = [IO.Path]::GetFullPath($stage)
    if ($resolvedStage.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase)) {
      Remove-Item -LiteralPath $resolvedStage -Recurse -Force
    }
  }
}