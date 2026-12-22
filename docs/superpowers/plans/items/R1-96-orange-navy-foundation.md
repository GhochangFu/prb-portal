# R1-96 Orange and Navy Look, Part 1 (Colours, Controls, Page Frame) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The shared UI package gets colour set 1 of the approved sample, controls that are not
flat, and the new page frame. All current pages of the portal and the console get the new look. The
item adds no page content (R1-97), no behaviour, no API, no migration and no i18n text.

**Architecture:** The token names stay and get new values. `tokens.json` gets new tokens only for a
role that has no token. The `rb-*` recipes change at their source (`bundle.css` and `recipes.css`
have the same rules). The portal sizes and the portal frame are in `portal.css`. The DOM order of
the portal header stays: CSS makes the navy row and the orange menu bar. No new CSS file.

**Tech Stack:** CSS custom properties, React 19 (`@prb/ui`), Vitest, Playwright (gallery, portal,
console), axe.

**Spec:** `R1-96-orange-navy-foundation.brief.md` (owner decisions D1 to D6 of 2026-12-22),
`docs/design-system/samples/orange-navy/sample.css` (set 1 only), `docs/process/delivery.md`,
`R1-96-orange-navy-foundation.test-cases.md` (44 test cases).

## Global Constraints

- No inline `style` attribute (CSP). No third-party font or file. No new dependency.
- No `!important` outside the reduced-motion rule of `recipes.css` (TC-R1-38-05). No `filter` on a
  control. All type in rem (TC-R1-38-05 (3)).
- The CSS files of `packages/ui/src/styles` stay these 6: `additions.css`, `fonts.css`,
  `index.css`, `portal.css`, `recipes.css`, `tokens.css` (TC-R1-38-04).
- Each selector of `portal.css` has `.rb-portal` and not `.rb-console` (TC-R1-58-02).
- The `contrast` block of `tokens.css` keeps each line of `main`, byte for byte.
- Do not make a contrast, reflow, target-size or axe test weaker. Do not delete or skip a test.
- Do not change `.github/workflows/ci.yml`, a migration, an API route or an i18n file.
- Do not name another product in the code, the documents or the pull request.
- Synthetic data only. Never push to `main`.
- Audit gate and permission gate: the item has no data change and no endpoint. There is no audit
  test and no permission test (test-case file, "Gates"). The tests of the signed-out header stay.

## Review Focus

The release 1 build plan has no Review Focus line that names R1-96. These are the risks of this
item. Each one has a test step:

1. A changed assertion hides a regression. Each changed test is in a list "old -> new" (Tasks 1
   to 8), and the pull request shows the full list (Task 9).
2. `bundle.css` and `recipes.css` get different rules (Task 2, test `R1-96 the changed rules are
equal in bundle.css and recipes.css`).
3. The High contrast theme changes (TC-R1-96-03, TC-R1-96-28).
4. The header does not fit with the longest name (TC-R1-96-36).

## Design

| ID   | Decision                                                                                                                                                                                                                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-1  | **Token map.** The map of the test-case file. Values that are not in the map: table "Tokens" below.                                                                                                                                                                                                                |
| D-2  | **Gradients.** `background-color` (solid) and `background-image: linear-gradient(top, bottom)` are 2 declarations. Hover changes the 2 colours. In `contrast` the 2 ends are equal, and a reset rule gives `background-image: none` (TC-R1-96-28 reads the computed value).                                        |
| D-3  | **Control edge.** A normal control has a border of `var(--border-card)` (1 px). The error state and the selected state use 2 px in total. `--border-control` (2 px) and `--choice-size` (24 px) stay.                                                                                                              |
| D-4  | **List.** `SelectField` and `DriveSwitch` put the native `select` into `<span className="rb-select-wrap">`. `::before` is the arrow block, `::after` is the arrow (2 borders of a rotated box). The 2 parts have `pointer-events: none`. No gradient draws the arrow, so High contrast and forced colours show it. |
| D-5  | **Choice.** Each `.rb-choice` is a full-row button. `.rb-choice-card` has the same look and keeps its hint.                                                                                                                                                                                                        |
| D-6  | **Press.** `transform: translateY(2px)` and `box-shadow: var(--shadow-pressed)`. Reduced motion: `transform: none`, the shadow stays.                                                                                                                                                                              |
| D-7  | **Portal header.** `PortalHeader.tsx` loses only `<div className="rb-wave" />`. Full header from `64em` (text size 120: from `76.8em`), in 2 equal media blocks. `fullBar` has the same 2 strings. Below: menu mode with an orange strip of 0.25rem.                                                               |
| D-8  | **Portal sizes.** `--density-control-h: 2.375rem` (38 px). Phone: `max(2.75rem, 44px)`, no change. The account card uses the same value (question Q1). Header controls: `max(1.75rem, 28px)`.                                                                                                                      |
| D-9  | **Console.** New token values, the new shared controls, header `padding-bottom` 46 px -> 0. No size changes.                                                                                                                                                                                                       |
| D-10 | **Fixtures.** The fixture `button` gets the disabled buttons. `portal-shell` and `portal-header` get `name=long-bn`. No new fixture: the count stays 49 (TC-R1-38-74).                                                                                                                                             |
| D-11 | **Screenshots.** The 2 specs `orange-navy-shots.spec.ts` (portal, console) write to `docs/ux/screens/r1-96/<before                                                                                                                                                                                                 | after>/`with`R1_96_SCREENS`. |

### Tokens (`docs/design-system/tokens.json`)

Changed values of the map: see the test-case file. Other existing tokens (Light / Dark; `contrast`
does not change):

| Token                                         | Light                                      | Dark                                       |
| --------------------------------------------- | ------------------------------------------ | ------------------------------------------ |
| `surface-hover`                               | `#e1e7ef`                                  | `#2c3a57`                                  |
| `ink-disabled`                                | `#48556b`                                  | `#b6c1d5`                                  |
| `primary-hover` (ground of a button on hover) | `#9a3808`                                  | `#9a3808`                                  |
| `marigold`                                    | `#c04d12` (conflict C4)                    | `#f28c47`                                  |
| `marigold-soft`, `marigold-text`              | `#fdeee4`, `#84300a`                       | `#40281a`, `#fbbf98`                       |
| `overlay`                                     | `rgba(19,32,59,0.56)`                      | `rgba(0,0,0,0.7)`                          |
| `success`, `warning`, `danger`, `info`        | `#136740`, `#655000`, `#b0163a`, `#1f4e96` | `#84d9a9`, `#f1d773`, `#ff9fb3`, `#a5c6fb` |
| `neutral`, `-soft`, `-line`, `-text`          | `#76849b`, `#eef2f8`, `#cbd4e1`, `#48556b` | `#8795b0`, `#22304e`, `#3a4a69`, `#b6c1d5` |
| `shadow-lg`                                   | `0 12px 32px rgba(19,32,59,0.22)`          | `0 12px 32px rgba(0,0,0,0.6)`              |

New colour tokens (12; the count goes from 48 to 60):

