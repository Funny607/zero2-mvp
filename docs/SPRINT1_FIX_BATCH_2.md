# Sprint 1 Fix Batch 2 - Subject API and Transaction Consistency

This batch builds on Batch 1 and focuses on the backend contract used by the
Sprint 1 searchable subject table. It was cross-checked against the Stage 1
`Current Tracker` workbook supplied with the project.

## Fixed in this batch

- Adds stable `zeroId`, `nscAssignment`, site, C1 identifier, effective field,
  synchronization, and update-time projections to subject list/detail results.
- Returns each effective monitoring field only once using the precedence:
  active override, manual value, C1 value, then derived default.
- Imports the baseline `NSC` column as dashboard-owned manual data and returns
  it in list/detail responses.
- Calculates Central Review Due Date as Registration Date plus 14 days and
  applies an active approved override when present.
- Uses the exact tracker registration-date source rule instead of every row in
  the Registration visit.
- Makes CSV/C1 dates deterministic across deployment timezones and rejects
  impossible API dates such as `2026-02-31`.
- Adds search across ZERO ID, C1 IDs, site, NSC, and visible text fields.
- Adds site, overall status, traffic-light, NSC, and hidden-state filters.
- Adds allow-listed sorting with deterministic ZERO ID tie-breaking.
- Fixes the `Boolean("false") === true` hide/unhide bug.
- Makes manual NSC changes, overrides, hide/unhide changes, audit records, and
  each imported source row transactional.
- Stops a due-date override from arbitrarily forcing overall status to Pending.
- Adds `Subject.lastSyncedAt` with a committed incremental migration.
- Returns the newest successful import or sync time in dashboard summary rather
  than always preferring an older sync job.
- Exports all filtered subjects instead of silently truncating at 100 rows.
- Preserves event order for each subject while processing different subjects
  with bounded concurrency during large imports.

## Verification added

- Query parsing and allow-list tests.
- Effective field precedence and Stage 1 alias tests.
- Baseline NSC transaction test.
- Per-subject import ordering test.
- Dashboard newest-sync-time tests.
- Strict API/C1/Excel date tests.
- Real C1 validation: 32,784 rows, 138 subjects, and exactly 138 approved
  registration-date events covering all 138 subjects.

## Deliberately deferred

- Mapping all remaining Stage 1 C1 questions and repeating-section rules.
- Recalculating overall status, traffic light, and counters from those fields.
- Replacing the mock synchronization endpoint with the production C1 API.
- Sprint 1 frontend, protected routes, health endpoint, and frontend container.
