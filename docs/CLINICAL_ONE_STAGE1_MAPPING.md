# Clinical One Stage 1 versioned mapping

Status: immutable mappings `v1` through `v6` are implemented and
metadata-validated. `v1` through `v3` remain `DRAFT`; `v4` preserves the
published Stage 1 baseline, `v5` adds the direct sensitive field allowlist,
and customer-authorised `v6` is the live TEST mapping. Publication does not
activate the API: the default runtime still
selects `v1`, and both API and schedule gates remain false.

## Delivered in this batch

- A strict, versioned mapping document at
  `config/clinical-one/zero2-test-stage1-1.0.0.37-v1.json`.
- A separate evidence-backed revision at
  `config/clinical-one/zero2-test-stage1-1.0.0.37-v2.json`; the predecessor was
  not rewritten.
- A second immutable evidence-backed revision at
  `config/clinical-one/zero2-test-stage1-1.0.0.37-v3.json`; neither predecessor
  was rewritten.
- A Batch 7H approval revision at
  `config/clinical-one/zero2-test-stage1-1.0.0.37-v4.json`; it is `PUBLISHED`,
  has no activation blockers, and does not rewrite `v1`, `v2`, or `v3`.
- A strict `v5` extension that preserves `v4` and adds the customer-authorised
  identity/contact/care-team source allowlist.
- A strict `v6` extension that preserves `v5`, keeps the approved
  `EARLIEST_REPEAT` consent selection rule, and stores the Clinical One choice
  values `Yes`, `No`, and `Pending` without coercing them to booleans.
- 36 allowlisted Clinical One source questions identified by stable visit,
  form, and item IDs.
- 44 typed snapshot outputs: the 30 existing Stage 1 observations plus 14
  fixed sensitive source observations. NSC remains dashboard-owned.
- A mapping fingerprint, immutable in-process mapping registry, and duplicate
  version rejection.
- Strict rejection of unknown mapping properties, duplicate IDs, missing source
  references, incompatible value types, and unsafe verification sources.
- Metadata parsers and drift validation for the supplied
  `tgt_visit_form_question.csv` and `studydesign.json` contracts.
- A pure API-response mapping engine for direct values, repeated consent,
  patient-event cohort logic, sample-purpose repeats, V3 verification status,
  removal/clearing, and event visibility.
- The general Stage 1 projection continues to use presence-only values for
  oncologist/email/state/postcode. The 14 direct v5/v6 observations are skipped by
  that projection and are returned only through the administrator profile API.

No Subject Data file or patient record is required by the validator or tests.

## Metadata evidence

The checked-in mapping was validated against the supplied metadata files:

| Evidence | SHA-256 |
| --- | --- |
| `studydesign(4).json` | `f41596033d916c278d215e37448f6176330ffb0c49e7116590990c17f06fbbb7` |
| `tgt_visit_form_question(5).csv` | `329644ee0de645a9ba5ab96ba5fcdd00242f19af39e756fe329bf8961117e6fc` |

All 36 v6 visit/form/item tuples occurred exactly once in the visit map. All 36
items also matched form ID, form title, item refname, question
label, question type, and study version `1.0.0.37` in the study-design export.

Run the same validation against an approved metadata export:

```bash
npm run c1:mapping:validate -- \
  --mapping config/clinical-one/zero2-test-stage1-1.0.0.37-v6.json \
  --study-design /secure/path/studydesign.json \
  --visit-map /secure/path/tgt_visit_form_question.csv
```

The command prints counts, required item IDs, V3 association visit IDs, the
mapping fingerprint, and the two evidence hashes. It rejects subject-data CSVs
because their headers do not match the metadata contract.

## Mapping activation boundary

The original `v1` document retains its four probe-driven activation blockers.
Batch 7F's first report resolved only study-version and value-representation
questions in `v2`.

Batch 7G then deduplicated 15 report copies into 11 unique read-only report-
version-2 runs. Across that set, all 25 configured sources were observed, at
least one report covered all 25, and both `NEVER_VERIFIED` and `VERIFIED` were
observed. It produced 225 exact V2/V3 context pairs, 219 comparable exact value
matches, no potential mismatches, no unmatched context groups, and no duplicate
context groups. The immutable `v3` successor therefore resolves the technical
verification-behaviour and zero-count source-coverage blockers.

Batch 7H records the project decisions that resolve the two remaining business
blockers. Form associations use `srcRepeatSequenceNumber` as the authoritative
repeat identity. `associatedRepeatSequenceNumber` is not a fallback and cannot
redirect a mapped row. A relevant association with a missing or invalid source
sequence rejects the subject snapshot. The current Stage 1 fields, status,
due-date, and retention rules are also formally approved.

The decisions are bound to the `v3` fingerprint and sanitized Batch 7G evidence
in
`config/clinical-one/evidence/zero2-test-stage1-1.0.0.37-v3-business-approval-20260808.json`.
They produce immutable successor `v4`; `v3` remains unchanged and `DRAFT`.

## Runtime boundary

The mapping engine accepts only already-validated `ClinicalOneItem` and
`ClinicalOneVisitDataElement` DTOs. It:

1. rejects a subject study version outside the mapping;
2. filters to configured item IDs;
3. rejects a configured item returned under an unexpected visit or form;
4. matches relevant V3 form associations by source event, form, and item;
5. filters associated link candidates by the source repeat sequence only;
6. rejects missing or invalid relevant source sequences instead of guessing;
7. groups the remaining configured rows by event/form repeat identity;
8. selects and derives the configured fields;
9. emits typed, persistence-ready, sanitized observations.

Unknown API items are ignored and never copied to observations. A latest
`REMOVED`, `CLEARED`, or `DELETED` operation produces no current observation,
so snapshot replacement can remove the previous value.

## Checked-in runtime deliberately fail-closed

- no OAuth or Clinical One request during Batch 7H/7I development testing;
- no fabricated or tracked final real-tenant acceptance evidence;
- no persistent base-runtime selection of published `v6`;
- no enabled API or scheduler gate;
- no Stage 2 mapping.

The existing API client is composed with this mapping's required item IDs and
association visit IDs behind a separate runtime gate. Sanitized snapshots are
now projected into the Stage 1 effective-field and status models. Batch 7I
provides controlled real UAT runners. An accepted PASS plus the explicit
live-demo activation script selects v6, performs a verified FULL run, and
enables the TEST schedule; the base runtime remains fail-closed.
