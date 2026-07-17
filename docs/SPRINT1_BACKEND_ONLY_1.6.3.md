# Sprint 1 Backend-Only 1.6.3

Version 1.6.3 incorporates the fixes found during the full clean-machine
Windows and Docker Desktop acceptance run.

It retains the 1.6.2 single-file multipart fix and additionally:

- updates the CSV export contract test to validate the current Tracker-facing
  headers (`zeroId`, `nscAssignment`, and `overallStatus`) rather than an
  obsolete generic `subject` label;
- makes the extended PowerShell test runner create a project-local virtual
  environment and unique pytest `--basetemp`, avoiding locked Windows profile
  temporary directories;
- updates the documented API paths to match the implemented controllers;
- ignores local virtual environments, pytest temporary directories, and the
  manual UAT export file.

Clean-machine acceptance evidence:

- Docker API and PostgreSQL services healthy;
- three Prisma migrations current;
- liveness and readiness HTTP 200;
- authentication and ADMIN/NCC_MONITOR/READ_ONLY authorization passed;
- CSV import, repeat-import subject and raw-event idempotency passed;
- search, filters, pagination, detail, NSC edits, due-date override, status
  recalculation, hide/restore, audit, export, dashboard, and analytics passed;
- extended Python suite: 25 tests passed, including asynchronous import, 100
  concurrent NSC updates, and 300 concurrent reads.
