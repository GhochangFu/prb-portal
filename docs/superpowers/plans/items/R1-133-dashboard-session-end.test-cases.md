# R1-133 The end of the session on the dashboard: test cases

Roadmap item: R1-133. Depends on R1-52 (session warning of the console). This file is written in
ASD-STE100 Simplified Technical English.

Source: the CI run of #150 (TC-R1-52-33 failed) and the CI run 51985458252 (TC-R1-52-37 failed).

## Test cases

| ID           | Level | Given                                                                                             | When                                                | Then                                                                                                                              |
| ------------ | ----- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-133-01 | e2e   | `PA1` is signed in, and `/dashboard?drive=kpsi26` is open. The session cookie is already cleared. | The automatic refresh runs after 60 s and gets 401. | The URL is `/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended`, and the page shows the notice "session ended". |

TC-R1-24-27, TC-R1-52-33 and TC-R1-52-37 do not change. They pass also with the fault in most runs,
so they do not prove the repair. TC-R1-133-01 does.
