# ZERO2 completed feature status

Status date: 11 August 2026
Application version: `2.8.0-rc.1`

This is the customer-facing inventory of functionality completed in the current
source. Every item below is implemented and represented by current code and
automated verification. Configuration-protected functions are identified as
such; planning-only work is not included.

## Access and administration

- **Delivered — local authentication:** JWT login, verified session restore,
  bounded expiry and database-backed session revocation.
- **Delivered — role enforcement:** permission-aware API routes, navigation and
  actions for `ADMIN`, `NCC_MONITOR`, `READ_ONLY`, `DATA_MANAGER` and `AUDITOR`.
- **Delivered — local user lifecycle:** administrators can list, search, create,
  edit, activate, deactivate and reset local users. Temporary passwords require
  replacement, and the last active administrator is protected.

## Dashboard and subject monitoring

- **Delivered — Stage 1 overview:** monitoring totals, workload, status and
  data-freshness views.
- **Delivered — subject monitoring matrix:** search, filters, sorting,
  pagination, central-review work queue and status columns.
- **Delivered — subject detail:** Stage 1 monitoring values, calculated status,
  due dates, source provenance and audit history.
- **Delivered — controlled local update:** NSC Assignment with serialized
  writes and audit history.
- **Delivered — administrator source view:** read-only Clinical One identity,
  contact, MRN, hospital and care-team source fields with restricted access.

## Filters, saved views, import and export

- **Delivered — filter profiles:** create, validate, activate, roll back and
  export versioned filter profiles.
- **Delivered — profile deletion:** administrators can delete profiles created
  through the UI or API; seeded profiles remain protected.
- **Delivered — personal saved views:** owner-scoped saved filters with active
  version pinning, rebase and optimistic revision control.
- **Delivered — subject exports:** safe current-result, selected-result and
  matching-result CSV export.
- **Delivered — Subject Data import:** disk-streamed CSV parsing, asynchronous
  durable jobs, row-level outcome tracking and repeat-import deduplication.

## Clinical One synchronization

- **Delivered, configuration protected — API ingestion:** read-only Clinical
  One TEST discovery and subject loading with durable snapshots and Stage 1
  projection.
- **Delivered, configuration protected — operations:** manual Full,
  Incremental and Reprocess synchronization with durable job/run history,
  retries, safe error records and cursor protection.
- **Delivered, configuration protected — schedule control:** 10, 30 and 60
  minute automatic synchronization intervals with API-side validation and
  database-coordinated worker claims.
- **Delivered, configuration protected — all-subject control:** Windows BAT and
  PowerShell enable/disable controls. Enabling queues no run and keeps automatic
  scheduling disabled until deliberately changed.
- **Delivered, configuration protected — runtime credentials:** administrator
  entry, removal and bounded exact-path discovery for Clinical One client ID and
  secret. Secrets are not returned, logged or copied into audit snapshots.
- **Verified locally — persistent all-subject Full Sync:** API discovery,
  PostgreSQL persistence, Stage 1 projection and UI display completed as one
  end-to-end TEST path.

## Audit, jobs and operations

- **Delivered — clickable Audit details:** open an Audit row, inspect redacted
  metadata, deliberately reveal protected snapshots and review the related log.
- **Delivered — Audit logs:** list the virtual log folder, open a structured log
  in the UI or download it.
- **Delivered — Background job details:** inspect progress, attempts, safe error
  information and related structured logs.
- **Delivered — job logs:** list, open and download logs generated from durable
  PostgreSQL job records.
- **Delivered — operational safeguards:** login and authenticated-write rate
  limits, privacy-minimized request telemetry, bounded aggregates, fixed alert
  codes and administrator operational status.
- **Delivered — local operations:** Docker deployment verification, backup,
  isolated restore verification, diagnostics and bounded service-log tools.

## Verification baseline

- 500 backend Jest tests passed.
- 100 foundation and contract tests passed.
- 51 frontend Vitest tests across 5 files passed.
- Backend and frontend production builds passed.
- ESLint, security, Prisma and frozen-contract validation passed.
- The frozen API contains 87 operations and 87 authorization policies.
- The database baseline contains 17 committed Prisma migrations.
