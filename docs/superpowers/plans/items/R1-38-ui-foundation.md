# R1-38 UI Foundation, Phase B, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Make the shared UI package `@prb/ui` (`packages/ui`) from the design system "WBPRB
Candidate Portal" and the approved phase A mockups: the tokens CSS, the `rb-*` styles, the
self-hosted fonts, the portal shell, the console shell, the form-step frame and the components of
the mockups. Use the package in `apps/portal` and `apps/console`. Show with tests that the result
obeys WCAG 2.1 AA, the Content-Security-Policy of the apps and the 5 owner decisions.

**Architecture:** The item has 4 parts.

- **`packages/ui` (`@prb/ui`).** React 19 components (TypeScript, built with `tsc` to `dist`), plain
  CSS files (tokens, recipes, additions, fonts), the font files and the logo in `assets/`, 2
  translation files (`i18n/en.json`, `i18n/bn.json`), one site settings file, pure helpers
  (formatters, paths, display settings). The package has no database, no network call and no
  permission rule.
- **`apps/ui-gallery`.** A test-only Next.js app on port 3103 (proposal P9 of the test-case file,
  kept). It renders each fixture of `@prb/ui/fixtures` with the same Content-Security-Policy as
  `apps/portal`. It has no Dockerfile. No environment deploys it.
- **`apps/portal`.** The root layout renders `PortalShell`. The language comes from the path (`/`
  is English, `/bn` is Bengali). The theme and the text size come from 2 session cookies. A new
  route `POST /display` sets the cookies and sends a `303`.
- **`apps/console`.** The root layout renders `ConsoleShell` in the signed-out form (R1-07 is not
  built). English only. The same `POST /display`.

**Tech Stack:** TypeScript ~6.0, React 19.3, Next.js 16.4 (App Router, `proxy.ts`), Vitest 5 with V8
coverage, Playwright 1.65 (Chromium), plain CSS with custom properties. New development
dependencies: `jsdom` 31.0.1, `@testing-library/react` 16.3.3, `@testing-library/dom` 10.4.2,
`@axe-core/playwright` 4.14.1. No new production dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §11.1, §11.2, §20, with §14 and
§16 for the gates. UX design: `docs/ux/README.md`. Design system: `docs/design-system/`. Owner
decisions: `docs/design-system/OWNER-DECISIONS.md`. Test cases:
`docs/superpowers/plans/items/R1-38-ui-foundation.test-cases.md` (89 cases, TC-R1-38-01 to
TC-R1-38-89).

**Owner instruction (2026-12-08, quoted):** "The owner approves the phase A screens
(docs/ux/screens, p01–p25, c01–c03) and confirms the 3 quotes in docs/ux/README.md §5.2 and §5.3.
Start phase B of R1-38 from the current main: packages/ui (tokens, self-hosted fonts, the shell, the
form-step frame, the components of the mockups) with TDD — test cases first, item plan, test(red)
commits before code, item gate, then a draft PR. Follow docs/design-system/OWNER-DECISIONS.md (no
Hindi, no withdraw, no third-party fonts). Do not merge."

**Branch:** `claude/ui-foundation-179668741931837` (the harness gives the name; do not make
`item/R1-38-...`). The pull request is a draft. Do not merge it.

**Before you start:** read "Decisions of this plan on the proposals", "Facts to check before the
code" and "Design conflicts". The proposals P1 to P11 of the test-case file are not owner decisions.

---

## How to read the test steps

The test-case file gives the exact Given, When and Then of each test case. A test step of this plan
names the test case, the test file and the choices that this plan makes (names of props, classes,
keys, values). The implementer asserts **each sentence of the Then column** of the test case, with
the choices of this plan. The name of each test starts with its ID, for example
`it('TC-R1-38-17 renders the utility bar in English', ...)`. When a test case is in 2 or more
files, each file has its own test with the same ID and the text in brackets from the table below.

In a unit test, `render(x)` is `renderToStaticMarkup(x)` of `react-dom/server` (Vitest environment
`node`). A test "with user events" uses `render`, `screen`, `fireEvent` and `act` of
`@testing-library/react`, in a file that starts with `// @vitest-environment jsdom` (decision D3).

## Test case → task

| Test case                                                                                                                 | Task | Test file                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-38-83 `(csp copy)`, TC-R1-38-74 `(health)`                                                                          | 1    | `apps/ui-gallery/test/csp-copy.test.ts`, `test/health.test.ts`                                                                                                        |
| TC-R1-38-01, -02, -03, -04                                                                                                | 2    | `packages/ui/test/tokens.test.ts`                                                                                                                                     |
| TC-R1-38-05                                                                                                               | 2    | `packages/ui/test/styles.test.ts`                                                                                                                                     |
| TC-R1-38-06                                                                                                               | 2    | `packages/ui/test/contrast.test.ts`                                                                                                                                   |
| TC-R1-38-07, -08                                                                                                          | 2    | `packages/ui/test/fonts.test.ts`                                                                                                                                      |
| TC-R1-38-76 `(helper)`                                                                                                    | 2    | `packages/ui/test/reflow.test.ts`                                                                                                                                     |
| TC-R1-38-11, -12, -13                                                                                                     | 3    | `packages/ui/test/i18n.test.ts`                                                                                                                                       |
| TC-R1-38-14, -15, TC-R1-38-59 `(daysLeft)`                                                                                | 3    | `packages/ui/test/format.test.ts`                                                                                                                                     |
| TC-R1-38-16                                                                                                               | 3    | `packages/ui/test/paths.test.ts`, and `(rb-id)` in `test/components/Identifier.test.tsx`                                                                              |
| TC-R1-38-19, TC-R1-38-30 `(rules)`                                                                                        | 3    | `packages/ui/test/display.test.ts`                                                                                                                                    |
| TC-R1-38-23 `(b)`                                                                                                         | 3    | `packages/ui/test/site-settings.test.ts`                                                                                                                              |
| TC-R1-38-44, -67                                                                                                          | 3    | `packages/ui/test/components/Button.test.tsx`, `Icon.test.tsx`                                                                                                        |
| TC-R1-38-17, -18, -20, -21, -22, -23 `(a)` `(c)`, -24, -42                                                                | 4    | `packages/ui/test/shell.test.tsx` (`-24` in `shell.events.test.tsx`)                                                                                                  |
| TC-R1-38-33 to -39                                                                                                        | 5    | `packages/ui/test/form-step-frame.test.tsx`                                                                                                                           |
| TC-R1-38-45 to -54                                                                                                        | 6    | `packages/ui/test/components/<Name>.test.tsx` (`-50`, `-51`, `-54` in jsdom files)                                                                                    |
| TC-R1-38-43, -55 to -64, -66, -73, TC-R1-38-65 `(unit)`                                                                   | 7    | `packages/ui/test/components/<Name>.test.tsx`                                                                                                                         |
| TC-R1-38-68, -69, -72, TC-R1-38-70 `(unit)`                                                                               | 8    | `packages/ui/test/console.test.tsx`, `console.events.test.tsx`                                                                                                        |
| TC-R1-38-82, -85, -87, TC-R1-38-89 `(package)`                                                                            | 9    | `packages/ui/test/static-rules.test.ts`                                                                                                                               |
| TC-R1-38-10, -31 `(b)`, -65, -71, -79, -80, -81                                                                           | 9    | `apps/ui-gallery/e2e/components.spec.ts`                                                                                                                              |
| TC-R1-38-40, -41                                                                                                          | 9    | `apps/ui-gallery/e2e/form-step-frame.spec.ts`                                                                                                                         |
| TC-R1-38-74, TC-R1-38-76 `(gallery)`, -78 `(gallery)`, -83 `(gallery)`, -84 `(gallery)`                                   | 9    | `apps/ui-gallery/e2e/a11y.spec.ts`                                                                                                                                    |
| TC-R1-38-77 `(gallery)`                                                                                                   | 9    | `apps/ui-gallery/e2e/contrast.spec.ts`                                                                                                                                |
| TC-R1-38-25, -26, -31 `(a)`, TC-R1-38-32 `(portal)`, -86 `(portal)`                                                       | 10   | `apps/portal/e2e/shell.spec.ts`                                                                                                                                       |
| TC-R1-38-27, -28, -29, -30                                                                                                | 10   | `apps/portal/e2e/display.spec.ts`; `-29 (proxy)` and `-29 (context)` in `apps/portal/test/shell-context.test.ts`; `-30 (route)` in `apps/portal/test/display.test.ts` |
| TC-R1-38-09 `(portal)`, -84 `(portal)`                                                                                    | 10   | `apps/portal/e2e/fonts.spec.ts`                                                                                                                                       |
| TC-R1-38-75 `(portal)`, -76 `(portal)`, -77 `(portal)`, -78 `(portal)`, -83 `(portal)`, -88 `(portal)`                    | 10   | `apps/portal/e2e/a11y.spec.ts`                                                                                                                                        |
| TC-R1-38-89 `(portal)`                                                                                                    | 10   | `apps/portal/test/ui-boundary.test.ts`                                                                                                                                |
| TC-R1-38-70, TC-R1-38-32 `(console)`, -75 `(console)`, -76 `(console)`, -83 `(console)`, -86 `(console)`, -88 `(console)` | 11   | `apps/console/e2e/shell.spec.ts`                                                                                                                                      |
| TC-R1-38-09 `(console)`, -84 `(console)`                                                                                  | 11   | `apps/console/e2e/fonts.spec.ts`                                                                                                                                      |
| TC-R1-38-29 `(console context)`, -30 `(console route)`, -89 `(console)`                                                   | 11   | `apps/console/test/shell-context.test.ts`, `test/display.test.ts`, `test/ui-boundary.test.ts`                                                                         |
| TC-R1-38-09 `(image)`                                                                                                     | 12   | `packages/repo-tests/src/images.test.ts`                                                                                                                              |

Each of the 89 test cases has a task. No test case goes to "Design conflicts". The e2e locations
are the locations of proposal P10. They do not change. TC-R1-38-88 compares the 2 apps through one
expected table: each app compares its 49 computed values with the values of
`docs/design-system/tokens.json`, so the 2 apps are equal to each other.

## Task order and parallel work

```
Task 1 (workspace)
  ├─ Task 2 (tokens, styles, fonts)      ┐ parallel
  └─ Task 3 (text, rules, primitives)    ┘
        ├─ Task 4 (portal shell) ── Task 8 (console shell, figure row)
        ├─ Task 5 (form-step frame)      ┐ Tasks 4, 5, 6, 7 are parallel.
        ├─ Task 6 (form fields)          │ Task 8 starts after Task 4.
        └─ Task 7 (content components)   ┘
              ├─ Task 9 (fixture index, static rules, gallery)  ┐
              ├─ Task 10 (apps/portal)                          │ parallel
              └─ Task 11 (apps/console)                         ┘
                    └─ Task 12 (images, documents, gate, draft PR)
```

Rules that make the parallel work safe:

- **Only Task 1 changes `package.json` files and `pnpm-lock.yaml`.** A later task that needs a
  dependency stops and tells the lead agent.
- **Only Task 2 changes CSS files.** A later task that needs a rule stops and tells the lead agent.
  The lead agent adds the rule to `packages/ui/src/styles/additions.css` with a test in
  `styles.test.ts`.
- **Only Task 3 changes `i18n/en.json` and `i18n/bn.json`.** The key list of Task 3 is complete for
  this plan. A later task that needs a key stops and tells the lead agent.
- Each of Tasks 3 to 8 owns one folder of `packages/ui/src`, its barrel file `index.ts` and one
  fixture file. Task 1 makes the barrel files empty.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules. ESLint `strictTypeChecked`. No `any`, no `eslint-disable`.
- No dynamic SQL from user input (§16). This item has no SQL. `@prb/ui` does not import `@prb/db`,
  `@prb/audit`, `@prb/http`, `@prb/notify`, `pg`, `ioredis` or `bullmq` (TC-R1-38-89).
- Each endpoint checks the login and the permission on the server (§16). The item adds one endpoint
  in each app, `POST /display`. It is public by design: it reads no data and changes only 2 display
  cookies of the caller, from closed lists. The tests for a caller without a login are
  TC-R1-38-30 (no login, bad values, open redirect), TC-R1-38-09 (public files only) and
  TC-R1-38-70 (the console without a login shows no function and no drive). The package decides no
  permission: `ConsoleShell` shows only the functions that it gets (TC-R1-38-69). The server checks
  of the staff login and role come in R1-07 and R1-24.
- Every data change writes to the audit log (§14). This item makes no data change: no table, no
  migration, no write to PostgreSQL or Redis, no business event. The audit gate does not apply.
  TC-R1-38-89 shows that the package cannot change data.
- Error responses show no technical detail (§16): TC-R1-38-32, TC-R1-38-30 (no stack trace).
- An OTP never goes to the browser (§16): `OtpInput` has no prop for a code (TC-R1-38-49).
- No secret in code or test fixtures. Test values are synthetic (`TEST-HELPLINE-1`,
  `help@prb.example.test`, the sample data `S` of the test-case file).
- Dependencies: each new version is older than 7 days on 2026-12-08 (`minimumReleaseAge: 10080`).
  Use only the versions of Task 1.
- Owner decisions: no Hindi, no Devanagari font, no "Withdraw", no third-party font or script, the
  console uses the same tokens.
- No inline `style` attribute, no `style={`, no `<style>` element, no `dangerouslySetInnerHTML`, no
  `.style.` write: the Content-Security-Policy of the apps is `style-src 'self' 'nonce-...'`.
- All type in `rem`. No `font-size`, `line-height` or `font` value in `px` in the package CSS.
- Coverage: 80 % of the lines or more for `packages/ui`, `apps/portal`, `apps/console` and
  `apps/ui-gallery`.

## Review Focus

The Review Focus of the build plan has no line that names R1-38. Line 4 names R1-08 and R1-17:

> 4. **Names in Bengali, and names in English with different spellings or spaces.** Expected: ...
>    forms and PDFs show Bengali text correctly.

The forms of this item show Bengali text. The test steps of TC-R1-38-10 (Task 9), TC-R1-38-26
(Task 10) and TC-R1-38-39 (Task 5) check it: the Bengali text uses only the font `Noto Sans
Bengali`, a conjunct (`ক্ষ`) and a mixed name (`Ananya মণ্ডল`) show in the correct fonts, and a
Bengali value (`মহিলা কনস্টেবল`, `অনন্যা মণ্ডল`) goes through a component without a change.

## Decisions of this plan on the proposals

- **D1. P1 to P5, P7, P8, P10 are kept.** Names, helpers, class names, translation files, site
  settings, paths and test files are those of the test-case file.
- **D2. P9 is kept: the gallery is the app `apps/ui-gallery`.** Playwright component testing needs
  one more dependency and does not send the Content-Security-Policy of the apps. Test-only routes in
  `apps/portal` put test pages into a product image. The gallery `proxy.ts` is a byte copy of
  `apps/portal/proxy.ts`, and a test compares the 2 files (TC-R1-38-83 `(csp copy)`).
- **D3. P11 changes: fewer dependencies.**
  - No `@testing-library/user-event` (the lead agent did not check a version). The tests use
    `fireEvent` of `@testing-library/react`.
  - No `@fontsource/*` package. The 8 WOFF2 files and the 3 license files are copies of
    `docs/ux/mockups/assets/fonts/` (from `@fontsource` 5.3.0). TC-R1-38-07 compares the hashes.
  - No `lucide-static`. The 15 icons are inline SVG shapes, copied from `ICONS` of
    `docs/ux/mockups/build.mjs`.
  - No `@vitejs/plugin-react`, if Vitest transforms TSX with `jsx: react-jsx` of the tsconfig
    (fact F9). If not, add `@vitejs/plugin-react` 6.3.0 in Task 1.
