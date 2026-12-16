# R1-62 Other candidate screens in layout A, with R1-67 Category on the start page: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the Advertisements list, the account screens and a new minimal dashboard page on the layout-A frame of R1-58, check the defects W7 and W8 on each of these screens (R1-62), and show the pair Category in the strip of the start page from a new key `categoryLabel` of the drive list answer (R1-67). 1 branch, 1 pull request.

**Architecture:** R1-67: `@prb/eligibility` gets the key `categoryLabel: LocalText | null` in `DriveListItem`, made by `buildDriveItem` from the same category codes that `driveValuesOf` uses, and the zod check gives `null` for an answer with no key. The API source does not change (the service returns the item of the package). The portal reads the key in `stripOfItem(item, lang)`. R1-62: `DriveCard` becomes a compact card with 1 overall badge, and `DrivesScreen` puts the cards into a grid of 2 columns from 768 px. A new `AccountFrame` puts each account screen into a column of `30rem` with 1 card; the account flows and their texts do not change. New pages `/dashboard` and `/bn/dashboard` show the `h1`, 1 lead line and 4 links; they read only the account that the shell reads. `currentNavOf` marks Dashboard and Advertisements. All new CSS is in `portal.css` under `.rb-portal`.

**Tech Stack:** TypeScript, zod (`packages/eligibility`), NestJS tests with Vitest and test containers (`apps/api`), React 19 and Next.js (`apps/portal`), plain CSS (`packages/ui/src/styles/portal.css`), Vitest with jsdom and `@testing-library/react`, Playwright with `@axe-core/playwright` (projects `profile` and `account`: real API, PostgreSQL, Redis).

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §2, §3, §6.1, §6.2 item 2, §6.3, §6.5, §7 (W7, W8), §10 to §12. `ROADMAP.md` rows R1-62 and R1-67. Owner answer OQ4 of PR #80 (2026-12-15). `docs/ux/README.md` §5, §7, §8, §10. Test cases: `docs/superpowers/plans/items/R1-62-other-screens-layout-a.test-cases.md` (TC-R1-62-01 to TC-R1-62-39) and `docs/superpowers/plans/items/R1-67-category-on-start-page.test-cases.md` (TC-R1-67-01 to TC-R1-67-13).

**Branch:** `claude/zealous-bohr-mbptsh`, from `main` (lead decision: the session uses this branch, not `item/R1-62-...`).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to these items:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Zod for validation. Vitest for tests.
- Each endpoint checks the login and the permission on the server (design §16). The items add no endpoint. TC-R1-67-11 (b), (c) and TC-R1-62-19 show that the changed answer and the new page keep the checks.
- Every data change writes to the audit log (design §14). The items add no data change. TC-R1-67-11 (a) shows that the read writes no row; TC-R1-62-15 keeps the audit rows of the account flows.
- No secret in code, configuration files, logs or test fixtures. Test data is synthetic.
- Error responses show no technical detail.
- Rules are data, not code: the category text comes from the option `label` of the drive file. The portal has no table of category texts.

Lead rules for this branch (L1 to L9 of the brief):

- **Do not change:** each file under `apps/portal/components/profile/` and `apps/portal/components/apply/preview/` (R1-61 changes them now); `.github/workflows/ci.yml`; each existing migration (the items add no migration); `packages/ui/src/styles/tokens.css` and `recipes.css`; `apps/portal/i18n/account.en.json` and `account.bn.json`; `apps/api/src/**`; each file of `drives/`.
- **Texts:** do not change or remove a key of `packages/ui/i18n/en.json` and `bn.json`. Only add keys, in both files. The Bengali values are drafts; the PR body lists them.
- **CSS:** each new rule is in `portal.css` and has `.rb-portal` in each selector. No `!important`. No `px` value for `font-size`. No new colour value. No rule sets a `--density-*` token or `--container-max`. No selector names a class of the profile screen or of the preview.
- **No inline style:** no `style` attribute and no `style={...}` (CSP).
- **Never log a candidate value:** no `console.` call in the changed portal files. The category of a candidate is a candidate value: no log line of the API has it.
- **e2e tests** use web-first waits only (`expect(locator)...`, `expect.poll`, `page.waitForRequest`); no `page.waitForTimeout`. axe runs through `axeViolations` of `apps/portal/e2e/helpers.ts`. After a page load, a click that opens a page or a panel is repeated until the target opens: use `clickUntil(page, link, url)` of `e2e/profile/applications/applications-world.ts` for a link, and the helper `openMenu` of Task 4 for the menu (see TC-R1-58-43).
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where the table "Changed existing tests" lists it.
- **TDD:** each task has a `test(red)` commit, then a `feat` or `fix` commit. A test that proves "no change" and passes at once goes into a `test(guard)` commit, and the commit message names it. Test names start with the test case ID.
- A pixel value in a test has a tolerance of 0.5 px, at `size=100` if the test gives no size.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-62 or R1-67. No line is copied.

Points that the reviewers of this branch must check:

1. `git diff --name-only main...HEAD` has no file under `apps/portal/components/profile/` or `apps/portal/components/apply/preview/` (TC-R1-62-29), and the profile sizes do not change (TC-R1-62-30).
2. No answer with no session, and no answer of another candidate, has a category text or a dashboard with a candidate value (TC-R1-67-11, TC-R1-62-19).
3. No log line and no browser console line has the category or another candidate value (TC-R1-67-12, TC-R1-62-38).
4. The account spec files and the account text files are equal to `main` (TC-R1-62-15). The applications components are equal to `main` (TC-R1-62-24).
5. Each existing test that changed is in the table "Changed existing tests", with its design section.
6. `apps/ui-gallery/proxy.ts` is a byte copy of `apps/portal/proxy.ts` (TC-R1-38-83).

## Lead decisions (not owner approvals)

| No. | Decision                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | The profile screens and the preview do not change in this branch. The profile in layout A is a follow-up after R1-61 merges.                                                                                                                                                        |
| L2  | Admit cards: no new page. `/admit-cards` stays the not-found page in the shell; the menu link stays. TC-R1-62-21 tests this behaviour.                                                                                                                                              |
| L3  | Dashboard frame: `/dashboard` and `/bn/dashboard` need a session (redirect to the log-in page with `returnTo`), are `no-store`, and show the `h1`, 1 lead line and the 4 destinations as links in compact cards. No candidate data is read beyond the account that the shell reads. |
| L4  | Account pages: the forms are in 1 card of `30rem` (480 px at size 100), 1 column. Behaviour and the account text files do not change.                                                                                                                                               |
| L5  | Drives list: cards in 2 columns from 768 px, 1 column below, with `rb-compact`. Each card: post, advertisement number, fee, last date, 1 overall eligibility badge, and the rule rows under it. TC-R1-59-45 changes old to new for `/drives` only.                                  |
| L6  | R1-67: the key is `categoryLabel: LocalText \| null`. `null` for 2 codes (OBC with A and B), no field, no option, a profile category of `null`, and a profile that is not complete. zod: `.nullable().default(null)`. No log line has the key. No migration.                        |
| L7  | W7 and W8: the R1-58 frame exists. Check each changed screen and repair what fails.                                                                                                                                                                                                 |
| L8  | The rules of "Global Constraints". Screenshots go to `docs/ux/screens/r1-62/`, written by an e2e test only when `R1_62_SCREENS` is `1`.                                                                                                                                             |
| L9  | TDD with `test(red)` commits.                                                                                                                                                                                                                                                       |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                        | Reason                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| P1  | `categoryLabel` is the last key of the item (after `canStart`).                                                                                                                                                                                                                 | "The item only adds the key" (TC-R1-67-01).                                                                           |
| P2  | A new export `categoryLabelOf(rules, category)` of `mapping.ts` uses the private `categoryCodes` of `driveValuesOf`. It gives the label only for exactly 1 code.                                                                                                                | TC-R1-67-06: 1 table of codes (`CATEGORY_CODES`), so the start page and the step pages show the same text.            |
| P3  | `apps/api/src` does not change. `DriveListService` returns the item of `buildDriveItem`.                                                                                                                                                                                        | The key comes with the package. The API tests of Task 1 are red until the package changes.                            |
| P4  | The card of a drive stays `article.rb-card` with its parts `.rb-card-body`, `.rb-deadline`, `.rb-card-foot`, and gets the classes `rb-compact rb-drive-card`. The rule rows stay the `EligibilityList` (`.rb-checks`, `.rb-rule-ok`, `.rb-rule-no`, `.rb-rule-unknown`).        | The R1-13 tests (TC-R1-13-34, -35, -38, -39) keep their selectors (TC-R1-62-39).                                      |
| P5  | The overall badge is `p.rb-drive-badge > span.rb-badge.rb-badge-<tone>` with 1 `Icon` before the text, directly after the `h2`. Tones and icons: `eligible` `success` `check`; `not_eligible` `danger` `alert`; `unknown` `info` `info`; `profile_incomplete` `warning` `user`. | TC-R1-62-03; the badge classes of `recipes.css` exist (no new colour).                                                |
| P6  | The account card is **not** `rb-compact`. Its controls keep 48 px. Only the card padding uses `--density-card-pad` (14 px on a desktop, 12 px on a phone).                                                                                                                      | TC-R1-44-82 wants each control of `main` 48 px high or more, and TC-R1-62-15 does not permit a change of that result. |
| P7  | `AccountFrame` holds the `h1` (`head`) and the card in 1 centred column of `30rem`, so the `h1` and the card have the same left edge.                                                                                                                                           | TC-R1-62-12 (card centred in `main`); a `h1` at the page edge with a centred card looks broken.                       |
| P8  | The dashboard page checks the session with `loadAccount(token)` of `lib/candidate-api.server.ts`. This uses `loadAccountBody`, which the shell already calls for the request (React `cache`): no second request to the API.                                                     | L3 "no candidate data read beyond what the shell already reads".                                                      |
| P9  | `currentNavOf` gives `dashboard` on `/dashboard` and `/bn/dashboard`, and `adverts` on `/drives` and `/bn/drives` (exact path, as `applications`). The application page `/drives/<code>/apply` has no current item, as today.                                                   | TC-R1-62-11, TC-R1-62-17, TC-R1-62-22.                                                                                |
| P10 | `/drives` gets the title `Advertisements – WBPRB` (`generateMetadata`). The not-found page sets `Page not found – WBPRB` with the client component `DocumentTitle` (the pattern of the application page).                                                                       | TC-R1-62-36 for `/drives` and `/admit-cards`. Today both have the title of the home page.                             |
| P11 | New e2e specs of R1-62 are in `apps/portal/e2e/profile/screens/` (project `profile`). The account card spec is in `apps/portal/e2e/account/` (project `account`).                                                                                                               | The drive worlds are fixtures of the project `profile`; the account pages open in both projects (the same services).  |
| P12 | TC-R1-62-29, TC-R1-62-15 (file compare), TC-R1-62-24 (file compare), TC-R1-62-39 and TC-R1-67-13 are commands of Task 8, not Vitest tests.                                                                                                                                      | A unit test must not depend on the git history of the machine (as P14 of the R1-59 plan).                             |

## Changes to the test-case files (the lead agent makes them before the build)

| TC                 | Change                                                                                                                                                                                                                                                                                                                                                                    | Reason                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-67-10 (d)    | The `Fee` value of the strip for a fee of 0 is the text of `frame.noFee` (`No fee`), not `drives.noFee`.                                                                                                                                                                                                                                                                  | `ApplicationStrip` of `main` (R1-69, TC-R1-69-26). `drives.noFee` is the text of the drive card.                                         |
| TC-R1-67-12        | The line `drive_rule_text_missing` is made with a mock of `buildDriveItem` that calls the real function and then calls its `onTextError` callback 1 time.                                                                                                                                                                                                                 | `main` has no API test that makes this line ("as in TC-R1-13 P7" names no test). The service code that writes the line is the real code. |
| TC-R1-67-06 (unit) | If `@prb/application` (root entry, `profileFormValues`) does not load in a portal unit test, the test moves to `packages/application/test/` and compares `categoryLabelOf(rules, category)?.[lang]` with the option label of `profileFormValues(...).values.category`; the portal part then tests only `stripOfItem` against that label. The PR says which form was used. | The root entry of `@prb/application` is server code.                                                                                     |
| TC-R1-62-13        | "All `input`, `select` and `button` elements of `main`" reads "each **visible** `input`, `select`, `button` and `a.rb-btn` of `main`".                                                                                                                                                                                                                                    | `SessionWarning` of the contact pages is outside the card and has no visible control before its time.                                    |
| TC-R1-62-25        | On `/sign-up/done` and `/log-out` the "first input of the card" is the first link or button of the card.                                                                                                                                                                                                                                                                  | These 2 pages have no input.                                                                                                             |
| TC-R1-62-36        | `/sign-up`: the title is `Your details – Sign up – WBPRB` and the `h1` is `New applicant sign-up`. `/sign-up/done`: the title is `Account created – WBPRB` and the `h1` is `Your registration number`. For these 2 pages the test asserts the R1-44 titles and only "ends with `– WBPRB`".                                                                                | See "Design conflicts", point 1.                                                                                                         |
| TC-R1-62-31        | The new value of `drivesPage.compactCount` is `3` at `T1` (1 for each card).                                                                                                                                                                                                                                                                                              | P4.                                                                                                                                      |

## Changed existing tests (list them in the PR body)

Change only the lines that a row names. Each changed test keeps its name and its ID.

