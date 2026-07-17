# ZERO2 Monitoring Dashboard — Sprint 1 Backend

Current baseline: `1.6.3-sprint1-backend-only`
Runtime scope: NestJS API + PostgreSQL; no frontend service

ZERO2 is a clinical monitoring backend that imports a Clinical One Subject
Data export, reconstructs the current subject state, projects the approved
Stage 1 Tracker fields, calculates monitoring status, and exposes controlled
read/write APIs with audit history.

This repository is the accepted backend-only Sprint 1 baseline. The earlier
React/Nginx experiment is intentionally excluded. A client may consume the API
on port `3000`, but no UI is built or served by this package.

## Documentation

- [Sprint 1 implementation, corrected problems, and improvement roadmap](docs/SPRINT1_IMPLEMENTATION_FIXES_AND_ROADMAP.md)
- [Backend API reference](docs/API_REFERENCE.md)

## Release status

The backend has completed clean-machine Windows/Docker UAT with the supplied
Clinical One long-form data:

- Docker deployment and three Prisma migrations verified;
- authentication and `ADMIN` / `NCC_MONITOR` / `READ_ONLY` authorization
  verified;
- 25 extended API, security, data, and reliability tests passed;
- 32,784 real event rows imported into 138 subjects with zero row failures;
- all 25 exact Study Design mapping rules found;
- full repeat import produced no duplicate subjects, raw events, or monitoring
  values;
- PostgreSQL backup restored into an isolated database with all compared table
  counts matching.

This is a development/acceptance baseline, not a production deployment. Read
the security and known-limitations sections before using it outside a local
environment.

## Included capabilities

- NestJS 11 API on Node.js 22.
- PostgreSQL 16 persistence through Prisma 5.22.
- Committed migrations and non-destructive repeat seed behaviour.
- JWT authentication with bounded expiry and exact CORS allow-list.
- Three-role authorization.
- Clinical One long-form CSV parsing with report-preamble detection.
- `CREATED` / `UPDATED` / `REMOVED` / `CLEARED` event replay.
- Repeating-section association and Stage 1 field projection.
- Stable raw-row hash deduplication and repeat-import idempotency.
- Subject search, filtering, sorting, pagination, and detail.
- Manual NSC, approved due-date override, and subject hide/restore.
- Transactional status recalculation and audit creation.
- Dashboard summary, analytics, full filtered CSV export, and audit APIs.
- Public liveness and database-aware readiness endpoints.
- Jest unit/contract tests and an extended pytest regression pack.

Clinical One values are read-only. The only approved local subject writes are
NSC Assignment, Central Review Due Date override, and hide/restore.

## Architecture

```mermaid
flowchart LR
  Client[API client] -->|HTTP 3000| API[NestJS API]
  CSV[Clinical One CSV] -->|Admin upload| API
  API -->|Prisma| DB[(PostgreSQL 16)]
  API -. future OAuth/API adapter .-> C1[Clinical One]
```

The current `/api/sync/*` implementation is a mock/test seam. It is not a
production Clinical One integration.

## Repository layout

```text
zero2-mvp/
  src/
    common/                   security, guards, utilities
    modules/                  auth, subjects, import, status, reporting
  prisma/
    migrations/               three committed database migrations
    schema.prisma             relational data model
    seed.ts                   local demo users/site/field catalogue
  docs/                       design, repair, and API documentation
  samples/                    non-clinical sample CSV
  scripts/                    PowerShell smoke/stress helpers
  zero2_extended_test_pack/   pytest and optional k6 tests
  Dockerfile
  docker-compose.yml
  .env.example
  package.json
```

Never place Clinical One exports, `.env`, database dumps, or test exports in
the repository. The supplied `.gitignore` excludes common sensitive filenames,
but repository users remain responsible for checking every commit.

## Prerequisites

Recommended Docker workflow:

- Windows 10/11, macOS, or Linux;
- Docker Desktop/Engine with Compose v2 or later;
- at least 2 GiB free memory for the two containers;
- PowerShell 7 for the Windows examples.

