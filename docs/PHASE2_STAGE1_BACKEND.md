# Phase 2 — Stage 1 Backend Completion

Release: `2.5.0-stage1-backend`

> Historical implementation record: the controlled-write and override sections
> below describe Phase 2 at the time it was delivered. They were superseded on
> 7 August 2026. The supported API now permits only NSC assignment writes; due
> date override and subject hide/restore routes are absent, and legacy override
> rows do not affect the Stage 1 projection. See
> [REPAIR_BATCH_2026-08-07.md](./REPAIR_BATCH_2026-08-07.md).
> Batch 7H subsequently approved the current Stage 1 fields, status, due-date,
> and non-destructive retention rules. The live contract now reports
> `APPROVED`; the historical provisional wording below records Phase 2 only.

## Scope

This phase completes the backend contract needed by the Stage 1 Subject and
Central Review workflows. It does not use the visual UI prototype as a
business specification, redesign the final UI, publish the draft Clinical One
mapping, enable the real Clinical One API, or approve Stage 2 rules.

The current Stage 1 rules remain the development baseline accepted for
continued implementation. They are exposed with an explicit `PROVISIONAL`
marker because final clinical/project approval is still an owner/customer
decision.

## Delivered

### Backend-owned Stage 1 rule contract

`GET /api/v1/subjects/stage-definitions/stage1` now publishes:

- rule version `stage1-v1` and provisional approval status;
- the 32 currently implemented fields, ordered and typed;
- required, source, completion, editability, and overrideability metadata;
- the conditional applicability of Central Review Cohort;
- the Registration Date plus 14 calendar-day due-date rule;
- `Australia/Sydney` business-date overdue semantics;
- effective-value precedence; and
- status priority `OVERDUE > MISSING > PENDING > COMPLETE > NOT_APPLICABLE`.

This gives the future formal UI one server-owned contract instead of requiring
it to duplicate rules from TypeScript or a mock-up.

### Central Review work queue

The Subject list and CSV export now share these additional allow-listed
queries:

- `assignmentState=assigned|unassigned`;
- exact case-insensitive `centralReviewStatus` values;
- inclusive `registrationDateFrom` / `registrationDateTo`;
- inclusive `dueDateFrom` / `dueDateTo`; and
- `centralReviewDueDate` / `dueDate` sorting.

Pagination no longer silently defaults or clamps malformed input. Invalid,
fractional, negative, zero, or out-of-range values return `400`.

The effective Stage 1 due date is persisted on the existing Subject summary,
alongside the existing Stage 1 status and counters. It is still calculated by
the rule engine and is not a new editable clinical field.

### Controlled writes and concurrency

The approved local write boundary is unchanged:

- NSC Assignment may be set or cleared;
- Central Review Due Date may be overridden; and
- a Subject may be hidden or restored.

Every write now locks the corresponding Subject row before reading its prior
state. Concurrent Assignment, Override, and visibility actions therefore
commit in Subject order and produce a truthful before/after audit chain.
Repeated Assignment or visibility values are idempotent no-ops.

An actual hide or restore requires a non-empty reason. Clinical One values
remain read-only.

### Override lifecycle and retained history

Due Date Override input is strictly `YYYY-MM-DD`. A timestamp is rejected
because an offset-bearing instant can change calendar day when serialized.

Creating a new Override retires the old active row without deleting it and
records deactivation actor, time, and reason. An active Override can be
explicitly deactivated through:

```http
PATCH /api/v1/subjects/:subjectId/field-overrides/:overrideId/deactivate
```

The database independently enforces one active Override per Subject/field.
The migration retains all old rows, adds lifecycle metadata to older inactive
rows, and safely retires/audits only duplicate active rows if an earlier race
ever created them.

Paginated Override history is available from:

```http
GET /api/v1/subjects/:subjectId/field-overrides
```

There is intentionally no Override deletion endpoint.

### Assignment and Subject history

`GET /subjects/:id/assignment-history` returns only previous/current NSC,
reason, actor, and time. It extracts this safe operational history from the
retained audit chain and does not expose unrelated snapshots.

`GET /subjects/:id/history` provides paginated, optionally action-filtered,
redacted history. The older `/subjects/:id/audit` route remains as a
newest-100 compatibility route.

The new `subject:history:read` permission is assigned to `ADMIN`,
`NCC_MONITOR`, and `AUDITOR`. Data Manager and Read Only accounts cannot read
Subject history. Full audit snapshot reveal remains separately protected by
`audit:read` and creates its own access audit.

### Response and export protections

Every API response now sends:

```text
Cache-Control: no-store
Pragma: no-cache
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

Subject CSV export also uses a fixed attachment filename, retains formula
neutralisation and UTF-8 support, and accepts the same new work-queue filters.

## Database migration and integrity checks

Migration `20260806010000_stage1_controlled_write_history` is additive and
non-destructive. It adds:

- Override deactivation actor/time/reason columns and foreign key;
- a partial unique index for one active Override;
- chronological Override and Subject-audit indexes; and
- the indexed `Subject.stage1DueDate` compatibility projection.

`npm run db:verify` now additionally fails for duplicate active Overrides,
inactive Overrides without lifecycle metadata, or disagreement between a
Subject due date and its persisted Stage 1 status.

Upgrade an existing local Docker stack without deleting volumes:

```powershell
npm.cmd run dev:up
npm.cmd run dev:verify
```

The normal migration service applies and backfills the new schema. Do not use
`docker compose down -v`.

## Verification

Authoring-host verification for this release:

- backend Jest: 63 suites and 294 tests passed;
- foundation Node tests: 14 passed;
- backend and web production builds: passed;
- web Vitest: 5 files and 11 tests passed;
- ESLint and Prisma schema validation: passed;
- complete backend and web npm audits: zero known vulnerabilities;
- OpenAPI contains every new Stage 1 route;
- release/version, lockfile, migration-set, and whitespace checks: passed; and
- Windows PowerShell 7.6.3 / Docker Desktop acceptance: all 7 deployment
  verification stages and all 11 API/worker smoke stages passed.

The 11-step `scripts/smoke_test.ps1` exercises the migration verifier, rule
contract, Assignment, Override creation/history/deactivation, Subject history,
work-queue filters, cache headers, worker/import path, and health. Its audit
array and response-header checks normalize PowerShell 7.6 collection behaviour;
the complete script passed on the Windows acceptance host on 6 August 2026.

## Approval boundary

At the time of Phase 2, this release did not convert provisional rules into
project approval. Batch 7H later approves the current Stage 1 fields, repeated-
instance authority, status, due-date, and non-destructive retention baseline.
The following separate matters still require confirmation before production
freeze:

- production SSO/session/account ownership;
- hosting, backup, retention, disaster recovery, monitoring, privacy, and
  security approval; and
- Stage 2 fields, rules, dates, and overdue semantics.

Real Clinical One remains fail-closed and Stage 2 remains read-only draft.

## Next phase

Phase 3 will audit and complete the saved-filter backend and filter-sidebar
contract. The final visual UI remains deferred until the user's approved
design is supplied.
