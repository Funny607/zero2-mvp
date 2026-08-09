# Clinical One Batch 7H published mapping

Date: 8 August 2026

Status: implemented. Immutable mapping `v4` is `PUBLISHED` with no activation
blockers. Clinical One runtime synchronization and scheduling remain disabled.

## Approved decisions

Batch 7H records two project decisions:

1. When a relevant form association has different source and associated repeat
   sequences, the source sequence is authoritative.
2. The current Stage 1 fields, status rules, due-date rules, and implemented
   data-retention rules are approved.

The repeat rule is exact and fail-closed:

- the mapped association source is `link_appropriate_event`;
- `srcRepeatSequenceNumber` selects the mapped repeat;
- `associatedRepeatSequenceNumber` never redirects the selection and is not a
  fallback;
- a relevant association with a missing, non-integer, zero, or negative source
  sequence rejects the subject snapshot; and
- a mapped link candidate without a valid repeat sequence also rejects the
  subject snapshot.

## Immutable publication

Batch 7H does not edit any prior mapping:

| Mapping | Status | SHA-256 fingerprint |
| --- | --- | --- |
| `zero2-test-stage1-1.0.0.37-v3` | `DRAFT` | `7780ff31e2ab1c0b79cca0b0770a1ebc8e1cb4e58f2d925010fcc00cd4775e5e` |
| `zero2-test-stage1-1.0.0.37-v4` | `PUBLISHED` | `55817cf2b4e15f4dd60b619bafddad34e6b61f60f26d82d784c02cc83f489bc5` |

The 25 source definitions and 30 mapped output definitions are identical in
`v3` and `v4`. The successor adds the approved repeat-association rule, clears
the two resolved blockers, and changes publication status. Parser and registry
tests bind these facts to the exact fingerprints.

The sanitized decision record is:

`config/clinical-one/evidence/zero2-test-stage1-1.0.0.37-v3-business-approval-20260808.json`

It binds the decision to the immutable `v3` fingerprint and Batch 7G's
11-report technical evidence set. It contains no credential, subject
identifier, subject value, or raw probe response.

## Approved Stage 1 boundary

The public Stage 1 contract now returns `approvalStatus: APPROVED`. Approval
covers the currently implemented contract without changing its calculations:

- the 32 public Stage 1 entries, including dashboard-owned NSC and the derived
  Central Review Due Date;
- Registration Date plus 14 calendar days;
- `Australia/Sydney` business-date overdue semantics;
- status priority `OVERDUE > MISSING > PENDING > COMPLETE > NOT_APPLICABLE`;
- traffic-light mapping and `MANUAL > C1 > DERIVED` precedence; and
- the existing non-destructive retention model.

Under that retention model, a new sanitized Clinical One snapshot replaces the
current mapped C1 observations, cleared values remove stale current
observations, manual NSC is preserved, and legacy override/audit rows remain in
storage for history but do not affect current Stage 1 values. This approval is
not a production backup, disaster-recovery, or organization-wide records-
management policy.

## Publication is not activation

Batch 7H intentionally preserves the checked-in safe defaults:

```text
C1_API_SYNC_ENABLED=false
C1_SYNC_SCHEDULE_ENABLED=false
C1_SYNC_MAPPING_VERSION=zero2-test-stage1-1.0.0.37-v1
C1_PROBE_MAPPING_VERSION=zero2-test-stage1-1.0.0.37-v3
```

Therefore publishing `v4` cannot create a network request, load credentials,
queue a real API run, or enable the scheduler by itself. The UI layout is
unchanged; it reads the backend's updated approval status.

## Verification

```bash
npm test -- --runInBand \
  src/modules/stage1-contract.spec.ts \
  src/clinical-one/clinical-one-mapping.spec.ts \
  src/clinical-one/clinical-one-mapping.metadata.spec.ts \
  src/clinical-one/clinical-one-mapping.provider.spec.ts \
  src/clinical-one/clinical-one-mapping.engine.spec.ts \
  src/clinical-one/clinical-one-mapping-evidence.spec.ts \
  src/clinical-one/api-clinical-one-sync.source.spec.ts

npm run c1:mapping:validate -- \
  --mapping config/clinical-one/zero2-test-stage1-1.0.0.37-v4.json \
  --study-design /secure/path/studydesign.json \
  --visit-map /secure/path/tgt_visit_form_question.csv

npm run verify:all
```

## Batch 7I handoff

Batch 7I now implements the controlled test-tenant UAT runner described below;
its real tenant execution remains an explicit local operator step:

1. keep automatic scheduling off;
2. select `v4` only in the controlled local/test environment;
3. enable the API gate only for the bounded manual test;
4. process one explicitly approved test subject or a narrow approved window;
5. verify sanitized persistence, Stage 1 projection, dashboard status, audit
   records, retry behaviour, and cursor behaviour; and
6. turn the API gate off again and record the acceptance evidence.

See `CLINICAL_ONE_BATCH7I_CONTROLLED_UAT.md` for exact preparation, execution,
sanitized output, and cleanup instructions. Production activation, site
ID-to-display mapping, Stage 2 approval, SSO,
hosting, backup, monitoring, and organization security/privacy approval remain
separate work.