Optional local-development workflow:

- Node.js `>=22.12.0`;
- npm `>=10.9.0`;
- a reachable PostgreSQL database;
- Python 3 for the extended pytest pack;
- k6 only when running the optional load test.

## Configuration

Copy the example before starting:

```powershell
Copy-Item .env.example .env
```

Principal variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Runtime environment |
| `PORT` | Yes | API listen port; Docker uses `3000` |
| `JWT_SECRET` | Yes | Random non-default value, minimum 32 characters |
| `JWT_EXPIRES_IN` | Yes | Seconds or duration such as `30m`, `8h`, `7d` |
| `CORS_ORIGIN` | Yes | Comma-separated exact allowed origins; no `*` |
| `DATABASE_URL` | Yes | PostgreSQL Prisma connection string |
| `CLINICAL_ONE_*` | Future | Reserved for the unimplemented production adapter |
| `MOCK_C1_SYNC` | Test only | Indicates mock sync behaviour |

Generate a strong JWT secret in PowerShell without printing it:

```powershell
$envPath = Join-Path (Get-Location) ".env"
$content = [System.IO.File]::ReadAllText($envPath)
$placeholder = "replace-this-with-a-random-secret-of-at-least-32-characters"

$bytes = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()

$secret = [Convert]::ToBase64String($bytes)
$content = $content.Replace($placeholder, $secret)
[System.IO.File]::WriteAllText($envPath, $content)
```

Validate the Compose configuration:

```powershell
docker compose config --quiet
docker compose config --services
```

Expected services:

```text
db
api
```

## Quick start with Docker

Build and start:

```powershell
docker compose up --build -d
docker compose ps
```

The API container waits for PostgreSQL, applies committed migrations, runs the
idempotent seed, and starts NestJS. Expected local endpoints:

| Purpose | URL |
| --- | --- |
| API base | `http://localhost:3000/api` |
| Liveness | `http://localhost:3000/api/health/live` |
| Readiness | `http://localhost:3000/api/health/ready` |

Check the deployment:

```powershell
docker compose logs --tail 200 api
docker compose exec api ./node_modules/.bin/prisma migrate status
curl.exe -sS -i http://localhost:3000/api/health/live
curl.exe -sS -i http://localhost:3000/api/health/ready
```

PostgreSQL is deliberately not published on a host port.

## Local demonstration accounts

| Role | Email | Initial password |
| --- | --- | --- |
| `ADMIN` | `admin@zero2.local` | `Password123!` |
| `NCC_MONITOR` | `monitor@zero2.local` | `Password123!` |
| `READ_ONLY` | `viewer@zero2.local` | `Password123!` |

These accounts are local test fixtures. The seed does not reset an existing
password on container restart, but the fixed initial password is unacceptable
for a shared or production environment. Replace or disable the accounts before
such deployment.

## First authenticated request

```powershell
$baseUrl = "http://localhost:3000/api"

$login = Invoke-RestMethod `
  -Method Post `
  -Uri "$baseUrl/auth/login" `
  -ContentType "application/json" `
  -Body (@{
    email = "admin@zero2.local"
    password = "Password123!"
  } | ConvertTo-Json)

$headers = @{
  Authorization = "Bearer $($login.accessToken)"
}

Invoke-RestMethod `
  -Uri "$baseUrl/auth/me" `
  -Headers $headers

Invoke-RestMethod `
  -Uri "$baseUrl/subjects?page=1&pageSize=25" `
  -Headers $headers
```

Do not print or persist `$login.accessToken` in logs.

## Importing Clinical One Subject Data

The accepted input is the Clinical One long-form Subject Data CSV, not a
one-row-per-subject spreadsheet. The parser finds the `Subject Number` header
after any report preamble and retains source row numbers.

Study Design metadata such as `tgt_visit_form_question.csv` is used for mapping
QA and must not be uploaded as Subject Data.

