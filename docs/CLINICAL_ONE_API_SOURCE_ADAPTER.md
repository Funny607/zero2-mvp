# Clinical One API source adapter

Status: implemented, wired into the durable worker, and disabled by default.
No credential, ZERO2 tenant, or real subject request was used to develop or
test this adapter.

## Runtime flow

For an internal `C1_INCREMENTAL_SYNC` job whose source is `API`, the worker:

1. requires `C1_API_SYNC_ENABLED=true` before it acquires a sync run or cursor
   lease;
2. loads `config/clinical-one/{mappingVersion}.json` through the strict mapping
   parser;
3. requires the mapping to be `PUBLISHED`, have no activation blockers, and
   match the job's study and mode;
4. only then loads Clinical One credentials and creates a client whose
   configured study and mode must also match the job;
5. requests the configured new-subject event plus `DataElement_Change` and
   `Visit_Complete` for the job's UTC window;
6. deduplicates discovered subject IDs in response order;
7. loads the allowlisted V7 subject identity, the 25 mapped V2 item IDs, and
   V3 data elements for the three mapped association visits;
8. runs the versioned mapping and privacy transforms before returning the
   snapshot to durable persistence;
9. projects the sanitized snapshot into the existing Stage 1 effective fields,
   status, counters, and traffic light.

The client instance is reused within the worker provider, so discovery and
subject snapshot requests share its bounded OAuth token cache. Mapping loads
are fingerprinted, deeply frozen, and cached by version within the process.

## Fail-closed activation boundary

The API source currently cannot reach a tenant for two independent reasons:

- `.env.example` sets `C1_API_SYNC_ENABLED=false`;
- the only checked-in ZERO2 mapping is `DRAFT` and retains four explicit
  activation blockers.

When the gate is false, the worker rejects the job before run acquisition,
mapping access, credential loading, or network access. When the gate is true
but the mapping remains draft, the adapter rejects it before credential loading
or network access. Invalid mapping, study, mode, client context, and subject
identity conditions produce sanitized error codes without response values.

Do not activate the source by changing only the environment flag. Activation
requires all of the following:

1. a successful narrow read-only contract probe that observes the study
   version, V2 representation, V3 verification behaviour, and repeat contract;
2. business approval for the Stage 1 selection/calculation and retention rules;
3. a newly reviewed mapping version with `status: PUBLISHED` and no blockers;
4. approved secret injection and exact API/token host allowlists;
5. successful schema-only UAT with an approved test subject.

The contract probe is intentionally separate from this adapter. It may load a
`DRAFT` mapping to determine what to request, but it never persists or projects
subject values and cannot enable scheduled synchronization.

## Known contract limits

- V3 is requested once for each mapped visit without `eventInstanceNum`, based
  on the documented optional parameter. The tenant probe must confirm that this
  returns all required event instances.
- The adapter consumes V3 `dataElements`. It deliberately does not use
  `formsAssociations` to resolve repeats while the repeat contract is still an
  activation blocker.
- The permission-controlled manual and scheduled control plane is implemented,
  but it cannot activate this API adapter while either fail-closed gate remains
  blocked. See `CLINICAL_ONE_SYNC_CONTROL_PLANE.md`.
- `c1SiteId` is retained in the snapshot but is not converted into a dashboard
  Site Code/Name until that tenant contract is approved.

The projection transaction and identity rules are documented in
[Clinical One snapshot to Stage 1 projection](./CLINICAL_ONE_STAGE1_SNAPSHOT_PROJECTION.md).

## Verification

All adapter tests use an in-memory client mock. They verify the disabled and
draft paths, event-window discovery, deduplication, exact mapped item/visit
allowlists, cached client use, study-context checks, subject identity checks,
and presence-only privacy transforms.

```bash
npm test -- --runInBand src/clinical-one/api-clinical-one-sync.source.spec.ts
npm run verify
```
