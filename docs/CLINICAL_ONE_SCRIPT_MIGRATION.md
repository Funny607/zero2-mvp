# Clinical One script migration and compatibility

Status: current `main` compatibility repair
Effective date: 12 August 2026

This document replaces copied terminal blocks and historical activation names
with the supported script entry points in the current repository. The scripts
do not contain a credential, Acceptance ID, Subject Number, database dump, or
local report.

## Supported entry points

| Earlier command or purpose | Current command | Current behaviour |
| --- | --- | --- |
| Pasted PowerShell block that manually stops API/worker, updates PostgreSQL, and assembles Compose files | `scripts/enable-clinical-one-manual-ui-sync.ps1` | Delegates to the validated all-subject TEST activation. It starts no run and keeps the durable automatic schedule disabled. |
| `enable-clinical-one-manual-test-sync.ps1` | Same filename, compatibility wrapper | Delegates to `enable-clinical-one-all-subject-test-sync.ps1`. The old Subject parameter no longer narrows the runtime and a warning is printed before the all-subject acknowledgement. |
| `enable-clinical-one-live-demo.ps1` | Same filename, legacy-name wrapper | Uses the same current all-subject activation; it no longer runs Full Sync or enables scheduling automatically. |
| Either old disable script | `scripts/disable-clinical-one-sync.ps1` | Restores the explicit fail-closed override and disables the durable database schedule without deleting data or credentials. |
| Historical Stage B probe runner | `scripts/run-clinical-one-stage-b.ps1` | Requires a valid existing `.env`, defaults to the current v6 mapping, accepts an optional external credential path, and restores all pre-existing process variables. |
| One approved Subject verification | `scripts/run-clinical-one-approved-subject-uat.ps1` | Runs the bounded REPROCESS UAT and restores the disabled runtime. It is not an activation script. |
| Destructive all-subject test with cleanup | `scripts/run-clinical-one-all-subject-full-test.ps1` | Test-only workflow; removes the Subject data it creates and preserves filter configuration. |
| Persistent all-subject Full Sync | `scripts/run-clinical-one-all-subject-full-persistent.ps1` | Retains synchronized Subjects for UI inspection. |

The simplest Windows entry point remains `CLINICAL_ONE_SYNC_CONTROL.bat`.

## Manual UI activation

From PowerShell 7 in the repository root:

```powershell
.\scripts\enable-clinical-one-manual-ui-sync.ps1
```

The activation performs these checks before the enabled API and worker are
started:

1. `.env` exists and Docker Desktop is running;
2. an exact two-key external `clinical_one.json` is found and validated;
3. a valid v6 TEST Acceptance record is selected;
4. production authorization remains false;
5. API and worker are stopped while the durable TEST schedule is set to
   disabled;
6. activation is refused when an existing Clinical One run is active;
7. both rebuilt containers are verified as API/test/v6/all-subject and
   schedule-disabled.

No Full, Incremental, or Reprocess job is created by activation. Start a manual
job from the Synchronisation page only after activation succeeds.

Disable it with:

```powershell
.\scripts\disable-clinical-one-manual-ui-sync.ps1
```

The disable operation retains Subjects, snapshots, projections, filters,
saved views, Audit records, Background jobs, Acceptance records, and the
external/runtime credential file.

## Credential resolution

When `-CredentialPath` is omitted, the current activation checks only bounded
exact candidates. It reads process variables and their corresponding values in
the local `.env`, followed by the documented project/parent/runtime-secret
locations. It never recursively scans a drive. A valid credential file
contains exactly `clientId` and `clientSecret`; neither value is printed.

If a valid source is found inside the repository, it is copied to
`..\zero2-runtime-secrets\clinical_one.json` and a warning instructs the
operator to remove the in-repository source. The copied file and `.env` are
ignored by Git, but every staged change must still be inspected before push.

## Attached historical failure

The recorded `UnknownDependenciesException` for `JobsController` and
`EntityLogService` came from an image built before the worker dependency fix.
Current `main` includes that fix. Rebuild the current source before retrying:

```powershell
npm ci
npm --prefix web ci
npm run dev:up
npm run dev:verify
```

The later Subject-reset backup refusal was a safe consequence of the unhealthy
worker. The reset changed no rows. Do not bypass its mandatory backup and do
not delete the PostgreSQL volume. After the current stack is healthy, run the
reset preview again before using `-Execute`.

## Repository safety

Never stage or upload:

- `.env` or `.env.*` other than `.env.example`;
- `clinical_one.json`, client IDs, client secrets, or tokens;
- local UAT Acceptance JSON records;
- `reports/`, database backups, uploads, raw Clinical One exports, or real
  Subject evidence;
- `node_modules/`, `dist/`, Playwright output, or Docker volumes.

The compatibility scripts never run `docker compose down --volumes`, never
delete the database, and never enable production synchronization.
