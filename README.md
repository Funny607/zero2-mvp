# ZERO2 Monitoring Dashboard — Clinical One Control Plane

> Integrated package note (7 August 2026): the Docker `web` service now serves
> the approved clinical monitoring UI. It uses the same-origin `/api/v1` proxy,
> includes the ZERO2 favicon, and presents a login-only unauthenticated screen.
> See `docs/FRONTEND_REPLACEMENT_2026-08-07.md` for the replacement contract.

Current backend baseline: `2.8.0-rc.1`
Runtime scope: React web application + NestJS API + background worker + PostgreSQL

Current delivery authority: [ZERO2 current product scope](docs/CURRENT_PRODUCT_SCOPE.md).
Batch 8A records the implemented Stage 1 MVP as the approved delivery boundary
and treats older proposals, trackers, and planning documents as reference-only
unless a later decision explicitly reconfirms them. Stage 2 is foundation-only;
Stage 3, SSO, organisation-owned production platform work, and another visual
redesign are not current delivery requirements.

ZERO2 is a clinical monitoring application that imports a Clinical One Subject
Data export, reconstructs the current subject state, projects the approved
Stage 1 Tracker fields, calculates monitoring status, and exposes controlled
read/write workflows with audit history.

Sprint 2 batches 1–6 retain the accepted Stage 1 behaviour while adding a
versioned API contract, database-verified JWT permissions, persisted uploads,
a restart-safe worker, explicit typed stage projections, and scheduled status
recalculation, versioned filter configuration, and safe query compilation. A
report-instance Stage 2 draft projection now keeps repeated ZERO Reports
separate and exposes read-only tracking middleware. A client may consume the
API on port `3000`. Batch 6 closes the backend integration loop with persisted
worker-runtime heartbeats, database/storage/worker health checks, non-root
containers, upgrade-safe upload-volume permissions, and one-command Docker
verification. UI batch 1 adds an English React workspace for desktop and tablet,
same-origin API proxying, role-aware navigation and actions, configuration
editing, import/job operations, subject and report monitoring, and protected
on-demand views for sensitive import rows and audit snapshots.
The Clinical One control-plane release adds permission-controlled manual and
scheduled synchronization, persistent cursor/schedule visibility, explicit
reprocess windows, durable run history, a dedicated administrator UI, and an
isolated fixture-to-dashboard Docker/PostgreSQL acceptance path. Batch 7H
publishes the approved mapping. Batch 7I adds a one-time, bounded test-tenant
UAT runner with unconditional fail-closed cleanup. Batch 7J adds strict PASS
evidence validation, immutable acceptance records, and independent
control-plane/worker checks; the checked-in API source and schedule remain
disabled pending acceptance and explicit activation. Batch 7K adds a separate
one-approved-TEST-subject component UAT so the subject-to-Dashboard chain can
be verified when a narrow incremental window contains no new events. The final
customer-authorised v6 acceptance accepts either that strict real-subject PASS
or a normal incremental PASS as activation evidence. Batch 7 release closure
originally added per-operation UI authorization, approved 10/30/60-minute
schedule validation, and external credential-file support. The current
customer-demonstration workflow adds real FULL verification, automatic TEST
incremental sync, and administrator-only direct source fields while leaving
final readiness/operation enforcement to the API.
Phase 3 adds the backend contract for the final Filter sidebar: an active,
UI-neutral filter catalogue plus owner-scoped saved views, immutable-version
pinning, explicit rebase, optimistic revisions, pinned query execution, CSV
export, database constraints, and value-redacted audit metadata. It does not
describe the current UI scope; that later decision is recorded by Batch 8A.
The historical Phase 4 baseline completed a credential-free Clinical One
fixture backend: immutable
mapping registry/selection, full and incremental synchronization, finite-window
reprocess, scheduled/manual execution, durable deduplication/retry/history,
safe per-attempt errors, and a deterministic multi-subject fixture path. Live
Sandbox compatibility remains an explicit later acceptance gate.
Phase 6 freezes the supported `/api/v1` integration boundary as a backend
Release Candidate. It adds deterministic OpenAPI and route-authorization
contracts, complete five-role permission testing, combined Docker E2E,
response-signature checks, security/dependency gates, a bounded performance
baseline, and clean-main RC archive generation. Batch 8A supersedes older
references to a separate final-UI or Stage 5 delivery phase.
Batch 8A adds a machine-checked product-scope contract and requirement evidence
map. CI now rejects missing implementation/test evidence, role drift, expanded
subject writes, fabricated Clinical One acceptance, or excluded SSO/Stage 3
routes entering the frozen API.
Batch 8B adds a synthetic Stage 1 end-to-end business UAT, completes the React
personal saved-view workflow, closes direct-navigation synchronization gaps for
`READ_ONLY`, and runs the Stage 1 acceptance in Docker CI. It neither reads
Clinical One credentials nor changes the Batch 7 real-tenant acceptance state.
Batch 8C replaces the historical backend-only packaging assumption with a
complete-product source release gate. It binds a sanitized Stage 1 UAT
PASS report to the release manifest by SHA-256, packages the React web app, API,
worker, migrations, contracts, tools, and documentation together, and preserves
the honest fail-closed Clinical One and excluded-SSO boundaries.
Batch 8D adds an optional, machine-checked local operations layer for the actual
Windows/PowerShell/Docker Desktop environment. It provides fail-closed
preflight, quiesced external database/upload backup, SHA-256 manifests,
isolated restore verification, sanitized diagnostics, bounded Docker logs, and
safe deployment/update wrappers. It never deletes an existing application
volume or performs an in-place restore, and it does not claim organisation
production-platform approval.
Batch 8E completes local account administration without SSO. Administrators can
list, search, create, edit, activate/deactivate, and reset local users; temporary
passwords require immediate replacement, security changes revoke sessions, the
last active administrator is protected, and account audit snapshots exclude
identity and password material.
Batch 8F adds a real Chromium acceptance gate over the loopback complete
product. Nine serial journeys cover the accepted Stage 1 UI, downloads,
saved views, CSV import, local account lifecycle, fail-closed Clinical One
presentation, role boundaries, mobile navigation, and keyboard-safe dialogs.
Every journey also fails on browser runtime, console, network, HTTP 5xx, or
workspace-alert errors. Only a fixed-ID sanitized JSON result is retained.
Batch 8G adds dual login throttling, authenticated-write throttling,
privacy-minimized structured access records, bounded five-minute request
metrics, fixed-code alerts, an administrator-only operational API/UI, and
sanitized runtime evidence. The controls remain single-process and local; no
central platform or production approval is claimed.

