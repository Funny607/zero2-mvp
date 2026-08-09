# Clinical One snapshot to Stage 1 projection

Status: implemented and connected to every durable Clinical One subject sync.
It operates with the synthetic fixture source today; the real API source remains
disabled by its independent activation guards.

## Projection transaction

After a sanitized `ClinicalOneSubjectSnapshot` is persisted, the worker starts
one database transaction for that subject. The transaction:

1. validates that every observation is an approved Stage 1 field with the
   expected type and privacy transform;
2. resolves or creates the local `Subject`;
3. links the snapshot to that subject;
4. updates Registration Date and the 29 C1/derived `MonitoringValue` fields;
5. deletes any old C1/derived field no longer present in the current snapshot;
6. reloads C1 values and the manual NSC assignment;
7. applies the fixed precedence `MANUAL > C1 > DERIVED`;
8. replaces `SubjectFieldProjection`, updates `SubjectStageStatus`, and refreshes
   the subject's status counters and traffic light.

No `ManualValue` or historical `FieldOverride` row is written or deleted by
this service. Historical override rows are deliberately ignored by the current
effective-field projection. Batch 7H approves this non-destructive retention
rule: legacy rows remain available for audit/history but never become current
Stage 1 values.
An API projection also removes any old CSV `sourceRawEventId` relationship from
the C1 value it replaces, because the API snapshot—not that CSV row—is now the
current source.

## Subject identity policy

Identity resolution is fail-closed:

1. an existing snapshot link and `c1SubjectId` are treated as the primary
   identity;
2. an unlinked snapshot may attach to the unique matching `subjectNumber`;
3. when neither exists, a new subject is created;
4. if `c1SubjectId`, the previous snapshot link, and `subjectNumber` resolve to
   different local subjects, projection fails with `SUBJECT_IDENTITY_CONFLICT`;
5. a safely matched C1 subject may receive its current subject number and
   screening number from the snapshot.

The V7 response currently supplies only `c1SiteId`, not the approved dashboard
Site Code/Name mapping. Projection therefore leaves an existing subject's site
unchanged and creates a new API subject with no local site. The snapshot retains
`c1SiteId` for later approved resolution.

## Clearing and retry behaviour

The snapshot is authoritative for the mapped C1 fields. A missing or explicit
non-present observation removes its old `MonitoringValue`; a missing
Registration Date clears `Subject.registrationDate`. Dashboard-owned NSC and
historical override rows remain untouched in storage, but only NSC participates
in the current effective-field projection.

Snapshot persistence and dashboard projection are intentionally separate
transactions. If projection fails, the sync run fails and its incremental cursor
does not advance. On retry, the worker projects again even when the snapshot
checksum is unchanged. This makes recovery idempotent without requiring the
source data to change a second time.

## Safety boundary

- Only Registration Date and the 29 existing Stage 1 C1/derived keys are
  accepted.
- DOB, gender, raw JSON, and unknown fields cannot enter the projection.
- Oncologist, email, postcode, and patient state/country must already be
  presence-only booleans.
- Unexpected database and contract failures are converted to safe error codes;
  raw values and database details are not included.
- `c1SiteId` is not converted into a display site without an approved contract.

## Verification

Unit tests cover subject creation, subject-number linking, C1-ID precedence,
identity conflicts, stale-value clearing, manual-value preservation and legacy
override isolation,
presence-only enforcement, sanitized failures, module composition, and
projection retry after an unchanged snapshot.

```bash
npm test -- --runInBand \
  src/clinical-one/clinical-one-snapshot-projection.service.spec.ts \
  src/clinical-one/clinical-one-sync-job.handler.spec.ts
```
