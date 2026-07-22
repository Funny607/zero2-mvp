# Sprint 2 Batch 2 test-pack correction R1

This revision changes test code only. Runtime API, worker, database schema, and
Docker deployment code are unchanged.

## Corrected

- Updated two negative authorization/field-policy assertions to validate the
  current RFC 9457-style Problem Details contract instead of matching obsolete
  service-layer wording. The API correctly rejected both requests with `400`;
  strict DTO validation now rejects them before the service-layer message can
  be produced.
- Removed the obsolete `mode="sync"` helper argument from the data-quality
  test. Sprint 2 imports are always durable and asynchronous, and the shared
  `upload_csv` helper already polls the queued batch to a terminal state.

## Real-machine evidence before correction

- Docker image build succeeded.
- PostgreSQL initialized and all five migrations applied.
- API readiness, worker startup, and smoke tests succeeded.
- The extended suite reached `22 passed, 3 failed`; all three failures were in
  the stale test code corrected above.

The corrected extended suite must be rerun against the already-running local
Docker stack. No image rebuild or database reset is required for this test-only
revision.
