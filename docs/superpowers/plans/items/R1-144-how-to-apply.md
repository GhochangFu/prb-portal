# R1-144 "How to apply" page of each drive Implementation Plan

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are. Test cases: [R1-144-how-to-apply.test-cases.md](R1-144-how-to-apply.test-cases.md).

**Goal:** A public page for each drive that shows, screen by screen, how a candidate applies: real
pictures, a pointer that moves to each field, and a text for each field.

**Architecture:** A Playwright script makes 1 guide folder for each drive (`guide.json` and WebP pictures).
The portal reads the folder from `GUIDES_DIR` and makes the page on the server. The API adds the number of
the published version to its public answer, so that the page knows when a guide is old.

## Decisions of the owner (2026-12-29)

1. Real pictures, made by a script with an invented candidate.
2. A moving pointer and a marked field, with the text of the field beside it.
3. From the sign-up to the PDF, about 15 to 20 screens.
4. English first. On the Bengali route: the English guide with a short note in Bengali.
5. The first real drive is EFR Rifleman. Its files are not in git.

## Decisions of this plan

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | **Page:** `/drives/<code>/how-to-apply` and `/bn/...`. No session is read for its content. No guide, or a drive that is not published: the normal 404 page.                                                                                                                                                                                                                                            |
| P2  | **Pictures:** `/drives/<code>/how-to-apply/<file>`. The file name must be in the checked `guide.json` of a published drive. The name has a part of the hash of the picture, so a browser can keep it for 1 day.                                                                                                                                                                                        |
| P3  | **Setting:** `GUIDES_DIR`, an absolute path. Not set: no drive has a guide. The portal reads `<GUIDES_DIR>/<code>/guide.json` with a strict check, a size limit and no symbolic links. An error is the same as no guide, with 1 log line.                                                                                                                                                              |
| P4  | **Old guide:** `PublicAdvertisementFacts` gets `configVersion`. It is a number that is already in the draft of each candidate and has no private value. The page compares it with the version in the guide.                                                                                                                                                                                            |
| P5  | **Marks:** an SVG over the picture, with the same coordinates as the picture. The CSP refuses `style` attributes, but `x`, `y`, `width` and `height` of an SVG are not styles. So the server can place each mark with no script.                                                                                                                                                                       |
| P6  | **Player:** 1 client component, no library. The step in the middle of the window plays 1 time and stops at its last field. A pause of the visitor is for all steps. With `prefers-reduced-motion` nothing plays; previous and next still work, without a movement. The buttons show only when the script runs.                                                                                         |
| P7  | **2 sets of pictures**, 1280 px and 390 px. The page of the script gets the other width and a second picture. CSS shows 1 set; the other set is `loading="lazy"` and is not loaded.                                                                                                                                                                                                                    |
| P8  | **The script finds the fields on the page itself:** each control that shows, with its label, its help text and its box. It does not know the layout of a form. The values come from the names of the controls. A required control with no value stops the script with its name. A picture has at most 8 fields; a longer screen gives 2 steps, `(part 1 of 2)`. The preview and the submit are 1 step. |
| P9  | **Texts:** `guide/texts/general.json` for all drives (a sentence for each screen, each kind of control and some fields). 1 drive file (`--drive-file`) has the values of the invented candidate, the answers, and the sentences of that drive only.                                                                                                                                                    |
| P10 | **Safety of the script:** it works only on a local address or on https with `test` or `demo` in the host (the rule of R1-139), so nobody makes an invented application on the production site. The password is random and is not kept. A guard reads each page before its picture and stops at a code, a password or an Aadhaar number.                                                                |
| P11 | The Aadhaar step shows the empty box. The number is optional, and an invented number could be the number of a person.                                                                                                                                                                                                                                                                                  |
| P12 | **The PDF:** the script downloads the PDF of the invented application and draws page 1 with `pdfjs-dist`, which the tests use already.                                                                                                                                                                                                                                                                 |

## Tasks

- [x] **Task 1:** `configVersion` in the public answer (`packages/eligibility`, `apps/api`). TC 06, 07.
- [x] **Task 2:** the format, the reader, the setting and the picture route (`apps/portal/lib`). TC 01 to 05.
- [x] **Task 3:** the page, the player, the styles, the texts and the links. TC 08 to 12.
- [x] **Task 4:** the script (`apps/portal/guide`). TC 13 to 17, 24.
- [x] **Task 5:** the browser tests. TC 18 to 22.
- [x] **Task 6:** test server, README, runbook, go-live list, ROADMAP. TC 23.

Each task has its `test(red)` commit first.

## Change of the test cases during the build

The first pictures showed 2 things. With 6 fields in a picture, the guide had too many steps, so the limit
of TC-R1-144-16 and TC-R1-144-18 is now 8. The button "Submit" alone had no context, so it is in the step of
the preview, and TC-R1-144-18 has no step `submit`.
