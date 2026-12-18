# R1-78 Profile in layout A: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the profile page (`/profile`, `/bn/profile`) on the layout-A components of R1-58: a compact summary strip, the section list at the left, each section as a compact card with 2 columns of values, and each edit form as a card with the field grid. The R1-61 fields stay. Behaviour, API, validation, texts and anchors do not change.

**Architecture:** Only markup and CSS change. `ProfileSummary` becomes a compact strip. `SectionRead` becomes a card (`section.rb-profile-sec.rb-compact`) with a head (`h2`, saved status, Edit), a `dl` of `div.rb-review-row` and an optional foot. `ProfileScreen` puts the section list and the cards into a new grid `rb-profile-layout`, moves the 2 contact links into the foot of the contact card, and shows the saved text as 1 small `role="status"` in the head of the card of its anchor. `SectionForm` becomes a card with a head, a body (error summary, notice, the required note, fields; owner answer OQ3 of 2026-12-18) and a foot (Save, Cancel). The 5 forms put their fields into `FieldGrid` and `FieldGridItem` of `@prb/ui`; the personal form uses `GroupHeading` and `ReadOnlyField` for the 2 values from the registration. `useSectionSave`, `personalBody.ts`, `formData.ts`, `marks.ts`, `messages.ts` and the API client do not change. All new CSS is in `packages/ui/src/styles/portal.css` under `.rb-portal`.

