# Phase 3 — Filter Backend

Release: `2.6.0-filter-backend`

Phase 3 supplies the backend contract required by the final Filter sidebar. It
does not implement or modify the formal UI. The checked-in React application
remains a reference/integration client only.

## Outcome

The backend now separates two concepts that the UI must not combine:

1. `ConfigurationVersion` + `FilterDefinition` are the administrator-owned,
   versioned whitelist of fields, operators, types, and allowed values.
2. `SavedSubjectFilter` is one user's personal combination of approved logical
   keys and values, sort order, default flag, and sidebar order.

This preserves the existing safe-query compiler while making sidebar state
durable and deterministic.

## Delivered scope

- active UI-neutral filter and sort contract;
- owner-scoped saved-filter list/detail/create/update/delete;
- one personal default per profile;
- deterministic sidebar ordering;
- immutable configuration-version pinning;
- explicit compatibility-checked rebase;
- optimistic revision conflicts for update/rebase/delete;
- pinned saved-filter subject query and full CSV export;
- database constraints and exact migration verification;
- minimal, value-redacted audit metadata;
- OpenAPI, unit, contract, database-helper, and Docker smoke coverage.

No Clinical One value, Subject row, Stage 1 projection, Stage 2 report, manual
field, override, or historical hidden record is changed by this phase.

## Data model

```text
User ── owns ──> SavedSubjectFilter
                     │
                     ├── profileId
                     └── configurationVersionId
                              │
                              └──> immutable FilterDefinition rows
```

The migration is:

```text
prisma/migrations/20260806020000_saved_subject_filters/migration.sql
```

Database-enforced invariants:

- the pinned configuration version must belong to the same profile;
- names are unique after trimming/case folding per owner/profile;
- at most one default entry exists per owner/profile;
- criteria are a JSON array containing at most 20 entries;
- `sortOrder` is `asc` or `desc`;
- `displayOrder` is `0..100000`;
- `revision` is at least 1.

The service also enforces at most 50 saved entries per owner/profile. Mutations
lock the owner row, which serializes concurrent preference changes for that
user and makes default/name/count rules deterministic.

## Configuration pinning

A saved view stores normalized criteria against the currently active immutable
configuration version. If an administrator later activates a different
version, the saved view continues to execute with its original definitions.
The response exposes:

```json
{
  "configuration": {
    "versionNumber": 1,
    "checksum": "<sha256>",
    "status": "RETIRED",
    "isCurrent": false
  }
}
```

The UI may show that the view is out of date and offer Rebase. Rebase validates
all stored keys and values against the new active contract in one transaction.
If a field was removed, its type changed, or a value is no longer permitted,
the server returns `409` and leaves the saved view unchanged.

## Normalization and query safety

Clients submit logical keys only. The server resolves field, operator, type,
and source from the pinned definitions. It rejects raw Prisma objects, column
names, SQL, duplicate keys, disabled keys, invalid dates/ranges, invalid enums,
and values outside `allowedValues`.

Before persistence it:

- trims and type-checks values;
- preserves canonical `YYYY-MM-DD` inputs for inclusive calendar-day ranges
  and converts timestamp inputs to ISO instants;
- normalizes supported enums;
- removes duplicate `IN` values case-insensitively for text;
- rejects a `BETWEEN` start after its end;
- orders criteria by definition `displayOrder` and key.

Hidden subjects remain excluded unless the approved `is_hidden` filter is
explicitly present.

## Permissions and privacy

New permissions:

```text
saved-filter:read
saved-filter:manage
```

Every demonstration role receives both because these endpoints mutate only the
caller's preferences, not clinical data. Every lookup includes `ownerId`; a
different user's ID is indistinguishable from a missing ID (`404`). There is no
global/shared-filter API and no administrator override of ownership.

CSV export additionally requires the existing `export:read` permission, so it
remains available only to `ADMIN`, `DATA_MANAGER`, and `NCC_MONITOR` in the
demonstration map.

