Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Write-Warning (
    "disable-clinical-one-manual-test-sync.ps1 is a compatibility entry point. " +
    "It now uses the current fail-closed disable workflow."
)

& (Join-Path $PSScriptRoot "disable-clinical-one-sync.ps1")
