# Sprint 1 Backend Real-Machine UAT Record

Record date: 17 July 2026
Final candidate: `1.6.3-sprint1-backend-only`
Scope: backend API, PostgreSQL, Clinical One CSV import, data projection,
security, reliability, and backup/restore

## 1. Record-handling note

This is an internal test record. It deliberately contains no JWT, `.env`
secret, subject identifier, source clinical value, or user workstation path.
Clinical One exports and database dumps were kept outside the source tree.

## 2. Test environment

| Component | Tested value |
| --- | --- |
| Host | Windows with PowerShell and Docker Desktop |
| Docker Engine | 29.5.3 |
| Docker Compose | v5.1.4 |
| Database image | `postgres:16-alpine` |
| API runtime | Node.js 22 / NestJS 11 container |
| Services | `db`, `api` only |
| API port | `3000` |
| Final source package | `zero2-mvp-sprint1-backend-only-1.6.3.zip` |
| Source-package SHA-256 | `5002D576A6C4F8BE730706684ABD7BB574759657E6E832B9EC737556A6D27F9C` |

The final candidate was extracted into a new directory and started with a
unique Compose project name so previous containers and volumes could not make
the result appear successful.

## 3. Test stages performed

### 3.1 Package and configuration checks

The tester:

1. located the final ZIP and verified its SHA-256;
2. extracted it into a new UAT directory;
3. confirmed `docker-compose.yml` existed and `frontend/` did not exist;
4. confirmed the package version was the backend-only release;
5. copied `.env.example` to `.env`;
6. generated a 48-byte cryptographically random JWT secret and confirmed the
   resulting Base64 secret was 64 characters;
7. assigned a unique `COMPOSE_PROJECT_NAME`;
8. ran `docker compose config --quiet` and confirmed only `db` and `api` were
   configured.

Result: passed.

### 3.2 Clean Docker deployment and migration

The tester built and started the stack on a machine without running ZERO2
containers for this project. Both containers became healthy. API logs showed
all three migrations applied and the production seed completed.

Checks performed:

- `docker compose ps`;
- API startup logs;
- `prisma migrate status` inside the API container;
- `GET /api/health/live`;
- `GET /api/health/ready`.

Observed results:

| Check | Result |
| --- | --- |
| API container | Healthy |
| PostgreSQL container | Healthy |
| Prisma migrations | 3, database up to date |
| Liveness | HTTP 200, `status=ok` |
| Readiness | HTTP 200, `ready/reachable` |

### 3.3 Authentication and role authorization

The tester logged in as the local `ADMIN`, `NCC_MONITOR`, and `READ_ONLY`
accounts and exercised positive and negative access cases.

| Case | Observed result |
| --- | --- |
| Admin login/token/current user | Passed |
| Monitor login and role | Passed |
| Viewer login and role | Passed |
| `/auth/me` without token | HTTP 401 |
| Login with wrong password | HTTP 401 |
| Viewer reads subjects | HTTP 200 |
| Viewer reads import history | HTTP 403 |
| Monitor reads import history | HTTP 403 |
| Admin reads import history | HTTP 200 |

### 3.4 Multipart upload defect and regression

The first backend-only acceptance attempt exposed `400 Too many parts` for a
legal one-file multipart request. The Multer/Busboy limits were corrected to
permit the expected file part while continuing to reject extra files and
fields. A regression test was added.

After the fix, the retained sample CSV imported successfully. It created two
subjects and a repeat import kept two subjects and two unique raw events.

Result after correction: passed.

### 3.5 Manual subject/API behaviour

Using the two non-clinical sample subjects, the tester performed:

- ZERO ID search;
- NSC, site, overall-status, and traffic-light filters;
- one-row pagination and total-page calculation;
- subject detail and effective-field uniqueness check;
- invalid overall-status query (`400`);
- viewer NSC write rejection (`403`);
- monitor NSC update, effective `updatedAt`, search, and audit verification;
- NSC restoration after the test;
- viewer due-date override rejection (`403`);
- invalid calendar date rejection (`400`);
- future due-date override and status recalculation;
- original due-date restoration and active-override verification;
- viewer hide rejection (`403`);
- monitor hide/default exclusion/show-hidden/hidden-only checks;
- restoration using string `"false"`, proving strict boolean parsing;
- CSV export content, header uniqueness, and absence of internal
  `fieldValues`;
- dashboard, analytics-by-site, and analytics-by-status consistency.

All manual cases passed. The temporary NSC, due-date, and visibility changes
were restored. Corresponding audit entries remained, as intended.

### 3.6 Extended pytest regression pack

The project-local Python virtual environment and project-local pytest temporary
directory were used on Windows.

Coverage included:

- API contracts;
- client-feedback rules;
- authentication and role authorization;
- invalid inputs;
- synchronous and asynchronous CSV import;
- import polling and error handling;
- data quality;
- idempotency;
- 100 concurrent NSC updates;
- 300 concurrent subject reads.

Observed result:

```text
25 passed in 6.19s
```

### 3.7 Real Clinical One Subject Data import

Input characteristics:

| Item | Value |
| --- | --- |
| Format | Clinical One long-form Subject Data CSV |
| File size | 11,429,763 bytes |
| Physical lines | 32,804 |
| Header line | 8 |
| Parsed data rows | 32,784 |
| Distinct subjects | 138 |

