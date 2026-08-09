# Batch 8E local user administration

Date: 9 August 2026  
Status: implemented; included in static, unit, UI, Docker UAT, and release gates

Runtime R1 note: the account-lifecycle lock returns a supported boolean value
to Prisma. A competing administrator operation fails closed with HTTP 409
instead of attempting to deserialize PostgreSQL's `void` advisory-lock result.

Frontend R2 note: expected local fail-closed Clinical One state is presented as
`SAFELY_DISABLED`, not as a backend outage. Sync controls remain disabled and
the outstanding activation requirements remain visible. A partially enabled or
invalid Clinical One configuration still produces the red error state. User
administration modal failures stay in the relevant modal, while toolbar/action
failures use the global banner; starting a later successful action clears any
stale banner and its previous timer.

## Delivery boundary

Batch 8E completes the local account lifecycle required by the current ZERO2
application. It does not introduce SSO, OIDC, external provisioning, email
delivery, or permanent account deletion. `ADMIN` is the only role granted
`user:manage`.

The accepted user workspace supports:

- paginated list and name/email search, role filter, and active-state filter;
- creation of `ADMIN`, `NCC_MONITOR`, `READ_ONLY`, `DATA_MANAGER`, and `AUDITOR`
  local accounts;
- name and role changes;
- activation and deactivation without hard deletion;
- administrator password reset using a temporary password;
- authenticated self-service password change;
- forced password replacement before any clinical workspace can be opened;
- immediate revocation of existing JWT sessions after role, active-state, or
  password changes;
- protection against self-deactivation and removal/demotion of the last active
  administrator;
- audit events whose snapshots contain state only, not email, name, password,
  password hash, or token version.

## Persistence and repeat safety

Migration `20260809020000_local_user_administration` adds forced-change and
password-change timestamp state, normalized-email uniqueness, nonblank account
guards, and the role/active index. The development seed creates missing demo
accounts but deliberately uses an empty update clause, so a restart cannot undo
administrator-managed roles, active states, names, or passwords.

There is no `DELETE /users/{id}` operation. A retained inactive row preserves
audit and ownership references while preventing authentication.

## Executable contract

`contracts/user-administration.v1.json` freezes the eight supported API
operations, ten capabilities, exact role boundary, and fail-safe rules.

Fast verification:

```powershell
npm run account:check
node --test scripts/verify-user-administration.test.mjs
```

Complete inherited qualification:

```powershell
npm run verify:batch8e
```

## Live acceptance

The existing Stage 1 synthetic UAT now contains eleven journeys. Its
`LOCAL_USER_ADMINISTRATION` journey creates or reuses one clearly synthetic
account, applies a temporary password, proves that the clinical workspace is
blocked, completes self-service password change, proves old-session revocation,
checks redacted audit actions, and leaves the account deactivated. The report
contains no account identifier, email, password, token, or UUID.

Run it only against the local Docker stack:

```powershell
npm run dev:up
.\scripts\verify_batch8e_runtime.ps1
```

The wrapper stops on the first failed native command and prints the green
success line only after live stack verification, all eleven journeys, and the
newly generated sanitized evidence have passed.

The UAT uses synthetic local credentials only and does not read or activate the
Clinical One credential file.
