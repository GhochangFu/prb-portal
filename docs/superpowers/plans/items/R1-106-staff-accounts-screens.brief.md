# Lead brief: R1-106 Staff accounts in the admin console

Date: 2026-12-23. The owner gave the start word on 2026-12-23. Work on the branch `item/R1-106-staff-accounts-screens`, cut from `main` at
`f29167c7`.

## Goal

The server part of the staff accounts is complete (R1-07, R1-46), but the console has no screen for it. A super admin
must be able to do all of it in the console. **It should be ready before the EFR go-live**, so keep the item small.

## What exists

- `apps/api/src/staff/admin/`: list, detail with the login lock, create, disable, enable, role, grant, revoke, reset of
  the second factor, login unlock. All need `staff.manage` (super admin only). Each change needs a reason.
- The menu key `staff` (`/staff`, "Staff accounts") is in `CONSOLE_FUNCTIONS` and `FUNCTION_RULE`. It is not in
  `BUILT_FUNCTIONS`, because there is no page.
- The roles, the permissions and their scopes are in `packages/staff/src/catalogue.ts`.

## Screens

1. **List** `/staff`: name, e-mail, role, state, second factor on or off, first password not changed yet. Filter by role and
   state, and a search by name or e-mail.
2. **New account** `/staff/new`: name, e-mail, role. The answer shows the first password **1 time only**, with a copy
   button, its end time and a clear warning. It never goes into a URL, a cookie, a log line or the browser storage, and
   a reload does not show it again.
3. **1 account** `/staff/[id]`: details, login lock, permissions, and the actions disable, enable, change role, reset the second
   factor and unlock the login. Each action asks for a reason and a confirmation.
4. **Permissions** of a PRB user or a VLE operator: choose a permission from the catalogue in plain words, then its scope (drive,
   and board or venue only when the catalogue has it). The form offers only what `checkGrant` accepts.

## Points to take care of

- The page offers no action that the server refuses: the own account, the last super admin, a role change with active
  grants. If the server refuses all the same, show the reason in plain words.
- Build the permission list from the catalogue, so that a new permission (R1-105 adds `candidate.contact_change`) shows
  with no change of the page. A test fails when a permission has no plain text.
- Tell the super admin when fewer than 2 super admins can log in: a drive needs 2 of them for the publish.
- Reuse the present form token, the server-side API client and the patterns of the pages of `drives` and `holds`.
- Do not change the server rules. If a rule is missing, put it to the owner.

## Open owner questions (recommendation first)

1. A wrong name or e-mail address of a staff account: (a) not in this item, disable it and make a new account; (b) add a
   change with a reason (needs a new route).
2. A first password that ended before the first login: (a) a button "New first password" with a reason (needs a new
   route); (b) disable the account and make a new one, but the e-mail address is in use then.

## Parallel items

These items run at the same time: R1-97 (draft #127), R1-105, R1-106, R1-107, R1-108. To avoid conflicts:

- Shared files are the console menu (`packages/ui/src/console/text.ts`, `apps/console/lib/navigation.ts`), the
  permission catalogue (`packages/staff/src/catalogue.ts`), the i18n files, `ROADMAP.md` and the design document. Change
  them in small, separate commits, and only in the lines of this item.
- Take the next free number of a central migration only when the pull request is ready. If another item merges
  first with the same number, take `main` in with a merge commit and rename the migration.
- Do not change files of the other items if there is another way.

## Dynamic workflow (owner decision of 2026-12-23)

The owner asked for dynamic workflows in cloud sessions. Use the Workflow tool, with fewer than 10 agents in
each run:

1. **Study and plan:** parallel readers of the code areas, then the test cases (TC-R1-106-nn), then the item plan, then 1
   critic that compares the plan with this brief and the design.
2. **Build:** the tasks of the plan with TDD. Tasks that change the same files run one after another. Each writer
   that works in parallel has its own worktree.
3. **Item gate:** `.claude/workflows/item-gate.js`, as `docs/process/delivery.md` says.

Commit and push after each task, so that a stopped session loses no work.

## Process

`docs/process/delivery.md`: a failing test commit before each code commit, all CI checks green, draft pull request with
screenshots (Light and Dark, 1366 and 375 px) and the owner questions, each with options and a recommendation.
WCAG 2.1 AA. The orange and navy look and the present parts of `packages/ui`. Never push to `main`, never
force-push, never merge.
