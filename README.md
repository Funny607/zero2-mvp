# ZERO2 Monitoring Dashboard Backend - Full Fixed Package

This is the complete backend package for the ZERO2 Dashboard MVP.

It includes:

- NestJS API
- Prisma schema
- PostgreSQL Docker setup
- JWT login and role-based authorization
- Subject dashboard APIs
- CSV/Excel backup import retained for testing and C1/EDC fallback use
- Default async import for large files
- Sync mock endpoint
- Manual `NSC Assignment` only
- C1/EDC comments treated as read-only C1 data
- Derived field override limited to `central_review_due_date`
- Audit logs
- Analytics and CSV export
- Extended pytest/k6 test pack

## Default accounts

| Role | Email | Password |
|---|---|---|
| ADMIN | `admin@zero2.local` | `Password123!` |
| NCC_MONITOR | `monitor@zero2.local` | `Password123!` |
| READ_ONLY | `viewer@zero2.local` | `Password123!` |

## Start with Docker

```powershell
cd C:\Users\Lu\Downloads\zero2-mvp-backend-full-fixed

docker compose up --build
```

The API is available at:

```text
http://localhost:3000/api
```

PostgreSQL is not exposed to a Windows host port by default. This avoids the `5432` / `5433` port permission issue on Windows. The API container uses Docker internal networking:

```env
DATABASE_URL=postgresql://zero2:zero2_password@db:5432/zero2_dashboard?schema=public
```

## Login smoke test

```powershell
$response = curl -UseBasicParsing -Method POST http://localhost:3000/api/auth/login `
  -ContentType "application/json" `
  -Body '{"email":"admin@zero2.local","password":"Password123!"}'

$token = ($response.Content | ConvertFrom-Json).accessToken

curl -UseBasicParsing http://localhost:3000/api/auth/me `
  -Headers @{ Authorization = "Bearer $token" }
```

## Run tests

```powershell
py -m pip install -r .\zero2_extended_test_pack\requirements-test.txt

py -m pytest .\zero2_extended_test_pack\tests `
  --base-url http://localhost:3000 `
  -q
```

## CSV import modes

Default async mode:

```http
POST /api/import/baseline
```

Synchronous mode for local automated tests:

```http
POST /api/import/baseline?mode=sync
```

CSV/Excel upload is retained as a test and backup pathway. In production, C1/EDC remains the source of truth for clinical data. Dashboard manual edits are limited to NSC assignment and local derived-field overrides.

## Build note

This package pins Prisma to 5.22.0 and uses `npm ci` in Docker. Avoid changing the Dockerfile back to plain `npx prisma generate`, because `npx` can download a newer Prisma CLI if local dependency installation fails.

## Docker build note for v3

This package intentionally does not include `package-lock.json`. The Dockerfile installs dependencies from `package.json` using npm 10.9.2 and verifies that local Prisma 5.22.0 exists before running `prisma generate`. This prevents `npx` from downloading Prisma 7.x during Docker build.


## Full test quick run

Start the backend:

```powershell
docker compose up --build
```

In another PowerShell window, run the full Python regression suite:

```powershell
py -m pip install -r .\zero2_extended_test_pack\requirements-test.txt
py -m pytest .\zero2_extended_test_pack\tests --base-url http://localhost:3000 -q
```

Optional high-load script:

```powershell
py .\scripts\zero2_abuse_stress_test_v3.py --base-url http://localhost:3000 --concurrency 100 --burst-requests 1000 --import-rows 10000 --sync-workers 10 --timeout 600
```


## v5 notes

- Fixes pytest import path for full-test collection.
- Adds `scripts/zero2_abuse_stress_test_v3.py` for stress/edge/invalid-call testing.
