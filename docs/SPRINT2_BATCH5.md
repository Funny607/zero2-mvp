# Sprint 2 — Batch 5: report-instance Stage 2 draft projection

Baseline: Sprint 2 batch 4 commit `d08bbc4`.

## Outcome

The backend now has a report-instance middle layer for Stage 2 ZERO Report
tracking. Multiple reports for one subject no longer compete for one
`MonitoringValue(subjectId, fieldId)` slot. Each report has its own identity,
typed values, source lineage, revision, status, and read API.

This is deliberately a `stage2-draft-v1` contract. The project has identified
18 Clinical One data points and 8 logical fields, but their final names and
calculation rules have not been confirmed. Batch 5 therefore stores source
questions as extensible field rows and does not turn unconfirmed rules into
hard-coded columns or required-field logic.

## Data model

`ReportInstance` represents one independent ZERO Report. Its stable business
identity is:

```text
Subject + source event ID + source form ID + report type + repeat instance
```

The table also stores a normalized `sourceKey`, source checksum, source titles,
issue date, sent-to-site date, pending-follow-up flag, aggregate status,
projection version, and monotonically increasing revision.

`ReportFieldValue` stores one typed value for one report instance. It retains:

- stable middleware key and optional Clinical One question/data-element ID;
- source label, `C1` or `DERIVED` origin, and typed value;
- field status, display order, raw-event lineage, and source timestamp;
- `isRequired=false` until the project confirms the Stage 2 field rules;
- `isDashboardVisible=false` for unconfirmed source questions, preventing
  accidental API disclosure before the project approves the 18-field list;
- no manual-editor or override relationship.

Both the exact composite identity and normalized source key are unique per
subject. Deleting a subject cascades to its reports and values; removing a
deduplicated raw event only clears the optional lineage pointer, not the
current report projection.

Indexed source identity components are length-bounded with a deterministic
hash suffix. This prevents a malformed export from exceeding PostgreSQL B-tree
index-row limits without collapsing distinct long identifiers. Arbitrary
source text values are not B-tree indexed in this draft.

## Projection behaviour

Every successful long-form Clinical One subject import now runs the Stage 2
draft projector after the existing Stage 1 projector. It:

1. replays `CREATED` / `UPDATED` / `REMOVED` / `CLEARED` rows with event, form,
   repeat-instance, and question identity;
2. detects ZERO Report groups from a ZERO/report form title, an explicit report
   type, or a combination of known report-tracking questions;
3. creates one projection per event/form/report-type/repeat identity;
4. promotes the currently known fields `report_type`, `issue_date`,
   `sent_to_site_date`, and `follow_up_status`;
5. preserves every other report question under a stable, non-visible `c1_*`
   field key so it can be mapped later without exposing an unapproved field;
6. derives the read-only `pending_follow_up` logical field;
7. writes an aggregate `SubjectStageStatus(stage2)` snapshot, including an
   explicit `NOT_APPLICABLE`/`GREY` state when no report exists.

An explicit C1 event or form ID is retained when present. The currently
accepted Subject Data CSV exposes titles rather than IDs in some exports, so a
stable title-based identity is used as a documented fallback. No source value
is accepted through the report API.

## Draft status semantics

Only semantics already present in the project story are calculated:

- a pending/open/outstanding/action-required follow-up produces
  `PENDING` / `AMBER`;
- a resolved/closed/complete report produces `COMPLETE` / `GREEN`;
- a source report whose values are explicitly not applicable produces
  `NOT_APPLICABLE` / `GREY`;
- a subject with no report tracking data gets the explicit Stage 2 empty/N/A
  state.

Batch 5 does not invent required fields, overdue thresholds, issue workflows,
submission states, or manual report values. Those changes require a new rule
version after project confirmation.

## API

All routes are available under both `/api` and `/api/v1`:

