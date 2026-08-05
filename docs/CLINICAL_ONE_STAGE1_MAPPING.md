# Clinical One Stage 1 versioned mapping

Status: implemented and metadata-validated, but deliberately kept as `DRAFT`.
It is registered with the fail-closed API source adapter but cannot enable real
Clinical One access because draft mappings are rejected before credentials are
loaded.

## Delivered in this batch

- A strict, versioned mapping document at
  `config/clinical-one/zero2-test-stage1-1.0.0.37-v1.json`.
- 25 allowlisted Clinical One source questions identified by stable visit,
  form, and item IDs.
- 30 typed snapshot outputs: Registration Date plus the 29 existing Stage 1
  C1/derived field definitions. NSC remains dashboard-owned and is not mapped.
- A mapping fingerprint, immutable in-process mapping registry, and duplicate
  version rejection.
- Strict rejection of unknown mapping properties, duplicate IDs, missing source
  references, incompatible value types, and unsafe verification sources.
- Metadata parsers and drift validation for the supplied
  `tgt_visit_form_question.csv` and `studydesign.json` contracts.
- A pure API-response mapping engine for direct values, repeated consent,
  patient-event cohort logic, sample-purpose repeats, V3 verification status,
  removal/clearing, and event visibility.
- Immediate presence-only conversion for oncologist, oncologist email,
  state/country, and postcode. Their source values are never returned in a
  snapshot observation.

No Subject Data file or patient record is required by the validator or tests.

## Metadata evidence

The checked-in mapping was validated against the supplied metadata files:

| Evidence | SHA-256 |
| --- | --- |
| `studydesign(2).json` | `f41596033d916c278d215e37448f6176330ffb0c49e7116590990c17f06fbbb7` |
| `tgt_visit_form_question(2).csv` | `329644ee0de645a9ba5ab96ba5fcdd00242f19af39e756fe329bf8961117e6fc` |

All 25 configured visit/form/item tuples occurred exactly once in the visit
map. All 25 items also matched form ID, form title, item refname, question
label, question type, and study version `1.0.0.37` in the study-design export.

Run the same validation against an approved metadata export:

```bash
npm run c1:mapping:validate -- \
  --mapping config/clinical-one/zero2-test-stage1-1.0.0.37-v1.json \
  --study-design /secure/path/studydesign.json \
  --visit-map /secure/path/tgt_visit_form_question.csv
```

The command prints counts, required item IDs, V3 association visit IDs, the
mapping fingerprint, and the two evidence hashes. It rejects subject-data CSVs
because their headers do not match the metadata contract.

## Mapping activation boundary

The current document has four explicit, probe-driven activation blockers:

- observed ZERO2 subject study version;
- observed V2 `value` / `dateTimeValueUTC` representation;
- observed V3 item-level verification behaviour;
- observed V3 repeat and form-association behaviour.

The parser requires a draft mapping to retain at least one blocker. A published
mapping must have none. Publishing this version therefore requires a new,
reviewed document change after the safe test-tenant probe and business-rule
review; the code does not silently treat the current assumptions as approved.

## Runtime boundary

The mapping engine accepts only already-validated `ClinicalOneItem` and
`ClinicalOneVisitDataElement` DTOs. It:

1. rejects a subject study version outside the mapping;
2. filters to configured item IDs;
3. rejects a configured item returned under an unexpected visit or form;
4. groups configured rows by event/form repeat identity;
5. selects and derives the configured fields;
6. emits typed, persistence-ready, sanitized observations.

Unknown API items are ignored and never copied to observations. A latest
`REMOVED`, `CLEARED`, or `DELETED` operation produces no current observation,
so snapshot replacement can remove the previous value.

## Deliberately not enabled yet

- no OAuth or Clinical One request during development or testing;
- no automatic or manual real-tenant synchronization;
- no `PUBLISHED` mapping;
- no Stage 2 mapping.

The existing API client is composed with this mapping's required item IDs and
association visit IDs behind a separate runtime gate. Sanitized snapshots are
now projected into the Stage 1 effective-field and status models. Real API use
remains disabled pending customer approval.