| No. | Test (file)                                                                                                                                                         | Change                                                                                                                                                                                                                                                          | Why                                                               | Task |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---- |
| X1  | `has the keys of the answer in their order and the values of the facts` (`packages/eligibility/test/item.unit.test.ts`)                                             | The key list gets `'categoryLabel'` after `'canStart'`                                                                                                                                                                                                          | R1-67; revamp §6.2 item 2; owner answer OQ4 of #80                | 1    |
| X2  | The constant `ITEM` of `packages/eligibility/test/response.unit.test.ts`                                                                                            | Add `categoryLabel: null`. No assertion changes: the 3 tests that compare a whole answer stay green                                                                                                                                                             | R1-67 L6 (the check gives `null` for a missing key)               | 1    |
| X3  | The fixtures `driveItem()` (`apps/portal/test/apply-fixtures.ts`) and `drive()` (`apps/portal/test/drives-screen.test.ts`)                                          | Add `categoryLabel: { en: 'General', bn: 'সাধারণ' }` to `driveItem()` and `categoryLabel: null` to `drive()`                                                                                                                                                    | The type `DriveListItem` has the new key                          | 1    |
| X4  | `TC-R1-69-26 the strip values of the page` (`apps/portal/test/zero-fee-screen.test.ts`)                                                                             | `stripOfItem(driveItem(CODE, { fee: { onlinePaise: 0 } }), 'en')` (new parameter `lang`)                                                                                                                                                                        | R1-67 L6                                                          | 2    |
| X5  | `TC-R1-59-01 start page in layout A at 1280 px` (`e2e/profile/drives/layout-start.spec.ts`)                                                                         | Old: `STRIP3` (3 pairs), the warning pair is `pairs.nth(2)`. New: `STRIP4` = `Advt. no.` `CONLADYCON24`, `Category` `General`, `Fee` `₹170`, `Last date` `5 April 2024, 11:59 pm`; the warning pair is `pairs.nth(3)`. Rename the constant and its comment      | Revamp §6.2 item 2; owner answer OQ4 of #80                       | 2    |
| X6  | `TC-R1-59-02 start page on a phone and in Bengali` (same file)                                                                                                      | The `bn` labels are `frame.advtNo`, `frame.category`, `frame.fee`, `strip.lastDate`                                                                                                                                                                             | The same                                                          | 2    |
| X7  | `TC-R1-59-45 other portal screens keep their sizes` (`e2e/profile/drives/layout-guard.spec.ts`) and `e2e/profile/baseline/r1-59-sizes.json`                         | Old: `expect(drivesPage.compactCount).toBe(0)` and the `drives` part `{ compactCount: 0, ..., bodyFontSize: "16px", cardPadding: "0px" }`. New: `toBe(3)` and the `drives` part recorded again. The `profile` part and the 2 `profile` assertions do not change | Revamp §6.5 (Advertisements list); TC-R1-62-31                    | 4    |
| X8  | The hash tests of earlier items: `i18n-r1-16.test.ts`, `i18n-r1-23.test.ts`, `i18n-r1-58.test.ts`, `i18n-r1-59.test.ts`, `i18n-r1-60.test.ts` (`packages/ui/test/`) | Each filter of "keys of later items" also leaves out `R1_62_KEYS` (new export of `test/support/i18n-later.ts`). No hash constant changes                                                                                                                        | The method of R1-60 (X1, L9 of that plan): a later item adds keys | 3    |
| X9  | The helper `partsOf` of `apps/portal/test/account-pages.test.ts`                                                                                                    | It reads through an `AccountFrame` element: the parts of its `head` prop, then the parts of its `children`. No expected value changes (TC-R1-44-65 (contact page), TC-R1-44-20 (done page))                                                                     | Revamp §6.5 (card of 480 px); P7                                  | 5    |
| X10 | `TC-R1-44-77 (proxy) each page of ACCOUNT_ROUTES ...` (`apps/portal/test/proxy-no-store.test.ts`)                                                                   | No change is expected (`/drives` and `/account` stay `null`). Listed only so that the reviewer checks it                                                                                                                                                        | —                                                                 | 6    |
| X11 | `TC-R1-38-20 (current)` and `R1-23 P9 (current)` (`apps/portal/test/shell-context.test.ts`)                                                                         | No change is expected. If one of them asserts `undefined` for `/drives` or `/dashboard`, stop and report it                                                                                                                                                     | P9                                                                | 6    |

A test that fails and is not in this table: do not change it. Report it to the lead agent with the failure text.

## File structure

```
packages/eligibility/
  src/types.ts                                   + categoryLabel
  src/mapping.ts                                 + export categoryLabelOf
  src/item.ts                                    categoryLabel in the 2 returns
  src/response.ts                                categoryLabel: localText.nullable().default(null)
  src/index.ts                                   + categoryLabelOf
  test/category-label.unit.test.ts               NEW  TC-R1-67-03 (unit), -04, -05 (unit)
  test/response.unit.test.ts                     + TC-R1-67-07, -08; X2
  test/item.unit.test.ts                         X1
apps/api/
  test/drive-list-category.test.ts               NEW  TC-R1-67-01, -02, -03 (integration), -05 (e) (f), -11
  test/drive-list-category-log.test.ts           NEW  TC-R1-67-12 (integration)
packages/ui/
  i18n/en.json, bn.json                          + 5 keys
  src/styles/portal.css                          + the rules of Task 3
  test/i18n-r1-62.test.ts                        NEW  TC-R1-62-37
  test/support/i18n-later.ts                     + R1_62_KEYS; X8
  test/portal-scope.test.ts                      + TC-R1-62-29 (css) and the rule tests of Task 3
apps/portal/
  components/apply/steps.ts                      stripOfItem(item, lang)
  components/apply/StartPanel.tsx                the 2 calls of stripOfItem
  components/drives/DriveCard.tsx                compact card, overall badge
  components/drives/DrivesScreen.tsx             grid, drivesMetadata
  components/account/AccountFrame.tsx            NEW
  components/account/{LogInForm,LogOutForm,ResetFlow,SignUpFlow}.tsx,
  components/account/{sign-up-page,contact-page}.tsx        use AccountFrame (markup only)
  components/dashboard/DashboardScreen.tsx       NEW  dashboardPage, DashboardScreen, dashboardMetadata
  lib/dashboard-paths.ts                         NEW  dashboardLogInHref
  lib/shell-context.ts                           currentNavOf: dashboard, adverts
  app/dashboard/page.tsx, app/bn/dashboard/page.tsx         NEW
  app/drives/page.tsx, app/bn/drives/page.tsx    + generateMetadata
  app/not-found.tsx                              + DocumentTitle
  proxy.ts                                       + '/dashboard' in NO_STORE_PAGES
  test/category-strip.test.ts                    NEW  TC-R1-67-06 (unit)
  test/start-category.test.ts                    NEW  TC-R1-67-10, -12 (unit)
  test/drive-card.test.ts                        NEW  TC-R1-62-03, -07, -36 (unit, /drives)
  test/account-frame.test.ts                     NEW  TC-R1-62-13 (unit)
  test/dashboard-screen.test.ts                  NEW  TC-R1-62-23, -19 (unit), -36 (unit, dashboard)
  test/screens-static.test.ts                    NEW  TC-R1-62-37 (static), -38 (static)
  test/shell-context.test.ts, test/proxy-no-store.test.ts   + TC-R1-62-11 (current), -17 (current), -19 (proxy)
  e2e/profile/drives/drives-world.ts             + export T3
  e2e/profile/drives/category-strip.spec.ts      NEW  TC-R1-67-06 (e2e), -09
  e2e/profile/drives/layout-start.spec.ts        X5, X6
  e2e/profile/drives/layout-guard.spec.ts        X7
  e2e/profile/baseline/r1-59-sizes.json          X7 (the `drives` part)
  e2e/profile/screens/screens-world.ts           NEW  shared values and helpers
  e2e/profile/screens/drives-layout.spec.ts      NEW  TC-R1-62-01, -02, -04 to -06, -08 to -10, -30
  e2e/profile/screens/dashboard.spec.ts          NEW  TC-R1-62-11, -17 to -22, -26
  e2e/profile/screens/frame-defects.spec.ts      NEW  TC-R1-62-24, -25, -27, -28
  e2e/profile/screens/screens-a11y.spec.ts       NEW  TC-R1-62-32 to -36, -38
  e2e/profile/screens/screens-shots.spec.ts      NEW  screenshots (Task 8)
  e2e/account/layout-card.spec.ts                NEW  TC-R1-62-12, -13, -14, -16
apps/ui-gallery/proxy.ts                         the byte copy of apps/portal/proxy.ts
docs/ux/screens/r1-62/                           NEW  README.md and the PNG files
docs/ux/README.md, ROADMAP.md
```

## Commands

```bash
# The packages must be built before a unit test of an app or an e2e run.
pnpm turbo run build --filter='./packages/*'

# 1 unit file
pnpm --filter @prb/eligibility exec vitest run test/<file>
pnpm --filter @prb/ui exec vitest run test/<file>
pnpm --filter portal exec vitest run test/<file>
pnpm --filter api exec vitest run test/<file>          # needs Docker (PostgreSQL and Redis in test containers)

# e2e of the portal (real API, PostgreSQL, Redis; needs Docker). Build the portal first.
pnpm turbo run build --filter=portal
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=profile e2e/profile/screens/<spec>
PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=account e2e/account/<spec>

# Static checks
pnpm lint && pnpm typecheck && pnpm format:check
```

## Task order and parallel work

- **Task 1 and Task 3 have no shared file.** They can run at the same time.
- **After Task 1 and Task 3:** Task 2 (start page), Task 4 (drives list), Task 5 (account screens) and Task 6 (dashboard) change different product files and different test files. They can run at the same time in separate work trees. Limits:
  - `packages/ui/src/styles/portal.css` changes only in Task 3 and in Task 7. If Task 4, 5 or 6 needs a CSS repair, the implementer writes the failing assertion and gives the repair to the lead agent, who commits the repairs one at a time.
  - `apps/portal/e2e/profile/screens/screens-world.ts` is made by Task 4. If Task 6 starts before Task 4 ends, Task 6 gets the file from the lead agent first.
  - The e2e world uses fixed ports and 1 database: run the e2e specs of parallel tasks one at a time.
- **Task 7** comes after Tasks 2, 4, 5 and 6. **Task 8** is last.
- R1-61 works on `main` at the same time and can add keys to `en.json`, `bn.json` and `test/support/i18n-later.ts`. A merge conflict in these files is expected: keep both sets of keys.

---

### Task 1: R1-67 in `@prb/eligibility` and in the API answer: `categoryLabel`

**Files:**

- Modify: `packages/eligibility/src/types.ts`, `mapping.ts`, `item.ts`, `response.ts`, `index.ts`
- Modify (fixtures, X1 to X3): `packages/eligibility/test/item.unit.test.ts`, `packages/eligibility/test/response.unit.test.ts`, `apps/portal/test/apply-fixtures.ts`, `apps/portal/test/drives-screen.test.ts`
- Test: `packages/eligibility/test/category-label.unit.test.ts` (new), `packages/eligibility/test/response.unit.test.ts`, `apps/api/test/drive-list-category.test.ts` (new), `apps/api/test/drive-list-category-log.test.ts` (new)

**Interfaces:**

```ts
// types.ts: the last key of DriveListItem
/**
 * The label of the option of the drive field `category` for the profile category of the account
 * (R1-67). null: the profile is not complete, the drive has no pick-list `category`, no option
 * matches, or 2 or more option codes apply (OBC on a past drive with A and B and no O).
 */
categoryLabel: LocalText | null;

// mapping.ts (new export; it uses the private categoryCodes of this file)
/**
 * The label of the single category option of the drive for the profile category. null when no
 * code or 2 or more codes apply. A category that is not in CATEGORY_CODES gives null. Never throws.
 */
export function categoryLabelOf(rules: RuleConfig, category: string): LocalText | null;

// response.ts, in driveItem
categoryLabel: localText.nullable().default(null),
```

`categoryLabelOf`: `const codes = categoryCodes(rules, category); if (codes.length !== 1) return null;` then the option of `fieldOf(rules, PROFILE_FIELDS.category)` with that code (the field is a `pick_list`, because `categoryCodes` uses `hasOption`); return `{ en: option.label.en, bn: option.label.bn }`, or `null` when no option is found. `buildDriveItem`: the early return (profile not complete) gives `categoryLabel: null`; the full return gives `categoryLabel: categoryLabelOf(rules, category)` after `canStart`. `parseDriveListResponse` and the other exports keep their signatures. Add no log call.

