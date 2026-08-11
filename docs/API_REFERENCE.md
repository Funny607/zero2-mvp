# ZERO2 Backend API Reference

Release baseline: `2.8.0-rc.1`
Official API base path: `/api/v1`
Compatibility base path: `/api` (legacy, not part of the frozen RC contract)
Local Docker URL: `http://localhost:3000/api/v1`

## 1. Contract overview

All endpoints return JSON unless the endpoint explicitly returns CSV. Generated
OpenAPI is available at `/api/docs` and `/api/openapi.json` when
`ENABLE_API_DOCS=true`. Documentation is enabled by default outside production
and disabled by default in production.

The reviewed, deterministic frontend contract is checked in at
`contracts/openapi.v1.json`. Route permissions and effective allowed roles are
frozen in `contracts/authorization.v1.json`; their counts and SHA-256 values are
recorded in `contracts/contract-manifest.json`. Use `npm run contract:check` to
detect drift. New UI development must use `/api/v1`.

Public endpoints:

- `POST /api/v1/auth/login`
- `GET /api/v1/health/live`
- `GET /api/v1/health/ready`
- `GET /api/v1/health/system`

Every other endpoint requires this header:

```http
Authorization: Bearer <access-token>
```

There is no refresh-token or logout endpoint in this batch. A client logs out
by securely discarding its access token. Every authenticated request reloads
the user from PostgreSQL and verifies `isActive` and `tokenVersion`, so disabling
an account or incrementing its token version invalidates issued tokens. The
current database role, rather than the role originally encoded at login, is
used for authorization.

## 2. Roles

