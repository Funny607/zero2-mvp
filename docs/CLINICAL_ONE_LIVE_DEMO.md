# Clinical One live TEST demonstration

Status: customer-authorised final demonstration workflow
Project directory: `C:\Users\Lu\Downloads\zero2-mvp`
Clinical One direction: read-only inbound
Mapping: `zero2-test-stage1-1.0.0.37-v6`

This workflow uses the real Clinical One TEST API. It does not use fixture data
or silently fall back to CSV during activation. Activation succeeds only after
a real FULL run processes at least one subject and the administrator sensitive
field endpoint is verified against a v6 API snapshot.

## 1. Prepare the external credential file

Keep the credential outside the repository at the default path
`C:\Users\Lu\Downloads\clinical_one.json`.

The file must contain exactly these two keys with the real local values:

```json
{
  "clientId": "<set locally>",
  "clientSecret": "<set locally>"
}
```

Do not paste the values into chat, `.env`, Git, screenshots, or terminal output.

## 2. Prepare and verify the local stack

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
npm ci
npm --prefix web ci
npm run dev:setup
npm run verify:all
```

Use `npm ci` exactly as shown. Do not replace either command with `npm install`:
on Windows, `npm install` can rewrite the cross-platform optional dependency
graph in `web/package-lock.json`, which makes the Linux Web image fail its
deterministic `npm ci` step. Neither command is needed again when only restarting
an already prepared Docker stack.

Use the same `DEMO_USER_PASSWORD` configured in `.env`. The activation helper
logs in locally as `admin@zero2.local`; it never prints the password or JWT.

## 3. Produce genuine v6 evidence

Use one of the following paths. The approved-subject path is deterministic and
does not require a new event during the meeting window.

### Approved-subject path

```powershell
.\scripts\run-clinical-one-approved-subject-uat.ps1 `
  -CredentialPath "..\clinical_one.json" `
  -ApprovedSubjectNumber "<customer-approved TEST subject number>"
```

The command runs exactly that subject through the real API and v6 mapping,
persists and projects it locally, verifies the dashboard chain, preserves the
normal incremental cursor, removes the temporary secret runtime, and writes a
sanitized report under `reports\clinical-one-approved-subject-uat`.

### Normal incremental path

If a subject event is known to exist in the selected window:

```powershell
.\scripts\run-clinical-one-stage1-uat.ps1 `
  -CredentialPath "..\clinical_one.json" `
  -WindowMinutes 10
```

If it returns `INCOMPLETE_NO_SUBJECTS`, use the approved-subject path. Do not
convert an empty or failed report into an acceptance.

## 4. Create the immutable acceptance

Select the PASS report produced above and choose a lowercase unique ID:

```powershell
$report = (Get-ChildItem `
  ".\reports\clinical-one-approved-subject-uat\*.json" |
  Sort-Object LastWriteTimeUtc -Descending |
  Select-Object -First 1).FullName

.\scripts\accept-clinical-one-stage1-uat.ps1 `
  -ReportPath $report `
  -AcceptanceId "zero2-live-demo-20260810" `
  -AcceptedBy "ZERO2_PROJECT_TEAM"
```

At the prompt, type
`ACCEPT_ZERO2_CUSTOMER_AUTHORISED_LIVE_SYNC`. The printed fingerprint is safe
operational metadata; the report and acceptance contain no subject identifier,
credential, token, or field value.

## 5. Enable and verify real synchronization

```powershell
.\scripts\enable-clinical-one-live-demo.ps1 `
  -CredentialPath "..\clinical_one.json" `
  -AcceptanceId "zero2-live-demo-20260810" `
  -ApprovedSubjectNumber "TEST-SUBJECT-140"
```

At the prompt, type `ENABLE_ZERO2_LIVE_DEMO_SYNC`. The command:

1. validates the acceptance and its canonical SHA-256 fingerprint;
2. mounts the external credential as a read-only Docker secret;
3. selects published v6 and confirms API readiness;
4. transparently limits FULL, INCREMENTAL, REPROCESS and scheduled discovery to
   the exact TEST subject that already passed the approved-subject UAT;
5. queues a real bounded FULL sync and requires exactly one processed subject,
   zero failures and `SUCCESS`;
6. verifies at least one direct sensitive field came from a v6 API snapshot;
7. enables the persisted 60-minute automatic incremental schedule.

The command fails before enabling the schedule if any verification fails. It
prints only safe counts and states, never subject or field values.

## 6. Demonstrate the result

Open `http://localhost:8080` and sign in as the local administrator.

- Synchronisation shows source `API`, mapping v6, the approved one-subject
  real-data demonstration scope, the successful FULL run, and the enabled
  60-minute schedule.
- Subjects are the locally persisted results of the real Clinical One sync.
- Opening a subject starts on **Identity & contact** for the administrator.
- The identity, contact, MRN, hospital, and care-team values are direct and
  unmasked as requested by the customer.

General list/status fields and CSV exports remain the monitoring projection;
the direct source profile is administrator-only, read-only, no-store, excluded
from export, and each access is audited without copying values into the audit
record.

## 7. Return to fail-closed mode

```powershell
.\scripts\disable-clinical-one-live-demo.ps1
```

At the prompt, type `DISABLE_ZERO2_LIVE_DEMO_SYNC`. This first disables the
persisted schedule and then recreates API/worker from the base profile without
the credential mount. PostgreSQL data is preserved.

Never run `docker compose down -v` as part of the demonstration workflow.