- `GET /subjects/:subjectId/reports`
- `POST /subjects/:subjectId/reports/rebuild`
- `GET /reports/:reportId`

The subject report list supports `page`, `pageSize`, `reportType`, `status`, and
`pendingFollowUp`. Responses contain the subject, Stage 2 snapshot,
`emptyState`, unfiltered `subjectReportCount`, pagination, and report rows. The
separate count prevents a filtered zero-result page from being mislabelled as
no tracking data. Every response marks clinical report fields read-only, and
every field has `editable: false`. Only the confirmed
known fields and the pending-follow-up derivative are returned; unconfirmed
source rows remain internal until a later approved rule version exposes them.

All five demonstration roles receive `report:read`. Only `ADMIN` and
`DATA_MANAGER` receive `report:manage`, which permits a rebuild from already
stored raw Clinical One events. There is no create, patch, or delete endpoint
for report clinical values.

## Idempotency, concurrency, and audit

- Rebuilds lock the subject row before reading retained raw events or changing
  the report set, so the read/project/write cycle is one transaction.
- Rebuilds prefer the most recent successful long-form import's
  `RawEventObservation.sourceRowNumber`, preserving the exact C1 change-event
  order; pre-lineage Sprint 1 data uses a documented raw-event fallback.
- A manual rebuild is rejected with `409` while an active import has already
  observed rows for the subject, preventing an incomplete source snapshot from
  replacing the current reports.
- A request timestamp compared with `SubjectStageStatus.calculatedAt` prevents
  an older concurrent snapshot from overwriting a newer projection; skipped
  manual attempts are audited separately.
- A canonical source checksum prevents unchanged projections from rewriting
  values or incrementing a report revision.
- A changed report atomically replaces its typed field rows and increments its
  revision.
- Reports missing from a complete source snapshot are removed from the current
  projection; immutable raw/observation history remains retained.
- Manual rebuilds write one `STAGE2_REPORTS_REBUILD` audit event with before and
  after summaries and created/updated/deleted/unchanged counts.
- Normal CSV projection remains attributable through the import batch, job,
  raw event, and observation lineage rather than generating one audit record
  per subject.

## Database and deployment

Migration `20260721050000_sprint2_batch5_stage2_reports` adds the two report
tables, identity and query indexes, cascade relations to Subject/report, and
the optional raw-event lineage foreign key. Database checks enforce bounded
identity, checksum, rule-version, label, and positive-revision invariants. It
does not mutate or backfill
Clinical One source history, Stage 1 values, configuration versions, jobs, or
audits.

Existing subjects return an empty/N/A Stage 2 response before backfill. An
administrator or data manager may rebuild one subject from stored raw events;
reimporting a complete Clinical One Subject Data snapshot projects all affected
subjects automatically.

## Deferred decisions

- final 18 Clinical One field definitions and 8 logical calculations;
- authoritative Clinical One form/event/question IDs and report-type values;
- required/optional fields and due/overdue rules;
- any report issue/approval workflow;
- UI layout and interaction contract;
- optional Clinical One OAuth/incremental automatic sync;
- Stage 3 repeated follow-up implementation.

These gaps are isolated behind `stage2-draft-v1`, typed field rows, source IDs,
and report-level identity so they can be changed without replacing the subject
or raw-event model.

## Verification

At this handoff, 36 Jest suites (117 tests), lint, Prisma schema validation,
the production build, default filter JSON validation, Python test-pack syntax
checks, and dependency audit pass locally. The committed Jest tests cover
multi-report identity, removal replay, unknown-field preservation, pending and
empty states, checksum idempotency, stale projection deletion, stale-concurrent
snapshot rejection, observation-order rebuild, read-only response mapping, DTO
validation, permission assignment, import integration, and OpenAPI route
publication. The extended pytest pack covers the deployed
empty-state/read-only contract, stored-source rebuild, and viewer denial. The
new migration and real-data flow still require the normal Docker-capable UAT.
