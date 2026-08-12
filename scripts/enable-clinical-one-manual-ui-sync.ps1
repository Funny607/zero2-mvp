param(
    [string]$CredentialPath = "",
    [string]$AcceptanceId = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Supported replacement for the historical pasted PowerShell block that
# stopped services, edited the schedule row, and assembled Compose overrides
# by hand. The authoritative activation script now owns those checks.
$arguments = @{}
if (-not [string]::IsNullOrWhiteSpace($CredentialPath)) {
    $arguments.CredentialPath = $CredentialPath
}
if (-not [string]::IsNullOrWhiteSpace($AcceptanceId)) {
    $arguments.AcceptanceId = $AcceptanceId
}

& (Join-Path $PSScriptRoot "enable-clinical-one-all-subject-test-sync.ps1") @arguments
