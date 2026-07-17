$ErrorActionPreference = "Stop"
$BaseUrl = "http://localhost:3000"
$response = Invoke-WebRequest -UseBasicParsing -Method POST "$BaseUrl/api/auth/login" `
  -ContentType "application/json" `
  -Body '{"email":"admin@zero2.local","password":"Password123!"}'
$token = ($response.Content | ConvertFrom-Json).accessToken
Write-Host "Token length: $($token.Length)"
Invoke-WebRequest -UseBasicParsing "$BaseUrl/api/auth/me" -Headers @{ Authorization = "Bearer $token" }
Invoke-WebRequest -UseBasicParsing "$BaseUrl/api/dashboard/summary" -Headers @{ Authorization = "Bearer $token" }
