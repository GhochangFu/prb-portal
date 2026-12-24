# UX design of R1-38: candidate portal and admin console

This document is Phase A of roadmap item R1-38 ([ROADMAP.md](../../ROADMAP.md)). It gives the UX
design and the mockups for the owner to approve. Phase B (the shared UI package for `apps/portal`
and `apps/console`) starts only after the owner approves the mockups. The document is written in
ASD-STE100 Simplified Technical English.

| Item          | Value                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| State         | Phase A: mockups for owner approval                                                                                                      |
| Design        | [Design document](../superpowers/specs/2026-12-05-prb-portal-design.md) §11.1, §11.2, §20                                                |
| Design system | [WBPRB Candidate Portal](../design-system/README.md), with the [owner decisions](../design-system/OWNER-DECISIONS.md) of 7 December 2026 |
| Mockups       | [mockups/](mockups/) (28 screens, open `mockups/index.html`)                                                                             |
| Screenshots   | [screens/README.md](screens/README.md) (each screen at 1280 px and 390 px)                                                               |
| Open points   | §13                                                                                                                                      |

## 1. Scope

Phase A covers:

- the candidate flow: sign up with mobile OTP and email OTP, log in, profile, eligibility check,
  the application form, documents, review and declaration, fee payment, acknowledgement, status of
  an application, admit cards;
- the layout of the admin console, with the dashboard and the helpdesk search as examples;
- the language switch English and Bengali;
- the phone layout first, then the desktop layout;
- WCAG 2.1 AA and a GIGW check.

Phase A does not draw these screens. They use the same shell and the same components:

- the drive configuration editors (R1-10, M5) and the other console functions;
- the e-Sahaj kiosk flow (R1-21);
- the edit window of a submitted application (design §11.1 item 10);
- the printable admit card (R1-17);
- the lists "Advertisements" and "My applications", and the result pages (release 2);
- the empty and error states of the helpdesk search (they use `rb-empty` and the danger notice).

## 2. Inputs and rules

1. The design system "WBPRB Candidate Portal" in [docs/design-system](../design-system/) is the
   visual system. The mockups use its tokens (`tokens.json`) and its component recipes
   (`components/bundle.css`). `bundle.css` has 1 fix: the base link colour does not apply to
   a link with the class `rb-btn`. Before the fix, the text of a primary button that is a link
   had the colour of its background on hover (contrast 1:1). The additions are in one file,
   [mockups/assets/mockup.css](mockups/assets/mockup.css). Phase B moves them into the package.
2. The 5 owner decisions in [OWNER-DECISIONS.md](../design-system/OWNER-DECISIONS.md) win over the
   design system text:
   - The e-mail address at registration is required, with an OTP (p03).
   - The languages are English and Bengali. The mockups have no Hindi and no Devanagari font
     (`build.mjs` removes it from the font stack).
   - There is no "Withdraw application" and no withdraw modal. The application is locked after
     submission (p13, p17).
   - The fonts are self-hosted (§9). The mockups load no file from a third party.
   - The admin console uses the same tokens and components (c01 to c03).
3. The logo of the Board is `docs/design-system/assets/Logos/wbprb-logo.png` (200 × 188 px PNG).
   The owner gave the file in the session ("Added the Logo."). The mockups show it on the white
   logo plate at 48 px in the header and at 40 px on the acknowledgement slip. See §13, point 1.

## 3. How the 3 design skills were used

The owner requires the skills `design-taste-frontend` (taste), `hallmark` and `impeccable`
(`.claude/skills/SOURCES.md`). All 3 skills loaded in the session.

| Skill      | How it was used                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| impeccable | The surface is in "Operate" mode (people do a task) inside an established visual world (the design system). The build is code-led. The rules of `reference/operate.md` and `reference/craft-floor.md` apply: earned familiarity, all states, no decoration. The launcher `scripts/impeccable` did not run, because the copy in `.claude/skills/` has no execute permission. The skill then reads the references directly (degraded mode). |
| hallmark   | The "App screens" rules of `references/flow.md` apply: the shell of the project, a side navigation only with more than 7 destinations, tables before cards, 4 states for each data region. The Floor rules apply. `scripts/sloplint.mjs --scope app` ran on all mockups (§11). The stamp is at the top of `mockup.css`.                                                                                                                   |
| taste      | `scripts/copy-lint.mjs` ran on all mockups (§11). The rules of the skill for company websites (photographs, hero, one section per screen, scroll moments) do not apply to forms and tables, so `gate.mjs` did not run.                                                                                                                                                                                                                    |

