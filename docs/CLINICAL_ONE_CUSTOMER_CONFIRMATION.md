# ZERO2 Clinical One decisions and probe-first verification

The supplied API-access email and Oracle documentation already define the
ZERO2 test domain, study ID, `test` mode, token URL, client-credentials grant,
service scopes, Events V1, Subject V7, subject lookup V8, and selected-items V2.
The email also states that the required credentials were securely shared.
These technical facts must not be sent back to the customer as open questions.

## Verify through the test tenant first

Use the read-only contract probe to establish tenant behaviour for:

- acceptance of `Enrolled`, `New`, and `Screened` event filters;
- OAuth access to `ec-dataintegration-svc` and `ec-dc-svc`, including V3;
- the study version reported for an approved test subject;
- V2 value/date/number representation;
- V3 `itemR`, `itemF`, `itemD`, `verifiedStatus`, and repeat associations;
- response schemas, counts, timing, request-size behaviour, and safe error codes.

Do not ask the business customer to explain Oracle response fields. Escalate to
the Clinical One technical contact only when the documented call fails, the
securely shared credential is unavailable/expired, or tenant-specific network
rules prevent the probe.

See [Clinical One read-only contract probe](./CLINICAL_ONE_CONTRACT_PROBE.md).

## Decisions that still require the business owner

After the probe, obtain approval only for facts that change the monitoring
meaning or data-governance policy:

1. which repeated Consent, Patient Event, Diagnosis/Cohort, and Sample
   Submission instance drives each Stage 1 field;
2. the final Central Review due-date calculation and override policy;
3. the authoritative `siteId` to Site Code/Name mapping when it cannot be
   derived from an approved source;
4. the exact baseline extract cutoff and source timezone for the first cursor;
5. the conflict between proposal-level raw-payload retention and the current
   privacy-preserving design that stores only mapped values/metadata;
6. the UAT owner and expected result for a small approved subject set.

Stage 1/read-only delivery, manual refresh, hourly synchronization acceptability,
Stage 2 as an optional extension, and Stage 3 exclusion are already documented
and should not be reopened unless the agreed scope changes.
