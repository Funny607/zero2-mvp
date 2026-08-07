# ZERO2 code-audit handoff

Release: `2.3.0-code-audit`

## Scope

This release was reviewed against the existing repository code, repository
requirements, tests, and recorded customer decisions. The separately supplied
UI mock-up was treated only as a visual reference and was not used to invent
fields, filters, endpoints, or business rules. The existing `web/` application
was not accepted as the specification for the replacement UI.

## Preserved repository behaviour

The audit deliberately preserves the original Stage 1 contract:

- NSC Assignment is the only normal manual monitoring field.
- Central Review Due Date is derived from Registration Date plus 14 calendar
  days and cannot be overridden through the supported API.
- NSC Assignment is the only supported local subject write.
- Historical hidden flags and override rows remain stored for audit/migration,
  but their write routes are closed and legacy overrides no longer affect the
  Stage 1 read model.
- Status priority remains
  `OVERDUE > MISSING > PENDING > COMPLETE > NOT_APPLICABLE`.
- Stage 2 remains read-only `stage2-draft-v1`; the audit did not promote draft
  fields or rules into an approved production contract.

Historical hidden flags and override rows still require a business-owned
retention/migration decision before any future destructive schema change. This
release performs no destructive migration.

## Corrected defects

1. **Clinical One permissions**: the recorded role matrix says an NCC monitor
   may refresh synchronization, but the previous permission map denied every
   sync route. Read, manual trigger, and schedule administration are now split
   into `sync:read`, `sync:trigger`, and `sync:manage`. `NCC_MONITOR` receives
   read/trigger; only `ADMIN` can change the automatic schedule.
2. **Reprocess timestamps**: date-only and timezone-less sync windows were
   previously accepted and interpreted according to the server timezone.
   Reprocess windows now require `Z` or an explicit UTC offset in both DTO and
   service validation.
3. **JWT hardening**: bearer headers must contain exactly one scheme and one
   token, and JWT signing/verification is pinned to HS256.
4. **Login account enumeration timing**: an unknown email now performs a
   normal-cost dummy bcrypt comparison before returning the same generic
   authentication failure.
5. **Safer production example**: API documentation is disabled, demo account
   creation is opt-in, and database credentials are placeholders that must be
   replaced.
6. **Dependency advisories**: vulnerable production and development dependency
   paths were updated. The Web router change is a package/import migration only;
   it does not change page design or product behaviour.

## Verification evidence

- Backend Jest: 65 suites, 325 tests passed.
- Foundation and frozen-contract tests: 35 tests passed.
- Web Vitest: 3 files, 12 tests passed.
- NestJS production build: passed.
- TypeScript/Vite production build: passed.
- ESLint: passed.
- Prisma schema validation and client generation: passed.
- Checked-in Clinical One mapping contract tests: passed for 25 configured
  sources and 30 projected fields. The external metadata CLI must be rerun
  against the approved `studydesign.json` and visit-map CSV before activation;
  those evidence files are intentionally not part of the release archive.
- Backend and Web complete npm audits: zero known vulnerabilities.
- Git whitespace and release-archive integrity checks: passed.

The Docker/PostgreSQL integration scripts remain included, but the final audit
host did not provide Docker. Run both documented Docker verification commands
on the intended deployment host before environment acceptance.

## What still requires owner or customer confirmation

These are not safe to infer from a visual design or solve with code alone:

1. the final Stage 1 fields, required/conditional rules, due-date calculation,
   override policy, and status priority;
2. which repeated Consent, Patient Event, Diagnosis/Cohort, and Sample
   Submission instance is authoritative;
3. the approved site ID/code/name mapping, baseline cutoff and source timezone,
   raw-payload retention policy, and UAT subject set/owner;
4. whether existing hidden records and due-date overrides are retained,
   migrated, archived, or deleted, including approval and audit evidence;
5. SSO provider/protocol, session lifetime, account provisioning, disablement,
   password reset, and operational ownership;
6. hosting region, TLS/secret management, backup encryption and retention,
   restore objectives, disaster recovery, monitoring/alerting, incident
   ownership, and security/privacy approval;
7. final Stage 2 fields, required rules, repeated-report selection, due date,
   and overdue semantics.

## Real Clinical One activation boundary

`NCC_MONITOR` can now call the manual trigger endpoint, but the checked-in real
API path remains intentionally fail-closed. A real run is still rejected until
all of the following are true:

- the test-tenant contract probe has verified the documented API behaviour;
- the Stage 1 mapping is reviewed, changed from `DRAFT` to `PUBLISHED`, and has
  no activation blockers;
- `C1_API_SYNC_ENABLED=true` is approved for the environment;
- matching study/mode settings and valid credentials are supplied through the
  approved secret mechanism.

This is a controlled release gate, not a missing UI feature.

## Release classification

The audited source is suitable for continued development and UAT. Production
approval still depends on the confirmations and environment controls above;
passing code tests does not replace clinical, privacy, security, or operational
sign-off.