- [ ] **Step 1: Write the failing tests.**
  - `packages/eligibility/test/category-label.unit.test.ts` (uses `repoDrive`, `editedDrive`, `withoutOption`, `fieldOf` of `./support/drives.js`; `full(category)` = a `ProfileInput` with `dateOfBirth` `'1995-06-15'`, `gender` `'male'`, `permanentStateCode` `'IN-WB'`, all sections complete). For each case also build the item on the unchanged code path: the keys other than `categoryLabel` are compared with `toStrictEqual` against an object written in the test from `precheckDrive` and the facts (`eligibility.overall`, `fee`, `canStart`), so the test shows that the item only adds the key.
    - `it('TC-R1-67-03 (unit) OBC on a past drive with A and B and no O: null', ...)`: `editedDrive('wbp_cons_2024', (c) => withoutOption(c, 'category', 'O'))`, profile `OBC`: `categoryLabel` is `null`; `JSON.stringify(item)` does not contain `OBC-A` or `OBC-B`; `eligibility.overall` and `fee` are equal to the values of `precheckDrive` for the same drive and facts. With the unchanged drive, `OBC` gives `{ en: 'OBC', bn: 'ওবিসি' }`.
    - `it('TC-R1-67-04 no category field, no matching option, a wrong type: null', ...)`: (a) the field `category` removed from `form.fields` (if the drive check refuses this copy, build the `RuleConfig` from `repoDrive(...).rules` with `form.fields` filtered in the test); (b) `withoutOption(c, 'category', 'C')`, profile `SC`; (c) the field `category` with `type: 'text'`, profile `UR`; (d) no option `E` and no option `G`, profile `EWS`. Each gives `categoryLabel` `null` and does not throw.
    - `it('TC-R1-67-05 (unit) no category in the profile, profile not complete: null', ...)`: (a) `category: null`; (b) `completeSections: ['personal']`, `category: 'UR'`: both give `eligibility.overall` `'profile_incomplete'`, `fee` `null`, `categoryLabel` `null`. (c) `category: 'XYZ'`; (d) `category: '__proto__'`: `categoryLabel` `null`, no throw; `categoryLabelOf(rules, 'toString')` and `categoryLabelOf(rules, 'constructor')` are `null`.
    - `it('TC-R1-67-01 (unit) the label of each category is the option label of the drive file', ...)`: for `wbp_cons_2024` and `kp_cons_2024`: `UR` `{ en: 'General', bn: 'সাধারণ' }`, `SC` `{ en: 'SC', bn: 'তফসিলি জাতি' }`, `ST` `{ en: 'ST', bn: 'তফসিলি উপজাতি' }`, `OBC` `{ en: 'OBC', bn: 'ওবিসি' }`; `wbp_si_2024` with `EWS` gives `{ en: 'EWS', bn: 'আর্থিকভাবে দুর্বল শ্রেণি (ইডব্লিউএস)' }`; `wbp_cons_2024` with `EWS` gives `General`. Each `bn` value is equal to its `normalize('NFC')`.
  - `packages/eligibility/test/response.unit.test.ts` (make X2 first: `ITEM` gets `categoryLabel: null`):
    - `it('TC-R1-67-07 the check accepts an older answer with no key', ...)`: `OLD` = `ITEM` without the key (`const { categoryLabel: _, ...OLD } = ITEM`). (a) `parseDriveListResponse({ drives: [OLD] })` is not `null` and its item has `categoryLabel` `null` (`toStrictEqual({ drives: [ITEM] })`). (b) `ITEM` gives `categoryLabel` `null`. (c) `{ ...ITEM, categoryLabel: { en: 'General', bn: 'সাধারণ' } }` gives the same value. (d) (c) plus `posts: 1200` gives the value of (c) with no `posts` key.
    - `it('TC-R1-67-08 the check refuses a wrong type', ...)`: `categoryLabel` equal to `'General'`, `5`, `{ en: 'General' }`, `{ en: 'General', bn: 7 }`, `[]`, `true`: each gives `null`.
  - `packages/eligibility/test/item.unit.test.ts`: change X1.
  - `apps/api/test/drive-list-category.test.ts` (as `drive-list-rules.test.ts`: `useDriveListWorld()`, `setClock(w, T1)`, `cand`, `bare`, `list`, `itemOf`, `seedVersion`, `expectNothingWritten`; `CAND(x)` = `cand(w, c, { dob: '1995-06-15', gender: 'male', category: x, state: 'IN-WB' })`). Read each expected label from the drive file with `driveJson(code)`, and also assert the literal values below.
    - `it('TC-R1-67-01 the category text for UR, SC, ST and OBC', ...)`: 4 accounts. Status `200`. In the items of `wbp_cons_2024` and `kp_cons_2024`: `UR` `{ en: 'General', bn: 'সাধারণ' }`; `SC` `{ en: 'SC', bn: 'তফসিলি জাতি' }`; `ST` `{ en: 'ST', bn: 'তফসিলি উপজাতি' }`; `OBC` `{ en: 'OBC', bn: 'ওবিসি' }`. Each value is `toStrictEqual` to the `label` of the option in `driveJson(code)`, and each text is equal to its NFC form. `Object.keys(item)` is the 10 keys of `main` and then `categoryLabel`.
    - `it('TC-R1-67-02 the category text for EWS: E, else G', ...)`: 1 account `EWS`. `wbp_si_2024`: `{ en: 'EWS', bn: 'আর্থিকভাবে দুর্বল শ্রেণি (ইডব্লিউএস)' }`. `wbp_cons_2024` and `kp_cons_2024`: `{ en: 'General', bn: 'সাধারণ' }`. No `bn` value matches `/[A-Za-z]/`.
    - `it('TC-R1-67-03 (integration) OBC on a past drive with A and B and no O: null', ...)`: `seedVersion(w, { code: 't_obc_ab', version: 1, edit })`, where `edit` removes the option `O` from the field `category` and the value `O` from each `values` list of a condition on `category` (write the small helper in the test file; it is the logic of `withoutOption` of the eligibility tests). 1 account `OBC`: the item of `t_obc_ab` has `categoryLabel` `null`; the answer text does not contain `OBC-A` or `OBC-B` in the item of `t_obc_ab` (check `JSON.stringify(itemOf(res, 't_obc_ab'))`). If `seedVersion` throws because the drive check refuses the copy, remove this test, keep the unit part, and say so in the PR body.
    - `it('TC-R1-67-05 (integration) no profile row and a profile that is not complete: null', ...)`: (e) `bare(w, c, '1995-06-15')`; (f) `bare`, then only `w.put('personal', cookie, { version: 0, ...personal('male', 'UR') })`. In each item: `eligibility.overall` `'profile_incomplete'`, `fee` `null`, `categoryLabel` `null`.
    - `it('TC-R1-67-11 no session, another candidate, no write, repeated reads', ...)`: account A `UR`, account B `SC`. (a) `expectNothingWritten(w, async () => { expect((await list(c, a.cookie)).status).toBe(200); })`. (b) `list(c, undefined)`: status `401`; `res.text` does not contain `categoryLabel`, `General`, `সাধারণ` or `"SC"`. (c) `Promise.all([list(c, a.cookie), list(c, b.cookie)])`: each item of A has `categoryLabel.en` `'General'`, and the text of A does not contain `তফসিলি জাতি` or `"en":"SC"`; each item of B has `{ en: 'SC', bn: 'তফসিলি জাতি' }`, and the text of B does not contain `General` or `সাধারণ`. (d) 2 reads of A: `second.body` is `toStrictEqual` to `first.body`.
  - `apps/api/test/drive-list-category-log.test.ts` (the form of `drive-list-item-failure.test.ts`; `vi.mock('@prb/eligibility', ...)`: for the drive `wbp_si_2024` the mock throws `new TypeError('item failed')`; for `kp_cons_2024` it calls the real `buildDriveItem` and then `args[3]?.('age')`; each other drive uses the real function).
    - `it('TC-R1-67-12 (integration) no log line has the category', ...)`: 1 account `OBC`; `list`. Status `200`. `eventsOf(c, 'drive_rule_text_missing')` has 1 line with exactly the keys `event`, `driveCode`, `ruleId`, `requestId` and the standard keys of the logger (compare `Object.keys` with the keys of the same line type on `main`: `level`, `time`, `msg` and the base keys); `eventsOf(c, 'drive_item_failed')` has 1 line with `driveCode`, `version`, `requestId` and the error fields. Then all log records of the request (`c.logs`, all levels): the JSON text of each record does not contain `categoryLabel`, `"category"`, `OBC`, `ওবিসি`, `General` or `সাধারণ`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/eligibility exec vitest run test/category-label.unit.test.ts test/response.unit.test.ts test/item.unit.test.ts`
      Expected: FAIL. `categoryLabelOf` is not exported; `item.categoryLabel` is `undefined`; the check drops the key (`toStrictEqual` finds no `categoryLabel`); TC-R1-67-08 fails because a wrong type is dropped, not refused.
      Run: `pnpm turbo run build --filter='./packages/*' && pnpm --filter api exec vitest run test/drive-list-category.test.ts test/drive-list-category-log.test.ts`
      Expected: TC-R1-67-01, -02 FAIL (`categoryLabel` is `undefined`). TC-R1-67-03, -05 FAIL (`undefined`, not `null`). TC-R1-67-11 (c) FAIL. TC-R1-67-12 can pass at once (no line has the text today): then name it as a guard test in the commit message.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-67-01 to TC-R1-67-05, TC-R1-67-07, TC-R1-67-08, TC-R1-67-11; test(guard): TC-R1-67-12 (integration)"`
- [ ] **Step 4: Write the code** (the 5 source files). Make X3 in the 2 portal fixtures so that `pnpm typecheck` passes.
- [ ] **Step 5: Run.** `pnpm --filter @prb/eligibility test` — PASS. `pnpm turbo run build --filter='./packages/*'`; the 2 API files above and `pnpm --filter api exec vitest run test/drive-list.test.ts test/drive-list-rules.test.ts test/drive-list-item-failure.test.ts test/drive-list-unpublished.test.ts test/drive-list-corrigendum.test.ts` — PASS with no change of these 5 files. `pnpm --filter portal test` — PASS. `pnpm typecheck` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(eligibility): categoryLabel of the drive for the candidate in the drive list answer (R1-67)"`

---

### Task 2: R1-67 in the portal: the pair Category on the start page

Depends on Task 1.

**Files:**

- Modify: `apps/portal/components/apply/steps.ts`, `apps/portal/components/apply/StartPanel.tsx`
- Modify (X4 to X6): `apps/portal/test/zero-fee-screen.test.ts`, `apps/portal/e2e/profile/drives/layout-start.spec.ts`
- Test: `apps/portal/test/category-strip.test.ts` (new), `apps/portal/test/start-category.test.ts` (new), `apps/portal/e2e/profile/drives/category-strip.spec.ts` (new)

**Interfaces:**

```ts
// components/apply/steps.ts
/** The category is item.categoryLabel in the language; null gives no category (R1-67). */
export function stripOfItem(item: DriveListItem, lang: Lang): StripValues;
```

`StartPanel` calls `stripOfItem(item, lang)`; `ProfileNeededPanel` calls `stripOfItem(item, lang)` when it has the item. No other line of `StartPanel.tsx` changes. `stripOfView`, `ApplyHead` and `ApplicationStrip` do not change (a strip with no `category` shows no Category pair: TC-R1-59-12 (c)).

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/category-strip.test.ts` (environment `node`; `loadDriveConfigText` of `@prb/drives` on the text of `drives/<code>/v1.json` gives `facts` and `rules`; `buildDriveItem` of `@prb/eligibility`; `profileFormValues` of `@prb/application`; `draftView(code, { values, form: rules.form })` of `./apply-fixtures.js`).
    - `it('TC-R1-67-06 (unit) the start page and the step pages show the same category text', ...)`: for each of the 4 drives of `drives/`, each category `UR`, `SC`, `ST`, `OBC`, `EWS` and each language (40 pairs): `stripOfItem(item, lang).category` is equal to `stripOfView(view, lang).category`, where `view.values` is `profileFormValues(facts, rules).values`; the value is a string that is not `''`. (c) The drive `AB` (the text of `wbp_cons_2024` v1 with the option `O` removed, as in Task 1) with `OBC`: `stripOfItem(item, lang).category` is `undefined`; `profileFormValues(...).allowedOptions.category` is `['A', 'B']`; the view with `values.category` `'A'` gives `OBC-A` in `en`.
  - `apps/portal/test/start-category.test.ts` (jsdom; the mocks of `next/navigation` and of the 2 API files as `apply-layout.test.ts`; helper `pairs(container)` = the `[dt text, .rb-strip-value text]` of each `dl.rb-strip > div`).
    - `it('TC-R1-67-10 4 pairs or 3 pairs in StartPanel and ProfileNeededPanel', ...)`: `driveItem('wbp_cons_2024', { categoryLabel })` with (a) `{ en: 'SC', bn: 'তফসিলি জাতি' }`: `en` pairs `Advt. no.`, `Category` `SC`, `Fee`, `Last date` in this order; `bn` labels `t('bn', 'frame.advtNo')`, `শ্রেণি`, `t('bn', 'frame.fee')`, `t('bn', 'strip.lastDate')` with the value `তফসিলি জাতি`; `stripOfItem(item, 'en').category` is `'SC'` and `stripOfItem(item, 'bn').category` is `'তফসিলি জাতি'`. (b) `null` and (c) the item of `parseDriveListResponse({ drives: [itemWithoutTheKey] })`: 3 pairs `Advt. no.`, `Fee`, `Last date`; no `dt` `Category`; no `dd` with an empty `.rb-strip-value`; `stripOfItem(item, 'en').category` is `undefined`. (d) (a) with `fee: { onlinePaise: 0 }`: 4 pairs, the `Fee` value is `t('en', 'frame.noFee')`. For each of (a) to (d), `ProfileNeededPanel` with `missingSections: ['education']` gives the same pairs as `StartPanel`. `StartPanel` with `window: 'upcoming'` has no `dl.rb-strip` and the text of `apply.notOpen`.
    - `it('TC-R1-67-12 (unit) the start page logs no candidate value', ...)`: spies on `console.log`, `info`, `warn`, `error`, `debug`; the renders of TC-R1-67-10 (a) and (b) in `en` and `bn`: each spy has 0 calls.
  - `apps/portal/test/zero-fee-screen.test.ts`: change X4.
  - `apps/portal/e2e/profile/drives/layout-start.spec.ts`: changes X5 and X6.
  - `apps/portal/e2e/profile/drives/category-strip.spec.ts` (import `test`, `expect`, `P1`, `T1` from `./apply-world`; `W`, `cutTexts` from `./layout-world`; `beforeEach` sets the clock `T1`; helper `stripPairs(page)` as in `layout-start.spec.ts`).
    - `test('TC-R1-67-09 start page strip with 4 pairs, English and Bengali', ...)`: `drives.cand(page, P1)`. (a) `V1280`, `W`: the pairs are `STRIP4` (X5); exactly 1 `div.rb-strip-warning`, and it is the last pair. (b) `V390`, `/bn${W}`: the `dt` texts are `t('bn', 'frame.advtNo')`, `শ্রেণি`, `t('bn', 'frame.fee')`, `t('bn', 'strip.lastDate')`; the category value is `সাধারণ`; the `.rb-id` text is `CONLADYCON24`; the fee and the date values have no `[0-9]`. In (a) and (b): `cutTexts(page, '.rb-strip-value')` is `[]`; `findReflowProblems(width)` is `[]`; no `.rb-strip-value` has the text `G`.
    - `test('TC-R1-67-06 (e2e) the start page and step 1 show the same category', ...)`: `drives.cand(page, { ...P1, category: 'SC' })`, `V1280`. Open `W`: the strip has the pair `['Category', 'SC']`. Click `Start application` (the pattern of TC-R1-59-03: wait for the `POST` with `page.waitForResponse`); `toHaveURL(`${ORIGIN}${W}?section=personal`)`; the strip of step 1 has the pair `['Category', 'SC']`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/category-strip.test.ts test/start-category.test.ts test/zero-fee-screen.test.ts`
      Expected: FAIL. `stripOfItem(item, lang).category` is `undefined` for each drive; `StartPanel` shows 3 pairs for (a).
      Run (after a build): `... --project=profile e2e/profile/drives/category-strip.spec.ts e2e/profile/drives/layout-start.spec.ts`
      Expected: TC-R1-67-09, TC-R1-67-06 (e2e), TC-R1-59-01 and TC-R1-59-02 FAIL (3 pairs, no `Category`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-67-06, TC-R1-67-09, TC-R1-67-10, TC-R1-67-12 (unit); TC-R1-59-01 and TC-R1-59-02 with 4 pairs"`
- [ ] **Step 4: Write the code** (`steps.ts`, the 2 calls in `StartPanel.tsx`; update the comment `/** No category (P4). */` and the file comment of `StartPanel.tsx`).
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS. Build; `category-strip.spec.ts`, `layout-start.spec.ts`, `layout-frame.spec.ts`, `zero-fee-flow.spec.ts` — PASS (TC-R1-59-08 keeps 3 pairs: `categoryLabel` is `null` for a profile that is not complete).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): the start page strip shows Category (R1-67)"`

---

### Task 3: `@prb/ui`: the 5 new texts and the CSS rules of the screens

