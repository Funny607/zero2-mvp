param(
  [int]$WaitTimeoutSeconds = 1200,
  [string]$AdminEmail = "",
  [string]$AdminName = "ZERO2 Administrator"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

$ProjectRoot = $PSScriptRoot
$ExpectedProjectRoot = "C:\Users\a1530\Downloads\zero2-mvp"
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

function Invoke-Checked {
  param(
    [string]$Executable,
    [string[]]$Arguments,
    [string]$Step
  )
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

function Get-MajorMinorPatch {
  param([string]$Value)
  $match = [regex]::Match($Value, '(\d+)\.(\d+)\.(\d+)')
  if (-not $match.Success) {
    throw "Could not parse version: $Value"
  }
  return [version]::new(
    [int]$match.Groups[1].Value,
    [int]$match.Groups[2].Value,
    [int]$match.Groups[3].Value
  )
}

function ConvertFrom-SecureValue {
  param([Security.SecureString]$Value)
  $Pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Pointer)
  }
}

if ($PSVersionTable.PSVersion.Major -lt 7) {
  throw "PowerShell 7 or newer is required. Open PowerShell 7 (pwsh), not Windows PowerShell 5.1."
}

foreach ($command in @("node", $NpmCommand, "docker")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $command. Read WINDOWS_FRESH_DEPLOYMENT.md first."
  }
}

$NodeVersion = Get-MajorMinorPatch (& node --version)
if ($NodeVersion -lt [version]"22.22.0") {
  throw "Node.js 22.22.0 or newer is required; found $NodeVersion."
}

$NpmVersion = Get-MajorMinorPatch (& $NpmCommand --version)
if ($NpmVersion -lt [version]"10.9.0") {
  throw "npm 10.9.0 or newer is required; found $NpmVersion."
}

Invoke-Checked -Executable "docker" -Arguments @("compose", "version") -Step "Docker Compose v2 check"
Invoke-Checked -Executable "docker" -Arguments @("info") -Step "Docker Engine check"

$CustomerProfile = Join-Path $ProjectRoot "CUSTOMER_PROFILE.env"
if (-not (Test-Path -LiteralPath $CustomerProfile)) {
  throw "Customer deployment metadata is missing: $CustomerProfile"
}

if ([string]::IsNullOrWhiteSpace($AdminEmail)) {
  $AdminEmail = Read-Host "Enter the first ZERO2 administrator email"
}
$AdminEmail = $AdminEmail.Trim().ToLowerInvariant()
$AdminName = $AdminName.Trim()
if ($AdminEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
  throw "Administrator email is invalid."
}
if ([string]::IsNullOrWhiteSpace($AdminName) -or $AdminName.Length -gt 120) {
  throw "Administrator name must contain 1 to 120 characters."
}

Write-Host "Create the private password for the first ZERO2 administrator."
$PasswordOne = ConvertFrom-SecureValue (Read-Host "Administrator password" -AsSecureString)
$PasswordTwo = ConvertFrom-SecureValue (Read-Host "Confirm administrator password" -AsSecureString)
if ($PasswordOne -cne $PasswordTwo) {
  throw "Administrator passwords do not match."
}
if (
  $PasswordOne.Length -lt 12 -or $PasswordOne.Length -gt 128 -or
  $PasswordOne -cnotmatch '[a-z]' -or $PasswordOne -cnotmatch '[A-Z]' -or
  $PasswordOne -notmatch '\d' -or $PasswordOne -notmatch '[^A-Za-z0-9]'
) {
  throw "Password must be 12 to 128 characters and include uppercase, lowercase, number, and symbol characters."
}

$ResolvedProjectRoot = [System.IO.Path]::GetFullPath($ProjectRoot)
if ($ResolvedProjectRoot -ne $ExpectedProjectRoot) {
  Write-Warning "This package was prepared for $ExpectedProjectRoot; current path is $ResolvedProjectRoot."
}

Push-Location $ProjectRoot
try {
  $env:ZERO2_BOOTSTRAP_ADMIN_EMAIL = $AdminEmail
  $env:ZERO2_BOOTSTRAP_ADMIN_NAME = $AdminName
  $env:ZERO2_BOOTSTRAP_ADMIN_PASSWORD = $PasswordOne

  Write-Host "[1/3] Installing locked backend dependencies"
  Invoke-Checked -Executable $NpmCommand -Arguments @("ci") -Step "Backend dependency installation"

  Write-Host "[2/3] Installing locked web dependencies"
  Invoke-Checked -Executable $NpmCommand -Arguments @("--prefix", "web", "ci") -Step "Web dependency installation"

  Write-Host "[3/3] Generating local secrets, building, migrating, and verifying ZERO2"
  & "$ProjectRoot\scripts\deploy_product.ps1" -WaitTimeoutSeconds $WaitTimeoutSeconds
  if ($LASTEXITCODE -ne 0) {
    throw "ZERO2 deployment failed with exit code $LASTEXITCODE"
  }

  Write-Host "ZERO2 installation passed." -ForegroundColor Green
  Write-Host "Open: http://127.0.0.1:8080"
  Write-Host "Administrator: $AdminEmail"
} finally {
  Remove-Item Env:ZERO2_BOOTSTRAP_ADMIN_EMAIL -ErrorAction SilentlyContinue
  Remove-Item Env:ZERO2_BOOTSTRAP_ADMIN_NAME -ErrorAction SilentlyContinue
  Remove-Item Env:ZERO2_BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
  $PasswordOne = $null
  $PasswordTwo = $null
  Pop-Location
}
