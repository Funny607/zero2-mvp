param(
  [string]$BaseUrl = "http://localhost:3000",
  [string]$AdminEmail = "admin@zero2.local",
  [string]$AdminPassword = "Password123!",
  [string]$SampleCsv = "",
  [int]$TimeoutSeconds = 180
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
if (-not $SampleCsv) {
  $SampleCsv = Join-Path $ProjectRoot "samples\baseline-import-sample.csv"
}
if (-not (Test-Path -LiteralPath $SampleCsv -PathType Leaf)) {
  throw "Smoke-test CSV not found: $SampleCsv"
}

$ApiBase = "{0}/api/v1" -f $BaseUrl.TrimEnd("/")

function Assert-True {
  param([bool]$Condition, [string]$Message)
  if (-not $Condition) { throw $Message }
}

function Wait-SystemReady {
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds($TimeoutSeconds)
  do {
    try {
      $system = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/system"
      if ($system.status -eq "operational") { return $system }
    } catch {
      if ([DateTimeOffset]::UtcNow -ge $deadline) { throw }
    }
    Start-Sleep -Seconds 2
  } while ([DateTimeOffset]::UtcNow -lt $deadline)
  throw "ZERO2 system health did not become operational within $TimeoutSeconds seconds"
}

Write-Host "[1/9] Checking API, database, storage, and worker health"
$live = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/live"
Assert-True ($live.status -eq "ok") "Liveness contract failed"
$ready = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/ready"
Assert-True ($ready.status -eq "ready") "Readiness contract failed"
Assert-True ($ready.database -eq "reachable") "Database is not reachable"
Assert-True ($ready.storage -eq "writable") "Upload storage is not writable"
$system = Wait-SystemReady
Assert-True ($system.worker -eq "reachable") "Worker heartbeat is not reachable"
Assert-True ([int]$system.activeWorkers -ge 1) "No active worker was reported"

Write-Host "[2/9] Authenticating without printing the JWT"
$login = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/auth/login" `
  -ContentType "application/json" `
  -Body (@{ email = $AdminEmail; password = $AdminPassword } | ConvertTo-Json)
Assert-True (-not [string]::IsNullOrWhiteSpace($login.accessToken)) "Login returned no access token"
$headers = @{ Authorization = "Bearer $($login.accessToken)" }
$me = Invoke-RestMethod -Method Get -Uri "$ApiBase/auth/me" -Headers $headers
Assert-True ($me.user.email -eq $AdminEmail) "Authenticated user does not match"
Assert-True ($me.user.role -eq "ADMIN") "Smoke test requires an ADMIN account"
Assert-True ($me.user.permissions -contains "subject:read") "Effective subject permission is missing"
Assert-True ($me.user.permissions -contains "import:manage") "Effective import permission is missing"
Assert-True ($me.user.permissions -contains "audit:read") "Effective audit permission is missing"

Write-Host "[3/9] Checking dashboard and seeded configuration"
$dashboard = Invoke-RestMethod -Method Get -Uri "$ApiBase/dashboard/summary" -Headers $headers
Assert-True ($null -ne $dashboard.totalSubjects) "Dashboard summary is missing totalSubjects"
$configuration = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/configurations/subject-dashboard/export" `
  -Headers $headers
Assert-True ($configuration.profile.key -eq "subject-dashboard") "Default configuration was not seeded"
Assert-True ($configuration.filters.Count -gt 0) "Default configuration contains no filters"

Write-Host "[4/9] Submitting an asynchronous persisted-file import"
$upload = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/import/baseline" `
  -Headers $headers `
  -Form @{ file = (Get-Item -LiteralPath $SampleCsv) }
Assert-True ($upload.accepted -eq $true) "Import was not accepted"
Assert-True ($upload.mode -eq "ASYNC") "Import did not use the asynchronous contract"
Assert-True (-not [string]::IsNullOrWhiteSpace($upload.id)) "Import returned no batch ID"
Assert-True (-not [string]::IsNullOrWhiteSpace($upload.jobId)) "Import returned no job ID"

Write-Host "[5/9] Waiting for the worker to complete the queued import"
$terminal = @("SUCCESS", "PARTIAL_SUCCESS", "FAILED", "CANCELLED")
$deadline = [DateTimeOffset]::UtcNow.AddSeconds($TimeoutSeconds)
do {
  $batch = Invoke-RestMethod `
    -Method Get `
    -Uri "$ApiBase/import/batches/$($upload.id)" `
    -Headers $headers
  if ($terminal -notcontains $batch.status) { Start-Sleep -Seconds 2 }
} while (($terminal -notcontains $batch.status) -and ([DateTimeOffset]::UtcNow -lt $deadline))
Assert-True ($terminal -contains $batch.status) "Import did not finish within $TimeoutSeconds seconds"
Assert-True ($batch.status -in @("SUCCESS", "PARTIAL_SUCCESS")) "Import failed with status $($batch.status)"
Assert-True ([int]$batch.failedRows -eq 0) "Smoke-test import contains failed rows"

Write-Host "[6/9] Verifying the durable job and attempt record"
$job = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/jobs/$($upload.jobId)" `
  -Headers $headers
Assert-True ($job.status -eq $batch.status) "Job and import-batch statuses diverged"
Assert-True ([int]$job.attemptCount -ge 1) "Worker attempt was not recorded"
Assert-True ($job.attempts.Count -ge 1) "Job attempt history is empty"

Write-Host "[7/9] Verifying Stage 1 and Stage 2 read models"
$subjects = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects?page=1&pageSize=5&search=Z08-SAMPLE-001&showHidden=true" `
  -Headers $headers
Assert-True ($subjects.data.Count -ge 1) "Imported smoke-test subject was not found"
$subjectId = $subjects.data[0].id
$stage1 = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/stages/stage1" `
  -Headers $headers
Assert-True ($stage1.stage.stageKey -eq "stage1") "Stage 1 projection is unavailable"
$stage2 = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/reports" `
  -Headers $headers
Assert-True ($stage2.clinicalFieldsReadOnly -eq $true) "Stage 2 clinical fields are not marked read-only"
Assert-True ($stage2.stage.stageKey -eq "stage2") "Stage 2 projection is unavailable"

Write-Host "[8/9] Verifying audit collection redaction"
$auditEntries = @(Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/audit?take=50" `
  -Headers $headers)
foreach ($entry in $auditEntries) {
  $propertyNames = @($entry.PSObject.Properties.Name)
  Assert-True ($propertyNames -notcontains "beforeJson") "Audit list exposed beforeJson"
  Assert-True ($propertyNames -notcontains "afterJson") "Audit list exposed afterJson"
  Assert-True ($entry.sensitiveDetails.redacted -eq $true) "Audit list is missing redaction metadata"
}

Write-Host "[9/9] Rechecking full-system health after background work"
$finalSystem = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/system"
Assert-True ($finalSystem.status -eq "operational") "System health degraded after the import"

Write-Host "ZERO2 Sprint 2 UI batch 1 smoke test passed."
Write-Host ("Batch={0}; Job={1}; Status={2}; Subject={3}" -f `
  $upload.id, $upload.jobId, $batch.status, $subjectId)
