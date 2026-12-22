# R1-98 The browser tests run in parallel parts in CI: test cases

Roadmap item: R1-98. Depends on R1-01 (the CI and TC-R1-01-53, TC-R1-01-97). This file is written in
ASD-STE100 Simplified Technical English.

Source: the lead brief of 2026-12-22. The job `test (e2e)` took 39 to 47 min on `main`, and on
[#124](https://github.com/GhochangFu/prb-portal/pull/124) it was cancelled at its limit of 60 min
with no failed test. The browser tests must run in parallel parts, each test exactly once, and no
part takes more than about 25 min.

## Test cases

| ID          | Level | Given                                                  | When                                          | Then                                                                                                                                  |
| ----------- | ----- | ------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-98-01 | unit  | `ci.yml`                                               | Read the matrix of the job `test`.            | The parts are `e2e-pages`, `e2e-portal-1`, `e2e-portal-2`, `e2e-console`. `fail-fast` is `false`.                                     |
| TC-R1-98-02 | unit  | `ci.yml`                                               | Read the shards of the portal parts.          | The shards are 1/n to n/n, each 1 time, with n the number of portal parts. No other part has a shard.                                 |
| TC-R1-98-03 | unit  | `ci.yml` and the 3 Playwright configurations           | Collect the projects of each `test:e2e` line. | Each project with tests is in exactly 1 part. The setup and teardown projects are in no line: Playwright starts them as dependencies. |
| TC-R1-98-04 | unit  | `ci.yml`                                               | Read the steps of each part.                  | Chromium is installed before the tests, and each part builds the apps that it tests before their run.                                 |
| TC-R1-98-05 | unit  | The 3 Playwright configurations                        | Read the settings.                            | `retries` is 0, `forbidOnly` is `true`, and no project has `fullyParallel: true` (then a shard always has whole files).               |
| TC-R1-98-06 | unit  | `README.md`, `ci.yml`                                  | Compare the names of the checks.              | The README names each `test (...)` check and the number of all checks.                                                                |
| TC-R1-98-07 | CI    | The Playwright list and the CI run of the pull request | Add the tests of all parts.                   | The sum is the number of the old job, no test is in 2 parts, no test is skipped. The pull request has the numbers and the times.      |

TC-R1-01-53, TC-R1-01-97, TC-R1-09-71 and TC-R1-10-37 stay and change with the new steps.
TC-R1-98-07 is a check of the real run, not of a file: its result is in the pull request.
