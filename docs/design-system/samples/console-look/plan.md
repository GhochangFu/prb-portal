# R1-161: plan of stage 2 (the build)

This file is written in ASD-STE100 Simplified Technical English.

The brief is [R1-161-console-look.md](../../../superpowers/plans/items/R1-161-console-look.md). The shapes and
the colours are in [reference.md](reference.md). The sample is [sample.html](sample.html): open it in a
browser, no network is necessary. The yellow bar at the top is only for the sample. It is not a part of the
console.

The owner answered the questions on 2026-12-31 (section 1). No code of stage 2 starts before the owner
confirms the sample.

## 1. The answers of the owner (2026-12-31)

| No. | Question                                  | Answer                                                              |
| --- | ----------------------------------------- | ------------------------------------------------------------------- |
| Q1  | Which colour set?                         | (a) Set 1, green with a graphite header                             |
| Q2  | The coloured bar with links to the groups | (b) Show the bar. The recommendation was no bar                     |
| Q3  | The size of the menu at the first visit   | (a) Full from 1200 px, small from 768 to 1199 px, a button on a phone |
| Q4  | The height of fields and buttons          | (a) 36 px on a desktop, 44 px on a phone                            |
| Q5  | The 9 filters of the audit log            | (a) All 9 visible, in 2 rows                                        |
| Q6  | The long version page                     | (a) 1 page with a list of its parts that stays visible              |
| Q7  | Long tables                               | (a) The table has its own scroll box, with a fixed heading          |

The options are in section 7. To see the sample with these answers, select "1 Green" and "Colour bar" in the
yellow bar.

## 2. What the sample changes from the reference

| Point | Reference | Sample | Cause |
| ----- | --------- | ------ | ----- |
| Focus ring, set 1 Light | `#00A651` | `#007C3C` | The first colour has 2.90:1 on the ground. The limit is 3:1 |
| Accent `#00A651`, set 1 Light | Also for edges | Only for decoration and the small bars of the dashboard | The same |
| State texts in Dark | Darker | `#F08A8A`, `#2CC79B`, `#4DB5EE` | The text must have 4.5:1 |
| Set 3 | No values | Orange `#C2560F` and `#F28C47`, navy `#13203B` and `#0B1426`, blue focus ring | Made from the colours of the candidate portal |
| Edge of a card | Only the double shadow | Also a line of 1 px | The shadow must not be the only edge |
| Smallest text | 10 or 11 px | 12 px, also with "A-" | The limit of the brief |
| Letter space of the group titles | 0.16em | 0.1em | "Candidate contact" stays on 1 line |

## 3. Pull request 1: tokens, frame and sign-in pages

**Result.** Each page has the new frame. The content of the other pages has the new colours and fonts, but
its old layout.

First: a file of test cases, `docs/superpowers/plans/items/R1-161-console-look.test-cases.md`. Then the
tests. Then the code.

| Files | Change |
| ----- | ------ |
| `packages/ui/src/styles/console.css` (new), `index.css` | The tokens of the chosen set for Light and Dark, and the rules of the frame. Each selector starts with `.rb-console`. High contrast keeps its present values |
| `packages/ui/src/styles/additions.css` | The old rules `.rb-console-*` move to the new file |
| `packages/ui/src/styles/fonts.css`, `assets/fonts/`, `scripts/copy-assets.mjs`, `src/testing/files.ts` | IBM Plex Sans and IBM Plex Mono with their licence (OFL). Bengali text keeps Noto Sans Bengali |
| `packages/ui/src/primitives/Icon.tsx` | New icons for the menu and the actions. The present 25 icons stay the same |
| `packages/ui/src/console/ConsoleShell.tsx`, `ConsoleSideNav.tsx`, `text.ts` | Header, menu with groups, footer. New texts: the group titles and the labels of the frame |
| `packages/ui/src/console/` (new files) | `GroupBar` (the coloured bar with links to the groups, answer Q2), `DisplayMenu` (text size and theme in 1 menu), `PageStrip` (breadcrumb, title, action), `navSize` (the cookie) |
| `packages/ui/src/fixtures/console.tsx`, `apps/ui-gallery` | Examples of the new parts |
| `apps/console/lib/navigation.ts` | The group of each item. The selected item is the longest link that starts the path. Thus 1 drive selects "Drive configuration", and `/contact-changes/requests` does not select "Contact changes" |
| `apps/console/app/layout.tsx`, `lib/shell-context.ts` | Read the cookie and give the frame its first size |
| `apps/console/app/display/route.ts` or a new route beside it | Set the cookie of the menu size. A POST from a form, with the closed list `full` and `small` |
| `apps/console/app/sign-in/`, `sign-out/`, `account/`, `components/sign-in/`, `components/session/` | The sign-in card and the pages of the session |
| `app/error.tsx`, `not-found.tsx`, `forbidden.tsx`, `global-error.tsx` | The new frame. `lib/status-page.ts` stays plain: it has no style on purpose |

