param(
  [Parameter(Mandatory = $true)]
  [string]$ManifestPath,
  [string]$ReportPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }
$ResolvedManifestPath = (Resolve-Path -LiteralPath $ManifestPath).Path

function Resolve-ProjectPath {
  param([string]$Value)
  if ([System.IO.Path]::IsPathRooted($Value)) {
    return [System.IO.Path]::GetFullPath($Value)
  }
  return [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $Value))
}

Push-Location $ProjectRoot
try {
  Write-Host "This command performs isolated restore verification only."
  Write-Host "It does not overwrite the active database or upload volume."
  Write-Host "npm run ops:restore:verify"
  if ([string]::IsNullOrWhiteSpace($ReportPath)) {
    & $NpmCommand run ops:restore:verify -- --manifest $ResolvedManifestPath
  } else {
    $ResolvedReportPath = Resolve-ProjectPath $ReportPath
    & $NpmCommand run ops:restore:verify -- --manifest $ResolvedManifestPath --report $ResolvedReportPath
  }
  if ($LASTEXITCODE -ne 0) {
    throw "Isolated restore verification failed with exit code $LASTEXITCODE"
  }
  Write-Host "Isolated restore verification passed." -ForegroundColor Green
} finally {
  Pop-Location
}
