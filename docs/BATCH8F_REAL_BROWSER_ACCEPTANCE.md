# Batch 8F — Real-browser acceptance and frontend stability

Batch 8F adds a controlled Chromium acceptance layer over the already-approved
Stage 1 product. It does not add a new clinical field, activate Clinical One,
add SSO, or promote Stage 2/3.

## Delivered boundary

The browser gate executes nine serial journeys against the loopback Docker
web application and same-origin API proxy:

1. public web/API health, local login, and sign-out;
2. Dashboard, subject matrix/detail, CSV export, and provenance;
3. owner-scoped saved-view create/apply/export/delete;
4. synthetic CSV import and durable terminal success;
5. administrator-managed local user update/reset/deactivation;
6. Clinical One standby presentation with customer-approved operator controls;
7. NCC Monitor navigation and action boundary;
8. Read Only navigation, export, and NSC-write boundary;
9. mobile navigation plus dialog focus, Escape, and focus restoration.

Every journey automatically fails if the page produces an unhandled error,
browser console error, failed network request, HTTP 5xx response, or visible
workspace error alert.

## Security and evidence

- The target is HTTP loopback only. There is no remote-target override.
- The runner removes all `CLINICAL_ONE_*` and `C1_*` variables before launching
  the browser worker.
- Login occurs in a fresh browser context. No Playwright `storageState` is
  created or committed.
- Screenshots, videos, and traces are disabled for this acceptance because they
  could contain local subject or account identifiers.
- The JSON report contains only fixed journey/check IDs, durations, and outcomes.
  It rejects tokens, email addresses, UUIDs, identifiers, URLs, raw errors, and
  stack traces.
- The synthetic saved view is deleted. The synthetic browser account remains
  locally retained but is always left inactive because hard account deletion is
  intentionally forbidden.

## Commands

Install dependencies and Chromium once:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
npm ci
npm run browser:install
```

Run the complete Windows acceptance:

```powershell
.\scripts\verify_batch8f_runtime.ps1
```

The script retains every earlier Batch 8 gate, runs the synthetic Stage 1 UAT,
executes Chromium, verifies the sanitized report, and checks product health
again. To repeat only the browser portion after a successful fixture run:

```powershell
.\scripts\verify_batch8f_runtime.ps1 `
  -SkipStage1Fixture `
  -SkipBrowserInstall `
  -SkipDockerBuild
```

Static/source-only qualification remains available without Docker or a browser:

```powershell
npm run verify:batch8f
```

The sanitized report is written under
`reports\browser-acceptance\browser-acceptance-*.json`; the whole `reports`
directory and all Playwright raw-output directories are ignored by Git.

## CI

The Docker/PostgreSQL CI job installs only Chromium, runs the Stage 1 synthetic
UAT first, executes all nine browser journeys, verifies the sanitized report,
and uploads only that JSON evidence. Raw browser artifacts and authentication
state are never uploaded.
