# Lead brief: R1-123 Split the CI job `test (apps)`

Date: 2026-12-24. The owner gave the start word on 2026-12-24. Branch: `item/R1-123-ci-split-apps`, cut from `main` at `8bf87677`.

## Goal

`test (apps)` took 39 to 54 minutes on 2026-12-24, and 1 run on PR #143 reached the 60-minute limit. Split the job into parallel parts, so
that each part ends in about 25 minutes or less. Each test still runs exactly 1 time.

## What exists

- `.github/workflows/ci.yml`, job `test`, with the matrix `audit`, `db`, `apps` and 4 browser parts (R1-98). The group `apps` is
  each package that is not in `audit` or `db`, and then the timing tests, which run alone.
- `packages/repo-tests/src/ci-workflow.test.ts`, `coverage-thresholds.test.ts` and `test-summary.ts`; `docs/superpowers/plans/items/R1-98-e2e-parts.md`.
- `apps/api/vitest.config.ts`: more than 310 test files, a coverage limit of 80 % lines and 95 % for 3 files.

## Rules

1. Measure first: read the times in the junit reports of a green run on `main`. The API suite is probably most of the time.
2. No test is removed, skipped or weaker. A higher time limit alone is not a solution.
3. When the API suite runs in shards, 1 shard does not have the full coverage. Check the present limits on the merged coverage of
   all shards. A limit that is not checked any more is a fault.
4. The timing tests run alone on their runner, after the parallel run, as now.
5. A repository test proves that each package and each test file is in exactly 1 part, also a new package or file.
6. A failed or stopped part makes the pull request red.
7. Tell in the pull request: the time of each job before and after, the number of tests before and after (they must be equal), and
   the total runner minutes.
8. The number of checks changes (19 now). Change it in each document that names it, and tell the lead the new number.
9. Do not change a test of another item to make it faster. Report slow tests in the pull request.

Add the row R1-123 to `ROADMAP.md`.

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
