# R1-161 New look of the admin console: test cases

Item: **R1-161**. Design: §11.2, §14, §16. Brief: `R1-161-console-look.md`. Plan and owner answers:
`docs/design-system/samples/console-look/plan.md`.

TC-R1-161-01 to -16 are for pull request 1 (the frame). TC-R1-161-17 to -28 are for pull request 2 (the
lists and the dashboard). The detail pages and forms (pull request 3) are not in this file.

## How to read this file

- "Q1" to "Q7" are the owner answers in the plan.
- "The console" is each page of `apps/console`. "The portal" is `apps/portal`.
- "Small", "full" and "drawer" are the 3 forms of the side menu.
- The tests of the earlier items that name the old frame change to the new frame. No test is removed.

## Styles

| ID           | Case                                                         | Result                                                                                                    |
| ------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| TC-R1-161-01 | Read each selector of `console.css` and of the shared styles | Each selector of `console.css` has `.rb-console`; the shared styles have none                             |
| TC-R1-161-02 | The contrast of each pair of the tokens, in Light and Dark   | Text 4.5:1, edges, icons and focus ring 3:1; High contrast has no new colour                              |
| TC-R1-161-03 | The fonts of the console                                     | 4 files and 2 licences from the same site; the portal does not get them                                   |
| TC-R1-161-04 | The 15 new icons                                             | Each has its own shape and takes the colour of the text                                                   |
| TC-R1-161-05 | The sizes of the text                                        | No text is below 12 px. The text size setting changes each text; the smallest text stays at 12 px at 90 % |
| TC-R1-161-06 | The height of fields and buttons (Q4)                        | 36 px on a desktop, 44 px on a phone                                                                      |

## Side menu, coloured bar and page strip

| ID           | Case                                                                        | Result                                                                            |
| ------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| TC-R1-161-07 | The width of the screen with no choice (Q3)                                 | Full from 1200 px, small from 768 to 1199 px; a choice wins                       |
| TC-R1-161-08 | A staff member has no function of a group                                   | The menu has no title and the bar has no link for that group                      |
| TC-R1-161-09 | Press "Make the menu small", then "Show the full menu"                      | The menu changes with no new page; the focus goes to the other button             |
| TC-R1-161-10 | Pointer or focus on an icon of the small menu, then Escape                  | The name shows beside the icon, nothing cuts it, Escape hides it                  |
| TC-R1-161-11 | Open "Display settings", then Escape, or press outside                      | It closes; after Escape the focus is on its button                                |
| TC-R1-161-12 | Open a page below a function, for example `/contact-changes/requests/7`     | The menu selects the function with the longest path that fits; `aria-current`     |
| TC-R1-161-13 | The page strip                                                              | Breadcrumb, 1 `h1`, at most 1 main action; the function is a link on a page below |
| TC-R1-161-14 | The cookie with `full`, `small`, no value, a wrong value, a very long value | Only `full` and `small` count; the route goes back only to a path of this site    |
| TC-R1-161-15 | The page with no JavaScript                                                 | The menu, the display settings and the 2 size buttons work as forms and links     |
| TC-R1-161-16 | Sign in, make the menu small, open an other page                            | The menu stays small; a half-filled form of the page stays                        |

## Lists and dashboard

"Each list page" is: drives, drafts, seat matrix, duplicates, holds, helpdesk search, contact changes,
contact change requests, messages, staff accounts, audit log and 1 list of the master data.

