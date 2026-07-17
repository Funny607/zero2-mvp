# ZERO2 Backend API Reference

Release baseline: `1.6.3-sprint1-backend-only`
API base path: `/api`
Local Docker URL: `http://localhost:3000/api`

## 1. Contract overview

All endpoints return JSON unless the endpoint explicitly returns CSV. The API
does not currently publish an OpenAPI/Swagger document, so this file is the
reviewed contract for the Sprint 1 backend.

Public endpoints:

- `POST /api/auth/login`
- `GET /api/health/live`
- `GET /api/health/ready`

Every other endpoint requires this header:

```http
Authorization: Bearer <access-token>
```

Tokens are stateless. There is no logout or refresh-token endpoint in Sprint
1; a client logs out by securely discarding its access token.

## 2. Roles

| Role | Read subjects/reports | Update NSC/due date/visibility | Import/history |
| --- | --- | --- | --- |
| `ADMIN` | Yes | Yes | Yes |
| `NCC_MONITOR` | Yes | Yes | No |
| `READ_ONLY` | Yes | No | No |

An authenticated endpoint without a narrower role annotation accepts all
three roles.

## 3. Common responses

### 3.1 Date and time values

Response timestamps use ISO 8601 UTC strings, for example:

```json
"2026-07-17T03:15:39.000Z"
```

An API date-only input may use `YYYY-MM-DD`. A timestamp input must include
`Z` or an explicit offset. Invalid calendar dates are rejected.

### 3.2 Enumerations

Overall status:

```text
COMPLETE, PENDING, MISSING, OVERDUE, NOT_APPLICABLE
```

Traffic light:

```text
GREEN, AMBER, RED, GREY
```

Import/sync job status:

```text
PENDING, RUNNING, SUCCESS, PARTIAL_SUCCESS, FAILED
```

Field value type:

```text
TEXT, DATE, NUMBER, BOOLEAN, JSON, STATUS
```

Effective field origin in subject detail:

```text
C1, MANUAL, OVERRIDE, DERIVED
```

### 3.3 Typical errors

```json
{
  "statusCode": 400,
  "message": "overallStatus must be one of: COMPLETE, PENDING, MISSING, OVERDUE, NOT_APPLICABLE",
  "error": "Bad Request"
}
```

Common status codes:

| Code | Meaning |
| --- | --- |
| `400` | Invalid query, body, date, boolean, sort, or upload |
| `401` | Missing, invalid, expired token, or bad credentials |
| `403` | Authenticated user lacks the required role |
| `404` | Subject or import batch not found |
| `503` | Readiness check cannot reach PostgreSQL |

## 4. Endpoint index

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | Public | Authenticate and receive JWT |
| `GET` | `/auth/me` | Authenticated | Current token identity |
| `GET` | `/health/live` | Public | Process liveness |
| `GET` | `/health/ready` | Public | Database readiness |
| `GET` | `/subjects` | Authenticated | Search/filter subject list |
| `GET` | `/subjects/:id` | Authenticated | Subject detail |
| `PATCH` | `/subjects/:id/manual-fields` | Admin/Monitor | Set or clear NSC |
| `POST` | `/subjects/:id/field-overrides` | Admin/Monitor | Override review due date |
| `PATCH` | `/subjects/:id/hidden` | Admin/Monitor | Hide or restore subject |
| `GET` | `/subjects/:id/audit` | Authenticated | Subject audit history |
| `POST` | `/import/baseline` | Admin | Upload Clinical One CSV |
| `GET` | `/import/batches` | Admin | Recent import batches |
| `GET` | `/import/batches/:id` | Admin | Import batch status |
| `GET` | `/import/batches/:id/errors` | Admin | Import errors |
| `GET` | `/dashboard/summary` | Authenticated | Dashboard totals |
| `GET` | `/analytics/summary` | Authenticated | Status/light aggregation |
| `GET` | `/analytics/by-site` | Authenticated | Site aggregation |
| `GET` | `/analytics/by-status` | Authenticated | Status aggregation |
| `GET` | `/export/subjects` | Authenticated | Filtered CSV export |
| `GET` | `/audit` | Authenticated | Global recent audit history |
| `POST` | `/sync/refresh` | Admin/Monitor | Mock sync seam only |
| `GET` | `/sync/jobs` | Authenticated | Recent mock sync jobs |
| `GET` | `/sync/logs` | Authenticated | Recent mock sync logs |