## Documentation

- [Current authoritative product scope](docs/CURRENT_PRODUCT_SCOPE.md)
- [Batch 8A scope and traceability gate](docs/BATCH8A_SCOPE_TRACEABILITY.md)
- [Batch 8B Stage 1 business acceptance](docs/BATCH8B_STAGE1_BUSINESS_UAT.md)
- [Batch 8C complete product release gate](docs/BATCH8C_PRODUCT_RELEASE_GATE.md)
- [Batch 8D safe single-host local operations](docs/BATCH8D_LOCAL_OPERATIONS.md)
- [Batch 8E local user administration](docs/BATCH8E_LOCAL_USER_ADMINISTRATION.md)
- [Batch 8F real-browser acceptance](docs/BATCH8F_REAL_BROWSER_ACCEPTANCE.md)
- [Batch 8G application security and local observability](docs/BATCH8G_APPLICATION_SECURITY_OBSERVABILITY.md)
- [Sprint 1 implementation, corrected problems, and improvement roadmap](docs/SPRINT1_IMPLEMENTATION_FIXES_AND_ROADMAP.md)
- [Backend API reference](docs/API_REFERENCE.md)
- [Administrator audit logs, job logs, filter deletion, and Clinical One credentials](docs/ADMIN_RUNTIME_MANAGEMENT.md)
- [Code-audit handoff, preserved behaviour, and remaining approvals](docs/CODE_AUDIT_HANDOFF.md)
- [Phase 1 backend foundation, database bootstrap, and CI](docs/PHASE1_BACKEND_FOUNDATION.md)
- [Phase 2 Stage 1 backend completion](docs/PHASE2_STAGE1_BACKEND.md)
- [Phase 3 Filter backend completion and frontend handoff](docs/PHASE3_FILTER_BACKEND.md)
- [Phase 4 Clinical One demo integration and Sandbox gate](docs/PHASE4_CLINICAL_ONE_DEMO.md)
- [Phase 6 backend freeze, acceptance, and Release Candidate](docs/PHASE6_BACKEND_FREEZE_RC.md)
- [Sprint 2 batch 1 handoff](docs/SPRINT2_BATCH1.md)
- [Sprint 2 batch 2 handoff](docs/SPRINT2_BATCH2.md)
- [Sprint 2 batch 2 test-pack correction R1](docs/SPRINT2_BATCH2_TEST_PACK_R1.md)
- [Sprint 2 batch 3 handoff](docs/SPRINT2_BATCH3.md)
- [Sprint 2 batch 4 handoff](docs/SPRINT2_BATCH4.md)
- [Sprint 2 batch 5 handoff](docs/SPRINT2_BATCH5.md)
- [Sprint 2 batch 6 handoff and Docker acceptance](docs/SPRINT2_BATCH6.md)
- [Sprint 2 UI batch 1 handoff](docs/SPRINT2_UI_BATCH1.md)
- [Clinical One API contract](docs/CLINICAL_ONE_API_CONTRACT.md)
- [Clinical One read-only contract probe](docs/CLINICAL_ONE_CONTRACT_PROBE.md)
- [Clinical One Batch 7E mapping evidence](docs/CLINICAL_ONE_BATCH7E_EVIDENCE.md)
- [Clinical One Batch 7F mapping revision](docs/CLINICAL_ONE_BATCH7F_MAPPING_REVISION.md)
- [Clinical One Batch 7G multi-probe evidence](docs/CLINICAL_ONE_BATCH7G_MULTI_PROBE_EVIDENCE.md)
- [Clinical One Batch 7H published mapping](docs/CLINICAL_ONE_BATCH7H_PUBLISHED_MAPPING.md)
- [Clinical One Batch 7I controlled test-tenant UAT](docs/CLINICAL_ONE_BATCH7I_CONTROLLED_UAT.md)
- [Clinical One Batch 7J UAT acceptance gate](docs/CLINICAL_ONE_BATCH7J_UAT_ACCEPTANCE_GATE.md)
- [Clinical One Batch 7K approved-subject component UAT](docs/CLINICAL_ONE_BATCH7K_APPROVED_SUBJECT_UAT.md)
- [Clinical One Batch 7 release closure](docs/CLINICAL_ONE_BATCH7_RELEASE_CLOSURE.md)
- [Clinical One durable synchronization](docs/CLINICAL_ONE_DURABLE_SYNC_FOUNDATION.md)
- [Clinical One Stage 1 mapping](docs/CLINICAL_ONE_STAGE1_MAPPING.md)
- [Clinical One API source adapter](docs/CLINICAL_ONE_API_SOURCE_ADAPTER.md)
- [Clinical One snapshot to Stage 1 projection](docs/CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md)
- [Clinical One synchronization control plane and Docker acceptance](docs/CLINICAL_ONE_SYNC_CONTROL_PLANE.md)

