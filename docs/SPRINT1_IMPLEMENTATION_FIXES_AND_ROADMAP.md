# Sprint 1 Backend Implementation, Fixes, and Improvement Roadmap

> Historical baseline only. Later approved Stage 1 decisions supersede the
> due-date override and hide/restore write workflows described below. The
> current supported subject write is NSC Assignment only; see `README.md`,
> `CLIENT_FEEDBACK_CHANGES.md`, and `CODE_AUDIT_HANDOFF.md`.

Release baseline: `1.6.3-sprint1-backend-only`
Documentation revision: 17 July 2026

## 1. Purpose and scope

This document describes what is implemented in the ZERO2 Sprint 1 backend,
the defects corrected while converting the prototype into an acceptance
candidate, and the recommended direction after Sprint 1.

The accepted package is deliberately backend-only. It contains the NestJS API,
PostgreSQL schema, Prisma migrations, Clinical One CSV ingestion, monitoring
rules, audit history, export, and automated tests. The React/Nginx interface
created during an earlier experiment is not part of this baseline.

The supported Sprint 1 ingestion path is a complete Clinical One long-form CSV
export. The production Clinical One OAuth/API integration is not implemented;
the existing sync endpoints are a mock/test seam only.

## 2. Implemented system

### 2.1 Runtime and deployment

- NestJS 11 API running on Node.js 22.
- PostgreSQL 16 with Prisma 5.22.
- Docker Compose deployment containing `api` and `db` services.
- Three committed, ordered Prisma migrations.
- Automatic migration and seed execution when the API container starts.
- Public liveness and database-aware readiness endpoints.
- PostgreSQL data stored in a named Docker volume and not exposed on a host
  port.

### 2.2 Authentication and authorization

- Email/password login using bcrypt password hashes.
- Signed JWT bearer tokens with a configurable bounded lifetime.
- Global authentication guard with explicit public health/login routes.
- Role authorization for `ADMIN`, `NCC_MONITOR`, and `READ_ONLY`.
- Administrator-only import and import-history endpoints.
- Monitor/administrator-only NSC, due-date override, hide, and restore actions.
- Read-only access to subject, dashboard, analytics, export, and audit APIs for
  authenticated users.

### 2.3 Clinical One import

- Clinical One long-form CSV parsing, including report preamble/header
  detection.
- UTF-8 BOM handling and correct quoted/multiline CSV parsing.
- Subject ID, Screening Number, Subject Number, Site, event time, visit, form,
  question, change type, user, and raw row persistence.
- Reconstruction of the current state from `CREATED`, `UPDATED`, `REMOVED`,
  and `CLEARED` history.
- Repeating-section association for consent, patient events, cohort, tumour,
  and germline records.
- Per-subject source-order preservation with up to four subjects processed in
  parallel.
- Asynchronous default import and synchronous test mode.
- Import batches, row-level errors, terminal status, and completion time.
- Stable source-row SHA-256 deduplication for idempotent repeat imports.
- 100 MiB upload limit, one file part, no extra form fields, and CSV-only
  format enforcement.

### 2.4 Stage 1 projection and status engine

The backend projects the approved Tracker-facing fields from the current C1
snapshot. This includes:

- registration monitoring;
- main and germline consent type, monitoring state, and delegation;
- privacy-safe presence flags for oncologist, oncologist email, state/country,
  and postcode;
- patient-event monitoring and cohort at registration;
- confirmed and central-review cohort;
- tumour and germline collection/link states;
- final sample receipt, sample comments, essential documents, G&PS status,
  and diagnosis-visit visibility;
- exact Central Review Comments and Sent for Central Review fields;
- dashboard-managed NSC Assignment;
- derived Central Review Due Date, with approved override support.

The status engine calculates field states, missing/pending/complete/overdue
counters, overall status, and traffic light. The default due date is 14
calendar days after registration. A subject becomes overdue only after the due
date has fully passed in the `Australia/Sydney` business timezone.

Effective value precedence is:

1. active approved override;
2. dashboard manual value;
3. current Clinical One value;
4. derived default.

### 2.5 Subject and reporting APIs