- **D4. P6 changes in one point.** The display controls are submit buttons of a form that posts to
  `POST /display`. The server sends `303` and the page loads again with the new state. The apps have
  no client code that posts the values, because the cookies are `HttpOnly` and TC-R1-38-89 forbids
  `fetch(` in the sources. `UtilityBar` has an optional prop `onDisplayChange`. When a host gives
  it, the click does not submit the form (TC-R1-38-24). See conflict C10.
- **D5. Fonts and logo (P8): a copy step.** The script `packages/ui/scripts/copy-assets.mjs` copies
  the files to `public/fonts/` and `public/logo/` of an app before `next build` and `next dev`. Git
  ignores the copies. The Dockerfiles copy `public` into the image (Task 12).
- **D6. The language and the path come from the proxy.** `proxy.ts` puts the header `x-prb-path`
  (path and query) on the request. The root layout reads it. One root layout serves `/` and `/bn`,
  so `not-found` has the shell and `/hi` is `404` with no more code.
- **D7. Dates and numbers do not use the output of `Intl` for the text.** `Intl.DateTimeFormat` with
  `timeZone: 'Asia/Kolkata'` and `formatToParts` gives only the numbers. The package has its own
  month names, digit map and Indian grouping. The server and the browser then give the same text.
- **D8. The console texts are constants in `packages/ui/src/console/text.ts`**, not keys of
  `en.json`, because the console is English only (owner answer 9) and each key of `en.json` must
  have a Bengali value.
- **D9. The home page keeps its title.** `/` keeps `WBPRB Recruitment Portal` and the console keeps
  `WBPRB Admin Console`, because TC-R1-01-35 must still pass (TC-R1-38-83).

## Facts to check before the code

The planner had no tool to read the Next.js 16 documentation. Each implementer checks the fact of
the task in the documentation of the installed version (Context7, or the files of the installed
`next` package) before the code. If a fact is false, stop and tell the lead agent.

| No. | Fact                                                                                                                                                                | Task   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| F1  | A route handler that exports only `POST` answers `405` to `GET`.                                                                                                    | 10, 11 |
| F2  | A request header that `proxy.ts` sets with `NextResponse.next({ request: { headers } })` shows in a unit test as the response header `x-middleware-request-<name>`. | 10     |
| F3  | The CSS bundler of `next build` leaves `url('/fonts/...')` (a path from the root) as it is. If not: serve `fonts.css` from `public/fonts/` with a `link` element.   | 1      |
| F4  | A global CSS file of a workspace package can use `@import './tokens.css'`.                                                                                          | 1      |
| F5  | A `'use client'` directive in a `dist` file of a workspace package works without `transpilePackages`. If not: add `transpilePackages: ['@prb/ui']`.                 | 1      |
| F6  | Chromium stores a `Secure` cookie from `http://127.0.0.1:3101` (`next start` has `NODE_ENV=production`). See conflict C11.                                          | 10     |
| F7  | A path with no route gives status `404` and `app/not-found.tsx` inside the root layout, when the layout reads `headers()` and `cookies()`.                          | 10, 11 |
| F8  | The standalone server serves the files of `apps/<app>/public` when the folder is next to `server.js`.                                                               | 12     |
| F9  | Vitest 5 transforms `.tsx` with the automatic JSX runtime from `"jsx": "react-jsx"` of the tsconfig.                                                                | 1      |
| F10 | `jsdom` 31 has `HTMLDialogElement.prototype.showModal`. If not: the unit test of `Modal` adds a stub, and TC-R1-38-65 (e2e) is the real check.                      | 7      |

---

## File structure

```
packages/ui/
  package.json  tsconfig.json  tsconfig.build.json  vitest.config.ts  README.md
  site-settings.json                      address, addressBn, helpline, hours, email
  i18n/en.json  i18n/bn.json              one file for each language (owner answer 3)
  assets/fonts/                           8 WOFF2 files, 3 LICENSE-*.txt
  assets/logo/wbprb-logo.png              copy of docs/design-system/assets/Logos/wbprb-logo.png
  scripts/copy-assets.mjs                 copies assets to <app>/public
  scripts/generate-tokens.mjs             writes src/styles/tokens.css
  src/index.ts                            export * from each barrel
  src/tokens/tokens-css.ts                generateTokensCss, compareTokensCss
  src/styles/index.css                    @import tokens.css, recipes.css, additions.css
  src/styles/tokens.css                   generated, committed
  src/styles/recipes.css                  copy of bundle.css, formatted by Prettier
  src/styles/additions.css                the moved rules of mockup.css, and the corrections
  src/styles/fonts.css                    8 @font-face rules, url('/fonts/...')
  src/text/                               Task 3: i18n.ts format.ts paths.ts display.ts site-settings.ts index.ts
  src/primitives/                         Task 3: Icon.tsx Button.tsx Identifier.tsx index.ts
  src/shell/                              Task 4: UtilityBar PortalHeader MenuButton PortalFooter PortalShell routes.ts index.ts
  src/frame/                              Task 5: FormStepFrame.tsx index.ts
  src/form/                               Task 6: 8 components, index.ts
  src/content/                            Task 7: 14 components, index.ts
  src/console/                            Task 8: ConsoleShell ConsoleSideNav DriveSwitch FigureRow text.ts index.ts
  src/fixtures/                           types.ts sample.ts <area>.tsx index.ts  (export "@prb/ui/fixtures")
  src/testing/                            contrast.ts reflow.ts axe.ts files.ts index.ts (export "@prb/ui/testing")
  test/                                   the unit tests of P10
apps/ui-gallery/                          test-only Next.js app, port 3103
apps/portal/  apps/console/               layout, pages, not-found, display route, lib/, e2e/
```

---

### Task 1: Workspace: the package skeleton, the gallery skeleton, the dependencies

Do this task first. No other task runs at the same time.

**Files:**

- Create: `packages/ui/package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`
- Create: `packages/ui/src/index.ts`, and an empty barrel `index.ts` (`export {};`) in each of
  `src/text`, `src/primitives`, `src/shell`, `src/frame`, `src/form`, `src/content`, `src/console`,
  `src/testing`
- Create: `packages/ui/src/fixtures/types.ts`, `sample.ts`, `index.ts`
- Create: `packages/ui/src/styles/index.css`, `tokens.css`, `recipes.css`, `additions.css`,
  `fonts.css` (5 files with one comment line each; Task 2 fills them)
- Create: `packages/ui/scripts/copy-assets.mjs` (Task 2 tests it; here it only makes the folders)
- Create: `apps/ui-gallery/package.json`, `tsconfig.json`, `next.config.ts`, `proxy.ts`,
  `vitest.config.ts`, `playwright.config.ts`, `turbo.json`, `app/layout.tsx`, `app/page.tsx`,
  `app/[fixture]/page.tsx`, `app/api/health/route.ts`, `test/csp-copy.test.ts`,
  `test/health.test.ts`
- Modify: `apps/portal/package.json`, `apps/console/package.json` (dependencies and scripts only)
- Create: `apps/portal/turbo.json`, `apps/console/turbo.json`
- Modify: `.gitignore`, `.github/workflows/ci.yml`, `pnpm-lock.yaml`

**Interfaces:**

- Produces: the package `@prb/ui` (`"private": true`, `"type": "module"`), with these exports:

  ```json
  {
    ".": { "types": "./dist/src/index.d.ts", "default": "./dist/src/index.js" },
    "./fixtures": {
      "types": "./dist/src/fixtures/index.d.ts",
      "default": "./dist/src/fixtures/index.js"
    },
    "./testing": {
      "types": "./dist/src/testing/index.d.ts",
      "default": "./dist/src/testing/index.js"
    },
    "./styles.css": "./src/styles/index.css",
    "./fonts.css": "./src/styles/fonts.css",
    "./package.json": "./package.json"
  }
  ```

- Produces: scripts of `@prb/ui`, as in `packages/notify`: `build` (`tsc -p tsconfig.build.json`),
  `lint` (`eslint .`), `typecheck` (`tsc -p tsconfig.json --noEmit`), `test`
  (`vitest run --coverage`), `test:ci` (the same with the JUnit reporter to `reports/junit.xml`).
- Produces: `tsconfig.build.json` with `"rootDir": "."`, `"outDir": "dist"`, `"jsx": "react-jsx"`,
  `"lib": ["ES2023", "DOM", "DOM.Iterable"]` and `"include": ["src", "i18n/*.json",
"site-settings.json"]`. A JSON import uses `with { type: 'json' }`.
- Produces: `vitest.config.ts` with `include: ['test/**/*.test.{ts,tsx}']`, coverage `include:
['src/**/*.{ts,tsx}']`, `thresholds: { lines: 80 }`.
- Produces: in `src/fixtures/types.ts`:

  ```ts
  import type { ReactElement } from 'react';
  export interface FixtureQuery {
    lang: 'en' | 'bn';
    params: Readonly<Record<string, string | undefined>>;
  }
  export interface FixtureEntry {
    render: (query: FixtureQuery) => ReactElement;
    /** true: the fixture renders its own root, header and main (a shell). */
    fullPage?: boolean;
  }
  export type FixtureMap = Readonly<Record<string, FixtureEntry>>;
  ```

  `src/fixtures/sample.ts` exports `S` with the values of "Shared values" of the test-case file
  (candidate, numbers, post, advertisement, category `OBC-A`, fee `170`, last date
  `new Date('2027-01-15T18:29:00Z')`, last updated `2026-12-07`, staff, role, 2 drives, `ADDR`,
  `STEPS`, `CONSOLE9`) and `TEST_SETTINGS` (`helpline` `TEST-HELPLINE-1`, `email`
  `help@prb.example.test`). `src/fixtures/index.ts` exports `fixtures: FixtureMap = {}`.

- Produces: the gallery. `G` is `http://127.0.0.1:3103`. `GET /api/health` → `{ status: 'ok', app:
'ui-gallery' }`. `GET /<fixture>?lang=en|bn&theme=light|dark|contrast&size=90|100|120` renders
  `fixtures[<fixture>]`, or `404`. A fixture without `fullPage` is inside
  `<div class="rb-root"><main id="main" class="rb-page"><h1>{name}</h1>…</main></div>`. The root
  layout reads `x-prb-path`, takes `lang`, `theme` and `size` from the query through closed lists,
  and sets `<html lang data-theme data-text-size>` (no attribute for `light` and for `100`).

**New dependencies (all `devDependencies`, exact versions that the lead agent checked):**

| Package                  | Version | In                                               | Why                                                   |
| ------------------------ | ------- | ------------------------------------------------ | ----------------------------------------------------- |
| `jsdom`                  | 31.0.1  | `packages/ui`                                    | unit tests with events                                |
| `@testing-library/react` | 16.3.3  | `packages/ui`                                    | unit tests with events                                |
| `@testing-library/dom`   | 10.4.2  | `packages/ui`                                    | peer of `@testing-library/react`                      |
| `@axe-core/playwright`   | 4.14.1  | `apps/portal`, `apps/console`, `apps/ui-gallery` | TC-R1-38-32, -70, -74, -75 (brings `axe-core` 4.14.1) |

Existing packages in new places: `react` and `react-dom` `^19.3.1` (`peerDependencies` and
`devDependencies` of `@prb/ui`; `dependencies` of `ui-gallery`), `@types/react`, `@types/react-dom`
(`devDependencies` of `@prb/ui` and `ui-gallery`), `next` `^16.4.6` and `@playwright/test` `^1.65.1`
(`ui-gallery`). `apps/portal` and `apps/console` get `"@prb/ui": "workspace:*"` in `dependencies`.
`ui-gallery` gets `"@prb/ui": "workspace:*"`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/ui-gallery/test/csp-copy.test.ts`, `TC-R1-38-83 (csp copy) the gallery proxy is a copy of
the portal proxy`: read `apps/ui-gallery/proxy.ts` and `apps/portal/proxy.ts`; the 2 texts are
    equal byte for byte. Call `proxy(new NextRequest('http://localhost/x'))`; the header
    `Content-Security-Policy` has `style-src 'self' 'nonce-`, `font-src 'self'`,
    `default-src 'self'` and no `'unsafe-inline'`.
  - `apps/ui-gallery/test/health.test.ts`, `TC-R1-38-74 (health) the gallery health route returns
ok`: status 200 and `{ status: 'ok', app: 'ui-gallery' }`.
- [ ] **Step 2: Run** `pnpm install && pnpm --filter ui-gallery test`. Expected: FAIL, the file
      `apps/ui-gallery/proxy.ts` does not exist. Commit:
      `test(red): TC-R1-38-83 (csp copy), TC-R1-38-74 (health)`.
- [ ] **Step 3: Write the package skeleton** (files above). `src/index.ts` is:

  ```ts
  export * from './text/index.js';
  export * from './primitives/index.js';
  export * from './shell/index.js';
  export * from './frame/index.js';
  export * from './form/index.js';
  export * from './content/index.js';
  export * from './console/index.js';
  ```

- [ ] **Step 4: Write the gallery skeleton.** `proxy.ts` is a copy of `apps/portal/proxy.ts`.
      `next.config.ts` is the config of `apps/portal` without `output` and
      `outputFileTracingRoot`. `playwright.config.ts` is the config of `apps/portal` with port
      `3103`. `app/layout.tsx` imports `@prb/ui/styles.css` and `@prb/ui/fonts.css` and has
      `export const dynamic = 'force-dynamic'`. The scripts are those of `apps/portal`, with
      `"build": "node ../../packages/ui/scripts/copy-assets.mjs public && next build"` and the same
      prefix for `dev`.
- [ ] **Step 5: Change the 2 apps.** Add `"@prb/ui": "workspace:*"` and `@axe-core/playwright`.
      Change `build` and `dev` to run `node ../../packages/ui/scripts/copy-assets.mjs public &&`
      first. Add `apps/<app>/turbo.json` (also for `ui-gallery`):

  ```json
  {
    "$schema": "https://turborepo.com/schema.json",
    "extends": ["//"],
    "tasks": {
      "build": {
        "dependsOn": ["^build"],
        "outputs": [".next/**", "!.next/cache/**", "public/fonts/**", "public/logo/**"]
      }
    }
  }
  ```

  Add to `.gitignore`: `apps/*/public/fonts/` and `apps/*/public/logo/`.

- [ ] **Step 6: Change CI (2 lines only).** In the step `e2e (Playwright)` of
      `.github/workflows/ci.yml`:

  ```yaml
  pnpm turbo run build --filter=portal --filter=console --filter=ui-gallery
  pnpm --filter portal --filter console --filter ui-gallery test:e2e
  ```

  Do not change the `build` matrix (TC-R1-05-78 fixes its 5 apps). `ui-gallery` has no Dockerfile.

- [ ] **Step 7: Check the facts F3, F4, F5 and F9** with a temporary rule and a temporary client
      component in the gallery. Remove them after the check. Write the result in the commit message.
- [ ] **Step 8: Run** `pnpm install && pnpm --filter @prb/ui build && pnpm --filter ui-gallery test
&& pnpm lint && pnpm typecheck && pnpm format:check && pnpm --filter @prb/repo-tests test`.
      Expected: PASS. `pnpm turbo run build --filter=ui-gallery` builds.
- [ ] **Step 9: Commit.** `build(ui): package and gallery skeletons, test dependencies`

---

### Task 2: Tokens, styles, fonts and assets

Parallel with Task 3. Owner of all CSS files, `assets/`, `scripts/`, `src/tokens/`, `src/testing/`.

**Files:**

- Create: `packages/ui/src/tokens/tokens-css.ts`, `packages/ui/scripts/generate-tokens.mjs`
- Fill: `packages/ui/src/styles/tokens.css`, `recipes.css`, `additions.css`, `fonts.css`,
  `index.css`
