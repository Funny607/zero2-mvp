# Clinical One read-only test-tenant contract probe

Status: Stage A and multiple Stage B runs were executed against the approved
ZERO2 test tenant on 8 August 2026. Stage A established token and Events
access. Stage B resolved locally entered approved test Subject Numbers and
completed the V7, V2, and V3 read-only sequence with `overall: PASS`. Batch 7G
adds fail-closed, privacy-safe aggregation of report-version-2 output so that
evidence can be evaluated across runs without retaining answer values or
subject identifiers.

## Purpose and boundary

The probe resolves technical API questions through the ZERO2 `test` tenant
instead of asking the business customer to describe Oracle behaviour. It:

- accepts a `DRAFT` mapping only as a request allowlist;
- requires an explicit acknowledgement and a UTC window of at most 60 minutes;
- tests each event filter independently;
- never chooses a discovered subject automatically;
- calls V7/V2/V3 only when an explicit approved subject is selected by
  `C1_PROBE_SUBJECT_ID` or `C1_PROBE_SUBJECT_NUMBER`;
- does not connect to PostgreSQL, create a sync job, advance a cursor, project
  fields, or enable the scheduler;
- prints only schema shapes, counts, safe enums, field-presence counts, value
  agreement counts, status codes, and timing;
- never prints tokens, credentials, subject identifiers/numbers, sites, states,
  or answer values.

The full API sync source remains protected by `C1_API_SYNC_ENABLED=false` and
the default runtime selection of draft mapping `v1`. Batch 7H's published `v4`
does not change either runtime setting.

## Batch 7E evidence report

Report version 2 replaces the old item-ID-only value agreement count with
mapping-aware evidence:

- `mappedSourceCoverage` reports V2 observation and representation-presence
  counts for every configured `sourceKey`, including zero-count sources;
- `mappedSourceEvidence` first restricts rows to the configured visit, form,
  and item, then correlates V2 and V3 using event instance, form section, and
  repeat sequence, matching the grouping used by the mapping engine;
- `exactValueMatchCounts` compares V2 `value`, `dateTimeValueUTC`, and numeric
  representation with V3 `value`, `itemR`, `itemF`, and `itemD` only inside an
  exact context pair;
- `repeatAssociationEvidence` counts mapped and unmapped association sources,
  sequence-field presence, and equal/different source-to-associated sequence
  pairs without emitting the sequence values; and
- identical response-schema observations are emitted once, reducing repeated
  output while preserving distinct response shapes.

All representation comparisons are exact. The probe does not trim, decode,
change case, parse dates, or otherwise invent a normalisation rule. It emits
counts only, never the compared values. A low match count therefore requests a
mapping decision; it is not automatically treated as an API failure.

## ZERO2 test-tenant response compatibility

The 8 August 2026 Stage A run established authentication and API access, and
observed that a successful Events response can be wrapped as:

```json
{
  "status": "success",
  "result": {
    "tenant": "...",
    "studyId": "...",
    "mode": "test",
    "events": []
  },
  "errorData": null
}
```

Oracle's generated Events documentation describes the `result` object itself
as the HTTP 200 response. The client deliberately accepts both that documented
direct DTO and the successful wrapper observed in the ZERO2 tenant. A wrapped
`failed` response is reported as a request failure using only a bounded Oracle
error code; an inconsistent wrapper is rejected as a contract error. The raw
response body is never printed or persisted.

The follow-up Stage A run confirmed that structural unwrapping alone was not
enough because tenant-returned safe enum/context values can differ in letter
case from the generated documentation. Envelope status, study ID, and mode are
therefore compared case-insensitively while still allowing only `success` or
`failed` envelope states. Any remaining context failure includes only a stable
safe `contractCode` such as `MODE_MISMATCH`, never the returned value.

## Windows/PowerShell run

Prepare a local ignored environment file:

```powershell
Copy-Item .env.example .env
```

The non-secret ZERO2 test domain, study ID, mode, token URL, scopes, and host
allowlists are already populated from the API-access email. Leave the two
credential values blank in `.env` and create `..\clinical_one.json` outside the
repository with exactly these two keys:

```json
{
  "clientId": "replace-locally",
  "clientSecret": "replace-locally"
}
```

The probe rejects this file if it resolves inside the repository, is a symbolic
link, contains extra keys, has blank/invalid values, or is larger than 16 KiB.
An alternative external location can be selected with `C1_CREDENTIAL_FILE`.
Never paste the file or its values into chat, email, Jira, logs, screenshots, or
Git. This local convenience file is not a production secret-management design.

Select a completed narrow window and, optionally, one approved test subject in
the local PowerShell process. This example automatically selects the ten
minutes ending one minute ago, avoiding a mostly-future window:

```powershell
$endTime = [DateTimeOffset]::UtcNow.AddMinutes(-1)
$startTime = $endTime.AddMinutes(-10)
$culture = [System.Globalization.CultureInfo]::InvariantCulture

$env:C1_PROBE_ACKNOWLEDGE_READ_ONLY_TEST = "YES"
$env:C1_PROBE_START_UTC = $startTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)
$env:C1_PROBE_END_UTC = $endTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", $culture)

# Optional: without this, the probe tests Events only.
$env:C1_PROBE_SUBJECT_ID = "<approved-32-character-test-subject-id>"

npm run c1:probe
```

Run without either subject selector first. This performs the token and
independent Events checks only. Add one explicitly approved test subject only
after the sanitized Events report establishes access.

After Stage A returns `EVENTS_ONLY`, Stage B can instead accept an approved
test Subject Number. The probe sends only the exact lookup parameter supplied
by the ZERO2 API-access email, resolves the ID in memory, requires exactly one
matching Subject Number, and never prints or persists either value. The V8
generated documentation labels several unrelated filters as required despite
the project-specific example using only `exactSearchKeyword`; the probe does
not guess site or workflow filters if the tenant rejects the minimal request.

The recommended Windows runner prompts locally and removes the selector from
the PowerShell process after the probe:

```powershell
.\scripts\run-clinical-one-stage-b.ps1
```

Alternatively, set exactly one selector manually. Never set both:

```powershell
$env:C1_PROBE_SUBJECT_NUMBER = "<approved-test-subject-number>"
# OR: $env:C1_PROBE_SUBJECT_ID = "<approved-32-character-test-subject-id>"
```

If V8 lookup fails, the report contains `phase: SUBJECT_LOOKUP`, a safe error,
and bounded response schemas only. It never contains the lookup value or URL.

Use a completed time window appropriate to the approved test data. A recent
window can legitimately contain zero events; use a known historical test-data
window when event-bearing response fields need confirmation. The script exits
before network access when required variables are absent, the mode is not
`test`, the window is invalid/broader than 60 minutes, the acknowledgement is
missing, or the mapping does not match the configured study/mode.

## Interpreting the report

- `SUPPORTED`: the token and endpoint contract were accepted and parsed.
- `REJECTED`: the report contains only endpoint, HTTP status, safe Oracle code,
  and retryability; it never includes the response message/body.
- `EVENTS_ONLY`: Events were tested but no approved subject ID was supplied.
- `SUBJECT_NUMBER_NOT_FOUND`: the exact V8 lookup returned no approved match.
- `SUBJECT_SELECTOR_AMBIGUOUS`: both ID and Subject Number were configured.
- `PARTIAL`: at least one call worked and another filter/endpoint failed.
- `FAILED`: no event query succeeded.

For report version 2:

- `observationCount: 0` means that the selected subject returned no V2 row at
  that exact configured visit/form/item location. It does not by itself prove
  that the configured ID is wrong;
- `exactContextPairCount` is the number of V2 rows that found a V3 row in the
  same mapped repeat context;
- `v2RowsWithoutExactContextPairCount` and
  `v3ContextGroupsWithoutV2Count` identify incomplete cross-endpoint coverage;
- non-zero duplicate-context counts require review before production mapping;
  and
- verification statuses demonstrate observed tenant values only. A subject
  containing only `NEVER_VERIFIED` cannot establish how a verified record
  behaves.

`responseSchemas` contains only bounded JSON kinds and field names; primitive
values are never copied. Subject IDs returned by Events are counted in memory
and discarded. V2/V3 answer values may be compared transiently to report which
representation agrees, but the values themselves are never returned or saved.

## After successful probes

Batch 7G accepts one or more locally held probe-output documents, extracts only
valid report-version-2 JSON, removes exact duplicates, and emits an allowlisted
aggregate. Raw documents stay outside the repository. Example:

```powershell
npm run c1:evidence:aggregate -- `
  --input "C:\secure\probe-one.txt" `
  --input "C:\secure\probe-two.txt" `
  --output "C:\secure\zero2-sanitized-evidence.json"
```

The checked-in aggregate covers 11 unique successful reports. It resolves the
verification-behaviour and zero-count source-coverage blockers in the separate
immutable `zero2-test-stage1-1.0.0.37-v3` mapping. This is the historical Batch
7G boundary. Batch 7H later records the source-sequence and Stage 1 business
approvals and creates immutable published `v4` without editing `v3`.

Probe and aggregation runs must still not switch the runtime mapping from `v1`
or enable either sync gate. No additional random subject probe is required for
the decisions already recorded by Batch 7H.
