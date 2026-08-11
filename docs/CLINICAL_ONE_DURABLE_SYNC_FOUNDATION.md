# Clinical One durable sync foundation

Status: implemented with synthetic fixtures and a fail-closed API source
adapter. The API source is wired but disabled by default, and fixture jobs are
rejected when `NODE_ENV=production`.

## What this batch adds

- `C1_INCREMENTAL_SYNC` as a first-class `BackgroundJobType`.
- One durable sync run for each background job.
- Explicit `FULL`, `INCREMENTAL`, and `REPROCESS` execution modes.
- One cursor per Clinical One study and mode.
- A renewable study/mode lease to prevent overlapping workers from processing the same source concurrently.
- An independent heartbeat that renews both the job heartbeat and cursor lease while source discovery or one subject request is still running.
- One current, sanitized snapshot per Clinical One subject.
- Typed, mapped observations that replace the previous observation set atomically.
- Idempotent projection from each sanitized snapshot into the existing Subject,
  MonitoringValue, Stage 1 field, and status models.
- Fixture and disabled-by-default API-source dispatch through the existing `BackgroundJob`, `JobAttempt`, retry, stale recovery, and heartbeat architecture.
- Safe run counters and per-attempt error records without raw Oracle response
  storage.

The old `SyncJob` and `SyncLog` tables remain only for backward compatibility. New Clinical One development does not use them.

## Durable flow

1. `JobQueueService.enqueueClinicalOneSync` creates or reuses an execution-aware, full-window deduplicated background job and its `ClinicalOneSyncRun`.
2. The worker claims the job through the existing `FOR UPDATE SKIP LOCKED` queue.
3. The handler validates the non-sensitive job payload.
4. It acquires a renewable lease on the `{studyId, mode}` cursor.
5. An incremental run skips a window already covered by the cursor. A full run
   performs server-owned, bounded event discovery from the configured study
   start and establishes a new cursor. A
   reprocess run always reloads its finite requested window and never advances
   or regresses that cursor.
6. Otherwise, the selected source discovers subject IDs. Fixture mode returns
   synthetic IDs. An enabled and published API configuration requests the
   new-subject, data-change, and visit-complete event categories. IDs returned
   by multiple categories are deduplicated while preserving discovery order.
7. The handler loads one pre-sanitized subject snapshot at a time while the independent heartbeat remains active.
8. Each subject snapshot is checksummed and stored transactionally.
9. When the checksum changes, all old observations for that snapshot are deleted and the new set is inserted in the same transaction.
10. Every snapshot is projected into the local subject and Stage 1 models in a
    separate atomic transaction, including unchanged snapshots during retry.
11. The incremental cursor advances after a successful full or incremental
    execution only when every subject snapshot/projection succeeds and the
    lease is still owned by the job.
12. Any source, validation, persistence, projection, heartbeat, or lease failure
    leaves the previous cursor unchanged and enters the existing worker retry
    path.

## Data retention rules

`ClinicalOneSubjectSnapshot` stores only identity and operational fields needed to connect a snapshot to later projections:

- Clinical One subject ID;
- subject and screening numbers;
- site ID;
- study version;
- subject state and safe timestamps;
- checksum, capture time, and last successful run relationship.

`ClinicalOneSnapshotObservation` stores mapped typed values. It does not have a
raw JSON column and does not preserve `itemR`, `itemF`, or `itemD` together. The
versioned mapping layer chooses the approved representation before persistence.

`ClinicalOneSyncErrorRecord` stores only a normalized phase/error code,
attempt, retryability, and optional SHA-256 subject reference. It never stores
the raw subject identifier, Oracle request/response body, or clinical values.

The persistence layer currently enforces these privacy rules:

- DOB and gender field keys are rejected.
- oncologist, email, postcode, and patient-state fields require `PRESENT_BOOLEAN`.
- JSON values are rejected in this foundation batch.
- only one typed value column can be populated for a present observation;
- a cleared observation has `isPresent=false` and no stored value;
- manual NSC values and historical override rows are never deleted or updated
  by snapshot persistence; only NSC participates in the current projection.

## Idempotency and recovery

