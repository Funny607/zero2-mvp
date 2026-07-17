# Sprint 1 Fix Batch 3 - Tracker Mapping and Status Engine

This batch completes the remaining Stage 1 backend mapping and status work
identified after Batch 2. The implementation was checked against the supplied
`Current Tracker` workbook and the real C1 Subject Data export.

## Tracker fields implemented

The C1 subject projection now covers the Stage 1 fields for:

- registration monitoring;
- separate main and germline consent type, monitoring, and delegation;
- privacy-safe presence checks for oncologist, email, state/country, and
  postcode;
- patient-event monitoring;
- cohort at registration, its verification state, post-registration CRF state,
  confirmed cohort, and confirmed-cohort verification state;
- cohort determined at central review;
- first tumour and germline collection dates and linked-question verification
  states;
- final sample received date, Sample Comments, essential documents, G&PS
  monitoring, and diagnosis/risk visit visibility;
- NCC Comments, Central Review Due Date, and Central Review Status.

Liquid-biopsy collection is deliberately excluded because the Tracker states
that liquid-biopsy samples are not to be tracked in the dashboard.

## Repeating-section and change-history rules

- C1 rows are reduced to a current snapshot by natural question key while
  replaying `CREATED`, `UPDATED`, `REMOVED`, and `CLEARED` changes.
- Consent status and delegation are taken from the same repeating section as
  the selected consent form.
- Registration cohort data is taken from the first Patient Event section whose
  tumour-sample association is `Yes`.
- Confirmed cohort follows the Tracker's conditional rule: reuse registration
  cohort when still appropriate, otherwise use updated cohort.
- Tumour and germline link states are taken from the same specimen section as
  the selected first collection date.
- A complete subject snapshot replaces stale projected values, so removed C1
  content cannot remain visible after re-import.

## Privacy behavior

The dashboard projection and CSV export do not contain the source oncologist,
email, state/country, or postcode text. They contain booleans indicating only
whether each source value is recorded. Raw import events remain restricted
source/audit data and are not returned by subject or export endpoints.

CSV cells beginning with spreadsheet formula operators are prefixed as literal
text to prevent formula execution when an export is opened in Excel.

## Status calculation

The status engine evaluates Registration Date, NSC, and every applicable
required Stage 1 field. Sample Comments and NCC Comments are optional.

- Required values are classified as complete, pending, missing, overdue, or
  not applicable.
- `Entered`, `Pending`, `No`, and incomplete workflow values remain pending.
- `Verified`, `Complete`, `Yes`, and equivalent completed values are complete.
- Missing and pending work becomes overdue after Registration Date + 14 days,
  or after an approved due-date override.
- Central-review cohort is not applicable before the diagnosis/risk visit is
  visible.
- Confirmed-cohort verification is not applicable when the original
  registration cohort is still appropriate.
- Overall priority is overdue, missing, pending, complete, then not applicable.
- Traffic lights are red, amber, amber, green, and grey respectively.

The result, four counters, and `statusCalculatedAt` are persisted atomically
with the subject projection. Manual NSC updates and due-date overrides also
recalculate status immediately.

## Import consistency and optimization

- Rows remain ordered within each subject, while up to four subjects are
  processed concurrently.
- Long-form row values are not promoted individually. Promotion occurs once,
  after the complete subject group succeeds, preventing partial snapshots.
- A projection failure marks that subject's rows failed and records one clear
  import error; raw rows remain available for a safe retry.
- Existing field catalog entries are reused and only missing or stale catalog
  definitions are upserted.
- Header-only files now fail instead of producing a misleading empty-success
  batch.
- Async parse failures are no longer recorded twice.

## API and export changes

- Subject list results expose direct aliases for the complete Stage 1 field
  set, while `fieldValues` remains available for generic clients.
- Subject detail includes per-field classification plus `statusSummary`.
- CSV export contains the full Stage 1 column set and the status counters.
- Legacy broad consent/diagnosis catalog fields are hidden by the seed; exact
  Tracker fields replace them.

## Security and tooling fixes

- Removed the production JWT default-secret fallback.
- Startup now requires a non-placeholder JWT secret of at least 32 characters.
- Credentialed CORS uses the configured origin allow-list and rejects `*`.
- Added the missing ESLint configuration, so `npm run lint` is functional.
- The Docker runtime includes the source catalog used by the seed, preventing
  seed/runtime field-definition drift.

## Verification results

- ESLint: passed.
- Jest: 8 suites, 37 tests passed.
- Nest build: passed.
- Prisma Client generation and schema validation: passed.
- Real C1 regression: 32,784 rows, 138 subjects, 138 exact registration events,
  and 138 privacy-safe subject projections.
- Current-snapshot replay removes all 33 supplied `REMOVED` question events and
  their prior values.

The supplied C1 export has no question verification-state column, and it does
not supply dashboard-owned NSC assignments. Therefore cohort/specimen
verification fields remain missing and all 138 subjects evaluate as overdue as
of the report date. This is an intentional conservative result, not an inferred
`Verified` state. A baseline NSC assignment and a future C1 API payload with
explicit question states are required for complete/green records.

## Deployment

Batch 3 adds the migration:

```text
20260716120000_stage1_status_engine
```

Run migrations and seed, then re-import the current complete C1 Subject Data
report so existing subjects receive the new projections and status counters.

## Deferred to later batches

- production Clinical One OAuth/API synchronization;
- Sprint 1 frontend and protected table/detail UI;
- health/readiness endpoint and full Docker integration verification;
- replacing per-row raw-event transactions with a higher-throughput bulk
  ingestion path.
