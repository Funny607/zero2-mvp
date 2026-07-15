param(
  [string]$BaseUrl = "http://localhost:3000"
)

Write-Host "Running ZERO2 extended Python tests against $BaseUrl"
py -m pip install -r "$PSScriptRoot\requirements-test.txt"
py -m pytest "$PSScriptRoot\tests" --base-url $BaseUrl -q
