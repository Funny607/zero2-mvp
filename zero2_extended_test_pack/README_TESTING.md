# ZERO2 Extended Testing Pack

This pack adds a broader test strategy for the ZERO2 Dashboard backend. It is designed to be copied into the backend project root and run against a local Docker deployment.

It goes beyond the existing smoke/E2E/stress scripts by covering:

1. **API contract regression**
2. **Client-feedback rule regression**
3. **Role-based authorization, including READ_ONLY write blocking**
4. **Backup Clinical One CSV import behaviour**
5. **Async import polling**
6. **Invalid-input and security negative cases**
7. **Data quality checks**
8. **Concurrency and idempotency**
9. **k6 load testing with thresholds**
10. **NestJS unit-test examples for future internal tests**
11. **Stage projection and versioned filter-configuration contracts**
12. **Stage 2 report empty-state, read-only, rebuild, and authorization contracts**
13. **Database/upload readiness and persisted worker-runtime health**

## Folder structure

```text
zero2_extended_test_pack/
  requirements-test.txt
  pytest.ini
  run_extended_tests.ps1
  run_k6_load_test.ps1
  docs/
    TESTING_METHOD_RESEARCH.md
    TEST_MATRIX.md
  tests/
    conftest.py
    api/
      test_api_contract.py
      test_client_feedback_rules.py
    import_tests/
      test_backup_import.py
    security/
      test_authz_and_invalid_inputs.py
    data/
      test_data_quality.py
    reliability/
      test_concurrency_idempotency.py
    performance/
      k6_zero2_api_load.js
  nestjs-unit-examples/
    README.md
    manual-field.service.spec.ts
```

## Prerequisites

Start the backend first:

```powershell
cd C:\Users\Lu\Downloads\zero2-mvp
docker compose up --build
```

For the batch 6 deployment and smoke checks before pytest, prefer:

```powershell
.\scripts\verify_docker_stack.ps1
```

Or run the deployment, smoke path, and this entire pack together:

```powershell
.\scripts\verify_docker_stack.ps1 -RunExtendedTests
```

The recommended helper creates `.venv-zero2-tests`, installs the test
dependencies there, and uses a unique project-local pytest temporary
directory. The local temporary directory avoids `WinError 5` when a Windows
profile temp directory is locked by another process.

Run all Python tests:

```powershell
.\zero2_extended_test_pack\run_extended_tests.ps1
```

## Manual execution

If you prefer to run pytest directly, create the virtual environment and
provide a project-local `--basetemp`:

```powershell
$venv = ".\.venv-zero2-tests\Scripts\python.exe"
if (-not (Test-Path $venv)) { py -3 -m venv .\.venv-zero2-tests }
& $venv -m pip install -r .\zero2_extended_test_pack\requirements-test.txt
$temp = Join-Path (Get-Location) ("pytest-temp-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $temp | Out-Null
& $venv -m pytest .\zero2_extended_test_pack\tests `
  --base-url http://localhost:3000 `
  --basetemp $temp `
  -q
```

## Run selected test groups

API contract only:

```powershell
py -m pytest .\zero2_extended_test_pack\tests\api -q --base-url http://localhost:3000
```

Security/invalid input only:

```powershell
py -m pytest .\zero2_extended_test_pack\tests\security -q --base-url http://localhost:3000
```

Import behaviour only:

```powershell
py -m pytest .\zero2_extended_test_pack\tests\import_tests -q --base-url http://localhost:3000
```

Reliability/concurrency only:

For normal complete verification, use the isolated runner:

```powershell
.\zero2_extended_test_pack\run_isolated_tests.ps1
```

Direct pytest commands are only for an already isolated, disposable API and
database.

## Run k6 performance test

Install k6 first if needed, then:

```powershell
k6 run .\zero2_extended_test_pack\tests\performance\k6_zero2_api_load.js
```

Or use:

```powershell
.\zero2_extended_test_pack\run_k6_load_test.ps1
```

Optional environment variables:

```powershell
$env:ZERO2_BASE_URL="http://localhost:3000"
$env:ZERO2_EMAIL="admin@zero2.local"
$env:ZERO2_PASSWORD="Password123!"
$env:ZERO2_RATE="30"
$env:ZERO2_DURATION="2m"
```

## Notes

- These tests create test subjects with prefixes such as `PYTEST-`, `ASYNC-`, `DQ-`, and `CONC-`, plus non-clinical configuration profiles prefixed `pytest-`.
- The supported runner creates a disposable Compose project and removes its
  database and upload volumes after the suite. Each mutable fixture still
  receives a test-specific subject number so concurrent assertions remain
  independent.
- The 100-mutation concurrency case is intentionally collected last. It runs
  against the real authenticated-write limiter and may receive valid `429`
  responses, but cannot consume the shared admin quota before functional test
  fixtures have created their subjects.
- The import tests use the retained CSV upload endpoint as a test/backup/EDC-export import path.
- The Python tests focus on correctness and regression protection.
- The k6 test focuses on performance thresholds and request latency/error rate.
- The NestJS unit-test examples are templates for future internal Jest tests and are not run by the Python test command.
