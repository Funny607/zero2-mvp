# Batch 8D — safe single-host local operations

Batch 8D is an optional operational extension for the actual ZERO2 development
environment: Windows 11, PowerShell, Docker Desktop Compose v2, PostgreSQL 16,
and loopback-only single-host access. It does not expand the approved Stage 1
business scope and does not claim organisation production-platform approval.

The executable contract is `contracts/local-operations.v1.json`. Validate it
without Docker using:

```powershell
npm run ops:check
npm run verify:batch8d
```

## Safety boundary

- Backups must be written outside the Git repository. The default is
  `../zero2-backups`.
- A backup is classified `SENSITIVE_LOCAL_BACKUP`; its database dump and upload
  archive may contain clinical information.
- `.env`, `../clinical_one.json`, access tokens, and credentials are never added
  to a backup.
- API, worker, and web containers are stopped while the database and upload
  archive are captured, then the same services are restarted and re-verified.
- Completed backups are never removed by the tool. Retention deletion remains a
  manual, separately approved operator action.
- Restore verification creates a random new PostgreSQL database and a random
  new Docker volume. It never replaces the active database or upload volume.
- Only those two tool-created temporary resources are removed after the check.
- No PowerShell entry point runs `docker compose down -v` or deletes an existing
  application volume.
- Preflight is deployment-profile aware. Development and UAT retain the
  fail-closed Clinical One API and schedule gates. The customer profile enables
  the released API capability, but requires the initial schedule and every
  UAT/demo/test gate to remain disabled and forbids credentials in `.env`.

## Bounded logs

All six Compose services use Docker's `json-file` driver with defaults of 10 MB
per file and five retained files. The local `.env` may change these within the
validated limits:

```text
DOCKER_LOG_MAX_SIZE=10m
DOCKER_LOG_MAX_FILES=5
```

This is local disk protection, not central log aggregation, monitoring, or an
organisation incident-response system.

## First deployment

The deployment wrapper generates a private `.env` only if one is absent,
validates the Batch 8D and release contracts, checks the selected deployment
profile, builds the Compose stack, waits for health, and writes a sanitized
diagnostic report.

```powershell
.\scripts\deploy_product.ps1
```

## Preflight and diagnostics

```powershell
npm run ops:preflight
npm run ops:diagnostics
```

Preflight checks Node, Docker Engine, Compose v2, the Compose model, free disk
space, loopback binding, log limits and deployment-profile safety. Development
and UAT require disabled Clinical One gates. Customer deployment requires the
API capability enabled, the schedule stopped, all UAT/demo gates disabled, and
the administrator-managed external secret volume. It reports only a safe
credential storage state, never credential values.

Diagnostics records service status/health, free bytes and deployment-profile
control states. It does not include service logs, environment values, subjects,
tokens, or credentials. Reports are written under ignored
`reports/local-operations/`.

## Backup

```powershell
.\scripts\backup_product.ps1
```

or:

```powershell
npm run ops:backup -- --output "..\zero2-backups"
```

Each uniquely named directory contains:

- `database.dump`: PostgreSQL custom-format dump without owner or privilege
  statements;
- `uploads.tar`: upload-volume POSIX tar archive;
- `manifest.json`: version, consistency declarations, artifact sizes and exact
  SHA-256 hashes, with no credential or subject identifiers.

A partial directory is removed only if its own creation fails. A completed
backup is retained even if the subsequent service restart requires attention.

## Isolated restore verification

Use the `manifest.json` created by a backup:

```powershell
.\scripts\restore_product.ps1 `
  -ManifestPath "C:\Users\Lu\Downloads\zero2-backups\zero2-backup-...\manifest.json"
```

The verifier checks manifest schema, artifact sizes and hashes, rejects absolute
or traversal archive paths, restores the dump into a random new database, runs
the full `npm run db:verify` invariant check against that database, restores the
upload archive into a random new volume, compares its inventory, and removes
both temporary targets. The active stack data is unchanged.

This command deliberately does not perform an in-place recovery. A real
cutover must be a separately approved operation after a passing isolated report
and confirmation of the organisation's retention and recovery policy.

## Full backup/restore acceptance

```powershell
.\scripts\test_backup_restore.ps1
```

or:

```powershell
npm run ops:backup-restore:test -- --output "..\zero2-backups"
```

CI executes the same workflow against synthetic data and writes its sanitized
report outside the repository. The retained backup remains sensitive even when
the report is sanitized.

## Current-source update

After replacing or pulling the reviewed source, run:

```powershell
.\scripts\update_product.ps1
```

The wrapper requires the exact confirmation
`UPDATE_ZERO2_LOCAL_STACK`, validates the existing stack, creates an external
backup, and only then builds images and applies committed migrations. It never
pulls arbitrary code and never attempts an automatic destructive rollback. If
the update fails, the existing volumes and completed backup remain available.

## Complete deployment verification

```powershell
.\scripts\verify_product_deployment.ps1 -RunBackupRestoreTest
```

This now runs the inherited Batch 8G qualification, Batch 8D operations
contract, preflight, live stack verification, diagnostics, and the isolated
backup/restore path.

## Explicit exclusions

Batch 8D does not implement TLS termination, organisation hosting approval,
central metrics/log aggregation or alert delivery, automated backup deletion,
in-place volume replacement, SSO, Stage 2 final rules, Stage 3, or Clinical One
write-back. Real Clinical One normal-incremental acceptance remains the separate
external evidence gate recorded by Batch 7.

Batch 8G adds only bounded per-process application aggregates, fixed local alert
codes, and privacy-minimized access records. It does not change this exclusion
of central or organisation-owned operations.
