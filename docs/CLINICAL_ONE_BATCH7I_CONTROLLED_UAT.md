# Clinical One Batch 7I controlled test-tenant UAT

Date: 8 August 2026

Status: runner implemented and locally verified without tenant access. The
controlled Clinical One TEST-tenant run must be executed on the approved local
Windows/Docker environment. This development workspace did not call Clinical
One and did not read a credential file.

## Scope

Batch 7I adds a one-time operator-controlled path from the published immutable
Stage 1 mapping to the existing durable synchronization pipeline:

- `docker-compose.c1-uat.yml` temporarily enables the API source for only the
  `api` and `worker` containers;
- `scripts/run-clinical-one-stage1-uat.ts` performs preflight, one bounded
  manual incremental run, evidence checks, and unconditional cleanup;
- `scripts/run-clinical-one-stage1-uat.ps1` supplies the external credential
  path and acknowledgement only to the child process;
- `src/clinical-one/clinical-one-uat-report.ts` emits a privacy-safe report;
- the Dashboard summary now includes successful durable
  `ClinicalOneSyncRun.finishedAt`, in addition to legacy syncs and imports.

The UI layout and normal checked-in runtime defaults are unchanged.

## Safety boundary

The normal `.env` must remain fail-closed:

```text
C1_API_SYNC_ENABLED=false
C1_SYNC_SCHEDULE_ENABLED=false
C1_SYNC_MAPPING_VERSION=zero2-test-stage1-1.0.0.37-v1
CLINICAL_ONE_CLIENT_ID=
CLINICAL_ONE_CLIENT_SECRET=
```

The runner refuses to start unless all of the following are true:

- the acknowledgement is exact;
- `.env` is `development` or `test`, bound to loopback, and configured for the
  ZERO2 TEST study/mode;
- credentials and their path are absent from `.env`;
- an already-running local `db`, `api`, and `worker` stack is healthy;
- the base API gate and persistent automatic schedule are disabled;
- no Clinical One run or cursor lease is active;
- no background job is pending, running, or waiting to retry;
- the healthy API and worker are rebuilt from the current source under the
  base fail-closed environment before API contract preflight, so an older
  Docker image cannot be mistaken for a Clinical One contract failure;
- immutable `v4` is `PUBLISHED`, has the exact reviewed SHA-256 fingerprint,
  and has no activation blockers;
- any existing cursor is recent enough to keep the new incremental window
  within the requested bound.

During UAT, automatic scheduling remains disabled, the mapping is selected as
`v4`, job attempts are limited to one, and the HTTP client has one bounded
retry. Daily status recalculation is also paused in the temporary worker so the
evidence run is isolated. The default discovery window is ten minutes and can
never exceed 60 minutes through this runner.

This is not a schema-only probe. A successful run writes sanitized snapshots,
Stage 1 projections, status, cursor, job history, and audit history into the
local ZERO2 test database. It never writes back to Clinical One.

## External credential file

Keep the credential file outside the repository, at the path already agreed:

```text
C:\Users\Lu\Downloads\clinical_one.json
```

Its exact JSON shape is:

```json
{
  "clientId": "<Clinical One client ID>",
  "clientSecret": "<Clinical One client secret>"
}
```

Only those two keys are accepted. The loader rejects a symlink, an in-repository
file, an oversized file, invalid JSON, extra keys, empty values, or conflicting
environment credentials. Do not paste the two values into PowerShell, `.env`,
source code, test output, Git, or a message.

## Preparation

Run these commands from PowerShell in the fixed local repository:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
npm run verify:all
npm run dev:verify
```

If the local Docker stack has not been created yet, first create a valid local
development `.env` and start it:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
npm run dev:setup
npm run dev:up
```

`dev:setup` does not overwrite an existing `.env`. If validation reports that
an existing file is still production-oriented or contains placeholders, edit
only the reported non-secret local settings and re-run `npm run dev:verify`.
Do not delete an existing database volume to fix an environment error.

## Run the controlled UAT

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\run-clinical-one-stage1-uat.ps1
```

The script asks for this exact acknowledgement:

```text
RUN_ZERO2_TEST_UAT
```

Typing anything else makes no runtime change. To use a different narrow
window or credential location:

```powershell
.\scripts\run-clinical-one-stage1-uat.ps1 `
  -CredentialPath "C:\approved-private-path\clinical_one.json" `
  -WindowMinutes 10 `
  -TimeoutSeconds 600
```