| Token                              | Light     | Dark      | Contrast  | Role                                                        |
| ---------------------------------- | --------- | --------- | --------- | ----------------------------------------------------------- |
| `field`                            | `#fbfcfe` | `#121d33` | `#000000` | Ground of a text box, an OTP box, a box that is not checked |
| `primary-hi`                       | `#c04d12` | `#c04d12` | `#ffd23f` | Top of the orange gradient                                  |
| `primary-lo`                       | `#9a3808` | `#9a3808` | `#ffd23f` | Bottom of the orange gradient                               |
| `primary-edge`                     | `#7f2d05` | `#d9672c` | `#ffd23f` | Edge of the primary button and of a checked box             |
| `primary-deep` (conflict C2)       | `#7f2d05` | `#7f2d05` | `#000000` | Hover ground of a link on the orange bar                    |
| `primary-text-hover` (conflict C1) | `#7f2d05` | `#fbbf98` | `#ffe27a` | Link and tertiary button on hover                           |
| `tint-line`                        | `#eeb48e` | `#8a4f2d` | `#ffffff` | Left border of the arrow block                              |
| `tint-ink`                         | `#84300a` | `#fbbf98` | `#ffffff` | Text on `primary-soft`                                      |
| `header-line`                      | `#5d7099` | `#5d7099` | `#ffffff` | Edge of a control group on `brand-deep`                     |
| `header-hover`                     | `#2a3e68` | `#2a3e68` | `#1a1a1a` | Hover ground of a header control                            |
| `bright-hi`                        | `#ffa566` | `#ffa566` | `#ffd23f` | Top of the bright gradient (use: R1-97)                     |
| `bright-lo`                        | `#e67a30` | `#e67a30` | `#ffd23f` | Bottom of the bright gradient (use: R1-97)                  |

New shadow tokens (4; the count goes from 2 to 6; each one is `none` in `contrast`):

| Token            | Light                                                           | Dark                                                          |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------------- |
| `shadow-raised`  | `0 1px 1px rgba(19,32,59,0.12), 0 2px 4px rgba(19,32,59,0.14)`  | `0 1px 2px rgba(0,0,0,0.5), 0 2px 5px rgba(0,0,0,0.35)`       |
| `shadow-inset`   | `inset 0 2px 3px rgba(19,32,59,0.13)`                           | `inset 0 2px 4px rgba(0,0,0,0.45)`                            |
| `shadow-primary` | `0 2px 0 var(--primary-edge), 0 4px 7px -1px rgba(90,32,4,0.4)` | `0 2px 0 var(--primary-edge), 0 4px 7px -1px rgba(0,0,0,0.5)` |
| `shadow-pressed` | `inset 0 2px 4px rgba(0,0,0,0.3)`                               | `inset 0 2px 4px rgba(0,0,0,0.5)`                             |

`shadow-sm` gets the values of `--card` of the map. The secondary and the danger button use
`0 2px 0 var(--line), var(--shadow-raised)`; the reset rule of D-2 gives `box-shadow: none` in
`contrast`.

## Commands

- Unit: `pnpm --filter @prb/ui test`. Tokens: `node packages/ui/scripts/generate-tokens.mjs`.
- Gallery: `pnpm --filter ui-gallery test:e2e -- <file>`. Portal: `pnpm --filter portal test:e2e --
<file>`. Console: `pnpm --filter console test:e2e -- <file>`.
- Static: `pnpm lint && pnpm typecheck && pnpm format:check`.

Each task: write the tests, run them, see the given failure, commit `test(red): <IDs>`; write the
code; run all tests of `@prb/ui` and the named e2e files; commit the code. A changed assertion of an
old test is in the `test(red)` commit of its task.

## Tasks

### Task 0: Records of `main` and the "before" screenshots

**Files:** `packages/ui/test/orange-navy-static.test.ts` (new),
`apps/ui-gallery/e2e/baseline/r1-96-main.json` (new), `docs/ux/screens/r1-96/README.md` (new),
`docs/ux/screens/r1-96/before/*.png`, the 2 specs `orange-navy-shots.spec.ts` (add to git).

- [ ] Write `TC-R1-96-42 no inline style, no third-party file, no new dependency`: 0 `style`
      attributes in each fixture markup; no `http:` or `https:` URL in a CSS file except
      `http://www.w3.org/2000/svg`; the 8 WOFF2 hashes of `FONT_FILES`; the sorted names of
      `dependencies` and `devDependencies` of each `package.json` as a list in the test; SHA-256 of
      `packages/ui/i18n/en.json` and `bn.json`.
- [ ] Run it. Expected: PASS (it is a guard that records `main`). Commit
      `test(red): TC-R1-96-42 (guard, records main)`.
- [ ] Record in `r1-96-main.json`, from the gallery on this commit: the footer height at 1366 px
      and size 100 (`en`, `bn`, `helpline=long`); the 12 footer links and the 5 menu links (text,
      order); the roles of each notice; `aria-invalid` and `aria-describedby` of `#tf-mobile-error`
      and `#sf-ps`; the landmarks of `console-shell`; each element of each fixture that has
      `gradient(` or a shadow in `theme=contrast` (the exception list of TC-R1-96-28, conflict C6).
- [ ] `R1_96_SCREENS=before`: run the 2 screenshot specs. Write `README.md` (page list, themes,
      widths, "only synthetic data"). Commit `docs: R1-96 screenshots before`.

### Task 1: Tokens

**Files:** `docs/design-system/tokens.json`, `packages/ui/src/styles/tokens.css` (generated),
`packages/ui/test/orange-navy-tokens.test.ts` (new), `packages/ui/test/tokens.test.ts`,
`contrast.test.ts`, `portal-scope.test.ts`, `docs-r1-58.test.ts`.

**Interfaces:** `generateTokensCss(tokens: TokensJson): string`, `compareTokensCss(tokens, css):
string[]`, `contrastRatio(a: string, b: string): number` (`packages/ui/src/testing`). No change.

- [ ] Red, new tests:
  - `TC-R1-96-01 the Light values are colour set 1`: the map as a table; `primary` `#b5440c`,
    `brand-deep` `#13203b`, `focus-ring` `#1d4fd7`, `focus-ring-inverse` `#ffffff`; `#1f2d3a`,
    `#3f6c8c`, `#9db7c4`, `#e0a458`, `#f3f1ec`, `#b35c00` occur 0 times in the Light values.
  - `TC-R1-96-02 the Dark values are colour set 1`: `primary` `#b5440c`, `on-primary` `#ffffff`,
    `focus-ring` `#9dbcff`; `#8fbcd8`, `#a9cce2`, `#ffb547` occur 0 times in the Dark values.
  - `TC-R1-96-03 the High contrast block is unchanged`: the `contrast` block of `main` as text in
    the test; without the 16 new lines the block is equal, in the same order; the 4 new shadows are
    `none`; `primary-hi` = `primary-lo` and `bright-hi` = `bright-lo` in `contrast`.
  - `TC-R1-96-04 the generated file is correct, and only set 1 is built`: generator output =
    `tokens.css`; 3 values and a `usage` for each token; no new colour token has the 3 values of
    another token; `data-pal`, `charcoal` and the class `review` occur 0 times in
    `packages/ui/src` and `apps/*/src`, `apps/*/app`.
  - `TC-R1-96-05 contrast pairs of text, edges and focus ring`: each pair of the test case, Light
    and Dark. Edge of the primary button and of a checked box = `primary-edge`. Edge of a selected
    row and of the missing-document box = `primary-text`. Error edge = `danger`. Header control
    edge = `header-line`. White on `header-hover`. `focus-ring-inverse` on `brand-deep`,
    `primary-hi`, `primary`, `primary-lo`, `primary-deep`. Also `marigold` 3:1 on `surface` and
    `canvas`, and `primary-text-hover` 4.5:1 on `surface`, `canvas`, `primary-soft`.