## Release status

The inherited Sprint 1 backend completed clean-machine Windows/Docker UAT with
the supplied Clinical One long-form data:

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

The current Batch 8G source qualification has passed 80 backend Jest suites
(444 tests), 96 foundation/contract tests, 5 frontend Vitest files (36 tests),
both production builds, ESLint, Prisma client generation/schema validation,
the frozen 70-path/77-operation OpenAPI contract, and all 77 route authorization
policies. Production, complete backend, and complete reference-client npm
dependency audits report zero known vulnerabilities.
The current scope contains 21 explicitly classified requirements, 34 traced
API operations, and scope-drift tests. `npm run verify:batch8a` runs the scope gate together
with the complete Batch 7 regression, builds, contracts, lint, and dependency
audits.
Batch 8B and Batch 8E now provide 11 executable Stage 1 business journeys over
the frozen API, with contract/safety and frontend verification.
`npm run verify:batch8b` retains the complete Batch 8A qualification and adds
the UAT contract gate; the Docker CI job also executes the live synthetic path.
Batch 8C and its later Batch 8G extension provide seven product-release and
sanitized-evidence tests, a complete eleven-component source artifact contract,
and a clean-main package generator.
`npm run verify:batch8c` retains every earlier gate and adds the release contract
verification.
Batch 8D adds seven local-operations contract/safety tests, six PowerShell entry
points, bounded logging for all six Compose services, and a Docker CI
backup/isolated-restore acceptance. `npm run verify:batch8d` retains the complete
Batch 8C qualification and adds the optional operations gate.
Batch 8E adds administrator-only local account lifecycle APIs and UI, forced
password change, session revocation, redacted account audit, one migration, an
executable safety contract, and an eleventh end-to-end business journey.
`npm run verify:batch8e` retains every earlier gate and adds the account contract.
Batch 8F adds six browser contract/evidence safety tests, nine real Chromium
journeys, and five automatic frontend runtime guards. `npm run verify:batch8f`
retains every earlier source gate and adds the static browser contract; the live
Windows/Docker path is `scripts/verify_batch8f_runtime.ps1`.
Batch 8G adds a machine-checked application-security/observability contract,
bounded rate limits and telemetry, an administrator operational view, five
sanitized runtime checks, and the third release-evidence input.
`npm run verify:batch8g` retains every earlier source gate; the complete local
path is `scripts/verify_batch8g_runtime.ps1`.
Coverage includes durable sync windows, scheduling claims, cursor/lease safety, API/mapping gates,
snapshot projection, report projection, permissions, DTOs, worker ownership,
dependency health, import integration, sensitive-detail contracts, web API
utilities, role mapping, and OpenAPI. The isolated Docker/PostgreSQL acceptance
completed successfully on Windows PowerShell 7.6.3 with Docker Desktop/WSL2:
all 13 then-committed migrations, database invariants, the prior 11-step
API/worker smoke path, and post-test service health passed. Phase 3 adds the
14th migration and a 12-step saved-filter smoke path; Phase 4 adds the 15th
migration plus the full/mapping/history/error fixture E2E path for the next
Docker run. The new Phase 6 Windows/Docker, five-role HTTP, and bounded
performance gate must pass without skip switches before `2.8.0-rc.1` is
promoted or packaged from merged `main`.

## Included capabilities

- NestJS 11 API on Node.js 22.
- PostgreSQL 16 persistence through Prisma 5.22.
- Committed migrations and non-destructive repeat seed behaviour.
- JWT authentication with bounded expiry, database revocation, and exact CORS allow-list.
- Three primary product personas (`ADMIN`, `NCC_MONITOR`, `READ_ONLY`) plus two
  supporting least-privilege backend roles (`DATA_MANAGER`, `AUDITOR`).
- English React 19 web application with session-scoped JWT handling.
- Desktop and tablet layouts with permission-aware navigation and actions.
- Redacted, collapsed import-error and audit summaries with explicit,
  audited, on-demand sensitive-detail retrieval for authorised roles.
- Legacy `/api` routes plus `/api/v1` and generated OpenAPI documentation.
- Checked-in frozen `/api/v1` OpenAPI, route-permission, role-access, and
  SHA-256 contract manifests with drift detection.
- Disk-streamed Clinical One CSV parsing with report-preamble detection.
- `CREATED` / `UPDATED` / `REMOVED` / `CLEARED` event replay.
- Repeating-section association and Stage 1 field projection.
- Typed per-stage effective-field projections with recorded origin/rule version.
- Persisted per-stage status snapshots and durable manual/daily recalculation.
- Versioned JSON/UI-manageable filter profiles with validation, activation,
  rollback, deterministic export, and audit history.
