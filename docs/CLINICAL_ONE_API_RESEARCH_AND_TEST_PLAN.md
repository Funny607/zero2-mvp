# Clinical One API research and read-only test plan

Status: planned and implemented for local, read-only contract probing. This is
not approval to enable the durable API source, scheduler, or production use.

## Evidence reviewed

The plan was checked against the ZERO2 API-access email and the current Oracle
Clinical One REST documentation:

- [Get started as an API developer](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/quick-start_api.html)
- [Get a token for authentication](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/get-token-auth.html)
- [Get a list of events by type, V1.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v1.0-studies-studyid-mode-subjects-events-get.html)
- [Get subject details, V7.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v7.0-studies-studyid-mode-subjects-subjectid-get.html)
- [Search subjects, V8.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v8.0-studies-studyid-mode-subjects-sitestudyversion-get.html)
- [Get selected subject items, V2.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v2.0-studies-studyid-mode-dataelements-subjects-subjectid-items-get.html)
- [Get data elements and form associations, V3.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v3.0-studies-studyid-mode-subject-subjectid-event-eventid-dataelements-formassociations-get.html)

## Confirmed call sequence

1. `POST` the client-credentials grant to the tenant-specific token URL. The
   client ID and secret are HTTP Basic credentials. The form body contains
   `grant_type=client_credentials` and a space-delimited scope. Oracle documents
   a ten-minute token lifetime.
2. Send the token as `Authorization: Bearer ...` to the API host.
3. Discover changed subject references through Events V1.0. Each event filter
   is sent as a separate, repeated `events` parameter. Date/time values are UTC
   and use an Oracle-supported `dd-MMM-yyyy` format with an optional time.
4. For one explicitly approved test subject only, retrieve the V7 subject
   record, then reduce it to the ZERO2 identity allowlist.
5. Retrieve current observations for allowlisted Designer item IDs through V2.
   The response is an array and can include study, subject, visit, form, repeat,
   value, numeric/date, operation, and transaction metadata.
6. Retrieve V3 visit data and form associations for allowlisted visit IDs. The
   response is an object containing `dataElements` and `formsAssociations`.
   This is the documented source for verification and repeat-association fields.

No endpoint in this sequence writes to Clinical One.

## Items that the test tenant must resolve

1. The ZERO2 email uses `Enrolled` to find new subjects. Oracle's current
   request enum lists `New` and `Screened` but not `Enrolled`, although
   `Enrolled` appears in response/state documentation. The probe tests these
   filters independently and does not silently substitute one for another.
2. The V8 search example in the ZERO2 email uses only `exactSearchKeyword`.
   Oracle's generated operation page marks several filters and pagination
   values as required. V8 is therefore excluded from the first live probe. It
   will be added as a separate, exact-number-only diagnostic after Events access
   is established, without using a broad subject listing.
3. The form-wide V2 URL in the email lacks a subject ID. It is excluded from
   routine probing because its tenant scope is ambiguous. The selected-item V2
   endpoint is subject-scoped and is used instead.
4. Oracle does not publish a maximum V2 `itemIds` count on the operation page.
   ZERO2 starts with chunks of 50 and records only counts, response shape, and
   timing.

## Credential-file design

The test CLI supports an external credential file at `../clinical_one.json`,
resolved from the repository root. The exact schema is:

```json
{
  "clientId": "replace-locally",
  "clientSecret": "replace-locally"
}
```

Rules enforced before any network call:

- the default or configured file must resolve outside the repository;
- symbolic links, directories, invalid JSON, extra keys, blank values,
  surrounding whitespace, and files larger than 16 KiB are rejected;
- errors contain only stable reason codes and never credential values;
- the file is for the local probe only and is not read by normal API, worker,
  Docker, or scheduler startup;
- an explicit environment credential pair remains supported, but the CLI
  rejects partial or ambiguous credential sources;
- `clinical_one.json` is ignored and rejected by repository hygiene checks if
  it is ever forced into the source tree.

The local JSON file is a convenience for the test workstation. A shared or
production deployment must use its approved secret store instead.

## Safe live-test stages

### Stage A: authentication and Events only

- Use `mode=test`, the allowlisted ZERO2 hosts, and a positive UTC window no
  longer than 60 minutes. Use a completed past window rather than a window that
  extends into the future.
- Do not provide `C1_PROBE_SUBJECT_ID`.
- Test `Enrolled`, `New`, `Screened`, `DataElement_Change`, and
  `Visit_Complete` independently.
- Retain only status, safe Oracle code, duration, response shape, event names,
  and counts. Discovered subject IDs are discarded.

Expected successful overall result: `EVENTS_ONLY`. `PARTIAL` is an acceptable
diagnostic result when at least one filter is supported.

The first live Stage A call on 8 August 2026 established OAuth and endpoint
access. It also showed that this tenant wraps the documented Events DTO inside
`{ status, result, errorData }`; the client now normalizes both forms. That run
used a mostly-future window and therefore did not establish event-bearing
response contents or final filter semantics. Stage A must be rerun with a
completed window before moving to Stage B.

The second call used a completed ten-minute window and again returned the
successful wrapper with an empty Events array. It exposed an additional strict
comparison mismatch in safe wrapper/context values. Status, study ID, and mode
now use bounded case-insensitive comparison; remaining contract failures emit a
stable diagnostic code without emitting the underlying value.

### Stage B: one approved subject

- Supply one approved 32-character test subject ID explicitly, or supply one
  approved test Subject Number for an exact V8 lookup performed only in memory.
- Run V7, allowlisted V2 item chunks, and allowlisted V3 visit associations.
- Retain only field presence, counts, safe enums, study versions, and value
  agreement counters. Do not retain identifiers, subject numbers, sites,
  answers, comments, dates of birth, raw bodies, or URLs.

Expected successful overall result: `PASS`. A `PARTIAL` report is reviewed
before any mapping change.

The V8 generated page marks `containsSearchKeyword`, pagination, ordering,
review status, sign/verify status, site ID, subject state, and
`exactSearchKeyword` as required simultaneously, while the ZERO2 API email
provides a working example with only `exactSearchKeyword`. The first lookup
probe therefore uses only the project-provided exact parameter. It accepts the
documented single DTO or an array, requires exactly one exact Subject Number,
and stops with sanitized diagnostics rather than inventing broad filters.

### Stage C: mapping revision and sandbox sync

Only after the sanitized Stage A/B report is reviewed:

1. create a new immutable mapping revision;
2. resolve the four probe blockers using observed contract evidence;
3. obtain mapping and business-rule approval;
4. publish the reviewed mapping;
5. enable the API source only in Sandbox for controlled full, incremental,
   reprocess, retry, deduplication, and scheduled-run acceptance;
6. disable the gate again until deployment approval exists.

## Stop conditions

Stop without further calls after an authentication failure, wrong study/mode,
host validation failure, redirect, invalid response contract, unapproved
subject identifier, or unexpected exposure in the sanitized report. `429` and
server errors use only bounded retry. Other client errors are not retried.
