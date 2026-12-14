# R1-59 Application form in layout A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the start page and steps 1 to 3 of the application form (`/drives/<code>/apply`) on the layout-A components of R1-58 (application strip, horizontal stepper, step card, groups, field grid, side column), and repair the defects W3 to W6 of the owner walk-through. The upload step (R1-15) keeps its body and gets the new frame. The API, the database and the drive files do not change.

**Architecture:** The item has portal code only. `ApplyFrame` becomes the layout-A frame: breadcrumb, title line (`h1` and `ApplicationStrip`), `HorizontalStepper`, `WorkspaceLayout` with the step first and `SideColumn` second. A new pure module `steps.ts` makes the `StepperStep[]` from the `DraftView`. `SectionForm` puts its fields into a `StepCard` with 2 groups (`GroupHeading` + `FieldGrid`); `fieldSpan` of `@prb/ui` gives the span of each field from its type and its control. `ProfileValue` becomes a `ReadOnlyField`. `StartPanel` becomes 1 card with the strip above it. The saved text is only in the head of the step card (its `role="status"`); the live region `ApplyLive` stays for the "changed" message and for the upload step. `@prb/ui` gets 3 small additions (1 text key, 2 optional strip pairs, the table of the eligibility card as an export) and 3 CSS rules.

**Tech Stack:** TypeScript, React 19, Next.js (`apps/portal`), plain CSS in `packages/ui/src/styles/portal.css`, Vitest with jsdom and `@testing-library/react`, Playwright with `@axe-core/playwright` (project `profile`: real API, PostgreSQL, Redis).

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §2, §5, §6.1 to §6.4, §6.5 (start page), §7 (W3 to W6), §10 to §13. Also `ROADMAP.md` row R1-59 and the R1-14 notes, `docs/design-system/OWNER-DECISIONS.md`, `Application-form.md`, `Accessibility.md`, `docs/ux/README.md` §5.2, §10, §14. Test cases: `docs/superpowers/plans/items/R1-59-application-form-layout-a.test-cases.md` (TC-R1-59-01 to TC-R1-59-54).

**Branch:** `claude/adoring-darwin-mrzq0e` (lead decision: the session uses this branch, not `item/R1-59-...`).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript, Next.js (React) for the frontend. Vitest for tests, Playwright for browser tests.
- Each endpoint checks the login and the permission on the server (design §16). The item adds no endpoint; TC-R1-59-09, TC-R1-59-10 and TC-R1-59-36 show that the new screens keep the checks.
- Every data change writes to the audit log (design §14). The item adds no data change; the tests count the `application.draft_started` and `application.draft_saved` rows of the 2 R1-14 changes.
- No secret in code, configuration files, logs or test fixtures. Test data is synthetic.
- Error responses show no technical detail.
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

Owner rules for this item:

- **Do not change:** `.github/workflows/ci.yml`, each API app, `packages/db`, each file of `drives/`, `apps/console`, `packages/ui/src/styles/tokens.css`, `packages/ui/src/styles/recipes.css`.
- **Texts:** do not change or remove a key of `packages/ui/i18n/en.json` and `bn.json`. Only add keys, in both files. The Bengali values are drafts. The keys that the old frame used (`apply.allSaved`, `apply.fromProfile`, `apply.steps`, `frame.summaryTitle`, `frame.post`, `frame.lastDate`) stay in the files.
- **R1-58 components:** change the behaviour of a component of `packages/ui/src/layout` only with a test. The permitted changes are in "Changes to R1-58 components".
- **CSS:** each new rule is in `portal.css` and has `.rb-portal` in each selector. No `!important`. No `px` value for `font-size` or `line-height`. No new colour value. No rule sets a `--density-*` token or `--container-max`.
- **No inline style:** no `style` attribute and no `style={...}` (CSP).
- **Never log a candidate value:** no `console.` call in `apps/portal/components/apply/**`.
- **No layout code for a field ID of a drive:** the source files of `apps/portal/components/apply/**` do not contain a field ID of a drive file.
- **e2e tests use web-first waits only** (`expect(locator)...`, `expect.poll`, `page.waitForRequest`). Do not add `page.waitForTimeout`.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where the table of Task 9 lists it.
- **Test names** start with the test case ID, for example `test('TC-R1-59-11 ...')`.
- A pixel value in a test has a tolerance of 0.5 px, at `size=100` if the test does not give a size.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-59. No line is copied.

Points that the reviewers of this item must check:

1. The upload body (`.rb-uploads` and each `UploadField`) has the markup of `main` (TC-R1-59-41), and the only change of behaviour of the upload step is the message of a summary link (TC-R1-59-40).
2. Each existing test that changed is in the table of Task 9, with its design section.
3. The page with no session and the page of another candidate show no candidate value (TC-R1-59-09, TC-R1-59-10).
4. `/profile`, `/drives` and the console keep their sizes (TC-R1-59-45, TC-R1-59-46, TC-R1-58-09).
5. No source file of `apps/portal/components/apply` has a field ID of a drive or a `console.` call (TC-R1-59-25, TC-R1-59-50).

## Lead decisions on the questions of the test-case file

These are decisions of the lead agent. They are **not** owner approvals. The PR body lists them as open questions for the owner (see "Open questions for the owner").

| No. | Decision                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Follow the design. Only a completed step is a link. A step that is `Not started` or `In progress` (and not current) is not a link. TC-R1-14-66 opens `?section=service` by its URL.                                                                                                                                                                |
| Q2  | Keep the R1-58 `EligibilityCard` as built for OQ7 (a): a badge with an icon, under the rule text. The planner checked `portal.css` on `main` (lines 938 to 967): at 1200 px or more and below 768 px, each `tbody tr` is a column, so the badge is under the rule text in the 300 px column. No repair is necessary. TC-R1-59-29 is the test.          |
| Q3  | W6 is in R1-59. Only the error summary logic of the upload step changes. The upload step gets the new frame only if its tests and behaviour stay the same; if not, it keeps its body in the new frame with the minimum change, and the PR says so. Planner decision P9 gives the result.                                                           |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                     | Reason                                                                                                                                                                                                                                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The stepper has the sections of the form, then `upload.stepTitle`, then the new text `apply.step.preview` (`Preview and submit`), which is always `locked`. For `wbp_cons_2024` the total is 5.                                                                                                                                                                                                                                              | Revamp §6.2 item 3; TC-R1-59-15, -17, -18.                                                                                                                                                                                                                                  |
| P2  | State of a step: `completed` when the section (or the upload step) is complete; else `inProgress` when it is the current step or its state is `incomplete`; else `notStarted`. Only a `completed` step that is not current gets an `href`.                                                                                                                                                                                                   | TC-R1-59-15, -16, -18; lead decision Q1.                                                                                                                                                                                                                                    |
| P3  | The start page has no stepper.                                                                                                                                                                                                                                                                                                                                                                                                               | Proposal of the test-case file; revamp §6.5 names only the strip, the table and the button.                                                                                                                                                                                 |
| P4  | **The strip of the start page has 3 pairs: Advt. no., Fee, Last date. It has no Category pair.** This differs from TC-R1-59-01 and TC-R1-59-02.                                                                                                                                                                                                                                                                                              | `DriveListItem` has no category and no form. The category text of the strip (`General`) is an option label of the drive file, and the portal gets the drive file only in the `DraftView`. An API change is not permitted in this item. See "Design conflicts", point 1.     |
| P5  | A pair of `ApplicationStrip` with no value does not show (`category` and `fee` become optional).                                                                                                                                                                                                                                                                                                                                             | TC-R1-59-12 (c); P4.                                                                                                                                                                                                                                                        |
| P6  | The saved text `Draft saved at <time>` is only in the head of the step card (`.rb-stepcard-saved`, `role="status"`). `ApplyLive` does not get this text on steps 1 to 3. After a save, the new step card mounts with an empty saved text and gets its text 100 ms later, so that a screen reader reads the change. After the save of the last section the page shows the upload step, which has no step card: there `ApplyLive` reads the text. | W4 "1 visible text and 1 live region"; TC-R1-59-31. The R1-58 `StepCard` has the live region. A live region that mounts with its text is not read by each screen reader.                                                                                                    |
| P7  | W3: `startDraft` returns the ID of the first section of the `DraftView` that the `POST` answers. `StartButton` goes to `sectionHref(driveCode, firstSection, lang)` with `router.push`, then `router.refresh()`.                                                                                                                                                                                                                              | TC-R1-59-03 wants the URL `?section=personal`. The `POST` answers the view (`200` and `201`), so no second request is necessary.                                                                                                                                            |
| P8  | W6 on steps 1 to 3: the error list has 1 item for each field (the first issue of the field in the order of the check). Issues with the field ID `''` all stay.                                                                                                                                                                                                                                                                               | TC-R1-59-39 (b).                                                                                                                                                                                                                                                            |
| P9  | **Upload step.** It gets the new frame (strip, stepper, side column). Its body stays the `FormSection` of `main` with its sizes (it is not inside `rb-compact`, and it is not a `StepCard`). `Step 4 of 5` shows through the existing `lead` prop of `FormSection`. 1 helper line of `upload-a11y.spec.ts` changes (Task 6).                                                                                                                  | A `StepCard` makes each button of the upload body 32 px high; TC-R1-15-67 wants 48 px. So the "step-card look" would change the upload tests. See "Design conflicts", point 3.                                                                                              |
| P10 | W6 on the upload step: the summary keeps the links of the last `Save and continue`. The message of a link is the error that its field shows now; a field with no error now keeps its `Add: <title>` text. The count of the links does not change between 2 presses, so the summary does not take the focus.                                                                                                                                  | TC-R1-59-40; the existing test `TC-R1-15-68 (step) gate D1` (the 3 links stay after an upload) stays green with no change.                                                                                                                                                  |
| P11 | The eligibility table of the start card is the table of `EligibilityCard`, as a new export `EligibilityTable`. In the start card it has 2 columns at 768 px or more.                                                                                                                                                                                                                                                                         | TC-R1-59-01 wants 1 card with 1 `h2`. A nested `EligibilityCard` gives a card in a card and a second `h2`.                                                                                                                                                                  |
| P12 | Failure notices and the error summary are in the body of the step card, before the first group. An empty group shows no heading. A profile value has the span of its type with the control `select`. The `Information to applicants` link goes to `/help#information`.                                                                                                                                                                       | Proposals of the test-case file.                                                                                                                                                                                                                                            |
| P13 | The issue codes of the check are `above_max`, `below_min` and `required`. TC-R1-59-39 writes `range` for the text `apply.error.range`; the tests use `above_max`.                                                                                                                                                                                                                                                                            | `apps/portal/components/apply/messages.ts`.                                                                                                                                                                                                                                 |
| P14 | TC-R1-59-46, part "no file of `apps/console` changes", is a command of Task 11 (`git diff --name-only`), not a Vitest test.                                                                                                                                                                                                                                                                                                                  | A unit test must not depend on the git history of the machine.                                                                                                                                                                                                              |

## Changes to R1-58 components (list them in the PR body)

| Component or file                             | Change                                                                                                                                                                                             | Test                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `ApplicationStrip`                            | `category` and `fee` are optional; a pair with no value does not show; the last pair has no separator                                                                                              | TC-R1-59-12 (c) in `ApplicationStrip.test.tsx`                       |
| `SideColumn.tsx`                              | New export `EligibilityTable` (the `table` of `EligibilityCard`). `EligibilityCard` uses it; its markup does not change                                                                            | TC-R1-59-01 (table) in `SideColumn.test.tsx`; TC-R1-58-36 stays green |
| `portal.css` `.rb-sidetable`                  | The rule that puts the badge under the rule text applies below 768 px (as before) and, at 1200 px or more, only inside `.rb-sidecol`                                                               | TC-R1-59-01, TC-R1-59-29; TC-R1-58-37 stays green                    |
| `portal.css` `.rb-la-card`, `.rb-stepcard-body` | 2 new rules: the `h2` of a `.rb-la-card`; the bottom margin of a notice or an error summary in `.rb-stepcard-body`                                                                                 | TC-R1-59-46 (scope)                                                  |

`StepCard`, `HorizontalStepper`, `FieldGrid`, `fieldSpan`, `GroupHeading`, `ReadOnlyField`, `HelpCard`, `SideColumn` and `WorkspaceLayout` do not change. If a test of `@prb/ui` fails because of the new export, stop and report it; do not change a fixture count.

## Changes to the test-case file (the lead agent makes them before the build)