- Create: `packages/ui/assets/fonts/*` (11 files), `packages/ui/assets/logo/wbprb-logo.png`
- Fill: `packages/ui/scripts/copy-assets.mjs`
- Create: `packages/ui/src/testing/contrast.ts`, `reflow.ts`, `axe.ts`, `files.ts`; fill
  `src/testing/index.ts`
- Test: `packages/ui/test/tokens.test.ts`, `styles.test.ts`, `contrast.test.ts`, `fonts.test.ts`,
  `reflow.test.ts`

**Interfaces:**

- Consumes: `docs/design-system/tokens.json`, `docs/design-system/components/bundle.css`,
  `docs/ux/mockups/assets/mockup.css`, `fonts.css` and `fonts/`.
- Produces (`src/tokens/tokens-css.ts`, exported from `@prb/ui/testing`, not from `.`):

  ```ts
  export interface TokensJson {
    /* the shape of docs/design-system/tokens.json */
  }
  export function generateTokensCss(tokens: TokensJson): string;
  /** One line for each difference. Empty array: the CSS agrees with the JSON. Never throws. */
  export function compareTokensCss(tokens: TokensJson, cssText: string): string[];
  ```

  Difference texts: `--primary (light): CSS #3f6c8c, tokens.json #3f6c8d` and
  `--line-soft (light) missing`. Theme names in the text: `light`, `dark`, `contrast`. A plain
  token has no theme in the text: `--control-h: CSS 48px, tokens.json 50px`, `--control-h missing`.

- Produces (`@prb/ui/testing`):

  ```ts
  export function parseCssColor(value: string): [number, number, number]; // '#rrggbb' or 'rgb(r, g, b)'
  export function contrastRatio(fg: string, bg: string): number; // WCAG 2.1
  export const AXE_TAGS: readonly ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
  /** Runs in the browser through page.evaluate. Returns one text for each problem of TC-R1-38-76. */
  export function findReflowProblems(maxWidth: number): string[];
  export const FONT_FILES: readonly string[]; // the 8 WOFF2 names
  export const LICENSE_FILES: readonly string[]; // the 3 license names
  export function assetPath(kind: 'fonts' | 'logo', name: string): string; // absolute path in packages/ui/assets
  export function sha256(file: string): string;
  ```

- Produces: `node packages/ui/scripts/copy-assets.mjs <public dir>` copies the 11 font files to
  `<public dir>/fonts/` and the logo to `<public dir>/logo/wbprb-logo.png`. It deletes other files
  of these 2 folders first. It copies only the names of a fixed list.
- Produces: the class names for all later tasks (see "Class names" below).

**Class names (proposal P4).** Each rule of `mockup.css` moves to `additions.css`.

| Rule of `mockup.css`                                      | In the package                                                                |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `.ux-<name>`                                              | `.rb-<name>` (for example `ux-vsteps` → `rb-vsteps`, `ux-panel` → `rb-panel`) |
| `.cx-<name>`                                              | `.rb-console-<name>` (for example `cx-side` → `rb-console-side`)              |
| `.cx` (class of the root)                                 | `.rb-console`                                                                 |
| `.ux-progress`                                            | `.rb-upload-progress` (`.rb-progress` is a class of `bundle.css`)             |
| `.ux-sub`                                                 | `.rb-brand-sub`                                                               |
| `.ux-bn`                                                  | `.rb-lang-bn`                                                                 |
| `.ux-rule` (the plain line of a panel)                    | `.rb-rule`                                                                    |
| `.is-open` on `.ux-display`, `.rb-nav`, `.cx-side`        | the attribute `[data-open='true']`                                            |
| `.ux-mock`, `.ux-slot`, `.ux-index` and their rules       | not moved                                                                     |
| The comment lines with `Hallmark`                         | not moved                                                                     |
| `@media (max-width: 60rem)` of the console rules (`cx-*`) | `@media (width < 60rem)` (ux §6 "Under 60rem"; TC-R1-38-71; conflict C9)      |
| `margin-top: var(--space-2) !important` of `.ux-verified` | the same rule with a more specific selector and no `!important`               |

New rules of `additions.css` that `mockup.css` does not have:

- `body { margin: 0; background: var(--canvas); }` (TC-R1-38-28 reads the `background-color` of
  `body`).
- `html[data-text-size='90'] { font-size: 90%; }` and `html[data-text-size='120'] { font-size: 120%; }`.
- `.rb-modal-close { margin: 0; }` (recipe correction, TC-R1-38-81).
- `progress.rb-upload-progress` keeps `width: 100%`, a `height` in `rem` and `accent-color:
var(--primary)`.
- `.rb-footer` joins the list of the Bengali small roles (15/24), because TC-R1-38-26 reads the
  small text of the footer (conflict C12).
- `.rb-table-stack` keeps the rules of `ux-table-stack` with `display: block`. The roles are in the
  markup (Task 7).
- Rules for the native dialog: `dialog.rb-modal` with `padding: 0` and a `max-width` that keeps the
  dialog inside the screen at 320 px, and `dialog.rb-modal::backdrop { background: var(--overlay); }`.
- `.rb-banner`, `.rb-badge-neutral` and `.rb-notice-info` have no rule. The base style is their
  style.

- [ ] **Step 1: Write the failing tests.**
  - `tokens.test.ts`: `TC-R1-38-01` (parse the committed `tokens.css`; 48 colour tokens in `:root`,
    `[data-theme='dark']` and `[data-theme='contrast']`; aliases as `var()`; 35 plain tokens; the 2
    shadow tokens for each theme), `TC-R1-38-02` ((a) `generateTokensCss(json)` is equal to the
    committed file byte for byte; (b) the exact one-line result), `TC-R1-38-03` ((a) the empty CSS
    gives 48 × 3 + 35 + 2 × 3 = 185 lines and no throw; (b) exactly the 3 lines of `--line-soft`),
    `TC-R1-38-04` (the 3 font properties with the exact values of the test case; no `--font-hi`; 0
    matches of `Devanagari`, `body-hi`, `:lang(hi)` in all CSS files of `packages/ui`).
  - `styles.test.ts`: `TC-R1-38-05`. The helper `readStyles()` reads `index.css` and puts the 3
    imported files in its place, in the order tokens, recipes, additions. Assert the 5 points of the
    test case. For point (5) assert these declarations: `html[lang='bn'] .rb-root` has `font-size:
1.0625rem` and `line-height: 1.75rem`; the section title rule has `1.5rem` and `2.25rem`; the
    small roles rule has `0.9375rem` and `1.5rem` and names `.rb-footer`; the label rule has
    `font-weight: 700`. Add: no `!important` outside the reduced-motion rule of `recipes.css`; the
    console media query is `(width < 60rem)`.
  - `contrast.test.ts`: `TC-R1-38-06` with `contrastRatio` and the token values of `tokens.json`
    (resolve an alias first). Add 2 checks of the helper: `contrastRatio('#000000', '#ffffff')` is
    `21`, and `contrastRatio('#ffffff', '#ffffff')` is `1`.
  - `fonts.test.ts`: `TC-R1-38-07` (the folder `assets/fonts` has exactly the 11 names; each SHA-256
    is equal to the file of `docs/ux/mockups/assets/fonts/`; the license text; no `devanagari`;
    add: `assets/logo/wbprb-logo.png` has the SHA-256 of
    `docs/design-system/assets/Logos/wbprb-logo.png`; add: `copy-assets.mjs` with a temporary
    folder that holds a file `fonts/old.woff2` gives exactly 11 files in `fonts/` and 1 file in
    `logo/`), `TC-R1-38-08` (8 `@font-face` rules; each `url()` starts with `/fonts/`;
    `font-display: swap`; the 2 Bengali rules have `U+0980-09FE` and `U+20B9`; no `U+0900`).
  - `reflow.test.ts` (jsdom): `TC-R1-38-76 (helper) an empty page has no reflow problem`.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, `generateTokensCss` is not
      defined and the files are empty. Commit:
      `test(red): TC-R1-38-01 to TC-R1-38-08, TC-R1-38-76 (helper)`.
- [ ] **Step 3: Write the tokens.** `generateTokensCss` follows `build.mjs` lines 27 to 72: the font
      families first (`--font-sans` is `"Public Sans", "Noto Sans Bengali", system-ui, sans-serif`;
      `--font-bn` and `--font-mono` from `tokens.json`; no `--font-hi`), then the plain tokens, then
      the colour and shadow tokens of `light` in `:root`, then the blocks `[data-theme='dark']` and
      `[data-theme='contrast']`. The function writes the text in the format that Prettier keeps (2
      spaces, one declaration on each line), so that `pnpm format:check` passes without a second
      step. `scripts/generate-tokens.mjs` imports the built function and writes the file. Run it and
      commit the output.
- [ ] **Step 4: Write the styles.** Copy `bundle.css` to `recipes.css` and format it with Prettier.
      Do not change a rule. Move `mockup.css` to `additions.css` with the table above. Copy
      `docs/ux/mockups/assets/fonts.css` to `fonts.css` and change each `url('fonts/` to
      `url('/fonts/`. `index.css` has 3 `@import` lines in the order tokens, recipes, additions.
- [ ] **Step 5: Copy the assets** (11 font files, the logo) and write `copy-assets.mjs`.
- [ ] **Step 6: Write `src/testing`.** `findReflowProblems` checks the 3 rules of TC-R1-38-76:
      `documentElement.scrollWidth`, the right edge of each visible element outside
      `[role="region"][tabindex="0"]`, and text elements with `overflow: hidden`.
- [ ] **Step 7: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint && pnpm
format:check`. Expected: PASS.
- [ ] **Step 8: Commit.** `feat(ui): tokens CSS from tokens.json, rb styles, self-hosted fonts`

---

### Task 3: Text, rules and primitives

Parallel with Task 2. Owner of `i18n/`, `site-settings.json`, `src/text/`, `src/primitives/`,
`src/fixtures/primitives.tsx`.

**Files:**

- Create: `packages/ui/i18n/en.json`, `i18n/bn.json`, `packages/ui/site-settings.json`
- Create: `packages/ui/src/text/i18n.ts`, `format.ts`, `paths.ts`, `display.ts`,
  `site-settings.ts`; fill `src/text/index.ts`
- Create: `packages/ui/src/primitives/Icon.tsx`, `Button.tsx`, `Identifier.tsx`; fill
  `src/primitives/index.ts`
- Create: `packages/ui/src/fixtures/primitives.tsx` (export `primitiveFixtures: FixtureMap` with
  `button`, `icon`, `motion`, `fonts-sample`)
- Test: `packages/ui/test/i18n.test.ts`, `format.test.ts`, `paths.test.ts`, `display.test.ts`,
  `site-settings.test.ts`, `test/components/Button.test.tsx`, `Icon.test.tsx`,
  `Identifier.test.tsx`

**Interfaces (all exported from `@prb/ui`):**

```ts
// i18n.ts
export type Lang = 'en' | 'bn';
export const LANGS: readonly Lang[]; // ['en', 'bn']
export type MessageKey = keyof typeof import('../../i18n/en.json');
export function t(lang: Lang, key: MessageKey, params?: Readonly<Record<string, string>>): string;
export function checkTranslations(
  en: Readonly<Record<string, string>>,
  bn: Readonly<Record<string, string>>,
): string[];

// format.ts  (time zone Asia/Kolkata; 1 KB = 1,024 bytes; decision D7)
export function toBengaliDigits(text: string): string;
export function formatNumber(n: number, lang?: Lang): string; // RangeError unless an integer >= 0
export function formatMoney(n: number, lang?: Lang): string; // '₹' + formatNumber
export function formatFileSize(bytes: number, lang?: Lang): string; // '90 KB', '৯০ KB'
export function formatDate(date: Date | string, lang?: Lang, style?: 'long' | 'short'): string;
export function formatDateTime(date: Date | string, lang?: Lang): string;
export function daysLeft(now: Date, lastDate: Date): number | null;

// paths.ts
export function safePath(value: string | null | undefined): string;
export function langOfPath(path: string): Lang;
export function languageHref(path: string, target: Lang): string;
export function pageTitle(
  parts: readonly string[],
  options?: { app?: 'portal' | 'console'; error?: boolean },
): string;

// display.ts
export type Theme = 'light' | 'dark' | 'contrast';
export type TextSize = 90 | 100 | 120;
export const THEMES: readonly Theme[];
export const TEXT_SIZES: readonly TextSize[];
export const THEME_COOKIE = 'prb_theme';
export const TEXT_SIZE_COOKIE = 'prb_text_size';
export interface DisplaySettings {
  theme: Theme;
  textSize: TextSize;
}
export function parseDisplaySettings(
  cookies: Readonly<Record<string, string | undefined>>,
): DisplaySettings;
export function htmlDisplayAttributes(d: DisplaySettings): {
  'data-theme'?: 'dark' | 'contrast';
  'data-text-size'?: '90' | '120';
};
export function resolveDisplayPost(
  fields: { theme?: string | null; size?: string | null; returnTo?: string | null },
  options: { secure: boolean },
): { location: string; setCookies: string[] };

// site-settings.ts
export interface SiteSettings {
  address: string;
  addressBn: string;
  helpline: string;
  hours: string;
  email: string;
}
export function loadSiteSettings(raw?: unknown): SiteSettings; // default: site-settings.json

// primitives
export const ICON_NAMES: readonly [
  'check',
  'alert',
  'info',
  'upload',
  'download',
  'close',
  'calendar',
  'clock',
  'file',
  'user',
  'printer',
  'pen',
  'menu',
  'search',
  'lock',
];
export type IconName = (typeof ICON_NAMES)[number];
export function Icon(props: { name: IconName }): ReactElement; // throws Error `Unknown icon: ${name}`
export interface ButtonProps {
  variant: 'primary' | 'secondary' | 'tertiary' | 'danger';
  size?: 'sm';
  block?: boolean;
  href?: string; // with href: an `a` element
  type?: 'button' | 'submit'; // default 'button'
  name?: string;
  value?: string;
  icon?: IconName;
  busy?: boolean;
  busyLabel?: string;
  onClick?: () => void;
  children: ReactNode;
}
export function Button(props: ButtonProps): ReactElement;
export function Identifier(props: { children: string; large?: boolean }): ReactElement; // <span class="rb-id">
```

**Exact rules:**

- `t` replaces each `{name}` with `params.name`. The caller formats a number first
  (`formatNumber(n, lang)`).
- `checkTranslations` result lines: `bn: missing key <key>`, `bn: extra key <key>`,
  `bn: empty value <key>`, `en: empty value <key>`, `bn: no Bengali letter <key>` (a letter of
  U+0980 to U+09FF; not for the 4 keys `shell.textSmaller`, `shell.textNormal`,
  `shell.textLarger`, `shell.languageEnglish`), `bn: placeholder {<name>} missing <key>`.
- `formatNumber`: Indian grouping (the last 3 digits, then groups of 2). `bn` maps each digit to
  `০` to `৯`. `-1`, `NaN` and `1.5` throw `RangeError`.
- `formatFileSize`: `Math.round(bytes / 1024)` and ` KB` below 1,048,576 bytes; from there one
  decimal and ` MB`. The unit stays in Latin letters (mockup p19: `৯৮০ KB`).
- `formatDate`: a string `YYYY-MM-DD` is a calendar date and has no time zone change. A `Date` is
  changed to `Asia/Kolkata` first. `long`: `7 December 2026`. `short`: `15 Jan 2027`. `bn`:
  `৭ ডিসেম্বর ২০২৬`, with the month names `জানুয়ারি`, `ফেব্রুয়ারি`, `মার্চ`, `এপ্রিল`, `মে`, `জুন`,
  `জুলাই`, `আগস্ট`, `সেপ্টেম্বর`, `অক্টোবর`, `নভেম্বর`, `ডিসেম্বর` (the same for `short`).
- `formatDateTime`: `15 January 2027, 11:59 pm`; 12-hour clock, `12:00 am` at midnight, `12:00 pm`
  at noon. `bn`: `১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯` (the form of mockup p19). The word before the time is
  `রাত` for 20:00 to 05:59, `সকাল` for 06:00 to 11:59, `দুপুর` for 12:00 to 15:59, `বিকেল` for 16:00
  to 17:59, `সন্ধ্যা` for 18:00 to 19:59. It is a draft for the Board reviewer (conflict Q7).
- `daysLeft`: `r = lastDate − now` in ms. `r <= 0` or `r > 72 h` → `null`. If not,
  `Math.ceil(r / 24 h)`.
- `safePath`: returns the value only when it starts with one `/`, the second character is not `/`,
  and the value has no `\` and no control character. If not, it returns `/`.
- `langOfPath`: `bn` when `safePath(path)` is `/bn` or starts with `/bn/`, `/bn?` or `/bn#`. If
  not, `en`.
