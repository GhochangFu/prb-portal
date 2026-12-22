# R1-98 The Browser Tests Run in Parallel Parts in CI Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-98-e2e-parts.test-cases.md](R1-98-e2e-parts.test-cases.md).

**Goal:** Split the job `test (e2e)` into 4 parallel jobs. Each test runs exactly once, and no part
takes more than about 25 min.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **4 parts.** `e2e-pages` (the tests that need no Docker: `@prb/rules`, `@prb/drives` and the project `chromium` of the 3 apps), `e2e-portal-1` and `e2e-portal-2` (the projects `profile` and `account`), `e2e-console` (the project `admin`).                                  |
| P2  | **Playwright shards for the portal** (`--shard=1/2`, `--shard=2/2`), not a list of files: a new test file goes into a part without a change of the workflow. A shard has whole files, because no project is `fullyParallel`. For more parts, add a matrix entry and change `n`. |
| P3  | **The parts share no data.** Each part has its own runner, and the setup project starts new containers there. In a part, `world.reset()` makes the state E before each test, so a test does not need an earlier test.                                                           |
| P4  | **Same speed in a part.** The projects `profile` and `account` hold 1 lock (`world-lock.ts`), so they never ran at the same time. More workers do not help; more runners do.                                                                                                    |
| P5  | **The network rule stays** (TC-R1-01-97): on 1 runner, only 1 app starts containers, and the tests that need no Docker run on a runner that starts none during the tests.                                                                                                       |
| P6  | **The limit stays 60 min.** The groups `audit`, `db` and `apps` do not change.                                                                                                                                                                                                  |

## Tasks

- [x] **Task 1 (red):** the tests TC-R1-98-01 to TC-R1-98-06 and the changed tests of P1 in
      `packages/repo-tests/src`.
- [x] **Task 2 (green):** `ci.yml`: the matrix entries with `e2e` and `shard`, 1 step for the
      browser and 1 step for each kind of part. `README.md`, `ROADMAP.md` and the documents that
      give the number of the checks.
- [x] **Task 3:** the pull request with the test counts and the times (TC-R1-98-07).