**Tech Stack:** React 19 and Next.js (`apps/portal`), plain CSS (`packages/ui/src/styles/portal.css`), Vitest with jsdom and `@testing-library/react`, Playwright with `@axe-core/playwright` (project `profile`: real API, PostgreSQL, Redis).

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §2, §3, §5 (D2, D3, D5), §6.1 to §6.5, §7 (W2, W4, W7, W8), §9.2 to §9.4.1. `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §14, §16. `ROADMAP.md` row R1-78. Test cases: `docs/superpowers/plans/items/R1-78-profile-layout-a.test-cases.md` (TC-R1-78-01 to TC-R1-78-57).

**Branch:** `item/R1-78-profile-layout-a` (exists; from `main` 5ecf0bd and 1 docs commit).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. Next.js (React) for the frontend. Vitest for tests.
- Each endpoint checks the login and the permission on the server (design §16). The item adds no endpoint. TC-R1-78-38 shows that the profile page keeps the checks.
- Every data change writes to the audit log (design §14). The item adds no data change. TC-R1-78-37 shows that each section save keeps its audit row; TC-R1-78-28, -35, -36 show that a refused or repeated save writes no second row.
- No secret in code, configuration files, logs or test fixtures. Test data is synthetic: invent names, dates and numbers.
- Error responses show no technical detail (TC-R1-78-26, -31, -35).

Lead rules for this branch (brief of 2026-12-17 and the lead decisions L1 to L5):

- **Do not change:** `apps/api/**`, `packages/profile/**`, `packages/db/**`, `packages/eligibility/**`, `apps/console/**`, `drives/**`, each migration, `.github/workflows/ci.yml`, `packages/ui/src/styles/tokens.css`, `recipes.css` and `additions.css`, `apps/portal/components/profile/useSectionSave.ts`, `personalBody.ts`, `formData.ts`, `marks.ts`, `messages.ts`, `format.ts`, `religionRead.tsx`, `apps/portal/lib/**`. If a task seems to need one of these files, stop and ask the lead agent.
- **Migrations:** none. If you think that you need one, stop and ask the lead agent first.
- **Texts:** do not change or remove a key of `packages/ui/i18n/en.json`, `bn.json`, `apps/portal/i18n/account.en.json`, `account.bn.json`. The plan needs no new key (P1). If the build needs a new text, add the key to both files, add it to a new export `R1_78_KEYS` of `packages/ui/test/support/i18n-later.ts`, add `R1_78_KEYS` to the filter of each hash test of `packages/ui/test/i18n-r1-*.test.ts`, and list the Bengali value in the PR body as a draft. English and Bengali only.
- **CSS:** each new rule is in `portal.css` and has `.rb-portal` in each selector. No `!important`. No `px` value for `font-size`. No new colour value (only `var(--...)` colours). No rule sets a `--density-*` token or `--container-max`. No new class name starts with `rb-drive-`, `rb-account` or `rb-dash`, and no profile TSX file uses the classes `rb-checks`, `rb-deadline`, `rb-card-body`, `rb-card-foot`, `rb-account-link` (TC-R1-62-29 (css) reads the class names of the profile files).
- **No inline style:** no `style` attribute and no `style={...}` (CSP).
- **Never log a candidate value:** no `console.` call in `apps/portal/components/profile/**`. No profile value in a log line, a span attribute or a span event.
- **e2e tests** use web-first waits only (`expect(locator)...`, `expect.poll`, `page.waitForRequest`, `page.waitForResponse`); no `page.waitForTimeout`. axe runs through `axeViolations` of `apps/portal/e2e/helpers.ts`. After a page load, wait with `loaded(page)` of `e2e/profile/screens/screens-world.ts` before a click on a header control; open the menu with `openMenu(page)` of the same file.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where the table "Changed existing tests" lists it. A test that fails and is not in the table: do not change it; report it to the lead agent with the failure text.
- **TDD:** each task with product code has a `test(red)` commit, then a `feat` or `fix` commit. A test that proves "no change" and passes at once goes into a `test(guard)` commit, and the commit message names it. Test names start with the test case ID. Each commit message ends with the attribution lines that the lead brief and the session of the builder give.
- A pixel value in a test has a tolerance of 0.5 px, at `size=100` if the test gives no size.
- Only the row R1-78 of `ROADMAP.md` changes. Other sessions edit other rows.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-78. Line 4 applies to the profile forms in part, and Task 5 copies it into its test step (TC-R1-78-46, -47):

> 4. **Names in Bengali, and names in English with different spellings or spaces.** Expected: [...] forms and PDFs show Bengali text correctly.

Points that the reviewers of this branch must check:

1. `git diff --name-only main...HEAD` has no file of the list "Do not change" (TC-R1-78-52).
2. The body of each `PUT` and the audit action of each save are equal to `main` (TC-R1-78-37). Task 3 shows this before the forms change, and the same tests stay green after Task 4.
3. No answer with no session and no answer of another candidate has a profile value (TC-R1-78-38).
4. No log line and no browser console line has a profile value (TC-R1-78-49, -50).
5. No label, hint, legend, option or help text of `main` is lost (TC-R1-78-08, -21). The texts that moved are in the PR body (OQ3).
6. Each existing test that changed is in the table "Changed existing tests", with its reason.

## Lead decisions (not owner approvals)

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | No right side column on the profile. Grid: section list (narrow, at most 240 px) and the cards. The summary card becomes a compact strip at the top and keeps the classes `rb-profile-card`, `rb-profile-name`, `rb-profile-id`, `rb-profile-meter`.                                                                                                                                                |
| L2  | Read view: each section is a compact card (the root has `rb-compact`); the head has the `h2` and the Edit button at the right (the accessible names and the `href` values of `main`); the body is a `dl` of `div.rb-review-row > dt + dd`, in 2 columns of label-above-value pairs from 768 px. The contact card keeps the 2 change buttons, in its foot. `nav.rb-secnav` and the section ids stay. |
| L3  | Edit view: the same place and id; a portal-local card with a head, the error summary and the notice at the top of the body, `FieldGrid` with the spans of the test-case table, a foot with Save (primary) and Cancel. `useSectionSave` does not change. `MasterSelects` renders `FieldGridItem` elements.                                                                                           |
| L4  | The saved text: as TC-R1-78-12 (1 small `role="status"` in the card head).                                                                                                                                                                                                                                                                                                                          |
| L5  | Each label, hint and help text stays. Only new keys.                                                                                                                                                                                                                                                                                                                                                |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Reason                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | No new text key. Each text of the new markup exists on `main` (`field.requiredNote`, `profile.accountDetails`, `profile.save`, `profile.cancel`, `profile.saved.*`, `profile.edit*`).                                                                                                                                                                                                                                                                                                                                                                                                                            | TC-R1-78-51; L5.                                                                                                                                                                                   |
| P2  | New classes: `rb-profile-layout`, `rb-profile-main`, `rb-profile-sec`, `rb-profile-sec-head`, `rb-profile-sec-body`, `rb-profile-sec-foot`, `rb-profile-values`, `rb-profile-saved`, `rb-profile-actions`, `rb-profile-note`, `rb-profile-reg`, `rb-profile-block`, `rb-profile-cellaction`, `rb-profile-notice-link`. Kept classes: `rb-profile-card`, `rb-avatar`, `rb-profile-id`, `rb-profile-name`, `rb-verified`, `rb-profile-meter`, `rb-secnav`, `rb-review-row`, `rb-dd-sub`. Not used any more on the profile: `rb-app`, `rb-app-2`, `rb-app-main`, `rb-panel*`, `rb-review`, `rb-grid-2`, `rb-group`. | The old tests keep their selectors (`rowValue`, `.rb-profile-meter`, `nav.rb-secnav`). The rules of `additions.css` for `rb-app` hide the list below 960 px; the new grid does not use them.       |
| P3  | The section list is at the left from 1024 px (`13rem`, 208 px at size 100). Below 1024 px it is above the cards, as a row of 5 links that wraps.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | At 768 px a list at the left leaves a field grid of 462 px: 1 column. TC-R1-78-19 wants 2 columns from 768 px. On `main` the list is hidden below 960 px.                                          |
| P4  | The personal field grid has the order of `main` and no forced row start. At 1280 px: row 1 `Father's name` (span 2); row 2 `Mother's name` (span 2); row 3 `Gender`, `Category`, `Marital status`; row 4 `Husband's name in full` (when married), `Religion`, `Religion (other)` (when Others), `Community`.                                                                                                                                                                                                                                                                                                     | The span table and the order of `main` put `Marital status` in the last cell of its row. A forced row start leaves the third column empty on 4 of 5 rows (brief: "no large empty space"). See OQ4. |
| P5  | `ProfileScreen` keeps the wrapper `div id="<section>"` around each form. The form card has no id; it has `aria-labelledby` its `h2`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The anchors of PR #70 and `profile-section-anchor.test.ts` do not change.                                                                                                                          |
| P6  | A new function `savedAnchorOf(key)` gives the section whose card shows the saved text: the keys `profile.saved.personal`, `.aadhaar`, `.aadhaarRemoved` give `personal`; `.address`, `.education`, `.languages` give their section. When this section shows its form (`?saved=x&edit=x`, no link of the page makes this URL), the text is 1 `p.rb-profile-saved[role="status"]` above the form, in the wrapper.                                                                                                                                                                                                  | TC-R1-78-12: exactly 1 `status` element, only with `?saved=`. `messages.ts` does not change (TC-R1-78-52).                                                                                         |
| P7  | The foot of the form card: `Save` (primary), then `Cancel` (tertiary link), in the DOM and on the screen; the text `Fields marked * are required.` at the right (changed by owner answer OQ3 of 2026-12-18: the note is at the top of the body, before the fields). On `main`: Cancel at the left, Save at the right, the text at the top of the body.                                                                                                                                                                                                                                                           | Revamp §6.2 item 4 (foot of the step card); TC-R1-78-20, -42.                                                                                                                                      |
| P8  | The submit button is `Button` of `@prb/ui` with `type="submit"` and `busy={save.busy}`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | TC-R1-78-20 ("the submit button shows its busy state"). `useSectionSave` already refuses a second submit.                                                                                          |
| P9  | The fields in a grid cell have no `width` prop (`xs`, `sm`, `md` go): each control fills its cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | TC-R1-78-19 ("each input and select has the width of the grid" at 375 px).                                                                                                                         |
| P10 | The `Remove` button of a qualification is in a grid cell after `Grade` (`div.rb-span-1.rb-profile-cellaction`, aligned to the bottom of the cell).                                                                                                                                                                                                                                                                                                                                                                                                                                                               | TC-R1-78-16 row 3.                                                                                                                                                                                 |
| P11 | The 2 values from the registration show as `GroupHeading` (an `h3`) and 2 `ReadOnlyField` in a `FieldGrid` of their own. The name hint is the `hint` of the field (under the label, above the value).                                                                                                                                                                                                                                                                                                                                                                                                            | Revamp §6.2 item 4; TC-R1-78-13. `ReadOnlyField` is a `role="group"` with `aria-labelledby`: see X4.                                                                                               |
| P12 | The error text of a field stays where `TextField`, `SelectField` and `ChoiceGroup` put it: after the control, in the same grid cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | "Behaviour does not change"; `packages/ui/src/form/*` does not change.                                                                                                                             |
| P13 | The legend of an address block and of a qualification block (`fieldset.rb-fieldset.rb-profile-block > legend.rb-legend`) has the look of `GroupHeading` (help size, weight 700, capitals). It stays a `legend` (no heading).                                                                                                                                                                                                                                                                                                                                                                                     | TC-R1-78-40 ("`h3` or a non-heading group title"); the tests find the blocks with `getByRole('group', { name })`.                                                                                  |
| P14 | The link of a D5 notice gets the class `rb-profile-notice-link` (`inline-flex`, `min-height: var(--target-min)`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Revamp §6.3: a link on its own line is a target of 44 px on a phone. TC-R1-78-45 then also runs on the `OLD` view.                                                                                 |
| P15 | The tests of the unchanged behaviour (anchors, D5, R1-61 rules, 2 tabs, double click, audit, access, log-in) are written and run **before** the forms change (Task 3), with selectors that do not depend on the layout (ids, roles, labels, URLs, requests, audit rows). They stay green after Task 4.                                                                                                                                                                                                                                                                                                           | The strongest proof of "behaviour does not change". They are `test(guard)` commits.                                                                                                                |
| P16 | TC-R1-78-52 and TC-R1-78-56 are commands of Task 6, not Vitest tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | A unit test must not depend on the git history of the machine.                                                                                                                                     |
| P17 | e2e seeds: `FULL` = `world.seedFull(id)`, then `PUT languages` with `LANG1` (version 5), then `PUT aadhaar` with `AA1` (version 6). `seedFull` writes no Aadhaar number and only Bengali. The boards of `seedFull` are `WBBSE` and `WBCHSE`, with no roll number. A test reads the version from `world.profileRow` and takes each audit count after the seed.                                                                                                                                                                                                                                                    | `apps/portal/e2e/profile/world.ts` on `main`.                                                                                                                                                      |

## Changes to the test-case file (the lead agent makes them before the build)

| TC                    | Change                                                                                                                                                                                                                                                                                                                                            | Reason                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| TC-R1-78-14           | Old: `Husband's name in full` is "on the same row, right of" `Marital status`. New: it is the next field in the DOM and the next cell in the visual order (at 1280 px the first cell of the next row). `Religion (other)` stays "on the same row, right of `Religion`". **This sentence is not marked as a proposal: the lead agent must agree.** | P4.                                                                                                       |
| TC-R1-78-13           | Old: the name hint is "under the value". New: under the label, above the value (the order of `ReadOnlyField`, TC-R1-61-114).                                                                                                                                                                                                                      | P11.                                                                                                      |
| TC-R1-78-18           | Old: the Aadhaar hint is "under" the input. New: between the label and the input (the order of `TextField`, as on `main`).                                                                                                                                                                                                                        | P12.                                                                                                      |
| TC-R1-78-26           | Old: the error text is "between the label and the control". New: after the control, inside the grid cell of the field (`#<id>-error`).                                                                                                                                                                                                            | P12.                                                                                                      |
| TC-R1-78-15, -21      | Old: "9 fields in the permanent block, 8 in the communication block". New: for a West Bengal address 8 controls in the permanent block (7 `permanent.*` names and `confirmPermanentStateCode`) and 7 in the communication block; for another state the 2 `...Code` names become the 2 `...Name` names (9 different names for each prefix).        | `MasterSelects` on `main` mounts 1 pair at a time.                                                        |
| TC-R1-78-34           | `Jharkhand` reads `Assam`.                                                                                                                                                                                                                                                                                                                        | The masters fixture of the e2e world has Assam, Delhi and West Bengal (as TC-R1-61-103).                  |
| TC-R1-78-01, -02 note | "it goes above the cards below 768 px" reads "below 1024 px".                                                                                                                                                                                                                                                                                     | P3.                                                                                                       |
| TC-R1-78-53, -54      | The new `profile` part of the baseline is `{ compactCount: 9, inputHeight: 32, labelFontSize: "12.5px", bodyFontSize: "16px", cardPadding: null }`. `bodyFontSize` is the font size of `main` (it does not change); `cardPadding` reads `.rb-panel-body, .rb-card`, which the profile no longer has.                                              | `readPageSizes` of `e2e/profile/drives/sizes.ts` does not change (the `drives` part must keep its bytes). |
| TC-R1-78-50           | `static-rules.test.ts` reads `apps/portal/test/profile-static.test.ts` (new file).                                                                                                                                                                                                                                                                | No file `static-rules.test.ts` exists.                                                                    |
| TC-R1-78-45           | A radio is measured by the box of its `label.rb-choice`. The test also runs on `/profile` with `OLD` (the 2 notice links).                                                                                                                                                                                                                        | The radio input is 24 px; its label is the target. P14.                                                   |
| TC-R1-78-56           | TC-R1-12-65 and TC-R1-12-67 go from "stay green with no change" to the table "Changed existing tests" (X3, X4).                                                                                                                                                                                                                                   | L2 (the contact links are inside `#contact`); P11.                                                        |

## Changed existing tests (list them in the PR body)

Change only the lines that a row names. Each changed test keeps its ID.

| No. | Test (file)                                                                                                                                 | Old -> new                                                                                                                                                                                                                                                                                                                                                                                                              | Why                                                         | Task |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---- |
| X1  | `TC-R1-59-45 other portal screens keep their sizes` (`e2e/profile/drives/layout-guard.spec.ts`) and `e2e/profile/baseline/r1-59-sizes.json` | Old: `expect(profile.compactCount).toBe(0)`, `expect(profile.inputHeight).toBe(48)`, baseline `profile` = `{ 0, 48, "16px", "16px", "24px 32px" }`. New: `toBe(9)`, `toBe(32)`, baseline `profile` = `{ compactCount: 9, inputHeight: 32, labelFontSize: "12.5px", bodyFontSize: "16px", cardPadding: null }` (recorded with `R1_59_RECORD=1`). The `drives` part keeps its bytes; `drivesPage.compactCount` stays `3`. | Revamp §6.5; TC-R1-78-53                                    | 4    |
| X2  | `TC-R1-62-30 guard: the profile screen keeps its present sizes` (`e2e/profile/screens/drives-layout.spec.ts`)                               | New title: `TC-R1-62-30 the profile screen has the layout-A sizes`. `expect(sizes).toEqual(baseline.profile)` stays (new baseline). Old: `.rb-compact` count `0`, `Father's name` `48`. New: count `9`, `32`.                                                                                                                                                                                                           | TC-R1-78-54                                                 | 4    |
| X3  | `TC-R1-12-65 the read view shows the full profile and no full Aadhaar number` (`e2e/profile/read-view.spec.ts`)                             | Old: `await expect(contact.getByRole('link')).toHaveCount(0);`. New: `await expect(contact.getByRole('link')).toHaveText(['Change mobile number', 'Change email ID']);` and `await expect(contact.getByRole('link', { name: /^Edit/ })).toHaveCount(0);`. The intent stays (R1-12 Q9: the contact section has no Edit link).                                                                                            | L2; TC-R1-78-10                                             | 2    |
| X4  | `TC-R1-12-67 the personal form saves, shows the status and writes 1 audit event` (`e2e/profile/personal-form.spec.ts`)                      | Old: `page.getByLabel("Candidate's name")` and `page.getByLabel('Date of birth')` have count `0`. New: `form.getByRole('textbox', { name: "Candidate's name" })` and `form.getByRole('textbox', { name: 'Date of birth' })` have count `0`, and `form.locator('input[name="name"], input[name="dateOfBirth"]')` has count `0`. The intent stays (the 2 values have no input).                                           | P11: `getByLabel` also finds a group with `aria-labelledby` | 4    |
| X5  | `TC-R1-62-29 (css) ...` (`packages/ui/test/portal-scope.test.ts`)                                                                           | No change is expected. Listed so that the reviewer checks it: the test reads the class names of the profile TSX files.                                                                                                                                                                                                                                                                                                  | Global Constraints, CSS                                     | 2, 4 |

Expected to stay green with no change: `apps/portal/test/profile-*.test.ts` (all 10 files), TC-R1-12-66, -68 to -76, -81, TC-R1-58-17, -44 (b), -45, -47 (a), TC-R1-61-100 to -112.

## File structure

```
packages/ui/
  src/styles/portal.css                          + the block "Profile in layout A (R1-78)"
  test/portal-scope.test.ts                      + describe 'the profile rules of R1-78 (CSS)'
  test/i18n-r1-78.test.ts                        NEW  TC-R1-78-51
apps/portal/
  components/profile/ProfileSummary.tsx          strip markup
  components/profile/SectionRead.tsx             card markup; props status, foot
  components/profile/savedAnchor.ts              NEW  savedAnchorOf
  components/profile/ProfileScreen.tsx           layout grid, contact foot, saved status
  components/profile/PendingNotices.tsx          class of the link
  components/profile/SectionForm.tsx             form card
  components/profile/PersonalForm.tsx, AddressForm.tsx, AddressFields.tsx, MasterSelects.tsx,
  components/profile/EducationForm.tsx, LanguagesForm.tsx, AadhaarForm.tsx     field grid
  test/profile-layout-read.test.ts               NEW  TC-R1-78-03, -04, -08, -25 (read), -50 (read)
  test/profile-layout-forms.test.ts              NEW  TC-R1-78-20, -21, -25 (form), -27, -31 (unit), -50 (forms)
  test/profile-static.test.ts                    NEW  TC-R1-78-50 (static), -51 (static), -55 (static)
  e2e/helpers.ts                                 + V375
  e2e/profile/layout-a/world-a.ts                NEW  seeds and helpers
  e2e/profile/layout-a/read-view.spec.ts         NEW  TC-R1-78-01, -02, -05, -07 (read), -09 to -12
  e2e/profile/layout-a/anchors.spec.ts           NEW  TC-R1-78-22, -23, -24
  e2e/profile/layout-a/behaviour.spec.ts         NEW  TC-R1-78-28, -29, -30, -32, -33, -35 to -39
  e2e/profile/layout-a/forms.spec.ts             NEW  TC-R1-78-06, -07 (edit), -13 to -19, -26, -31, -34
  e2e/profile/layout-a/a11y.spec.ts              NEW  TC-R1-78-40, -41, -42, -45, -48
  e2e/profile/layout-a/sizes.spec.ts             NEW  TC-R1-78-43, -44, -46, -47, -57
  e2e/profile/layout-a/logs.spec.ts              NEW  TC-R1-78-49
  e2e/profile/layout-a/shots.spec.ts             NEW  screenshots (Task 6)
  e2e/profile/read-view.spec.ts                  X3
  e2e/profile/personal-form.spec.ts              X4
  e2e/profile/drives/layout-guard.spec.ts        X1
  e2e/profile/baseline/r1-59-sizes.json          X1 (the `profile` part)
  e2e/profile/screens/drives-layout.spec.ts      X2
docs/ux/screens/r1-78/                           NEW  README.md and the PNG files
docs/ux/README.md, ROADMAP.md (row R1-78 only)
```

## Commands

```bash
# The packages must be built before a unit test of an app or an e2e run.
pnpm turbo run build --filter='./packages/*'

# Unit
pnpm --filter @prb/ui exec vitest run test/<file>
pnpm --filter portal exec vitest run test/<file>
pnpm --filter @prb/ui test
pnpm --filter portal test

# e2e of the portal (real API, PostgreSQL, Redis; needs Docker). Build the portal first.
pnpm turbo run build --filter=portal
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=profile <spec> --trace off

# Static checks
pnpm lint && pnpm typecheck && pnpm format:check
```

## Task order

Task 1, then Task 2, then Task 3, then Task 4, then Task 5, then Task 6. The tasks share `portal.css`, `ProfileScreen.tsx` and the e2e world (fixed ports, 1 database), so they do not run at the same time. When `main` moves, merge it (no rebase, no force-push). If the merge brings new text keys of another item, add the `R1_nn_KEYS` list of that item to the filter of `i18n-r1-78.test.ts`; do not change its hash.

---

### Task 1: `@prb/ui`: the CSS rules of the profile, the text guard, `V375`

**Files:**

- Modify: `packages/ui/src/styles/portal.css`, `packages/ui/test/portal-scope.test.ts`, `apps/portal/e2e/helpers.ts`
- Create: `packages/ui/test/i18n-r1-78.test.ts`

**Interfaces:**

`apps/portal/e2e/helpers.ts`: `export const V375 = { width: 375, height: 812 };` (after `V390`).

CSS: a new block at the end of `portal.css`. The declarations below are the contract of the tests. The builder can add declarations that the tests do not name (for example the wrap of the strip, the look of the progress bar), inside the rules of "Global Constraints". The rules have a higher specificity than the old rules of `additions.css` and `recipes.css` for the kept classes, so no old file changes.

```css
/* ---------- Profile in layout A (R1-78, revamp §6.5) ---------- */
/* Summary strip. */
.rb-portal .rb-profile-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--density-gap-row) var(--density-gap-col);
  padding: var(--density-card-pad);
  margin: 0 0 0.75rem;
  background: var(--surface);
  border: var(--border-card) solid var(--line);
  border-radius: var(--radius-lg);
}
.rb-portal .rb-profile-card .rb-avatar {
  flex: none;
  width: 2.5rem;
  height: 2.5rem;
  font-size: 1rem;
}
.rb-portal .rb-profile-card .rb-profile-id {
  flex: 1 1 14rem;
  min-width: 0;
}
.rb-portal .rb-profile-card .rb-profile-name {
  font-size: 1.0625rem;
  line-height: 1.5rem;
  overflow-wrap: anywhere;
}
html[lang='bn'] .rb-portal .rb-profile-card .rb-profile-name {
  font-size: 1.125rem;
}
.rb-portal .rb-profile-card :is(.rb-profile-reg, .rb-verified) {
  margin: 0;
  font-size: var(--density-label);
  overflow-wrap: anywhere;
}
.rb-portal .rb-profile-card .rb-profile-meter {
  flex: 0 1 18rem;
  min-width: min(100%, 12rem);
}
/* Section list and cards. */
.rb-portal .rb-profile-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem var(--density-gap-col);
  align-items: start;
}
@media (width >= 1024px) {
  .rb-portal .rb-profile-layout {
    grid-template-columns: minmax(0, 13rem) minmax(0, 1fr);
  }
}
.rb-portal .rb-profile-layout .rb-secnav {
  display: block;
  position: static;
}
.rb-portal .rb-profile-layout .rb-secnav ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}
.rb-portal .rb-profile-layout .rb-secnav a {
  min-height: max(2rem, var(--target-min));
  min-width: var(--target-min);
}
@media (width >= 1024px) {
  .rb-portal .rb-profile-layout .rb-secnav {
    position: sticky;
    top: 0.75rem;
  }
  .rb-portal .rb-profile-layout .rb-secnav ul {
    display: grid;
  }
}
.rb-portal .rb-profile-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
  min-width: 0;
}
.rb-portal .rb-profile-main > .rb-notice {
  margin: 0;
}
.rb-portal .rb-profile-notice-link {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
}
/* Section card: head, values or body, foot. */
.rb-portal .rb-profile-sec {
  min-width: 0;
  background: var(--surface);
  border: var(--border-card) solid var(--line);
  border-radius: var(--radius-lg);
}
.rb-portal
  :is(.rb-profile-sec-head, .rb-profile-sec-body, .rb-profile-sec-foot, .rb-profile-values) {
  padding: var(--density-card-pad);
}
.rb-portal .rb-profile-sec-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.75rem;
  border-bottom: var(--border-card) solid var(--line-soft);
}
.rb-portal .rb-profile-sec-head h2 {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.5rem;
}
html[lang='bn'] .rb-portal .rb-profile-sec-head h2 {
  font-size: 1.125rem;
}
.rb-portal .rb-profile-sec-head > .rb-btn {
  margin-left: auto;
}
.rb-portal .rb-profile-saved {
  margin: 0 0 0 auto;
  font-size: var(--density-help);
  line-height: 1rem;
  color: var(--ink-muted);
}
.rb-portal .rb-profile-saved + .rb-btn {
  margin-left: 0;
}
.rb-portal .rb-profile-values {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--density-gap-row) var(--density-gap-col);
  margin: 0;
}
@media (width >= 768px) {
  .rb-portal .rb-profile-values {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.rb-portal .rb-profile-values .rb-review-row {
  display: block;
  min-width: 0;
  padding: 0;
  border: 0;
}
.rb-portal .rb-profile-values dt {
  font-size: var(--density-label);
  line-height: 1rem;
  font-weight: var(--density-label-weight);
  color: var(--ink-muted);
}
.rb-portal .rb-profile-values dd {
  margin: 0.125rem 0 0;
  overflow-wrap: anywhere;
}
.rb-portal .rb-profile-values .rb-dd-sub {
  font-size: var(--density-help);
  line-height: 1rem;
}
.rb-portal .rb-profile-sec-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
}
.rb-portal .rb-profile-sec-body > :is(.rb-notice, .rb-errsum, .rb-grouphead) {
  margin: 0;
}
.rb-portal .rb-profile-block > .rb-legend {
  margin-bottom: 0.5rem;
  font-size: var(--density-help);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-muted);
}
.rb-portal .rb-fieldgrid > .rb-profile-cellaction {
  align-self: end;
}
.rb-portal .rb-profile-sec-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  border-top: var(--border-card) solid var(--line-soft);
  background: var(--surface-sunken);
  border-radius: 0 0 var(--radius-lg) var(--radius-lg);
}
.rb-portal .rb-profile-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.rb-portal .rb-profile-note {
  margin: 0 0 0 auto;
  font-size: var(--density-help);
  line-height: 1rem;
  color: var(--ink-muted);
}
@media (width < 768px) {
  .rb-portal .rb-profile-sec-foot,
  .rb-portal .rb-profile-actions {
    flex-direction: column;
    align-items: stretch;
  }
  .rb-portal .rb-profile-note {
    margin-left: 0;
  }
}
```

Add the Bengali line heights of the small texts (`.rb-profile-saved`, `.rb-profile-note`, `.rb-profile-values dt`, `.rb-profile-values .rb-dd-sub`, `.rb-profile-block > .rb-legend`): `1.125rem`, and `1.375rem` below 768 px, in the form of the rule for `.rb-stepcard-saved` in `portal.css`.

- [ ] **Step 1: Write the tests.**
  - `packages/ui/test/portal-scope.test.ts`, a new `describe('the profile rules of R1-78 (CSS)')` (helpers `parseRules`, `rulesWith`, `valueOf`, `stripComments` of `./support/css.js`; `profileRules(rules)` = the rules whose selector contains `rb-profile-`, or `.rb-profile-layout`, or `.rb-secnav`; `at(media)` as in `TC-R1-62-02 (css)`):
    - `it('TC-R1-78-55 (css) the profile rules stay in the portal scope', ...)`: `profileRules` has 20 rules or more. Each rule of `portal.css` has `.rb-portal` in each selector and no selector has `.rb-console`. `stripComments(css)` has no `!important`. The rules with a `--density-*` declaration have the selectors `.rb-portal`, `.rb-portal`, `html[lang='bn'] .rb-portal`, `html[lang='bn'] .rb-portal` (sorted), and exactly 1 rule sets `--container-max`. In each rule of `profileRules`: no `font-size` value matches `/px/`; no declaration value matches `/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/` (no new colour); no property starts with `--density-`.
    - `it('TC-R1-78-01 (css) the section list is at the left from 1024 px', ...)`: with no media, `.rb-portal .rb-profile-layout` has `display` `grid` and `grid-template-columns` `minmax(0, 1fr)`; with media `(width >= 1024px)` it has `minmax(0, 13rem) minmax(0, 1fr)`.
    - `it('TC-R1-78-02 (css) the section list shows at each width and keeps the target size', ...)`: with no media, `.rb-portal .rb-profile-layout .rb-secnav` has `display` `block`; `.rb-portal .rb-profile-layout .rb-secnav a` has `min-height` `max(2rem, var(--target-min))`.
    - `it('TC-R1-78-05 (css) the values are in 2 columns from 768 px', ...)`: with no media, `.rb-portal .rb-profile-values` has `grid-template-columns` `minmax(0, 1fr)`; with media `(width >= 768px)` it has `repeat(2, minmax(0, 1fr))`; `.rb-portal .rb-profile-values .rb-review-row` has `display` `block`; `.rb-portal .rb-profile-values dd` has `overflow-wrap` `anywhere`.
    - `it('TC-R1-78-06 (css) the cards use the density tokens', ...)`: `.rb-portal .rb-profile-card` and `.rb-portal :is(.rb-profile-sec-head, .rb-profile-sec-body, .rb-profile-sec-foot, .rb-profile-values)` have `padding` `var(--density-card-pad)`; `.rb-portal .rb-profile-values dt` has `font-size` `var(--density-label)` and `font-weight` `var(--density-label-weight)`; `.rb-portal .rb-profile-values .rb-dd-sub` has `font-size` `var(--density-help)`; `.rb-portal .rb-profile-sec-head h2` has `font-size` `1.0625rem` and the `bn` rule has `1.125rem`.
    - `it('TC-R1-78-12 (css) the saved text has the help size', ...)`: `.rb-portal .rb-profile-saved` has `font-size` `var(--density-help)` and `color` `var(--ink-muted)`.
    - `it('TC-R1-78-20 (css) the foot of the form card', ...)`: `.rb-portal .rb-profile-note` has `font-size` `var(--density-help)`; with media `(width < 768px)`, `.rb-portal .rb-profile-sec-foot` has `flex-direction` `column`.
    - `it('TC-R1-78-45 (css) the link of a notice keeps the target size', ...)`: `.rb-portal .rb-profile-notice-link` has `display` `inline-flex` and `min-height` `var(--target-min)`.
  - `packages/ui/test/i18n-r1-78.test.ts` (the form of `i18n-r1-62.test.ts`; it reads `packages/ui/i18n/en.json`, `bn.json` and, through `repoDir` of `./support/css.js`, `apps/portal/i18n/account.en.json`, `account.bn.json`):
    - `it('TC-R1-78-51 the keys and values of main do not change', ...)`: for each of the 4 files, the SHA-256 of `JSON.stringify(Object.entries(messages))` is equal to a constant. Compute the 4 constants now, on this branch, before any product change. `checkTranslations(en, bn)` is `[]`. Each pair of files has the same key set.
    - `it('TC-R1-78-51 each text of the profile is in en.json and bn.json', ...)`: each key that starts with `profile.`, and `field.requiredNote`, `field.year`, `frame.category`, `shell.language`, `review.change`, `upload.remove`, `errsum.one`, `errsum.many`, `account.contact.changeMobile`, `account.contact.changeEmail` (the last 2 in the account files) is in both files of its pair with a value that is not `''`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/ui exec vitest run test/portal-scope.test.ts test/i18n-r1-78.test.ts`
      Expected: the 8 CSS tests FAIL (no rule `.rb-portal .rb-profile-layout`; `profileRules` is empty). The 2 tests of `i18n-r1-78.test.ts` PASS at once (guard tests).
