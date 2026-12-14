# R1-58 Compact UI foundation (layout A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the candidate portal the compact page frame of layout A (56 px header bar with the 16 px wave band, compact footer that stays at the bottom, page width 1320 px, portal-only density tokens) and the layout-A components in `packages/ui` (application strip, horizontal stepper, field grid with spans, side column, step card, group heading, read-only field), with gallery fixtures and tests. The admin console does not change.

**Architecture:** `PortalShell` gets the root `<div class="rb-root rb-portal">`. A new style sheet `packages/ui/src/styles/portal.css` holds each new rule, and each rule has `.rb-portal` in its selector. `tokens.css` (generated) and `recipes.css` (copy of `bundle.css`) do not change. The frame (header, wave band, footer, width, page padding) applies to each portal page now. The compact field and text sizes apply only inside the new components: each new component root has the class `rb-compact`. The form steps, the profile and the account pages keep their present sizes until R1-59 and R1-62. The new components are in `packages/ui/src/layout/`. The header has 1 copy of each control in the DOM: CSS shows the controls in the bar (full bar) or in the menu panel (menu mode).

**Tech Stack:** TypeScript, React 19, plain CSS (custom properties, grid, flex), Vitest with jsdom and `renderToStaticMarkup`, `@testing-library/react` for events, Playwright with `@axe-core/playwright`, Next.js (`apps/ui-gallery`, `apps/portal`, `apps/console`).

**Spec:** `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (here "revamp") §1 to §6, §7 (W7, W8), §11 row R1-58, §12, §13 calls 3 and 8. Also `docs/design-system/OWNER-DECISIONS.md`, `docs/ux/README.md` §5.2, §10, §14. Test cases: `docs/superpowers/plans/items/R1-58-compact-ui-foundation.test-cases.md` (TC-R1-58-01 to TC-R1-58-51).

**Branch:** `claude/dazzling-cannon-uaego2` (lead decision: this session uses this name, not `item/R1-58-compact-ui-foundation`).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript, Next.js (React) for the frontend. Vitest for tests, Playwright for browser tests.
- No secret in code, configuration files, logs or test fixtures. Test data is synthetic.
- Error responses show no technical detail.
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

For this item:

- **No data change.** The item has no table, no migration, no API endpoint and no write to PostgreSQL or Redis. The audit gate and the permission gate of `delivery.md` §3 do not apply (test-case file, "Gates"). The only new route is `POST /display` of the test-only app `apps/ui-gallery` (Task 4); it sets no cookie and stores nothing.
- **Do not change** `packages/ui/src/styles/tokens.css` (generated from `docs/design-system/tokens.json`), `packages/ui/src/styles/recipes.css` (copy of `docs/design-system/components/bundle.css`), `docs/design-system/tokens.json`, `bundle.css`, `Application-form.md`, `README.md` and `Accessibility.md` of `docs/design-system`.
- **Each new CSS rule** is in `portal.css` and has `.rb-portal` in each selector of its selector list. No selector is exactly `.rb-banner` (an existing test forbids this rule; `.rb-portal .rb-banner` is permitted). No `!important`. `font-size` and `line-height` have no `px` value (TC-R1-38-05 (3)). Colours are tokens (`var(--...)`); no new colour value.
- **The console does not change**: `UtilityBar`, `MenuButton`, `ConsoleShell` and their CSS rules stay as they are.
- **No inline style**: no `style` attribute and no `style={...}` (CSP `style-src 'self' 'nonce-...'`). Spans and states are classes or `data-*` attributes.
- **Texts**: each new text is a key in `packages/ui/i18n/en.json` and `bn.json`. Only add keys. The Bengali values are drafts for the translation review. No Bengali value has a Latin letter. No key matches `/results/i` and no value matches `/Results|ফলাফল/` (TC-R1-38-12).
- **Never log a candidate value**: the new source files have no `console.` call.
- **No request and no third-party URL** in `packages/ui` (TC-R1-38-85, TC-R1-38-89).
- **Existing tests**: do not delete a test and do not add `skip` or `only`. Change an existing assertion only where "Changed existing tests" below lists it. Keep each GIGW item (skip link, text size, 3 themes, language switch, content owner, last updated, 7 policies).
- **Test names** start with the test case ID, for example `it('TC-R1-58-27 ...')`.
- A pixel value in a test has a tolerance of 0.5 px, at `size=100` if the test does not give a size.

## Review Focus

The Review Focus of the build plan has 5 lines (R1-18, R1-02, R1-03, R1-08 and R1-17, R1-05). No line names R1-58. No line is copied.

Points that the reviewers of this item must check:

1. The console has the same computed sizes as on `main` (TC-R1-58-09, TC-R1-58-10).
2. No compact value is in `:root`, `html`, `.rb-root` or `.rb-console` (TC-R1-58-02).
3. Each existing test that changed is in the list "Changed existing tests", with its design section.
4. A header with no login shows no candidate value (TC-R1-58-13 (c)).

## Decisions of the planner

The lead agent gave decisions 1 to 8 for this plan. The plan uses them. Where the plan differs, the row says so. The owner questions are at the end.

| No. | Decision                                                                                                                                                                                                                                                                                                                   | Reason                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Scope class `rb-portal` on the `PortalShell` root. `portal.css` is the 4th import of `index.css`.                                                                                                                                                                                                                          | Lead decision 1; revamp §6.1, §12.                                                                                                                                                                                         |
| P2  | The class `rb-compact` on the root of each new component sets the compact field and text sizes. Pages without the new components keep their sizes. The root font size stays 16 px (17 px in Bengali).                                                                                                                      | Lead decision 2; owner question OQ1.                                                                                                                                                                                       |
| P3  | Full bar when the viewport is ≥ 1200 px and the text size is 90 or 100. With text size 120 the full bar needs ≥ 1440 px (1200 × 1.2). Below that: menu mode. A media query does not see the root font size, so `portal.css` has the full-bar rules in 2 blocks with equal declarations; a unit test compares the 2 blocks. | Lead decision 3; TC-R1-58-15; revamp §6.3 "With A+ the layout must not break".                                                                                                                                             |
| P4  | **Differs from lead decision 3 ("short name at tablet").** In menu mode at ≥ 768 px the bar shows the logo and the full Board name (2 languages). Below 768 px the name is visually hidden (the link keeps its name for a screen reader) and only the logo shows.                                                          | A short name is a new text that the design does not give. The full name fits at 768 px. TC-R1-58-18 wants only the logo on a phone.                                                                                        |
| P5  | In the full bar, the 3 theme buttons show an icon shape (`rb-swatch`) and their text is visually hidden. The accessible names stay `Standard`, `Dark`, `High contrast`, and `textContent` stays the name. In the menu panel the text shows. Each button has `title` = its name.                                            | With the texts, the items do not fit in 1 row at 1280 px (estimate in Task 3). Owner question OQ3.                                                                                                                         |
| P6  | **Differs from TC-R1-58-13 (b) ("no menu button").** On a flow page (`flow`) in menu mode, the bar has 1 toggle with the existing text `shell.display` ("Text size and contrast"). It opens the panel with the 3 display groups. It has no class `rb-menu-btn` and there is no `nav`.                                      | Lead decision 3 keeps the display controls on flow pages. On a phone they need a place that does not make the header high (W7).                                                                                            |
| P7  | Signed out, the DOM order is `Sign up` (last item of the panel), then `Log in` (in the bar).                                                                                                                                                                                                                               | 1 DOM copy; on a phone the bar shows `Log in` and the menu holds `Sign up` (lead decision 3). The visual order is the DOM order.                                                                                           |
| P8  | **Differs from lead decision 6 (state `done\|current\|notStarted\|locked`).** A step has `state: 'completed' \| 'inProgress' \| 'notStarted' \| 'locked'` and `current: boolean`.                                                                                                                                          | TC-R1-58-28 (c) and defect W5: the current step can be completed. TC-R1-58-28 (d): 2 current steps must throw.                                                                                                             |
| P9  | The field grid uses `repeat(auto-fill, minmax(...))` with a column minimum of `15rem` and a highest column count of 3, 2 or 1 from the media queries at 1200 px and 768 px.                                                                                                                                                | Proposal P3 of the test-case file gives `16rem`. With `16rem`, the real layout at 1200 px with a scroll bar gives 2 columns (252 px for each column). `15rem` gives 3 columns at 1200 px and 2 columns with A+ at 1280 px. |
| P10 | The side column is `18.75rem` wide (300 px at size 100).                                                                                                                                                                                                                                                                   | TC-R1-58-37 measures 300 px at size 100; rem makes A+ consistent (TC-R1-58-34).                                                                                                                                            |
| P11 | Buttons inside `rb-compact` have the input height (32 px desktop, 44 px phone). The header `Log out` button stays `rb-btn-sm` (40 px) on a desktop and is 44 px on a phone.                                                                                                                                                | The design table has no button row; TC-R1-38-80 keeps `.rb-btn-sm` ≥ 40 px in `portal-shell`.                                                                                                                              |
| P12 | Bengali inside `rb-compact`: label 13.5 px, body 15 px, help 12.5 px on a desktop; 15, 17, 14 px on a phone (English value + 1 px, as ux §8).                                                                                                                                                                              | Without it the Bengali hint is 15 px (existing rule) and the body is 14 px. Owner question OQ4.                                                                                                                            |
| P13 | The gallery gets `POST /display` (303 to `returnTo` with `size` and `theme` in the query) and `FixtureQuery.path`.                                                                                                                                                                                                         | TC-R1-58-19 and TC-R1-58-21 click `A+` in the gallery and expect `data-text-size="120"`. Today the gallery has no such route.                                                                                              |
| P14 | The eligibility result in the side column is a badge (`rb-badge rb-badge-success\|danger\|info`) with an icon.                                                                                                                                                                                                             | Revamp §6.2 "rule \| result badge"; TC-R1-58-36. The R1-38 list (`EligibilityList`) keeps its words with icons.                                                                                                            |
| P15 | The Chromium path is `/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` (the lead wrote `chrome-linux`).                                                                                                                                                                                                               | The folder on this machine.                                                                                                                                                                                                |

## Changes to the test-case file (the lead agent makes them before the build)

| TC               | Change                                                                                                                                                                                                                                                                                                                 | Reason                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| TC-R1-58-09, -10 | These are guard tests. They pass on the unchanged tree (Task 1) and stay green. They have no red state.                                                                                                                                                                                                                | They prove "no change".                                                     |
| TC-R1-58-13 (b)  | "No `nav`, no `Menu` button; the logo link and the 3 display groups stay; 1 toggle `Text size and contrast`."                                                                                                                                                                                                          | P6.                                                                         |
| TC-R1-58-17      | The signed-in account is `A1` of `apps/portal/e2e/profile/world.ts`: name `ANANYA MONDAL` and the registration number that the seed returns (not `WBPRB25R0412887`). In (4) the header shows the same name (the session has 1 name), the URL is `/bn/profile` and the link is `লগ আউট`.                                | The profile world makes the account; the header shows the session values.   |
| TC-R1-58-18      | "At `V768`: menu mode with the logo, the full Board name, `Menu` and `Log out`. At `V1200`: the full bar of TC-R1-58-14 and no `Menu`."                                                                                                                                                                                | Lead decision 3 (full bar from 1200 px); question Q4 of the test-case file. |
| TC-R1-58-19, -21 | The gallery route `POST /display` of P13 makes the redirect.                                                                                                                                                                                                                                                           | P13.                                                                        |
| TC-R1-58-24      | On `/log-in`: the footer bottom is equal to the document `scrollHeight`, and `scrollHeight` ≥ `innerHeight`. At `V1280` with `size=100` and `size=120` also `scrollHeight` = `innerHeight`. At `V390` the page can be higher than the screen (the footer has 12 links of 44 px), so only the first rule applies there. | A phone page with 44 px link targets is higher than 844 px at 120 %.        |
| TC-R1-58-25      | Each separator `\|` is a `span` with `aria-hidden="true"` inside the `dd`, after the value (`span.rb-strip-value`).                                                                                                                                                                                                    | A `dl` cannot have a `span` child (axe `definition-list`).                  |
| TC-R1-58-31      | `fieldSpan` also returns 3 for a type that it does not know.                                                                                                                                                                                                                                                           | A full row is the safe layout.                                              |
| TC-R1-58-34      | The column minimum is `15rem`.                                                                                                                                                                                                                                                                                         | P9.                                                                         |
| TC-R1-58-45      | `/log-in` is a flow page: it has 0 `navigation` named `Main`. The 4 landmarks are checked on `/` and `/profile`.                                                                                                                                                                                                       | `isFlowPath` of `apps/portal/lib/account-paths.ts`.                         |

## Changed existing tests (list them in the PR body, each with its design section)

| Test                                            | File                                                                                                             | Change                                                                                                                                                                                                                                                                                                       | Design        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| TC-R1-38-05 (import list)                       | `packages/ui/test/styles.test.ts`                                                                                | `IMPORTS` = `['tokens.css', 'recipes.css', 'additions.css', 'portal.css']`                                                                                                                                                                                                                                   | §6.1 scope    |
| TC-R1-38-42 (root, order)                       | `packages/ui/test/shell.test.tsx`                                                                                | Root class `rb-root rb-portal`; children `['HEADER', 'MAIN', 'FOOTER']`; the first child of `header` is `a.rb-skip`; no `.rb-utility`                                                                                                                                                                        | §6.1 header   |
| TC-R1-38-20 (a), (b), "utility bar comes first" | `packages/ui/test/shell.test.tsx`                                                                                | New `PortalHeader` props; `nav.className` `rb-bar-nav`; `aria-controls` = id of the panel; account links in the order `Sign up`, `Log in`; (b) the only buttons are the 6 display buttons and the display toggle; the third test checks that the skip link is first and that the banner has no `.rb-utility` | §6.1 header   |
| TC-R1-38-21 (a), (b)                            | `packages/ui/test/shell.test.tsx`                                                                                | The name and the registration number are in `.rb-bar-user`; `Log out` is in `.rb-bar-account`                                                                                                                                                                                                                | §6.1 header   |
| TC-R1-38-24                                     | `packages/ui/test/shell.events.test.tsx`                                                                         | `data-open` is on the panel; part (4) (display toggle) is removed from this test and stays covered for `UtilityBar` in a new test of the same ID with `render(<UtilityBar .../>)`                                                                                                                            | §6.1 phone    |
| TC-R1-38-74 (count)                             | `packages/ui/test/fixtures.test.ts`, `packages/ui/test/static-rules.test.ts`, `apps/ui-gallery/e2e/a11y.spec.ts` | 37 becomes 45; a 7th map `layoutFixtures` with 8 names; renders `(45 + 16 + 8) * PARAMS.length`                                                                                                                                                                                                              | §11 row R1-58 |
| TC-R1-38-77 (gallery)                           | `apps/ui-gallery/e2e/contrast.spec.ts`                                                                           | The skip link, the language links and `A+` are found in `banner`, not in `.rb-utility`; `brandDeep` is `true` only for the skip link and the footer link                                                                                                                                                     | §6.1 header   |
| TC-R1-38-80 (utility part)                      | `apps/ui-gallery/e2e/components.spec.ts`                                                                         | The last block reads `.rb-bar a, .rb-bar button`: each ≥ 24 x 24 px (was `.rb-utility`, 32 px)                                                                                                                                                                                                               | §6.3          |
| "Harbor Fog header"                             | `apps/ui-gallery/e2e/components.spec.ts`                                                                         | For `portal-shell`: `.rb-wave` 16 px (TC-R1-58-16). The 46 px check stays, on `.rb-header` of `console-shell`                                                                                                                                                                                                | D2            |
| TC-R1-38-31 (a)                                 | `apps/portal/e2e/shell.spec.ts`                                                                                  | Last part: the 3 size buttons are hidden; after a click on `Menu` they are visible                                                                                                                                                                                                                           | §6.1 phone    |
| TC-R1-38-75, -76, -83 (portal)                  | `apps/portal/e2e/a11y.spec.ts`                                                                                   | `openDisplay` is removed; the display buttons are used after `openMenu`                                                                                                                                                                                                                                      | §6.1 phone    |
| TC-R1-38-77 (portal)                            | `apps/portal/e2e/a11y.spec.ts`                                                                                   | `English` and `বাংলা`: the colour is the link colour on the header surface with the same minimum contrast; the skip link and the footer link keep `on-brand-deep` on `brand-deep`                                                                                                                            | §6.1 header   |

`packages/ui/test/header-waves.test.ts` does not change (the recipes and the console keep 46 px).

## File structure

```
packages/ui/
  i18n/en.json, bn.json                      (+11 keys)
  src/index.ts                               (+ export * from './layout/index.js')
  src/styles/index.css                       (+ @import './portal.css')
  src/styles/portal.css                      NEW  all rules under .rb-portal
  src/shell/PortalShell.tsx                  root class; new PortalHeader props
  src/shell/PortalHeader.tsx                 new implementation (same export name)
  src/shell/PortalFooter.tsx                 + class rb-footer-row on the 2 rows
  src/text/format.ts                         + formatTime
  src/layout/index.ts                        NEW
  src/layout/ApplicationStrip.tsx            NEW
  src/layout/HorizontalStepper.tsx           NEW  'use client'
  src/layout/fieldSpan.ts                    NEW
  src/layout/FieldGrid.tsx                   NEW
  src/layout/StepCard.tsx                    NEW
  src/layout/GroupHeading.tsx                NEW
  src/layout/ReadOnlyField.tsx               NEW
  src/layout/SideColumn.tsx                  NEW  EligibilityCard, HelpCard, SideColumn
  src/layout/WorkspaceLayout.tsx             NEW
  src/fixtures/types.ts                      + portal?: boolean, + path?: string
  src/fixtures/sample.ts                     + LA (sample of layout A)
  src/fixtures/layout.tsx                    NEW  layoutFixtures (8 names)
  src/fixtures/shell.tsx, index.ts           new header props; merge layoutFixtures
  test/portal-scope.test.ts                  NEW  TC-01, -02, -03, CSS parts of -16
  test/portal-header.test.tsx                NEW  TC-11, -12, -13
  test/portal-header.events.test.tsx         NEW  unit parts of TC-19, -20
  test/i18n-r1-58.test.ts                    NEW  TC-42
  test/layout-log.test.tsx                   NEW  TC-46
  test/docs-r1-58.test.ts                    NEW  TC-49, -50, -51
  test/components/{ApplicationStrip,HorizontalStepper,FieldGrid,StepCard,GroupHeading,ReadOnlyField,SideColumn}.test.tsx  NEW
