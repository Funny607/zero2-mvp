# Sprint 2 — Batch 1: API and authentication foundation

Baseline: GitHub `main` commit `4f6219b79cdd3a2ce94db60f94675ed69b35cdf7`.

## Implemented

- Split the monolithic application registration into database, authentication,
  subjects, import, dashboard, sync, and operations modules.
- Added `/api/v1` routes while retaining the accepted unversioned `/api` paths.
- Added generated OpenAPI documentation at `/api/docs` and
  `/api/openapi.json` when `ENABLE_API_DOCS=true`.
- Enabled DTO whitelisting, unknown-property rejection, transformation, and a
  consistent `application/problem+json` error response.
- Added request identifiers to responses and error payloads.
- Added `DATA_MANAGER` and `AUDITOR` demonstration roles and permission-based
  authorization while retaining existing role names.
- Added an authentication-provider interface with the local password/JWT
  implementation as the only configured provider.
- JWTs now contain only user ID and token version. Every authenticated request
  reloads the current role, active flag, and token version from PostgreSQL.
- Disabled the mock C1 writer in production and defaulted the feature flag off.
- Stopped the seed from reactivating disabled users or embedding a production
  demo password.

## Database migration

Apply `20260721010000_sprint2_batch1_api_auth` before starting this version.
The migration adds the two role values and `User.tokenVersion` with a safe
default of zero.

## Compatibility

No Stage 1 mapping or status logic was changed. Existing unversioned routes
remain available. The database migration is additive.

## Verification at handoff

- ESLint completed successfully.
- Prisma schema validation completed successfully.
- NestJS production build completed successfully.
- 15 Jest suites and 54 tests passed, including the original 43 Sprint 1 tests.
- In-process API tests verified both `/api` and `/api/v1`, OpenAPI generation,
  request IDs, strict DTO rejection, JWT revocation, and the role-permission map.
