# Clinical One Batch 7 release closure

Date: 9 August 2026

## Delivered code boundary

Batch 7 now contains the complete guarded Stage 1 Clinical One TEST integration:

- evidence-backed immutable v4 mapping and source-sequence-only repeat rules;
- read-only contract probes and approved-subject component UAT;
- durable full, incremental, and reprocess infrastructure with cursor, lease,
  retry, audit, projection, and dashboard persistence;
- strict Batch 7I normal-incremental report validation and Batch 7J immutable
  acceptance records;
- runtime and worker enforcement of independent manual incremental, Full,
  Reprocess, automatic, and production authorizations;
- matching per-operation web controls and retry authorization;
- approved 10/30/60-minute schedule validation in the environment, API,
  database, and both web settings surfaces;
- exact two-key external credential JSON support without copying secrets into
  `.env`;
- a Docker-secret manual-incremental-only TEST activation profile and a
  fail-closed rollback script;
- dependency-lock remediation for the frontend build-tool advisory.

## External acceptance boundary

Code completion does not create clinical evidence. Batch 7 remains fail-closed
until a real normal incremental window contains at least one approved TEST
subject event and produces a Batch 7I report with `overall: PASS`. The project
team must then create the Batch 7J acceptance record. The existing Batch 7K
approved-subject `REPROCESS` PASS proves the component chain but cannot be
converted into incremental/cursor evidence.

No acceptance record, subject identifier, credential, token, or clinical value
is included in the repository or release archive.

## Verified release baseline

`npm run verify:batch7` passes the complete release gate:

- 74 backend Jest suites / 425 tests;
- 42 foundation, database, contract, and security tests;
- 4 frontend Vitest files / 17 tests;
- backend and frontend production builds;
- ESLint, Prisma schema validation, and the frozen 62-path / 67-operation API
  contract with 67 authorization policies;
- backend and frontend production dependency audits with zero known
  vulnerabilities.

The repository contains 16 ordered Prisma migrations. The last migration
normalizes existing schedule intervals and adds a database check constraint for
10, 30, or 60 minutes.

## Installing the complete archive

The release archive deliberately excludes `.env`, `clinical_one.json`, raw
clinical exports, UAT reports, build output, dependency folders, and Git
metadata. Expanding it over the existing local directory therefore preserves
the operator's external credential file and local `.env` while replacing the
application source.

```powershell
Set-Location "C:\Users\Lu\Downloads"
Expand-Archive `
  -Path ".\zero2-mvp-batch7-complete-20260809.zip" `
  -DestinationPath ".\zero2-mvp" `
  -Force

Set-Location ".\zero2-mvp"
Remove-Item `
  ".\zero2_extended_test_pack\nestjs-unit-examples\field-override.service.spec.ts" `
  -ErrorAction SilentlyContinue
npm ci
npm --prefix web ci
npm run verify:batch7
npm run dev:up
npm run dev:verify
```

## Final operator sequence

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\run-clinical-one-stage1-uat.ps1
```

Only after that report is `PASS`:

```powershell
.\scripts\accept-clinical-one-stage1-uat.ps1 `
  -ReportPath ".\reports\clinical-one-uat\stage1-uat-<timestamp>.json" `
  -AcceptanceId "zero2-stage1-uat-<date>" `
  -AcceptedBy "ZERO2_PROJECT_TEAM"

.\scripts\enable-clinical-one-manual-test-sync.ps1
```

The accepted runtime exposes only manual incremental TEST sync. Full,
Reprocess, automatic scheduling, and production stay blocked. Restore the base
runtime at any time with:

```powershell
.\scripts\disable-clinical-one-manual-test-sync.ps1
```