A reviewer with no part in the build (a new agent) did the finish review of hallmark and impeccable.
The result is in the pull request.

## 4. Principles

1. **A public office counter.** The portal is calm, plain and exact. It is the same for every
   candidate. The only ornament is the Kantha stitch. The stitch shows progress and completion: the
   stepper, the stage timeline, the section title rule and the acknowledgement slip.
2. **One task on each screen.** Each screen has one primary action. The candidate always knows the
   next step ("What to do next" on the dashboard, `rb-next` in each application card).
3. **Phone first.** Many candidates use a phone on a slow network. Each screen works at 320 px
   wide, with the largest text size, and with a keyboard only.
4. **Words, not colours.** Each state is a word in a badge or a sentence. Colour repeats the word.
5. **No surprise with money or with the application.** The portal never invites a second payment
   while a result is unknown. A submitted application is locked, and the screen says so.
6. **The same parts for staff.** The console uses the tokens and the components of the portal, in a
   denser layout.

## 5. The candidate flow

```mermaid
flowchart TD
  H[p01 Home] --> R1[p02 Sign up: mobile OTP]
  R1 --> R2[p03 Sign up: email OTP]
  R2 --> R3[p04 Sign up: password]
  R3 --> RD[p05 Registration number]
  RD --> PR[p08 Profile]
  H --> SI[p06 Log in]
  SI -- forgot password --> PW[p22 Reset password with a mobile OTP]
  PW --> SI
  SI --> D[p07 Dashboard]
  PR --> D
  D --> A[p09 Advertisement and eligibility check]
  A -- a hard rule fails --> NE[p10 Not eligible: the rule is named]
  A -- all rules pass --> F1[Form steps 1 and 2: p11]
  F1 --> F4[Step 3 upload photo and signature: p12]
  F4 --> F5[Step 4 preview and declaration: p13]
  F5 -- Submit application: locked --> F6[Step 5 payment: p14]
  F6 --> PAY{Result from the bank}
  PAY -- confirmed by the server --> ACK[p16 Acknowledgement]
  PAY -- unknown --> PEND[p15 We are confirming your payment]
  PAY -- failed --> FAIL[p23 Payment not complete]
  FAIL --> F6
  PEND --> ACK
  ACK --> ST[p17 Application and stages]
  ST --> AC[p18 Admit cards]
```

| No. | Screen                        | What it shows                                                                                                     |
| --- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| p01 | Home                          | Open advertisements, how to apply, latest notices. Sign up and Log in.                                            |
| p02 | Sign up: your details         | Step 1 of 3. Name and date of birth (duplicate check), the mobile number with a fixed +91, the 6-digit code.      |
| p03 | Sign up: email ID             | Step 2 of 3. The email ID is required (owner decision 1). The screen shows a wrong OTP and the tries left.        |
| p04 | Sign up: password             | Step 3 of 3. The password rules before the field.                                                                 |
| p05 | Account created               | The registration number, and the next step: the profile.                                                          |
| p06 | Log in                        | Mobile number or registration number, and password. The error does not tell which of the 2 is wrong.              |
| p07 | Dashboard                     | The deadline notice, my applications with the next action, open advertisements.                                   |
| p08 | Profile                       | A summary, a section list, each section as a read view with Edit. Aadhaar is optional, last 4 digits (design §7). |
| p09 | Advertisement and eligibility | The rules of the advertisement against the profile, before the form opens. The fee for the category.              |
| p10 | Not eligible                  | One hard rule fails. The screen names the rule and what the candidate can do. The form does not open.             |
| p11 | Form step 2: Communication    | After "Save and continue": the error summary at the top and each error under its field. The dependent select.     |
| p12 | Form step 3: Upload           | 3 upload states: done, error (wrong size), uploading (progress bar with a label).                                 |
| p13 | Form step 4: Preview          | The preview with Change for each section, the preview checklist, the declaration with the place, the lock text.   |
| p14 | Form step 5: Payment          | The fee in 2 parts, the gateways and the bank challan (drive switch on), the refund policy link, the deadline.    |
| p15 | Payment result unknown        | "We are confirming your payment with the bank. Check again in 30 minutes." No second payment.                     |
| p16 | Acknowledgement               | The slip with the Kantha seal, the application number, the PDF with its format and size.                          |
| p17 | Application and stages        | The stage timeline, the lock notice, the documents.                                                               |
| p18 | Admit cards                   | A table of admit cards. The empty state for an application with no admit card yet.                                |
| p19 | Dashboard in Bengali          | p07 in Bengali (§8).                                                                                              |
| p20 | Form step in High contrast    | p11 in the GIGW contrast theme.                                                                                   |
| p25 | Dashboard in Dark             | p07 in the Dark theme (owner answer 5).                                                                           |
| p21 | Session warning               | The warning 2 minutes before the session ends. It is the only modal that the mockups draw.                        |
| p22 | Reset your password           | An OTP to the mobile number of the account, then a new password. The values are examples (R1-06).                 |
| p23 | Payment not complete          | The bank took no money: pay again. If the account shows a debit, do not pay again: call the helpline.             |
| p24 | Help and contact              | Helpline, hours, e-mail, address, frequent questions, how to apply, feedback (GIGW). The Board gives the numbers. |