- `languageHref`: `p = safePath(path)`; remove a leading `/bn` only when `langOfPath(p)` is `bn`;
  then for `bn` put `/bn` before the rest (`/` gives `/bn`), for `en` return the rest (an empty
  rest gives `/`). All 7 examples of TC-R1-38-16.
- `pageTitle`: `[...parts, end].join(' – ')` with U+2013; `end` is `WBPRB`, or `WBPRB admin
console` for `app: 'console'`; `error: true` puts `Error: ` first.
- `parseDisplaySettings`: `theme` is the cookie `prb_theme` only when it is exactly `light`, `dark`
  or `contrast`; if not, `light`. `textSize` is the cookie `prb_text_size` only when it is exactly
  the text `90`, `100` or `120`; if not, `100`. No throw.
- `resolveDisplayPost`: `location` is `safePath(returnTo)`. A cookie line is added only for a value
  of the closed list: `prb_theme=<theme>; Path=/; HttpOnly; SameSite=Lax` and
  `prb_text_size=<size>; Path=/; HttpOnly; SameSite=Lax`, each with `; Secure` at the end when
  `options.secure` is true. No `Expires`, no `Max-Age`. The text is written by hand, so that
  `SameSite=Lax` has this exact case.
- `loadSiteSettings`: each of the 5 values must be a string. `address` and `addressBn` must not be
  empty. Errors: `site settings: <name> is required`. The committed `site-settings.json` has
  `address` = `ADDR`, `addressBn` = `T.bn.footAddress` of `build.mjs`, and `helpline`, `hours`,
  `email` = `""` (the Board gives them, owner answer 10).
- `Icon`: `<svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true">` with the shapes of `ICONS`
  of `build.mjs`, written as JSX elements.
- `Button`: classes `rb-btn rb-btn-<variant>`, plus `rb-btn-sm`, `rb-btn-block`. With `busy`:
  `aria-busy="true"`, a `<span class="rb-spinner" aria-hidden="true">`, the text `busyLabel`, no
  `disabled`, and a click does not call `onClick`. The file has no `'use client'` line.

**Translation keys (complete list; the `en` value is given; the `bn` value is the text of `T.bn` of
`build.mjs` where it exists, and a draft of the implementer for the other keys).** The files are
flat JSON objects with dotted keys (`"shell.skip": "Skip to main content"`), in this order.

| Group        | Keys and `en` values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shell.*`    | `skip` Skip to main content · `display` Text size and contrast · `textSize` Text size · `textSmaller` A- · `textNormal` A · `textLarger` A+ · `textSmallerLabel` Smaller text · `textNormalLabel` Normal text size · `textLargerLabel` Larger text · `theme` Colour theme · `themeLight` Standard · `themeDark` Dark · `themeContrast` High contrast · `language` Language · `languageEnglish` English · `languageBengali` বাংলা · `board` West Bengal Police Recruitment Board · `menu` Menu · `navLabel` Main · `logOut` Log out · `logIn` Log in · `signUp` Sign up · `regNo` Reg. no.                                                                                                                                                 |
| `nav.*`      | `dashboard` Dashboard · `adverts` Advertisements · `applications` My applications · `admit` Admit cards · `profile` Profile · `home` Home · `how` How to apply · `faq` FAQs (no key for "Results")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `footer.*`   | `links` Help and contact · `policies` Policies · `helpline` Helpline · `linkHelp` Help and contact · `linkQuery` Raise a query · `linkFaq` FAQs · `linkFeedback` Feedback · `linkSitemap` Sitemap · `policyWebsite` Website policy · `policyPrivacy` Privacy policy · `policyTerms` Terms of use · `policyRefund` Refund and cancellation policy · `policyHyperlink` Hyperlink policy · `policyCopyright` Copyright policy · `policyAccessibility` Accessibility statement · `owned` Content owned by West Bengal Police Recruitment Board · `updated` Last updated {date}                                                                                                                                                                |
| `frame.*`    | `step1` Personal and educational details · `step2` Communication and other details · `step3` Upload photo and signature · `step4` Preview and declaration · `step5` Payment · `completed` Completed · `inProgress` In progress · `notStarted` Not started · `submitted` Submitted · `next` Next: {step} · `lastStep` Last step · `progress` Step {n} of {total}: {step} · `stepOf` Step {n} of {total} · `stepsLabel` Application steps · `breadcrumb` Breadcrumb · `applicationNo` Application no. · `summaryTitle` Your application · `post` Post · `advtNo` Advt. no. · `category` Category · `fee` Fee · `lastDate` Last date: {date} · `helpTitle` Need help? · `helpline` Call the helpline {number}. · `helpLink` Help and contact |
| `field.*`    | `optional` (optional) · `requiredNote` Fields marked \* are required. · `day` Day · `month` Month · `year` Year                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `otp.*`      | `legend` Enter the 6-digit OTP · `sentTo` Sent to {number} · `digit` Digit {n} of {total} · `resend` Resend OTP · `resendIn` Resend OTP in {time}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `upload.*`   | `chooseFile` Choose file · `choosePhoto` Choose photo · `chooseSignature` Choose signature · `replace` Replace · `remove` Remove · `progressLabel` Uploading {title} · `fileLine` {name}, {size} · `uploading` {name}, {size}. Uploading {percent}%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `errsum.*`   | `one` There is a problem · `many` There are {n} problems                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `stepper.*`  | `completed` Completed:                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `review.*`   | `change` Change · `changeSection` Change {section}                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `declare.*`  | `confirm` I have read the statements above and declare that they are true · `lock` After you submit, the application is locked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ack.*`      | `number` Application number · `submitted` Submitted · `sealLabel` Submitted on {date} · `copy` Copy · `download` Download acknowledgement (PDF, {size}) · `print` Print                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `card.*`     | `dayLeft` 1 day left · `daysLeft` {n} days left · `notSubmitted` Not submitted yet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `status.*`   | `draft` Draft · `paymentPending` Payment pending · `submitted` Submitted · `underScrutiny` Under scrutiny · `admitCardIssued` Admit card issued · `qualified` Qualified · `notQualified` Not qualified · `absent` Absent · `selected` Selected · `rejected` Rejected (no key for "Withdrawn")                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `table.*`    | `new` New                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `modal.*`    | `close` Close                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `eligible.*` | `meets` Meets the rule · `fails` Does not meet the rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `home.*`     | `title` WBPRB Recruitment Portal · `lead` Recruitment portal of the West Bengal Police Recruitment Board.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `error.*`    | `notFoundTitle` Page not found · `notFoundBody` We cannot find this page. Check the address, or go to the home page. · `home` Go to the home page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Fixed `bn` values that the tests read: the values of `T.bn` (for example `shell.skip`
`মূল বিষয়বস্তুতে যান`, `shell.display` `লেখার আকার ও কনট্রাস্ট`, `shell.textSmallerLabel` `লেখা ছোট করুন`,
`shell.textNormalLabel` `স্বাভাবিক আকার`, `shell.textLargerLabel` `লেখা বড় করুন`, `shell.theme`
`রঙের থিম`, `shell.themeLight` `সাধারণ`, `shell.themeDark` `গাঢ়`, `shell.themeContrast`
`উচ্চ কনট্রাস্ট`, `shell.language` `ভাষা`, `shell.board` `পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ`, `shell.logOut`
`লগ আউট`, `shell.regNo` `নিবন্ধন নং`, the `nav.*`, the 5 links and the 7 policies of `T.bn`,
`footer.updated` `শেষ হালনাগাদ {date}`). `shell.languageEnglish` is `English` and
`shell.textSmaller`, `shell.textNormal`, `shell.textLarger` are `A-`, `A`, `A+` in both files.
`shell.languageBengali` is `বাংলা` in both files. The `bn` value of `home.title` and of each other
key has no Latin letter (TC-R1-38-26).

- [ ] **Step 1: Write the failing tests.**
  - `i18n.test.ts`: `TC-R1-38-11` ((a) to (d); `(d)` lists the folder: exactly `en.json` and
    `bn.json`), `TC-R1-38-12` (each `en` word and each `bn` word of the test case under its key; no
    key and no value with `Results` or `ফলাফল`; no value with `Click here`), `TC-R1-38-13` (the
    `frame.*` keys; the same placeholders in `bn`). Add: `t('en', 'frame.next', { step: 'Payment' })`
    is `Next: Payment`.
  - `format.test.ts`: `TC-R1-38-14`, `TC-R1-38-15` (each value of the test cases), and
    `TC-R1-38-59 (daysLeft)` with the 5 clock values.
  - `paths.test.ts`: `TC-R1-38-16` (the 7 `languageHref` examples and the 4 `pageTitle` examples).
    Add `safePath`: `'/\\evil'`, `'https://evil.example/'`, `'javascript:alert(1)'`, `null` → `/`.
  - `Identifier.test.tsx`: `TC-R1-38-16 (rb-id)`: `<div lang="bn"><Identifier>` with
    `WBPRB/CON/26/0041273` renders `<span class="rb-id">WBPRB/CON/26/0041273</span>`, with no
    character of U+09E6 to U+09EF.
  - `display.test.ts`: `TC-R1-38-19` (each cookie set of the test case), and `TC-R1-38-30 (rules)`:
    `({theme:'contrast', returnTo:'/bn'}, {secure:false})` → `location` `/bn` and exactly
    `['prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax']`; the same call 2 times gives equal
    results; `returnTo` `https://evil.example/` and `//evil.example/x` → `/`; `({theme:'<script>',
size:'150'})` → `setCookies` `[]`; `secure: true` ends each line with `; Secure`;
    `htmlDisplayAttributes({theme:'light', textSize:100})` is `{}`.
  - `site-settings.test.ts`: `TC-R1-38-23 (b)` (no `address` → `Error` `site settings: address is
required`). Add: the committed file loads; `helpline` `""` is accepted.
  - `Button.test.tsx` (jsdom): `TC-R1-38-44`. `Icon.test.tsx`: `TC-R1-38-67`.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, the modules do not exist.
      Commit: `test(red): TC-R1-38-11 to -16, -19, -23 (b), -30 (rules), -44, -59 (daysLeft), -67`.
- [ ] **Step 3: Write the code** with the signatures and the rules above. Write the fixtures:
      `button` (4 variants, `sm`, a link, a busy button), `icon` (the 15 icons, each before its
      name), `motion` (a busy `Button`, 3 `rb-skeleton` rows, a primary button), `fonts-sample` (the
      6 texts of TC-R1-38-10).
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint && pnpm --filter
@prb/ui typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): translation files, formatters, display rules, icon and button`

---

### Task 4: Portal shell

After Tasks 2 and 3. Parallel with Tasks 5, 6, 7. Owner of `src/shell/` and
`src/fixtures/shell.tsx`.

**Files:**

- Create: `packages/ui/src/shell/routes.ts`, `UtilityBar.tsx`, `MenuButton.tsx`,
  `PortalHeader.tsx`, `PortalFooter.tsx`, `PortalShell.tsx`; fill `src/shell/index.ts`
- Create: `packages/ui/src/fixtures/shell.tsx` (export `shellFixtures`: `utility-bar`,
  `portal-header`, `portal-footer`, `menu-button`, `portal-shell`, `links`)
- Test: `packages/ui/test/shell.test.tsx`, `packages/ui/test/shell.events.test.tsx` (jsdom)

**Interfaces:**

- Consumes (Task 3): `Lang`, `t`, `languageHref`, `formatDate`, `Theme`, `TextSize`,
  `DisplaySettings`, `SiteSettings`, `Icon`, `Identifier`.
- Produces:

  ```ts
  export type PolicySlug =
    'website' | 'privacy' | 'terms' | 'refund' | 'hyperlink' | 'copyright' | 'accessibility';
  export const PORTAL_ROUTES: {
    home: '/';
    adverts: '/advertisements';
    how: '/help#how';
    faq: '/help#faq';
    dashboard: '/dashboard';
    applications: '/applications';
    admit: '/admit-cards';
    profile: '/profile';
    logIn: '/log-in';
    signUp: '/sign-up';
    logOut: '/log-out';
    help: '/help';
    query: '/help#query';
    feedback: '/help#feedback';
    sitemap: '/sitemap';
    policy: (slug: PolicySlug) => string; // '/policies/<slug>'
  };
  export type PortalNavKey =
    'home' | 'adverts' | 'how' | 'faq' | 'dashboard' | 'applications' | 'admit' | 'profile';
  export type DisplayChange = { theme: Theme } | { textSize: TextSize };

  export function UtilityBar(props: {
    lang: Lang;
    path: string;
    theme: Theme;
    textSize: TextSize;
    languages?: boolean; // default true; false in the console
    displayAction?: string; // default '/display'
    onDisplayChange?: (change: DisplayChange) => void;
  }): ReactElement; // 'use client'
  export function MenuButton(props: {
    lang: Lang;
    controls: string;
    open: boolean;
    onToggle: () => void;
  }): ReactElement;
  export function PortalHeader(props: {
    lang: Lang;
    user?: { name: string; registrationNo: string };
    currentNav?: PortalNavKey;
    flow?: boolean;
    utility?: ReactNode;
  }): ReactElement; // 'use client'
  export function PortalFooter(props: {
    lang: Lang;
    settings: SiteSettings;
    lastUpdated: string;
  }): ReactElement;
  export function PortalShell(props: {
    lang: Lang;
    path: string;
    display: DisplaySettings;
    settings: SiteSettings;
    lastUpdated: string;
    user?: { name: string; registrationNo: string };
    currentNav?: PortalNavKey;
    flow?: boolean;
    onDisplayChange?: (change: DisplayChange) => void;
    children: ReactNode;
  }): ReactElement;
  ```

**Markup (from `utilityBar`, `brand`, `portalHeader`, `portalFooter` of `build.mjs`):**

- `PortalShell`: `<div class="rb-root">` › `PortalHeader` (with `utility={<UtilityBar/>}`) ›
  `<main id="main" class="rb-page" tabindex="-1">{children}</main>` › `PortalFooter`.
- `PortalHeader`: `<header class="rb-banner">{utility}<div class="rb-header"><div
class="rb-header-in">` brand, user block, `MenuButton` `</div></div></header>` then
  `<nav class="rb-nav" id={id} aria-label={t('shell.navLabel')} data-open="true|false"><div