apps/ui-gallery/
  app/[fixture]/page.tsx                     portal root class; path
  app/display/route.ts                       NEW  POST, 303
  e2e/helpers.ts                             + V1600, V1200, V1199, V1024, V768, V767
  e2e/sizes.ts, e2e/baseline/console-shell.json   NEW  TC-10
  e2e/console-sizes.spec.ts                  NEW  TC-10
  e2e/portal-frame.spec.ts                   NEW  TC-14, -15, -16, -18 to -21, -23
  e2e/layout-a.spec.ts                       NEW  TC-04 to -07, -26, -29, -30, -32, -34, -35, -37, -39, -40, -41
  e2e/layout-a-a11y.spec.ts                  NEW  TC-43, -44 (a), -47 (b)
apps/portal/
  e2e/frame.spec.ts                          NEW  TC-08, -24, -44 (b), -45 (signed out)
  e2e/profile/frame.spec.ts                  NEW  TC-17, -44 (b), -45, -47 (a) (signed in)
apps/console/
  e2e/sizes.ts, e2e/baseline/r1-58-sizes.json     NEW
  e2e/sizes.spec.ts, e2e/admin/sizes.spec.ts      NEW  TC-09
docs/design-system/OWNER-DECISIONS.md, docs/ux/README.md, the revamp design §6.3, ROADMAP.md, packages/ui/README.md
```

`apps/portal/app/layout.tsx` does not change: it gives `lang`, `path`, `display`, `user`, `flow` and `currentNav` to `PortalShell` already.

## Task order and parallel work

Tasks 1 to 6 are in this order. Tasks 7 to 11 change the same files (`portal.css`, `fixtures/layout.tsx`, `layout/index.ts`, the 3 fixture counts), so run them one after the other. Task 12 and Task 13 can run at the same time after Task 11. Task 14 is last.

| Task   | Fixtures after the task | Maps `[4, 6, 1, 9, 15, 2, n]` | Renders of TC-R1-38-82          |
| ------ | ----------------------- | ----------------------------- | ------------------------------- |
| 1 to 6 | 37                      | no 7th map                    | `(37 + 16) * PARAMS.length`     |
| 7      | 38                      | n = 1                         | `(38 + 16 + 1) * PARAMS.length` |
| 8      | 39                      | n = 2                         | `(39 + 16 + 2) * PARAMS.length` |
| 9      | 40                      | n = 3                         | `(40 + 16 + 3) * PARAMS.length` |
| 10     | 43                      | n = 6                         | `(43 + 16 + 6) * PARAMS.length` |
| 11     | 45                      | n = 8                         | `(45 + 16 + 8) * PARAMS.length` |

Each of Tasks 7 to 11 sets the 3 new numbers in its `test(red)` commit (`fixtures.test.ts`, `static-rules.test.ts` with `layoutFixtures` in `BENGALI`, `apps/ui-gallery/e2e/a11y.spec.ts` with the new names in `BENGALI`).

## Commands

```bash
# Unit tests of @prb/ui (one file, then all)
corepack pnpm --filter @prb/ui exec vitest run test/<file>
corepack pnpm --filter @prb/ui exec vitest run

# Gallery e2e (build first; the build also builds @prb/ui)
corepack pnpm turbo run build --filter=ui-gallery
cd apps/ui-gallery && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome corepack pnpm exec playwright test e2e/<file>

# Portal e2e without services (project chromium), and with the profile world (needs Docker)
corepack pnpm turbo run build --filter=<name of apps/portal/package.json>
cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome corepack pnpm exec playwright test --project=chromium
cd apps/portal && PLAYWRIGHT_CHROMIUM_PATH=... corepack pnpm exec playwright test --project=profile e2e/profile/frame.spec.ts

# Console e2e: project chromium (no services) and project admin (needs Docker)
corepack pnpm turbo run build --filter=<name of apps/console/package.json>
cd apps/console && PLAYWRIGHT_CHROMIUM_PATH=... corepack pnpm exec playwright test --project=chromium e2e/sizes.spec.ts

# Static checks
corepack pnpm lint && corepack pnpm typecheck && corepack pnpm format:check
```

If Docker is not available in the session, the projects `profile`, `account` and `admin` run only in CI. Then say so in the PR body and name the CI run.

---

### Task 1: Guard tests on the unchanged tree (test code only)

Do this task before any product change. These tests prove "no change", so they pass at once and have no red state. Commit them as `test(guard)`.

**Files:**

- Create: `apps/ui-gallery/e2e/sizes.ts`, `apps/ui-gallery/e2e/console-sizes.spec.ts`, `apps/ui-gallery/e2e/baseline/console-shell.json`
- Create: `apps/console/e2e/sizes.ts`, `apps/console/e2e/sizes.spec.ts`, `apps/console/e2e/admin/sizes.spec.ts`, `apps/console/e2e/baseline/r1-58-sizes.json`
- Create: `packages/ui/test/portal-scope.test.ts` (first `describe` only)

**Interfaces:**

```ts
// e2e/sizes.ts (the same file text in the 2 apps). Playwright sends the function text to the
// page, so the function uses nothing from outside its body.
export interface ShellSizes {
  containerMax: string; // getPropertyValue('--container-max') on .rb-root
  controlH: string; // '--control-h'
  rootFontSize: string; // font-size of .rb-root
  rootClass: string; // className of .rb-root
  portalCount: number; // number of .rb-portal elements
  headerHeight: number; // .rb-header box height
  headerPaddingBottom: string;
  bannerHeight: number; // header.rb-banner box height
  mainPadding: string[]; // top, right, bottom, left of main#main
  mainChildMaxWidth: string[]; // max-width of each child of .rb-console-main ([] if none)
  controls: { name: string; height: number; fontSize: string }[]; // each visible input, select, .rb-btn
  labels: string[]; // font-size of each .rb-label
  hints: string[]; // font-size of each .rb-hint
}
export function readShellSizes(): ShellSizes;
```

- [ ] **Step 1: Write the size reader and the 3 specs.** Each spec makes a record `{ '<page>@<width>': ShellSizes }` and compares it with the baseline file with `toEqual`. When the environment variable `R1_58_RECORD` is `1`, the spec writes the file and does not compare.
  - `apps/ui-gallery/e2e/console-sizes.spec.ts`: `test('TC-R1-58-10 the console fixtures keep the sizes of main', ...)`: `open(page, 'console-shell')` and `open(page, 'console-shell', { params: { signedOut: '1' } })` at `V1280`. After the comparison, assert the known values: `containerMax` `1200px`, `controlH` `48px`, `rootFontSize` `16px`, `headerPaddingBottom` `46px`, `portalCount` `0`, `rootClass` `rb-root rb-console`, each entry of `mainChildMaxWidth` `1200px` (signed in). Run `runAxe(page)` on the 2 pages: 0 violations.
  - `apps/console/e2e/sizes.spec.ts` (project `chromium`): `test('TC-R1-58-09 the signed-out console keeps the sizes of main', ...)`: `/sign-in` at `V1280` and `V390`. Known values: as above, and the height of each text `input` is `48`.
  - `apps/console/e2e/admin/sizes.spec.ts` (project `admin`): `test('TC-R1-58-09 the dashboard keeps the sizes of main', ...)`: import `test`, `expect` from `./fixtures`; `await signInInBrowser(page, world, <the seed name that e2e/admin/dashboard.spec.ts uses>)`; then the dashboard at `V1280` and `V390`. Known value: each entry of `mainChildMaxWidth` is `1200px`; `portalCount` is `0`.
- [ ] **Step 2: Write `packages/ui/test/portal-scope.test.ts`, first block.**
  - `it('TC-R1-58-01 the generated tokens and the recipes do not change', ...)`:
    - `compareTokensCss` (the helper that `test/tokens.test.ts` uses) gives no difference between `tokens.css` and `generateTokensCss(tokens.json)`.
    - The `:root` rule of `tokens.css` has `--container-max` `1200px`, `--control-h` `48px`, `--control-h-sm` `40px`, `--header-h` `72px`, `--form-max` `760px`.
    - No custom property of `tokens.css` starts with `--density-`, `--page-pad`, `--bar-`, `--wave-`, `--grid-col-` or `--side-col`.
    - The SHA-256 of `tokens.css`, of `recipes.css`, of `docs/design-system/tokens.json` and of `docs/design-system/components/bundle.css` is equal to a constant in the test. Compute the 4 constants now, on the unchanged files (`createHash('sha256')` of `node:crypto`).
- [ ] **Step 3: Record the baselines and run.** Build the gallery and the console. Run each size spec 1 time with `R1_58_RECORD=1`, then 1 time without it.
      Expected: the 2 baseline files exist; all tests PASS on the unchanged tree. If the `admin` project cannot run here (no Docker), record the dashboard part in CI: push the branch after this task with the spec in record mode off and the dashboard keys missing, and write in the PR body that the dashboard baseline comes from CI run of commit `<sha of this task>`. Do not write baseline values by hand.
- [ ] **Step 4: Commit.**

```bash
git add apps/ui-gallery/e2e/sizes.ts apps/ui-gallery/e2e/console-sizes.spec.ts apps/ui-gallery/e2e/baseline apps/console/e2e/sizes.ts apps/console/e2e/sizes.spec.ts apps/console/e2e/admin/sizes.spec.ts apps/console/e2e/baseline packages/ui/test/portal-scope.test.ts
git commit -m "test(guard): TC-R1-58-01, TC-R1-58-09, TC-R1-58-10 baselines on the unchanged tree"
```

---

### Task 2: Portal scope and density tokens

**Files:**

- Create: `packages/ui/src/styles/portal.css`
- Modify: `packages/ui/src/styles/index.css`, `packages/ui/src/shell/PortalShell.tsx:40`, `packages/ui/src/fixtures/types.ts`, `apps/ui-gallery/app/[fixture]/page.tsx`
- Test: `packages/ui/test/portal-scope.test.ts`, `packages/ui/test/styles.test.ts`, `packages/ui/test/shell.test.tsx`

**Interfaces:**

```css
/* portal.css, first rules. Each value of the density table of revamp §6.3 is in rem. */
.rb-portal {
  --container-max: 1320px;
  --page-pad: 1.75rem; /* 28 px */
  --page-pad-y: 1rem;
  --bar-h: 3.5rem; /* 56 px */
  --wave-h: 16px;
  --target-min: 24px;
  --grid-col-min: 15rem;
  --side-col: 18.75rem; /* 300 px */
  --density-control-h: 2rem; /* 32 px */
  --density-gap-row: 0.625rem; /* 10 px */
  --density-gap-col: 0.875rem; /* 14 px */
  --density-card-pad: 0.875rem; /* 14 px: in the range 12 to 16 px */
  --density-label: 0.78125rem; /* 12.5 px */
  --density-label-weight: 600;
  --density-body: 0.875rem; /* 14 px */
  --density-body-lh: 1.25rem;
  --density-help: 0.71875rem; /* 11.5 px */
}
@media (max-width: 767px) {
  .rb-portal {
    --page-pad: 1rem; /* 16 px */
    --target-min: 44px;
    --density-control-h: max(2.75rem, 44px); /* 44 px, never less */
    --density-gap-row: 0.75rem; /* 12 px */
    --density-gap-col: 0.75rem;
    --density-card-pad: 0.75rem; /* 12 px */
    --density-label: 0.875rem; /* 14 px */
    --density-body: 1rem; /* 16 px */
    --density-body-lh: 1.5rem;
    --density-help: 0.8125rem; /* 13 px */
  }
}
/* P12: Bengali, English value + 1 px. */
html[lang='bn'] .rb-portal {
  --density-label: 0.84375rem;
  --density-body: 0.9375rem;
  --density-help: 0.78125rem;
}
@media (max-width: 767px) {
  html[lang='bn'] .rb-portal {
    --density-label: 0.9375rem;
    --density-body: 1.0625rem;
    --density-help: 0.875rem;
  }
}
/* The compact scope: the root of each layout-A component has the class rb-compact. */
.rb-portal .rb-compact {
  font-size: var(--density-body);
  line-height: var(--density-body-lh);
}
.rb-portal .rb-compact .rb-field {
  gap: 0.25rem;
  margin: 0;
}
.rb-portal .rb-compact :is(.rb-label, .rb-legend) {
  font-size: var(--density-label);
  line-height: 1rem;
  font-weight: var(--density-label-weight);
}
.rb-portal .rb-compact :is(.rb-hint, .rb-error-msg) {
  font-size: var(--density-help);
  line-height: 1rem;
  margin: 0;
}
/* More specific than the Bengali small-roles rule of additions.css (0,3,1). */
html[lang='bn'] .rb-portal .rb-compact .rb-hint {
  font-size: var(--density-help);
  line-height: 1.125rem;
}
.rb-portal .rb-compact :is(.rb-input, .rb-select, .rb-btn) {
  min-height: var(--density-control-h);
  font-size: var(--density-body);
  line-height: 1.25rem;
}
.rb-portal .rb-compact :is(.rb-input, .rb-select) {
  height: var(--density-control-h);
  padding-top: 0;
  padding-bottom: 0;
}
.rb-portal .rb-compact .rb-textarea {
  height: auto;
  min-height: 4rem;
}
.rb-portal .rb-compact .rb-btn {
  padding: 0 0.875rem;
}
```

```ts
// fixtures/types.ts
export interface FixtureQuery {
  lang: 'en' | 'bn';
  params: Readonly<Record<string, string | undefined>>;
  /** The path and query of the gallery page: the returnTo of the display form (P13). */
  path?: string | undefined;
}
export interface FixtureEntry {
  render: (query: FixtureQuery) => ReactElement;
  fullPage?: boolean;
  /** true: the gallery root is `rb-root rb-portal` (the fixture needs the portal scope). */
  portal?: boolean;
}
```

- [ ] **Step 1: Write the failing tests.**
  - `portal-scope.test.ts`, new block. Read `portal.css` and all files of `src/styles` with `parseRules` of `test/support/css.js`.
    - `it('TC-R1-58-02 each compact value is in the portal scope', ...)`: for each rule of all style files that sets a property that starts with `--density-`, `--page-pad`, `--bar-h`, `--wave-h`, `--target-min`, `--grid-col-min`, `--side-col`, or sets `--container-max`: each selector of `rule.selectors` includes `.rb-portal`, except the `:root` rule of `tokens.css` for `--container-max` (value `1200px`). The value `1320px` occurs only in `portal.css`. No selector of `portal.css` is `:root`, `html`, `.rb-root` or includes `.rb-console`. **Each** rule of `portal.css` has `.rb-portal` in each selector. `stripComments(portal.css)` has no `!important`. `apps/console/app/layout.tsx` and `apps/portal/app/layout.tsx` import only `@prb/ui/styles.css` and `@prb/ui/fonts.css` (read the files; no other `.css` import). Render `PortalShell` (props as in `shell.test.tsx`): root `className` is `rb-root rb-portal`. Render the 2 forms of `ConsoleShell` (props as `fixtures/console.tsx`): root `className` is `rb-root rb-console`; the markup has no `rb-portal`.
    - `it('TC-R1-58-03 the compact sizes are rem values', ...)`: from the `.rb-portal` rule with no media: `--density-control-h` `2rem`, `--density-gap-row` `0.625rem`, `--density-gap-col` `0.875rem`, `--density-card-pad` `0.875rem`, `--density-label` `0.78125rem`, `--density-body` `0.875rem`, `--density-help` `0.71875rem`, `--density-label-weight` `600`. From the `.rb-portal` rule in `(max-width: 767px)`: `max(2.75rem, 44px)`, `0.75rem`, `0.75rem`, `0.75rem`, `0.875rem`, `1rem`, `0.8125rem`. Each of these values matches `/^[\d.]+rem$/` or `/^max\([\d.]+rem, \d+px\)$/`. Multiply by 16: desktop 32, 10, 14, 14, 12.5, 14, 11.5; phone 44, 12, 12, 12, 14, 16, 13.
  - `styles.test.ts`: `IMPORTS` gets `'portal.css'` as the 4th name (test name keeps `TC-R1-38-05`; add `it('TC-R1-58-02 portal.css is the last import of index.css', ...)` that reads `index.css`).
  - `shell.test.tsx`, TC-R1-38-42: `expect(root.className).toBe('rb-root rb-portal')`.
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/ui exec vitest run test/portal-scope.test.ts test/styles.test.ts test/shell.test.tsx`
      Expected: FAIL. `portal.css` does not exist (ENOENT); the import list has 3 names; the root class is `rb-root`.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-02, TC-R1-58-03"`
- [ ] **Step 4: Write the code.** Create `portal.css` with the rules of "Interfaces" (head comment: scope, source design, test file). Add `@import './portal.css';` as the 4th line of imports in `index.css` and name it in the comment. `PortalShell`: `<div className="rb-root rb-portal">`. `fixtures/types.ts` as above. Gallery page: the root is `<div className={entry.portal === true ? 'rb-root rb-portal' : 'rb-root'}>`; give `` path: `/${fixture}?${new URLSearchParams(<the defined entries of query>).toString()}` `` to `entry.render` (no `?` when the query is empty).
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/ui exec vitest run` — Expected: PASS (all files).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): portal scope rb-portal with the density tokens of layout A"`

---

### Task 3: Header, full bar (desktop)