- UI-neutral active filter/sort contract for the final sidebar implementation.
- Owner-only personal saved filters with deterministic ordering, one default,
  immutable configuration pinning, explicit rebase, revision conflicts,
  safe execution, and full matching-row CSV export.
- Whitelist-only configured subject queries over approved Subject/projection fields.
- Report-instance Stage 2 draft projection with typed values, raw-event
  lineage, revisions, pending/empty states, and read-only list/detail APIs.
- Stable raw-row hash deduplication and repeat-import idempotency.
- Persistent file metadata, jobs, attempts, progress, heartbeat, exponential
  retry, and stale-worker recovery.
- Persisted idle/processing worker-runtime heartbeat with stale-instance and
  replacement-process protection.
- Import-to-raw-event observation lineage across repeat imports.
- Subject search, filtering, sorting, pagination, and detail.
- Versioned read-only Stage 1 field/rule contract for API and future UI clients.
- Central Review work-queue filters for assignment, status, registration date,
  due date, and due-date sorting.
- Manual NSC with safe assignment history as the only supported local subject write.
- Legacy due-date override and hidden-record storage retained for audit/migration,
  but no longer exposed as write APIs or used by the Stage 1 read model.
- Subject-scoped serialized writes and paginated redacted history.
- Transactional status recalculation and audit creation.
- Dashboard summary, analytics, full filtered CSV export, and audit APIs.
- Public liveness, database/upload readiness, and full-system worker health.
- Administrator-only dependency, bounded request-metric, and fixed-alert
  operational status without paths, queries, bodies, or identifiers.
- Dual login rate limiting and authenticated-write rate limiting with hashed,
  bounded, single-process buckets and standard `429` retry metadata.
- Privacy-minimized structured access records and bounded five-minute
  application telemetry.
- Non-root API/worker images with an upgrade-safe upload-volume initializer.
- Non-root Nginx web image with same-origin `/api` reverse proxy and security headers.
- Jest/Vitest unit and contract tests plus an extended pytest regression pack.
- Durable Clinical One full/incremental/reprocess actions, immutable mapping
  registry/selection, database-coordinated automatic scheduling,
  deduplication/retry, and safe run/attempt/error history.
- One-time Clinical One TEST-tenant UAT orchestration with external credentials,
  bounded incremental discovery, sanitized evidence, and base-runtime restore.

Clinical One values are read-only. The only approved local subject write is
NSC Assignment.

The checked-in React application is the accepted current UI. No further visual
redesign is part of the current delivery scope. The backend Stage 1 contract
remains the business-rule source of truth.

## Architecture

```mermaid
flowchart TD
  Browser[Desktop or tablet browser] -->|HTTP 8080| Web[React SPA on Nginx]
  Web -->|same-origin /api proxy| API[NestJS API]
  Client[Direct API client] -->|HTTP 3000| API
  CSV[Clinical One CSV] -->|stream to volume| API
  API -->|enqueue| DB[(PostgreSQL 16)]
  Worker[Background worker] -->|claim and heartbeat| DB
  API -->|configure and trigger sync| DB
  Worker -->|read stored CSV| Files[(Upload volume)]
  API --> Files
  Worker -. disabled-by-default API adapter .-> C1[Clinical One]
```

The `/api/sync/clinical-one/*` control plane is implemented. Its fixture source
is non-production only; the real API adapter still requires the independent
feature gate, published mapping, complete client contract, and approved tenant
access before it can make a request.

## Repository layout