- [ ] Red, changed tests (old -> new):
  - `tokens.test.ts`: colour count 48 -> 60; shadow count 2 -> 6; `48 * 3 + 35 + 2 * 3` ->
    `60 * 3 + 35 + 6 * 3`; `--primary` `#3f6c8c` / `#8fbcd8` -> `#b5440c` / `#b5440c`; the line of
    TC-R1-38-02 (b) `#3f6c8c`, `#3f6c8d` -> `#b5440c`, `#b5440d`.
  - `contrast.test.ts` TC-R1-38-06: `['primary-hover', 'surface']`, `['primary-hover', 'canvas']`
    -> `['primary-text-hover', 'surface']`, `['primary-text-hover', 'canvas']` (conflict C1). All
    other pairs stay.
  - `portal-scope.test.ts` TC-R1-58-01: the SHA-256 of `tokens.css` and `tokens.json` -> the new
    values. The comment says: "the tree after R1-96 (owner decisions of 2026-12-22)".
  - Colour pins of e2e tests (the value of the token, not the rule): gallery `a11y.spec.ts:140-141`,
    `layout-a-a11y.spec.ts:147-148`, `layout-a.spec.ts:101-102`, portal `a11y.spec.ts:153-154`:
    page ring `rgb(179, 92, 0)` / `rgb(255, 181, 71)` -> `rgb(29, 79, 215)` / `rgb(157, 188, 255)`,
    inverse ring -> `rgb(255, 255, 255)`; `form-step-frame.spec.ts:159` -> `solid 3px 2px rgb(29,
79, 215)`; `portal-frame.spec.ts:417` -> `rgb(255, 255, 255)`; `components.spec.ts:307`
    `rgb(180, 35, 24)` -> `rgb(176, 22, 58)`; `components.spec.ts:331-332` and
    `portal-frame.spec.ts:160-161` (marigold) -> `rgb(192, 77, 18)` / `rgb(242, 140, 71)`;
    `contrast.spec.ts:16` `rgb(31, 45, 58)` -> `rgb(19, 32, 59)`; portal `display.spec.ts:90-91,
108`: `#121a22`, `rgb(18, 26, 34)`, `rgb(243, 241, 236)` -> `#0f192c`, `rgb(15, 25, 44)`,
    `rgb(233, 237, 243)`; console `shell.spec.ts:175` `#3f6c8c`, `#8fbcd8` -> `#b5440c`, `#b5440c`.
- [ ] Run `pnpm --filter @prb/ui test`. Expected: FAIL, `primary (light)` is `#3f6c8c`. Commit
      `test(red): TC-R1-96-01 to TC-R1-96-05`.
- [ ] Code: change `tokens.json` (map, the 3 tables above, a `usage` text without "Harbor Fog");
      run the generator. Measure each pair. If a pair fails, stop and report: do not change the
      limit.
- [ ] Run the unit tests and the gallery files `a11y`, `contrast`, `layout-a-a11y`. Expected: PASS
      (the old recipes with the new colours; note each failure that only Task 2 can repair, and
      keep the failing assertion in the red commit of Task 2).
- [ ] Commit `feat(ui): colour set 1 in the tokens (R1-96)`.

### Task 2: Shared controls

**Files:** `docs/design-system/components/bundle.css`, `packages/ui/src/styles/recipes.css`,
`additions.css` (`.rb-otp input[aria-invalid='true']`, `progress.rb-upload-progress`),
`packages/ui/src/form/SelectField.tsx`, `packages/ui/src/console/DriveSwitch.tsx`,
`packages/ui/src/fixtures/primitives.tsx`, `form.tsx`,
`apps/ui-gallery/e2e/orange-navy-controls.spec.ts` (new), `packages/ui/test/orange-navy-css.test.ts`
(new), `packages/ui/test/components/SelectField.test.tsx`, `console.test.tsx`.

**Interfaces:** `SelectFieldProps` does not change. New class: `rb-select-wrap`.

- [ ] Red, new gallery tests (helpers in the spec: `isRaised`, `isInset`, `stopsOf(backgroundImage)`
      with the definitions of the test-case file):
  - `TC-R1-96-07`: `.rb-btn-primary` (button and link): text `rgb(255, 255, 255)`, weight >= 600,
    gradient `rgb(192, 77, 18)` to `rgb(154, 56, 8)`, `background-color` `rgb(181, 68, 12)`,
    Raised, lower edge 2 px `rgb(127, 45, 5)` in Light and `rgb(217, 103, 44)` in Dark (conflict
    C3). Hover: gradient `rgb(181, 68, 12)` to `rgb(154, 56, 8)`, ground `rgb(154, 56, 8)`, white
    text 4.5:1 on the 2 ends, `filter` `none`.
  - `TC-R1-96-08`: fixture `button`. Secondary: gradient `surface` to `surface-sunken`, text
    `ink`, border `line-strong`, Raised. Danger: text `danger-text`, border `danger`, Raised.
    Tertiary: transparent, no shadow, `primary-text`, underlined; hover `primary-text-hover`. No 2
    variants have the same set. Each hover state has 4.5:1.
  - `TC-R1-96-09`: mouse down = 2 px lower, `inset` shadow, no outer shadow, no other box moves,
    `scrollHeight` equal; mouse up = the first state.
  - `TC-R1-96-10`: `disabled` and `aria-disabled="true"`: `dashed`, `line-strong`, ground
    `surface-sunken`, `background-image` `none`, `box-shadow` `none`, `cursor` `not-allowed`, text
    4.5:1, no change on hover and on mouse down.
  - `TC-R1-96-11`: ground `rgb(251, 252, 254)` / `rgb(18, 29, 51)`, border solid `line-strong`,
    Inset, no gradient; hover border `primary-text`; focus `3px solid` `rgb(29, 79, 215)` /
    `rgb(157, 188, 255)`; placeholder and `+91` 4.5:1; the prefix has no gap; also the `textarea`.
  - `TC-R1-96-12`: ground `surface`, Raised, not Inset; block >= 36 px (>= 40 px at 375) with
    `primary-soft` and a left border; arrow `primary-text` 3:1; `elementFromPoint` on the block
    gives the `select`; `Paschim Bardhaman` ends before the block; same `name`, label, options.
  - `TC-R1-96-13`: not checked = `field` ground, `line-strong`, Inset, round or small corners;
    checked = orange gradient, white dot or tick 3:1 on the 2 ends, edge `primary-edge`; second
    `Space` = the first style.
  - `TC-R1-96-14`: row Raised, border `line-strong`, full cell width; click 4 px inside the right
    edge selects; selected = `primary-soft`, `primary-text` edge of 2 px in total, same box size;
    `ArrowDown` selects the next row with 1 ring of 3 px; hint 4.5:1.
  - `TC-R1-96-15`: `#tf-name`, `read-only-field`, the disabled text box, select, radio button and
    checkbox: `dashed`, `surface-sunken`, no shadow, no gradient, border 3:1, text 4.5:1; the
    disabled arrow block is not orange; `#tf-name` takes the focus; the value can be selected.
  - `TC-R1-96-16`: `#tf-mobile-error`, `#sf-ps`: border 2 px solid `danger`, ground `danger-soft`,
    same height as a normal box; error text with icon, weight >= 600, 4.5:1; ARIA values of
    `r1-96-main.json`; ring and error text with the focus; `error-summary` keeps `h2`, links, icon.
  - `TC-R1-96-17`: the 3 parts are Inset; 1 line at 1366; only the month of `dob-wrong` has the
    error edge; at 320 `findReflowProblems(320)` = `[]`, and `14`, `08`, `2003` are not cut.
  - `TC-R1-96-18`: 6 boxes on 1 line, Inset, `field`, `line-strong`; at 320 each box >= 24 x 44 px
    and on the screen; after `4` the focus is on box 2; error = 2 px `rgb(176, 22, 58)`.
  - `TC-R1-96-19`: `empty` = 2 px `dashed` `primary-text`, ground `primary-soft`, no shadow, the
    chooser shows; `done` = `solid`, `surface`, Raised, tick and `ananya-photo.jpg`; `error` =
    `solid` `danger` with text and icon; `dragover` = border 3 px `solid`; `uploading` = `progress`
    with 3:1; only `empty` is dashed.
  - `TC-R1-96-20`: `form-fields`: the 4 sets of signs (shadow kind, border style, parts) differ.
