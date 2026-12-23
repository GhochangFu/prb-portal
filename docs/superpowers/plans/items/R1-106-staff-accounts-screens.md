# R1-106 Staff Accounts in the Admin Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-106-staff-accounts-screens.test-cases.md](R1-106-staff-accounts-screens.test-cases.md)
(39 cases). Brief: [R1-106-staff-accounts-screens.brief.md](R1-106-staff-accounts-screens.brief.md).

**Goal:** A super admin does all staff account work in the console: the list, a new account with a
first password that shows 1 time, 1 account with its login lock and permissions, and the changes
disable, enable, role, second factor reset, login unlock, grant and revoke.

**Architecture:** The server rules do not change. The admin group gets 1 output field,
`firstPasswordExpiresAt` (L1). The console gets pure view functions (`lib/staff-view.ts`,
`lib/staff-new.ts`), texts (`lib/staff-text.ts`), server pages below `app/staff`, 1 POST route
handler for the 7 changes (the pattern of `app/holds/[drive]/[id]/act/route.ts`), and 1 client form
for the new account that calls `POST /admin/v1/staff` from the browser (the pattern of
`components/sign-in/EnrolmentFlow.tsx`). The console decides no permission: the admin group checks
each call.

**Tech Stack:** TypeScript, NestJS (1 field), Next.js App Router, React 19, `@prb/ui`,
`@prb/staff/catalogue`, Vitest, Playwright, axe.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §10, §11.2 point 7, §14, §16;
`docs/process/delivery.md`; the decisions L1 to L7 of the lead agent of 2026-12-23 (no owner
approval of them is on record).

## Global Constraints

- No change of a server rule, a migration, a permission or a setting. `.env.example` stays.
- The first password is never in a URL, a cookie, a log line, the browser storage, a page title, the
  console output, a test assertion message, a file or a picture. Tests compare with `.includes()`
  and `toBe(false)`.
- No reason text, name or e-mail address goes into a URL. A URL has only IDs, action names,
  permission codes, role codes, state codes and keys of closed lists.
- Each endpoint checks the login and the permission on the server (design §16). The console sends
  the `Origin` of the browser and never makes one.
- Each data change writes to the audit log (design §14). The server writes the rows; the tests
  TC-R1-106-29, -31 and -32 show them.
- Error pages show no technical detail (design §16): only texts of closed lists and the request ID.
- `fetch(` only in `lib/admin-api.server.ts` and `lib/admin-api.client.ts`. No import
  `from '@prb/staff'` in console source: use `@prb/staff/catalogue`. No `process.env`, no
  `NEXT_PUBLIC_`, no name that matches `STAFF_(SESSION|TOTP|PENDING|LOGIN|FIRST)_*`. No component
  loads a `.server` module as a value. No inline `style`. No `.rb-` selector in app CSS.
- Do not use `StatusBadge` for these words (it throws for a word outside its list). Use
  `<span className="rb-badge rb-badge-neutral|success|warning|danger|info">`.
- Each read of the list or of 1 account writes 1 audit event (`staff.list_read`, `staff.read`). A
  page makes 1 read of each kind at most; wrap the read in React `cache()`.
- Shared files change in small separate commits, only in the lines of this item:
  `apps/console/lib/navigation.ts`, `ROADMAP.md`. This plan does not change
  `packages/ui/src/console/text.ts` (the label exists) or `apps/console/lib/messages.ts` (the texts
  are in the new file `lib/staff-text.ts`).
- Node 24: `export PATH=/opt/node24/bin:$PATH`. Browser tests:
  `export PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium`. Only 1 e2e run on the machine at a
  time (fixed ports), also across worktrees.
- Synthetic data only. Never push to `main`, never force-push, never merge.

## Review Focus

The release 1 build plan has no Review Focus line that names R1-106. Review Focus 4 (names in
Bengali) applies to the staff names: TC-R1-106-08, -11, -26, -29. The risks of this item, each with a
test step:

1. The first password leaks or shows a second time (Task 5: TC-R1-106-28; Task 6: TC-R1-106-29).
2. A lost answer makes a second account or hides the first (Task 2: -27; Task 6: -30).
3. A form of another session, account, action or grant changes data (Task 2: -20; Task 4: -21;
   Task 6: -35).
4. The page offers a change that the server refuses, or a refusal shows a code (Task 2: -14 to -17,
   -24; Task 4: -19).
5. A new permission of the catalogue has no plain text and breaks the page (Task 2: -03, -04).

## Decisions of the planner

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Paths.** `/staff`, `/staff/new`, `/staff/<id>`, confirmation page `/staff/<id>/<action>`, act route `POST /staff/<id>/<action>/act`. Actions: `disable`, `enable`, `role`, `totp-reset`, `login-unlock`, `grant`, `revoke`. The action is in the path, so an unknown action gives 404 before the form is read.                                                                                                       |
| P2  | **Query keys of a confirmation page** (closed): `error` (1 to 4 times, different keys of `STAFF_FORM_ERRORS`), `code` (grant: a permission code), `grant` (revoke: a grant ID). The account page: `notice` or `refusal` (1 key of a closed list). The list: `role`, `state`.                                                                                                                                           |
| P3  | **The ID is always lower case** in a link, a token and a call. A page and the act route accept `STAFF_ID` with no case and use `id.toLowerCase()`. The own account check compares lower-case texts.                                                                                                                                                                                                                    |
| P4  | **No list read on the account page.** The caller has a session with `staff.manage`, so the caller is a usable super admin. For a target that is not the caller, `otherUsableSuperAdmins` is 1 when `me.role === 'super_admin' && !me.passwordMustChange`, else 0. The pure function gets the number (TC-R1-106-15 uses 0 and 1). This keeps 1 audit event for each page.                                               |
| P5  | **Where an answer goes.** A form error goes back to the confirmation page (`?error=`). A refusal of the server about the state goes to the account page (`?refusal=`), where the person sees the present state. A success goes to the account page (`?notice=`).                                                                                                                                                       |
| P6  | **No typed value is kept after an error without JavaScript** (the holds pattern), but the permission code stays in `code` and the grant ID stays in `grant`.                                                                                                                                                                                                                                                           |
| P7  | **Grant check in the act route uses the code only** (`scopeFields(code)`), not the role of the target: the route makes no read. The admin group checks the role (`role_takes_no_grants`, `permission_not_allowed`).                                                                                                                                                                                                    |
| P8  | **L5: the search runs in the browser.** Role and state are GET selects. The search box is a client component over the loaded rows, has no `name`, is outside the GET form, has `autoComplete="off"`, and shows only after hydration (`useSyncExternalStore`, as `DashboardLive.tsx`). Reason: a query enters the browser history, `returnTo` of the sign-in and the `Referer`. Without JavaScript the full list shows. |
| P9  | **`/staff/new` renders its form only after hydration.** The server HTML has the heading and a `<noscript>` notice. Thus a submit before hydration is not possible and no field can go into a URL.                                                                                                                                                                                                                      |
| P10 | **A bad list query** shows the error summary and the filter form, makes no read and shows no table (HTTP 200).                                                                                                                                                                                                                                                                                                         |
| P11 | **`lib/admin-api.server.ts`:** the private `post()` becomes `send(method, path, token, forward, body)` with `method: 'POST' \| 'PUT' \| 'DELETE'`; `post()` stays as `send('POST', …)`, so no other caller changes.                                                                                                                                                                                                    |

## File structure

```
apps/api/src/staff/admin/staff-admin.service.ts      (Task 1)  staff-admin.controller.ts (Task 1)
apps/api/test/staff-admin.test.ts                     (Task 1)
apps/console/lib/staff-text.ts  staff-view.ts  staff-new.ts              (Task 2, new)
apps/console/lib/form-token.server.ts  admin-api.server.ts  admin-api.client.ts   (Task 2)
apps/console/test/staff-text.test.ts  staff-view.test.ts  staff-new.test.ts  staff-api.test.ts (Task 2)
apps/console/app/staff/page.tsx                       (Task 3)
apps/console/components/staff/StaffList.tsx  StaffFilterForm.tsx         (Task 3)
apps/console/lib/navigation.ts                        (Task 3, own commit)
apps/console/app/staff/[id]/page.tsx  not-found.tsx   (Task 4)
apps/console/app/staff/[id]/[action]/page.tsx  act/route.ts               (Task 4)
apps/console/components/staff/StaffDetail.tsx  StaffNotice.tsx  StaffActionForm.tsx  GrantCodeForm.tsx (Task 4)
apps/console/app/staff/new/page.tsx  components/staff/NewStaffForm.tsx   (Task 5)
apps/console/e2e/admin/staff-*.spec.ts  docs/ux/screens/r1-106/          (Task 6)
README.md  packages/repo-tests/src/staff-console-docs.test.ts  ROADMAP.md (Task 7)
```

## Texts (`lib/staff-text.ts`, made in Task 2)

`STAFF_TEXT` holds each text of the staff pages. `PERMISSION_TEXT` holds 1 text for each code of
`PERMISSIONS`. Task 2 writes the full file. Tasks 3 to 5 do not change it; a missing text goes to the
lead. The tests assert these exact texts:

