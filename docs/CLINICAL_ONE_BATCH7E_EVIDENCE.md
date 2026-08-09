# Clinical One Batch 7E mapping evidence

Date: 8 August 2026

Status: implemented for a second approved read-only test-tenant run. Mapping
publication and synchronization activation remain intentionally blocked.

## Why this batch exists

The Stage B probe completed successfully and established that OAuth, exact V8
Subject Number lookup, V7 subject details, V2 subject items, and V3 visit data
and form associations are available in the ZERO2 test tenant. Its initial
agreement statistic grouped values only by Designer item ID. Repeated forms can
reuse the same item across several contexts, so that statistic was not precise
enough to approve a production mapping.

Batch 7E changes evidence collection, not dashboard behaviour and not sync
activation.

## Implemented contract

The report is now `reportVersion: 2` and adds three safe evidence layers.

### V2 mapped-source coverage

Every mapping `sourceKey` receives one coverage entry containing:

- fetch strategy;
- exact visit/form/item observation count; and
- presence counts for `value`, `dateTimeValueUTC`, numeric value, event
  instance, and repeat sequence.

This distinguishes an item ID returned elsewhere from a row returned at the
configured location. Zero-count entries remain in the report so incomplete
coverage is visible.

### Exact V2/V3 context evidence

For association-enabled sources, the probe first matches the configured visit,
form, and item. It then builds the same shared grouping context used by the
mapping engine:

```text
eventId + eventInstanceNum + formId + formSectionId
+ repeatSequenceNumber + itemId
```

For each V2 row, the highest V3 object version in that exact group is selected.
The report records pair counts, unmatched context counts, duplicate context
counts, representation presence, and exact equality counts. It does not record
either side of an equality comparison.

### Repeat-association evidence

For each V3 visit response, the report records:

- total association rows;
- association rows whose source matches a configured mapping source;
- source and associated repeat-sequence presence;
- equal and different sequence-pair counts; and
- per-source association counts for matching mapping sources.

No subject identifier, Subject Number, sequence value, answer, token, or
credential is included.

## Local verification before the tenant run

From the repository root:

```powershell
npm test -- --runInBand src/clinical-one/clinical-one.client.spec.ts src/clinical-one/clinical-one-probe-subject-selection.spec.ts src/clinical-one/clinical-one-contract-probe.spec.ts
npm run build
```

The new regression test deliberately swaps two private synthetic values between
repeat 1 and repeat 2. The old item-ID-only comparison would incorrectly report
agreement. Report version 2 correctly reports two exact context pairs and zero
value matches, and its serialized privacy assertion confirms that neither
synthetic value is emitted.

## Approved test-tenant run

Continue to use the existing local runner. Enter one approved test Subject
Number only at the PowerShell prompt; do not place it in source control or send
it as a command-line argument:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\run-clinical-one-stage-b.ps1
```

The external `..\clinical_one.json` credential file remains unchanged. The
runner removes all temporary selector and window environment variables in its
`finally` block.

## Review rules after the run

1. Confirm `overall: PASS` and `reportVersion: 2`.
2. Review zero-count `mappedSourceCoverage` entries. A single subject may not
   have every relevant form, so missing coverage can require another separately
   approved test subject rather than an ID change.
3. Use only exact-context agreement to select V2/V3 representation rules.
4. Treat `NEVER_VERIFIED`-only evidence as insufficient for verified-state
   behaviour.
5. Review mapped and unmapped repeat associations before changing repeat
   selection rules.
6. Keep the current mapping `DRAFT`, keep all unresolved activation blockers,
   and keep both `C1_API_SYNC_ENABLED` and `C1_SYNC_SCHEDULE_ENABLED` false.

Batch 7F creates the evidence-backed immutable `v2` mapping revision without
rewriting `v1`. The remaining blockers are intentionally carried forward for
additional approved test coverage and business review.
