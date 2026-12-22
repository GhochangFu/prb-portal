# R1-101 Late close event of the Modal and ports of the test containers: test cases

Roadmap item: R1-101. Depends on R1-01 (test containers) and R1-52 (session warning of the console).
This file is written in ASD-STE100 Simplified Technical English.

Source: the CI runs 50460139930, 50857810062 and 51084995699 (TC-R1-52-31 failed) and 51095717515 (a
container did not get its port), and the owner decision of 2026-12-22.

## Test cases

| ID                 | Level | Given                                                     | When                                                      | Then                                                                                                                        |
| ------------------ | ----- | --------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-101-01       | e2e   | UI gallery, `modal?host=keep`; the dialog is open.        | The host closes it and opens it again in 1 task, 3 times. | The `close` event comes while the dialog is open again (each time). The host gets no `onClose` call. The dialog stays open. |
| TC-R1-101-02       | e2e   | As TC-R1-101-01.                                          | Press Escape 2 times.                                     | The browser sends `cancel`, `cancel`, `close`. The host gets a call for each. It keeps `open`, so the dialog shows again.   |
| TC-R1-101-03       | e2e   | As TC-R1-101-01, after 1 close and open in 1 task.        | Press Escape 2 times.                                     | As TC-R1-101-02: the late event of the own close does not hide a close by the browser.                                      |
| TC-R1-52-31 (unit) | unit  | A `Modal` in jsdom with a `close` event that comes later. | The host closes and opens it before the event comes.      | No `onClose` call. A close by the browser after that calls `onClose` 1 time.                                                |
| TC-R1-01-102 (a)   | unit  | `freePort()` of `@prb/testing`.                           | Call it 20 times.                                         | Each port is from 20000 to 32767, and a TCP server can use it.                                                              |
| TC-R1-01-102 (b)   | unit  | A TCP server on a port of the range.                      | `freePort()` looks at that port first.                    | It gives another port.                                                                                                      |
| TC-R1-01-102 (c)   | unit  | A port that `freePort()` gave; no server uses it.         | `freePort()` looks at that port first.                    | It gives another port.                                                                                                      |
| TC-R1-01-102 (d)   | unit  | A port that `freePort()` gave to another process.         | `freePort()` looks at that port first.                    | It gives another port.                                                                                                      |
| TC-R1-01-103       | unit  | The TypeScript files of the apps and the packages.        | Look for a function `freePort`.                           | Only `packages/testing/src/free-port.ts` has one.                                                                           |

TC-R1-52-31 (e2e, `apps/console/e2e/admin/session-warning.spec.ts`) does not change. It passes also
with the fault in most runs, so it does not prove the repair. TC-R1-101-01 does.
