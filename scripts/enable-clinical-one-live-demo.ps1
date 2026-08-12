param(
    [string]$CredentialPath = "",
    [string]$AcceptanceId = "",
    [string]$ApprovedSubjectNumber = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Write-Warning (
    "enable-clinical-one-live-demo.ps1 is a legacy name. It now delegates to " +
    "the current all-subject TEST activation and does not start a run or enable " +
    "automatic scheduling."
)

$arguments = @{
    ApprovedSubjectNumber = $ApprovedSubjectNumber
}
if (-not [string]::IsNullOrWhiteSpace($CredentialPath)) {
    $arguments.CredentialPath = $CredentialPath
}
if (-not [string]::IsNullOrWhiteSpace($AcceptanceId)) {
    $arguments.AcceptanceId = $AcceptanceId
}

& (Join-Path $PSScriptRoot "enable-clinical-one-manual-test-sync.ps1") @arguments