- [ ] Red, unit: `R1-96 the changed rules are equal in bundle.css and recipes.css` (compare
      `parseRules` of the 2 files for each selector that has `--shadow-`, `--primary-hi`, `--field`
      or `rb-select-wrap`); `SelectField` and `DriveSwitch` render `span.rb-select-wrap > select`.
- [ ] Red, changed tests (old -> new): `contrast.spec.ts:10-11` `PRIMARY_HOVER` `rgb(47, 85, 112)`
      and `rgb(20, 33, 44)` on `rgb(169, 204, 226)` -> white on `rgb(154, 56, 8)` in Light and
      Dark; `portal-scope.test.ts` and `docs-r1-58.test.ts`: SHA-256 of `recipes.css` and
      `bundle.css` -> new (write them after the code, in this task; the red commit has a
      placeholder that fails); `components.spec.ts` TC-R1-38-80 and TC-R1-38-81: only where a
      border width or a colour is pinned.
- [ ] Run the new spec. Expected: FAIL (flat controls, no `rb-select-wrap`). Commit
      `test(red): TC-R1-96-07 to TC-R1-96-20`.
- [ ] Code, the same rules in the 2 files (change the header comment of `recipes.css`: a recipe
      changes in the 2 files together):
  - `.rb-btn`: `border: var(--border-card) solid transparent`, transition of `background-color`,
    `border-color`, `color`, `box-shadow`, `transform`; `:active` not disabled: D-6.
  - `.rb-btn-primary`: D-2 with `primary`, `primary-hi`, `primary-lo`; `border-color:
var(--primary-edge)`; `box-shadow: var(--shadow-primary)`. Hover: `background-color:
var(--primary-hover)`, gradient `primary` to `primary-hover`.
  - `.rb-btn-secondary`, `.rb-btn-danger`: gradient `surface` to `surface-sunken`; hover
    `surface-hover` to `surface-sunken` (danger: `danger-soft`); the shadow of "Tokens".
  - `.rb-btn-tertiary:hover` and `.rb-root :where(a:not(.rb-btn)):hover`: `primary-text-hover`.
  - `.rb-btn[disabled]`, `[aria-disabled='true']`: `1px dashed var(--line-strong)`,
    `surface-sunken`, `background-image: none`, `box-shadow: none`, `transform: none`.
  - `.rb-input`, `.rb-otp input`: `background: var(--field)`, `box-shadow: var(--shadow-inset)`,
    hover `primary-text`. `.rb-select`: `background: var(--surface)`, `box-shadow:
var(--shadow-raised)`, no gradient arrow, `padding-right: calc(2.5rem + var(--space-3))`.
    `.rb-select-wrap` and its 2 parts (D-4): block `2.5rem`, `primary-soft`, `border-left: 1px
solid var(--tint-line)`.
  - Read-only and disabled: `dashed var(--line-strong)`, `surface-sunken`, `box-shadow: none`.
    Error: `border: var(--border-control) solid var(--danger)`, `background: var(--danger-soft)`.
  - `.rb-input-affix`: 1 px border, joins the box.
  - `.rb-choice` (D-5), `.rb-choice input` (`field`, Inset; checked: orange gradient,
    `primary-edge`, white dot of 0.5rem, white tick), `:has(input:checked)`, `:has(input:disabled)`,
    `:has(input:focus-visible)` with `.rb-choice input:focus-visible { outline: 0 }`.
  - `.rb-upload`: default 2 px `dashed var(--primary-text)` on `primary-soft`; `done` solid `line`
    on `surface` with `shadow-raised`; `dragover` 3 px `solid var(--primary)`; `error` solid
    `danger`. `progress.rb-upload-progress` keeps `accent-color: var(--primary)`.
- [ ] Fixtures: `button` gets a disabled primary, a disabled secondary and an `aria-disabled` link;
      `text-field`, `select-field`, `choice-group` get the disabled controls and the `textarea` if
      they are not there.
- [ ] Run the unit tests and the gallery files `orange-navy-controls`, `components`, `contrast`,
      `a11y`. Expected: PASS. Commit `feat(ui): raised and inset controls (R1-96)`.

### Task 3: Content parts

**Files:** `bundle.css`, `recipes.css`, `additions.css`, `portal.css` (the cards and the stepper of
the portal), `packages/ui/src/fixtures/content.tsx` (only if a notice kind is not there),
`apps/ui-gallery/e2e/orange-navy-content.spec.ts` (new), `layout-a.spec.ts`.

- [ ] Red, new gallery tests:
  - `TC-R1-96-21`: `.rb-card`, `.rb-stepcard`: ground `surface`, border 1 px solid `line`, shadow
    = `shadow-sm`; each badge has its `-soft`, `-line`, `-text` values, 4.5:1, its text, its icon
    or dot; a Bengali badge is not cut.
  - `TC-R1-96-22`: info, success, warning, danger, deadline: `-soft`, `-line`, text and title
    4.5:1, icon 3:1, the roles of `r1-96-main.json`, a link is underlined with 4.5:1.
  - `TC-R1-96-23`: head row `surface-sunken`, 4.5:1; row line `line-soft`; at 375 the stack is a
    list with the role `table`, 5 column heads and `Venue: `; `findReflowProblems(375)` = `[]`.
  - `TC-R1-96-24`: current step = orange gradient, white text 4.5:1 on the 2 ends,
    `aria-current="step"`; completed = success colours, tick, link; later = `ink-muted`; locked =
    lock icon; the 4 state texts; at 375 `Step 2 of 5: Service` and `All steps` as TC-R1-58-30.
  - `TC-R1-96-25`: `surface`, border, `shadow-lg`, darker page, Raised buttons, focus on `Stay
logged in` with the blue ring inside the dialog, close button 40 x 40 px (44 x 44 px below
    768 px).
- [ ] Red, changed test: `layout-a.spec.ts` TC-R1-58-29, current step: ground `--primary-soft` and
      3 px bottom border `--primary` -> gradient `--primary-hi` to `--primary-lo`, text white,
      3 px bottom border `--primary-edge`.
