# Sprint 2 — Batch 6: deployment integration and acceptance hardening

Baseline: Sprint 2 batch 5 commit `498ec5e`.

## Outcome

Batch 6 closes the six-batch backend/middleware plan. PostgreSQL migrations,
idempotent seed data, persisted uploads, NestJS API, durable worker, Stage 1,
configuration middleware, and the Stage 2 draft read model now have one
Docker startup graph and one repeatable acceptance command.

This batch does not implement a frontend or production Clinical One sync.

## Runtime worker health

Migration `20260721060000_sprint2_batch6_runtime_health` adds
`WorkerHeartbeat`. A worker registers one stable instance (the Docker hostname
unless `WORKER_INSTANCE_ID` is set) and a process-specific ownership token. It
records:

- application version, host, process, and start time;
- `STARTING`, `IDLE`, `PROCESSING`, or `STOPPED` state;
- the current background-job ID while processing;
- an idle/processing heartbeat independent of job progress;
- graceful stop time.

The ownership token prevents an old process from overwriting the heartbeat of
its replacement; a process that loses ownership stops after its current job.
Stale or explicitly stopped rows are never counted as active.
Rows are operational state, not clinical data, and may remain as diagnostic
history after an ungraceful stop.

The worker now wakes immediately from its idle poll when receiving `SIGTERM`
or `SIGINT`. While processing a job it finishes that job before closing. Docker
allows up to ten minutes before forcing termination; the existing durable job
lease remains the recovery path after a host-level kill.

## Health contracts

All routes remain available under both `/api` and `/api/v1`:

- `GET /health/live` checks only that the API process can serve HTTP;
- `GET /health/ready` requires PostgreSQL and a readable/writable upload
  directory;
- `GET /health/system` additionally requires at least one fresh active worker
  heartbeat.

`/health/system` returns `503` with component states when degraded. It exposes
only the active-worker count, not hostnames, process IDs, job IDs, or secrets.
The API container healthcheck uses readiness; the separate worker container
healthcheck verifies the heartbeat belonging to its own instance.

Defaults are a five-second heartbeat and a twenty-second freshness window.
Configuration rejects a freshness window shorter than two heartbeat intervals.

## Docker integration

The final Compose graph is:

```text
db (healthy) -> migrate (exit 0) -> api / worker
storage-init (exit 0) -----------> api / worker
```

`storage-init` runs as root only long enough to repair ownership on the named
upload volume. This supports upgrades from earlier batches whose containers
wrote files as root. API, worker, migration, and seed processes use the image's
unprivileged `node` user. PostgreSQL is still not published to a host port.

`.dockerignore` now excludes `.env`, archives, database backups, Python caches,
and common Clinical One export names before the Docker build context is sent.
The example Docker environment uses `NODE_ENV=production`; API documentation
remains explicit through `ENABLE_API_DOCS`.

## Acceptance scripts

`scripts/smoke_test.ps1` now checks the entire normal middleware path:

1. liveness, readiness, and full-system health;
2. JWT login and current `ADMIN` identity;
3. dashboard summary and seeded active filter profile;
4. persisted asynchronous CSV submission;
5. worker completion and zero failed sample rows;
6. durable job and attempt history;
7. Stage 1 projection and Stage 2 read-only response;
8. full-system health after background work.

`scripts/verify_docker_stack.ps1` wraps deployment around that path. It checks
the Compose model, waits for health, verifies both one-shot containers exited
zero, runs `prisma migrate status`, executes the smoke test, and confirms the
services stayed healthy. On failure it prints the latest logs. It never invokes
`docker compose down -v`.

## Exact Docker UAT

From a fresh extraction in PowerShell 7:

```powershell
Copy-Item .env.example .env
```

Replace `JWT_SECRET` with a random value of at least 32 characters. If the
PostgreSQL password is changed, update both `POSTGRES_PASSWORD` and the
URL-encoded password in `DATABASE_URL`.

Run the complete batch 6 path:

```powershell
.\scripts\verify_docker_stack.ps1
```

Run it with the full Python regression pack:

```powershell
.\scripts\verify_docker_stack.ps1 -RunExtendedTests
```

Expected completion line:

```text
ZERO2 Sprint 2 batch 6 Docker verification passed.
```

The test imports only `samples/baseline-import-sample.csv`. It writes
non-clinical sample subjects and should be run against a test database/volume.

For a clean-volume migration test without touching an existing environment,
use a distinct Compose project name:

```powershell
$env:COMPOSE_PROJECT_NAME = "zero2-batch6-uat"
.\scripts\verify_docker_stack.ps1 -RunExtendedTests -StopAfter
Remove-Item Env:COMPOSE_PROJECT_NAME
```

`-StopAfter` removes containers and the project network but deliberately keeps
named volumes. Delete test volumes only after inspecting the project name and
confirming they contain no required data.

## Local verification

With `DATABASE_URL` set to any syntactically valid PostgreSQL URL:

```powershell
npm ci
npm run db:generate
npm run lint
npm test -- --runInBand
npm run build
npm run db:validate
npm audit --omit=dev
```

Python syntax can be checked without a deployed API:

```powershell
py -3 -m compileall -q .\zero2_extended_test_pack\tests .\scripts
```

At handoff, 38 Jest suites and 125 tests pass locally, along with the
production build. The authoring environment has no Docker CLI, so the supplied
Docker UAT must be executed on the user's Docker-capable machine; it is not
reported as passed in this handoff.

## Deferred work

- UI implementation and UI acceptance;
- final project confirmation of Stage 2's 18 source fields and 8 logical rules;
- production Clinical One OAuth/incremental automatic sync (optional batch 7);
- centralized metrics/log aggregation, CI/CD, scheduled encrypted backups, and
  formal long-term archive policy;
- final production account provisioning, TLS ingress, secret management, rate
  limiting, and infrastructure-specific alerts.
