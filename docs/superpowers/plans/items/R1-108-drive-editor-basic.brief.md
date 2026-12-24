# Lead brief: R1-108 Drive editor, basic part

Date: 2026-12-23, updated on 2026-12-24. The owner gave the start word for this cloud session on 2026-12-24, with dynamic
workflows. Work on the branch `item/R1-108-drive-editor-basic`. It has `main` at `bd5c33ef` in it.

## Changes in `main` since the first text of this brief

- **R1-117:** the admin group of the API uses the login `prb_admin`, and the candidate group uses `prb_app`. Give the rights on
  the draft table only to `prb_admin`. `prb_app` gets no right on it. Extend the exact rights lists in
  `packages/db/test/admin-login.test.ts` and `packages/audit/test/with-audit.test.ts`; do not make them wider.
- **R1-107:** the master data pages (`apps/console/app/master-data/`, `apps/api/src/master-data/`) are an example of an editor
  with a reason, the audit log and a check against a parallel change.
- **R1-97:** the orange and navy look is complete. Use the present parts of `packages/ui`.
- The unit test limit of the console and the portal is 30 s. Keep each test small all the same.

## Goal

A super admin makes a new drive in the console: copies a drive, changes its basic data, enters the seat matrix, and
sends it to the 2-person publish that exists (R1-29). R1-30 is split: this item is the basic editor. R1-30 keeps the rules, the
form fields, the documents and the declarations. R1-109 has the print templates. **EFR does not wait for this item.**

## What exists

- A configuration is a file `drives/<driveCode>/v<version>.json` with test candidates and open points. `drive-config check` tests it.
  `drive-config record` (`packages/drive-config/src/record.ts`) writes it to `drive_config_version`, which never changes after that.
- `record` needs the migration login (`prb_owner`), because version 1 also makes the database of the drive. The API has only
  a read right on `drive_config_version`. **Do not give the API the migration login.**
- The console already compares versions, shows the test candidates and the seat matrix, and has prepare, approve,
  refuse, withdraw and publish. The menu key `seats` (`/seat-matrix`) has no page.

## Scope

1. **Draft of a configuration** in a new central table: made from a recorded version of any drive, changed as often as
   necessary, with the last writer and a check that 2 persons do not overwrite each other. Each save is in the audit log.
2. **Basic data:** drive code, names in English and Bengali, advertisement number, opening and closing time, edit window with the
   number of edits, age reference date, posts and fees.
3. **Seat matrix:** entry and the checks of R1-11, with the kinds and the English and Bengali names, and folded tables when a
   drive has more than about 5 posts (owner answers Q7 and Q8 of 2026-12-14).
4. **All other parts** (rules, fields, documents, declarations) come from the source version, are visible as read only, and do not
   change. The page says clearly that a technical person must change them until R1-30 is built.
5. **Check:** the same loader and the same runner as the command, with the errors beside the field in plain words.
6. **Test candidates:** `record` refuses a version without passed test candidates. A new date changes their results. Show for each
   one the old and the new result; the super admin accepts each change of an expected result with a reason.
7. **Record:** the super admin sends the checked draft. A separate process that is not reachable from the internet runs the present
   `recordPrepared` with its own login, and gives the result back to the page. The planner proposes this process and
   its rights; the security review checks it first.
8. **Download** of the 3 files in the exact format of `drives/`, so that the copy in git (design 8.3) stays possible.

## Points to take care of

- 1 set of rules: the editor calls the loader, the checks and the canonical text of `packages/drives`. No second copy.
- A version made in the console and the same content from a file have the same content hash. Test it.
- A published version never changes. A change after the opening is a new version with the corrigendum steps of R1-29. The
  page says that R1-54 (apply a corrigendum to the applications) is not built.
- The person who prepares cannot approve: the last writers of the draft count as the preparer too. Put this to the owner.
- Never put a real candidate into a test candidate.
- `drives/efr_rifleman_2027/` and the test drives are not in git. Use synthetic drives in the tests.

## Open owner questions (recommendation first)

1. A person who changed the draft approves it: (a) refused, each writer of the draft counts as preparer; (b) only the person who
   selects "Prepare" counts.
2. A PRB admin in the editor: (a) can read a draft; (b) can also write one, and a super admin sends it.
3. The copy in git: (a) the technical team adds the downloaded files; (b) no copy in git for a drive from the console (this changes
   design 8.3).

Build in 2 or more pull requests: first the draft, the basic data and the check; then the seat matrix, the test candidates and the
record process.

## Parallel items: do not hamper them

Three small items for the EFR go-live run at the same time. **They have priority and merge first.**

| Item   | Its area. Do not change these files.                                                                            | Migration |
| ------ | --------------------------------------------------------------------------------------------------------------- | --------- |
| R1-115 | `packages/contact-requests`, `apps/api/src/staff/admin`, `apps/api/src/contact-request`, contact change pages   | 0035      |
| R1-116 | `packages/accounts`, `apps/api/src/account`, `apps/api/src/contact-request`, the candidate pages of the console | 0036      |
| R1-120 | `apps/api/src/account/contact-change`                                                                           | none      |

- Your area: `packages/drive-config`, `apps/api/src/drive-publish` (and a new folder for the draft), `apps/console/app/drives`,
  `apps/console/app/seat-matrix`, and the new process for the record.
- Your central migration number is **0037** (then 0038). Until 0035 and 0036 are in `main`, the numbers have a gap on your branch.
  If the runner or a test refuses the gap, use the next free number and rename the file when you take `main` in.
- Shared files: `packages/staff/src/catalogue.ts` and its tests, `packages/ui/src/console/text.ts`, `apps/console/lib/navigation.ts`, the
  i18n files, the README, `ROADMAP.md`, the design document, and the lists of applied migrations in the tests. Change them late, in
  small, separate commits, and only in the lines of this item.
- When the lead tells you that one of the 3 items is merged, take `main` in with a merge commit.
- Do not change the format of a drive file or the result of the loader: the official EFR file is made by hand from the present
  format. Its content hash must stay the same.
- Do not write to the branch of another item.

## Dynamic workflow (owner decision of 2026-12-23)

The owner asked for dynamic workflows in cloud sessions. Use the Workflow tool, with fewer than 10 agents in
each run:

1. **Study and plan:** parallel readers of the code areas, then the test cases (TC-R1-108-nn), then the item plan, then 1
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
