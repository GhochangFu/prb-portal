# R1-132 Public list of the advertisements Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The menu item "Advertisements" opens a list with no log-in, and the home page has 1 notice
for each advertisement (owner message and picture of 2026-12-29).

## Decisions

| ID  | Decision                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | `/drives` with no session shows each published advertisement: open, coming, then closed. A session that ended gets the same list, not the log-in page.  |
| P2  | A candidate with a session keeps the list of R1-13 with the result of each rule.                                                                        |
| P3  | The data is the public answer of R1-103. No API change, no migration, no new text.                                                                      |
| P4  | Each link opens `/drives/<code>`. There is 1 page for each drive, and it always shows the newest published version.                                     |
| P5  | The home page has only the newest notice of each drive: "Applications are open", "A new version", "The last date is near" or "The edit window is open". |

## Test cases

| ID           | Level | Given                                       | Then                                                                                       |
| ------------ | ----- | ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| TC-R1-132-01 | unit  | A drive that is open and has a new version. | Only the newest notice.                                                                    |
| TC-R1-132-02 | unit  | The 4 drives at 2 times.                    | Open, coming, closed, each with the link of its page.                                      |
| TC-R1-132-03 | unit  | English and Bengali.                        | Name, number, date and fee; nothing of a candidate.                                        |
| TC-R1-132-04 | unit  | No data, and no advertisement.              | The text for each.                                                                         |
| TC-R1-132-05 | unit  | A session.                                  | The list of the candidate.                                                                 |
| TC-R1-132-06 | e2e   | A visitor uses the menu.                    | The list, then the advertisement; no accessibility fault; no scroll to the side at 390 px. |

Tests with older IDs that change: TC-R1-13-37 (now TC-R1-132-06), TC-R1-62-19, TC-R1-97-19,
TC-R1-97-22, TC-R1-97-31 to 33, TC-R1-97-36, TC-R1-97-42, TC-R1-97-75, TC-R1-97-98, TC-R1-103-26.
