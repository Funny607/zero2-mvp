# Testing Method Research for ZERO2 Dashboard Backend

The ZERO2 backend is a NestJS + Prisma + PostgreSQL API with authentication, role-based authorization, Clinical One CSV backup import, data synchronization, manual NSC assignment, audit trail, dashboard aggregation, analytics, and export.

The test strategy follows common patterns used in similar web API/backend projects:

## 1. Unit tests

Use Jest/NestJS testing utilities to test isolated service logic such as:

- `ManualFieldService`
- `MonitoringStatusService`
- import parsing utilities
- mapping from C1/EDC raw events into monitoring fields

Unit tests should mock Prisma/data-api services so business rules can be tested without a database.

Important examples:

- NSC is the only dashboard-editable manual field.
- EDC/C1 fields such as comments must be rejected for manual update.
- Due-date override and subject hide/restore methods must not exist on the
  supported controller or service surface.
- Status calculation is deterministic.

## 2. Integration tests

Use a real PostgreSQL database, preferably Docker/Testcontainers or the existing Docker Compose DB, to test:

- Prisma schema
- repository/data-api layer
- transactions
- import batches and import errors
- audit log writes
- status recalculation after import/manual update/sync

## 3. API/E2E contract tests

Use black-box HTTP tests against the running API:

- login and JWT token flow
- role-based authorization
- subject table/detail shape
- manual field update contract
- retired override and hide/restore route closure
- async import contract
- error response contract
- export CSV contract

This pack mainly uses Python `pytest + requests` so the tests can run without modifying the NestJS source tree.

The developer PostgreSQL volume is intentionally reusable. Mutable fixtures
therefore use a test-specific subject identity, and paginated contract checks
scope themselves to that identity. A release test must not assume that its
record is among the first rows of a database containing earlier test runs.

## 4. Security negative tests

Use OWASP-style categories:

- unauthenticated requests
- invalid token
- role bypass
- invalid object ID
- SQL-like strings in search fields
- XSS-like strings in text fields
- malformed file upload
- malformed JSON/payload
- error handling: invalid calls should return controlled 4xx, not 5xx

## 5. Data quality tests

For a dashboard based on clinical/EDC data, correctness is not only "HTTP 200". Data quality tests check that:

- imported subject count is visible through subject table/search
- dashboard summary and analytics remain consistent after import
- historical hidden-row read semantics remain covered by backend unit tests;
  the retired hide/restore write route is not used to manufacture test state
- manual NSC assignment is visible in subject detail/table
- audit trail records manual changes
- export contains expected headers and imported subjects

## 6. Performance and reliability tests

Use two layers:

- Python concurrency tests for idempotency and race-condition checks.
- k6 tests for sustained API load, thresholds, and latency/error-rate pass/fail.

Large CSV import should also be measured separately because it is a different workload from read-heavy dashboard queries.

## Recommended Sprint 2 testing additions

1. Add Jest unit tests for core services.
2. Add API contract tests to CI.
3. Add nightly load test or manual release-gate k6 test.
4. Add database cleanup/reset scripts.
5. Add import performance benchmark for 1k, 5k, 10k, and 50k rows.
6. Add role matrix tests for ADMIN, NCC_MONITOR, and VIEWER.
7. Add data quality checks after every sync/import.
