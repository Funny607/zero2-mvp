# Phase 6 Backend Freeze and Release Candidate

> Historical packaging notice: Batch 8C supersedes the backend-only package
> procedure in this document with the complete-product release gate described
> in [BATCH8C_PRODUCT_RELEASE_GATE.md](./BATCH8C_PRODUCT_RELEASE_GATE.md). The
> frozen backend contract and runtime checks below remain active inputs.

Release Candidate: `2.8.0-rc.1`

Phase 6 turns the accepted Phase 3 Filter and Phase 4 Clinical One demo backend
into a reviewable, reproducible Release Candidate. It does not add new business
features. Its purpose is to prevent unnoticed API, authorization, security, or
deployment drift while the final UI is built.

## 1. Frozen boundary

The supported frontend integration boundary is `/api/v1`. The unversioned
`/api` routes remain available for compatibility, but they are not part of the
frozen RC contract and must not be used by new UI code.

The checked-in contract set is:

| File | Purpose |
| --- | --- |
| `contracts/openapi.v1.json` | Canonical OpenAPI contract for all supported v1 operations |
| `contracts/authorization.v1.json` | Route permissions and effective allowed roles |
| `contracts/contract-manifest.json` | Version, counts, and SHA-256 values for both contracts |

The RC currently freezes 70 controller operations across 64 v1 paths and 70
route authorization policies. Contract JSON is canonicalized so object-key
ordering and platform line endings cannot create false drift.

Run the read-only contract gate with:

```powershell
npm.cmd run build
npm.cmd run contract:check
```

`contract:check` fails when a route, method, request DTO, response status,
security declaration, operation ID, or route permission differs from the
reviewed files.

Only regenerate the contract after an intentional, reviewed API change:

```powershell
npm.cmd run contract:generate
git diff -- contracts
```

Never regenerate contract files merely to make CI green. A breaking change
requires a new API/contract version and a documented migration decision.

## 2. OpenAPI documentation

Interactive Swagger remains available at `/api/docs` and JSON at
`/api/openapi.json` when `ENABLE_API_DOCS=true`. Production keeps documentation
disabled by default. The checked-in OpenAPI file is independent of that runtime
switch and is the frontend development source of truth.

The frozen document includes:

- stable operation IDs;
- request DTO schemas and the multipart CSV upload contract;
- declared successful statuses and content types;
- CSV response media types;
- a shared `application/problem+json` schema;
- `400` and `500` responses on every operation;
- `401` and `403` responses on protected operations;
- bearer authentication declarations;
- explicit RC and legacy-route status metadata.

Runtime response-signature tests additionally verify authentication, subject
pagination, dashboard summary, configuration, saved-filter sidebar, sync
status, security error, and health payloads against a real PostgreSQL stack.

## 3. Complete role and permission matrix

All 16 permission names are evaluated for each of the five roles by the same
`PermissionsGuard` used in production. The authorization contract also records
the effective allowed roles for every controller operation.

| Role | Effective scope |
| --- | --- |
| `ADMIN` | All permissions |
| `DATA_MANAGER` | Subject read, import/jobs, export, configuration read, personal filters, report read/rebuild |
| `NCC_MONITOR` | Subject read/write/history, export, sync read/trigger, configuration read, personal filters, report read |
| `AUDITOR` | Subject/history/audit read, configuration read, personal filters, report read |
| `READ_ONLY` | Subject/configuration/report read and owner-scoped personal filters |

The Docker runtime gate logs in with all five demo accounts without printing
tokens. It tests every distinct route-permission intersection for every role,
currently 110 real HTTP authorization decisions. Allowed roles must get a
controlled non-`401`/non-`403` response below `500`; denied roles must get a
structured `403` problem response.

## 4. End-to-end acceptance

