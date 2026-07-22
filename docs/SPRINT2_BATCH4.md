# Sprint 2 — Batch 4: versioned filter configuration and safe query middleware

Baseline: Sprint 2 batch 3 commit `42caba2`.

## Outcome

Frontend middleware can discover and execute an active filter profile without
hard-coding Prisma columns. Administrators can supply a small JSON document or
manually manage filters through REST endpoints, validate a draft, activate it,
and roll back to a previously active version.

Configuration changes affect only query/display behaviour. They cannot alter
Clinical One values, raw history, the effective Stage 1 projection, or the
unconfirmed `stage1-v1` clinical calculation rules.

## Implemented

- Added `ConfigurationProfile`, immutable `ConfigurationVersion` content after
  validation, and per-version `FilterDefinition` records.
- Implemented `DRAFT → VALIDATED → ACTIVE → RETIRED` lifecycle. Only `DRAFT`
  versions can be edited; only `VALIDATED` versions can be activated.
- Added JSON import/export with schema version `1.0`, deterministic field
  ordering, and a SHA-256 configuration checksum.
- Added profile creation, version cloning, filter create/update/delete,
  validation, activation, and rollback endpoints for future UI use.
- Added a trusted default profile at
  `config/default-subject-filters.json`. The idempotent seed creates it only
  when the profile is absent and never replaces project-managed versions.
- Added read access to configuration metadata for all five demonstration
  roles; configuration mutation remains admin-only.
- Added parameterized, Prisma-only query compilation from active filter
  definitions. A request supplies a filter key and value, never a database
  column, raw operator, SQL fragment, or Prisma object.
- Added fixed whitelists for supported Subject columns, Stage 1 projection
  fields, type/operator combinations, input counts, lengths, dates, enums, and
  allowed values.
- Added row locking for version allocation, draft mutation/validation, and
  activation/rollback so concurrent administrators cannot validate stale
  edits, create duplicate version numbers, or leave multiple active versions.
- Added audit events for profile/version/filter changes and lifecycle actions.

## JSON document

The import/export contract is intentionally small:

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
      "description": "One or more exact site codes",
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

Import always creates the next `DRAFT` version. It never silently activates a
document. Export without `?version=` returns the active version; an explicit
version number exports that historical version.

## Lifecycle

```text
create/import/clone
        ↓
      DRAFT  ← filter CRUD allowed
        ↓ validate (whitelist/type/operator checks)
    VALIDATED
        ↓ activate
      ACTIVE
        ↓ later activation
     RETIRED
        ↓ rollback may reactivate this exact immutable version
      ACTIVE
```

Validation with errors returns a report and leaves the version in `DRAFT`.
After validation, edits require cloning a new draft. Activation retires the
previous active version in the same transaction.

## Safe query contract

```http
POST /api/configurations/subject-dashboard/query/subjects
Authorization: Bearer <token>
Content-Type: application/json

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

The result includes the profile key, active version number, and checksum used
to compile the query, followed by the standard subject `data` and `pagination`
shape. Hidden subjects are excluded unless an enabled active `is_hidden`
filter is explicitly submitted.

Supported built-in sources in this batch are:

```text
subject_number, c1_subject_id, screening_number, site, registration_date,
overall_status, traffic_light, is_hidden, last_synced_at
```

Projection sources are limited to known `stage1` fields persisted by batch 3.
Text/status fields support `EQUALS`, `CONTAINS`, or `IN`; date/number fields
support `EQUALS`, `GTE`, `LTE`, or `BETWEEN`; booleans support `EQUALS`.
Individual built-ins can be narrower, for example enum status fields do not
support `CONTAINS`.

## API summary

- `GET /configurations`
- `POST /configurations/profiles`
- `POST /configurations/import`
- `GET /configurations/:profileKey`
- `GET /configurations/:profileKey/export?version=2`
- `GET /configurations/:profileKey/versions/:versionNumber`
- `POST /configurations/:profileKey/versions`
- `POST /configurations/:profileKey/versions/:versionNumber/validate`
- `POST /configurations/:profileKey/versions/:versionNumber/activate`
- `POST /configurations/:profileKey/rollback`
- `POST/PATCH/DELETE /configurations/:profileKey/versions/:versionNumber/filters/...`
- `POST /configurations/:profileKey/query/subjects`

All paths are also exposed under `/api/v1`. Read/query routes require
`config:read`; query additionally requires `subject:read`. Mutating routes
require `config:manage`, assigned only to the demonstration `ADMIN` role.

## Database and seed

Migration `20260721040000_sprint2_batch4_configuration_filters` adds three
enums, the three configuration tables, indexes, uniqueness constraints, and
foreign keys. It does not alter subject, raw event, projection, import, or audit
history.

The Docker runner now includes the `config` directory so production seed can
install the trusted default profile. If `subject-dashboard` already exists,
the seed logs that it was left unchanged.

## Verification

At this handoff, 31 Jest suites (92 tests), lint, Prisma schema validation,
the production build, default JSON whitelist validation, and Python test-pack
syntax checks pass locally. The extended pytest pack now exercises JSON import,
validation, activation, export, configured query execution, and read-only role
denial. The migration and real-data suite still require the normal
Docker-capable UAT before deployment acceptance.
