# ZERO2 current product scope

Status: current implemented delivery
Effective date: 11 August 2026
Scope ID: `zero2-stage1-mvp-2026-08-09`
Application version: `2.8.0-rc.1`

## Authority

The current source, tests, frozen API contract, product-scope contract and
requirements traceability map define the delivery. Earlier proposals, trackers
and phase handoffs are historical reference material.

This document presents delivered functionality only. The executable sources of
truth are:

1. `contracts/product-scope.v1.json`;
2. `contracts/requirements-traceability.v1.json`;
3. `contracts/product-release.v1.json`;
4. `npm run scope:check` and `npm run release:check`.

## Delivered product

ZERO2 provides a Stage 1 central-review monitoring application with:

- local JWT authentication, verified browser sessions and role-based access;
- administrator-managed local users, mandatory temporary-password replacement,
  session revocation and last-active-administrator protection;
- Stage 1 Dashboard summaries, workload and data-freshness views;
- subject list, detail, monitoring values, central-review due dates and
  traffic-light status projection;
- search, approved filters, sorting, pagination and central-review work queues;
- versioned filter profiles, validation, activation, rollback and export;
- administrator deletion of UI/API-created filter profiles while seeded
  profiles remain protected;
- owner-scoped personal saved views pinned to active configuration versions;
- current-result and selected-result CSV export;
- asynchronous Clinical One Subject Data CSV baseline and outage-fallback
  import with durable jobs and repeat-import deduplication;
- durable, read-only Clinical One Full, Incremental and Reprocess TEST
  synchronization with retry, history, cursor and schedule persistence;
- explicit all-subject TEST synchronization enable/disable controls that start
  no run and keep automatic scheduling off until deliberately configured;
- administrator-managed Clinical One client ID and secret storage, bounded
  credential-file discovery and secret-safe API/audit behaviour;
- administrator-only direct Clinical One identity, contact, MRN, hospital and
  care-team source fields;
- NSC Assignment as the supported local subject write;
- audit history, source provenance and explicit protected-snapshot reveal;
- clickable audit entries with corresponding structured-log list, view and
  download actions;
- background-job detail, attempt history and structured-log list, view and
  download actions;
- bounded application rate limits, privacy-minimized access telemetry and an
  administrator operational-status workspace;
- React web application, NestJS API, background worker, PostgreSQL persistence,
  Docker development stack and Windows operational scripts.

## Clinical One data and control boundary

Clinical One is read-only inbound. ZERO2 does not write clinical values back to
Clinical One. Clinical values, comments, verification states, due dates and
status calculations are not manually editable through the supported product.

`nsc` / NSC Assignment is the local subject field supported for manual change.
Effective value precedence remains `MANUAL > C1 > DERIVED`.

The committed runtime is disabled by default. Credentials can be saved without
enabling synchronization. The all-subject TEST control starts no Full or
Incremental job and leaves automatic scheduling disabled; each operation must
be started deliberately by an authorised user or configuration.

## Current verification baseline

The current source has passed:

- 500 backend Jest tests;
- 100 foundation and contract tests;
- 51 frontend Vitest tests across 5 files;
- backend and frontend production builds;
- ESLint, security, Prisma and frozen-contract validation;
- 87 frozen API operations and 87 route authorization policies;
- all 17 committed Prisma migrations and database invariants.

The persistent all-subject Clinical One TEST Full Sync path has been verified
locally through API discovery, durable PostgreSQL projection and UI display.
Credentials, local acceptance records and Subject evidence are not committed.
