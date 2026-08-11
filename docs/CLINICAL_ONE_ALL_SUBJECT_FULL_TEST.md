# Clinical One all-subject FULL TEST verification

This workflow verifies the backend only. It does not use or validate the web
UI.

`FULL` means every current subject returned to the configured API user by
Oracle's documented V6 subject-list endpoint, followed by all item and
association reads required by the published ZERO2 v6 mapping. It does not mean
every field that exists anywhere in Clinical One but is outside the ZERO2
mapping contract.

`INCREMENTAL` remains study-wide: it deduplicates all subject IDs returned by
the bounded `New`/`Screened`/`Enrolled`, `DataElement_Change`, and
`Visit_Complete` event queries. The one-subject demonstration scope is disabled
in the all-subject test Compose profile.

## Destructive test boundary

The PowerShell runner deliberately performs the following operations against
the local Docker PostgreSQL database:

1. prepare the current schema and then stop API/worker writers;
2. delete all `Subject` rows, Clinical One snapshots/cursor, and active Clinical
   One jobs while preserving every configuration profile and saved view;
3. run one real TEST-mode all-subject FULL sync with automatic scheduling off;
4. require successful counters and matching Subject/snapshot row counts;
5. stop API/worker writers again and repeat the deletion in `finally`;
6. verify subject/snapshot cleanup is zero, verify the active
   `subject-dashboard` profile still contains all nine default filters, update a
   sanitized report, and restore the fail-closed API/worker.

Completed sync-run counters and the sanitized report are retained as evidence.
No subject identifiers or field values are written to the report.

Run from PowerShell in the repository root:

```powershell
.\scripts\run-clinical-one-all-subject-full-test.ps1 `
    -CredentialPath "..\clinical_one.json" `
    -AcceptanceId "YOUR_V6_ACCEPTANCE_ID"
```

When prompted, type exactly:

```text
RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST_AND_DELETE_DATA
```

The default timeout is four hours. Override it only when necessary with
`-TimeoutSeconds`; the accepted range is 300–28800 seconds.

This workflow never deletes the default filter contract, custom configuration
profiles, or personal saved views. The all-subject Full Sync itself does not
create any filter profile, so there is no test-created filter profile to remove.
