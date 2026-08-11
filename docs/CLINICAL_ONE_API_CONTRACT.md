# Clinical One API contract foundation

Status: implemented against Oracle's official REST documentation and the ZERO2 API email. No ZERO2 tenant, credential, or real subject request was used during this development batch.

The durable worker layer is documented in [Clinical One durable sync foundation](./CLINICAL_ONE_DURABLE_SYNC_FOUNDATION.md). Its disabled-by-default runtime composition is documented in [Clinical One API source adapter](./CLINICAL_ONE_API_SOURCE_ADAPTER.md).

## Confirmed request contract

| Purpose | Request | How ZERO2 uses it |
| --- | --- | --- |
| OAuth token | `POST {tokenUrl}` with HTTP Basic client ID and secret; `application/x-www-form-urlencoded`; `grant_type=client_credentials`; space-delimited `scope` | Server-side only. The client caches the token, refreshes before expiry, and shares one in-flight token request. |
| Discover every current subject for FULL | `GET /ec-dc-svc/rest/v6.0/studies/{studyId}/{mode}/subjects` | The documented current-subject list is the sole FULL discovery universe. IDs are validated, normalized, and deduplicated. Historical event IDs are never treated as the current subject list. |
| Discover changed subjects | `GET /ec-dataintegration-svc/rest/v1.0/studies/{studyId}/{mode}/subjects/events` | Repeated `events` parameters plus optional UTC `startDate` and `endDate`. This response discovers subject IDs; it is not the changed data payload. |
| Read subject identity | `GET /ec-dc-svc/rest/v7.0/studies/{studyId}/{mode}/subjects/{subjectId}` | Returns only an application whitelist. DOB, gender, comments, and other unnecessary fields are discarded. |
| Read selected items | `GET /ec-dataintegration-svc/rest/v2.0/studies/{studyId}/{mode}/dataelements/subjects/{subjectId}/items?itemIds=...` | Uses Designer item IDs, deduplicates them, and sends configurable chunks. The response provides the current observations and operational metadata for those items. |
| Read verification and repeat associations | `GET /ec-dc-svc/rest/v3.0/studies/{studyId}/{mode}/subject/{subjectId}/event/{eventId}/dataelements/formassociations` | Supplies `itemR`, `itemF`, `itemD`, item-level `verifiedStatus`, repeat numbers, and form associations. Optional `eventInstanceNum` is supported. |

Official references:

- [Get a token for authentication](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/get-token-auth.html)
- [Get subject information, including the V6 all-subject request](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/GETSubjectInformation.html)
- [Get list of events by type, v1.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v1.0-studies-studyid-mode-subjects-events-get.html)
- [Get subject details, V7.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v7.0-studies-studyid-mode-subjects-subjectid-get.html)
- [Get selected subject items, v2.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dataintegration-svc-rest-v2.0-studies-studyid-mode-dataelements-subjects-subjectid-items-get.html)
- [Get visit data elements and form associations, V3.0](https://docs.oracle.com/en/industries/life-sciences/clinical-one/coapi/op-ec-dc-svc-rest-v3.0-studies-studyid-mode-subject-subjectid-event-eventid-dataelements-formassociations-get.html)

## Important contract findings

1. Oracle documents token validity as 10 minutes. The implementation uses `expires_in` when returned and refreshes early. It also accepts the spaced `expires in` and `token type` spellings shown in Oracle's example.
2. Events API dates are UTC and are emitted as `dd-MMM-yyyy HH:mm:ss.SSS`.
3. Multiple event filters are represented by repeating the `events` query parameter, not by one comma-separated value.
4. FULL uses the V6 current-subject list. INCREMENTAL and REPROCESS use the bounded Events response. Both paths then take a fresh per-subject snapshot through V7, V2, and, where required, V3.
5. The V2 item endpoint requires comma-separated Designer item IDs. Oracle does not publish a maximum number of item IDs on the operation page, so ZERO2 currently uses a conservative configurable chunk size of 50.
6. V2 provides `value` and operational metadata but does not document item-level verification. V3 is the documented source for `itemR`, `itemF`, `itemD`, `verifiedStatus`, and repeat-form associations.
7. The form-wide V2 endpoint from the project email has no subject ID in its request path. It is not used for routine per-subject synchronization until its tenant scope is proven safe.

## Oracle documentation contradiction

The ZERO2 API email uses `events=Enrolled`. Oracle's current Events request enum lists `New`, `Screened`, and other event filters but not `Enrolled`; the same Oracle page includes `Enrolled` in the response `eventId` enum.

The incremental implementation therefore:

- keeps the new-subject filter configurable as `Enrolled`, `New`, or `Screened`;
- defaults to `Enrolled` to match the ZERO2 technical contact's example;
- falls back from a tenant-rejected `Enrolled` filter only when Oracle returns the specific non-retryable `VALIDATION_ERROR`, trying documented `New` and `Screened` filters in that order;
- requires a read-only test-tenant probe before automatic synchronization is enabled.

## Implemented safeguards

- Configuration is loaded only when a Clinical One client is explicitly created. The app can run with Clinical One disabled and no credentials.
- HTTPS, study ID, mode, numeric limits, scopes, and API/token host allowlists are validated.
- Redirects are rejected so bearer tokens cannot follow a redirect to another host.
- Token and API calls have timeouts. A 401 causes one token refresh. A 429 or 5xx response uses bounded retry, `Retry-After`, exponential delay, and jitter. Other 4xx responses are not retried.
- Errors expose only endpoint name, HTTP status, and a short safe Oracle error code. Response messages, URLs with identifiers, tokens, secrets, and raw payloads are not included.
- Subject details are reduced to a strict whitelist before leaving the API adapter.
- All current tests use local `fetch` mocks. They make no network calls.
- The durable API source requires an explicit feature gate and a published,
  blocker-free mapping before it loads credentials or creates this client.

## Required read-only tenant probe

The supplied ZERO2 API-access email already identifies the test tenant and says
the credentials were shared through a secure channel. After retrieving those
credentials locally, use only a narrow UTC window and an approved test subject
to verify:

1. Token response field names and the effective 10-minute lifetime.
2. Whether `Enrolled` is accepted and how its results compare with `New` and `Screened`.
3. Results for `DataElement_Change` and `Visit_Complete`.
4. V7 identity fields for an approved synthetic/UAT subject.
5. V2 values for a small set of approved item IDs, including cleared and repeated values.
6. V3 `itemR`, `itemF`, `itemD`, `verifiedStatus`, and form associations.
7. The largest safe V2 item-ID chunk, response size, rate-limit headers, and 429 behaviour.
8. The OAuth client's permissions for both required services and V3.

Only schema shapes, counts, safe enums, status codes, and request timing may be retained as probe evidence. Do not retain raw responses or subject values in fixtures or logs.

Run the dedicated probe described in
[Clinical One read-only contract probe](./CLINICAL_ONE_CONTRACT_PROBE.md). The
probe is allowed to read the checked-in `DRAFT` mapping, but it does not use the
durable sync worker, database, projection, or scheduler.