| Role | Subjects | Direct source fields | Approved subject writes | Subject history | Stage 2 reports | Import/jobs | Configuration | Personal saved filters | Export | Global audit | Clinical One sync | Local users | Operations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ADMIN` | Read | Direct/read-only | Yes | Yes | Read/rebuild | Manage | Manage | Own only | Yes | Yes | Manage | Manage | Read |
| `DATA_MANAGER` | Read | No | No | No | Read/rebuild | Manage | Read/query | Own only | Yes | No | No | No | No |
| `NCC_MONITOR` | Read | No | Yes | Yes | Read | No | Read/query | Own only | Yes | No | Read/trigger | No | No |
| `AUDITOR` | Read | No | No | Yes | Read | No | Read/query | Own only | No | Yes | No | No | No |
| `READ_ONLY` | Read | No | No | No | Read | No | Read/query | Own only | No | No | No | No | No |

Authorization is permission-based. The role names are demonstration defaults;
the permission map is centralized in `src/common/auth/permission.ts` so future
project decisions do not require controller rewrites.

## 3. Common responses

### 3.1 Date and time values

Response timestamps use ISO 8601 UTC strings, for example:

```json
"2026-07-17T03:15:39.000Z"
```

An API date-only input may use `YYYY-MM-DD`. A timestamp input must include
`Z` or an explicit offset. Invalid calendar dates are rejected. Central Review
Due Date is derived from Registration Date plus 14 calendar days and has no
supported override write API.

All API responses include `Cache-Control: no-store`, `Pragma: no-cache`,
`Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.
Every response also returns a server-generated or validated `X-Request-Id`.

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
PENDING, RUNNING, RETRY_WAIT, SUCCESS, PARTIAL_SUCCESS, FAILED, CANCELLED
```

Field value type:

```text
TEXT, DATE, NUMBER, BOOLEAN, JSON, STATUS
```

Effective field origin in subject detail:

```text
C1, MANUAL, DERIVED
```

`OVERRIDE` may still exist in historical database or audit records but is not a
current effective-field origin.

Background job type:

```text
IMPORT_CSV, RECALCULATE_STATUS, C1_INCREMENTAL_SYNC
```

Configuration lifecycle:

```text
DRAFT, VALIDATED, ACTIVE, RETIRED
```

Filter source and operator:

```text
BUILTIN, PROJECTION
EQUALS, CONTAINS, IN, GTE, LTE, BETWEEN
```

### 3.3 Typical errors

Errors use `application/problem+json` and include the request identifier:

```json
{
  "type": "https://zero2.local/problems/bad-request",
  "title": "Bad Request",
  "status": 400,
  "detail": "overallStatus must be one of the allowed values",
  "instance": "/api/v1/subjects",
  "requestId": "<request-id>",
  "timestamp": "<timestamp>"
}
```

The same request identifier is returned as `X-Request-Id`.

Common status codes:

| Code | Meaning |
| --- | --- |
| `400` | Invalid query, body, date, boolean, sort, or upload |
| `401` | Missing, invalid, expired token, or bad credentials |
| `403` | Authenticated user lacks the required permission |
| `404` | Subject, user, saved filter, report instance, import batch, or background job not found |
| `409` | Last-active-admin protection, account conflict, configuration/report conflict, stale saved-filter revision, incompatible rebase, or concurrent controlled write |
| `429` | Login or authenticated-write request exceeded the bounded application limit; inspect `Retry-After` |
| `503` | API dependencies are unavailable or no fresh worker heartbeat exists |

## 4. Endpoint index

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | Public | Authenticate and receive JWT |
| `GET` | `/auth/me` | Authenticated | Current token identity |
| `POST` | `/auth/change-password` | Authenticated | Change own local password and revoke sessions |
| `GET` | `/users` | Admin | Search and paginate local accounts |
| `POST` | `/users` | Admin | Create an active account with a temporary password |
| `GET` | `/users/:id` | Admin | Read safe account state |
| `PATCH` | `/users/:id` | Admin | Change name or role |
| `POST` | `/users/:id/activate` | Admin | Activate an account and revoke prior sessions |
| `POST` | `/users/:id/deactivate` | Admin | Deactivate an account and revoke sessions |
| `POST` | `/users/:id/reset-password` | Admin | Apply a temporary password and require replacement |
| `GET` | `/health/live` | Public | Process liveness |
| `GET` | `/health/ready` | Public | Database and upload-storage readiness |
| `GET` | `/health/system` | Public | Database, storage, and worker health |
| `GET` | `/health/operations` | Admin | Privacy-minimized dependencies, bounded request aggregates, and fixed alerts |
| `GET` | `/subjects` | Authenticated | Search/filter subject list |
| `GET` | `/subjects/stage-definitions/stage1` | Authenticated | Read provisional Stage 1 field/rule metadata |
| `GET` | `/subjects/:id` | Authenticated | Subject detail |
| `GET` | `/subjects/:id/sensitive-source-fields` | Admin | Direct read-only Clinical One identity/contact/care-team values |
| `GET` | `/subjects/:id/stages/:stageKey` | Authenticated | Typed stage projection and status |
| `PATCH` | `/subjects/:id/manual-fields` | Admin/Monitor | Set or clear NSC |
| `GET` | `/subjects/:id/assignment-history` | Admin/Monitor/Auditor | Paginated safe NSC history |
| `GET` | `/subjects/:id/history` | Admin/Monitor/Auditor | Paginated redacted subject history |
| `GET` | `/subjects/:id/audit` | Admin/Monitor/Auditor | Legacy newest-100 redacted history |
| `GET` | `/subjects/:subjectId/reports` | Authenticated | Stage 2 report list and empty state |
| `POST` | `/subjects/:subjectId/reports/rebuild` | Admin/Data Manager | Rebuild from stored C1 events |
| `GET` | `/reports/:reportId` | Authenticated | Read one report instance and fields |
| `POST` | `/import/baseline` | Admin/Data Manager | Persist and enqueue Clinical One CSV |
| `GET` | `/import/batches` | Admin/Data Manager | Recent import batches |
| `GET` | `/import/batches/:id` | Admin/Data Manager | Import batch status and attempts |
| `GET` | `/import/batches/:id/errors` | Admin/Data Manager | Redacted import errors |
| `GET` | `/import/batches/:id/errors/:errorId/sensitive-details` | Admin/Data Manager | Deliberately reveal one source row |
| `GET` | `/jobs` | Admin/Data Manager | Search background jobs |
| `GET` | `/jobs/:id` | Admin/Data Manager | Job, attempt, file, and batch detail |
| `POST` | `/jobs/recalculate-status` | Admin | Queue all-subject Stage 1 recalculation |
| `POST` | `/jobs/:id/retry` | Admin/Data Manager | Retry a failed/cancelled job |
| `GET` | `/configurations` | Authenticated | List profiles and active versions |
| `POST` | `/configurations/profiles` | Admin | Create profile with empty draft |
| `POST` | `/configurations/import` | Admin | Import JSON as the next draft |
| `GET` | `/configurations/:profileKey` | Authenticated | Profile, versions, and active filters |
| `GET` | `/configurations/:profileKey/filter-contract` | Authenticated | UI-neutral active filter/sort contract |
| `GET` | `/configurations/:profileKey/export` | Authenticated | Export active or selected version |
| `GET` | `/configurations/:profileKey/versions/:version` | Authenticated | Version and filter detail |
| `POST` | `/configurations/:profileKey/versions` | Admin | Clone a new draft version |
| `POST` | `/configurations/:profileKey/versions/:version/validate` | Admin | Validate a draft |
| `POST` | `/configurations/:profileKey/versions/:version/activate` | Admin | Activate a validated version |
| `POST` | `/configurations/:profileKey/rollback` | Admin | Reactivate a retired version |
| `POST` | `/configurations/:profileKey/versions/:version/filters` | Admin | Add draft filter |
| `PATCH` | `/configurations/:profileKey/versions/:version/filters/:key` | Admin | Edit draft filter |
| `DELETE` | `/configurations/:profileKey/versions/:version/filters/:key` | Admin | Delete draft filter |
| `POST` | `/configurations/:profileKey/query/subjects` | Authenticated | Execute active safe filters |
| `GET` | `/saved-filters/sidebar` | Authenticated | Active contract plus the caller's sidebar entries |
| `GET` | `/saved-filters` | Authenticated | List the caller's saved filters for one profile |
| `POST` | `/saved-filters` | Authenticated | Create a personal saved filter |
| `GET` | `/saved-filters/:id` | Owner | Read one personal saved filter |
| `PATCH` | `/saved-filters/:id` | Owner | Update with optimistic revision control |
| `POST` | `/saved-filters/:id/rebase` | Owner | Validate and pin to the current active contract |
| `POST` | `/saved-filters/:id/query/subjects` | Owner | Execute the pinned saved filter |
| `GET` | `/saved-filters/:id/export/subjects` | Owner + export permission | Export all matching subjects |
| `DELETE` | `/saved-filters/:id` | Owner | Delete with optimistic revision control |
| `GET` | `/dashboard/summary` | Authenticated | Dashboard totals |
| `GET` | `/analytics/summary` | Authenticated | Status/light aggregation |
| `GET` | `/analytics/by-site` | Authenticated | Site aggregation |
| `GET` | `/analytics/by-status` | Authenticated | Status aggregation |
| `GET` | `/export/subjects` | Admin/Data Manager/Monitor | Filtered CSV export |
| `POST` | `/export/subjects/selection` | Admin/Data Manager/Monitor | Export an exact ordered subject selection |
| `GET` | `/audit` | Admin/Auditor | Redacted global audit history |
| `GET` | `/audit/:id/sensitive-details` | Admin/Auditor | Deliberately reveal audit snapshots |
| `GET` | `/sync/clinical-one/status` | Admin/Monitor | Sanitized source, mapping, schedule, cursor, and run state |
| `GET` | `/sync/clinical-one/runs` | Admin/Monitor | Durable Clinical One run history |
| `GET` | `/sync/clinical-one/runs/:id` | Admin/Monitor | One run with attempts and safe error records |
| `POST` | `/sync/clinical-one/runs` | Admin/Monitor | Queue full, incremental, or explicit reprocess run |
| `POST` | `/sync/clinical-one/runs/:id/retry` | Admin/Monitor | Retry one failed sync job |
| `POST` | `/sync/clinical-one/runs/:id/reprocess` | Admin/Monitor | Reprocess one prior finite source window |
| `GET` | `/sync/clinical-one/mappings` | Admin/Monitor | Registered immutable mapping metadata |
| `GET` | `/sync/clinical-one/mappings/:mappingVersion` | Admin/Monitor | One mapping's safe metadata and fingerprint |
| `PATCH` | `/sync/clinical-one/mapping` | Admin | Select the mapping used by new jobs |
| `PATCH` | `/sync/clinical-one/schedule` | Admin | Configure persistent automatic synchronization |

Paths in the remaining sections are relative to the official `/api/v1`
contract. Compatibility aliases remain under `/api`, but new clients must not
depend on those aliases.

## 5. Authentication

### `POST /auth/login`

Login requests are protected by two 60-second, single-process limits: 100
requests per hashed source and 15 requests per hashed source/principal pair.
The source and normalized principal are never exposed by the limiter or the
operational response. Exceeding either boundary returns `429` with
`Retry-After`, `X-RateLimit-Limit`, and `X-RateLimit-Remaining`.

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
    "role": "ADMIN",
    "permissions": [
      "subject:read",
      "subject:write",
      "import:manage",
      "export:read",
      "audit:read",
      "sync:read",
      "sync:trigger",
      "sync:manage",
      "status:manage",
      "config:read",
      "config:manage",
      "saved-filter:read",
      "saved-filter:manage",
      "report:read",
      "report:manage",
      "user:manage"
    ],
    "mustChangePassword": false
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
    "role": "ADMIN",
    "permissions": [
      "subject:read",
      "subject:write",
      "import:manage",
      "export:read",
      "audit:read",
      "sync:read",
      "sync:trigger",
      "sync:manage",
      "status:manage",
      "config:read",
      "config:manage",
      "report:read",
      "report:manage",
      "user:manage"
    ],
    "mustChangePassword": false
  }
}
```

The user ID and token version are read from the verified JWT. The active flag,
name, email, and effective role are loaded from PostgreSQL. Both login and
`/auth/me` return the server-computed effective permission list so the web
application can hide unavailable navigation and actions without treating a
role name as an authorization contract. The API remains the enforcement point.