**Width estimate at 1280 px (content box 1224 px; 1209 px with a scroll bar), size 100, English:** logo 36 + 8; Board name in 3 lines of 16 px (2 lines English, 1 line Bengali) ≈ 140; nav 5 links at 13.5 px with 8 px side padding ≈ 430; text size 3 x 28 + 4 = 88; theme 3 x 28 + 4 = 88; language ≈ 106; name and registration number ≈ 160; `Log out` ≈ 76; 7 gaps of 10 = 70. Sum ≈ 1200. With the 3 theme texts (+128) it does not fit: this is the reason for P5. The estimate has a tolerance of about 10 %. **If TC-R1-58-14 shows that the items do not fit at `V1280`, or the extra check at `V1200` fails, use this fallback and no other: change the 2 full-bar conditions from 1200 px and 1440 px to 1280 px and 1536 px, and write it in the PR body as a difference from lead decision 3. Do not make a text smaller than 0.75rem. Do not cut a text.**

**Files:**

- Modify: `packages/ui/src/shell/PortalHeader.tsx`, `packages/ui/src/shell/PortalShell.tsx`, `packages/ui/src/styles/portal.css`, `packages/ui/src/fixtures/shell.tsx`, `apps/ui-gallery/e2e/helpers.ts`
- Test: `packages/ui/test/portal-header.test.tsx` (new), `packages/ui/test/portal-scope.test.ts`, `packages/ui/test/shell.test.tsx`, `apps/ui-gallery/e2e/portal-frame.spec.ts` (new), `apps/ui-gallery/e2e/components.spec.ts`, `apps/ui-gallery/e2e/contrast.spec.ts`

**Interfaces:**

```ts
// shell/PortalHeader.tsx ('use client'). PortalUser, the nav lists and NAV_TEXT stay.
export interface PortalHeaderProps {
  lang: Lang;
  /** The path (and query) of this page: the value of `returnTo` and of the language links. */
  path: string;
  display: DisplaySettings;
  user?: PortalUser | undefined;
  currentNav?: PortalNavKey | undefined;
  flow?: boolean | undefined;
  /** Default '/display'. */
  displayAction?: string | undefined;
  onDisplayChange?: ((change: DisplayChange) => void) | undefined; // DisplayChange of UtilityBar.tsx
}
export function PortalHeader(props: PortalHeaderProps): ReactElement;
```

`PortalShell` gives `lang`, `path`, `display`, `user`, `currentNav`, `flow`, `onDisplayChange` to `PortalHeader` and no longer imports `UtilityBar` (keep the type import `DisplayChange`).

Markup (signed in, not `flow`). The order is the order of TC-R1-58-11:

```html
<header class="rb-banner">
  <a class="rb-skip" href="#main">Skip to main content</a>
  <div class="rb-bar">
    <div class="rb-bar-in">
      <a class="rb-brand" href="/">
        <span class="rb-logo-plate"
          ><img class="rb-logo" src="/logo/wbprb-logo.png" alt="" width="51" height="48"
        /></span>
        <span class="rb-brand-text">
          <span class="rb-brand-name">West Bengal Police Recruitment Board</span>
          <span class="rb-brand-name-bn rb-brand-sub" lang="bn">পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ</span>
        </span>
      </a>
      <!-- MenuButton (unchanged component): class "rb-btn rb-btn-secondary rb-btn-sm rb-menu-btn",
         aria-expanded, aria-controls = id of the panel, hidden before hydration -->
      <div class="rb-bar-panel" id="...">
        <!-- data-open only after hydration (Task 4) -->
        <nav class="rb-bar-nav" aria-label="Main">
          <a href="/dashboard" aria-current="page">Dashboard</a> ... 5 links
        </nav>
        <form class="rb-display" method="post" action="/display">
          <input type="hidden" name="returnTo" value="{path}" />
          <span class="rb-bar-set" role="group" aria-label="Text size">
            <button
              type="submit"
              name="size"
              value="90"
              aria-pressed="false"
              aria-label="A- Smaller text"
            >
              A-
            </button>
            ... A, A+
          </span>
          <span class="rb-bar-set rb-bar-theme" role="group" aria-label="Colour theme">
            <button type="submit" name="theme" value="light" aria-pressed="true" title="Standard">
              <span class="rb-swatch rb-swatch-light" aria-hidden="true"></span
              ><span class="rb-bar-set-text">Standard</span>
            </button>
            ... Dark, High contrast
          </span>
        </form>
        <span class="rb-bar-set rb-bar-lang" role="group" aria-label="Language">
          <a href="{languageHref(path,'en')}" lang="en" hreflang="en" aria-current="true"
            >English</a
          >
          <a href="{languageHref(path,'bn')}" lang="bn" hreflang="bn" class="rb-lang-bn">বাংলা</a>
        </span>
        <div class="rb-bar-user">
          <div class="rb-header-user-name">Ananya Mondal</div>
          <div class="rb-header-user-id">Reg. no. <span class="rb-id">WBPRB25R0412887</span></div>
        </div>
      </div>
      <div class="rb-bar-account">
        <a class="rb-btn rb-btn-secondary rb-btn-sm" href="/log-out">Log out</a>
      </div>
    </div>
  </div>
  <div class="rb-wave"></div>
</header>
```

- Signed out: `.rb-bar-user` holds the `Sign up` button link (`rb-btn rb-btn-secondary rb-btn-sm`, `PORTAL_ROUTES.signUp`); `.rb-bar-account` holds `Log in` (P7). No `.rb-header-user-name`, no `.rb-header-user-id`.
- `flow`: no `nav`, no `MenuButton`, no `.rb-bar-user`, no `.rb-bar-account`. The panel holds the form and the language group. The toggle of P6 is `<button type="button" class="rb-btn rb-btn-secondary rb-btn-sm rb-bar-toggle" aria-expanded aria-controls hidden>` with the text `t(lang, 'shell.display')`.
- The size and theme buttons work as in `UtilityBar.tsx` (state `current`, `choose` with `onDisplayChange`, the submit when there is no `onDisplayChange`). Copy that logic; do not change `UtilityBar.tsx`.

CSS (add to `portal.css`; write each selector with `.rb-portal` first):

```css
.rb-portal .rb-banner {
  position: relative;
  background: var(--surface);
}
.rb-portal .rb-skip {
  position: absolute;
  left: var(--page-pad);
  top: 0.5rem;
  z-index: 2;
  padding: 0.5rem 0.75rem;
  border-radius: var(--radius-base);
  background: var(--brand-deep);
  color: var(--on-brand-deep);
}
.rb-portal .rb-skip:hover {
  color: var(--on-brand-deep);
}
.rb-portal .rb-skip:not(:focus) {
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.rb-portal .rb-bar-in {
  max-width: var(--container-max);
  margin: 0 auto;
  padding: 0 var(--page-pad);
  min-height: var(--bar-h);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 0.625rem;
  font-size: 0.8125rem;
  line-height: 1rem;
}
html[lang='bn'] .rb-portal .rb-bar-in {
  font-size: 0.875rem;
  line-height: 1.25rem;
}
.rb-portal .rb-brand {
  gap: 0.5rem;
  min-height: var(--target-min);
  min-width: var(--target-min);
  margin-right: auto;
}
.rb-portal .rb-logo {
  height: 2.25rem;
} /* 36 px */
.rb-portal .rb-brand-text {
  max-width: 9.5rem;
}
.rb-portal .rb-brand-name {
  font-size: 0.8125rem;
  line-height: 1rem;
}
.rb-portal .rb-brand-name-bn {
  font-size: 0.75rem;
  line-height: 1rem;
}
.rb-portal .rb-header-user-name,
.rb-portal .rb-header-user-id {
  display: block;
  white-space: nowrap;
  font-size: inherit;
}
.rb-portal .rb-bar-set {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
}
.rb-portal .rb-bar-set :is(a, button) {
  min-width: max(1.75rem, var(--target-min));
  min-height: max(1.75rem, var(--target-min));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0 0.375rem;
  border: var(--border-card) solid transparent;
  border-radius: var(--radius-base);
  background: none;
  color: var(--primary-text);
  font: inherit;
  cursor: pointer;
  text-decoration: none;
}
.rb-portal .rb-bar-set [aria-pressed='true'] {
  background: var(--primary-soft);
  border-color: var(--primary);
  font-weight: 700;
}
.rb-portal .rb-bar-set [aria-current='true'] {
  color: var(--ink);
  font-weight: 700;
  text-decoration: underline;
}
.rb-portal .rb-swatch {
  width: 0.875rem;
  height: 0.875rem;
  border-radius: var(--radius-full);
  border: 1px solid currentColor;
}
.rb-portal .rb-swatch-dark {
  background: currentColor;
}
.rb-portal .rb-swatch-contrast {
  border-width: 4px;
}
.rb-portal .rb-wave {
  height: var(--wave-h);
  --hf-waves-big: url('data:image/svg+xml,...'); /* the exact value of --hf-waves-big of recipes.css .rb-header */
  background:
    var(--hf-waves-big) left bottom / 100% 100% no-repeat,
    var(--surface);
}
[data-theme='contrast'] .rb-portal .rb-wave {
  display: none;
}
[data-theme='contrast'] .rb-portal .rb-banner {
  border-bottom: var(--border-card) solid var(--line);
}

/* Full bar. Block A; block B has the same rules for html[data-text-size='120'] at 1440 px. */
@media (min-width: 1200px) {
  html:not([data-text-size='120']) .rb-portal .rb-bar-in {
    flex-wrap: nowrap;
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-panel,
  html:not([data-text-size='120']) .rb-portal .rb-bar-panel[data-open] {
    display: contents;
  }
  html:not([data-text-size='120']) .rb-portal :is(.rb-menu-btn, .rb-bar-toggle) {
    display: none;
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-nav {
    display: flex;
    align-self: stretch;
    gap: 0.25rem;
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-nav a {
    display: inline-flex;
    align-items: center;
    padding: 0 0.5rem;
    font-size: 0.84375rem;
    font-weight: 600;
    color: var(--ink-muted);
    text-decoration: none;
    white-space: nowrap;
    border-bottom: var(--stitch-weight) solid transparent;
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-nav a[aria-current='page'] {
    color: var(--primary-text);
    border-bottom-color: var(--marigold);
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-theme .rb-bar-set-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  html:not([data-text-size='120']) .rb-portal .rb-bar-user {
    text-align: right;
  }
}
@media (min-width: 1440px) {
  /* block B: the same declarations, each selector starts with html[data-text-size='120'] */
}
```

- [ ] **Step 1: Write the failing tests.**
  - `packages/ui/test/portal-header.test.tsx` (helpers `dom`, `one`, `texts`, `FOCUSABLE` as in `shell.test.tsx`; user `S` of `fixtures/sample.ts`):
    - `it('TC-R1-58-11 signed-in header content in English', ...)`: render `PortalShell` with `lang` `en`, user `{ name: 'Ananya Mondal', registrationNo: 'WBPRB25R0412887' }`, `currentNav` `dashboard`, display `{ theme: 'light', textSize: 100 }`, path `/dashboard`. Assert: `host.querySelector(FOCUSABLE)?.outerHTML` is `<a class="rb-skip" href="#main">Skip to main content</a>`. Exactly 1 `header`. Inside it, in document order (compare with `compareDocumentPosition`): `a.rb-brand[href="/"]` with `.rb-brand-name` `West Bengal Police Recruitment Board` and `.rb-brand-sub` `পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ` with `lang="bn"`; `nav[aria-label="Main"]` with the link texts `['Dashboard', 'Advertisements', 'My applications', 'Admit cards', 'Profile']` and only `Dashboard` with `aria-current="page"`; `[role="group"][aria-label="Text size"]` with button texts `['A-', 'A', 'A+']`, `aria-label` `['A- Smaller text', 'A Normal text size', 'A+ Larger text']`, `aria-pressed` `['false', 'true', 'false']`, `[name, value]` `['size','90'], ['size','100'], ['size','120']`; `[role="group"][aria-label="Colour theme"]` with `textContent` `['Standard', 'Dark', 'High contrast']`, `aria-pressed` `['true', 'false', 'false']`, `[name, value]` `['theme','light'], ['theme','dark'], ['theme','contrast']`, each with 1 `span[aria-hidden="true"]`; the 6 buttons are `type="submit"` inside `form.rb-display[method="post"][action="/display"]` with `input[type="hidden"][name="returnTo"][value="/dashboard"]`; `[role="group"][aria-label="Language"]` with 0 buttons and 2 links: `English` (`lang="en"`, `hreflang="en"`, `aria-current="true"`, `href="/dashboard"`) and `বাংলা` (`lang="bn"`, `hreflang="bn"`, class `rb-lang-bn`, `href="/bn/dashboard"`, no `aria-current`); `.rb-header-user-name` `Ananya Mondal`; `.rb-header-user-id` text `Reg. no. WBPRB25R0412887` and `innerHTML` contains `<span class="rb-id">WBPRB25R0412887</span>`; the link `Log out` (`href="/log-out"`, class `rb-btn rb-btn-secondary rb-btn-sm`). `header.querySelector('.rb-utility')` is `null`. `host.querySelector('.rb-display-toggle')` is `null`. The markup has no ` style="`. Exactly 1 element for each of: `form.rb-display`, each group, each button name (no second copy for the menu).
    - `it('TC-R1-58-12 signed-in header content in Bengali', ...)`: `lang` `bn`, name `অনন্যা মণ্ডল`, path `/bn/profile`, `currentNav` `profile`. Skip link `মূল বিষয়বস্তুতে যান`; nav texts `['ড্যাশবোর্ড', 'বিজ্ঞপ্তি', 'আমার আবেদন', 'অ্যাডমিট কার্ড', 'প্রোফাইল']`; `.rb-header-user-name` `অনন্যা মণ্ডল`; `.rb-header-user-id` text `নিবন্ধন নং WBPRB25R0412887`; the `.rb-id` text has no character in `[০-৯]`; `লগ আউট` with `href="/bn/log-out"`; `.rb-brand-sub` is `West Bengal Police Recruitment Board` with `lang="en"`; the 3 size `aria-label` values start with `A-`, `A`, `A+` (`['A- লেখা ছোট করুন', 'A স্বাভাবিক আকার', 'A+ লেখা বড় করুন']`).
    - `it('TC-R1-58-13 signed-out header and no candidate value without a login', ...)`: (a) no user, `currentNav` `home`: nav texts `['Home', 'Advertisements', 'How to apply', 'FAQs']`; the 3 groups; `a.rb-btn` texts in order `['Sign up', 'Log in']` with `href` `['/sign-up', '/log-in']`; no text `Log out`. (b) `flow`: `host.querySelector('nav')` is `null`; no `.rb-menu-btn`; no text `Menu`, `Log in`, `Sign up`; `a.rb-brand[href="/"]`; the 3 groups; 1 `button.rb-bar-toggle` with the text `Text size and contrast`, `type="button"`, `aria-expanded="false"`, the attribute `hidden`, and `aria-controls` = the id of `.rb-bar-panel`. (c) `host.textContent` of (a) has no `Reg. no.` and does not match `/WBPRB\d{2}R\d{7}/`; no `.rb-header-user-name`.
  - `portal-scope.test.ts`: `it('TC-R1-58-16 (CSS) the portal wave band is 16 px and the 2 full-bar blocks are equal', ...)`: `--wave-h` is `16px`; the `--hf-waves-big` value of `.rb-portal .rb-wave` is equal to the value of `.rb-header` in `recipes.css`, and its fills are `['%23E0A458', '%239DB7C4', '%233F6C8C', '%231F2D3A']`; `[data-theme='contrast'] .rb-portal .rb-wave` has `display` `none`; `[data-theme='contrast'] .rb-portal .rb-banner` has `border-bottom` `var(--border-card) solid var(--line)`; no rule has the selector `.rb-banner` alone. Take the rules with media `(min-width: 1200px)` and `(min-width: 1440px)` whose selectors start with `html`: after the replacement of `html:not([data-text-size='120'])` by `html[data-text-size='120']` in block A, the list of `{ selector, declarations }` is equal to block B.
  - `shell.test.tsx`: change TC-R1-38-20 (a), (b), the "utility bar comes first" test, TC-R1-38-21 (a), (b) and TC-R1-38-42 as the table "Changed existing tests" says. Keep each other assertion (brand markup, `href` lists, `aria-current`, `Results` not present, Bengali texts).
  - `apps/ui-gallery/e2e/helpers.ts`: add `V1600` 1600 x 900, `V1200` 1200 x 800, `V1199` 1199 x 800, `V1024` 1024 x 800, `V768` 768 x 1024, `V767` 767 x 1024.
  - `apps/ui-gallery/e2e/portal-frame.spec.ts`. Helper `boxOf(locator)` gives `getBoundingClientRect()`; helper `overlap(a, b)` is true when the 2 boxes share an area of more than 0.5 px in each direction. The header items are: `.rb-brand`, `.rb-bar-nav`, each `.rb-bar-set`, `.rb-bar-user`, `.rb-bar-account`.
    - `test('TC-R1-58-14 the bar is 56 px high and holds all items on 1 row', ...)`: `portal-shell` with `signedIn=1`, `lang` `en` then `bn`, `V1280`. `.rb-bar` height 56. Each item: `top >= bar.top - 0.5` and `bottom <= bar.bottom + 0.5`. No 2 items overlap. `.rb-wave`: `top` = bar `bottom`, height 16. `header.rb-banner` height 72. `findReflowProblems(1280)` is `[]`. `Ananya Mondal` (`অনন্যা মণ্ডল` in `bn`) and `WBPRB25R0412887` are visible. `Menu` is hidden. Extra check at `V1200`: no 2 items overlap and `findReflowProblems(1200)` is `[]`.
    - `test('TC-R1-58-15 the bar at middle widths and at A+ in Bengali', ...)`: `signedIn=1`, `lang` `bn`, `size` `120`, at `V1280`, `V1024`, `V768`: `findReflowProblems(width)` is `[]`; `মেনু` is visible (menu mode at each of these widths with A+); click it; the 5 nav links, the 6 display buttons and the 2 language links are visible; no 2 of them overlap. Then `size` `100` at `V1024`: menu mode; the same checks.
    - `test('TC-R1-58-16 wave band of 16 px in Standard and Dark, a plain line in High contrast', ...)`: `signedIn=1` at `V1280` and `V390`, each theme. `light`, `dark`: `.rb-wave` `background-image` contains `data:image/svg+xml` and the 4 fills in the order `#E0A458`, `#9DB7C4`, `#3F6C8C`, `#1F2D3A` (read `%23` or `#`); height 16; `header.rb-banner` `border-bottom-width` `0px`. `contrast`: for each element of `header.rb-banner` (and the header), `background-image` is `none`; `.rb-wave` is not visible; the header `border-bottom` is `1px`, `solid`, and its colour is the computed `--line` (`rgb(255, 255, 255)`). At `V1280` in each theme: `.rb-bar-nav a[aria-current='page']` has `border-bottom-color` = `MARIGOLD[theme]` of `components.spec.ts` and `color` = the computed `--primary-text`.
  - `components.spec.ts` and `contrast.spec.ts`: the changes of the table "Changed existing tests".
