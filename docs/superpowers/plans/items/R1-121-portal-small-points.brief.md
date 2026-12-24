# Lead brief: R1-121 and R1-95 Small points of the candidate portal

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-121-portal-small-points`, cut from `main` at `8bf87677`.
1 pull request for the 2 roadmap rows. Keep it small.

## Scope

1. **Edit dates** on the page "Application submitted" (owner answer Q2 of 2026-12-24, review of #140): when the drive has an edit window with
   at least 1 field, the page tells the dates in which some answers can still change, in the words of the preview page. A drive with no edit window,
   or with a window and no fields (the present EFR draft), shows nothing. The dates come from the server, from the drive version of the
   application.
2. **Closed drive:** the start page of a drive that is not open gets the link "See the advertisements" to the list of the drives (Q3).
3. **Long choice lists:** a field with 5 or more choices gets the full row of the form, so that the choices fit better (Q4). It is
   a layout rule for all forms: 1 rule in 1 place, not a rule for a field name. Check each present drive file at 375, 768 and 1366 px, and that a list
   of 4 or fewer choices does not change.
4. **Profile page:** the line "5 of 5 sections complete" shows only 1 time.
5. **R1-95:** the advertisements card shows the category EWS of the profile as `EWS` (owner answer Q8 a of 2026-12-22, review of #121).

## Rules

- English and Bengali for each new text, in `packages/ui/i18n`. Do not change `apps/portal/i18n/account.*.json`,
  `apps/portal/components/account` or `apps/portal/lib/account-api.*`: R1-116 changes them now.
- Use the present parts of `packages/ui` and the orange and navy look. WCAG 2.1 AA: the order of the page and the focus stay correct.
- No new database column and no migration. If point 1 needs one, stop and report.
- A present application, its PDF and the content hash of a drive file do not change.
- Do not name or commit the local test drives. Use the drives of the repository in the tests.
- Screenshots of each changed page: Light and Dark, 1366 and 375 px, before and after.

## Parallel items

These items run at the same time: R1-116 (lock of a candidate account, PR #142, merges first), R1-108 (drive editor), R1-123 (CI
split), R1-35 (security test) and R1-121 with R1-95 (small points of the portal).

- Do not write to the branch of another item, and do not change the files of its area.
- Shared files (`ROADMAP.md`, the README, the design document, the i18n files): change them late, in small, separate commits,
  and only in the lines of this item. In `ROADMAP.md` keep the width of the other rows.
- When the lead tells you that another item is merged, take `main` in with a merge commit.

## Process

- `docs/process/delivery.md`: test cases, then a short item plan, then a failing test commit (`test(red)`) before each code commit.
  Commit and push after each task, so that a stopped session loses no work.
- Item gate `.claude/workflows/item-gate.js` until it passes. All CI checks green on the head. Then a draft pull request
  with the gate result and the owner questions, each with options and a recommendation.
- Never push to `main`, never force-push, never merge. The lead session reviews, and the owner gives the merge word.
- Never put real contact data, codes, keys or candidate rows in the repository, a log line or the pull request.
- The lead sets the roadmap state `done`.