"Payment reconciliation" goes in the group Applications and "Templates" in the group Candidate contact. They
have no page now, so the menu does not show them.

**Tests that change**

- `packages/ui/test/`: `console.test.tsx`, `console.events.test.tsx`, `styles.test.ts` (TC-R1-38-05 permits
  only 1 screen width for `.rb-console`), `static-rules.test.ts`, `tokens.test.ts`, `contrast.test.ts`,
  `fonts.test.ts` (8 font files and 3 licences now), `fixtures.test.ts`, `orange-navy.test.ts`,
  `portal-scope.test.ts`.
- `packages/repo-tests/src/cookie-source.test.ts`: the closed list of the files that set a cookie.
- `apps/console/test/`: `shell.test.tsx`, `session-shell.test.tsx`, `shell-context.test.ts`,
  `navigation.test.ts`, `display.test.ts`, `display-copy.test.ts`.
- `apps/console/e2e/`: `shell.spec.ts`, `home.spec.ts`, `sizes.spec.ts`, `fonts.spec.ts`,
  `orange-navy.spec.ts`, `security.spec.ts`, `baseline/r1-58-sizes.json`, and in `admin/`: `sizes.spec.ts`
  (TC-R1-58-09 needs controls of 48 px), `keyboard.spec.ts`, `a11y.spec.ts`, `session-pages.spec.ts`,
  `sign-in*.spec.ts`, `orange-navy-shots.spec.ts`.

**New tests**

- The contrast of each pair of the new tokens, in Light and Dark.
- A group with no visible item shows no title. Each page below a function selects the correct item.
- The cookie: `full`, `small`, no value, a wrong value, a very long value, 2 values.
- The coloured bar: a group with no visible item has no link, the group of the page is selected, and the bar
  has its own name for a screen reader.
- The menu with a keyboard, small and full; the drawer on a phone; Escape; the return of the focus.
- The same frame with no JavaScript.
- Each selector of `console.css` starts with `.rb-console`.

**Documents.** A new section in `docs/design-system/OWNER-DECISIONS.md` (it replaces O6 for the console; the
old lines stay, because `docs-r1-58.test.ts` and `docs-r1-96.test.ts` read them). A new row R1-161 in
`ROADMAP.md`, and R1-99 is marked as a part of it.

## 4. Pull request 2: list pages and dashboard

**Result.** The filters are in rows, the table is on the first screen, and each state is a badge.

| Files | Change |
| ----- | ------ |
| `packages/ui/src/console/` (new files) | `ConsoleTable` (scroll box, fixed heading, cards on a phone) and `FilterBar`. The shared `DataTable` does not change |
| `packages/ui/src/console/FigureRow.tsx` | The number cards |
| `app/dashboard/`, `components/dashboard/` | 3 number cards, 6 tables in a grid, the name of the drive |
| `app/drives/page.tsx`, `components/drives/`, `components/drive-drafts/` | The list of drives and the list of drafts |
| `app/duplicates/`, `app/holds/`, `app/helpdesk/`, `app/contact-changes/`, `app/messages/` and their components | Filter row, table, badges, row actions |
| `app/staff/`, `app/audit-log/`, `app/master-data/`, `app/seat-matrix/` and their components | The same |

**The name of the drive on the dashboard.** The answer of `GET /admin/v1/dashboard/drives` has only the code.
The answer of `GET /admin/v1/drives` has the names, and the console calls it now on another page. The
dashboard reads the 2 answers. If the second one refuses or fails, the dashboard shows the code as now. No
API and no permission changes.

**Tests that change**

- `apps/console/test/`: `dashboard-figures.test.tsx`, `drive-pages.test.tsx`, `drive-tables.test.tsx`,
  `duplicate-components.test.tsx`, `hold-components.test.tsx`, `helpdesk-components.test.tsx`,
  `contact-components.test.tsx`, `message-view.test.tsx`, `staff-list.test.tsx`, `audit-components.test.tsx`,
  `master-components.test.tsx`, `seat-matrix-table.test.tsx`.
- `apps/console/e2e/admin/`: the helper files `dashboard-pages.ts`, `staff-pages.ts`, `audit-pages.ts`,
  `helpdesk-pages.ts`, `duplicate-pages.ts`; `dashboard*.spec.ts`, `audit-list.spec.ts`,
  `duplicates-list.spec.ts`, `messages.spec.ts`, and the `*-a11y.spec.ts` and `*-shots.spec.ts` of these
  pages.

**New tests**

- The table starts on the first screen at 1440 x 900 on each list page.
- The page has no sideways scroll at 1440, 1024, 768, 390 and 320 px, also with "A+".
- The dashboard with the names, with no names, and with an error of the second answer.
- The filters work with no JavaScript, and an active filter is visible.

## 5. Pull request 3: detail pages, forms and version page

