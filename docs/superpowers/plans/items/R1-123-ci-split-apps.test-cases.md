# R1-123 The CI job `test (apps)` runs in parallel parts: test cases

Roadmap item: R1-123. Depends on R1-01 (the CI) and R1-98 (the browser parts). This file is written
in ASD-STE100 Simplified Technical English.

Source: the [lead brief](R1-123-ci-split-apps.brief.md) of 2026-12-24, its goal and its rules 1 to 9.
The job `test (apps)` took 39 to 54 min, and 1 run reached the limit of 60 min. It must run in
parallel parts of about 25 min or less, and each test must run exactly 1 time.

The item changes no product code, no data and no page. So there is no case for a permission, an audit
row, Bengali text or a legacy problem.

"Part" is 1 job of the matrix of `test`. "Split package" is a package whose test files run in more
than 1 part (the API suite, if the measured times confirm it). "Merged coverage" is the coverage of
all parts of a split package together. "Coverage check" is the step that compares it with the limits.

## Test cases

| ID           | Source                 | Level | Given                                                                                                                     | When                                                   | Then                                                                                                                                                                                                                                                                     |
| ------------ | ---------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TC-R1-123-01 | Rule 5                 | unit  | `ci.yml` and each package with a `test:ci` script                                                                         | Collect the packages of each part.                     | Each package that is not split is in exactly 1 part. Each split package is in all of its own parts and in no other part. No part names a package that does not exist.                                                                                                    |
| TC-R1-123-02 | Rule 5, new package    | unit  | The package list of TC-R1-123-01 and 1 more name, `@prb/new-sample`, that `ci.yml` does not name                          | Collect the packages of each part.                     | `@prb/new-sample` is in exactly 1 part, with no change of `ci.yml`.                                                                                                                                                                                                      |
| TC-R1-123-03 | Rule 5                 | unit  | `ci.yml`, a split package with n parts                                                                                    | Read the part numbers.                                 | The parts are 1/n to n/n, each 1 time, and n is the number of the parts in the matrix. A list with a missing part, a double part or a wrong n does not pass the same check.                                                                                              |
| TC-R1-123-04 | Rule 5, new file       | unit  | The real test files of each split package, and the same list with 1 more file, `test/new-sample.test.ts`                  | Collect the test files of each part.                   | The parts together have each file of the list exactly 1 time, also the new file. No part is empty. The files of `test/timing/` are in no part of the parallel run.                                                                                                       |
| TC-R1-123-05 | Rule 3                 | unit  | The vitest configuration of each split package                                                                            | Read the coverage limits that the coverage check uses. | They are the limits of today. For `apps/api`: 80 % lines for the package, and 95 % lines for `application-submit.service.ts`, `application.store.ts` and `application-edit.service.ts`. The files that count are the same: `src/**/*.ts` without `src/main.ts`.          |
| TC-R1-123-06 | Rule 3                 | unit  | Sample reports of 2 parts. Each part alone covers less than 80 % of the lines. Merged: (a) exactly 80 %, (b) below 80 %   | Run the coverage check.                                | (a) It passes: a part alone does not fail for its low coverage. (b) It fails with an exit code that is not 0, and the message has the limit and the measured value.                                                                                                      |
| TC-R1-123-07 | Rule 3                 | unit  | Sample reports with 80 % or more for the package. A file with its own limit has merged: (a) exactly 95 %, (b) below 95 %  | Run the coverage check.                                | (a) It passes. (b) It fails with an exit code that is not 0, and the message has the name of the file.                                                                                                                                                                   |
| TC-R1-123-08 | Rule 3                 | unit  | `ci.yml` and the `test:ci` scripts                                                                                        | Find where the limits of each package are checked.     | Each package has its limits checked exactly 1 time: a package that is not split in its own run, a split package on the merged coverage. A run that does not check its limits is only allowed for a part of a split package. `pnpm test` on a computer checks all limits. |
| TC-R1-123-09 | Rules 3 and 6          | unit  | The reports of n parts, then: (a) 1 report is missing, (b) 1 part is there 2 times, (c) 1 report is empty, (d) no reports | Run the coverage check.                                | In each of the 4 cases it fails with an exit code that is not 0, and the message tells the fault, also when the remaining coverage is above the limits.                                                                                                                  |
| TC-R1-123-10 | Rule 4                 | unit  | `ci.yml` and the packages with a `test:timing:ci` script (`otp`, `api`, `worker`, `@prb/rules`)                           | Read the steps of each part.                           | Each timing run is in exactly 1 part. It is a step of its own, after the parallel run of that part, and no other test runs at the same time on that runner.                                                                                                              |
| TC-R1-123-11 | Rule 6                 | unit  | `ci.yml`                                                                                                                  | Read the jobs of the tests and of the coverage check.  | `fail-fast` is `false`. No job or step has `continue-on-error`, and no test command hides its exit code. When a part fails, stops or is cancelled, at least 1 check of the pull request is red. A skipped coverage check does not count as passed.                       |
| TC-R1-123-12 | Rule 2                 | unit  | `ci.yml`, the vitest configurations and the `test:ci` scripts                                                             | Read the settings.                                     | No retry, no `passWithNoTests`, no `allowOnly` and no new exclude of a test file. The time limit of the job `test` is not more than 60 min. Each part keeps its reports under its own artifact name, so no part overwrites the report of another part.                   |
| TC-R1-123-13 | Rule 8                 | unit  | `README.md`, `ci.yml`                                                                                                     | Compare the names and the number of the checks.        | The README names each `test (...)` check, tells how the parts are made, and has the number of all checks that `ci.yml` gives. It has no name of a check that does not exist.                                                                                             |
| TC-R1-123-14 | Goal, rules 1, 2 and 7 | CI    | The junit reports of a green run on `main` before the change, and of the green run of the pull request                    | Compare the lists of the tests.                        | The number of tests is equal, without the new tests of this item, which are counted apart. No test is missing, in 2 parts or skipped.                                                                                                                                    |
| TC-R1-123-15 | Goal, rules 1, 7 and 9 | CI    | The same 2 runs                                                                                                           | Read the time of each job.                             | Each part that replaces `test (apps)` takes about 25 min or less. The pull request has the time of each job before and after, the total runner minutes, and the slow tests. No test of another item is changed.                                                          |

TC-R1-123-14 and TC-R1-123-15 are checks of the real run, not of a file: their results are in the pull
request.

## Existing cases that stay

These cases stay. They can change only for the new names and steps of the parts, and they must not
become weaker.

- `ci-workflow.test.ts`: TC-R1-01-40, TC-R1-01-51, TC-R1-01-52, TC-R1-01-53, TC-R1-05-55 (CI),
  TC-R1-05-78 and TC-R1-06-126 (at most 4 package tasks at the same time). TC-R1-01-97, TC-R1-01-100
  and TC-R1-98-01 to TC-R1-98-06 stay for the browser parts. If the browser parts are the only parts
  with a shard in TC-R1-98-02, that line changes to allow the parts of a split package.
- `coverage-thresholds.test.ts`: TC-R1-16-64 and TC-R1-22-89, with no change of a limit or a file.

A document that is a record of an earlier item (its plan, brief or test cases) keeps the old number
of checks. TC-R1-123-13 is for the documents that tell the present state.