| TC                    | Change                                                                                                                                                                                                                                                                                                                  | Reason                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| TC-R1-59-01, -02      | The strip of the start page has 3 pairs: `Advt. no.` `CONLADYCON24`, `Fee` `₹170`, `Last date` `5 April 2024, 11:59 pm`. No `Category` pair. In `bn` the 3 labels are `frame.advtNo`, `frame.fee`, `strip.lastDate`. At 768 px or more, the badge of a rule row is right of the rule text.                              | P4, P11.                                                                                                           |
| TC-R1-59-14           | At `V390` the stepper line shows `Step 2 of 5: Service`. The head of the step card shows `Draft saved at 12:00 pm`; its own text `Step 2 of 5` is not visible.                                                                                                                                                          | `portal.css` of R1-58 hides `.rb-stepcard-step` on a phone when the stepper is above the card (review of PR #73).  |
| TC-R1-59-51           | At `V390` the test reads `ধাপ ২ / ৫` from the stepper line, not from the head.                                                                                                                                                                                                                                          | The same rule.                                                                                                     |
| TC-R1-59-17           | `Step 4 of 5` is the `lead` text in the head of the `FormSection` of the upload step.                                                                                                                                                                                                                                   | P9.                                                                                                                |
| TC-R1-59-39           | The issue code is `above_max` (the text is `apply.error.range`).                                                                                                                                                                                                                                                        | P13.                                                                                                               |
| TC-R1-59-41           | The upload step has the new frame and the body of `main`. 1 line of the helper `smallButtons` of `upload-a11y.spec.ts` changes: a button inside `.rb-hstepper` is not in the 48 x 48 px check (it is a frame control; TC-R1-59-19 checks it at 44 x 44 px).                                                             | P9. The sentence "If one of these conditions fails, the upload step keeps the old frame" does not agree with TC-R1-59-17 and lead decision Q3. |
| TC-R1-59-46           | The part "No file of `apps/console` changes" is a command of Task 11.                                                                                                                                                                                                                                                   | P14.                                                                                                               |
| TC-R1-59-53           | TC-R1-14-64 (f) (48 x 48 px targets at 640 px with A+) is expected to stay green: with A+ a compact control is 52.8 px high. Change it only if it fails. The other known changes and 9 more are in the table of Task 9.                                                                                                 | `--density-control-h` is `max(2.75rem, 44px)` on a phone.                                                          |

## File structure

```
packages/ui/
  i18n/en.json, bn.json                              (+1 key: apply.step.preview)
  src/layout/ApplicationStrip.tsx                    category, fee optional
  src/layout/SideColumn.tsx                          + export EligibilityTable
  src/layout/index.ts                                + EligibilityTable
  src/styles/portal.css                              3 rule changes (see the table above)
  test/i18n-r1-59.test.ts                            NEW  TC-52
  test/components/ApplicationStrip.test.tsx          + TC-12 (c)
  test/components/SideColumn.test.tsx                + TC-01 (table)
  test/portal-scope.test.ts                          + TC-46
apps/portal/
  lib/candidate-api.client.ts                        startDraft returns firstSection
  components/apply/steps.ts                          NEW  stepperStepsOf, stepPositionOf, stripOfView, stripOfItem, helpLinksOf
  components/apply/span.ts                           NEW  MAX_RADIOS, controlOf, spanOf
  components/apply/ApplyFrame.tsx                    layout-A frame; ApplyHead
  components/apply/ApplyScreen.tsx                   composition
  components/apply/ApplyLive.tsx                     requestSettle(message, saved), savedSettlePending
  components/apply/SectionForm.tsx                   StepCard, groups, FieldGrid
  components/apply/ProfileValue.tsx                  ReadOnlyField
  components/apply/FieldControl.tsx                  uses controlOf (no markup change)
  components/apply/useDraftSave.ts                   shownErrorsOf, 1 run at a time, saved message
  components/apply/StartPanel.tsx, StartButton.tsx   start card, W3
  components/apply/upload/UploadStep.tsx             lead, summary messages (W6)
  components/apply/upload/UploadField.tsx            + onError (no markup change)
  test/apply-layout.test.ts                          NEW  TC-08 (panel), -12, -18, -29 (0 rules), -43
  test/apply-form-layout.test.ts                     NEW  TC-23, -24, -25 (render), -39, -50 (render)
  test/apply-static.test.ts                          NEW  TC-25 (static), -50 (static)
  test/upload-body.test.ts, test/baseline/r1-59-upload-body.html   NEW  TC-41
  test/upload-summary.test.ts                        NEW  TC-40 (step)
  e2e/helpers.ts                                     + V1200, V1199, V1024
  e2e/profile/drives/layout-world.ts                 NEW  shared values and helpers
  e2e/profile/drives/sizes.ts, e2e/profile/baseline/r1-59-sizes.json   NEW  TC-45
  e2e/profile/drives/layout-guard.spec.ts            NEW  TC-09, -36, -45
  e2e/profile/drives/layout-frame.spec.ts            NEW  TC-11, -15, -16, -19, -29, -30, -42
  e2e/profile/drives/layout-step.spec.ts             NEW  TC-13, -14, -20, -21, -22, -26, -27, -28, -44
  e2e/profile/drives/layout-save.spec.ts             NEW  TC-31 to -35, -37, -38
  e2e/profile/drives/layout-upload.spec.ts           NEW  TC-17, -40
  e2e/profile/drives/layout-start.spec.ts            NEW  TC-01 to -08, -10
  e2e/profile/drives/layout-a11y.spec.ts             NEW  TC-47, -48, -49, -51, -54
  e2e/profile/drives/layout-screens.spec.ts          NEW  screenshots (Task 10)
docs/ux/screens/r1-59/                               NEW  README.md and 26 PNG files
docs/ux/README.md, packages/ui/README.md, ROADMAP.md
```

`apps/portal/app/drives/[code]/apply/page.tsx` and `apps/portal/app/bn/drives/[code]/apply/page.tsx` do not change.

## Commands

```bash
# Unit tests (all of a package, with coverage)
pnpm --filter portal test
pnpm --filter @prb/ui test
# 1 unit file
pnpm --filter portal exec vitest run test/<file>
pnpm --filter @prb/ui exec vitest run test/<file>

# e2e of the portal with the profile world (real API, PostgreSQL, Redis). Build first.
pnpm turbo run build --filter=portal
cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project=profile e2e/profile/drives/<spec>

# Static checks
pnpm lint && pnpm typecheck && pnpm format:check
```

## Task order

Do the tasks in the order 1 to 11. Tasks 3 to 7 change the same files (`ApplyScreen.tsx`, `SectionForm.tsx`, `portal.css`), so do not run them at the same time. From Task 3 to Task 8 the existing e2e specs of R1-14 (`apply-*.spec.ts`) fail on the old frame selectors. This is expected. Task 9 changes them. In Tasks 3 to 8, run the new spec of the task and the unit tests of the package; the unit tests of the package must pass at each code commit.

---

### Task 1: Guard tests and baselines on the unchanged tree (test code only)

Do this task before a product change. These tests prove "no change", so they pass at once and have no red state. Commit them as `test(guard)`.

**Files:**

- Create: `apps/portal/e2e/profile/drives/layout-world.ts`, `apps/portal/e2e/profile/drives/sizes.ts`, `apps/portal/e2e/profile/drives/layout-guard.spec.ts`, `apps/portal/e2e/profile/baseline/r1-59-sizes.json`
- Create: `apps/portal/test/upload-body.test.ts`, `apps/portal/test/baseline/r1-59-upload-body.html`
- Modify: `apps/portal/e2e/helpers.ts` (add `V1200` 1200 x 800, `V1199` 1199 x 800, `V1024` 1024 x 800)

**Interfaces:**

```ts
// e2e/profile/drives/layout-world.ts. It imports from './apply-world' and '../world'.
export const W = '/drives/wbp_cons_2024/apply';
export const NAME = 'WBP Constable / Lady Constable 2024';
export const NAME_BN = 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪';
export const SAVED = 'Draft saved at 12:00 pm';
export const AFTER_CLOSE = '2024-04-06T06:30:00.000Z';
/** The body of the section `education` (the values of SECTIONS of upload-world.ts). */
export const EDUCATION = { class_x_year: 2011, hs_passed: true, hs_year: 2013, graduation_year: 2016 };
/** D0 then the start: a new account, logged in, POST of the draft (201). The page is not opened. */
export function started(page: Page, drives: Drives, apply: Apply, who?: CandValues): Promise<AccountInput>;
/** D1: started + `personal` saved (version 2). */
export function draftD1(page: Page, drives: Drives, apply: Apply, who?: CandValues): Promise<AccountInput>;
/** D2: D1 + `service` saved with SVC_H(3, 0, 0) (version 3). */
export function draftD2(page: Page, drives: Drives, apply: Apply, who?: CandValues): Promise<AccountInput>;
/** D3: D2 + `education` saved with EDUCATION (version 4). */
export function draftD3(page: Page, drives: Drives, apply: Apply, who?: CandValues): Promise<AccountInput>;
/** Step 2 as TC-R1-59-31: Home Guard, 3, 0, 0, nco No, msp No. */
export function fillService(page: Page): Promise<void>;
/** HG8: Home Guard and Military service Yes (8 fields show). */
export function fillHG8(page: Page): Promise<void>;
export function stepper(page: Page): Locator; // nav named 'Application steps' (bn: t('bn', 'frame.stepsLabel'))
export function stepCard(page: Page): Locator; // main .rb-stepcard
export function boxOf(locator: Locator): Promise<{ top: number; bottom: number; left: number; right: number; width: number; height: number }>;
/** The number of visible elements in `main` whose own text (text nodes only, trimmed) is `text`. */
export function visibleCount(page: Page, text: string): Promise<number>;
/** The texts of the elements of the selector in `main` that are cut (scrollWidth > clientWidth + 1 or scrollHeight > clientHeight + 1). */
export function cutTexts(page: Page, selector: string): Promise<string[]>;
/** The new rows of an audit action after `before`. */
export function newEvents(apply: Apply, action: string, before: number): Promise<number>;

// e2e/profile/drives/sizes.ts. Playwright sends the function text to the page.
export interface PageSizes {
  compactCount: number; // number of .rb-compact elements
  inputHeight: number | null; // box height of the first visible input[type="text"] in main
  labelFontSize: string | null; // font-size of the first .rb-label in main
  bodyFontSize: string; // font-size of main
  cardPadding: string | null; // padding of the first .rb-panel-body or .rb-card in main
}
export function readPageSizes(): PageSizes;
```

- [ ] **Step 1: Write the helpers and the guard spec** `layout-guard.spec.ts` (import `test`, `expect`, `P1`, `T1` from `./apply-world`; `beforeEach` sets the clock `T1`).
  - `test('TC-R1-59-09 no session: no page and no candidate value', ...)`: make `D2` of `P1` in a setup context and close it. In a context with no cookie, `request.get` of `W`, `${W}?section=service` and `/bn${W}` with `maxRedirects: 0`. Each status is ≥ 300 and < 400. The `location` header is `/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply` for the 2 English paths and `/bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply` for `bn`. No body contains `CONLADYCON24`, `₹170`, `Draft saved`, `Eligibility check`, `Home Guard`, `ANANYA` or `1995`.
  - `test('TC-R1-59-36 session lost before a save', ...)`: `draftD1`; open `W`; `fillService`; count the `application.draft_saved` rows; `page.context().clearCookies()`; wait for the `PUT` with `page.waitForResponse` and click `Save and continue`. The `PUT` status is `401`. `await expect(page).toHaveURL(`${ORIGIN}/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply`)`. The draft row has version 2. 0 new `application.draft_saved` rows.
  - `test('TC-R1-59-45 other portal screens keep their sizes', ...)`: `drives.cand(page, P1)` at `V1280`. Open `/profile` and open the edit form of the section `personal` (as `e2e/profile/personal-form.spec.ts` does); read `readPageSizes`. Open `/drives`; read `readPageSizes`. Compare the record `{ profile, drives }` with `e2e/profile/baseline/r1-59-sizes.json` with `toEqual`. When the environment variable `R1_59_RECORD` is `1`, the test writes the file and does not compare. After the comparison assert the known values: `compactCount` is `0` on both pages; `inputHeight` of `/profile` is `48`.
- [ ] **Step 2: Write `apps/portal/test/upload-body.test.ts`** (jsdom; the mocks, `withDocument` and the `beforeEach` fakes of `test/upload-step.test.ts`).
  - `it('TC-R1-59-41 the upload body has the markup of main', ...)`: render `ApplyLive` with `UploadStep` (`lang` `en`, view `withDocument()`); take `container.querySelector('.rb-uploads')?.outerHTML`; replace each React id (`/_r_[a-z0-9]+_|:r[a-z0-9]+:/g`) by `ID`; compare with `test/baseline/r1-59-upload-body.html`. With `R1_59_RECORD=1` the test writes the file and does not compare. Then submit the form and compare a second block of the same file (the body with the 3 `Add: <title>` errors).
- [ ] **Step 3: Record the baselines and run.** Build the portal. Run each test 1 time with `R1_59_RECORD=1`, then 1 time without it.
      Run: `R1_59_RECORD=1 pnpm --filter portal exec vitest run test/upload-body.test.ts`, then the same without the variable. The same for `e2e/profile/drives/layout-guard.spec.ts`.
      Expected: the 2 baseline files exist; all tests PASS on the unchanged tree. Do not write a baseline value by hand.
- [ ] **Step 4: Commit.** `git commit -m "test(guard): TC-R1-59-09, TC-R1-59-36, TC-R1-59-41, TC-R1-59-45 on the unchanged tree"`

---

### Task 2: `@prb/ui`: the new text, the optional strip pairs, `EligibilityTable`, the CSS rules

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/src/layout/ApplicationStrip.tsx`, `packages/ui/src/layout/SideColumn.tsx`, `packages/ui/src/layout/index.ts`, `packages/ui/src/styles/portal.css`, `packages/ui/README.md`
- Test: `packages/ui/test/i18n-r1-59.test.ts` (new), `packages/ui/test/components/ApplicationStrip.test.tsx`, `packages/ui/test/components/SideColumn.test.tsx`, `packages/ui/test/portal-scope.test.ts`

**Interfaces:**

New key, at the end of each file:

| Key                  | en                   | bn (draft)       |
| -------------------- | -------------------- | ---------------- |
| `apply.step.preview` | `Preview and submit` | `প্রিভিউ ও জমা` |

```ts
// layout/ApplicationStrip.tsx
export interface ApplicationStripProps {
  lang: Lang;
  advtNo: string;
  /** The category text in the language of the page. No value: no Category pair. */
  category?: string | undefined;
  /** Rupees. No value: no Fee pair. */
  fee?: number | undefined;
  lastDate: Date | string;
}

// layout/SideColumn.tsx
/** The table of the Eligibility check card: Rule | Result badge. No rows: nothing renders. */
export function EligibilityTable(props: { lang: Lang; rows: readonly EligibilityRow[] }): ReactElement | null;
```

`EligibilityTable` returns the `<table className="rb-sidetable">` of `EligibilityCard` with the same `thead` and `tbody`. `EligibilityCard` renders `<EligibilityTable lang={lang} rows={rows} />` inside its `section`.

CSS (`portal.css`):

- Split the media block `@media (width >= 1200px), (width < 768px)` of `.rb-sidetable` into 2 blocks with the same declarations: `@media (width < 768px)` with the selectors of `main` (`.rb-portal .rb-sidetable ...`), and `@media (width >= 1200px)` with `.rb-portal .rb-sidecol .rb-sidetable ...`.
- Add `.rb-portal .rb-la-card > h2 { margin: 0; font-size: 1.0625rem; line-height: 1.5rem; }`.
- Add `.rb-portal .rb-stepcard-body > :is(.rb-notice, .rb-errsum) { margin: 0 0 0.75rem; }`.

- [ ] **Step 1: Write the failing tests.**
  - `i18n-r1-59.test.ts` (as `i18n-r1-58.test.ts`): `const NEW = ['apply.step.preview']`; `const USED` = the keys that the item uses: `frame.advtNo`, `frame.category`, `frame.fee`, `strip.lastDate`, `frame.breadcrumb`, `nav.adverts`, `frame.stepsLabel`, `frame.progress`, `frame.stepOf`, `frame.completed`, `frame.inProgress`, `frame.notStarted`, `stepper.locked`, `stepper.allSteps`, `upload.stepTitle`, `apply.group.profile`, `apply.group.advertisement`, `apply.editProfile`, `apply.savedAt`, `apply.saveContinue`, `field.requiredNote`, `apply.eligibility.title`, `side.rule`, `side.result`, `side.help`, `side.information`, `nav.how`, `side.faq`, `footer.linkQuery`, `eligible.meets`, `eligible.fails`, `eligible.unknown`, `apply.start.title`, `apply.start.lead`, `apply.start.button`, `apply.start.failed`, `apply.unavailable`, `apply.changed`, `apply.failed`, `apply.tooLarge`, `apply.notOpen`, `apply.closed`, `drives.cannotApply`, `drives.editProfile`, `profile.notGiven`.
    - `it('TC-R1-59-52 the keys and values of main do not change', ...)`: for each language, the SHA-256 of `JSON.stringify(Object.entries(messages).filter(([key]) => !NEW.includes(key)))` is equal to a constant. Compute the 2 constants now, before the JSON files change. `checkTranslations(en, bn)` is `[]`.
    - `it('TC-R1-59-52 each text of the item is in en.json and bn.json', ...)`: each key of `NEW` and `USED` is in both files; `en['apply.step.preview']` is `Preview and submit`; the `bn` value of each key of `NEW` matches `/[ঀ-৿]/` and, without `{placeholders}`, has no `[A-Za-z]`.
  - `ApplicationStrip.test.tsx`: `it('TC-R1-59-12 (c) a pair with no value does not show', ...)`: with no `fee`: the `dt` texts are `['Advt. no.', 'Category', 'Last date']`, 2 `.rb-strip-sep`, `.rb-strip-warning` on the last `div` only. With no `fee` and no `category`: `['Advt. no.', 'Last date']`, 1 separator. With all props the result of TC-R1-58-25 (a) does not change.
  - `SideColumn.test.tsx`: `it('TC-R1-59-01 (table) EligibilityTable is the table of the card', ...)`: `EligibilityTable` with `LA.eligibility`: the root is `table.rb-sidetable`; the column heads are `['Rule', 'Result']`; 2 `tbody tr`, each with 1 `th[scope="row"]` and 1 `td` with a `.rb-badge` that holds 1 `svg[aria-hidden="true"]`; no `section` and no `h2`. With `rows` `[]` the markup is `''`. The `table` markup of `EligibilityCard` with the same rows is equal to the markup of `EligibilityTable`.
  - `portal-scope.test.ts`: `it('TC-R1-59-46 the form rules add no compact value outside the portal scope', ...)`: exactly 4 rules of `portal.css` set a property that starts with `--density-`, and their selectors are `.rb-portal` (2 times) and `html[lang='bn'] .rb-portal` (2 times); exactly 1 rule of `portal.css` sets `--container-max`; each rule of `portal.css` has `.rb-portal` in each selector; `portal.css` has no `!important`. With media `(width >= 1200px)`: each rule whose selector contains `.rb-sidetable` contains `.rb-sidecol`. With media `(width < 768px)`: the rule `.rb-portal .rb-sidetable tbody tr` has `display` `flex` and `flex-direction` `column`. The rule `.rb-portal .rb-la-card > h2` exists.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-59.test.ts test/components/ApplicationStrip.test.tsx test/components/SideColumn.test.tsx test/portal-scope.test.ts`
      Expected: FAIL. The key `apply.step.preview` is missing; a strip with no `fee` is a type error or shows `₹NaN`; `EligibilityTable` is not exported; the media block of `.rb-sidetable` is `(width >= 1200px), (width < 768px)`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-52, TC-R1-59-12 (c), TC-R1-59-01 (table), TC-R1-59-46"`
- [ ] **Step 4: Write the code** (the key in both files, the 2 optional props, `EligibilityTable` and its export in `layout/index.ts`, the 3 CSS changes). Add 1 line to `packages/ui/README.md` for `EligibilityTable` and the optional strip pairs.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test` — Expected: PASS (all files; TC-R1-58-02, TC-R1-58-25, TC-R1-58-36 and TC-R1-58-42 stay green).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): optional strip pairs, EligibilityTable and the text of the preview step"`

---

### Task 3: The frame of the step pages (strip, stepper, workspace, side column)

After this task the steps show the old `FormSection` body in the new frame. Task 4 changes the body.

**Files:**

- Create: `apps/portal/components/apply/steps.ts`
- Modify: `apps/portal/components/apply/ApplyFrame.tsx`, `apps/portal/components/apply/ApplyScreen.tsx`
- Test: `apps/portal/test/apply-layout.test.ts` (new), `apps/portal/test/apply-page.test.ts`, `apps/portal/test/upload-step.test.ts`, `apps/portal/e2e/profile/drives/layout-frame.spec.ts` (new)

**Interfaces:**

```ts
// components/apply/steps.ts (no 'use client'; a server component and a client component import it)
import type { DraftView, SectionState } from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';
import type { HelpLinks, Lang, StepperStep } from '@prb/ui';

/** Moved from ApplyFrame.tsx with no change. ApplyFrame.tsx exports them again. */
export function currentSectionOf(view: DraftView, sectionParam: string | undefined): string;
export function stateOf(view: DraftView, sectionId: string): SectionState;

/**
 * The steps of the stepper: each section of the form, then the upload step, then "Preview and
 * submit" (always `locked`, no href). State (P2): `completed` for a complete step; else
 * `inProgress` for the current step or an `incomplete` step; else `notStarted`. Only a
 * `completed` step that is not current has `href` = sectionHref(view.driveCode, id, lang).
 * A `current` that is not a step makes the first step the current step.
 */
export function stepperStepsOf(view: DraftView, current: string, lang: Lang): StepperStep[];

/** The number of the step (from 1) and the number of steps (sections + 2). */
export function stepPositionOf(view: DraftView, current: string): { step: number; total: number };

export interface StripValues {
  advtNo: string;
  category?: string | undefined;
  /** Rupees: onlinePaise / 100. */
  fee?: number | undefined;
  lastDate: string;
}
/** The category is displayValue of the field PROFILE_FIELDS.category; '' gives no category. */
export function stripOfView(view: DraftView, lang: Lang): StripValues;
/** No category (P4). */
export function stripOfItem(item: DriveListItem): StripValues;

/** information `/help#information`, howToApply PORTAL_ROUTES.how, faq, query, each through languageHref. */
export function helpLinksOf(lang: Lang): HelpLinks;
```

```tsx
// components/apply/ApplyFrame.tsx
/** The breadcrumb and the title line: the only h1 and, with `strip`, the application strip. */
export function ApplyHead(props: { lang: Lang; name: string; strip?: StripValues | undefined }): ReactElement;

export interface ApplyFrameProps {
  lang: Lang;
  view: DraftView;
  current: string;
  /** The rows of the Eligibility check card; [] gives no card. */
  eligibility: readonly EligibilityRow[];
  children?: ReactNode;
}
export function ApplyFrame(props: ApplyFrameProps): ReactElement;
```

Markup of `ApplyFrame` (the order of revamp §6.2):

```html
<nav aria-label="Breadcrumb">
  <ol class="rb-breadcrumb rb-compact">
    <li><a href="/drives">Advertisements</a></li>
    <li aria-current="page">NAME</li>
  </ol>
</nav>
<div class="rb-la-title">
  <h1>NAME</h1>
  <!-- ApplicationStrip: dl.rb-strip.rb-compact -->
</div>
<!-- HorizontalStepper: nav.rb-hstepper.rb-compact -->
<div class="rb-workspace">
  <div class="rb-workspace-main"><!-- children --></div>
  <div class="rb-workspace-side"><!-- SideColumn: EligibilityCard (if rows), HelpCard --></div>
</div>
```

`ApplyScreen`: the open view gives `eligibility={rows}` (the present `rowsOf` + `ruleRowText` code) and no longer renders the panel `#rb-apply-eligibility`. It no longer renders the notice `apply.allSaved`. A view that is not open gives `eligibility={[]}`; its notice, `ReadOnlyAnswers` and `ReadOnlyFiles` stay as they are. `ApplyScreen` gives `step` and `total` of `stepPositionOf` to `SectionForm` and `UploadStep` (the props come in Tasks 4 and 6; add them there).

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/apply-layout.test.ts` (jsdom; the mocks of `next/navigation` and of the 2 API files as `apply-page.test.ts`; views from `draftView` of `apply-fixtures.ts`; render with `createElement`).
    - `it('TC-R1-59-18 mapping of the draft states to the stepper', ...)`. Write the result as `[state, current, href]` for each step. `H(id)` = `/drives/wbp_cons_2024/apply?section=<id>`.
      - (a) sections `complete`, `not_started`, `not_started`; current `service`: `[['completed', false, H('personal')], ['inProgress', true, undefined], ['notStarted', false, undefined], ['notStarted', false, undefined], ['locked', false, undefined]]`.
      - (b) all sections `complete`; current `personal`: step 1 `['completed', true, undefined]`; steps 2 and 3 `completed` with `H('service')`, `H('education')`; step 4 `notStarted`; step 5 `locked`.
      - (c) `service` `incomplete`; current `education`: step 2 `['inProgress', false, undefined]`; step 3 current.
      - (d) all sections `complete`, each file `checked`; current `uploads`: step 4 `['completed', true, undefined]`; step 5 `['locked', false, undefined]`.
      - (e) `files: []`, all sections `complete`; current `education`: step 4 `['completed', false, H('uploads')]`; step 5 `locked`.
      - (f) (a) with `bn`: the names are `['ব্যক্তিগত তথ্য', 'পরিষেবা', 'শিক্ষা', t('bn', 'upload.stepTitle'), t('bn', 'apply.step.preview')]`; each `href` that is defined starts with `/bn/drives/`.
      - In each case exactly 1 step has `current` `true`, and `render(HorizontalStepper)` with the result does not throw and has exactly 1 `[aria-current="step"]`. `stepPositionOf` gives `{ step: 2, total: 5 }` for (a) and `{ step: 4, total: 5 }` for (d).
    - `it('TC-R1-59-12 strip values come from the draft', ...)`: render `ApplyScreen`. (a) `values.category` `G`, `fee` `{ onlinePaise: 17000 }`: the `dt` and `.rb-strip-value` texts are `['Advt. no.', 'CONLADYCON24']`, `['Category', 'General']`, `['Fee', '₹170']`, `['Last date', '5 April 2024, 11:59 pm']`; only the last `div` has `rb-strip-warning`. (b) `category` `C`, `onlinePaise` `2000`: `SC`, `₹20`. (c) `fee` `null`: the `dt` texts are `['Advt. no.', 'Category', 'Last date']`. (d) `bn`: `সাধারণ` for `G`, `তফসিলি জাতি` for `C`; the fee is `₹১৭০` and the date has no `[0-9]`; the `.rb-id` text is `CONLADYCON24`.
    - `it('TC-R1-59-43 window not open yet: read-only view', ...)`: `window` `upcoming`. (a) `en`: the text `This drive is not open for applications.`; (b) `bn`: `t('bn', 'apply.notOpen')`. In both: 1 `h1`; 1 `dl.rb-strip`; no `form`, no `input`, no button `Save and continue`; exactly 1 `[aria-current="step"]`; the 5th `li` of the stepper has `data-state="locked"`.
    - `it('TC-R1-59-29 (unit) a view with 0 rules has no Eligibility check card and keeps the Help card', ...)`: `eligibility.rules` `[]`: no `h2` `Eligibility check`, no `table`; the `h2` `Help` with 4 links. With the 2 rules of the fixture: the row texts are `rowsOf` + `ruleRowText` of the view (`Age on 1 January 2024: 18 to 30 years` and the `apply.rule.min_service` text with `3`); `#rb-apply-eligibility` is `null`.
  - `apply-page.test.ts` and `upload-step.test.ts`: make the changes U1 to U4 and U8, U9 of the table of Task 9.
  - `layout-frame.spec.ts` (`beforeEach`: clock `T1`; viewport `V1280` if the test gives no width):
    - `test('TC-R1-59-11 order of the page on step 2 at 1280 px', ...)`: `draftD1`; open `W`. In `main`, in DOM order (`compareDocumentPosition`) and from top to bottom: `nav` named `Breadcrumb` (its `ol` has the computed `font-size` `12px`); `.rb-la-title` with 1 `h1` `NAME` and the strip (strip `top` < `h1` `bottom`, strip `left` > `h1` `right`); `nav` named `Application steps`; `.rb-workspace` with `.rb-workspace-main` before `.rb-workspace-side`. The side column is 300 px wide, its `left` > the main `right`, and the 2 `top` values are equal (1 px). The strip pairs are the 4 pairs of `STRIP`. Count 0: `.rb-vsteps`, `getByRole('complementary', { name: 'Your application' })`, `main progress`, `.rb-aside`.
    - `test('TC-R1-59-15 stepper states on step 2', ...)`: `draftD1`; open `W`. The `ol` has 5 `li` with the `.rb-hstep-name` texts `Personal details`, `Service`, `Education`, `Photo, signature and documents`, `Preview and submit`. Step 1: `a[href="/drives/wbp_cons_2024/apply?section=personal"]`, `Completed`, `svg[aria-hidden="true"]`. Step 2: no `a`, `aria-current="step"`, `In progress`, `background-color` = the computed `--primary-soft`, `border-bottom-width` `3px`, `border-bottom-style` `solid`, `border-bottom-color` = the computed `--primary`. Steps 3 and 4: no `a`, `Not started`. Step 5: no `a`, `Locked`, `svg[aria-hidden="true"]`. Exactly 1 `[aria-current]` in the `nav`. Click the link `Personal details`: `toHaveURL(`${ORIGIN}${W}?section=personal`)`; the `h2` is `Personal details`.
    - `test('TC-R1-59-16 W5: a completed current step shows the tick', ...)`: `draftD2`. `${W}?section=personal`: step 1 has `aria-current="step"`, `data-state="completed"`, `Completed`, the tick `svg`, no `a`, and its text has no `In progress`; step 2 is a link with `Completed`; step 3 has no `aria-current`, `Not started`, no `a`. `${W}?section=service`: step 2 is current, `Completed`, tick, no `a`; step 1 is a link.
    - `test('TC-R1-59-19 stepper on a phone', ...)`: `draftD1`; `V390`. (a) `en`: the text `Step 2 of 5: Service` is visible; the `ol` is hidden; `stepper(page).getByRole('listitem')` has count 0; `All steps` has `aria-expanded="false"` and a box ≥ 44 x 44 px. Click it: `aria-expanded="true"`; 5 `li` are visible, each with its state text. Click the link `Personal details`: the URL is `W?section=personal`. (b) `/bn${W}`: the line is `t('bn', 'frame.progress', { n: '২', total: '৫', step: 'পরিষেবা' })` and has no `[0-9]`.
    - `test('TC-R1-59-29 Eligibility check in the side column', ...)`: `draftD1`; open `W`. `.rb-workspace-side` has the `h2` `Eligibility check` and 1 `table` with the column heads `Rule`, `Result`. Read the rules with `page.request.get('/candidate/v1/drives/wbp_cons_2024/application')`: 1 `tbody tr` for each rule, in the same order; each row has 1 badge whose text is `Meets the rule`, `Does not meet the rule` or `Checked in the application form`, with 1 `svg[aria-hidden="true"]`. For each row: badge `top` ≥ the `bottom` of the rule text (the first text node box of the `th`; use a `Range`); the `th` is wider than 120 px; the `th` is not cut. `#rb-apply-eligibility` has count 0.
    - `test('TC-R1-59-30 Help card', ...)`: `draftD1`. (a) `en`, `V1280`: the `h2` `Help`; 4 links in the order `Information to applicants` (`/help#information`), `How to apply` (`/help#how`), `FAQ` (`/help#faq`), `Raise a query` (`/help#query`); each box ≥ 24 x 24 px. (b) `bn`, `V390`: the texts are the `bn` values of `side.information`, `nav.how`, `side.faq`, `footer.linkQuery`; each `href` starts with `/bn/help`; each box ≥ 44 x 44 px. The Help card is after `.rb-workspace-main` in the DOM.
    - `test('TC-R1-59-42 window closed: the read-only view still works', ...)`: `draftD2`; clock `AFTER_CLOSE`; `world.logIn(page, input)`; open `W`. The `h1` `NAME`; the strip pair `Last date` `5 April 2024, 11:59 pm`; `visibleCount(page, 'Applications for this drive closed on 5 April 2024, 11:59 pm.')` is 1; `main` contains `15 June 1995`, `Male`, `General`, `West Bengal`, `Home Guard` and the row `Service: years` with `3`; count 0: `main form`, `main input`, the buttons `Save and continue` and `Save draft`; `axeViolations(page)` is `[]`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/apply-layout.test.ts test/apply-page.test.ts test/upload-step.test.ts`
      Expected: FAIL. The module `../components/apply/steps.js` is not found; the page has no `dl.rb-strip`; the nav name is `Steps of the application`.
      Run (after a build): `... playwright test --project=profile e2e/profile/drives/layout-frame.spec.ts`
      Expected: FAIL. No `.rb-la-title`; no `nav` named `Application steps`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-11, -12, -15, -16, -18, -19, -29, -30, -42, -43"`
- [ ] **Step 4: Write the code.** `steps.ts`; the new `ApplyFrame.tsx` (remove `STATE_KEYS`, `stepsOf`, the vertical steps, the phone progress line and the summary `aside`; export `currentSectionOf` and `stateOf` again from `./steps`); `ApplyScreen.tsx`. `PROFILE_FIELDS` is a constant of `@prb/eligibility`: a field ID of a drive is not written in the portal source.
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS. Build; `layout-frame.spec.ts` and `layout-guard.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): layout-A frame of the application steps (strip, stepper, side column)"`

---

### Task 4: Step card, groups, read-only profile fields and the field grid

**Files:**

- Create: `apps/portal/components/apply/span.ts`
- Modify: `apps/portal/components/apply/SectionForm.tsx`, `apps/portal/components/apply/ProfileValue.tsx`, `apps/portal/components/apply/FieldControl.tsx`, `apps/portal/components/apply/ApplyScreen.tsx`
- Test: `apps/portal/test/apply-form-layout.test.ts` (new), `apps/portal/test/apply-static.test.ts` (new), `apps/portal/test/apply-page.test.ts`, `apps/portal/e2e/profile/drives/layout-step.spec.ts` (new)

**Interfaces:**

```ts
// components/apply/span.ts
/** A list of this many options or fewer shows as radios; a longer list is a select. (Moved from FieldControl.tsx.) */
export const MAX_RADIOS = 6;
/** The options of a pick_list that the view permits (`view.allowedOptions`), in the order of the configuration. */
export function shownOptions(field: FieldConfig, view: DraftView): readonly { code: string }[];
/** 'radios' for a pick_list with MAX_RADIOS shown options or fewer; else 'select'. */
export function controlOf(field: FieldConfig, view: DraftView): 'radios' | 'select';
/**
 * fieldSpan of @prb/ui with the type, the maxLength of a text, the shown options and the control.
 * A field of `view.fromProfile` has the control 'select' (it shows as 1 line of text).
 * A `span` key of the field is not read.
 */
export function spanOf(field: FieldConfig, view: DraftView): FieldSpan;
```

`FieldControl` uses `shownOptions` and `controlOf`; its markup does not change. `SectionForm` gets the props `step: number` and `total: number` from `ApplyScreen`.

`ProfileValue` renders:

```tsx
<div id={field.id} tabIndex={-1}>
  <ReadOnlyField lang={lang} label={field.label[lang]} value={displayValue(field, view.values[field.id], lang)} />
</div>
```

Markup of `SectionFields`:

```tsx
<form id="rb-apply-form" tabIndex={-1} method="post" noValidate onChange={onChange} onSubmit={onSubmit} aria-busy={save.busy ? 'true' : undefined}>
  <StepCard lang={lang} id="rb-apply-section" title={title} step={step} total={total}
            draftSavedAt={view.savedAt ?? undefined} busy={save.busy}>
    {/* the notice of the save and the ProfileIncompleteNotice (moved here from SectionForm) */}
    <ErrorSummary lang={lang} errors={...} />
    {/* only when the step has a visible profile field */}
    <GroupHeading lang={lang} title={t(lang, 'apply.group.profile')} editHref={languageHref(PORTAL_ROUTES.profile, lang)} />
    <FieldGrid>{profileFields.map((field) => (
      <FieldGridItem key={field.id} span={spanOf(field, view)}><ProfileValue .../></FieldGridItem>))}</FieldGrid>
    {/* only when the step has a visible answer field */}
    <GroupHeading lang={lang} title={t(lang, 'apply.group.advertisement')} />
    <FieldGrid>{answers.map((field) => (
      <FieldGridItem key={field.id} span={spanOf(field, view)}><FieldControl .../></FieldGridItem>))}</FieldGrid>
  </StepCard>
</form>
```

The heading of the card has the id `rb-apply-section-title` (`SECTION_HEADING_ID`), so the focus code of `ApplyLive` does not change. No `onSaveDraft`: R1-14 has no save without the check. The old `Edit profile` button under the fields and the `FormSection` are removed from `SectionForm`. The state of the notices stays in `useDraftSave` (in `SectionForm`), so a "changed" notice stays when `SectionFields` mounts again.

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/apply-form-layout.test.ts` (jsdom; `saveDraftSection` and `next/navigation` are mocks; render `ApplyLive` with `SectionForm`). Helper `spans(container)`: for each `.rb-fieldgrid > *`, the pair `[field ID, class]`, where the field ID is the `id` of the wrapper of a profile value, or the `name` or the `id` of the first `input` or `select` without a `-day` end.
    - `it('TC-R1-59-23 grouping in the composition', ...)`: a test view (not a drive file) with the sections `s1`, `s2` and the fields `a` (`text`, `maxLength` 30, from the profile), `b` (`yes_no`), `c` (`date`, from the profile), `d` (`text`, `showIf` false: not in `visibleFields`), `e` (section `s2`); `sectionId` `s1`. The `h3` texts are `['From your profile', 'For this advertisement']`. The first grid holds `a` then `c` (2 `.rb-rofield`); the second holds `b`. No element for `d` and `e`. The wrappers of `a` and `c` hold no element with a `name` attribute. `input[name="b"]` has length 2 (radios). `.rb-stepcard-body` has no `.rb-errsum` before a submit; after `fireEvent.submit` with `b` empty, `.rb-errsum` comes before the first `.rb-grouphead` (`compareDocumentPosition`).
    - `it('TC-R1-59-24 span of each v1 field from its type', ...)`: view of `wbp_cons_2024`. (a) section `service` with `visibleFields` of `HG8` (all 8 fields): `service_group` `rb-span-2`; the 3 number fields, `nco`, `msp`, `msp_from`, `msp_to` `rb-span-1`. (b) section `personal` with `fromProfile: []`, `values.gender` `T` and all 6 fields visible: `birth_date` 1, `gender` 1, `tg_declaration` 1, `category` 2, `domicile_state` 1, `ews` 1. (c) (a) with `span: 3` added to the field `service_years` and `span: 1` added to `service_group` in `view.form.fields`: the same classes as (a). In each case each wrapper has exactly 1 class and it matches `/^rb-span-[123]$/`; `container.querySelector('[style]')` is `null`. With the normal view of `P1` (5 profile values), the wrapper of `category` is `rb-span-1`. (The field IDs of this test are in a test file; the static rule of TC-R1-59-25 reads only the source files.)
    - `it('TC-R1-59-25 new field types of v2 render with no new layout code', ...)`: a test view with the section `other` and the fields `gov_employed` `yes_no`; `gov_org` `text` 200; `nco_reg` `text` 30; `t60` `text` 60; `t61` `text` 61; `msp_area` `pick_list` with 12 options; `p4`, `p6`, `p7` `pick_list` with 4, 6, 7 options. Spans: 1, 2, 1, 1, 2, 1, 1, 2, 1. `msp_area` and `p7` are `select`; `p4` and `p6` are radios. Each text input has `maxlength` `200`, `30`, `60`, `61` and its label.
    - `it('TC-R1-59-50 (render) no candidate value in a log', ...)`: spies on `console.log`, `info`, `warn`, `error`, `debug`. Render `ApplyScreen` (view of `P1`), `StartPanel` (`driveItem()`) and the form; submit with errors; submit with no error (`saveDraftSection` resolves `{ status: 'saved', view }`). Each spy has 0 calls.
  - `apps/portal/test/apply-static.test.ts` (node; reads `components/apply/**/*.{ts,tsx}`):
    - `it('TC-R1-59-25 (static) the layout has no code for a field ID of a drive', ...)`: no file matches `/\b(service_group|msp|nco|class_x_year|hs_passed|birth_date)\b/`.
    - `it('TC-R1-59-50 (static) no source file of the application page has a console call', ...)`: no file matches `/\bconsole\./`.
  - `apply-page.test.ts`: change U5 of the table of Task 9.
  - `layout-step.spec.ts`:
    - `test('TC-R1-59-13 step card head and foot; no "Save draft"', ...)`: (a) `started`, open `W`: `stepCard` is a `section` whose `aria-labelledby` is the id of its `h2`; `h2` `Personal details`; `.rb-stepcard-step` `Step 1 of 5`; `.rb-stepcard-saved` has the text `''`. (b) `draftD1`: `Service`, `Step 2 of 5`, `SAVED`; the saved text `right` is within 20 px of the head `right`. (c) `draftD2`: `Education`, `Step 3 of 5`, `SAVED`. In each: exactly 1 `button.rb-btn-primary` in `.rb-stepcard-foot`, with the text `Save and continue`, `type="submit"`, inside `form#rb-apply-form`; the text `Fields marked * are required.` is in the foot and its `right` is within 20 px of the foot `right`; the button `Save draft` has count 0.
    - `test('TC-R1-59-14 title line and main grid on a phone', ...)`: `draftD1`, `V390`. Strip `top` ≥ `h1` `bottom`. Side `top` ≥ card `bottom`; the 2 widths are equal (1 px). `Save and continue` is as wide as the content box of `.rb-stepcard-foot` (1 px) and ≥ 44 px high. `Step 2 of 5: Service` is visible in the stepper; `.rb-stepcard-saved` shows `SAVED`; `.rb-stepcard-step` is hidden; `cutTexts(page, '.rb-stepcard-head *')` is `[]`. `scrollWidth` is `390`.
    - `test('TC-R1-59-20 step 1: the group "From your profile"', ...)`: `started` (`P1`), open `W`. In `.rb-stepcard-body`: `h3` `From your profile`; in the same `.rb-grouphead`, the link `Edit profile` with `href="/profile"`. 5 `.rb-rofield` in the order `Date of birth` `15 June 1995`, `Gender` `Male`, `Category` `General`, `State of domicile` `West Bengal`, `Economically weaker section` `No`; each `.rb-rofield-value` has `border-top-style` `dashed` and `border-top-width` `1px`. `stepCard.locator('input[name], select[name], textarea[name]')` has count 0. `main` does not contain `From your profile.` (with the full stop). `main.getByRole('link', { name: 'Edit profile' })` has count 1. `h3` `For this advertisement` has count 0. Click `Save and continue` with `page.waitForRequest`: the `PUT` body is `{ version: 1, values: {} }`.
    - `test('TC-R1-59-21 step 1 with both groups', ...)`: `started` with `P6`. The `h3` texts are `['From your profile', 'For this advertisement']`. The second grid holds the group `Transgender declaration` with the radios `Yes`, `No`, none checked. `Edit profile` is only in the first `.rb-grouphead`. `main` has 1 `h1`; the first `h2` is `Personal details`; no `h4` to `h6`. Each `h3` has `text-transform` `uppercase` or `font-variant-caps` `small-caps`.
    - `test('TC-R1-59-22 steps 2 and 3 have only "For this advertisement"', ...)`: `draftD1` then (new account) `draftD2`. On each step: 1 `h3` `For this advertisement`; 0 `h3` `From your profile`; 0 links `Edit profile` in the step card. The names of the controls in DOM order: step 2 `service_group`, `nco`, `msp`; step 3 starts with `class_x_year`, `hs_passed`.
    - `test('TC-R1-59-26 grid columns and side column at each width', ...)`: `draftD1`; for each of `V1280`, `V1200`, `V1199`, `V1024`, `V768`, `V767`, `V390`: load `W`, `fillHG8`. The number of tracks of the computed `grid-template-columns` of the `.rb-fieldgrid`: 3, 3, 2, 2, 2, 1, 1. At 3 columns the first item is 2 column widths + the column gap wide (1 px); at 2 and 1 it is the grid width. The items sorted by (`top`, `left`) are in DOM order. At `V1280` and `V1200` the side is right of the card and 300 px wide; at the others it is under the card with the card width. `scrollWidth` = `clientWidth` at each width.
    - `test('TC-R1-59-27 a step of 6 to 8 fields fits on 1 screen at 1280 px', ...)`: `V1280`. (a) `draftD1`, `fillHG8`, then `window.scrollTo(0, 0)`; (b) `started` with `P6`. In both: the `bottom` of `Save and continue` ≤ 800; `top` ≥ 0 and `bottom` ≤ 800 for the `banner`, the breadcrumb, the `h1`, the strip, the stepper and each item of each `.rb-fieldgrid`.
    - `test('TC-R1-59-28 with A+ the grid has fewer columns; no label is cut', ...)`: `draftD1`; `setDisplayCookies(context, { size: '120' }, ORIGIN)`; `W` and `/bn${W}` at `V1280` and `V1200`, with `fillHG8` (in `bn` check the radios by their `value`: `input[name][value]` of the same positions; do not write a field ID in a source file, a spec file is permitted). 2 tracks in each case. `cutTexts(page, '.rb-label, .rb-legend, .rb-choice span, .rb-hstep-name')` is `[]`. No label box overlaps the box of a grid item of another column (the check of TC-R1-58-34). `findReflowProblems(width)` is `[]`.
    - `test('TC-R1-59-44 the form screens use the compact sizes', ...)`: `draftD1`, step 2 with `Home Guard`. Each of `.rb-stepcard`, `.rb-fieldgrid`, `.rb-hstepper`, `.rb-strip`, `.rb-sidecol` matches `.rb-portal .rb-compact, .rb-portal .rb-compact *`. `en` `V1280`: the input `Service: years` is 32 px high; its label has `font-size` `12.5px`, `font-weight` `600`; `.rb-stepcard` has `font-size` `14px`. `en` `V390`: 44 px, `14px`, `16px`. `bn` `V1280`: label `13.5px`, body `15px`. `bn` `V390`: `15px`, `17px`. Each `.rb-choice` of `Service group` is ≥ 24 x 24 px at `V1280` and ≥ 44 x 44 px at `V390`. (The start card part of this test case is in Task 7.)
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (`span.ts` is not found; no `.rb-stepcard`; `input#gender` exists; no `h3`). e2e (after a build): FAIL (no `.rb-stepcard`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-13, -14, -20 to -28, -44, -50"`
- [ ] **Step 4: Write the code** (`span.ts`, `FieldControl.tsx`, `ProfileValue.tsx`, `SectionForm.tsx`, the 2 props from `ApplyScreen.tsx`).
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS. Build; `layout-step.spec.ts`, `layout-frame.spec.ts` — PASS. If TC-R1-59-27 fails, do not change a density token and do not hide content: report the measured heights to the lead agent.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): steps 1 to 3 in the step card with groups and the field grid"`

---

### Task 5: Save, saved text and notices (W4); errors of the steps (W6)

**Files:**

- Modify: `apps/portal/components/apply/ApplyLive.tsx`, `apps/portal/components/apply/useDraftSave.ts`, `apps/portal/components/apply/SectionForm.tsx`
- Test: `apps/portal/test/apply-form-layout.test.ts`, `apps/portal/e2e/profile/drives/layout-save.spec.ts` (new)

**Interfaces:**

```ts
// ApplyLive.tsx
/** `saved` true: a save asks; the next step card shows its saved text after the mount (P6). */
export function requestSettle(message?: string, saved?: boolean): void;
/** true when a save asked for a settle that no form took yet. A read: it changes nothing. */
export function savedSettlePending(): boolean;

// useDraftSave.ts
/** The errors that show: 1 for each field ID that is not '' (the first issue of the field); each issue with the field ID ''. */
export function shownErrorsOf(lang: Lang, form: FormModel, issues: readonly FieldIssue[]): ShownError[];
```

- `useDraftSave`: `show(issues)` is `setErrors(shownErrorsOf(lang, view.form, issues))`. A `useRef(false)` named `running` is `true` from the start of `run` to its end; `submit` returns when it is `true` (the state `busy` stays for the button). On `saved`: `const next = nextSection()`; when `next` is `UPLOADS_STEP`, `requestSettle(savedMessage, false)` (the live region of the page reads `Draft saved at <time>`); else `requestSettle(undefined, true)`. The text `apply.allSaved` is no longer used.
- `SectionFields`: `const [savedShown, setSavedShown] = useState(() => (savedSettlePending() ? undefined : (view.savedAt ?? undefined)))`. An effect of the mount sets `savedShown` to `view.savedAt` after 100 ms when it is `undefined` and `view.savedAt` is not `null` (clear the timer at the unmount). `StepCard` gets `draftSavedAt={savedShown}`. The server render and the first client render are equal, because no settle is pending then.

- [ ] **Step 1: Write the failing tests.**
  - `apply-form-layout.test.ts`:
    - `it('TC-R1-59-39 W6 in the error list of the save hook', ...)`: view of `wbp_cons_2024`, section `service`. (a) `shownErrorsOf('en', form, [{ path, fieldId: 'service_years', code: 'above_max', params: {} }])` has 1 item with the message `Enter a number from 0 to 40 for "Service: years".`; with the code `required` it has 1 item with `Enter "Service: years".` Then with the rendered form: `saveDraftSection` resolves `{ status: 'invalid', fields: [<above_max>] }` for the first submit and `{ status: 'invalid', fields: [<required>] }` for the second (fill the form so that the check of the browser passes): after the second, `.rb-errsum a` has length 1 with `Enter "Service: years".`, the element `#service_years-error` has the same text, and the container does not contain `from 0 to 40`. (b) 2 issues of 1 field in 1 list (`required`, then a `cross_field` issue with the `ruleId` of the first item of `form.crossFieldRules` and the same field ID): 1 item, with the text of the first issue; `errorOf` of the rendered field gives the same text as the summary link. 2 issues with the field ID `''` give 2 items.
  - `layout-save.spec.ts` (`V1280`, clock `T1`; helper `puts(page)` as `apply-form.spec.ts`):
    - `test('TC-R1-59-31 W4: the saved text shows 1 time', ...)`: `draftD1`; open `W`; `fillService`; count the `application.draft_saved` rows; click `Save and continue`. `toHaveURL(`${ORIGIN}${W}?section=education`)`; the `h2` `Education` is focused. `await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED)`. `visibleCount(page, SAVED)` is 1. `page.locator('[role="status"], [aria-live]').filter({ hasText: SAVED })` has count 1. `page.locator('.rb-notice').filter({ hasText: SAVED })` has count 0. The draft row has version 3 and `service_group` `H`. Exactly 1 new `application.draft_saved` row.
    - `test('TC-R1-59-32 the green notice "You saved each step" is removed', ...)`: `draftD2`; open `W`; fill step 3 as `EDUCATION`; click `Save and continue`. The `h2` `Photo, signature and documents` is focused. Then on this page and on `${W}?section=personal`, `?section=service`, `?section=education`: `(await page.content())` does not contain `You saved each step`; `main .rb-notice-success` has count 0 (use the class that `Notice` gives for `tone="success"`). On the 3 steps `.rb-stepcard-saved` has `SAVED`.
    - `test('TC-R1-59-33 double press of "Save and continue"', ...)`: `draftD1`; `fillService`; `const sent = puts(page)`; `dblclick({ delay: 25 })` on the button. `Education` shows; `sent` has length 1; the row has version 3; exactly 1 new `application.draft_saved` row; the text `Your application changed in another window.` has count 0.
    - `test('TC-R1-59-34 2 tabs save the same step', ...)`: as TC-R1-14-65 (tab A saves `Home Guard`, 3, 0, 0, `No`, `No`; tab B then saves `None`, `nco` `Yes`, `msp` `No`). Tab A shows `Education`. Tab B: `visibleCount(tabB, CHANGED)` is 1; `[role="status"], [aria-live], [role="alert"]` with the text `CHANGED` has count 1; the `h2` `Service` is focused; `Home Guard` is checked; years is `3`. The row has version 3 with `service_group` `H`. Exactly 1 new `application.draft_saved` row.
    - `test('TC-R1-59-35 a failed save in the step card', ...)`: `draftD1`; `fillService`. For each of (a) `page.route` of the `PUT` with `503` and the body `{ "error": "drive_unavailable" }` (the key that `isDriveUnavailable` of `candidate-api.client.ts` reads), (b) `500`, (c) `422` with `{ "error": "draft_too_large" }` and also `413`: click `Save and continue`. The texts: (a) `The applications of this drive are not available just now. Try again in a few minutes.`; (b) `We could not save this step. Try again.`; (c) `422`: `Your answers are too long to save. Make some answers shorter and try again.` The notice has `visibleCount` 1, `role="alert"`, is inside `.rb-stepcard-body` and before the first `.rb-grouphead`. The URL stays `W` (or `W?section=service`); `Home Guard` stays checked; `.rb-stepcard-saved` keeps `SAVED`; `main` has no `503`, `500`, `413`, `422`, `drive_unavailable`, `draft_too_large` or `stack`. The row keeps version 2; 0 new `application.draft_saved` rows. For the status `413` on `main` the client gives the text of (b); see "Design conflicts", point 4: the test asserts the text that the client gives and the PR names it.
    - `test('TC-R1-59-37 errors of the check in the step card; focus on the summary', ...)`: `draftD1`; `Home Guard`, years `41`; `const sent = puts(page)`; click `Save and continue`. `.rb-errsum` is inside `.rb-stepcard-body`, before the first `.rb-grouphead`, and is focused. Its heading is `There are 5 problems`. The links and `href` values are the 5 of TC-R1-14-57. Each control has `aria-invalid="true"` and `#<id>-error` has the link text. `toHaveTitle(/^Error: /)`. `sent` is `[]`. Click the link `Enter "Service: months".`: `#service_months` is focused.
    - `test('TC-R1-59-38 W6 on a step: a new error on the same field replaces the old', ...)`: after the first click of TC-R1-59-37: clear years; months `0`, days `0`; `nco` `No`, `msp` `No`; click `Save and continue`. The summary is focused and has exactly 1 link `Enter "Service: years".`; its heading is `There is a problem`; `main` does not contain `Enter a number from 0 to 40`; `#service_years-error` is `Enter "Service: years".`; the 4 other controls have no `aria-invalid="true"`; 0 `PUT`.
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (`shownErrorsOf` is not exported; 2 items for 1 field). e2e (after a build): TC-R1-59-31 FAIL (2 elements with `role="status"` hold `SAVED`), TC-R1-59-32 FAIL (the live region holds `You saved each step`). TC-R1-59-33, -34, -35, -37 and -38 can pass at once on the code of Task 4: name each one that passes as a guard test in the commit message.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-31, -32, -39; test(guard): the tests of -33 to -38 that pass"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS. Build; `layout-save.spec.ts`, `layout-step.spec.ts`, `layout-guard.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "fix(portal): 1 saved text in the step card head (W4) and 1 error for each field (W6)"`

---

### Task 6: Upload step: the new frame and the error summary (W6)

**Files:**

- Modify: `apps/portal/components/apply/upload/UploadStep.tsx`, `apps/portal/components/apply/upload/UploadField.tsx`, `apps/portal/components/apply/ApplyScreen.tsx`, `apps/portal/e2e/profile/drives/upload-a11y.spec.ts` (1 line)
- Test: `apps/portal/test/upload-summary.test.ts` (new), `apps/portal/test/upload-body.test.ts`, `apps/portal/e2e/profile/drives/layout-upload.spec.ts` (new), all `upload-*.spec.ts`

**Interfaces:**

```ts
// UploadStep.tsx
export function UploadStep(props: {
  lang: Lang;
  view: DraftView;
  /** With both, the head shows "Step n of N" (the `lead` of FormSection). */
  step?: number | undefined;
  total?: number | undefined;
}): ReactElement;

// UploadField.tsx: 1 new optional prop; the markup does not change.
/** Tells the step the error text that the field shows now for an upload or a check; undefined when it shows none. */
onError?: ((slot: string, message: string | undefined) => void) | undefined;
```

- `UploadField`: `const shownError = upload.state === 'error' ? upload.error : undefined;` and an effect `onError?.(file.slot, shownError)` on a change of `shownError`.
- `UploadStep`: each item of `errors` also keeps its `slot`. A state `current` (a `Map<string, string>`: the slot and its error now) changes in a stable `onError` callback (no state change when the value is equal). The summary gets `errors.map((error) => ({ field: error.field, message: current.get(error.slot) ?? error.message }))`. The `missing` prop of `UploadField` keeps the `Add: <title>` text of `errors`. `FormSection` gets `lead={t(lang, 'frame.stepOf', { n: formatNumber(step, lang), total: formatNumber(total, lang) })}` when both props are given. Nothing else changes: the comment about the focus stays true, because the count of the links does not change.
- `upload-a11y.spec.ts`, helper `smallButtons`: add as the first line of the inner loop `if (button.closest('.rb-hstepper') !== null) continue;` with the comment `// A control of the layout-A frame: TC-R1-59-19 checks it (44 x 44 px on a phone).` Change no other line of an `upload-*.spec.ts` file.

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/upload-summary.test.ts` (the harness of `upload-step.test.ts`):
    - `it('TC-R1-59-40 (step) the summary link has the error that the field shows now', ...)`: view `withDocument()`; submit; the links are the 3 `Add: <title>` texts. Focus the chooser of `photo`; choose a file of the type `image/gif` for `photo`; wait for `Choose a JPEG or PNG image.` in the field. The link texts are `['Choose a JPEG or PNG image.', 'Add: Signature', 'Add: Madhyamik admit card']`; the first `href` is `#rb-upload-photo`; the container does not contain `Add: Photograph`; `document.activeElement` is the chooser of `photo` (not `.rb-errsum`); no `dialog`. With `step` 4 and `total` 5 the head of the section contains `Step 4 of 5`; with no `step` it does not contain `Step`.
  - `layout-upload.spec.ts` (import `test` from `./upload-world`; clock `T1`; `V1280`):
    - `test('TC-R1-59-17 upload step is current; "Preview and submit" stays locked', ...)`: `drives.cand(page, P1)`; `upload.fullDraft(page)`; open `W`. The `h2` is `Photo, signature and documents`. Steps 1 to 3 are links with `Completed` and a tick `svg`. Step 4 has `aria-current="step"` and `In progress`. Step 5 `Preview and submit` is `Locked` with no `a`. The head of `#rb-apply-section` contains `Step 4 of 5`. The page has the strip and the `h2` `Help`.
    - `test('TC-R1-59-40 W6 on the upload step: the summary follows the field', ...)`: the same draft; `upload.uploadStep(page)`; click `Save and continue`; the summary links are `Add: Photograph`, `Add: Signature`. Focus the chooser of `Photograph`; `setInputFiles({ name: 'photo.gif', mimeType: 'image/gif', buffer: Buffer.from(GIF(138, 177, 20480)) })`. The field shows `Choose a JPEG or PNG image.`; the links are `['Choose a JPEG or PNG image.', 'Add: Signature']`; click nothing; `main` has 0 times the text `Add: Photograph`; the chooser of `Photograph` is focused; `page.getByRole('dialog')` has count 0. Then click the first link: the chooser of `Photograph` is focused.
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (the first link stays `Add: Photograph`; no `Step 4 of 5`). e2e (after a build): TC-R1-59-17 FAIL (no `Step 4 of 5`); TC-R1-59-40 FAIL (the link stays `Add: Photograph`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-17, TC-R1-59-40"`
- [ ] **Step 4: Write the code** and the 1 line of `upload-a11y.spec.ts`.
- [ ] **Step 5: Run (TC-R1-59-41).** `pnpm --filter portal test` — PASS; `upload-body.test.ts` (the baseline of Task 1) and `upload-step.test.ts` pass with only the changes U8 and U9. Build; run `e2e/profile/drives/upload-a11y.spec.ts upload-bengali.spec.ts upload-crop.spec.ts upload-errors.spec.ts upload-flow.spec.ts layout-upload.spec.ts` — PASS. `git diff main -- 'apps/portal/e2e/profile/drives/upload-*.spec.ts'` shows only the 2 added lines of `smallButtons`. If another line of an upload spec must change, stop and report it to the lead agent before the change.
- [ ] **Step 6: Commit.** `git commit -m "fix(portal): the upload error summary shows the current error of each field (W6); upload step in the layout-A frame"`

---

### Task 7: Start page in layout A and the move to step 1 (W3)

**Files:**

- Modify: `apps/portal/lib/candidate-api.client.ts`, `apps/portal/components/apply/StartPanel.tsx`, `apps/portal/components/apply/StartButton.tsx`
- Test: `apps/portal/test/apply-api.test.ts`, `apps/portal/test/apply-layout.test.ts`, `apps/portal/test/apply-page.test.ts`, `apps/portal/e2e/profile/drives/layout-start.spec.ts` (new)

**Interfaces:**

```ts
// candidate-api.client.ts
export type DraftStartResult =
  /** firstSection: the ID of the first section of the view of the answer; null when parseDraftView refuses the body. */
  | { status: 'started'; firstSection: string | null }
  | { status: 'refused'; code: 'drive_not_open' | 'profile_incomplete' | 'not_eligible' }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'failed' };
```

`startDraft`: for `200` and `201`, `parseDraftView(await errorOf(res))?.form.sections[0]?.id ?? null`.

`StartButton`, case `started`: `requestSettle();` then, with a first section, `router.push(sectionHref(driveCode, firstSection, lang));` then `router.refresh();`. With `null`: only `router.refresh()` (the behaviour of `main`). The other cases do not change.

`StartPanel` for an open drive:

```tsx
<>
  <DocumentTitle parts={[startTitle, name]} />
  <ApplyHead lang={lang} name={name} strip={stripOfItem(item)} />
  <section className="rb-la-card rb-compact rb-stack" aria-labelledby="rb-apply-start">
    <h2 id="rb-apply-start">{startTitle}</h2>
    <p>{t(lang, 'apply.start.lead')}</p>
    {incomplete ? <ProfileIncompleteNotice .../> : <EligibilityTable lang={lang} rows={rowsOf(rules, lang)} />}
    {/* the notice drives.cannotApply with the link "Edit profile", as on main */}
    {item.canStart ? <StartButton lang={lang} driveCode={item.driveCode} /> : null}
  </section>
</>
```

The 3 text lines (advertisement number, last date, fee) of the old panel are removed: the strip has them. `ProfileNeededPanel` uses `ApplyHead` (with `stripOfItem(item)` when it has the item) in place of `PageHeader`. The panel of a drive that is not open and `UnavailablePanel` do not change.

- [ ] **Step 1: Write the failing tests.**
  - `apply-api.test.ts`: change U10 of the table of Task 9, and add `it('TC-R1-59-03 (api) startDraft gives the first section of the view', ...)`: a `201` and a `200` with a view of `draftView()` give `{ status: 'started', firstSection: 'personal' }`; a `201` with the body `{}` gives `{ status: 'started', firstSection: null }`.
  - `apply-layout.test.ts`:
    - `it('TC-R1-59-03 (unit) after the start the page goes to the first step', ...)`: render `StartPanel` with `driveItem()`; `startDraft` resolves `{ status: 'started', firstSection: 'personal' }`; click `Start application`; `router.push` has 1 call with `/drives/wbp_cons_2024/apply?section=personal` (`/bn/...` for `bn`), then `router.refresh` has 1 call. With `firstSection: null`: 0 `push`, 1 `refresh`. With `{ status: 'failed' }`: 0 `push`, 0 `refresh`, the text `We could not start the application. Try again.`
    - `it('TC-R1-59-08 (panel) a draft with a profile that is not complete', ...)`: `ProfileNeededPanel` with `driveItem()` and `missingSections` `['address', 'education']`: 1 `h1` `NAME`; the notice text starts with `Your profile is not complete. Complete these sections to see if you can apply:` and contains `Address` and `Education`; a link with `href="/profile"`; no `form`; no button `Save and continue`.
  - `apply-page.test.ts`: changes U6 and U7 of the table of Task 9.
  - `layout-start.spec.ts` (clock `T1`; `V1280` if not given). `STRIP3` = the pairs `Advt. no.` `CONLADYCON24`, `Fee` `₹170`, `Last date` `5 April 2024, 11:59 pm` (P4).
    - `test('TC-R1-59-01 start page in layout A at 1280 px', ...)`: `drives.cand(page, P1)`; open `W`. In `main` in DOM order: `nav` `Breadcrumb` with the link `Advertisements` (`/drives`) and the item `NAME` with `aria-current="page"`; 1 `h1` `NAME`; the strip with `STRIP3`, only the last pair has `rb-strip-warning`; 1 `section.rb-compact` with the `h2` `Start your application`, the lead text, a `table` with the heads `Rule`, `Result` and 1 row for each rule of the item (read `/candidate/v1/drives`), and the button `Start application`. The strip is on the line of the `h1`. In each row the badge `left` ≥ the `right` of the rule text (2 columns at 1280 px). The card is inside `.rb-portal` and has the class `rb-compact` (TC-R1-59-44, start card). Count 0: `main form`, `nav` named `Application steps`, the button `Save and continue`. `apply.draftCounts()` has 0 drafts.
    - `test('TC-R1-59-02 start page on a phone and in Bengali', ...)`: `V390`; `/bn${W}` then `W`. `bn`: `h1` `NAME_BN`; the strip labels are the `bn` values of `frame.advtNo`, `frame.fee`, `strip.lastDate`; the `.rb-id` text is `CONLADYCON24`; the button text is `t('bn', 'apply.start.button')`. Both: strip `top` ≥ `h1` `bottom`; `findReflowProblems(390)` is `[]`; `scrollWidth` is `390`; the button is ≥ 44 x 44 px; `cutTexts(page, '.rb-strip-value')` is `[]`.
    - `test('TC-R1-59-03 W3: after the 201 the page goes to step 1', ...)`: `en` then (new account) `bn`. Count the `application.draft_started` rows. `page.waitForResponse` of the `POST`; click `Start application` 1 time; no reload. The `POST` status is `201`. `toHaveURL(`${ORIGIN}${W}?section=personal`)` (`/bn...` for `bn`). The `h2` `Personal details` (`ব্যক্তিগত তথ্য`) is visible and focused. Step 1 has `aria-current="step"` and `In progress`. The button `Start application` has count 0. 1 draft row; exactly 1 new `application.draft_started` row.
    - `test('TC-R1-59-04 double press of "Start application"', ...)`: collect the `POST` requests of the page; `dblclick({ delay: 25 })`. Exactly 1 `POST`. The URL is `W?section=personal`. 1 draft row; 1 new `application.draft_started` row.
    - `test('TC-R1-59-05 2 starts at the same time in 2 tabs', ...)`: tab A and tab B on `W`. Click in tab B; wait for the `h2` `Personal details` in tab B; click in tab A. Tab A: URL `W?section=personal`, the `h2` `Personal details`, 0 `[role="alert"]` in `main`, 0 buttons `Start application`. 1 draft row and 1 `application.draft_started` row in total.
    - `test('TC-R1-59-06 a failed start: the page stays', ...)`: `page.route` of the `POST` with (a) `503` and `{ "error": "drive_unavailable" }`, (b) `500`. Click. (a) the unavailable text, (b) `We could not start the application. Try again.`, each inside the start card with `role="alert"`. The URL stays `W`; the button is enabled; 0 drafts; `main` has no `503`, `500`, `drive_unavailable`, `Error`.
    - `test('TC-R1-59-07 a candidate who cannot apply', ...)`: `P2`. The row of `State of domicile` has the badge `Does not meet the rule` with `svg[aria-hidden="true"]`. The text `You cannot apply to this advertisement.` and the link `Edit profile` (`/profile`). 0 buttons `Start application`, 0 `form`. `main` has no `domicile_ur`. 0 drafts.
    - `test('TC-R1-59-08 profile not complete', ...)`: `{ ...P1, sections: ['personal'] }`. The `h1` `NAME` and the strip show. The notice starts with `Your profile is not complete. Complete these sections to see if you can apply:`, contains `Address` and `Education`, and has a link with `href="/profile"`. 0 `table` in `main`, 0 buttons `Start application`, 0 `form`. 0 drafts.
    - `test('TC-R1-59-10 another candidate does not see the draft', ...)`: `draftD2` for `P1` in a setup context. In a new context, `drives.cand(page, { ...P1, name: 'RAHUL DAS' })`. Open `W` and `${W}?section=service`: both show the start card (the `h2` `Start your application`, the button). 0 checked radios; `main` has no `Draft saved` and no `ANANYA`; no `input` has the value `3`. The draft row of the first candidate keeps version 3 (find it by its account; the test reads both rows).
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (`firstSection` is not in the result; no `push`; the `h1` is in `.rb-pagehead`, no strip). e2e (after a build): TC-R1-59-01, -02, -03, -08 FAIL (no strip; the URL stays `W`). TC-R1-59-04 to -07 and -10 fail on the new selectors or pass: name each one that passes as a guard test.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-59-01 to TC-R1-59-08, TC-R1-59-10"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS. Build; `layout-start.spec.ts`, `layout-guard.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): start page in layout A; the page goes to step 1 after the start (W3)"`

---

### Task 8: Accessibility, Bengali, keyboard, logs and requests

These tests check the result of Tasks 2 to 7. Write them, run them, and repair each failure with the minimum change (CSS in `portal.css` under the rules of "Global Constraints", or portal markup). A test that passes at once is a guard test.

**Files:**

- Create: `apps/portal/e2e/profile/drives/layout-a11y.spec.ts`
- Modify (only if a test fails): `packages/ui/src/styles/portal.css`, files of `apps/portal/components/apply`

Pages of this task (clock `T1`): `START` (`P1`, no draft, `W`); `S1` (`P6` after `started`, `W`); `S2` (`P1`, `draftD1`, `W`); `S2E` (`S2` with the 5 errors of TC-R1-59-37); `S3` (`draftD2`, `W`).

- [ ] **Step 1: Write the tests.**
  - `test('TC-R1-59-47 axe in Standard, Dark and High contrast', ...)` (timeout 240 s): for each page, each theme of `THEMES` (`setDisplayCookies(context, { theme }, ORIGIN)`), `en` and `bn`, at `V1280` and at `V390` with `All steps` open (not on `START`): `axeViolations(page)` is `[]` (use `expect.soft` with a label). Each page has 1 `h1`, 1 `main#main`, 1 `banner`, 1 `contentinfo`; the heading levels in `main` have no skip. In each theme the `.rb-strip-warning dd` has `contrastRatio` (of `@prb/ui/testing`) ≥ 4.5 between its `color` and `backgroundOf`, and the text `Last date` is visible.
  - `test('TC-R1-59-48 320 px with 120 % text: no content lost, no horizontal scroll', ...)`: size `120`, `V320`, `en` and `bn`, the 5 pages; `S2` with `fillHG8`; open `All steps`. `findReflowProblems(320)` is `[]`; `scrollWidth` is `320`; `cutTexts(page, '.rb-label, .rb-legend, h1, h2, h3, button, .rb-strip dt, .rb-strip-value, .rb-hstep-name, .rb-error-msg, .rb-errsum a, .rb-badge')` is `[]`; each visible `input[type="text"]` of the form is 52.8 px high.
  - `test('TC-R1-59-49 keyboard order and focus', ...)`: `S3`. Focus the skip link (`a.rb-skip`), press `Enter`, then press `Tab` until the focus leaves `main` (at most 40 times); record each focused element of `main`. (a) `V1280`: the link `Advertisements`; the links `Personal details`, `Service`; `#class_x_year`; the first radio of `Higher Secondary passed`; the button `Save and continue`; the links `Information to applicants`, `How to apply`, `FAQ`, `Raise a query`. (b) `V390`: the same, with the button `All steps` in place of the 2 step links. Each focused element has `outline-width` `3px` and `outline-style` `solid`, and a box larger than 0 x 0 inside the document. (The focus after a save and after an error is in TC-R1-59-31 and TC-R1-59-37.)
  - `test('TC-R1-59-51 Bengali: labels whole, Bengali digits, the right texts', ...)`: `draftD1`, `/bn${W}`, `fillHG8` by value; at `V1280` size 100, `V1200` size 120, `V390` size 100. `h1` is `NAME_BN`; the `h3` is `t('bn', 'apply.group.advertisement')`; the labels `পরিষেবা গোষ্ঠী`, `পরিষেবা: বছর`, `নন-কমিশন্ড অফিসার`, `সামরিক পরিষেবা শুরুর তারিখ` are visible. At `V1280` and `V1200`: `.rb-stepcard-step` has `২` and `৫` and no `[0-9]`. At `V390`: the stepper line has `২` and `৫` and no `[0-9]`. `.rb-stepcard-saved` has `১২:০০` and no `[0-9]`. `cutTexts` of the labels, legends, choice texts, step names and badges is `[]`; no 2 label boxes of the grid overlap; `findReflowProblems(width)` is `[]`.
  - `test('TC-R1-59-54 no candidate value in the browser log; no third-party request', ...)`: `page.on('console')`, `page.on('pageerror')` and `page.on('request')` from the start. Run the flows of TC-R1-59-03 (start), TC-R1-59-37 (errors) and TC-R1-59-31 (save) in 1 page. No console text and no page error contains `ANANYA`, `1995-06-15`, `15 June 1995`, the mobile number of the account (`input.mobile`) or `"service_years":3`. The origin of each request URL is `ORIGIN` (the proxy of the e2e world serves the portal and the API); no URL contains `fonts.googleapis.com` or `fonts.gstatic.com`.
- [ ] **Step 2: Run.** Build; `... playwright test --project=profile e2e/profile/drives/layout-a11y.spec.ts`. Write down each failure with its measured value.
- [ ] **Step 3: Commit the tests.** If a test fails: `git commit -m "test(red): TC-R1-59-47, -48, -49, -51, -54"` (name the failing ones). If all pass: `git commit -m "test(guard): TC-R1-59-47, -48, -49, -51, -54"`.
- [ ] **Step 4: Repair each failure** with the minimum change, then run `pnpm --filter portal test`, `pnpm --filter @prb/ui test` and the specs `layout-*.spec.ts`. Do not change a size of the density table. If a repair needs a change of an R1-58 component, add its test in `packages/ui/test` first and add the row to "Changes to R1-58 components".
- [ ] **Step 5: Commit** (if there is a repair). `git commit -m "fix(portal): <the repair> (TC-R1-59-<nn>)"`

---

### Task 9: Update the existing portal tests that layout A changes

The unit rows (U) are changed in the red step of the task in the column "Task", so that the unit tests of the package pass at each code commit. This task changes the e2e rows (E), checks that each U row is done, and runs all tests of the portal. Change only the lines that the rows name. Keep each other assertion.

| No. | Test (file)                                                                                                   | Change                                                                                                                                                                                                                                                                                                                                                 | Why (design)                                              | Task |
| --- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | ---- |
| U1  | `TC-R1-14-55 (page) the drive name is the only h1, the sections in order, the summary panel` (`apply-page.test.ts`) | The nav name is `Application steps`; the names are read from `.rb-hstep-name` and have the 5th name `Preview and submit`; the list of links of the stepper is `[]` (no step is completed); the summary values `CONLADYCON24`, `General`, `₹170`, `5 April 2024, 11:59 pm` are read from `dl.rb-strip`; the post name is the `h1`                          | §6.2 items 2 and 3; lead decision Q1                      | 3    |
| U2  | `TC-R1-14-55 (page) the page opens the first section that is not complete, or the section of the query`      | `.rb-vstep-name` becomes `.rb-hstep-name` (4 places)                                                                                                                                                                                                                                                                                                   | §6.2 item 3                                               | 3    |
| U3  | `TC-R1-14-55 (page) the Bengali page has the Bengali names and the Bengali summary`                           | The nav name is `t('bn', 'frame.stepsLabel')`; `.rb-hstep-name`; the 5th name is `t('bn', 'apply.step.preview')`; `সাধারণ` and `₹১৭০` are read from `dl.rb-strip`                                                                                                                                                                                       | §6.2 items 2 and 3                                        | 3    |
| U4  | `R1-14 review: a drive database that is down ...` and `... draft_too_large ...`                               | No change is expected. If the notice is not found, read it from `.rb-stepcard-body`                                                                                                                                                                                                                                                                    | —                                                         | 3, 4 |
| U5  | `TC-R1-14-64 (page) (gate) a value of the profile is read-only, not required and has no mark`                 | No `input` with the id `gender`; the element with the id `gender` holds `.rb-rofield` with the label `Gender` and the value `Male`; it has no `[name]`, no `.rb-req`, no `.rb-optional`                                                                                                                                                                 | §6.2 item 4 (read-only fields)                            | 4    |
| U6  | `TC-R1-14-63 (page) the page makes no POST: ...`                                                              | `.rb-rule-ok` becomes `.rb-badge-success` (text `Meets the rule`)                                                                                                                                                                                                                                                                                      | §6.5; OQ7 (a)                                             | 7    |
| U7  | `TC-R1-14-62 (page) (a) a candidate who cannot apply: ...`                                                    | The row is the first `tbody tr`: its `th` text starts with `State of domicile: West Bengal`; `.rb-badge-danger` has `Does not meet the rule`                                                                                                                                                                                                           | §6.5; OQ7 (a)                                             | 7    |
| U8  | `TC-R1-15-70 (page) a closed drive shows the checked files with no control` (`upload-step.test.ts`)           | `.rb-vstep-name` becomes `.rb-hstep-name`                                                                                                                                                                                                                                                                                                              | §6.2 item 3                                               | 3    |
| U9  | `TC-R1-15-68 (page) an open drive shows the upload step at ?section=uploads; ...`                             | The state is the 4th `.rb-hstep-state` (not the last: the last is `Locked`). With no checked file the current upload step is `In progress` (was `Not started`)                                                                                                                                                                                          | §6.2 item 3; P2                                           | 3    |
| U10 | `TC-R1-14-61 (api) startDraft sends 1 POST ...` and `... the 5 results of startDraft` (`apply-api.test.ts`)   | The `started` result has `firstSection` (the value that the body of the mock gives; `null` for a body with no view)                                                                                                                                                                                                                                    | §7 W3; P7                                                 | 7    |
| E1  | `TC-R1-14-55 the start from the drive list and the values from the profile` (`apply-start.spec.ts`)           | Each profile value is `main.getByRole('group', { name: label, exact: true })` with the value text (no `textbox`, no hint `From your profile.`); the nav is `Application steps` with 5 `.rb-hstep-name`; the summary values are read from `main .rb-strip`; `NAME` is the `h1`                                                                           | §6.2 items 2 to 4                                         | 9    |
| E2  | `TC-R1-14-62 (a) a candidate who cannot apply sees the rule and no form` (`apply-start.spec.ts`)              | The row is `main tbody tr` with `.rb-badge` `Does not meet the rule`; its `th` contains `State of domicile`                                                                                                                                                                                                                                            | §6.5; OQ7 (a)                                             | 9    |
| E3  | `TC-R1-14-56 2 sections saved with the keyboard only` (`apply-form.spec.ts`)                                  | The helper `steps` uses the name `Application steps`. After the first save the saved text is `main .rb-stepcard-saved` (was the live region). `.rb-saved` becomes `.rb-stepcard-saved`; `.rb-vstep-state` becomes `.rb-hstep-state`                                                                                                                     | §6.2 items 3 to 5; W4                                     | 9    |
| E4  | `TC-R1-14-56 (gate) 1 live region across the sections; ...`                                                   | The element `#rb-apply-live` stays 1 element with its mark. After the first save its text is `''` and `.rb-stepcard-saved` has `SAVED`. After the save of the last section its text is `SAVED` (was `ALL_SAVED`). Remove the constant `ALL_SAVED`. `.rb-vstep-state` becomes `.rb-hstep-state`                                                          | §6.2 item 5; W4; P6                                       | 9    |
| E5  | `TC-R1-14-60 a candidate who comes back opens the first step that is not complete`                            | `.rb-vstep-state` becomes `.rb-hstep-state` (the link `Service` stays: the step is completed)                                                                                                                                                                                                                                                          | §6.2 item 3                                               | 9    |
| E6  | `TC-R1-14-65 2 tabs: the second save shows the change and the latest answers`                                 | `.rb-saved` becomes `.rb-stepcard-saved`                                                                                                                                                                                                                                                                                                               | §6.2 item 4                                               | 9    |
| E7  | `TC-R1-14-66 no answer is selected before the candidate selects it`                                           | `steps(page).getByRole('link', { name: 'Service' }).click()` becomes `page.goto(`${PAGE}?section=service`)`                                                                                                                                                                                                                                            | §6.2 item 3; lead decision Q1                             | 9    |
| E8  | `TC-R1-14-64 axe, the form controls, 320 px and 200 % with A+` (`apply-a11y.spec.ts`)                         | (e) `form .rb-panel-foot` becomes `form .rb-stepcard-foot`. (f) keep the 48 x 48 px assertion; change the number to 44 only if it fails, and then say so in the PR body                                                                                                                                                                                | §6.2 item 4; §6.3                                         | 9    |
| E9  | `TC-R1-14-59 the Bengali page, its error and the language switch` (`apply-bengali.spec.ts`)                   | The nav name is `t('bn', 'frame.stepsLabel')`; `.rb-hstep-name` with the 5th name `t('bn', 'apply.step.preview')` (the link `পরিষেবা` stays: the step is completed)                                                                                                                                                                                     | §6.2 item 3                                               | 9    |
| E10 | `TC-R1-15-67 ...` (`upload-a11y.spec.ts`)                                                                     | The 1 line of `smallButtons` (done in Task 6)                                                                                                                                                                                                                                                                                                          | §6.3 (44 px on a phone); TC-R1-59-41                      | 6    |

- [ ] **Step 1: Change the rows E1 to E9.** Each changed test keeps its name and its test case ID.
- [ ] **Step 2: Run the unit tests.** `pnpm --filter portal test` and `pnpm --filter @prb/ui test` — PASS. Check each U row against the diff: `git diff main -- apps/portal/test/apply-page.test.ts apps/portal/test/upload-step.test.ts apps/portal/test/apply-api.test.ts` shows only the changes of the table.
- [ ] **Step 3: Run all e2e specs of the profile project.** Build; `cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project=profile` — PASS. A test that fails and is not in the table: do not change it; report it to the lead agent with the failure text.
- [ ] **Step 4: Commit.** `git commit -m "test: the R1-14 e2e tests read the layout-A frame (TC-R1-59-53)"`

---

### Task 10: Screenshots for the PR

**Files:**

- Create: `apps/portal/e2e/profile/drives/layout-screens.spec.ts`, `docs/ux/screens/r1-59/README.md`, 26 PNG files in `docs/ux/screens/r1-59/`

The spec is a normal test (no `skip`): it opens each page and checks its `h1`. It writes a PNG only when the environment variable `R1_59_SCREENS` is `1`.

| Files                                                               | Page                                           | Widths            | Themes                        | Language |
| ------------------------------------------------------------------- | ---------------------------------------------- | ----------------- | ----------------------------- | -------- |
| `start-<theme>-<desktop\|phone>.png` (6)                            | Start page (`P1`, no draft)                    | 1280 px, 390 px   | `light`, `dark`, `contrast`   | English  |
| `step1-<theme>-<desktop\|phone>.png` (6)                            | Step 1 (`P6`, both groups)                     | 1280 px, 390 px   | `light`, `dark`, `contrast`   | English  |
| `step2-<theme>-<desktop\|phone>.png` (6)                            | Step 2 (`P1`, `HG8`)                           | 1280 px, 390 px   | `light`, `dark`, `contrast`   | English  |
| `step3-<theme>-<desktop\|phone>.png` (6)                            | Step 3 (`P1`, draft `D2`)                      | 1280 px, 390 px   | `light`, `dark`, `contrast`   | English  |
| `step2-bn-light-desktop.png`                                        | Step 2 (`HG8`)                                 | 1280 px           | `light`                       | Bengali  |
| `step2-errors-light-desktop.png`                                    | Step 2 with the 5 errors of TC-R1-59-37        | 1280 px           | `light`                       | English  |

- [ ] **Step 1: Write the spec.** `test('TC-R1-59-47 (screens) each page of the screenshots opens in each theme', ...)` (timeout 240 s): for each row, set the viewport (1280 x 800 with device scale factor 1; 390 x 844 with device scale factor 2: use `browser.newContext({ viewport, deviceScaleFactor, baseURL: ORIGIN })` and log in with `world.logIn`), set the theme cookie, open the page, `await expect(page.getByRole('heading', { level: 1 })).toBeVisible()`, `await page.evaluate(() => document.fonts.ready.then(() => undefined))`, and with `R1_59_SCREENS=1`: `await page.screenshot({ path: join(repoRoot, 'docs/ux/screens/r1-59', name), fullPage: true })`. The test data is synthetic (the accounts of the e2e world); no real person is in a picture.
- [ ] **Step 2: Run.** Build; `R1_59_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --project=profile e2e/profile/drives/layout-screens.spec.ts` — PASS; 26 files exist. Run it again without the variable — PASS; no file changes.
- [ ] **Step 3: Look at each picture.** Check: no cut text, no overlap, the strip on the title line at 1280 px, the badge under the rule text in the side column. A defect is a finding: write a failing assertion in the spec of its task first, then repair it.
- [ ] **Step 4: Write `docs/ux/screens/r1-59/README.md`** in the form of `docs/ux/screens/r1-58/README.md`: the date, "the live application form on the e2e stack with synthetic accounts", and the table of the 26 files.
- [ ] **Step 5: Commit.** `git commit -m "docs(ux): screenshots of the application form in layout A (R1-59)"`

---

### Task 11: Full run, documents and the roadmap (TC-R1-59-53)

**Files:**

- Modify: `docs/ux/README.md` (§5.2 note), `ROADMAP.md`

- [ ] **Step 1: Documents.** In `docs/ux/README.md` §5.2, in the note "Changed on 2026-12-12 (owner decision D1)", replace the last 2 sentences by: `The application form (start page and steps 1 to 3) uses layout A from R1-59. The text below describes the layout before the revamp. It stays in use for the profile until R1-62 moves it.` Run `pnpm --filter @prb/ui exec vitest run test/docs-r1-58.test.ts`: TC-R1-58-50 must stay green (it reads `Layout A`, `replaces the 3-column` and the link; do not change these words). The item adds no command, no setting and no operation, so the README and the runbook do not change.
- [ ] **Step 2: Static checks.** `pnpm lint && pnpm typecheck && pnpm format:check` — PASS.
- [ ] **Step 3: All unit tests.** `pnpm test` (all packages, with coverage) — PASS. The line coverage of `portal` and of `@prb/ui` is 80 % or more.
- [ ] **Step 4: All e2e tests of the portal.** `pnpm turbo run build --filter=portal`; then in `apps/portal`: `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test` (projects `chromium`, `profile`, `account`) — PASS. Run also the e2e suites of `apps/ui-gallery` and `apps/console` (the CSS of `@prb/ui` changed): TC-R1-58-09, TC-R1-58-10, TC-R1-58-36 and TC-R1-58-37 stay green.
- [ ] **Step 5: Checks of TC-R1-59-53 and TC-R1-59-46.**
  - `git diff main --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file.
  - `git diff main | grep -E '^\+.*\b(test|it|describe)\.(skip|only)\b'` gives no line. `git diff main | grep -E '^\+.*waitForTimeout'` gives no line.
  - `git diff --name-only main -- apps/console .github/workflows/ci.yml packages/db drives 'apps/*api*' packages/ui/src/styles/tokens.css packages/ui/src/styles/recipes.css` gives no line (use the real folder names of the API apps of the repository).
  - `git diff main -- packages/ui/i18n` shows only 1 added line in each file.
  - Each ID is in a test name: `for n in $(seq -w 1 54); do grep -rqE "TC-R1-59-$n\b" apps/portal/test apps/portal/e2e packages/ui/test || echo "missing $n"; done` prints only `missing 53` (TC-R1-59-53 is this step).
- [ ] **Step 6: Roadmap.** Set the row R1-59 of `ROADMAP.md` to `review`; the plan column gets `[item plan](docs/superpowers/plans/items/R1-59-application-form-layout-a.md)`; the PR column gets the PR link when the PR exists. No other row changes. Commit: `git commit -m "docs(roadmap): R1-59 in review"`.
- [ ] **Step 7: PR body.** It has: the table of Task 9 (each changed existing test with its design section); the table "Changes to R1-58 components"; the table "Changes to the test-case file"; "Open questions for the owner" (below), with the words that the lead decisions Q1 to Q3 are not owner approvals; the 4 points of "Design conflicts"; the tests that passed at once (guard tests) with their task; the sentence that the Bengali value of `apply.step.preview` is a draft; the pictures of Task 10.

---

## Coverage table: test case to task

| TC          | Task     | Test file                                                                                   |
| ----------- | -------- | ------------------------------------------------------------------------------------------- |
| TC-R1-59-01 | 7 (2)    | `layout-start.spec.ts`; `packages/ui/test/components/SideColumn.test.tsx`                   |
| TC-R1-59-02 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-03 | 7        | `layout-start.spec.ts`, `apply-layout.test.ts`, `apply-api.test.ts`                         |
| TC-R1-59-04 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-05 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-06 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-07 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-08 | 7        | `layout-start.spec.ts`, `apply-layout.test.ts`                                              |
| TC-R1-59-09 | 1        | `layout-guard.spec.ts`                                                                      |
| TC-R1-59-10 | 7        | `layout-start.spec.ts`                                                                      |
| TC-R1-59-11 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-12 | 3 (2)    | `apply-layout.test.ts`; `packages/ui/test/components/ApplicationStrip.test.tsx` for (c)     |
| TC-R1-59-13 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-14 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-15 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-16 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-17 | 6        | `layout-upload.spec.ts`, `upload-summary.test.ts`                                           |
| TC-R1-59-18 | 3        | `apply-layout.test.ts`                                                                      |
| TC-R1-59-19 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-20 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-21 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-22 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-23 | 4        | `apply-form-layout.test.ts`                                                                 |
| TC-R1-59-24 | 4        | `apply-form-layout.test.ts`                                                                 |
| TC-R1-59-25 | 4        | `apply-form-layout.test.ts`, `apply-static.test.ts`                                         |
| TC-R1-59-26 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-27 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-28 | 4        | `layout-step.spec.ts`                                                                       |
| TC-R1-59-29 | 3        | `layout-frame.spec.ts`, `apply-layout.test.ts`                                              |
| TC-R1-59-30 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-31 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-32 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-33 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-34 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-35 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-36 | 1        | `layout-guard.spec.ts`                                                                      |
| TC-R1-59-37 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-38 | 5        | `layout-save.spec.ts`                                                                       |
| TC-R1-59-39 | 5        | `apply-form-layout.test.ts`                                                                 |
| TC-R1-59-40 | 6        | `layout-upload.spec.ts`, `upload-summary.test.ts`                                           |
| TC-R1-59-41 | 1, 6     | `upload-body.test.ts`; the run of the `upload-*.spec.ts` files in Task 6                    |
| TC-R1-59-42 | 3        | `layout-frame.spec.ts`                                                                      |
| TC-R1-59-43 | 3        | `apply-layout.test.ts`                                                                      |
| TC-R1-59-44 | 4, 7     | `layout-step.spec.ts`; the start card part in `layout-start.spec.ts` (test TC-R1-59-01)     |
| TC-R1-59-45 | 1        | `layout-guard.spec.ts`                                                                      |
| TC-R1-59-46 | 2, 11    | `packages/ui/test/portal-scope.test.ts`; the command of Task 11                             |
| TC-R1-59-47 | 8 (10)   | `layout-a11y.spec.ts`; `layout-screens.spec.ts`                                             |
| TC-R1-59-48 | 8        | `layout-a11y.spec.ts`                                                                       |
| TC-R1-59-49 | 8        | `layout-a11y.spec.ts`                                                                       |
| TC-R1-59-50 | 4        | `apply-form-layout.test.ts`, `apply-static.test.ts`                                         |
| TC-R1-59-51 | 8        | `layout-a11y.spec.ts`                                                                       |
| TC-R1-59-52 | 2        | `packages/ui/test/i18n-r1-59.test.ts`                                                       |
| TC-R1-59-53 | 9, 11    | the full run; no test file                                                                  |
| TC-R1-59-54 | 8        | `layout-a11y.spec.ts`                                                                       |

All 54 test cases have a task. TC-R1-59-53 is a run, not a test with a name. In the test of TC-R1-59-44 for the start card, add the ID to the name of the start test: `TC-R1-59-01, TC-R1-59-44 (start card) ...` is not necessary; the test of TC-R1-59-01 asserts the class.

## Open questions for the owner (the PR body lists them)

| No. | Question                                                                                                                                                                         | Options                                                                                                                                                                                                                              | The plan uses                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| OQ1 | Which steps of the stepper are links? (Q1 of the test-case file)                                                                                                                 | (a) Only a completed step (the design text). (b) Each step that is not current and not locked (the behaviour of R1-14).                                                                                                              | (a), lead decision Q1. It is not an owner approval.              |
| OQ2 | The eligibility result in the 300 px side column. (Q2)                                                                                                                           | (a) The R1-58 card as built: the badge with an icon under the rule text. (b) The badge beside the rule text.                                                                                                                         | (a), lead decision Q2 (owner answer OQ7 (a) of PR #73).          |
| OQ3 | The upload step in R1-59. (Q3)                                                                                                                                                   | (a) New frame, body of R1-15 with its 48 px controls, W6 repaired; R1-60 makes the new body. (b) The old frame until R1-60.                                                                                                          | (a), lead decision Q3 and P9.                                    |
| OQ4 | The strip of the start page has no Category pair (P4).                                                                                                                           | (a) 3 pairs on the start page; the step pages have 4. (b) Show the profile text (`Unreserved (UR)`), which is not the text of the drive (`General`). (c) A later item adds the category text of the drive to the drive list answer. | (a).                                                             |
| OQ5 | After an upload, a summary link of a field that has a file now keeps its `Add: <title>` text until the next `Save and continue` (P10; the behaviour of R1-15).                    | (a) Keep it (the summary does not move the focus while the candidate works in a field). (b) Remove the link at once.                                                                                                                 | (a).                                                             |
| OQ6 | On a phone the head of the step card does not show `Step n of N`; the stepper line above it shows `Step 2 of 5: Service` (R1-58 CSS, review of PR #73).                           | (a) Keep it. (b) Show the text 2 times.                                                                                                                                                                                              | (a).                                                             |

## Design conflicts

The plan changes no decision of the revamp design. These 4 points are places where the plan cannot do what a source text says. The lead agent takes them to the project owner.

1. **Revamp §6.5 and TC-R1-59-01, TC-R1-59-02: "the facts as a strip" with the Category on the start page.**
   - Decision: the start page shows the facts of the drive as a strip; the test cases give 4 pairs with `Category` `General`.
   - Problem: before the draft exists, the portal has only the `DriveListItem` (`driveCode`, `names`, `advertisementNo`, dates, `eligibility`, `fee`, `canStart`). It has no category and no drive form. `General` is the label of the option `G` of the drive file; the mapping from the profile category to the option is in `@prb/eligibility` and needs the rules of the drive, which only the API has. The owner rules of this item permit no API change.
   - Proposal: the start page strip has 3 pairs (P4, owner question OQ4). The step pages have the 4 pairs from the `DraftView`.
2. **Revamp §6.2 item 4 "head (step title, "Step n of N", ...)" and TC-R1-59-14 on a phone.**
   - Problem: the merged R1-58 CSS hides the `Step n of N` text of the step card below 768 px when the stepper is above the card, because the stepper line shows `Step 2 of 5: <name>` (review of PR #73).
   - Proposal: keep the R1-58 behaviour; TC-R1-59-14 and TC-R1-59-51 read the stepper line on a phone (owner question OQ6).
3. **TC-R1-59-41 "If one of these conditions fails, the upload step keeps the old frame" against TC-R1-59-17, TC-R1-59-32 and lead decision Q3.**
   - Problem: in the new frame, the phone button `All steps` of the stepper is 44 px high (revamp §6.3). The R1-15 test TC-R1-15-67 wants each button in `main` to be 48 x 48 px at 320 px. So 1 helper line of `upload-a11y.spec.ts` must change, and this line is not "a selector of the old frame". A `StepCard` around the upload body would also make each upload button 32 px high.
   - Proposal: the upload step gets the frame, keeps its `FormSection` body at its sizes, and the helper leaves out the buttons inside `.rb-hstepper` (P9). This is the "minimum change" of lead decision Q3. If the owner wants no change of an upload spec, the alternative is the old frame on the upload step; then TC-R1-59-17 and the upload part of TC-R1-59-32 cannot pass.
4. **TC-R1-59-35 (c): a `PUT` answer `413` must show the text `Your answers are too long to save. ...`.**
   - Problem: `saveDraftSection` of `main` gives `too_large` only for `422` with `draft_too_large` (the answer of the R1-14 API for a draft that is too large). A `413` gives `failed` and the text `We could not save this step. Try again.` The body limit of the HTTP server answers `413`.
   - Proposal: the test uses `422` `draft_too_large` for the too-long text and asserts for `413` the text that the client gives. Alternative for the lead agent to decide before the build: map `413` to `too_large` in `saveDraftSection` (1 line in the portal client, with a new unit test in `apply-api.test.ts`); it is not an API change.