- [ ] **Step 3: Commit the tests.** `git commit -m "test(red): TC-R1-78-55 (css) and the CSS parts of TC-R1-78-01, -02, -05, -06, -12, -20, -45; test(guard): TC-R1-78-51"`
- [ ] **Step 4: Write the code:** the CSS block and `V375`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test` — PASS (all files; TC-R1-58-01, -02, -03, TC-R1-59-46 and TC-R1-62-29 (css) pass with no change). `pnpm lint && pnpm format:check` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): portal CSS of the profile in layout A (R1-78)"`

---

### Task 2: Read view in layout A: strip, section list, cards, saved text

**Files:**

- Modify: `apps/portal/components/profile/ProfileSummary.tsx`, `SectionRead.tsx`, `ProfileScreen.tsx`, `PendingNotices.tsx`
- Create: `apps/portal/components/profile/savedAnchor.ts`
- Modify (X3): `apps/portal/e2e/profile/read-view.spec.ts`
- Test: `apps/portal/test/profile-layout-read.test.ts` (new), `apps/portal/test/profile-static.test.ts` (new), `apps/portal/e2e/profile/layout-a/world-a.ts` (new), `apps/portal/e2e/profile/layout-a/read-view.spec.ts` (new)

**Interfaces:**

```ts
// ProfileSummary.tsx: the signature does not change.
export function ProfileSummary(props: ProfileSummaryProps): ReactElement;
// Markup: div.rb-profile-card.rb-compact >
//   span.rb-avatar[aria-hidden="true"],
//   div.rb-profile-id > (p.rb-profile-name, p.rb-profile-reg with the Identifier, p.rb-verified with 2 span),
//   div.rb-profile-meter > (p > strong + optional span, progress[max=5][value][aria-label]).
// No rb-panel, no rb-small, no heading.

// SectionRead.tsx
export interface SectionReadProps {
  lang: Lang;
  id: EditableSection | 'contact';
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  edit?: EditableSection;
  /** The saved text of this section (?saved=): 1 p.rb-profile-saved[role="status"] in the head. */
  status?: string | undefined;
  /** The actions under the rows (the contact section: the 2 change links). */
  foot?: ReactNode;
}
export function SectionRead(props: SectionReadProps): ReactElement;
// Markup: section.rb-profile-sec.rb-compact#<id>[aria-labelledby="<id>-title"] >
//   div.rb-profile-sec-head > (h2#<id>-title, optional p.rb-profile-saved[role="status"],
//     optional Button variant="secondary" size="sm" icon="pen" href="?edit=<edit>#<edit>"
//     with span[aria-hidden="true"] t('profile.edit') and span.rb-sr t(EDIT_KEYS[edit])),
//   dl.rb-profile-values > div.rb-review-row (key = row.label) > (dt, dd),
//   optional div.rb-profile-sec-foot.

// savedAnchor.ts
import type { MessageKey } from '@prb/ui';
import type { EditableSection } from './SectionRead';
/**
 * The section whose card shows the saved text of the key. 'profile.saved.personal',
 * 'profile.saved.aadhaar' and 'profile.saved.aadhaarRemoved' give 'personal';
 * 'profile.saved.address', '.education', '.languages' give their section.
 * undefined or another key gives undefined. Never throws.
 */
export function savedAnchorOf(key: MessageKey | undefined): EditableSection | undefined;

// ProfileScreen.tsx: ProfileScreenProps, ProfileScreen and profilePage keep their signatures.
```

`ProfileScreen` markup after the `PageHeader` and the `ProfileSummary`:

```tsx
<div className="rb-profile-layout">
  <nav className="rb-secnav rb-compact" aria-label={t(lang, 'profile.sectionsNav')}>
    …the ul of main…
  </nav>
  <div className="rb-profile-main">
    <PendingNotices lang={lang} pendingSections={profile.pendingSections} />
    …the 5 sections in the order of main…
  </div>
</div>
```

- The success `Notice` of `main` goes. `const savedAt = savedAnchorOf(savedKey)`; a read card gets `status={savedAt === id && savedKey !== undefined ? t(lang, savedKey) : undefined}`. A section that shows its form gets, when `savedAt` is its anchor, `<p className="rb-profile-saved" role="status">` as the first child of its wrapper `div id` (P6).
- The contact card gets `foot` = the 2 `Button variant="secondary"` links of `main` (`languageHref(ACCOUNT_ROUTES.changeMobile, lang)`, `languageHref(ACCOUNT_ROUTES.changeEmail, lang)`, the texts `at(lang, 'account.contact.changeMobile')`, `at(lang, 'account.contact.changeEmail')`). The `p` with the 2 buttons under the card goes.
- The rows, the values, the Aadhaar actions (`?edit=aadhaar#personal`, `?edit=aadhaar&remove=1#personal`) and the `rb-dd-sub` hints do not change.
- `PendingNotices`: the `a` gets `className="rb-profile-notice-link"`. No other change.

`apps/portal/e2e/profile/layout-a/world-a.ts` (helpers of all specs of this item):

```ts
export {
  boxOf,
  cutTexts,
  contentBoxOf,
  loaded,
  openMenu,
  inFirstScreen,
  bottomOf,
  columnsOf,
  type Box,
} from '../screens/screens-world';
/** A1 with FULL (P17): seedAccount, seedFull(id, changes), logIn, PUT languages LANG1 (version 5), PUT aadhaar AA1 (version 6). Returns the account. */
export async function fullA1(
  page: Page,
  world: World,
  changes?: Partial<FullValues>,
): Promise<CandidateAccount>;
/** A1 with OLD: seedAccount, seedOld, logIn; with aadhaar true also PUT aadhaar AA1 (version 5). */
export async function oldA1(
  page: Page,
  world: World,
  options?: { aadhaar?: boolean },
): Promise<CandidateAccount>;
/** A2 with no profile row: seedAccount, logIn. */
export async function emptyA2(page: Page, world: World): Promise<CandidateAccount>;
/** '/bn' before the path for Bengali. */
export function langPath(path: string, lang: 'en' | 'bn'): string;
/** The count of audit_event rows of the account with the action. */
export async function auditCount(world: World, accountId: string, action: string): Promise<number>;
/** The PUT requests of the page: path and JSON body. */
export function recordPuts(page: Page): { path: string; body: unknown }[];
/** The FORMS of the test-case file: query, anchor, saved value. */
export const FORMS: readonly { query: string; anchor: string; saved: string }[];
/** As smallTargets of screens-world, but a radio is measured by the box of its label.rb-choice. */
export async function smallTargetsA(page: Page, min: number): Promise<string[]>;
```