### 5.1 Rules of the flow

- **Sign-up** has 3 steps under a stepper: your details (name, date of birth and mobile number),
  email ID, password. Each OTP has 6 digits, `autocomplete="one-time-code"`, a timer for "Resend
  OTP" and the number of tries left. The values are the owner answer 7 (§13).
- **Log in** accepts the mobile number or the registration number. "Forgot your password?" starts
  a reset with an OTP (R1-06).
- **The eligibility check** comes before the form (design §11.1 item 3). Each rule is one row with
  a badge "Meets the rule" or "Does not meet the rule" and the value from the profile.
- **The form** has 5 steps, with the names and the order of the 5 tabs of the legacy form (§5.3). "Save and continue" saves the step. The check runs when the candidate
  presses the button, not while the candidate types. A candidate who comes back lands on the first
  step that is not complete.
- **Submission locks the application.** There is no withdraw and no delete. The only change is in
  an edit window that the Board opens, with an OTP (design §11.1 item 10).
- **Payment** has 3 results. Confirmed: the acknowledgement (p16), only after the server check
  (design §13). Failed (p23): a danger notice that says that the bank took no money, and the pay
  action again. When the bank took the money but the payment failed, the same screen says "Do not
  pay again" and gives the refund time and the helpline, with no pay action. Unknown: p15, with no
  pay action.
- **Help** is on each screen: the "Need help?" panel on each form step, the helpline in the
  footer, and the helpline on the log-in, payment and password screens (p06, p15, p22, p23). All
  go to p24.
- **The session warning** comes 2 minutes before the end, with "Stay logged in". The saved steps
  stay.

### 5.2 Layout of the application form and the profile

