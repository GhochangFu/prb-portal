# R1-123 The CI Job `test (apps)` Runs in Parallel Parts Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Lead brief: [R1-123-ci-split-apps.brief.md](R1-123-ci-split-apps.brief.md). Test cases:
[R1-123-ci-split-apps.test-cases.md](R1-123-ci-split-apps.test-cases.md).

**Goal:** Run the API suite in 3 parallel parts beside `test (apps)`. Each test runs exactly 1 time,
each coverage limit is checked on the merged coverage, and each part ends in about 25 min or less.

**Architecture:** 3 new entries in the matrix of the job `test` (vitest `--shard`), and 1 new job
`test-merge` that merges the blob reports of the parts and checks the limits. No product code, no
data and no page changes, so there is no audit row and no permission test (see the test cases).

**Tech stack:** GitHub Actions, turbo, vitest 5.1.2 (`--shard`, the `blob` reporter,
`--merge-reports`), `packages/repo-tests`.

## Measurement

Green run 51573215436 on `main`. `test (apps)` took 38.9 min.

| What                                              | Time                                  |
| ------------------------------------------------- | ------------------------------------- |
| Parallel run of the group `apps`                  | 2088 s                                |
| API suite in that run (311 files, 1986 tests)     | 1725 s, alone for the last 26 min     |
| All other packages of the group                   | about 9 min                           |
| Timing runs: `otp`, `api`, `worker`, `@prb/rules` | 107 s, 41 s, 26 s, 3 s                |
| API test time in 3 vitest shards (4547 s for all) | 1445 s, 1620 s, 1481 s                |
| Estimate after the split                          | API parts 10 to 12 min, `apps` 12 min |

Local experiment (35 API files, vitest 5.1.2): a part checks the limits by itself and fails. With
the limits off in the part, `vitest run --merge-reports=<dir> --coverage` gives the same coverage as
the full run (37.68 % lines in the 2 runs) and checks all 4 limits (exit code 1 below a limit). The
merge takes 2 s and needs no database.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | **3 API parts.** The matrix gets `api-1`, `api-2`, `api-3` with the field `api: 1/3`, `2/3`, `3/3` and no `filter`. The group `apps` gets `--filter=!api` also, so a new package still goes to `apps`. Vitest makes the parts (`--shard`), not a list of files: a new test file goes into 1 part with no change of `ci.yml`. The field is not `shard`, so TC-R1-98-02 does not change.                                                                                                                                                                                                                                                                             |
| P2  | **A part does not check the limits.** New file `apps/api/vitest.part.config.ts`: it imports `vitest.config.ts` and changes only `coverage.thresholds` (none) and `coverage.reporter` (none). It copies no `include` and no `exclude`. New script `test:ci:part` (reporters `default`, `junit`, `blob`; the blob goes below `reports/`). `test:ci` and `test` keep all limits.                                                                                                                                                                                                                                                                                      |
| P3  | **A part builds, then runs its shard.** 1 step with `if: matrix.api` and `env: SHARD: ${{ matrix.api }}`: `pnpm turbo run build --filter=api...`, then `pnpm --filter api test:ci:part --shard="$SHARD"`. The artifact `test-reports-api-<i>` holds the junit report and the blob.                                                                                                                                                                                                                                                                                                                                                                                 |
| P4  | **New job `test-merge`** (`needs: test`, `if: ${{ !cancelled() }}`, no `continue-on-error`). It downloads `test-reports-api-*` (action pinned by commit SHA) and runs `packages/repo-tests/src/merge-parts.ts`. The script checks: the parts 1/n to n/n are there, each 1 time; no report is empty; each test file that vitest lists is in the junit reports exactly 1 time. Then it runs `vitest run --merge-reports=<dir> --coverage` in `apps/api`, with the limits of `vitest.config.ts`. A last step with `if: always()` fails if `needs.test.result` is not `success`. Thus a failed, stopped or timed-out part gives a red check, not only a skipped check. |
| P5  | **Timing runs.** `otp`, `worker` and `@prb/rules` stay in `apps`. The API timing run goes to `api-1`, as a step of its own after the part, because `api` is built there. It runs alone on the runner, as now.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P6  | **The limit stays 60 min.** The checks go from 19 to 23 (3 API parts and `test-merge`). `README.md` and the CI note in `ROADMAP.md` change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| P7  | **Each test file has 1 owner.** A new repository test proves that each `*.test.ts` and `*.test.tsx` file of each package is selected by exactly 1 vitest configuration that the CI runs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Review focus

- No limit is lost: the merge reads the thresholds, `include` and `exclude` of
  `vitest.config.ts`. `coverage-thresholds.test.ts` (TC-R1-16-64, TC-R1-22-89) does not change.
