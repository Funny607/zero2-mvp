# Sprint 1 Backend-Only 1.6.2

Version 1.6.2 fixes the single-file multipart upload boundary found during a
clean Windows and Docker Desktop deployment test.

Multer 2.2.0 uses Busboy 1.6.0. Busboy emits `partsLimit` as soon as the
configured threshold is reached, and Multer converts that event into a
`LIMIT_PART_COUNT` error. With `parts: 1`, the one permitted CSV file was
therefore rejected as `Too many parts` before an import batch was created.

The endpoint now uses `parts: 2` while retaining `files: 1` and `fields: 0`.
This accepts exactly one file and continues to reject extra files or form
fields. A multipart regression test covers both the valid upload and the
extra-field rejection.

Real-machine verification on Docker Desktop confirmed:

- PostgreSQL and API containers healthy;
- all three Prisma migrations current;
- liveness and readiness returned HTTP 200;
- authentication and ADMIN/NCC_MONITOR/READ_ONLY authorization behaved as
  expected;
- the two-row baseline sample imported with `SUCCESS`, two inserted rows and
  zero failures.
