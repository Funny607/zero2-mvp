# Full-stack package validation — 7 August 2026

The package was assembled from the Phase 6 backend release candidate and the
latest approved ZERO2 frontend. The frontend replaces the previous runtime UI
inside the existing `web` service; it is not included as a second standalone
application.

## Completed checks

- Backend TypeScript production build: passed.
- Backend ESLint check: passed.
- Backend foundation/contract tests: 29 passed.
- Backend Jest regression suite: 65 suites and 326 tests passed.
- Frontend TypeScript and Vite production build: passed.
- Frontend login and API integration tests: 3 passed.
- Stage 2 `src/reports` source restored from the matching `2.8.0-rc.1` main
  branch and included in the archive.
- Browser API base defaults to `/api/v1`, matching the Nginx proxy and Docker
  service graph.
- Docker verification accepts the approved `ZERO2 Clinical Monitoring
  Dashboard` document title while retaining compatibility with the earlier
  title.
- Login-only unauthenticated entry, no interactive demo controls, no personal
  Saved Filters sidebar, and the ZERO2 favicon are covered by source checks and
  a rendered component test.

## Archive exclusions

The downloadable archive excludes local `.env` files, dependency directories,
compiled `dist` directories, test coverage, caches, logs, and Git metadata.
