# Design system: source and owner decisions

This folder is a copy of the design system "WBPRB Candidate Portal". The source is a claude.ai
Design System artifact that is private to the owner
(<https://claude.ai/artifact/9Xgr6SrZPPM6pX6tGMofAW>), version `1796646482-d308`, copied on
2026-12-07. The files are not changed (except 1 note in `Accessibility.md`, owner answer OQ2 of
2026-12-14). The copy is here so that cloud sessions can read it.

Roadmap item R1-38 uses this design system for the UI and the UX of the candidate portal.

## Owner decisions that override the design system (2026-12-07)

Where the design system and the design document
(`docs/superpowers/specs/2026-12-05-prb-portal-design.md`) do not agree, the owner decided as
follows. These decisions win over the text of `README.md`, `Application-form.md` and
`Accessibility.md` in this folder.

1. **E-mail at registration is required.** Registration verifies the mobile number and the e-mail
   address, each with an OTP (design §7, roadmap R1-06). The text "e-mail (optional)" does not
   apply.
2. **The languages are English and Bengali.** Release 1 has no Hindi. Do not build the Hindi
   option of the language switch, `body-hi` or the Devanagari font. Hindi can come in a later
   release.
3. **There is no "Withdraw application".** The design has no withdraw and no delete of an
   application. After submission, the application is locked. Do not build the withdraw modal.
4. **The fonts are hosted with the apps.** Do not load fonts from Google Fonts or any other
   third party. Ship the font files (Public Sans, Noto Sans Bengali, JetBrains Mono) with the
   portal and the console, with their licenses.
5. **The admin console uses the same tokens.** The design system covers the candidate portal
   only. R1-38 makes the layout of the admin console from the same tokens and components.

## Owner decisions of 2026-12-10: the Harbor Fog palette (PR #55)

The owner chose the Harbor Fog palette (Ink `#1f2d3a`, Primary `#3f6c8c`, Secondary `#9db7c4`,
Accent `#e0a458`, Paper `#f3f1ec`). PR #55 changes `tokens.json`, `README.md`,
`components/bundle.css` and the Cover preview in this folder for it. The High contrast theme is
not changed.

6. **Dark `primary` is `#8fbcd8`.** It is Secondary with a little more colour: with `#9db7c4`
   the filled button looked disabled on the dark surface. `primary-hover` and `primary-text` in
   Dark are `#a9cce2`.
7. **The portal header has the Harbor Fog wave band.** 4 layered waves (Accent, Secondary,
   Primary, Ink), 46px high, under the logo row, in Light and Dark and at phone width. The header
   has no bottom border. High contrast has a plain header. The underline of the current nav link
   is `marigold`; its text stays `primary-text`.
8. **The focus ring stays `#b35c00`** (Light; `#ffb547` in Dark). `marigold`, the focus ring and
   `warning` are close ambers in Light. The owner keeps them; this point is closed.

## Owner decisions of 2026-12-12: candidate UI revamp

Source: `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` §5. This section records
owner decisions D1 and D2 of 2026-12-12. They apply to the candidate portal. The admin console
keeps its header and its sizes.

- **D1. Layout A ("Workspace") for all candidate screens, application form first.** It replaces
  the rule "One column, at `form-max`" of `Application-form.md`, and the same rule in `README.md`
  and `components/FormSection/README.md`, for the screens that use the layout-A components
  (roadmap items R1-58, R1-59, R1-62).
- **D2. The portal header is 1 bar of 56 px with a Harbor Fog wave band of 16 px under it.** The
  header is about 72 px high. This replaces the 46 px height of decision 7 for the portal. The rest
  of decision 7 stays: 4 layered waves (Accent, Secondary, Primary, Ink), no bottom border, a plain
  header in High contrast, the `marigold` underline of the current nav link. The console keeps the
  46 px band.

Note (not a new owner decision): layout A uses the density sizes of the approved design §6.3.
Inside the layout-A components, an input or a select is 32 px high on a desktop and 44 px on a
phone. For these components this replaces "48px for form controls" of `Accessibility.md`. Touch
targets on a phone stay at least 44 × 44 px; click targets on a desktop stay at least 24 × 24 px.

The copied files of this folder are not changed, except the note in `Accessibility.md` of the
next section.

## Owner answer of 2026-12-14: portal sizes (PR #73, OQ2)

The owner answered question OQ2 of PR #73 on 2026-12-14: the portal follows the sizes of the
approved design §6.3. In the candidate portal:

- an input or a select inside the layout-A components is 32 px high on a desktop;
- the controls of the header bar (text size, theme, language) are at least 28 × 28 px; the WCAG 2.2
  minimum (2.5.8) is 24 × 24 px;
- a touch target on a phone is at least 44 × 44 px.

This replaces "48px for form controls" of `Accessibility.md` for the portal, and `Accessibility.md`
has a note that says so. The console keeps 48 px controls and 32 px utility-bar controls.

## Notes of R1-62 (2026-12-16, not owner decisions)

These notes record lead decisions of the R1-62 pull request. They are not owner approvals; the
pull request lists them as open questions.

- The Advertisements list, the account screens and the new dashboard frame (`/dashboard`) use
  layout A. The profile screen does not change yet: it moves to layout A in a follow-up item after
  R1-61.
- The drive cards of the Advertisements list are compact cards (`rb-compact`) in 2 columns from
  768 px and 1 column below. Each card has 1 overall eligibility badge with an icon (the badge
  classes of `recipes.css`; no new colour) and the rule rows under it.
- Each account screen is 1 card of `30rem` (480 px at size 100) in a centred column. The account
  card is **not** compact: its controls keep 48 px (R1-44 TC-R1-44-82). Only its padding uses the
  density table of revamp §6.3. This is an exception to the 32 px note above.

## Owner decisions of 2026-12-22: the orange and navy look (R1-96)

On 2026-12-22 the owner approved a new look for the portal and the console: the design sample in
`docs/design-system/samples/orange-navy/`, colour set 1 "Orange and navy". Later on the same day
the owner confirmed version 3 of the sample (O7). Roadmap item R1-96 builds the colours, the
controls and the page frame; R1-97 builds the new page layouts.

- **O1. Colour set 1.** The main orange is `#b5440c` and the navy is `#13203b`. `tokens.json` has
  all values, Light and Dark.
- **O2. The controls do not look flat, and each type looks different.** Raised buttons go down when
  pressed; text boxes are inset; lists are raised and have an orange arrow block; radio buttons and
  checkboxes fill with orange inside a full-row button; a locked or unavailable control has a
  dashed edge; a missing document has a dashed orange box.
- **O3. Pages are condensed.** In the portal, a field and a button are 38 px high on a desktop and
  at least 44 px on a phone. Header controls stay at least 28 px.
- **O4. The logo, the name of the Board and all current texts stay.** The only new texts are the 2
  names of O7.
- **O5. The new look replaces the Harbor Fog palette**, the wave bands of the portal and the
  console, and the orange focus ring. The new focus ring is blue: `#1d4fd7`, in Dark `#9dbcff`, and
  white on orange and navy grounds. The High contrast theme does not change.
- **O6. The admin console uses the same tokens**, so it gets the new colours and controls. Its
  layout and its control sizes (48 px controls, 32 px utility bar) do not change.
- **O7. Field icons, field states and Show password (portal).** A text box has 1 icon at its left
  side that shows the type of its content; a list and an OTP box have none. A field has the states
  normal, focus, correct, error and locked; "correct" is only for a value that the server or a
  field rule confirmed. Each password box has a button "Show password" / "Hide password". The
  password is hidden at the start and again at the submit.

The owner answers of 2026-12-22 to the 8 questions of the pull request (#124):

- **Q1 (a). Log-in and sign-up pages.** Controls are 38 px high on a desktop and 44 px on a phone,
  as on the other portal pages.
- **Q2 (a). Header with A+.** Below 1229 px the menu is behind the button "Menu".
- **Q3 (a). Orange edges in Dark.** They are `#d9672c`, which is easier to see than the edge of the
  sample.
- **Q4 (a). Header height.** The portal header is 94 px high on a desktop, in 2 rows.
- **Q5 (a). Highlight on a light ground.** It is `#c2560f`. The bright orange of the sample is only
  for dark grounds.
- **Q6 (b). Field icons in the console.** They come in a later item (R1-99).
- **Q7 (a). An icon for a special field of a drive,** for example a certificate number. There is no
  icon now. An optional key of the drive configuration can come later (R1-100).
- **Q8 (a). The 2 Bengali button texts.** A reader of the Board checks them before the go-live. The
  merge does not wait for this.

These decisions replace:

- decisions 6, 7 and 8 of 2026-12-10 (Dark `primary`, the wave band, the focus ring), and the
  palette of that section;
- the header of decision D2 of 2026-12-12: the header is now a navy row of 56 px and an orange menu
  bar of 38 px, with no wave band. Decision D1 (layout A) stays;
- the 32 px of owner answer OQ2 of 2026-12-14: it is now 38 px. The 28 px and the 44 px stay.

R1-96 changes `tokens.json`, `README.md`, `Accessibility.md` and `components/bundle.css` of this
folder, and the `README.md` of these components: ApplicationStepper, Button, ChoiceGroup, DataTable,
DateOfBirth, Declaration, FileUpload, FormSection, Modal, OtpInput, PortalShell, RecruitmentStages,
ReviewList, SelectField, StatusBadge, TextField and VacancyCard. It adds `samples/orange-navy/`. The
previews of the components read the tokens, so they show the new colours; their layout is the
layout of the source.

## Decisions of 2026-12-31: the look of the admin console (R1-161)

The owner wants a modern admin console with its own look. It does not follow the candidate portal, and
the portal does not change. The owner confirmed the sample (`samples/console-look/`) with these answers:

- **Q1 (a). Colours.** Set 1: green `#007c3c` with a graphite header `#1d2430`.
- **Q2 (b). A coloured bar** below the header has a link to each group of the menu.
- **Q3 (a). Size of the side menu at the first visit.** Full from 1200 px, only icons from 768 to
  1199 px, and behind a button on a phone. After that, the console keeps the choice of the person.
- **Q4 (a). Height of fields and buttons.** 36 px on a desktop and 44 px on a phone.
- **Q5 (a). Filters of the audit log.** All 9 are visible, in 2 rows.
- **Q6 (a). The page of a version** is 1 page with a list of its parts that stays visible.
- **Q7 (a). Long tables** have their own scroll box with a fixed heading. On a phone, the rows are cards.

The build has 3 pull requests: the frame and the sign-in pages (Q1 to Q4), then the lists and the
dashboard (Q5, Q7), then the detail pages and the forms (Q6).

- The font of the console is IBM Plex Sans, with IBM Plex Mono for codes. The files are in the package
  with their licences. Bengali keeps Noto Sans Bengali.
- Some colours are darker or lighter than the reference, because the contrast was too weak.
- The High contrast theme keeps its colours.
- The lists use `ConsoleTable`, not `DataTable`: `DataTable` belongs to the candidate portal and does not
  change. The link of a row has a short text ("View"). A screen reader reads its full name.
- On a phone, the filters of a list are behind the button "Filters", which shows how many are in use. A
  filter with an error stays open. With no JavaScript, the filters are always open.
- The dashboard shows the name of the drive beside its code only to a person who can open the drive
  configuration. Other persons see the code, as before.
  To get the name, the dashboard reads the list of drives, so each load by such a person adds 1 row
  (`drive_config.drives_read`) to the audit log. The owner accepted this on 2027-01-01.
- On a phone, the coloured bar slides sideways. Each of its groups is also in the menu.
- The detail pages and the forms use `DetailCard`, not `ReviewList`: `ReviewList` belongs to the candidate
  portal and does not change.
- An action that disables, locks, refuses, withdraws or discards has a filled red button, and its card has
  a red edge.
- The list of the parts of a version stays visible at the right from 1200 px, and above the parts from 768
  to 1199 px. On a phone it is above the parts and does not stay, because its links need 3 or 4 rows. The
  owner accepted this on 2027-01-01. The list is not in the print.
- On a phone, 3 tables do not change to cards, because a person compares their columns: the 2 accounts of a
  pair, the old and new values of an audit event, and the seats of a post. They scroll in their own box. The
  owner accepted this on 2027-01-01.
- A link that starts an action looks like a button. A link back to a list stays a plain link. So does a
  link in the text of a notice.

These decisions replace O6 of R1-96 (the console with the same colours, 48 px controls and the utility
bar), and owner answer Q6 (b) of the same section (field icons as in the portal, R1-99).

They also replace the text of `README.md` about the console shell and the console header: the console has
no utility bar, its header is `rb-console-head`, and that header has no line in Light and Dark.

## Not in this copy

- `assets/Logos/wbprb-logo.png`: the artifact does not serve the image file. The logo README says
  that it is the file published at `prb.wb.gov.in/assets/images/logo.png`. R1-38 gets the logo
  from the owner or the Board, and adds it here.

## Tool checks

Prettier and Semgrep leave out this folder (`.prettierignore`, `.semgrepignore`), because the
files are a copy and the previews link to Google Fonts. The product code must not copy those
links (decision 4).
