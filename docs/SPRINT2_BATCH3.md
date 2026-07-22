# Sprint 2 — Batch 3: stage projections and scheduled status recalculation

Baseline: Sprint 2 batch 2 test-pack correction commit `8c4d9ce`.

## Outcome

The accepted Stage 1 calculation is now persisted as an explicit, queryable
projection instead of existing only on the legacy `Subject` summary. Each
subject has typed effective fields and a per-stage status snapshot, and the
durable worker can recalculate every subject on demand or once per local day.

## Implemented

- Added `SubjectFieldProjection`, one typed effective value per
  subject/stage/field, with origin, applicability, field status, source time,
  projection time, display order, and calculation-rule version.
- Added `SubjectStageStatus`, one status snapshot per subject/stage, including
  traffic light, counters, due date, field statuses, calculation time, and
  calculation-rule version.
- Isolated the effective-value precedence as:
  `approved dashboard C1 value < manual value < active override`.
- Kept Clinical One/EDC clinical data read-only. NSC Assignment remains the
  only manual subject field. The already approved Central Review Due Date
  override remains separate from the C1 value.
- Rebuilt both projection tables in the same transaction as the legacy
  subject summary after import, NSC change, or due-date override.
- Added `GET /subjects/:id/stages/:stageKey` for middleware clients that need
  the typed stage projection without reading raw C1 events.
- Added the durable `RECALCULATE_STATUS` job type, UUID-paged subject
  processing, bounded concurrency, job progress/heartbeat, and normal batch 2
  retry/recovery behaviour.
- Added admin-only `POST /jobs/recalculate-status` for an explicit recalculation.
- Added a daily worker scheduler. Its deduplication key contains the configured
  time-zone date, so multiple workers cannot enqueue duplicate daily jobs.
- Retained the legacy `Subject` summary fields for backward compatibility with
  the existing list, dashboard, analytics, and export APIs.

## Rule boundary

The persisted rule version is `stage1-v1`. Batch 3 deliberately does not expose
editable clinical mapping, applicability, or status rules: those rules have not
yet been confirmed by the project team. Version tagging and the separate
projection tables make a later rule replacement and controlled recalculation
possible without rewriting raw C1 history.

## API contract

Read one stage projection:

```http
GET /api/subjects/<subject-uuid>/stages/stage1
Authorization: Bearer <token>
```

Response:

```json
{
  "stage": {
    "stageKey": "stage1",
    "overallStatus": "PENDING",
    "trafficLight": "AMBER",
    "ruleVersion": "stage1-v1",
    "calculatedAt": "2026-07-21T00:00:00.000Z"
  },
  "fields": [
    {
      "fieldKey": "nsc",
      "origin": "MANUAL",
      "valueType": "TEXT",
      "value": "QA",
      "fieldStatus": "COMPLETE",
      "ruleVersion": "stage1-v1"
    }
  ]
}
```

Queue an explicit recalculation:

```http
POST /api/jobs/recalculate-status
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "stageKey": "stage1",
  "asOf": "2026-07-21"
}
```

The endpoint returns `202 Accepted` with the queued background job. Omitting
`asOf` uses the current time. Only the currently implemented `stage1` key is
accepted.

## Runtime configuration

| Variable | Default | Constraint/purpose |
| --- | --- | --- |
| `STATUS_RECALC_ENABLED` | `true` | Enables/disables daily enqueueing |
| `STATUS_RECALC_TIME_ZONE` | `Australia/Sydney` | Valid IANA time zone used for the daily date |
| `STATUS_RECALC_LOCAL_HOUR` | `0` | First eligible local hour, `0..23` |
| `STATUS_RECALC_BATCH_SIZE` | `100` | UUID page size, `1..1000` |
| `STATUS_RECALC_CONCURRENCY` | `4` | Concurrent subject calculations, `1..16` |

The scheduler checks once per worker polling cycle but the unique daily key
makes enqueueing idempotent. A disabled scheduler does not affect manual jobs.

## Database migration

Apply `20260721030000_sprint2_batch3_stage_projection` after the five existing
migrations. It adds the new job enum value, a nullable unique job deduplication
key, and the two projection tables with their indexes and foreign keys.

The migration is additive and does not rewrite raw events or accepted subject
values. Existing subjects are populated by the first daily/manual recalculation;
new imports and approved local changes populate them transactionally.

## Verification

At this handoff, 26 Jest suites (78 tests), lint, Prisma schema validation, and
the production build pass locally. The extended pytest contract now also checks
the Stage 1 projection endpoint. The migration and real-data regression still
need the normal Docker-capable UAT before this batch is accepted for deployment.