- [ ] Run. Expected: FAIL (no card shadow, current step is `primary-soft`). Commit
      `test(red): TC-R1-96-21 to TC-R1-96-25`.
- [ ] Code: `box-shadow: var(--shadow-sm)` for `.rb-stepcard`, `.rb-la-card`, `.rb-sidecard`,
      `.rb-profile-sec`, `.rb-profile-card`, `.rb-upload-card`, `.rb-account-card`, `.rb-dash-card`
      (`portal.css`); `.rb-table th` ground `surface-sunken`, row line `line-soft`;
      `.rb-portal .rb-hstepper-list > li[aria-current='step']` (D-2, white name, state and mark,
      name weight 700); completed mark: `success-soft`, `success-line`, `success-text`;
      `.rb-step[data-state='current'] .rb-step-mark`: orange gradient, white number, ring as now;
      `.rb-modal-close` 2.75rem below 768 px.
- [ ] Run the unit tests and `orange-navy-content`, `layout-a`, `components`. Expected: PASS.
      Commit `feat(ui): cards, tables, stepper and modal in the new look (R1-96)`.

### Task 4: Display modes

**Files:** `bundle.css`, `recipes.css`, `additions.css`, `portal.css`,
`apps/ui-gallery/e2e/orange-navy-modes.spec.ts` (new).

- [ ] Red, new gallery tests:
  - `TC-R1-96-26`: `reduce`: mouse down moves the primary button 0 px, the `inset` shadow shows,
    each `transition-duration` is `0s`, each `animation-name` is `none`. `no-preference`: 2 px.
  - `TC-R1-96-27`: `forcedColors: 'active'`: a visible border on each button, text box, list,
    choice row, OTP box, upload box; the arrow shows; the dot and the tick show; a disabled
    control is dashed; the current menu item and the current step differ by a border, an underline
    or the weight; the outline is 3 px.
  - `TC-R1-96-28`: each fixture, `theme=contrast`, 1366 and 375: no `gradient(`, each `box-shadow`
    and `text-shadow` is `none`, also on `::before` and `::after`, except the list of
    `r1-96-main.json`; ground `rgb(0, 0, 0)`; primary button `rgb(255, 210, 63)` with `rgb(0, 0,
0)` text; ring `rgb(0, 229, 255)`; text 7:1.
  - `TC-R1-96-29`: each pair of the test case has 1 or more differences that are not a colour;
    `aria-pressed="true"`; `aria-current="page"`.
- [ ] Run. Expected: FAIL for 26 (the button moves 2 px), 27 (no dot in forced colours) and 28
      (`linear-gradient` with 2 equal colours). TC-R1-96-29 can pass: it is a guard; say so in the
      commit body. Commit `test(red): TC-R1-96-26 to TC-R1-96-29`.
- [ ] Code: in the reduced-motion block `.rb-root .rb-btn:active { transform: none; }`. A reset
      rule `[data-theme='contrast']` for each selector of Tasks 2 and 3 with a gradient or a
      composed shadow: `background-image: none; box-shadow: none; text-shadow: none`. `@media
  (forced-colors: active)`: the dot is a border of 0.25rem, the tick is a border, the arrow
      block has a border, a selected row has `border-width: 2px`.
- [ ] Run the unit tests and all gallery files. Expected: PASS. Commit
      `feat(ui): reduced motion, forced colours and High contrast for the new controls (R1-96)`.
- [ ] Tasks 5 to 7 keep TC-R1-96-26 to TC-R1-96-29 green: each new gradient gets its reset rule in
      the same commit.

### Task 5: Portal sizes

**Files:** `packages/ui/src/styles/portal.css`, `apps/ui-gallery/e2e/orange-navy-sizes.spec.ts`
(new), `apps/portal/e2e/profile/drives/orange-navy-sizes.spec.ts` (new), the changed tests below.

- [ ] Red, new tests:
  - `TC-R1-96-30` (portal; 1366 and 768; `/log-in`, `/profile` edit, application step 1,
    documents): each text box, list and normal button `38px`; `textarea` and choice row >= 38 px;
    compact button >= 32 px; no field of 32 px; same height and top on 1 row; targets >= 24 x 24.
  - `TC-R1-96-31` (portal; 375 and 767; sizes 90, 100, 120; menu open): each control >= 44 x 44 px
    (exceptions: OTP boxes, date parts in width, a link in a sentence); font size of a text box
    and a list >= 16 px at size 100.
  - `TC-R1-96-32` (gallery `field-grid`, 1366): `34.2px`, `38px`, `45.6px`; Bengali at 120:
    `scrollHeight` <= `clientHeight` in each control.
- [ ] Red, changed tests (old -> new): `portal-scope.test.ts` TC-R1-58-03 `'2rem'` -> `'2.375rem'`
      and `32` -> `38`; gallery `layout-a.spec.ts` TC-R1-58-04 `input: 32, select: 32` -> `38`,
      TC-R1-58-05 last line `32` -> `38`, TC-R1-58-06 `28.8` -> `34.2` and `38.4` -> `45.6`;
      portal `layout-guard.spec.ts:102` `32` -> `38`; `layout-step.spec.ts:439, 441` `input: 32`
      -> `38`; `layout-a/forms.spec.ts:545` `control: 32` -> `38`; `layout-a/sizes.spec.ts:135`
      `38.4` -> `45.6`; `screens/drives-layout.spec.ts:114` `32` -> `38`;
      `profile/baseline/r1-59-sizes.json:4` `inputHeight` `32` -> `38` (and the values that follow
      from it); `account/a11y.spec.ts:423, 431` (TC-R1-44-82) and `account/layout-card.spec.ts`:
      controls of the account card 48 px -> 38 px on a desktop, 44 px or more on a phone (Q1).
- [ ] Run. Expected: FAIL, `32` is not `38`. Commit `test(red): TC-R1-96-30 to TC-R1-96-32`.
- [ ] Code (`portal.css` only): `--density-control-h: 2.375rem`; the rules of `.rb-compact
  :is(.rb-input, .rb-select, .rb-btn)` also for `.rb-account-card`; `.rb-portal .rb-btn-sm {
  min-height: 2rem; }` on a desktop and `var(--density-control-h)` below 768 px; `.rb-portal
  .rb-compact .rb-select-wrap::before { width: 2.25rem; }` on a desktop; `.rb-compact
  .rb-choices { gap: 0.5rem; }`, `.rb-compact .rb-choice { padding: 0 0.75rem; }`; check
      `.rb-upload-card .rb-choice` (its negative margin goes); `.rb-rofield-value` gets
      `surface-sunken`. Change the comment of `.rb-account` (38 px, not 48 px).
- [ ] Check TC-R1-58-35 and TC-R1-59-27 (a step fits on 1 screen at 1280 x 800). If one fails,
      reduce `--density-gap-row` or `--page-pad-y`; do not change the test. Report it.
- [ ] Run the unit tests, the gallery `layout-a` files and the portal files of the list. Expected:
      PASS. Commit `feat(ui): portal controls of 38 px (R1-96)`.

### Task 6: Portal frame

**Files:** `packages/ui/src/shell/PortalHeader.tsx`, `packages/ui/src/styles/portal.css`,
`packages/ui/src/fixtures/shell.tsx`, `apps/ui-gallery/e2e/orange-navy-frame.spec.ts` (new),
`apps/portal/e2e/profile/drives/orange-navy-reflow.spec.ts` (new), the changed tests below.

