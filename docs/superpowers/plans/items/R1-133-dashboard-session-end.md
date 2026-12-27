# R1-133 The End of the Session on the Dashboard Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases:
[R1-133-dashboard-session-end.test-cases.md](R1-133-dashboard-session-end.test-cases.md).

**Goal:** When the session of a staff member ends on the dashboard, the sign-in page always shows
the notice "session ended".

**Cause:** 2 parts of the page get 401 at the same time. The session warning goes to
`/sign-in/ended`, and that answer clears the cookie. The automatic refresh loads the page again. If
the cookie is already cleared, `proxy.ts` sees no session and opens the sign-in page with no notice.

The owner asked for the repair on 2026-12-27, after TC-R1-52-37 failed on `main`.

## Decisions

| ID  | Decision                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **1 address for the end of the session.** `DashboardLive` goes to `endedPath(...)`, as `SessionWarning` does. This address shows the notice with a cookie and with no cookie, so the order of the 2 parts is not important. |
| P2  | **`proxy.ts` does not change.** A visitor with no cookie had no session that ended, so the sign-in page has no notice for them.                                                                                             |
| P3  | **The test makes the order certain.** It removes the cookie before the automatic refresh. It has no retry and no longer time limit.                                                                                         |

## Tasks

- [x] **Task 1:** TC-R1-133-01 (red), then the repair in
      `apps/console/components/dashboard/DashboardLive.tsx`.