`FORMS` = `?edit=personal` / `personal` / `personal`; `?edit=address` / `address` / `address`; `?edit=education` / `education` / `education`; `?edit=languages` / `languages` / `languages`; `?edit=aadhaar` / `personal` / `aadhaar`; `?edit=aadhaar&remove=1` / `personal` / `aadhaarRemoved`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/profile-layout-read.test.ts` (jsdom; the mocks of `next/navigation`, `next/headers` and `../lib/candidate-api.server` as in `profile-legacy-screen.test.ts`; views `FULL`, `FULL_B`, `OLD`, `EMPTY` written in the test with invented values: `FULL` = name `ANANYA MONDAL`, born `2003-08-14`, `SUBRATA MONDAL`, `MITA MONDAL`, `female`, `OBC`, `married`, `RAHUL DAS`, `hinduism`, community `null`, Aadhaar `{ last4: '2346' }`, contact `9876500001` and `ananya@example.test`, the address of `profile-legacy-screen.test.ts` with `communicationSameAsPermanent` `true`, 2 education items (`marks` `78.25` on item 0, `grade` `A+` on item 1, a roll number on item 0), 2 languages; `FULL_B` = `FULL` with `unmarried`, `husbandName` `null`, `religion` `other`, `religionOther` `Sarna`, `community` `rajbansi`, `category` `SC`; `OLD` = `FULL` with `maritalStatus` `null`, no marks, no grade, `pendingSections` `['personal', 'education']`; `EMPTY` = only the name, the date of birth and the contact, `completeSections` `['contact']`):
    - `it('TC-R1-78-03 the summary strip', ...)`: `ProfileSummary` with name `ANANYA MONDAL`, number `WBPRB26R0000001`. (a) `completeCount` 5, `canApply` true, `en`: the root is `div.rb-profile-card.rb-compact`; the text nodes in DOM order hold `AM`, `ANANYA MONDAL`, `Registration no. `, `WBPRB26R0000001`, `Mobile number verified`, `Email ID verified`, `5 of 5 sections complete`, `You can apply to open advertisements.` in this order (compare the index of each text in `root.textContent`); `.rb-avatar` has `aria-hidden="true"`; the number is the text of 1 `.rb-id` element; 1 `progress` with `max` `5`, `value` `5`, `aria-label` `5 of 5 sections complete`; the classes `rb-profile-name`, `rb-profile-id`, `rb-profile-meter` each match 1 element. (b) `completeCount` 3, `canApply` true: `3 of 5 sections complete`, `value` `3`, the text of `profile.canApply`. (c) `completeCount` 1, `canApply` false, `bn`: `t('bn', 'profile.sectionsComplete', { n: '১' })`; no text of `t('bn', 'profile.canApply')`; `.rb-id` is `WBPRB26R0000001`. In (a) to (c): no `h1`, no `h2`.
    - `it('TC-R1-78-04 the section card: head, Edit link, rows', ...)`: `SectionRead` for `personal`, `address`, `education`, `languages` with `edit` = the id, and `contact` with no `edit`; `en` then `bn`; 2 rows each. For each editable section: the root is `section.rb-profile-sec.rb-compact` with `id` = the section and `aria-labelledby` = the `id` of its `h2`; `.rb-profile-sec-head` holds the `h2` and, after it, exactly 1 `a`; the `href` is `?edit=<section>#<section>`; the `a` has 1 `svg`; the text of its `span[aria-hidden="true"]` is `t(lang, 'profile.edit')`; the text of its `.rb-sr` is `Edit personal details`, `Edit address`, `Edit education`, `Edit language` (the `bn` values of `profile.edit.*` in `bn`). `contact`: no `a` in the head. Each row is 1 `.rb-review-row` with exactly 1 `dt` and 1 `dd`, inside `dl.rb-profile-values`. With `status: 'Saved text'`: exactly 1 `[role="status"]`, in the head, with the class `rb-profile-saved`; with no `status`: 0. With `foot`: 1 `.rb-profile-sec-foot` after the `dl`; with no `foot`: 0.
    - `it('TC-R1-78-08 no label or help text of main is lost in the read view', ...)`: `ProfileScreen` with each of the 4 views, `en` and `bn`. `READ_KEYS` (kept in the test) = `profile.title`, `profile.intro`, `profile.sectionsNav` (the `aria-label` of the `nav`), `profile.mobileVerified`, `profile.emailVerified`, `profile.section.personal`, `.contact`, `.address`, `.education`, `shell.language`, `profile.field.name`, `profile.hint.name`, `profile.field.dateOfBirth`, `.fatherName`, `.motherName`, `.gender`, `frame.category`, `profile.field.maritalStatus`, `.religion`, `.community`, `.aadhaar`, `.mobile`, `profile.help.mobile`, `profile.field.email`, `profile.help.email`, `profile.field.permanentAddress`, `.communicationAddress`, `review.change`, and the account texts `account.contact.changeMobile`, `account.contact.changeEmail`: the text of each key is in the screen for each view and language. (a) `FULL`, `en`, with a helper `rowValue(root, section, label)` (as in `profile-legacy-screen.test.ts`): `#personal`: `Candidate's name` is `ANANYA MONDAL As in your Madhyamik certificate`; `Date of birth` `14 August 2003`; `Father's name` `SUBRATA MONDAL`; `Mother's name` `MITA MONDAL`; `Gender` `Female`; `Category` `Other Backward Classes (OBC)`; `Marital status` `Married`; `Husband's name in full` `RAHUL DAS`; `Religion` `Hinduism`; `Community` `Not given`; `Aadhaar number (optional)` contains `XXXX XXXX 2346`, and the row has the links `Change Aadhaar number (optional)` and `Remove Aadhaar number (optional)`. `#contact`: `Mobile number` `+91 98765 00001 For SMS alerts`; `Email ID` `ananya@example.test For e-mail alerts`; the 2 links `Change mobile number` (`/account/change-mobile`) and `Change email ID` (`/account/change-email`) are inside `#contact .rb-profile-sec-foot`; no link in `#contact` has a text that starts with `Edit`. `#address`: `Address for communication` `Same as the permanent address`. `#education`: 2 rows; the text has `Roll number`, `Percentage of marks 78.25%`, `Grade Not given`, `Percentage of marks Not given`, `Grade A+`. `#languages`: 2 rows. (b) `FULL_B`: no row `Husband's name in full`; `Religion` `Others (Sarna)`; `Community` `Rajbansi`; in `bn`, `#personal [lang="en"]` holds `Rajbansi`. (c) `OLD`: `Marital status` `Not given`; 2 `.rb-notice-warning`, each link has the class `rb-profile-notice-link`. (d) `EMPTY`: `Father's name`, `Mother's name`, `Gender`, `Category`, `Marital status`, `Religion`, `Community` are `Not given`; the education and language cards each have 1 row with `Not given`. In each view: the `nav.rb-secnav` and the element `.rb-profile-main` are the 2 children of `.rb-profile-layout`; the 5 `section` ids in DOM order are `personal`, `contact`, `address`, `education`, `languages`; each has the class `rb-compact`; no element has the class `rb-notice-success`.
    - `it('TC-R1-78-12 (unit) the saved text is 1 status in the head of the card of its anchor', ...)`: `ProfileScreen` with `FULL` and `savedKey` = each of the 6 keys `profile.saved.*`: exactly 1 `[role="status"]` in the screen, with the text of the key, inside `#personal .rb-profile-sec-head` for `personal`, `aadhaar`, `aadhaarRemoved`, and inside the head of `#address`, `#education`, `#languages` for the 3 others. With no `savedKey`: 0 `[role="status"]`. With `savedKey` `profile.saved.address` and `edit` `address`: exactly 1 `[role="status"]`, a child of `div#address`, before the `form`. `savedAnchorOf(undefined)` and `savedAnchorOf('profile.title')` are `undefined`.
    - `it('TC-R1-78-25 (read) the anchor targets of the read view', ...)`: in `ProfileScreen` with `FULL`, `en` and `bn`: the Edit `href` of each editable card is `?edit=<section>#<section>`; the Aadhaar `Change` is `?edit=aadhaar#personal` and `Remove` is `?edit=aadhaar&remove=1#personal`; the 2 notice links of `OLD` are `?edit=personal#personal` and `?edit=education#education`.
    - `it('TC-R1-78-50 (read) the read view makes no console call', ...)`: spies on `console.log`, `info`, `warn`, `error`, `debug`; render `ProfileScreen` with the 4 views in `en` and `bn`, and `ProfileSummary`: 0 calls of each spy.
  - `apps/portal/test/profile-static.test.ts` (the form of `screens-static.test.ts`; `FILES` = each `.ts` and `.tsx` file of `components/profile`):
    - `it('TC-R1-78-51 (static) no new text is a literal string in a profile TSX file', ...)`: no line of a `.tsx` file matches `/>[^<>{}=()]*[A-Za-z]{3,}[^<>{}=()]*<\//`.
    - `it('TC-R1-78-50 (static) the profile files have no console call', ...)`: no file matches `/\bconsole\./`.
    - `it('TC-R1-78-55 (static) the profile files have no inline style', ...)`: no file matches `/\bstyle=/`.
      These 3 tests pass at once (guard tests) and stay green after Task 4.
  - `apps/portal/e2e/profile/layout-a/world-a.ts` and `layout-a/read-view.spec.ts` (import `test`, `expect` from `../fixtures`; a helper `near(actual, expected, label, tolerance = 0.5)`):
    - `test('TC-R1-78-01 read view in layout A at 1280 px', ...)`: `fullA1`, `V1280`, `/profile`, `loaded(page)`. 1 `banner`; the bar is `56px` high and the wave band is `16px` high (use the selectors of the test of TC-R1-58-17; search the ID in `apps/portal/e2e`). 1 `h1` `Your profile`; the text of `profile.intro` shows. The top of `.rb-profile-card` is at or under the bottom of the lead text, and the top of `.rb-profile-layout` is at or under the bottom of the strip. The `nav` `Profile sections`: its left edge is the left edge of `contentBoxOf(main)`; its width is at most `240`. The 5 cards `#personal`, `#contact`, `#address`, `#education`, `#languages`: each left edge is more than the right edge of the `nav`; the tops go up in this order; the left edges are equal and the widths are equal (1 px). Each card is a `section` with an `h2` (`Personal details`, `Contact details`, `Address`, `Education`, `Language`) and matches `.rb-portal .rb-compact`. `main` has no text `Eligibility check` and no `.rb-workspace-side`. `document.documentElement.scrollWidth` is `1280`.
    - `test('TC-R1-78-02 read view at 375 px', ...)`: `fullA1`, `V375`, `en` and `bn`, the menu closed. The strip, the `nav` and each card have the width of `contentBoxOf(main)` (`343`, 1 px). The bottom of the `nav` is at or above the top of `#personal`; the `nav` has 5 links and no `select`. In each card no 2 `.rb-review-row` have the same top, and each row is inside the box of its card. Each link of the `nav` and each Edit link is at least 44 x 44 px. `scrollWidth` is `375`. `cutTexts(page, 'h1, h2, dt, dd, .rb-profile-name, .rb-id, nav a, .rb-btn')` is `[]`.
    - `test('TC-R1-78-05 the values are in 2 columns from 768 px', ...)`: `fullA1`, `en`; `V1280`, `V1024`, `V768`: in `#personal` the rows `Candidate's name` and `Date of birth` have the same top (1 px) and `Date of birth` has a larger left edge; `Father's name` is under `Candidate's name` with the same left edge; for each row n of the card, the row n + 1 is right of it on the same row, or under it at the left column; in each row the bottom of the `dt` is at or above the top of the `dd`, with the same left edge. In `#address` the 2 rows have the same top. `V767`: `columnsOf(card.locator('dl'))` is `1` for each card. At each width `cutTexts(page, 'dt, dd')` is `[]`, and the right edge of each `dd` of `#address` is at most the right edge of its row.
    - `test('TC-R1-78-07 (read) no large empty space on a desktop', ...)`: `fullA1`, `V1280`, `/profile`. `inFirstScreen` is `true` for the strip, the `nav`, the `h2` of `#personal` and each of its first 4 rows. For each pair of cards that follow each other, the top of the second minus the bottom of the first is at most `16`. For each card: the bottom of the card minus the bottom of its last `.rb-review-row` (or of its foot, when it has one) minus the bottom padding of that part is at most `24`.
    - `test('TC-R1-78-09 the Aadhaar row and its actions', ...)`: `V1280` and `V375`, `en`. (a) `fullA1`: `rowValue(page, 'personal', 'Aadhaar number (optional)')` contains `XXXX XXXX 2346`; `page.content()` has no text of `world.secretTexts()`; the links `Change Aadhaar number (optional)` and `Remove Aadhaar number (optional)` are inside the `dd` of the row. Click `Change`: the URL ends with `?edit=aadhaar#personal`. Go back; click `Remove`: the URL ends with `?edit=aadhaar&remove=1#personal`. (b) `oldA1` (no Aadhaar): the row has `Not given` and `Change`; no link `Remove...`. (c) `fullA1`, then `world.badAadhaar(account.id, 'bit')`: the row has `We cannot read your Aadhaar number. Enter it again.` and the links `Enter it again Aadhaar number (optional)` and `Remove Aadhaar number (optional)`. At `V375`: each action is at least 44 x 44 px, and `cutTexts(page, '#personal dd a')` is `[]`.
    - `test('TC-R1-78-10 the contact card with the help texts and the 2 links', ...)`: `fullA1`, `V1280`, `en` then `bn`. `#contact`: `Mobile number` `+91 98765 00001 For SMS alerts`; `Email ID` `ananya@example.test For e-mail alerts`; the links of `#contact` are exactly `Change mobile number`, `Change email ID`, inside `#contact .rb-profile-sec-foot`; no link `Edit...`. Click `Change mobile number`: the URL is `/account/change-mobile`. Go back; click `Change email ID`: `/account/change-email`. In `bn`: the texts are the `bn` values of `profile.help.mobile`, `profile.help.email`, `account.contact.changeMobile`, `account.contact.changeEmail`, and the URLs start with `/bn/account/`.
    - `test('TC-R1-78-11 the D5 notices in layout A', ...)`: `oldA1`, `V1280` and `V375`, `en`. 2 `.rb-notice-warning` in this order, each inside `.rb-profile-main`, above `#personal`, with the width of `.rb-profile-main` (1 px): the text of `profile.pending.personal` with the link `Edit personal details` (`?edit=personal#personal`), and the text of `profile.pending.education` with the link `Edit education` (`?edit=education#education`). The `nav` links: `Personal details` and `Education` have no `svg` and no `(Complete)`; `Contact details`, `Address`, `Language` have 1 `svg`. `.rb-profile-meter` has `3 of 5 sections complete`; the strip has `You can apply to open advertisements.`. Click each notice link: the URL ends with its `href` and the form of the section shows. At `V375`: `cutTexts(page, '.rb-notice p, .rb-notice a')` is `[]`.
    - `test('TC-R1-78-12 1 saved text, small, in the card head', ...)`: `emptyA2`, `V1280`. Open `/profile?edit=personal`; fill `Father's name` `Abdul Karim`, `Mother's name` `রহিমা বিবি`, `Gender` `Male`, `Category` `Unreserved (UR)`, `Marital status` `Unmarried`; click `Save`. The URL is `${ORIGIN}/profile?saved=personal#personal`. `page.getByRole('status')` has count `1` and the text `Personal details saved.`; it is inside `#personal .rb-profile-sec-head`; its left edge is at or right of the right edge of the `h2`; its `font-size` is `11.5px`. `main .rb-notice-success` has count `0`. `page.getByText('Personal details saved.', { exact: true })` has count `1`. Then `page.goto('/profile')`: the text has count `0` and `getByRole('status')` has count `0`. Then, with `fullA1` in a second test body or a loop on direct URLs: `/profile?saved=address#address`, `education`, `languages`, `aadhaar` (`Aadhaar number saved.`), `aadhaarRemoved` (`Aadhaar number removed.`): exactly 1 `status`, in the head of `#address`, `#education`, `#languages`, `#personal`, `#personal`. `/profile?saved=constructor`: 0 `status`.
  - `apps/portal/e2e/profile/read-view.spec.ts`: change X3.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm turbo run build --filter='./packages/*' && pnpm --filter portal exec vitest run test/profile-layout-read.test.ts test/profile-static.test.ts`
      Expected: TC-R1-78-03 FAIL (the root has no `rb-compact`), -04 FAIL (the root is a `div`, no `section.rb-profile-sec`), -08 FAIL (no `.rb-profile-layout`, no foot in `#contact`), -12 (unit) FAIL (`savedAnchor.ts` does not exist). TC-R1-78-25 (read), -50 (read) and the 3 static tests PASS at once.
      Run: `pnpm turbo run build --filter=portal`, then the e2e command with `e2e/profile/layout-a/read-view.spec.ts e2e/profile/read-view.spec.ts`.
      Expected: TC-R1-78-01, -02, -05, -07 (read), -10, -11, -12 FAIL (no `section` cards, the list is hidden at 375 px, rows in 1 column, a success notice band, the links outside `#contact`); TC-R1-12-65 FAIL at the changed line (0 links in `#contact`). TC-R1-78-09 can fail only at the 44 px check.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-78-01 to -05, -07 (read), -08 to -12; TC-R1-12-65 with the contact links in the card; test(guard): TC-R1-78-25 (read), -50, -51 (static), -55 (static)"`
- [ ] **Step 4: Write the code** (the 5 component files). Update the file comments of `ProfileSummary.tsx`, `SectionRead.tsx` and `ProfileScreen.tsx` (they name the summary card, the `ReviewList` and the status message). Remove the imports that are no longer used (`Notice`, `ReviewList`).
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS (all files; `profile-section-anchor.test.ts`, `profile-legacy-screen.test.ts` and `profile-saved.test.ts` with no change). `pnpm --filter @prb/ui exec vitest run test/portal-scope.test.ts` — PASS (X5). Build; the e2e command with `e2e/profile/layout-a/read-view.spec.ts e2e/profile/read-view.spec.ts e2e/profile/personal-form.spec.ts e2e/profile/aadhaar-form.spec.ts e2e/profile/aadhaar-unreadable.spec.ts e2e/profile/full-flow.spec.ts e2e/profile/legacy-personal.spec.ts e2e/profile/list-forms.spec.ts e2e/profile/bengali.spec.ts e2e/profile/frame.spec.ts e2e/profile/a11y.spec.ts` — PASS (each `page.getByRole('status')` of these specs finds exactly 1 element). `pnpm typecheck && pnpm lint` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): profile read view in layout A: summary strip, section cards, saved text in the card head (R1-78)"`

---

### Task 3: Guard tests of the behaviour, before the forms change

No product code. The tests use selectors that do not depend on the layout of the forms: ids (`#fatherName`, `#items-0-marks-error`), roles, labels, `rowValue` of `../page-helpers`, URLs, requests and audit rows. They must pass on the tree of Task 2, and they must pass again, with no change, after Task 4.

**Files:**

- Create: `apps/portal/e2e/profile/layout-a/anchors.spec.ts`, `apps/portal/e2e/profile/layout-a/behaviour.spec.ts`

Helper of both files: `atTop(page, selector)` = after the load, `expect.poll` until the top of the element is from `-0.5` to `8` px in the viewport, or `window.scrollY + window.innerHeight` is `document.documentElement.scrollHeight` (1 px) and the top is in the viewport.

