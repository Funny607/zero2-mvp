param(
    [string]$SubjectNumber,
    [string]$MappingVersion = "zero2-test-stage1-1.0.0.37-v6",
    [string]$CredentialPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Run npm run dev:setup first; the example file is not a runnable configuration."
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
$mappingPath = Join-Path $projectRoot "config\clinical-one\$MappingVersion.json"
if (-not (Test-Path -LiteralPath $mappingPath -PathType Leaf)) {
    throw "The selected Clinical One mapping file does not exist."
}

$resolvedCredentialPath = ""
if (-not [string]::IsNullOrWhiteSpace($CredentialPath)) {
    $candidate = if ([System.IO.Path]::IsPathRooted($CredentialPath)) {
        $CredentialPath
    }
    else {
        Join-Path $projectRoot $CredentialPath
    }
    if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        throw "The requested external Clinical One credential file was not found."
    }
    $resolvedCredentialPath = (Resolve-Path -LiteralPath $candidate).Path
    $projectPrefix = $projectRoot + [System.IO.Path]::DirectorySeparatorChar
    if (
        $resolvedCredentialPath.Equals($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
        $resolvedCredentialPath.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)
    ) {
        throw "The Clinical One credential file must remain outside the repository."
    }
}

$endTime = [DateTimeOffset]::UtcNow.AddMinutes(-1)
$startTime = $endTime.AddMinutes(-10)
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$probeExitCode = 1
$variableNames = @(
    "C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST",
    "C1_PROBE_START_UTC",
    "C1_PROBE_END_UTC",
    "C1_PROBE_EVENTS",
    "C1_PROBE_SUBJECT_NUMBER",
    "C1_PROBE_MAPPING_VERSION",
    "C1_PROBE_SUBJECT_ID",
    "C1_CREDENTIAL_FILE"
)
$previousValues = @{}
foreach ($name in $variableNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousValues[$name] = if ($null -eq $existing) { $null } else { $existing.Value }
}

try {
    $env:C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST = "YES"
    $env:C1_PROBE_START_UTC = $startTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)
    $env:C1_PROBE_END_UTC = $endTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)
    $env:C1_PROBE_EVENTS = "Enrolled,New,Screened,DataElement_Change,Visit_Complete"
    $env:C1_PROBE_SUBJECT_NUMBER = $SubjectNumber
    $env:C1_PROBE_MAPPING_VERSION = $MappingVersion
    Remove-Item Env:C1_PROBE_SUBJECT_ID -ErrorAction SilentlyContinue
    if (-not [string]::IsNullOrWhiteSpace($resolvedCredentialPath)) {
        $env:C1_CREDENTIAL_FILE = $resolvedCredentialPath
    }

    & npm.cmd run c1:probe
    $probeExitCode = $LASTEXITCODE
}
finally {
    foreach ($name in $variableNames) {
        if ($null -eq $previousValues[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -LiteralPath "Env:$name" -Value $previousValues[$name]
        }
    }
    $SubjectNumber = $null
}

if ($probeExitCode -ne 0) {
    throw "Clinical One Stage B probe failed with exit code $probeExitCode."
}
