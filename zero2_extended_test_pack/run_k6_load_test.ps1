param(
  [string]$BaseUrl = "http://localhost:3000",
  [string]$Email = "admin@zero2.local",
  [string]$Password = "Password123!",
  [string]$Rate = "30",
  [string]$Duration = "2m"
)

$env:ZERO2_BASE_URL = $BaseUrl
$env:ZERO2_EMAIL = $Email
$env:ZERO2_PASSWORD = $Password
$env:ZERO2_RATE = $Rate
$env:ZERO2_DURATION = $Duration

Write-Host "Running k6 ZERO2 API load test against $BaseUrl"
k6 run "$PSScriptRoot\tests\performance\k6_zero2_api_load.js"