- [ ] **Step 1: Write the tests.**
  - `anchors.spec.ts`:
    - `test('TC-R1-78-22 Edit opens the form at its section', ...)` (timeout 180 s): `fullA1`; `V1280` and `V375`; `en` and `bn`. Open `langPath('/profile', lang)`. For each of `personal`, `address`, `education`, `languages`: read the text of the `h2` of `#<section>`; click its Edit link (accessible name `t(lang, 'profile.edit.<section>')`); the URL is `${ORIGIN}${langPath('/profile', lang)}?edit=<section>#<section>`; `#<section> form` shows; the `h2` inside `#<section>` has the same text; the element before and the element after `#<section>` in `.rb-profile-main` are the same cards as in the read view (compare their ids); `atTop(page, '#<section>')`; for `address`, `education`, `languages`, `window.scrollY` is more than `0`. Go back to the read view after each form. Then the Aadhaar row: `Change` gives `?edit=aadhaar#personal`, `Remove` gives `?edit=aadhaar&remove=1#personal`, each with `atTop(page, '#personal')` and the `h2` `Personal details` (the `bn` value in `bn`).
    - `test('TC-R1-78-23 Cancel goes back to the same section', ...)` (timeout 180 s): `fullA1`, `V1280`, `en` and `bn`; `recordPuts(page)`. For each form of `FORMS`: open it; change 1 value (`#fatherName` `X`; `#permanent-pinCode` `700001`; `#items-1-grade` `B`; the radio `Read, write and speak` of the group `Nepali`; `#aadhaar` `AA2`; the remove form: no change); click the link `Cancel` (the `bn` value in `bn`). The URL is `${ORIGIN}${langPath('/profile', lang)}#<anchor>`; `atTop(page, '#<anchor>')`; the read view shows the stored value (`Father's name` `SUBRATA MONDAL`; the permanent address ends with `713303`; `#education` has `Grade A+`; `Nepali` `No`; the Aadhaar row `XXXX XXXX 2346`); `getByRole('status')` has count `0`. At the end `recordPuts` is empty.
    - `test('TC-R1-78-24 Save goes back to the same section', ...)` (timeout 240 s): `V1280`, `en` and `bn`; for each form of `FORMS` a new `fullA1` state (call `world.reset()` and `fullA1` again in the loop); `recordPuts(page)`. Change 1 value (`#motherName` `রহিমা বিবি`; the confirmation select `West Bengal` and `#permanent-pinCode` `713304`; `#items-1-grade` `B+`; `Nepali` `Read, write and speak`; `#aadhaar` `AA2`; the remove form: click `Remove Aadhaar number`); click the primary button. The URL is `${ORIGIN}${langPath('/profile', lang)}?saved=<saved>#<anchor>`; `atTop(page, '#<anchor>')`; the read card shows the new value (`রহিমা বিবি`; `713304`; `Grade B+`; `Nepali` `Read, write and speak`; `XXXX XXXX 1012`; `Not given`); exactly 1 `status` with the text of `profile.saved.<saved>`, inside the head of `#<anchor>`. Then `page.reload()`: the same URL, `atTop`, the same value. `recordPuts` has exactly 1 entry for the form.
  - `behaviour.spec.ts`:
    - `test('TC-R1-78-28 D5: the section save refuses an empty marital status', ...)`: `oldA1`, `V1280`; `c0` = `auditCount(world, account.id, 'profile.personal_update')`; `recordPuts`. Open `/profile?edit=personal`; `#maritalStatus` has the value `''`; click `Save`: `#maritalStatus-error` has `Select your marital status`; the error summary has 1 link with the same text; 0 `PUT`; the count is `c0`. Select `Unmarried`; click `Save`: 1 `PUT` to `/candidate/v1/profile/personal` with status `200`; the URL is `${ORIGIN}/profile?saved=personal#personal`; the text of `profile.pending.personal` has count `0`; the text of `profile.pending.education` shows; the count is `c0 + 1`.
    - `test('TC-R1-78-29 D5: a qualification needs marks or a grade', ...)`: `oldA1`, `V1280`; `recordPuts`. Open `/profile?edit=education`. (a) Both fields of both qualifications empty; `Save`: `#items-0-marks-error` and `#items-1-marks-error` have `Enter the percentage of marks or the grade`; 0 `PUT`. Fill `#items-1-grade` `A+` for the next cases. (b) `#items-0-marks` `100.01` and (d) `-1`: `Enter the percentage of marks from 0 to 100`; 0 `PUT`. (c) `78.255`: `Enter the percentage of marks with 2 decimals or fewer`; 0 `PUT`. (e) `0`: status `200`, the URL `/profile?saved=education#education`, `#education` has `Percentage of marks 0%`. Open the form again: (f) `100`: `200`, `100%`. (g) `#items-0-marks` empty and `#items-0-grade`: `maxLength` is `10`; type `ABCDEFGHIJK`; the value is `ABCDEFGHIJ`; `Save`: `200`; `#education` has `Grade ABCDEFGHIJ`.
    - `test('TC-R1-78-30 D5: the other sections still save', ...)`: `oldA1`, `V1280`. Open `/profile?edit=address`; wait until `#permanent-policeStationCode` has the value `TP111`; select `West Bengal` in `#confirmPermanentStateCode`; fill `#permanent-pinCode` `713304`; `Save`: the `PUT` has status `200`; no `role="alert"` in `main`; the 2 notices show; `.rb-profile-meter` has `3 of 5 sections complete`. Open `?edit=languages`; check `Read, write and speak` of `Nepali`; `Save`: `200`; the 2 notices show; `3 of 5 sections complete`.
    - `test('TC-R1-78-32 the husband name: shown when married, its errors', ...)`: `oldA1`, `V1280`; `recordPuts`. `#husbandName` has count `0`. Select `Married`: `#husbandName` shows; `label[for="husbandName"] .rb-req` has count `0`; `maxLength` is `45`. (a) `Rahul D4s`; `Save`: `#husbandName-error` has `Husband's name can have only letters, spaces, full stops, apostrophes and hyphens`; 0 `PUT`. (b) `Rahul দাস`: `Write your husband's name in English or in Bengali, not in both`; 0 `PUT`. (c) Type `A` 46 times: the value has 45 characters. (d) Empty; `Save`: `200`. Open the form again each time. (e) `A` 45 times: `200`; in the read view `cutTexts(page, '#personal dd')` is `[]` and the right edge of the `dd` of `Husband's name in full` is at most the right edge of its `.rb-review-row`. (f) `রাহুল দাস`: `200`; the `dd` has `রাহুল দাস` (NFC). Then select `Unmarried`; `Save`: `#husbandName` had count `0`; the body of the last `PUT` has `husbandName: null`; the read view has no `dt` `Husband's name in full`.
    - `test('TC-R1-78-33 Religion (other): required with Others, 30 characters', ...)`: `fullA1`, `V1280`; `recordPuts`. Select `Others` in `#religion`; `Save` with `#religionOther` empty: `#religionOther-error` has `Enter your religion`; 0 `PUT`. `maxLength` is `30`; type `A` 31 times: the value has 30 characters. `Save`: `200`; the read view shows `Religion` `Others (` + `A` 30 times + `)`; `cutTexts(page, '#personal dd')` is `[]`.
    - `test('TC-R1-78-35 2 tabs save at the same time', ...)`: `fullA1`, `V1280`; `v` = the `version` of `world.profileRow(account.id)`; `c0` = the count of `profile.personal_update`. `page2 = await context.newPage()`; both open `/profile?edit=personal`. Page 1: `#motherName` `MITA MONDAL DAS`; page 2: `MITALI MONDAL`. `await Promise.all([save1.click(), save2.click()])`. `expect.poll`: exactly 1 of the 2 URLs is `${ORIGIN}/profile?saved=personal#personal`. The other page: `main` has 1 `role="alert"` with the text of `profile.conflict`; the alert is inside `#personal` and before `#fatherName` in the DOM (`compareDocumentPosition`); `#motherName` keeps the typed value; the text of `main` has no `409` and no `profile_changed`. The row: `mother_name` is the value of the page that saved; `version` is `v + 1`; the count is `c0 + 1`.
    - `test('TC-R1-78-36 double click of Save', ...)`: `fullA1`, `V1280`; `c0` = the count of `profile.address_update`; `recordPuts`. Open `/profile?edit=address`; wait for `TP111`; select `West Bengal` in the confirmation; fill `#permanent-pinCode` `713304`; `await save.dblclick()`. The URL is `${ORIGIN}/profile?saved=address#address`; `recordPuts` has exactly 1 entry with the path `/candidate/v1/profile/address`; the count is `c0 + 1`; `getByText('Address saved.', { exact: true })` has count `1`. `page.reload()`: `recordPuts` still has 1 entry.
    - `test('TC-R1-78-37 each section save keeps its audit row and its body', ...)` (timeout 180 s): `fullA1`, `V1280`; `recordPuts`. Save each form of `FORMS` 1 time with the changes of TC-R1-78-24 (1 account; the forms in the order personal, address, education, languages, aadhaar, remove). After each save, exactly 1 new `audit_event` row of the account, with the action `profile.personal_update`, `profile.address_update`, `profile.education_update`, `profile.languages_update`, `profile.aadhaar_set`, `profile.aadhaar_remove`. The sorted keys of each `PUT` body: personal `category`, `community`, `fatherName`, `gender`, `husbandName`, `maritalStatus`, `motherName`, `religion`, `religionOther`, `version`; address `communication`, `communicationSameAsPermanent`, `confirmPermanentStateCode`, `permanent`, `version`; education `items`, `version`, and each item `board`, `grade`, `level`, `marks`, `rollNumber`, `year`; languages `items`, `version`; Aadhaar `aadhaar`, `version` (the remove body has `aadhaar: null`). `world.checkChain()` gives no broken chain.
    - `test('TC-R1-78-38 no session, another candidate, no cache', ...)`: (a) Seed `FULL` for `A1` through a request context of its own (the pattern of TC-R1-12-72). A context with no cookie: `GET` `/profile`, `/profile?edit=personal`, `/profile?edit=aadhaar`, `/bn/profile` with `maxRedirects: 0`: each status is `3xx`; the `location` is `/log-in?returnTo=%2Fprofile` (`/bn/log-in?returnTo=%2Fbn%2Fprofile` for `/bn/profile`); the body has no `ANANYA`, `SUBRATA`, `2346`, `ananya@example.test` and no match of `/WBPRB\d{2}R\d{7}/`. (b) Context 1 with `A1` (`FULL`) and context 2 with `A2` (no profile row); each opens `/profile?edit=personal`: context 1 shows `ANANYA MONDAL` and `#fatherName` has `SUBRATA MONDAL`, and the page has no `RAHAMAN`; context 2 shows `SK. RAHAMAN` and has no `ANANYA`. (c) `A1`: `page.request.get('/profile')` and `get('/bn/profile?edit=address')`: status `200`, and `cache-control` contains `no-store`.
    - `test('TC-R1-78-39 log-in still goes to /profile', ...)`: seed `FULL` for `A1` through a request context of its own; `V1280`; `en` then `bn` (a new browser context for each). Open `langPath('/log-in', lang)`; fill the field `Mobile number or registration number` with `A1.mobile` and `Password` with `A1.password` (the `bn` labels in `bn`); click `Log in`. The URL is `${ORIGIN}${langPath('/profile', lang)}`. The page has `.rb-profile-card`, the `nav` `Profile sections` and the 5 `section` cards, each with the class `rb-compact`.
- [ ] **Step 2: Run.** Build the portal; the e2e command with `e2e/profile/layout-a/anchors.spec.ts e2e/profile/layout-a/behaviour.spec.ts`. Expected: all PASS. A failure whose cause is the code of Task 2: repair it as a red test of Task 2 (a `test(red)` commit, then a `fix` commit). A failure whose cause is the behaviour of `main` (for example a top of more than 8 px): do not change product code; report the test and the measured value to the lead agent.
- [ ] **Step 3: Commit.** `git commit -m "test(guard): TC-R1-78-22 to -24, -28 to -30, -32, -33, -35 to -39 (behaviour of main, before the forms change)"`

---

### Task 4: Edit forms in layout A: the form card and the field grid

**Files:**

- Modify: `apps/portal/components/profile/SectionForm.tsx`, `PersonalForm.tsx`, `AddressForm.tsx`, `AddressFields.tsx`, `MasterSelects.tsx`, `EducationForm.tsx`, `LanguagesForm.tsx`, `AadhaarForm.tsx`
- Modify (X1, X2, X4): `apps/portal/e2e/profile/drives/layout-guard.spec.ts`, `apps/portal/e2e/profile/baseline/r1-59-sizes.json`, `apps/portal/e2e/profile/screens/drives-layout.spec.ts`, `apps/portal/e2e/profile/personal-form.spec.ts`
- Test: `apps/portal/test/profile-layout-forms.test.ts` (new), `apps/portal/e2e/profile/layout-a/forms.spec.ts` (new)

**Interfaces:**

```ts
// SectionForm.tsx: SectionFormProps does not change.
export function SectionForm({
  lang,
  title,
  save,
  primaryLabel,
  children,
}: SectionFormProps): ReactElement;
```

```tsx
<form method="post" noValidate onSubmit={onSubmit} aria-busy={save.busy ? 'true' : undefined}>
  <section className="rb-profile-sec rb-compact" aria-labelledby={titleId}>
    {' '}
    {/* titleId from useId() */}
    <div className="rb-profile-sec-head">
      <h2 id={titleId}>{title}</h2>
    </div>
    <div className="rb-profile-sec-body">
      <ErrorSummary lang={lang} errors={save.errors} />
      {/* the danger Notice of main for save.notice ('profile.conflict' or 'profile.failed'), announce */}
      {children}
    </div>
    <div className="rb-profile-sec-foot">
      <div className="rb-profile-actions">
        <Button variant="primary" type="submit" busy={save.busy}>
          {primaryLabel ?? t(lang, 'profile.save')}
        </Button>
        <Button
          variant="tertiary"
          href={`${languageHref(PORTAL_ROUTES.profile, lang)}#${save.anchor}`}
        >
          {t(lang, 'profile.cancel')}
        </Button>
      </div>
      <p className="rb-profile-note">{t(lang, 'field.requiredNote')}</p>
    </div>
  </section>
</form>
```

The forms (each keeps its props, its `useSectionSave` call, its `check` function, each `id`, `name`, `required`, `maxLength`, `inputMode`, `autoComplete`, `defaultValue`, `placeholder`, option list and `error` of `main`; only the wrappers and the `width` props change, P9):

| Form            | Body of the card                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PersonalForm`  | `<GroupHeading lang title={t(lang, 'profile.accountDetails')} />`; `FieldGrid` with 2 `FieldGridItem`: `<ReadOnlyField lang label={t('profile.field.name')} value={personal.name} hint={t('profile.hint.name')} />` and `<ReadOnlyField lang label={t('profile.field.dateOfBirth')} value={formatDate(personal.dateOfBirth, lang)} />`; then 1 `FieldGrid` with, in this order: `fatherName` (span 2), `motherName` (span 2), `gender`, `category`, `maritalStatus`, `husbandName` (when married), `religion`, `religionOther` (when `other`), `community` (span 1 each). |
| `AddressFields` | `fieldset.rb-fieldset.rb-profile-block` > `legend.rb-legend`, then 1 `FieldGrid`: `line` (span 3), `<MasterSelects ...>`, with the children `postOffice` (span 2), `pinCode` (span 1), `railwayStation` (span 2) as `FieldGridItem` elements.                                                                                                                                                                                                                                                                                                                             |
| `MasterSelects` | A fragment of `FieldGridItem` elements, for the `FieldGrid` of its parent: the danger `Notice` of `main` in a `FieldGridItem span={3}` (only when a list failed), `stateCode` (1), the confirmation select (1, when `confirmName` is set), the district and the police station (selects: 1 each; text fields of another state: 2 each), then `children`. `MasterSelectsProps`, the state logic and the React keys do not change. Each `key` stays on the field element; the `FieldGridItem` gets the same key.                                                            |
| `AddressForm`   | In the body, in this order: `AddressFields` (permanent), the `div` with `onChange` and the `ChoiceGroup` of `main`, `AddressFields` (communication) when the answer is No.                                                                                                                                                                                                                                                                                                                                                                                                |
| `EducationForm` | For each row: `fieldset.rb-fieldset.rb-profile-block` (the React key of `main`) > `legend.rb-legend`, then 1 `FieldGrid`: `level` (1), `board` (2), `year` (1), `rollNumber` (1), `marks` (1), `grade` (1), and `<div className="rb-span-1 rb-profile-cellaction">` with the `Remove` button of `main`. After the last block: the `p` with the button `Add a qualification` (when `rows.length < LIMITS.items`).                                                                                                                                                          |
| `LanguagesForm` | 1 `FieldGrid` with 1 `FieldGridItem` (span 1) for each `ChoiceGroup`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `AadhaarForm`   | Field: 1 `FieldGrid` with 1 `FieldGridItem` (span 1) and the `TextField` of `main` with no `width`. Remove: the `p` with `profile.aadhaar.removeQuestion`.                                                                                                                                                                                                                                                                                                                                                                                                                |

