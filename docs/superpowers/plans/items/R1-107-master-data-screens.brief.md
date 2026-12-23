# Lead brief: R1-107 Master data in the admin console

Date: 2026-12-23. The owner gave the start word on 2026-12-23. Work on the branch `item/R1-107-master-data-screens`, cut from `main` at
`f29167c7`.

## Goal

The areas (states, districts, subdivisions, commissionerates, police stations) change only with the command `masters load`
and a complete file now. The Board must be able to keep them in the console. The item also adds the railway
stations of R1-77.

## What exists

- Tables: `packages/db/migrations/central/0008_candidate_profile.sql`. A row has a code, an English name, a Bengali name and
  `active`. `prb_app` can only read them, and it has no right on `commissionerate`.
- The loader `packages/profile/src/masters/loader.ts` has the rules: a code and a parent never change, a row is never
  deleted, only made inactive, and each load has a reason and an audit record.

## Pull request 1: the areas

- Menu entry "Master data" (`/master-data`), a new permission `master.manage` (super admin only) and a read for the PRB admin.
- For each list: search, filter by parent and state, pages of rows, add a row, correct a name, make a row inactive or
  active again. Each change asks for a reason and goes to the audit log with the old and the new value.
- Use the rules of the loader from 1 place; do not write them again. Take the lock `MASTERS_LOCK` in the exclusive form.
- Give the write right through functions of the database or column grants, not a full `update` right on the tables. No
  `delete` right.
- **Before a row becomes inactive**, show where it is in use: the number of profiles (a count only, no candidate data), the
  child rows and the drive versions whose rules name the code (R1-87). A recorded drive version stays valid.
- An address that was saved stays as it is. The candidate must choose an active area only at the next change: check
  the present behaviour and keep it.
- **The file load and the console must work together.** The loader refuses a file that misses a row of the database
  (`master_row_missing`). So add an export in the exact format of the loader, and test the way export, load, no change.

## Pull request 2: the railway stations (R1-77)

A master list of stations for the 2 addresses of the profile, in place of the free text. **It needs a list from the owner or the
Board.** Do not take a list from the internet without the owner. Build the table, the screen and the search field with test
data. Keep the free text for a station that is not in the list until the owner decides.

## Lists that stay in the program

Religion, community, category, gender, marital status, education level and language are fixed lists in
`packages/profile/src/rules/codes.ts`. The rules of the drives, the seat matrix and the PDF use their codes. Do not move them in this
item. Write in the pull request, for each list, if its **names** can safely move to the console later, and why.

## Open owner questions (recommendation first)

1. Who changes the master data: (a) a super admin alone, with a reason and the audit log; (b) 2 persons, as for a drive.
2. A wrong parent, for example a police station in the wrong subdivision: (a) make the row inactive and add a new one;
   (b) allow the change of the parent.
3. Railway station that is not in the list: (a) the candidate can write it; (b) only the list.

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

1. **Study and plan:** parallel readers of the code areas, then the test cases (TC-R1-107-nn), then the item plan, then 1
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
