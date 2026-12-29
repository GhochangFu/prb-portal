# R1-150 The advertisement and the guide after the log-in Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-150-guide-links.test-cases.md](R1-150-guide-links.test-cases.md).

**Goal:** A logged-in candidate finds the advertisement and the guide "How to apply" (R1-144) of each
drive from 4 places: the list of the advertisements, the application form, My applications and the menu.

**Architecture:** Only pages of the portal change. Each page asks the present reader of the guides which
drives have a guide, on the server, and gives the answer to its components as plain values. No database,
no API contract, no drive file and no guide file changes.

## Decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **1 helper for lists:** `drivesWithGuide(codes)` in `lib/guides.server.ts`. It uses `loadGuide`, which keeps the checked guide in the memory and only looks at the state of the file, so a list does not read a guide again. It also makes sure that a damaged guide has no link: a check of only the file name would give a link to a 404 page.                           |
| P2  | **The card of the list:** the 2 links are tertiary buttons in the foot of the card, before the main button. So the candidate reads first, and the main button stays the last and the only strong control. The order of the page is the order on the screen. Each card now has a foot.                                                                                      |
| P3  | **The step of the guide** comes from the place in the form. `formStepId` makes the step ID from the section ID. The guide script and the portal use this 1 function, so the 2 cannot differ. No drive and no section is named in the code. The fixed steps (uploads, preview, submitted) are the fixed screens of each form.                                               |
| P4  | **The uploads step** of the form is 1 page, and the guide has a step for the photo, the signature and the documents. The link goes to the first of them that the guide has.                                                                                                                                                                                                |
| P5  | **A submitted application** has the same Help box, so its link goes to the step `submitted`. The edit page after the submit has no step in the guide: the link goes to the top.                                                                                                                                                                                            |
| P6  | **New tab only for the guide.** The old link `/help#how` stays in the same tab, as the 3 other links of the box.                                                                                                                                                                                                                                                           |
| P7  | **The list of the help page** uses `loadAdvertisements` (R1-132), the source that the guide page uses, so each link opens. No session goes into the request. With no answer (2 s at most) the page shows with no list. The order is that of the public list: open, then opens soon, the next last date first. The list is above the general steps, as the more exact help. |
| P8  | **Texts:** `guide.link`, `guide.for` and `home.open.see` exist. 1 new key: `side.newTab`. Its Bengali text is in the go-live list for the check of the Board.                                                                                                                                                                                                              |
| P9  | **The menu:** "How to apply" is after "Advertisements", as in the menu of a visitor. No menu item is marked on the help page, as before: the server does not see the part `#how` of the address.                                                                                                                                                                           |

## Tasks

- [ ] **Task 1:** the text, the menu and the Help box in `packages/ui`. TC 05, 06, 09, 12.
- [ ] **Task 2:** the helper and the step of the guide in `apps/portal/lib`. TC 03, 04.
- [ ] **Task 3:** the list, the form, My applications and the help page. TC 01 to 03, 05 to 08, 10, 11.
- [ ] **Task 4:** the browser tests. TC 13 to 17.
- [ ] **Task 5:** the roadmap, the go-live list, the item gate and the pull request.

Each task has its `test(red)` commit first.