- Subject search by ZERO ID, C1 Subject ID, Screening Number, site, visible
  monitoring text, and NSC.
- Independent filters for site, overall status, traffic light, NSC, and hidden
  state.
- Validated bounded pagination and safe allow-listed sorting.
- Subject detail with one de-duplicated effective-field collection and a
  field-by-field status summary.
- Dashboard totals and most recent successful import/sync timestamp.
- Analytics grouped by status, traffic light, and site.
- Complete filtered CSV export rather than a single 100-row page.
- UTF-8 BOM, correct CSV quoting, and spreadsheet-formula neutralisation.
- Privacy-sensitive values excluded from subject responses and exports; only
  boolean presence flags are exposed.

### 2.6 Controlled writes and audit

- Only NSC Assignment is manually editable.
- Only Central Review Due Date can be overridden.
- Subjects can be hidden and restored without deletion.
- Strict boolean and date parsing prevents ambiguous writes.
- Business write, status recalculation, and audit entry are committed in one
  Prisma transaction.
- Subject `updatedAt` reflects monitoring, manual, and override changes.
- Subject-specific and global audit-history endpoints are available.

## 3. Major problems corrected

### 3.1 Incorrect comment mapping

The prototype treated any label containing `comment` or `note` as the NCC/NSC
comment. In the supplied real export this would have promoted pathology notes,
treatment comments, and unrelated free text.

The final mapper uses an exact visit/form/question rule for `Central review
comments`. Real-data validation found one approved comment value and zero
values linked to a wrong source question.

### 3.2 Missing subject identities and incorrect sites

Only Subject Number was originally persisted. The corrected import also stores
C1 Subject ID and Screening Number, enabling stable matching and searches.
Site codes are derived from coded source values or the subject/screening
identifier, so the supplied Adelaide spelling variant resolves to `Z08`
instead of creating a duplicate logical site.

### 3.3 Unsafe and ambiguous date handling

Dates are now validated rather than passed directly to JavaScript's permissive
date parser. Invalid calendar dates such as `2026-02-31` are rejected. API
timestamps require an explicit timezone, while supported import formats are
parsed deterministically.

An earlier XLS/XLSX experiment depended on an unpatched SheetJS package. The
final Sprint 1 package removes that dependency and accepts the actual project
source format: Clinical One CSV.

### 3.4 Duplicate raw events on repeat import

The prototype calculated a row hash but did not persist or constrain it. The
final schema stores `sourceRowHash` with a unique constraint and upserts raw
events by that hash. A full second import therefore updates the batch outcome
without duplicating subjects, monitoring values, or raw events.

### 3.5 No migration baseline and destructive seed behaviour

The prototype relied on `prisma db push` and reset default passwords during
every start. The final package contains three production migrations and uses
`prisma migrate deploy`. Seed now creates demo accounts when absent but does
not overwrite an existing password on restart.

### 3.6 Incomplete list contract

The subject list previously omitted NSC and Tracker fields and lacked the
required filters. The corrected response includes ZERO/C1/screening
identifiers, site, NSC, due date, Stage 1 fields, status, traffic light,
counters, and effective update/sync timestamps. Site, status, traffic-light,
NSC, hidden-state, sorting, pagination, and invalid-query handling are covered.

### 3.7 Boolean, timestamp, and last-sync defects

- The string `"false"` no longer becomes `true` through JavaScript truthiness.
- NSC and override writes advance the effective subject update time.
- Dashboard Last Sync compares completed imports and sync jobs and selects the
  newest timestamp.
- The due-date boundary no longer turns red at the beginning of the due day.

### 3.8 Partial writes without matching audit history

NSC changes, due-date overrides, subject visibility, status recalculation, and
audit creation now execute transactionally. A failed step cannot leave a
business change without its audit record or deactivate an old override without
creating its replacement.

### 3.9 Long-form ordering and repeating-section defects

Rows for the same subject are replayed serially in source order before one
Stage 1 projection is committed. Different subjects may run concurrently. This
removes races where an older event could overwrite a newer event and correctly
associates fields within repeating sections.

### 3.10 Multipart upload regression

