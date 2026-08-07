# Data Model Notes

The database does not convert every C1/EDC question answer into a dashboard column.

Instead, it uses an ingestion/lineage layer and a current projection layer:

```text
StoredFile + BackgroundJob + JobAttempt
        ↓ stream and observe
RawC1Event ← RawEventObservation → ImportBatch
        ↓ replay and map
      Subject
        ├─ MonitoringValue + ManualValue
        │       ↓ effective-value precedence + Stage 1 rules
        │  SubjectFieldProjection + SubjectStageStatus(stage1)
        ├─ FieldOverride (legacy read-only storage; excluded from projection)
        ├─ ReportInstance → ReportFieldValue
        │       └─ SubjectStageStatus(stage2)
        └─ AuditLog
```

This means:

- raw C1/EDC rows are deduplicated by stable source-row hash;
- each import-to-event occurrence and source row is retained separately in
  `RawEventObservation`, so repeat-import lineage is not lost;
- dashboard pages query current mapped values, not every source row;
- middleware clients can query typed effective values and a per-stage status
  snapshot without interpreting raw or monitoring tables;
- C1/EDC remains the source of truth for clinical values;
- dashboard-generated operational values such as NSC assignment are stored separately;
- persisted files and job attempts support restart/retry without placing file
  paths or contents in the public API.

The physical table names follow Prisma's model names. Historical
`RawC1Event.importBatchId` points to the batch that first created a deduplicated
event; `RawEventObservation` is the authoritative many-import lineage for new
batch 2 imports.

`SubjectFieldProjection` records one current value per subject, stage, and
field. Values remain typed in separate text/date/number/boolean/JSON columns;
`origin` identifies C1, manual, or derived provenance, while
`ruleVersion` identifies the calculation contract. `SubjectStageStatus`
records the corresponding aggregate result and counters. Batch 3 writes both
inside the same transaction and keeps the earlier `Subject` aggregate columns
as a compatibility projection for existing list/reporting endpoints.

The effective precedence is manual NSC, then monitoring C1 values, then a
derived fallback. This does not make C1 data editable: NSC Assignment is the
only manual subject field. Historical Central Review Due Date override rows are
retained for audit/migration but are not loaded into the effective projection.
The currently unconfirmed project rules are not exposed as editable
configuration; the `stage1-v2` marker makes their later controlled replacement
explicit.

Batch 4 adds a separate middleware-configuration layer:

```text
ConfigurationProfile → ConfigurationVersion → FilterDefinition
          │                    │
          └── activeVersion ───┘
```

A profile has at most one active version. Filter rows belong to one immutable
validated/active/retired version; editing is limited to drafts. The version
stores its normalized JSON document, SHA-256 checksum, validation report, and
lifecycle timestamps. This layer contains no clinical values and has no write
relationship to `SubjectFieldProjection`, `MonitoringValue`, or raw C1 tables.

Configured subject queries resolve only an active version and compile each
submitted logical filter key through a fixed field/type/operator whitelist.
Clients cannot submit database column names, raw Prisma conditions, or SQL.

Phase 3 adds a separate personal-preference layer without changing those
administrator-controlled definitions:

```text
User → SavedSubjectFilter → ConfigurationVersion → FilterDefinition
                         └── profileId consistency constraint
```

`SavedSubjectFilter.filtersJson` contains only normalized logical keys and
typed values. Each row is owner-scoped and pinned to the immutable version that
validated it, so later configuration activation cannot silently reinterpret a
saved query. An explicit rebase validates the old criteria against the new
active version before moving the reference. A composite foreign key guarantees
that the pinned version belongs to the same profile.

The database enforces one case-insensitive trimmed name per owner/profile, at
most one default per owner/profile, valid sort/order/revision bounds, and no
more than 20 stored criteria. The API additionally caps each owner at 50 saved
filters per profile and serializes preference mutations on the owner row.
Saved-filter deletion removes only this personal preference; it cannot cascade
into a Subject, projection, raw event, monitoring value, or configuration
version. Audit rows record keys/counts and control metadata but intentionally
omit saved values, names, and descriptions.

Phase 4 extends the durable Clinical One control plane without adding a raw API
payload table:

```text
ClinicalOneSyncConfiguration → ClinicalOneSyncRun → ClinicalOneSyncErrorRecord
              │                       │
              └── mappingVersion      └── BackgroundJob → JobAttempt
ClinicalOneSyncCursor ── lastSuccessfulRun ──┘
```

Every run pins its source, study/mode, immutable mapping version, execution,
trigger, and complete operational window. `FULL` and `INCREMENTAL` may advance
the study/mode cursor only after complete success; `REPROCESS` never changes
it. Mapping content remains a validated, fingerprinted JSON deployment input,
while the database stores the selected version and audited selection history.

`ClinicalOneSyncErrorRecord` is deliberately not a general exception log. It
stores the attempt, normalized phase/code, retryability, and optional SHA-256
subject reference. Database checks reject raw subject references and unsafe
codes; the relation cascades only with its owning run. Oracle bodies, URLs,
credentials, tokens, and clinical values remain absent.

Batch 5 adds a separate report-instance projection because a subject can have
more than one ZERO Report:

```text
Subject → ReportInstance → ReportFieldValue
              │                   │
              │                   └── optional RawC1Event lineage
              └── SubjectStageStatus(stage2) aggregate
```

The report business identity is Subject + source event ID + source form ID +
report type + repeat instance. A checksum makes a complete-source rebuild
idempotent, and a revision changes only when the report projection changes.
Known report type/date/follow-up values are promoted for the list API; unknown
C1 questions remain typed, non-visible `ReportFieldValue` rows. This avoids
turning the unconfirmed 18 source fields and 8 logical fields into schema
assumptions or accidentally exposing fields before project approval.

Stage 2 report values have no relation to `ManualValue` or `FieldOverride` and
no value mutation endpoint. They are rebuilt only from retained raw Clinical
One events or projected as part of a complete long-form import. The
`stage2-draft-v1` rule marker explicitly separates the currently confirmed
pending/empty-state semantics from future project-approved calculation rules.
