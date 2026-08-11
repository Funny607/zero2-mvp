param(
    [Parameter(Mandatory = $true)]
    [string]$ReportPath,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-z0-9][a-z0-9-]{2,99}$')]
    [string]$AcceptanceId,

    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[A-Z0-9][A-Z0-9_-]{2,99}$')]
    [string]$AcceptedBy
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot
$resolvedReport = (Resolve-Path -LiteralPath $ReportPath -ErrorAction Stop).Path

Write-Host "This validates one sanitized v6 normal-incremental or approved-subject TEST UAT PASS report and creates an immutable local acceptance record." -ForegroundColor Yellow
Write-Host "The record authorises FULL, INCREMENTAL, REPROCESS, and automatic TEST sync. Production sync remains blocked." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC to continue"
if ($acknowledgement -cne "ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC") {
    throw "UAT acceptance acknowledgement was not provided. No record was created."
}

& npm.cmd run c1:uat:accept -- `
    --report $resolvedReport `
    --acceptance-id $AcceptanceId `
    --accepted-by $AcceptedBy `
    --acknowledge $acknowledgement

if ($LASTEXITCODE -ne 0) {
    throw "Batch 7J UAT acceptance failed safely with exit code $LASTEXITCODE."
}

Write-Host "Acceptance record created. Review the printed fingerprint before enabling the customer-authorised live TEST runtime." -ForegroundColor Green
