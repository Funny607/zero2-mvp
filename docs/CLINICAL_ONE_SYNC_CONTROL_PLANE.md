# Clinical One synchronization control plane

Release: Batch 7 closure

Status: implementation complete with deterministic fixture acceptance and a
guarded real TEST-tenant path.
Batch 7H publishes approved immutable mapping `v4`. Batch 7I adds a bounded,
one-time TEST-tenant UAT orchestrator. Batch 7J adds an immutable UAT evidence
acceptance gate. The normal runtime remains fail-closed because no real PASS
report or acceptance exists here, the default still selects draft `v1`, and
the API and schedule gates remain false.

## Delivered flow

The worker path is now operable end to end:

1. an authorised administrator or NCC monitor queues a full, incremental, or
   reprocess run; only an administrator can select a mapping version or change
   the persistent automatic schedule;
2. the request creates a durable `C1_INCREMENTAL_SYNC` background job and
   `ClinicalOneSyncRun`;
3. the existing worker lease and retry system claims the job;
4. the fixture or guarded API adapter discovers subjects and creates sanitized
   subject snapshots;
5. every snapshot is projected into Subject, MonitoringValue, Stage 1 field,
   status, and dashboard models;
6. a successful full or incremental run advances the cursor and releases its
   lease; reprocess never changes the cursor;
7. every failed attempt can retain only a safe phase, normalized error code,
   retryability flag, and optional one-way subject reference;
8. the API exposes safe configuration, mapping metadata, cursor, run counters,
   schedule, attempts, errors, retry, and reprocess controls.

Reprocess executions never advance or regress the incremental cursor. The
snapshot and projection rules remain those documented in
`CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md`.

## API

Read routes require `sync:read`, manual runs require `sync:trigger`, and
schedule changes require `sync:manage`. Administrators have all three;
NCC monitors have read and trigger permissions. Routes are available under
both `/api` and `/api/v1`:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/sync/clinical-one/status` | Read the sanitized profile, readiness, cursor, active run, and latest runs |
| `GET` | `/sync/clinical-one/runs` | List durable runs with filters and pagination |
| `GET` | `/sync/clinical-one/runs/:id` | Read one run with job attempts and safe error records |
| `POST` | `/sync/clinical-one/runs` | Queue a full, server-window incremental, or explicit reprocess run |
| `POST` | `/sync/clinical-one/runs/:id/retry` | Retry the failed background job for one run |
| `POST` | `/sync/clinical-one/runs/:id/reprocess` | Reprocess the exact finite window of a prior incremental/reprocess run |
| `GET` | `/sync/clinical-one/mappings` | List safe metadata and fingerprints for registered immutable mappings |
| `GET` | `/sync/clinical-one/mappings/:mappingVersion` | Read one mapping's safe metadata |
| `PATCH` | `/sync/clinical-one/mapping` | Select the mapping version used by new jobs |
| `PATCH` | `/sync/clinical-one/schedule` | Enable/disable and configure the persistent automatic schedule |

Full request:

```json
{ "execution": "FULL" }
```

Full discovery sends separate `Enrolled` (or the configured new-subject event),
`DataElement_Change`, and `Visit_Complete` requests for adjacent dated windows
from `C1_SYNC_FULL_START_UTC` to the run's server time, then deduplicates the
returned subject IDs. `C1_SYNC_FULL_WINDOW_MINUTES` is capped at 31 days to
match Oracle's documented month-sized query use case. If `Enrolled` receives
the ZERO2 validation response, composite discovery tries the documented `New`
and `Screened` request filters. A successful full run establishes the
incremental cursor. A full run is repeated with another `FULL` request, not
through the finite-window reprocess action.

Incremental request:

```json
{ "execution": "INCREMENTAL" }
```

The server chooses the window. It starts at the last successful cursor minus
the configured overlap, or at the initial lookback when no cursor exists, and
ends at the current server UTC second. A client cannot inject an incremental
window.

Reprocess request:

```json
{
  "execution": "REPROCESS",
  "windowStart": "2026-08-04T00:00:00.000Z",
  "windowEnd": "2026-08-04T01:00:00.000Z"
}
```

Both timestamps are required, start must precede end, and the deployment limit
defaults to 31 days. An identical request reuses the same durable job identity.
The `runs/:id/reprocess` action creates the same request from a prior finite
window under the currently selected mapping version.

Mapping selection request:

```json
{ "mappingVersion": "zero2-test-stage1-1.0.0.37-v1" }
```

Mapping files are immutable inputs. The registry returns only non-secret
metadata, activation blockers, source/field counts, and a SHA-256 fingerprint.
Selection is rejected while another sync is active and is audited. Selection
does not override the API or schedule gates and therefore cannot enable the
real API by itself. Selecting a draft mapping also remains blocked at execution
time.

Schedule request:

```json
{
  "enabled": true,
  "intervalMinutes": 60,
  "overlapSeconds": 60,
  "initialLookbackMinutes": 60
}
```

Schedule changes are audited. Enabling is rejected unless the selected source
is currently runnable. A database compare-and-update claims each due slot, so
multiple workers cannot enqueue the same scheduled slot. The study/mode cursor
lease remains the second concurrency boundary during execution.

## Fail-closed readiness

Fixture runs are allowed only outside production. A normal API run requires all
of:

- `C1_API_SYNC_ENABLED=true`;
- a registered `PUBLISHED` mapping with no activation blockers;
- a selected immutable Batch 7J UAT acceptance ID whose canonical SHA-256
  matches `C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT`;
- matching study and mode in the control profile, mapping, and client;
- a complete valid client configuration and exact host allowlists.

The customer-authorised acceptance schema permits manual FULL, INCREMENTAL,
and REPROCESS plus scheduled INCREMENTAL in the ZERO2 TEST tenant on exact v6.
Production remains unapproved. The control plane checks each operation before
queueing, and the API source adapter independently repeats the acceptance check
before credential loading.

The status endpoint may read non-secret mapping metadata, but it does not return
or test credentials and does not make a network request. The worker repeats all
activation checks before loading credentials. Safe reason codes are shown in
the UI when a source is blocked.

Publication is not activation. Batch 7H deliberately leaves the selected
mapping on `v1`, `C1_API_SYNC_ENABLED=false`, and
`C1_SYNC_SCHEDULE_ENABLED=false`. Batch 7I temporarily overrides these only in
the API and worker containers for one acknowledged bounded run, then recreates
them from the base Compose file. Successful UAT, acceptance-record creation,
and explicit activation remain separate decisions.
`docker-compose.c1-all-subject-test.yml` is the current explicit TEST activation
profile. It mounts the external credential JSON as a Docker secret, pins the
accepted record/fingerprint, selects v6, and boots with scheduling false. The
activation script starts no synchronization and never enables the persisted
schedule. FULL, INCREMENTAL, REPROCESS, and schedule changes remain deliberate
authorised UI/API operations.

## Persistent configuration

`ClinicalOneSyncConfiguration` stores only non-secret operational settings:
study, mode, source, mapping version, interval, overlap, initial lookback, next
slot, latest scheduler result, and the user who changed the schedule. Client ID,
client secret, and token are never persisted in this table. The normal runtime
accepts either a complete environment pair or an exact two-key external JSON
file, never both. The guarded Docker profile uses a read-only secret at
`/run/secrets/clinical_one.json`.

The project is intentionally a single ZERO2 study/mode control plane. The
`C1_SYNC_*` environment values select that profile. Schedule values from the
environment are initial defaults; subsequent authorised UI/API changes persist
in PostgreSQL.

`ClinicalOneSyncErrorRecord` stores only run ownership, attempt number, phase,
normalized code, retryability, timestamp, and an optional SHA-256 subject
reference. It never stores the raw Clinical One identifier, request/response
body, clinical value, URL query, credential, or token.

## UI

The backend contract supports a permission-controlled **Clinical One sync**
page with:

- source, mapping state, feature gate, and explicit readiness reasons;
- last successful cursor and active lease state;
- current run progress and safe error code;
- full, incremental, retry, and finite-window reprocess actions visible to
  roles with the corresponding RBAC permission; submission remains enforced by
  the API readiness and acceptance checks;
- immutable mapping registry/selection metadata;
- automatic schedule configuration;
- durable run history, subject/snapshot counters, and links to job attempts.

No credentials, tokens, or arbitrary raw Oracle responses are rendered. The
separate administrator identity tab intentionally renders the fixed
customer-authorised direct source field allowlist.

The schedule API, environment parser, database constraint, and both UI pages
accept only the approved 10, 30, or 60 minute intervals.

## Customer-authorised all-subject TEST activation

After a real v6 normal-incremental or approved-subject `PASS` report has been
accepted, run:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\enable-clinical-one-manual-ui-sync.ps1 -AcceptanceId <acceptance-id>
```

