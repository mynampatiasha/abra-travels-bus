# Operator administrator field roles fix

Branch `fix/operator-admin-field-roles` (from origin/main). Owner decision: option 1 of ROLES_FINDINGS.md.

## What changed
- `backend/src/modules/rbac/roles/system-roles.ts`: OPERATOR_ADMIN gains `trips.operate` and `tracking.send` (placed after `trips.cancel`). No other role edited.
- `backend/src/modules/rbac/tests/system-roles.spec.ts`: new assertion that OPERATOR_ADMIN holds both keys.
- `documentation/authorization.md`: OPERATOR_ADMIN row now mentions operating trips (`trips.operate`, `tracking.send`).
- Untouched: `authorization-rules.ts`, the roles controller, every permission rule, `authorization.e2e-spec.ts`.

## Before/after role diff (all 13 system roles, `SYSTEM_ROLES` dumped on origin/main and on this branch, sorted permission sets compared)
- Same 13 role keys on both sides.
- Changed roles: **OPERATOR_ADMIN only**. Added: `tracking.send`, `trips.operate`. Removed: none.
- All other 12 roles are identical. ADMIN is derived from the full registry minus exclusions and already contained both keys, so it did not change. SUPER_ADMIN is the wildcard.
- The dump was a throwaway spec (not committed).

## Other places checked
- Dart: `packages/shared_permissions` mirrors permission keys (both keys already exist) and role key names only, not role permission lists. Nothing to mirror; Dart not touched, `flutter test` not run.
- `documentation/authorization.md`: updated (see above). `client-onboarding.md` mentions the role only by name.
- Seeds: `seed-operator-owner.ts` copies from `SYSTEM_ROLES` (picks up the change). `scripts/seed-supply-test.mjs` uses its own wildcard-style test list, not the role definition; left alone.
- `client_staff_roles_screen.dart` only maps role keys to display labels.

## Test numbers (Node 24.22.2, fresh mongod 7.0 replica set before every e2e file)
- `npx tsc --noEmit`: clean.
- `npm test`: **103 suites, 1023 tests, all passed** (the known timing test in `queue-registry.service.spec.ts` passed this time; it is a timing flake).
- `authorization.e2e-spec.ts`: **20/20 passed**, including "shows a caller only the roles they could assign", unchanged.
- Other rbac e2e: authorization-audit 4/4, authorization-escalation 9/9, authorization-isolation 8/8, authorization-overrides 5/5, staff-admin 12/12.
- `audit-log-admin.e2e-spec.ts`: 21/21.

## Risk
Operator administrators can now also board, start and end their own operator's trips and send GPS, audited like any other actor.