The file was submitted using the default asynchronous endpoint. Upload
acceptance took approximately 0.09 seconds. The batch was polled until a
terminal state.

Final import result:

| Metric | Result |
| --- | --- |
| Status | `SUCCESS` |
| Total rows | 32,784 |
| Inserted rows | 138 |
| Updated rows | 32,646 |
| Failed rows | 0 |
| Wall time | approximately 1.4 minutes |

For this event-oriented counter, the first row of each new subject is inserted
and the remaining event rows update that subject. The figures do not mean that
32,646 unique subjects were updated.

### 3.8 Real-data aggregate and privacy validation

Aggregate SQL and API checks produced:

| Check | Result |
| --- | ---: |
| Subjects | 138 |
| Distinct Subject Numbers | 138 |
| C1 Subject IDs present | 138 |
| Screening Numbers present | 138 |
| Registration Dates present | 138 |
| Subjects assigned to `Z08` | 138 |
| Distinct subject site codes | 1 |
| Raw events | 32,784 |
| Distinct row hashes | 32,784 |
| Null row hashes | 0 |
| Removed events retained/replayed | 33 |
| Import errors | 0 |
| Exact NCC comment values | 1 |
| NCC comments from a wrong question | 0 |
| Central-review status values | 5 |

The API returned boolean values, not source text, for oncologist, oncologist
email, state/country, and postcode presence. All 138 API subjects had the
expected C1 ID, screening number, registration date, and site projection.

The source export supplied no NSC values and no question verification-state
column. Therefore 138 missing NSCs and 138 conservative overdue/red results
were expected at the UAT date.

### 3.9 Full real-file repeat-import idempotency

The same 32,784-row file was uploaded a second time and polled to completion.

| Metric | Result |
| --- | --- |
| Repeat status | `SUCCESS` |
| Total rows | 32,784 |
| Inserted rows | 0 |
| Updated rows | 32,784 |
| Failed rows | 0 |
| Wall time | approximately 1.28 minutes |
| Subject count changed | No; remained 138 |
| Raw-event count changed | No; remained 32,784 |
| Monitoring-value count changed | No; remained 1,891 |
| Raw hashes unique | Yes, 32,784/32,784 |
| Import batch count | Increased by exactly one |
| Import errors | 0 |

Result: passed.

### 3.10 Study Design metadata coverage

The separate `tgt_visit_form_question.csv` file was treated as Study Design
metadata and was not uploaded as Subject Data.

| Metric | Result |
| --- | ---: |
| Metadata rows | 1,925 |
| Distinct visits | 38 |
| Distinct forms | 120 |
| Exact mapping rules checked | 25 |
| Exact mapping rules found | 25 |
| Missing mapping rules | 0 |
| Coverage | 100% |
| Diagnosis visit prefix found | Yes |

Result: no mapping alias correction was required.

### 3.11 Database backup and restore

The tester created a PostgreSQL custom-format backup outside the source tree,
copied it from the database container, verified its archive directory, copied
the host file back into the container, and restored it into a newly created
temporary database. The running API remained connected to the original
database throughout.

Backup evidence:

| Item | Result |
| --- | --- |
| Backup size | 4,147,680 bytes |
| Archive entries | 88 |
| Subject table data present | Yes |
| Raw-event table data present | Yes |
| Monitoring table data present | Yes |
| Prisma migration data present | Yes |
| SHA-256 | `86D0BCCD41078A2398C354780EA952056A85D26C86D8C1C7E8A093CCACC36AAA` |

Restore completed in approximately 1.49 seconds. Fifteen source/restored
metrics matched:

| Metric | Source | Restored |
| --- | ---: | ---: |
| Users | 3 | 3 |
| Sites | 2 | 2 |
| Subjects | 138 | 138 |
| Monitoring fields | 33 | 33 |
| Monitoring values | 1,891 | 1,891 |
| Manual values | 0 | 0 |
| Field overrides | 0 | 0 |
| Raw events | 32,784 | 32,784 |
| Distinct hashes | 32,784 | 32,784 |
| Import batches | 2 | 2 |
| Import errors | 0 | 0 |
| Audit logs | 0 | 0 |
| Sync jobs | 0 | 0 |
| Sync logs | 0 | 0 |
| Completed migrations | 3 | 3 |

After verification, the exact temporary restore database and the two container
`/tmp` archive copies were deleted. The host backup remained present with an
unchanged SHA-256. The original API continued to return `ready/reachable`.

## 4. Test-execution corrections

The following procedural issues occurred and were corrected during UAT. They
did not represent failures of the final stored data:

- A PostgreSQL quoted table name was initially lost through PowerShell command
  argument quoting; the SQL was then piped to `psql`, producing the correct
  raw-event count.
- A metadata check pasted with Tab separators lost those separators. The rule
  file was rerun with `|`, after which all 25 rules matched.
- The first restore attempt skipped the database-creation command and therefore
  correctly failed with “database does not exist”. A new explicit empty
  database was created, verified, restored, compared, and safely removed.

## 5. Final UAT decision

The `1.6.3-sprint1-backend-only` candidate passed the backend Sprint 1
real-machine acceptance scope. It is suitable as the Sprint 2 development
baseline.

This decision does not classify the package as production-ready. Before a
shared or production deployment, demo credentials, secrets, TLS, durable
background processing, automated backup policy, logging/monitoring, and the
Clinical One production integration still require an approved implementation.
