# Sprint 2 — Batch 2: durable ingestion and worker foundation

Baseline: Sprint 2 batch 1 commit `2882f6e`.

## Outcome

Clinical One CSV upload is now a durable, asynchronous workflow. The API
persists the upload and queues database state; a separate worker claims and
processes the job. Restarting the API no longer loses accepted imports.

## Implemented

- Replaced in-memory upload buffers with disk-backed Multer storage under
  `UPLOAD_DIR` and a shared Docker volume.
- Recorded original filename, safe storage key, MIME type, byte size, SHA-256,
  creator, and creation time in `StoredFile`.
- Created persistent `BackgroundJob` and `JobAttempt` records with progress,
  attempt count, heartbeat/lease, retry timing, and bounded error text.
- Added the separate `worker.ts` entry point and `worker` Compose service.
- Added atomic PostgreSQL job claiming with `FOR UPDATE SKIP LOCKED` so more
  workers can be added without double-claiming a job.
- Added exponential retry for unexpected worker failures, manual retry for
  failed/cancelled jobs, and recovery of expired worker leases.
- Replaced whole-file CSV parsing in the worker path with a streaming parser
  that still detects the Clinical One report preamble and preserves logical
  source row numbers.
- Added bounded cross-subject concurrency while preserving strict row order
  within each subject.
- Preserved the accepted long-form replay and Stage 1 projection: all rows for
  a subject are ingested before its projection is recalculated.
- Added `RawEventObservation` so every import records which deduplicated raw
  event was observed at which source row, including repeat imports.
- Removed synchronous HTTP processing. Upload returns `202`; callers poll the
  batch or job API.
- Added cleanup for a persisted upload when validation or enqueueing rejects
  the request, preventing invalid queries from leaving orphaned files.

No Sprint 1 mapping, status priority, or approved manual-write rule was
intentionally changed.

## Request flow

```mermaid
sequenceDiagram
  participant Client
  participant API
  participant DB as PostgreSQL
  participant Files as Upload volume
  participant Worker
  Client->>API: POST CSV
  API->>Files: Persist and hash
  API->>DB: Create file, job, batch
  API-->>Client: 202 batchId + jobId
  Worker->>DB: Atomically claim job
  Worker->>Files: Stream CSV
  Worker->>DB: Rows, lineage, projection, progress
  Client->>API: Poll batch/job
  API-->>Client: Terminal status
```

## API contract

- `POST /api/import/baseline` returns `202 Accepted` and a `PENDING` batch.
- `GET /api/import/batches/:id` returns batch, job/attempt, and file metadata.
- `GET /api/jobs` filters/paginates durable jobs.
- `GET /api/jobs/:id` returns progress and attempt history.
- `POST /api/jobs/:id/retry` accepts only `FAILED` or `CANCELLED` jobs and
  creates an audit entry.
- The same routes are available under `/api/v1`.
- `?mode=sync` is deliberately rejected. `?mode=async` is optional.

The job API never exposes `storageKey`, absolute paths, or uploaded file
contents. Import errors may contain source-row material and remain restricted
to `import:manage` users.

## Database migration

Apply `20260721020000_sprint2_batch2_durable_jobs` after the batch 1 migration.
It adds:

- enum values `RETRY_WAIT` and `CANCELLED`;
- enum `BackgroundJobType` with `IMPORT_CSV`;
- `StoredFile`, `BackgroundJob`, `JobAttempt`, and `RawEventObservation`;
- nullable `storedFileId` and `jobId` links on existing `ImportBatch` rows;
- indexes and foreign keys used by claiming, polling, lineage, and cleanup.

The migration is additive. Existing raw events and import batches are retained;
observation lineage starts with imports processed after this migration.

## Runtime configuration

| Variable | Default | Constraint/purpose |
| --- | --- | --- |
| `UPLOAD_DIR` | `data/uploads` | Persisted upload root; filesystem root is rejected |
| `WORKER_POLL_MS` | `1000` | `250..60000` ms |
| `JOB_STALE_AFTER_SECONDS` | `300` | `30..86400` seconds |
| `JOB_MAX_ATTEMPTS` | `3` | `1..10` |
| `JOB_RETRY_DELAY_SECONDS` | `10` | Base retry delay, `1..3600` seconds |
| `IMPORT_TRANSACTION_TIMEOUT_MS` | `600000` | Atomic CSV write/projection timeout, `30000..3600000` ms |

API and worker must use the same database and `UPLOAD_DIR`. Docker Compose
enforces this with the `zero2_uploads` named volume.

## Deployment and verification

```powershell
Copy-Item .env.example .env
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose logs --tail 200 migrate api worker
```

The `migrate` service applies committed migrations and runs the idempotent seed
once. API and worker start only after it completes successfully.

Repository verification:

```powershell
npm ci
npm run lint
npm run verify
npm audit --omit=dev
```

At this handoff, 23 Jest suites (68 tests), lint, Prisma validation, the
production build, Python syntax checks, Compose YAML topology checks, and the
npm dependency audit pass locally. Docker/PostgreSQL binaries were not
available in the packaging environment, so a real migration plus the supplied
real-data extended Docker UAT still need to run on a Docker-capable machine
before this batch is accepted for deployment.

## Operational boundaries

- A malformed file is accepted at the transport layer if it has a `.csv`
  filename; parsing then finishes the job/batch as `FAILED` with error records.
- Row-level data errors produce `PARTIAL_SUCCESS` when other rows succeed.
- Domain/data failures are terminal; unexpected infrastructure failures use
  automatic retry.
- Uploaded files are retained for retry and traceability. Production archival,
  encryption, retention, and deletion schedules must follow the final project
  rules and are not automated in this batch.
- Scheduled Clinical One synchronization is not part of batch 2.