- [ ] **Step 2: Run and see the failure.**
      Run: `corepack pnpm --filter @prb/ui exec vitest run test/portal-header.test.tsx test/portal-scope.test.ts test/shell.test.tsx`
      Expected: FAIL. `PortalHeader` has no `path` prop (type error or missing `a.rb-skip`); `.rb-utility` is in the header; no `.rb-portal .rb-wave` rule.
      Run (after `turbo run build --filter=ui-gallery`; the build of the old code works because the specs are not type-checked by the build): `playwright test e2e/portal-frame.spec.ts`
      Expected: FAIL. `.rb-bar` is not found.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-11, TC-R1-58-12, TC-R1-58-13, TC-R1-58-14, TC-R1-58-15, TC-R1-58-16"`
- [ ] **Step 4: Write the code.** `PortalHeader.tsx` as "Interfaces" (keep `'use client'`, `useId`, `useHydrated`; the open state and Escape come in Task 4: for now the panel has no `data-open` and the toggles are `hidden`). `PortalShell.tsx`. `portal.css`. `fixtures/shell.tsx`: `portal-header` uses the new props and the root `rb-root rb-portal`; `shell()` gives `path={query.path ?? homePath(lang)}`. Do not change `utility-bar` and `menu-button`.
- [ ] **Step 5: Run.** Unit: `corepack pnpm --filter @prb/ui exec vitest run` — PASS. Build the gallery; run `e2e/portal-frame.spec.ts`, `e2e/components.spec.ts`, `e2e/contrast.spec.ts`, `e2e/console-sizes.spec.ts` — PASS. (TC-R1-58-15 needs the menu of Task 4 for the click. If it fails only at the click, finish Task 4 and run it again there; say this in the commit message.)
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): portal header as 1 bar of 56 px with the 16 px wave band"`

---

### Task 4: Header, menu mode (tablet and phone) and the gallery display route

**Files:**

- Modify: `packages/ui/src/shell/PortalHeader.tsx`, `packages/ui/src/styles/portal.css`
- Create: `apps/ui-gallery/app/display/route.ts`
- Test: `packages/ui/test/portal-header.events.test.tsx` (new), `packages/ui/test/shell.events.test.tsx`, `packages/ui/test/portal-scope.test.ts`, `apps/ui-gallery/e2e/portal-frame.spec.ts`, `apps/portal/e2e/shell.spec.ts`, `apps/portal/e2e/a11y.spec.ts`

**Interfaces:**

- `PortalHeader` keeps `const [open, setOpen] = useState(false)`, `const hydrated = useHydrated()` and a `ref` on the toggle (the `MenuButton`, or the `rb-bar-toggle` on a flow page). The panel has `data-open={hydrated ? open : undefined}`. The toggle has `hidden={!hydrated}`. The Escape effect is the effect of the present `PortalHeader` (lines 108 to 119): close and `focus()` on the toggle.
- CSS, menu mode (the default; the full-bar blocks of Task 3 override it):

```css
.rb-portal .rb-bar-panel {
  order: 3;
  flex: 1 0 100%;
  display: grid;
  gap: 0.5rem;
  padding: 0.5rem 0 0.75rem;
  border-top: var(--border-card) solid var(--line-soft);
}
.rb-portal .rb-bar-panel[data-open='false'] {
  display: none;
}
.rb-portal .rb-bar-account {
  order: 2;
}
.rb-portal :is(.rb-menu-btn, .rb-bar-toggle) {
  display: inline-flex;
  order: 1;
  min-height: max(2.5rem, var(--target-min));
}
.rb-portal button:is(.rb-menu-btn, .rb-bar-toggle)[hidden] {
  display: none;
}
.rb-portal .rb-bar-account .rb-btn {
  min-height: max(2.5rem, var(--target-min));
}
.rb-portal .rb-bar-nav {
  display: grid;
}
.rb-portal .rb-bar-nav a {
  display: flex;
  align-items: center;
  min-height: 2.75rem;
  font-weight: 600;
  color: var(--ink);
  text-decoration: none;
}
.rb-portal .rb-bar-nav a[aria-current='page'] {
  color: var(--primary-text);
  box-shadow: inset 3px 0 0 var(--marigold);
  padding-left: 0.5rem;
}
.rb-portal .rb-display {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  width: auto;
  padding: 0;
}
.rb-portal .rb-bar-panel .rb-bar-set :is(a, button) {
  min-width: 2.75rem;
  min-height: 2.75rem;
}
@media (max-width: 767px) {
  .rb-portal .rb-brand-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}
```

Put the 4 rules that also apply in the full bar (`.rb-bar-panel .rb-bar-set` sizes, `.rb-bar-nav a` in the menu) before the full-bar blocks, and give the full-bar blocks the declarations that set them back (`min-width: max(1.75rem, var(--target-min))`, `min-height` the same, `box-shadow: none`, `padding-left` `0.5rem`). The 2 blocks stay equal (test of Task 3).

- Gallery route (test-only app):

```ts
// apps/ui-gallery/app/display/route.ts
// POST /display for the fixtures: the gallery has no cookie, so the answer is 303 to returnTo
// with `size` and `theme` in the query. safePath keeps the answer on this site.
export async function POST(request: Request): Promise<Response>;
// form fields: returnTo, size ('90' | '100' | '120'), theme ('light' | 'dark' | 'contrast').
// location = safePath(returnTo) with searchParams.set('size' | 'theme', value) for a value of the
// closed lists (TEXT_SIZES, THEMES of @prb/ui); another value is ignored.
```

Use `resolveDisplayPost({ returnTo }, { secure: false }).location` of `@prb/ui` for the safe path. Do not set a cookie.

- [ ] **Step 1: Write the failing tests.**
  - `packages/ui/test/portal-header.events.test.tsx` (`@testing-library/react`, as `shell.events.test.tsx`):
    - `it('TC-R1-58-19 (unit) the menu holds the nav and the display controls, and shows the pressed state', ...)`: render `PortalShell` signed in with a spy `onDisplayChange`. `Menu` has `aria-controls` = id of `.rb-bar-panel`; the panel has `data-open="false"`; the nav, the 6 display buttons, the 2 language links and `.rb-bar-user` are inside the panel (`panel.contains`). Click `Menu`: `aria-expanded="true"`, `data-open="true"`. Click `A+ Larger text` 2 times: the spy has 1 call for each click with `{ textSize: 120 }`; `fireEvent.click` returns `false`; only `A+` is pressed. Click `High contrast`: `{ theme: 'contrast' }`; only `High contrast` is pressed in its group. Click `Menu`: `aria-expanded="false"`, `data-open="false"`.
    - `it('TC-R1-58-20 (unit) Escape closes the menu and returns the focus', ...)`: open; focus the link `Dashboard`; `fireEvent.keyDown(document, { key: 'Escape' })`; `data-open="false"`; `document.activeElement` is the `Menu` button. Escape on a closed menu does not move the focus. `Enter` does not close an open menu. The first focusable element after the button in document order is the first nav link.
    - `it('TC-R1-58-13 (b) (unit) the display toggle of a flow page opens the panel', ...)`: `flow`; click `Text size and contrast`; `data-open="true"`; Escape closes and the focus is on the toggle.
    - `it('TC-R1-58-21 (unit) the server markup has no data-open and hidden toggles', ...)`: `renderToStaticMarkup`: `.rb-bar-panel` has no `data-open`; `button.rb-menu-btn` has `hidden`.
  - `shell.events.test.tsx`: TC-R1-38-24 as the table says (`nav` becomes the panel `document.getElementById(menu.getAttribute('aria-controls'))`; part (4) moves to a `UtilityBar` render).
  - `portal-scope.test.ts`: `it('TC-R1-58-21 (CSS) the panel is hidden only when it is closed', ...)`: with no media, `.rb-portal .rb-bar-panel[data-open='false']` has `display` `none`; `.rb-portal .rb-bar-panel` has `display` `grid`; no rule hides `.rb-portal .rb-bar-panel:not([data-open])`.
  - `apps/ui-gallery/e2e/portal-frame.spec.ts`:
    - `test('TC-R1-58-18 phone header is 1 row of 56 px; content starts in the first screen', ...)`: `signedIn=1`, `en`. At `V390` and `V767`: `.rb-bar` height 56; visible: `.rb-logo`, the button `Menu` (`aria-expanded="false"`), `Log out`; hidden: the 5 nav links, the 3 size buttons, the 3 theme buttons, the 2 language links, `Ananya Mondal`, `WBPRB25R0412887`; `.rb-brand-name` box is at most 1 x 1 px; `.rb-wave` `top` = bar `bottom`, height 16; `main` `top` ≤ 88. At `V768`: `Menu` visible, `.rb-brand-name` visible, bar height 56. At `V1200`: `Menu` hidden, the 5 nav links visible, bar height 56.
    - `test('TC-R1-58-19 the menu holds the nav and the display controls', ...)`: `V390`. (1) Click `Menu`: `aria-expanded="true"`; the 5 nav links, `A-`, `A`, `A+`, `Standard`, `Dark`, `High contrast`, `English`, `বাংলা` are visible; each box is ≥ 44 x 44 px; the text `Dark` is visible (not clipped). (2) 2 times: open the menu if it is closed, click `A+ Larger text`, wait for the new page: `html` has `data-text-size="120"`; after opening the menu only `A+` is pressed. (3) Open the menu, click `High contrast`: `html` has `data-theme="contrast"`; only `High contrast` is pressed. (4) Open, then click `Menu` again: `aria-expanded="false"`; the 5 nav links are hidden.
    - `test('TC-R1-58-20 Escape closes the menu and returns the focus', ...)`: `V390`. Focus `Menu`, press `Enter`: open. Press `Tab`: the focused element is the link `Dashboard`. Press `Escape`: `aria-expanded="false"`; `Menu` is focused; its `outline-style` is `solid` and `outline-width` `3px`.
    - `test('TC-R1-58-21 without JavaScript the menu content shows', ...)`: `browser.newContext({ javaScriptEnabled: false, viewport: V390 })`; `portal-shell?signedIn=1&lang=en`. The response text has no `data-open`; the 5 nav links, the 6 display buttons and `Log out` are visible; `.rb-menu-btn` is hidden. Click `A+ Larger text`: the response of `POST /display` has the status `303`; the new page has `data-text-size="120"` and the URL has `size=120` and `signedIn=1`. `findReflowProblems(390)` is `[]`. With `request.post('/display', { form: { size: '120', returnTo: 'https://evil.example/' }, maxRedirects: 0 })`: status `303`, `location` starts with `/` and has no `evil.example`; `request.get('/display')` gives `405`.
  - `apps/portal/e2e/shell.spec.ts` (TC-R1-38-31 (a)) and `apps/portal/e2e/a11y.spec.ts` (TC-R1-38-75, -76, -77, -83): the changes of the table. Keep each other assertion. These 2 files run in Task 13.
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (`data-open` is `null`; the toggle stays hidden after hydration). Gallery (after a build): TC-R1-58-18 FAIL (the panel shows at 390 px, the bar is higher than 56 px), TC-R1-58-21 FAIL (`POST /display` gives 404 or 405).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-18, TC-R1-58-19, TC-R1-58-20, TC-R1-58-21"`
- [ ] **Step 4: Write the code** (state and Escape in `PortalHeader.tsx`, the menu-mode CSS, the gallery route).
- [ ] **Step 5: Run.** Unit all — PASS. Gallery: `e2e/portal-frame.spec.ts`, `e2e/a11y.spec.ts`, `e2e/components.spec.ts` — PASS (TC-R1-38-31 (b) and the reflow of `portal-shell` with `Menu` stay green).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): portal header menu mode below 1200 px, with the display controls in the menu"`

---

### Task 5: Compact footer, page frame and sticky footer

**Files:**

- Modify: `packages/ui/src/shell/PortalFooter.tsx:40,71`, `packages/ui/src/styles/portal.css`, `packages/ui/src/fixtures/shell.tsx` (`portal-footer` gets `portal: true`)
- Create: `apps/portal/e2e/frame.spec.ts`
- Test: `packages/ui/test/shell.test.tsx` (new tests), `packages/ui/test/portal-scope.test.ts`, `apps/ui-gallery/e2e/portal-frame.spec.ts`, `apps/portal/e2e/frame.spec.ts`

**Interfaces:**

- `PortalFooter` markup: only 2 class changes: `<div className="rb-footer-in rb-footer-row">` and `<div className="rb-footer-base rb-footer-row">`. The 3 `div` children, the `h2`, `p`, `ul`, `li`, `a` and the 2 `span` stay, so TC-R1-38-22 and TC-R1-38-23 stay green with no change.
- CSS:

```css
.rb-portal {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
}
.rb-portal > .rb-page {
  flex: 1 0 auto;
  width: 100%;
  padding: var(--page-pad-y) var(--page-pad);
}
.rb-portal .rb-footer-row {
  max-width: var(--container-max);
  margin: 0 auto;
  padding: 0.75rem var(--page-pad);
}
.rb-portal .rb-footer-in {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.4fr);
  gap: 0.5rem 1.5rem;
}
.rb-portal .rb-footer h2 {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  margin: 0;
}
.rb-portal .rb-footer :is(p, li) {
  margin: 0;
}
.rb-portal .rb-footer ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
}
.rb-portal .rb-footer li a {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  min-width: var(--target-min);
}
.rb-portal .rb-footer-base {
  padding-top: 0.5rem;
  padding-bottom: 0.5rem;
}
@media (max-width: 767px) {
  .rb-portal .rb-footer-in {
    grid-template-columns: minmax(0, 1fr);
  }
}
```

Do not set `font-size` on `.rb-footer p` (TC-R1-38-26 reads 15 px and 24 px in Bengali).

- [ ] **Step 1: Write the failing tests.**
  - `shell.test.tsx`: `it('TC-R1-58-22 (a) the compact footer keeps all GIGW items', ...)`: `PortalFooter` with `SETTINGS`, `lastUpdated` `2026-12-07`, `en`: 1 `footer`; `footer.querySelectorAll('.rb-footer-row')` has length 2 and both are children of the footer; the footer text contains `West Bengal Police Recruitment Board`, `ADDR`, `Helpline: TEST-HELPLINE-1`, `Content owned by West Bengal Police Recruitment Board`, `Last updated 7 December 2026`; the link texts of the footer in order are the 5 help links then the 7 policy links (`['Help and contact', 'Raise a query', 'FAQs', 'Feedback', 'Sitemap', ...POLICIES_EN]`) with the `href` values `HELP_HREFS` and `/policies/<slug>`. `it('TC-R1-58-22 (b) ... in Bengali', ...)`: the Bengali texts of TC-R1-38-22 (b) and `শেষ হালনাগাদ ৭ ডিসেম্বর ২০২৬`; 2 rows.
  - `portal-scope.test.ts`: `it('TC-R1-58-24 (CSS) the portal root is a column that fills the screen', ...)`: `.rb-portal` has `display` `flex`, `flex-direction` `column`, and a `min-height` of `100dvh`; `.rb-portal > .rb-page` has `flex` `1 0 auto` and `width` `100%`. `it('TC-R1-58-08 (CSS) the page padding is a token', ...)`: `--page-pad` is `1.75rem`, and `1rem` in `(max-width: 767px)`; the `padding` of `.rb-portal > .rb-page` is `var(--page-pad-y) var(--page-pad)`.
  - `apps/ui-gallery/e2e/portal-frame.spec.ts`: `test('TC-R1-58-23 the footer is 2 rows on a desktop and nothing is cut', ...)`: `portal-footer` and `portal-footer?helpline=long`, `en` and `bn`. At `V1280`: the 2 `.rb-footer-row` boxes have different `top` values; for each child of a row, `row.top - 0.5 <= child.top < row.bottom`; the 12 links are visible. At `V320` with `size` `120`: `findReflowProblems(320)` is `[]`. Focus the link `Raise a query` (`প্রশ্ন পাঠান`): `outline` `3px solid` with the colour `RING[theme].inverse` of `a11y.spec.ts` in `light`.
  - `apps/portal/e2e/frame.spec.ts` (project `chromium`; helpers of `e2e/helpers.ts`; add `V1600`, `V768`, `V767` there):
    - `test('TC-R1-58-08 page width 1320 px and page padding 28 px and 16 px', ...)`: `/` at `V1600`, `V1280`, `V768`, `V767`, `V390`. `getComputedStyle(.rb-portal).getPropertyValue('--container-max')` is `1320px`. `V1600`: `main.rb-page` width 1320, `left` 140 (use `document.documentElement.clientWidth` in place of 1600 when the page has a scroll bar: `left` = `(clientWidth - 1320) / 2`), `padding-left` and `padding-right` `28px`; `.rb-bar-in` and each `.rb-footer-row`: width ≤ 1320 and the same centre as `main`. `V1280`, `V768`: padding `28px`; `main` width = `clientWidth`. `V767`, `V390`: padding `16px`. At each width `document.documentElement.scrollWidth` = `clientWidth`.
    - `test('TC-R1-58-24 no empty band under the footer on a short page (W8)', ...)`: `/log-in` at `V1280` and `V390`, each with the cookie `prb_text_size` `100` and `120` (`setDisplayCookies`). Each case: `footer` `bottom` = `document.documentElement.scrollHeight` (0.5 px) and `scrollHeight >= innerHeight`. At `V1280` (both sizes): `scrollHeight === innerHeight`, `footer.bottom === innerHeight`, and `document.elementFromPoint(10, innerHeight - 1)?.closest('footer')` is not `null`. Then `/` at `V390`: the footer `position` is not `fixed` and not `sticky`; `footer.top >= main.bottom - 0.5`.
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (0 `.rb-footer-row`; no flex rule). Gallery TC-R1-58-23: FAIL (the 3 columns have 1 `top`; there is no `.rb-footer-row`). Portal (after a portal build): TC-R1-58-24 FAIL (the footer bottom is above `innerHeight` on `/log-in` at 1280 px); TC-R1-58-08 FAIL (padding `24px`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-08, TC-R1-58-22, TC-R1-58-23, TC-R1-58-24"`
- [ ] **Step 4: Write the code** (2 classes in `PortalFooter.tsx`, the CSS, `portal: true` on `portal-footer`).
- [ ] **Step 5: Run.** Unit all — PASS. Gallery `e2e/portal-frame.spec.ts`, `e2e/a11y.spec.ts` — PASS. Portal `--project=chromium e2e/frame.spec.ts e2e/shell.spec.ts e2e/display.spec.ts e2e/a11y.spec.ts e2e/home.spec.ts e2e/fonts.spec.ts` — PASS (this run also proves the changed tests of Task 4).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): compact portal footer in 2 rows, page width 1320 px, footer at the bottom of a short page"`

