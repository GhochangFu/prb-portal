# R1-35 Security test: item plan

**Goal:** A matrix with 1 row for each legacy problem and each rule of design §16, a proof for each row, and 1 report.

**Architecture:** The present tests prove most rows, so this item adds only the missing proofs. The tests go into new files, because
R1-116 and R1-108 change the present route tests. The walks over the routes read the routes from the running app: a route that a
later item adds is tested with no change here.

**Tech Stack:** Vitest with PostgreSQL and Redis, Playwright, the source tests of `@prb/repo-tests`.

## Global constraints

- Only the local test stack. No live or legacy server.
- No change of a file that a parallel item changes. No migration.
- A serious finding stops the item and goes to the user only.

## Tasks

| Task | Test cases                               | Files                                                                                                             |
| ---- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-35-01 to -09                       | `apps/api/test/security-routes.test.ts`, `security-answers.test.ts`, `security-input.test.ts`                     |
| 2    | TC-R1-35-10 to -12                       | `apps/api/test/security-other-candidate.test.ts`, `security-files.test.ts`                                        |
| 3    | TC-R1-35-13, -14 (repair: no-store)      | `apps/otp/test/otp-security.test.ts`; `packages/http/src/no-store.ts`, `apps/otp/src/app.factory.ts`              |
| 4    | TC-R1-35-15 (repair: 4 DTO files)        | `apps/api/test/security-reason.test.ts`; the DTO files of the duplicates, holds, staff accounts, drive versions   |
| 5    | TC-R1-35-16, -17 (repair: settings)      | the settings tests of each loader; `packages/config/src/index.ts` and the loaders; `packages/files/src/config.ts` |
| 6    | TC-R1-35-18 (repair: logger)             | `packages/http/test/error-detail.test.ts`; `packages/http/src/logger.ts`                                          |
| 7    | TC-R1-35-19 to -29                       | new files of `packages/repo-tests/src`; `images.test.ts` for TC-R1-35-26                                          |
| 8    | TC-R1-35-30, -31                         | `packages/db/test/security-rights.test.ts`                                                                        |
| 9    | TC-R1-35-32, -33 (repair: portal header) | `apps/portal/e2e/security.spec.ts`, `apps/console/e2e/security.spec.ts`; `apps/portal/next.config.ts`             |
| 10   | TC-R1-35-34                              | unit tests beside the 2 parsers                                                                                   |
| 11   | —                                        | `docs/security/2026-12-r1-35-security-test.md`, README, proposed rows of `ROADMAP.md`                             |

Each repair has 1 `test(red)` commit and then its own `fix` commit. Then the item gate, the CI and a draft pull request.
