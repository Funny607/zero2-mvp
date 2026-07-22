# Data Model Notes

The database does not convert every C1/EDC question answer into a dashboard column.

Instead, it uses an ingestion/lineage layer and a current projection layer:

```text
StoredFile + BackgroundJob + JobAttempt
        ↓ stream and observe
RawC1Event ← RawEventObservation → ImportBatch
        ↓ replay and map
      Subject
        ├─ MonitoringValue + ManualValue + FieldOverride
        │       ↓ effective-value precedence + Stage 1 rules
        │  SubjectFieldProjection + SubjectStageStatus(stage1)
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
`origin` identifies C1, manual, override, or derived provenance, while
`ruleVersion` identifies the calculation contract. `SubjectStageStatus`
records the corresponding aggregate result and counters. Batch 3 writes both
inside the same transaction and keeps the earlier `Subject` aggregate columns
as a compatibility projection for existing list/reporting endpoints.

The effective precedence is monitoring C1 value, then an approved dashboard
manual value, then an active approved override. This does not make C1 data
editable: NSC Assignment is the only manual subject field, and the existing
Central Review Due Date override is separately audited. The currently
unconfirmed project rules are not exposed as editable configuration; the
`stage1-v1` marker makes their later controlled replacement explicit.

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