Create, update, rebase, and delete write audit events. Their snapshots include
only profile/configuration identity, filter count/keys, sort, default/order,
and revision. They exclude:

- filter values;
- saved-filter name and description;
- returned subject rows;
- CSV content.

All API responses use the existing no-store security middleware; saved CSV also
sets explicit no-cache headers.

## API contract

Paths are available under both `/api` and `/api/v1`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/configurations/:profileKey/filter-contract` | Active fields, cardinality, values, limits, and sort contract |
| `GET` | `/saved-filters/sidebar?profileKey=...` | Contract plus caller's ordered sidebar entries |
| `GET` | `/saved-filters?profileKey=...` | Caller-owned entries for one profile |
| `POST` | `/saved-filters` | Create and pin to the active version |
| `GET` | `/saved-filters/:id` | Read one caller-owned entry |
| `PATCH` | `/saved-filters/:id` | Update with `expectedRevision` |
| `POST` | `/saved-filters/:id/rebase` | Move to current active version if compatible |
| `POST` | `/saved-filters/:id/query/subjects` | Execute pinned criteria |
| `GET` | `/saved-filters/:id/export/subjects` | Export all matching rows |
| `DELETE` | `/saved-filters/:id?expectedRevision=...` | Delete the preference only |

The complete request/response examples are in `docs/API_REFERENCE.md`.

## Frontend handoff

The final sidebar should use this sequence:

1. call `GET /saved-filters/sidebar?profileKey=subject-dashboard` after login;
2. render controls from `contract.filters` and `contract.sort`, not hard-coded
   database fields;
3. keep unsaved working criteria in local component state;
4. create/update personal entries only after an explicit user action;
5. send the latest `revision` on update, rebase, and delete;
6. on `409`, refresh the entry and let the user decide whether to retry;
7. show an update indicator when `configuration.isCurrent` is false;
8. execute an entry through its saved-filter query endpoint so its pinned
   semantics are preserved;
9. show export only when `/auth/me` includes `export:read`.

The UI must not infer an operator from a label, send SQL/field paths, silently
rebase, expose another user's saved filters, or treat saved preferences as C1
clinical data.

## Verification completed in the development workspace

The following passed on 6 August 2026:

- ESLint;
- 64 backend Jest suites, 306 tests;
- 18 foundation/database-helper tests;
- NestJS production build;
- Prisma client generation and schema validation;
- 5 frontend Vitest files, 11 tests;
- frontend TypeScript/Vite production build;
- OpenAPI route/version checks.

The Docker smoke script is now 12 steps and adds create, sidebar discovery,
pinned query, protected export, revision update, no-op current rebase, and
delete. Database verification expects all 14 committed migrations and the new
saved-filter invariants.

## Windows/Docker acceptance

After copying this branch/package into the existing project folder:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"

npm.cmd ci
npm.cmd run db:generate
npm.cmd run verify:all

pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_docker_stack.ps1
```

The existing database volume should be preserved. `prisma migrate deploy`
applies only the new additive migration. Do not delete the volume for this
upgrade. Expected final messages include:

```text
Database verification passed: 14 migrations, ... Stage 1 and saved-filter invariants valid.
ZERO2 Phase 3 Filter backend smoke test passed.
ZERO2 Phase 3 Filter backend Docker verification passed.
```

If only code was rebuilt and the stack is already healthy, `-SkipBuild` is
valid after the new images have been built; otherwise omit it.

## Deliberately deferred

- final Filter sidebar visuals and interactions;
- shared/team/global saved views;
- dynamic option lookup endpoints beyond configured `allowedValues`;
- per-user column layout preferences;
- production SSO/account lifecycle;
- customer approval of final fields, required conditions, dates, priorities,
  Stage 2 rules, Clinical One activation, and production operating controls.

Those items do not block the Phase 3 backend contract, but shared filters or
new filter fields would require an explicit later authorization/data-contract
decision.