The script validates the immutable acceptance record, checks that the
credential file is outside the repository, refreshes the base stack, refuses
activation while another TEST sync is active, disables the durable schedule,
and mounts the file as a Docker secret for the all-subject TEST runtime. It
never starts a sync or prints credential or subject values. To remove the
secret mount, disable the schedule, and restore the base gates:

```powershell
.\scripts\disable-clinical-one-manual-ui-sync.ps1
```

See `docs/CLINICAL_ONE_SCRIPT_MIGRATION.md` for the current and compatibility
entry points.

## Docker/PostgreSQL acceptance

The isolated acceptance stack uses `docker-compose.c1-e2e.yml` to switch only
the API and worker to non-production `FIXTURE` mode. It never enables the API
source. On Windows PowerShell:

```powershell
Copy-Item .env.example .env
# Replace JWT_SECRET and, if changed, pass the same demo password below.
pwsh -NoProfile -File scripts/verify_clinical_one_docker.ps1
```

The script builds an isolated Compose project, applies every migration to real
PostgreSQL, seeds the required fields/users, and verifies:

- manual trigger to durable queue and worker completion;
- deterministic multi-subject fixture discovery, sanitized snapshots, and
  Stage 1 dashboard projection;
- full and incremental cursor advance plus lease release;
- reprocess cursor isolation and exact-window deduplication;
- mapping registry and selection;
- run details, attempts, and safe error-record shape;
- automatic schedule claim and completion;
- API, worker, database, and web health after the workflow.

Unless `-KeepStack` is supplied, only the explicitly named isolated E2E
containers and volumes are removed afterward. The current coding workspace did
not contain Docker, so this host-level acceptance command must still be run on
a Docker-capable machine; all unit, contract, schema, lint, and production build
checks remain runnable without it.
