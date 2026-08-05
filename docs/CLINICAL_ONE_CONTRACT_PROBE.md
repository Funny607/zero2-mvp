# Clinical One read-only test-tenant contract probe

Status: implemented and ready to run when the securely shared OAuth Client ID
and Secret are available locally. The development environment used to add this
probe had no Clinical One credentials, so no tenant request was made here.

## Purpose and boundary

The probe resolves technical API questions through the ZERO2 `test` tenant
instead of asking the business customer to describe Oracle behaviour. It:

- accepts a `DRAFT` mapping only as a request allowlist;
- requires an explicit acknowledgement and a UTC window of at most 60 minutes;
- tests each event filter independently;
- never chooses a discovered subject automatically;
- calls V7/V2/V3 only when `C1_PROBE_SUBJECT_ID` is explicitly supplied;
- does not connect to PostgreSQL, create a sync job, advance a cursor, project
  fields, or enable the scheduler;
- prints only schema shapes, counts, safe enums, field-presence counts, value
  agreement counts, status codes, and timing;
- never prints tokens, credentials, subject identifiers/numbers, sites, states,
  or answer values.

The full API sync source remains protected by `C1_API_SYNC_ENABLED=false` and
the separate `PUBLISHED` mapping requirement.

## Windows/PowerShell run

Prepare a local ignored environment file:

```powershell
Copy-Item .env.example .env
```

The non-secret ZERO2 test domain, study ID, mode, token URL, scopes, and host
allowlists are already populated from the API-access email. Add the Client ID
and Secret from the existing secure share directly to `.env`; never paste them
into chat, email, Jira, logs, screenshots, or Git.

Select a narrow window and, optionally, one approved test subject in the local
PowerShell process:

```powershell
$env:C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST = "YES"
$env:C1_PROBE_START_UTC = "2026-08-04T00:00:00Z"
$env:C1_PROBE_END_UTC = "2026-08-04T00:10:00Z"

# Optional: without this, the probe tests Events only.
$env:C1_PROBE_SUBJECT_ID = "<approved-32-character-test-subject-id>"

npm run c1:probe
```

Use a time window appropriate to the approved test data; the dates above are
format examples, not a recommended live window. The script exits before
network access when required variables are absent, the mode is not `test`, the
window is invalid/broader than 60 minutes, the acknowledgement is missing, or
the mapping does not match the configured study/mode.

## Interpreting the report

- `SUPPORTED`: the token and endpoint contract were accepted and parsed.
- `REJECTED`: the report contains only endpoint, HTTP status, safe Oracle code,
  and retryability; it never includes the response message/body.
- `EVENTS_ONLY`: Events were tested but no approved subject ID was supplied.
- `PARTIAL`: at least one call worked and another filter/endpoint failed.
- `FAILED`: no event query succeeded.

`responseSchemas` contains only bounded JSON kinds and field names; primitive
values are never copied. Subject IDs returned by Events are counted in memory
and discarded. V2/V3 answer values may be compared transiently to report which
representation agrees, but the values themselves are never returned or saved.

## After a successful probe

Review the sanitized report and create a new mapping revision that replaces the
four `*_PROBE_REQUIRED` blockers with the observed contract. Do not edit the
existing mapping into `PUBLISHED` without review. Business approval is still
required for Stage 1 repeat-selection/calculation and retention rules before
the full sync source is activated.
