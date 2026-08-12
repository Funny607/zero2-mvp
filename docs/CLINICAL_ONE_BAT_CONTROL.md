# Clinical One BAT control

Status: delivered in `2.8.0-rc.1`
Effective date: 11 August 2026

Run `CLINICAL_ONE_SYNC_CONTROL.bat` from the ZERO2 project root on Windows.

## Enable

Choose option `1`, then type:

```text
ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC
```

The script searches only these exact credential candidates (no recursive
directory scan): an explicitly configured path, the project parent, the
project directory, `config`, and the external ZERO2 runtime-secret directory.
If a valid two-key `clinical_one.json` is found inside the project, the script
copies it to `..\zero2-runtime-secrets\clinical_one.json` before mounting it.
The original in-project copy should then be removed.

The newest valid v6 TEST acceptance record is selected automatically. A valid
record must authorise manual Full, Incremental and Reprocess TEST operations
and must keep production sync blocked.

Enabling starts the API and worker with the all-subject TEST boundary. It does
not queue a run and does not enable the automatic schedule. Use the
Synchronisation page to start a manual Full or Incremental run. Automatic sync
must be enabled separately and deliberately from the authorised UI control.
Before activation, API and worker are paused and the durable database schedule
is verified disabled. Activation is refused while another Clinical One run is
active.

For an explicit credential or acceptance selection, run PowerShell directly:

```powershell
.\scripts\enable-clinical-one-all-subject-test-sync.ps1 `
  -CredentialPath "..\clinical_one.json" `
  -AcceptanceId "YOUR_V6_ACCEPTANCE_ID"
```

## Disable

Choose option `2`, then type:

```text
DISABLE_ZERO2_CLINICAL_ONE_SYNC
```

The API gate and worker gate are forced off using
`docker-compose.c1-sync-disabled.yml`. The durable database schedule is also
set to disabled and verified through the local API. Existing Subjects,
snapshots, monitoring projections, filter profiles, audit records and
credential files are retained.

The committed `.env.example` remains fail-closed. The BAT file cannot enable
production sync and does not contain a client ID, client secret, acceptance ID
or Subject identifier.

Historical `enable-clinical-one-manual-test-sync.ps1` and
`enable-clinical-one-live-demo.ps1` commands are retained only as compatibility
wrappers. They now delegate to this same all-subject, no-run, schedule-disabled
activation. See [script migration](CLINICAL_ONE_SCRIPT_MIGRATION.md).
