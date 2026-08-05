param(
  [string]$BaseUrl = "http://localhost:3000",
  [string]$PythonPath = ""
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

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
& $PythonPath -m pip install -r "$PSScriptRoot\requirements-test.txt"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& $PythonPath -m pytest "$PSScriptRoot\tests" `
  --base-url $BaseUrl `
  --basetemp $BaseTemp `
  -q
exit $LASTEXITCODE
