# ZERO2 code-audit handoff

> Historical handoff notice: this document records the boundary at the time of
> the code audit. The authoritative current delivery boundary is now
> [CURRENT_PRODUCT_SCOPE.md](./CURRENT_PRODUCT_SCOPE.md). Stage 2 finalisation,
> Stage 3, SSO, production-platform operations, and another UI redesign are
> explicitly excluded from the current Stage 1 MVP and are not open Batch 8A
> backlog items. Batch 8E has since delivered the local user lifecycle,
> temporary-password reset/change flow, disablement, and session revocation;
> Batch 8G has since delivered bounded application rate limits,
> privacy-minimized access telemetry, and local aggregate status while central
> organisation monitoring remains excluded;
> the older account/SSO decision item below is retained only as audit history.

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

1. the approved site ID/code/name mapping, baseline cutoff and source timezone,
   raw-payload retention policy, and UAT subject set/owner;
2. SSO provider/protocol, session lifetime, account provisioning, disablement,
   password reset, and operational ownership;
3. hosting region, TLS/secret management, backup encryption and retention,
   restore objectives, disaster recovery, monitoring/alerting, incident
   ownership, and security/privacy approval;
4. final Stage 2 fields, required rules, repeated-report selection, due date,
   and overdue semantics.

Batch 7H resolves the removed Stage 1 items: it approves the current fields,
repeat authority, status, due-date, and non-destructive retention rules. The
form-association source repeat sequence is authoritative and the associated
repeat sequence is not a fallback.

## Real Clinical One activation boundary

`NCC_MONITOR` can now call the manual trigger endpoint, but the checked-in real
API path remains intentionally fail-closed. A real run is still rejected until
all of the following are true:

- the test-tenant contract probe has verified the documented API behaviour;
- published mapping `v4` is explicitly selected for the controlled UAT run;
- `C1_API_SYNC_ENABLED=true` is approved for the environment;
- matching study/mode settings and valid credentials are supplied through the
  approved secret mechanism.
- a real Batch 7I sanitized `PASS` report has been strictly validated and its
  immutable Batch 7J acceptance ID plus canonical SHA-256 are selected.

Immutable `v4` is now `PUBLISHED` with no blockers, but the checked-in runtime
still selects draft `v1` and both sync gates remain false. This is a controlled
release gate, not a missing UI feature. Batch 7I adds a one-time bounded UAT
runner that restores those fail-closed values. Its first real tenant execution
completed safely but observed no subjects, so a sanitized incremental `PASS`
is still required. Batch 7K separately permits one approved TEST subject to
exercise API, v4 mapping, local persistence, Stage 1 projection, and Dashboard
without advancing the normal cursor; its report cannot satisfy Batch 7J.
Batch 7J implements the acceptance
mechanism and dual runtime checks, but deliberately contains no fabricated
acceptance record. Its schema approves manual incremental TEST sync only;
FULL, reprocess, automatic schedule, and production remain blocked.

## Release classification

The audited source is suitable for continued development and UAT. Production
approval still depends on the confirmations and environment controls above;
passing code tests does not replace clinical, privacy, security, or operational
sign-off.
