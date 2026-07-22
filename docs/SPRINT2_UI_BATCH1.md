# Sprint 2 — UI batch 1 and sensitive-detail access correction

Release: `2.1.0-sprint2-ui-batch1`

Baseline: Sprint 2 backend batch 6 merge `8d13e15cbfb9a72e799321d96a0e98415dd6c72c`.

## 1. Delivered scope

This batch adds the first deployable web workspace while preserving the batch
6 API, worker, database, migrations, and asynchronous ingestion model.

- English-only React 19 and TypeScript application built with Vite.
- Desktop persistent navigation and tablet overlay navigation.
- JWT login, session restoration through `/auth/me`, and local logout.
- Permission-aware routes, navigation, buttons, and write operations.
- Dashboard summaries, status distribution, site distribution, and freshness.
- Subject list, detail, Stage 1 projection, approved local writes, Stage 2
  report list/detail, rebuild operation, and subject audit history.
- CSV upload, import history, progress, errors, background jobs, attempt detail,
  retry, and status-recalculation actions.
- Configuration profile/version lifecycle, JSON import/export, and draft filter
  create/edit/delete workflows.
- Dynamic subject filter controls generated from an active profile and safe
  configured-query execution without exposing database fields or operators.
- Global audit and system-health pages.
- Reusable loading, empty, error, modal, pagination, status, toast, and
  sensitive-detail components.
- A dedicated Nginx web container with same-origin `/api` proxying, SPA routing,
  upload sizing, browser security headers, and container health check.

## 2. Corrected sensitive-data contract

The inherited collection endpoints returned raw source rows or before/after
snapshots together with ordinary list data. That made accidental rendering,
logging, caching, or client-side retention too easy.

This batch changes the contract as follows:

| Collection | Default response | Explicit reveal endpoint | Default roles |
| --- | --- | --- | --- |
| Import errors | Row number, message, timestamps, and redacted availability only | `GET /import/batches/:batchId/errors/:errorId/sensitive-details` | `ADMIN`, `DATA_MANAGER` |
| Audit events | Event metadata and redacted availability only | `GET /audit/:id/sensitive-details` | `ADMIN`, `AUDITOR` |

Both reveal endpoints:

- remain protected by the existing server permission guards;
- require an explicit request for exactly one record;
- verify record identity and, for import errors, batch ownership;
- create a new audit event containing the viewer identity; and
- return no sensitive data from the preceding list request.

Summary and reveal responses carry `Cache-Control: no-store`; reveal responses
also carry `Pragma: no-cache` for older clients.

The web component does not call a reveal endpoint during page load or row
expansion. An authorised user must click the reveal control. Hiding the panel
sets the loaded response back to `null`, so the value is no longer retained in
React component state. JWTs are stored in `sessionStorage`, not persistent
`localStorage`, and are removed on logout or an API `401`.

The API is the authorization boundary. UI permission checks improve navigation
and prevent accidental calls but never replace backend guards.

## 3. Demonstration-role behaviour

The server now returns effective permissions from both login and `/auth/me`.
The web client consumes this list and falls back to the centralized
demonstration-role map only for compatibility with an older response.

| Role | Main UI capability |
| --- | --- |
| `ADMIN` | All current pages and approved operations; audit snapshot reveal |
| `DATA_MANAGER` | Subjects/reports, imports/jobs, export, configuration read/query |
| `NCC_MONITOR` | Subjects/reports, approved subject writes, export, configuration read/query |
| `AUDITOR` | Read-only subjects/reports/configuration plus global audit and snapshot reveal |
| `READ_ONLY` | Read-only subjects/reports/configuration and system health |

Direct navigation to a route outside the effective permission list renders an
access-restricted state without calling that page's protected endpoints. The
backend still returns `403` for any forged request.

## 4. Runtime architecture

```text
Browser :8080
  -> Nginx static React application
  -> same-origin /api/* reverse proxy
  -> NestJS API :3000
  -> PostgreSQL + persisted upload volume

Background worker
  -> PostgreSQL job leases and heartbeat
  -> persisted upload volume
```

The browser bundle uses relative `/api/v1` paths. No API hostname, JWT secret,
database credential, or Clinical One credential is compiled into the web
assets.

## 5. Run and verify

Install and verify both workspaces:

```powershell
npm ci
npm --prefix web ci
npm run lint
npm run verify:all
```

For the complete Docker graph:

```powershell
Copy-Item .env.example .env
# Replace JWT_SECRET and other demonstration credentials before continuing.
./scripts/verify_docker_stack.ps1
```

The application is then available at `http://localhost:8080`. The direct API
remains available at `http://localhost:3000/api/v1` for API testing.

Automated coverage added in this batch includes:

- redaction utilities;
- global audit list and explicit reveal auditing;
- import-error list redaction, batch ownership, explicit reveal, and auditing;
- effective permissions in authentication responses;
- browser permission normalization;
- configured scalar, multi-value, boolean, and range request compilation;
- API URL, JWT header, query, and error handling; and
- no eager sensitive-detail request before user action.

## 6. Visual-design checkpoint

The application structure, responsive layout, interaction states, accessible
labels, status icon/text treatment, and reusable design tokens are implemented.
Exact visual conformance to `zero_design_system_2_summary_optimized(3).tex`
must be completed after that source file is present in the active development
workspace. The remaining visual pass should change shared tokens/components
instead of page business logic.

This checkpoint does not defer security, permissions, API integration, desktop
or tablet behaviour. It defers only the final project-specific typography,
spacing, colour, and component styling comparison against the supplied guide.

## 7. Still outside this batch

- Phone layout, because acceptance scope is desktop and tablet.
- SSO implementation; JWT authentication remains the supported mechanism and
  the backend authorization seam stays extensible.
- Production Clinical One automatic synchronization; the existing mock seam is
  unchanged.
- Production retention/archive automation and project-specific archival rules.
- Final visual acceptance and final UAT.
