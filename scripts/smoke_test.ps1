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

function Test-HeaderContains {
  param(
    $Response,
    [string]$Name,
    [string]$ExpectedValue
  )

  # PowerShell 7.6 exposes HTTP response-header values as Object[] even when
  # the server sent one value. Normalize both scalar and multi-value headers
  # into comma-delimited tokens before comparing them.
  $headerValues = $Response.Headers[$Name]
  if ($null -eq $headerValues) { return $false }
  foreach ($value in $headerValues) {
    foreach ($token in ([string]$value).Split(',')) {
      if ($token.Trim().Equals($ExpectedValue, [StringComparison]::OrdinalIgnoreCase)) {
        return $true
      }
    }
  }
  return $false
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

Write-Host "[1/12] Checking API, database, storage, and worker health"
$live = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/live"
Assert-True ($live.status -eq "ok") "Liveness contract failed"
$ready = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/ready"
Assert-True ($ready.status -eq "ready") "Readiness contract failed"
Assert-True ($ready.database -eq "reachable") "Database is not reachable"
Assert-True ($ready.storage -eq "writable") "Upload storage is not writable"
$system = Wait-SystemReady
Assert-True ($system.worker -eq "reachable") "Worker heartbeat is not reachable"
Assert-True ([int]$system.activeWorkers -ge 1) "No active worker was reported"

Write-Host "[2/12] Authenticating without printing the JWT"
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
Assert-True ($me.user.permissions -contains "subject:history:read") "Subject-history permission is missing"
Assert-True ($me.user.permissions -contains "saved-filter:manage") "Saved-filter permission is missing"

Write-Host "[3/12] Checking dashboard and seeded configuration"
$dashboard = Invoke-RestMethod -Method Get -Uri "$ApiBase/dashboard/summary" -Headers $headers
Assert-True ($null -ne $dashboard.totalSubjects) "Dashboard summary is missing totalSubjects"
$configuration = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/configurations/subject-dashboard/export" `
  -Headers $headers
Assert-True ($configuration.profile.key -eq "subject-dashboard") "Default configuration was not seeded"
Assert-True ($configuration.filters.Count -gt 0) "Default configuration contains no filters"
$filterContract = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/configurations/subject-dashboard/filter-contract" `
  -Headers $headers
Assert-True ($filterContract.configuration.versionNumber -ge 1) "Filter contract has no active version"
Assert-True ($filterContract.filters.Count -gt 0) "Filter contract contains no enabled filters"

Write-Host "[4/12] Submitting an asynchronous persisted-file import"
$upload = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/import/baseline" `
  -Headers $headers `
  -Form @{ file = (Get-Item -LiteralPath $SampleCsv) }
Assert-True ($upload.accepted -eq $true) "Import was not accepted"
Assert-True ($upload.mode -eq "ASYNC") "Import did not use the asynchronous contract"
Assert-True (-not [string]::IsNullOrWhiteSpace($upload.id)) "Import returned no batch ID"
Assert-True (-not [string]::IsNullOrWhiteSpace($upload.jobId)) "Import returned no job ID"

Write-Host "[5/12] Waiting for the worker to complete the queued import"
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

Write-Host "[6/12] Verifying the durable job and attempt record"
$job = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/jobs/$($upload.jobId)" `
  -Headers $headers
Assert-True ($job.status -eq $batch.status) "Job and import-batch statuses diverged"
Assert-True ([int]$job.attemptCount -ge 1) "Worker attempt was not recorded"
Assert-True ($job.attempts.Count -ge 1) "Job attempt history is empty"

Write-Host "[7/12] Verifying Stage 1 and Stage 2 read models"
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
$stage1Definition = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/stage-definitions/stage1" `
  -Headers $headers
Assert-True ($stage1Definition.ruleVersion -eq "stage1-v1") "Stage 1 rule version is unavailable"
Assert-True ($stage1Definition.approvalStatus -eq "PROVISIONAL") "Stage 1 approval boundary is missing"
Assert-True ([int]$stage1Definition.dueDateRule.offsetCalendarDays -eq 14) "Stage 1 due-date rule changed"
$priority = @($stage1Definition.statusPriority) -join ","
Assert-True ($priority -eq "OVERDUE,MISSING,PENDING,COMPLETE,NOT_APPLICABLE") "Stage 1 status priority changed"
$stage2 = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/reports" `
  -Headers $headers
Assert-True ($stage2.clinicalFieldsReadOnly -eq $true) "Stage 2 clinical fields are not marked read-only"
Assert-True ($stage2.stage.stageKey -eq "stage2") "Stage 2 projection is unavailable"

Write-Host "[8/12] Exercising assignment, override lifecycle, and work-queue queries"
$assignmentBody = @{
  fields = @(@{ key = "nsc"; value = "SMOKE-MONITOR" })
  reason = "Automated Stage 1 smoke verification"
} | ConvertTo-Json -Depth 5
$null = Invoke-RestMethod `
  -Method Patch `
  -Uri "$ApiBase/subjects/$subjectId/manual-fields" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $assignmentBody

$overrideBody = @{
  fieldKey = "central_review_due_date"
  value = "2099-12-31"
  reason = "Automated override lifecycle verification"
} | ConvertTo-Json
$null = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/subjects/$subjectId/field-overrides" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $overrideBody
$overrideHistory = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/field-overrides?status=active&page=1&pageSize=10" `
  -Headers $headers
Assert-True ($overrideHistory.data.Count -eq 1) "Exactly one active override was not enforced"
$overrideId = $overrideHistory.data[0].id
$deactivateBody = @{ reason = "Automated override deactivation verification" } | ConvertTo-Json
$null = Invoke-RestMethod `
  -Method Patch `
  -Uri "$ApiBase/subjects/$subjectId/field-overrides/$overrideId/deactivate" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $deactivateBody
$activeAfterDeactivate = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/field-overrides?status=active&page=1&pageSize=10" `
  -Headers $headers
Assert-True ([int]$activeAfterDeactivate.pagination.total -eq 0) "Deactivated override remained active"

$assignmentHistory = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/assignment-history?page=1&pageSize=10" `
  -Headers $headers
Assert-True ([int]$assignmentHistory.pagination.total -ge 1) "Assignment history is empty"
$subjectHistory = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects/$subjectId/history?page=1&pageSize=10" `
  -Headers $headers
Assert-True ([int]$subjectHistory.pagination.total -ge 1) "Subject history is empty"
$workQueue = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/subjects?page=1&pageSize=10&search=Z08-SAMPLE-001&assignmentState=assigned&registrationDateFrom=2000-01-01&dueDateTo=2100-01-01&sort=centralReviewDueDate:asc" `
  -Headers $headers
Assert-True ($workQueue.data.Count -ge 1) "Central Review work-queue filters excluded the assigned subject"

Write-Host "[9/12] Exercising personal saved-filter lifecycle and pinned queries"
$savedFilterBody = @{
  profileKey = "subject-dashboard"
  name = "Smoke view $($upload.id)"
  description = "Automated Phase 3 filter verification"
  filters = @(
    @{ key = "subject_number"; value = "Z08-SAMPLE-001" },
    @{ key = "site"; value = @("Z08") }
  )
  sortBy = "stage1DueDate"
  sortOrder = "asc"
  isDefault = $true
} | ConvertTo-Json -Depth 6
$savedFilter = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/saved-filters" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body $savedFilterBody
Assert-True ([int]$savedFilter.revision -eq 1) "Saved filter did not start at revision 1"
Assert-True ($savedFilter.configuration.isCurrent -eq $true) "Saved filter was not pinned to the active version"

$sidebar = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/saved-filters/sidebar?profileKey=subject-dashboard" `
  -Headers $headers
$sidebarMatches = @($sidebar.savedFilters.data | Where-Object { $_.id -eq $savedFilter.id })
Assert-True ($sidebarMatches.Count -eq 1) "Saved filter is missing from the sidebar contract"

$savedQuery = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/saved-filters/$($savedFilter.id)/query/subjects" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body (@{ page = 1; pageSize = 10 } | ConvertTo-Json)
Assert-True ($savedQuery.data.Count -ge 1) "Saved filter query did not return the smoke subject"

$savedExport = Invoke-WebRequest `
  -UseBasicParsing `
  -Uri "$ApiBase/saved-filters/$($savedFilter.id)/export/subjects" `
  -Headers $headers
Assert-True (Test-HeaderContains $savedExport "Cache-Control" "no-store") "Saved export is cacheable"
Assert-True ($savedExport.Content -match "Z08-SAMPLE-001") "Saved export omitted the smoke subject"

$updatedFilter = Invoke-RestMethod `
  -Method Patch `
  -Uri "$ApiBase/saved-filters/$($savedFilter.id)" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body (@{
    expectedRevision = 1
    name = "Updated smoke view $($upload.id)"
    isDefault = $false
  } | ConvertTo-Json)
Assert-True ([int]$updatedFilter.revision -eq 2) "Saved filter revision did not advance"

$rebase = Invoke-RestMethod `
  -Method Post `
  -Uri "$ApiBase/saved-filters/$($savedFilter.id)/rebase" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body (@{ expectedRevision = 2 } | ConvertTo-Json)
Assert-True ($rebase.rebased -eq $false) "Current saved filter unexpectedly rebased"

$deletedFilter = Invoke-RestMethod `
  -Method Delete `
  -Uri "$ApiBase/saved-filters/$($savedFilter.id)?expectedRevision=2" `
  -Headers $headers
Assert-True ($deletedFilter.deleted -eq $true) "Saved filter was not deleted"

Write-Host "[10/12] Verifying audit collection redaction"
# PowerShell 7 returns a top-level JSON array from Invoke-RestMethod as one
# Object[] value. Wrapping the command itself in @() creates a nested array,
# so foreach sees the collection instead of each audit record.
$auditEntries = Invoke-RestMethod `
  -Method Get `
  -Uri "$ApiBase/audit?take=50" `
  -Headers $headers
Assert-True ($null -ne $auditEntries) "Audit list returned no entries"
foreach ($entry in $auditEntries) {
  $propertyNames = @($entry.PSObject.Properties.Name)
  Assert-True ($propertyNames -notcontains "beforeJson") "Audit list exposed beforeJson"
  Assert-True ($propertyNames -notcontains "afterJson") "Audit list exposed afterJson"
  Assert-True ([bool]($entry.sensitiveDetails.redacted -eq $true)) "Audit list is missing redaction metadata"
}

Write-Host "[11/12] Verifying sensitive-response cache headers"
$healthResponse = Invoke-WebRequest -UseBasicParsing -Uri "$ApiBase/health/live"
Assert-True (Test-HeaderContains $healthResponse "Cache-Control" "no-store") "Cache-Control no-store is missing"
Assert-True (Test-HeaderContains $healthResponse "X-Content-Type-Options" "nosniff") "nosniff is missing"

Write-Host "[12/12] Rechecking full-system health after background work"
$finalSystem = Invoke-RestMethod -Method Get -Uri "$ApiBase/health/system"
Assert-True ($finalSystem.status -eq "operational") "System health degraded after the import"

Write-Host "ZERO2 Phase 3 Filter backend smoke test passed."
Write-Host ("Batch={0}; Job={1}; Status={2}; Subject={3}" -f `
  $upload.id, $upload.jobId, $batch.status, $subjectId)