**Interfaces:** in `PortalHeader`: `const fullBar = current.textSize === 120 ? '(width >= 76.8em)'
: '(width >= 64em)';`. The props do not change.

- [ ] Red, new tests:
  - `TC-R1-96-06` (gallery `links`, `portal-shell?signedIn=1`, `horizontal-stepper`,
    `form-fields`; 1366; reduced motion): white text 4.5:1 on the 2 stops, normal and hover; the
    orange gradient is `rgb(192, 77, 18)` to `rgb(154, 56, 8)`; `filter` is `none`; the hover
    colours of each enabled button differ.
  - `TC-R1-96-33`: 3 text-size buttons, 3 theme buttons, 2 language links >= 28 x 28 px at 1366
    and 1024, sizes 90, 100, 120, `en` and `bn`; no overlap.
  - `TC-R1-96-35`: row 1 `rgb(19, 32, 59)` / `rgb(11, 20, 38)` with logo plate, 2 Board names,
    controls, name, registration number, `Log out`; orange bar with the 5 links of
    `r1-96-main.json`; `Dashboard` = tab `surface`, `primary-text`, weight 700,
    `aria-current="page"`, bottom = bar bottom; other links white; hover ground `rgb(127, 45, 5)`;
    0 `.rb-wave`, no `--hf-waves-big`, no `data:image/svg` in a header background; signed out:
    `Log in`, `Sign up`, no registration number.
  - `TC-R1-96-36`: `LONG` in `en` and `bn` (`name=long-bn`); 1024, 1366, 1600; sizes 90 and 100:
    5 links on 1 line, `Menu` hidden; size 120: full bar or menu mode; no overlap, nothing outside
    the screen, `scrollWidth` = width, `Log out` takes the click, only the name has an ellipsis,
    full name in `title`; browser font 20 px at 1280: `Log out` on the screen.
  - `TC-R1-96-37`: 1023, 768, 375, 320: `Menu` `aria-expanded="false"`, 5 links hidden, orange
    strip; `main` top <= 88 px at 375; open: 5 links, controls, 2 languages, name (`LONG` wraps),
    current = white ground, weight 700; `Escape` closes and the focus is on `Menu` with a white
    ring; no JavaScript: 5 links and no `Menu`; 1024 at size 100: full bar.
  - `TC-R1-96-38`: footer `brand-deep`, white headings, links 4.5:1, the 12 links of
    `r1-96-main.json`, owner and date; height at 1366 <= the recorded height; 320 with size 120:
    `[]`; white ring; `/log-in`: footer at the bottom of the screen.
  - `TC-R1-96-41`: axe 0 violations (`layout-a`, `portal-shell?signedIn=1`, `portal-footer`,
    `console-shell`, `form-fields`; 1366 and 375; 3 themes); each focused element `3px solid`;
    blue on `canvas`, `surface`, `surface-sunken`, `primary-soft`; white on the navy row, the
    orange bar, the footer, the console utility bar; 3:1 to the ground around it; no parent cuts
    the ring.
  - `TC-R1-96-40` (portal; home, `/log-in`, dashboard, `/profile` edit, advertisements, step 1,
    documents; `en`, `bn`; 3 sizes; 5 widths): `findReflowProblems(width)` = `[]`, `scrollWidth` =
    width, no cut label, button or badge, no cut vowel sign of `অনন্যা মণ্ডল` and `LONG`.
- [ ] Red, changed tests (old -> new):
  - `portal-scope.test.ts` TC-R1-58-16 (CSS): `--wave-h` `16px` and the wave rules -> no
    `--wave-h`, no `.rb-wave` rule, no `--hf-waves-big` in `portal.css`; blocks `(width >= 80em)`,
    `(width >= 96em)` -> `(width >= 64em)`, `(width >= 76.8em)`; the 2 blocks stay equal.
  - `review-pr73.css.test.ts:77-78` and `review-pr73.events.test.tsx:155-178`: `80em`, `96em` ->
    `64em`, `76.8em`.
  - `portal-frame.spec.ts`: TC-R1-58-14 bar 56 px with 7 items on 1 row, wave 16 px, banner 72 px
    -> navy row 56 px with the brand, 8 controls, name, number and `Log out`; menu bar 38 px;
    banner 94 px; the check at 1200 px stays and 1024 px is added. TC-R1-58-15: menu mode for
    `bn` 120 at 1280 and for `bn` 100 at 1024 -> full bar; menu mode for `bn` 120 at 1024 and 768. TC-R1-58-16: wave and `FILLS` -> no `.rb-wave`, the checks of High contrast stay
    (`background-image` `none`, line 1 px `rgb(255, 255, 255)`); marigold underline of the current
    link -> white tab. TC-R1-58-18: wave lines -> orange strip; menu mode at 1200 and 1279, full
    bar at 1280 -> menu mode at 1023, full bar at 1024. TC-R1-58-19 to TC-R1-58-23: only pinned
    colours.
  - `review-pr73.spec.ts` (1280 px, 20 px browser font), portal `display.spec.ts:25` (A+ at 1280:
    menu mode -> full bar), `account/layout-card.spec.ts:204` and
    `profile/layout-a/read-view.spec.ts:66` (`.rb-wave` 16 px -> 0 `.rb-wave`),
    `contrast.spec.ts` (language links and `A+` are on `brand-deep`).
- [ ] Run. Expected: FAIL (`.rb-wave` is there; the bar is `surface`). Commit
      `test(red): TC-R1-96-06, 33, 35 to 38, 40, 41`.
- [ ] Code:
  - `PortalHeader.tsx`: remove `<div className="rb-wave" />`; `fullBar` as above.
    `fixtures/shell.tsx`: `name=long-bn` = `ক্ষ` x 33, then `ক`.
  - `portal.css`, all modes: remove `--wave-h` and the `.rb-wave` rules; `--bar-nav-h: 2.375rem`;
    `.rb-banner` `background: var(--brand-deep); color: var(--on-brand-deep)`; `.rb-banner
:focus-visible { outline-color: var(--focus-ring-inverse); }`; brand names `on-brand-deep` and
    `on-brand-deep-muted`; `.rb-bar-set` box with `1px solid var(--header-line)`; its controls
    `min-width` and `min-height: max(1.75rem, 28px)` (panel in menu mode: `max(2.75rem, 44px)`),
    text `on-brand-deep`, hover `header-hover`; `[aria-pressed='true']`: D-2 orange, weight 700;
    `[aria-current='true']`: white, weight 700, underline.
  - Menu mode: `.rb-bar { border-bottom: 0.25rem solid var(--primary); }`; nav links white;
    current link ground `surface`, text `primary-text`, weight 700, `outline-color:
var(--focus-ring)`, `outline-offset: -3px`.
  - Full bar (the 2 equal blocks): `.rb-bar-in { flex-wrap: wrap; }`; `.rb-bar` no border,
    `background: linear-gradient(var(--primary-hi), var(--primary-lo)) left bottom / 100%
var(--bar-nav-h) no-repeat` on `brand-deep`; `.rb-bar-nav { order: 9; flex: 1 0 100%;
min-height: var(--bar-nav-h); align-items: flex-end; }`; links white, weight 600, radius at
    the top, `outline-offset: -3px`; hover `background: var(--primary-deep)`; current link = tab.
  - `[data-theme='contrast'] .rb-portal .rb-bar`: `background-image: none`, line `var(--border-card)
solid var(--line)`; the current link has an underline. Forced colours: the same line.
- [ ] Run the unit tests, all gallery files, and the portal files `a11y`, `display`, `shell`,
      `account/layout-card`, `profile/layout-a/read-view`, `orange-navy-reflow`. Expected: PASS.
      Commit `feat(ui): navy header row and orange menu bar of the portal (R1-96)`.

