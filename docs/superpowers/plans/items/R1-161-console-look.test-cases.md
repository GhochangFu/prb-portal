# R1-161 New look of the admin console, pull request 1 (the frame): test cases

Item: **R1-161**. Design: §11.2, §14, §16. Brief: `R1-161-console-look.md`. Plan and owner answers:
`docs/design-system/samples/console-look/plan.md`.

The lists and the dashboard (pull request 2) and the detail pages and forms (pull request 3) are not in
this file.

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

## Tests of earlier items that change

- TC-R1-38-68 to TC-R1-38-71, TC-R1-38-75, TC-R1-38-76, TC-R1-38-88: the frame, the drawer and the font.
- TC-R1-58-09, TC-R1-58-10, TC-R1-96-34, TC-R1-96-39, TC-R1-96-41: the sizes and the colours.
- TC-R1-24-32, TC-R1-24-76, TC-R1-24-78 and the tests of the menu order: "Master data" is now in the
  group "Recruitment", after "Seat matrix".