---

### Task 6: New texts and the time format

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/src/text/format.ts`
- Test: `packages/ui/test/i18n-r1-58.test.ts` (new), `packages/ui/test/format.test.ts`

**Interfaces:**

```ts
// text/format.ts
/** `2:54 pm`; Bengali: `দুপুর ২:৫৪`. Time zone Asia/Kolkata. Throws RangeError for a date that is not valid. */
export function formatTime(date: Date | string, lang: Lang = 'en'): string;
```

`formatDateTime` then uses `formatTime` for its time part; its results do not change.

New keys (add at the end of each file; the Bengali values are drafts):

| Key                         | en                          | bn                     |
| --------------------------- | --------------------------- | ---------------------- |
| `strip.lastDate`            | `Last date`                 | `শেষ তারিখ`            |
| `stepper.locked`            | `Locked`                    | `লক করা আছে`           |
| `stepper.allSteps`          | `All steps`                 | `সব ধাপ`               |
| `apply.saveDraft`           | `Save draft`                | `খসড়া সংরক্ষণ করুন`      |
| `apply.group.profile`       | `From your profile`         | `আপনার প্রোফাইল থেকে`   |
| `apply.group.advertisement` | `For this advertisement`    | `এই বিজ্ঞপ্তির জন্য`      |
| `side.rule`                 | `Rule`                      | `নিয়ম`                 |
| `side.result`               | `Result`                    | `ফল`                   |
| `side.help`                 | `Help`                      | `সাহায্য`               |
| `side.information`          | `Information to applicants` | `আবেদনকারীদের জন্য তথ্য` |
| `side.faq`                  | `FAQ`                       | `সাধারণ প্রশ্ন`          |

The new components reuse these existing keys: `frame.advtNo`, `frame.category`, `frame.fee`, `frame.completed`, `frame.inProgress`, `frame.notStarted`, `frame.stepOf`, `frame.progress`, `frame.stepsLabel`, `apply.savedAt`, `apply.saveContinue`, `apply.editProfile`, `apply.eligibility.title`, `field.requiredNote`, `profile.notGiven`, `eligible.meets`, `eligible.fails`, `eligible.unknown`, `nav.how`, `footer.linkQuery`, `shell.menu`, `shell.display`. The value of `side.result` is `Result` and `ফল`: do not use `Results` or `ফলাফল` (TC-R1-38-12).

- [ ] **Step 1: Write the failing tests.**
  - `i18n-r1-58.test.ts`: `const NEW = [the 11 keys]`, `const USED = [the 22 reused keys]`.
    - `it('TC-R1-58-42 the old keys and values do not change', ...)`: for each language, `sha256(JSON.stringify(Object.entries(messages).filter(([key]) => !NEW.includes(key))))` is equal to a constant. Compute the 2 constants now, before the JSON files change. The 2 files have the same key set (`checkTranslations(en, bn)` is `[]`).
    - `it('TC-R1-58-42 each new text is in en.json and bn.json', ...)`: each key of `NEW` and `USED` is in both files; the `en` values of `NEW` are equal to the table; each `bn` value of `NEW` matches `/[ঀ-৿]/` and, without `{placeholders}`, has no `[A-Za-z]`.
  - `format.test.ts`: `it('TC-R1-58-38 (time) formatTime gives the time in Asia/Kolkata', ...)`: `formatTime('2026-12-12T09:24:00Z')` is `2:54 pm`; `formatTime('2026-12-12T09:24:00Z', 'bn')` is `দুপুর ২:৫৪`; `formatTime(new Date('2027-01-15T18:29:00Z'))` is `11:59 pm`; `formatTime('2026-12-12T18:30:00Z')` is `12:00 am`; `formatTime('x')` throws `RangeError`; `formatDateTime(new Date('2027-01-15T18:29:00Z'))` is still `15 January 2027, 11:59 pm`.
- [ ] **Step 2: Run and see the failure.** Expected: FAIL: the 11 keys are missing; `formatTime` is not exported.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-42, TC-R1-58-38 (time)"`
- [ ] **Step 4: Write the code.** Add the 11 keys to both files. Add `formatTime`.
- [ ] **Step 5: Run.** `corepack pnpm --filter @prb/ui exec vitest run` — PASS (also `i18n.test.ts`, `apply-i18n.test.ts`).
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): texts of the layout-A components and formatTime"`

---

### Task 7: ApplicationStrip

**Files:**

- Create: `packages/ui/src/layout/ApplicationStrip.tsx`, `packages/ui/src/layout/index.ts`, `packages/ui/src/fixtures/layout.tsx`
- Modify: `packages/ui/src/index.ts`, `packages/ui/src/fixtures/index.ts`, `packages/ui/src/fixtures/sample.ts`, `packages/ui/src/styles/portal.css`
- Test: `packages/ui/test/components/ApplicationStrip.test.tsx`, the 3 count tests, `apps/ui-gallery/e2e/layout-a.spec.ts` (new)

**Interfaces:**

```ts
export interface ApplicationStripProps {
  lang: Lang;
  advtNo: string;
  /** The category text in the language of the page (the caller gives it). */
  category: string;
  /** Rupees. */
  fee: number;
  lastDate: Date | string;
}
/** A `dl` of 4 pairs: Advt. no. | Category | Fee | Last date. */
export function ApplicationStrip(props: ApplicationStripProps): ReactElement;
```

```html
<dl class="rb-strip rb-compact">
  <div class="rb-strip-item">
    <dt>Advt. no.</dt>
    <dd>
      <span class="rb-strip-value"><span class="rb-id">WBPRB/RECT/01/2026</span></span
      ><span class="rb-strip-sep" aria-hidden="true">|</span>
    </dd>
  </div>
  <div class="rb-strip-item">
    <dt>Category</dt>
    <dd>
      <span class="rb-strip-value">General</span
      ><span class="rb-strip-sep" aria-hidden="true">|</span>
    </dd>
  </div>
  <div class="rb-strip-item">
    <dt>Fee</dt>
    <dd>
      <span class="rb-strip-value">₹170</span><span class="rb-strip-sep" aria-hidden="true">|</span>
    </dd>
  </div>
  <div class="rb-strip-item rb-strip-warning">
    <dt>Last date</dt>
    <dd><span class="rb-strip-value">15 January 2027, 11:59 pm</span></dd>
  </div>
</dl>
```

Use `Identifier` for the number, `formatMoney(fee, lang)`, `formatDateTime(lastDate, lang)`, the keys `frame.advtNo`, `frame.category`, `frame.fee`, `strip.lastDate`.

```ts
// fixtures/sample.ts: the sample of layout A (STRIP and STEPS of the test-case file).
export const LA = {
  strip: {
    advtNo: 'WBPRB/RECT/01/2026',
    category: { en: 'General', bn: 'সাধারণ' },
    fee: 170,
    lastDate: new Date('2027-01-15T18:29:00Z'),
  },
  stepHref: '/applications/A1/steps/1',
  steps: [
    { en: 'Personal details', bn: 'ব্যক্তিগত তথ্য' },
    { en: 'Service', bn: 'চাকরি' },
    { en: 'Communication and other details', bn: 'যোগাযোগ ও অন্যান্য তথ্য' },
    { en: 'Upload', bn: 'আপলোড' },
    { en: 'Preview and submit', bn: 'প্রিভিউ ও জমা' },
  ],
  draftSavedAt: '2026-12-12T09:24:00Z',
  eligibility: [
    {
      id: 'age',
      rule: 'Age on 1 January 2026: 18 to 27 years',
      result: 'meets',
      value: 'You are 23 years 4 months',
    },
    { id: 'height', rule: 'Height: 167 cm or more', result: 'fails', value: 'You gave 160 cm' },
  ],
} as const;
```

CSS: `.rb-portal .rb-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.5rem; margin: 0; }`; `.rb-strip-item { display: flex; align-items: baseline; gap: 0.25rem; }`; `dt { color: var(--ink-muted); }`; `dd { margin: 0; font-weight: 600; }`; `.rb-strip-sep { margin-left: 0.5rem; color: var(--line-strong); }`; `.rb-strip-warning { padding: 0.125rem 0.5rem; border-radius: var(--radius-base); background: var(--warning-soft); color: var(--warning-text); }` and `.rb-strip-warning dt { color: inherit; }`. The `.rb-id` inside the strip gets `font-size: inherit`.

- [ ] **Step 1: Write the failing tests.**
  - `ApplicationStrip.test.tsx`: `it('TC-R1-58-25 (a) application strip content and order', ...)`: 1 `dl`; its children are 4 `div`; the `dt` texts are `['Advt. no.', 'Category', 'Fee', 'Last date']`; the `.rb-strip-value` texts are `['WBPRB/RECT/01/2026', 'General', '₹170', '15 January 2027, 11:59 pm']`; the first value holds `span.rb-id`; 3 `.rb-strip-sep`, each with the text `|` and `aria-hidden="true"`, none in the last pair; `.rb-strip-warning` occurs 1 time, on the 4th `div`; no ` style="`. `it('TC-R1-58-25 (b) ... in Bengali', ...)`: `category` `সাধারণ`: the 4 `dt` texts are `t('bn', key)` of the 4 keys; `.rb-id` is `WBPRB/RECT/01/2026` with no `[০-৯]`; the fee is `₹১৭০`; the last date is `১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯`. Also: a `lastDate` that is not valid throws `RangeError`.
  - Counts: 38, `[4, 6, 1, 9, 15, 2, 1]`, `(38 + 16 + 1)` (see the table of "Task order").
  - `apps/ui-gallery/e2e/layout-a.spec.ts`: `test('TC-R1-58-26 strip warning colours and layout', ...)`: `application-strip` in each theme at `V1280`: `.rb-strip-warning` `color` and `background-color` are the computed `--warning-text` and `--warning-soft` of `html` (compare as `rgb(...)` with `parseCssColor` of `@prb/ui/testing`); `contrastRatio(color, background)` ≥ 4.5; the text `Last date` is visible; the 4 `.rb-strip-item` boxes have the same `top` (1 px). At `V320` with `size` `120`: `findReflowProblems(320)` is `[]`.