Submit a real file asynchronously:

```powershell
$subjectCsv = "C:\secure-location\Subject Data.csv"

$uploadJson = curl.exe -sS `
  -X POST `
  "$baseUrl/import/baseline" `
  -H "Authorization: Bearer $($login.accessToken)" `
  -F "file=@$subjectCsv;type=text/csv"

$upload = $uploadJson | ConvertFrom-Json
$batchId = $upload.id

$upload |
  Select-Object id, fileName, accepted, mode, status
```

Poll the batch:

```powershell
$terminal = @("SUCCESS", "PARTIAL_SUCCESS", "FAILED")

do {
  $batch = Invoke-RestMethod `
    -Uri "$baseUrl/import/batches/$batchId" `
    -Headers $headers

  $batch |
    Select-Object status, totalRows, insertedRows, updatedRows, failedRows

  if ($terminal -notcontains $batch.status) {
    Start-Sleep -Seconds 5
  }
} while ($terminal -notcontains $batch.status)
```

Use `?mode=sync` only for small automated-test inputs. The default async mode
is appropriate for real exports.

Import-history and error endpoints are administrator-only. Errors can contain
raw source-row data and must be handled as clinical project data.

## Stage 1 mapping behaviour

The mapper first replays C1 history into a current active snapshot. It then
links rows within the same visit/event instance and repeating section.

Important exact rules include:

- Registration Date: Registration / Patient Demographics / Last name /
  `CREATED` event time.
- NCC Comments: Sample Submission / NCC Enrolment Sample Tracking / Central
  review comments.
- Central Review Status: Sample Submission / NCC Enrolment Sample Tracking /
  Sent for central review.
- NSC Assignment: dashboard-owned manual field; not inferred from C1.
- Central Review Due Date: registration date + 14 calendar days unless an
  approved active override exists.

Liquid-biopsy tracking remains outside the agreed Stage 1 projection. Source
oncologist, email, state/country, and postcode values are stored only in raw
events; subject APIs and exports return presence booleans.

The supplied Subject Data export has no question verification-state column.
The backend therefore leaves those states missing rather than guessing
`Verified`.

## Status calculation

Registration Date, NSC, and every applicable required Stage 1 field contribute
to status. Sample Comments and NCC Comments are optional.

| Field result | Meaning |
| --- | --- |
| `COMPLETE` | Required value has an accepted completed/verified state |
| `PENDING` | Present but not yet complete |
| `MISSING` | Required evidence is absent before due date |
| `OVERDUE` | Required work remains incomplete after due date |
| `NOT_APPLICABLE` | Conditional field does not apply |

Overall priority:

```text
OVERDUE > MISSING > PENDING > COMPLETE > NOT_APPLICABLE
```

Traffic-light mapping:

```text
OVERDUE=RED, MISSING/PENDING=AMBER, COMPLETE=GREEN,
NOT_APPLICABLE=GREY
```

The due date is evaluated using the `Australia/Sydney` calendar boundary, so a
subject does not become overdue at the start of its due date.

## Main API groups

- `/api/auth` — login and current identity.
- `/api/subjects` — list, detail, NSC, override, visibility, and subject audit.
- `/api/import` — CSV upload, batch polling, and errors.
- `/api/dashboard` — status totals and last successful ingestion.
- `/api/analytics` — site/status/light aggregates.
- `/api/export` — complete filtered CSV export.
- `/api/audit` — recent global audit events.
- `/api/health` — liveness/readiness.
- `/api/sync` — mock test seam, not production C1 sync.

Request bodies, parameters, roles, response examples, and errors are documented
in the [API reference](docs/API_REFERENCE.md).

## Testing

### Unit and build verification

Create `.env` first because Prisma validation requires `DATABASE_URL`.

```powershell
npm ci
npm run lint
npm run verify
npx prisma validate
npm audit --omit=dev
```

`npm run verify` runs Jest serially and then performs the NestJS production
build.