> **Changed on 2026-12-12 (owner decision D1).** Layout A ("Workspace") replaces the 3-column
> layout with vertical steps for the application form: a horizontal stepper, an application strip,
> a field grid of 3, 2 or 1 columns and a side column. See
> [the revamp design §6](../superpowers/specs/2026-12-12-candidate-ui-revamp-design.md#6-layout-a-in-detail).
> The application form (start page and steps 1 to 3) uses layout A from R1-59. The text below
> describes the layout before the revamp. The profile uses layout A from R1-78. The Advertisements list, the account screens and the dashboard frame use layout A from R1-62.

The owner said that the first screens were "not exactly professional looking at all", "specially
the profile and Application form". All form steps (p11 to p15, p20, p21, p23) and the profile (p08)
now use this layout. It uses the same tokens, fonts and colours as before.

**Application form (p11 to p15, p23)**

- 3 columns on a desktop: the steps on the left, the step in the middle, the application summary
  and help on the right. The candidate always sees the post, the category, the fee and the last
  date.
- The steps are a vertical list with a state for each step ("Completed", "In progress", "Not
  started"). The Kantha stitch joins the completed steps. After the submission, steps 1 to 4 show a
  lock and "Submitted", with no link (owner decision 3).
- Each step is one panel with a head, a body and a foot. Fields that go together are in 2 columns.
  Plain lines separate the groups.
- "Draft saved at 5:42 pm" is in the head of the panel. The foot has the back link on the left and
  the primary button on the right. There is one primary button.
- On a phone: one progress line "Step 2 of 5: Communication and other details" with the next step,
  the step, then the summary and help. The primary button is full width.
- On a phone the list of the 5 steps is not seen, but a screen reader still reads it (owner answer
  Q2 on PR #32, 2026-12-08). A done-step link shows the list when it has the focus.
- The generator (`mockups/build.mjs`) draws the steps, the summary and the help for each page that
  sets `formStep`. Phase B makes this frame one component.

**Profile (p08)**

- "5 of 5 sections complete" in the page head, 1 time only (R1-121).
- A summary at the top: initials, name, registration number, "Mobile number verified", "Email ID
  verified" and the progress bar of the sections.
- A section list on the left with a tick for each complete section.
- Each section is a read view with the values in 2 columns and an "Edit" button. "Edit" opens the
  same fields as the application form.
- On a phone: one column, the values one under the other.

### 5.3 Alignment with the legacy portal

The owner asked: "The application forms' UX should somehow match with the legacy systems' UX as
close as possible." The sources are the archived pages of the legacy portal
(wbprb.applythrunet.co.in: `Signup.aspx` of April 2024, `Login.aspx` of March 2023, the home page
of January 2025, from the Wayback Machine) and the code analysis
([../discovery/01-code-analysis.md](../discovery/01-code-analysis.md) §2.2 to §2.7, §4). The
application form of the legacy portal is behind the log-in, so no archive has it. Its tab names
below come from the content of the tabs in the code analysis.

The new screens keep the words, the steps and the order of the legacy portal. They do not keep
what breaks WCAG 2.1 AA or plain language, for example "Click here" links and text in capitals.

| Legacy portal                                                                                       | New screens                                                                                                                                                                                                                                                                                                             | Why                                         |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| "New Applicant Sign Up", "Log-In", Log out                                                          | "New applicant sign-up", "Log in", "Log out" (header, p01 to p06)                                                                                                                                                                                                                                                       | Same words                                  |
| "Are you a new user?", "Already have an account. Log-In"                                            | "Are you a new user? Sign up" (p06), "Already have an account? Log in" (p02)                                                                                                                                                                                                                                            | Same words                                  |
| "Forgot your Password?"                                                                             | "Forgot your password?" (p06)                                                                                                                                                                                                                                                                                           | Same words                                  |
| "Email ID", "Mobile", "Enter Mobile OTP", "Resend OTP"                                              | "Email ID", "Mobile number", "Enter the 6-digit OTP", "Resend OTP" (p02, p03)                                                                                                                                                                                                                                           | Same words                                  |
| Form tab 1: personal details and education                                                          | Step 1 "Personal and educational details"                                                                                                                                                                                                                                                                               | Same content and order                      |
| Form tab 2: communication address, PS, PO, PIN, railway station, language, religion, criminal cases | Step 2 "Communication and other details" (p11). The address fields are fixed. The fields of "Other details" come from the drive configuration (design §11.1 item 4). p11 shows a sample drive that asks the religion and the criminal case question. The Board asks the religion only when a rule of the drive needs it | Same content and order                      |
| Form tab 3: upload photo (JPG, 10 to 50 KB) and signature (JPG, 10 to 30 KB)                        | Step 3 "Upload photo and signature" (p12) with the same limits                                                                                                                                                                                                                                                          | Same limits                                 |
| Form tab 4: preview checklist, declarations, place                                                  | Step 4 "Preview and declaration" (p13): preview, checklist, declaration, place                                                                                                                                                                                                                                          | Same content                                |
| Form tab 5: payment, choice of payment gateway; bank challan in older drives                        | Step 5 "Payment" (p14): the fee in 2 parts (application fee and processing charge) and "Select payment gateway or bank challan". The bank challan shows only when the drive switch "Offer bank challan" is on (owner answer 8). p14 shows a drive with the switch on                                                    | Same content                                |
| "Click here to Raise Your Query"                                                                    | "Raise a query" in the footer                                                                                                                                                                                                                                                                                           | WCAG 2.4.4: the link text tells the purpose |
| "Refund / Cancellation Policy" in the footer                                                        | "Refund and cancellation policy" in the footer, and a link to it on p14 before the pay action. The screens do not say "no refund": the refund policy is open item 13 of the design (revision 3), and the design keeps a refund record                                                                                   | Same page                                   |

These differences stay. The owner can change them:

1. **Log-in name.** The legacy portal has a "User Name" that the candidate makes at sign-up. The
   new log-in uses the mobile number or the registration number, so the candidate has 1 less
   thing to remember. The sign-up has no "User Name" field.
2. **Final submission.** The legacy portal submits the form after the payment. The new portal
   locks the form at "Submit application" in step 4, before the payment (design §6.2, owner
   decision 3).
3. **OTP.** The legacy OTP has 5 digits and is valid for 2 hours. The new OTP has 6 digits and is
   valid for 10 minutes (owner answer 7).
4. **Languages.** The legacy portal is in English only. The new portal is in English and Bengali
   (owner decision 2).
5. **Application number.** The legacy slip shows a "Form Serial No". The new screens show
   "Application no." in the format `WBPRB/CON/26/0041273`.

## 6. The admin console

The console uses the same tokens, the same fonts and the same `rb-*` components. The layout is
denser, for staff who use it all day.

- **Top bar.** The brand with "Admin console", the drive switch (each permission applies to one
  drive, design §10), the name and the role of the staff member, Sign out.
- **Side navigation.** 9 functions of design §11.2: Dashboard, Drive configuration, Seat matrix,
  Helpdesk search, Payment reconciliation, Duplicate check, Templates, Staff accounts, Audit log,
  and "Held applications" after "Duplicate check" (R1-68, the queue of the held applications of
  OQ10). A staff member sees only the functions of the role. Under 60rem (960 px) the side navigation goes
  behind a Menu button.
- **Sign in** (c01) has 2 steps: the password, then the code from an authenticator app (design §10).
- **Dashboard** (c02, R1-24): one row of figures (registrations, applications started, submitted,
  fee confirmed), then tables by step, by category and by post. Each table can scroll sideways on
  a phone and can take the keyboard focus. The "Payments by gateway" table shows the loading state
  (skeleton rows).
- **Helpdesk search** (c03, R1-25): one search field, a result table, the candidate detail as a
  review list. The screen is read only and says that the search goes to the audit log.
- **States.** Each data region has 4 states: loading (skeleton rows), empty (`rb-empty`: what comes
  here and when), error (a danger notice with what to do) and full.

## 7. Shell and navigation

- **Portal header (R1-96, owner decisions of 2026-12-22):** 2 rows. The navy row of 56 px has the
  logo, the name of the Board in English and Bengali, the text-size, theme and language buttons and
  the account part. Under it, the orange menu bar of 38 px has the navigation; the current page is
  a light tab. The skip link stays first. The full header shows from 1024 px (1229 px with A+);
  below that the navy row keeps the logo, `Menu` and the account button, a thin orange line is
  under it, and the navigation, the display buttons, the name and the registration number are in
  the menu. High contrast has the same rows in its own colours. The console keeps the utility bar.
- **Portal, signed out:** the header with Log in and Sign up, navigation Home, Advertisements, How
  to apply, FAQs.
- **Portal, signed in:** the header with the name and the registration number, navigation
  Dashboard, Advertisements, My applications, Admit cards, Profile. There is no "Results" item in
  release 1 (owner answer 13).
- **Registration and sign in** have no navigation, so that the candidate stays in the task.
- **Footer:** the address and the helpline of the Board; Help and contact, FAQs, Feedback,
  Sitemap; the policies (website, privacy, terms of use, hyperlink, copyright, accessibility
  statement); "Content owned by" and "Last updated" (GIGW).
- **Buttons:** one primary button in each view. Card actions are secondary when the page has a
  more urgent action (the fee on the dashboard, Sign up on the home page).

## 8. Languages: English and Bengali

- The language switch is in the portal header (the utility bar in the console): "English" and "বাংলা", each in its own script, with
  `lang` and `hreflang`. The mockups use links, not buttons. The language is part of the URL
  (`/bn/...`, owner answer 14), so that a page in Bengali has its own address and the browser
  history keeps the language.
- The design system gives Bengali one step more size and looser leading: body 17/28, section titles
  24/36 (`body-bn`, `h2-bn`). `mockup.css` applies them when `lang="bn"`. The small roles (hints,
  card details, badges, small buttons, tables) go from 14/20 to 15/24, because Bengali conjuncts
  need the space.
- Noto Sans Bengali has the weights 400 and 700 only. On Bengali pages, labels, legends, buttons
  and titles use 700 on purpose, not a 600 that the browser makes up.
- Identifiers that a candidate must copy (registration number, application number, transaction
  ID) stay in Latin characters and in the mono font, also on Bengali pages. Dates and money use
  Bengali digits on Bengali pages (owner answer 4).
- The Bengali text of p19 and of the shell is a first draft. A Bengali reader of the Board checks
  the translation file in Phase B (owner answer 3).
- The admin console is in English only (owner answer 9).
- The console mockups c02 and c03 show the language switch, because `mockups/build.mjs` puts the
  same utility bar on all pages. The switch is removed by owner answer 9: the console has no
  language switch (owner answer Q1 on PR #32, 2026-12-08).

## 9. Fonts and icons

- **Fonts.** Public Sans 400, 600, 700, 800 (Latin), Noto Sans Bengali 400 and 700 (Bengali, also
  the ₹ sign), JetBrains Mono 500 and 600 (Latin). The WOFF2 files come from the npm packages
  `@fontsource/public-sans`, `@fontsource/noto-sans-bengali` and `@fontsource/jetbrains-mono`,
  version 5.3.0 (published 19 July 2026). They are in
  [mockups/assets/fonts](mockups/assets/fonts/) with their SIL Open Font License 1.1 files. The
  total is 232 KB. No page loads a font from Google Fonts or any other third party.
- **Icons.** The 12 Lucide icons of the design system, plus 3 new icons: `menu` (phone menu),
  `search` (helpdesk) and `lock` (locked application). An icon always comes before a text label.

## 10. Accessibility: WCAG 2.1 AA

| Rule                                | How the design meets it                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.1.1 Text alternatives             | Icons are `aria-hidden` and come with text. The seal has `role="img"` and a label.                                                                                                                                                                                                                                 |
| 1.3.1 Info and relationships        | Landmarks (`header`, `nav`, `main`, `footer`), one `h1`, headings in order, `fieldset` and `legend`, labels, `aria-describedby` for hints and errors.                                                                                                                                                              |
| 1.3.5 Identify input purpose        | `autocomplete` on name, date of birth, mobile number, e-mail, PIN code, password, OTP.                                                                                                                                                                                                                             |
| 1.4.1 Use of colour                 | Each state is a word. The stepper and the stages add "Completed:" for screen readers.                                                                                                                                                                                                                              |
| 1.4.3 and 1.4.11 Contrast           | Text 4.5:1 or more (High contrast theme: 7:1 or more). Control borders, focus ring and stitch 3:1 or more. Measured with axe (§11).                                                                                                                                                                                |
| 1.4.4 Resize text and 1.4.10 Reflow | All type in rem. Text size A-, A, A+ (90, 100, 120 %). No content is lost at 320 px with 120 % text (§11).                                                                                                                                                                                                         |
| 2.1.1 Keyboard                      | Every control is a native element. Scroll tables take the focus (`tabindex="0"`, `role="region"`, a label).                                                                                                                                                                                                        |
| 2.2.1 Timing adjustable             | Session warning 2 minutes before the end, with "Stay logged in" (p21).                                                                                                                                                                                                                                             |
| 2.4.1 Bypass blocks                 | "Skip to main content" is the first focusable element.                                                                                                                                                                                                                                                             |
| 2.4.2 Page titled                   | The title starts with the step: "Communication and other details – Apply for Constable – WBPRB".                                                                                                                                                                                                                   |
| 2.4.7 Focus visible                 | A 3 px focus ring with a 2 px offset on every interactive element, in every theme.                                                                                                                                                                                                                                 |
| 2.5.5 Target size (2.2 also)        | Console: controls 48 px, compact buttons 40 px, utility bar controls 32 px. Portal (revamp §6.3, owner answer OQ2 of 2026-12-14): desktop inputs and buttons 38 px (owner decision of 2026-12-22, before: 32 px), header bar controls at least 28 px (WCAG 2.2 2.5.8 minimum 24 px), phone targets at least 44 px. |
| 3.1.1 and 3.1.2 Language            | `lang` on the page and on each phrase in the other language.                                                                                                                                                                                                                                                       |
| 3.3.1 to 3.3.3 Errors               | The error summary takes the focus and links to each field. The message is under the field and says what to do.                                                                                                                                                                                                     |
| 4.1.3 Status messages               | "Draft saved at 5:42 pm" and the payment notices use `role="status"`. The error summary uses `role="alert"`.                                                                                                                                                                                                       |

## 11. Checks that ran on the mockups

| Check                                                  | Result                                                                                                                                                               |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| axe-core 4.11 (WCAG 2.0, 2.1 A and AA, best practices) | 0 violations on 29 pages (28 mockups and the index), at 1280 px and 320 px, in the Standard, Dark and High contrast themes                                           |
| Reflow at 320 px with 120 % text                       | No horizontal scroll and no element outside the screen (tables scroll in their own region)                                                                           |
| hallmark `sloplint.mjs --scope app`                    | Open findings: the dash in the page title and identifiers in capitals (both are rules of the design system, kept by owner answer 11); one rule of `bundle.css` (§12) |
| taste `copy-lint.mjs`                                  | 0 FAIL. The warnings "stat strip" are the step numbers of the stepper and the figures of the console dashboard. They stay.                                           |
| Finish review (new agent, hallmark and impeccable)     | Result "fix", with 8 main findings. All 8 are fixed (§11.1).                                                                                                         |

### 11.1 Finish review

A new agent with no part in the build reviewed all screenshots against the design system. Its
result was "fix". These changes came from it:

1. The review screen (p13) shows every answer: personal details, address, qualification, photo
   and signature.
2. The profile (p08) has the sections Address, Education and Language. "Edit qualification" on p10
   goes to Education.
3. New screens for the failure paths: password reset (p22) and payment not complete (p23).
4. On phones, a table with an action (notices on p01, admit cards on p18, helpdesk results on c03)
   becomes a list of rows. Each cell shows its column name.
5. GIGW help and contact: the footer set, a help page (p24), and the helpline on the screens where
   a candidate can be stuck.
6. The stitch shows progress and completion only. Panels that are not form sections (eligibility
   result, payment result, stages, documents, console sign-in) open with a plain line. On p15 the
   warning is above the panel, not inside it.
7. One primary button in each view (p01, p07, p19).
8. Bengali: larger small roles and the 700 weight (§8).

Smaller changes: the lead of p13 agrees with the lock text; OBC-B in the category list; the
required star on the photo and the certificate; "Replace" in place of "Crop or replace"; a
shorter police-station placeholder; the e-mail address does not break on phones; the stage badge
goes under the title on phones; a danger border on wrong OTP digits; the countdown is not in the
mono font; a gap after the badges on c03; a footer on c01; Bengali digits in file sizes; the logo
on the white logo plate in every theme; p21 captured at screen height; the last date on p09;
the deadline notice above the pay action on p14; the eligibility results as words with an icon, not
status badges; the sample data agree (the candidate registered in October 2025, and applies for
Lady Constable in 2026); screenshots of the open phone menu and display settings.

## 12. Plan for Phase B and how to see the mockups

**To see the mockups:** clone the branch and open `docs/ux/mockups/index.html` in a browser. The
paths are relative, so no server is necessary. The text size, contrast and menu buttons work. To
make the pages again after a change in `mockups/pages/`, run `pnpm install` once, then
`node docs/ux/mockups/build.mjs`. The script formats its output with the Prettier of the
repository.

**Phase B** follows `docs/process/delivery.md`: test cases (TC-R1-38-nn), plan, TDD, item gate.
The expected content:

- a package `packages/ui` with the tokens CSS made from `tokens.json` (a test compares them), the
  `rb-*` styles, React components for the 23 components of the design system and for the new parts
  (utility bar with display settings, language switch, phone menu, console shell with side
  navigation and drive switch, figure row, eligibility list);
- the self-hosted fonts with their licenses, served by `apps/portal` and `apps/console`;
- no inline `style` attributes, because the Content-Security-Policy of the apps does not allow
  them (the design system uses an inline width for the upload progress bar; the package uses the
  native `progress` element);
- accessibility tests: axe-core with Playwright on each component and on the app shells, and the
  320 px reflow test;
- corrections to the recipes of the design system that the mockups found: the stage badge
  stretches in the grid row; the upload progress bar needs an inline style; the modal close button
  has a fixed negative margin; the language switch uses buttons (links are better, §8); the OTP
  inputs have no error border; the design system text still names Hindi and Google Fonts (the owner
  decisions replace both);
- tables that become lists on phones keep their table semantics (`role` attributes), because some
  browsers drop them with `display: block`.

Dependencies that Phase B proposes (none is added in Phase A; each is older than 7 days):
`@fontsource/public-sans`, `@fontsource/noto-sans-bengali` and `@fontsource/jetbrains-mono` 5.3.0
(or a copy of their WOFF2 files), `axe-core` or `@axe-core/playwright` for the tests. The icons can
be inline SVG from `lucide-static` 0.460.0, as the design system says.

## 13. Owner answers to the open points

The owner answered each open point in the session on 7 December 2026. The "Owner answer" column
quotes the option that the owner chose. The "Still open" column lists what the Board must still
give.

| No. | Open point                                      | Owner answer                                                    | Result in the design                                                                                                                                                                                                                                                      | Still open                                                                        |
| --- | ----------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | Logo                                            | "Added the Logo." Then, for print: "Search for an official SVG" | `docs/design-system/assets/Logos/wbprb-logo.png` (200 × 188 px) on screen. A search found no official SVG of the WBPRB logo (only third-party copies of the West Bengal Police logo). We do not redraw the logo.                                                          | Board to give an SVG or a PNG of 800 px or more before the admit card PDF (R1-17) |
| 2   | Bengali name of the Board                       | "Keep it, Board confirms"                                       | "পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ" stays.                                                                                                                                                                                                                                         | Board to confirm the official name                                                |
| 3   | Review of the Bengali text                      | "Board reviewer in Phase B"                                     | Phase B puts all texts in one translation file per language.                                                                                                                                                                                                              | Bengali reader of the Board checks the file before go-live                        |
| 4   | Digits on Bengali pages                         | "Bengali digits"                                                | Dates, money and counts in Bengali digits. Identifiers stay in Latin characters.                                                                                                                                                                                          | —                                                                                 |
| 5   | Dark theme                                      | "Dark as a button"                                              | The colour theme group has 3 buttons: Standard, Dark, High contrast. New mockup p25 shows Dark.                                                                                                                                                                           | —                                                                                 |
| 6   | Registration fields                             | "Add name and date of birth"                                    | Registration step 1 "Your details" asks the name and the date of birth, then the mobile number (p02). The duplicate check (R1-08) can warn at once.                                                                                                                       | —                                                                                 |
| 7   | OTP and password values                         | "Values on the screens"                                         | Code: 6 digits, valid 10 minutes, 5 tries, a new code after 60 seconds, at most 5 codes in an hour. Password: at least 10 characters, not the name, the mobile number or the date of birth; sign-in locked for 15 minutes after 5 wrong tries. Input for R1-05 and R1-06. | —                                                                                 |
| 8   | Bank challan                                    | "A setting for each drive"                                      | The drive configuration has the switch "Offer bank challan", off by default. When it is off, p14 shows only Online, with no choice. p14 shows a drive with the switch on.                                                                                                 | —                                                                                 |
| 9   | Language of the admin console                   | "English only"                                                  | The console has no language switch.                                                                                                                                                                                                                                       | —                                                                                 |
| 10  | Address and helpline                            | "Board gives them"                                              | The address stays. Phase B reads the address, helpline, hours and e-mail from one settings file.                                                                                                                                                                          | Board to confirm the address and give the helpline, hours and e-mail              |
| 11  | En dash in page titles, identifiers in capitals | "Keep the design system"                                        | Both rules stay. The hallmark findings 19 and 67 are accepted.                                                                                                                                                                                                            | —                                                                                 |
| 12  | GIGW confirmation                               | "Board's compliance team"                                       | §14 is the list for the user interface. Phase B adds automatic accessibility checks to CI.                                                                                                                                                                                | Compliance team checks against the official GIGW 3.0 text before go-live          |
| 13  | "Results" in the navigation                     | "Hide it in release 1"                                          | No "Results" item in release 1. Result notices go in the "Latest notices" table of the home page.                                                                                                                                                                         | —                                                                                 |
| 14  | Language in the web address                     | "Language in the URL"                                           | English pages at `/…`, Bengali pages at `/bn/…`.                                                                                                                                                                                                                          | —                                                                                 |
| 15  | Categories and fees                             | "Drive configuration"                                           | Each drive lists its categories, sub-categories and the fee of each. The portal shows only what the drive lists. Nothing is fixed in the code.                                                                                                                            | Board gives the list for each advertisement                                       |
| 16  | Words of the eligibility check                  | "Keep these words"                                              | "Meets the rule" and "Does not meet the rule", each with an icon and the candidate's own value.                                                                                                                                                                           | —                                                                                 |

## 14. GIGW check (items of the user interface)

This list comes from the design system ([Accessibility.md](../design-system/Accessibility.md)) and
the main headings of GIGW 3.0. It is not the official checklist (owner answer 12).

| GIGW item                                                         | In the mockups                                                                      | Next step                          |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------- |
| Identity of the government body (logo, name)                      | Logo; name in English and Bengali                                                   | Large logo for print (point 1)     |
| Content owner and "last updated" date on each page                | Footer                                                                              | Phase B: date from the content     |
| Bilingual content                                                 | English and Bengali, switch on each page                                            | Bengali review (owner answer 3)    |
| Skip to main content                                              | First focusable element                                                             | —                                  |
| Text size controls                                                | A-, A, A+ in the portal header (in the menu below 1024 px); the console utility bar | —                                  |
| Contrast scheme                                                   | Standard, Dark and High contrast                                                    | —                                  |
| Accessibility statement, website policy, privacy policy           | Footer links                                                                        | Content from the Board             |
| Help and contact                                                  | Help page p24, footer set, helpline on p06, p15, p22, p23                           | Helpline numbers (owner answer 10) |
| Documents: format and size on each link; tagged PDFs              | All download links say "PDF, 90 KB" and so on                                       | Phase B and R1-17 (tagged PDFs)    |
| Works on phones and tablets                                       | Phone-first layouts, checked at 320, 390 and 1280 px                                | —                                  |
| WCAG 2.0 level AA                                                 | WCAG 2.1 AA (§10, §11)                                                              | Audit before go-live               |
| No dependency on third-party sites for fonts or scripts           | Self-hosted fonts, no third-party script                                            | —                                  |
| Session time-out warning                                          | p21                                                                                 | —                                  |
| Sitemap, feedback, terms of use, hyperlink and copyright policies | Footer links; feedback form on p24                                                  | Board to give the content          |
