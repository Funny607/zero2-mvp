# Sprint 1 Fix Batch 1 - Import Integrity

This batch intentionally focuses on the data-ingestion layer. It does not yet
add the Sprint 1 frontend, subject table UI, health endpoint, or frontend
authentication flow.

## Fixed in this batch

- Replaced the broad `comment` / `note` substring mapping with exact C1 rules.
- Maps `Central review comments` only in the NCC enrolment sample context.
- Maps `Sent for central review` to `sample_submission_status`.
- Imports C1 Subject ID and Screening Number.
- Derives site code from identifiers such as `Z08-0001` when C1 exports only a
  site name.
- Preserves existing curated site names instead of overwriting them with C1
  spelling variations.
- Handles real Excel date cells and Excel serial dates safely.
- Uses a stable SHA-256 hash and a unique database index to prevent duplicate
  raw events when the same source row is imported again.
- Adds a committed initial Prisma migration and switches Docker startup from
  `prisma db push` to `prisma migrate deploy`.
- Stops the seed script from resetting existing user passwords on every start.
- Adds runnable Jest tests for C1 mapping, C1 metadata headers, stable hashing,
  subject/site identity extraction, and Excel dates.

## Deliberately deferred

- Frontend and Docker frontend service.
- Health endpoint.
- Login/logout user interface and protected frontend routes.
- Subject table filters and effective-field projection.
- Status calculation engine.
- Bulk/grouped import performance refactor.
- Transactional manual edits and audit logging.
