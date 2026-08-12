# Administrator runtime management

Status: delivered in `2.8.0-rc.1`
Effective date: 11 August 2026

This document describes the implemented administrator features for audit details, structured
job logs, filter-profile deletion, and Clinical One runtime credentials.

## Audit and background-job logs

Audit rows are buttons in the web application. Opening one row loads the
redacted event detail and its corresponding structured log. A separate
`Reveal protected snapshots` action is shown only when snapshots exist; that
action writes another audit event.

Background-job rows open the existing job detail dialog. `Open log folder`
shows a read-only virtual folder such as:

```text
zero2://logs/background-jobs/<job-id>
```

The browser cannot safely launch Windows Explorer on the server. The virtual
folder therefore provides the supported cross-platform equivalent: list the
available log files, open a log in the application, or download the file.
Logs are generated from durable PostgreSQL records and remain available across
API restarts. They exclude credentials, protected audit snapshots, bearer
tokens, and Clinical One subject error references.

## Deleting filter profiles

An administrator can delete a profile only when it was created through the UI
or API. The `Delete profile` button is deliberately absent for seeded system
profiles. Deletion is transactional and includes the profile's versions,
filter definitions, and saved views. It does not delete subjects or Clinical
One data.

## Enabling administrator credential entry

The feature is configuration-gated and disabled in checked-in defaults. In
`.env`, set:

```dotenv
C1_ADMIN_CREDENTIALS_ENABLED=true
```

For a non-Docker process, also set an absolute store path outside the project:

```dotenv
C1_ADMIN_CREDENTIAL_STORE=C:\Users\Lu\Downloads\zero2-runtime-secrets\clinical_one.json
```

Docker Compose uses a private named volume and defaults the in-container path
to `/run/zero2-secrets/clinical_one.json`. Recreate API and worker after a
configuration change:

```powershell
docker compose up -d --build --force-recreate api worker web
npm run dev:verify
```

Sign in as `ADMIN`, open **Configuration**, and use one of these actions:

- enter the client ID and secret, then select **Save runtime credentials**;
- select **Remove** to delete the administrator-managed credential file.

Bounded file discovery remains available through the administrator-only API for
engineering recovery, but it is intentionally absent from the normal customer
UI. Customer administrators add or rotate credentials directly in the form.

The secret field uses a password input. The API response, audit record, and
application log never contain the secret.

## Bounded automatic discovery

Discovery never recursively scans a drive. It checks these exact candidates:

1. each path in `C1_CREDENTIAL_DISCOVERY_PATHS`, separated with `|`;
2. `./clinical_one.json`;
3. `./config/clinical_one.json`;
4. `../clinical_one.json`;
5. an explicitly configured `C1_CREDENTIAL_FILE`.

The source file must contain exactly:

```json
{
  "clientId": "...",
  "clientSecret": "..."
}
```

For a normal Windows process, project and parent candidates correspond to the
project folder and its parent. In Docker, only container-visible files can be
discovered; an outside host file must be exposed at a read-only mounted path
and that container path added to `C1_CREDENTIAL_DISCOVERY_PATHS`. Manual UI
entry does not require such a mount.

The selected source is copied into the protected runtime store. A credential
file inside the Git repository is never used directly by the normal sync
runtime.

## Fail-closed guarantees

Credential management and data synchronisation are independent. Saving valid
credentials changes none of these values:

```dotenv
C1_API_SYNC_ENABLED=false
C1_SYNC_SCHEDULE_ENABLED=false
C1_UAT_ACTIVE=false
C1_APPROVED_SUBJECT_UAT_ACTIVE=false
C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE=false
```

The checked-in `.env.example` keeps all of them false. Temporary UAT and
subject-limited modes are enabled only by their explicit scripts or process
configuration and restore the base disabled runtime afterward. They cannot be
enabled from the normal UI.

To turn off administrator credential mutations again, set
`C1_ADMIN_CREDENTIALS_ENABLED=false` and recreate API and worker. Existing
credentials remain in the private runtime volume until an administrator uses
**Remove** or the volume is deliberately removed; with the feature disabled
and no explicit `C1_CREDENTIAL_FILE`, the normal runtime will not select that
file.
