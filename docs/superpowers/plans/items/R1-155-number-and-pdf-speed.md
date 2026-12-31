# R1-155 Application number of 7 digits, and the final PDF at once

This file is written in ASD-STE100 Simplified Technical English. Test cases:
[R1-155-number-and-pdf-speed.test-cases.md](R1-155-number-and-pdf-speed.test-cases.md).

**Goal:** each application number of a drive has the same length, and the final PDF comes some seconds
after the submit.

## The cause of the slow PDF (measured on the test server, 2026-12-31)

- The final PDF came 9 to 50 seconds after the submit (12 applications), because only the sweep of 60
  seconds started it. The draft PDF has its own job and came in 2 seconds (1 measurement).
- The test server (2 vCPU, t3a.large) renders about 1 page set per second with a synthetic page of the same
  size: 1.4 per second with 1 at a time, 1.0 per second with 2 at a time.
- The busiest hour of the old portal had 10,970 form starts, about 3 per second. If each one has a draft and
  a final PDF, that is about 6 PDFs per second. The number of workers for production comes from a load test.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The sequence has 7 digits (owner, 2026-12-30): `ER270000018`. Stored numbers do not change. The staff search already takes both lengths.                                                                                                                                                                          |
| P2  | After the commit, the submit adds the job `application-pdf` with the ID and the options of the sweep, so there is never a second job. The add has a limit of 2 seconds and never stops the submit. The sweep stays as the safety net, and it stays the only trigger of the messages and of the PDF after an edit. |
| P3  | 1 worker renders 2 PDFs at a time. A waiting draft goes first, because the candidate waits for it on the page. After 3 drafts in a row a waiting final PDF has its turn: its job holds a transaction, and the job of the SMS uses the same queue.                                                                 |
| P4  | The worker takes 4 draft jobs at a time, not 2, so the next draft is ready when a place is free. The renders stay at 2.                                                                                                                                                                                           |
| P5  | The text "The portal makes the form in about a minute after you submit." stays: at a high load it is still true.                                                                                                                                                                                                  |

## Tasks

- [x] **Task 1:** the number. TC 01, 02.
- [x] **Task 2:** the job of the submit. TC 03, 04, 08.
- [x] **Task 3:** the turns of the renders. TC 05 to 07.
- [x] **Task 4:** README, roadmap, pull request.