Spans in numbers: use `FieldGridItem span={2}` and `span={3}`; span 1 is the default.

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/profile-layout-forms.test.ts` (jsdom; the mocks `router` and `api` of `profile-legacy-forms.test.ts`; `api.loadMasters` gives the states `IN-WB` and `IN-AS`, 1 district `TD1` and 1 police station `TP111` by path; `settle()` as there; helper `cellOf(control)` = the closest element whose parent has the class `rb-fieldgrid`; helper `spanOf(control)` = `1`, `2` or `3` from the class `rb-span-<n>` of `cellOf(control)`; values `FULL` and `OLD` as in Task 2):
    - `it('TC-R1-78-20 the form card: head, foot, required note, busy', ...)`: `SectionForm` with `title` `Address`, a `save` object with `anchor` `address`, `en`: 1 `form` with `method` `post` and `noValidate` `true`; inside it 1 `section.rb-profile-sec.rb-compact` with `aria-labelledby` = the `id` of the `h2` `Address` in `.rb-profile-sec-head`; `.rb-profile-sec-foot` has, in DOM order, 1 `button[type="submit"]` with the classes `rb-btn rb-btn-primary` and the text `Save`, 1 `a` `Cancel` with `href` `/profile#address`, and the text `Fields marked * are required.` in `.rb-profile-note`. `bn`: `/bn/profile#address` and the `bn` values of `profile.save`, `profile.cancel`, `field.requiredNote`. With `primaryLabel` `Remove Aadhaar number`: the button has this text. With `save.busy` `true`: the `form` has `aria-busy="true"`, the button has `aria-busy="true"` and 1 `.rb-spinner`. With `save.notice` `'conflict'`: 1 `[role="alert"]` with the text of `profile.conflict`, inside `.rb-profile-sec-body` and before the children. With 2 `save.errors`: `.rb-errsum` is the first child of `.rb-profile-sec-body`. Then render the 5 forms with `FULL`: `label[for="fatherName"]`, `label[for="maritalStatus"]`, `label[for="confirmPermanentStateCode"]` each have 1 `.rb-req`; `label[for="husbandName"]`, `label[for="religion"]`, `label[for="community"]`, `label[for="items-0-rollNumber"]`, `label[for="items-0-marks"]`, `label[for="items-0-grade"]` have 0.
    - `it('TC-R1-78-21 no field, hint or option of main is lost in the forms', ...)`: for each form, with `FULL` and `OLD`, `en` and `bn`. Names (the set of `name` attributes of `input` and `select`): personal with `Married` and `Others` chosen: `fatherName`, `motherName`, `gender`, `category`, `maritalStatus`, `husbandName`, `religion`, `religionOther`, `community`; address with a West Bengal address and the answer No: `permanent.line`, `.stateCode`, `.districtCode`, `.policeStationCode`, `.postOffice`, `.pinCode`, `.railwayStation`, `confirmPermanentStateCode`, `communicationSame`, and the same 7 names with `communication.`; after the state `IN-AS` in the permanent block: `permanent.districtName` and `permanent.policeStationName` in place of the 2 `Code` names; education with 2 items: `items.<n>.level`, `.board`, `.year`, `.rollNumber`, `.marks`, `.grade` for n = 0 and 1; languages: `ability-bengali`, `ability-nepali`; Aadhaar: `aadhaar`. Texts (`FORM_KEYS`, kept in the test): personal `profile.accountDetails`, `profile.field.name`, `profile.hint.name`, `profile.field.dateOfBirth`, `.fatherName`, `.motherName`, `.gender`, `frame.category`, `profile.field.maritalStatus`, `.husbandName`, `.religion`, `.religionOther`, `.community`, the 5 `profile.select.*` placeholders of the form, the 3 `profile.gender.*`, the 5 `profile.category.*`, the 2 `profile.maritalStatus.*`, the 8 `profile.religion.*`, the 3 `profile.community.*`; address `profile.field.permanentAddress`, `.communicationAddress`, `.line`, `.state`, `.confirmState`, `.district`, `.policeStation`, `.postOffice`, `.pinCode`, `.railwayStation`, `profile.select.state`, `.district`, `.policeStation`, `profile.communicationSame`, `profile.yes`, `profile.no`; education `profile.education.item` (n = 1 and 2), `profile.field.level`, `.board`, `field.year`, `profile.field.rollNumber`, `.marks`, `.grade`, `profile.select.level`, the 5 `profile.education.level.*`, `upload.remove`, `profile.education.add`; languages `profile.language.bengali`, `.nepali`, `profile.ability.read_write_speak`, `.none`; Aadhaar `profile.aadhaar.label`, `profile.aadhaar.hint`; remove `profile.aadhaar.removeQuestion`, `profile.aadhaar.removeConfirm`; each form `profile.save` (not the remove form), `profile.cancel`, `field.requiredNote`. The text of each key is in the form for each language. The option texts of `#religion` are `Select religion`, `Hinduism`, `Islam`, `Christianity`, `Sikhism`, `Jainism`, `Buddhism`, `Jewish`, `Others`; of `#community`: `Select community`, `Rajbansi`, `Garwali`, `Gorkha`; of `#maritalStatus`: `Select marital status`, `Unmarried`, `Married`. `#husbandName.maxLength` is `45`, `#religionOther.maxLength` `30`, `#items-0-grade.maxLength` `10`. `#permanent-pinCode`, `#items-0-year` and `#aadhaar` have `inputmode` `numeric`; `#items-0-marks` has `decimal`; `#aadhaar` has `autocomplete` `off`, the value `''` and `aria-describedby` `aadhaar-hint`. Spans: `spanOf` is `2` for `#fatherName`, `#motherName`, `#items-0-board`, `#permanent-postOffice`, `#permanent-railwayStation`, and for `#permanent-districtName` and `#permanent-policeStationName` (state `IN-AS`); `3` for `#permanent-line`; `1` for each other control (for a radio group: the cell of its `fieldset`). The personal form has 2 `[role="group"].rb-rofield` (`Candidate's name` with the value `ANANYA MONDAL` and the hint, `Date of birth` with `14 August 2003`), no `input` for them, and 1 `h3` `Details from your registration`. No control has the class `rb-w-xs`, `rb-w-sm` or `rb-w-md`. The form has no element with the class `rb-panel`, `rb-grid-2` or `rb-review`.
    - `it('TC-R1-78-25 (form) the anchor targets of the forms', ...)`: for each of the 6 forms (`AadhaarForm` with `remove` false and true), `en` and `bn`: the Cancel `href` is `/profile#<anchor>` (`/bn/profile#<anchor>`). Submit each form with valid values and `api.saveSection` resolved to `{ status: 'saved' }`: `router.push` is called 1 time with `/profile?saved=<saved>#<anchor>` (`/bn/profile?...` in `bn`), then `router.refresh` 1 time.
    - `it('TC-R1-78-27 the errors of each form show in the grid cell of their field', ...)`: (a) `AddressForm` with `FULL`; set `#permanent-pinCode` to `71330`, the confirmation to `IN-WB` and `#permanent-policeStationCode` to `''`; submit: `#permanent-pinCode-error` is inside `cellOf(#permanent-pinCode)` and `#permanent-policeStationCode-error` is inside `cellOf(#permanent-policeStationCode)`; `.rb-errsum a` has 2 links, and their `href` values are in the DOM order of the 2 fields; `api.saveSection` has 0 calls. (b) `EducationForm` with `FULL`, `api.saveSection` resolved to `{ status: 'invalid', fields: [{ path: 'items.1.marks', code: 'required' }] }`: `#items-1-marks-error` has `Enter the percentage of marks or the grade`, inside `cellOf(#items-1-marks)`; `.rb-errsum a` has 1 link; `#items-0-marks-error` is `null`. (c) `LanguagesForm` with `FULL`, the answer `{ status: 'invalid', fields: [{ path: 'items.0.ability', code: 'required' }] }`: `#ability-bengali-error` has the text of `profile.error.ability.required`, inside the cell of the group `Bengali`. In (a) to (c): the control (or the `fieldset` of the group) names the error element in `aria-describedby`, and the control has `aria-invalid="true"`.
    - `it('TC-R1-78-31 (unit) the server error community_category shows on Community', ...)`: `PersonalForm` with `FULL` (category `SC`, community `rajbansi`, so that the browser rule passes), `en` and `bn`; `api.saveSection` resolved to `{ status: 'invalid', fields: [{ path: 'community', code: 'community_category' }] }`: `#community-error` has the text of `profile.error.community.community_category`, inside `cellOf(#community)`; `#community` has `aria-invalid="true"` and `aria-describedby` with `community-error`; `.rb-errsum a` has 1 link with `href` `#community`.
    - `it('TC-R1-78-50 (forms) the forms make no console call', ...)`: the 5 spies; render the 5 forms with `FULL` in `en` and `bn`; submit each with an error and with no error (`{ status: 'saved' }`): 0 calls.
  - `apps/portal/e2e/profile/layout-a/forms.spec.ts` (helpers: `grid(page, id)` = `page.locator('.rb-fieldgrid', { has: page.locator('#' + id) })`; `cell(page, id)` = the child of that grid that holds the control; `columnsOf` of `world-a.ts` on the grid; `sameRow(a, b)` = the tops are equal within 1 px):
    - `test('TC-R1-78-13 the personal form: 3 columns and the spans', ...)`: `fullA1`, `V1280`, `/profile?edit=personal`. `#personal form` shows; `#contact`, `#address`, `#education`, `#languages` are `section.rb-profile-sec` read cards under it, in this order. The form card has the `h2` `Personal details`. 1 `h3` `Details from your registration` with `text-transform` `uppercase`. 2 `.rb-rofield`: `Candidate's name` with the value `ANANYA MONDAL` and the hint `As in your Madhyamik certificate` between the label and the value; `Date of birth` with `14 August 2003`; each `.rb-rofield-value` has `border-top-style` `dashed`; the 2 fields have no `input`. `columnsOf(grid(page, 'fatherName'))` is `3`. With `c` = the width of `cell('gender')` and `g` = the computed `column-gap` of the grid: the width of `cell('fatherName')` and of `cell('motherName')` is `2 * c + g` (1 px); the cells of `gender`, `category`, `maritalStatus`, `husbandName`, `religion`, `community` have the width `c` (1 px). The ids of the controls in DOM order are `fatherName`, `motherName`, `gender`, `category`, `maritalStatus`, `husbandName`, `religion`, `community`; for each pair that follow each other, the second is under the first, or on the same row and right of it. `sameRow` holds for `gender`, `category`, `maritalStatus`. `#fatherName` has the value `SUBRATA MONDAL`.
    - `test('TC-R1-78-14 the conditional fields keep the grid', ...)`: `oldA1`, `V1280`, `/profile?edit=personal`. Record the box of each cell. `#husbandName` has count `0`. Select `Married` in `#maritalStatus`: the select keeps the focus; `#husbandName` is the next control after `#maritalStatus` in the DOM; its cell is the first cell of the next row (its top is under the row of `#maritalStatus`; its left edge is the left edge of `cell('gender')`), 1 column wide; `label[for="husbandName"] .rb-req` has count `0`. Select `Unmarried`: `#husbandName` has count `0`, and each other cell has its first box again (1 px). Select `Others` in `#religion`: the select keeps the focus; `#religionOther` is the next control in the DOM, `sameRow` with `#religion` and right of it; its label has 1 `.rb-req`. Select `Hinduism`: `#religionOther` has count `0`. At each step no 2 cells of the grid overlap (compare each pair of boxes).
    - `test('TC-R1-78-15 the address form: the block and the confirmation', ...)`: `fullA1`, `V1280`, `/profile?edit=address`; wait until `#permanent-policeStationCode` has the value `TP111`. The group `Permanent address` has the width of the content box of `.rb-profile-sec-body` (1 px). In its grid: `cell('permanent-line')` has the width of the grid; `sameRow` for `#permanent-stateCode`, `#confirmPermanentStateCode`, `#permanent-districtCode`, with left edges that go up in this order; `sameRow` for `#permanent-policeStationCode` and `#permanent-postOffice` (2 columns wide); `sameRow` for `#permanent-pinCode` (`inputmode` `numeric`) and `#permanent-railwayStation` (2 columns wide); the 4 rows are in this order from top to bottom. The radio group of `profile.communicationSame` is under the block, has the width of the body, and `Yes` and `No` are on 1 line. The block has 8 controls. Check `No`: the group `Address for communication` shows under the question with the width of the body; it has 7 controls and no `#confirmPermanentStateCode` inside it; its `line` cell has the width of its grid.
    - `test('TC-R1-78-16 the education form: the qualification blocks', ...)`: `fullA1`, `V1280`, `/profile?edit=education`. Each group `Qualification n` has the width of the body. In `Qualification 1`: `sameRow` for `#items-0-level` and `#items-0-board` (2 columns wide); `sameRow` for `#items-0-year` (`inputmode` `numeric`), `#items-0-rollNumber`, `#items-0-marks` (`inputmode` `decimal`); `sameRow` (the bottoms within 1 px) for `#items-0-grade` and the button `Remove Qualification 1`; 3 rows in this order. `#items-0-marks` has `78.25` and `#items-1-grade` has `A+`. The button `Add a qualification` is under the last block. Click it until 9 blocks show: the button shows; click 1 time more: 10 blocks, and the button has count `0`. Click `Remove Qualification 3`: 9 blocks; the legends are `Qualification 1` to `Qualification 9`; the button shows; `#items-0-marks` has `78.25` and `#items-1-grade` has `A+`.
    - `test('TC-R1-78-17 the languages form', ...)`: `fullA1`, `en`. `V1280`: the groups `Bengali` and `Nepali` are on the same row, `Bengali` at the left; the width of each cell is 1 column (the width of `cell('gender')` of TC-R1-78-13 is not at hand: assert that 2 cell widths and 1 gap are less than the grid width, and that `columnsOf` of the grid is `2` or more); each group has the radios `Read, write and speak` and `No`; `Bengali` has `Read, write and speak` checked and `Nepali` has `No` checked. `V375`: the top of `Nepali` is under the bottom of `Bengali`; each `label.rb-choice` is at least 44 x 44 px.
    - `test('TC-R1-78-18 the Aadhaar form and the remove question', ...)`: `fullA1`, `V1280`. `/profile?edit=aadhaar#personal`: `#personal form` has the `h2` `Personal details`; 1 `input` `#aadhaar` with the label `Aadhaar number (optional)`, the value `''`, `inputmode` `numeric`, `autocomplete` `off`; its width is at most 1 column of the grid (the grid has 3 columns: the width of its cell is less than 40 % of the grid width); the hint `12 digits. We store it encrypted and show only the last 4 digits.` has the id `aadhaar-hint`, is between the label and the input, and is in `aria-describedby`. `/profile?edit=aadhaar&remove=1#personal`: the text `Remove your Aadhaar number from your profile?`; the button `Remove Aadhaar number` with the class `rb-btn-primary`; the link `Cancel`; no `input` in the form. In each case the `form` has `method` `post`.
    - `test('TC-R1-78-19 the grid columns at each width', ...)` (timeout 180 s): `fullA1`; `en` and `bn`; `/profile?edit=personal` and `/profile?edit=address` at `V1280`, `V1200`, `V1199`, `V768`, `V767`, `V375`. `columnsOf(grid(page, 'fatherName'))`: `en` `3`, `3`, `2`, `2`, `1`, `1`; `bn`: at most these values, and `cutTexts(page, 'main form label, main form legend')` is `[]`. When the grid has 1 column, `cell('fatherName')` has the width of the grid. `V375`: each `input` (not a radio) and each `select` of `main form` is at least `44` high and has the width of its grid (1 px); `scrollWidth` is `375`; `#confirmPermanentStateCode` is under `#permanent-stateCode` with the same left edge (1 px).
    - `test('TC-R1-78-06 the compact sizes on the read view and the forms', ...)`: `fullA1`. `en` at `V1280`, `/profile?edit=personal`: `#fatherName` and `#gender` are `32` high; `label[for="fatherName"]` has `font-size` `12.5px` and `font-weight` `600`; the hint of `Candidate's name` has `11.5px`; each `main form input, main form select` has an ancestor `.rb-compact`. `/profile`: a `dd` of `#personal` has `font-size` `14px`; the `.rb-dd-sub` of `Candidate's name` has `11.5px`; the 4 paddings of `.rb-profile-card`, of each `.rb-profile-sec-head` and of each `.rb-profile-values` are `14px`. `en` at `V375`: input and select `44`, label `14px`, `dd` `16px`, hint `13px`, paddings `12px`. `/bn/...` at `V1280`: label `13.5px`, `dd` `15px`, hint `12.5px`. `bn` at `V375`: label `15px`, `dd` `17px`, hint `14px`.
    - `test('TC-R1-78-07 (edit) the personal form fits the first screen', ...)`: `fullA1`, `V1280`, `page.goto('/profile?edit=personal#personal')`; wait for `atTop(page, '#personal')` (copy the helper of Task 3 into `world-a.ts`). Without a scroll, the bottom of each of these is at most `window.innerHeight`: the 2 `.rb-rofield`, `#fatherName`, `#motherName`, `#gender`, `#category`, `#maritalStatus`, `#religion`, `#community`, the button `Save`. `columnsOf(grid(page, 'fatherName'))` is `3`.
    - `test('TC-R1-78-26 field errors next to the field and in the summary', ...)`: `emptyA2`; `V1280` and `V375`; `en` and `bn`; `recordPuts`. Record the box of each cell at `V1280`. Open `langPath('/profile?edit=personal', lang)`; click `Save`. 0 `PUT`. The error summary (`main [role="alert"]`) is inside `.rb-profile-sec-body`, before `#fatherName` in the DOM, has the focus, has the heading `There are 5 problems` (the `bn` value of `errsum.many` with `৫`), and 5 links in the order `fatherName`, `motherName`, `gender`, `category`, `maritalStatus` with the texts of `profile.error.<field>.required`. For each of the 5 ids: `#<id>-error` has the same text, is inside `cell(page, id)`, after the control; the control has `aria-invalid="true"` and names `<id>-error` in `aria-describedby`. A click on each summary link moves the focus to its control. At `V1280` each cell has the same left edge and width as before the Save (1 px). The text of `main` has no `required`, `value_not_allowed`, `422`, `profile_invalid` and no `at` followed by a file path.
    - `test('TC-R1-78-31 Rajbansi only with SC: the error shows on Community', ...)`: `fullA1` (category `OBC`); `V1280` and `V375`; `en` and `bn`; `recordPuts`. (1) Open the personal form; select `Rajbansi` in `#community`; `Save`: `#community-error` has the text of `profile.error.community.community_category` (in `en`: `Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.`), inside `cell(page, 'community')`, named in `aria-describedby`; the summary has 1 link with this text, and a click moves the focus to `#community`; 0 `PUT`; the row has `category` `OBC`. (2) Select `Scheduled Caste (SC)`; `Save`: `200`; the read view shows `Community` `Rajbansi` and `Category` `Scheduled Caste (SC)`. (3) Open the form again; select `Unreserved (UR)`; `Save`: the same error; no new `PUT`; the row has `category` `SC`. Seed again for each width and language.
    - `test('TC-R1-78-34 the state confirmation: the mismatch error next to the select', ...)`: `fullA1`; `V1280` and `V375`; `recordPuts`. Open `/profile?edit=address`; wait for `TP111`; `#confirmPermanentStateCode` has the value `''`. Select `Assam`; `Save`: `#confirmPermanentStateCode-error` has `Select the same state as your state of permanent residence`, inside `cell(page, 'confirmPermanentStateCode')`; 0 `PUT`. At `V1280`: `sameRow` for `#permanent-stateCode` and `#confirmPermanentStateCode`, and the error text is under the confirmation select. Select `West Bengal`; `Save`: `200`. Open the form again: the confirmation has the value `''`.
  - Changes X1, X2, X4 in the 3 existing specs (X1: change the 2 assertions; the baseline file changes in Step 4).
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/profile-layout-forms.test.ts`
      Expected: TC-R1-78-20 FAIL (no `section.rb-profile-sec`; Cancel is before Save), -21 FAIL (no `rb-fieldgrid`; `rb-w-xs` classes; `rb-panel`), -27 and -31 (unit) FAIL (`cellOf` finds no cell). TC-R1-78-25 (form) and -50 (forms) PASS at once (guard tests).
      Run (after a build): the e2e command with `e2e/profile/layout-a/forms.spec.ts e2e/profile/drives/layout-guard.spec.ts e2e/profile/screens/drives-layout.spec.ts e2e/profile/personal-form.spec.ts`
      Expected: each test of `forms.spec.ts` FAIL (no `.rb-fieldgrid` in the profile forms; inputs of 48 px); TC-R1-59-45 and TC-R1-62-30 FAIL (count 4 or less, 48 px); TC-R1-12-67 PASS (the new selectors also hold on the old form).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-78-06, -07 (edit), -13 to -21, -26, -27, -31, -34; TC-R1-59-45 and TC-R1-62-30 with the layout-A sizes of the profile (TC-R1-78-53, -54); test(guard): TC-R1-78-25 (form), -50 (forms); TC-R1-12-67 selector"`
