# ZERO2 current product scope

Status: approved current delivery boundary  
Effective date: 9 August 2026  
Scope ID: `zero2-stage1-mvp-2026-08-09`

## Authority and precedence

The current project decisions and the behaviour implemented on merged `main`
define the delivery. Earlier proposals, project trackers, meeting material, and
phase handoffs remain useful context, but they are reference-only when they
conflict with this boundary.

The executable sources of truth are:

1. `contracts/product-scope.v1.json` for the approved boundary;
2. `contracts/requirements-traceability.v1.json` for implementation, API, and
   automated-test evidence;
3. `npm run scope:check` for drift detection.

Batch 8C adds `contracts/product-release.v1.json` and
`npm run release:check` as the release-evidence boundary. They do not expand
the product scope; they ensure that the complete accepted product and a
sanitized Batch 8B PASS report are packaged together under the same scope and
version claims.

Batch 8D adds `contracts/local-operations.v1.json` as an optional single-host
Windows/Docker operational extension. Its backup, isolated restore verification,
diagnostic, logging, deploy and update helpers do not change the clinical
product or claim organisation production hosting. Existing data volumes are
never deleted and in-place restoration remains prohibited.

Batch 8E adds `contracts/user-administration.v1.json` and an administrator-only
local account workspace. It deliberately retains local JWT/password identity;
SSO remains excluded. Account deletion is not supported: administrators create,
edit, activate, deactivate, and reset accounts, while users replace temporary
passwords through the authenticated self-service path.

Batch 8F adds `contracts/browser-acceptance.v1.json` as a quality and release
evidence boundary. It executes the already-approved Stage 1 product in real
Chromium, keeps Clinical One fail-closed, persists no browser authentication,
and retains only sanitized fixed-ID evidence. It does not expand the clinical
product scope.

Batch 8G adds `contracts/application-operations.v1.json` as an application-level
security and local-observability boundary. It adds bounded single-process login
and authenticated-write limits, privacy-minimized structured access records,
rolling aggregates, fixed alert codes, an administrator-only operational view,
and sanitized runtime evidence. It does not claim distributed limiting,
central monitoring, production-platform ownership, or Clinical One activation.

Changing the current scope requires an intentional edit to both JSON contracts,
matching code and tests, and review through a separate pull request. Historical
text alone cannot expand the product.

## Included current delivery

The product is a Stage 1 central-review monitoring MVP:

- local JWT login and verified browser sessions;
- primary product personas `ADMIN`, `NCC_MONITOR`, and `READ_ONLY`;
- supporting least-privilege backend roles `DATA_MANAGER` and `AUDITOR`;
- administrator-only local user lifecycle management, mandatory temporary
  password replacement, session revocation, last-active-admin protection, and
  redacted account audit history;
- Stage 1 subject list, detail, monitoring fields, due date, traffic-light
  status, workload and data-freshness overview;
- search, approved filters, sorting, pagination and the central-review work
  queue;
- per-user saved filters tied to immutable active configuration versions;
- safe current/selected-result CSV export;
- Clinical One Subject Data CSV baseline and API-outage fallback import;
- guarded, read-only inbound Clinical One synchronization and durable local
  projection;
- 10, 30, and 60 minute schedule configuration behind independent runtime and
  acceptance gates;
- NSC Assignment as the only supported local subject write;
- audit history, source provenance, and default redaction of sensitive details;
- bounded application rate limits, privacy-minimized access telemetry, and an
  administrator-only local operational aggregate;
- the current React UI as the accepted delivery interface.

## Data ownership and write boundary

Clinical One is read-only from ZERO2. ZERO2 has no Clinical One write-back
operation. Clinical values, comments, verification states, due dates, and
status calculations cannot be manually edited through the supported product.

`nsc` / NSC Assignment is the only local writable subject field. Effective
value precedence remains `MANUAL > C1 > DERIVED`, but the MANUAL source is
limited to that one field.

CSV input means an EDC/Clinical One export used for initial loading or an API
outage fallback. It is not a separate manual clinical-data source. XLS/XLSX
parsing is not part of the current product.

## Clinical One acceptance state

The implementation, mapping, probes, durable synchronization, fail-closed
controls, and approved-subject component path are complete. Batch 7K passed for
one approved TEST subject and proves the subject-detail, mapping, persistence,
Stage 1 projection, and Dashboard component chain.

Normal incremental acceptance is separate. The available Batch 7I run did not
observe a subject event, so no Batch 7J acceptance record exists. The checked-in
runtime therefore remains fail-closed. No real API operation is approved in the
base runtime.

A later genuine Batch 7I `PASS` and valid Batch 7J record may authorize only
manual incremental TEST synchronization. Full, reprocess, automatic, and
production execution remain unapproved. This is an external acceptance state,
not missing Batch 8A code.

## Foundation retained but not promoted

The read-only `stage2-draft-v1` model is retained because it safely preserves
typed report instances and future extension points. It does not make Stage 2
fields required, does not establish final Stage 2 business rules, and is not a
current delivery requirement.

## Explicit exclusions

The following are not current delivery requirements or Batch 8A backlog:

- final Stage 2 business rules;
- Stage 3 follow-up monitoring;
- SSO, OIDC, or another external identity provider;
- organisation-owned production hosting, central log/metric/alert operations,
  or deployment platform ownership;
- another visual redesign of the accepted current UI.

These exclusions are deliberate. They must not be reported as incomplete
current requirements merely because they appear in an older proposal.
