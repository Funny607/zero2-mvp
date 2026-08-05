# Phase 1 — Backend Foundation

Release: `2.4.0-backend-foundation`

## Scope

This phase changes the database/bootstrap/development verification foundation
only. It does not derive requirements from the separate UI design, redesign
screens, change Stage 1 clinical rules, activate the real Clinical One source,
or define Stage 2 semantics.

## Delivered foundation

### Reproducible development environment

`scripts/dev-stack.mjs` provides a cross-platform lifecycle entry point:

```text
npm run dev:setup
npm run dev:up
npm run dev:verify
npm run dev:status
npm run dev:logs
npm run dev:down
```

`dev:up` creates `.env` only when it is absent, generates independent random
JWT and PostgreSQL development secrets, builds the Compose stack, waits for
both one-shot initializers and every long-running service, verifies the
database, and checks API/worker/web health. Existing `.env` files are validated
and never overwritten. The helper has no command that deletes named volumes.

The local API and web ports now bind to `127.0.0.1` by default. An explicitly
approved environment can change `BIND_ADDRESS`, normally when an authenticated
TLS reverse proxy supplies the network boundary.

### Exact migration and seed verification

`npm run db:verify` connects to PostgreSQL and fails when:

- a committed Prisma migration is not successfully applied;
- the database contains an applied migration absent from the checked-out source;
- an unresolved migration attempt remains;
- either required seed site is missing;
- the active subject-dashboard filter profile does not exactly match the
  checked-in default filter keys;
- the core NSC or Central Review Due Date catalogue field is missing; or
- development demo users are expected but absent.

The Docker image includes this verifier, and both Docker acceptance scripts run
it after migration. `npm run db:bootstrap` is also available for a developer
using a separately managed PostgreSQL service; seed and verification commands
load a project-root `.env` when present. The old `db:push` package script is
intentionally absent so deployment cannot bypass committed migrations.

### Continuous integration

`.github/workflows/ci.yml` supplies two required verification paths:

1. source lint, backend tests, foundation-script tests, backend/web production
   builds, Prisma validation, and complete npm audits;
2. clean-volume PostgreSQL migration and seed, API/worker/web container health,
   a repeated migration/seed execution, service restart, and database/health
   re-verification.

The Docker job uses a freshly generated local environment and removes only its
ephemeral CI containers and volumes in an `always()` cleanup step.

## Clean-machine acceptance

On a Docker-capable development machine:

```powershell
npm run dev:up
npm run dev:verify
```

For the existing wider API/import acceptance path:

```powershell
pwsh -NoProfile -File scripts/verify_docker_stack.ps1
```

For the isolated fixture Clinical One pipeline:

```powershell
pwsh -NoProfile -File scripts/verify_clinical_one_docker.ps1
```

Expected database evidence includes every migration directory in
`prisma/migrations`, the active checked-in default filter profile, and a healthy
database/API/worker/web service graph.

## Data safety

- Normal lifecycle commands preserve `zero2_pgdata` and `zero2_uploads`.
- No reset, drop, or volume-deletion command is exposed by the development helper.
- CI volume deletion is confined to the isolated GitHub runner.
- PostgreSQL remains unpublished to the host.
- Generated `.env` files are git-ignored and created with mode `0600` on POSIX.
- The development demo password is rejected with production mode or a
  non-loopback bind address and is not suitable for any shared environment.

## Verification boundary

The authoring host for this phase does not provide the Docker CLI or a local
PostgreSQL server. Node-based environment generation/validation tests, source
tests, builds, lint, Prisma schema validation, dependency audits, workflow YAML
parsing, and package-lock checks can be executed here. The clean-volume
container job must run on GitHub Actions or another Docker-capable host before
host-level acceptance is recorded.

Authoring-host results for this release:

- backend Jest: 61 suites and 281 tests passed;
- foundation Node tests: 9 passed;
- web Vitest: 5 files and 11 tests passed;
- backend and web production builds: passed;
- ESLint and Prisma schema validation: passed;
- backend and web complete npm audits: zero known vulnerabilities;
- backend/web `npm ci --dry-run`, Compose/workflow YAML parsing, JavaScript
  syntax checks, and `git diff --check`: passed;
- Docker/PostgreSQL runtime execution: not run on this host because no Docker,
  Podman, PostgreSQL server, or PowerShell runtime is installed.

## Next phase

Phase 2 audits and completes the Stage 1 backend contract and real database/API
behaviour. It must continue to use the current approved rules until a later
customer decision explicitly changes them.