Paths in the remaining sections are relative to `/api`.

## 5. Authentication

### `POST /auth/login`

Request:

```json
{
  "email": "admin@zero2.local",
  "password": "Password123!"
}
```

Response:

```json
{
  "accessToken": "<jwt>",
  "user": {
    "id": "<uuid>",
    "email": "admin@zero2.local",
    "name": "ZERO2 Admin",
    "role": "ADMIN"
  }
}
```

Missing credentials, inactive accounts, and incorrect passwords return `401`.

PowerShell example that does not print the token:

```powershell
$login = Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:3000/api/auth/login" `
  -ContentType "application/json" `
  -Body (@{
    email = "admin@zero2.local"
    password = "Password123!"
  } | ConvertTo-Json)

$headers = @{
  Authorization = "Bearer $($login.accessToken)"
}
```

### `GET /auth/me`

Response:

```json
{
  "user": {
    "id": "<uuid>",
    "email": "admin@zero2.local",
    "role": "ADMIN"
  }
}
```

The identity is read from the verified JWT payload.

## 6. Health

### `GET /health/live`

Returns `200` while the NestJS process is serving requests:

```json
{ "status": "ok" }
```

This endpoint does not query PostgreSQL.

### `GET /health/ready`

Healthy response:

```json
{
  "status": "ready",
  "database": "reachable"
}
```

If PostgreSQL is unreachable, the endpoint returns `503` with:

```json
{
  "status": "not_ready",
  "database": "unreachable"
}
```

## 7. Subjects

### `GET /subjects`

Query parameters:

| Parameter | Type/default | Behaviour |
| --- | --- | --- |
| `page` | integer, default `1` | Clamped to `1..100000` |
| `pageSize` | integer, default `25` | Clamped to `1..100` |
| `search` | text | Searches ZERO ID, C1 ID, screening number, site, NSC, and visible text values |
| `site` / `siteCode` | text/list | Case-insensitive site code; comma-separated or repeated values |
| `status` / `overallStatus` | enum/list | Overall-status filter |
| `trafficLight` | enum/list | Traffic-light filter |
| `nsc` / `nscAssignment` | text | Case-insensitive partial NSC match |
| `showHidden` | boolean, default `false` | Include visible and hidden subjects |
| `isHidden` | boolean | Select hidden or visible subjects explicitly |
| `sort` | `field:direction` | Combined sort syntax, for example `subjectNumber:asc` |
| `sortBy` | field | Used with `sortOrder` |
| `sortOrder` | `asc` or `desc` | Default `asc` |

Supported sort fields:

```text
subjectNumber, zeroId, c1SubjectId, screeningNumber, site, currentSite,
registrationDate, overallStatus, trafficLight, createdAt, updatedAt,
lastSyncedAt
```

Example:

```http
GET /api/subjects?site=Z08&status=OVERDUE&trafficLight=RED&page=1&pageSize=25&sort=subjectNumber:asc
```

Response shape:

```json
{
  "data": [
    {
      "id": "<uuid>",
      "subjectNumber": "<zero-id>",
      "zeroId": "<zero-id>",
      "c1SubjectId": "<c1-id-or-null>",
      "screeningNumber": "<screening-number-or-null>",
      "site": "Z08",
      "siteCode": "Z08",
      "siteName": "<site-name>",
      "registrationDate": "2026-06-01T00:00:00.000Z",
      "nsc": null,
      "nscAssignment": null,
      "centralReviewDueDate": "2026-06-15T00:00:00.000Z",
      "overallStatus": "OVERDUE",
      "trafficLight": "RED",
      "missingCount": 10,
      "pendingCount": 0,
      "completeCount": 8,
      "overdueCount": 10,
      "isHidden": false,
      "statusCalculatedAt": "<timestamp>",
      "lastSyncedAt": "<timestamp>",
      "updatedAt": "<timestamp>"
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 25,
    "total": 138,
    "totalPages": 6
  }
}
```