| Files | Change |
| ----- | ------ |
| `packages/ui/src/console/` (new files) | `PartsList` (the list of the parts of a page), `DetailCard`, `FormGrid` |
| `app/drives/[code]/` and below: versions, compare, re-check, publish | The version page with its list of parts. The files as buttons. Each confirm page stays |
| `components/drives/` (`TestCandidateTable`, `SeatMatrixTable`, `VersionFiles`), `components/official-pdf/` | Scroll boxes with a fixed heading |
| `app/drives/config-drafts/`, `components/drive-drafts/` | The forms of a draft and its seat matrix |
| The pages of 1 pair, 1 hold, 1 candidate, 1 contact change, 1 staff account, 1 audit event, 1 row of the master data | Cards in 2 columns where the content permits |
| The form pages (new staff account, contact change, master data) | Short fields side by side, in cards |

**Tests that change**

- `apps/console/test/`: `drive-pages.test.tsx`, `drive-tables.test.tsx`, `draft-pages.test.tsx`,
  `draft-send-pages.test.tsx`, `lock-components.test.tsx`, `staff-account.test.tsx`,
  `staff-new-form.test.tsx`, `official-pdf.test.tsx`, and the component tests of the pages above.
- `apps/console/e2e/admin/`: `drives-*.spec.ts`, `draft-*.spec.ts`, `duplicates-pair.spec.ts`,
  `holds-*.spec.ts`, `helpdesk-detail.spec.ts`, `contact-*.spec.ts`, `staff-new.spec.ts`,
  `master-forms.spec.ts`, `audit-detail.spec.ts`, `candidate-lock.spec.ts`, `lock-shots.spec.ts`.

**New tests**

- Each link of the list of parts goes to its part, and the fixed header does not cover the heading.
- Disable, discard, refuse and publish have the look of a dangerous or an important action.
- Each reason field and each confirm page of today is there.

## 6. Risks

| Risk | What we do |
| ---- | ---------- |
| The candidate portal changes, because `packages/ui` is shared | New rules only below `.rb-console`. New components for the console. The portal tests and screenshots must pass with no change to their files |
| The portal loads the new fonts | A browser gets a font only when a text uses it. A test makes sure that a portal page asks for no IBM Plex file |
| The page jumps when the menu gets its size | The server reads the cookie. With no cookie, CSS selects the size from the width of the screen, because the server does not know the width |
| A wrong value in the cookie | The closed list `full` and `small`. Each other value counts as no cookie |
| The Content-Security-Policy | No inline script or style without the nonce. The page sets no `style` attribute: the small bars of the dashboard are SVG with a width attribute |
| No JavaScript | The display menu is a `details` element with the present form. The menu button is a form. On a phone the menu opens in the page. The sample itself needs JavaScript, so this needs a test in stage 2 |
| A row action has the same short text many times | The visible text is short. The full name stays for a screen reader, for example "View the pair" and the number |
| Fixed parts cover the focus | `scroll-padding`, and a keyboard test on each long page |
| The coloured bar takes about 40 px and repeats the menu | It is low, and the skip link goes past it. The test "the table starts on the first screen" includes the bar |
| Large text ("A+") and small screens | The checks at 320 px and with "A+" are part of each pull request |
| Many browser tests change at the same time | The helper files change first. Each test keeps its check. No test is deleted |
| Between the pull requests the console has a mixed look | Each pull request works alone. The owner can go live after the third one |

## 7. The questions and their options

The answers are in section 1.

**Q1. Which colour set?** (Switch in the yellow bar.)

- (a) Set 1: green with a graphite header. **Recommended.** It is the first set of the reference, and staff
  see at once that they are not in the candidate portal.
- (b) Set 2: blue with a navy header.
- (c) Set 3: orange with a navy header, as the candidate portal.

**Q2. A coloured bar below the header, with links to the groups?** (Switch "Colour bar".)

- (a) No bar. **Recommended.** The bar repeats the menu and takes about 40 px of each page.
- (b) The bar.

**Q3. Which size has the menu at the first visit?** After that, the console keeps the choice of the person.

- (a) Full from 1200 px, small from 768 to 1199 px, and behind a button on a phone. **Recommended.** A
  laptop with a small screen keeps more space for the tables.
- (b) Always full from 768 px.
- (c) Always small.

**Q4. How high are the fields and buttons?**

- (a) 36 px on a desktop and 44 px on a phone. **Recommended.** More rows are on 1 screen.
- (b) 48 px on each screen, as now.

**Q5. How do we show the 9 filters of the audit log?**

- (a) All 9 in 2 rows; on a phone behind the button "Filters". **Recommended.** Each active filter is
  visible.
- (b) 1 row with the most used filters, and the others behind "More filters".

**Q6. How does the long version page work?**

- (a) 1 page. A list of its parts stays visible at the right, or as a row at the top on a small screen.
  **Recommended.** Search in the page and print find all parts, and it works with no JavaScript.
- (b) Tabs: 1 part at a time. The page is shorter, but a person can miss a part before the approval.

**Q7. How do long tables scroll?**

- (a) The table has its own scroll box, and its heading stays visible. On a phone the rows are cards.
  **Recommended.** The filters stay on the screen.
- (b) The page scrolls, and the table has no fixed heading on a narrow screen.
