# Clinical One Batch 7G multi-probe evidence

Date: 8 August 2026

Status: implemented and verified as historical Batch 7G evidence. Mapping `v3`
remains immutable and `DRAFT`. Batch 7H later records the business decisions in
a separate approval record and publishes successor `v4`; runtime
synchronization and scheduling remain disabled.

## Scope

Batch 7G adds a local, read-only evidence aggregation path for Clinical One
contract-probe report version 2. The aggregator:

- accepts one or more UTF-8 or BOM-marked UTF-16LE console-output documents;
- extracts only complete report-version-2 JSON objects;
- requires every report and subject endpoint to have completed successfully;
- verifies the source mapping version, fingerprint, study version, configured
  source coverage, and mapped association evidence;
- removes exact duplicate reports and rejects a reused generation timestamp
  whose report content changed;
- emits only allowlisted counts, safe enums, mapping identifiers, timestamps,
  and fingerprints; and
- never connects to Clinical One, PostgreSQL, or the synchronization control
  plane.

Raw probe output remains outside the repository and release archives.

## Evidence set

The checked-in sanitized evidence was produced from:

- 3 local input documents;
- 15 parsed report copies;
- 4 exact duplicate copies; and
- 11 unique successful reports.

Across the unique reports:

- all 25 configured sources were observed and one report covered all 25;
- 331 mapped V2 observations were counted;
- 225 V2/V3 exact mapped context pairs were found;
- 219 comparable V2/V3 values matched exactly;
- no potential value mismatch, unmatched context, or duplicate context was
  observed;
- both `NEVER_VERIFIED` and `VERIFIED` statuses were observed, including
  `VERIFIED` on a configured mapped source; and
- 55 repeat associations were counted, of which 45 matched configured sources.

The sanitized file is:

`config/clinical-one/evidence/zero2-test-stage1-1.0.0.37-v2-multi-probe-20260808.json`

## Immutable mapping decision

The source mapping remains unchanged:

```text
zero2-test-stage1-1.0.0.37-v2
fingerprint 028adaca136c56cf8436bcaa4e320161cb011101fa22573536f8caa70a02393f
```

Batch 7G registers a separate successor:

```text
zero2-test-stage1-1.0.0.37-v3
fingerprint 7780ff31e2ab1c0b79cca0b0770a1ebc8e1cb4e58f2d925010fcc00cd4775e5e
status DRAFT
```

The source and field definitions are unchanged. Only the version and reviewed
activation-blocker decision differ.

## Resolved technical blockers

- `C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED`
- `C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED`

These decisions are limited to the observed test-tenant technical contract.
They do not approve business meaning or production activation.

## Historical remaining blockers

- `C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED`: all 45 mapped associations had
  both sequence fields, but 31 used different source and associated repeat-
  sequence numbers. A business owner must confirm which sequence controls the
  ZERO2 sample-to-event relationship.
- `C1_BUSINESS_MAPPING_APPROVAL_REQUIRED`: accepted values, repeat selection,
  due-date/status meaning, and retention require explicit approval.

No additional random subject probes were required. Batch 7H resolves both
business decisions without changing the Batch 7G evidence or `v3` mapping.

## Local aggregation command

Keep raw probe documents in a secure local directory outside the repository:

```powershell
npm run c1:evidence:aggregate -- `
  --input "C:\secure\probe-one.txt" `
  --input "C:\secure\probe-two.txt" `
  --output "C:\secure\zero2-sanitized-evidence.json"
```

The output path must not already exist. The command fails closed on malformed,
partial, rejected, mismatched, excessive, or privacy-unsafe input.

## Fail-closed runtime boundary

- the probe defaults to mapping `v3` only as its read-only request allowlist;
- `C1_SYNC_MAPPING_VERSION` remains on immutable `v1`;
- `C1_API_SYNC_ENABLED=false` remains unchanged;
- `C1_SYNC_SCHEDULE_ENABLED=false` remains unchanged; and
- the API source requires a `PUBLISHED` mapping with no blockers before
  credentials are loaded; Batch 7H supplies `v4`, but the runtime still selects
  draft `v1` and both activation gates remain false.

## Historical next decision

The next step at the end of Batch 7G was a documented business review of
repeat-association meaning and the Stage 1 mapping. Batch 7H satisfies that step
by recording the decisions and creating immutable `v4` with no activation
blockers. It does not change `v3` in place.
