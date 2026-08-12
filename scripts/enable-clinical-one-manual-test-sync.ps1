param(
    [string]$CredentialPath = "",
    [string]$AcceptanceId = "",
    [string]$ApprovedSubjectNumber = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Write-Warning (
    "enable-clinical-one-manual-test-sync.ps1 is a compatibility entry point. " +
    "It now uses the current all-subject TEST activation and never starts a sync " +
    "run or enables the automatic schedule."
)

if (-not [string]::IsNullOrWhiteSpace($ApprovedSubjectNumber)) {
    Write-Warning (
        "-ApprovedSubjectNumber is retained only for command compatibility and " +
        "does not limit the current all-subject runtime. The current activation " +
        "will still require the explicit all-subject acknowledgement."
    )
}

$arguments = @{}
if (-not [string]::IsNullOrWhiteSpace($CredentialPath)) {
    $arguments.CredentialPath = $CredentialPath
}
if (-not [string]::IsNullOrWhiteSpace($AcceptanceId)) {
    $arguments.AcceptanceId = $AcceptanceId
}

& (Join-Path $PSScriptRoot "enable-clinical-one-all-subject-test-sync.ps1") @arguments
