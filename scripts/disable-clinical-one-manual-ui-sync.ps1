Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Supported counterpart to enable-clinical-one-manual-ui-sync.ps1.
& (Join-Path $PSScriptRoot "disable-clinical-one-sync.ps1")
