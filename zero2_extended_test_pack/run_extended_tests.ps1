param(
  [string]$BaseUrl = "http://localhost:3000",
  [string]$PythonPath = "",
  [switch]$AllowPersistentDatabase
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RequirementsPath = Join-Path $PSScriptRoot "requirements-test.txt"
$TestsPath = Join-Path $PSScriptRoot "tests"

if (-not (Test-Path -LiteralPath $RequirementsPath -PathType Leaf)) {
  throw "Extended-test requirements file not found: $RequirementsPath"
}
if (-not (Test-Path -LiteralPath $TestsPath -PathType Container)) {
  throw "Extended-test suite directory not found: $TestsPath"
}

$IsolatedStack = $env:ZERO2_ISOLATED_TEST_STACK -eq "1"
if (-not $IsolatedStack -and -not $AllowPersistentDatabase) {
  throw @"
The extended API pack creates synthetic subjects, imports, jobs, audit entries,
and configuration records. It will not run against an unconfirmed persistent
database.

Use the isolated runner instead:
  .\zero2_extended_test_pack\run_isolated_tests.ps1

Only when the selected database is explicitly disposable may you add:
  -AllowPersistentDatabase
"@
}
if (-not $IsolatedStack) {
  Write-Warning "Persistent-database test mode explicitly enabled; synthetic records will be retained."
}

if (-not $PythonPath) {
  $VenvRoot = Join-Path $ProjectRoot ".venv-zero2-tests"
  $PythonRelativePath = if ($IsWindows) { "Scripts\python.exe" } else { "bin/python" }
  $PythonPath = Join-Path $VenvRoot $PythonRelativePath
  if (-not (Test-Path -LiteralPath $PythonPath)) {
    Write-Host "Creating test virtual environment at $VenvRoot"
    if (Get-Command py -ErrorAction SilentlyContinue) {
      & py -3 -m venv $VenvRoot
    } elseif (Get-Command python3 -ErrorAction SilentlyContinue) {
      & python3 -m venv $VenvRoot
    } else {
      throw "Python 3 was not found"
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
}

if (-not (Test-Path -LiteralPath $PythonPath)) {
  throw "Python executable not found: $PythonPath"
}

$BaseTemp = Join-Path $ProjectRoot (
  "pytest-temp-{0}-{1}" -f (Get-Date -Format "yyyyMMdd-HHmmss"), $PID
)
New-Item -ItemType Directory -Path $BaseTemp | Out-Null

Write-Host "Running ZERO2 extended Python tests against $BaseUrl"
Write-Host "Using project-local pytest temp directory $BaseTemp"
$TestExitCode = 1
try {
  & $PythonPath -m pip install -r $RequirementsPath
  if ($LASTEXITCODE -ne 0) {
    throw "Installing extended-test dependencies failed with exit code $LASTEXITCODE"
  }

  & $PythonPath -m pytest $TestsPath `
    --base-url $BaseUrl `
    --basetemp $BaseTemp `
    -q
  $TestExitCode = $LASTEXITCODE
} finally {
  Remove-Item -LiteralPath $BaseTemp -Recurse -Force -ErrorAction SilentlyContinue
}
exit $TestExitCode
