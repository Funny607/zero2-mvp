param(
    [string]$SubjectNumber,
    [string]$MappingVersion = "zero2-test-stage1-1.0.0.37-v3"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}

if ([string]::IsNullOrWhiteSpace($SubjectNumber)) {
    $SubjectNumber = Read-Host "Input one approved Clinical One TEST subject number"
}
if ($SubjectNumber -notmatch '^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$') {
    throw "The test subject number format is invalid."
}
if ($MappingVersion -notmatch '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$') {
    throw "The Clinical One mapping version format is invalid."
}

$endTime = [DateTimeOffset]::UtcNow.AddMinutes(-1)
$startTime = $endTime.AddMinutes(-10)
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$probeExitCode = 1

try {
    $env:C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST = "YES"
    $env:C1_PROBE_START_UTC = $startTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)
    $env:C1_PROBE_END_UTC = $endTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)
    $env:C1_PROBE_EVENTS = "Enrolled,New,Screened,DataElement_Change,Visit_Complete"
    $env:C1_PROBE_SUBJECT_NUMBER = $SubjectNumber
    $env:C1_PROBE_MAPPING_VERSION = $MappingVersion
    Remove-Item Env:C1_PROBE_SUBJECT_ID -ErrorAction SilentlyContinue

    & npm.cmd run c1:probe
    $probeExitCode = $LASTEXITCODE
}
finally {
    Remove-Item Env:C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_START_UTC -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_END_UTC -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_EVENTS -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_SUBJECT_NUMBER -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_MAPPING_VERSION -ErrorAction SilentlyContinue
    Remove-Item Env:C1_PROBE_SUBJECT_ID -ErrorAction SilentlyContinue
}

if ($probeExitCode -ne 0) {
    throw "Clinical One Stage B probe failed with exit code $probeExitCode."
}
