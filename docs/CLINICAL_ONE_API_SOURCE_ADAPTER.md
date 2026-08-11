# Clinical One API source adapter

Status: implemented, wired into the durable worker, and disabled by default.
Batch 7I adds a separate one-time TEST-tenant UAT runner. No credential, ZERO2
tenant request, or real subject request was used while developing or verifying
the runner in this workspace.

## Runtime flow

For an internal `C1_INCREMENTAL_SYNC` job whose source is `API`, the worker:

1. requires `C1_API_SYNC_ENABLED=true` before it acquires a sync run or cursor
   lease;
2. loads `config/clinical-one/{mappingVersion}.json` through the strict mapping
   parser;
3. requires the mapping to be `PUBLISHED`, have no activation blockers, and
   match the job's study and mode;
4. requires either the exact narrow Batch 7I evidence-establishment profile or
   an immutable acceptance record whose selected ID and canonical SHA-256
   match, with exact per-operation TEST authorization;
5. only then loads Clinical One credentials and creates a client whose
   configured study and mode must also match the job;
6. for `FULL`, requests Oracle's documented V6 current-subject list once; for
   `INCREMENTAL` and ordinary `REPROCESS`, requests the configured new-subject
   event plus `DataElement_Change` and `Visit_Complete` for the job's UTC
   window;
7. validates and deduplicates discovered subject IDs in response order; a FULL
   run never reconstructs the current subject universe from historical events;
8. loads the allowlisted V7 subject identity, the 36 mapped V2 item IDs, and
   V3 data elements plus form associations for the three mapped association
   visits;
9. runs the versioned mapping and fixed sensitive-field allowlist before
   returning the snapshot to durable persistence;
10. projects only the monitoring observations into Stage 1 effective fields,
    status, counters, and traffic light; direct source observations remain in
    the administrator-only subject profile path.

The client instance is reused within the worker provider, so discovery and
subject snapshot requests share its bounded OAuth token cache. Mapping loads
are fingerprinted, deeply frozen, and cached by version within the process.

## Fail-closed activation boundary

The API source cannot reach a tenant under the checked-in defaults for three
independent reasons:

- `.env.example` sets `C1_API_SYNC_ENABLED=false`;
- `.env.example` deliberately keeps `C1_SYNC_MAPPING_VERSION` on immutable
  draft `v1`, even though approved immutable `v6` is now `PUBLISHED`.
- `.env.example` leaves both Batch 7J acceptance selection values blank.

When the gate is false, the worker rejects the job before run acquisition,
mapping access, credential loading, or network access. When the gate is true
but the selected mapping remains draft, the adapter rejects it before
credential loading or network access. Invalid mapping, study, mode, client
context, subject identity, and UAT-acceptance conditions produce sanitized
error codes without response values. Acceptance gate errors are non-retryable.

Do not activate the source by changing only the environment flag. Batch 7H
completes the first three prerequisites below. Batch 7I provides the guarded
workflow for prerequisites 4–5, but they are complete only after the local
sanitized report passes:

1. documented approval of the observed repeat-association meaning — complete;
2. business approval for the Stage 1 selection/calculation and retention rules
   — complete;
3. a newly reviewed mapping version with `status: PUBLISHED` and no blockers —
   complete as immutable `v6`;
4. approved external secret injection and exact API/token host allowlists;
5. successful bounded UAT through discovery, sanitized persistence, Stage 1
   projection, Dashboard, audit, cursor, and cleanup checks.

The contract probe is intentionally separate from this adapter. It may load a
`DRAFT` mapping to determine what to request, but it never persists or projects
subject values and cannot enable scheduled synchronization.

The Batch 7I runner uses `docker-compose.c1-uat.yml` only for its API and worker
containers. It requires an existing healthy local stack, keeps the persistent
schedule disabled, selects exact published `v6`, performs one manual
incremental run, then recreates both containers from base `docker-compose.yml`.
See `CLINICAL_ONE_BATCH7I_CONTROLLED_UAT.md`.
The strict report and immutable-record workflow is documented in
`CLINICAL_ONE_BATCH7J_UAT_ACCEPTANCE_GATE.md`.

## Known contract limits

- V3 is requested once for each mapped visit without `eventInstanceNum`, based
  on the documented optional parameter. The tenant probe must confirm that this
  returns all required event instances.
- The adapter passes V3 `dataElements` and `formsAssociations` to the mapping
  engine. For the approved link source, `srcRepeatSequenceNumber` is
  authoritative. `associatedRepeatSequenceNumber` is never used as a fallback;
  missing or invalid relevant source sequence data rejects the subject
  snapshot.
- The permission-controlled manual and scheduled control plane is implemented,
  but it cannot activate this API adapter while either fail-closed gate remains
  blocked. See `CLINICAL_ONE_SYNC_CONTROL_PLANE.md`.
- `c1SiteId` is retained in the snapshot but is not converted into a dashboard
  Site Code/Name until that tenant contract is approved.

The projection transaction and identity rules are documented in
[Clinical One snapshot to Stage 1 projection](./CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md).

## Verification

All adapter tests use an in-memory client mock. They verify the disabled and
draft paths, V6 current-subject FULL discovery, event-window incremental
discovery, deduplication, exact mapped item/visit
allowlists, form-association delivery, source-sequence selection, cached client
use, study-context checks, subject identity checks, presence-only monitoring
transforms, and the fixed administrator-only direct-source allowlist.

```bash
npm test -- --runInBand src/clinical-one/api-clinical-one-sync.source.spec.ts
npm run verify
```