class="rb-nav-in">` links. The component keeps the open state. `Escape` closes the menu and puts
  the focus on the `Menu` button. With `flow`: no user block, no `MenuButton`, no `nav`.
- `MenuButton`: `<button type="button" class="rb-btn rb-btn-secondary rb-btn-sm rb-menu-btn"
aria-expanded aria-controls>` with the menu icon before the text `shell.menu`.
- Brand: one `<a class="rb-brand" href={languageHref('/', lang)}>` with `<span
class="rb-logo-plate"><img class="rb-logo" src="/logo/wbprb-logo.png" alt="" width="51"
height="48"></span>`, the name `shell.board` of `lang`, and the sub-name (`rb-brand-name-bn
rb-brand-sub`) of the other language with its `lang` attribute.
- Signed out: 2 links `rb-btn rb-btn-secondary rb-btn-sm` (`Log in`, `Sign up`); nav `home`,
  `adverts`, `how`, `faq`. Signed in: the name, `shell.regNo` and `<Identifier>`, the link `Log
out`; nav `dashboard`, `adverts`, `applications`, `admit`, `profile`. Each `href` is
  `languageHref(PORTAL_ROUTES.<key>, lang)`.
- `UtilityBar`: `<div class="rb-utility"><div class="rb-utility-in">` › `<a href="#main">` ›
  `<div class="rb-utility-group">` › the toggle `<button type="button" class="rb-display-toggle"
aria-expanded aria-controls={id}>` › `<form class="rb-display" id={id} method="post"
action={displayAction} data-open>` with `<input type="hidden" name="returnTo" value={path}>` and 2
  groups (`<span class="rb-utility-set" role="group" aria-label>`): text size with the visible text
  and 3 `<button type="submit" name="size" value="90|100|120" aria-pressed aria-label>`; colour
  theme with 3 `<button type="submit" name="theme" value="light|dark|contrast" aria-pressed>` ›
  the language group (when `languages` is not false) with 2 `a` elements: `English` (`lang="en"
hreflang="en"`, `href={languageHref(path, 'en')}`) and `বাংলা` (`lang="bn" hreflang="bn"
class="rb-lang-bn"`), the current one with `aria-current="true"`. With `onDisplayChange`: a click
  calls `preventDefault()`, calls `onDisplayChange` with the value, and sets the pressed state in
  the component. Without it, the browser submits the form.
- `PortalFooter`: `<footer class="rb-footer">` with `rb-footer-in` (3 `div` with an `h2` each) and
  `rb-footer-base`. The address is `settings.address` for `en` and `settings.addressBn` for `bn`.
  The helpline line (`{footer.helpline}: {settings.helpline}`) shows only when `settings.helpline`
  is not empty (conflict Q3). `footer.updated` gets `formatDate(lastUpdated, lang, 'long')`.

- [ ] **Step 1: Write the failing tests.**
  - `shell.test.tsx`: `TC-R1-38-17`, `TC-R1-38-18`, `TC-R1-38-20` ((a) and (b)), `TC-R1-38-21`
    ((a) and (b)), `TC-R1-38-22` ((a) and (b); settings = `TEST_SETTINGS` with `ADDR`),
    `TC-R1-38-23 (a)` (no `Helpline` text; none of `number from the Board`, `XXXX`, `0000`) and
    `(c)` (the 200 characters are all in the markup), `TC-R1-38-42`. Add to `TC-R1-38-17`: the 6
    display buttons have `type="submit"`, the form has `method="post"`, `action="/display"` and a
    hidden `returnTo` with the value `/`.
  - `shell.events.test.tsx`: `TC-R1-38-24`, the 6 steps, with `fireEvent.click` and
    `fireEvent.keyDown(document, { key: 'Escape' })`. Add: without `onDisplayChange`, a click on
    `A+` does not call `preventDefault` (the `submit` event of the form fires).
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, `UtilityBar` is not exported.
      Commit: `test(red): TC-R1-38-17, -18, -20 to -24, -42`.
- [ ] **Step 3: Write the components and the fixtures.** `portal-shell` reads `params.signedIn`
      (`1` → the user of `S`). `portal-footer` reads `params.helpline` (`long` → 200 characters).
      `links` is a `PortalShell` with the 3 button links and the plain link of TC-R1-38-77. The 3
      fixtures `portal-shell`, `portal-header` and `links` have `fullPage: true`.
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): portal shell with display settings, language links and phone menu`

---

### Task 5: Form-step frame

After Tasks 2 and 3. Parallel with Tasks 4, 6, 7. Owner of `src/frame/` and
`src/fixtures/frame.tsx`.

**Files:**

- Create: `packages/ui/src/frame/FormStepFrame.tsx`; fill `src/frame/index.ts`
- Create: `packages/ui/src/fixtures/frame.tsx` (export `frameFixtures`: `form-step-frame`)
- Test: `packages/ui/test/form-step-frame.test.tsx`

**Interfaces:**

- Consumes (Task 3): `t`, `formatNumber`, `formatMoney`, `formatDateTime`, `Icon`, `Identifier`,
  `SiteSettings`, `languageHref`. The default of `helpHref` is the text `'/help'` in this file, so
  that the task does not wait for `PORTAL_ROUTES` of Task 4.
- Produces:

  ```ts
  export const FORM_STEP_KEYS: readonly [
    'frame.step1',
    'frame.step2',
    'frame.step3',
    'frame.step4',
    'frame.step5',
  ];
  export function FormStepFrame(props: {
    lang: Lang;
    current: number; // 1 to 5; if not: RangeError 'current step must be 1 to 5'
    locked?: boolean; // true with current !== 5: RangeError 'a locked application is on step 5'
    currentState?: string; // empty or not given: frame.inProgress
    stepHrefs: readonly string[]; // 5 hrefs
    title: string;
    breadcrumb: readonly { label: string; href?: string }[]; // the last item is the current page
    applicationNo?: string;
    summary: { post: string; advtNo: string; category: string; fee: number; lastDate: Date };
    help?: string;
    helpHref?: string; // default '/help', through languageHref
    settings: SiteSettings;
    children?: ReactNode;
  }): ReactElement; // no hook, no 'use client'
  ```

**Markup (from `formFrame` of `build.mjs`, with the `rb-*` names of Task 2):**
`<nav aria-label={frame.breadcrumb}><ol class="rb-breadcrumb">` › `<div class="rb-apphead"><h1>` and
`<p class="rb-pagehead-meta">{frame.applicationNo} <Identifier>` › `<div class="rb-app">` with
(1) `<nav class="rb-vsteps-wrap" aria-label={frame.stepsLabel}><ol class="rb-vsteps">` and 5 `li`
(`data-state`, `rb-vstep-mark` with `aria-hidden="true"`, `rb-vstep-text`, `rb-vstep-state`);
(2) `<div class="rb-app-main">` with `<div class="rb-mstep"><p><strong>{frame.progress}</strong>
<span>{frame.next | frame.lastStep}</span></p><progress max="5" value={current}
aria-label={frame.stepOf}>` and `{children}`; (3) `<aside class="rb-aside"
aria-label={frame.summaryTitle}>` with 2 `section.rb-panel.rb-panel-tight`.

- A done step that is not locked: the check icon, `<a href={stepHrefs[i]}>` and `frame.completed`.
- A done step that is locked: the lock icon, the name as plain text and `frame.submitted`.
- The numbers of the visible text (`{n}`, `{total}`, the mark of a step) go through
  `formatNumber(n, lang)`. The attributes `max` and `value` of `progress` stay ASCII.
- The fee is `formatMoney(summary.fee, lang)`. The last date is `formatDateTime(summary.lastDate,
lang)` inside `frame.lastDate`, after the clock icon, in `<p class="rb-deadline">`.
- The sentence `frame.helpline` shows only when `settings.helpline` is not empty.

- [ ] **Step 1: Write the failing tests** in `form-step-frame.test.tsx`: `TC-R1-38-33`,
      `TC-R1-38-34` ((a), (b), (c)), `TC-R1-38-35` ((a) to (e), with the 2 exact messages),
      `TC-R1-38-36` (0 `a` in the steps `nav`; the lock icon is the shape of `ICONS.lock`; no match
      of `/withdraw|delete|প্রত্যাহার/i`), `TC-R1-38-37` ((a) to (d)), `TC-R1-38-38` (settings =
      `TEST_SETTINGS`; breadcrumb `Dashboard`, `Constable 2026`, `Application`), `TC-R1-38-39`
      (Review Focus line 4: `মহিলা কনস্টেবল` is in the `dl` without a change; the fee is `₹১৭০`; the
      progress line has `২` and `৫` and no ASCII digit; the application number stays Latin). Each
      test also asserts that the markup has no ` style="`.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, `FormStepFrame` is not
      exported. Commit: `test(red): TC-R1-38-33 to TC-R1-38-39`.
- [ ] **Step 3: Write the component and the fixture.** The fixture reads `params.current` (1 to 5,
      default 2) and `params.locked` (`1`). Its child is a panel with the classes `rb-panel`,
      `rb-panel-body` and `rb-panel-foot`, a back link (`rb-btn rb-btn-tertiary rb-back`) and a
      button `Save and continue` (`rb-btn rb-btn-primary`). Task 9 changes the child to
      `FormSection`.
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): form-step frame with 5 steps, lock state and summary`

---

### Task 6: Form fields

After Tasks 2 and 3. Parallel with Tasks 4, 5, 7. Owner of `src/form/` and `src/fixtures/form.tsx`.

**Files:**

- Create in `packages/ui/src/form/`: `TextField.tsx`, `SelectField.tsx`, `ChoiceGroup.tsx`,
  `DateOfBirth.tsx`, `OtpInput.tsx`, `FileUpload.tsx`, `FormSection.tsx`, `ErrorSummary.tsx`; fill
  `index.ts`
- Create: `packages/ui/src/fixtures/form.tsx` (export `formFixtures`: `text-field`,
  `select-field`, `choice-group`, `date-of-birth`, `otp-input`, `file-upload`, `form-section`,
  `error-summary`, `form-fields`)
- Test: `packages/ui/test/components/TextField.test.tsx`, `SelectField.test.tsx`,
  `ChoiceGroup.test.tsx`, `DateOfBirth.test.tsx`, `OtpInput.test.tsx`,
  `OtpInput.events.test.tsx` (jsdom), `FileUpload.test.tsx`, `FormSection.test.tsx`,
  `ErrorSummary.test.tsx` (jsdom)

**Interfaces:** the reference markup of each component is its `preview.html` and `README.md` in
`docs/design-system/components/<Name>/`, with the corrections below. Each component takes
`lang?: Lang` (default `'en'`).

```ts
export function TextField(props: {
  id: string;
  label: string;
  lang?: Lang;
  hint?: string;
  error?: string;
  prefix?: string;
  suffix?: string;
  required?: boolean;
  width?: 'xs' | 'sm' | 'md';
  name?: string;
  type?: 'text' | 'email' | 'tel' | 'password';
  autoComplete?: string;
  inputMode?: 'numeric' | 'text' | 'email' | 'tel';
  maxLength?: number;
  defaultValue?: string;
  readOnly?: boolean;
}): ReactElement;
export function SelectField(props: {
  id: string;
  label: string;
  lang?: Lang;
  hint?: string;
  error?: string;
  required?: boolean;
  name?: string;
  placeholder?: string;
  options: readonly { value: string; label: string }[];
  defaultValue?: string;
}): ReactElement;
export function ChoiceGroup(props: {
  type: 'radio' | 'checkbox';
  name: string;
  legend: string;
  lang?: Lang;
  hint?: string;
  error?: string;
  required?: boolean;
  inline?: boolean;
  options: readonly { value: string; label: string; hint?: string }[];
  defaultValues?: readonly string[]; // default: none (never a pre-selected category)
}): ReactElement;
export function DateOfBirth(props: {
  id: string;
  legend: string;
  lang?: Lang;
  name?: string;
  ageText?: string;
  error?: string;
  invalidPart?: 'day' | 'month' | 'year';
  required?: boolean;
  defaultValue?: { day: string; month: string; year: string };
}): ReactElement;
/** No prop `code`, `value` or `defaultValue`: a code never comes from the server (design §16). */
export function OtpInput(props: {
  sentTo: string;
  lang?: Lang;
  name?: string;
  error?: string;
  resendAfter?: number; // seconds
  resendToken?: string | number; // the host changes it after each new code
  onComplete?: (code: string) => void;
  onResend?: () => void;
}): ReactElement; // 'use client'
export function FileUpload(props: {
  kind: 'photo' | 'signature' | 'document';
  title: string;
  lang?: Lang;
  spec?: readonly string[];
  accept: string;
  required?: boolean;
  name?: string;
  state: 'empty' | 'dragover' | 'uploading' | 'done' | 'error';
  file?: { name: string; size: number };
  progress?: number; // 0 to 100; if not: RangeError 'progress must be 0 to 100'
  error?: string;
  onChoose?: (file: File) => void;
  onRemove?: () => void;
}): ReactElement;
export function FormSection(props: {
  title: string;
  lang?: Lang;
  id?: string;
  lead?: string;
  status?: string;
  backHref?: string;
  backLabel?: string;
  primaryLabel?: string;
  children?: ReactNode;
}): ReactElement;
export function ErrorSummary(props: {
  lang?: Lang;
  errors: readonly { field: string; message: string }[];
}): ReactElement | null; // 'use client'
```

**Exact rules:**

- Ids: the hint is `<id>-hint`, the error is `<id>-error`. `aria-describedby` has the hint first,
  then the error. The error is `<p class="rb-error-msg" id>` with the alert icon, after the control.
- Required: the `required` attribute and `<span class="rb-req" aria-hidden="true">*</span>`. Not
  required: the label ends with `<span class="rb-optional">` and `field.optional`.
- `SelectField`: a native `select`; with `placeholder`, the first `option` has `value=""`, and the
  `select` has `defaultValue=""` when no `defaultValue` is given.
- `DateOfBirth`: 3 inputs `type="text"`, `inputmode="numeric"`, `autocomplete` `bday-day`,
  `bday-month`, `bday-year`, ids `<id>-day`, `<id>-month`, `<id>-year`. No `type="date"`.
- `OtpInput`: `fieldset` with the `legend` `otp.legend` and `otp.sentTo`; 6 inputs in
  `<div class="rb-otp">`, each with `inputmode="numeric"`, `maxlength="1"` and `aria-label`
  `otp.digit`; only input 1 has `autocomplete="one-time-code"`. A digit moves the focus forward.
  `Backspace` in an empty box moves the focus back. A paste with only digits and spaces keeps the
  digits: with 6 or more digits it fills the 6 boxes with the first 6, puts the focus on box 6 and
  calls `onComplete`; with 1 to 5 digits it fills from box 1 and puts the focus on the next empty
  box. A paste with another character, or an empty paste, changes nothing. With `error`: each
  input has `aria-invalid="true"` and the message is under the boxes. The resend control is a
  `button` `rb-btn rb-btn-tertiary`: `otp.resendIn` with `m:ss` and `disabled` while the count is
  above 0, then `otp.resend`. After the first click, later clicks do not call `onResend` and the
  button has `aria-busy="true"`, until `resendAfter` or `resendToken` changes. The countdown has no
  class `rb-id`.
- `FileUpload`: `<div class="rb-upload" data-state>`. `empty` and `error`: `<label class="rb-btn
rb-btn-secondary rb-btn-sm">` with the upload icon, the text (`upload.choosePhoto`,
  `upload.chooseSignature` or `upload.chooseFile` by `kind`) and `<input type="file" accept
class="rb-sr">`. `uploading`: `<p class="rb-upload-file">` with `upload.uploading` and `<progress
class="rb-upload-progress" max="100" value aria-label={upload.progressLabel}>`. `done`:
  `upload.fileLine`, the label button with `upload.replace`, and a `button` `rb-btn rb-btn-tertiary
rb-btn-sm` with `upload.remove`. The size is `formatFileSize`. There is no element
  `.rb-progress > span`.