### Docker smoke test

With the stack healthy:

```powershell
.\scripts\smoke_test.ps1
```

### Extended API regression pack

```powershell
.\zero2_extended_test_pack\run_extended_tests.ps1
```

The helper creates `.venv-zero2-tests` and a unique project-local pytest
temporary directory. It tests API contracts, roles, invalid inputs, imports,
data quality, idempotency, and concurrency.

The tests create non-clinical test records. Use a dedicated test database or
volume, not a production database.

### Optional k6 load test

After installing k6:

```powershell
.\zero2_extended_test_pack\run_k6_load_test.ps1
```

## Database migrations and backups

Fresh Docker deployments apply all committed migrations automatically. Check
state with:

```powershell
docker compose exec api ./node_modules/.bin/prisma migrate status
```

Before upgrading or deleting containers, create a PostgreSQL backup. A safe
custom-format example inside the database container is:

```powershell
docker compose exec -T db `
  pg_dump `
  -U zero2 `
  -d zero2_dashboard `
  --format=custom `
  --no-owner `
  --no-privileges `
  --file=/tmp/zero2-backup.dump
```

Copy it to a protected host location with `docker cp`, verify its SHA-256, and
periodically test restoration into a separate database. A dump contains
clinical data and must not be committed or uploaded to an unapproved service.

## Service lifecycle and data preservation

Show status/logs:

```powershell
docker compose ps
docker compose logs --tail 200 api
```

Stop without deleting containers:

```powershell
docker compose stop
```

Remove containers/network while preserving the named database volume:

```powershell
docker compose down
```

Do not run `docker compose down -v` unless permanent deletion of the database
volume is explicitly intended and a verified backup exists.

## Security checklist

Before any shared environment:

1. replace or disable demo accounts;
2. replace the Docker database password and update `DATABASE_URL`;
3. store JWT/database/C1 secrets in an approved secret manager;
4. use TLS and an explicit `CORS_ORIGIN` allow-list;
5. restrict access to import errors, audit snapshots, raw events, and backups;
6. add rate limiting, structured access logs, metrics, and alerts;
7. define backup encryption, retention, and restore testing;
8. do not expose PostgreSQL directly to the public network.

The API rejects missing, short, known-placeholder JWT secrets and wildcard
credentialed CORS.

## Known limitations

- No frontend is included.
- Production Clinical One OAuth/API sync is not implemented.
- Async imports run in-process rather than in a durable job queue.
- The API does not implement refresh tokens, token revocation, or server-side
  logout.
- Several request contracts are manually validated rather than typed DTOs.
- OpenAPI generation, CI/CD, central monitoring, and scheduled backups are not
  included.
- `insertedRows` and `updatedRows` are source-event counters, not distinct
  subject counters.

These items and their priority are detailed in the
[implementation and improvement roadmap](docs/SPRINT1_IMPLEMENTATION_FIXES_AND_ROADMAP.md).

## Troubleshooting

### API rejects `JWT_SECRET`

Create `.env` and replace the example value with a random secret of at least 32
characters. The example placeholder is intentionally rejected.

### Readiness returns `503`

Check PostgreSQL health and API logs:

```powershell
docker compose ps
docker compose logs --tail 200 db api
```

### Port 3000 is already in use

Identify the listener before changing anything:

```powershell
Get-NetTCPConnection `
  -State Listen `
  -LocalPort 3000 `
  -ErrorAction SilentlyContinue
```

### Import is rejected

Confirm the request uses multipart field name `file`, exactly one `.csv`, no
additional form fields, and a file size below 100 MiB. XLS/XLSX is not
supported in this release.

### Import appears to remain at zero rows

The default import is asynchronous. Poll `/api/import/batches/:id`; counters
are finalised after parsing and processing completes.

## License and data

The package is marked `UNLICENSED`. It contains source code and non-clinical
test fixtures only. Do not add real Clinical One exports or restored database
files to a commit or release archive.
