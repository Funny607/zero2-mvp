# Batch 8A current-scope and traceability gate

Date: 9 August 2026  
Status: implemented

## Purpose

Batch 8A converts the actual Stage 1 MVP boundary into an executable contract.
It prevents historical plans from silently expanding the current product and
prevents code, permissions, or documentation from claiming acceptance that the
available evidence does not support.

Batch 8A intentionally makes no clinical calculation, database schema, API
response, or UI design change.

## Added contracts

`contracts/product-scope.v1.json` classifies 19 requirements as delivered,
guarded, pending external evidence, foundation-only, or excluded. It records:

- Stage 1 as the current delivery;
- Stage 2 as foundation-only and Stage 3 as excluded;
- local JWT/RBAC and the three primary product personas;
- the two supporting backend least-privilege roles;
- Clinical One read-only inbound ownership;
- NSC Assignment as the only local subject write;
- the fail-closed Clinical One activation and honest acceptance state;
- SSO, production-platform ownership, and another UI redesign as excluded.

`contracts/requirements-traceability.v1.json` maps every classified requirement
to its implementation files, anchored automated tests, and frozen API
operations where applicable.

## Verification behaviour

`node scripts/verify-product-scope.mjs` fails when:

- either contract is malformed, incomplete, or has duplicate requirements;
- the approved Stage 1/Stage 2/Stage 3 boundary changes;
- SSO enters the current scope;
- another local subject field becomes writable;
- Clinical One write-back or an unapproved request method appears;
- a Batch 7I/7J PASS is claimed without the external evidence state changing
  through the proper acceptance workflow;
- primary/supporting roles drift from the frozen authorization contract;
- cited source or test evidence is removed or renamed;
- a traced operation disappears from the frozen OpenAPI contract;
- an SSO, OIDC, or Stage 3 route enters the frozen API;
- the Stage 2 projection is promoted from explicit non-required draft status.

Five Node tests prove the accepted contract and representative failure modes.
The tests are part of `test:foundation`; `scope:check` is part of the normal
`verify` chain, so the existing GitHub CI rejects scope drift automatically.

## Commands

Run the fast scope gate:

```powershell
npm run scope:check
node --test scripts/verify-product-scope.test.mjs
```

Run the complete Batch 8A qualification:

```powershell
npm run verify:batch8a
```

For the Windows Docker/PostgreSQL environment, follow with:

```powershell
npm run dev:up
npm run dev:verify
```

No Clinical One credential is required for these checks. The external
`../clinical_one.json` file remains outside Git and is used only by the
separately controlled real-tenant scripts.
