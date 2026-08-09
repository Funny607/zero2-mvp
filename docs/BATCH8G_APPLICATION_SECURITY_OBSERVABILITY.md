# Batch 8G — application security and local observability

Date: 10 August 2026  
Status: implemented; live loopback acceptance must run on the Windows/Docker host

R1 hardening makes alternate loopback ports consistent across the full runtime
orchestrator and keeps the CSV browser journey repeat-safe with accumulated
import history.

## Purpose

Batch 8G closes the application-level security and observability gap that
remained after the local operations and browser-acceptance batches. It adds
bounded abuse protection, privacy-minimized request telemetry, an
administrator-only operational view, sanitized runtime evidence, and release
gates to the product that is actually implemented.

This batch does not enable Clinical One, add SSO, change Stage 1 clinical
rules, promote Stage 2/3, or claim organisation production hosting. It is not
a distributed rate limiter, central log platform, external alert service, or
incident-response system.
The implementation is single-process and is not a distributed rate limiter.

## Delivered controls

- Every login request is limited by both a hashed source key and a hashed
  source/principal key. The approved 60-second limits are 100 requests per
  source and 15 per source/principal.
- Every authenticated `POST`, `PUT`, `PATCH`, and `DELETE` request is limited
  to 120 requests per actor in 60 seconds.
- The limiter retains at most 5,000 in-memory buckets and removes expired or
  oldest entries. A process restart intentionally resets those buckets.
- Rejections use HTTP `429`, `Retry-After`, `X-RateLimit-Limit`, and
  `X-RateLimit-Remaining`.
- Request correlation uses a server-generated or strictly validated
  `X-Request-Id`.
- Structured access records contain only event type, request reference,
  method, outcome, status, duration, authentication state, and role. They do
  not collect a route path, query, request body, email, user/subject ID, IP,
  token, credential, or exception stack.
- A five-minute rolling metric window retains at most 1,000 response events
  and 1,000 rate-limit timestamps in one API process.
- Fixed alert codes cover dependency failure, elevated server-error rate,
  elevated latency, and recent rate-limit activity. No dynamic identifiers are
  placed in alert payloads.

The executable boundary is
`contracts/application-operations.v1.json`. Static drift detection is:

```powershell
npm run observability:check
npm run verify:batch8g
```

## Operational API and UI

`GET /api/v1/health/operations` requires `operations:read`, which is granted
only to `ADMIN`. The response contains dependency state, bounded aggregate
counters, fixed alerts, and explicit privacy flags. It contains no per-request
records or identifiers.

The accepted System health page loads those counters only for an administrator.
Other roles retain the public dependency view and receive no operational
counters. Batch 8F's real-Chromium journey now also verifies the administrator
presentation.

## Sanitized runtime acceptance

The loopback-only UAT proves five fixed checks:

1. administrator operational status is available;
2. a read-only account is denied;
3. the login limiter produces `429` after the approved boundary;
4. the aggregate limiter counter and fixed alert advance;
5. the response contains a valid request correlation reference.

Run it only against the local Docker stack:

```powershell
npm run dev:verify
npm run observability:uat
npm run observability:uat:check
```

The ignored report under `reports/application-operations/` contains fixed check
IDs and durations only. It excludes accounts, identifiers, credentials, paths,
queries, bodies, raw errors, UUIDs, and access tokens. Product-release evidence
now requires this report together with Stage 1 business UAT and real-browser
acceptance:

```powershell
npm run release:check -- `
  --latest-report `
  --latest-browser-report `
  --latest-operations-report
```

## Complete Windows/Docker verification

After extracting the complete source package over the local repository:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"

pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_batch8g_runtime.ps1
```

If port 8080 is unavailable, the same runner now propagates an alternate
loopback port consistently through Docker health checks, Stage 1 UAT, and the
real-browser acceptance:

```powershell
.\scripts\verify_batch8g_runtime.ps1 `
  -WebUrl "http://127.0.0.1:18080"
```

The CSV browser journey scopes the selected filename to the upload form, so
repeated acceptance runs remain valid even when import history contains the
same approved fixture filename.

This retains every Batch 8A–8F source gate, starts and verifies the loopback
stack, executes Stage 1 UAT, application-operations UAT, real-browser UAT, the
combined release-evidence gate, and final stack health. It does not load
`../clinical_one.json` or call Clinical One.

## Explicit limits

- Limits and metrics are per API process, in memory, and reset on restart.
- Multiple API replicas would require an approved shared limiter and central
  metrics architecture before the same guarantees could be claimed.
- Docker's bounded local logs remain local files. They are not central
  aggregation, long-term retention, alert delivery, or security monitoring.
- TLS termination, hosting, secret-management service, alert routing, incident
  ownership, and organisation production approval remain external decisions.
- Clinical One gates, mapping selection, and schedules remain fail-closed.
