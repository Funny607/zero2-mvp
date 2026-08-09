# Batch 8B Stage 1 business acceptance

Date: 9 August 2026
Status: implemented; live acceptance is enforced in Docker CI

## Purpose and boundary

Batch 8B turns the approved Batch 8A Stage 1 product boundary into a repeatable
business acceptance path. It tests the current React application, NestJS API,
worker, PostgreSQL persistence, import pipeline, permissions, and exports as one
system.

This batch does not add SSO, Stage 3, a new visual design, or a new Clinical One
activation mode. The acceptance runner:

- uses only the checked-in two-subject synthetic CSV fixture;
- does not read `../clinical_one.json` or any Clinical One credential variable;
- does not call Clinical One synchronization trigger or configuration routes;
- targets loopback URLs by default and requires an explicit flag for any other
  test target;
- writes a sanitized report that contains no account, token, UUID, saved-filter
  identifier, import identifier, or subject identifier.

The run changes the local test database by importing the fixed fixture and
setting one synthetic subject's NSC assignment to `B8B`. Repeated imports are
supported. The temporary personal saved filter is always deleted in cleanup.
Batch 8E also reuses one synthetic local account and always leaves it
deactivated.

An unassigned NSC is a valid pre-assignment state. In that state the subject
detail contract exposes `nsc`/`nscAssignment` explicitly as `null`; it does not
need to create a manual effective-field row. The detail journey accepts this
representation, while the following NSC journey still proves that a real
manual value is persisted, returned, queued, and audited.

The dedicated assignment-history response is deliberately narrower than the
general subject audit response. It proves the change through `fieldKey`,
`previousValue`, `value`, reason, actor, and timestamp; it does not expose the
generic audit `action` or retained before/after snapshots. The later provenance
journey separately verifies `MANUAL_FIELD_UPDATE` through the redacted subject
history endpoint.

## Accepted product journeys

The machine-readable registry is
`contracts/stage1-business-uat.v1.json`. All eleven journeys must pass:

1. API readiness, database/storage/worker health, and the served web shell;
2. login and effective permissions for `ADMIN`, `NCC_MONITOR`, and `READ_ONLY`;
3. administrator-owned local account creation/edit/reset, mandatory password
   change, session revocation, redacted audit, and deactivation cleanup;
4. asynchronous Clinical One-format CSV import and durable job completion;
5. exact reconciliation of all five Dashboard status counters;
6. subject list, subject detail, approved Stage 1 contract/projection, and the
   registration-date-plus-14-days rule;
7. monitor-owned NSC assignment, assigned work queue, and assignment history;
8. personal saved-filter creation, execution, owner isolation, and cleanup;
9. current-result, selected-row, and saved-view CSV exports;
10. subject history, provenance, and redacted global audit summaries;
11. negative permission, user-administration, and NSC-only write-boundary checks.

The UI work in this batch exposes the existing personal saved-filter API on the
Subjects page and centralizes route authorization. In particular, a
`READ_ONLY` user cannot reach synchronization views or actions through direct
navigation or Dashboard shortcuts. The retired frontend-only `VIEWER` label is
replaced with the backend role `READ_ONLY`.

## Verification layers

The fast static gate checks the scope, frozen authorization and OpenAPI
contracts, UAT registry, synthetic fixture, safe-runner anchors, CI wiring, and
accepted UI integration:

```powershell
npm run stage1:uat:check
node --test scripts/verify-stage1-business-uat.test.mjs
```

The complete source qualification retains every Batch 8A/Batch 7 regression:

```powershell
npm ci
npm --prefix web ci
npm run verify:batch8b
```

Run the live business UAT only against the local Docker development stack:

```powershell
npm run dev:up
npm run dev:verify
npm run stage1:uat
```

The equivalent PowerShell entry point is:

```powershell
.\scripts\run-stage1-business-uat.ps1
```

A passing report is written under `reports/stage1-business-uat/`. The whole
`reports/` directory remains Git-ignored. The report is evidence for this local
synthetic Stage 1 business path only; it does not replace Batch 7 real-tenant
incremental evidence.

## CI rule

The Docker/PostgreSQL CI job runs `npm run stage1:uat` after the extended stack
regression and before the frozen runtime gate. The PR cannot pass if any journey
fails, the worker is absent, counts do not reconcile, an owner boundary leaks,
an export is inconsistent, cleanup fails, or a role gains an unapproved action.

TypeScript is pinned to `5.5.4` because the checked-in
`@typescript-eslint` 7.x parser supports TypeScript versions below 5.6. This
removes the unsupported-parser warning and keeps local and CI static analysis on
the same toolchain.
