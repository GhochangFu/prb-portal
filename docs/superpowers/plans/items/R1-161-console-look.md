# R1-161: a new look and layout for the admin console (brief)

This file is written in ASD-STE100 Simplified Technical English.

**Request (owner, 2026-12-31).** The admin console gets its own modern design. It does not have to follow
the structure or the rules of the candidate portal. The frame, the menus, the cards and the colours follow
the design system of another product of the owner. The values are in
[reference.md](../../../design-system/samples/console-look/reference.md). Do not name that product in this
repository or in a pull request.

This request replaces decision O6 of 2026-12-22 for the console ("the console uses the same tokens; its
layout does not change"). It also takes over R1-99.

## Order of the work: sample first

1. **Stage 1, the sample.** Make 1 HTML file that opens offline and a short plan. Push them and stop. The
   owner looks at the sample and chooses. Write no console code before the owner confirms.
2. **Stage 2, the build.** After the owner confirms, in 3 pull requests:
   - PR 1: the console tokens, the frame (header, side menu, page strip, footer), the sign-in pages.
   - PR 2: the list pages and the dashboard.
   - PR 3: the detail pages, the forms and the long version page.

## What is wrong now (review of the live console, 1440 x 900 and 390 px)

1. The menu is a flat list of 12 texts. It has no groups and no icons, and it cannot be made smaller.
2. On a page below a function (1 drive, 1 version, 1 pair) no menu item is selected: `app/layout.tsx`
   selects an item only when the path is exactly its link.
3. The utility bar, the header, the heading and its space take about 250 px before the first content.
4. Filters stand 1 below the other at full width: audit log, duplicate check, staff accounts, helpdesk. The
   results start below the first screen.
5. Dashboard: a list and a button "Show" to choose the drive, the code of the drive and not its name, the
   button "Refresh" touches the totals, and tables with 1 or 2 rows stand 1 below the other (2,000 px).
6. The page of 1 version is about 17,600 px long, with no way to go to a part. The duplicate check is about
   5,200 px and the audit log about 6,900 px, with no fixed table heading.
7. Links stand alone as text or in bullet lists (master data, drive, version). They do not look like actions.
8. On a short page the footer stands in the middle of the screen.
9. States are plain text in some tables (Published, Replaced) and badges in others (Active).

## The design

- **Frame.** A dark header row with the logo, the name of the Board, "Admin console", the staff member, the
  display settings and "Sign out". Put the display settings (text size, Standard, Dark, High contrast) in 1
  small menu, so that the separate utility bar goes away. "Skip to main content" stays the first link.
- **Side menu.** A raised panel with groups, an icon and a text for each item, and a button that makes it a
  narrow strip of icons (64 px) or full (240 px). The selected item is clear, also on the pages below it.
  A group with no visible item does not show its title. Proposed groups:
  - Overview: Dashboard
  - Recruitment: Drive configuration, Seat matrix, Master data
  - Applications: Helpdesk search, Duplicate check, Held applications
  - Candidate contact: Contact changes, Contact change requests, Messages
  - Administration: Staff accounts, Audit log
  - Payment reconciliation and Templates have no page now. Give each a group for later.
- **Page strip.** A thin strip below the header with the breadcrumb, the title and the main action.
- **List pages.** 1 filter row (it wraps on a small screen), then the table on the first screen. A fixed
  table heading, a badge for each state, row actions that look like actions.
- **Dashboard.** Number cards, then the small tables side by side in a grid. Show the name of the drive.
- **Detail pages.** Cards in 2 columns where the content permits. The version page gets a list of its parts
  that stays visible, or tabs.
- **Forms.** Short fields side by side, in cards. Dangerous actions (disable, discard, publish) look
  different from normal actions.
- **Phone (390 px).** The menu is behind a button and lies over the page. No sideways scroll of the page.

## Colours: the sample has a switch with 3 sets

1. Green with a graphite header (the default colours of the reference). This is the first set.
2. Blue with a navy header.
3. Orange with a navy header (the colours of the candidate portal).

Each set has Light and Dark. High contrast stays as it is.

## The sample (stage 1)

`docs/design-system/samples/console-look/sample.html`: 1 file, no network, all buttons of the frame work.
These screens, with invented data only: sign-in, dashboard, drive configuration with 1 drive, 1 version,
duplicate check, staff accounts, 1 form, audit log. Look at each at 1440, 1024 and 390 px, Light and Dark,
and correct what you find. Also write `plan.md` beside it: the files that change, the tests that change, the
risks, and the questions for the owner with options and a recommendation.

## Limits

- **The candidate portal must not change.** Scope all new tokens and rules to the console (`.rb-console`).
  `packages/ui` is shared: the portal screenshots and tests must pass with no change.
- No change to a permission, an API, a database table or a safety check. The menu gets its items from
  `consoleNavigation()` as now. Each confirm page and each reason field stays.
- All texts stay, except the new group titles and labels of the frame. The console is English only. The
  Bengali name of the Board stays beside the logo.
- The Content-Security-Policy stays: no inline script or style without the nonce, no file from another site.
  Fonts are self-hosted, with their licence. The font of the reference is open (OFL); Bengali text keeps
  Noto Sans Bengali.
- The console works with no JavaScript as it does now. Keep the choice "small menu" in a cookie, so that the
  server makes the correct frame at once and the page does not jump. Read the cookie as untrusted input.
- WCAG 2.1 AA: text contrast 4.5:1, edges of controls 3:1, a visible focus, keyboard use, `aria-current`,
  a name for each icon-only link, reduced motion. Smallest text 12 px, also where the reference has 10 or 11.
- The soft double shadow of the reference must not be the only edge of a field or a button.
- Test before code. Follow the method of the repository (`README.md`, `ROADMAP.md`, the plans of the other
  items). Update the console browser tests; do not delete a test to make it pass.
- The repository is public: no real name, e-mail address, server address or password.
- Record the owner decisions in `docs/design-system/OWNER-DECISIONS.md`. Add the row R1-161 to
  `ROADMAP.md` and mark R1-99 as part of it.
- Do not merge. The owner gives the word for each pull request.