| ID           | Case                                                        | Result                                                                                                           |
| ------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| TC-R1-161-17 | A table of a list (Q7)                                      | A named box that takes the focus; the heading stays when the box scrolls; the last column of actions stays       |
| TC-R1-161-18 | A table of a list on a phone (Q7)                           | Each row is a card, each value has the name of its column, and the table keeps its roles                         |
| TC-R1-161-19 | The link of a row                                           | A short visible text; the full name for a screen reader. A text that does not fit the full name throws           |
| TC-R1-161-20 | A state of a row                                            | A badge with a word and a tone: the colour is never the only sign                                                |
| TC-R1-161-21 | The filters on a desktop (Q5)                               | All filters show, the 9 filters of the audit log in 2 rows at 1440 px; no button "Filters"                       |
| TC-R1-161-22 | The filters on a phone (Q5)                                 | They are behind the button "Filters", which shows how many are in use; a filter with an error stays open         |
| TC-R1-161-23 | The filters with no JavaScript, at 1440 px and at 390 px    | The filters show and work, and a filter in use shows its value                                                   |
| TC-R1-161-24 | Each list page at 1440 x 900                                | The table starts on the first screen                                                                             |
| TC-R1-161-25 | Each list page at 1440, 1024, 768, 390, 320 px, also "A+"   | No sideways scroll of the page                                                                                   |
| TC-R1-161-26 | The dashboard with the names of the drives                  | The name shows beside the code, with `lang="bn"` for the Bengali name                                            |
| TC-R1-161-27 | The dashboard: no name, an error, or no right to the drives | The code shows as before. With no right, the console does not ask                                                |
| TC-R1-161-28 | The tables of the dashboard                                 | A bar for each count, hidden for a screen reader, with no `style` attribute; with 0 applications there is no bar |
| TC-R1-161-29 | The filters at 1024 px, small and full menu, also "A+"      | No field is too narrow, the buttons are in 1 row, with no empty space above them                                 |
| TC-R1-161-30 | A field for a date and time in Dark and in High contrast    | The calendar button is light                                                                                     |

## Detail pages, forms and version page

| ID           | Case                                                 | Result                                                                                                                                                                                            |
| ------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-161-31 | `DetailCard`                                         | A section with the name of its heading, its values, then its content; a card with no title is not a region                                                                                        |
| TC-R1-161-32 | `DetailGrid` and `FormGrid`                          | Cards side by side, and fields side by side                                                                                                                                                       |
| TC-R1-161-33 | `PartsList` (Q6)                                     | A named list of links to the cards, before the content; 2 parts with 1 id throw                                                                                                                   |
| TC-R1-161-34 | The files of the console                             | No page uses `DataTable` or `ReviewList`                                                                                                                                                          |
| TC-R1-161-35 | The confirm pages and the forms with a reason        | Each of them stays, with its field for the reason                                                                                                                                                 |
| TC-R1-161-36 | The files of a version                               | 3 links that look like buttons                                                                                                                                                                    |
| TC-R1-161-37 | Each detail page and each form page                  | Each part is in a card, the cards do not touch, a link to an action looks like a button, only the column heading stays in a box, no sideways scroll at 1440, 1024, 768, 390 and 320 px, also "A+" |
| TC-R1-161-38 | The page of a version (Q6)                           | Each card has its link, the header does not hide a heading, the list stays visible from 768 px, no link is outside the screen, and it works with no JavaScript                                    |
| TC-R1-161-39 | The fields of a form (Q4)                            | Short fields side by side and 36 px high on a desktop; 1 below the other and 44 px on a phone                                                                                                     |
| TC-R1-161-40 | An action that disables, locks, refuses or withdraws | A red button in a card with a red edge, with the field for the reason                                                                                                                             |

## Tests of earlier items that change

- TC-R1-38-68 to TC-R1-38-71, TC-R1-38-75, TC-R1-38-76, TC-R1-38-88: the frame, the drawer and the font.
- TC-R1-58-09, TC-R1-58-10, TC-R1-96-34, TC-R1-96-39, TC-R1-96-41: the sizes and the colours.
- TC-R1-24-32, TC-R1-24-76, TC-R1-24-78 and the tests of the menu order: "Master data" is now in the
  group "Recruitment", after "Seat matrix".
- The helpers `eventLinks`, `queueRows` and `resultRows`: a row link now has a hidden part, so the helpers
  read the text with single spaces.
- TC-R1-107-60 reads the link of a row with single spaces. TC-R1-107-64 opens the filters on a phone
  before it checks the labels.
- TC-R1-38-74 and TC-R1-58-43: the gallery has 1 more fixture (`console-list`).
- TC-R1-29-71, -73, -75, -77, -78, -89, -94, -95, TC-R1-56-16, TC-R1-11-41, -42, TC-R1-89-22 and -23: the
  helpers that read a table also read the rows of `ConsoleTable`, which have attributes.
- TC-R1-108-118: the link of a file is now a button, so the test reads its address and its text.
- TC-R1-29-77 and -86: the helper `control` does not read the list of the parts, which has a link with the
  name of the card.
- TC-R1-108-59, TC-R1-108-88 and TC-R1-55-15: a link that starts an action has the classes of a button.