- [ ] **Step 2: Run and see the failure.** Unit: FAIL (module `../../src/layout/ApplicationStrip.js` not found; counts 37). Gallery: FAIL (status 404 for `/application-strip`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-25, TC-R1-58-26"`
- [ ] **Step 4: Write the code.** The component, `layout/index.ts` (export the component and its props type), `export * from './layout/index.js'` in `src/index.ts`, the CSS, `LA` in `sample.ts`, `fixtures/layout.tsx` with `export const layoutFixtures: FixtureMap = { 'application-strip': { portal: true, render: ... } }`, and `layoutFixtures` as the 7th map of `mergeFixtures` (update the comment "37 names").
- [ ] **Step 5: Run.** Unit all — PASS. Build the gallery; `e2e/layout-a.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): ApplicationStrip"`

---

### Task 8: HorizontalStepper

**Files:**

- Create: `packages/ui/src/layout/HorizontalStepper.tsx`
- Modify: `packages/ui/src/layout/index.ts`, `packages/ui/src/fixtures/layout.tsx`, `packages/ui/src/styles/portal.css`
- Test: `packages/ui/test/components/HorizontalStepper.test.tsx`, the 3 count tests, `apps/ui-gallery/e2e/layout-a.spec.ts`

**Interfaces:**

```ts
// 'use client' (the "All steps" button keeps a state)
export type StepperState = 'completed' | 'inProgress' | 'notStarted' | 'locked';
export interface StepperStep {
  name: string;
  state: StepperState;
  /** Exactly 1 step is the current step. */
  current?: boolean | undefined;
  /** Used only for a completed step that is not the current step. */
  href?: string | undefined;
}
export interface HorizontalStepperProps {
  lang: Lang;
  steps: readonly StepperStep[];
}
/** Throws Error('stepper: exactly one current step') when 0 or 2 or more steps are current. */
export function HorizontalStepper(props: HorizontalStepperProps): ReactElement;
```

```html
<nav class="rb-hstepper rb-compact" aria-label="Application steps">
  <p class="rb-hstepper-line">
    <span>Step 2 of 5: Service</span>
    <button
      type="button"
      class="rb-btn rb-btn-secondary rb-btn-sm rb-hstepper-toggle"
      aria-expanded="false"
      aria-controls="ID"
      hidden
    >
      All steps
    </button>
  </p>
  <ol class="rb-hstepper-list" id="ID">
    <!-- data-open only after hydration -->
    <li data-state="completed">
      <a href="/applications/A1/steps/1"
        ><span class="rb-hstep-mark" aria-hidden="true"><svg class="rb-icon" ...check /></span
        ><span class="rb-hstep-name">Personal details</span
        ><span class="rb-hstep-state">Completed</span></a
      >
    </li>
    <li data-state="inProgress" aria-current="step">
      <span class="rb-hstep-mark" aria-hidden="true">2</span
      ><span class="rb-hstep-name">Service</span><span class="rb-hstep-state">In progress</span>
    </li>
    <li data-state="notStarted">... 3 ... Not started</li>
    <li data-state="locked">
      <span class="rb-hstep-mark" aria-hidden="true"><svg ...lock /></span> ... Locked
    </li>
  </ol>
</nav>
```

- Mark: `completed` gives `Icon check` (also when the step is current: W5), `locked` gives `Icon lock`, else `formatNumber(k, lang)`.
- State texts: `frame.completed`, `frame.inProgress`, `frame.notStarted`, `stepper.locked`. The line is `t(lang, 'frame.progress', { n, total, step })` with `formatNumber`. The nav name is `frame.stepsLabel`. The button is `stepper.allSteps`.
- The button and the list work as the header menu: `useHydrated`, `hidden={!hydrated}`, `data-open={hydrated ? open : undefined}`, Escape closes and puts the focus on the button.
- CSS: at ≥ 768 px `.rb-hstepper-line { display: none }` and the list is `display: flex` (also for `[data-open='false']`), each `li` `flex: 1 1 0; min-width: 0`, `border-bottom: 3px solid transparent`, content padding `0.375rem 0.75rem`; `li[aria-current='step'] { background: var(--primary-soft); border-bottom: 3px solid var(--primary); }`; the list has `background: var(--surface)`, `border: var(--border-card) solid var(--line)`, `border-radius: var(--radius-base)`; the name is `font-weight: 600`, the state is `font-size: var(--density-help); color: var(--ink-muted)`; names wrap (`overflow-wrap: anywhere`, no `overflow: hidden`). In `(max-width: 767px)`: the line shows (`display: flex; justify-content: space-between; align-items: center; gap`), the list is a column; `.rb-hstepper-list[data-open='false'] { display: none }`; the button and each `li a` have `min-height: var(--target-min)` and `min-width: var(--target-min)`. A link in the list is ≥ 24 px high on a desktop (`min-height: var(--target-min)`).

- [ ] **Step 1: Write the failing tests.**
  - `HorizontalStepper.test.tsx` (steps from `LA.steps`: 1 `completed` with `href` `LA.stepHref`, 2 `inProgress` and `current`, 3 and 4 `notStarted`, 5 `locked`):
    - `it('TC-R1-58-27 stepper states, links and aria-current', ...)`: 1 `nav` with `aria-label="Application steps"`; 1 `ol` with 5 `li`; step 1: `a[href="/applications/A1/steps/1"]` that contains `Personal details` and `Completed`, with `svg[aria-hidden="true"]`; step 2: no `a`, `aria-current="step"`, `In progress`; steps 3, 4: no `a`, no `aria-current`, `Not started`; step 5: no `a`, `Locked`, `svg[aria-hidden="true"]`; `host.querySelectorAll('[aria-current]')` has length 1; the line text is `Step 2 of 5: Service`; the button `All steps` has `aria-controls` = `ol.id`; no ` style="`.
    - `it('TC-R1-58-28 stepper boundaries', ...)`: (a) current 1 `inProgress`, 2 to 4 `notStarted`, 5 `locked`: 0 `a`; `li:first-child` has `aria-current="step"`. (b) 1 to 4 `completed` with `href`, 5 `inProgress` and current: 4 `a`; the 5th `li` has `aria-current="step"` and no `a`. (c) step 2 `completed` and current, with `href`: it shows `svg` and `Completed`, has `aria-current="step"` and no `a`. (d) 2 current steps: `expect(() => render).toThrow(new Error('stepper: exactly one current step'))`; 0 current steps: the same error.
    - `it('TC-R1-58-30 (unit) the All steps button opens and closes the list', ...)` with `@testing-library/react`: after hydration the button is not hidden and the list has `data-open="false"`; click: `aria-expanded="true"`, `data-open="true"`; `fireEvent.keyDown(document, { key: 'Escape' })`: closed and the button has the focus. Server markup: no `data-open`, the button has `hidden`. `lang` `bn`: the line has `২` and `৫`, the Bengali step name, and no `[0-9]`.
  - Counts: 39, n = 2, `(39 + 16 + 2)`.
  - `layout-a.spec.ts`:
    - `test('TC-R1-58-29 stepper on a desktop', ...)`: `horizontal-stepper` at `V1280` in each theme: the 5 `li` boxes have the same `top`; `li[aria-current="step"]`: `background-color` = computed `--primary-soft`, `border-bottom-width` `3px`, `border-bottom-style` `solid`, `border-bottom-color` = computed `--primary`. Press `Tab` until the focus is in `.rb-hstepper`: the focused element is the link of step 1; the next `Tab` leaves the stepper; the ring is `3px solid` with `RING[theme].page`; `Enter` loads `/applications/A1/steps/1` (the gallery answers 404; assert the URL). `lang` `bn`, `V1200`, `size` `120`: `findReflowProblems(1200)` is `[]`; for each `.rb-hstep-name`, `scrollWidth <= clientWidth` and the box is inside its `li`.
    - `test('TC-R1-58-30 stepper on a phone', ...)`: `V390`, `en`. (1) The text `Step 2 of 5: Service` is visible; the 5 `li` are hidden; `All steps` has `aria-expanded="false"`, `aria-controls` = id of the list, box ≥ 44 x 44. (2) Click: `aria-expanded="true"`; 5 `li` visible with their state texts; step 1 is a link. (3) `Escape`: the list is hidden; `All steps` is focused. `lang` `bn`: the line matches `/২.*৫/` and has no `[0-9]`.
  - Fixture `horizontal-stepper` (`portal: true`): the parameter `current` is `1`, `2` (default) or `5` and gives the steps of TC-R1-58-28 (a), TC-R1-58-27, TC-R1-58-28 (b); the names are `LA.steps[i][lang]`.
- [ ] **Step 2: Run and see the failure** (module not found; counts; 404).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-27, TC-R1-58-28, TC-R1-58-29, TC-R1-58-30"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** Unit all — PASS. Gallery `e2e/layout-a.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): HorizontalStepper with the All steps list on a phone"`

---

### Task 9: fieldSpan and FieldGrid

**Files:**

- Create: `packages/ui/src/layout/fieldSpan.ts`, `packages/ui/src/layout/FieldGrid.tsx`
- Modify: `packages/ui/src/layout/index.ts`, `packages/ui/src/fixtures/layout.tsx`, `packages/ui/src/styles/portal.css`
- Test: `packages/ui/test/components/FieldGrid.test.tsx`, the 3 count tests, `apps/ui-gallery/e2e/layout-a.spec.ts`

**Interfaces:**

```ts
// layout/fieldSpan.ts (pure; revamp §6.4)
export type FieldSpan = 1 | 2 | 3;
export interface SpanField {
  /** 'text' | 'number' | 'date' | 'pick_list' | 'yes_no' | 'address' | 'table' | 'upload'. */
  type: string;
  maxLength?: number | undefined;
  options?: readonly unknown[] | undefined;
  /** How a pick_list shows. Default 'select'. */
  control?: 'select' | 'radios' | undefined;
}
/**
 * text: maxLength 1 to 60 gives 1; more than 60 or no maxLength gives 2.
 * number, date, yes_no: 1. pick_list: 2 when control is 'radios' and it has more than 4 options, else 1.
 * address, table, upload: 3. A type that is not known: 3. A `span` key of the field is not read.
 */
export function fieldSpan(field: SpanField): FieldSpan;

// layout/FieldGrid.tsx
export function FieldGrid(props: { children: ReactNode }): ReactElement; // <div class="rb-fieldgrid rb-compact">
export function FieldGridItem(props: { span?: FieldSpan; children: ReactNode }): ReactElement; // <div class="rb-span-1|2|3">
```

```css
.rb-portal .rb-fieldgrid {
  --fg-cols: 3;
  display: grid;
  align-items: start;
  gap: var(--density-gap-row) var(--density-gap-col);
  /* At most --fg-cols columns; fewer when a column would be less than --grid-col-min (A+).
     The 1px stops a rounding error that would drop 1 column. */
  grid-template-columns: repeat(
    auto-fill,
    minmax(
      min(
        100%,
        max(
          var(--grid-col-min),
          calc((100% - (var(--fg-cols) - 1) * var(--density-gap-col)) / var(--fg-cols) - 1px)
        )
      ),
      1fr
    )
  );
}
.rb-portal .rb-span-2 {
  grid-column: span 2;
}
.rb-portal .rb-span-3 {
  grid-column: 1 / -1;
}
@media (max-width: 1199px) {
  .rb-portal .rb-fieldgrid {
    --fg-cols: 2;
  }
  .rb-portal .rb-span-2 {
    grid-column: 1 / -1;
  }
}
@media (max-width: 767px) {
  .rb-portal .rb-fieldgrid {
    --fg-cols: 1;
  }
}
```

Limit: at ≥ 1200 px a `rb-span-2` item needs a grid that is 2 columns wide or more (`2 * 15rem` + the gap). Layout A always gives this width. Write this limit in the comment of `FieldGrid.tsx`.

Fixture `field-grid` (`portal: true`): a `section.rb-stepcard-body` is not ready yet, so the fixture renders `<div class="rb-la-card rb-compact">` (CSS: `.rb-portal .rb-la-card { padding: var(--density-card-pad); background: var(--surface); border: var(--border-card) solid var(--line); border-radius: var(--radius-lg); }`) with a paragraph of body text (`data-testid="body"`) and a `FieldGrid` of 6 items in this order: `TextField` (`maxLength` 60, with a `hint`, span 1), `SelectField` (span 1), `TextField` (span 1), `TextField` (`maxLength` 200, span 2), `TextField` (span 1), `TextField` (address line, span 3). Each span comes from `fieldSpan`. Labels are `t(lang, 'profile.field.*')` keys.

- [ ] **Step 1: Write the failing tests.**
  - `FieldGrid.test.tsx`:
    - `it('TC-R1-58-31 span by field type, with the boundaries', ...)`: `fieldSpan({ type: 'text', maxLength: n })` for 1, 60, 61, 500 gives 1, 1, 2, 2; `{ type: 'text' }` gives 2; `number`, `date`, `yes_no` give 1; `{ type: 'pick_list', options: 12 items }` gives 1; `{ type: 'pick_list', control: 'radios', options: 4 items }` gives 1; 5 items gives 2; `{ type: 'pick_list', control: 'select', options: 5 items }` gives 1; `address`, `table`, `upload` give 3; `{ type: 'x' }` gives 3; `fieldSpan({ type: 'number', span: 3 } as SpanField)` gives 1 and `fieldSpan({ type: 'address', span: 1 } as SpanField)` gives 3.
    - `it('TC-R1-58-33 the span is a class, not an inline style', ...)`: `FieldGrid` with 3 `FieldGridItem` of span 1, 2, 3: the root class is `rb-fieldgrid rb-compact`; the children classes are `['rb-span-1', 'rb-span-2', 'rb-span-3']`; no `span` prop gives `rb-span-1`; `host.querySelectorAll('[style]')` has length 0.
  - Counts: 40, n = 3, `(40 + 16 + 3)`.
  - `layout-a.spec.ts` (fixture `field-grid`; helper `sizes()` reads, with `getComputedStyle`: the `height` of the first `.rb-input` and of `.rb-select`, `row-gap` and `column-gap` of `.rb-fieldgrid`, the 4 paddings of `.rb-la-card`, `font-size` and `font-weight` of the first `.rb-label`, `font-size` of `[data-testid="body"]` and of `.rb-hint`):
    - `test('TC-R1-58-04 desktop compact sizes at 1280 px', ...)`: `V1280`, then `V768`: input `32px`, select `32px`, row gap `10px`, column gap `14px`, each padding ≥ 12 and ≤ 16 px, label `12.5px` and `600`, body `14px`, help `11.5px`.
    - `test('TC-R1-58-05 phone compact sizes at 390 px and at the 767 px boundary', ...)`: `V390`, then `V767`: `44px`, `44px`, `12px`, `12px`, each padding `12px`, `14px`, `16px`, `13px`. At `V768` the input is `32px`.
    - `test('TC-R1-58-06 text size A- and A+ scale the desktop sizes', ...)`: `V1280`. `size` `90`: `28.8px`, row gap `9px`, column gap `12.6px`, label `11.25px`, body `12.6px`, help `10.35px`, padding = the `size=100` value x 0.9. `size` `120`: `38.4px`, `12px`, `16.8px`, `15px`, `16.8px`, `13.8px`, padding x 1.2. Use `toBeCloseTo(value, 1)`.
    - `test('TC-R1-58-32 field grid columns at each breakpoint', ...)`: count `getComputedStyle(grid).gridTemplateColumns.split(' ').length`. `V1600`, `V1200`: 3; the span-2 item is as wide as 2 columns + 1 gap; the span-3 item is as wide as the grid. `V1199`, `V768`: 2; span-2 and span-3 are as wide as the grid. `V767`, `V320`: 1; each item is as wide as the grid. At each width: for 2 items in DOM order, `b.top > a.top + 0.5` or (`|b.top - a.top| <= 0.5` and `b.left > a.left`).
- [ ] **Step 2: Run and see the failure** (module not found; counts; 404).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-04, TC-R1-58-05, TC-R1-58-06, TC-R1-58-31, TC-R1-58-32, TC-R1-58-33"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** Unit all — PASS. Gallery `e2e/layout-a.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): FieldGrid with spans from the field type"`

---

### Task 10: StepCard, GroupHeading, ReadOnlyField

**Files:**

- Create: `packages/ui/src/layout/StepCard.tsx`, `GroupHeading.tsx`, `ReadOnlyField.tsx`
- Modify: `packages/ui/src/layout/index.ts`, `packages/ui/src/fixtures/layout.tsx`, `packages/ui/src/styles/portal.css`
- Test: `packages/ui/test/components/StepCard.test.tsx`, `GroupHeading.test.tsx`, `ReadOnlyField.test.tsx`, the 3 count tests, `apps/ui-gallery/e2e/layout-a.spec.ts`

**Interfaces:**

```ts
export interface StepCardProps {
  lang: Lang;
  /** The id of the card; the title has the id `${id}-title`. */
  id: string;
  title: string;
  step: number;
  total: number;
  draftSavedAt?: Date | string | undefined;
  /** Default: t(lang, 'apply.saveContinue'). */
  primaryLabel?: string | undefined;
  busy?: boolean | undefined;
  /** With it, the foot has the secondary button "Save draft". */
  onSaveDraft?: (() => void) | undefined;
  children: ReactNode;
}
export function StepCard(props: StepCardProps): ReactElement;

export interface GroupHeadingProps {
  lang: Lang;
  title: string;
  /** In the language of the page. */ editHref?: string | undefined;
}
export function GroupHeading(props: GroupHeadingProps): ReactElement;

export interface ReadOnlyFieldProps {
  lang: Lang;
  label: string;
  value?: string | undefined;
}
export function ReadOnlyField(props: ReadOnlyFieldProps): ReactElement;
```

```html
<section class="rb-stepcard rb-compact" aria-labelledby="ID-title">
  <div class="rb-stepcard-head">
    <h2 id="ID-title">Service</h2>
    <p class="rb-stepcard-step">Step 2 of 5</p>
    <p class="rb-stepcard-saved" role="status">Draft saved at 2:54 pm</p>
    <!-- empty text when there is no draftSavedAt -->
  </div>
  <div class="rb-stepcard-body">{children}</div>
  <div class="rb-stepcard-foot">
    <div class="rb-stepcard-actions">
      <button type="submit" class="rb-btn rb-btn-primary">Save and continue</button>
      <button type="button" class="rb-btn rb-btn-secondary">Save draft</button>
      <!-- only with onSaveDraft -->
    </div>
    <p class="rb-stepcard-note">Fields marked * are required.</p>
  </div>
</section>

<div class="rb-grouphead">
  <h3>From your profile</h3>
  <a class="rb-grouphead-link" href="/profile#personal">Edit profile</a>
</div>

<div class="rb-rofield" role="group" aria-labelledby="ID">
  <span class="rb-label" id="ID">Name</span><span class="rb-rofield-value">Ananya Mondal</span>
</div>
```

- `StepCard` uses `Button` (`variant` `primary` with `type="submit"` and `busy`; `variant` `secondary` with `onClick={onSaveDraft}`), `formatNumber` for `step` and `total`, `t(lang, 'frame.stepOf', ...)`, `t(lang, 'apply.savedAt', { time: formatTime(draftSavedAt, lang) })`, `field.requiredNote`, `apply.saveDraft`. `step` or `total` that is not an integer ≥ 1, or `step > total`, throws `RangeError('step must be 1 to total')`. The host puts the card inside its `form`.
- `ReadOnlyField` uses `useId()`. An empty value (`undefined`, `''` or only spaces) shows `t(lang, 'profile.notGiven')` in `<span class="rb-rofield-value rb-muted">`.
- CSS: `.rb-stepcard { background: var(--surface); border: var(--border-card) solid var(--line); border-radius: var(--radius-lg); }`; head, body and foot have `padding: var(--density-card-pad)`; head: `display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 0.75rem; border-bottom: var(--border-card) solid var(--line-soft)`; `h2 { margin: 0; font-size: 1.0625rem; line-height: 1.5rem; }`; `.rb-stepcard-step, .rb-stepcard-saved, .rb-stepcard-note { margin: 0; font-size: var(--density-help); line-height: 1rem; color: var(--ink-muted); }`; `.rb-stepcard-saved, .rb-stepcard-note { margin-left: auto; }`; foot: `display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; border-top: var(--border-card) solid var(--line-soft); background: var(--surface-sunken); border-radius: 0 0 var(--radius-lg) var(--radius-lg)`; `.rb-stepcard-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }`. In `(max-width: 767px)`: the foot and the actions are columns (`flex-direction: column; align-items: stretch`), `.rb-stepcard-note { margin-left: 0; }`, `.rb-stepcard-saved { margin-left: 0; flex-basis: 100%; }`.
  `.rb-grouphead { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin: 0 0 0.5rem; }`; `.rb-grouphead h3 { margin: 0; font-size: var(--density-help); line-height: 1rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); }`; `.rb-grouphead-link { display: inline-flex; align-items: center; min-height: var(--target-min); min-width: var(--target-min); font-size: var(--density-label); }`; `.rb-grouphead:not(:first-child) { margin-top: 0.875rem; }`.
  `.rb-rofield { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; }`; `.rb-rofield-value { display: flex; align-items: center; min-height: var(--density-control-h); padding: 0.25rem 0.5rem; border: var(--border-card) dashed var(--line-strong); border-radius: var(--radius-base); color: var(--ink); overflow-wrap: anywhere; }`.

- [ ] **Step 1: Write the failing tests.**
  - `StepCard.test.tsx`: `it('TC-R1-58-38 step card head, body and foot', ...)`: (a) `title` `Service`, `step` 2, `total` 5, `draftSavedAt` `2026-12-12T09:24:00Z`, `onSaveDraft` a spy, a child `<p>body</p>`: 1 `h2` `Service`; the text `Step 2 of 5`; exactly 1 `[role="status"]` with the text `Draft saved at 2:54 pm`; the body holds the child; the foot has `button.rb-btn-primary[type="submit"]` `Save and continue` and `button.rb-btn-secondary[type="button"]` `Save draft`; exactly 1 `.rb-btn-primary`; the text `Fields marked * are required`; with `@testing-library/react`, a click on `Save draft` calls the spy 1 time. (b) no `onSaveDraft`, no `draftSavedAt`: no `Save draft`; the text has no `Draft saved`; 1 `[role="status"]` with empty text. (c) `lang` `bn`: `h2` is the given title; the step text is `t('bn', 'frame.stepOf', { n: '২', total: '৫' })`; the status text is `t('bn', 'apply.savedAt', { time: 'দুপুর ২:৫৪' })`; the head `textContent` has no `[0-9]`; the buttons are `t('bn', 'apply.saveContinue')` and `t('bn', 'apply.saveDraft')`. Also: `step` 6 of 5 throws `RangeError`.
  - `GroupHeading.test.tsx`: `it('TC-R1-58-40 group heading with an optional Edit profile link', ...)`: (a) `title` `From your profile`, `editHref` `/profile#personal`: 1 `h3` with that text; in the same `.rb-grouphead`, `a[href="/profile#personal"]` `Edit profile`. (b) `For this advertisement`, no `editHref`: 1 `h3`, 0 `a`. (c) `lang` `bn` with the `bn` title of `apply.group.profile`: the link text is `t('bn', 'apply.editProfile')` and it is an `a` with the `href`. In a `StepCard`: the heading tags in document order are `['H2', 'H3']`. Also `t('en', 'apply.group.profile')` is `From your profile` and `t('en', 'apply.group.advertisement')` is `For this advertisement`.
  - `ReadOnlyField.test.tsx`: `it('TC-R1-58-41 read-only field with a dashed border', ...)`: (a) `Name` / `Ananya Mondal`: `[role="group"]` whose `aria-labelledby` is the id of the element with the text `Name`; `.rb-rofield-value` `Ananya Mondal`; 0 `input`, `select`, `textarea`. (b) `নাম` / `অনন্যা মণ্ডল`: the value text is whole. (c) a value of 200 characters: the value text has length 200. (d) `''`, `'   '` and no value: `Not given` (`t('bn', 'profile.notGiven')` in `bn`). In `portal.css`: `.rb-portal .rb-rofield-value` has a `border` that is `var(--border-card) dashed var(--line-strong)`.
  - Counts: 43, n = 6, `(43 + 16 + 6)`.
  - `layout-a.spec.ts`:
    - `test('TC-R1-58-39 step card layout on a desktop and a phone', ...)`: `step-card`, `en` and `bn`. `V1280`: the right edge of `.rb-stepcard-saved` = the right edge of the head content box (head `right` - `padding-right`), and the same for `.rb-stepcard-note` and the foot (1 px). `V390`: the width of the primary button = the foot content width (1 px). `V320`, `size` `120`: `findReflowProblems(320)` is `[]`.
    - `test('TC-R1-58-40 (gallery) the group heading is in small capitals', ...)`: `group-heading`: `h3` `text-transform` is `uppercase`; the link `Edit profile` is visible.
    - `test('TC-R1-58-41 (gallery) the read-only box', ...)`: `read-only-field` in each theme at `V1280`: `.rb-rofield-value` `border-top-style` `dashed`, `border-top-width` `1px`; `contrastRatio(color, bgOf(value))` ≥ 4.5 for the value and for `Not given`. At `V320`: `findReflowProblems(320)` is `[]` (the fixture has the 200-character value).
  - Fixtures (`portal: true`): `step-card` (title `LA.steps[1]`, 2 of 5, `LA.draftSavedAt`, a no-op `onSaveDraft` from a small client host in `fixtures/layout.tsx` or a server render without the handler and a param `draft=0` that hides the button: use the client host `StepCardHost` in a new file `fixtures/layout-host.tsx` with `'use client'`); `group-heading` (the 2 headings, the first with the edit link); `read-only-field` (the 4 cases of TC-R1-58-41).
