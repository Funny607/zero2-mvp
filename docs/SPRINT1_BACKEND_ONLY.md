# Sprint 1 Backend-Only Package

Version 1.6.1-sprint1-backend-only removes the Batch 4 user-interface delivery
at the user's request. This is an intentional scope change, not a rollback of
the backend correctness work.

## Removed

- the complete frontend directory;
- React, Vite, and browser tests;
- the Nginx image, reverse proxy, and frontend health check;
- the frontend Docker Compose service and port 8080;
- root frontend build/test scripts;
- obsolete frontend exclusions in TypeScript, ESLint, and Jest configuration;
- Batch 4 documentation that described a UI no longer present.

## Retained

- PostgreSQL and the NestJS API Docker services;
- Prisma migrations and seed data;
- JWT/RBAC, audit logging, and health endpoints;
- C1 CSV mapping, repeating-section replay, source-row deduplication, and
  subject-level transactional promotion;
- Stage 1 projection, due-date, status, traffic-light, and counter logic;
- subject, summary, detail, import, export, sync-test-seam, and audit APIs;
- backend Jest and extended pytest/k6 test packs;
- Batch 4 backend corrections, including lazy Prisma readiness, strict import
  permissions, CSV-only ingestion, security dependency upgrades, and the
  Sydney due-date boundary.

## Scope consequence

This package can be accepted as a backend/API milestone. It no longer satisfies
any Sprint acceptance criterion that explicitly requires a visible login page,
browser navigation, dashboard table, or other user interface. Those elements
can be reintroduced later as a separate UI phase.

## Verification

- ESLint passed.
- Backend Jest passed: 9 suites and 41 tests.
- NestJS production build passed.
- Prisma schema validation passed.
- Docker Compose parses to exactly two services: db and api.
- Full npm dependency audit found zero known vulnerabilities.
