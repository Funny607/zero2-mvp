# Clinical One Batch 7F evidence-backed mapping revision

Date: 8 August 2026

Status: implemented and verified. The successor mapping remains `DRAFT`; real
Clinical One synchronization and scheduling remain disabled.

Current status: this document preserves the Batch 7F decision history. Batch
7G subsequently aggregated 11 unique successful reports and registered the
separate immutable `v3` successor. It did not rewrite `v1` or `v2`; see
`CLINICAL_ONE_BATCH7G_MULTI_PROBE_EVIDENCE.md`. Batch 7H later publishes the
separate immutable `v4` approval revision.

## Result of the report-version-2 run

The approved read-only run completed with `overall: PASS` and confirmed:

- OAuth, Events, exact Subject Number lookup, V7, V2, and V3 access;
- study version `1.0.0.37`, matching the configured version;
- 14 of 25 configured mapping sources represented for the selected test
  subject and 11 sources with zero rows;
- 40 V2 observations paired with 40 V3 data elements in exact mapped repeat
  contexts;
- zero unmatched V2 rows, zero unmatched V3 context groups, and zero duplicate
  V2/V3 context groups;
- 40 of 40 exact V2 `value` to V3 `value` matches;
- eight V2 `dateTimeValueUTC` observations for the mapped collection-date
  source; and
- nine repeat-association rows, including eight whose source matched
  `link_appropriate_event`.

No token, credential, Subject Number, subject/site identifier, answer, raw
repeat number, or response body is retained in the checked-in evidence.

## Immutable mapping decision

The predecessor remains unchanged:

```text
zero2-test-stage1-1.0.0.37-v1
fingerprint ca05ed0627895ac41601fd31ea29e868cfc7b1765987c1c84f0982143b6c75da
```

Batch 7F registers the separate successor:

```text
zero2-test-stage1-1.0.0.37-v2
fingerprint 028adaca136c56cf8436bcaa4e320161cb011101fa22573536f8caa70a02393f
status DRAFT
```

The 25 source definitions and 30 field definitions are equivalent after
parsing. Only the version and activation-blocker decision changed.

## Resolved blockers

- `C1_STUDY_VERSION_PROBE_REQUIRED`
- `C1_VALUE_REPRESENTATION_PROBE_REQUIRED`

The value decision is limited to the representations actually used by this
mapping: V2 `value` for mapped text/status choices and V2
`dateTimeValueUTC` for typed dates. No numeric mapping rule was introduced.

## Remaining blockers

- `C1_VERIFICATION_BEHAVIOUR_PROBE_REQUIRED`: all observed V3 rows were
  `NEVER_VERIFIED`; behaviour for a genuinely verified approved test record is
  still unconfirmed.
- `C1_REPEAT_ASSOCIATION_RULE_REVIEW_REQUIRED`: all eight mapped Sample
  Submission associations included both sequence fields, but seven source and
  associated sequence numbers differed. The current mapping does not silently
  treat those numbers as interchangeable.
- `C1_ZERO_COUNT_SOURCE_COVERAGE_REVIEW_REQUIRED`: 11 configured sources had no
  row for this subject. This can reflect subject completeness and is not
  automatically treated as an invalid Designer ID.
- `C1_BUSINESS_MAPPING_APPROVAL_REQUIRED`: accepted values, repeat selection,
  due-date/status meaning, and retention still require explicit approval.

One additional association returned by the central-review visit did not match a
configured Stage 1 source. It is retained as aggregate evidence and is not
silently consumed.

## Historical fail-closed runtime boundary

- At Batch 7F, `.env.example` selected `v2` only for the read-only probe.
- At Batch 7F, the Stage B PowerShell runner set
  `C1_PROBE_MAPPING_VERSION` process-locally to `v2` and removed it in
  `finally`. Batch 7G now defaults the probe allowlist to `v3`.
- `C1_SYNC_MAPPING_VERSION`, the runtime fallback, and the Docker fixture remain
  on `v1`.
- `C1_API_SYNC_ENABLED=false` and `C1_SYNC_SCHEDULE_ENABLED=false` are
  unchanged.
- The API source still requires a `PUBLISHED` mapping with no blockers before
  credentials are loaded.

## Verification

Run the metadata check with approved local metadata files:

```powershell
npm run c1:mapping:validate -- `
  --mapping config/clinical-one/zero2-test-stage1-1.0.0.37-v2.json `
  --study-design "<local-studydesign.json>" `
  --visit-map "<local-tgt_visit_form_question.csv>"
```

The automated tests bind the sanitized evidence fingerprints to both immutable
mapping files, ensure the sources and fields did not drift, and reject subject-
level identifiers or values in the evidence file.

## Historical next evidence request

Use only separately approved test subjects. The next useful run should cover at
least one of the 11 zero-count source keys or a V3 status other than
`NEVER_VERIFIED`. Re-running the same unchanged subject is not required.

Batch 7G satisfied both technical evidence requests. No additional random
subject probes are required for the current mapping decision.