```text
zero2-mvp/
  .github/workflows/ci.yml        Automated code and clean-stack verification
  web/                       React/Vite UI, tests, and Nginx configuration
  src/
    common/                   security, guards, utilities
    configuration/            version lifecycle and safe filter compiler
    saved-filters/             personal filter persistence, query, export APIs
    jobs/                     queue, job API, worker loop
    projections/              effective fields and per-stage status jobs
    reports/                  report-instance Stage 2 draft middleware
    runtime/                  worker registration and heartbeat state
    storage/                  persisted-file access
    modules/                  auth, subjects, import, status, reporting
    worker.ts                 worker process entry point
    worker-health.ts          worker container health command
  prisma/
    migrations/               versioned database migrations
    schema.prisma             relational data model
    seed.ts                   non-destructive demo/catalogue/default config seed
  docs/                       design, repair, and API documentation
  config/                     trusted filter profiles and Clinical One mappings
  samples/                    non-clinical sample CSV
  scripts/                    environment, database, smoke, mapping, and E2E helpers
  zero2_extended_test_pack/   pytest and optional k6 tests
  Dockerfile
  Dockerfile.web
  docker-compose.yml
  docker-compose.c1-uat.yml   Temporary API/worker override used only by Batch 7I
  docker-compose.c1-approved-subject-uat.yml   One-subject Batch 7K override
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
- at least 3 GiB free memory for the web, API, worker, and database containers;
- PowerShell 7 only for the optional Windows-specific acceptance scripts.

Optional local-development workflow:

- Node.js `>=22.22.0`;
- npm `>=10.9.0`;
- a reachable PostgreSQL database;
- Python 3 for the extended pytest pack;
- k6 only when running the optional load test.

## Configuration

For manual or production-oriented configuration, copy the example before
starting. The one-command development helper documented below creates a safe
local `.env` automatically when it is absent.

```powershell
Copy-Item .env.example .env
```

Before starting, replace the JWT placeholder, replace the PostgreSQL password
in both `POSTGRES_PASSWORD` and `DATABASE_URL`, and set
`DEMO_USER_PASSWORD` only when local demo accounts are intentionally required.
The production example leaves demo accounts and API documentation disabled.

Principal variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Runtime environment |
| `PORT` | Yes | API listen port; Docker uses `3000` |
| `API_PORT` | Docker | Host port mapped to the API container; defaults to `3000` |
| `WEB_PORT` | Docker | Host port for the web application; defaults to `8080` |
| `BIND_ADDRESS` | Docker | Host bind address; defaults to loopback-only `127.0.0.1` |
| `JWT_SECRET` | Yes | Random non-default value, minimum 32 characters |
| `JWT_EXPIRES_IN` | Yes | Seconds or duration such as `30m`, `8h`, `7d` |
| `CORS_ORIGIN` | Yes | Comma-separated exact allowed origins; no `*` |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | Docker | PostgreSQL container credentials; keep synchronized with `DATABASE_URL` |
| `DATABASE_URL` | Yes | PostgreSQL Prisma connection string |
| `UPLOAD_DIR` | Yes in Docker | Shared persisted CSV directory |
| `WORKER_POLL_MS` | No | Idle job polling interval |
| `WORKER_HEARTBEAT_MS` | No | Idle/processing runtime heartbeat interval; default 5 seconds |
| `WORKER_HEALTH_STALE_AFTER_SECONDS` | No | Full-system/worker health freshness window; default 20 seconds |
| `WORKER_INSTANCE_ID` | No | Stable worker instance name; leave empty in Docker to use its hostname |
| `JOB_STALE_AFTER_SECONDS` | No | Lease timeout used for crash recovery |
| `JOB_MAX_ATTEMPTS` | No | Automatic attempt limit |
| `JOB_RETRY_DELAY_SECONDS` | No | Base delay for exponential retry |
| `IMPORT_CONCURRENCY` | No | Hard cross-subject row concurrency limit |
| `STATUS_RECALC_ENABLED` | No | Enables daily status recalculation; defaults true |
| `STATUS_RECALC_TIME_ZONE` | No | IANA time zone for the daily slot |
| `STATUS_RECALC_LOCAL_HOUR` | No | First eligible local hour, `0..23` |
| `STATUS_RECALC_BATCH_SIZE` | No | Subject page size for recalculation |
| `STATUS_RECALC_CONCURRENCY` | No | Bounded subject recalculation concurrency |
| `DEMO_USER_PASSWORD` | Development | Initial password for demonstration users |
| `ENABLE_API_DOCS` | No | Enables `/api/docs` and `/api/openapi.json` |
| `CLINICAL_ONE_*` | Disabled API source | Configures the documented client; values are loaded only after all activation guards pass |
| `C1_CREDENTIAL_FILE` | No | Alternative exact two-key JSON credential file outside the repository; the guarded Docker profile mounts it as a read-only secret |
| `C1_ADMIN_CREDENTIALS_ENABLED` | No | Enables administrator runtime credential entry/discovery only; defaults false and never enables sync or scheduling |
| `C1_ADMIN_CREDENTIAL_STORE` | No | Exact credential-store file outside the project; Docker defaults to the shared `/run/zero2-secrets/clinical_one.json` volume |
| `C1_CREDENTIAL_DISCOVERY_PATHS` | No | `|`-delimited exact candidate files for bounded credential discovery; no recursive disk scan |
| `C1_API_SYNC_ENABLED` | No | Fail-closed API-source gate; defaults false and is insufficient without a published mapping |
| `C1_SYNC_SOURCE` | No | Selects the control-plane source (`API` in the production example; `FIXTURE` only for non-production acceptance) |
| `C1_SYNC_STUDY_ID` / `C1_SYNC_MODE` | No | Non-secret single-study control-plane identity |
| `C1_SYNC_MAPPING_VERSION` | No | Registered immutable mapping version used for new jobs |
| `C1_PROBE_MAPPING_VERSION` | No | Draft mapping allowlist used only by the read-only contract probe |
| `C1_SYNC_SCHEDULE_ENABLED` | No | Initial persistent schedule state; defaults false |
| `C1_SYNC_INTERVAL_MINUTES` | No | Approved automatic interval: `10`, `30`, or `60`; defaults to 60 |
| `C1_SYNC_OVERLAP_SECONDS` | No | Cursor overlap, `0..600`; defaults 60 |
| `C1_SYNC_INITIAL_LOOKBACK_MINUTES` | No | Initial window when no cursor exists; defaults 60 |
| `C1_SYNC_MAX_WINDOW_MINUTES` | No | Maximum manual reprocess window; defaults 31 days |
| `C1_SYNC_SCHEDULER_POLL_MS` | No | Worker schedule check interval; defaults 15 seconds |
| `C1_SYNC_LEASE_SECONDS` | No | Study/mode lease duration for durable Clinical One jobs; default 300 seconds |
| `C1_SYNC_HEARTBEAT_MS` | No | Renews both job and cursor leases during slow source requests; default 30 seconds |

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
storage-init
migrate
api
worker
web
```

## One-command development start