### `POST /auth/change-password`

This is the only supported way to change the signed-in user's own password. It
is also available while `mustChangePassword` is true; all clinical and
administrative routes remain blocked until that required change succeeds.

```json
{
  "currentPassword": "<current-password>",
  "newPassword": "<new-private-password>"
}
```

Passwords must contain 12–128 characters with uppercase, lowercase, number,
and symbol characters. The new password must differ from the current password.
Success increments `tokenVersion`, so the caller must discard the old JWT and
sign in again. No password value is returned or written to an audit snapshot.

### Local user administration

Every `/users` route requires `user:manage`, which is granted only to `ADMIN`.
List query parameters are `query`, `role`, `status=ACTIVE|INACTIVE`, `page`, and
`pageSize` (maximum 100). Responses expose only ID, email, display name, role,
active state, required-password-change state, and timestamps; `passwordHash`,
`passwordChangedAt`, and `tokenVersion` are omitted.

Create:

```json
{
  "email": "new.user@example.test",
  "name": "New User",
  "role": "READ_ONLY",
  "initialPassword": "<temporary-password>"
}
```

`PATCH /users/:id` accepts `name` and/or `role`. Reset accepts
`temporaryPassword`. New and reset accounts have `mustChangePassword: true`.
Role, active-state, and password changes revoke existing sessions. An
administrator cannot deactivate their own account or demote/deactivate the last
active administrator. There is intentionally no hard-delete endpoint.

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
  "database": "reachable",
  "storage": "writable"
}
```

If PostgreSQL or the persisted upload directory is unavailable, the endpoint
returns `503` with their individual states:

```json
{
  "status": "not_ready",
  "database": "unreachable",
  "storage": "writable"
}
```

### `GET /health/system`

This is the batch 6 whole-stack acceptance probe. It adds the persisted
worker-runtime heartbeat to the readiness dependencies:

```json
{
  "status": "operational",
  "database": "reachable",
  "storage": "writable",
  "worker": "reachable",
  "activeWorkers": 1
}
```

It returns `503` with `status: "degraded"` when any dependency is unavailable
or every registered worker heartbeat is stale/stopped. An idle worker updates
this record independently of job progress; a long-running import therefore
does not become unhealthy merely because a progress counter is unchanged.

### `GET /health/operations`

This authenticated endpoint requires `operations:read`, which is granted only
to `ADMIN`. It returns dependency state, bounded per-process counters, a
five-minute rolling aggregate, and fixed alert codes:

```json
{
  "status": "operational",
  "generatedAt": "2026-08-10T00:00:00.000Z",
  "dependencies": {
    "database": "reachable",
    "storage": "writable",
    "worker": "reachable",
    "activeWorkers": 1
  },
  "telemetry": {
    "process": { "uptimeSeconds": 60, "inFlightRequests": 1 },
    "totals": {
      "requests": 20,
      "writes": 4,
      "successfulResponses": 18,
      "clientErrorResponses": 2,
      "serverErrorResponses": 0,
      "rateLimitRejections": 1
    },
    "rollingWindow": {
      "durationSeconds": 300,
      "requests": 20,
      "writes": 4,
      "clientErrors": 2,
      "serverErrors": 0,
      "serverErrorPercent": 0,
      "averageLatencyMs": 12,
      "p95LatencyMs": 30,
      "rateLimitRejections": 1
    },
    "lastRequestAt": "2026-08-10T00:00:00.000Z"
  },
  "alerts": [{ "code": "RATE_LIMIT_ACTIVITY", "severity": "INFO" }],
  "privacy": {
    "pathsIncluded": false,
    "queriesIncluded": false,
    "bodiesIncluded": false,
    "identifiersIncluded": false,
    "credentialsIncluded": false
  }
}
```

Possible alert codes are `DATABASE_UNREACHABLE`, `STORAGE_UNAVAILABLE`,
`WORKER_UNAVAILABLE`, `HTTP_SERVER_ERROR_RATE`, `HTTP_LATENCY_ELEVATED`, and
`RATE_LIMIT_ACTIVITY`. The service deliberately exposes no route path, query,
body, account/subject identifier, network address, token, or credential. Its
limits and metrics are local to one API process and reset on restart; they are
not a distributed limiter or central monitoring service.

All authenticated mutation operations (`POST`, `PUT`, `PATCH`, and `DELETE`)
also have a 120-request-per-actor 60-second application limit and may return
`429` with the same retry headers.

## 7. Subjects

### `GET /subjects`

Query parameters:

| Parameter | Type/default | Behaviour |
| --- | --- | --- |
| `page` | integer, default `1` | Must be within `1..100000`; invalid values return `400` |
| `pageSize` | integer, default `25` | Must be within `1..100`; invalid values return `400` |
| `search` | text | Searches ZERO ID, C1 ID, screening number, site, NSC, and visible text values |
| `site` / `siteCode` | text/list | Case-insensitive site code; comma-separated or repeated values |
| `status` / `overallStatus` | enum/list | Overall-status filter |
| `trafficLight` | enum/list | Traffic-light filter |
| `nsc` / `nscAssignment` | text | Case-insensitive partial NSC match |
| `assignmentState` | `assigned` / `unassigned` | Select subjects with or without an NSC Assignment |
| `centralReviewStatus` | text/list | Exact case-insensitive Central Review status; comma-separated or repeated values |
| `registrationDateFrom` / `registrationDateTo` | `YYYY-MM-DD` | Inclusive Registration Date range |
| `dueDateFrom` / `dueDateTo` | `YYYY-MM-DD` | Inclusive effective Stage 1 Due Date range |
| `showHidden` | boolean, default `false` | Include visible and hidden subjects |
| `isHidden` | boolean | Select hidden or visible subjects explicitly |
| `sort` | `field:direction` | Combined sort syntax, for example `subjectNumber:asc` |
| `sortBy` | field | Used with `sortOrder` |
| `sortOrder` | `asc` or `desc` | Default `asc` |

Supported sort fields:

```text
subjectNumber, zeroId, c1SubjectId, screeningNumber, site, currentSite,
registrationDate, centralReviewDueDate, dueDate, overallStatus, trafficLight,
createdAt, updatedAt, lastSyncedAt
```

Example:

```http
GET /api/subjects?site=Z08&status=OVERDUE&trafficLight=RED&page=1&pageSize=25&sort=subjectNumber:asc
```

Central Review work-queue example:

```http
GET /api/subjects?assignmentState=unassigned&centralReviewStatus=Pending&dueDateTo=2026-08-31&sort=centralReviewDueDate:asc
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

### `GET /subjects/stage-definitions/stage1`

Returns the backend-owned Stage 1 contract used by future UI/API clients:

- `ruleVersion` and explicit `APPROVED` approval status;
- all 32 current fields in display order, with types and required flags;
- the sole editable field (`nsc`), with every field marked non-overrideable;
- the conditional applicability rule for `central_review_cohort`;
- the Registration Date plus 14 calendar-day due-date rule;
- the `Australia/Sydney` overdue boundary;
- effective-value precedence; and
- status priority `OVERDUE > MISSING > PENDING > COMPLETE > NOT_APPLICABLE`.