| Key                                                           | Text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listTitle` / `heading`                                       | `Staff accounts – WBPRB Admin Console` / `Staff accounts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `newAccount`                                                  | `New account`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `fewSuperAdmins(n)`                                           | `Only ${n} super admin can sign in now. A publish of a drive needs 2 super admins. Make or enable a second super admin account.` (`n` is `0` or `1`; for `0`: `No super admin can sign in now. …`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `badQuery`                                                    | `The filter is not valid. Select a role or a state and try again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `emptyFiltered` / `clearFilters`                              | `No account has this role and state.` / `Clear the filters`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `searchLabel` / `searchCount(shown, all)`                     | `Search by name or e-mail` / `${shown} of ${all} accounts shown.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `stateWords`                                                  | `active: 'Active'`, `disabled: 'Disabled'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `secondFactorOn` / `Off`                                      | `On` / `Off`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `firstPassword.none` / `.pending(t)` / `.ended(t)`            | `Changed` / `First password not changed yet. It ends at ${t}.` / `The first password ended at ${t}. It was not changed.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `lock(seconds, failures)`                                     | `Login locked for ${duration}. ${failures} failed tries.`; with `lockedSeconds` 0: `Not locked. ${failures} failed tries.` (`duration`: below 60 `N seconds`, else minutes rounded up, `10 minutes`, `1 minute`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `noPermissions`                                               | `This account has no permissions.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `scope.all` / `.drive(d)` / `.board(d,b)` / `.venue(d,v)`     | `All drives` / `Drive ${d}` / `Drive ${d}, board ${b}` / `Drive ${d}, venue ${v}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `revokeLink(text, scope)`                                     | `Remove ${text} (${scope})`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `why.own_account`                                             | `This is your account. Another super admin must make a change to it.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `why.last_super_admin`                                        | `This is the last super admin that can sign in. You cannot disable it or change its role.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `why.grants_exist`                                            | `Remove the permissions first. Then you can change the role.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `why.no_second_factor`                                        | `This account has no second factor to reset.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `why.no_login_lock`                                           | `This account has no login lock and no failed tries to clear.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `why.role_takes_no_grants`                                    | `This role gets no permissions of its own. Its role gives its access.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `actions.<action>.link` = `.heading` = `.button`              | `disable`: `Disable the account`; `enable`: `Enable the account`; `role`: `Change the role`; `totp-reset`: `Reset the second factor`; `login-unlock`: `Unlock the login`; `grant`: `Give a permission` (button `Give the permission`); `revoke`: `Remove the permission`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `actions.<action>.effect(who)` (`who` = `${name} (${email})`) | `disable`: `${who} cannot sign in after this. All sessions of this account end now. The permissions stay.` `enable`: `${who} can sign in again, if the first password has not ended.` `role`: `The role of ${who} changes. A change to VLE operator ends all sessions of this account.` `totp-reset`: `The second factor of ${who} stops. All sessions of this account end now.` `login-unlock`: `The login lock and the count of failed tries of ${who} are cleared.` `grant`: `${who} gets this permission: ${text}.` `revoke`: `${who} loses this permission: ${text} (${scope}).`                                                                                                                                                             |
| `reasonField` / `reasonHint`                                  | `Reason for this change` / `For example, the order number. The reason goes into the audit log. Do not type a password here.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `cancel` / `continue`                                         | `Cancel` / `Continue`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `noReadyDrive`                                                | `No drive is ready. You cannot give this permission now.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `formErrors`                                                  | `reason_required`: `Enter a reason`; `reason_too_long`: `The reason must be 1000 characters or fewer`; `role_invalid`: `Select a role`; `drive_required`: `Select a drive`; `drive_invalid`: `Select a drive from the list`; `drive_unknown`: `This drive is not ready. Select another drive`; `board_invalid`: `The board code must be 1 to 32 letters, digits, hyphens or underscores`; `venue_invalid`: `The venue code must be 1 to 32 letters, digits, hyphens or underscores`; `board_and_venue`: `Enter a board code or a venue code, not the two`; `scope_invalid`: `This permission cannot have this scope`; `permission_unknown`: `Select a permission from the list`; `permission_not_allowed`: `This role cannot get this permission` |
| `notices`                                                     | `disabled`: `The account is disabled. Its sessions ended.` `enabled`: `The account is enabled.` `role-changed`: `The role is changed.` `second-factor-reset`: `The second factor is reset. The sessions of the account ended.` `login-unlocked`: `The login is unlocked.` `permission-given`: `The permission is given.` `permission-removed`: `The permission is removed.`                                                                                                                                                                                                                                                                                                                                                                       |
| `refusals`                                                    | `own-account`: text of `why.own_account`; `last-super-admin`: text of `why.last_super_admin`; `grants-exist`: text of `why.grants_exist`; `role-takes-no-grants`: text of `why.role_takes_no_grants`; `already-disabled`: `No change: the account is already disabled.` `already-enabled`: `No change: the account is already enabled.` `same-role`: `No change: the account already has this role.` `no-second-factor`: text of `why.no_second_factor`; `no-login-lock`: text of `why.no_login_lock`; `grant-exists`: `No change: the account already has this permission in this scope.` `email-taken`: `Another active account has this e-mail address. You cannot enable this account.`                                                       |
| `actionFailedTitle` / `actionFailed`                          | `The change may not be saved` / `Look at the account before you try again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `notFound` / `noAccess`                                       | `Staff account not found` / `You do not have access to this page`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `new.title` / `new.heading`                                   | `New staff account – WBPRB Admin Console` / `New staff account`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `new.needsJs`                                                 | `This page needs JavaScript. Switch it on and load the page again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `new.errors`                                                  | `name`: `Enter a name of 1 to 200 characters`; `email`: `Enter a correct e-mail address`; `role`: `Select a role`; reason: the 2 texts of `formErrors`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `new.emailTaken`                                              | `An active account has this e-mail address. Its first password cannot show again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `new.check`                                                   | `Check the name and the e-mail address.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `new.notCreated`                                              | `The account was not made. Try again.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `new.maybeTitle` / `new.maybe` / `new.toList`                 | `The account may exist` / `The answer did not arrive. Look in the list before you try again.` / `Open the list of staff accounts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `new.createdHeading`                                          | `The account is made`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `new.warning`                                                 | `The first password shows only now. You cannot see it again. Give it to the staff member in a safe way.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `new.ends(t)`                                                 | `The first password ends at ${t}. The staff member must sign in and change it before that time.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `new.copy` / `new.copied` / `new.copyFailed`                  | `Copy the first password` / `The first password is in the clipboard.` / `The copy did not work. Select the password and copy it by hand.`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `new.submit` / `new.another` / `new.open`                     | `Make the account` / `Make another account` / `Open the account`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

`PERMISSION_TEXT` (20 codes; the 9 that a grant can give are shown to the person):
`helpdesk.search`: `Search for a candidate (helpdesk)`; `verification.work`: `Verify applications`;
`document.check`: `Check documents`; `interview.marks`: `Enter interview marks`;
`payment.reconcile`: `Reconcile payments`; `caste_change.review`: `Review caste change requests`;
`duplicate.review`: `Review duplicates of a drive`; `duplicate.check`: `Work the duplicate-check queue`;
`esahaj.kiosk`: `Use the e-Sahaj kiosk`. Task 2 writes a different plain text for each of the other
11 codes.

---

### Task 1: The admin group gives `firstPasswordExpiresAt` (L1)

**Parallel:** with Task 2 (no shared file).

**Files:**

- Modify: `apps/api/src/staff/admin/staff-admin.service.ts` (`StaffView` :74-83, `viewOf` :144-155, `create` :195-243), `staff-admin.controller.ts` (the return type of the create, :63)
- Test: `apps/api/test/staff-admin.test.ts`

**Interfaces:**

- `StaffView` gets `firstPasswordExpiresAt: string | null` (`account.firstPasswordExpiresAt?.toISOString() ?? null`).
- `create(...)` returns `Promise<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }>`.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/staff-admin.test.ts`.
  - `TC-R1-106-01 the create answer has the end of the first password`: clock `2026-12-08T07:00:00.000Z`, TTL 259200. `POST /admin/v1/staff` with a correct body and the reason `Order 12/2026: new duty`. Assert: status 201; `Object.keys(body).sort()` equals `['firstPasswordExpiresAt', 'id', 'initialPassword']`; `body.firstPasswordExpiresAt === '2026-12-11T07:00:00.000Z'` and equals `first_password_expires_at` of the row; header `cache-control` is `no-store`; the audit row `staff.create` has `new_value` `{ email, name, role }` and its JSON text does not include the password (`toBe(false)`); no log line of the API includes it.
  - `TC-R1-106-02 the list and the detail have firstPasswordExpiresAt`: SA1 with no first password, PA2 with the end `2026-12-11T07:00:00.000Z`. Assert null for SA1 and the ISO text for PA2 in `GET /admin/v1/staff` and in `GET /admin/v1/staff/:id`; the keys of each item equal `VIEW_KEYS` plus `firstPasswordExpiresAt` (detail: plus `loginLock`); no answer text matches `/password_hash|passwordHash|totp_secret|recovery/i`.
  - Change the tests that pin the old keys: `VIEW_KEYS` (:45-54), the exact create keys (:115), the 2 `toStrictEqual` (:1078-1094, add `firstPasswordExpiresAt: null`).
- [ ] **Step 2: Run** `pnpm --filter ./apps/api exec vitest run test/staff-admin.test.ts`. Expected: the new and the changed tests FAIL (the field is `undefined`).
- [ ] **Step 3: Commit** `test(red): TC-R1-106-01, TC-R1-106-02`.
- [ ] **Step 4: Write the code.** In `create`, put `const firstPasswordExpiresAt = this.firstPasswordEnd(at)` before the insert; use it in the insert and return `firstPasswordExpiresAt.toISOString()`. Add the field to `StaffView` and `viewOf`. Change no check and no audit value.
- [ ] **Step 5: Run** `pnpm --filter ./apps/api test` (the full package: `staff-routes.test.ts`, `staff-password.test.ts`, `staff-flows.e2e.test.ts` stay green; TC-R1-07-69, -71, -73 stay green). Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): firstPasswordExpiresAt in the staff reads and the create answer (R1-106)`.

---

### Task 2: Console library: texts, view functions, form token, calls

**Parallel:** with Task 1. Tasks 3, 4 and 5 start after this task.

**Files:**

- Create: `apps/console/lib/staff-text.ts`, `lib/staff-view.ts`, `lib/staff-new.ts`
- Modify: `lib/form-token.server.ts`, `lib/admin-api.server.ts`, `lib/admin-api.client.ts`
- Test: `test/staff-text.test.ts`, `test/staff-view.test.ts`, `test/staff-new.test.ts`, `test/staff-api.test.ts`, `test/form-token.test.ts`, `test/admin-api-client.test.ts`

**Interfaces** (`lib/staff-view.ts`; no `'server-only'`; imports `@prb/staff/catalogue`, `./drive-view` (`reasonError`), `./audit-view` (`formatIst`), `./navigation` (`roleLabel`, `langOf`), `./hold-view` (type `ActAnswer`)):

```ts
export const STAFF_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const STAFF_ACTIONS = [
  'disable',
  'enable',
  'role',
  'totp-reset',
  'login-unlock',
  'grant',
  'revoke',
] as const;
export type StaffAction = (typeof STAFF_ACTIONS)[number];
export function isStaffAction(value: string): value is StaffAction; // Object.hasOwn-safe: 'toString' is false
export interface StaffGrantView {
  grantId: string;
  code: string;
  driveCode: string | null;
  boardCode: string | null;
  venueCode: string | null;
}
export interface StaffAccountView {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  totpEnabled: boolean;
  passwordMustChange: boolean;
  firstPasswordExpiresAt: string | null;
  permissions: StaffGrantView[];
}
export type StaffDetailAnswer = StaffAccountView & {
  loginLock: { lockedSeconds: number; failures: number };
};

export function staffHref(id: string): string; // `/staff/<id lower>`
export function staffActionHref(
  id: string,
  action: StaffAction,
  query?: { code?: string; grant?: string },
): string;
export function permissionText(code: string): string; // own key of PERMISSION_TEXT, else the code
export function grantableCodes(role: string): PermissionCode[]; // order of PERMISSIONS; checkGrant() === null for 1 or more probe scopes
export interface ScopeFields {
  drive: boolean;
  board: boolean;
  venue: boolean;
}
export function scopeFields(code: string): ScopeFields | null; // for some role of GRANT_ROLES; null: no grant can give the code
export function scopeText(
  grant: Pick<StaffGrantView, 'driveCode' | 'boardCode' | 'venueCode'>,
): string;

export type StaffFormError =
  | 'reason_required'
  | 'reason_too_long'
  | 'role_invalid'
  | 'drive_required'
  | 'drive_invalid'
  | 'drive_unknown'
  | 'board_invalid'
  | 'venue_invalid'
  | 'board_and_venue'
  | 'scope_invalid'
  | 'permission_unknown'
  | 'permission_not_allowed';
export const STAFF_FORM_ERRORS: readonly StaffFormError[];
/** The body of the call (reason included), or the errors in the order of the fields. No call for errors. */
export function staffRequest(
  action: StaffAction,
  fields: {
    reason: string;
    role: string;
    code: string;
    drive: string;
    board: string;
    venue: string;
  },
): { ok: true; body: Record<string, string> } | { ok: false; errors: StaffFormError[] };

export function staffListQuery(
  params: Params,
): { role: StaffRole | null; state: 'active' | 'disabled' | null } | { error: true };
export function filterStaff<T extends Pick<StaffAccountView, 'role' | 'status'>>(
  accounts: readonly T[],
  query: { role: string | null; state: string | null },
): T[];
export function searchStaff<T extends { name: string; email: string }>(
  rows: readonly T[],
  text: string,
): T[];
export function isUsableSuperAdmin(
  account: Pick<StaffAccountView, 'role' | 'status' | 'firstPasswordExpiresAt'>,
  nowMs: number,
): boolean;
export function usableSuperAdmins(accounts: readonly StaffAccountView[], nowMs: number): number;
/** The text fewSuperAdmins(n) when n < 2, else null. `accounts` is the full list, not the filtered list. */
export function listWarning(accounts: readonly StaffAccountView[], nowMs: number): string | null;
export function firstPasswordState(
  account: Pick<StaffAccountView, 'firstPasswordExpiresAt'>,
  nowMs: number,
): 'none' | 'pending' | 'ended';
export interface StaffRow {
  id: string;
  href: string;
  name: string;
  nameLang: 'bn' | undefined;
  email: string;
  role: string;
  state: string;
  secondFactor: string;
  firstPassword: string;
}
export function staffRows(accounts: readonly StaffAccountView[], nowMs: number): StaffRow[];

export type StaffWhy =
  | 'own_account'
  | 'last_super_admin'
  | 'grants_exist'
  | 'no_second_factor'
  | 'no_login_lock'
  | 'role_takes_no_grants';
export type Offer = { offered: true } | { offered: false; why: StaffWhy | null }; // why null: not shown at all
export function staffActions(
  target: StaffDetailAnswer,
  context: { meId: string | undefined; otherUsableSuperAdmins: number; nowMs: number },
): Record<Exclude<StaffAction, 'revoke'>, Offer>;
export function otherRoles(role: string): StaffRole[]; // STAFF_ROLES without the present role

export const STAFF_NOTICES = [
  'disabled',
  'enabled',
  'role-changed',
  'second-factor-reset',
  'login-unlocked',
  'permission-given',
  'permission-removed',
] as const;
export const STAFF_REFUSALS = [
  'own-account',
  'last-super-admin',
  'grants-exist',
  'role-takes-no-grants',
  'already-disabled',
  'already-enabled',
  'same-role',
  'no-second-factor',
  'no-login-lock',
  'grant-exists',
  'email-taken',
] as const;
export type StaffOutcome =
  | { kind: 'notice'; notice: StaffNoticeKey }
  | { kind: 'form-error'; error: StaffFormError }
  | { kind: 'refused'; refusal: StaffRefusalKey }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };
export function staffOutcome(action: StaffAction, answer: ActAnswer): StaffOutcome;
export function readStaffNotice(params: Params): StaffNoticeKey | undefined;
export function readStaffRefusal(params: Params): StaffRefusalKey | undefined;
export function readStaffFormErrors(params: Params): StaffFormError[]; // 1 to 4 different keys, else []
```

Rules:

- `grantableCodes` and `scopeFields` call `checkGrant(role, code, scope)` with 4 probe scopes (fields are `null`, not `undefined`): all `{null,null,null}`, drive `{'d',null,null}`, board `{'d','b',null}`, venue `{'d',null,'v'}`. `drive` is true when the drive, board or venue probe passes. Do not read `roles` of the catalogue.
- `staffRequest`: the reason check is `reasonError` (required, max 1000 code points). `role`: a value of `STAFF_ROLES`, else `role_invalid`; body `{ role, reason }`. `grant`: `scopeFields(code)` null gives `permission_unknown`. The 3 scope values are trimmed. Drive needed and empty: `drive_required`; drive not `/^[a-z][a-z0-9_]{0,52}$/`: `drive_invalid`. Board or venue not `/^[A-Za-z0-9_-]{1,32}$/`: `board_invalid`, `venue_invalid`. Board and venue together: `board_and_venue`. A value of a field that `scopeFields` does not give is ignored. The body has `code`, `reason` and only the scope keys with a value (`driveCode`, `boardCode`, `venueCode`); `''` is never sent. The other 4 actions and `revoke`: body `{ reason }`. Order of the errors: role, drive, board, venue, reason.
- `staffListQuery`: only the keys `role` and `state`; `''` is no filter; a key given 2 times, another key or another value gives `{ error: true }` (use `Object.hasOwn`-safe compares: `role=toString` is an error).
- `searchStaff`: `text.normalize('NFC').trim().toLowerCase()`; empty gives all; else `name` or `email` (same normal form) `includes` it. No pattern.
- `isUsableSuperAdmin`: `role === 'super_admin' && status === 'active' && (firstPasswordExpiresAt === null || Date.parse(firstPasswordExpiresAt) > nowMs)`.
- `staffActions`, in this order. Own account (`meId?.toLowerCase() === target.id.toLowerCase()`): `disable`, `role`, `totp-reset`, `login-unlock`, `grant` get `why: 'own_account'`, `enable` gets `why: null`. Else: `disable` offered when `status === 'active'` (else `why: null`); `enable` offered when `status === 'disabled'` (else `why: null`); `role` offered unless `permissions.length > 0` (`grants_exist`); `disable` and `role` get `last_super_admin` when the target is usable and `otherUsableSuperAdmins === 0`; `totp-reset` needs `totpEnabled` (`no_second_factor`); `login-unlock` needs `lockedSeconds > 0 || failures > 0` (`no_login_lock`); `grant` needs `grantableCodes(role).length > 0` (`role_takes_no_grants`).
- `staffOutcome`. Success only with the status of the action: `disable`, `enable`, `role` 200; `grant` 201; `revoke`, `totp-reset`, `login-unlock` 204. 401 `session-ended`; 403 `no-access`; 404 `not-found`. 409: `self_change_refused` → `own-account`; `last_super_admin` → `last-super-admin`; `grants_exist` → `grants-exist`; `grant_exists` → `grant-exists`; `staff_email_taken` → `email-taken`; `no_change` → `already-disabled` (disable), `already-enabled` (enable), `same-role` (role), `no-second-factor` (totp-reset), `no-login-lock` (login-unlock). 422: `reason_required` → form error `reason_required`; `invalid_role` → `role_invalid`; `unknown_permission` → `permission_unknown`; `permission_not_allowed` → `permission_not_allowed`; `scope_not_allowed` → `scope_invalid`; `unknown_drive` → `drive_unknown`; `role_takes_no_grants` → refusal `role-takes-no-grants`. Each other answer and no answer: `failed`. `no_change` never gives a notice.

`lib/staff-new.ts` (no `'server-only'`; a small copy of the rules of `packages/staff/src/rules.ts`, because the root of `@prb/staff` is forbidden in the console):

```ts
export type NewStaffField = 'name' | 'email' | 'role' | 'reason';
export function newStaffErrors(input: {
  name: string;
  email: string;
  role: string;
  reason: string;
}): { field: NewStaffField; message: string }[]; // order: name, email, role, reason
export type CreateOutcome =
  | { kind: 'created'; id: string; password: string; expiresAt: string }
  | { kind: 'maybe-exists' }
  | { kind: 'field-error'; field: NewStaffField; message: string }
  | { kind: 'check' }
  | { kind: 'not-created' }
  | { kind: 'ended' }
  | { kind: 'no-access' };
export function createOutcome(
  result: Call<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }>,
): CreateOutcome;
```

- Name: `normalize('NFC').trim()`, 1 to 200 code points, no `\p{Cc}`. E-mail: `trim().toLowerCase()`, length ≤ 254, `/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/`. Role: a value of `STAFF_ROLES`. Reason: `reasonError`.
- `createOutcome`: `ok` → `created`. `failed`, `http >= 500`, or `http === 201` (a bad body) → `maybe-exists`. 409 `staff_email_taken` → field `email`, `new.emailTaken`. 422 `invalid_role` → field `role`; 422 `reason_required` → field `reason`. 400 → `check`. 401 → `ended`. 403 → `no-access`. Each other answer → `not-created`.

`lib/form-token.server.ts`:

```ts
/** base64url(HMAC-SHA256(key = session token, 'staff-act:<id lower>:<action>[:<grant id lower>]')). */
export function staffTokenOf(
  sessionToken: string,
  accountId: string,
  action: StaffAction,
  grantId?: string,
): string;
export function staffTokenOk(
  sessionToken: string,
  accountId: string,
  action: StaffAction,
  grantId: string | undefined,
  given: unknown,
): boolean;
```

`staffTokenOk` is false for `revoke` with no `grantId` and for a `grantId` with another action.

`lib/admin-api.server.ts` (P11):

```ts
export function getStaffList(token: string, forward: Forward): Promise<Loaded<StaffAccountView[]>>; // GET /admin/v1/staff
export function getStaffAccount(
  token: string,
  forward: Forward,
  id: string,
): Promise<Loaded<StaffDetailAnswer>>; // bad STAFF_ID: not_found, no call
export function actStaff(
  token: string,
  forward: Forward & { origin: string | null },
  id: string,
  action: StaffAction,
  body: Record<string, string>,
  grantId?: string,
): Promise<ActAnswer>;
```

`actStaff` closed map: `disable` `POST /disable`; `enable` `POST /enable`; `role` `PUT /role`; `totp-reset` `POST /totp-reset`; `login-unlock` `POST /login-unlock`; `grant` `POST /permissions`; `revoke` `DELETE /permissions/<grantId lower>` with the JSON body. Base `/admin/v1/staff/<id lower>`. A bad ID, an unknown action, or a `revoke` with no `grantId` of the form `STAFF_ID` makes no call and gives `{ status: 404, body: null }`.

`lib/admin-api.client.ts`:

```ts
/** POST /admin/v1/staff. Returns only the 3 named fields of a 201 answer. */
export function createStaff(body: {
  email: string;
  name: string;
  role: string;
  reason: string;
}): Promise<Call<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }>>;
```

- [ ] **Step 1: Write the failing tests.** Each name starts with its ID.
  - `test/staff-text.test.ts`: **TC-R1-106-03** for each key of `PERMISSIONS`: `Object.hasOwn(PERMISSION_TEXT, code)`, the text is not empty and is not the code (`expect(text, code)`: the message names the code); no 2 texts are the same (the number of different texts is `Object.keys(PERMISSIONS).length`, not a fixed number: R1-105 adds codes); `Object.keys(PERMISSION_TEXT).sort()` equals `Object.keys(PERMISSIONS).sort()`. **TC-R1-106-04** `permissionText('test.no_text')`, `permissionText('toString')`, `permissionText('__proto__')` each return the code.
  - `test/staff-view.test.ts`:
    - **TC-R1-106-05** `grantableCodes('prb_user')` equals `['helpdesk.search', 'verification.work', 'document.check', 'interview.marks', 'payment.reconcile', 'caste_change.review', 'duplicate.review', 'duplicate.check']`; `vle_operator`: `['esahaj.kiosk']`; `super_admin`, `prb_admin`: `[]`; `duplicate.read` in no list; for each role and each code, membership equals "some probe scope gives `checkGrant(...) === null`".
    - **TC-R1-106-07** `staffRequest('grant', …)` for `verification.work`: no drive → `['drive_required']`; `KPC26` → `['drive_invalid']`; board of 33 characters and `B 1` → `['board_invalid']`; board `B1` with venue `V1` → `['board_and_venue']`; board of 32 characters → ok; board only → body `{ code, driveCode: 'kpc26', boardCode: 'B1', reason }` exactly (no `venueCode` key); empty board and venue → body with no `boardCode` and no `venueCode`. `duplicate.check` with a drive value → body has no `driveCode`.
    - **TC-R1-106-09 (query)** `filterStaff` for the 5 queries: all; PU1; PU1; PU1; `[]`; the order of the answer stays.
    - **TC-R1-106-10** `staffListQuery`: `role=boss`, `role=toString`, `state=deleted`, `role` 2 times, `x=1` give `{ error: true }`; `role=''` and `state=''` give `{ role: null, state: null }`. `STAFF_TEXT.badQuery` contains none of `boss`, `toString`, `deleted`.
    - **TC-R1-106-11** `searchStaff` for the 8 texts gives SA1; SA1; SA1; SA3; SA3 (the decomposed form U+09C7 U+09D7); none (`.*`); none; all.
    - **TC-R1-106-12 (count)** `usableSuperAdmins` at `NOW = Date.parse('2026-12-08T07:00:00.000Z')`: (a) 1; (b) 2; (c) 1; (d) end `NOW - 1` → 1; (e) end `NOW` → 1; (f) end `NOW + 1` → 2; (g) `totpEnabled: false` → 2.
    - **TC-R1-106-14** target SA1, `meId` the same ID in lower case and then in upper case: `disable`, `role`, `totp-reset`, `login-unlock`, `grant` are `{ offered: false, why: 'own_account' }`.
    - **TC-R1-106-15** target SA2: (a) usable, `otherUsableSuperAdmins: 0` → `disable` and `role` have `why: 'last_super_admin'`; (b) 1 → offered; (c) first password ended, 1 → offered.
    - **TC-R1-106-16** PU1 with 1 grant: `role` is `{ offered: false, why: 'grants_exist' }`; with no grant: offered, and `otherRoles('prb_user')` equals `['super_admin', 'prb_admin', 'vle_operator']`.
    - **TC-R1-106-17** (a) `no_second_factor`; (b) `{0,0}` → `no_login_lock`; (c) `{0,1}` and (d) `{1,0}` → `login-unlock` offered; (e) disabled → `enable` offered, `disable` `{ offered: false, why: null }`; (f) prb_admin → `grant` has `why: 'role_takes_no_grants'`.
    - **TC-R1-106-24 (map)** a table of the 13 codes with their action: `staffOutcome` gives the kind and the key of the rules above; each of the 13 results has a different text in `STAFF_TEXT.formErrors` or `STAFF_TEXT.refusals`; no text includes its server code; `no_change` gives `refused` for each of the 5 actions and never `notice`. `readStaffNotice`, `readStaffRefusal`, `readStaffFormErrors`: a key outside the list, or `notice` given 2 times, gives `undefined` or `[]`.
    - **TC-R1-106-25 (map)** 401 → `session-ended`; 403 → `no-access`; 404 `staff_not_found` → `not-found`, 404 `grant_not_found` → `permission-gone`; 409 with the code `x` → `failed`; 500 → `failed`; 503 → `failed`; `{ network: true }` → `failed`.
  - `test/form-token.test.ts`: **TC-R1-106-20** `staffTokenOk` is true only for the same session, account, action and grant; false for session `S2`, account `B`, `enable`, grant `G2`, `revoke` with no grant, `holdTokenOf(...)`, `formTokenOf(...)`, `''`, `undefined` and a `File`; the ID in upper case gives the same token.
  - `test/staff-api.test.ts` (pattern `test/hold-api.test.ts`): **TC-R1-106-23 (calls)** for each of the 7 actions with the ID in upper case: 1 `fetch` with the method and the path of the map, the ID in lower case, the header `origin` of the forward, `content-type: application/json` and the exact JSON body; `revoke` sends `DELETE` with the body `{"reason":…}`; a 204 answer gives `{ status: 204, body: null }`. A bad ID, `revoke` with no grant: no `fetch`, `{ status: 404, body: null }`. `getStaffAccount` with a bad ID: `not_found`, no `fetch`.
  - `test/staff-new.test.ts`: **TC-R1-106-26** the table of names, e-mails, roles and reasons of the test case: an error on the correct field for each bad value, none for the other values; 4 bad fields give 4 errors in the order name, e-mail, role, reason; for each name and e-mail, "has an error" equals "`normalizeStaffName` / `normalizeStaffEmail` throws" (the test imports them from `@prb/staff`; tests are outside the boundary check. If that entry does not load in this Vitest run, import `packages/staff/src/rules.ts` by its relative path). **TC-R1-106-27 (map)** `createOutcome` for the 11 answers: `created`; `maybe-exists` for 201 bad body (`{ status: 'error', http: 201 }`), `failed`, 500, 503; field `email` with `new.emailTaken`; field `role`; field `reason`; `check`; `ended`; `no-access`. No text of `STAFF_TEXT.new` has a placeholder for a form value.
  - `test/admin-api-client.test.ts` (`stubFetch`): **TC-R1-106-27 (client)** `createStaff` sends 1 `POST /admin/v1/staff` with the JSON body of the 4 fields; a 201 answer with an extra key returns only `id`, `initialPassword`, `firstPasswordExpiresAt`; a 201 answer with no `initialPassword` returns `{ status: 'error', http: 201 }`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/staff-text.test.ts test/staff-view.test.ts test/staff-new.test.ts test/staff-api.test.ts test/form-token.test.ts test/admin-api-client.test.ts`. Expected: FAIL (the modules and the exports do not exist).
- [ ] **Step 3: Commit** `test(red): TC-R1-106-03 to -05, -07, -09 to -12, -14 to -17, -20, -23 to -27`.
- [ ] **Step 4: Write the code** with the signatures and the rules above. `lib/staff-text.ts` has the full table "Texts".
- [ ] **Step 5: Run** `pnpm --filter console test` and `pnpm --filter console typecheck` and `pnpm --filter console lint`. Expected: PASS (`boundaries.test.ts` and `ui-boundary.test.ts` too).
- [ ] **Step 6: Commit** `feat(console): staff view functions, texts, form token and calls (R1-106)`.

---

### Task 3: The list `/staff` and the menu item

**Parallel:** with Tasks 4 and 5 (no shared file). After Task 2.

**Files:**

- Create: `app/staff/page.tsx`, `components/staff/StaffList.tsx` (`'use client'`), `components/staff/StaffFilterForm.tsx`
- Modify: `lib/navigation.ts` (:9-16, own commit), `test/navigation.test.ts`, `test/audit-view.test.ts` (TC-R1-28-63: the SA1 list only), `e2e/admin/drives-read.spec.ts` (:45-60)
- Test: `test/staff-list.test.tsx`

**Interfaces:**

- `StaffFilterForm({ role, state }: { role: string | null; state: string | null })`: `<form method="get" action="/staff">`, `SelectField` `role` (`Any role` + the 4 roles with `roleLabel`), `SelectField` `state` (`Any state`, `Active`, `Disabled`), a submit button `Apply the filters`, a link `Clear the filters` to `/staff`.
- `StaffList({ rows, total }: { rows: readonly StaffRow[]; total: number })`: after hydration, a search box (`type="search"`, no `name`, `autoComplete="off"`, label `searchLabel`) and a `role="status"` text `searchCount`; then `DataTable` with the caption `Staff accounts`, `stackOnPhone`, and the columns Name (a link to `row.href`, `lang={row.nameLang}`), E-mail, Role, State (a badge span with the word), Second factor, First password. The server HTML has all rows and no search box.
- The page: `staffListQuery(await searchParams)`; an error → `ErrorSummary` with `badQuery` and the filter form (P10). Else 1 cached `getStaffList` through `pageCall('/staff')` and `loadedValue`; `nowMs = Date.now()`; the warning `Notice tone="warning"` with the text of `listWarning(all, nowMs)` when it is not null (the full list, L7); `PageHeader` with the primary action link `New account` to `/staff/new`; no row after the filter → `EmptyState` with `emptyFiltered` and the link `clearFilters`.

- [ ] **Step 1: Write the failing tests.**
  - `test/staff-list.test.tsx` (`renderToStaticMarkup`):
    - **TC-R1-106-08** `StaffList` with `staffRows` of SA1, SA3, PA2 (pending), PU1 disabled, an account whose end is `NOW - 1`, and 2 rows with the same e-mail: each row has the name, the e-mail, `Super admin` / `PRB admin` / `PRB user`, `Active` or `Disabled`, `On` or `Off`, and `href="/staff/<id>"`; PA2 has `First password not changed yet`; the last account has `The first password ended at`; the cell of `সৌরভ পাল` has `lang="bn"`; the markup has no `grantId`, no permission code, and no ID outside an `href`; the 2 rows with the same e-mail show; the state and the second factor are words in the text, not only a class.
    - **TC-R1-106-09 (form)** `StaffFilterForm({ role: 'prb_user', state: 'disabled' })` has `method="get"`, the 2 options `selected`, and the link to `/staff`; the empty state has the link `Clear the filters`.
    - **TC-R1-106-12 (page)** `listWarning(all, nowMs)` of `lib/staff-view.ts` (a `page.tsx` cannot export it): the text `A publish of a drive needs 2 super admins` shows in (a), (c), (d), (e) and not in (b), (f), (g); in (h) the count uses the full list while the rows are filtered.
  - `test/navigation.test.ts`: add `'staff'` before `'audit'` in the `BUILT_FUNCTIONS` lists (:80, :192) and in the SA1 lists (:88, :114, :149, :200). The PA1, PU and VO lists stay. `test/audit-view.test.ts` (TC-R1-28-63, about :69-80): the same change in the SA1 list only.
  - `e2e/admin/drives-read.spec.ts` (TC-R1-29-72): for SA1 only, the count is 1 more and the texts have `Staff accounts` between `Held applications` and `Audit log`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/staff-list.test.tsx test/navigation.test.ts`. Expected: FAIL (no component; `BUILT_FUNCTIONS` has no `staff`).
- [ ] **Step 3: Commit** `test(red): TC-R1-106-08, -09, -12, menu item staff`.
- [ ] **Step 4: Write the page and the 2 components.** Run the unit tests of the list. Commit `feat(console): the list of the staff accounts (R1-106)`.
- [ ] **Step 5: Add `'staff'` before `'audit'` in `BUILT_FUNCTIONS`.** Run `pnpm --filter console test`. Expected: PASS (the test "each built function has a page" finds `app/staff/page.tsx`). Commit only this file: `feat(console): the menu item Staff accounts (R1-106)`.
- [ ] **Step 6: Run** `pnpm turbo run build --filter=console && pnpm --filter console test:e2e --project=admin drives-read`. Expected: PASS. Run it only when no other e2e run is active.

---

### Task 4: 1 account, the confirmation pages and the act route

**Parallel:** with Tasks 3 and 5. After Task 2.

**Files:**

- Create: `app/staff/[id]/page.tsx`, `app/staff/[id]/not-found.tsx`, `app/staff/[id]/[action]/page.tsx`, `app/staff/[id]/[action]/act/route.ts`, `components/staff/StaffDetail.tsx`, `StaffNotice.tsx` (`'use client'`, the pattern of `HoldNotice`: a focused `role="status"`), `StaffActionForm.tsx` (`'use client'`), `GrantCodeForm.tsx`
- Test: `test/staff-account.test.tsx`, `test/staff-act-route.test.ts`

**Interfaces:**

- `StaffDetail({ account, offers, nowMs }: { account: StaffDetailAnswer; offers: ReturnType<typeof staffActions>; nowMs: number })`: a `ReviewList` (name with `lang`, e-mail, role, state, second factor, first password, login lock with `STAFF_TEXT.lock`); a list of actions (an offered action is an `<a href={staffActionHref(id, action)}>`; an action with a `why` shows its text; `why: null` shows nothing; the text `why.own_account` shows 1 time); the permissions table (`permissionText`, `scopeText`, a link `<a href={staffActionHref(id, 'revoke', { grant })}>` with the text `revokeLink(text, scope)`), or `noPermissions`.
- `StaffActionForm({ url, token, action, account, errors, grant?, code?, fields?, drives? })`: `<form method="post" action={url}>` with the hidden `token` (and `grant`, `code`), the heading, the text `actions.<action>.effect(who)`, the fields of the action, a raw `textarea` `reason` (the pattern of `HoldDecisionForm.tsx:371-393`, with `reasonHint`), `ErrorSummary` for `errors`, 1 `SubmitOnceButton({ label, variant, submitted: once.submitted })` with `actions.<action>.button` (`const once = useSubmitOnce()`; `onSubmit` calls `once.guard(event)`; the pattern of `HoldDecisionForm`; without JavaScript it stays a plain POST form), and the link `Cancel` to `staffHref(id)`. `role`: a `SelectField` `role` with `otherRoles(account.role)`. `grant`: `SelectField` `drive` with the ready drives when `fields.drive`; `TextField` `board` and `venue` (optional) only when `fields.board` / `fields.venue`; `fields.drive` with no ready drive: the text `noReadyDrive` and no submit button.
- `GrantCodeForm({ id, codes }: { id: string; codes: readonly string[] })`: `<form method="get" action={staffActionHref(id, 'grant')}>`, a `SelectField` `code` (value the code, text `permissionText(code)`), a button `Continue`.
- `app/staff/[id]/page.tsx`: a bad `STAFF_ID` → `notFound()`; 1 cached `getStaffAccount`; `staffActions` with P4; `readStaffNotice`, `readStaffRefusal` (`StaffNotice` with the tone `success` or `warning`); a link back to `/staff`.
- `app/staff/[id]/[action]/page.tsx`: a bad ID or `!isStaffAction(action)` → `notFound()`. 1 cached `getStaffAccount`. An action that is not offered: the heading, the `why` text (or the notice-free text of `refusals` for `why: null`), a link to the account, **no form**. `revoke`: `grant` must be the `grantId` of a permission of the account, else `notFound()`. `grant` with no `code`: `GrantCodeForm` with `grantableCodes(role)`. `grant` with a `code` that is not in `grantableCodes(role)`: `GrantCodeForm` with the error `permission_unknown`. `grant` with a good code: `scopeFields(code)`; when `drive` is true, `getDashboardDrives` gives `drives[].driveCode`. The token is `staffTokenOf(call.token, id, action, grantId)`. The title starts with `Error: ` when `readStaffFormErrors` is not empty.
- `act/route.ts`, `POST(request: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }): Promise<Response>`. Copy the helpers `seeOther`, `plain`, `field`, `NO_ANSWER` of the hold route. Order:
  1. request ID; `STAFF_ID` and `isStaffAction` → else 404 (`error.notFoundTitle`).
  2. cookie and `TOKEN_PATTERN` → else 303 `endedPath(staffHref(id))`.
  3. `formData().catch(() => null)`; `grant = field(form, 'grant')` for `revoke`; `staffTokenOk(token, id, action, grantId, form?.get('token'))` → else 403 `plainPage` with `noAccess`.
  4. `staffRequest(action, fields)` → errors: 303 to `staffActionHref(id, action, { code, grant })` plus `error=<key>` for each error. No call.
  5. `actStaff(token, { ip, userAgent, requestId, origin: request.headers.get('origin') }, id, action, body, grantId)`.
  6. `staffOutcome`: `notice` → 303 `/staff/<id>?notice=<key>`; `form-error` → as step 4; `refused` → 303 `/staff/<id>?refusal=<key>`; `session-ended` → 303 `endedPath`; `no-access` → 403; `not-found` → 404 with `STAFF_TEXT.notFound`; `failed` → 503 for no answer, 502, 503, 504, else 500, with `actionFailedTitle`, `actionFailed` and the request ID.
     Each answer has `Cache-Control: no-store`. The handler logs nothing of the form. Only the fields of `staffRequest` go to the call.

- [ ] **Step 1: Write the failing tests.**
  - `test/staff-account.test.tsx` (`renderToStaticMarkup`):
    - **TC-R1-106-06** `StaffActionForm` for `grant` with the drives `kpc26`, `kpsi26`, `wbpc26`: `helpdesk.search` has `name="drive"` and no `name="board"`, no `name="venue"`; `verification.work` has the 3 fields; `interview.marks` has drive and venue, no board; `duplicate.check` has none of the 3. The select has exactly the 3 drive options. With `drives: []` and a code that needs a drive: the text `No drive is ready` and no `type="submit"`.
    - **TC-R1-106-13** PU1 active, second factor on, no grant, lock `{ lockedSeconds: 600, failures: 5 }`: links to `/staff/<id>/disable`, `/role`, `/totp-reset`, `/login-unlock`, `/grant`; no link to `/enable`; the texts `Login locked for 10 minutes. 5 failed tries.` and `This account has no permissions.`; the markup has no `<form` and no `<button`.
    - **TC-R1-106-14 (page)** the own account: no action link, and the text `Another super admin must make a change to it` 1 time.
    - **TC-R1-106-16 (page)**, **-17 (page)**: the `why` texts `Remove the permissions first`, `no second factor to reset`, `no login lock`, `gets no permissions of its own` show, and the action has no link; the role select of the role form has the 3 other roles and not `prb_user`.
    - **TC-R1-106-18** 4 grants: 4 rows with `Search for a candidate (helpdesk)` + `Drive kpsi26`; `Verify applications` + `Drive kpc26, board B1`; `Enter interview marks` + `Drive kpc26, venue V1`; `Work the duplicate-check queue` + `All drives`; 4 revoke links with 4 different texts, each with the permission and the scope.
    - **TC-R1-106-19** the form of each of the 7 actions for PU1: the markup has `MITA ROY` and her e-mail, the effect text (`disable` and `totp-reset`: `All sessions of this account end now`; `role`: `A change to VLE operator ends all sessions`), `name="reason"`, exactly 1 submit button with the button text, `href="/staff/<id>"` with `Cancel`, `method="post"`, `name="token"`. The view of an action that is not offered (disable of the own account) has no `<form` and has the `why` text.
    - **TC-R1-106-24 (page)** `StaffNotice` for each key of `STAFF_REFUSALS` and the form with each key of `STAFF_FORM_ERRORS`: the text of the key shows; a refusal never renders with the tone `success`.
  - `test/staff-act-route.test.ts` (the pattern of `test/hold-act-route.test.ts:10-65`; `vi.mock('../lib/admin-api.server.js', …)` with `actStaff: vi.fn()`; `params: Promise.resolve({ id, action })`):
    - **TC-R1-106-21** (a) no cookie and (b) a cookie of a bad form: 303, `location` is `/sign-in/ended?returnTo=${encodeURIComponent('/staff/<id>')}`; (c) the token of another session, (d) account, (e) action, (f) grant, (g) no body: 403 and the text `You do not have access to this page`; (h) the ID `x`, (i) the actions `delete` and `toString`: 404. `actStaff` has 0 calls in the 9 cases. Each answer has `cache-control: no-store`. This is the permission test of the route for a caller with no right (design §16).
    - **TC-R1-106-22** `disable` with the reasons: `''` and 3 spaces → 303 to `/staff/<id>/disable?error=reason_required`; 1001 code points → `…?error=reason_too_long`; 0 calls. 1 character, 1000 × `ক`, 1000 × an emoji: 1 call each with the full reason. No `location` of this test contains the reason text (`toBe(false)`).
    - **TC-R1-106-23 (route)** each of the 7 actions with the path ID in upper case, the reason `Order 12/2026: new duty` and an extra field `x=1`: `actStaff` has 1 call with exactly `(SESSION, FORWARD, <id lower>, action, body, grantId?)`; the body has no `x`, no `token`; `role`: `{ role: 'prb_admin', reason }`; `grant` for `verification.work`, `kpc26`, board `B1`, empty venue: `{ code, driveCode: 'kpc26', boardCode: 'B1', reason }`. The answers 200 / 201 / 204 give 303 to `/staff/<id lower>?notice=<key>` with the 7 keys of `STAFF_NOTICES`.
    - **TC-R1-106-24 (route)** the 13 codes: 303; the form errors go to `/staff/<id>/<action>?…error=<key>` (grant keeps `code=`, revoke keeps `grant=`), the refusals go to `/staff/<id>?refusal=<key>`; no `location` has `notice=`.
    - **TC-R1-106-25** 401 → 303 `/sign-in/ended?…`; 403 → 403; 404 `staff_not_found` → 404 with `Staff account not found`; (`revoke`) 404 `grant_not_found` → `?refusal=permission-gone`; 409 with the code `x` and 500 with the body `{"error":"x","stack":"at db"}` → 500; 503 and `{ network: true }` → 503. The pages of 500 and 503 have `Look at the account before you try again.` and the request ID, and do not include `stack` or `at db`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/staff-account.test.tsx test/staff-act-route.test.ts`. Expected: FAIL (the route and the components do not exist).
- [ ] **Step 3: Commit** `test(red): TC-R1-106-06, -13, -18, -19, -21 to -25`.
- [ ] **Step 4: Write the components, the 2 pages, `not-found.tsx` and the route.**
- [ ] **Step 5: Run** `pnpm --filter console test`, `typecheck`, `lint`. Expected: PASS; line coverage of `app/**/*.ts` and `lib/**/*.ts` is 80 % or more.
- [ ] **Step 6: Commit** `feat(console): 1 staff account, the confirmation pages and the act route (R1-106)`.

---

### Task 5: The new account `/staff/new`

**Parallel:** with Tasks 3 and 4. After Task 2. (The e2e tests of Task 6 need Task 1.)

**Files:**

- Create: `app/staff/new/page.tsx`, `components/staff/NewStaffForm.tsx` (`'use client'`)
- Test: `test/staff-new-form.test.tsx`

**Interfaces:**

- `NewStaffFields({ errors, busy }: { errors: FormErrors; busy: boolean })`: the fields `name` (`TextField`, `autoComplete="off"`), `email` (`TextField`, `type="email"`, `autoComplete="off"`), `role` (`SelectField`, the 4 roles), `reason` (textarea with `reasonHint`), the button `Make the account`.
- `CreatedPanel({ password, expiresAt, id, copy, onCopy, onAnother }: { password: string; expiresAt: string; id: string; copy: 'idle' | 'copied' | 'failed'; onCopy: () => void; onAnother: () => void })`: an `h2` `The account is made` with `tabIndex={-1}`; `Notice tone="warning"` with `new.warning`; the password in a `<code>` (selectable, wraps at 320 px); `new.ends(formatIst(expiresAt))`; a button `Copy the first password`; a `role="status"` text (`new.copied` or `new.copyFailed`); the links `Open the account` (`/staff/<id>`), `Open the list of staff accounts`, and the button `Make another account`.
- `NewStaffForm()`: the phase union `{ kind: 'form' } | { kind: 'created'; id: string; password: string; expiresAt: string } | { kind: 'maybe' } | { kind: 'left' }` in React state only. It renders only after hydration (P9, `useSyncExternalStore`). `<form method="post" noValidate>` with `preventDefault`; `useFormErrors()` (`run` blocks a second submit); `newStaffErrors` before the call; `createStaff`; `createOutcome`:
  - `created` → the phase `created`, focus on the heading. `maybe-exists` → the phase `maybe` (`Notice tone="warning"`, `new.maybeTitle`, `new.maybe`, the link `new.toList`). `field-error` → `errors.show`. `check`, `not-created` → an error at the top with the text. `ended` → `window.location.assign(endedPath('/staff/new'))`. `no-access` → the text `noAccess`.
  - `pagehide` → `flushSync(() => setPhase({ kind: 'left' }))`. `pageshow` with `event.persisted` → `window.location.reload()`. No click handler on the links of `CreatedPanel` (a Ctrl click opens a new tab and must not remove the password); `pagehide` clears the state. Call `errors.setBusy(false)` after each outcome except `ended`; `onAnother` calls `errors.clear()` and sets the phase `form`. No `pushState`, no `document.title` change, no `console.*`, no storage.
- `app/staff/new/page.tsx`: metadata `new.title`; `pageCall('/staff/new')` for the session check; `PageHeader` with `new.heading`; a link back to `/staff`; `<noscript>` with `Notice` `new.needsJs`; `<NewStaffForm />`.

- [ ] **Step 1: Write the failing tests** in `test/staff-new-form.test.tsx` (`renderToStaticMarkup`).
  - **TC-R1-106-28** `CreatedPanel` with a synthetic password `fake-first-password-01` and the ends `2026-12-11T07:00:00.000Z` and `2026-12-31T18:30:00.000Z`: the markup has `11 Dec 2026, 12:30:00 IST` and `1 Jan 2027, 00:00:00 IST`, the texts `The first password shows only now` and `in a safe way`, and the password exactly 1 time. `STAFF_TEXT.new.title` does not include the password (`toBe(false)`). The static markup of `NewStaffForm` (the server snapshot) has no `<form`, no `<input`, and does not include the password. `CreatedPanel` with `copy: 'failed'` has `copy it by hand` in an element with `role="status"`.
  - **TC-R1-106-26 (fields)** `NewStaffFields` with 4 errors: the 4 texts of `new.errors` show at their fields in the order name, e-mail, role, reason; the form has no `method="get"`.
  - A source check: `components/staff/NewStaffForm.tsx` has none of `localStorage`, `sessionStorage`, `document.cookie`, `console.`, `pushState`, `document.title`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/staff-new-form.test.tsx`. Expected: FAIL (no component).
- [ ] **Step 3: Commit** `test(red): TC-R1-106-28, TC-R1-106-26 (fields)`.
- [ ] **Step 4: Write the page and the component.**
- [ ] **Step 5: Run** `pnpm --filter console test`, `typecheck`, `lint`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(console): the new staff account with a first password that shows 1 time (R1-106)`.

---

### Task 6: The flows in the browser, accessibility and screenshots

**Parallel:** Steps 1 and 3 (write the tests, commit them red) run with Tasks 1 and 2, before the pages exist (lead decision: each e2e test is then red, because `/staff` gives 404). Steps 2, 4 and 5 run after Tasks 1, 3, 4 and 5, 1 e2e run at a time.

**Files:**

- Create: `apps/console/e2e/admin/staff-new.spec.ts` (-29, -30), `staff-flow.spec.ts` (-31, -33), `staff-nojs.spec.ts` (-32), `staff-access.spec.ts` (-34, -35), `staff-a11y.spec.ts` (-36, -37), `staff-shots.spec.ts` (-38), `docs/ux/screens/r1-106/README.md` and 24 pictures
- Modify: `e2e/admin/headers.spec.ts` (:40, add `/staff` and `/staff/new` to the path list)

Patterns: `import { expect, test } from './fixtures'`; `staffPage` of `holds-flow.spec.ts:19`; JavaScript off of `holds-keyboard.spec.ts:96-132`; secret checks of `first-sign-in.spec.ts:90-135, :196-237, :298-348`; `axeInEachDisplayOfView` of `a11y.spec.ts:33-52`; reflow of `a11y.spec.ts:196-221`; pictures of `orange-navy-shots.spec.ts`. `world.reset()` deletes the made accounts. Do not use `duplicateWorld` or `holdWorld` (their clock is fixed). Filter each audit check by its action (each page load writes `staff.read` or `staff.list_read`). Start states: revoke the seeded grants of PU4 and PU6 with SQL through `world.central` (the grant table of `packages/db/migrations/central/0009_staff_account.sql`), not through the console. A second login of the same account needs `control.clock(+60 s)` or shared cookies. Wrap a click that can come before hydration in `expect(async () => …).toPass()`.

- [ ] **Step 1: Write the tests.** 1 test with steps for each case.
  - **TC-R1-106-29** (`staff-new.spec.ts`): SA1 fills `/staff/new` with `সৌরভ পাল`, `new.one@prb.example.test`, PRB user, `REASON-SECRET-77`, and double-clicks `Make the account`. Record each URL (`framenavigated`, `request`), the `Referer` headers, `document.title`, the cookies, `localStorage`, `sessionStorage`, the console lines, `world.mLog()`, `world.consoleLog()`, `world.mRequests()`. Assert: the password shows 1 time with `IST` and the warning; exactly 1 request `POST /admin/v1/staff`, and its URL path is `/admin/v1/staff` (direct, not a console route); no request to a console route has the password in its body; for each record, `text.includes(FP)` and `text.includes('REASON-SECRET-77')` are `false` (the reason is only in the body of the 1 create request); with the clipboard permission the button puts the password into the clipboard and the status text is `The first password is in the clipboard.`; with `navigator.clipboard.writeText` made to reject, the status text is `The copy did not work. Select the password and copy it by hand.` and a selection of the `<code>` gives the password; after `page.reload()` the page does not include the password; a second account (through `Make another account`), then a click on `Open the list of staff accounts`, then `page.goBack()`: the page does not include the second password. Database: 1 account with the e-mail, `password_must_change` true; **audit:** exactly 1 `staff.create` row with the actor SA1, the role `super_admin`, the object type `staff_account`, the reason, the IP address, the device, the new value `{ email, name, role }`, and no password. Step 1 of the login with the new account and the password answers 200.
  - **TC-R1-106-30**: `page.route` on `POST /admin/v1/staff`: `route.fetch()` then `route.abort()`. Submit: `The account may exist` and the link; no password in the page. `/staff` shows the account. The route handler is removed; the same data again: the error `An active account has this e-mail address` at the e-mail field. Database: 1 account, 1 `staff.create` row.
  - **TC-R1-106-31** (`staff-flow.spec.ts`): PU4 with no grant, a session and 1 failed login. In the console with `Order 12/2026: new duty`: login-unlock, totp-reset, role to PRB admin, disable, enable. After each: the notice text of `STAFF_TEXT.notices` has the focus and the page shows the new state. **Audit:** exactly 1 row for each of `staff.login_unlock` (new value has `by: 'unlock'`), `staff.totp_reset`, `staff.role_change` (`prb_user` → `prb_admin`), `staff.disable` (`active` → `disabled`), `staff.enable` (`disabled` → `active`), each with the reason and the actor SA1. After totp-reset the old session of PU4 gets 401 from `/admin/v1/me`. The reason is in no recorded URL and in no log (`toBe(false)`).
  - **TC-R1-106-32** (`staff-nojs.spec.ts`, `javaScriptEnabled: false`): PU1 → `Give a permission` → select `Verify applications` → `Continue` → `kpc26`, board `B1`, empty reason → the error `Enter a reason` and the URL still has `code=verification.work`; then with the reason: the notice `The permission is given.`; database: 1 active grant `verification.work`, `kpc26`, `B1`; **audit:** 1 `staff.permission_grant` row with the code and the scope. The same grant again: `No change: the account already has this permission in this scope.`, no new row. Revoke `helpdesk.search`: `revoked_at` is set and the row stays; **audit:** 1 `staff.permission_revoke` row with the old value. `/staff?role=prb_user&state=active` shows only PRB users; the search box is absent. `/staff/new` shows `This page needs JavaScript` and has no form.
  - **TC-R1-106-33**: 2 contexts (SA1, SA2) open the disable page of PU1 and submit in `Promise.all`: 1 page shows `The account is disabled.`, the other `No change: the account is already disabled.`; 1 `staff.disable` row. SA1 has the role page of PU6 open; SA2 gives PU6 a grant; SA1 submits: `Remove the permissions first`; the role of PU6 is `prb_user`; 0 `staff.role_change` rows.
  - **TC-R1-106-34** (`staff-access.spec.ts`): (a) PA1, (b) PU1: no menu link `Staff accounts`; `/staff`, `/staff/new`, `/staff/<PU6>`, `/staff/<PU6>/disable` give 403 and the body has no name and no e-mail of PU6; the disable form of PU6 with `staffTokenOf(<own session>, <PU6>, 'disable')` gives 403; `POST /admin/v1/staff` gives 403. (c) no session: the pages go to `/sign-in?returnTo=…`; the form answers 303 to `/sign-in/ended?…`; the direct call gives 401. No new account, PU6 has no change, 0 audit rows of a change. SA1: `navLinks` has `Staff accounts` between `Held applications` and `Audit log`.
  - **TC-R1-106-35**: as SA1, the disable form of PU1 with: the token of SA2; the token for PU6; the token for `enable`; no token; a correct token and `Origin: https://evil.example.test`. 403 each. PU1 is active; 0 `staff.disable` rows.
  - **TC-R1-106-36** (`staff-a11y.spec.ts`): axe in Light, Dark and High contrast on `/staff`, `/staff/<PU1>`, the 2 grant steps, the disable page with `?error=reason_required`, `/staff/new` and the "created" screen (the theme as an attribute; then 1 click on the real theme button: the page loads again and the password is gone). Keyboard only: the disable of PU1 and the create. Assert: each control has a visible focus and a name; after an error the focus is on the error summary and its link moves the focus to the field; after an action the focus is on the notice; on the "created" screen the focus is on the heading, and the copy result is in a `role="status"` element.
  - **TC-R1-106-37**: an account with a name of 200 × `W`, an e-mail of 254 characters and 4 grants (made with SQL). At 375 and 320 px, on each page of -36: `document.documentElement.scrollWidth <= clientWidth`; the name, the e-mail and the first password show in full (no `text-overflow: ellipsis`, no clipped box).
  - **TC-R1-106-38** (`staff-shots.spec.ts`): open the list with the warning (SA1 alone), 1 account, the grant form, a confirmation page, `/staff/new` and the "created" screen, in Light and Dark at 1366 and 375 px. With `R1_106_SCREENS` set, write `docs/ux/screens/r1-106/<page>-<theme>-<width>.png` (24 files) with the password element in `mask`; with it not set, write no file. A repo check in the same spec: when the folder has pictures, `README.md` lists each file name.
- [ ] **Step 2: Run** `pnpm turbo run build --filter=console && pnpm --filter console test:e2e --project=admin staff-` (then `headers`). A test that fails shows a defect of Tasks 1 to 5 or of the test.
- [ ] **Step 3: Commit the tests before the pages exist:** `test(red): TC-R1-106-29 to -38`. A defect found later gets its own `fix(console): …` commit.
- [ ] **Step 4: Run all of `--project=admin`** and measure the added time. If the staff specs add more than about 4 minutes, tell the lead (the test designer proposes: -35 moves to the unit level, -38 opens no page when its setting is off). Do not delete or skip a test without the lead.
- [ ] **Step 5: Make the pictures:** `R1_106_SCREENS=1 pnpm --filter console test:e2e --project=admin staff-shots`. Write `docs/ux/screens/r1-106/README.md` in the form of `docs/ux/screens/r1-96/README.md`. Look at each picture: no first password shows. Commit `docs(ux): screenshots of the staff account pages (R1-106)`.

---

### Task 7: Documents, roadmap and pull request

**Parallel:** the README part can run with Task 6. The pull request comes last.

**Files:**

- Create: `packages/repo-tests/src/staff-console-docs.test.ts`
- Modify: `README.md` (:3141-3157 the staff API; :3271-3273 the forms that need JavaScript; the page table after the `/holds/…` row near :3301; the prose bullets near :3349), `ROADMAP.md` (:243, own commit)

- [ ] **Step 1: Write the failing test** `TC-R1-106-39 the README names the staff pages of the console and firstPasswordExpiresAt` (the pattern `sectionOf` of `hold-docs.test.ts`): `sectionOf('## The admin console')` contains `/staff`, `/staff/new`, `/staff/<id>`, a sentence with `first password` and `1 time`, and names `/staff/new` in the text of the forms that need JavaScript; `sectionOf('## Staff accounts')` contains `firstPasswordExpiresAt` 2 times or more (the reads and the 201 answer). The README still does not contain `/admin/v1/staff/:id/password-reset` (`staff-reset-docs.test.ts:66` stays green).
- [ ] **Step 2: Run** `pnpm --filter ./packages/repo-tests exec vitest run src/staff-console-docs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Commit** `test(red): TC-R1-106-39`.
- [ ] **Step 4: Change `README.md`:** the 3 page rows and the action pages; the bullet (the first password shows 1 time and is never stored by the console; the search runs in the browser; each change needs a reason and a confirmation page; works without JavaScript except `/staff/new`); the field in the API section. Run the test again: PASS. Run `pnpm format:check`. Commit `docs: the staff account pages of the console (R1-106)`.
- [ ] **Step 5: `ROADMAP.md` row R1-106** in its own commit: the state `review`, the link to this plan in place of the brief link, the pull request link in the last cell (`done` only after the merge). Commit `docs(roadmap): R1-106 in review`.
- [ ] **Step 6: Run the full checks:** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`. Then the item gate (`.claude/workflows/item-gate.js`). Push the branch. Open a **draft** pull request with the template: the 24 pictures, the list of the changed tests (`staff-admin.test.ts` keys, `navigation.test.ts`, `audit-view.test.ts`, `drives-read.spec.ts`, `headers.spec.ts`), the e2e time, and the owner questions below, each with options and a recommendation. Never merge.

## Check: each test case has an owner

| Task | Test cases                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-106-01, -02                                                                                 |
| 2    | -03, -04, -05, -07, -10, -11, -14, -15, -16, -17, -20, -27; parts of -09, -12, -23, -24, -25, -26 |
| 3    | -08, -09, -12                                                                                     |
| 4    | -06, -13, -18, -19, -21, -22, -23, -24, -25                                                       |
| 5    | -26 (fields), -28                                                                                 |
| 6    | -29, -30, -31, -32, -33, -34, -35, -36, -37, -38                                                  |
| 7    | -39                                                                                               |

Audit gate: -29 (create), -31 (login unlock, second factor reset, role, disable, enable), -32 (grant,
revoke). Permission gate: -21 (unit), -34 and -35 (e2e).

## Changes after the item gate

1. **Retry.** The admin group can answer 500 after a disable or a reset is saved, before the sessions
   end. A second send ends them (its 409 `no_change` comes after that). So the 2 confirmation pages
   keep their form, with a warning, when the change is already there, and the failure page says to
   send the form again. The account page still offers no link (L6).
2. **Removed permission.** 404 `grant_not_found` shows "No change: the account does not have this
   permission now." on the account page, not "Staff account not found".
3. **Line ends.** The reason goes to the admin group with LF, so the browser and the act route count
   the same number of characters.
4. **TC-R1-106-36** said that a theme change makes no reload. The theme button of the shell always
   loads the page again. The test case now says what occurs: the password is gone, as the warning says.

## Points for the owner (not design conflicts)

1. **L1 to L7 have no owner approval on record.** The pull request lists them.
2. **Brief question 1** (a wrong name or e-mail): (a) not in this item: disable the account and make
   a new one; (b) a change route. Recommendation: (a).
3. **Brief question 2** (a first password that ended): option (b) of the brief says that the e-mail
   address is in use after a disable. That is not correct: the unique index is only for active
   accounts (`0009_staff_account.sql:42`, test TC-R1-07-71), so disable + new account works today,
   and the list can show 1 e-mail address 2 times. Options: (a) a button "New first password"
   (needs a new route, a later item); (b) disable + new account (works now). Recommendation: (b)
   for the EFR go-live, (a) as a later item.
4. **Upper-case ID in the server (found by code reading, not tested).** `ParseUUIDPipe` accepts
   upper case, and `notSelf` compares texts. A direct call with the own ID in upper case seems to
   pass the own-account check. The console always sends lower case (P3). Options: (a) a small server
   repair item (lower case in the controller) with a failing test first; (b) no change.
   Recommendation: (a), outside this item.
5. **Second factor reset of a half-finished enrolment.** The server accepts it; the view says
   `totpEnabled: false`, so the page does not offer it (L6). Options: (a) keep; (b) a view field
   for "enrolment started". Recommendation: (a).
6. **Typed values after an error without JavaScript** are not kept (P6, the holds pattern), except
   the permission code. Options: (a) keep; (b) keep the drive and the board code in the query (they
   are codes, not personal data). Recommendation: (a) for this item.

## Design conflicts

None. The plan changes no decision of the design. The plan follows L1 to L7 with these notes: P8
uses the browser search that L5 permits; P4 gives the "last super admin" text without a second read.
