# Batch 8C complete product release gate

Date: 9 August 2026
Status: implemented; final archive creation requires reviewed merged `main`

## Purpose

Batch 8C closes the gap between the historical backend-only Release Candidate
and the product that is now actually accepted. The current delivery includes
the React application, NestJS API, background worker, PostgreSQL migrations and
seed, frozen contracts, Docker development stack, acceptance tools, and project
documentation. They are released as one committed source artifact.

This batch does not add a clinical field, a new role, Stage 2 rules, Stage 3,
SSO, Clinical One write-back, or production-platform ownership. It does not
claim normal Clinical One incremental acceptance. The committed Clinical One
runtime remains fail-closed and the pending real-event evidence remains
explicit in the generated manifest.

## Executable release contract

`contracts/product-release.v1.json` binds the release to:

- the approved Batch 8A scope and application version;
- all eleven complete-product source components, including local user
  administration, real-browser acceptance, and application security/local
  observability;
- the exact eleven Stage 1 business journeys;
- the exact nine Chromium browser journeys and five application-operations
  checks;
- a sanitized local synthetic UAT report with `overall: PASS`;
- clean, reviewed `main` matching `origin/main`;
- Git-based archive provenance and SHA-256 integrity;
- exclusion of credentials, reports, dependency trees, build output, and local
  release files from tracked source.

`npm run release:check` validates this contract without requiring Docker or a
UAT report. After both live acceptances, the evidence-aware form validates the
newest sanitized reports together:

```powershell
npm run release:check -- `
  --latest-report `
  --latest-browser-report `
  --latest-operations-report
```

The evidence gate rejects failed or missing journeys, remote targets, loaded
Clinical One credentials, Clinical One trigger/configuration calls, identifiers,
tokens, UUIDs, email addresses, raw browser errors, browser artifacts,
incomplete cleanup, or any report outside the approved local boundary.

## Windows qualification

On a feature branch, run the full qualification without package creation:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_product_rc.ps1
```

The runner retains all prior source, dependency, Docker/PostgreSQL, extended,
five-role, response, security, performance, and isolated Clinical One fixture
checks. It then runs the Stage 1, Chromium, and application-operations
acceptances, locates all three sanitized reports, and passes those exact files
through the release evidence gate.

## Complete product packaging

Archive creation is intentionally blocked on a feature branch, dirty tree, or
local `main` that differs from `origin/main`. After the Batch 8C PR is green and
merged:

```powershell
git switch main
git pull --ff-only origin main

pwsh -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\verify_product_rc.ps1 `
  -CreatePackage
```

The ignored `release/` directory receives:

- `zero2-mvp-<version>-<commit>.zip`, rooted at `zero2-mvp/`;
- a matching `.sha256` sidecar;
- a JSON manifest containing Git provenance, archive integrity, contract and
  lockfile digests, the exact migration inventory, runtime boundaries, and the
  SHA-256 values of the passing Stage 1, Batch 8F browser, and Batch 8G
  application-operations evidence.

The local UAT reports themselves are deliberately not placed in the source
archive. They remain under ignored `reports/`; only their digests and
non-sensitive outcome metadata enter the release manifest.

## Commands

Fast release contract and tests:

```powershell
npm run release:check
node --test scripts/verify-product-release.test.mjs
```

Complete credential-free source qualification, including Batch 8G:

```powershell
npm run verify:batch8g
```

Live evidence qualification against the running local stack:

```powershell
npm run stage1:uat
npm run browser:uat
npm run browser:uat:check
npm run observability:uat
npm run observability:uat:check
npm run release:check -- --latest-report --latest-browser-report --latest-operations-report
```

Batch 8C is a source release candidate gate, not organisation production
approval. Real Clinical One normal incremental evidence and external clinical,
privacy, security, hosting, backup, disaster-recovery, and operational approvals
remain separate decisions and are not fabricated by packaging.