- [ ] **Step 2: Run and see the failure** (modules not found; counts; 404).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-38, TC-R1-58-39, TC-R1-58-40, TC-R1-58-41"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** Unit all — PASS. Gallery `e2e/layout-a.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): StepCard, GroupHeading and ReadOnlyField"`

---

### Task 11: SideColumn, WorkspaceLayout and the full fixture `layout-a`

**Files:**

- Create: `packages/ui/src/layout/SideColumn.tsx`, `packages/ui/src/layout/WorkspaceLayout.tsx`
- Modify: `packages/ui/src/layout/index.ts`, `packages/ui/src/fixtures/layout.tsx`, `packages/ui/src/styles/portal.css`, `apps/ui-gallery/app/[fixture]/page.tsx` (no change is needed if `layout-a` is `fullPage`; check the `h1` rule)
- Test: `packages/ui/test/components/SideColumn.test.tsx`, the 3 count tests, `apps/ui-gallery/e2e/layout-a.spec.ts`

**Interfaces:**

```ts
import type { EligibilityRow } from '../content/EligibilityList.js';

export interface HelpLinks {
  information: string;
  howToApply: string;
  faq: string;
  query: string;
}

/** No rows: nothing renders. */
export function EligibilityCard(props: {
  lang: Lang;
  rows: readonly EligibilityRow[];
}): ReactElement | null;
export function HelpCard(props: { lang: Lang; links: HelpLinks }): ReactElement;
export interface SideColumnProps {
  lang: Lang;
  eligibility: readonly EligibilityRow[];
  help: HelpLinks;
}
export function SideColumn(props: SideColumnProps): ReactElement; // <div class="rb-sidecol rb-compact">

/** The main grid of layout A: the children (the step card) first in the DOM, then the side column. */
export function WorkspaceLayout(props: { side: ReactNode; children: ReactNode }): ReactElement;
// <div class="rb-workspace"><div class="rb-workspace-main">{children}</div><div class="rb-workspace-side">{side}</div></div>
```

- `EligibilityCard`: `<section class="rb-sidecard" aria-labelledby="ID"><h2 id="ID">Eligibility check</h2><table class="rb-sidetable"><thead><tr><th scope="col">Rule</th><th scope="col">Result</th></tr></thead><tbody><tr><th scope="row">{rule}<span class="rb-sidetable-value">{value}</span></th><td><span class="rb-badge rb-badge-success"><Icon name="check"/>Meets the rule</span></td></tr>...`. Result `meets`: `rb-badge-success`, `check`, `eligible.meets`. `fails`: `rb-badge-danger`, `alert`, `eligible.fails`. `unknown`: `rb-badge-info`, `info`, `eligible.unknown`. Keys: `apply.eligibility.title`, `side.rule`, `side.result`. The table keeps `display: table` at each width (it has 2 columns), so it keeps its semantics.
- `HelpCard`: `<section class="rb-sidecard" aria-labelledby="ID"><h2 id="ID">Help</h2><ul class="rb-sidelinks">` with 4 `li > a` in this order: `side.information`, `nav.how`, `side.faq`, `footer.linkQuery`. The caller gives the `href` values in the language of the page.
- CSS: `.rb-workspace { display: grid; grid-template-columns: minmax(0, 1fr) var(--side-col); gap: 1rem; align-items: start; }`; in `(max-width: 1199px)`: `grid-template-columns: minmax(0, 1fr)`. `.rb-sidecol { display: grid; gap: 0.75rem; }`; `.rb-sidecard { padding: var(--density-card-pad); background: var(--surface); border: var(--border-card) solid var(--line); border-radius: var(--radius-lg); }`; `.rb-sidecard h2 { margin: 0 0 0.5rem; font-size: 0.9375rem; line-height: 1.25rem; }`; `.rb-sidetable { width: 100%; border-collapse: collapse; }`, cells `padding: 0.375rem 0; border-top: var(--border-card) solid var(--line-soft); text-align: left; vertical-align: top; font-weight: 400`, head cells `font-size: var(--density-help); color: var(--ink-muted); font-weight: 600`, the result column `text-align: right; padding-left: 0.5rem`, `.rb-sidetable-value { display: block; font-size: var(--density-help); color: var(--ink-muted); }`, `.rb-sidetable .rb-badge { white-space: normal; }`; `.rb-sidelinks { list-style: none; margin: 0; padding: 0; }`, `.rb-sidelinks a { display: inline-flex; align-items: center; min-height: var(--target-min); min-width: var(--target-min); }`. Title line of the fixture: `.rb-la-title { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.25rem 1rem; margin: 0 0 0.75rem; }`, `.rb-la-title h1 { margin: 0; font-size: 1.3125rem; line-height: 1.75rem; }` (21 px). `.rb-portal .rb-hstepper { margin: 0 0 0.75rem; }`.

Fixture `layout-a` (`fullPage: true`): `PortalShell` signed in as `S` (as `shell()` of `fixtures/shell.tsx`; export that helper or move it to a shared file) with: `<div class="rb-la-title"><h1>{post}</h1><ApplicationStrip .../></div>`, `HorizontalStepper` (the steps of TC-R1-58-27), `WorkspaceLayout` with `side={<SideColumn .../>}` and the child `StepCard` (through `StepCardHost`) that holds `GroupHeading` (`apply.group.advertisement`) and a `FieldGrid` of 9 `FieldGridItem` of span 1: 6 `TextField` (`maxLength` 60) and 3 `SelectField`. The 9 labels are `t(lang, key)` of the constant `LONGEST_LABEL_KEYS`: the 9 keys that start with `profile.field.` and have the longest `bn` values. Find them with a one-time script and write them as a constant.

- [ ] **Step 1: Write the failing tests.**
  - `SideColumn.test.tsx`: `it('TC-R1-58-36 side column cards: Eligibility check and Help', ...)`: `SideColumn` with `LA.eligibility` and 4 `href` values: a `section` with the `h2` `Eligibility check`; 1 `table` with the column heads `['Rule', 'Result']` and 2 body rows; the rule cells contain `Age on 1 January 2026: 18 to 27 years` and `Height: 167 cm or more`; the result cells hold `.rb-badge.rb-badge-success` `Meets the rule` and `.rb-badge.rb-badge-danger` `Does not meet the rule`, each with `svg[aria-hidden="true"]`; a `section` with the `h2` `Help` and 4 links in the order `['Information to applicants', 'How to apply', 'FAQ', 'Raise a query']` with the given `href` values. A row with `unknown` shows `Checked in the application form` in `.rb-badge-info`. No rows: no table and no `Eligibility check`; the Help card stays. `WorkspaceLayout` with a child `<section id="card"/>` and `side={<div id="side"/>}`: `#card` comes before `#side` (`compareDocumentPosition`). `it('TC-R1-58-34 (fixture) the 9 labels of layout-a are the longest Bengali field labels', ...)`: the 9 keys of `LONGEST_LABEL_KEYS` are the 9 `profile.field.*` keys with the longest `bn` values (compute in the test).
  - Counts: 45, n = 8, `(45 + 16 + 8)`.
  - `layout-a.spec.ts`:
    - `test('TC-R1-58-37 side column beside the card at 1200 px or more, under it below', ...)`: `layout-a`, `en`. `V1280`, `V1200`: `.rb-workspace-side` width 300; its `left` > the `right` of `.rb-stepcard`; the 2 `top` values are equal (1 px). `V1199`, `V390`: the side `top` ≥ the card `bottom`; the 2 widths are equal (1 px). Each width: `scrollWidth` = `clientWidth`. `V390`: `page.getByRole('table')` has count 1, with 2 `columnheader` and 2 body rows that each have 1 `rowheader` and 1 `cell`.
    - `test('TC-R1-58-34 with A+ the grid goes to fewer columns before a label is cut', ...)`: `layout-a` in `bn`, then `en`. `V1280` `size` `100`: 3 columns. `V1280` `size` `120`: 2 columns. `V1200` `size` `120`: 2 columns. Each case: for each `.rb-fieldgrid .rb-label`, `scrollWidth <= clientWidth`; no label box overlaps the box of a `.rb-span-1` item of another column; `findReflowProblems(width)` is `[]`.
    - `test('TC-R1-58-35 a step of 9 fields fits on 1 screen at 1280 px', ...)`: `layout-a`, `en`, `size` `100`, `V1280`, `window.scrollY` 0: the `bottom` of `.rb-stepcard-foot` ≤ 800; the button `Save and continue`, the banner, `.rb-strip`, `.rb-hstepper` and the 9 controls each have `bottom` ≤ 800 and `top` ≥ 0.
    - `test('TC-R1-58-07 target sizes stay at the minimum at every text size', ...)`: `layout-a`, `en`. Collect each visible `a`, `button`, `input:not([type=hidden])`, `select` (box > 1 x 1 px). (a) `V1280`, `size` `90`: width and height ≥ 24 (0.5 px). (b) `V390`, `size` `90`; click `Menu`; click `All steps`: width and height ≥ 44; each `.rb-input` height is 44 (not 39.6). (c) `V390`, `size` `120`: each `.rb-input` height is 52.8.
- [ ] **Step 2: Run and see the failure** (modules not found; counts; 404 for `/layout-a`).
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-07, TC-R1-58-34, TC-R1-58-35, TC-R1-58-36, TC-R1-58-37"`
- [ ] **Step 4: Write the code.** If a target in TC-R1-58-07 is too small, add `min-height` and `min-width` with `var(--target-min)` to its rule in `portal.css`; do not change a rule outside the portal scope.
- [ ] **Step 5: Run.** Unit all — PASS. Gallery `e2e/layout-a.spec.ts`, `e2e/console-sizes.spec.ts` — PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): SideColumn, WorkspaceLayout and the layout-a fixture"`

---

### Task 12: Checks on all new parts in the gallery (test code; repair what fails)

These tests check finished code. If a test fails, commit it as `test(red): <IDs>`, then repair the code and commit `fix(ui): ...`. If all pass at once, commit them as `test: <IDs>` and say in the PR body that they passed at once.

**Files:**

- Create: `packages/ui/test/layout-log.test.tsx`, `apps/ui-gallery/e2e/layout-a-a11y.spec.ts`
- Modify: `packages/ui/test/static-rules.test.ts`, `apps/ui-gallery/e2e/a11y.spec.ts`

- [ ] **Step 1: Write the tests.**
  - `layout-log.test.tsx`: `it('TC-R1-58-46 the new components log no candidate value', ...)`: `vi.spyOn(console, m)` for `log`, `info`, `warn`, `error`, `debug`. With `@testing-library/react` render: `PortalShell` signed in as `S`; `ApplicationStrip` with `LA.strip`; `HorizontalStepper`; `FieldGrid` with items; `StepCard`; `GroupHeading`; `ReadOnlyField` with `Ananya Mondal`; `SideColumn`; `WorkspaceLayout`. Click `Menu`, click `All steps`, press Escape. Each spy has 0 calls.
  - `static-rules.test.ts`: `it('TC-R1-58-46 no source file of the layout and the shell has a console call', ...)`: `matches(sourceFiles.filter((file) => /src\/(layout|shell)\//.test(file.path)), [/console\./])` is `[]`; the list has ≥ 14 files; a file in memory with `console.log(name)` is found. `it('TC-R1-58-33 (package) the layout-A components are exports of @prb/ui', ...)`: each of `ApplicationStrip`, `HorizontalStepper`, `FieldGrid`, `FieldGridItem`, `fieldSpan`, `StepCard`, `GroupHeading`, `ReadOnlyField`, `SideColumn`, `EligibilityCard`, `HelpCard`, `WorkspaceLayout`, `formatTime` is a function of `ui`.
  - `a11y.spec.ts`: the 8 new names are in `BENGALI`. The loop of TC-R1-38-83 then runs for each new fixture (TC-R1-58-33, gallery part): 0 inline styles and 0 CSP errors. Add to `VARIANTS`: `horizontal-stepper` with `current` `1` and `5`.
  - `layout-a-a11y.spec.ts`:
    - `test('TC-R1-58-43 axe finds no violation in the new fixtures in the 3 themes', ...)` (1 test for each fixture, as the loop of TC-R1-38-74): fixtures `application-strip`, `horizontal-stepper` (`current` 1, 2, 5), `field-grid`, `side-column`, `step-card`, `group-heading`, `read-only-field`, `layout-a`, `portal-shell` (`signedIn=1` and signed out), `portal-header` (`flow=1`); `en` and `bn`; 3 themes; `V1280` and `V320`: `runAxe` gives 0 violations and the page has 1 `h1`. At `V390`: `horizontal-stepper` with the list open (click `All steps`), `portal-shell` and `layout-a` with the menu open: 0 violations. `Object.keys(fixtures)` has length 45.
    - `test('TC-R1-58-44 (a) no content is lost at 320 px with 120 % text', ...)`: each fixture above at `V320` with `size` `120`; click `Menu` and `All steps` where they are visible: `findReflowProblems(320)` is `[]` and `scrollWidth` is 320.
    - `test('TC-R1-58-47 (b) each focused control of layout-a has the focus ring', ...)`: as TC-R1-38-78 (gallery) with `focusedOutline`, on `layout-a` at `V1280` in each theme, up to 120 `Tab` presses: `outline` `3px solid`; colour `RING[theme].inverse` inside `.rb-footer`, else `RING[theme].page` (`rgb(179, 92, 0)`, `rgb(255, 181, 71)`, `rgb(0, 229, 255)`); offset `0px` for `.rb-input`, `.rb-select`, else `2px`; `contrastRatio(colour, ground)` ≥ 3; more than 25 controls seen.
- [ ] **Step 2: Run.** Unit all; build the gallery; run the **whole** gallery suite: `corepack pnpm exec playwright test`. Expected: PASS. Repair a failure as the note at the top of this task says.
- [ ] **Step 3: Commit.** `git commit -m "test: TC-R1-58-33, TC-R1-58-43, TC-R1-58-44 (a), TC-R1-58-46, TC-R1-58-47 (b)"`

---

### Task 13: Checks on the portal pages (test code; repair what fails)

The same rule as Task 12 for red and green.

**Files:**

- Modify: `apps/portal/e2e/frame.spec.ts`
- Create: `apps/portal/e2e/profile/frame.spec.ts`

- [ ] **Step 1: Write the tests.**
  - `e2e/frame.spec.ts` (project `chromium`, pages `/` and `/log-in`):
    - `test('TC-R1-58-44 (b) / and /log-in lose no content at 320 px with 120 % text', ...)`: `V320`, cookie size `120`; on `/` click `Menu`; on `/log-in` click `Text size and contrast`: `findReflowProblems(320)` is `[]` before and after the click; `scrollWidth` is 320.
    - `test('TC-R1-58-45 axe on / and /log-in with the new frame', ...)`: 3 themes (`setDisplayCookies`), `V1280` and `V390` (panel open at `V390`): `axeViolations(page)` is `[]`. On `/`: 1 `banner`, 1 `navigation` named `Main`, 1 `main#main`, 1 `contentinfo`. On `/log-in`: 1 `banner`, 0 `navigation` named `Main`, 1 `main#main`, 1 `contentinfo`.
  - `e2e/profile/frame.spec.ts` (project `profile`; `test`, `expect` from `./fixtures`; `const account = await world.seedAccount(A1); await world.logIn(page, A1);`; `REG` = the registration number field of `account`, read its name in `world.ts`):
    - `test('TC-R1-58-17 skip link stays first; display controls still work', ...)`: `/profile` at `V1280`. (1) `Tab`: the focused element is the visible link `Skip to main content`; `Enter`: `document.activeElement.closest('main#main')` is not `null`. The header shows `ANANYA MONDAL` and `REG`. (2) 2 times `clickAndLoad(page, A+ Larger text)`: `html` has `data-text-size="120"` and `font-size` `19.2px`; the header is in menu mode (`Menu` visible): click `Menu`, then no item of the panel is outside the viewport width and `findReflowProblems(1280)` is `[]`. Set the size back to `100` with `A Normal text size`. (3) `clickAndLoad(Dark)`: `data-theme="dark"`; the header still shows the name and `REG`. (4) `clickAndLoad(বাংলা)`: the URL ends with `/bn/profile`; the header shows `ANANYA MONDAL`, `REG` in `.rb-id` and the link `লগ আউট`.
    - `test('TC-R1-58-44 (b), TC-R1-58-45 /profile with the new frame', ...)`: `axeViolations` is `[]` in the 3 themes (`setDisplayCookies(context, { theme }, ORIGIN)`) at `V1280` and at `V390` with the menu open; the 4 landmarks; at `V320` with size `120`: `findReflowProblems(320)` is `[]` with the menu closed and open.
    - `test('TC-R1-58-47 (a) /profile loads fonts and files only from the portal', ...)`: at `V1280` and `V390`, record each request and each response of type `font`; `waitForLoadState('networkidle')`: each request URL has the origin `ORIGIN` (or the file-store origin `FILES_ORIGIN` of `e2e/profile/proxy.ts` for an image, if the page has one); no URL has `fonts.googleapis.com` or `fonts.gstatic.com`; ≥ 1 font response; each font status is `200` (or `304` on the second width, from the browser cache check).
