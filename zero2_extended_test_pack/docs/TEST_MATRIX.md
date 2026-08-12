# ZERO2 Extended Test Matrix

| Area | Test file | Purpose | Expected result |
|---|---|---|---|
| Auth contract | `tests/api/test_api_contract.py` | Login and `/auth/me` | Token issued and user object returned |
| Runtime health | `tests/api/test_api_contract.py` | Liveness, database/upload readiness, and worker heartbeat | API ready and full system operational |
| Protected routes | `tests/security/test_authz_and_invalid_inputs.py` | No token / bad token | Controlled 401/403 |
| Role matrix | `tests/security/test_authz_and_invalid_inputs.py` | READ_ONLY cannot write/import/sync | Controlled 403/401 |
| Subject contract | `tests/api/test_api_contract.py` | Subject table/detail fields and combined filters | Stable JSON shape; exact run-scoped subject survives retained historical test data |
| Stage projection | `tests/api/test_api_contract.py` | Typed `stage1` status and fields | Projection/rule version available |
| Stage 2 reports | `tests/api/test_api_contract.py` | Empty/N/A state, stored-source rebuild, role denial | Read-only report middleware contract; viewer cannot rebuild |
| Filter configuration | `tests/api/test_api_contract.py` | Import, validate, activate, export, query, role denial | Active safe query succeeds; viewer mutation rejected |
| Client feedback | `tests/api/test_client_feedback_rules.py` | Only NSC manual field editable | `nsc` accepted; C1/EDC fields rejected |
| Retired writes | `tests/api/test_client_feedback_rules.py` | No override or hide/restore API | Both retired routes return `404`; Stage 1 contract marks due date non-overrideable |
| Backup import | `tests/import_tests/test_backup_import.py` | asynchronous import and polling | Valid files succeed; mixed invalid files are rejected atomically without server errors |
| Durable import acceptance | `tests/import_tests/test_backup_import.py` | upload returns `202` | Batch and job accepted and pollable |
| Malformed import | `tests/import_tests/test_backup_import.py` | broken CSV / non-CSV | Terminal failed batch or upload 4xx; no 5xx |
| Invalid query fuzz | `tests/security/test_authz_and_invalid_inputs.py` | bad query/search/sort | 2xx/4xx, no 5xx |
| Data quality | `tests/data/test_data_quality.py` | Imported active subject visible and auditable through supported APIs | Consistent API outputs without retired hide/restore writes |
| Concurrency | `tests/reliability/test_concurrency_idempotency.py` | repeated manual updates/imports; the quota-exhausting mutation stress case is collected last | No 5xx, final state readable, later fixtures are not contaminated by the intentional 429 window |
| k6 load | `tests/performance/k6_zero2_api_load.js` | sustained API load | threshold pass |