With Node.js and Docker Compose available, run:

```powershell
npm run dev:up
```

On first use, this command creates a git-ignored `.env` with random local JWT
and PostgreSQL secrets, enables development API documentation, starts the full
stack, waits for every health check, verifies all committed migrations and
seeded catalogue/configuration records, and prints the local URLs. It never
deletes an existing environment file or Docker volume. The generated demo
password is `Password123!` and is only for the loopback-bound local stack.

Useful lifecycle commands:

```powershell
npm run dev:verify
npm run dev:status
npm run dev:logs
npm run dev:down
```

`dev:down` removes containers and the project network while preserving the
database and upload volumes. Run `npm run dev:setup` separately to generate and
validate `.env` without starting Docker.

## Manual Docker start

Build and start:

```powershell
docker compose up --build --detach
docker compose ps --all
```

The one-shot `storage-init` service repairs ownership on both new and existing
upload volumes. The one-shot migration service waits for PostgreSQL, applies
all committed migrations, runs the idempotent seed, and verifies the exact
migration/seed contract. API and worker start as the unprivileged `node` user
only after both initializers succeed. The web
container starts after the API is healthy and proxies `/api` without exposing a
token or backend address in the bundle. Expected local endpoints:

| Purpose | URL |
| --- | --- |
| Web application | `http://localhost:8080` |
| Versioned API through web proxy | `http://localhost:8080/api/v1` |
| API base | `http://localhost:3000/api` |
| Versioned API | `http://localhost:3000/api/v1` |
| Liveness | `http://localhost:3000/api/health/live` |
| API readiness (database + upload storage) | `http://localhost:3000/api/health/ready` |
| Full-system health (database + storage + worker) | `http://localhost:3000/api/health/system` |
| OpenAPI UI | `http://localhost:3000/api/docs` |

Check the deployment:

```powershell
docker compose logs --tail 200 api
docker compose logs --tail 200 worker
docker compose logs --tail 200 web
docker compose exec api ./node_modules/.bin/prisma migrate status
curl.exe -sS -i http://localhost:3000/api/health/live
curl.exe -sS -i http://localhost:3000/api/health/ready
curl.exe -sS -i http://localhost:3000/api/health/system
curl.exe -sS -i http://localhost:8080/web-health
```

PostgreSQL is deliberately not published on a host port.

## Local demonstration accounts

| Role | Email | Example local password |
| --- | --- | --- |
| `ADMIN` | `admin@zero2.local` | `Password123!` |
| `DATA_MANAGER` | `data.manager@zero2.local` | `Password123!` |
| `NCC_MONITOR` | `monitor@zero2.local` | `Password123!` |
| `AUDITOR` | `auditor@zero2.local` | `Password123!` |
| `READ_ONLY` | `viewer@zero2.local` | `Password123!` |

These accounts are local test fixtures. Set `DEMO_USER_PASSWORD=Password123!`
only for the documented local example, or use another approved test password.
The seed does not reset passwords or reactivate disabled accounts. When
`NODE_ENV=production` and no demo password is supplied, it creates no demo
users.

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

The original draft API mapping remains immutable at
`config/clinical-one/zero2-test-stage1-1.0.0.37-v1.json`; `v4` preserves the
approved 25-source/30-field Stage 1 projection. Customer-authorised immutable
`v5` extends it to 36 sources and 44 fields, adding the fixed identity, contact,
hospital, MRN, and oncologist source observations used by the administrator
subject profile. Immutable `v6` keeps those 36 sources and 44 fields while
changing the two consent-delegation choices to text so Clinical One values
`Yes`, `No`, and `Pending` are preserved without boolean coercion. These direct values never enter the Stage 1 list/status
projection. The repeat rule continues to use the form-association source
sequence, and a missing relevant source sequence rejects the snapshot.

The checked-in base stays fail-closed on `v1`, so installing or opening the UI
cannot contact Clinical One. A strict, sanitized real v6 PASS report—either a
normal incremental run with observed subjects or the exact approved-subject
REPROCESS UAT—can create an immutable acceptance record. That record authorizes
customer-approved FULL, INCREMENTAL, REPROCESS, and automatic TEST sync;
production remains blocked. See
[`docs/CLINICAL_ONE_STAGE1_MAPPING.md`](docs/CLINICAL_ONE_STAGE1_MAPPING.md) and
[`docs/CLINICAL_ONE_API_SOURCE_ADAPTER.md`](docs/CLINICAL_ONE_API_SOURCE_ADAPTER.md).
Each durable snapshot is also projected into the existing Subject,
MonitoringValue, Stage 1 field, and status models; see
[`docs/CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md`](docs/CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md).
Manual, scheduled, and reprocess operations are described in
[`docs/CLINICAL_ONE_SYNC_CONTROL_PLANE.md`](docs/CLINICAL_ONE_SYNC_CONTROL_PLANE.md).

After a real v6 PASS has produced an acceptance record, enable the live TEST
profile without copying credentials into `.env`:

```powershell
.\scripts\enable-clinical-one-live-demo.ps1 -AcceptanceId <acceptance-id>
```

It mounts the external `..\clinical_one.json` as a read-only Docker secret,
selects v6, runs dated month-sized discovery windows, waits for a successful
real FULL sync with at least one processed
subject, verifies the administrator sensitive-field API is backed by the API
snapshot, and then enables 60-minute automatic incremental sync. Restore the
checked-in fail-closed runtime with:

