# Guarded local TEST subject-data reset

Use this operation only against the loopback-bound ZERO2 Docker development
stack configured for the Clinical One `test` mode. It is intended for checking
the empty-state UI and then repeating an import or Full Sync from a known
baseline.

## Preserved data

The operation preserves:

- users and roles;
- sites and monitoring-field definitions;
- configuration profiles and versions;
- all default filter definitions and personal saved views;
- import batches, raw imported events, and stored upload files;
- completed job and Clinical One synchronization history;
- Prisma migration history.

It removes Subject rows and their dependent monitoring values, local NSC
values, field overrides, projections, Stage 1 statuses and report instances. It
also removes Clinical One TEST snapshots, observations, cursors and
subject-linked audit rows. Any active local background work is cancelled, the
automatic schedule is disabled, and the base fail-closed API/worker runtime is
restored afterward.

## Safety sequence

The script:

1. validates `.env`, Docker, Compose, loopback binding, database name and TEST
   mode;
2. refuses to run when non-TEST Clinical One state is present;
3. prints a preview and changes nothing unless `-Execute` is supplied;
4. requires an exact interactive acknowledgement;
5. creates a sensitive backup outside the repository before stopping writers;
6. performs the reset inside one PostgreSQL transaction;
7. restores and verifies the fail-closed stack;
8. proves the subject tables are empty and preserved configuration counts are
   unchanged.

## Commands

Preview:

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\clear-local-test-subject-data.ps1
```

Execute after reviewing the preview:

```powershell
.\scripts\clear-local-test-subject-data.ps1 `
    -Execute `
    -BackupRoot "..\zero2-backups"
```

When prompted, type exactly:

```text
CLEAR_ZERO2_LOCAL_TEST_SUBJECT_DATA
```

After success, open `http://127.0.0.1:8080`, press `Ctrl+F5`, and verify the
Subjects page reports zero subjects while the default filters and user accounts
remain available.

The retained backup contains clinical data and must remain outside Git and only
in an approved local or organisational storage location. The supported restore
command verifies a backup in an isolated temporary database; it deliberately
does not overwrite the active database.

## Incremental-test evidence boundary

Clearing or editing the local database cannot generate an Oracle Clinical One
`DataElement_Change`, `Visit_Complete`, or new-subject event. When source edits
are unavailable, the real incremental-discovery claim must remain limited to:

- the official Clinical One event API contract and supplied integration
  documentation;
- automated client, event-window, overlap, deduplication, cursor, retry and
  persistence tests;
- successful real empty-window manual/scheduled incremental runs;
- successful real Full and approved-subject Reprocess runs.

Those items support the implementation but are not equivalent to a real
changed-field incremental end-to-end observation.
