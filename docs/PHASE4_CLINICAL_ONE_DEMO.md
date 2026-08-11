# Phase 4 — Clinical One demo integration

Release: `2.7.0-clinical-one-demo`

Status: backend demo complete; real ZERO2 Sandbox verification is intentionally
pending credentials and tenant approval. Stage 5 is outside this phase.

## Delivered scope

- OAuth client-credentials client with token caching, refresh skew, exact host
  allowlists, request timeouts, bounded retry, and normalized failures.
- Immutable JSON mapping registry with validation, SHA-256 fingerprints,
  version selection, context matching, activation blockers, persistence, and
  audit history.
- `FULL`, `INCREMENTAL`, and `REPROCESS` execution semantics.
- Manual runs plus database-coordinated scheduled incremental runs.
- Durable background jobs, attempts, heartbeats, stale recovery, study/mode
  cursor lease, and bounded retry.
- Full-window/mapping-aware enqueue deduplication.
- Sanitized current snapshots and idempotent Stage 1 projection.
- Durable run history, counters, cursor metadata, attempts, and per-attempt safe
  error records.
- Dedicated run retry and exact-window reprocess actions.
- Deterministic multi-subject fixture source and isolated Docker/PostgreSQL E2E
  acceptance script.

No client ID, client secret, access token, real subject identifier, raw Oracle
payload, or real clinical value is checked in or returned by the control API.

## Execution contract

| Execution | Discovery window | Cursor on success | Intended use |
| --- | --- | --- | --- |
| `FULL` | Server-owned study start through current time, split into dated API windows of at most 31 days | Establish/advance | Initial load or deliberate complete refresh |
| `INCREMENTAL` | Last successful cursor minus overlap through current server UTC second | Advance only after complete success | Manual or scheduled routine sync |
| `REPROCESS` | Explicit finite timezone-aware window | Never change | Replay a historical window under the selected mapping |

The study-start-to-current window persisted for a full run is also its
operational audit and deduplication range. The adapter sends that range to
Oracle as adjacent bounded requests. A full run is repeated with a new `FULL`
request; the run-level reprocess action accepts only prior finite
incremental/reprocess windows.

## Idempotency and recovery

The durable job key includes execution, source, study, mode, complete source
window, and mapping version. The same request reuses one job identity. A
study/mode lease prevents concurrent source processing even if two workers
race. The incremental cursor changes only after every discovered subject has
been loaded, persisted, and projected successfully.

Each failed job attempt enters the existing retry policy. Authorized monitors
can explicitly retry a failed Clinical One run without receiving generic import
management permission. Reprocess creates a new durable job for the old window
under the currently selected mapping and preserves the current cursor.

## Error-data contract

`ClinicalOneSyncErrorRecord` contains only:

- run and attempt ownership;
- failure phase;
- uppercase normalized error code;
- retryability flag;
- timestamp;
- optional SHA-256 subject reference.

Database constraints reject invalid attempt numbers, codes, and non-hashed
subject references. Raw subject IDs, exception messages, URLs, query strings,
request/response bodies, tokens, credentials, and clinical values are not
persisted in this table.

## Demo source

`FIXTURE` mode is prohibited in production and performs no network request. It
returns three fixed synthetic ZERO2-style subjects, exercises snapshot
checksums and Stage 1 projection, and remains deterministic across runs so full,
incremental, deduplication, scheduled, and reprocess assertions are repeatable.

The real `API` adapter is compiled but fail-closed. It requires all of:

1. `C1_API_SYNC_ENABLED=true`;
2. a registered `PUBLISHED` mapping with no blockers;
3. matching study/mode across configuration, mapping, and client;
4. complete credential/endpoint configuration;
5. exact authentication/API host allowlists.

Readiness inspection does not load a secret or make a network request.

## Control API

All routes are available beneath `/api` and `/api/v1`.

| Method | Route | Permission |
| --- | --- | --- |
| `GET` | `/sync/clinical-one/status` | `sync:read` |
| `GET` | `/sync/clinical-one/runs` | `sync:read` |
| `GET` | `/sync/clinical-one/runs/:id` | `sync:read` |
| `POST` | `/sync/clinical-one/runs` | `sync:trigger` |
| `POST` | `/sync/clinical-one/runs/:id/retry` | `sync:trigger` |
| `POST` | `/sync/clinical-one/runs/:id/reprocess` | `sync:trigger` |
| `GET` | `/sync/clinical-one/mappings` | `sync:read` |
| `GET` | `/sync/clinical-one/mappings/:version` | `sync:read` |
| `PATCH` | `/sync/clinical-one/mapping` | `sync:manage` |
| `PATCH` | `/sync/clinical-one/schedule` | `sync:manage` |

`ADMIN` has read/trigger/manage. `NCC_MONITOR` has read/trigger. Mapping and
schedule mutation remain administrator-only.

## Local verification

Repository checks:

```powershell
npm.cmd ci
npm.cmd run db:generate
npm.cmd run lint:check
npm.cmd test -- --runInBand
npm.cmd run test:foundation
npm.cmd run build
npm.cmd run db:validate
npm.cmd run verify:web
```

Real PostgreSQL and full fixture-to-dashboard path:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_clinical_one_docker.ps1
```

The E2E path applies migrations, validates the immutable mapping registry,
selects the mapping, runs full and incremental synchronization, reads run
attempts/errors, verifies Stage 1 projection, reprocesses a finite window,
checks deduplication/cursor isolation, and completes one scheduled run.

Current non-Docker verification result: 64 backend Jest suites (319 tests), 22
foundation/infrastructure tests, 5 frontend Vitest suites (11 tests), backend
and frontend production builds, ESLint, Prisma generation/schema validation,
and OpenAPI checks all pass. Both production-only and complete npm audit runs
for the backend and frontend report zero known vulnerabilities.

## Sandbox completion gate

When approved Sandbox access is available, complete these steps without
committing the credentials:

1. confirm the authentication URL, API URL, allowlisted hosts, client ID,
   client secret, study ID, mode, and approved read-only probe subject/window;
2. place secrets only in the approved deployment secret store or local ignored
   `.env`;
3. run the read-only contract probe and compare Events, selected-items, form
   association, repeat, verification, and study-version response shapes;
4. resolve documented/tenant enum differences such as the new-subject event;
5. update a new immutable mapping version, validate its fingerprint, and obtain
   mapping/business approval before setting it to `PUBLISHED`;
6. enable the API gate only in the Sandbox deployment and execute full,
   incremental, retry/failure, scheduled, deduplication, and reprocess tests;
7. record sanitized acceptance evidence and return the gate to disabled until
   production approval exists.

The current demo does not claim live tenant compatibility until those checks
pass.

## Explicit exclusions

This phase does not implement or change SSO/OIDC, account lifecycle, session
policy, production secret infrastructure, backups, disaster recovery, central
logging/monitoring, rate limits, production security approval, hosting, or
deployment ownership. Those are Stage 5 responsibilities assigned elsewhere.

It also does not finalize Stage 2 business rules or add write-back to Clinical
One. The integration is read-only.

## Public contract references

- Oracle Clinical One, **Get a token for authentication**:
  <https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/get-token-auth.html>
- Oracle Clinical One, **Get all events for all subjects**:
  <https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v1.0-studies-studyid-mode-subjects-events-get.html>
- Oracle Clinical One, **Get selected items for a subject (v2)**:
  <https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v2.0-studies-studyid-mode-dataelements-subjects-subjectid-items-get.html>
- Oracle Clinical One, **Get form associations (v3)**:
  <https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v3.0-studies-studyid-mode-subject-subjectid-event-eventid-dataelements-formassociations-get.html>