### Task 7: Console frame

**Files:** `bundle.css`, `recipes.css` (`.rb-header`), `additions.css` (`.rb-console-side
a[aria-current='page']`), `apps/console/e2e/admin/orange-navy-console.spec.ts` (new),
`apps/ui-gallery/e2e/orange-navy-console.spec.ts` (new), the changed tests and baselines below.

- [ ] Red, new tests:
  - `TC-R1-96-34`: `--control-h` `48px`, text box and list `48px`, normal button 48 px, compact
    button 40 px, utility bar control 32 x 32 px, `--container-max` `1200px`, root font `16px`,
    side navigation 256 px, 0 `.rb-portal`; against the baselines only `headerPaddingBottom` and
    the values that follow from it differ.
  - `TC-R1-96-39`: no header background image; `padding-bottom` `0px`; utility bar and footer
    navy, text 4.5:1, white ring; the current side link has weight 700; landmarks, texts and order
    of `r1-96-main.json`; side navigation at 960 (256 px) and behind `Menu` at 959; High contrast:
    line 1 px `rgb(255, 255, 255)`.
- [ ] Red, changed tests (old -> new): `packages/ui/test/header-waves.test.ts`: `--hf-waves-big`
      with 4 fills and `padding-bottom` `46px` -> no `--hf-waves-big`, no `padding-bottom`,
      `background: var(--surface)`, `border-bottom: var(--border-card) solid var(--line)`, in the
      2 files; gallery `components.spec.ts:336-376` ("wave band" test) -> no image and `0px` in the
      3 themes; `console-sizes.spec.ts:32`, console `sizes.spec.ts:29`, `admin/sizes.spec.ts:22`:
      `46px` -> `0px`; `ui-gallery/e2e/baseline/console-shell.json`: `headerPaddingBottom`
      `46px` -> `0px`, `headerHeight` 136 -> 90, `bannerHeight` 176 -> 130;
      `console/e2e/baseline/r1-58-sizes.json`: `46px` -> `0px`, `headerHeight` 136 -> 90 and 156
      -> 110, each position below the header 46 px less. No other baseline value changes.
- [ ] Run. Expected: FAIL (`46px`). Commit `test(red): TC-R1-96-34, TC-R1-96-39`.
- [ ] Code: `.rb-header { background: var(--surface); border-bottom: var(--border-card) solid
  var(--line); }` with no `padding-bottom` and no SVG; remove the `contrast` rule of
      `.rb-header` that is now equal; the current side link gets `font-weight: 700`. Write the new
      SHA-256 of `recipes.css` and `bundle.css` into `portal-scope.test.ts` and
      `docs-r1-58.test.ts`.
- [ ] Run the unit tests, the gallery files and the console e2e suite. Expected: PASS. Commit
      `feat(ui): console header without the wave band (R1-96)`.

### Task 8: Documents

**Files:** `docs/design-system/OWNER-DECISIONS.md`, `README.md`, `Accessibility.md`,
`packages/ui/README.md`, `docs/ux/README.md`, `packages/ui/test/docs-r1-96.test.ts` (new),
`packages/ui/test/docs-r1-58.test.ts`.

- [ ] Red: `TC-R1-96-44 the documents record the new look, and the earlier text stays`: a section
      `## Owner decisions of 2026-12-22: orange and navy look` with 6 numbered decisions;
      `#b5440c`, `#13203b`, `#1d4fd7`, `#9dbcff`, `38 px`, `44 px`, `28 px`, `48 px`, the path
      `samples/orange-navy/sample.html`; "replaces" decisions 6, 7 and 8, the wave band of D2 and
      the 32 px of OQ2; High contrast does not change; each line of the file on `main` (SHA-256 of
      each line, kept in the test) is still there; the starts of decisions 1 to 8 occur 1 time
      each; the 4 other files have no sentence that gives Harbor Fog, the wave band, the orange
      focus ring or the 32 px field as the present state.
- [ ] Red, changed test: `docs-r1-58.test.ts` `COPIED`: SHA-256 of `docs/design-system/README.md`
      -> new. The texts `32 px` of TC-R1-58-49 (OQ2) stay: each note gets "replaced on 2026-12-22
      by 38 px" on the same line.
- [ ] Run. Expected: FAIL (no section of 2026-12-22). Commit `test(red): TC-R1-96-44`.
- [ ] Write the documents. Do not delete a line of `OWNER-DECISIONS.md`. Run. Expected: PASS.
      Commit `docs: owner decisions of 2026-12-22 and the new look (R1-96)`.

### Task 9: Full suites, "after" screenshots, gate

**Files:** `apps/portal/e2e/profile/drives/orange-navy-flow.spec.ts` (new),
`docs/ux/screens/r1-96/after/*.png`, `ROADMAP.md`.

- [ ] Write `TC-R1-96-43 the candidate flow has no CSP message`: with the existing worlds, log in,
      profile edit, start an application, step 1, documents, preview, submit; collect the browser
      console; 0 messages with `Content Security Policy`. Expected: PASS at once (guard). Commit
      `test(red): TC-R1-96-43 (guard)`.
- [ ] Run `pnpm test`, the 3 e2e suites and the PDF tests. Expected: all PASS, 0 skipped, 0 `only`.
- [ ] Check `git diff --stat main...HEAD`: no migration, no API route, no `ci.yml`, no i18n file,
      no deleted test file. `grep -rn "\.skip\|\.only\|\.fixme" apps/*/e2e packages/ui/test`: no
      new line.
- [ ] Coverage of `@prb/ui` is 80 % or more. `pnpm lint && pnpm typecheck && pnpm format:check`.
- [ ] `R1_96_SCREENS=after`: run the 2 screenshot specs. Commit `docs: R1-96 screenshots after`.
- [ ] Run `.claude/workflows/item-gate.js` until `passed: true`.
- [ ] Open a draft pull request: screenshots before and after (Light, Dark, 375 px), the list of
      each changed test "old -> new" (Tasks 1 to 8), the measured contrast ratios, "Design
      conflicts" and "Owner questions". `ROADMAP.md`: R1-96 `review` with the plan and the link.

### Task 10: Field icons, field states and show password (scope addition of 2026-12-22)

The owner confirmed version 3 of the sample (point 7 of the lead brief).

- `packages/ui/src/primitives/Icon.tsx`: 10 new icons with the same line thickness: `phone`, `mail`,
  `key`, `card`, `pin`, `house`, `shield`, `hash`, `eye`, `eyeOff`.
- `TextField`: the optional props `icon`, `success` (the text of the state "correct") and
  `showPassword`. A read-only box shows a lock. With none of them the markup does not change, so the
  console does not change. With a prefix (`+91`) the icon is before the prefix.
- `DateOfBirth`: the optional prop `icon` (calendar in the first box). `ReadOnlyField`: the optional
  prop `icon`, and a lock.
- `packages/ui/src/form/PasswordInput.tsx` (client component): the box and its button. The button is
  hidden before hydration. The `submit` event of the form hides the password.
