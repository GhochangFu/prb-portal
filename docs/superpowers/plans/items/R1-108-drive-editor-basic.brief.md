# Lead brief: R1-108 Drive editor, basic part

Date: 2026-12-23. The owner gave the start word on 2026-12-23. Work on the branch `item/R1-108-drive-editor-basic`, cut from `main` at
`f29167c7`.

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