- [ ] **Step 2: Run.** Build the portal. `playwright test --project=chromium`: PASS (all files of the project). With Docker: `--project=profile` and `--project=account`: PASS. Without Docker: these 2 projects run in CI; say so in the PR body.
- [ ] **Step 3: Commit.** `git commit -m "test: TC-R1-58-17, TC-R1-58-44 (b), TC-R1-58-45, TC-R1-58-47 (a)"`

---

### Task 14: Documents, the full run and the roadmap

**Files:**

- Modify: `docs/design-system/OWNER-DECISIONS.md`, `docs/ux/README.md` (§5.2), `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` (§6.3, 1 sentence), `packages/ui/README.md`, `ROADMAP.md` (row R1-58 only)
- Test: `packages/ui/test/docs-r1-58.test.ts`

**Texts:**

- `OWNER-DECISIONS.md`: add after decision 8, before "Not in this copy", the section:

```markdown
## Owner decisions of 2026-12-12: candidate UI revamp

Source: `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md` §5 (approved by the owner
on 2026-12-12). These decisions apply to the candidate portal. The admin console keeps its header
and its sizes.

- **D1. Layout A ("Workspace") for all candidate screens, application form first.** It replaces
  the rule "One column, at `form-max`" of `Application-form.md`, and the same rule in `README.md`
  and `components/FormSection/README.md`, for the screens that use the layout-A components
  (roadmap items R1-58, R1-59, R1-62).
- **D2. The portal header is 1 bar of 56 px with a Harbor Fog wave band of 16 px under it.** The
  header is about 72 px high. This replaces the 46 px height of decision 7 for the portal. The rest
  of decision 7 stays: 4 layered waves (Accent, Secondary, Primary, Ink), no bottom border, a plain
  header in High contrast, the `marigold` underline of the current nav link. The console keeps the
  46 px band.
- **Density (design §6.3).** Inside the layout-A components, an input or a select is 32 px high on
  a desktop and 44 px on a phone. For these components this replaces "48px for form controls" of
  `Accessibility.md`. Touch targets on a phone stay at least 44 × 44 px; click targets on a desktop
  stay at least 24 × 24 px.

The copied files of this folder are not changed.
```

The "Density" point is the recommendation of owner question OQ2. If the owner says no before the build, leave it out and remove its assertion from the test.

- `docs/ux/README.md` §5.2: add as the first paragraph under the heading `### 5.2 Layout of the application form and the profile`:

```markdown
> **Changed on 2026-12-12 (owner decision D1).** Layout A ("Workspace") replaces the 3-column
> layout with vertical steps for the application form: a horizontal stepper, an application strip,
> a field grid of 3, 2 or 1 columns and a side column. See
> [the revamp design §6](../superpowers/specs/2026-12-12-candidate-ui-revamp-design.md#6-layout-a-in-detail).
> The text below describes the layout before the revamp. It stays in use until R1-59 and R1-62 move
> the screens.
```

- Revamp design §6.3: replace the sentence that starts with "Click targets on a desktop stay at least 24 × 24 px (WCAG 2.5.8 is AAA" by: `Click targets on a desktop stay at least 24 × 24 px. WCAG 2.5.8 (Target Size, Minimum: 24 × 24 px) is level AA in WCAG 2.2, and WCAG 2.5.5 (44 × 44 px) is level AAA. The project target stays WCAG 2.1 AA; the 24 × 24 px minimum on a desktop is a project rule.` Change nothing else in the design.
- `packages/ui/README.md`: name the folder `src/layout` with its components, the scope classes `rb-portal` and `rb-compact`, `portal.css`, the fixture count 45 and the gallery route `POST /display`.
- `ROADMAP.md` row R1-58: state `review`; the plan column gets `[item plan](docs/superpowers/plans/items/R1-58-compact-ui-foundation.md)`; the PR column gets the PR link. No other row changes.

- [ ] **Step 1: Write the failing tests** in `docs-r1-58.test.ts` (read the files from `repoDir`):
  - `it('TC-R1-58-49 OWNER-DECISIONS.md records D1 and D2', ...)`: the file has the heading `## Owner decisions of 2026-12-12: candidate UI revamp`; the section contains `docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md`, `D1`, `` One column, at `form-max` ``, `Application-form.md`, `README.md`, `components/FormSection/README.md`, `D2`, `56 px`, `16 px`, `46 px`, `decision 7`, `High contrast`, `marigold`; the file still has the 8 lines that start with `1. **E-mail at registration is required.**` to `8. **The focus ring stays`; the SHA-256 of `docs/design-system/Application-form.md`, `docs/design-system/README.md`, `docs/design-system/Accessibility.md` and `components/bundle.css` is equal to a constant (compute now).
  - `it('TC-R1-58-50 ux README §5.2 points to the new design', ...)`: the text between `### 5.2 ` and `### 5.3 ` contains `Layout A`, `replaces the 3-column` and the link `2026-12-12-candidate-ui-revamp-design.md#6`; the headings `### 5.2 Layout of the application form and the profile`, `## 10. Accessibility: WCAG 2.1 AA` and `## 14. GIGW check (items of the user interface)` are in the file.
  - `it('TC-R1-58-51 the WCAG target-size sentence is correct', ...)`: the design has 0 times `WCAG 2.5.8 is AAA`; §6.3 (between `### 6.3` and `### 6.4`) contains `2.5.8`, `level AA in WCAG 2.2`, `2.5.5`, `level AAA`, `WCAG 2.1 AA`, `project rule`, `24 × 24 px`, `44 × 44 px`.
- [ ] **Step 2: Run and see the failure.** Expected: FAIL: no section heading; no `Layout A` in §5.2; `WCAG 2.5.8 is AAA` occurs 1 time.
- [ ] **Step 3: Commit the red tests.** `git commit -m "test(red): TC-R1-58-49, TC-R1-58-50, TC-R1-58-51"`
- [ ] **Step 4: Change the 3 documents and the package README.** Run the test: PASS. Commit: `git commit -m "docs: owner decisions D1 and D2 of the candidate UI revamp"`
- [ ] **Step 5: TC-R1-58-48, the full run.**
  - `corepack pnpm lint && corepack pnpm typecheck && corepack pnpm format:check` — PASS.
  - `corepack pnpm test` (all packages, with coverage) — PASS; the line coverage of `@prb/ui` is 80 % or more.
  - `corepack pnpm build`; then the whole e2e suite of `apps/ui-gallery`, `apps/portal` (projects `chromium`, `profile`, `account`) and `apps/console` (projects `chromium`, `admin`) — PASS. A project that needs Docker and cannot run here runs in CI.
  - `git diff main --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file. `git diff main | grep -E '^\+.*\b(test|it|describe)\.(skip|only)\b'` gives no line.
  - Each of the IDs TC-R1-58-01 to TC-R1-58-51 is in a test name: `for n in $(seq -w 1 51); do grep -rqE "TC-R1-58-$n\b" packages/ui/test apps/*/e2e || echo "missing $n"; done` prints only `missing 48` (TC-R1-58-48 is this step).
- [ ] **Step 6: Roadmap and PR.** Set the row R1-58 of `ROADMAP.md` to `review`. Commit: `git commit -m "docs(roadmap): R1-58 in review"`. The PR body has: the table "Changed existing tests" with the design section of each row; the table "Changes to the test-case file"; the planner decisions that differ from the lead decisions (P4, P5, P6, P8, P9, P15) and the fallback of Task 3 if it was used; the owner questions; the tests that passed at once (Tasks 1, 12, 13); the projects that ran only in CI.

---

## Coverage table: test case to task

| TC          | Task                            | Test file                                                                             |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------- |
| TC-R1-58-01 | 1                               | `packages/ui/test/portal-scope.test.ts`                                               |
| TC-R1-58-02 | 2                               | `portal-scope.test.ts`, `styles.test.ts`                                              |
| TC-R1-58-03 | 2                               | `portal-scope.test.ts`                                                                |
| TC-R1-58-04 | 9                               | `apps/ui-gallery/e2e/layout-a.spec.ts`                                                |
| TC-R1-58-05 | 9                               | `layout-a.spec.ts`                                                                    |
| TC-R1-58-06 | 9                               | `layout-a.spec.ts`                                                                    |
| TC-R1-58-07 | 11                              | `layout-a.spec.ts`                                                                    |
| TC-R1-58-08 | 5                               | `apps/portal/e2e/frame.spec.ts`, `portal-scope.test.ts`                               |
| TC-R1-58-09 | 1                               | `apps/console/e2e/sizes.spec.ts`, `apps/console/e2e/admin/sizes.spec.ts`              |
| TC-R1-58-10 | 1                               | `apps/ui-gallery/e2e/console-sizes.spec.ts`                                           |
| TC-R1-58-11 | 3                               | `packages/ui/test/portal-header.test.tsx`                                             |
| TC-R1-58-12 | 3                               | `portal-header.test.tsx`                                                              |
| TC-R1-58-13 | 3 (and 4 for the toggle)        | `portal-header.test.tsx`, `portal-header.events.test.tsx`                             |
| TC-R1-58-14 | 3                               | `apps/ui-gallery/e2e/portal-frame.spec.ts`                                            |
| TC-R1-58-15 | 3 (green after 4)               | `portal-frame.spec.ts`                                                                |
| TC-R1-58-16 | 3                               | `portal-frame.spec.ts`, `portal-scope.test.ts`                                        |
| TC-R1-58-17 | 13                              | `apps/portal/e2e/profile/frame.spec.ts`                                               |
| TC-R1-58-18 | 4                               | `portal-frame.spec.ts`                                                                |
| TC-R1-58-19 | 4                               | `portal-frame.spec.ts`, `portal-header.events.test.tsx`                               |
| TC-R1-58-20 | 4                               | `portal-frame.spec.ts`, `portal-header.events.test.tsx`                               |
| TC-R1-58-21 | 4                               | `portal-frame.spec.ts`, `portal-header.events.test.tsx`, `portal-scope.test.ts`       |
| TC-R1-58-22 | 5                               | `packages/ui/test/shell.test.tsx`                                                     |
| TC-R1-58-23 | 5                               | `portal-frame.spec.ts`                                                                |
| TC-R1-58-24 | 5                               | `apps/portal/e2e/frame.spec.ts`, `portal-scope.test.ts`                               |
| TC-R1-58-25 | 7                               | `test/components/ApplicationStrip.test.tsx`                                           |
| TC-R1-58-26 | 7                               | `layout-a.spec.ts`                                                                    |
| TC-R1-58-27 | 8                               | `test/components/HorizontalStepper.test.tsx`                                          |
| TC-R1-58-28 | 8                               | `HorizontalStepper.test.tsx`                                                          |
| TC-R1-58-29 | 8                               | `layout-a.spec.ts`                                                                    |
| TC-R1-58-30 | 8                               | `layout-a.spec.ts`, `HorizontalStepper.test.tsx`                                      |
| TC-R1-58-31 | 9                               | `test/components/FieldGrid.test.tsx`                                                  |
| TC-R1-58-32 | 9                               | `layout-a.spec.ts`                                                                    |
| TC-R1-58-33 | 9 (unit), 12 (gallery, exports) | `FieldGrid.test.tsx`, `apps/ui-gallery/e2e/a11y.spec.ts`, `static-rules.test.ts`      |
| TC-R1-58-34 | 11                              | `layout-a.spec.ts`, `test/components/SideColumn.test.tsx`                             |
| TC-R1-58-35 | 11                              | `layout-a.spec.ts`                                                                    |
| TC-R1-58-36 | 11                              | `SideColumn.test.tsx`                                                                 |
| TC-R1-58-37 | 11                              | `layout-a.spec.ts`                                                                    |
| TC-R1-58-38 | 10 (and 6 for the time)         | `test/components/StepCard.test.tsx`, `format.test.ts`                                 |
| TC-R1-58-39 | 10                              | `layout-a.spec.ts`                                                                    |
| TC-R1-58-40 | 10                              | `test/components/GroupHeading.test.tsx`, `layout-a.spec.ts`                           |
| TC-R1-58-41 | 10                              | `test/components/ReadOnlyField.test.tsx`, `layout-a.spec.ts`                          |
| TC-R1-58-42 | 6                               | `packages/ui/test/i18n-r1-58.test.ts`                                                 |
| TC-R1-58-43 | 12                              | `apps/ui-gallery/e2e/layout-a-a11y.spec.ts`                                           |
| TC-R1-58-44 | 12 (a), 13 (b)                  | `layout-a-a11y.spec.ts`, `apps/portal/e2e/frame.spec.ts`, `e2e/profile/frame.spec.ts` |
| TC-R1-58-45 | 13                              | `apps/portal/e2e/frame.spec.ts`, `e2e/profile/frame.spec.ts`                          |
| TC-R1-58-46 | 12                              | `packages/ui/test/layout-log.test.tsx`, `static-rules.test.ts`                        |
| TC-R1-58-47 | 13 (a), 12 (b)                  | `e2e/profile/frame.spec.ts`, `layout-a-a11y.spec.ts`                                  |
| TC-R1-58-48 | 14 (Step 5)                     | the full run; no test file                                                            |
| TC-R1-58-49 | 14                              | `packages/ui/test/docs-r1-58.test.ts`                                                 |
| TC-R1-58-50 | 14                              | `docs-r1-58.test.ts`                                                                  |
| TC-R1-58-51 | 14                              | `docs-r1-58.test.ts`                                                                  |

All 51 test cases have a task. TC-R1-58-48 is a run, not a test with a name.

## Owner questions

| No. | Question                                                                                                                                                                            | Options                                                                                                                                                                                                                                            | Recommendation (the plan uses it)                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OQ1 | Where do the compact field and text sizes apply in R1-58?                                                                                                                           | (a) Only inside the new layout-A components (`rb-compact`); the present screens keep their sizes until R1-59 and R1-62. (b) On each portal page now (body 14 px, inputs 32 px everywhere).                                                         | (a). The owner task says "The form steps keep their present layout until R1-59". (b) changes each screen without its new layout and breaks TC-R1-38-26 and TC-R1-38-80. |
| OQ2 | `Accessibility.md` and ux §10 row 2.5.5 say "48px for form controls". The layout-A inputs are 32 px on a desktop. Must the documents record this? (Q1 of the test-case file)        | (a) Record it in the new section of `OWNER-DECISIONS.md` (the "Density" point). (b) Record only D1 and D2.                                                                                                                                         | (a). The documents must not contradict the design §6.3.                                                                                                                 |
| OQ3 | The 3 theme buttons in the desktop bar.                                                                                                                                             | (a) Icon buttons with a tooltip and the names for a screen reader; the texts show in the menu. (b) Text buttons `Standard`, `Dark`, `High contrast`; then the full bar needs about 1440 px and 1280 px gets the menu. (c) 1 select "Colour theme". | (a). It keeps 1 row at 1280 px (goal 2 names 1280 px). The owner sees it in the gallery fixture `portal-shell`.                                                         |
| OQ4 | Bengali sizes in the compact components. The design gives no Bengali values (Q3 of the test-case file).                                                                             | (a) English value + 1 px (label 13.5, body 15, help 12.5 px on a desktop). (b) The same values as English.                                                                                                                                         | (a). ux §8 makes Bengali text 1 px larger everywhere.                                                                                                                   |
| OQ5 | On a phone the step list is behind the "All steps" button. R1-38 owner answer Q2 said that a screen reader must still read the list when it is not seen. (Q2 of the test-case file) | (a) The button replaces answer Q2 for the new stepper: a closed list is hidden for all users; the line "Step 2 of 5: Service" is always read. (b) Keep the list in the accessibility tree when it is closed (visually hidden).                     | (a). It is the design text ("a 'All steps' button that opens the list"), and all users get the same content.                                                            |
| OQ6 | Header from 768 px to 1199 px, and at each width with A+ below 1440 px. (Q4 of the test-case file)                                                                                  | (a) Menu mode (logo, full name, `Menu`, `Log out`). (b) A second row for the nav.                                                                                                                                                                  | (a). The bar stays 56 px. If the full bar does not fit at 1200 px, the fallback of Task 3 moves the limit to 1280 px.                                                   |
| OQ7 | The eligibility result in the side column.                                                                                                                                          | (a) A badge with an icon (design §6.2). (b) The word with an icon of R1-38 (finish review: "not a status badge").                                                                                                                                  | (a). The revamp design is newer and the owner approved it.                                                                                                              |

## Design conflicts

None. The plan changes no decision of the revamp design. The corrected sentence of §6.3 (Task 14) is lead decision 7; it corrects a statement about WCAG levels and changes no size.
