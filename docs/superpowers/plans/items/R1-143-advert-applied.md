# R1-143 An advertisement shows the application of the candidate Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-143-advert-applied.test-cases.md](R1-143-advert-applied.test-cases.md).

**Goal:** A candidate who has an application in a drive must not see "Start application" for it
(owner request of 2026-12-29, from the test server).

**Cause:** The answer of `GET /candidate/v1/drives` comes from the profile and the dates only. The
page did not read the applications of the candidate.

## Decisions

| ID  | Decision                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **No API change.** The portal joins the drive list with `GET /candidate/v1/applications`, as the dashboard does.                                                                                                  |
| P2  | **A sent application** shows its state, its number, the last date and "View the application". The fee, the category and the rules do not show: they come from the profile of today, not from the application.     |
| P3  | **A draft** shows its state, the rules and "Continue the application".                                                                                                                                            |
| P4  | **The link** of a submitted application opens its confirmation. Each other state (for example held or cancelled) opens My applications.                                                                           |
| P5  | **A failed request** for the applications does not close the page: it shows "Start application" and writes 1 log line. The apply page opens the application that exists, so a second application is not possible. |
| P6  | **The page of 1 advertisement** (R1-103) has the same rule. A visitor with no session starts no request for applications.                                                                                         |

The list of the applications is the candidate summary. After a submit it can be some seconds old, as
on My applications.

## Tasks

- [x] **Task 1 (red):** `apps/portal/test/applied-drive.test.ts`.
- [x] **Task 2 (green):** `own-application.ts`, `ApplicationNumber.tsx`, `DriveCard`, `DrivesScreen`,
      `AdvertScreen` and the page of the advertisement.
- [x] **Task 3:** the browser test, the documents and the pull request.