```powershell
.\scripts\disable-clinical-one-live-demo.ps1
```

The complete Windows procedure is in
[`docs/CLINICAL_ONE_LIVE_DEMO.md`](docs/CLINICAL_ONE_LIVE_DEMO.md).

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

All imports are asynchronous. The obsolete `?mode=sync` path is rejected so
API restarts cannot lose in-process work. Poll the batch or `/api/jobs/:jobId`.

Import-history, job, and error endpoints require the `import:manage` permission
(`ADMIN` and `DATA_MANAGER` in the demonstration map). Error lists are always
redacted. A raw source row is retrieved only from its dedicated endpoint after
an explicit reveal action, and every successful reveal is audited.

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
- Central Review Due Date: registration date + 14 calendar days.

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

The current result is stored in `SubjectStageStatus`; its typed effective
fields are stored in `SubjectFieldProjection`. Both record rule version
`stage1-v2`. Import, durable Clinical One snapshots, and NSC changes refresh
the projection transactionally. The worker also enqueues one
idempotent recalculation per configured local day, and an admin may enqueue one
explicitly.

## Main API groups

- `/api/auth` — login and current identity.
- `/api/subjects` — list, detail, typed stage projection, NSC assignment,
  assignment history, and subject audit.
- `/api/import` — CSV upload, batch polling, and errors.
- `/api/jobs` — durable progress, attempts, failure details, retry, and status
  recalculation enqueueing.
- `/api/configurations` — JSON import/export, draft filter CRUD, lifecycle,
  active configuration discovery, UI-neutral filter contract, and safe
  configured subject queries.
- `/api/saved-filters` — owner-scoped sidebar state, CRUD, rebase, pinned query,
  and protected CSV export.
- `/api/dashboard` — status totals and last successful ingestion.
- `/api/analytics` — site/status/light aggregates.
- `/api/export` — complete filtered CSV export, including an exact ordered
  subject-selection export used by the current-results UI action.
- `/api/audit` — recent global audit events.
- `/api/health` — process liveness, API readiness, full-system health, and an
  administrator-only privacy-minimized operational aggregate.
- `/api/sync/clinical-one` — guarded durable Clinical One status, mapping
  registry, full/incremental/reprocess runs, retry, history, and
  administrator-only mapping/schedule control.
- `/api/users` — administrator-only local account list, creation, profile/role
  updates, activation/deactivation, and password reset; hard deletion is absent.
- `/api/auth/change-password` — authenticated self-service password change with
  mandatory reauthentication and session revocation.

Every group is also exposed beneath `/api/v1`. OpenAPI is available when
`ENABLE_API_DOCS=true`.

Request bodies, parameters, roles, response examples, and errors are documented
in the [API reference](docs/API_REFERENCE.md).

## Testing

### Unit and build verification

Static verification does not require `.env`; the Prisma validation helper uses a
non-connecting placeholder URL when no runtime database URL is present. Docker and
runtime commands still require a valid local `.env`.

```powershell
npm ci
npm --prefix web ci
npm run db:generate
npm run lint:check
npm run verify:all
npm audit --omit=dev
npm --prefix web audit --omit=dev
```

`npm ci` generates Prisma Client through `postinstall`, and `npm run verify`
regenerates it through `preverify`; the explicit command above keeps the clean
Windows setup sequence visible and independently repeatable.

`npm run verify:all` runs the backend Jest suites, the environment-helper tests,
the frozen OpenAPI/authorization drift gate, repository and configuration
security checks, the NestJS production build, Prisma validation, frontend
Vitest suites, TypeScript build, and the Vite production bundle. Validation uses
`npm run lint:check` so it never rewrites source files.

Run the complete Batch 8B source qualification with:

```powershell
npm run verify:batch8b
```

After the local Docker stack is healthy, run its live synthetic business
acceptance with:

```powershell
npm run dev:up
npm run dev:verify
npm run stage1:uat
```

This local UAT uses `samples/stage1-business-uat.csv`, never loads Clinical One
credentials, and writes only a sanitized ignored report under
`reports/stage1-business-uat/`.

### Phase 6 backend Release Candidate gate