The command performs these operations in order:

1. validates the safe base configuration and external credential source;
2. checks the existing local stack, rebuilds only API and worker from the
   current source under the base fail-closed environment, then validates the
   persistent control-plane state;
3. records Dashboard totals before the run;
4. keeps scheduling off, sets overlap to zero, and selects published `v4`;
5. recreates only API and worker with the temporary UAT override;
6. queues exactly one manual `INCREMENTAL` run and waits for a terminal result;
7. validates counters, attempt/error count, cursor commit, Dashboard last-sync
   time, and required audit actions;
8. recreates API and worker from the base Compose file, restores the previous
   mapping and schedule timings with the schedule disabled, verifies that
   container credentials are gone, and restores process environment values;
9. prints one sanitized JSON report and writes the same report to a unique,
   non-overwriting file under `reports/clinical-one-uat` (ignored by Git).

Pressing `Ctrl+C` requests the same cleanup path. Do not close Docker Desktop or
force-kill PowerShell while cleanup is running.

## Report outcomes

`overall` has one of three values:

- `PASS`: at least one subject was discovered and the full persistence plus
  Stage 1 projection path was observed; all validation and cleanup checks pass.
- `INCOMPLETE_NO_SUBJECTS`: the API run and cleanup succeeded, but the bounded
  window contained no subject events. This is safe but is not full UAT evidence.
- `FAILED`: a preflight, runtime, data-chain, audit, Dashboard, or cleanup check
  failed.

The report contains only mapping identity, a one-way run reference, aggregate
counts, window duration, Dashboard aggregates, check results, safe phase/code,
and cleanup booleans. It excludes credentials, tokens, raw request/response
bodies, URLs with queries, raw run/job IDs, subject IDs/numbers, site IDs, and
clinical values.

Common fail-closed results:

- `EXISTING_LOCAL_STACK_NOT_HEALTHY`: run `npm run dev:verify` and fix the
  reported local service issue first.
- `LOCAL_NON_PRODUCTION_ENVIRONMENT_REQUIRED`: this runner is restricted to a
  local development/test stack.
- `CREDENTIAL_*`: correct the external file location or exact two-key schema;
  never paste the secret into the terminal output.
- `CURSOR_OUTSIDE_UAT_WINDOW`: an old cursor would make the incremental window
  broader than approved. Do not reset the database or cursor; return the safe
  report for a separately reviewed recovery plan.
- `C1_CONTRACT_INVALID`, `C1_HTTP_*`, or another `C1_*` code: the worker rejected
  the tenant response or request safely. Return only the sanitized report.

## Cleanup verification and recovery

For every complete result, all cleanup values should be `true`:

```text
apiGateDisabled
scheduleDisabled
mappingRestored
containerCredentialsRemoved
processCredentialsRestored
```

If any cleanup value is false, do not launch another Clinical One run. Confirm
that `.env` still has the five fail-closed values shown above, then recreate the
base API and worker without the UAT override:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
docker compose -f docker-compose.yml up --detach --no-deps --force-recreate api worker
npm run dev:verify
```

This recovery does not delete the database or upload volumes. Because the API
gate is false, a persisted `v4` selection alone cannot reach Clinical One. Send
the sanitized report back before changing the mapping, cursor, schedule, or
database manually.

## Next step

Return the complete sanitized JSON report only. The PowerShell wrapper prints
the exact saved report path after cleanup. Do not send the credential
file, client ID, client secret, access token, subject number/ID, raw Clinical
One response, container logs, or database dump.

- If the result is `PASS`, follow
  `CLINICAL_ONE_BATCH7J_UAT_ACCEPTANCE_GATE.md` to validate and record UAT
  acceptance. This still does not enable API sync, production, or scheduling.
- If the result is `INCOMPLETE_NO_SUBJECTS`, choose an approved narrow period
  known to contain test events and rerun after reviewing cursor safety.
- If the result is `FAILED`, Batch 7J should fix the specific sanitized contract
  or local integration code and repeat this same controlled UAT.

Site display mapping, Stage 2 approval, SSO, production secrets, hosting,
backup/restore, monitoring, and organization security/privacy approval remain
separate work.
