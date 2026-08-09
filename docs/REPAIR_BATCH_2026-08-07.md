# ZERO2 repair batch — 7 August 2026

This batch aligns the integrated web client and supported backend surface with
the current Stage 1 MVP boundary.

## Corrected behaviour

- A JWT stored in browser session storage is verified through `/auth/me` and
  restores the workspace after a page refresh. Invalid or expired tokens are
  cleared before the login page is shown.
- Configuration queries no longer replace the application-wide subject data
  set. Their results remain scoped to the Subjects page and to the exact query
  criteria that produced them.
- Registration dates are sorted using their source timestamp rather than the
  formatted display string.
- **Export current results** sends the exact filtered and sorted subject ID
  sequence to `POST /api/v1/export/subjects/selection`; the backend returns the
  complete Stage 1 CSV columns in that order.
- The export action is rendered only for roles that hold `export:read`, matching
  the backend authorization policy.
- Field override and hide/restore write routes are removed from the supported
  API. Historical rows remain in the database, but active legacy overrides no
  longer alter effective Stage 1 values.
- The public Stage 1 contract now marks every field except NSC as non-editable
  and non-overrideable. At the time of this repair the mapping remained
  provisional; Batch 7H later records approval without changing editability.

No destructive database migration is included.

## Third repair pass

- Removed the retired override/history/deactivation and hide/restore methods
  from `SubjectsService`, together with their unused request DTOs.
- Replaced obsolete override service tests with a regression guard that keeps
  the retired methods absent while preserving redacted historical audit reads.
- Updated the extended pytest and abuse/stress packs to require `404` from the
  retired routes and to assert the exact Stage 1 editability contract.
- Removed the obsolete field-override unit-test example and aligned current API,
  projection, data-model, and testing documentation.
- Advanced the Stage 1 rule version to `stage1-v2` so deployments can identify
  and rebuild projections created under the retired override policy.
- The Stage 1 projection endpoint now returns a controlled `409` for an older
  persisted rule version instead of serving stale derived values.
- Security-baseline verification now supports both a Git working tree and a
  verified source archive without `.git`, while excluding generated dependency,
  build, cache, test-output, and local environment paths from archive scanning.
- Complete PowerShell Docker verification now identifies a persisted
  PostgreSQL-password mismatch, resolves the exact database volume when
  possible, and prints preservation-first recovery guidance. It never removes
  a developer volume automatically.
- Historical database rows and audit events remain untouched pending an
  owner-approved retention or migration decision.

## Verification

- Backend Jest: 65 suites, 325 tests passed.
- Foundation and frozen-contract checks: 35 tests passed.
- Web Vitest: 3 files, 12 tests passed.
- NestJS and Vite production builds: passed.
- ESLint, OpenAPI/authorization drift checks, security baseline, Prisma schema
  validation, and Git whitespace checks: passed.
- Backend and Web production dependency audits: zero known vulnerabilities.

The extended Python files pass syntax validation, but this workspace does not
provide Docker or `pytest`, so their black-box execution remains an explicit
deployment-host acceptance step.

## Fourth repair pass

- Windows Docker verification reached a healthy six-service stack, applied and
  verified all 15 migrations, passed the complete Phase 3 smoke path, and ran
  26 extended API tests successfully.
- Removed one remaining extended data-quality case that attempted to use the
  retired subject hide/restore write route. The supported imported-subject
  visibility, detail, NSC assignment, audit, export, dashboard, and analytics
  checks remain in place.
- Added a repository regression guard preventing the retired hide write from
  returning to the data-quality pack.
- Isolated Clinical One fixture verification passed its PostgreSQL migration,
  mapping, full/incremental/reprocess/scheduled pipeline, and health checks.
  No real Clinical One credentials were used.

## Batch 6 repeat-safety repair

- A retained Windows developer database exposed a pagination assumption in the
  combined subject filter test: the current fixture was not guaranteed to be
  among the first ten historical `PYTEST` rows.
- Mutable extended-test fixtures now derive a stable test-specific suffix from
  the pytest node identity, preventing NSC and concurrency writes in one case
  from contaminating another case.
- Subject table and combined filter checks now scope their requests with the
  exact generated subject number and pass query values through `requests`
  parameter encoding.
- Added a repository regression guard for both fixture isolation and exact
  pagination scope. No database reset or destructive cleanup is required.