The response also contains the projected Stage 1 fields described in the
implementation document. Sensitive oncologist, email, state, and postcode
values are represented only by boolean `...Recorded` fields.

### `GET /subjects/:id`

Returns:

```json
{
  "subject": { "id": "<uuid>", "zeroId": "<zero-id>" },
  "statusSummary": {
    "overallStatus": "OVERDUE",
    "trafficLight": "RED",
    "missingCount": 10,
    "pendingCount": 0,
    "completeCount": 8,
    "overdueCount": 10,
    "notApplicableCount": 0,
    "requiredCount": 28,
    "dueDate": "<timestamp>",
    "fieldStatuses": {
      "registration_monitoring_status": "OVERDUE"
    }
  },
  "fields": [
    {
      "key": "registration_monitoring_status",
      "label": "Registration Visit Monitoring Status",
      "origin": "C1",
      "valueType": "STATUS",
      "value": null,
      "status": "OVERDUE",
      "updatedAt": null,
      "sourceUpdatedAt": null
    }
  ],
  "fieldValues": {},
  "monitoringValues": [],
  "manualFields": [],
  "overrides": []
}
```

`fields` is the canonical de-duplicated effective-field collection.
`monitoringValues` is currently a compatibility alias of the same collection.

### `PATCH /subjects/:id/manual-fields`

Roles: `ADMIN`, `NCC_MONITOR`.

Only one NSC update is accepted:

```json
{
  "fields": [
    {
      "key": "nsc",
      "value": "AB"
    }
  ],
  "reason": "Assignment confirmed"
}
```

Rules:

- `fields` must contain exactly one item.
- The item key must be `nsc`.
- Maximum NSC length is 200 characters.
- `null` or an empty value clears the manual NSC.
- `reason` is optional and limited to 2,000 characters.
- Status recalculation and audit creation occur in the same transaction.

The response is the full subject-detail shape.

### `POST /subjects/:id/field-overrides`

Roles: `ADMIN`, `NCC_MONITOR`.

Only Central Review Due Date can be overridden:

```json
{
  "fieldKey": "central_review_due_date",
  "value": "2026-08-15",
  "reason": "Approved review extension"
}
```

`reason` is required. A new override deactivates the previous active override,
recalculates subject status, and writes audit history in one transaction.

Accepted values are `YYYY-MM-DD` or ISO timestamps with a timezone. Invalid
dates return `400`.

The response is the full subject-detail shape.

### `PATCH /subjects/:id/hidden`

Roles: `ADMIN`, `NCC_MONITOR`.

Hide:

```json
{
  "isHidden": true,
  "reason": "Duplicate investigation in progress"
}
```

Restore:

```json
{
  "isHidden": false,
  "reason": "Investigation complete"
}
```

The exact boolean values `true`, `false`, `1`, `0`, `"true"`, and `"false"`
are accepted. Other values return `400`. Restoring a subject clears its stored
hidden reason. The response is the mapped subject object.

### `GET /subjects/:id/audit`

Returns the newest 100 audit entries for the subject. A missing subject returns
`404`.

## 8. Import

Import and import-history endpoints require `ADMIN`.

### `POST /import/baseline`

Content type: `multipart/form-data`.

Requirements:

- multipart field name must be `file`;
- exactly one file;
- no additional form fields;
- maximum file size 100 MiB;
- filename must end in `.csv`;
- the file must contain a discoverable `Subject Number` header;
- `tgt_visit_form_question.csv` Study Design metadata is for QA/mapping checks
  and must not be uploaded to this endpoint.

Default asynchronous example:

```bash
curl -X POST \
  http://localhost:3000/api/import/baseline \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@Subject-Data.csv;type=text/csv"
```

Accepted response:

```json
{
  "id": "<batch-uuid>",
  "fileName": "Subject-Data.csv",
  "fileType": "CSV",
  "status": "RUNNING",
  "totalRows": 0,
  "insertedRows": 0,
  "updatedRows": 0,
  "failedRows": 0,
  "startedAt": "<timestamp>",
  "finishedAt": null,
  "accepted": true,
  "mode": "ASYNC"
}
```

Automated tests may request synchronous mode:

```text
POST /api/import/baseline?mode=sync
```

Synchronous mode holds the request until parsing and processing finish and
returns the final ImportBatch object. Use asynchronous mode for real files.

`insertedRows` and `updatedRows` count processed source event rows. On a first
long-form import the first row for a new subject counts as inserted and its
remaining rows count as updated. They are not unique-subject statistics.

### `GET /import/batches`

Returns up to 50 batches, newest first.

### `GET /import/batches/:id`

Returns one batch. Poll until `status` is one of:

```text
SUCCESS, PARTIAL_SUCCESS, FAILED
```

### `GET /import/batches/:id/errors`

Returns up to 500 row errors ordered by source row number. Error records may
contain raw source-row material and must be restricted as clinical data.

## 9. Dashboard and analytics

### `GET /dashboard/summary`

Hidden subjects are excluded.

```json
{
  "totalSubjects": 138,
  "complete": 0,
  "pending": 0,
  "missing": 0,
  "overdue": 138,
  "notApplicable": 0,
  "lastSyncAt": "<latest-successful-import-or-sync-time>"
}
```

### `GET /analytics/summary`

```json
{
  "total": 138,
  "statuses": [
    {
      "overallStatus": "OVERDUE",
      "_count": { "overallStatus": 138 }
    }
  ],
  "trafficLights": [
    {
      "trafficLight": "RED",
      "_count": { "trafficLight": 138 }
    }
  ]
}
```

### `GET /analytics/by-site`

```json
[
  { "site": "Z08", "count": 138 }
]
```

### `GET /analytics/by-status`

Returns the Prisma group-by status collection. Hidden subjects are excluded.

## 10. Export

### `GET /export/subjects`

Accepts the same filtering and sorting parameters as `GET /subjects`. Paging
parameters are ignored for output size: every matching subject is exported.

Response content type:

```text
text/csv; charset=utf-8
```

The CSV contains a UTF-8 BOM for Excel compatibility. Cells beginning with a
spreadsheet formula trigger (`=`, `+`, `-`, or `@`) are prefixed so Excel
treats them as literal text. Internal `fieldValues` JSON is not exported.

Principal columns include:

```text
registrationDate, zeroId, nscAssignment, site, Stage 1 fields,
centralReviewDueDate, centralReviewStatus, overallStatus, trafficLight,
status counters, isHidden, statusCalculatedAt, lastSyncedAt, updatedAt
```

## 11. Audit

### `GET /audit`

Optional query:

```text
take=<number>
```

The default is 100 and the upper cap is 500. Results are newest first.
Audit entries may contain before/after snapshots, so access and downstream
storage must be treated as clinical project data.

## 12. Mock sync seam

### `POST /sync/refresh`

Roles: `ADMIN`, `NCC_MONITOR`.

This is not a production Clinical One integration. It imports three fixed mock
subjects and records one successful mock job/log. Do not call it in a real-data
UAT or production database unless mock records are intentionally required.

Optional body:

```json
{ "mode": "mock" }
```

### `GET /sync/jobs`

Returns up to 50 mock sync jobs, newest first.

### `GET /sync/logs`

Returns up to 100 mock sync logs, newest first.

## 13. Security and data-handling notes

- Never log or commit JWTs, `.env`, database dumps, or Clinical One exports.
- Replace demo credentials and the Docker database password before any shared
  deployment.
- Configure an explicit `CORS_ORIGIN`; wildcard credentialed CORS is rejected.
- Raw events intentionally retain source clinical data for traceability. API
  consumers should use projected subject fields unless raw-data access has a
  separately approved use case.
- Subject APIs and CSV export expose presence booleans rather than oncologist,
  email, state/country, or postcode values.
- Import-error and audit payloads can contain source data and are not suitable
  for public logs.