Clients must display and consume this server-owned metadata. Batch 7H approval
covers the current fields, status, due-date, and retention rules; it does not
approve Stage 2 or activate Clinical One synchronization.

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
  "manualFields": []
}
```

`fields` is the canonical de-duplicated effective-field collection.
`monitoringValues` is currently a compatibility alias of the same collection.

### `GET /subjects/:id/sensitive-source-fields`

Permission: `subject:sensitive:read` (`ADMIN` only). The route returns the
customer-authorised direct source values for a fixed allowlist: first/last
name, date of birth, MRN, phone, email, town/city, state/country, postcode,
current hospital, oncologist name, and oncologist email. Values are not masked.
The preferred source is the latest v6 Clinical One API snapshot; before a v6
snapshot exists, the endpoint can read exact matching rows from the imported C1
CSV baseline.

The response is `ADMIN_ONLY`, `readOnly: true`, and uses the header
`Cache-Control: no-store, private`. It never returns an arbitrary raw row or
Oracle response.
Every read writes `SUBJECT_SENSITIVE_SOURCE_READ` audit metadata containing
only source mode and field counts, never the returned values. The web client
holds the response only in React memory, clears it at logout, and offers no
export action.

### `GET /subjects/:id/stages/:stageKey`

Returns the persisted typed projection and status snapshot for one subject and
stage. Batch 3 implements `stage1`; an unknown well-formed stage key returns
`stage: null` and an empty field list.

```json
{
  "stage": {
    "stageKey": "stage1",
    "overallStatus": "OVERDUE",
    "trafficLight": "RED",
    "dueDate": "2026-06-15T00:00:00.000Z",
    "calculatedAt": "2026-07-21T00:00:00.000Z",
    "ruleVersion": "stage1-v2"
  },
  "fields": [
    {
      "fieldKey": "nsc",
      "origin": "MANUAL",
      "valueType": "TEXT",
      "value": "QA",
      "fieldStatus": "COMPLETE",
      "isRequired": true,
      "isApplicable": true,
      "ruleVersion": "stage1-v2"
    }
  ]
}
```

The endpoint reads the current projection, not raw C1 event rows. Existing
subjects receive this projection after import, an NSC assignment change, or a
manual/daily recalculation job.

Stage 1 projections created under a retired rule version fail closed with
`409` instead of returning stale derived values. After deploying `stage1-v2`,
an administrator must queue one all-subject recalculation before acceptance.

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

### Legacy subject-control records

The supported API does not expose field-override or subject hide/restore write
routes. Historical override and hidden-state rows remain stored for audit and
a future owner-approved migration, but they do not change the current Stage 1
effective values. NSC Assignment is the only supported local subject write.

### `GET /subjects/:id/assignment-history`

Permission: `subject:history:read`. Supports `page` and `pageSize`. It returns
only the previous/current NSC values, reason, actor, and timestamp extracted
from retained audit records. It never returns full audit snapshots or other
subject fields.

### `GET /subjects/:id/history`

Permission: `subject:history:read`. Supports `page`, `pageSize`, and optional
exact `action` such as `SUBJECT_HIDE`. Results include safe actor metadata and
redacted snapshot-availability flags. Raw `beforeJson`/`afterJson` remain
available only through the separately authorised global audit reveal endpoint.

### `GET /subjects/:id/audit`

Legacy compatibility route. Returns the newest 100 audit entries for the
subject. Permission is `subject:history:read`. A missing subject returns
`404`. `beforeJson` and `afterJson` are never returned by this list endpoint.
Each record instead contains:

```json
"sensitiveDetails": { "available": true, "redacted": true }
```

Only a user with `audit:read` can deliberately retrieve those snapshots from
`GET /audit/:id/sensitive-details`.

Audit summary responses use `Cache-Control: no-store`.

## 8. Stage 2 report tracking

Stage 2 uses report-instance projection version `stage2-draft-v1`. Clinical
report values are read-only. The API has no create, patch, override, or delete
operation for a report value.

### `GET /subjects/:subjectId/reports`

Requires `report:read`, assigned to all five demonstration roles.

Query parameters:

| Parameter | Type/default | Behaviour |
| --- | --- | --- |
| `page` | integer, default `1` | `1..100000` |
| `pageSize` | integer, default `25` | `1..100` |
| `reportType` | text | Case-insensitive partial match |
| `status` | overall-status enum | Exact report status |
| `pendingFollowUp` | boolean | Exact pending-follow-up state |

Example response when reports exist:

```json
{
  "subject": {
    "id": "<subject-uuid>",
    "subjectNumber": "Z08-0001"
  },
  "stage": {
    "stageKey": "stage2",
    "overallStatus": "PENDING",
    "trafficLight": "AMBER",
    "pendingCount": 1,
    "completeCount": 1,
    "requiredCount": 0,
    "ruleVersion": "stage2-draft-v1"
  },
  "emptyState": null,
  "subjectReportCount": 2,
  "clinicalFieldsReadOnly": true,
  "data": [
    {
      "id": "<report-uuid>",
      "identity": {
        "sourceEventId": "<C1 event ID or stable title fallback>",
        "eventIdentitySource": "ID",
        "sourceFormId": "<C1 form ID or stable title fallback>",
        "formIdentitySource": "ID",
        "reportType": "Molecular Report",
        "repeatInstance": "1",
        "sourceKey": "<sha256>"
      },
      "reportType": "Molecular Report",
      "issueDate": "2026-07-01T00:00:00.000Z",
      "sentToSiteDate": "2026-07-02T00:00:00.000Z",
      "pendingFollowUp": true,
      "overallStatus": "PENDING",
      "trafficLight": "AMBER",
      "ruleVersion": "stage2-draft-v1",
      "revision": 1,
      "fields": [
        {
          "key": "report_type",
          "label": "Report Type",
          "sourceType": "C1",
          "valueType": "TEXT",
          "value": "Molecular Report",
          "status": "COMPLETE",
          "required": false,
          "editable": false
        }
      ]
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 25,
    "total": 2,
    "totalPages": 1
  }
}
```

For a subject with no tracking data, `data` is empty, `emptyState` is
`NOT_APPLICABLE`, and the Stage 2 status is `NOT_APPLICABLE`/`GREY`. This shape
is returned even before an existing subject has been backfilled. When a filter
has no matches but the subject does have reports, `data` is empty while
`subjectReportCount` remains non-zero and `emptyState` remains `null`.

`eventIdentitySource` and `formIdentitySource` are `ID`, `TITLE_FALLBACK`, or
`SYNTHETIC_FALLBACK`, so a client does not mistake an export-title fallback for
an authoritative Clinical One identifier.

`requiredCount` remains `0` in `stage2-draft-v1`; the project has not yet
confirmed which reports or fields are required. Report counts remain available
through status counters and list pagination.

### `GET /reports/:reportId`

Requires `report:read`. Returns:

```json
{
  "clinicalFieldsReadOnly": true,
  "report": {
    "id": "<report-uuid>",
    "reportType": "Molecular Report",
    "fields": []
  }
}
```

A missing UUID-shaped report identifier returns `404`; an invalid UUID returns
`400`.

### `POST /subjects/:subjectId/reports/rebuild`

Requires `report:manage`, assigned only to `ADMIN` and `DATA_MANAGER`. The
request has no body. It replays retained `RawC1Event` rows for the subject and
atomically refreshes the report-instance projection.
Any non-empty body is rejected with `400`; the endpoint cannot be used to
submit or alter report values.
If a source import has already observed rows for the subject and is still
pending/running/retrying, rebuild returns `409` rather than projecting an
incomplete snapshot.

```json
{
  "subjectId": "<subject-uuid>",
  "subjectNumber": "Z08-0001",
  "stageKey": "stage2",
  "ruleVersion": "stage2-draft-v1",
  "sourceRowCount": 24,
  "reportCount": 2,
  "skippedAsStale": false,
  "changes": {
    "created": 0,
    "updated": 1,
    "deleted": 0,
    "unchanged": 1
  },
  "stage": {
    "overallStatus": "PENDING",
    "trafficLight": "AMBER"
  }
}
```

The operation locks the subject before reading its source history. It prefers
the latest successful long-form import's exact
`RawEventObservation.sourceRowNumber`
order and uses raw-event creation order only for legacy pre-lineage data. It
skips unchanged report checksums, increments revision only for changed reports,
deletes stale current projections, and writes a `STAGE2_REPORTS_REBUILD` audit
entry. A snapshot older than the currently calculated Stage 2 status is
skipped and audited as `STAGE2_REPORTS_REBUILD_SKIPPED_STALE`. Raw events and
import-observation history are never deleted. The rebuild is a source
projection operation, not a clinical-value edit.

## 9. Import

Import, import-history, and background-job endpoints require the
`import:manage` permission (`ADMIN` and `DATA_MANAGER` by default).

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

Accepted response (`202 Accepted`):

```json
{
  "id": "<batch-uuid>",
  "fileName": "Subject-Data.csv",
  "fileType": "CSV",
  "status": "PENDING",
  "totalRows": 0,
  "insertedRows": 0,
  "updatedRows": 0,
  "failedRows": 0,
  "startedAt": "<timestamp>",
  "finishedAt": null,
  "jobId": "<job-uuid>",
  "accepted": true,
  "mode": "ASYNC"
}
```

All imports are asynchronous. `?mode=async` is accepted but unnecessary;
`?mode=sync` is rejected with `400`. The API stores the file and creates its
file metadata, background job, and import batch in one database transaction.
The worker streams the persisted CSV from the shared upload directory.

For each complete long-form subject snapshot, the worker first rebuilds the
approved Stage 1 projection and then the `stage2-draft-v1` report projection.
The batch-5 CSV path assumes a complete subject export: reports absent from that
snapshot are removed from the current projection while retained raw history is
left intact. Clinical One incremental API synchronization is implemented through
the separately guarded durable sync source; it does not change the complete-
snapshot semantics of this CSV import route.

Filename/extension and multipart failures are rejected before enqueueing.
Content and row-level parse failures occur in the worker and therefore appear
as a terminal batch/job state plus import error records rather than changing
the original `202` response.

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

Returns up to 500 row errors ordered by source row number. This list never
returns `rawRow`; it returns only row metadata, the error message, and
`sensitiveDetails: { "available": <boolean>, "redacted": true }`.

### `GET /import/batches/:id/errors/:errorId/sensitive-details`

Permission: `import:manage` (`ADMIN` and `DATA_MANAGER` by default).

This is the only endpoint that returns the selected error's `rawRow`. The
requested error must belong to the requested batch. Every successful reveal
writes an `IMPORT_ERROR_SENSITIVE_DETAILS_VIEWED` audit event with the viewer's
user ID. A client should call it only after an explicit user action and should
discard the response when the details are collapsed.

Import-error summary and sensitive-detail responses use
`Cache-Control: no-store`; the reveal response also includes legacy
`Pragma: no-cache` protection.

## 10. Background jobs

### `GET /jobs`

Optional query parameters:

| Parameter | Type/default | Behaviour |
| --- | --- | --- |
| `status` | `JobStatus` | Exact status filter |
| `type` | `IMPORT_CSV`, `RECALCULATE_STATUS`, or `C1_INCREMENTAL_SYNC` | Exact job-type filter |
| `page` | integer, default `1` | Minimum 1 |
| `pageSize` | integer, default `25` | `1..100` |

The response contains `data` plus pagination. Import jobs include a compact
batch summary. Clinical One jobs include their safe run counters, execution
mode, mapping version, source window, and cursor metadata. A subject counts as
successfully processed only after its sanitized snapshot has been linked and
projected into the existing Stage 1 field/status models.

The permission-controlled sync API creates fixture or API jobs from the
deployment-selected single-study profile. The worker-side API adapter remains
fail-closed: it requires `C1_API_SYNC_ENABLED=true`, a published blocker-free
mapping, matching study/mode context, and valid client configuration before it
loads credentials. Fixture jobs remain unavailable in production.

### `GET /jobs/:id`

Returns progress counters, current status, lease/heartbeat information,
`lastError`, ordered attempt history, import-batch detail, and persisted-file
metadata. It does not return the server filesystem path or file contents.

### `POST /jobs/:id/retry`

Only a `FAILED` or `CANCELLED` job may be manually retried. The operation
returns the job to `PENDING`, preserves earlier attempts, clears the active
lease/error, and creates an audit entry. Retrying any other status returns
`400`.

Retry permission is selected from the persisted job type: imports require
`IMPORT_MANAGE`, status recalculation requires `STATUS_MANAGE`, and Clinical
One synchronization requires `SYNC_MANAGE`.

Workers atomically claim one available job with a PostgreSQL row lock. An
unexpected handler failure uses exponential backoff up to `JOB_MAX_ATTEMPTS`.
A job left `RUNNING` after a worker crash is recovered after
`JOB_STALE_AFTER_SECONDS`.

### `POST /jobs/recalculate-status`

Role: `ADMIN`. Returns `202 Accepted` with a durable
`RECALCULATE_STATUS` job.

```json
{
  "stageKey": "stage1",
  "asOf": "2026-07-21"
}
```

Both properties are optional. `stageKey` currently accepts only `stage1`, and
an omitted `asOf` uses the current time. The worker UUID-pages every subject,
uses bounded concurrency, persists progress and heartbeat, and applies the
same retry/stale-lease recovery as imports. The configured daily scheduler
uses a unique time-zone date key so multiple workers enqueue at most one daily
job.

## 11. Configuration and safe subject query

Configuration read/query endpoints require `config:read`; subject query also
requires `subject:read`. All demonstration roles have both. Mutation and
lifecycle endpoints require `config:manage`, assigned only to `ADMIN`.

### `GET /configurations`

Lists profiles with their active-version identity and version count. It does
not return historical document bodies.

### `POST /configurations/profiles`

Creates a profile and empty version 1 in `DRAFT`:

```json
{
  "key": "subject-dashboard",
  "name": "Subject Dashboard",
  "description": "Project filter profile"
}
```

### `POST /configurations/import`

Imports schema `1.0` JSON as the next `DRAFT`; it never activates implicitly.
The body may be read directly from a project-controlled JSON file:

```json
{
  "schemaVersion": "1.0",
  "profile": {
    "key": "subject-dashboard",
    "name": "Subject Dashboard",
    "description": "Project filter profile"
  },
  "filters": [
    {
      "key": "site",
      "label": "Site",
      "description": "One or more site codes",
      "sourceKind": "BUILTIN",
      "fieldKey": "site",
      "stageKey": null,
      "operator": "IN",
      "valueType": "TEXT",
      "allowedValues": null,
      "isEnabled": true,
      "displayOrder": 10
    }
  ]
}
```

A document contains at most 50 uniquely keyed filters. Keys use lowercase
letters, digits, `_`, and `-`, starting with a letter.

### `GET /configurations/:profileKey`

Returns profile metadata, compact version history, and the active version with
ordered filters. An existing profile can have no active version while its
first draft is being prepared.

### `GET /configurations/:profileKey/filter-contract`

Returns only the active, enabled fields needed to construct a Filter UI. This
is the stable frontend contract; clients do not need to interpret Prisma or the
configuration-management document:

```json
{
  "profile": {
    "key": "subject-dashboard",
    "name": "Subject Dashboard",
    "description": "Project filter profile"
  },
  "configuration": {
    "versionNumber": 1,
    "checksum": "<sha256>",
    "activatedAt": "<timestamp>"
  },
  "limits": {
    "maxFiltersPerQuery": 20,
    "maxPageSize": 100
  },
  "sort": {
    "defaultField": "subjectNumber",
    "defaultOrder": "asc",
    "fields": ["subjectNumber", "site", "stage1DueDate"],
    "orders": ["asc", "desc"]
  },
  "filters": [
    {
      "key": "site",
      "label": "Site",
      "description": "One or more site codes",
      "operator": "IN",
      "valueType": "TEXT",
      "allowedValues": null,
      "cardinality": "MANY",
      "displayOrder": 10
    }
  ]
}
```

`cardinality` is `ONE`, `MANY`, or `RANGE` and tells the final UI how many
values to collect. The server still validates every value; this response is not
an authorization bypass.

### `GET /configurations/:profileKey/export`

Without a query parameter, exports the active version in the import document
shape. `?version=2` exports that exact historical version. Export order and the
version checksum are deterministic.

### `GET /configurations/:profileKey/versions/:versionNumber`

Returns one version and ordered filters, including status, checksum, validation
report, and lifecycle timestamps.

### `POST /configurations/:profileKey/versions`

Clones the latest version into a new `DRAFT`. To select a source explicitly:

```json
{ "sourceVersion": 2 }
```

### Draft filter CRUD

Add a filter:

```http
POST /configurations/:profileKey/versions/:versionNumber/filters
```

The body is one filter object from the import schema. `PATCH` the same resource
with only changed properties, or `DELETE` it by filter key. All three operations
return `409` unless the version is `DRAFT`; each refreshes the document checksum
and creates an audit event.

### Validate, activate, and rollback

```http
POST /configurations/:profileKey/versions/:versionNumber/validate
POST /configurations/:profileKey/versions/:versionNumber/activate
POST /configurations/:profileKey/rollback
```

Rollback body:

```json
{ "versionNumber": 1 }
```

Validation returns `{ "report": { "valid", "errors", ... }, "version": ... }`.
An invalid report leaves the version in `DRAFT`. A valid report transitions it
to `VALIDATED`. Activation accepts only `VALIDATED`, retires the current active
version, and makes the selected version `ACTIVE` in one transaction. Rollback
accepts only a previously `RETIRED` version. Validated, active, and retired
content is immutable; clone it to make further changes.

### `POST /configurations/:profileKey/query/subjects`

Executes filters from the profile's `ACTIVE` version and returns `200`:

```json
{
  "filters": [
    { "key": "site", "value": ["Z08"] },
    { "key": "overall_status", "value": ["OVERDUE", "MISSING"] }
  ],
  "page": 1,
  "pageSize": 25,
  "sortBy": "subjectNumber",
  "sortOrder": "asc"
}
```

Response prefix:

```json
{
  "configuration": {
    "profileKey": "subject-dashboard",
    "versionNumber": 1,
    "checksum": "<sha256>"
  },
  "data": [],
  "pagination": {}
}
```

The client supplies only configured logical keys and values. Operators and
data sources come from the active immutable definition. Unsupported/disabled
keys, duplicate keys, bad types, enum values, dates, or `allowedValues` return
`400`. Hidden subjects are excluded unless an active `is_hidden` filter is
explicitly submitted.

Whitelisted built-ins are `subject_number`, `c1_subject_id`,
`screening_number`, `site`, `registration_date`, `overall_status`,
`traffic_light`, `is_hidden`, and `last_synced_at`. Projection filters are
restricted to known `stage1` typed fields; no raw event field is queryable.

## 12. Personal saved subject filters

Saved filters are personal UI preferences, not shared configuration and not
clinical source data. Every demonstration role may create and manage its own
entries. An ID owned by another user is returned as `404`; there is no endpoint
for an administrator to read or mutate another user's saved filters.

Each entry is pinned to the immutable configuration version that validated it.
Activating a new configuration therefore does not silently change an existing
saved query. The response reports `configuration.isCurrent`; the explicit
rebase endpoint is the only operation that moves an entry to the current
active version.

Limits and uniqueness rules:

- at most 50 saved filters per user and configuration profile;
- at most 20 conditions in one saved filter;
- names are unique after trimming and case folding per user/profile;
- at most one default entry per user/profile;
- ordering is deterministic: default first, then `displayOrder`, creation time,
  and ID;
- mutations use a positive `expectedRevision` to prevent lost updates.

### `GET /saved-filters/sidebar?profileKey=subject-dashboard`

Returns the active `filter-contract` and the caller's ordered saved-filter list
in one response. This is the preferred initial request for a future Filter
sidebar.

### `GET /saved-filters?profileKey=subject-dashboard`

Returns the caller's ordered entries, the current active-version identity, and
the saved-filter limit. Each entry includes its normalized criteria and pinned
configuration identity.

### `POST /saved-filters`

Creates and returns a personal entry with revision 1:

```json
{
  "profileKey": "subject-dashboard",
  "name": "My overdue sites",
  "description": "Personal monitoring queue",
  "filters": [
    { "key": "site", "value": ["Z08", "PYTEST"] },
    { "key": "overall_status", "value": ["OVERDUE", "MISSING"] }
  ],
  "sortBy": "stage1DueDate",
  "sortOrder": "asc",
  "isDefault": true,
  "displayOrder": 10
}
```

The server resolves operators and types from the active whitelist, normalizes
dates/enums/booleans, removes duplicate `IN` values, orders criteria by the
definition order, and persists the normalized result. Unknown, disabled,
duplicate, or invalid keys/values return `400`.

### `GET /saved-filters/:id`

Returns one caller-owned entry:

```json
{
  "id": "<uuid>",
  "profileKey": "subject-dashboard",
  "name": "My overdue sites",
  "description": "Personal monitoring queue",
  "filters": [],
  "sortBy": "stage1DueDate",
  "sortOrder": "asc",
  "isDefault": true,
  "displayOrder": 10,
  "revision": 1,
  "configuration": {
    "versionNumber": 1,
    "checksum": "<sha256>",
    "status": "ACTIVE",
    "isCurrent": true
  },
  "createdAt": "<timestamp>",
  "updatedAt": "<timestamp>"
}
```

### `PATCH /saved-filters/:id`

Requires `expectedRevision` and at least one changed property. All create
properties except `profileKey` are patchable. A successful update increments
the revision. A stale revision returns `409` with the current revision in the
problem detail.

```json
{
  "expectedRevision": 1,
  "name": "Updated queue",
  "isDefault": false
}
```

### `POST /saved-filters/:id/rebase`

```json
{ "expectedRevision": 2 }
```

If the entry already uses the active configuration, this returns
`{ "rebased": false, ... }` without incrementing its revision. Otherwise the
server validates every stored condition against the new active contract and,
on success, pins it and increments the revision. Removed keys, changed types,
or newly disallowed values return `409`; no partial change is persisted.

### `POST /saved-filters/:id/query/subjects`

Executes the pinned version, including when that version has since become
`RETIRED`. The optional body controls pagination only:

```json
{ "page": 1, "pageSize": 25 }
```

The response includes a compact saved-filter/version identity followed by the
standard `data` and `pagination` members. Hidden subjects remain excluded
unless the saved criteria explicitly contain the approved `is_hidden` filter.

### `GET /saved-filters/:id/export/subjects`

Requires the existing `export:read` permission in addition to ownership and
subject access. It exports every matching row using the same protected CSV
format as `/export/subjects`, with `Cache-Control: no-store`.

### `DELETE /saved-filters/:id?expectedRevision=2`

Hard-deletes only the personal preference and returns its ID. It never deletes
configuration, subjects, projections, or C1 values. Create/update/rebase/delete
actions are audited, but audit snapshots contain only the profile/version,
filter keys/count, sort, default/order, and revision. Filter values, names, and
descriptions are deliberately omitted.

## 13. Dashboard and analytics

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

`lastSyncAt` is the newest completion time across a successful durable
`ClinicalOneSyncRun`, a legacy successful `SyncJob`, and a successful or
partially successful file import. This keeps the UI current after the Batch 7I
durable API path while preserving earlier ingestion compatibility.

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

## 14. Export

### `GET /export/subjects`

Accepts the same filtering and sorting parameters as `GET /subjects`. Paging
parameters are ignored for output size: every matching subject is exported.

Response content type:

```text
text/csv; charset=utf-8
```

The response uses `Content-Disposition: attachment; filename="zero2-subjects.csv"`
and cannot be cached.

The CSV contains a UTF-8 BOM for Excel compatibility. Cells beginning with a
spreadsheet formula trigger (`=`, `+`, `-`, or `@`) are prefixed so Excel
treats them as literal text. Internal `fieldValues` JSON is not exported.

Principal columns include:

```text
registrationDate, zeroId, nscAssignment, site, Stage 1 fields,
centralReviewDueDate, centralReviewStatus, overallStatus, trafficLight,
status counters, isHidden, statusCalculatedAt, lastSyncedAt, updatedAt
```

### `POST /export/subjects/selection`

Exports the complete Stage 1 CSV columns for the exact subject sequence sent
by the current-results UI action:

```json
{
  "subjectIds": [
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000001"
  ]
}
```

IDs are deduplicated while preserving their first occurrence. An empty array
returns a header-only CSV. At most 2,000 UUIDs are accepted per request.

## 15. Audit

### `GET /audit`

Optional query:

```text
take=<number>
```

The default is 100 and the upper cap is 500. Results are newest first. The list
is always redacted: it omits `beforeJson` and `afterJson` and reports only
whether sensitive details are available.

### `GET /audit/:id/sensitive-details`

Permission: `audit:read` (`ADMIN` and `AUDITOR` by default).

Returns `beforeJson` and `afterJson` for exactly one audit record after a
deliberate request. Every successful reveal writes an
`AUDIT_SENSITIVE_DETAILS_VIEWED` audit event with the viewer's user ID. Clients
must keep snapshots collapsed by default and clear them from UI state when the
user hides them.

The reveal response also uses `Cache-Control: no-store` and
`Pragma: no-cache`.

## 16. Clinical One synchronization control plane

Read endpoints require `sync:read`; manual trigger requires `sync:trigger`.
Both are assigned to `ADMIN` and `NCC_MONITOR`. Schedule mutation requires
`sync:manage`, assigned only to `ADMIN`. No endpoint returns credentials,
tokens, or raw Oracle response values.

### `GET /sync/clinical-one/status`

Returns the non-secret study/mode/source/mapping profile, persistent schedule,
safe readiness codes, cursor and lease state, active run, latest run, and latest
successful run. Readiness inspection does not make a Clinical One network
request. For an API source, `readiness.uatAcceptance` also returns only the
selected acceptance ID/fingerprint, whether it passed strict validation,
whether the narrow Batch 7I profile is active, and five authorization booleans.
It never returns the evidence report, credentials, or subject information.

### `GET /sync/clinical-one/runs`

Optional exact filters: `status`, `execution`, `source`, and `trigger`. Pagination
uses `page` (default 1) and `pageSize` (`1..100`, default 25). Each run includes
its source window, cursor metadata, safe counters/error code, and compact
background-job progress.

### `GET /sync/clinical-one/runs/:id`

Returns the run, background job attempts, and ordered safe error records. An
error record contains only `attemptNumber`, `phase`, `errorCode`, `retryable`,
timestamps, and an optional 64-character one-way subject reference. It omits
raw identifiers, Oracle request/response bodies, URLs, credentials, tokens, and
clinical values.

### `POST /sync/clinical-one/runs`

Returns `202 Accepted`. A full request is:

```json
{ "execution": "FULL" }
```

Full discovery calls the Events endpoint separately for the configured
new-subject event, `DataElement_Change`, and `Visit_Complete` for adjacent
server-owned date windows from `C1_SYNC_FULL_START_UTC` to the current run
instant, and deduplicates their subject IDs. Each API window is capped by
`C1_SYNC_FULL_WINDOW_MINUTES` (at most 31 days). The composite path falls back
from tenant-rejected `Enrolled` to the documented `New` and `Screened` request
filters. On success it establishes/advances the incremental cursor.

An incremental request accepts no client window:

```json
{ "execution": "INCREMENTAL" }
```

The server ends the window at the current UTC second and starts from the last
successful cursor minus the configured overlap, or from the configured initial
lookback when no cursor exists.

An explicit reprocess request is:

```json
{
  "execution": "REPROCESS",
  "windowStart": "2026-08-04T00:00:00.000Z",
  "windowEnd": "2026-08-04T01:00:00.000Z"
}
```

Start must precede end and the default maximum is 31 days. Reprocessing never
advances or regresses the incremental cursor. Identical execution/source/study/
mode/window/mapping requests reuse one durable job identity. A second distinct
manual run is rejected while another sync is queued or running. Both window
timestamps must include `Z` or an explicit UTC offset; date-only and
timezone-less values return `400`.

The customer-authorised v6 acceptance schema permits manual `FULL`,
`INCREMENTAL`, and `REPROCESS` plus scheduled `INCREMENTAL` in the TEST tenant.
Production remains false. A strict acceptance can be backed by either a real
normal-incremental PASS with observed subjects or a real exact approved-subject
REPROCESS PASS; both reports are sanitized and verify cleanup.

`GET /sync/clinical-one/status` exposes only the non-secret acceptance state
and five authorization booleans. The current customer-demonstration web client
shows all synchronisation controls to roles that already hold the corresponding
RBAC permission, even while readiness or an individual API operation is not
accepted. The API remains the enforcement point and may reject a submitted
operation without starting a Clinical One request.

### `POST /sync/clinical-one/runs/:id/retry`

Returns `202 Accepted` after applying the normal durable-job retry rules.
`ADMIN` and `NCC_MONITOR` both have `sync:trigger`; retry is scoped to Clinical
One runs and does not grant generic import-job management. An API retry repeats
the current acceptance check and cannot expand the accepted execution scope.

### `POST /sync/clinical-one/runs/:id/reprocess`

Returns `202 Accepted` and queues the exact window of the selected prior
incremental/reprocess run under the current mapping version. A prior `FULL` run
is rejected with `400`; repeat it with a new `FULL` request instead. The same
deduplication and cursor-isolation rules apply as for a direct reprocess body.

### `GET /sync/clinical-one/mappings`

Returns the selected version plus registered immutable versions. Each item is
safe metadata only: version, SHA-256 fingerprint, status, study/mode/stage,
study versions, activation blockers, and source/field counts.

### `GET /sync/clinical-one/mappings/:mappingVersion`

Returns the same safe metadata for exactly one registered version. Unknown or
invalid versions return `404`; the route never returns field values, secrets,
or credentials.

### `PATCH /sync/clinical-one/mapping`

```json
{ "mappingVersion": "zero2-test-stage1-1.0.0.37-v1" }
```

Permission: `sync:manage` (`ADMIN`). Selection requires a registered mapping
whose study/mode matches the configured control plane, is rejected while a run
is active, persists in PostgreSQL, and writes a before/after audit event. A
selected `DRAFT` mapping remains blocked from real API activation. Immutable
`v6` is `PUBLISHED`, but the checked-in default deliberately remains `v1` and
the API and scheduler gates remain false.

### `PATCH /sync/clinical-one/schedule`

```json
{
  "enabled": true,
  "intervalMinutes": 60,
  "overlapSeconds": 60,
  "initialLookbackMinutes": 60
}
```

The interval must be one of `10`, `30`, or `60`; overlap is `0..600`, and initial lookback is
`1..44640` minutes. Enabling is rejected unless readiness is green. Changes are
persisted and audited. Multiple workers atomically compete for one due schedule
slot in PostgreSQL; the study/mode cursor lease independently prevents
overlapping execution. A validated customer-authorised v6 acceptance permits
scheduled TEST incremental execution; otherwise the request fails safely with
`AUTOMATIC_SCHEDULE_NOT_APPROVED`.

The retired `/sync/refresh`, `/sync/jobs`, and `/sync/logs` mock routes no longer
exist. Non-production synthetic acceptance uses the same durable endpoints with
`C1_SYNC_SOURCE=FIXTURE`.

## 17. Administrator operational details

### Audit details and logs

- `GET /audit/:id` returns one redacted audit detail plus its safe virtual log
  folder.
- `GET /audit/:id/logs` returns the read-only virtual folder metadata.
- `GET /audit/:id/logs/:fileName` returns the corresponding structured text
  log. It excludes before/after snapshots and credentials.
- `GET /audit/:id/sensitive-details` remains the deliberate, separately
  audited reveal path for protected snapshots.

These routes require `audit:read` (`ADMIN` or `AUDITOR`).

### Background-job logs

- `GET /jobs/:id` includes its virtual `logFolder`.
- `GET /jobs/:id/logs` lists the structured log file.
- `GET /jobs/:id/logs/:fileName` opens or downloads that log.

The log is reconstructed from durable job, attempt, import-summary and safe
Clinical One error records. Clinical One subject references and credentials are
excluded. These routes retain the existing `import:manage` boundary (`ADMIN`
or `DATA_MANAGER`).

### Filter profile deletion

`DELETE /configurations/profiles/:profileKey` requires `config:manage`
(`ADMIN`). Only profiles created through the API/UI, including newly imported
profiles, may be deleted. Seeded system profiles have no creator and are
protected. Deleting a user-created profile also deletes its versions, filter
definitions and saved views in one transaction and writes an audit event.

### Clinical One administrator credentials

- `GET /sync/clinical-one/credentials` returns secret-free status.
- `POST /sync/clinical-one/credentials` installs a manually entered client ID
  and secret.
- `POST /sync/clinical-one/credentials/discover` checks only the documented
  exact candidate paths.
- `DELETE /sync/clinical-one/credentials` removes the administrator-managed
  runtime file.

All four routes require `config:manage` (`ADMIN`). Mutations additionally
require `C1_ADMIN_CREDENTIALS_ENABLED=true`. The response contains only a
masked client ID and a short fingerprint; the secret is never returned or
audited. Credential installation does not enable API sync, automatic
scheduling, production mode, a test subject scope, or a UAT gate.

## 18. Security and data-handling notes

- Never log or commit JWTs, `.env`, database dumps, or Clinical One exports.
- Replace demo credentials and the Docker database password before any shared
  deployment.
- Configure an explicit `CORS_ORIGIN`; wildcard credentialed CORS is rejected.
- Raw events intentionally retain source clinical data for traceability. API
  consumers should use projected subject fields unless raw-data access has a
  separately approved use case.
- General subject APIs and CSV export expose presence booleans rather than
  direct identity/contact values. The separate administrator-only
  `/subjects/:id/sensitive-source-fields` endpoint intentionally returns the
  customer-authorised direct values and is audited, no-store, read-only, and
  excluded from export.
- Stage 2 report fields are projected from retained C1 events and always return
  `editable: false`; rebuild authorization does not grant clinical editing.
  Unconfirmed report questions are retained as non-visible projection rows and
  are not returned until a later project-approved rule version exposes them.
- Personal saved-filter values are returned only to their owner and are never
  copied into audit snapshots. They still must not contain unnecessary direct
  identifiers in names or descriptions.
- Import-error source rows and audit snapshots are excluded from collection
  responses. Their dedicated reveal endpoints remain clinical data, are
  permission-controlled and audited, and are not suitable for browser storage
  or public logs.
- Persisted uploads and PostgreSQL are separate durable Docker volumes. Both
  require approved backup, encryption, retention, archival, and deletion rules
  before production use.