- `FormSection`: `<section class="rb-panel" aria-labelledby>` › `rb-panel-head rb-panel-head-row`
  with the `h2` and, when `status` is given, `<p class="rb-saved" role="status">` with the check
  icon › `<hr class="rb-stitch">` › `rb-panel-body` with `<p class="rb-small rb-muted
rb-req-note">` (`field.requiredNote`) and the children › `rb-panel-foot` with the back link (`a`
  `rb-btn rb-btn-tertiary rb-back`) first and one `<button type="submit" class="rb-btn
rb-btn-primary">`.
- `ErrorSummary`: 0 errors → `null`. If not: `<div class="rb-errsum" role="alert" tabindex="-1">`
  with an `h2` (`errsum.one`, or `errsum.many` with `formatNumber(n, lang)`) and a list of `<a
href="#<field>">`. It takes the focus after the mount. A click on a link puts the focus on the
  element with that id.

- [ ] **Step 1: Write the failing tests**: `TC-R1-38-45` to `TC-R1-38-54`, one file for each
      component. `TC-R1-38-49` has a type test: `// @ts-expect-error` on `<OtpInput sentTo="x"
code="123456" />`, on `value` and on `defaultValue`. `TC-R1-38-50` uses `fireEvent.input`,
      `fireEvent.keyDown` and `fireEvent.paste` with `clipboardData: { getData: () => '482913' }`.
      `TC-R1-38-51` uses `vi.useFakeTimers()`. `TC-R1-38-52` renders the 5 states and the 4
      boundary values. `TC-R1-38-54` uses `document.activeElement`.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, the components are not
      exported. Commit: `test(red): TC-R1-38-45 to TC-R1-38-54`.
- [ ] **Step 3: Write the components and the fixtures.** `otp-input` reads `params.error` (`1`).
      `file-upload` reads `params.state`; with no `state` it shows the 5 states. `form-fields` has
      one `TextField`, one `SelectField`, one radio group, one checkbox group, one `DateOfBirth`,
      one `OtpInput` and 2 buttons (`rb-btn`, `rb-btn-sm`).
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): form fields, OTP input, file upload, form section, error summary`

---

### Task 7: Content components

After Tasks 2 and 3. Parallel with Tasks 4, 5, 6. Owner of `src/content/` and
`src/fixtures/content.tsx`.

**Files:**

- Create in `packages/ui/src/content/`: `PageHeader.tsx`, `ApplicationStepper.tsx`,
  `ReviewList.tsx`, `Declaration.tsx`, `AcknowledgementSlip.tsx`, `VacancyCard.tsx`,
  `ApplicationCard.tsx`, `StatusBadge.tsx`, `RecruitmentStages.tsx`, `DataTable.tsx`, `Notice.tsx`,
  `Modal.tsx`, `EmptyState.tsx`, `EligibilityList.tsx`; fill `index.ts`
- Create: `packages/ui/src/fixtures/content.tsx` (export `contentFixtures`: `page-header`,
  `application-stepper`, `review-list`, `declaration`, `acknowledgement-slip`, `vacancy-card`,
  `application-card`, `status-badge`, `recruitment-stages`, `data-table`, `data-table-stack`,
  `notice`, `modal`, `empty-state`, `eligibility-list`)
- Test: `packages/ui/test/components/<Name>.test.tsx` for each of the 14 (jsdom for
  `AcknowledgementSlip` and `Modal`)

**Interfaces:** the reference markup is `docs/design-system/components/<Name>/preview.html`, with
the owner decisions and the rules below.

```ts
export function PageHeader(props: {
  title: string;
  meta?: string;
  lead?: string;
  actions?: readonly {
    label: string;
    href: string;
    variant: 'primary' | 'secondary' | 'tertiary';
  }[];
}): ReactElement; // 2 primary actions: Error 'PageHeader: at most one primary action'
export function ApplicationStepper(props: {
  label: string;
  steps: readonly string[];
  current: number;
  hrefs?: readonly string[];
  lang?: Lang;
}): ReactElement;
export function ReviewList(props: {
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  changeHref?: string;
  locked?: boolean;
  lang?: Lang;
}): ReactElement;
export function Declaration(props: {
  title: string;
  statements: readonly string[];
  submitLabel: string;
  lang?: Lang;
  name?: string;
  place?: ReactNode;
}): ReactElement;
export function AcknowledgementSlip(props: {
  lang?: Lang;
  applicationNo: string;
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  submittedOn: Date | string;
  pdf: { href: string; size: number };
  next?: ReactNode;
}): ReactElement; // 'use client'
export function VacancyCard(props: {
  lang?: Lang;
  title: string;
  meta: string;
  facts: readonly { label: string; value: string }[];
  lastDate: Date;
  now: Date;
  actions?: ReactNode;
}): ReactElement;
export const STATUSES: readonly [
  'Draft',
  'Payment pending',
  'Submitted',
  'Under scrutiny',
  'Admit card issued',
  'Qualified',
  'Not qualified',
  'Absent',
  'Selected',
  'Rejected',
];
export type Status = (typeof STATUSES)[number];
export function StatusBadge(props: { status: Status; lang?: Lang }): ReactElement; // Error `Unknown status: ${status}`
export function ApplicationCard(props: {
  lang?: Lang;
  post: string;
  applicationNo?: string;
  status: Status;
  next?: string;
  action?: { label: string; href: string };
}): ReactElement;
export function RecruitmentStages(props: {
  lang?: Lang;
  stages: readonly {
    title: string;
    state: 'done' | 'current' | 'upcoming' | 'failed';
    meta?: readonly string[];
    badge?: Status;
  }[];
}): ReactElement;
export function isNew(publishedAt: Date, now: Date): boolean; // true when now − publishedAt < 7 days
export function NewMark(props: { lang?: Lang }): ReactElement; // <span class="rb-new">
export function DataTable(props: {
  caption: string;
  columns: readonly { key: string; label: string; numeric?: boolean }[];
  rows: readonly Readonly<Record<string, ReactNode>>[];
  stackOnPhone?: boolean;
}): ReactElement;
export function Notice(props: {
  tone: 'info' | 'success' | 'warning' | 'danger' | 'deadline';
  title?: string;
  announce?: boolean;
  children: ReactNode;
}): ReactElement;
export function Modal(props: {
  open: boolean;
  title: string;
  lang?: Lang;
  children: ReactNode;
  safeAction: { label: string; onClick: () => void };
  otherAction?: { label: string; href: string };
  onClose: () => void;
}): ReactElement; // 'use client'
export function EmptyState(props: {
  title: string;
  body: string;
  action?: { label: string; href: string };
}): ReactElement;
export function EligibilityList(props: {
  lang?: Lang;
  rows: readonly { rule: string; result: 'meets' | 'fails'; value: string }[];
}): ReactElement | null;
```

**Exact rules:**

- `StatusBadge`: `<span class="rb-badge rb-badge-<tone>">` with the word of `status.*` in `lang`
  and no other element. Tones: `Draft` `neutral`, `Payment pending` `warning`, `Submitted` `info`,
  `Under scrutiny` `info`, `Admit card issued` `brand`, `Qualified` `success`, `Not qualified`
  `danger`, `Absent` `neutral`, `Selected` `success`, `Rejected` `danger`. A status outside
  `STATUSES` (also `Withdrawn` and the empty text) throws. There is no status `Withdrawn` (owner
  decision 3).
- `ApplicationStepper`: `<ol class="rb-stepper" aria-label>`; a done step with an `href` is a link
  with `<span class="rb-sr">{stepper.completed} </span>` before the name; the compact line
  `<p class="rb-stepper-compact"><strong>{name of the current step}</strong>{frame.stepOf}</p>`.
- `ReviewList`: `<section class="rb-review">`; the head has the `h2` and, when `changeHref` is
  given and `locked` is not true, `<a class="rb-btn rb-btn-tertiary rb-btn-sm" href
aria-label={review.changeSection}>` with the text `review.change`. `{section}` is the title with a
  lower-case first letter for `en`, and the title without a change for `bn`.
- `Declaration`: `<section class="rb-declare">` with the `h2`, the `ol`, `{place}`, one checkbox
  (`rb-choice`, not checked, `required`), `<p class="rb-inline-warning">` with the lock icon and
  `declare.lock`, then `<button type="submit" class="rb-btn rb-btn-primary">`. No `.rb-notice`.
- `AcknowledgementSlip`: `rb-ack` with `rb-ack-brand` (the logo `<img class="rb-logo rb-logo-sm"
src="/logo/wbprb-logo.png" alt="" width="43" height="40">` in `rb-logo-plate`), `<p
class="rb-ack-number"><small>{ack.number}</small><span class="rb-id">`, the seal `<svg
class="rb-seal" role="img" aria-label={ack.sealLabel with formatDate}>` with the visible text
  `ack.submitted`, and `<div class="rb-actions rb-no-print">` with the download link (`ack.download`
  with `formatFileSize`), a `Print` button (`window.print()`) and a `Copy` button
  (`navigator.clipboard.writeText(applicationNo)`).
- `VacancyCard`: `rb-card` with an `h3`, `rb-card-meta` after the `h3`, `<dl class="rb-facts">`,
  and `<p class="rb-deadline">` with the clock icon, `frame.lastDate` with `formatDateTime`, and,
  when `daysLeft(now, lastDate)` is not `null`, `card.dayLeft` (for 1) or `card.daysLeft`.
- `ApplicationCard`: an `h3`, the `Identifier` or `card.notSubmitted`, the `StatusBadge`,
  `<div class="rb-next">`, and the action as one `rb-btn rb-btn-primary` link. The statuses `Not
qualified`, `Selected`, `Rejected` and `Absent` show no action.
- `RecruitmentStages`: `<ol class="rb-stages">`; the list stops after the first `failed` stage; a
  done stage has `<span class="rb-sr">{stepper.completed} </span>`; the current stage has
  `aria-current="step"`; `rb-stage-dot` has `aria-hidden="true"`.
- `DataTable`: `<div class="rb-table-wrap" role="region" tabindex="0" aria-label={caption}>` ›
  `<table class="rb-table">` with a `caption` and `th scope="col"`. With `stackOnPhone`: the class
  `rb-table-stack`, `role="table"` on the `table`, `role="rowgroup"` on `thead` and `tbody`,
  `role="row"` on each `tr`, `role="columnheader"` on each `th`, `role="cell"` and `data-label` on
  each `td`.
- `Notice`: `<div class="rb-notice rb-notice-<tone>">` for each of the 5 tones. The icon comes
  first: `info` for `info`, `check` for `success`, `alert` for `warning` and `danger`, `clock` for
  `deadline`. With `announce`: `role="alert"` for `danger` and `role="status"` for the 4 other
  tones. Without `announce`: no `role`.
- `Modal`: `<dialog class="rb-modal" aria-labelledby>`. An effect calls `showModal()` when `open`
  becomes true and `close()` when it becomes false. The `cancel` and `close` events call `onClose`.
  The safe action is `<button class="rb-btn rb-btn-primary" autofocus>`. The close button is
  `<button type="button" class="rb-modal-close" aria-label={modal.close}>` with the close icon. The
  browser returns the focus to the opener when the dialog closes.
- `EligibilityList`: 0 rows → `null`. If not, a `dl` with, for each row, a `dt` and a `dd` with
  `<span class="rb-rule-ok">` (check icon, `eligible.meets`) or `<span class="rb-rule-no">` (alert
  icon, `eligible.fails`), then the value. No `.rb-badge`.

- [ ] **Step 1: Write the failing tests**: `TC-R1-38-43`, `TC-R1-38-55` to `TC-R1-38-64`,
      `TC-R1-38-66`, `TC-R1-38-73`, one file for each component. `TC-R1-38-58` mocks
      `navigator.clipboard.writeText`. `TC-R1-38-59` renders at the 5 clock values. `TC-R1-38-62`
      uses the 7 Constable stages with `Physical Measurement Test (PMT)` and `Physical Efficiency
Test (PET)` as titles. `TC-R1-38-63 (c)` uses `isNew` and `NewMark`. Add `TC-R1-38-65 (unit) the
modal is a native dialog with a labelled title and a Close button` in `Modal.test.tsx` (fact F10).
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, the components are not
      exported. Commit: `test(red): TC-R1-38-43, -55 to -64, -65 (unit), -66, -73`.
- [ ] **Step 3: Write the components and the fixtures.** `modal` is a client fixture with the
      button `Show session warning`, the title `Your session ends in 2 minutes`, the safe action
      `Stay logged in` and the other action `Log out`. `data-table-stack` is the admit card table
      of mockup p18 (the 5 columns and the cell `Barrackpore Police Lines`). `recruitment-stages`
      has a stage with a title, 2 meta lines and the badge `Qualified`.
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): application, dashboard and feedback components`

---

### Task 8: Console shell and figure row

After Task 4. Can run at the same time as Tasks 5, 6, 7. Owner of `src/console/` and
`src/fixtures/console.tsx`.

**Files:**

- Create in `packages/ui/src/console/`: `text.ts`, `ConsoleShell.tsx`, `ConsoleSideNav.tsx`,
  `DriveSwitch.tsx`, `FigureRow.tsx`; fill `index.ts`
- Create: `packages/ui/src/fixtures/console.tsx` (export `consoleFixtures`: `console-shell`,
  `figure-row`)
- Test: `packages/ui/test/console.test.tsx`, `console.events.test.tsx` (jsdom)

**Interfaces:**

- Consumes (Task 4): `UtilityBar`, `MenuButton`, `DisplayChange`. Consumes (Task 3):
  `DisplaySettings`, `formatNumber`, `t` (only for the 2 names of the Board in the brand).
- Produces:

  ```ts
  export const CONSOLE_FUNCTIONS: readonly [
    { key: 'dashboard'; label: 'Dashboard'; href: '/dashboard' },
    { key: 'drives'; label: 'Drive configuration'; href: '/drives' },
    { key: 'seats'; label: 'Seat matrix'; href: '/seat-matrix' },
    { key: 'helpdesk'; label: 'Helpdesk search'; href: '/helpdesk' },
    { key: 'payments'; label: 'Payment reconciliation'; href: '/payments' },
    { key: 'duplicates'; label: 'Duplicate check'; href: '/duplicates' },
    { key: 'templates'; label: 'Templates'; href: '/templates' },
    { key: 'staff'; label: 'Staff accounts'; href: '/staff' },
    { key: 'audit'; label: 'Audit log'; href: '/audit-log' },
  ];
  export type ConsoleFunctionKey = (typeof CONSOLE_FUNCTIONS)[number]['key'];
  export function ConsoleShell(props: {
    path: string;
    display: DisplaySettings;
    staff?: { name: string; role: string }; // not given: the signed-out form
    drives?: readonly { id: string; name: string }[];
    currentDrive?: string;
    items?: readonly string[]; // a key outside the list: Error `Unknown console function: ${key}`
    current?: ConsoleFunctionKey;
    onDriveChange?: (driveId: string) => void;
    onDisplayChange?: (change: DisplayChange) => void;
    children: ReactNode;
  }): ReactElement; // 'use client'
  export function ConsoleSideNav(props: {
    id: string;
    open: boolean;
    items: readonly ConsoleFunctionKey[];
    current?: ConsoleFunctionKey;
  }): ReactElement;
  export function DriveSwitch(props: {
    drives: readonly { id: string; name: string }[];
    current?: string;
    onChange?: (driveId: string) => void;
  }): ReactElement;
  export function FigureRow(props: {
    items: readonly { label: string; count: number; today: number }[];
  }): ReactElement; // a count or a today value that is not an integer >= 0: RangeError
  ```