- The portal forms set the icons. In the application form only the field type `date` has an icon: the
  repository has no code for a field ID of a drive (TC-R1-59-25), and the configuration of a drive
  has no key for an icon. A certificate number of a drive has no icon for that reason (owner
  question).
- New fixture `field-types`. New texts `field.showPassword` and `field.hidePassword`.
- "Correct" has no use on a current screen: the sign-up page and the contact page go to the next step
  when the server confirms a number, so no text box shows a confirmed value. R1-97 can use it.

Test cases: TC-R1-96-45 to -51. Red first, as for each task.

## Test case map

| Task | Test cases                                             |
| ---- | ------------------------------------------------------ |
| 0    | 42                                                     |
| 1    | 01, 02, 03, 04, 05                                     |
| 2    | 07, 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20 |
| 3    | 21, 22, 23, 24, 25                                     |
| 4    | 26, 27, 28, 29                                         |
| 5    | 30, 31, 32                                             |
| 6    | 06, 33, 35, 36, 37, 38, 40, 41                         |
| 7    | 34, 39                                                 |
| 8    | 44                                                     |
| 9    | 43                                                     |

Total: 44. No test case is without a task.

## Design conflicts

| ID  | Source                                           | Decision or text                                                                                             | Problem                                                                                                  | Proposal                                                                                                                                              |
| --- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | TC-R1-96-05, note P2                             | "No pair of TC-R1-38-06 is removed"                                                                          | `primary-hover` `#9a3808` as link text on Dark `surface` has about 2.1:1                                 | The token stays the button ground. The 2 pairs use the new token `primary-text-hover`. The number of pairs stays.                                     |
| C2  | TC-R1-96-35; lead decision 1                     | Hover ground `rgb(127, 45, 5)`; `primary-edge` is `#d9672c` in Dark                                          | White on `#d9672c` has about 3.5:1, so `primary-edge` cannot be a ground in Dark                         | New token `primary-deep` (`#7f2d05` in Light and Dark). Other option: the hover ground is `primary-hover` `#9a3808`, and TC-R1-96-35 changes.         |
| C3  | TC-R1-96-07                                      | Lower edge `rgb(127, 45, 5)` in Light and Dark                                                               | 1.6:1 on Dark `surface`; TC-R1-96-05 needs 3:1                                                           | Dark: `rgb(217, 103, 44)` (about 4.2:1). Report in the pull request.                                                                                  |
| C4  | Token map (`--bright` is "new"); lead decision 1 | `marigold` = bright orange `#f28c47`                                                                         | About 2.4:1 on white: the ring of the current step needs 3:1                                             | `marigold` Light `#c04d12`, Dark `#f28c47`. No token `bright`. `bright-hi` and `bright-lo` have no use before R1-97: other option, add them in R1-97. |
| C5  | TC-R1-96-03 and TC-R1-96-28                      | "The top colour and the bottom colour are the same, so no gradient shows"                                    | The computed value still has `gradient(`                                                                 | Equal ends and a reset rule `background-image: none` (D-2).                                                                                           |
| C6  | TC-R1-96-28                                      | Exceptions only in `application-stepper` and `recruitment-stages`                                            | `main` has stitch gradients in more places (`.rb-stitch`, `.rb-stitch-pending`, `.rb-vsteps li::before`) | The exception list is the record of `main` of Task 0.                                                                                                 |
| C7  | TC-R1-96-12                                      | "The element is still a native `select`"                                                                     | The arrow block needs a parent element; a gradient arrow fails TC-R1-96-28                               | `span.rb-select-wrap` around the `select` (D-4). Name, label and options do not change.                                                               |
| C8  | TC-R1-58-01; header comment of `recipes.css`     | "The generated tokens and the recipes do not change"; "Do not change a rule here"                            | Owner decisions D1, D2 and D5 change them                                                                | New SHA-256 values in the guard; new comment. The guard stays for later items.                                                                        |
| C9  | Note P4                                          | New fixture `G/buttons`                                                                                      | The count 49 of TC-R1-38-74 would change                                                                 | Use the fixture `button`.                                                                                                                             |
| C10 | TC-R1-58-14; brief D3 "condensed"                | Banner 72 px, all items on 1 row                                                                             | The approved frame has 2 rows: 56 + 38 = 94 px on a desktop (phone: 60 px)                               | Accept (sample). See Q4.                                                                                                                              |
| C11 | Sample                                           | `!important`, `filter: brightness(1.07)`, `.sm` 40 px on a phone, `--tint-line` as the missing-document edge | TC-R1-38-05; 4.3:1 on hover; 44 px rule; 1.8:1                                                           | Not used: specificity, hover colours, 44 px, `primary-text`.                                                                                          |

## Decisions of the lead

These decisions settle the design conflicts above. Where the plan and this section do not agree,
this section applies.

- **C1.** The hover colour of a link text is the token `link-hover`, not `primary-text-hover`.
- **C2.** `primary-hover` is `#7f2d05` in Light and in Dark. There is no token `primary-deep`.
- **C3.** The lower edge of a primary button is `#7f2d05` in the shadow. Its border is
  `primary-edge` (`#7f2d05` in Light, `#d9672c` in Dark).
- **C4.** `marigold` is `#c2560f` in Light. The tokens `bright`, `bright-hi` and `bright-lo` are for
  the button "Sign up" on the navy row.
- **C5.** Each rule of the new look starts with `:where(html:not([data-theme='contrast']))`. There
  is no reset block for High contrast. The `:where()` adds no specificity.
- **C7.** There is no extra `span` around a list. The arrow block is made of background layers. In
  forced colours the browser draws the arrow (`appearance: auto`).
- **C8.** The hash guards of `portal-scope.test.ts` and `docs-r1-58.test.ts` get new values.
- **C10.** The header is 56 px + 38 px = 94 px on a desktop, and 56 px + 5 px on a phone.
- **Numbers.** Colour tokens 48 -> 62, shadows 2 -> 7, plain tokens 35 -> 37.
- **9 fields on 1 screen (TC-R1-58-35).** The test stays. The head and the foot of a step card have
  8 px above and below, and 2 short answers stay on 1 line.
- **Modal.** The Close button is 44 x 44 px on a phone and does not shrink.

## Owner questions

- **Q1. Account pages (log in, sign up).** (a) Recommended: 38 px on a desktop and 44 px on a
  phone, as the sample and all other portal pages. (b) Keep 48 px (note of R1-62).
- **Q2. Header at text size 120.** (a) Recommended: the full header from 76.8em (1229 px), menu
  mode below, so that nothing is cut. (b) The full header from 1024 px also at size 120, with a
  shorter name.
- **Q3. Edges in Dark.** The deep orange edge has 1.6:1 in Dark. (a) Recommended: `#d9672c` for
  the edge of the primary button and of a checked box, and the link colour for the missing-document
  box. (b) Keep the sample values (not WCAG 1.4.11).
- **Q4. Header height.** (a) Recommended: 2 rows as the sample (94 px on a desktop; `main` starts
  22 px lower than now). (b) A lower navy row of 48 px (86 px).
- **Q5. Highlight colour on a light ground.** (a) Recommended: `#c04d12` for the ring of the
  current step in Light, bright `#f28c47` only on dark grounds. (b) Bright orange in the 2 themes,
  with a second sign for the current step.
