# Persistent all-subject Clinical One TEST Full Sync

This operator workflow loads every current subject accessible to the configured
Clinical One TEST API account and retains the resulting local Subject rows,
snapshots, Stage 1 projections, and default filter profile for UI inspection.

It is intentionally separate from
`run-clinical-one-all-subject-full-test.ps1`, whose final cleanup deletes all
test-created subject and filter data.

Run from the project root in PowerShell:

```powershell
.\scripts\run-clinical-one-all-subject-full-persistent.ps1 `
  -CredentialPath "..\clinical_one.json" `
  -AcceptanceId "YOUR_V6_ACCEPTANCE_ID"
```

At the prompt, type exactly:

```text
RUN_ZERO2_PERSISTENT_ALL_SUBJECT_FULL_SYNC
```

Success requires all discovered subjects to be processed with zero failures,
the API subject count to match the Full Sync count, a snapshot for every
subject, and at least one active configuration profile/version/filter
definition. The all-subject TEST API runtime remains active after success so
manual Full and Incremental Sync remain available. Automatic scheduling and
production sync remain disabled.

The sanitized report is written beneath:

```text
reports\clinical-one-all-subject-persistent\
```

The report contains counters and safe error codes only. Clinical One
credentials remain outside the repository and source values are not printed by
the runner.