**Markup (from `consoleShell` of `build.mjs`):** the root is `<div class="rb-root rb-console">`. The
utility bar is `<UtilityBar lang="en" languages={false} …>`. Signed in: the header has the brand
with `<span class="rb-console-appname">Admin console</span>`, `DriveSwitch` (`<div
class="rb-console-drive"><label class="rb-label rb-small" for>Drive</label><select class="rb-select
rb-console-select" id>`), the staff block (name, role, the link `Sign out` to `/sign-out`), the
`MenuButton` (not when `items` is empty); then `<div class="rb-console-layout">` with `<nav
class="rb-console-side" id aria-label="Console" data-open>` (the `ul`, not when `items` is empty,
and the note `You see only the functions of your role.`) and `<main id="main"
class="rb-console-main" tabindex="-1">`; then the footer with `West Bengal Police Recruitment Board:
admin console` and `Every action is written to the audit log`. Signed out (no `staff`): the header
with the brand only, `<main id="main" class="rb-page rb-narrow" tabindex="-1">`, the footer with
`For staff of the Board only`; no `nav`, no `select`, no `Sign out`. `FigureRow` is `<dl
class="rb-console-stats">` with, for each item, `<div><dt>{label}</dt><dd>{formatNumber(count)}
<small>+{formatNumber(today)} today</small></dd></div>`.

- [ ] **Step 1: Write the failing tests** in `console.test.tsx`: `TC-R1-38-68` (the markup part),
      `TC-R1-38-69` ((a), (b), (c)), `TC-R1-38-72`. In `console.events.test.tsx`: `TC-R1-38-68
(drive)`: `fireEvent.change` of the `select` to `d-kp-si-26` calls `onDriveChange('d-kp-si-26')`
      1 time. Add `TC-R1-38-70 (unit)`: `ConsoleShell` without `staff` has no `nav`, no `select`,
      none of the 9 labels of `CONSOLE9`, no `Sign out`, and has `For staff of the Board only`.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`. Expected: FAIL, `ConsoleShell` is not exported.
      Commit: `test(red): TC-R1-38-68, -69, -70 (unit), -72`.
- [ ] **Step 3: Write the components and the fixtures** (`console-shell` with `S` and `CONSOLE9`,
      `fullPage: true`; `params.signedOut` `1` gives the signed-out form).
- [ ] **Step 4: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/ui lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(ui): console shell with side navigation and drive switch, figure row`

---

### Task 9: Fixture index, static rules and the gallery tests

After Tasks 4 to 8. Parallel with Tasks 10 and 11. Owner of `src/fixtures/index.ts`,
`test/static-rules.test.ts`, `apps/ui-gallery/e2e/`, `packages/ui/README.md`.

**Files:**

- Modify: `packages/ui/src/fixtures/index.ts`, `packages/ui/src/fixtures/frame.tsx` (the child
  becomes `FormSection`)
- Create: `packages/ui/README.md`
- Create: `packages/ui/test/static-rules.test.ts`
- Create: `apps/ui-gallery/e2e/components.spec.ts`, `form-step-frame.spec.ts`, `a11y.spec.ts`,
  `contrast.spec.ts`, `apps/ui-gallery/e2e/helpers.ts`
- Modify: `apps/ui-gallery/app/page.tsx` (a list of links to the fixtures)

**Interfaces:**

- Consumes: the 6 fixture maps of Tasks 3 to 8; `@prb/ui/testing` (Task 2).
- Produces: `export const fixtures: FixtureMap` = the 6 maps in one object (37 names: 4 + 6 + 1 +
  9 + 15 + 2). A name that is in 2 maps makes the module throw `Error` `Duplicate fixture: <name>`.

- [ ] **Step 1: Write the failing tests.**
  - `static-rules.test.ts`:
    - `TC-R1-38-82`: render each fixture with `lang` `en` (and `bn` for the shell, the frame and
      the form fixtures) and each state parameter that this plan names; no markup has ` style="`.
      Read `packages/ui/src/**/*.tsx`: 0 matches of `style={`, `dangerouslySetInnerHTML`, `<style`
      and `.style.`.
    - `TC-R1-38-85`: the files of `packages/ui` (`src`, CSS, `i18n`, `README.md`,
      `site-settings.json`) and of `apps/portal/app`, `apps/console/app`, without the 3 license
      files: 0 matches of the 7 texts of the test case; each `http://` or `https://` URL is
      `http://www.w3.org/2000/svg`; 0 matches of `sitekey`, `recaptcha`, `api_key`.
    - `TC-R1-38-87`: no export name of `@prb/ui` matches `/withdraw/i`; no `en.json` value matches
      it; no `bn.json` value has `প্রত্যাহার`; no source file has `Withdraw application` or
      `Withdrawn`; `STATUSES` has no `Withdrawn`. (The test file writes the 2 forbidden texts in 2
      parts, so that it does not find itself.)
    - `TC-R1-38-89 (package)`: the name is `@prb/ui`; the dependencies and the imports have none of
      the 7 packages; the sources have no `fetch(`, `XMLHttpRequest`, `ExamID`, `examId`. Add: each
      of the 23 component names and the 9 new part names of proposal P2 is an export of `@prb/ui`.
    - These tests can pass at once, because the code exists. Then record that in the commit
      message, and show for each rule that the test fails when a file breaks the rule (add the bad
      line, see the failure, remove the line).
  - `apps/ui-gallery/e2e/helpers.ts`: `open(page, fixture, { lang, theme, size, params })`,
    `runAxe(page)` (`new AxeBuilder({ page }).withTags([...AXE_TAGS])`), `bgOf(locator)` (the first
    background colour that is not transparent, on the element or an ancestor).
  - `components.spec.ts`: `TC-R1-38-10` (Review Focus line 4; `G/fonts-sample?lang=bn`; the Chrome
    DevTools Protocol `CSS.getPlatformFontsForNode`; each font response has status 200 from the
    origin of `G`), `TC-R1-38-31 (b)` (`G/portal-shell?signedIn=1` at 390 × 844), `TC-R1-38-65`
    (`G/modal`), `TC-R1-38-71` (`G/console-shell` at 1280, 960 and 959 px), `TC-R1-38-79`
    (`G/motion` with `reducedMotion`), `TC-R1-38-80` (`G/form-fields`, `G/portal-shell`,
    `G/otp-input`), `TC-R1-38-81` (the 5 fixtures of the test case).
  - `form-step-frame.spec.ts`: `TC-R1-38-40`, `TC-R1-38-41`.
  - `a11y.spec.ts`: `TC-R1-38-74` (each name of `fixtures`; the 3 themes; 1280 × 800 and 320 ×
    640; `lang` `en`, and `bn` for the names of `shellFixtures`, `frameFixtures` and
    `formFixtures`; `form-step-frame` with `current` 1, 2, 5 and 5 locked; the failure text has the
    fixture, the theme, the width and the rule), `TC-R1-38-76 (gallery)` (the 8 fixtures of the
    test case at 320 px and `size=120`, with `findReflowProblems(320)`), `TC-R1-38-78 (gallery)`
    (`G/form-fields`), `TC-R1-38-83 (gallery)` (each fixture: 0 console messages with `Content
Security Policy`, and 0 elements with a `style` attribute), `TC-R1-38-84 (gallery)`
    (`G/form-step-frame?current=2`).
  - `contrast.spec.ts`: `TC-R1-38-77 (gallery)` (`G/links`, the 3 themes, with `contrastRatio`).
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test`, then `pnpm turbo run build --filter=ui-gallery
&& pnpm --filter ui-gallery test:e2e`. Expected: the e2e tests FAIL, because `fixtures` is empty
      and each fixture URL gives `404`. Commit: `test(red): TC-R1-38-10, -31 (b), -40, -41, -65,
-71, -74, -76 to -85 (gallery and package parts), -87, -89 (package)`.
- [ ] **Step 3: Write the fixture index** and change the child of `form-step-frame` to a
      `FormSection` with `backHref` and `primaryLabel` `Save and continue`. Write
      `packages/ui/README.md`: what the package holds, the order of the style sheets, the owner
      decisions (no Hindi, no withdraw, no third-party font; the danger button has no use now), how
      to make `tokens.css` again (`node packages/ui/scripts/generate-tokens.mjs`), the 2 files that
      the Bengali reader of the Board checks. The README has no URL of a font service.
- [ ] **Step 4: Repair each failure.** A CSS failure goes to the lead agent, who changes
      `additions.css` with a test in `styles.test.ts` (rule of "Task order"). A component failure
      gets a failing unit test first, then the repair.
- [ ] **Step 5: Run** `pnpm --filter @prb/ui test && pnpm turbo run build --filter=ui-gallery &&
pnpm --filter ui-gallery test:e2e && pnpm --filter ui-gallery test`. Expected: PASS, 0 axe
      violations. If the gallery e2e run takes more than 10 minutes, set `fullyParallel: true` in
      `apps/ui-gallery/playwright.config.ts`.
- [ ] **Step 6: Commit.** `test(ui): gallery fixtures with axe, reflow, contrast and CSP checks`

---

### Task 10: `apps/portal`

After Tasks 4 to 8. Parallel with Tasks 9 and 11. Owner of all files of `apps/portal` except
`package.json`, `turbo.json` and `Dockerfile`.

**Files:**

- Modify: `apps/portal/proxy.ts`, `app/layout.tsx`, `app/page.tsx`, `vitest.config.ts` (coverage
  `include` gets `lib/**/*.ts`)
- Create: `apps/portal/lib/shell-context.ts`, `app/home-content.tsx`, `app/bn/page.tsx`,
  `app/not-found.tsx`, `app/display/route.ts`
- Test: `apps/portal/test/shell-context.test.ts`, `test/display.test.ts`,
  `test/ui-boundary.test.ts`, `apps/portal/e2e/shell.spec.ts`, `display.spec.ts`, `fonts.spec.ts`,
  `a11y.spec.ts`, `e2e/helpers.ts`

**Interfaces:**

- Consumes: `PortalShell`, `PageHeader`, `parseDisplaySettings`, `htmlDisplayAttributes`,
  `resolveDisplayPost`, `langOfPath`, `safePath`, `loadSiteSettings`, `t`, `languageHref` of
  `@prb/ui`; `AXE_TAGS`, `contrastRatio`, `findReflowProblems`, `FONT_FILES`, `LICENSE_FILES`,
  `assetPath`, `sha256` of `@prb/ui/testing`.
- Produces:
  - `proxy.ts` sets the request header `x-prb-path` to `request.nextUrl.pathname +
request.nextUrl.search` (with `requestHeaders.set`, so that a value from the browser is always
    replaced). The function `buildCsp` does not change.
  - `lib/shell-context.ts`:

    ```ts
    export interface ShellContext {
      lang: Lang;
      path: string;
      display: DisplaySettings;
    }
    export function readShellContext(
      header: (name: string) => string | null,
      cookie: (name: string) => string | undefined,
    ): ShellContext; // path = safePath(header('x-prb-path')); lang = langOfPath(path)
    ```

  - `app/layout.tsx`: imports `@prb/ui/styles.css` and `@prb/ui/fonts.css`; keeps `dynamic =
'force-dynamic'`; reads `await headers()` and `await cookies()`; renders `<html lang={lang}
{...htmlDisplayAttributes(display)}>` (the attributes in the order `lang`, `data-theme`,
    `data-text-size`) and `<body><PortalShell lang path display settings={loadSiteSettings()}
lastUpdated="2026-12-07" currentNav="home">{children}</PortalShell></body>`. `generateMetadata`
    gives the title `t(lang, 'home.title')` (for `/` it is exactly `WBPRB Recruitment Portal`,
    decision D9).
  - `app/page.tsx` and `app/bn/page.tsx` render `<HomeContent lang>`: a `PageHeader` with the title
    `home.title` and the lead `home.lead`. The real home page (p01) comes in R1-13.
  - `app/not-found.tsx`: an `h1` `error.notFoundTitle`, the text `error.notFoundBody` and a link
    `error.home`, in the language of the path.
  - `POST /display` (`app/display/route.ts`, export `POST` only): reads the form fields `theme`,
    `size`, `returnTo`; calls `resolveDisplayPost(fields, { secure: process.env.NODE_ENV ===
'production' })`; returns `new Response(null, { status: 303 })` with `Location` and one
    `Set-Cookie` header for each line. A body that is not a form gives `303` to `/` with no cookie.
    No response has a body.

- [ ] **Step 1: Write the failing unit tests.**
  - `shell-context.test.ts`: `TC-R1-38-29 (proxy)`: `proxy(new
NextRequest('http://localhost/bn/profile?tab=2', { headers: { 'x-prb-path': '/evil' } }))` gives
    the response header `x-middleware-request-x-prb-path` = `/bn/profile?tab=2` (fact F2).
    `TC-R1-38-29 (context)`: `/bn/profile?tab=2` with the cookies `contrast` and `120` →
    `{ lang: 'bn', path: '/bn/profile?tab=2', display: { theme: 'contrast', textSize: 120 } }`; no
    header → `en`, `/`; the header `//evil.example/x` → `/`; the cookies `hindi` and `150` →
    `light`, `100`; `/hi` → `en`.
  - `display.test.ts`: `TC-R1-38-30 (route)`: call `POST` with a `Request` for each of the 5 bodies
    of the test case; assert the status `303`, `Location`, and the `Set-Cookie` lines (with
    `vi.stubEnv('NODE_ENV', 'production')`: `; Secure` at the end); a JSON body → `303`, `/`, no
    cookie; the route module exports no `GET`.
  - `ui-boundary.test.ts`: `TC-R1-38-89 (portal)`: `package.json` has `"@prb/ui": "workspace:*"`;
    `app/layout.tsx` imports `@prb/ui/styles.css`; no `.css` file of `apps/portal` (without
    `.next`, `node_modules`, `public`) has `--primary:` or another token name of `tokens.json`, or
    a selector with `.rb-`; no source file imports `@prb/ui/fixtures`; no source file has `fetch(`.
- [ ] **Step 2: Write the failing e2e tests.**
  - `shell.spec.ts`: `TC-R1-38-25`, `TC-R1-38-26` (Review Focus line 4: the text nodes of `/bn`),
    `TC-R1-38-31 (a)`, `TC-R1-38-32 (portal)` (`/no-such-page`: status `404`, the skip link, the
    footer, none of the 5 technical texts, 0 axe violations), `TC-R1-38-86 (portal)` (2 language
    links; 0 `hreflang="hi"`; 0 characters of U+0900 to U+097F; no `Noto Sans Devanagari`;
    `GET /hi` and `GET /hi/` give `404`).
  - `display.spec.ts`: `TC-R1-38-27`, `TC-R1-38-28`, `TC-R1-38-29` ((a), (b), (c) with
    `javaScriptEnabled: false`), `TC-R1-38-30` (the 7 steps, with `maxRedirects: 0`; step (6)
    `GET /display` → `405`, fact F1).
  - `fonts.spec.ts`: `TC-R1-38-09 (portal)` (the 11 files with status, `content-type` and SHA-256
    against `assetPath`; the 3 requests that give `404`), `TC-R1-38-84 (portal)`.
  - `a11y.spec.ts`: `TC-R1-38-75 (portal)` (`/` and `/bn`, 3 themes, 2 widths, the menu open and
    the display settings open at 320 px), `TC-R1-38-76 (portal)`, `TC-R1-38-77 (portal)` (the
    footer and utility links), `TC-R1-38-78 (portal)`, `TC-R1-38-83 (portal)` (after the clicks on
    `Menu` at 390 px, `A+`, `High contrast` and `বাংলা`: 0 CSP messages, 0 elements with `style`;
    the CSP header has the 3 directives and no `'unsafe-inline'`), `TC-R1-38-88 (portal)` (for each
    theme, set with the cookie `prb_theme`: the 48 colour properties and `--font-sans` on `html`
    are equal to the values of `docs/design-system/tokens.json`, with each alias resolved; the
    `font-family` of `body` starts with `"Public Sans"`; the file of `Public Sans` 400 loads from
    the origin of the app).