- [ ] **Step 4: Write the code** (the 8 component files). Update the file comment of each changed file. Then record the baseline: `R1_59_RECORD=1` with the e2e command and `e2e/profile/drives/layout-guard.spec.ts`; check with `git diff` that only the `profile` part of `r1-59-sizes.json` changed and that it is `{ compactCount: 9, inputHeight: 32, labelFontSize: "12.5px", bodyFontSize: "16px", cardPadding: null }`. The count 9 is: the strip, the section list, the form card, the 2 field grids of the personal form and the 4 read cards. A different value is a finding: find the cause; do not copy the number.
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS (all files; `profile-legacy-forms.test.ts`, `profile-section-save.test.ts` and `profile-section-anchor.test.ts` with no change). `pnpm --filter @prb/ui exec vitest run test/portal-scope.test.ts` — PASS (X5). Build; the e2e command with `e2e/profile/layout-a/ e2e/profile/drives/layout-guard.spec.ts e2e/profile/screens/drives-layout.spec.ts` and each spec file directly in `e2e/profile/` (`aadhaar-form`, `aadhaar-unreadable`, `address-form`, `a11y`, `bengali`, `error-page`, `frame`, `full-flow`, `legacy-address-education`, `legacy-d5`, `legacy-personal`, `legacy-profile-a11y`, `list-forms`, `personal-form`, `read-view`, `session`) — PASS. The specs `anchors.spec.ts` and `behaviour.spec.ts` of Task 3 pass with no change of a line (`git diff HEAD -- apps/portal/e2e/profile/layout-a/anchors.spec.ts apps/portal/e2e/profile/layout-a/behaviour.spec.ts` gives no line). `pnpm typecheck && pnpm lint && pnpm format:check` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): profile edit forms in layout A: form card and field grid (R1-78)"`

---

### Task 5: Accessibility, keyboard, text size, phone, Bengali, W7 and W8, logs

After Task 4. These tests check the result of Tasks 1 to 4. Write them, run them, and repair each failure with the minimum change (CSS in `portal.css` under the rules of "Global Constraints", or markup of a profile component). A test that passes at once is a guard test.

**Files:**

- Create: `apps/portal/e2e/profile/layout-a/a11y.spec.ts`, `layout-a/sizes.spec.ts`, `layout-a/logs.spec.ts`
- Modify (only if a test fails): `packages/ui/src/styles/portal.css` (with a rule test in `packages/ui/test/portal-scope.test.ts` first), a file of `apps/portal/components/profile/`

Pages of this task: `READ_FULL` (`fullA1`, `/profile`), `READ_OLD` (`oldA1`, `/profile`), `READ_SAVED` (`fullA1`, `/profile?saved=personal`), `FORMS` (each of the 6 forms, `fullA1`), `PERSONAL_ERR` (`emptyA2`, the personal form with `Married` and `Others` chosen and `Save` clicked: 5 errors), `ADDRESS_ERR` (`fullA1`, the confirmation `Assam`, `Save`), `EDUCATION_ERR` (`oldA1`, `Save` with no marks and no grade).

- [ ] **Step 1: Write the tests.**
  - `a11y.spec.ts`:
    - `test('TC-R1-78-40 axe in Standard, Dark and High contrast', ...)` (timeout 900 s; `test.step` for each theme): each page of the list above; each theme of `THEMES`; `en` and `bn`; at `V1280`, and at `V375` with the menu closed and after `openMenu`. `expect.soft(await axeViolations(page), label).toEqual([])`. Each page: 1 `h1`, 1 `main#main`, 1 `banner`, 1 `contentinfo`; the heading levels of `main` in DOM order never go up by more than 1; each `h2` of a card is inside a `section`. On the 3 error pages: each control with `aria-invalid="true"` names an element with text in `aria-describedby`; `#aadhaar` names `aadhaar-hint`. In each theme, with `contrastRatio` of `@prb/ui/testing` and `backgroundOf` of `../../helpers`: `.rb-profile-saved` (on `READ_SAVED`), a `.rb-dd-sub`, a `dt`, `.rb-profile-note` and a `.rb-hint` have a ratio of 4.5 or more to their ground (7 or more in `contrast`); the border colour of `.rb-rofield-value` has a ratio of 3 or more to the ground of the card.
    - `test('TC-R1-78-41 keyboard order on the read view', ...)`: `oldA1` with `{ aadhaar: true }`; (a) `V1280`, (b) `V375`. Focus `a.rb-skip`, press `Enter`, then `Tab` until the focus leaves `main` (at most 40 times); record the accessible name of each focused element of `main`. The list is: `Personal details`, `Contact details (Complete)`, `Address (Complete)`, `Education`, `Language (Complete)`, `Edit personal details`, `Edit education` (the 2 notice links), `Edit personal details`, `Change Aadhaar number (optional)`, `Remove Aadhaar number (optional)`, `Change mobile number`, `Change email ID`, `Edit address`, `Edit education`, `Edit language`. Each focused element has `outline-width` `3px` and `outline-style` `solid`, a box larger than 0 x 0, and a top at or under the bottom of the `banner` or the `banner` is not `fixed` or `sticky`. Then, for each link of the section list: press `Enter` on it; the URL ends with `#<section>` and the top of `#<section>` is in the viewport.
    - `test('TC-R1-78-42 keyboard order in the forms', ...)` (timeout 180 s): `oldA1`; `V1280` and `V375`. For each form of `FORMS`: focus the first control of `main form`; press `Tab` until the focus leaves the `form` (at most 60 times); record the id (or the accessible name) of each focused element. The order is the DOM order of the visible controls, then `Save` (or `Remove Aadhaar number`), then `Cancel`; at `V1280`, for each pair that follow each other inside 1 grid, the second is under the first, or on the same row and right of it; at `V375` each is under the one before. Personal: `fatherName`, `motherName`, `gender`, `category`, `maritalStatus`, `religion`, `community`, `Save`, `Cancel`. Then focus `#maritalStatus`; press `ArrowDown` 2 times: the value is `married` and the select keeps the focus; `Tab`: `#husbandName` has the focus; `Tab`: `#religion`; press `ArrowDown` 8 times: the value is `other`; `Tab`: `#religionOther` has the focus. Focus `Save`; press `Enter`: the error summary has the focus; `Tab` and `Enter` on its first link: the control of the link has the focus. `Tab`, then `Shift+Tab`: the focus moves and comes back (no trap).
    - `test('TC-R1-78-45 touch targets on a phone, click targets on a desktop', ...)`: `READ_FULL`, `READ_OLD` and each form of `FORMS`; `en` and `bn`. `V1280`: `smallTargetsA(page, 24)` is `[]`. `V375`: `smallTargetsA(page, 44)` is `[]`, and each visible text `input` and `select` of `main` is at least `44` high.
    - `test('TC-R1-78-48 1 h1, the title and the heading levels', ...)`: `fullA1`; `/profile`, `/bn/profile` and each form of `FORMS`. Exactly 1 `h1`, inside `main`, with `Your profile` (the `bn` value of `profile.title`). The title is equal to the title of `main`: record `document.title` of `/profile` and `/bn/profile` on `main` before the build and keep the 2 values in the test (`Your profile – WBPRB` in `en`). The 5 cards and each form card have an `h2`; `.rb-profile-card` has no heading; no heading level is skipped.
  - `sizes.spec.ts`:
    - `test('TC-R1-78-43 A+ does not cut a label', ...)` (timeout 300 s): `fullA1`; `setDisplayCookies(context, { size: '120' }, ORIGIN)`; `en` and `bn`; `/profile` and each form of `FORMS` (the personal form with `Married` and `Others` chosen); `V1280`, `V1024`, `V768`. At each width: `cutTexts(page, 'h1, h2, h3, label, legend, dt, dd, .rb-hint, .rb-btn, nav a, .rb-profile-note, .rb-id')` is `[]`; no 2 `input`, `select` boxes of 1 form overlap; `findReflowProblems(width)` is `[]`; `scrollWidth` is the viewport width. `columnsOf(grid(page, 'fatherName'))` is at most `3` at `V1280` and at most `2` at `V1024` and `V768`. `#fatherName` is `38.4` high at `V1280`.
    - `test('TC-R1-78-44 320 px with A+', ...)` (timeout 300 s): `fullA1`; size `120`; `V320`; `en` and `bn`. `/profile` with the menu closed, then after `openMenu`; each form of `FORMS` (the personal form with `Married` and `Others`; the address form with `No`): `findReflowProblems(320)` is `[]`; `scrollWidth` is `320`; the strip, the `nav` and each card have the width of `contentBoxOf(main)` (1 px); the same `cutTexts` list is `[]`, also for `.rb-error-msg` after a Save with errors on the personal form; each text `input` is `52.8` high; the right edge of the `.rb-id` of the strip is at most the right edge of the strip.
    - `test('TC-R1-78-46 the Bengali page', ...)` (Review Focus line 4: "forms [...] show Bengali text correctly"): `fullA1(page, world, { husbandName: 'রাহুল দাস', religion: 'other', religionOther: 'সারনা' })`, then `PUT personal` is not used: set `mother_name` with a second `seedFull` is not possible, so save `Mother's name` `রহিমা বিবি` through the form 1 time before the checks. `V1280` and `V375`; sizes `100` and `120`. `/bn/profile`: `html` has `lang="bn"`; the `h1`, the 5 `h2`, each `dt`, the Edit texts and the 2 help texts are the `bn` values of their keys; the `dd` of the husband's name, of the mother's name and of the religion hold `রাহুল দাস`, `রহিমা বিবি`, `সারনা` (compare the code points with the NFC form; `codePoints` of `../legacy-texts`); the date of birth and the section count have Bengali digits; `.rb-id`, the PIN code `713303` and `XXXX XXXX 2346` have Latin digits; the religion name is inside `[lang="en"]`. `/bn/profile?saved=personal`: the `status` has the `bn` value of `profile.saved.personal`. `/bn/profile?edit=personal` (with `Married` and `Others`): each label is the `bn` value; `.rb-profile-note` has the `bn` value of `field.requiredNote`; `#husbandName`, `#motherName`, `#religionOther` have the 3 values; the options of `#religion` and `#community` after the first have `lang="en"`. `/bn/profile?edit=address`: the labels are the `bn` values. On each page: `cutTexts(page, 'h1, h2, h3, label, legend, dt, dd, .rb-btn, nav a')` is `[]`, and no 2 `label` boxes of 1 form overlap.
    - `test('TC-R1-78-47 long names and spelling variants in the cells', ...)` (Review Focus line 4: "names in English with different spellings or spaces"): `emptyA2`, `V1280`. In the personal form: `Father's name` `Sk.  Abdul  Karim` (2 spaces), `Mother's name` = `A` 50 times, a space, `B` 49 times, `Gender` `Male`, `Category` `Unreserved (UR)`, `Married`, `Husband's name in full` `A` 45 times; `Save`: `200`. The read view: `Father's name` `SK. ABDUL KARIM`; the 100-character value and the 45-character value show complete; `cutTexts(page, '#personal dd')` is `[]`; the right edge of each `dd` is at most the right edge of its `.rb-review-row`, and no `dd` overlaps the row at its right. Open the form again: the cells of `#fatherName` and `#motherName` are 2 columns wide (TC-R1-78-13).
    - `test('TC-R1-78-57 W7 and W8 on the profile', ...)` (timeout 300 s): `fullA1` and `emptyA2`; `V375`, sizes `100` and `120`, `en` and `bn`; and `{ width: 1280, height: 1400 }`. `/profile` with the menu closed, `window.scrollTo(0, 0)`. `V375`: the `banner` bottom is at most `72` (`86.4` at size `120`); `inFirstScreen` is `true` for the `h1` and for `.rb-profile-card`. Then scroll to the end: with `bottomOf(page)`: `footerTop` ≥ `mainBottom - 0.5`; `position` is not `fixed` or `sticky`; `footerBottom` = `scrollHeight` (1 px).
  - `logs.spec.ts`:
    - `test('TC-R1-78-49 no profile value in a log; no third-party request', ...)` (timeout 240 s; the form of `TC-R1-62-38` in `e2e/profile/screens/screens-a11y.spec.ts`: the files `api.log`, `otp.log`, `worker.log` of `readState()?.dir` and `PORTAL_LOG`; keep the length of each file before the flows): `page.on('console')`, `page.on('pageerror')`, `page.on('request')` from the start. `fullA1`, `V1280`; read `REG1` from `header .rb-bar-user .rb-id`. Run: each form of `FORMS` saved with the changes of TC-R1-78-24; the 5 errors of TC-R1-78-26 (a second context with `emptyA2`); TC-R1-78-31 (1); the husband's name `রাহুল দাস` saved. No console text, no page error and no new log text contains `ANANYA`, `SUBRATA`, `MITA`, `RAHUL`, `রাহুল`, `রহিমা`, `2003-08-14`, `9876500001`, `ananya@example.test`, `Station Road`, `rajbansi`, `married`, `hinduism`, `AA1`, `AA2`, their spaced forms, or `REG1` (compare without case for the words). For `713303`, `713304` and `78.25`: the check is `/\b713303\b/`, `/\b713304\b/`, `/(^|[^0-9.])78\.25([^0-9]|$)/`, on each JSON log line after the keys `responseTime`, `durationMs` and `time` are removed. The origin of each request URL is `ORIGIN`; no URL contains `fonts.googleapis.com` or `fonts.gstatic.com`.
- [ ] **Step 2: Run.** Build; the e2e command with `e2e/profile/layout-a/a11y.spec.ts e2e/profile/layout-a/sizes.spec.ts e2e/profile/layout-a/logs.spec.ts`. Write down each failure with its measured value.
- [ ] **Step 3: Commit the tests.** If a test fails: `git commit -m "test(red): TC-R1-78-<nn>, ...; test(guard): TC-R1-78-<nn>, ..."` (name the failing ones and the passing ones). If all pass: `git commit -m "test(guard): TC-R1-78-40 to -49, -57"`.
- [ ] **Step 4: Repair each failure** with the minimum change. For a CSS repair, add its rule test to `packages/ui/test/portal-scope.test.ts` first. Do not change a density token, the header or the footer of R1-58, or a file of the list "Do not change". Run `pnpm --filter @prb/ui test`, `pnpm --filter portal test` and all specs of `e2e/profile/layout-a/`.
- [ ] **Step 5: Commit** (if there is a repair). `git commit -m "fix(portal): <the repair> (TC-R1-78-<nn>)"`

---

### Task 6: Screenshots, full run, documents, roadmap and the PR body

**Files:**

- Create: `apps/portal/e2e/profile/layout-a/shots.spec.ts`, `docs/ux/screens/r1-78/README.md`, the PNG files of `docs/ux/screens/r1-78/`
- Modify: `docs/ux/README.md`, `ROADMAP.md` (row R1-78 only)

Screenshots (the form of `e2e/profile/screens/screens-shots.spec.ts`: a normal test with no `skip`; it writes a PNG only when `R1_78_SCREENS` is `1`; viewport 1280 x 800 or 375 x 812, device scale factor 2; the synthetic accounts of the world):