The complete Windows/Docker backend freeze command is:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_backend_rc.ps1
```

It runs source verification, dependency audits, the primary PostgreSQL and
worker E2E path, the extended regression pack, all five runtime role policies,
fixed response signatures, security headers/invalid inputs, a bounded read-only
performance baseline, and the isolated Clinical One fixture E2E path.

After its PR is reviewed and merged, run the same command with
`-CreatePackage` from a clean `main` matching `origin/main`. The `release/`
directory will receive a Git-only source ZIP, SHA-256 sidecar, and qualification
manifest. See `docs/PHASE6_BACKEND_FREEZE_RC.md` for promotion rules.

### GitHub CI

`.github/workflows/ci.yml` runs two independent jobs for pushes to `main` and
pull requests:

1. dependency installation, lint, backend/web tests, production builds, Prisma
   validation, and complete dependency audits;
2. a clean Docker/PostgreSQL deployment, exact migration and seed verification,
   repeat-safety and restart checks, Filter/extended E2E, five-role runtime
   authorization, ten-journey Stage 1 business acceptance,
   response/security/performance gates, isolated Clinical One fixture E2E, and
   final service-health verification.

The second job always removes its isolated CI volumes after completion. It does
not target or delete a developer's named volumes.

### Complete Docker integration verification

The lower-level Phase 3 command builds the stack, waits for container health,
checks one-shot initialization and all migrations, then runs a non-clinical
async-import plus saved-filter lifecycle smoke path. It preserves named volumes
and leaves the stack running for inspection:

```powershell
.\scripts\verify_docker_stack.ps1
```

This lower-level verifier writes smoke-test records to the selected database.
Use it only when those retained records are intentional. For the complete
pytest regression pack, use the isolated command below instead of adding
`-RunExtendedTests` to a persistent developer stack.

If this verifier reports a PostgreSQL `P1000` or password-authentication
failure after a new `.env` is generated, an older named database volume is
still using its original password. The verifier now prints the exact volume
name and two explicit recovery paths: restore the matching previous `.env` to
preserve the database, or manually recreate only that volume when it contains
disposable local test data. It never removes a volume automatically.

Run the isolated synthetic Clinical One pipeline against real PostgreSQL with:

```powershell
pwsh -NoProfile -File scripts/verify_clinical_one_docker.ps1
```

This uses a separate Compose project and fixture-only override, verifies mapping
selection, full, incremental, reprocess, retry/history shape, scheduled,
deduplication, cursor, lease, projection, and health behaviour, then removes
only its isolated containers and volumes unless `-KeepStack` is used.

### API smoke test only

With the stack healthy:

```powershell
.\scripts\smoke_test.ps1
```

### Extended API regression pack

```powershell
.\zero2_extended_test_pack\run_isolated_tests.ps1
```

The isolated helper creates a unique Compose project, PostgreSQL volume, upload
volume, API port, and web port. It runs the smoke and extended API regression
packs, then removes only that generated project and its volumes, including on a
test failure. The normal developer database and running Clinical One stack are
not selected.

`run_extended_tests.ps1` remains the lower-level HTTP test runner. It refuses
an unconfirmed persistent database by default; `-AllowPersistentDatabase` is
reserved for an explicitly disposable external test database.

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
docker compose exec api npm run db:verify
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
docker compose logs --tail 200 worker
```

Stop without deleting containers:

```powershell
docker compose stop
```

Remove containers/network while preserving the named database and upload volumes:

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
6. retain the Batch 8G application rate limits, privacy-minimized logs, bounded
   metrics and fixed local alerts; add an approved central platform only if the
   deployment becomes multi-process or organisation-hosted;
7. define backup encryption, retention, and restore testing;
8. do not expose PostgreSQL directly to the public network.

The API rejects missing, short, known-placeholder JWT secrets and wildcard
credentialed CORS.

## Current acceptance boundary

- The Clinical One API source is implemented, and the approved test-tenant
  Stage A/B read-only probes completed successfully. Batch 7H records the
  business approvals and publishes evidence-backed mapping `v4`, using source
  repeat sequence only. A real Batch 7I run completed safely but observed no
  subjects in its bounded event window, so it remains incomplete rather than
  being treated as PASS. Batch 7K adds a separately scoped approved-subject
  component UAT without advancing the incremental cursor. Batch 7J adds strict PASS
  report validation, immutable acceptance records, and independent
  control-plane/worker gates; no real acceptance record is fabricated. Batch 7
  customer decision authorizes FULL, INCREMENTAL, REPROCESS, and automatic
  incremental TEST operations plus administrator-only direct source identity
  fields. A validated real v6 PASS acceptance and external Docker secret are
  still required before activation; the checked-in base remains disabled and
  production sync remains unapproved.
- `insertedRows` and `updatedRows` are source-event counters, not distinct
  subject counters.

## Explicit current-scope exclusions

The following are not missing Batch 8A work and must not be reintroduced from
historical planning material without a new approved scope decision:

- final Stage 2 clinical rules (the existing read-only `stage2-draft-v1` is an
  extensibility foundation only);
- Stage 3 follow-up monitoring;
- SSO or external identity-provider integration;
- organisation-owned production hosting/platform operations;
- another visual redesign of the accepted current UI.

The machine-readable boundary and evidence map live in
`contracts/product-scope.v1.json` and
`contracts/requirements-traceability.v1.json`.

## Troubleshooting

### API rejects `JWT_SECRET`

Create `.env` and replace the example value with a random secret of at least 32
characters. The example placeholder is intentionally rejected.

### Readiness returns `503`

Readiness checks PostgreSQL and the upload directory. Check both initializers,
PostgreSQL, and API logs:

```powershell
docker compose ps --all
docker compose logs --tail 200 db storage-init migrate api
```

### Full-system health returns `503`

If `/api/health/ready` succeeds but `/api/health/system` fails, the worker has
not registered a fresh heartbeat. Check `docker compose ps worker` and
`docker compose logs --tail 200 worker`. A processing worker remains healthy
because its runtime heartbeat is independent of job progress updates.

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

The API only enqueues work. Confirm that the `worker` service is running and
poll `/api/import/batches/:id` or `/api/jobs/:jobId`. A stopped worker leaves
the job safely pending; a crashed worker lease is recovered after the configured
stale interval.

## License and data

The package is marked `UNLICENSED`. It contains source code and non-clinical
test fixtures only. Do not add real Clinical One exports or restored database
files to a commit or release archive.
