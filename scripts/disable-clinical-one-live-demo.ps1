Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Write-Warning (
    "disable-clinical-one-live-demo.ps1 is a legacy name. It now delegates to " +
    "the current fail-closed disable workflow."
)

& (Join-Path $PSScriptRoot "disable-clinical-one-sync.ps1")
