param(
    [string]$CredentialPath = "..\clinical_one.json",
    [string]$AcceptanceId = "",
    [string]$ApprovedSubjectNumber = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

& (Join-Path $PSScriptRoot "enable-clinical-one-manual-test-sync.ps1") `
    -CredentialPath $CredentialPath `
    -AcceptanceId $AcceptanceId `
    -ApprovedSubjectNumber $ApprovedSubjectNumber
