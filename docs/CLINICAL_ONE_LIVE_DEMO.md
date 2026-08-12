# Clinical One legacy live-demo command compatibility

Status: legacy command names retained; the old automatic demonstration flow is
retired.

The current product no longer uses a one-subject "live demo" activation. The
historical PowerShell entry points remain so an older operator command fails
safe into the current workflow instead of running the obsolete FULL-sync and
automatic-schedule sequence.

## Current behaviour of the old names

`enable-clinical-one-live-demo.ps1` now delegates to
`enable-clinical-one-all-subject-test-sync.ps1`. It:

- validates a current v6 TEST acceptance record;
- resolves an exact external credential file without recursive drive scans;
- stops API and worker while it verifies that no TEST sync run is active;
- disables the durable automatic schedule;
- enables the all-subject TEST API boundary;
- does not queue FULL, INCREMENTAL, or REPROCESS;
- does not enable automatic scheduling or production sync.

The old `-ApprovedSubjectNumber` argument is accepted only for command-line
compatibility. It does not limit the current all-subject runtime.

`disable-clinical-one-live-demo.ps1` now delegates to
`disable-clinical-one-sync.ps1`. It disables the durable schedule and recreates
API and worker with the explicit fail-closed Compose override. PostgreSQL data,
credentials, audit history, filter profiles, and saved views are preserved.

## Recommended current commands

From the project root:

```powershell
.\scripts\enable-clinical-one-manual-ui-sync.ps1
```

At the prompt, type:

```text
ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC
```

This enables the Synchronisation page for deliberate manual TEST operations;
it starts no synchronization by itself.

Return to the disabled boundary with:

```powershell
.\scripts\disable-clinical-one-manual-ui-sync.ps1
```

At the prompt, type:

```text
DISABLE_ZERO2_CLINICAL_ONE_SYNC
```

Never use `docker compose down -v` for this transition. See
[Clinical One script migration](CLINICAL_ONE_SCRIPT_MIGRATION.md) and
[Windows BAT synchronization control](CLINICAL_ONE_BAT_CONTROL.md) for the
complete current procedure.