- Enqueue deduplication identifies execution mode, source, study, mode, full window, and mapping version.
- Full discovery divides the server-owned study range into adjacent API windows
  no longer than 31 days. Each chunk sends the new-subject,
  `DataElement_Change`, and `Visit_Complete` event types as separate dated
  Oracle requests, then deduplicates subject IDs across every chunk. If the
  ZERO2 tenant rejects configured `Enrolled` with its validation response, the
  composite discovery path tries the documented `New` and `Screened` request
  filters. The exact configured event remains available to the contract probe.
- Repeating a completed incremental window does not reload its source.
- A reprocess execution reloads an old window under a new mapping version without moving the incremental cursor.
- Repeating an overlapping older window cannot move a newer cursor backwards.
- Repeating the same subject snapshot updates capture metadata but does not rewrite observations.
- A changed or empty snapshot replaces the old observation set, so cleared Clinical One values do not survive accidentally.
- A projection replaces only mapped C1/derived monitoring values; manual NSC is
  preserved and retains precedence, while legacy override rows remain stored
  but are ignored.
- A failed projection is retried even when the already-persisted snapshot is
  checksum-identical.
- Worker failure and stale-job recovery release any owned cursor lease.
- A failed run can be retried through the dedicated sync-run endpoint. Retry
  authorization is checked by job type; Clinical One jobs require
  `SYNC_TRIGGER`, so an NCC monitor who can initiate a run can also retry it.

## Control plane

Manual full/incremental/reprocess APIs, persistent automatic scheduling, an
administrator UI, and an isolated Docker/PostgreSQL fixture acceptance path are
now implemented in `CLINICAL_ONE_SYNC_CONTROL_PLANE.md`. The legacy mock
`/sync/refresh`, `/sync/jobs`, and `/sync/logs` routes have been retired.

## Deliberately not included yet

- no connection to or test against the Oracle tenant;
- no authorization to activate the API source;
- no Sandbox credential or access-token validation;
- no Stage 2 projection from the new snapshots;
- no Stage 5 SSO, production security, backup, monitoring, or deployment work.

The draft Stage 1 ID mapping and pure mapping engine are documented in
[Clinical One Stage 1 versioned mapping](./CLINICAL_ONE_STAGE1_MAPPING.md). The
runtime composition and activation barriers are documented in
[Clinical One API source adapter](./CLINICAL_ONE_API_SOURCE_ADAPTER.md).
Stage 1 subject linkage and projection are documented in
[Clinical One snapshot to Stage 1 projection](./CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md).
The sync API, mapping registry, run history, retry, reprocess, and scheduler are
documented in the control-plane handoff.

## Verification

Run:

```bash
npm run db:generate
DATABASE_URL=postgresql://zero2:zero2_password@localhost:5432/zero2_dashboard?schema=public npm run verify
```

The unit tests cover:

- payload validation;
- full/incremental/reprocess payloads and cursor semantics;
- fixture production guards plus the API feature gate and draft-mapping guard;
- enqueue and worker dispatch;
- full-window enqueue deduplication;
- token-free per-subject fixture loading and duplicate discovery removal;
- mocked API event discovery, exact item/visit allowlists, client reuse, mapping
  context enforcement, and pre-persistence privacy transforms;
- study/mode lease acquisition, renewal, loss, and release;
- independent renewal during a slow discovery request;
- already-covered windows;
- cursor advance only on success;
- cursor non-regression;
- atomic observation replacement and clearing;
- checksum idempotency;
- privacy-field rejection and presence-only transforms;
- manual-value isolation;
- identity conflict handling, C1-ID precedence, and safe creation/linking;
- stale C1-value clearing plus manual NSC precedence and legacy override
  isolation;
- unchanged-snapshot reprojection and cursor protection;
- sanitized per-attempt errors when discovery, snapshot, persistence,
  projection, heartbeat, or the overall run fails.

The migration SQL could not be applied to a live PostgreSQL instance in the
current workspace because Docker and PostgreSQL client binaries are unavailable
here. Prisma schema formatting, client generation, schema validation,
TypeScript build, module dependency injection, ESLint, and unit tests are still
performed. Apply all committed migrations through the normal project Docker
acceptance path before merge.