The initial Multer/Busboy limit treated the legal multipart file as exceeding
the parts limit and returned `400 Too many parts`. Version 1.6.2/1.6.3 allows
the one expected file part while still rejecting additional files and form
fields. A regression test protects this contract.

### 3.11 Test and Windows runner defects

- Jest is configured for TypeScript and tests current services rather than
  removed prototype classes.
- Export tests validate the Tracker-facing headers.
- The PowerShell extended-test runner creates a project-local virtual
  environment and pytest temporary directory, avoiding locked Windows profile
  directories.
- Dependency versions were upgraded and audited; the final verified dependency
  graph reported zero known npm vulnerabilities at acceptance time.

## 4. Acceptance result

The final clean-machine UAT demonstrated:

- healthy Docker API and PostgreSQL services;
- all three migrations applied;
- authentication and all three roles behaving correctly;
- 25 extended API/security/data/reliability tests passing;
- successful import of 32,784 real C1 event rows into 138 subjects with zero
  row failures;
- 25 of 25 exact Stage 1 metadata rules present;
- repeat import preserving 138 subjects, 32,784 raw events, and 1,891
  monitoring values;
- backup and restore completing successfully with all 15 compared metrics
  identical.

The supplied C1 Subject Data export has no NSC and no question verification
state. Consequently all 138 real-data subjects are conservatively classified
as overdue/red at the acceptance date. This is an input limitation, not an
import failure.

## 5. Known limitations

- No user interface is included by design.
- Clinical One OAuth/API, scheduled incremental sync, and production token
  management are not implemented.
- The asynchronous import runs in the API process rather than a durable queue;
  an API/container restart can interrupt a running import.
- Import `insertedRows` and `updatedRows` are event-processing counters. They
  are not unique-subject counters.
- Demo users and the Docker database password are suitable only for local
  development.
- JWT logout/revocation and refresh tokens are not implemented; clients log
  out by discarding their token.
- Request DTOs are validated manually in several controllers, and an OpenAPI
  schema is not generated yet.
- Operational alerting, scheduled encrypted backups, central logging, and
  CI/CD are outside this package.

## 6. Recommended improvement roadmap

### P0: before shared or production deployment

1. Remove fixed demo credentials or replace seed with an explicit bootstrap
   administrator workflow.
2. Store JWT, database, and C1 credentials in an approved secret manager;
   terminate TLS at the deployment boundary.
3. Define encrypted backup retention and periodically repeat the tested restore
   procedure.
4. Move asynchronous imports to a durable queue with restart recovery,
   progress, cancellation, and retry policy.
5. Confirm whether automated Clinical One sync is a release requirement; if it
   is, implement OAuth/token rotation, incremental checkpoints, reconciliation,
   retry/backoff, and sync audit.
6. Add structured security/access logs, metrics, alerting, and rate limiting.

### P1: recommended Sprint 2 engineering

1. Ingest a Clinical One source that includes question verification state so
   verified/pending status is evidence-based.
2. Add typed DTOs and generated OpenAPI documentation while retaining the
   manually reviewed API contract.
3. Add user administration, password reset, account disablement, and an
   explicit token/session policy.
4. Add import progress and subject-level inserted/updated statistics.
5. Version the Study Design metadata and report mapping coverage during every
   import or deployment.
6. Add GitHub Actions for lint, unit tests, build, Prisma validation, container
   build, migration smoke test, and dependency audit.
7. Add API compatibility/versioning rules before external clients depend on
   the current response aliases.

### P2: scale and maintainability

1. Replace row-at-a-time persistence with bounded bulk writes where transaction
   semantics remain clear.
2. Archive or partition historical raw events according to retention policy.
3. Add repeatable load tests with agreed latency/error thresholds and realistic
   concurrent imports.
4. Add database observability for slow queries, pool saturation, storage
   growth, and failed transactions.
5. Add automated end-to-end disaster-recovery exercises in an isolated
   environment.

## 7. Sprint 2 readiness

Sprint 1 backend functionality is ready to freeze at
`1.6.3-sprint1-backend-only`. Sprint 2 development can start from this baseline
once the confirmed Sprint 2 backlog decides whether Clinical One automated
sync, verification-state ingestion, or production hardening is the first
deliverable.
