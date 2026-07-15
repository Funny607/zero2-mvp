# ZERO2 Extended Test Matrix

| Area | Test file | Purpose | Expected result |
|---|---|---|---|
| Auth contract | `tests/api/test_api_contract.py` | Login and `/auth/me` | Token issued and user object returned |
| Protected routes | `tests/security/test_authz_and_invalid_inputs.py` | No token / bad token | Controlled 401/403 |
| Role matrix | `tests/security/test_authz_and_invalid_inputs.py` | READ_ONLY cannot write/import/sync | Controlled 403/401 |
| Subject contract | `tests/api/test_api_contract.py` | Subject table/detail fields | Stable JSON shape |
| Client feedback | `tests/api/test_client_feedback_rules.py` | Only NSC manual field editable | `nsc` accepted; C1/EDC fields rejected |
| Override rules | `tests/api/test_client_feedback_rules.py` | Only approved derived field override | Due date accepted; EDC field rejected |
| Backup import sync | `tests/import_tests/test_backup_import.py` | `?mode=sync` import | Import batch success/partial success |
| Backup import async | `tests/import_tests/test_backup_import.py` | default async import | Batch accepted and pollable |
| Malformed import | `tests/import_tests/test_backup_import.py` | broken CSV / non-CSV | 400, no 500 |
| Invalid query fuzz | `tests/security/test_authz_and_invalid_inputs.py` | bad query/search/sort | 2xx/4xx, no 5xx |
| Data quality | `tests/data/test_data_quality.py` | Imported subject visible and auditable | Consistent API outputs |
| Concurrency | `tests/reliability/test_concurrency_idempotency.py` | repeated manual updates/imports | No 5xx, final state readable |
| k6 load | `tests/performance/k6_zero2_api_load.js` | sustained API load | threshold pass |