The Phase 6 command combines all backend acceptance paths:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_backend_rc.ps1
```

It performs, in order:

1. Jest, foundation, contract, security, Prisma, reference-client, and build checks;
2. production and complete dependency audits;
3. clean Compose/PostgreSQL migration and seed checks;
4. async CSV import, Stage 1/2, controlled-write, and saved-filter smoke tests;
5. the extended API, invalid-input, data-quality, concurrency, and idempotency pack;
6. five-role runtime authorization and fixed response-signature checks;
7. the bounded read-only performance baseline;
8. isolated Clinical One full, incremental, reprocess, scheduled, dedupe, and health E2E;
9. final primary-stack health verification.

The checked-in source qualification currently passes 65 Jest suites (326
tests), 29 foundation/contract tests, 5 frontend Vitest suites (11 tests), both
production builds, Prisma validation, contract drift checks, and all three npm
dependency audits with zero known vulnerabilities. These source results do not
replace the mandatory Windows/Docker runtime gate.

The Clinical One test uses only the deterministic fixture profile and an
isolated Compose project. It removes only that isolated project's containers
and volumes. The primary development database is preserved.

Optional switches exist for investigation, but a formal RC acceptance must not
use `-SkipExtendedTests`, `-SkipClinicalOne`, or `-SkipDependencyAudit`.

## 5. Performance baseline

The built-in RC performance gate uses only read endpoints and does not require
k6. Defaults are:

- 160 requests;
- concurrency 8;
- zero non-200 responses;
- p95 no more than 1,000 ms;
- at least 10 requests per second.

The workload rotates across liveness, subject pagination, dashboard summary,
and configuration reads after warm-up. These thresholds are a regression
baseline for a local single-node demo, not a production capacity claim.

Environment overrides are available for controlled test environments:

```text
ZERO2_RC_PERFORMANCE_REQUESTS
ZERO2_RC_PERFORMANCE_CONCURRENCY
ZERO2_RC_PERFORMANCE_P95_MS
ZERO2_RC_PERFORMANCE_MIN_RPS
ZERO2_RC_REQUEST_TIMEOUT_MS
```

The existing sustained k6 test remains optional and now targets only current
`/api/v1` endpoints.

## 6. Security checks

Phase 6 verifies the security controls already owned by this backend:

- no tracked environment files, private keys, database dumps, Clinical One
  exports, or common provider tokens;
- fail-closed JWT configuration and bounded token duration;
- exact credentialed CORS allow-list with wildcard rejection;
- API documentation disabled by default in production;
- non-root API/worker runtime image;
- loopback-only default host binding;
- `no-store`, `no-cache`, `nosniff`, and `no-referrer` response headers;
- structured problem responses for invalid and unauthorized requests;
- malformed/missing token rejection;
- untrusted CORS origin rejection;
- sanitized Clinical One status output;
- production and full npm dependency audits.

This is a release verification gate, not Stage 5 implementation. SSO/OIDC,
production account lifecycle ownership, Rate Limit, hosting approval, backup
policy, disaster recovery, and organization monitoring remain assigned to the
external Stage 5 owner.

## 7. Release Candidate creation

The archive generator intentionally accepts only a clean, merged `main` that
matches `origin/main`. This prevents an RC being built from an unreviewed local
branch or forgotten working-tree changes.

After the Phase 6 PR is green and merged:

```powershell
git switch main
git pull --ff-only origin main

pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_backend_rc.ps1 `
  -CreatePackage
```

The ignored `release/` directory receives:

- a Git-generated source ZIP containing only committed files;
- a SHA-256 sidecar;
- a JSON manifest containing version, commit, archive hash, contract hashes,
  and qualification boundaries.

The generated manifest explicitly records that real Clinical One Sandbox
acceptance is pending credentials/customer approval, Stage 5 is externally
owned, and the formal UI remains a later phase.

## 8. Promotion decision

`2.8.0-rc.1` may be promoted only when all of the following are true:

- source and contract gates pass;
- dependency audits pass;
- Windows/Docker and CI E2E gates pass without skip switches;
- the PR is reviewed and merged to `main`;
- the generated ZIP hash matches its sidecar;
- no API or permission decision changed after acceptance.

Real Clinical One Sandbox verification is a separate later qualification. It
does not block the credential-free demo RC, but the demo RC must not be
represented as production-approved Clinical One integration.