- The existing cases of `ci-workflow.test.ts` change only for the new names and steps. They do not
  become weaker.
- No retry, no `passWithNoTests`, no `allowOnly`, no new exclude, no `continue-on-error`.
- No test of another item changes. Slow tests go into the pull request only.

## Tasks

Each task: write the failing tests, run `pnpm --filter @prb/repo-tests test`, see them fail, commit
`test(red): ...`, write the code, run the command again, see them pass, commit and push.

- [x] **Task 1: `merge-parts.ts` and the part configuration.**
      Files: `packages/repo-tests/src/merge-parts.ts`, `merge-parts.test.ts`, a small sample
      package (2 test files, limits 80 % and 95 %) that the test writes below `reports/`,
      `apps/api/vitest.part.config.ts`, `apps/api/package.json`.
  - [x] Red: TC-R1-123-03 (the pure check of the part numbers: complete list passes; a missing
        part, a double part and a wrong n fail). TC-R1-123-04 (the real API test files and the
        same list with `test/new-sample.test.ts`: each file exactly 1 time, no empty part, no file
        of `test/timing/`). TC-R1-123-05 (the limits and the files that the merge uses:
        80, 95, 95, 95, `src/**/*.ts` without `src/main.ts`). TC-R1-123-06 and TC-R1-123-07 (the
        fixture: 2 real parts, each below 80 % alone; merged exactly 80 % passes, below 80 % fails
        with the limit and the value; a file at exactly 95 % passes, below 95 % fails with the
        file name). TC-R1-123-09 (a) to (d): each case fails with a message, exit code not 0.
        TC-R1-123-12, the part that reads the configurations and scripts.
  - [x] Green: the script with exported pure functions, the configuration, the script
        `test:ci:part`. Run 2 parts of the API suite on a computer and merge
        them, to prove the commands.
- [x] **Task 2: `ci.yml`, the job `test-merge`, `README.md`.**
      Files: `.github/workflows/ci.yml`, `packages/repo-tests/src/ci-workflow.test.ts`, a new
      test file for P7, `README.md`.
  - [x] Red: TC-R1-123-01 and TC-R1-123-02 (the function `selected` with `@prb/new-sample`: it is
        in `apps` only; `api` is in its 3 parts and in no other part). TC-R1-123-03 on the real
        matrix. TC-R1-123-04 for P7. TC-R1-123-08 (each package checks its limits 1 time; only
        `test:ci:part` has no limits; `test` has all). TC-R1-123-10 (each timing run in exactly 1
        part, a step of its own, after the run of that part). TC-R1-123-11 (`fail-fast: false`, no
        `continue-on-error`, no `|| true`, `needs`, the 2 `if` lines of `test-merge`).
        TC-R1-123-12 (limit 60 min or less, artifact name with `matrix.group`). TC-R1-123-13 (each
        check name, the number 23, no name of a check that does not exist). Change TC-R1-01-53,
        TC-R1-01-51 and TC-R1-05-55 (CI) only for the new groups and the new place of the API
        timing run.
  - [x] Green: the matrix, the steps, the job, the comment above the job `test`, the README
        (the 10 `test` jobs, `test-merge`, how the parts are made, 23 checks).
- [x] **Task 3: `ROADMAP.md`.** A late, small commit: the row R1-123 (keep the width of the other
      rows) and the CI note with the date, the times and the 23 checks. Only the lines of this item.
- [ ] **Task 4: item gate, CI and the draft pull request.** Run `.claude/workflows/item-gate.js`
      until it passes. All checks green on the head. TC-R1-123-14: compare the junit reports of
      run 51573215436 with the reports of the pull request: equal number of tests (1986 for the
      API), the new tests of this item counted apart, no test missing, double or skipped.
      TC-R1-123-15: the time of each job before and after, the total runner minutes, the slow
      tests. Owner questions with options and a recommendation.

## Risks and open points

- TC-R1-123-06 and TC-R1-123-07 use real vitest runs of a fixture, not hand-made reports, because
  vitest does the coverage check. If the exact 80 % and 95 % are not possible with a fixture, this
  goes to the lead as a design conflict.
- TC-R1-123-04 in a unit test: try `vitest list --filesOnly --shard=<i>/3` with the part
  configuration. If it needs a database, the unit test uses the pure function with sample parts,
  and the CI check of P4 proves the real parts.
- The merge needs the same checkout path in each job (GitHub runners give it). Prove on the first
  CI run that the merged value is equal to the value of run 51573215436.
- P7 can find a file of another item that no configuration selects. Do not change that file:
  report it to the lead.
- `test-merge` waits for the browser parts too, and it is red also when only a browser part fails.
- GitHub does not protect `main` (`delivery.md` §4), so no list of required checks needs a change.

## Design conflicts

None at this time.
