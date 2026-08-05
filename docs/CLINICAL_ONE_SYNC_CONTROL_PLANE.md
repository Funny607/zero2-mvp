# Clinical One synchronization control plane

Release: `2.5.0-stage1-backend`

Status: implemented with a synthetic fixture acceptance path. The real API
source remains disabled and the checked-in ZERO2 Stage 1 mapping remains
`DRAFT`. No tenant credentials or subject data were used.

## Delivered flow

The worker path is now operable end to end:

1. an authorised administrator or NCC monitor queues an incremental/reprocess
   run; only an administrator can change the persistent automatic schedule;
2. the request creates a durable `C1_INCREMENTAL_SYNC` background job and
   `ClinicalOneSyncRun`;
3. the existing worker lease and retry system claims the job;
4. the fixture or guarded API adapter discovers subjects and creates sanitized
   subject snapshots;
5. every snapshot is projected into Subject, MonitoringValue, Stage 1 field,
   status, and dashboard models;
6. a successful incremental run advances the cursor and releases its lease;
7. the control page displays the safe configuration, cursor, run counters,
   schedule, progress, and sanitized failure codes.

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
| `POST` | `/sync/clinical-one/runs` | Queue a server-window incremental run or explicit reprocess run |
| `PATCH` | `/sync/clinical-one/schedule` | Enable/disable and configure the persistent automatic schedule |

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

Fixture runs are allowed only outside production. API runs require all of:

- `C1_API_SYNC_ENABLED=true`;
- a registered `PUBLISHED` mapping with no activation blockers;
- matching study and mode in the control profile, mapping, and client;
- a complete valid client configuration and exact host allowlists.

The status endpoint may read non-secret mapping metadata, but it does not return
or test credentials and does not make a network request. The worker repeats all
activation checks before loading credentials. Safe reason codes are shown in
the UI when a source is blocked.

## Persistent configuration

`ClinicalOneSyncConfiguration` stores only non-secret operational settings:
study, mode, source, mapping version, interval, overlap, initial lookback, next
slot, latest scheduler result, and the user who changed the schedule. Client ID,
client secret, token, URLs, scopes, and host allowlists remain deployment
secrets/environment configuration.

The project is intentionally a single ZERO2 study/mode control plane. The
`C1_SYNC_*` environment values select that profile. Schedule values from the
environment are initial defaults; subsequent authorised UI/API changes persist
in PostgreSQL.

## UI

Administrators receive a permission-controlled **Clinical One sync** page with:

- source, mapping state, feature gate, and explicit readiness reasons;
- last successful cursor and active lease state;
- current run progress and safe error code;
- incremental and reprocess actions;
- automatic schedule configuration;
- durable run history, subject/snapshot counters, and links to job attempts.

No credentials, tokens, raw Oracle responses, or disallowed patient values are
rendered.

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
- fixture discovery, sanitized snapshot, and Stage 1 dashboard projection;
- incremental cursor advance and lease release;
- reprocess cursor isolation and exact-window deduplication;
- automatic schedule claim and completion;
- API, worker, database, and web health after the workflow.

Unless `-KeepStack` is supplied, only the explicitly named isolated E2E
containers and volumes are removed afterward. The current coding workspace did
not contain Docker, so this host-level acceptance command must still be run on
a Docker-capable machine; all unit, contract, schema, lint, and production build
checks remain runnable without it.
