# R1-36 Audit acceptance test: item plan

**Goal:** One test suite that runs each function and direct SQL, and shows that each one is in the audit log.

**Architecture:** A catalog has 1 entry for each function: the actions that it writes and the tables that it changes, or the reason
why it writes no event. A recorder listens to each HTTP answer of the apps under test (the `http.server.response.finish` channel of
Node.js) and keeps the route and the request ID. The audit rows have the same request ID, so the suite links each real request to
its rows and compares them with the catalog. The flows are the present test worlds of `apps/api/test`.

**Tech Stack:** Vitest with PostgreSQL, Redis and the test file store.

## Global constraints

- No change of the product code and no migration. A miss of the audit log is an owner question, not a repair.
- The suite reads the audit log only through the read functions of the audit log view and the login of the admin group.
- The routes come from the running apps, the tables from the catalogue of PostgreSQL: a later item cannot forget the catalog.

## Tasks

| Task | Test cases                     | Files in `apps/api/test`                                                                                               |
| ---- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-36-01 to -03 (red first) | `audit-acceptance-routes.test.ts`, `audit-acceptance-catalog.ts`                                                       |
| 2    | TC-R1-36-04 to -06             | `audit-acceptance-world.ts` (the recorder), `audit-acceptance-account.test.ts`, `-contact`, `-profile`, `-application` |
| 3    | TC-R1-36-07 to -10             | `audit-acceptance-staff.test.ts`, `-drives`, `-console`, `-duplicates`, `-helpdesk`, `-dashboard`, `-view`             |
| 4    | TC-R1-36-11, -12               | `audit-acceptance-jobs.test.ts`, `-recorder`, `-commands`                                                              |
| 5    | TC-R1-36-13 to -16             | `audit-acceptance-sql.test.ts`, `-tables`                                                                              |
| 6    | —                              | `docs/reviews/2026-12-r1-36-audit-acceptance.md` (the matrix, the misses, the owner questions), README, ROADMAP        |

Then the item gate, the CI and a draft pull request with the owner questions.