- [ ] **Step 3: Run** `pnpm --filter portal test`, then `pnpm turbo run build --filter=portal &&
pnpm --filter portal test:e2e`. Expected: FAIL, `readShellContext` and the route do not exist,
      and the page has no shell. `TC-R1-01-35` still passes. Commit: `test(red): TC-R1-38-09
(portal), -25 to -32, -75 to -78, -83, -84, -86, -88, -89 (portal parts)`.
- [ ] **Step 4: Check the facts F1, F2, F6 and F7.** If F6 is false, stop (conflict C11).
- [ ] **Step 5: Write the code** (proxy line, `lib/shell-context.ts`, layout, pages, not-found,
      route).
- [ ] **Step 6: Run** `pnpm --filter portal test && pnpm --filter portal lint && pnpm --filter
portal typecheck && pnpm turbo run build --filter=portal && pnpm --filter portal test:e2e`.
      Expected: PASS, with `TC-R1-01-33`, `TC-R1-01-34` and `TC-R1-01-35`.
- [ ] **Step 7: Commit.** `feat(portal): shell from @prb/ui, Bengali at /bn, display settings route`

---

### Task 11: `apps/console`

After Tasks 4 to 8. Parallel with Tasks 9 and 10. Owner of all files of `apps/console` except
`package.json`, `turbo.json` and `Dockerfile`.

**Files:**

- Modify: `apps/console/proxy.ts`, `app/layout.tsx`, `app/page.tsx`, `vitest.config.ts`
- Create: `apps/console/lib/shell-context.ts`, `app/not-found.tsx`, `app/display/route.ts`
- Test: `apps/console/test/shell-context.test.ts`, `test/display.test.ts`,
  `test/ui-boundary.test.ts`, `apps/console/e2e/shell.spec.ts`, `fonts.spec.ts`, `e2e/helpers.ts`

**Interfaces:**

- Consumes: `ConsoleShell`, `parseDisplaySettings`, `htmlDisplayAttributes`, `resolveDisplayPost`,
  `safePath` of `@prb/ui`; the helpers of `@prb/ui/testing`.
- Produces: the same `x-prb-path` header in `proxy.ts`; `readShellContext(header, cookie): { path:
string; display: DisplaySettings }` (no language: the console is English only); the layout with
  `<html lang="en" …>` and `<ConsoleShell path display>{children}</ConsoleShell>` with no `staff`,
  no `drives` and no `items` (R1-07 and R1-24 give them after the server checks the login and the
  role); the title `WBPRB Admin Console` (decision D9); the page with the `h1` `WBPRB Admin Console`
  and the text of the current page; `app/not-found.tsx` (English); `POST /display` as in Task 10.

- [ ] **Step 1: Write the failing unit tests**: `TC-R1-38-29 (console context)` (as Task 10,
      without the language), `TC-R1-38-30 (console route)` (the 5 bodies; no `GET` export),
      `TC-R1-38-89 (console)` (as Task 10).
- [ ] **Step 2: Write the failing e2e tests.**
  - `shell.spec.ts`: `TC-R1-38-70` (no login: the brand with `Admin console`, the skip link, `Text
size`, `Colour theme`, the footer `For staff of the Board only`; no `nav` `Console`, no `select`
    `Drive`, no drive name, no staff name, no `Sign out`, no language group, no link with a label
    of `CONSOLE9`; 0 axe violations), `TC-R1-38-32 (console)`, `TC-R1-38-75 (console)`,
    `TC-R1-38-76 (console)`, `TC-R1-38-83 (console)`, `TC-R1-38-86 (console)` (no `Language` group;
    0 `hreflang="hi"`; no Devanagari character or font), `TC-R1-38-88 (console)` (the same expected
    table as Task 10).
  - `fonts.spec.ts`: `TC-R1-38-09 (console)`, `TC-R1-38-84 (console)`.
- [ ] **Step 3: Run** `pnpm --filter console test`, then `pnpm turbo run build --filter=console &&
pnpm --filter console test:e2e`. Expected: FAIL, the modules do not exist and the page has no
      shell. Commit: `test(red): TC-R1-38-09 (console), -29 (console context), -30 (console route),
-32, -70, -75, -76, -83, -84, -86, -88, -89 (console parts)`.
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run** `pnpm --filter console test && pnpm --filter console lint && pnpm --filter
console typecheck && pnpm turbo run build --filter=console && pnpm --filter console test:e2e`.
      Expected: PASS, with `TC-R1-01-35` of the console.
- [ ] **Step 6: Commit.** `feat(console): console shell from @prb/ui in the signed-out form`

---

### Task 12: Images, documents, item gate, draft pull request

After Tasks 9, 10 and 11. One agent.

**Files:**

- Modify: `packages/repo-tests/src/images.test.ts`, `apps/portal/Dockerfile`,
  `apps/console/Dockerfile`
- Modify: `README.md` (sections "Layout", "Commands", "Settings")
- Modify: `ROADMAP.md` (the R1-38 row only)

- [ ] **Step 1: Write the failing image test** in `images.test.ts`: `TC-R1-38-09 (image) the portal
and console images hold the 11 font files and the logo`. For the apps `portal` and `console` of
      `imageApps()`: `ls apps/<app>/public/fonts | wc -l` is `11`, and
      `apps/<app>/public/logo/wbprb-logo.png` exists. Other apps are left out by a filter of the
      list, not by `it.skip`.
- [ ] **Step 2: Run** `docker build -f apps/portal/Dockerfile -t prb-portal-portal:local .` (with a
      probe `.env`, as the header of `images.test.ts` says) and `IMAGES=portal pnpm --filter
@prb/repo-tests test:images`. Expected: FAIL, the folder `public` is not in the image. Commit:
      `test(red): TC-R1-38-09 (image)`.
- [ ] **Step 3: Change the 2 Dockerfiles.** Add after the line that copies `.next/static`:
      `COPY --from=build /repo/apps/<app>/public ./apps/<app>/public`. Check fact F8: start the
      image and `GET /fonts/public-sans-latin-400-normal.woff2` gives `200`.
- [ ] **Step 4: Run** the image build and `IMAGES=portal,console pnpm --filter @prb/repo-tests
test:images`. Expected: PASS. Commit: `fix(docker): font files and logo in the web images`.
- [ ] **Step 5: Update `README.md`.** "Layout": `packages/ui` and `apps/ui-gallery` (test only, no
      image). "Commands": the gallery (`pnpm --filter ui-gallery dev`, port 3103), the e2e commands
      of the 3 apps, `node packages/ui/scripts/generate-tokens.mjs`. "Settings":
      `packages/ui/site-settings.json` (the Board gives the helpline, the hours and the e-mail), the
      2 session cookies `prb_theme` and `prb_text_size`, the 2 translation files for the Bengali
      reader of the Board. Commit: `docs: UI package, gallery and display settings`.
- [ ] **Step 6: Run all checks.** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test &&
pnpm turbo run build --filter=portal --filter=console --filter=ui-gallery && pnpm --filter portal
--filter console --filter ui-gallery test:e2e`. Expected: PASS, no skipped test, line coverage of
      `@prb/ui`, `portal`, `console` and `ui-gallery` 80 % or more. Check that each ID from
      `TC-R1-38-01` to `TC-R1-38-89` is in a test name.
- [ ] **Step 7: Run the item gate.** `item-gate` with `{ itemId: 'R1-38', base: 'main',
specSections: ['§11.1', '§11.2', '§20', '§14', '§16'] }`. Give the reviewers
      `docs/ux/README.md` and `docs/design-system/OWNER-DECISIONS.md` as more sources. Repair each
      confirmed "important" finding with a failing test first. Run the gate again until `passed` is
      `true`.
- [ ] **Step 8: Roadmap and draft pull request.** In `ROADMAP.md` change only the R1-38 row: the
      state `review`, the plan cell with `[UX design](docs/ux/README.md)` and `[item
plan](docs/superpowers/plans/items/R1-38-ui-foundation.md)`, the PR cell with #21 and the new
      pull request. Push the branch `claude/ui-foundation-179668741931837`. Open a **draft** pull
      request with the template. Put the gate result, the list "Design conflicts" and the open
      owner questions in it. Do not merge.

---

## Not in this item

- The screens p01 to p25 and c01 to c03 as pages. They come with R1-06, R1-12 to R1-17, R1-18,
  R1-23, R1-24 and R1-25. This item gives their parts.
- The pages behind the links of the shell (`/help`, `/policies/...`, `/log-in`, `/sign-up`,
  `/log-out`, `/advertisements`, the console functions). They give `404` until their items.
- The session warning (p21) as a behaviour: R1-06. This item gives `Modal`.
- The server checks of the staff login and role: R1-07 and R1-24.
- Checks of an uploaded file, and the crop: R1-15.
- ESLint plugins for React and for accessibility. The checks of this item are axe-core in a real
  browser and the static rules of TC-R1-38-82.

---

## Design conflicts

No conflict stops the plan. The lead agent takes each point to the project owner. Until the owner
answers, the plan uses the proposal.

**Owner questions of the test-case file**

| No. | Source and decision                                                                                                                                  | Problem                                                                                                                                                                                     | Proposal (used by the plan)                                                                                                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q1  | ux §13 answer 9: "The console has no language switch". Approved mockups c02 and c03 show the switch.                                                 | The generator puts one utility bar on all mockups, so the approved screens and the owner answer do not agree.                                                                               | Follow owner answer 9: the console has no `Language` group (TC-R1-38-68, -70, -86). The brand keeps the Bengali name of the Board under the English name.                                                                                        |
| Q2  | `Accessibility.md`: "The stepper's step names stay in the page for screen readers on phones". Approved `mockup.css` hides the step list under 60rem. | A hidden list with links that can get the focus breaks WCAG 2.4.7. A list with `display: none` breaks no rule: the progress line names the step, the count and the next step for each user. | Follow the approved mockup (TC-R1-38-40): the list has `display: none` under 60rem. If the owner wants all step names on a phone, add a "Show all steps" control in a later change, with its own test cases.                                     |
| Q3  | PortalShell README: "never placeholder numbers". Mockups show the slot "number from the Board". Owner answer 10: the Board gives the numbers.        | The Board did not give the helpline.                                                                                                                                                        | No helpline line in the footer, and no helpline sentence in the form-step frame, while `helpline` is empty in `site-settings.json` (TC-R1-38-23). The link "Help and contact" stays.                                                             |
| Q4  | StatusBadge README has the status `Withdrawn`. Owner decision 3: no withdraw.                                                                        | A status that no flow can set.                                                                                                                                                              | `StatusBadge` has 10 statuses and throws for `Withdrawn` (TC-R1-38-61, -87).                                                                                                                                                                     |
| Q5  | Button README: danger "for 'Withdraw application' only". Owner decision 3.                                                                           | The danger style has no use in the screens.                                                                                                                                                 | Keep the variant `danger` (the class is in `bundle.css`, and TC-R1-38-05 keeps each class), with no default label and no use in this item. The README of the package says that a new use needs an owner decision. The owner can remove it later. |
| Q6  | `Accessibility.md`: "The choice and the text size are remembered for the session". Proposal P6.                                                      | The design does not say where the state is.                                                                                                                                                 | 2 session cookies (`prb_theme`, `prb_text_size`), `HttpOnly`, `SameSite=Lax`, with closed values and no personal data, set by `POST /display`. The first paint has the correct theme, and the controls work without JavaScript. See also C10.    |
| Q7  | ux §13 answer 3: a Bengali reader of the Board checks the translation file. `build.mjs` has Bengali text for the shell only.                         | The form-step frame, the component messages, the time words (`রাত`, `সকাল`) and the home text need Bengali text now.                                                                        | Task 3 writes a draft for each key. The tests check only that each value has Bengali letters and the same placeholders. The Board reviewer checks `packages/ui/i18n/bn.json` and `addressBn` of `site-settings.json` before go-live.             |
| Q8  | OtpInput README: "Enter the 6-digit code", "Get a new code". ux §5.3 (confirmed by the owner on 2026-12-08): "Enter the 6-digit OTP", "Resend OTP".  | 2 sets of words.                                                                                                                                                                            | Use the words of ux §5.3 (TC-R1-38-49, -51).                                                                                                                                                                                                     |

**Conflicts that the planner found**

| No. | Source and decision                                                                                                                                                                                         | Problem                                                                                                                                                      | Proposal (used by the plan)                                                                                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C9  | ux §6: "Under 60rem (960 px) the side navigation goes behind a Menu button". Approved `mockup.css`: `@media (max-width: 60rem)`.                                                                            | `max-width: 60rem` is also true at exactly 960 px. TC-R1-38-71 expects the side navigation at 960 px.                                                        | The console rules use `@media (width < 60rem)`. The result differs from the mockup only at exactly 960 px.                                                                                                                                                 |
| C10 | Proposal P6: "With JavaScript, a client part updates the page at once and posts the same values".                                                                                                           | The cookies are `HttpOnly` (TC-R1-38-30), and TC-R1-38-89 forbids `fetch(` in the sources. A script cannot set the cookie and cannot post without `fetch`.   | The controls are submit buttons. The page loads again after `303` (decision D4). `onDisplayChange` stays as an optional prop (TC-R1-38-24). If the owner wants a change without a page load, the test cases TC-R1-38-30 and TC-R1-38-89 must change first. |
| C11 | TC-R1-38-30: the cookie has `Secure` when `NODE_ENV=production`. The e2e tests use `next start` on `http://127.0.0.1`.                                                                                      | The planner did not check that Chromium stores a `Secure` cookie from `http://127.0.0.1` (fact F6). If it does not, TC-R1-38-27 and TC-R1-38-28 cannot pass. | Task 10 checks F6 before the code. If F6 is false, the implementer stops and the lead agent asks the owner. The plan does not weaken the cookie on its own.                                                                                                |
| C12 | ux §8: the small roles are "hints, card details, badges, small buttons, tables". TC-R1-38-26: the small text of the footer is 15/24.                                                                        | The approved `mockup.css` does not make the footer text larger on Bengali pages.                                                                             | Add `.rb-footer` to the Bengali small roles (15/24). Bengali conjuncts need the space in the footer too. The footer of p19 becomes a little higher.                                                                                                        |
| C13 | The test-case file ("Shared values") names `@testing-library/user-event`. The lead agent gave no checked version of it.                                                                                     | A dependency that is not checked against the 7-day rule.                                                                                                     | Use `fireEvent` of `@testing-library/react` (decision D3). The lead agent changes the sentence of the test-case file, or checks a version and approves the package.                                                                                        |
| C14 | Mockup p21 draws the session warning as `<div role="alertdialog">`. Modal README and TC-R1-38-65: the native `dialog`.                                                                                      | 2 forms of the same part.                                                                                                                                    | Use the native `dialog` with `showModal()` (focus trap and `Escape` from the browser).                                                                                                                                                                     |
| C15 | Design-system README: "The theme toggle ... switches `data-theme` ... between `light` and `contrast`; Dark follows `prefers-color-scheme` only if the Board wants it". ux §13 answer 5: "Dark as a button". | The README and the owner answer do not agree.                                                                                                                | Follow owner answer 5: 3 buttons. The package does not read `prefers-color-scheme`.                                                                                                                                                                        |
| C16 | Design §20 leaves the UI component library to the builder. The planner could not read the Next.js 16 documentation.                                                                                         | 10 framework facts are not checked (table "Facts to check before the code").                                                                                 | Each implementer checks the facts of the task first. A false fact goes to the lead agent before more code.                                                                                                                                                 |