| Files                                                                                            | Page                                      | Widths    | Theme    | Language         |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------- | --------- | -------- | ---------------- |
| `profile-light-<desktop\|phone>.png`, `profile-dark-desktop.png`, `profile-contrast-desktop.png` | `/profile` (`FULL`)                       | 1280, 375 | as named | English          |
| `profile-bn-light-<desktop\|phone>.png`                                                          | `/bn/profile` (`FULL`)                    | 1280, 375 | light    | Bengali          |
| `profile-old-light-desktop.png`                                                                  | `/profile` (`OLD`, the 2 notices)         | 1280      | light    | English          |
| `profile-saved-light-desktop.png`                                                                | `/profile?saved=personal#personal`        | 1280      | light    | English          |
| `personal-form-light-<desktop\|phone>.png`, `personal-form-bn-light-desktop.png`                 | `?edit=personal` with `Married`, `Others` | 1280, 375 | light    | English, Bengali |
| `personal-form-errors-light-desktop.png`                                                         | the personal form with 5 errors (`EMPTY`) | 1280      | light    | English          |
| `address-form-light-<desktop\|phone>.png`                                                        | `?edit=address` with the answer No        | 1280, 375 | light    | English          |
| `education-form-light-desktop.png`, `languages-form-light-desktop.png`                           | the form                                  | 1280      | light    | English          |
| `aadhaar-form-light-desktop.png`, `aadhaar-remove-light-desktop.png`                             | `?edit=aadhaar`, `?edit=aadhaar&remove=1` | 1280      | light    | English          |

- [ ] **Step 1: Write the spec.** `test('TC-R1-78-40 (screens) each page of the screenshots opens', ...)` (timeout 300 s): for each row, a new context (`browser.newContext({ viewport, deviceScaleFactor: 2, baseURL: ORIGIN })`), the seed, `world.logIn`, the theme cookie, `page.goto`, `await expect(page.getByRole('heading', { level: 1 })).toBeVisible()`, `document.fonts.ready`, `expect.poll(() => document.getAnimations().length).toBe(0)`, and with `R1_78_SCREENS=1`: `page.screenshot({ path, fullPage: true })`.
- [ ] **Step 2: Run.** Build; `R1_78_SCREENS=1` with the e2e command and `e2e/profile/layout-a/shots.spec.ts` — PASS; 18 files exist. Run it again without the variable — PASS; no file changes.
- [ ] **Step 3: Look at each picture.** Check: no cut text, no overlap, the list at the left on a desktop and above the cards on a phone, 2 equal columns of values, the Edit button at the right of each head, 3 columns in the forms, no large empty space, no band under the footer. A defect is a finding: write a failing assertion in the spec of its task first, then repair it.
- [ ] **Step 4: Documents.** `docs/ux/screens/r1-78/README.md` in the form of `docs/ux/screens/r1-62/README.md`. In `docs/ux/README.md` §5.2, in the note "Changed on 2026-12-12 (owner decision D1)", replace `It stays in use for the profile until the follow-up item after R1-61 moves it.` by `The profile uses layout A from R1-78.` Run `pnpm --filter @prb/ui exec vitest run test/docs-r1-58.test.ts` — PASS (if this test pins the old sentence, report it to the lead agent; do not change the test). The item adds no command, no setting and no operation: the README of the repository and the runbook do not change.
- [ ] **Step 5: Static checks.** `pnpm lint && pnpm typecheck && pnpm format:check` — PASS.
- [ ] **Step 6: All unit and integration tests (TC-R1-78-56).** `pnpm test` (all packages, with coverage) — PASS. The line coverage of `@prb/ui` and `portal` is 80 % or more.
- [ ] **Step 7: All e2e tests (TC-R1-78-56).** `pnpm turbo run build --filter=portal`; `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --trace off` (projects `chromium`, `profile`, `account`) — PASS. Run also the e2e suites of `apps/ui-gallery` and `apps/console` (the CSS of `@prb/ui` changed) — PASS.
- [ ] **Step 8: The command checks.**
  - TC-R1-78-52: `git diff --name-only main...HEAD -- apps/api packages/profile packages/db packages/eligibility drives apps/console .github/workflows/ci.yml packages/ui/src/styles/tokens.css packages/ui/src/styles/recipes.css packages/ui/src/styles/additions.css apps/portal/lib` gives no line. `git diff --name-only main...HEAD | grep -i migration` gives no line. `git diff --stat main...HEAD -- apps/portal/components/profile/personalBody.ts apps/portal/components/profile/formData.ts apps/portal/components/profile/marks.ts apps/portal/components/profile/messages.ts apps/portal/components/profile/useSectionSave.ts apps/portal/test/profile-rules.test.ts apps/portal/test/profile-section-save.test.ts` gives no line. `pnpm --filter @prb/profile test` — PASS.
  - TC-R1-78-51: `git diff main...HEAD -- packages/ui/i18n apps/portal/i18n | grep -E '^-[^-]'` gives no line (add only; with P1 the diff is empty).
  - TC-R1-78-56: `git diff main...HEAD --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file. `git diff main...HEAD | grep -E '^\+.*\b(test|it|describe)\.(skip|only)\b'` gives no line. `git diff main...HEAD | grep -E '^\+.*waitForTimeout'` gives no line.
  - Each ID is in a test name: `for n in $(seq -w 1 57); do grep -rqE "TC-R1-78-$n\b" apps/portal/test apps/portal/e2e packages/ui/test || echo "missing 78-$n"; done` prints only `missing 78-52`, `missing 78-53`, `missing 78-54` and `missing 78-56` (commands of this task, and the changed tests TC-R1-59-45 and TC-R1-62-30; add the comment `// TC-R1-78-53` and `// TC-R1-78-54` at the changed assertions, then only `78-52` and `78-56` are missing).
  - TDD order: `git log --oneline main..HEAD` shows each `test(red)` commit before the code commit of its task.
- [ ] **Step 9: Roadmap.** Set the row R1-78 of `ROADMAP.md` to `review`; the PR column gets the PR link when the PR exists. Change no other row. Commit: `git commit -m "docs: screenshots of R1-78, ux note, roadmap R1-78 in review"`.
- [ ] **Step 10: PR body.** It has: the scope; the sentence that "Service" and "NCO registration no." are fields of the drive form, not of the profile (test-case file, note on the scope), so the item does not move them; the table "Changed existing tests" with old and new values; the table "Changes to the test-case file" (old -> new); the TDD gaps (the guard tests that passed at once, with their task: Task 3 as a whole, TC-R1-78-25, -50, -51, the static tests, and each guard test of Task 5); "Open questions for the owner" with options and a recommendation, and the words that the lead decisions are not owner approvals; the texts that moved (OQ3); the sentence that the item adds no text key, so there is no new Bengali draft (or the list of the drafts, if a key was added); the pictures; the head commit and the state of the 16 checks.

---

## Coverage table: test case to task

| TC          | Task    | Test file                                                                                              |
| ----------- | ------- | ------------------------------------------------------------------------------------------------------ |
| TC-R1-78-01 | 2 (1)   | `layout-a/read-view.spec.ts`; `packages/ui/test/portal-scope.test.ts` (css)                            |
| TC-R1-78-02 | 2 (1)   | `layout-a/read-view.spec.ts`; `portal-scope.test.ts` (css)                                             |
| TC-R1-78-03 | 2       | `test/profile-layout-read.test.ts`                                                                     |
| TC-R1-78-04 | 2       | `test/profile-layout-read.test.ts`                                                                     |
| TC-R1-78-05 | 2 (1)   | `layout-a/read-view.spec.ts`; `portal-scope.test.ts` (css)                                             |
| TC-R1-78-06 | 4 (1)   | `layout-a/forms.spec.ts`; `portal-scope.test.ts` (css)                                                 |
| TC-R1-78-07 | 2, 4    | `layout-a/read-view.spec.ts` (read); `layout-a/forms.spec.ts` (edit)                                   |
| TC-R1-78-08 | 2       | `test/profile-layout-read.test.ts`                                                                     |
| TC-R1-78-09 | 2       | `layout-a/read-view.spec.ts`                                                                           |
| TC-R1-78-10 | 2       | `layout-a/read-view.spec.ts`                                                                           |
| TC-R1-78-11 | 2       | `layout-a/read-view.spec.ts`                                                                           |
| TC-R1-78-12 | 2 (1)   | `layout-a/read-view.spec.ts`, `test/profile-layout-read.test.ts` (unit); `portal-scope.test.ts`        |
| TC-R1-78-13 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-14 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-15 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-16 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-17 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-18 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-19 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-20 | 4 (1)   | `test/profile-layout-forms.test.ts`; `portal-scope.test.ts` (css)                                      |
| TC-R1-78-21 | 4       | `test/profile-layout-forms.test.ts`                                                                    |
| TC-R1-78-22 | 3       | `layout-a/anchors.spec.ts`                                                                             |
| TC-R1-78-23 | 3       | `layout-a/anchors.spec.ts`                                                                             |
| TC-R1-78-24 | 3       | `layout-a/anchors.spec.ts`                                                                             |
| TC-R1-78-25 | 2, 4    | `test/profile-layout-read.test.ts` (read); `test/profile-layout-forms.test.ts` (form)                  |
| TC-R1-78-26 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-27 | 4       | `test/profile-layout-forms.test.ts`                                                                    |
| TC-R1-78-28 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-29 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-30 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-31 | 4       | `layout-a/forms.spec.ts`; `test/profile-layout-forms.test.ts` (unit)                                   |
| TC-R1-78-32 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-33 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-34 | 4       | `layout-a/forms.spec.ts`                                                                               |
| TC-R1-78-35 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-36 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-37 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-38 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-39 | 3       | `layout-a/behaviour.spec.ts`                                                                           |
| TC-R1-78-40 | 5 (6)   | `layout-a/a11y.spec.ts`; `layout-a/shots.spec.ts`                                                      |
| TC-R1-78-41 | 5       | `layout-a/a11y.spec.ts`                                                                                |
| TC-R1-78-42 | 5       | `layout-a/a11y.spec.ts`                                                                                |
| TC-R1-78-43 | 5       | `layout-a/sizes.spec.ts`                                                                               |
| TC-R1-78-44 | 5       | `layout-a/sizes.spec.ts`                                                                               |
| TC-R1-78-45 | 5 (1)   | `layout-a/a11y.spec.ts`; `portal-scope.test.ts` (css)                                                  |
| TC-R1-78-46 | 5       | `layout-a/sizes.spec.ts`                                                                               |
| TC-R1-78-47 | 5       | `layout-a/sizes.spec.ts`                                                                               |
| TC-R1-78-48 | 5       | `layout-a/a11y.spec.ts`                                                                                |
| TC-R1-78-49 | 5       | `layout-a/logs.spec.ts`                                                                                |
| TC-R1-78-50 | 2, 4    | `test/profile-layout-read.test.ts`, `test/profile-layout-forms.test.ts`, `test/profile-static.test.ts` |
| TC-R1-78-51 | 1, 2, 6 | `packages/ui/test/i18n-r1-78.test.ts`; `test/profile-static.test.ts`; the `git diff` command           |
| TC-R1-78-52 | 6       | the `git diff` commands and the run of `@prb/profile`; no test file                                    |
| TC-R1-78-53 | 4       | `e2e/profile/drives/layout-guard.spec.ts` (TC-R1-59-45) and its baseline                               |
| TC-R1-78-54 | 4       | `e2e/profile/screens/drives-layout.spec.ts` (TC-R1-62-30)                                              |
| TC-R1-78-55 | 1, 2    | `portal-scope.test.ts` (css); `test/profile-static.test.ts` (static)                                   |
| TC-R1-78-56 | 6       | the full run and the commands; no test file                                                            |
| TC-R1-78-57 | 5       | `layout-a/sizes.spec.ts`                                                                               |

All 57 test cases have a task. TC-R1-78-52 and TC-R1-78-56 are runs and commands, not tests with a name. TC-R1-78-53 and TC-R1-78-54 are the changed tests TC-R1-59-45 and TC-R1-62-30.

## Open questions for the owner (the PR body lists them)

The column "The plan uses" gives the lead decision or the planner decision. It is the recommendation. It is not an owner approval.

| No. | Question                                        | Options                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | The plan uses                  |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| OQ1 | Side-column content for the profile.            | (a) No right column: the section list at the left is the narrow column. (b) The R1-58 side column with the card "Help" only. (c) "Help" and a card "Profile status".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | (a), L1.                       |
| OQ2 | Read view and edit view density.                | (a) Read cards with the compact sizes (value 14 px, label 12.5 px), label above value, 2 columns. (b) Label and value on 1 row, 2 columns. (c) The dashed read-only field look.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | (a), L2.                       |
| OQ3 | Help texts that moved.                          | Moved, with the same text: `Fields marked * are required.` (top of the form body -> foot of the form card); the name hint in the personal form (after the value -> under the label of the read-only field); `Change mobile number` and `Change email ID` (under the contact card -> foot of the contact card); the title `Details from your registration` (`h2` of a panel -> small group heading, `h3`). Not moved: the name hint and the 2 contact help texts of the read view, the Aadhaar hint. The §9.3 notes of Gender and Category are in the drive files, not in the profile: (a) no change in R1-78; (b) add them as help texts in the profile form (a follow-up item). | The moves above; (a), L5.      |
| OQ4 | The rows of the personal form.                  | (a) The order of `main`, fields flow: the third column is empty next to the 2 names, and `Husband's name in full` starts the next row. (b) The order of `main` with a row start at `Marital status` and at `Religion`: each conditional field is right of its select, 5 rows, the third column is empty on 4 rows. (c) A new order (`Father's name`, `Gender`, `Mother's name`, `Category`, ...) so that each row is full.                                                                                                                                                                                                                                                       | (a), P4.                       |
| OQ5 | The saved text.                                 | (a) A small status text in the head of the card of the saved section. (b) The success notice of `main` above the cards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | (a), L4.                       |
| OQ6 | The section list on a tablet and a phone.       | (a) Above the cards below 1024 px, as a row of links. (b) Hidden below 960 px, as on `main`. (c) At the left from 768 px, with a form grid of 1 column up to 1023 px.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | (a), P3.                       |
| OQ7 | The order of the buttons in the foot of a form. | (a) `Save`, then `Cancel`, at the left (the step card of layout A). (b) `Cancel` at the left and `Save` at the right, as on `main`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | (a), P7.                       |
| OQ8 | The address line in the address block.          | (a) Span 3 (a full row), so that `State` and its confirmation are on 1 row. (b) Span 2 (revamp §6.4 for a text of more than 60 characters).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | (a), the test-case span table. |

### Owner answers of 2026-12-18 (lead review of #109)

| No. | Answer                                                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OQ1 | (a) No right column.                                                                                                                                                                                         |
| OQ2 | (a) Read cards with the compact sizes, label above value, 2 columns.                                                                                                                                         |
| OQ3 | Accept the moves, but the note "Fields marked \* are required." goes back before the fields (WCAG 3.3.2): the top of the form body (TC-R1-78-20 changed, TC-R1-78-90 new). No Gender or Category change now. |
| OQ4 | (a)                                                                                                                                                                                                          |
| OQ5 | (a)                                                                                                                                                                                                          |
| OQ6 | (a)                                                                                                                                                                                                          |
| OQ7 | (a)                                                                                                                                                                                                          |
| OQ8 | (a)                                                                                                                                                                                                          |
| OQ9 | (a) A follow-up row: R1-80 "Profile page title 'Your profile – WBPRB' (WCAG 2.4.2), new text keys".                                                                                                          |

## Design conflicts

None. The plan changes no decision of the revamp design and no decision of the portal design.

Points for the lead agent that are not design conflicts:

1. **The brief names "service" and "NCO registration no." as profile sections.** The profile has no such field: they are fields of the drive form (revamp §9.2 rows 21 and 22), which R1-59 and R1-61 already show in layout A. The plan has no task for them. The PR body says this.
2. **TC-R1-78-14 changes in a sentence that is not marked as a proposal** ("on the same row, right of it" for the husband's name). With the span table and the order of `main` this is not possible without an empty third column on 4 rows (P4, OQ4). The lead agent must agree before the build, or choose option (b) of OQ4; then Task 1 gets the rule `.rb-portal .rb-fieldgrid > .rb-profile-rowstart { grid-column-start: 1; }`, Task 4 puts this class on the cells of `maritalStatus` and `religion`, and TC-R1-78-14 keeps its text.
3. **2 existing tests change an assertion, not only a selector:** TC-R1-12-65 (X3: `#contact` now holds the 2 change links, from lead decision L2) and TC-R1-12-67 (X4: `getByLabel` finds the read-only group). The test-case file expected both to stay green with no change.
4. **The e2e value `FULL` of the test-case file is not what `world.seedFull` writes** (no Aadhaar number, only Bengali, boards `WBBSE` and `WBCHSE`). The helper `fullA1` adds `LANG1` and `AA1` with 2 `PUT` requests (P17).