Task 3 has no shared file with Task 1.

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/src/styles/portal.css`
- Modify (X8): `packages/ui/test/support/i18n-later.ts`, `packages/ui/test/i18n-r1-16.test.ts`, `i18n-r1-23.test.ts`, `i18n-r1-58.test.ts`, `i18n-r1-59.test.ts`, `i18n-r1-60.test.ts`
- Test: `packages/ui/test/i18n-r1-62.test.ts` (new), `packages/ui/test/portal-scope.test.ts`

**Interfaces:**

New keys, after the last `drives.*` key and at the end of each file (R1-67 adds no key: `frame.category` exists):

| Key                               | en                                                                                | bn (draft)                                           |
| --------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `drives.badge.eligible`           | `You can apply`                                                                   | `আপনি আবেদন করতে পারবেন`                             |
| `drives.badge.not_eligible`       | `You cannot apply`                                                                | `আপনি আবেদন করতে পারবেন না`                          |
| `drives.badge.unknown`            | `Checked in the application form`                                                 | `আবেদনপত্রে যাচাই করা হবে`                            |
| `drives.badge.profile_incomplete` | `Complete your profile`                                                           | `প্রোফাইল সম্পূর্ণ করুন`                                  |
| `dashboard.lead`                  | `Go to the advertisements, your applications, your admit cards and your profile.` | `বিজ্ঞপ্তি, আপনার আবেদন, অ্যাডমিট কার্ড ও প্রোফাইলে যান।` |

`test/support/i18n-later.ts`: `export const R1_62_KEYS: readonly string[]` = the 5 keys.

CSS (`portal.css`, a new block "Other candidate screens (R1-62, revamp §6.5)"). The values below are the contract of the tests; the builder can add declarations that the tests do not name, inside the rules of "Global Constraints":

```css
/* Advertisements list: 1 column, 2 columns from 768 px. */
.rb-portal .rb-drive-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--density-gap-row) var(--density-gap-col);
}
@media (width >= 768px) {
  .rb-portal .rb-drive-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.rb-portal .rb-drive-card :is(.rb-card-body, .rb-card-foot) {
  padding: var(--density-card-pad);
}
.rb-portal .rb-drive-card h2 {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.5rem;
  overflow-wrap: anywhere;
}
html[lang='bn'] .rb-portal .rb-drive-card h2 {
  font-size: 1.125rem;
}
.rb-portal .rb-drive-badge {
  margin: 0.25rem 0 0.5rem;
}
.rb-portal .rb-drive-badge .rb-badge {
  white-space: normal;
}
@media (width < 768px) {
  .rb-portal .rb-drive-card .rb-card-foot .rb-btn {
    width: 100%;
  }
}
/* Account screens: 1 column of 30rem with 1 card. */
.rb-portal .rb-account {
  max-width: 30rem;
  margin: 0 auto;
}
.rb-portal .rb-account-card {
  padding: var(--density-card-pad);
  background: var(--surface);
  border: var(--border-card) solid var(--line);
  border-radius: var(--radius-lg);
}
/* Dashboard frame: the destinations as links in compact cards. */
.rb-portal .rb-dash {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--density-gap-row) var(--density-gap-col);
  list-style: none;
  margin: 0;
  padding: 0;
}
@media (width >= 768px) {
  .rb-portal .rb-dash {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (width >= 1200px) {
  .rb-portal .rb-dash {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.rb-portal .rb-dash-card {
  display: flex;
  align-items: center;
  min-height: max(3rem, var(--target-min));
  padding: var(--density-card-pad);
  background: var(--surface);
  border: var(--border-card) solid var(--line);
  border-radius: var(--radius-lg);
  font-weight: 600;
}
```

- [ ] **Step 1: Write the failing tests.**
  - `packages/ui/test/i18n-r1-62.test.ts` (the form of `i18n-r1-59.test.ts`): `NEW` = the 5 keys with their `en` and `bn` values of the table; `USED` = `drives.title`, `drives.intro`, `drives.empty`, `drives.advertisementNo`, `drives.fee`, `drives.noFee`, `drives.lastDate`, `drives.lastDateNoFee`, `drives.opensOn`, `drives.start`, `drives.cannotApply`, `drives.cannotApplyHelp`, `drives.editProfile`, `drives.profileIncomplete`, `drives.completeProfile`, `nav.dashboard`, `nav.adverts`, `nav.applications`, `nav.admit`, `nav.profile`, `frame.category`, `error.notFoundTitle`, `error.notFoundBody`, `error.home`.
    - `it('TC-R1-62-37 the keys and values of main do not change', ...)`: for each language, the SHA-256 of `JSON.stringify(Object.entries(messages).filter(([key]) => !(key in NEW)))` is equal to a constant. Compute the 2 constants now, before the JSON files change (the method of TC-R1-59-52). `checkTranslations(en, bn)` is `[]`. The 2 files have the same key set.
    - `it('TC-R1-62-37 each text of the item is in en.json and bn.json', ...)`: each key of `NEW` has its `en` and its `bn` value of the table; each key of `USED` is in both files; the `bn` value of each key of `NEW` matches `/[ঀ-৿]/` and, without `{placeholders}`, has no `[A-Za-z]`.
  - `packages/ui/test/portal-scope.test.ts`, a new `describe('the screen rules of R1-62 (CSS)')` (helpers `parseRules`, `rulesWith`, `valueOf` of `./support/css.js`):
    - `it('TC-R1-62-29 (css) the screen rules stay in the portal scope and name no profile or preview class', ...)`: each rule of `portal.css` has `.rb-portal` in each selector; no `!important`; the 4 `--density-*` rules and the 1 `--container-max` rule of TC-R1-59-46 do not change; each rule whose selector contains `rb-drive-`, `rb-account` or `rb-dash` has no selector that contains `rb-profile`, `rb-review`, `rb-preview` or `rb-section` (read the class names of `apps/portal/components/profile/*.tsx` and `components/apply/preview/*.tsx` in the test with a regular expression on `className="..."`, and assert that no new selector has one of them, except the shared classes `rb-btn`, `rb-card`, `rb-card-body`, `rb-card-foot`, `rb-badge`); no declaration of these rules has the property `font-size` with a `px` value.
    - `it('TC-R1-62-02 (css) the drive grid has 2 columns from 768 px', ...)`: with no media, `.rb-portal .rb-drive-grid` has `display` `grid` and `grid-template-columns` `minmax(0, 1fr)`; with media `(width >= 768px)` it has `repeat(2, minmax(0, 1fr))`; with media `(width < 768px)`, `.rb-portal .rb-drive-card .rb-card-foot .rb-btn` has `width` `100%`.
    - `it('TC-R1-62-04 (css) the drive card uses the density tokens', ...)`: `.rb-portal .rb-drive-card :is(.rb-card-body, .rb-card-foot)` has `padding` `var(--density-card-pad)`; `.rb-portal .rb-drive-card h2` has `font-size` `1.0625rem`; the `bn` rule has `1.125rem`.
    - `it('TC-R1-62-12 (css) the account column is 30rem and centred', ...)`: `.rb-portal .rb-account` has `max-width` `30rem` and `margin` `0 auto`; `.rb-portal .rb-account-card` has `padding` `var(--density-card-pad)`.
    - `it('TC-R1-62-22 (css) the dashboard links are 1 column on a phone and keep the target size', ...)`: with no media, `.rb-portal .rb-dash` has `grid-template-columns` `minmax(0, 1fr)`; `.rb-portal .rb-dash-card` has `min-height` `max(3rem, var(--target-min))`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter @prb/ui exec vitest run test/i18n-r1-62.test.ts test/portal-scope.test.ts`
      Expected: FAIL. The 5 keys are missing; no rule `.rb-portal .rb-drive-grid`, `.rb-portal .rb-account`, `.rb-portal .rb-dash`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-62-37, TC-R1-62-29 (css), the CSS parts of TC-R1-62-02, -04, -12, -22"`
- [ ] **Step 4: Write the code:** the 5 keys in both files, the CSS block, `R1_62_KEYS`, and X8 in the 5 older hash tests.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test` — PASS (all files; the hash tests of R1-16, R1-23, R1-58, R1-59 and R1-60 pass with no change of a hash constant). `git diff main -- packages/ui/i18n` shows only 5 added lines in each file.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): texts and portal CSS of the drive grid, the account card and the dashboard (R1-62)"`

---

### Task 4: Advertisements list in layout A

Depends on Tasks 1 and 3.

**Files:**

- Create: `apps/portal/e2e/profile/screens/screens-world.ts`, `apps/portal/e2e/profile/screens/drives-layout.spec.ts`, `apps/portal/test/drive-card.test.ts`, `apps/portal/test/screens-static.test.ts`
- Modify: `apps/portal/components/drives/DriveCard.tsx`, `apps/portal/components/drives/DrivesScreen.tsx`, `apps/portal/app/drives/page.tsx`, `apps/portal/app/bn/drives/page.tsx`, `apps/portal/e2e/profile/drives/drives-world.ts` (add `export const T3 = '2025-01-01T06:30:00.000Z';`)
- Modify (X7): `apps/portal/e2e/profile/drives/layout-guard.spec.ts`, `apps/portal/e2e/profile/baseline/r1-59-sizes.json`

**Interfaces:**

```ts
// components/drives/DriveCard.tsx (the 2 exports keep their signatures)
export function sectionNames(sections: readonly ProfileSection[], lang: Lang): string;
export function DriveCard(props: { lang: Lang; drive: DriveListItem }): ReactElement;

// components/drives/DrivesScreen.tsx
export async function drivesPage(lang: Lang): Promise<ReactElement>; // no change
export function DrivesScreen(props: { lang: Lang; drives: readonly DriveListItem[] }): ReactElement;
/** { title: pageTitle([t(lang, 'drives.title')]) } */
export function drivesMetadata(lang: Lang): Metadata;

// e2e/profile/screens/screens-world.ts
export const T1280 = { width: 1280, height: 1400 };
export const T390 = { width: 390, height: 1800 };
export const CARDS = [
  {
    name: 'KP Constable / Lady Constable 2024',
    number: 'KPCONSLADYCONS24',
    last: '29 March 2024, 11:59 pm',
  },
  {
    name: 'WBP Constable / Lady Constable 2024',
    number: 'CONLADYCON24',
    last: '5 April 2024, 11:59 pm',
  },
  { name: 'WBP SI / LSI 2024', number: 'SUBINSP2024', last: undefined },
] as const;
/** The 4 destinations of the dashboard, in order: the text key and the path. */
export const DESTS = [
  { key: 'nav.adverts', path: '/drives' },
  { key: 'nav.applications', path: '/applications' },
  { key: 'nav.admit', path: '/admit-cards' },
  { key: 'nav.profile', path: '/profile' },
] as const;
export const ACCOUNT_OPEN = ['/log-in', '/sign-up', '/reset-password'] as const; // no session
export const ACCOUNT_SESSION = [
  '/sign-up/done',
  '/log-out',
  '/account/change-email',
  '/account/change-mobile',
] as const;
export function langPath(path: string, lang: 'en' | 'bn'): string; // '/bn' + path for bn
/** Waits for the hydration of the header (.rb-bar-panel[data-open]) and for the fonts. */
export function loaded(page: Page): Promise<void>;
/** Clicks the header button (default name 'Menu') until aria-expanded is 'true'. */
export function openMenu(page: Page, name?: string): Promise<void>;
/** The footer and main boxes of e2e/frame.spec.ts (TC-R1-58-24). */
export function bottomOf(
  page: Page,
): Promise<{
  footerTop: number;
  footerBottom: number;
  mainBottom: number;
  scrollHeight: number;
  innerHeight: number;
  position: string;
  inFooter: boolean;
}>;
/** true when the bottom of the element is at most window.innerHeight after window.scrollTo(0, 0). */
export function inFirstScreen(page: Page, locator: Locator): Promise<boolean>;
/** The number of different `left` values (0.5 px) of the direct children of the element. */
export function columnsOf(locator: Locator): Promise<number>;
/** `main a, main button, main input, main select` that are visible and smaller than `min` x `min` px (not a link inside a sentence: its parent has other text). */
export function smallTargets(page: Page, min: number): Promise<string[]>;
```

The file also exports again `boxOf` and `cutTexts` of `../drives/layout-world`, and `clickUntil` of `../applications/applications-world`.

Markup of `DriveCard` (P4, P5):

```tsx
<article className="rb-card rb-compact rb-drive-card">
  <div className="rb-card-body">
    <h2 className="rb-h3 rb-h3-first">{name}</h2>
    <p className="rb-drive-badge">
      <span className={`rb-badge rb-badge-${badge.tone}`}>
        <Icon name={badge.icon} />
        {t(lang, badge.key)}
      </span>
    </p>
    {/* the advertisement number line, the fee line, the EligibilityList, the notice
        drives.cannotApply and the line drives.sectionsMissing: as on main */}
  </div>
  {/* p.rb-deadline and div.rb-card-foot: as on main */}
</article>
```

`badge` comes from a constant table `BADGES: Readonly<Record<Overall, { key: MessageKey; tone: 'success' | 'danger' | 'info' | 'warning'; icon: IconName }>>` with the values of P5. Do not write the `overall` code into an attribute or a text.

`DrivesScreen`: the notice of a profile that is not complete stays before the cards and outside the grid; the cards are in `<div className="rb-drive-grid">`. The `rb-stack` wrapper holds the notice and the grid. The empty state does not change. The 2 page files add `export function generateMetadata(): Metadata { return drivesMetadata('en'); }` (`'bn'` for the Bengali page).

- [ ] **Step 0: Guard test on the unchanged tree.** In `drives-layout.spec.ts` (import `test`, `expect`, `P1`, `P2`, `T1` from `../drives/drives-world`; `beforeEach`: `drives.seedD4()`, clock `T1`):
  - `test('TC-R1-62-30 guard: the profile screen keeps its present sizes', ...)`: `drives.cand(page, P1)`, `V1280`; open `/profile`; click `Edit personal details`; `toHaveURL(/\?edit=personal#personal$/)`; `page.evaluate(readPageSizes)` is `toEqual` to the `profile` part of `e2e/profile/baseline/r1-59-sizes.json`; `.rb-compact` has count 0; the input `Father's name` is 48 px high.
    Build; run the spec: PASS. Commit: `git commit -m "test(guard): TC-R1-62-30 on the unchanged tree"`.
- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/drive-card.test.ts` (jsdom; `driveItem` of `./apply-fixtures.js`; render `DriveCard` with `createElement`).
    - `it('TC-R1-62-03 the eligibility badge of each overall result', ...)`: `driveItem('wbp_cons_2024', { eligibility: { overall, missingSections, rules } })` for (a) `eligible`; (b) `not_eligible` (with `canStart: false`); (c) `unknown`; (d) `profile_incomplete` (`rules: []`, `fee: null`, `canStart: false`); each in `en` and `bn`. The article has exactly 1 `.rb-badge`; it is inside `p.rb-drive-badge`, and that `p` is the `nextElementSibling` of the `h2`. `en` texts: `You can apply`, `You cannot apply`, `Checked in the application form`, `Complete your profile`. `bn`: `t('bn', 'drives.badge.<overall>')`, with no `[A-Za-z]`. The badge has 1 `svg[aria-hidden="true"]` as its first child and a text node after it. The 4 class names `rb-badge-success`, `rb-badge-danger`, `rb-badge-info`, `rb-badge-warning` are 4 different values in the order (a) to (d). (a) to (c): `.rb-checks` exists after the badge (`compareDocumentPosition`); (d): `.rb-checks` is `null`. The article has the classes `rb-card`, `rb-compact`, `rb-drive-card`. The markup does not contain `not_eligible`, `profile_incomplete` or `style=`.
    - `it('TC-R1-62-07 upcoming, zero-fee and no-fee cards', ...)`: (a) `window: 'upcoming'`, `canStart: false`: `.rb-deadline` is `t('en', 'drives.opensOn', { date: formatDateTime(item.opensAt, 'en') })`; no link `Start application`. (b) `fee: { onlinePaise: 0 }`: the text has `t('en', 'drives.noFee')` and `Last date to apply: `, and no `₹`. (c) `fee: null`: no text `Fee for your category` and no `No fee`. In (a) to (c): 1 `h2`, 1 `.rb-id` with the advertisement number, 1 `.rb-badge`.
    - `it('TC-R1-62-06 (unit) the notice is before the grid and outside it', ...)`: `DrivesScreen` with 2 items of (d): `.rb-notice-warning` has count 1, is not inside `.rb-drive-grid`, and comes before it; `.rb-drive-grid` has 2 `article` children. With `drives` `[]`: no `.rb-drive-grid`, the text of `drives.empty`.
    - `it('TC-R1-62-36 (unit) the title of the Advertisements page', ...)`: `drivesMetadata('en').title` is `Advertisements – WBPRB`; `drivesMetadata('bn').title` is `${t('bn', 'drives.title')} – WBPRB`.
  - `apps/portal/test/screens-static.test.ts` (node; the list `FILES` of the source files that R1-62 makes or changes: `components/drives/*.tsx`, `components/account/AccountFrame.tsx`, `components/dashboard/*.tsx`, `lib/dashboard-paths.ts`, `app/dashboard/page.tsx`, `app/bn/dashboard/page.tsx`, `app/not-found.tsx`; a file that does not exist yet is left out, and the test asserts that `components/drives/DriveCard.tsx` is in the list).
    - `it('TC-R1-62-37 (static) no new text is a literal string in a TSX file', ...)`: no line of a file matches `/>[^<>{}=()]*[A-Za-z]{3,}[^<>{}=()]*<\//` (a text before a closing tag).
    - `it('TC-R1-62-38 (static) the changed screen files have no console call and no inline style', ...)`: no file matches `/\bconsole\./` or `/\bstyle=/`.
  - `drives-layout.spec.ts`:
    - `test('TC-R1-62-01 2 columns of cards at 1280 px', ...)`: `P1`, `V1280`, `/drives`. 1 `h1` `Advertisements`. 3 `main article`; the `h2` texts are the names of `CARDS`. Boxes: card 1 and card 2 have the same `top` (1 px) and card 2 `left` > card 1 `right`; card 3 `top` ≥ card 1 `bottom` and card 3 `left` = card 1 `left`. The 2 widths are equal (1 px), and `2 x width + column gap` = the content width of `main` (1 px; read the gap from the computed `column-gap` of `.rb-drive-grid`). For each card: the `h2`, the `.rb-id` with the number of `CARDS`, exactly 1 `.rb-badge` with `You can apply`, and the link `Start application` whose accessible name ends with the post name are inside the card box. Card 2 contains `Fee for your category: ₹170`. Card 1 `.rb-deadline` is `Last date to apply and pay: 29 March 2024, 11:59 pm`. Each card matches `.rb-portal .rb-compact`. `scrollWidth` is `1280`.
    - `test('TC-R1-62-02 1 column on a phone; the boundary 767 and 768 px', ...)`: `V768`: `columnsOf(grid)` is 2. `V767` and `V390`: 1 column; each card width = the content width of `main` (1 px); the card tops increase. `V390`: each link `Start application` is ≥ 44 x 44 px and as wide as the content box of its `.rb-card-foot` (1 px); `scrollWidth` is `390`; `cutTexts(page, 'article h2, article .rb-badge, article a, article .rb-id, article .rb-deadline')` is `[]`.
    - `test('TC-R1-62-04 compact sizes on /drives', ...)`: card 2. `en` `V1280`: `font-size` of the article `14px`; each of the 4 paddings of `.rb-card-body` is ≥ 12 and ≤ 16 px; the `h2` font size < the `h1` font size. `en` `V390`: `16px`; the left padding of `.rb-card-body` is `12px`. `/bn/drives` `V1280`: `15px`; `V390`: `17px`. At `V1280`, `smallTargets(page, 24)` is `[]`.
    - `test('TC-R1-62-05 a candidate who cannot apply', ...)`: `P2`, `V1280`. 3 cards, `columnsOf(grid)` 2. Each card: the badge `You cannot apply`, the text `You cannot apply to this advertisement.`, the link `Edit profile` with `href="/profile"`, and the row of `.rb-checks` with `State of domicile` and `Does not meet the rule`. 0 links `Start application`. `body.innerText` has no `domicile_ur`, `"36"`, `does_not_meet` or `not_eligible`.
    - `test('TC-R1-62-06 a profile that is not complete', ...)`: `{ ...P1, sections: ['personal'] }`, `V1280`. The notice (with `Your profile is not complete`, `Address`, `Education`, `Language` and a link with `href="/profile"`) comes before the first card and is as wide as the content box of `main` (1 px). 3 cards in 2 columns, each with the badge `Complete your profile` and a `.rb-deadline` that contains `Last date to apply and pay`. `.rb-checks` has count 0; 0 links `Start application`.
    - `test('TC-R1-62-08 no drive: the empty state in the frame', ...)`: clock `T3`. 1 `h1` `Advertisements`; the text of `drives.empty` and of `drives.intro`; `main article` has count 0; 1 `banner`, 1 `contentinfo`.
    - `test('TC-R1-62-09 Bengali cards', ...)`: `/bn/drives` at (a) `V1280` size 100, (b) `V1280` size 120, (c) `V390` size 100. The `h1` is `t('bn', 'drives.title')`. Card 2: the `h2` `পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪`; `.rb-id` `CONLADYCON24`; the fee line and `.rb-deadline` have no `[0-9]`. Each badge text is `t('bn', 'drives.badge.eligible')`. `cutTexts` of the selector of TC-R1-62-02 is `[]`. In each card, the boxes of the `h2`, the badge, the fee line and the deadline do not overlap. `findReflowProblems(width)` is `[]`.
    - `test('TC-R1-62-10 with A+ the grid does not cut a text', ...)`: size 120, `/drives` at `V1280`, `V1024`, `V768`. `cutTexts` is `[]`; `findReflowProblems(width)` is `[]`; `scrollWidth` = the width. `columnsOf(grid)` is 2 at `V1280` and 1 or 2 at `V1024` and `V768`.
  - `layout-guard.spec.ts`: change X7 (`expect(drivesPage.compactCount).toBe(3)`); name the change in a comment with `TC-R1-62-31`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/drive-card.test.ts test/screens-static.test.ts`
      Expected: TC-R1-62-03, -07 (badge count), -06 (unit), -36 (unit) FAIL (no `.rb-badge`, no `.rb-drive-grid`, `drivesMetadata` is not exported). The 2 static tests pass at once (guard).
      Run (after a build): `... --project=profile e2e/profile/screens/drives-layout.spec.ts e2e/profile/drives/layout-guard.spec.ts`
      Expected: TC-R1-62-01, -02, -04, -05, -06, -09 FAIL (1 column, no badge, body `16px`); TC-R1-59-45 FAIL (`compactCount` is `0`). TC-R1-62-08 and TC-R1-62-10 can pass: name each one that passes as a guard test.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-62-01 to TC-R1-62-07, TC-R1-62-09, TC-R1-62-31, TC-R1-62-36 (unit); test(guard): the tests that pass"`
- [ ] **Step 4: Write the code** (`DriveCard.tsx`, `DrivesScreen.tsx`, the 2 page files).
- [ ] **Step 5: Record the `drives` part of the baseline (TC-R1-62-31).** Build. `R1_59_RECORD=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=profile e2e/profile/drives/layout-guard.spec.ts -g "TC-R1-59-45"`, then the same without the variable — PASS. `git diff -- apps/portal/e2e/profile/baseline/r1-59-sizes.json` shows changed lines only inside the object `"drives"`; if a line of `"profile"` changed, stop and report it. Write the old and the new `drives` values into the PR notes.
- [ ] **Step 6: Run.** `pnpm --filter portal test` — PASS (`drives-screen.test.ts`, `drives-source.test.ts` and `zero-fee-screen.test.ts` pass with no change beyond X3). `drives-layout.spec.ts`, `e2e/profile/drives/list.spec.ts`, `bengali.spec.ts`, `mobile.spec.ts`, `layout-guard.spec.ts` — PASS. If TC-R1-62-10 or TC-R1-62-09 shows a cut text, give the failing assertion and the measured value to the lead agent for a CSS repair (see "Task order").
- [ ] **Step 7: Commit.** `git commit -m "feat(portal): Advertisements list in layout A: 2 columns of compact cards with the eligibility badge"`

---

### Task 5: Account screens in 1 card of `30rem`

Depends on Task 3.

**Files:**

- Create: `apps/portal/components/account/AccountFrame.tsx`, `apps/portal/test/account-frame.test.ts`, `apps/portal/e2e/account/layout-card.spec.ts`
- Modify (markup only): `apps/portal/components/account/LogInForm.tsx`, `LogOutForm.tsx`, `ResetFlow.tsx`, `SignUpFlow.tsx`, `sign-up-page.tsx`, `contact-page.tsx`
- Modify (X9): `apps/portal/test/account-pages.test.ts` (the helper `partsOf` only)

**Interfaces:**

```tsx
// components/account/AccountFrame.tsx (no 'use client': a server page and a client flow use it)
/**
 * The frame of an account screen (revamp §6.5): 1 centred column of 30rem with the head (the h1
 * and what comes before it) and 1 card with the content. The card is not `rb-compact` (P6).
 */
export function AccountFrame(props: { head: ReactNode; children: ReactNode }): ReactElement;
// <div className="rb-account">{head}<div className="rb-account-card">{children}</div></div>
```

What goes where (the order of the elements inside `head` and inside the card is the order of `main`; no element is added or removed; no prop, state, handler or text changes):

| Screen           | `head`                           | Card                                                                                                                  |
| ---------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `LogInForm`      | `NoScriptNotice`, `PageHeader`   | the line with the link `Sign up`, `StatusLine`, `FormAlert`, the `form`, the link `Forgot your password?`, `HelpLine` |
| `LogOutForm`     | `NoScriptNotice`, `PageHeader`   | `FormAlert`, the text, the `form`                                                                                     |
| `ResetFlow`      | `PageHeader`                     | each element after it                                                                                                 |
| `SignUpFlow`     | `PageHeader`                     | the lead line, `ApplicationStepper`, `NoScriptNotice`, the step sections                                              |
| `signUpDonePage` | `Notice` (success), `PageHeader` | the registration number (`Identifier`), the name, the text, the `Button`                                              |
| `contactPage`    | `PageHeader`                     | `ContactChangeFlow`. `SessionWarning` stays after the `AccountFrame`                                                  |

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/account-frame.test.ts` (jsdom):
    - `it('TC-R1-62-13 (unit) AccountFrame puts the head before 1 card', ...)`: render `AccountFrame` with `head` `<h1>T</h1>` and a child `<form><input name="a" /></form>`: the root is `div.rb-account`; its children are the `h1`, then `div.rb-account-card`; the `form` is inside the card; no element has the class `rb-compact`; no `style` attribute.
    - `it('TC-R1-62-16 (unit) the log-in errors show inside the card', ...)`: render `LogInForm` (`lang` `en`, `target` `/profile`, `helpline` `''`; the mocks of `account-log-in.test.ts`); wait until the button is enabled; `fireEvent.submit` of the form with 2 empty fields: `.rb-errsum` is inside `.rb-account-card` and before `#login` (`compareDocumentPosition`); the mock of `logIn` has 0 calls. The `h1` is inside `.rb-account` and outside `.rb-account-card`.
  - `apps/portal/test/account-pages.test.ts`: change X9.
  - `apps/portal/e2e/account/layout-card.spec.ts` (import `test`, `expect`, `N1` from `./support`; `A1`, `ORIGIN` from `../profile/world`; helpers `card(page)` = `page.locator('main .rb-account-card')`, `boxOf`; pages `OPEN` = `/log-in`, `/sign-up`, `/reset-password`; `SESSION` = `/sign-up/done`, `/log-out`, `/account/change-email`, `/account/change-mobile`, opened after `world.seedAccount(A1)` and `world.logIn(page, A1)`):
    - `test('TC-R1-62-12 log-in in 1 card of 480 px', ...)`: no session, `V1280`, `/log-in`. 1 `banner`; `.rb-bar` is 56 px high and `.rb-wave` is 16 px high; the `banner` has 0 `nav` named `Main`. 1 `contentinfo` with 2 `.rb-footer-row`. In `main`: 1 `h1`; 1 `.rb-account-card` that contains the `form`; the card is 480 px wide; `card.left - main content left` = `main content right - card.right` (1 px). The fields `Mobile number or registration number` and `Password` and the button `Log in` are inside the card; the `left` of each field element (`.rb-field`) is the content `left` of the card (0.5 px); the 2 fields have different `top` values. The link `Forgot your password?` and the helpline text are inside the card.
    - `test('TC-R1-62-13 each account page in the card, desktop and phone', ...)` (timeout 180 s): each page of `OPEN` and `SESSION`, in `en` and `bn`, at `V1280` then `V390`. 1 `h1`, 1 `banner`, 1 `main#main`, 1 `contentinfo`, 1 `.rb-account-card`. Each visible `input`, `select`, `button` and `a.rb-btn` of `main` is inside the card. `V1280`: the card is 480 px wide and centred; no 2 visible `.rb-field` elements of the card have the same `top`. `V390`: the card is 358 px wide; its 4 paddings are `12px`; each visible text input is ≥ 44 px high; `scrollWidth` is `390`. `/sign-up`: the `nav` or list of the 3 steps (the element with the accessible name of `account.signUp.steps`) and the field `name` are inside the card. `/sign-up/done`: the card has `.rb-id` with the registration number of the seeded account (`account.registrationNo`, `WBPRB26R0000001` for the first account).
    - `test('TC-R1-62-14 the card with A+ and at 320 px', ...)` (timeout 180 s): size 120, the same pages and languages. `V1280`: the card is 576 px wide; `cutTexts`-style check (write the helper in the spec: `scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1`) of `main .rb-label, main .rb-hint, main button, main .rb-otp input` is `[]`. `V320`: the card is as wide as the content box of `main`; `findReflowProblems(320)` is `[]`; `scrollWidth` is `320`. On `/reset-password` at `V320`: fill the log-in field with the mobile number of `A1` (seeded), click the send button of the code step, wait for the 6 `.rb-otp input`; each box has `left` ≥ 0 and `right` ≤ 320 and is not cut.
    - `test('TC-R1-62-16 error summary in the card; focus after an error', ...)`: no session, `/log-in`, at `V1280` and `V390`. Collect the `POST` requests to `/candidate/v1/session`. Wait until `Log in` is enabled; click it with the 2 fields empty. `.rb-errsum` is inside the card, before the first field, and is focused. At `V1280` the card is still 480 px wide. Click each summary link: its field is focused. 0 `POST`. `toHaveTitle(/^Error: /)`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/account-frame.test.ts test/account-pages.test.ts`
      Expected: FAIL. `../components/account/AccountFrame.js` is not found.
      Run (after a build): `... --project=account e2e/account/layout-card.spec.ts`
      Expected: FAIL. `main .rb-account-card` has count 0.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-62-12, TC-R1-62-13, TC-R1-62-14, TC-R1-62-16"`
- [ ] **Step 4: Write the code** (`AccountFrame.tsx` and the 6 files of the table).
- [ ] **Step 5: Run (TC-R1-62-15).** `pnpm --filter portal test` — PASS (each `account-*.test.ts` passes; only `partsOf` changed). Build; `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=account` — PASS, all specs. Then:
  - `git diff --stat main -- apps/portal/e2e/account/ ':!apps/portal/e2e/account/layout-card.spec.ts'` gives no line. If an existing account spec must change a selector of the frame, stop, report the line to the lead agent, and add a row to "Changed existing tests" with `TC-R1-62-15`.
  - `git diff --stat main -- apps/portal/i18n/` gives no line.
  - The run shows as passed: TC-R1-44-32, TC-R1-44-51, TC-R1-44-61, TC-R1-44-72, TC-R1-44-79 (3 themes), TC-R1-44-80, TC-R1-44-82.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): account screens in 1 card of 30rem (R1-62)"`

---

### Task 6: Dashboard frame, the current menu item, Admit cards

Depends on Task 3. The e2e part of TC-R1-62-11 and TC-R1-62-20 needs the drives list of `main` or of Task 4 (3 cards in both).

**Files:**

- Create: `apps/portal/components/dashboard/DashboardScreen.tsx`, `apps/portal/lib/dashboard-paths.ts`, `apps/portal/app/dashboard/page.tsx`, `apps/portal/app/bn/dashboard/page.tsx`, `apps/portal/test/dashboard-screen.test.ts`, `apps/portal/e2e/profile/screens/dashboard.spec.ts`
- Modify: `apps/portal/lib/shell-context.ts`, `apps/portal/proxy.ts`, `apps/ui-gallery/proxy.ts` (the same bytes), `apps/portal/app/not-found.tsx`
- Test: `apps/portal/test/shell-context.test.ts`, `apps/portal/test/proxy-no-store.test.ts`

**Interfaces:**

```ts
// lib/dashboard-paths.ts
/** `/log-in?returnTo=%2Fdashboard`, `/bn/log-in?returnTo=%2Fbn%2Fdashboard`. */
export function dashboardLogInHref(lang: Lang): string;

// components/dashboard/DashboardScreen.tsx (no 'use client')
/** The page /dashboard or /bn/dashboard. No session: redirect(dashboardLogInHref(lang)). */
export async function dashboardPage(lang: Lang): Promise<ReactElement>;
/** The h1, the lead line and the 4 destinations. It reads no data and makes no request. */
export function DashboardScreen(props: { lang: Lang }): ReactElement;
/** { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' } */
export function dashboardMetadata(lang: Lang): Metadata;

// lib/shell-context.ts
/** home on `/` and `/bn`; applications, dashboard and adverts on their exact page (and under /bn); else undefined. */
export function currentNavOf(path: string): PortalNavKey | undefined;
```

`dashboardPage`: `const loaded = await loadAccount((await cookies()).get(SESSION_COOKIE)?.value); if (loaded.status !== 'ok') redirect(dashboardLogInHref(lang)); return <DashboardScreen lang={lang} />;` (P8). It gives no value of the account to the screen.

Markup of `DashboardScreen`:

```tsx
<>
  <PageHeader title={t(lang, 'nav.dashboard')} lead={t(lang, 'dashboard.lead')} />
  <ul className="rb-dash rb-compact">
    {/* for each of nav.adverts, nav.applications, nav.admit, nav.profile, in this order */}
    <li>
      <a className="rb-dash-card" href={languageHref(PORTAL_ROUTES.adverts, lang)}>
        {t(lang, 'nav.adverts')}
      </a>
    </li>
  </ul>
</>
```

The 2 page files: `export const dynamic = 'force-dynamic';`, `generateMetadata` with `dashboardMetadata`, and the default export that returns `dashboardPage('en')` or `dashboardPage('bn')` (the form of `app/drives/page.tsx`). `proxy.ts`: add `'/dashboard'` as the second entry of `NO_STORE_PAGES` and name the dashboard in the comment above the list; copy the file to `apps/ui-gallery/proxy.ts`. `not-found.tsx`: add `<DocumentTitle parts={[t(lang, 'error.notFoundTitle')]} />` (from `../components/apply/DocumentTitle`) before the `PageHeader`; nothing else changes (L2).

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/dashboard-screen.test.ts` (jsdom; the mocks of `next/headers`, `next/navigation` and `../lib/candidate-api.server.js` as `drives-screen.test.ts`, with `loadAccount` as a mock):
    - `it('TC-R1-62-23 the dashboard screen reads no candidate data', ...)`: `vi.stubGlobal('fetch', vi.fn())`; spies on `console.log`, `info`, `warn`, `error`, `debug`. Render `DashboardScreen` in `en`, then `bn`. 1 `h1` (`Dashboard`, `ড্যাশবোর্ড`). The links of `ul.rb-dash` are, in order, `Advertisements` `/drives`, `My applications` `/applications`, `Admit cards` `/admit-cards`, `Profile` `/profile` (`bn`: the `bn` values of the 4 keys and `/bn` before each path). The `ul` has the class `rb-compact`. The lead text is `t(lang, 'dashboard.lead')`. `fetch` has 0 calls; each console spy has 0 calls. The markup has no `style=`.
    - `it('TC-R1-62-19 (unit) no session goes to the log-in page with the return path', ...)`: `loadAccount` resolves `{ status: 'unauthorized' }`: `dashboardPage('en')` rejects with `redirect /log-in?returnTo=%2Fdashboard`; `dashboardPage('bn')` with `redirect /bn/log-in?returnTo=%2Fbn%2Fdashboard`. With `{ status: 'ok', value: { registrationNumber: 'WBPRB26R0000001' } }`: the element is a `DashboardScreen` with exactly the props `{ lang: 'en' }`. `safeReturnTo('/dashboard', 'en')` is `/dashboard` and `safeReturnTo('/bn/dashboard', 'bn')` is `/bn/dashboard`.
    - `it('TC-R1-62-36 (unit) the title of the dashboard', ...)`: `dashboardMetadata('en')` is `{ title: 'Dashboard – WBPRB', robots: 'noindex' }`; `dashboardMetadata('bn').title` is `ড্যাশবোর্ড – WBPRB`.
  - `apps/portal/test/shell-context.test.ts`:
    - `it('TC-R1-62-17 (current), TC-R1-62-11 (current) marks Dashboard and Advertisements on their pages', ...)`: `currentNavOf` gives `dashboard` for `/dashboard`, `/dashboard?x=1`, `/bn/dashboard`; `adverts` for `/drives`, `/drives?x=1`, `/bn/drives`; `undefined` for `/drives/wbp_cons_2024/apply`, `/bn/drives/x/apply`, `/dashboardx`, `/admit-cards`, `/profile`.
  - `apps/portal/test/proxy-no-store.test.ts`:
    - `it('TC-R1-62-19 (proxy) the dashboard shows the name of the session: no-store in each language', ...)`: `cacheOf('/dashboard')` and `cacheOf('/bn/dashboard')` are `no-store`; `cacheOf('/dashboard/x')` and `cacheOf('/dashboards')` are `null`; the text of `apps/ui-gallery/proxy.ts` is equal to the text of `apps/portal/proxy.ts`.
  - `apps/portal/e2e/profile/screens/dashboard.spec.ts` (import `test`, `expect`, `P1`, `T1` from `../applications/applications-world`, so the fixtures `world`, `drives`, `apply`, `apps` exist and the drives are seeded; `beforeEach`: clock `T1`, `V1280`):
    - `test('TC-R1-62-17 /dashboard is a page in the frame', ...)`: `const input = await drives.cand(page, P1)`. `page.goto('/dashboard')`: the response status is `200`. `toHaveTitle('Dashboard – WBPRB')`. 1 `h1` `Dashboard`. In the `nav` `Main`, `[aria-current="page"]` has count 1 and the text `Dashboard`. `header .rb-bar-user` contains `ANANYA MONDAL`, and its `.rb-id` matches `/^WBPRB\d{2}R\d{7}$/`. The links of `main ul.rb-dash` have the texts and `href` values of `DESTS` in order; each link matches `.rb-portal .rb-compact *`. `main` does not contain the text of `error.notFoundTitle`. `main article` has count 0 and `main .rb-notice` has count 0 (no deadline notice and no application list). `main` contains `t('en', 'dashboard.lead')`.
    - `test('TC-R1-62-18 /bn/dashboard and the language switch', ...)`: `/bn/dashboard`: status `200`; `html` has `lang="bn"`; the `h1` is `ড্যাশবোর্ড`; the 4 links have the `bn` texts and the `href` values `/bn/drives`, `/bn/applications`, `/bn/admit-cards`, `/bn/profile`. `clickAndLoad(page, header link 'English')`: `toHaveURL(`${ORIGIN}/dashboard`)`. `clickAndLoad(page, header link 'বাংলা')`: `toHaveURL(`${ORIGIN}/bn/dashboard`)`.
    - `test('TC-R1-62-19 no session, another candidate, no cache', ...)`: (a) a context with no cookie: `request.get('/dashboard', { maxRedirects: 0 })` and `/bn/dashboard`: status ≥ 300 and < 400; `location` is `/log-in?returnTo=%2Fdashboard` and `/bn/log-in?returnTo=%2Fbn%2Fdashboard`; the body has no `ANANYA`, no `Reg. no.` and no match of `/WBPRB\d{2}R\d{7}/`. (b) The same context: `/drives` goes to `/log-in?returnTo=%2Fdrives` and `/applications` to `/log-in?returnTo=%2Fapplications`. (c) Context 1 with `drives.cand(page1, P1)`; context 2 with `drives.cand(page2, { ...P1, name: 'RAHUL DAS' })`; each opens `/dashboard`: page 1 contains `ANANYA MONDAL` and not `RAHUL`; page 2 contains `RAHUL DAS` and not `ANANYA`. (d) `page1.request.get('/dashboard')` and `/bn/dashboard`: status `200` and the header `cache-control` contains `no-store`.
    - `test('TC-R1-62-20 each dashboard link opens its page', ...)`: `drives.cand(page, P1)`; for each entry of `DESTS`: open `/dashboard`, `loaded(page)`, `clickUntil(page, main link, ORIGIN + path)`. `/drives`: 3 `main article`. `/applications`: the `h2` of `applications.empty.title`. `/admit-cards`: the `h1` of `error.notFoundTitle`. `/profile`: 1 `h1`. On each page the `nav` `Main` has the links `Dashboard`, `My applications` and `Admit cards`.
    - `test('TC-R1-62-11 /drives from the menu and from the dashboard', ...)`: `drives.cand(page, P1)`; open `/dashboard`; `clickUntil` on the link `Advertisements` of the `nav` `Main`: URL `/drives`, 3 cards. `page.goBack()`; `clickUntil` on the link `Advertisements` of `main`: URL `/drives`, 3 cards. On `/drives`, `[aria-current="page"]` in the `nav` `Main` has count 1 and the text `Advertisements`. The links of the `nav` `Main` are `Dashboard`, `Advertisements`, `My applications`, `Admit cards`, `Profile` in this order.
    - `test('TC-R1-62-21 Admit cards: the frame with no technical detail', ...)`: `drives.cand(page, P1)`; at `V1280` and `V390`, `/admit-cards` and `/bn/admit-cards`: the response status is `404`; 1 `banner` that contains `ANANYA MONDAL` (at `V390` after `openMenu`); 1 `h1` with `t(lang, 'error.notFoundTitle')`; 1 `contentinfo`; a link with the text of `error.home` and the `href` `/` (`/bn`); `body.innerText` has no `404`, `Not Found`, `stack` or `NEXT_`. (This is option (a) of owner question OQ3.)
    - `test('TC-R1-62-22 dashboard on a phone', ...)`: `V390`, `en` and `bn`. `columnsOf(main ul.rb-dash)` is 1; each of the 4 links is ≥ 44 x 44 px; `scrollWidth` is `390`. `openMenu(page, t(lang, 'shell.menu'))`: in the open menu, `[aria-current="page"]` has the text of `nav.dashboard`.
    - `test('TC-R1-62-26 W7: the menu is closed after a navigation', ...)`: `V390`, `/dashboard`; `openMenu(page)`; click `Advertisements` in the menu; `toHaveURL(`${ORIGIN}/drives`)`; `loaded(page)`; the button `Menu` has `aria-expanded="false"`; the link `Dashboard` of the `nav` `Main` is not visible; `inFirstScreen(page, first main article h2)` is `true`.
- [ ] **Step 2: Run and see the failure.**
      Run: `pnpm --filter portal exec vitest run test/dashboard-screen.test.ts test/shell-context.test.ts test/proxy-no-store.test.ts`
      Expected: FAIL. The module `../components/dashboard/DashboardScreen.js` is not found; `currentNavOf('/dashboard')` is `undefined`; `cacheOf('/dashboard')` is `null`.
      Run (after a build): `... --project=profile e2e/profile/screens/dashboard.spec.ts`
      Expected: TC-R1-62-17, -18, -19 (a) (c) (d), -20, -11, -22, -26 FAIL (`/dashboard` has status `404`). TC-R1-62-19 (b) passes. TC-R1-62-21 passes at once (the behaviour of `main`): name it as a guard test.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-62-11, TC-R1-62-17 to TC-R1-62-20, TC-R1-62-22, TC-R1-62-23, TC-R1-62-26; test(guard): TC-R1-62-21"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter portal test` — PASS (X10 and X11: no change of the 2 older tests). `pnpm --filter ui-gallery exec vitest run test/csp-copy.test.ts` — PASS. Build; `dashboard.spec.ts`, `e2e/profile/drives/list.spec.ts` (TC-R1-13-34 opens `/dashboard` first) and `e2e/profile/applications/list.spec.ts` (TC-R1-23-31) — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): dashboard frame at /dashboard; the menu marks Dashboard and Advertisements (R1-62)"`

---

### Task 7: W7 and W8 on each changed screen; accessibility, targets, titles, logs

After Tasks 2, 4, 5 and 6. These tests check the result of the earlier tasks. Write them, run them, and repair each failure with the minimum change (CSS in `portal.css` under the rules of "Global Constraints", or markup of a file of Tasks 4 to 6). A test that passes at once is a guard test.

**Files:**

- Create: `apps/portal/e2e/profile/screens/frame-defects.spec.ts`, `apps/portal/e2e/profile/screens/screens-a11y.spec.ts`
- Modify (only if a test fails): `packages/ui/src/styles/portal.css` (with a test in `packages/ui/test/portal-scope.test.ts` first), files of Tasks 4 to 6

Pages of this task (the fixtures of `../applications/applications-world`; clock `T1` if not given): `DRIVES` (`P1`, `/drives`); `DRIVES2` (`P2`); `DRIVES_I` (`{ ...P1, sections: ['personal'] }`); `DRIVES_EMPTY` (`P1`, clock `T3`); `DASH` (`/dashboard`); `ADMIT` (`/admit-cards`); `APPS3` (`withRows(page, drives, apps, P1)`, `/applications`); `APPS0` (`P1`, `/applications`, no row); `OPEN` and `SESSION` = `ACCOUNT_OPEN` and `ACCOUNT_SESSION` of `screens-world.ts` (the pages of `OPEN` in a context with no cookie). `SHORT` = `OPEN`, `SESSION`, `DASH`, `APPS0`, `DRIVES_EMPTY`, `ADMIT`.

- [ ] **Step 1: Write the tests.**
  - `frame-defects.spec.ts`:
    - `test('TC-R1-62-25 W7: the content starts in the first screen on a phone', ...)` (timeout 300 s): `V390`, `en` and `bn`, sizes `100` and `120`; pages `DRIVES`, `DASH`, `APPS3`, `OPEN`, `SESSION`. With the menu closed and `window.scrollTo(0, 0)`: the `banner` bottom is ≤ 72 px at size 100 and ≤ 86.4 px at size 120, and ≤ 211 px; the `h1` bottom is ≤ 844 and its top is ≤ 422; the first of `main .rb-account-card`, `main article`, `main ul.rb-dash a` has its `top` < 844. `DRIVES`: `inFirstScreen` of the `h2` of card 1. `OPEN`, `/account/change-email` and `/account/change-mobile`: `inFirstScreen` of the first visible `input` of the card. `/sign-up/done` and `/log-out`: `inFirstScreen` of the first `a.rb-btn` or `button` of the card.
    - `test('TC-R1-62-27 W8: no empty band under the footer on each short page', ...)` (timeout 600 s; use `test.step` for each page): each page of `SHORT`, `en` and `bn`, at `T1280` and `T390`, sizes `90`, `100`, `120` (a new context for each viewport, with `setDisplayCookies(context, { size }, ORIGIN)`). After `loaded(page)`: `bottomOf(page)`: `footerBottom` = `innerHeight` (0.5 px); `scrollHeight` = `innerHeight`; `inFooter` is `true`; `footerTop` ≥ `mainBottom - 0.5`. Use `expect.soft` with a label `page lang width size`. If a page is not short at a size (its content is higher than the screen), do not change the screen height by hand: report the page and the measured heights to the lead agent.
    - `test('TC-R1-62-28 W8: a long page keeps its footer after the content', ...)`: `DRIVES` and `APPS3` at `V390`, sizes `100` and `120`: the footer `position` is not `fixed` or `sticky`; `footerTop` ≥ `mainBottom - 0.5`; the box of the last `main article` does not overlap the footer box; after `window.scrollTo(0, document.documentElement.scrollHeight)` the last `main article` is in the viewport.
    - `test('TC-R1-62-24 My applications keeps its content in the frame', ...)`: `APPS3` at `V390`: 3 `main article` with the `h2` texts of TC-R1-23-31; the `banner` bottom is ≤ 72 px; `inFirstScreen` of the `h1`; the long-page checks of TC-R1-62-28 hold. (The file compare of this test case is a command of Task 8.)
  - `screens-a11y.spec.ts`:
    - `test('TC-R1-62-32 axe in Standard, Dark and High contrast', ...)` (timeout 600 s): pages `DRIVES`, `DRIVES2`, `DRIVES_I`, `DRIVES_EMPTY`, `DASH`, `ADMIT`; each theme of `THEMES`; `en` and `bn`; at `V1280`, and at `V390` after `openMenu`. `expect.soft(await axeViolations(page), label).toEqual([])`. Each page: 1 `h1`, 1 `main#main`, 1 `banner`, 1 `contentinfo`; the heading levels of `main` in DOM order never go up by more than 1. On `DRIVES`, `DRIVES2`, `DRIVES_I` and a 4th account whose result is `unknown` on 1 card (`P3` of `drives-world.ts` at clock `T2`: the first card), for each theme: the badge of each tone has `contrastRatio(color, backgroundOf(badge))` ≥ 4.5 (≥ 7 in `contrast`); `contrastRatio` is from `@prb/ui/testing`.
    - `test('TC-R1-62-33 320 px with A+: no content lost', ...)`: size 120, `V320`, `en` and `bn`; `DRIVES`, `DRIVES2`, `DASH`, `ADMIT`. `findReflowProblems(320)` is `[]` with the menu closed, and again after `openMenu`; `scrollWidth` is `320`; `cutTexts(page, 'h1, h2, .rb-badge, .rb-id, article a, .rb-dash-card, .rb-deadline')` is `[]`; on `DRIVES` the `.rb-id` with `KPCONSLADYCONS24` has `right` ≤ the `right` of its card.
    - `test('TC-R1-62-34 keyboard order and focus', ...)`: focus `a.rb-skip`, press `Enter`, then `Tab` until the focus leaves `main` (at most 40 times); record each focused element of `main`. (a) `DASH` `V1280`: the 4 links of `DESTS` in order. (b) `DRIVES` `V1280` and (c) `DRIVES` `V390`: the focused elements of card 1 come before those of card 2, and those of card 2 before those of card 3; in each card the link `Start application` is last. (d) `/log-in` (no session) `V1280`: the order starts with the link `Sign up`, the field `Mobile number or registration number`, the field `Password`, the button `Log in`, the link `Forgot your password?`. In each case each focused element has `outline-width` `3px` and `outline-style` `solid`, and a visible box larger than 0 x 0.
    - `test('TC-R1-62-35 touch targets on a phone, click targets on a desktop', ...)`: `DRIVES`, `DRIVES2`, `DASH`, `OPEN`, `SESSION`; `en` and `bn`. `V1280`: `smallTargets(page, 24)` is `[]`. `V390`: `smallTargets(page, 44)` is `[]`, and each visible text input of `main` is ≥ 44 px high.
    - `test('TC-R1-62-36 one h1 and the title on each changed page', ...)`: the pages of TC-R1-62-32 and `OPEN`, `SESSION`; `en` and `bn`. Exactly 1 `h1`, inside `main`; no heading level is skipped; the title matches `/ – WBPRB$/`. The title starts with the text of the `h1` on each page but `/sign-up` and `/sign-up/done`; there the title is `pageTitle([account.signUp.step1, account.signUp.title])` and `pageTitle([account.done.title])` (the R1-44 values; see "Design conflicts", point 1). `/dashboard`: `Dashboard – WBPRB`; `/bn/dashboard`: `ড্যাশবোর্ড – WBPRB`; `/drives`: `Advertisements – WBPRB`; `/admit-cards`: `Page not found – WBPRB`.
    - `test('TC-R1-62-38 no candidate value in a log; no third-party request', ...)`: `page.on('console')`, `page.on('pageerror')` and `page.on('request')` from the start. `const input = await drives.cand(page, P1)`; read the registration number from `header .rb-bar-user .rb-id` after the first page. Open `/dashboard`, `/drives`, `/bn/drives`, `/applications`, `/admit-cards`. Then log out on `/log-out` (click `Log out` in the card) and log in again on `/log-in` with `input.mobile` and `input.password`. No console text and no page error contains `ANANYA`, `1995-06-15`, `input.mobile`, `input.email` or the registration number. `accountWorld(connections).logs()` (of `../../account/support`; the fixture `connections` of `../fixtures`): the text written after the start of the test (keep the length of the text before the test) has none of the 5 values; use `expectNotInText`-style whole-word checks for the mobile number. The origin of each request URL is `ORIGIN`; no URL contains `fonts.googleapis.com` or `fonts.gstatic.com`.
- [ ] **Step 2: Run.** Build; `... --project=profile e2e/profile/screens/frame-defects.spec.ts e2e/profile/screens/screens-a11y.spec.ts`. Write down each failure with its measured value.
- [ ] **Step 3: Commit the tests.** If a test fails: `git commit -m "test(red): TC-R1-62-<nn>, ...; test(guard): TC-R1-62-<nn>, ..."` (name the failing ones and the passing ones). If all pass: `git commit -m "test(guard): TC-R1-62-24, -25, -27, -28, -32 to -36, -38"`.
- [ ] **Step 4: Repair each failure** with the minimum change. For a CSS repair, add its rule test to `packages/ui/test/portal-scope.test.ts` first. Do not change a density token, the header or the footer markup of R1-58, or a file of L1. Run `pnpm --filter @prb/ui test`, `pnpm --filter portal test` and all specs of `e2e/profile/screens/`.
- [ ] **Step 5: Commit** (if there is a repair). `git commit -m "fix(portal): <the repair> (TC-R1-62-<nn>)"`

---

### Task 8: Screenshots, full run, documents, roadmap and the PR body

**Files:**

- Create: `apps/portal/e2e/profile/screens/screens-shots.spec.ts`, `docs/ux/screens/r1-62/README.md`, the PNG files of `docs/ux/screens/r1-62/`
- Modify: `docs/ux/README.md`, `ROADMAP.md`

Screenshots (the form of `e2e/profile/drives/layout-screens.spec.ts`: a normal test with no `skip`; it writes a PNG only when `R1_62_SCREENS` is `1`; viewport 1280 x 800 or 390 x 844, device scale factor 2; synthetic accounts):

| Files                                                                                                                       | Page                                        | Widths    | Theme    | Language         |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | --------- | -------- | ---------------- |
| `drives-light-<desktop\|phone>.png`, `drives-dark-desktop.png`, `drives-contrast-desktop.png`                               | `/drives` (`P1`)                            | 1280, 390 | as named | English          |
| `drives-cannot-light-desktop.png`                                                                                           | `/drives` (`P2`)                            | 1280      | light    | English          |
| `drives-bn-light-desktop.png`                                                                                               | `/bn/drives` (`P1`)                         | 1280      | light    | Bengali          |
| `dashboard-light-<desktop\|phone>.png`, `dashboard-bn-light-phone.png`                                                      | `/dashboard`                                | 1280, 390 | light    | English, Bengali |
| `log-in-light-<desktop\|phone>.png`                                                                                         | `/log-in`                                   | 1280, 390 | light    | English          |
| `sign-up-light-<desktop\|phone>.png`                                                                                        | `/sign-up` step 1                           | 1280, 390 | light    | English          |
| `reset-light-desktop.png`, `log-out-light-desktop.png`, `sign-up-done-light-desktop.png`, `change-mobile-light-desktop.png` | the account page                            | 1280      | light    | English          |
| `applications-light-<desktop\|phone>.png`                                                                                   | `/applications` (3 rows)                    | 1280, 390 | light    | English          |
| `admit-cards-light-desktop.png`                                                                                             | `/admit-cards`                              | 1280      | light    | English          |
| `start-category-light-<desktop\|phone>.png`                                                                                 | start page of `wbp_cons_2024` (`P1`, R1-67) | 1280, 390 | light    | English          |

- [ ] **Step 1: Write the spec.** `test('TC-R1-62-32 (screens) each page of the screenshots opens', ...)` (timeout 300 s): for each row, a new context (`browser.newContext({ viewport, deviceScaleFactor: 2, baseURL: ORIGIN })`), `world.logIn` where the page needs a session, the theme cookie, `page.goto`, `await expect(page.getByRole('heading', { level: 1 })).toBeVisible()`, `document.fonts.ready`, `expect.poll(() => document.getAnimations().length).toBe(0)`, and with `R1_62_SCREENS=1`: `page.screenshot({ path, fullPage: true })`.
- [ ] **Step 2: Run.** Build; `R1_62_SCREENS=1 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test --project=profile e2e/profile/screens/screens-shots.spec.ts` — PASS; 22 files exist. Run it again without the variable — PASS; no file changes.
- [ ] **Step 3: Look at each picture.** Check: no cut text, no overlap, 2 equal columns on the desktop list, the badge under the post name, the account card centred, no band under the footer. A defect is a finding: write a failing assertion in the spec of its task first, then repair it.
- [ ] **Step 4: Documents.** `docs/ux/screens/r1-62/README.md` in the form of `docs/ux/screens/r1-59/README.md`. In `docs/ux/README.md` §5.2, in the note "Changed on 2026-12-12 (owner decision D1)", replace `It stays in use for the profile until R1-62 moves it.` by `It stays in use for the profile until the follow-up item after R1-61 moves it. The Advertisements list, the account screens and the dashboard frame use layout A from R1-62.` Run `pnpm --filter @prb/ui exec vitest run test/docs-r1-58.test.ts` — PASS. The items add no command, no setting and no operation: the README of the repository and the runbook do not change.
- [ ] **Step 5: Static checks.** `pnpm lint && pnpm typecheck && pnpm format:check` — PASS.
- [ ] **Step 6: All unit and integration tests (TC-R1-62-39, TC-R1-67-13).** `pnpm test` (all packages, with coverage) — PASS. The line coverage of `@prb/eligibility`, `@prb/ui`, `portal` and `api` is 80 % or more.
- [ ] **Step 7: All e2e tests.** `pnpm turbo run build --filter=portal`; `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium pnpm --filter portal exec playwright test` (projects `chromium`, `profile`, `account`) — PASS; TC-R1-58-24 and TC-R1-58-44 (b) are in the run. Run also the e2e suites of `apps/ui-gallery` and `apps/console` (the CSS of `@prb/ui` changed) — PASS.
- [ ] **Step 8: The command checks.**
  - TC-R1-62-29: `git diff --name-only main...HEAD -- apps/portal/components/profile apps/portal/components/apply/preview` gives no line.
  - TC-R1-62-24: `git diff --stat main...HEAD -- apps/portal/components/applications apps/portal/e2e/profile/applications` gives no line.
  - TC-R1-62-15: `git diff --stat main...HEAD -- apps/portal/i18n apps/portal/e2e/account ':!apps/portal/e2e/account/layout-card.spec.ts'` gives no line.
  - Lead rules: `git diff --name-only main...HEAD -- .github/workflows/ci.yml 'packages/db' 'drives' 'apps/api/src' packages/ui/src/styles/tokens.css packages/ui/src/styles/recipes.css` gives no line; `git diff --name-only main...HEAD | grep -i migration` gives no line.
  - TC-R1-62-39, TC-R1-67-13: `git diff main...HEAD --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file. `git diff main...HEAD | grep -E '^\+.*\b(test|it|describe)\.(skip|only)\b'` gives no line. `git diff main...HEAD | grep -E '^\+.*waitForTimeout'` gives no line. `git diff main...HEAD -- packages/ui/i18n | grep -E '^-[^-]'` gives no line (add only).
  - Each ID is in a test name: `for n in $(seq -w 1 39); do grep -rqE "TC-R1-62-$n\b" apps/portal/test apps/portal/e2e packages/ui/test || echo "missing 62-$n"; done` prints only `missing 62-15` and `missing 62-39` (commands of this task and of Task 5); `TC-R1-62-29` is found in `portal-scope.test.ts`. `for n in $(seq -w 1 13); do grep -rqE "TC-R1-67-$n\b" apps/portal/test apps/portal/e2e apps/api/test packages/eligibility/test || echo "missing 67-$n"; done` prints only `missing 67-13`.
  - TDD order: `git log --oneline main..HEAD` shows each `test(red)` commit before the code commit of its task.
- [ ] **Step 9: Roadmap.** Set the rows R1-62 and R1-67 of `ROADMAP.md` to `review`; the plan column of both gets `[item plan](docs/superpowers/plans/items/R1-62-other-screens-layout-a.md)`; the PR column gets the PR link when the PR exists. Do not change the item text of the row R1-62 (see "Design conflicts", point 2). Commit: `git commit -m "docs: screenshots of R1-62, ux note, roadmap R1-62 and R1-67 in review"`.
- [ ] **Step 10: PR body.** It has: the scope of both items; the table "Changed existing tests" with old and new values (TC-R1-59-45: the old and the new `drives` part of the baseline; TC-R1-59-01, -02: 3 pairs to 4 pairs); the table "Changes to the test-case files"; "Open questions for the owner" with the words that the lead decisions are not owner approvals; the points of "Design conflicts"; the 5 Bengali drafts of Task 3; the tests that passed at once (guard tests) with their task; the sentence that the profile screens and the preview do not change and that the profile in layout A is a follow-up after R1-61; the pictures.

---

## Coverage table: test case to task

| TC          | Task     | Test file                                                                                            |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------- |
| TC-R1-62-01 | 4        | `screens/drives-layout.spec.ts`                                                                      |
| TC-R1-62-02 | 4 (3)    | `screens/drives-layout.spec.ts`; `packages/ui/test/portal-scope.test.ts` (css)                       |
| TC-R1-62-03 | 4        | `test/drive-card.test.ts`                                                                            |
| TC-R1-62-04 | 4 (3)    | `screens/drives-layout.spec.ts`; `portal-scope.test.ts` (css)                                        |
| TC-R1-62-05 | 4        | `screens/drives-layout.spec.ts`                                                                      |
| TC-R1-62-06 | 4        | `screens/drives-layout.spec.ts`, `test/drive-card.test.ts`                                           |
| TC-R1-62-07 | 4        | `test/drive-card.test.ts`                                                                            |
| TC-R1-62-08 | 4        | `screens/drives-layout.spec.ts` (W8 part: TC-R1-62-27)                                               |
| TC-R1-62-09 | 4        | `screens/drives-layout.spec.ts`                                                                      |
| TC-R1-62-10 | 4        | `screens/drives-layout.spec.ts`                                                                      |
| TC-R1-62-11 | 6        | `screens/dashboard.spec.ts`, `test/shell-context.test.ts`                                            |
| TC-R1-62-12 | 5 (3)    | `e2e/account/layout-card.spec.ts`; `portal-scope.test.ts` (css)                                      |
| TC-R1-62-13 | 5        | `e2e/account/layout-card.spec.ts`, `test/account-frame.test.ts`                                      |
| TC-R1-62-14 | 5        | `e2e/account/layout-card.spec.ts`                                                                    |
| TC-R1-62-15 | 5, 8     | the run of the project `account` and the `git diff` commands                                         |
| TC-R1-62-16 | 5        | `e2e/account/layout-card.spec.ts`, `test/account-frame.test.ts`                                      |
| TC-R1-62-17 | 6        | `screens/dashboard.spec.ts`, `test/shell-context.test.ts`                                            |
| TC-R1-62-18 | 6        | `screens/dashboard.spec.ts`                                                                          |
| TC-R1-62-19 | 6        | `screens/dashboard.spec.ts`, `test/dashboard-screen.test.ts`, `test/proxy-no-store.test.ts`          |
| TC-R1-62-20 | 6        | `screens/dashboard.spec.ts`                                                                          |
| TC-R1-62-21 | 6        | `screens/dashboard.spec.ts`                                                                          |
| TC-R1-62-22 | 6 (3)    | `screens/dashboard.spec.ts`; `portal-scope.test.ts` (css)                                            |
| TC-R1-62-23 | 6        | `test/dashboard-screen.test.ts`                                                                      |
| TC-R1-62-24 | 7, 8     | `screens/frame-defects.spec.ts`; the `git diff` command and the run of `e2e/profile/applications/`   |
| TC-R1-62-25 | 7        | `screens/frame-defects.spec.ts`                                                                      |
| TC-R1-62-26 | 6        | `screens/dashboard.spec.ts`                                                                          |
| TC-R1-62-27 | 7        | `screens/frame-defects.spec.ts`                                                                      |
| TC-R1-62-28 | 7        | `screens/frame-defects.spec.ts`                                                                      |
| TC-R1-62-29 | 3, 8     | `portal-scope.test.ts` (css); the `git diff` command                                                 |
| TC-R1-62-30 | 4        | `screens/drives-layout.spec.ts` (guard, Step 0)                                                      |
| TC-R1-62-31 | 4        | `e2e/profile/drives/layout-guard.spec.ts` (TC-R1-59-45) and its baseline                             |
| TC-R1-62-32 | 7 (8)    | `screens/screens-a11y.spec.ts`; `screens/screens-shots.spec.ts`                                      |
| TC-R1-62-33 | 7        | `screens/screens-a11y.spec.ts`                                                                       |
| TC-R1-62-34 | 7        | `screens/screens-a11y.spec.ts`                                                                       |
| TC-R1-62-35 | 7        | `screens/screens-a11y.spec.ts`                                                                       |
| TC-R1-62-36 | 7 (4, 6) | `screens/screens-a11y.spec.ts`; `test/drive-card.test.ts`, `test/dashboard-screen.test.ts` (unit)    |
| TC-R1-62-37 | 3, 4     | `packages/ui/test/i18n-r1-62.test.ts`; `test/screens-static.test.ts`                                 |
| TC-R1-62-38 | 7, 4     | `screens/screens-a11y.spec.ts`; `test/screens-static.test.ts`                                        |
| TC-R1-62-39 | 8        | the full run; no test file                                                                           |
| TC-R1-67-01 | 1        | `apps/api/test/drive-list-category.test.ts`, `packages/eligibility/test/category-label.unit.test.ts` |
| TC-R1-67-02 | 1        | `apps/api/test/drive-list-category.test.ts`                                                          |
| TC-R1-67-03 | 1        | `category-label.unit.test.ts`, `drive-list-category.test.ts`                                         |
| TC-R1-67-04 | 1        | `category-label.unit.test.ts`                                                                        |
| TC-R1-67-05 | 1        | `category-label.unit.test.ts`, `drive-list-category.test.ts`                                         |
| TC-R1-67-06 | 2        | `apps/portal/test/category-strip.test.ts`, `e2e/profile/drives/category-strip.spec.ts`               |
| TC-R1-67-07 | 1        | `packages/eligibility/test/response.unit.test.ts`                                                    |
| TC-R1-67-08 | 1        | `packages/eligibility/test/response.unit.test.ts`                                                    |
| TC-R1-67-09 | 2        | `e2e/profile/drives/category-strip.spec.ts`                                                          |
| TC-R1-67-10 | 2        | `apps/portal/test/start-category.test.ts`                                                            |
| TC-R1-67-11 | 1        | `apps/api/test/drive-list-category.test.ts`                                                          |
| TC-R1-67-12 | 1, 2     | `apps/api/test/drive-list-category-log.test.ts`; `apps/portal/test/start-category.test.ts`           |
| TC-R1-67-13 | 8        | the full run; no test file                                                                           |

All 39 test cases of R1-62 and all 13 test cases of R1-67 have a task. TC-R1-62-15, TC-R1-62-39 and TC-R1-67-13 are runs and commands, not tests with a name.

## Open questions for the owner (the PR body lists them)

The column "The plan uses" gives the lead decision or the planner decision. It is the recommendation. It is not an owner approval.

| No.  | Question                                                              | Options                                                                                                                                                                                                    | The plan uses                              |
| ---- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| OQ1  | The rule rows on the drive card (Q1 of the R1-62 test cases).         | (a) 1 overall badge and the rule rows under it. (b) Only the badge. (c) The badge and the rows in a closed `details`.                                                                                      | (a), L5.                                   |
| OQ2  | Where the list goes from 1 to 2 columns (Q2).                         | (a) 768 px. (b) 1024 px. (c) 1200 px.                                                                                                                                                                      | (a), L5.                                   |
| OQ3  | `/admit-cards` (Q3).                                                  | (a) No change: the not-found page in the frame; the menu link stays. (b) A minimal page with `Admit cards` and the empty state `You have no admit card yet`. (c) Hide the menu link until the page exists. | (a), L2. The test designer recommends (b). |
| OQ4  | The width of the account card with A+ (Q4).                           | (a) `30rem` (480 px, 576 px with A+). (b) A fixed `480px`.                                                                                                                                                 | (a), L4.                                   |
| OQ5  | A lead text on the minimal dashboard (Q5).                            | (a) 1 line `dashboard.lead`. (b) Only the `h1` and the links.                                                                                                                                              | (a), L3.                                   |
| OQ6  | The page after log-in (Q6).                                           | (a) No change (`/profile`). (b) `/dashboard`.                                                                                                                                                              | (a).                                       |
| OQ7  | The name of the new key (Q1 of the R1-67 test cases).                 | (a) `categoryLabel`. (b) `category`. (c) `categoryText`.                                                                                                                                                   | (a), L6.                                   |
| OQ8  | OBC on a past drive with A and B and no O (Q2).                       | (a) `null`: 3 pairs until the candidate picks A or B in step 1. (b) `OBC-A / OBC-B`. (c) The profile text `OBC`.                                                                                           | (a), L6.                                   |
| OQ9  | The category when the profile is not complete (Q3).                   | (a) `null`, as the fee. (b) The text when the personal section has a category.                                                                                                                             | (a), L6.                                   |
| OQ10 | The type after the zod check for an older answer (Q4).                | (a) `.nullable().default(null)`. (b) `.nullable().optional()`.                                                                                                                                             | (a), L6.                                   |
| OQ11 | The controls of the account card.                                     | (a) They keep 48 px (the card is not compact; TC-R1-44-82 stays). (b) Compact controls (32 px on a desktop) and TC-R1-44-82 changes to 44 px on a phone.                                                   | (a), P6.                                   |
| OQ12 | The current menu item on the application page `/drives/<code>/apply`. | (a) No current item (today). (b) `Advertisements` is current there too.                                                                                                                                    | (a), P9.                                   |
| OQ13 | The titles of `/drives` and of the not-found page.                    | (a) `Advertisements – WBPRB` and `Page not found – WBPRB`. (b) No change (the title of the home page).                                                                                                     | (a), P10.                                  |
| OQ14 | The Bengali drafts of the 5 new texts (Task 3).                       | The owner or a translator checks them.                                                                                                                                                                     | The drafts.                                |

## Design conflicts

The plan changes no decision of the revamp design. These points are places where the plan cannot do what a source text says. The lead agent takes them to the project owner.

1. **TC-R1-62-36 "the title starts with the text of the `h1`" on `/sign-up` and `/sign-up/done`.**
   - Decision: ux §10 2.4.2 and the test case want the title to start with the `h1` text on each account page.
   - Problem: on `main` the title of `/sign-up` is `Your details – Sign up – WBPRB` (the step first, R1-44 TC-R1-44-81) and its `h1` is `New applicant sign-up`; the title of `/sign-up/done` is `Account created – WBPRB` and its `h1` is `Your registration number`. TC-R1-62-15 and lead decision L4 do not permit a change of an account text or of an R1-44 result.
   - Proposal: the test asserts the R1-44 titles on these 2 pages and the `h1` rule on the other pages. If the owner wants the `h1` rule there, it is a change of R1-44 texts in a later item (R1-53 moves the account texts).
2. **Revamp §6.5 "Profile: the summary strip at the top; sections as cards in 2 columns of values" and the roadmap row R1-62 ("advertisements, profile, account screens, dashboard frame").**
   - Decision: R1-62 moves the profile screen to layout A.
   - Problem: R1-61 changes `apps/portal/components/profile/*` and `apps/portal/components/apply/preview/*` now. Lead decision L1 forbids a change of these files in this branch, so this pull request cannot make the profile part of the row.
   - Proposal: this pull request does the other 3 parts and the defects W7 and W8. The lead agent adds a new roadmap row for "Profile in layout A" (depends on R1-61 and R1-58) with the owner, and the row R1-62 goes to `done` only with a note that names the new row. The plan does not change the text of the row.
3. **Revamp §6.5 "Dashboard, My applications, Admit cards: the new frame" and `/admit-cards`.**
   - Problem: `/admit-cards` has no page. The frame shows the not-found page with status `404`, and the menu has a link to it.
   - Proposal: no new page in this item (L2); owner question OQ3 gives the options. TC-R1-62-21 tests option (a) and changes if the owner chooses (b).
4. **Revamp §6.3 (compact sizes of layout A) and the account card.**
   - Problem: the R1-44 test TC-R1-44-82 wants each control of `main` on an account page to be 48 px high or more. A compact account card (32 px controls on a desktop) changes that result, and TC-R1-62-15 says that it must not change.
   - Proposal: the account card uses only the card padding of the density table and keeps the 48 px controls (P6, owner question OQ11). Revamp §6.5 asks only for the new header and footer and for the card of 480 px on these screens, so no decision of the design changes.
