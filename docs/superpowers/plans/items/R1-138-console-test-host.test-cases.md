# R1-138 The host of the console server in the browser tests: test cases

Roadmap item: R1-138. Depends on R1-24 (admin console). This file is written in ASD-STE100
Simplified Technical English.

Source: the CI run 52057824937 (TC-R1-26-73 failed with `ECONNRESET`).

## Test cases

| ID           | Level | Given                                                       | When                                          | Then                                                                                                                                                                                                           |
| ------------ | ----- | ----------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-138-01 | e2e   | `PU1` is signed in and has no permission for the audit log. | `GET /audit-log`, then `GET /view/no-access`. | 403 with "You do not have access to this page" and `x-middleware-rewrite: /view/no-access`; 404 with `x-middleware-rewrite: /view`. The 2 values are paths with no origin, so Next.js makes no second request. |

The other 403 and 404 tests do not change. They pass also with the fault in most runs, so they do
not prove the repair. TC-R1-138-01 does.
