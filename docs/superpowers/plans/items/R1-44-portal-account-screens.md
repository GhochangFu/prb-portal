# R1-44 Portal Account Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the candidate the screens for registration (mobile OTP, email OTP, password), log-in, log-out, password reset with OTP, and the change of the mobile number or the email ID with 2 OTPs, in English and Bengali, on the R1-06 API.

**Architecture:** The pages are in `apps/portal`. Each page is a server page that checks the session and a client component that holds the flow state in memory only. The browser calls the candidate group `C` and the OTP service `O` on the origin of the portal through 1 client file (`lib/account-api.client.ts`). The browser checks use the rule code of `@prb/accounts` where it is safe for a browser, and small portal copies with parity tests where it is not. The texts are in 2 portal files (English and Bengali). The R1-06 API does not change. No database migration.

**Tech Stack:** TypeScript, Next.js 16 (App Router), React 19, `@prb/ui`, Vitest with Testing Library (jsdom), Playwright with axe.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7 and §11.1 (items 1 and 2). Also §14, §16, §16.1, §17.1, §18. UX: `docs/ux/README.md` §5, §5.1, §7, §8, §13 and the mockups `docs/ux/mockups/p02` to `p06`, `p21`, `p22`. Test cases: `docs/superpowers/plans/items/R1-44-portal-account-screens.test-cases.md` (75 cases).

**Branch:** `claude/practical-wright-6eqtco` (the harness needs this name; not `item/R1-44-portal-account-screens`).

This plan is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as they are.

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`):

- Each endpoint checks the login and the permission on the server (spec §16). This item adds no endpoint. Each page that needs a session checks the session on the server before it sends data of the candidate.
- Passwords use Argon2id. An OTP is never sent to the browser (spec §16). No screen component has a prop for a code.
- No secret in code, configuration files, logs or test fixtures (spec §16). Test passwords come from `testPassword` of `@prb/testing`, or are the fixed synthetic values `N1`, `N2`, `NEWPW` of the test-case file.
- Every data change writes to the audit log (spec §14). The screens change data only through the R1-06 routes. The e2e tests show the audit rows (TC-R1-44-20, -55, -65, -66).
- Error responses and error pages show no technical detail (spec §16).
- Test data is synthetic. No connection to a legacy database.
- Repository text follows the repository style.

From the lead agent for this item:

- Do not change: `apps/api`, `apps/otp`, the behaviour of `packages/accounts`, `.github/workflows/ci.yml`, `packages/config`, `apps/console`, `apps/portal/app/drives/`.
- No database migration.
- No OTP, password, verification token or registration ID in a log line, a URL, `localStorage`, `sessionStorage`, `indexedDB` or a cookie that the script can read.
- Shared files change only a little. Each change is in the section "Shared file changes".
- The R1-12 profile e2e tests stay green after each task that changes `apps/portal/e2e/profile/`, `apps/portal/app/layout.tsx`, `apps/portal/proxy.ts` or `packages/ui`.
- Commits: `test(red): TC-R1-44-nn, ...` before each `feat:` commit.

Rules of the portal code that the tests of earlier items enforce:

- `apps/portal/test/ui-boundary.test.ts` (TC-R1-38-89): only the API client files have the text `fetch(`. Task 5 adds its 2 files to the list `API_CLIENTS`.
- `apps/portal/test/profile-rules.test.ts` (TC-R1-12-64): no portal source file (outside `test/` and `e2e/`) has one of these texts: `[0-9]{5}`, `[1-9][0-9]`, `[2-9]`, `{12}`, `\d{`, `U+0980`, `ঀ`, `1576283094`, `normalize('NFC')`, `'WB'`, `"WB"`, `IN-[A-Z0-9]`, `[A-Z0-9]{1,16}`, `subdivision`, `commissionerate`. Do not write a regular expression or a comment with one of these texts. The NFC step and the Bengali block are thus only in `@prb/accounts` (see Task 4).
- Unit tests of the portal are `test/**/*.test.ts` files. A test that renders a component uses `createElement` (no JSX), so `vitest.config.ts` does not change. The coverage counts `.ts` files: put logic in `.ts` files.

## Review Focus

The Review Focus of the build plan has no line that names R1-44. Two lines name other items, and the screens of this item can bring the problems back. This plan pins them with tests:

- Line 4, "forms and PDFs show Bengali text correctly" (owners R1-08, R1-17): TC-R1-44-21 in Task 7 (a Bengali name in NFC through the registration screens) and TC-R1-44-62, TC-R1-44-73.
- Line 5, "the response does not show whether an account exists" (owner R1-05): TC-R1-44-42 in Task 8 (the log-in error is the same with and without an account) and TC-R1-44-57 in Task 9 (the reset screen is the same with and without an account).

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                                                                         | Reason                                                                                                                                                                                                                                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The texts of the account screens are in `apps/portal/i18n/account.en.json` and `apps/portal/i18n/account.bn.json`, not in `packages/ui/i18n/*.json`.                                                                                                                                                                                                             | The sessions of R1-13 and R1-24 add keys to the shared files at the same time. See owner question Q6.                                                                                                                                                                                                                                                 |
| P2  | The header of the shell gets `user` from the root layout when the request has a session cookie.                                                                                                                                                                                                                                                                  | Without it, a logged-in candidate has no `Log out` control (design §7: shared computers), and TC-R1-44-40 fails. The call is `GET /candidate/v1/account`, 1 time for each request (`cache` of React). An error gives no `user` and never an error page.                                                                                               |
| P3  | `/sign-up`, `/log-in` and `/reset-password` (and `/bn/...`) use `flow` of `PortalShell`: the header has only the brand, and there is no navigation (ux §7, mockups p02 to p06, p22). `/sign-up/done`, `/log-out` and `/account/*` have the full header.                                                                                                          | ux §7. On `/sign-up/done` the candidate is logged in and must see `Log out`.                                                                                                                                                                                                                                                                          |
| P4  | Log-out has 2 steps: the header link `Log out` opens `/log-out`; the button `Log out` on that page sends `DELETE /candidate/v1/session`. A `GET /log-out` never ends a session.                                                                                                                                                                                  | Lead brief; TC-R1-44-50. See owner question Q7.                                                                                                                                                                                                                                                                                                       |
| P5  | The bot check solver runs on the main thread in time slices of 12 ms, with a small synchronous SHA-256. No Web Worker.                                                                                                                                                                                                                                           | The CSP of `proxy.ts` has `script-src ... 'strict-dynamic'` and no `worker-src`; a worker needs a CSP change. The solver hashes the prefix `<challenge>:` 1 time and each nonce costs 1 or 2 block steps, so 18 bits (about 262 000 hashes) takes a few seconds on a slow phone and the page stays usable.                                            |
| P6  | The browser checks of the name and the password import `normalizeName` from `@prb/accounts/name` and `normalizePassword`, `checkPasswordRules` from the new sub-path `@prb/accounts/password`. The checks of the date of birth, the mobile number, the email ID and the log-in text are portal code with parity tests against `@prb/accounts` and `@prb/notify`. | `@prb/accounts/name` exists (R1-12 uses it). `rules/password.ts` imports only `errors.ts`, so it is safe for a browser. `rules/date-of-birth.ts`, `rules/login.ts` and `recipient.ts` of `@prb/notify` import Node.js code. TC-R1-12-64 forbids a copy of the NFC step in the portal. The new sub-path changes only `packages/accounts/package.json`. |
| P7  | The log-in page gets its notice from the query: `notice=logged-out` or `notice=session-ended` (a closed list).                                                                                                                                                                                                                                                   | No storage is used. The value is not a secret.                                                                                                                                                                                                                                                                                                        |
| P8  | A button that cannot act (no tries left) has `aria-disabled="true"`, not `disabled`. A click sends nothing.                                                                                                                                                                                                                                                      | Design system: "Never disable a submit button" (`Button.tsx`); the button keeps the focus.                                                                                                                                                                                                                                                            |
| P9  | Each submit button is `disabled` until the page is hydrated, and a `noscript` text tells the candidate to turn on JavaScript.                                                                                                                                                                                                                                    | With no JavaScript, a native submit can put a field in a URL or send a password to the portal server (TC-R1-44-38).                                                                                                                                                                                                                                   |
| P10 | The portal counts the tries left from the `422 otp_invalid` answers and the portal setting `OTP_MAX_TRIES` (default 5).                                                                                                                                                                                                                                          | The R1-06 API does not give the tries left. See owner question Q8.                                                                                                                                                                                                                                                                                    |
| P11 | The session warning (p21) is in this item, for `/account/change-mobile` and `/account/change-email` only. At the end of the idle time the page sends `DELETE /candidate/v1/session` and goes to the log-in page.                                                                                                                                                 | TC-R1-44-48; owner question Q2.                                                                                                                                                                                                                                                                                                                       |
| P12 | The e2e services use the bot check adapter `pow` with 8 bits, `BOT_CHECK_DEVICE_FREE` 5 and `BOT_CHECK_IP_FREE` 1000.                                                                                                                                                                                                                                            | The browser solver does the real proof of work; the fake adapter accepts only the nonce `pass`. `world.reset()` empties Redis before each test, so the R1-12 tests stay below the limit.                                                                                                                                                              |

## Changes to the test-case file (the lead agent makes them before the build)

The planner can write only this file. Each row changes a **proposal** of the test designer, or repairs a case that conflicts with an earlier owner decision.

| No. | Test case                             | Change                                                                                                                                                                                                                                                                                                     | Reason                                                                                                        |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A1  | TC-R1-44-01, table `MSG`              | The keys are in `apps/portal/i18n/account.en.json` and `account.bn.json`. 3 more keys: `account.error.loginLockedLater`, `account.error.otpSendLimitLater`, `account.error.otpVerifyLimitLater` (the texts with `Try again later.`).                                                                       | P1; TC-R1-44-03.                                                                                              |
| A2  | TC-R1-44-06                           | An empty name and a name of spaces show `Enter your name` (`account.error.nameRequired`), as in TC-R1-44-18.                                                                                                                                                                                               | TC-R1-44-06 and TC-R1-44-18 give 2 texts for the same value.                                                  |
| A3  | TC-R1-44-12 (e)                       | A paste of `12a456` puts `1`, `2`, `4`, `5`, `6` in boxes 1 to 5. No request (the code is not complete).                                                                                                                                                                                                   | Owner repair 2 of R1-38 (TC-R1-38-50 (7)): "Remove each non-digit character. Then fill the boxes."            |
| A4  | TC-R1-44-13 (b), TC-R1-44-23 (b), (c) | "`Verify` is disabled" means `aria-disabled="true"` with `aria-describedby` to the reason.                                                                                                                                                                                                                 | P8.                                                                                                           |
| A5  | TC-R1-44-20                           | At `V1280` the test reads `aria-current="step"` of the stepper and the text of `.rb-stepper-compact` (`Step 1 of 3`); the compact line is visible only below 560 px.                                                                                                                                       | `ApplicationStepper` of R1-38.                                                                                |
| A6  | TC-R1-44-23, -24, -25 (d), -34, -58   | Before a resend (or a second OTP request to the same recipient) the test removes the Redis keys `otp:cooldown:*` (helper `clearOtpCooldowns()`).                                                                                                                                                           | The browser clock is the Playwright clock, and the server clock is real: the server wait of 60 s did not end. |
| A7  | TC-R1-44-35                           | "a Web Worker" changes to "a loop in time slices on the main thread".                                                                                                                                                                                                                                      | P5.                                                                                                           |
| A8  | TC-R1-44-37                           | After the first back navigation the browser is on `/profile` (TC-R1-44-46 (d): a logged-in candidate on `/sign-up` goes to `/profile`). After each back navigation, no OTP box and no password field of the page has a value.                                                                              | TC-R1-44-37 and TC-R1-44-46 (d) conflict.                                                                     |
| A9  | TC-R1-44-38                           | With no JavaScript, each submit button is disabled, `Enter` sends no request, and the page shows `Turn on JavaScript in your browser to use this page.`                                                                                                                                                    | P9.                                                                                                           |
| A10 | TC-R1-44-44                           | Try 6 gets `428` first (the device made 5 `login` requests), then the screen solves the challenge, and the solved request gets `429`.                                                                                                                                                                      | P12; the real default `BOT_CHECK_DEVICE_FREE` is 5 also.                                                      |
| A11 | TC-R1-44-47, -48 (d), -49             | The URLs are `/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended` and `/log-in?notice=logged-out`. A page with no cookie goes to `/log-in?returnTo=...` with no `notice`.                                                                                                                    | P7.                                                                                                           |
| A12 | TC-R1-44-49, -50                      | "Select `Log out` in the header" is followed by "select the button `Log out` on `/log-out`".                                                                                                                                                                                                               | P4.                                                                                                           |
| A13 | TC-R1-44-65, -73                      | The links `Change mobile number` and `Change email ID` are directly below the section `Contact details`, outside the element `#contact`.                                                                                                                                                                   | TC-R1-12-65 expects no link in `#contact`.                                                                    |
| A14 | TC-R1-44-71                           | The second page gets `422 verification_invalid` or `401` (the change of the mobile number rotates the session, and the 2 requests race). With `401` the page goes through the log-in page back to `/account/change-mobile` and shows the current number. In both cases: 1 of the 2 numbers, 1 audit event. | The order of the session check and the rotation is not fixed (R1-06).                                         |
| A15 | TC-R1-44-81                           | `/sign-up`, `/log-in`, `/reset-password` have the landmarks `header`, `main`, `footer` and no `nav`.                                                                                                                                                                                                       | P3; ux §7.                                                                                                    |

## Shared file changes (list them in the PR body)

| File                                                              | Change                                                                                      | Task |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---- |
| `packages/ui/src/text/format.ts`, `packages/ui/src/text/index.ts` | New function `toAsciiDigits`.                                                               | 2    |
| `packages/ui/src/form/OtpInput.tsx`                               | New optional prop `hint`; Bengali digits change to ASCII digits in the input and the paste. | 2    |
| `packages/ui/src/form/TextField.tsx`                              | New optional prop `spellCheck`.                                                             | 2    |
| `packages/ui/src/primitives/Button.tsx`                           | New optional props `disabled`, `inactive`, `describedBy`.                                   | 2    |
| `packages/accounts/package.json`                                  | New entry `./password` in `exports`. No code change.                                        | 4    |
| `apps/portal/package.json`                                        | `@prb/accounts` moves from `devDependencies` to `dependencies`.                             | 4    |
| `apps/portal/test/ui-boundary.test.ts`                            | 2 more names in `API_CLIENTS`.                                                              | 5    |
| `apps/portal/lib/portal-env.ts`                                   | New function `otpMaxTries()`.                                                               | 6    |
| `apps/portal/proxy.ts`                                            | `Cache-Control: no-store` for the account paths.                                            | 6    |
| `apps/portal/app/layout.tsx`                                      | `user` and `flow` of `PortalShell`.                                                         | 6    |
| `apps/portal/components/profile/ProfileScreen.tsx`                | 2 links below the section `Contact details`.                                                | 10   |
| `apps/portal/playwright.config.ts`                                | New project `account`; the web server starts through `e2e/portal-server.ts`.                | 1    |
| `apps/portal/e2e/profile/proxy.ts`                                | `/candidate/v1/otp/` goes to `O`.                                                           | 1    |
| `apps/portal/e2e/profile/services.ts`                             | Adapter `pow`, device limit 5, the upstream `otp`, the opt-in mode for servers that run.    | 1    |
| `.env.example`, `README.md`                                       | The setting `OTP_MAX_TRIES` of the portal, the routing rule, the screens, the e2e project.  | 11   |

Not changed: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `apps/portal/vitest.config.ts`, `apps/portal/lib/candidate-api.client.ts`, `apps/portal/lib/candidate-api.server.ts`, `apps/portal/e2e/profile/world.ts`.

## File structure

```
apps/portal/
  i18n/account.en.json  account.bn.json       the texts (Task 3)
  lib/account-api.types.ts                    ApiResult, ApiFailure, ErrorContext (Task 3)
  lib/account-format.ts                       formatWait, formatCountdown, maskMobile, maskEmail (Task 3)
  lib/account-rules.ts                        the browser checks (Task 4)
  lib/return-to.ts                            safeReturnTo (Task 4)
  lib/account-api.client.ts                   each call of the account screens to C and O (Task 5)
  lib/account-api.server.ts                   loadAccountView, loadSessionUser (Task 5)
  lib/pow.ts                                  sha256, solvePow (Task 5)
  lib/bot-check.client.ts                     withBotCheck (Task 5)
  lib/no-store-paths.ts                       the account paths of proxy.ts, no import (Task 6)
  lib/account-paths.ts                        ACCOUNT_ROUTES, isFlowPath, logInHrefFor, parseNotice (Task 6)
  lib/otp-state.ts                            otpReducer (Task 6)
  lib/use-hydrated.ts  lib/use-busy.ts        small hooks (Task 6)
  components/account/messages.ts              at, accountErrorMessage (Task 3)
  components/account/FormParts.tsx            NoScriptNotice, FormAlert, StatusLine, HelpLine, StepHeading (Task 6)
  components/account/useDocumentTitle.ts      (Task 6)
  components/account/useOtp.ts  OtpPanel.tsx  the OTP step of each flow (Task 6)
  components/account/SignUpFlow.tsx  sign-up-page.tsx                (Task 7)
  components/account/LogInForm.tsx  LogOutForm.tsx  log-in-page.tsx  (Task 8)
  components/account/ResetFlow.tsx  reset-page.tsx                   (Task 9)
  components/account/ContactChangeFlow.tsx  SessionWarning.tsx  contact-page.tsx  (Task 10)
  app/sign-up/page.tsx  app/sign-up/done/page.tsx  app/bn/sign-up/page.tsx  app/bn/sign-up/done/page.tsx
  app/log-in/page.tsx  app/log-out/page.tsx  app/bn/log-in/page.tsx  app/bn/log-out/page.tsx
  app/reset-password/page.tsx  app/bn/reset-password/page.tsx
  app/account/change-mobile/page.tsx  app/account/change-email/page.tsx  (and app/bn/account/...)
  test/account-*.test.ts                      unit tests
  e2e/portal-server.ts                        starts next start and writes its output to a file (Task 1)
  e2e/account/support.ts  recorder.ts  flows.ts  the helpers (Task 1)
  e2e/account/*.spec.ts                       the e2e tests
  e2e/profile/external-servers.ts             the opt-in mode for servers that run (Task 1)
```

Each `app/**/page.tsx` has only `export const dynamic = 'force-dynamic'`, `generateMetadata` and 1 call of a page function, as `app/profile/page.tsx` does.

## Task order and parallel work

```
Task 1 (e2e base) ─────────────────────────────────────────────┐
Task 2 (packages/ui) ──┬─> Task 4 (rules) ──┐                   │
Task 3 (texts) ────────┼─> Task 5 (API) ────┼─> Task 6 (parts) ─┼─> Tasks 7, 8, 9, 10 ─> Task 11
                       └────────────────────┘                   │
```

- Tasks 1, 2 and 3 can run at the same time.
- Tasks 4 and 5 can run at the same time, after Tasks 2 and 3.
- Task 6 comes after Tasks 4 and 5.
- Tasks 7, 8, 9 and 10 can run at the same time, after Tasks 1 and 6. Each has its own component files, page files, unit test file and e2e spec file. None of them changes `account.en.json`, `account.bn.json` or `e2e/account/*.ts` helpers: Task 3 and Task 1 make these complete. If a page task needs a new text or helper, it adds it in its own commit and tells the lead agent (a merge conflict in 1 JSON line is possible).
- Task 11 is last.

## Commands

`E2E_ENV` in this session (lead update: Docker runs, so the e2e services use Testcontainers as in R1-12; the opt-in switch for servers that run is NOT built):

```sh
export PATH=/opt/node24/bin:$PATH
export TEST_POSTGRES_URL=postgres://postgres:test@localhost:5432/postgres   # unit and integration tests only
export TEST_REDIS_URL=redis://localhost:6379
export PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium
```

- Only 1 process at a time can run `next build` of the portal or a Playwright run (fixed ports 3100 to 3105). Wrap each in `flock /tmp/prb-e2e.lock <command>`.

- 1 unit test file: `pnpm --filter portal exec vitest run test/<file>.test.ts`
- All unit tests of the portal with coverage: `pnpm --filter portal test`
- The UI package: `pnpm --filter @prb/ui test`
- The e2e tests need a build first: `pnpm turbo run build --filter=portal`
- 1 e2e file: `pnpm --filter portal exec playwright test --project=account e2e/account/<file>.spec.ts`
- The R1-12 e2e tests: `pnpm --filter portal exec playwright test --project=profile`
- Static checks: `pnpm lint && pnpm typecheck && pnpm format:check`

---

### Task 1: The e2e base (test code only)

**Files:**

- Modify: `apps/portal/e2e/profile/proxy.ts`, `apps/portal/e2e/profile/services.ts`, `apps/portal/playwright.config.ts`
- Create: `apps/portal/e2e/profile/external-servers.ts`, `apps/portal/e2e/portal-server.ts`, `apps/portal/e2e/account/support.ts`, `apps/portal/e2e/account/recorder.ts`, `apps/portal/e2e/account/flows.ts`, `apps/portal/e2e/account/base.spec.ts`

**Interfaces:**

- Uses: `startProxy(port, upstreams)`, `PROXY_PORT`, `PORTAL_PORT`, `API_PORT`, `OTP_PORT`, `E2E_ORIGIN` of `e2e/profile/proxy.ts`; `readState()`, `STATE_FILE` of `e2e/profile/state.ts`; `test`, `expect` of `e2e/profile/fixtures.ts`; `World`, `Connections`, `openConnections()`, `A1`, `A2`, `ORIGIN` of `e2e/profile/world.ts`; `bootstrapRoles`, `migrateCentral`, `createDriveDatabase` of `@prb/db`; `solveChallenge` of `@prb/bot-check`.
- Produces:

```ts
// e2e/profile/proxy.ts
export interface Upstreams {
  api: string;
  otp: string;
  portal: string;
}
// A path that starts with /candidate/v1/otp/ goes to otp. Each other path that starts with
// /candidate/v1/ goes to api (also /candidate/v1/bot-check/challenge). Each other path: portal.

// e2e/profile/external-servers.ts
export interface E2eDatabase {
  adminUrl: string;
  appUrl: string;
  migratorUrl: string;
  otpDirUrl: string;
  stateA(): Promise<void>;
  stop(): Promise<void>;
}
/** The roles and the databases of state A on a server that runs. It drops each database prb_*. */
export function startExternalDatabase(adminUrl: string): Promise<E2eDatabase>;

// e2e/portal-server.ts  (run by Node.js: node e2e/portal-server.ts <port>)
export const PORTAL_LOG: string; // join(tmpdir(), 'prb-e2e-portal-<16 hex of the folder hash>.log')

// e2e/account/support.ts
export const N1: {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  password: string;
};
export const N2: typeof N1; // the Bengali person of the test-case file
export const NEWPW: string; // 'Monsoon-Window-88'
export function wrongCode(code: string): string; // WRONG(c)
export function codeFor(world: World, to: string, after?: number): Promise<string>; // CODE(to), waits 15 s at most
export interface AccountWorld {
  clearOtpCooldowns(): Promise<void>; // del otp:cooldown:*
  expireRegistrationDrafts(): Promise<void>; // del reg:draft:*
  expireVerificationTokens(): Promise<void>; // del otp:token:*
  endSessions(): Promise<void>; // del sess:*
  // 5 accepted OTP requests of the purpose registration for the recipient, from a request context
  // of its own (another device); the cooldown key is removed after each request.
  fillOtpSends(channel: 'sms' | 'email', recipient: string): Promise<void>;
  // 5 requests of the action with the cookies of the page (its device cookie): login = 5 log-ins
  // with 5 mobile numbers that have no account; registration = 5 starts with a token that is not
  // valid; otp_request = 5 OTP requests to 5 new mobile numbers.
  useUpBotCheck(
    page: Pick<Page, 'request'>,
    action: 'login' | 'registration' | 'otp_request',
  ): Promise<void>;
  logs(): Promise<string>; // api.log + otp.log + worker.log of the state directory + PORTAL_LOG
  auditActions(action: string): Promise<Record<string, unknown>[]>; // the audit_event rows of the action
  accountRows(): Promise<Record<string, unknown>[]>; // the rows of candidate_account
}
export function accountWorld(connections: Connections): AccountWorld;
export const test: typeof base; // the fixtures of e2e/profile/fixtures.ts + `accounts: AccountWorld`

// e2e/account/recorder.ts
export interface Recorder {
  requests: { method: string; url: string; headers: Record<string, string>; body: string | null }[];
  answers: { url: string; status: number; headers: Record<string, string>; body: string }[];
  consoleTexts: string[];
  pageErrors: string[];
  addSecret(text: string): void; // a text that must not leak
  /** Reads the storage and the cookies of each page, then checks the rule "No secret leaks". */
  expectNoLeak(logs: string): Promise<void>;
}
export function record(context: BrowserContext): Recorder;

// e2e/account/flows.ts
export function typeOtp(page: Page, code: string): Promise<void>; // types the 6 digits in box 1
export function otpBoxes(page: Page): Locator; // the 6 inputs
export function signUpToStep2(page: Page, world: World, person: typeof N1): Promise<void>;
export function signUpToStep3(page: Page, world: World, person: typeof N1): Promise<void>;
export function logInOnPage(page: Page, login: string, password: string): Promise<void>;
```

`expectNoLeak` checks the full rule of the test-case file: no secret text in a request URL, a `Referer` header, a `Location` header, a console message, `localStorage`, `sessionStorage`, `document.cookie`, a cookie that is not `HttpOnly`, the HTML of a page or the logs. A verification token and a registration ID can be only in JSON bodies to and from `/candidate/v1/`. An OTP code can be only in the body of a verify request. The recorder adds each `verificationToken` and `registrationId` of an answer body and the value of `__Host-prb_session` to the secrets itself.

- [ ] **Step 1: Write the failing base test.** `e2e/account/base.spec.ts`:
  - `R1-44 base: the browser reaches the OTP service through the proxy`: `page.request.post('/candidate/v1/otp/request', { headers: { origin: ORIGIN }, data: { purpose: 'registration', channel: 'sms', recipient: '9876500011' } })` gives status `202`, and `world.messages()` gets 1 SMS to `+919876500011` in 15 s.
  - `R1-44 base: a challenge of C verifies at O and at C`: `accounts.useUpBotCheck(page, 'otp_request')`; the next OTP request with no `botCheck` gives `428`; `POST /candidate/v1/bot-check/challenge` `{ action: 'otp_request' }` gives `200`; the OTP request with `botCheck: { challenge, nonce: solveChallenge(challenge) }` gives `202`.
  - `R1-44 base: the helpers change only Redis keys`: after a registration through `registerAccount` of `e2e/profile/registration.ts` and `accounts.endSessions()`, `GET /candidate/v1/account` gives `401`; `accounts.logs()` is a text that contains `"event":"otp_request"`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal exec playwright test --project=account e2e/account/base.spec.ts`. Expected: `Project(s) "account" not found`.
- [ ] **Step 3: Commit.** `test(red): R1-44 e2e base (proxy to O, bot check, helpers)`.
- [ ] **Step 4: Write the code.**
  - `proxy.ts`: add `otp` to `Upstreams` and the prefix rule of the interface above. Update the comment at the top of the file.
  - `services.ts`:
    - give `startProxy` the upstream `otp: http://127.0.0.1:<OTP_PORT>`;
    - remove the line `BOT_CHECK_ADAPTER: 'fake'` (the value `pow` and 8 bits come from `accountTestEnv()`), and add `BOT_CHECK_DEVICE_FREE: '5'`;
    - when `process.env.PRB_E2E_USE_TEST_SERVERS === '1'`: use `startExternalDatabase(process.env.TEST_POSTGRES_URL)` in place of `startAuditWorld()`, and `{ url: process.env.TEST_REDIS_URL, stop: async () => undefined }` in place of `startOwnRedis()`. If one of the 2 URLs is not set, throw `PRB_E2E_USE_TEST_SERVERS needs TEST_POSTGRES_URL and TEST_REDIS_URL`. With no switch, the file works as before (containers; the CI does not set the switch).
  - `external-servers.ts`: make 3 passwords with `testPassword`; drop each database `prb_%` (`drop database ... with (force)`); `bootstrapRoles(adminUrl, { PRB_MIGRATOR_PASSWORD, PRB_APP_PASSWORD, PRB_OTP_DIR_PASSWORD })`; `stateA()` = `migrateCentral({ url: migratorUrl })`, then `createDriveDatabase({ code }, { url: migratorUrl })` for `drive_a` and `drive_b`, then `select audit_link('audit_event')` and `select audit_link('audit_change')` as `prb_app` on `prb_central`. Read `startAuditWorld` in `packages/test-world/src/world.ts` and do the same steps in the same order. Write in the comment at the top: this mode drops each database `prb_*` of the server, so use it only on a test server of your own.
  - `portal-server.ts`: `spawn(process.execPath, [<path of next/dist/bin/next>, 'start', '--hostname', '127.0.0.1', '--port', port])` with the standard output and the standard error to `PORTAL_LOG` (opened with the flag `w`). Send `SIGTERM` and `SIGINT` to the child. End with the exit code of the child.
  - `playwright.config.ts`: `webServer.command` = `node e2e/portal-server.ts ${String(port)}`; a new project after `profile`:

    ```ts
    {
      // The account screens (R1-44). The same services as the project `profile`.
      name: 'account',
      testDir: 'e2e/account',
      dependencies: ['profile-setup'],
      fullyParallel: false,
      workers: 1,
      use: { ...browser, baseURL: E2E_ORIGIN },
    },
    ```

    and add `'account/**'` to `testIgnore` of the project `chromium`.

  - `support.ts`, `recorder.ts`, `flows.ts`: the interfaces above. `N1` and `N2` are the values of the test-case file. `flows.ts` uses the labels and the button names of Appendix A; Tasks 7 to 10 make the pages that these helpers drive.
- [ ] **Step 5: Run.** The base spec passes: `pnpm --filter portal exec playwright test --project=account e2e/account/base.spec.ts`. The R1-12 tests pass: `pnpm --filter portal exec playwright test --project=profile` (all green, none skipped). The R1-38 tests pass: `pnpm --filter portal exec playwright test --project=chromium`.
- [ ] **Step 6: Commit.** `feat: e2e base of the account screens (proxy to the OTP service, pow bot check, helpers)`.

---

### Task 2: Small changes of `packages/ui`

**Files:**

- Modify: `packages/ui/src/text/format.ts`, `packages/ui/src/text/index.ts`, `packages/ui/src/form/OtpInput.tsx`, `packages/ui/src/form/TextField.tsx`, `packages/ui/src/primitives/Button.tsx`
- Create: `packages/ui/test/components/account-support.test.tsx`
- Modify if a test of `packages/ui` or `apps/ui-gallery` compares the props with the documents: `docs/design-system/components/OtpInput/README.md`, `.../TextField/README.md`, `.../Button/README.md` (add the new props).

**Interfaces:**

```ts
// text/format.ts
/** Changes each Bengali digit (the 10 code points from 0x09E6) to the ASCII digit. */
export function toAsciiDigits(text: string): string;

// form/OtpInput.tsx — OtpInputProps gets:
/** Replaces the line "Sent to {number}". For a flow that must not show a recipient. */
hint?: string | undefined;

// form/TextField.tsx — TextFieldProps gets:
spellCheck?: boolean | undefined;

// primitives/Button.tsx — ButtonProps gets:
/** The native attribute, for a button only (no href). Use it only before the page is hydrated. */
disabled?: boolean;
/** aria-disabled="true"; a click is cancelled as for busy. The button keeps the focus. */
inactive?: boolean;
/** The id of the element that tells why the button is inactive (aria-describedby). */
describedBy?: string;
```

- [ ] **Step 1: Write the failing tests** in `account-support.test.tsx` (jsdom, the helpers `box`, `values`, `paste` as in `OtpInput.events.test.tsx`):
  - `TC-R1-44-12 (ui) a paste of Bengali digits fills the 6 boxes with ASCII digits`: paste `১২৩৪৫৬` → `values()` is `['1','2','3','4','5','6']`, `onComplete` got `'123456'` 1 time. Also paste `' 123 456 '` and `'123456'` → the same.
  - `TC-R1-44-12 (ui) a typed Bengali digit goes into the box as an ASCII digit`: `fireEvent.input(box(1), { target: { value: '৪' } })` → `box(1).value` is `'4'`, the focus is on box 2.
  - `TC-R1-44-12 (ui) a paste of 12a456 keeps the 5 digits (owner repair 2 of R1-38)`: `values()` is `['1','2','4','5','6','']`, `onComplete` not called.
  - `TC-R1-44-57 (ui) the hint replaces the line Sent to`: `render(<OtpInput sentTo="" hint="If the details match an account, ..." />)` → the text of the hint is in the element that `aria-describedby` of box 1 names; no element has the text `Sent to`.
  - `TC-R1-44-17 (ui) TextField gives spellcheck="false"`: `render(<TextField id="e" label="Email ID" type="email" spellCheck={false} />)` → `getAttribute('spellcheck')` is `'false'`; with no prop the attribute is not there.
  - `TC-R1-44-13 (ui) an inactive button has aria-disabled, its description and no action`: `render(<Button variant="primary" type="submit" inactive describedBy="why" onClick={spy}>Verify</Button>)` in a form with an `onSubmit` spy → `aria-disabled="true"`, `aria-describedby="why"`, no attribute `disabled`; a click calls neither spy.
  - `TC-R1-44-38 (ui) a disabled button has the native attribute`: `disabled` → `hasAttribute('disabled')` is true.
  - `toAsciiDigits`: `'৯৮৭৬৫০০০১১'` → `'9876500011'`; `'98765 ০০০১১'` → `'98765 00011'`; `'abc'` → `'abc'`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter @prb/ui exec vitest run test/components/account-support.test.tsx`. Expected: the tests fail (`toAsciiDigits is not a function`, the boxes stay empty, no attribute `spellcheck`, no `aria-disabled`).
- [ ] **Step 3: Commit.** `test(red): TC-R1-44-12, TC-R1-44-13, TC-R1-44-17, TC-R1-44-38, TC-R1-44-57 (ui parts)`.
- [ ] **Step 4: Write the code.**
  - `toAsciiDigits`: map the code points `0x09E6` to `0x09EF` to `0` to `9` (build the table from `BENGALI_DIGITS` of the same file). Export it from `text/index.ts`.
  - `OtpInput`: in `handleInput` and `handlePaste`, call `toAsciiDigits` on the text before `.replace(/[^0-9]/g, '')`. The typed-digit check `/^[0-9]$/.test(typed)` uses `toAsciiDigits(typed)`. The hint paragraph shows `props.hint ?? t(lang, 'otp.sentTo', { number: sentTo })`.
  - `TextField`: pass `spellCheck={props.spellCheck}` to the `input`.
  - `Button`: for the `button` element, `disabled={disabled}`, `aria-disabled={inactive ? 'true' : undefined}`, `aria-describedby={describedBy}`; the click guard is `if (busy || inactive) { event.preventDefault(); return; }`. For the `a` element, `inactive` acts as `busy` does.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test` passes (all tests of R1-38 too). `pnpm --filter ui-gallery typecheck` and `pnpm --filter console typecheck` pass.
- [ ] **Step 6: Commit.** `feat(ui): OtpInput hint and Bengali digits, TextField spellCheck, inactive Button`.

---

### Task 3: The texts, the formats and the error messages

**Files:**

- Create: `apps/portal/i18n/account.en.json`, `apps/portal/i18n/account.bn.json`, `apps/portal/lib/account-api.types.ts`, `apps/portal/lib/account-format.ts`, `apps/portal/components/account/messages.ts`
- Test: `apps/portal/test/account-messages.test.ts`, `apps/portal/test/account-format.test.ts`

**Interfaces:**

```ts
// lib/account-api.types.ts (types only)
export type AccountErrorCode =
  | 'otp_invalid'
  | 'bot_check_required'
  | 'verification_invalid'
  | 'registration_expired'
  | 'registration_incomplete'
  | 'account_exists'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data'
  | 'current_password_wrong'
  | 'password_same'
  | 'too_many_requests'
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden';
export type ApiFailure =
  | { ok: false; kind: 'code'; status: number; code: AccountErrorCode; retryAfter: string | null }
  // 500, 415, an unknown code, a body that is not JSON, a status that the helper does not expect,
  // a network error, a time-out.
  | { ok: false; kind: 'unavailable' }
  // The second answer after a solved challenge was 428 again, or the solver gave no nonce.
  | { ok: false; kind: 'bot_check_failed' };
export type ApiResult<T> = { ok: true; value: T } | ApiFailure;
export type ErrorContext =
  | 'login'
  | 'session'
  | 'otpRequest'
  | 'otpVerifySms'
  | 'otpVerifyEmail'
  | 'registrationStart'
  | 'registrationEmail'
  | 'registrationComplete'
  | 'registrationCompleteRetry'
  | 'resetOtp'
  | 'resetVerify'
  | 'resetComplete'
  | 'contactOtp'
  | 'contactVerifySms'
  | 'contactVerifyEmail'
  | 'contactChangeSms'
  | 'contactChangeEmail'
  | 'passwordChange';

// components/account/messages.ts
export type AccountMessageKey = keyof typeof en;
/** The text of a key. Each {name} gets params.name. */
export function at(
  lang: Lang,
  key: AccountMessageKey,
  params?: Readonly<Record<string, string>>,
): string;
/** The key and the parameters of the message of a failed call. */
export function accountErrorKey(
  lang: Lang,
  context: ErrorContext,
  failure: ApiFailure,
  options?: { triesLeft?: number },
): { key: AccountMessageKey; params?: Record<string, string> };
/** at(lang, ...accountErrorKey(...)). */
export function accountErrorMessage(
  lang: Lang,
  context: ErrorContext,
  failure: ApiFailure,
  options?: { triesLeft?: number },
): string;

// lib/account-format.ts
/** '15 minutes', '1 hour 1 minute'; Bengali digits and unit words for bn. null: no time. */
export function formatWait(
  lang: Lang,
  retryAfter: string | number | null | undefined,
): string | null;
/** 'm:ss'; Bengali digits for bn. */
export function formatCountdown(lang: Lang, seconds: number): string;
/** '9876500011' gives '+91 98XXXXX011' (Latin digits in each language). */
export function maskMobile(mobile: string): string;
/** 'riya.das@example.test' gives 'ri***@example.test'; the first 2 characters of the local part. */
export function maskEmail(email: string): string;
```

`messages.ts` imports the 2 JSON files (`with { type: 'json' }`, as `packages/ui/src/text/i18n.ts` does) and types the Bengali object as `Record<AccountMessageKey, string>`.

The message of each failure (`accountErrorKey`):

| Failure                                                                                                        | Context                                                                  | Key                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `kind: 'unavailable'`                                                                                          | each                                                                     | `account.error.server`                                                                                                          |
| `kind: 'bot_check_failed'`, or code `bot_check_required`                                                       | each                                                                     | `account.error.botCheckFailed`                                                                                                  |
| `unauthorized`                                                                                                 | `login`                                                                  | `account.error.loginFailed`                                                                                                     |
| `unauthorized`                                                                                                 | each other                                                               | `account.error.sessionEnded`                                                                                                    |
| `bad_request`                                                                                                  | `login`                                                                  | `account.error.loginFailed`                                                                                                     |
| `bad_request`                                                                                                  | each other                                                               | `account.error.badRequest`                                                                                                      |
| `forbidden`                                                                                                    | each                                                                     | `account.error.forbidden`                                                                                                       |
| `too_many_requests`                                                                                            | `login`                                                                  | `account.error.loginLocked` with `{time}`, or `account.error.loginLockedLater`                                                  |
| `too_many_requests`                                                                                            | `otpRequest`, `resetOtp`, `contactOtp`                                   | `account.error.otpSendLimit` with `{time}`, or `account.error.otpSendLimitLater`                                                |
| `too_many_requests`                                                                                            | each other                                                               | `account.error.otpVerifyLimit` with `{time}`, or `account.error.otpVerifyLimitLater`                                            |
| `otp_invalid`                                                                                                  | `otpVerifySms`, `resetVerify`, `contactVerifySms`, `triesLeft` 1 or more | `account.error.otpWrongSms` with `{n}`                                                                                          |
| `otp_invalid`                                                                                                  | `otpVerifyEmail`, `contactVerifyEmail`, `triesLeft` 1 or more            | `account.error.otpWrongEmail` with `{n}`                                                                                        |
| `otp_invalid`                                                                                                  | each, `triesLeft` 0 or not given                                         | `account.error.otpNoTries`                                                                                                      |
| `verification_invalid`                                                                                         | each                                                                     | `account.error.verificationInvalid`                                                                                             |
| `registration_expired`                                                                                         | `registrationCompleteRetry`                                              | `account.error.registrationMaybeDone`                                                                                           |
| `registration_expired`                                                                                         | each other                                                               | `account.error.registrationExpired`                                                                                             |
| `registration_incomplete`                                                                                      | each                                                                     | `account.error.registrationIncomplete`                                                                                          |
| `account_exists`                                                                                               | `registrationStart`                                                      | `account.error.mobileTaken`                                                                                                     |
| `account_exists`                                                                                               | `registrationEmail`                                                      | `account.error.emailTaken`                                                                                                      |
| `account_exists`                                                                                               | `registrationComplete`, `registrationCompleteRetry`                      | `account.error.accountTakenNow`                                                                                                 |
| `account_exists`                                                                                               | `contactChangeSms`                                                       | `account.error.contactMobileTaken`                                                                                              |
| `account_exists`                                                                                               | `contactChangeEmail`                                                     | `account.error.contactEmailTaken`                                                                                               |
| `account_exists`                                                                                               | each other                                                               | `account.error.server`                                                                                                          |
| `password_too_short`, `password_too_long`, `password_personal_data`, `current_password_wrong`, `password_same` | each                                                                     | `account.error.passwordTooShort`, `...passwordTooLong`, `...passwordPersonalData`, `...currentPasswordWrong`, `...passwordSame` |

`{time}` is `formatWait(lang, failure.retryAfter)`. When it is `null`, use the `...Later` key. `{n}` is `formatNumber(triesLeft, lang)` of `@prb/ui`.

`formatWait`: accept a number, or a text that matches `^[0-9]{1,6}$`; the value must be 1 or more. Below 60: seconds. If not: `m = Math.ceil(s / 60)`; below 60: minutes; if not: `h = Math.floor(m / 60)` hours and, when `m % 60` is not 0, the minutes. The unit words are the keys `account.unit.*`. For `bn`, the digits go through `toBengaliDigits`.

- [ ] **Step 1: Write the failing tests.**
  - `account-messages.test.ts`:
    - `TC-R1-44-01 (a) each row of MSG gives its English text`: a table in the test with each row of `MSG` of the test-case file (key, context, failure, options, exact English text, with `{n}` 4 and `{time}` from `retryAfter: '900'` = `15 minutes`). For each row: `accountErrorMessage('en', context, failure, options)` is the text. The rows of browser checks and status texts (`account.error.otpExpired`, `contactMobileSame`, `contactEmailSame`, `passwordMismatch`, `account.status.*`) use `at('en', key)`.
    - `TC-R1-44-01 (b) each row gives a Bengali text with the same placeholders`: for `bn` the text is `at('bn', key, params)`; it is not empty, is not the English text, matches `/[ঀ-৿]/`, and has the Bengali digits `৪` and `১৫` where the English text has `4` and `15`.
    - `TC-R1-44-01 (c) the 2 files have the same keys`: `checkTranslations(en, bn)` of `@prb/ui` gives `[]`, and each key of `MSG` (and the 3 `...Later` keys) is in both files.
    - `TC-R1-44-01 (d) no text shows a code, a status or a forbidden word`: for each value of the 2 files: it does not contain a code name of `AccountErrorCode` or `internal_error` or `unsupported_media_type`; it does not match `/\b(400|401|403|409|415|422|428|429|500)\b/`; it does not contain `Invalid input`, `Error:`, `Oops`, `sorry` (any case) or `!`.
    - `TC-R1-44-01 the 2 codes of the password change have a message`: `current_password_wrong` and `password_same` with the context `passwordChange` give `The current password is wrong. Check it and try again.` and `Enter a new password that is different from the current password.`
  - `account-format.test.ts`:
    - `TC-R1-44-03 formatWait gives the wait in words`: `en`: `'1'` → `1 second`, `'45'` → `45 seconds`, `'59'` → `59 seconds`, `'60'` → `1 minute`, `'61'` → `2 minutes`, `'900'` → `15 minutes`, `'3540'` → `59 minutes`, `'3600'` → `1 hour`, `'3601'` → `1 hour 1 minute`, `'5400'` → `1 hour 30 minutes`. `'0'`, `'-5'`, `'abc'`, `'1.5'`, `''`, `null` → `null`. `bn`: the same values with Bengali digits and the unit words of `account.bn.json` (`'900'` contains `১৫`).
    - `TC-R1-44-03 a message with no time says Try again later`: `accountErrorMessage('en', 'login', { ok: false, kind: 'code', status: 429, code: 'too_many_requests', retryAfter: 'abc' })` is `Too many wrong tries. Try again later.`; the same for `otpRequest` (`You asked for too many codes. Try again later.`) and `otpVerifySms` (`Too many tries. Try again later.`).
    - `TC-R1-44-04 formatCountdown gives m:ss`: `en`: 60 → `1:00`, 59 → `0:59`, 42 → `0:42`, 10 → `0:10`, 9 → `0:09`, 1 → `0:01`, 0 → `0:00`, 61 → `1:01`, 600 → `10:00`. `bn`: `১:০০`, `০:৫৯`, `০:৪২`, `০:১০`, `০:০৯`, `০:০১`, `০:০০`, `১:০১`, `১০:০০`.
    - `R1-44 masks`: `maskMobile('9876500011')` is `+91 98XXXXX011`; `maskEmail('riya.das@example.test')` is `ri***@example.test`; `maskEmail("o'brien@example.test")` is `o'***@example.test`; `maskEmail('a@example.test')` is `a***@example.test`.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal exec vitest run test/account-messages.test.ts test/account-format.test.ts`. Expected: the import of `../components/account/messages` fails (no file).
- [ ] **Step 3: Commit.** `test(red): TC-R1-44-01, TC-R1-44-03, TC-R1-44-04`.
- [ ] **Step 4: Write the code.** `account.en.json` is exactly Appendix A. `account.bn.json` has the same keys. Write the Bengali texts with the words of `packages/ui/i18n/bn.json` (`লগ ইন`, `লগ আউট`, `সাইন আপ`, `ওটিপি`, `মোবাইল নম্বর`, `ইমেল আইডি`, `নিবন্ধন নং`, `আবার ওটিপি পাঠান`), the same placeholders, no `!`, and an example identifier in Latin characters (`WBPRB26R0412887`, `9876543210`, `name@example.com`). The Board checks the Bengali texts later (owner answer Q14 of R1-12). Then `messages.ts` and `account-format.ts`.
- [ ] **Step 5: Run.** The 2 files pass. `pnpm --filter portal test` passes.
- [ ] **Step 6: Commit.** `feat: texts, wait formats and error messages of the account screens`.

---

### Task 4: The browser checks and the safe return path

**Files:**

- Modify: `packages/accounts/package.json` (exports), `apps/portal/package.json` (dependencies)
- Create: `apps/portal/lib/account-rules.ts`, `apps/portal/lib/return-to.ts`
- Test: `apps/portal/test/account-rules.test.ts`, `apps/portal/test/return-to.test.ts`

**Interfaces:**

- Uses (exact signatures of the code on `main`):
  - `normalizeName(value: unknown): string` from `@prb/accounts/name`; throws `AccountRuleError('invalid_name')`.
  - `normalizePassword(value: unknown): string` (throws `password_too_short`, `password_too_long`), `checkPasswordRules(password: string, person: { name: string; mobile: string; dateOfBirth: string }): void` (throws `password_personal_data`), `PASSWORD_MIN` (10), `PASSWORD_MAX` (128) from `@prb/accounts/password` (new sub-path). The error has `code: AccountRuleCode`.
  - In the tests only: `checkDateOfBirth(value: unknown, now: Date): string`, `parseLogin(value: unknown): LoginId` of `@prb/accounts`; `normalizeRecipient(channel: Channel, value: unknown): string` of `@prb/notify`.
  - `toAsciiDigits` of `@prb/ui` (Task 2); `AccountMessageKey` (Task 3); `safePath`, `languageHref`, `PORTAL_ROUTES` of `@prb/ui`.
- Produces:

```ts
// lib/account-rules.ts
export type Checked<T> = { ok: true; value: T } | { ok: false; key: AccountMessageKey };
/** The stored form of the name (normalizeName). Empty or only spaces: account.error.nameRequired. */
export function checkName(value: string): Checked<string>;
/** YYYY-MM-DD. All 3 parts empty: account.error.dateOfBirthRequired. Bengali digits are accepted. */
export function checkDateOfBirth(
  parts: { day: string; month: string; year: string },
  now: Date,
): Checked<string>;
/** The 10 digits. Bengali digits are accepted. */
export function checkMobile(value: string): Checked<string>;
/** The normal form. Empty: account.error.emailRequired. */
export function checkEmail(value: string): Checked<string>;
/** The text as typed. Empty: account.error.loginRequired. */
export function checkLogin(value: string): Checked<string>;
export type PasswordChecked =
  | { ok: true; value: string } // the password as typed (the server makes the NFC form)
  | { ok: false; field: 'password' | 'confirm'; key: AccountMessageKey };
/** With person: also the personal data rule (registration). Without: only the length (reset). */
export function checkNewPassword(
  password: string,
  confirm: string,
  person?: { name: string; mobile: string; dateOfBirth: string },
): PasswordChecked;
/** True when the password has more than 128 code points in NFC (the log-in sends no request). */
export function loginPasswordTooLong(password: string): boolean;

// lib/return-to.ts
/** The value when it is a safe path of this site that is not a log-in, log-out, sign-up or reset
 *  page. If not: /profile, or /bn/profile for bn. */
export function safeReturnTo(value: string | string[] | null | undefined, lang: Lang): string;
```

Rules:

- `checkDateOfBirth`: each part goes through `toAsciiDigits` and loses the spaces at its 2 ends. The day and the month are 1 or 2 digits, the year exactly 4 digits. The text is `YYYY-MM-DD` with the day and the month padded to 2 digits. It must be a real day of the calendar, from `1900-01-01` to the IST day 14 years before `now` (IST = UTC + 5 h 30 min; 29 February becomes 28 February when the target year has no 29 February). Do the same steps as `packages/accounts/src/rules/date-of-birth.ts`.
- `checkMobile`: `toAsciiDigits`, 20 characters at most, remove each space and `-`, then `^(?:\+91|91|0)?([6-9][0-9]{9})$`.
- `checkEmail`: remove the ASCII white space at the 2 ends, change only `A-Z` to lower case, 254 characters at most, the pattern `^[a-z0-9._%+'-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$`, and no domain label starts or ends with `-`.
- `checkLogin`: 30 characters at most; a mobile number by `checkMobile` **without** the digit change, or, after `a-z` changes to capital letters, `^WBPRB[0-9]{2}R[0-9]{7}$`.
- `checkNewPassword`: `normalizePassword(password)` → the keys `account.error.passwordTooShort` and `account.error.passwordTooLong` on the field `password`; with `person`: `checkPasswordRules(normal, { name: <the value of checkName>, mobile, dateOfBirth })` → `account.error.passwordPersonalData` on `password`; then `password !== confirm` → `account.error.passwordMismatch` on `confirm`.
- `safeReturnTo`: the value is a text of 1 to 512 characters, `safePath(value) === value`, it matches `^/[A-Za-z0-9_/-]*(\?[A-Za-z0-9_=&-]*)?$` (so no `%`, no `:`, no `\`), and its path without the prefix `/bn` does not start with `/log-in`, `/log-out`, `/sign-up` or `/reset-password`. If not, `languageHref(PORTAL_ROUTES.profile, lang)`.

- [ ] **Step 1: Write the failing tests.**
  - `return-to.test.ts`: `TC-R1-44-05 safeReturnTo accepts only a safe path of this site`: with `en`: `/profile`, `/bn/profile`, `/account/change-mobile`, `/profile?tab=2` come back as they are. Each of `https://evil.example/`, `//evil.example/x`, `/\evil.example`, `/%2F%2Fevil.example`, `\\evil.example`, `javascript:alert(1)`, `/profile%0d%0aSet-Cookie:%20x=1`, `profile`, `''`, `null`, `undefined`, `['/profile', '/x']`, `/log-in`, `/log-out`, `/sign-up`, `/reset-password`, `/bn/log-in?returnTo=%2Fprofile`, `'/' + 'a'.repeat(2048)` gives `/profile`. `safeReturnTo('https://evil.example/', 'bn')` is `/bn/profile`. For each result: it does not start with `//` or `/\`, has no `:` before the first `/`, and has no character below U+0020.
  - `account-rules.test.ts` (each test compares the browser check with the server rule for each value of the test case):
    - `TC-R1-44-06 the name check accepts exactly the values that normalizeName accepts`: the 17 values of the test case. Accepted: `Riya Das`, `'  Riya   Das  '`, `রিয়া দাস`, `SK. RAHAMAN`, `D'Souza`, `Riya-Das`, 100 Latin letters, 100 Bengali code points, `রিয়া‌দাস` (with U+200C). For each accepted value, `value` is `normalizeName(value)`. Refused with `account.error.name`: `RIYA দাস`, `Riya2`, `.`, 101 Latin letters, `Riya‌Das` (Latin with U+200C), `<b>Riya</b>`. Refused with `account.error.nameRequired`: `''`, `'   '`. `at('en', 'account.error.name')` is `Enter your name in English letters or in Bengali letters, not both. Use 100 characters or fewer.`
    - `TC-R1-44-07 the date of birth check gives the same result as checkDateOfBirth`: with `now` `2026-12-10T18:29:59Z`: `2012-12-10` accepted, `2012-12-11` refused. With `now` `2026-12-10T18:30:00Z`: `2012-12-11` accepted, `2012-12-12` refused. With both: `1900-01-01` and `2004-02-29` accepted; `1899-12-31`, `2005-02-29`, `2004-13-01`, `2004-00-10` and an empty day refused with `account.error.dateOfBirth` (`Enter a real date of birth. You must be 14 years or older.`). For each value, `checkDateOfBirth` of `@prb/accounts` with the same text and the same `now` accepts or throws in the same way. The parts `{ day: '5', month: '2', year: '2004' }` give `2004-02-05`. 3 empty parts give `account.error.dateOfBirthRequired`.
    - `TC-R1-44-08 the mobile check gives the same result as normalizeRecipient('sms')`: `9876500011`, `98765 00011`, `98765-00011`, `+919876500011`, `09876500011` → `9876500011`. `987650001`, `98765000111`, `5876500011`, `''`, a text of 21 characters → `account.error.mobile` (`Enter your mobile number as 10 digits, like 9876543210`). For these 10 values `normalizeRecipient('sms', value)` gives the same value or throws. `৯৮৭৬৫০০০১১` → `9876500011` (the server refuses the Bengali digits; the screen sends the ASCII form).
    - `TC-R1-44-09 the email check gives the same result as normalizeRecipient('email')`: `riya.das@example.test` accepted; `'  Riya.Das@Example.TEST '` → `riya.das@example.test`; `o'brien@example.test` accepted; `riya@example`, `riya@-example.test`, `riya.example.test`, a local part of 65 characters, an address of 255 characters → `account.error.email` (`Enter your email ID, like name@example.com`); a local part of 64 characters and an address of 254 characters accepted; `''` → `account.error.emailRequired` (`Enter your email ID`); `o'brien+<b>x</b>@example.test` refused (TC-R1-44-83). Each value gives the same result as `normalizeRecipient('email', value)`.
    - `TC-R1-44-10 the password check gives the same result as normalizePassword and checkPasswordRules`: with the person of `N1` (`Riya Das`, `9876500011`, `2004-05-20`): `Abcdefgh1` → `passwordTooShort`; `Abcdefgh12` accepted; 128 code points accepted; 129 → `passwordTooLong`; `নীল-আকাশ-২০২৭-ঘর` accepted; a text that has 10 code points only in NFC (`ক` + U+09BC forms, as in the test case) accepted; `riya-das-pass`, `pw9876500011x`, `x20040520y` → `passwordPersonalData`; `x200504y` accepted; `Kantha-Stitch-2027` with the confirm `Kantha-Stitch-2028` → `passwordMismatch` on `confirm`. Without the person (reset): `riya-das-pass` accepted, `Abcdefgh1` → `passwordTooShort`. For each value the 2 functions of `@prb/accounts` accept or throw the same code.
    - `TC-R1-44-11 the log-in check gives the same result as parseLogin`: `9876500001`, `+91 98765 00001`, `WBPRB26R0000001`, `wbprb26r0000001` accepted, and the value is the text as typed; `WBPRB26R000001`, `12345`, a text of 31 characters → `account.error.login` (`Enter your 10-digit mobile number or your registration number, like WBPRB26R0412887`); `''` → `account.error.loginRequired` (`Enter your mobile number or registration number`). Each value gives the same result as `parseLogin`.
    - `TC-R1-44-43 (rule) a log-in password of 129 code points is too long`: `loginPasswordTooLong('a'.repeat(129))` is true; 128 → false.
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal exec vitest run test/account-rules.test.ts test/return-to.test.ts`. Expected: the import of `../lib/account-rules` fails.
- [ ] **Step 3: Commit.** `test(red): TC-R1-44-05, TC-R1-44-06, TC-R1-44-07, TC-R1-44-08, TC-R1-44-09, TC-R1-44-10, TC-R1-44-11`.
- [ ] **Step 4: Write the code.**
  - `packages/accounts/package.json`: add to `exports`, after `./name`:

    ```json
    "./password": {
      "types": "./dist/rules/password.d.ts",
      "default": "./dist/rules/password.js"
    }
    ```

  - `apps/portal/package.json`: move `"@prb/accounts": "workspace:*"` to `dependencies`. Run `pnpm install`.
  - `account-rules.ts` and `return-to.ts` as above. `account-rules.ts` imports only from `@prb/accounts/name`, `@prb/accounts/password`, `@prb/ui` and types: never from `@prb/accounts` or `@prb/notify` (their entry files have Node.js code). Catch `AccountRuleError` by its field `code`, not with `instanceof` of the main entry.
- [ ] **Step 5: Run.** The 2 files pass. `pnpm --filter portal test` passes (TC-R1-12-64 too: no forbidden text). `pnpm --filter @prb/accounts test` passes. `pnpm turbo run build --filter=portal` passes (the browser bundle has no Node.js import).
- [ ] **Step 6: Commit.** `feat: browser checks of the account screens and the safe return path`.

---

### Task 5: The API client, the bot check solver and the server loader

**Files:**

- Create: `apps/portal/lib/account-api.client.ts`, `apps/portal/lib/account-api.server.ts`, `apps/portal/lib/pow.ts`, `apps/portal/lib/bot-check.client.ts`
- Modify: `apps/portal/test/ui-boundary.test.ts` (the list `API_CLIENTS`)
- Test: `apps/portal/test/account-api-client.test.ts`, `apps/portal/test/account-api-server.test.ts`, `apps/portal/test/pow.test.ts`, `apps/portal/test/account-sources.test.ts`

**Interfaces:**

- Uses: the routes and the bodies of R1-06 (exact):

| Helper                   | Method and path                                    | Body keys                                                             | Success                                                    |
| ------------------------ | -------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `requestRegistrationOtp` | `POST /candidate/v1/otp/request`                   | `purpose` (`registration`), `channel`, `recipient`, `botCheck?`       | `202` `{ status, expiresInSeconds, resendAfterSeconds }`   |
| `verifyRegistrationOtp`  | `POST /candidate/v1/otp/verify`                    | `purpose` (`registration`), `channel`, `recipient`, `code`            | `200` `{ verified, verificationToken }`                    |
| `startRegistration`      | `POST /candidate/v1/registration/start`            | `name`, `dateOfBirth`, `mobile`, `verificationToken`, `botCheck?`     | `201` `{ registrationId, expiresInSeconds }`               |
| `setRegistrationEmail`   | `POST /candidate/v1/registration/email`            | `registrationId`, `email`, `verificationToken`                        | `204`                                                      |
| `completeRegistration`   | `POST /candidate/v1/registration/complete`         | `registrationId`, `password`                                          | `201` `{ registrationNumber }`                             |
| `logIn`                  | `POST /candidate/v1/session`                       | `login`, `password`, `botCheck?`                                      | `200` `{ registrationNumber }`                             |
| `logOut`                 | `DELETE /candidate/v1/session`                     | no body                                                               | `204`                                                      |
| `readSessionTimes`       | `GET /candidate/v1/session`                        | no body                                                               | `200` `{ idleExpiresInSeconds, absoluteExpiresInSeconds }` |
| `extendSession`          | `POST /candidate/v1/session/extend`                | `{}`                                                                  | `204`                                                      |
| `requestResetOtp`        | `POST /candidate/v1/password-reset/otp`            | `login`, `botCheck?`                                                  | `202` as the OTP request                                   |
| `verifyResetOtp`         | `POST /candidate/v1/password-reset/verify`         | `login`, `code`                                                       | `200` `{ verified, verificationToken }`                    |
| `completeReset`          | `POST /candidate/v1/password-reset/complete`       | `login`, `verificationToken`, `newPassword`                           | `204`                                                      |
| `requestContactOtp`      | `POST /candidate/v1/account/contact-change/otp`    | `channel`, `target`, `newValue`, `oldToken` (only for `target` `new`) | `202` as the OTP request                                   |
| `verifyContactOtp`       | `POST /candidate/v1/account/contact-change/verify` | `channel`, `target`, `newValue`, `code`                               | `200` `{ verified, verificationToken }`                    |
| `changeContact`          | `POST /candidate/v1/account/contact-change`        | `channel`, `newValue`, `oldToken`, `newToken`                         | `204`                                                      |
| `requestChallenge`       | `POST /candidate/v1/bot-check/challenge`           | `action`                                                              | `200` `{ challenge, difficultyBits, expiresInSeconds }`    |

The ValidationPipe of `C` and `O` refuses a body with another key (400), so a helper never sends a key with the value `undefined` and never sends `botCheck` or `oldToken` when it has none.

- Produces:

```ts
// lib/account-api.client.ts ('use client')
export const ACCOUNT_API_TIMEOUT_MS = 10_000;
export interface BotCheckSolution {
  challenge: string;
  nonce: string;
}
export interface OtpSent {
  expiresInSeconds: number;
  resendAfterSeconds: number;
}
export interface Verified {
  verificationToken: string;
}
export type Channel = 'sms' | 'email';
export type BotAction = 'otp_request' | 'registration' | 'login';
export function requestRegistrationOtp(input: {
  channel: Channel;
  recipient: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<OtpSent>>;
export function verifyRegistrationOtp(input: {
  channel: Channel;
  recipient: string;
  code: string;
}): Promise<ApiResult<Verified>>;
export function startRegistration(input: {
  name: string;
  dateOfBirth: string;
  mobile: string;
  verificationToken: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<{ registrationId: string; expiresInSeconds: number }>>;
export function setRegistrationEmail(input: {
  registrationId: string;
  email: string;
  verificationToken: string;
}): Promise<ApiResult<null>>;
export function completeRegistration(input: {
  registrationId: string;
  password: string;
}): Promise<ApiResult<{ registrationNumber: string }>>;
export function logIn(input: {
  login: string;
  password: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<{ registrationNumber: string }>>;
export function logOut(): Promise<ApiResult<null>>;
export function readSessionTimes(): Promise<
  ApiResult<{ idleExpiresInSeconds: number; absoluteExpiresInSeconds: number }>
>;
export function extendSession(): Promise<ApiResult<null>>;
export function requestResetOtp(input: {
  login: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<OtpSent>>;
export function verifyResetOtp(input: {
  login: string;
  code: string;
}): Promise<ApiResult<Verified>>;
export function completeReset(input: {
  login: string;
  verificationToken: string;
  newPassword: string;
}): Promise<ApiResult<null>>;
export function requestContactOtp(input: {
  channel: Channel;
  target: 'old' | 'new';
  newValue: string;
  oldToken?: string;
}): Promise<ApiResult<OtpSent>>;
export function verifyContactOtp(input: {
  channel: Channel;
  target: 'old' | 'new';
  newValue: string;
  code: string;
}): Promise<ApiResult<Verified>>;
export function changeContact(input: {
  channel: Channel;
  newValue: string;
  oldToken: string;
  newToken: string;
}): Promise<ApiResult<null>>;
export function requestChallenge(
  action: BotAction,
): Promise<ApiResult<{ challenge: string; difficultyBits: number; expiresInSeconds: number }>>;

// lib/pow.ts (no import)
export function sha256(bytes: Uint8Array): Uint8Array; // 32 bytes
export function hasLeadingZeroBits(hash: Uint8Array, bits: number): boolean;
/** The bits of the payload of `<payload>.<signature>`, 1 to 32; null for a bad form. */
export function challengeBits(challenge: string): number | null;
/**
 * The first n (from 0) for which SHA-256 of `<challenge>:<n.toString(36)>` starts with the zero
 * bits of the challenge: the same nonce as solveChallenge of @prb/bot-check. The loop works in
 * slices of sliceMs (default 12) and then calls pause (default: a setTimeout of 0). null: a bad
 * challenge, the signal aborted, or limitMs (default 60 000) ended.
 */
export function solvePow(
  challenge: string,
  options?: {
    sliceMs?: number;
    limitMs?: number;
    signal?: AbortSignal;
    now?: () => number;
    pause?: () => Promise<void>;
  },
): Promise<string | null>;

// lib/bot-check.client.ts ('use client')
/**
 * Calls call(). On 428 bot_check_required: onSolving(true), requestChallenge(action), solvePow,
 * call(solution), onSolving(false). A second 428, a failed challenge request or no nonce gives
 * { ok: false, kind: 'bot_check_failed' }. Never a third call.
 */
export function withBotCheck<T>(
  action: BotAction,
  call: (botCheck?: BotCheckSolution) => Promise<ApiResult<T>>,
  onSolving?: (solving: boolean) => void,
): Promise<ApiResult<T>>;

// lib/account-api.server.ts ('server-only')
export interface AccountView {
  registrationNumber: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}
/** GET /candidate/v1/account with the session cookie. 1 call for each request (cache of React). */
export const loadAccountView: (sessionToken: string | undefined) => Promise<Loaded<AccountView>>;
/** The user of the shell header, or undefined (no cookie, 401, an error or a time-out). Never throws. */
export function loadSessionUser(sessionToken: string | undefined): Promise<PortalUser | undefined>;
```

Rules of the client file:

- 1 private function sends each request: `fetch(path, { method, headers: { 'content-type': 'application/json' }, body, credentials: 'same-origin', cache: 'no-store', signal })`. The path is a fixed text with no query. The signal comes from an `AbortController` that a `setTimeout` of `ACCOUNT_API_TIMEOUT_MS` aborts (so the fake timers of a test can move it); clear the timer after the answer.
- The expected status with a JSON body of the expected form gives `{ ok: true, value }` with only the fields of the interface (never a spread of the body). The expected `204` gives `{ ok: true, value: null }`.
- A body `{ error: <a code of AccountErrorCode> }` with a status from 400 to 499 gives `{ ok: false, kind: 'code', status, code, retryAfter: res.headers.get('Retry-After') }`. The body of a `429` has no seconds: only the header has them.
- Each other case gives `{ ok: false, kind: 'unavailable' }`: status 500 or more, the code `internal_error`, `unsupported_media_type` or an unknown code, a body that is not JSON, a status that the helper does not expect, a rejected `fetch`, an abort.
- No helper uses `console`, a storage or `document.cookie`. No helper puts a value into a path.
- `account-api.server.ts` uses `candidateApiUrl()`, `SESSION_COOKIE` and `CANDIDATE_API_TIMEOUT_MS` as `lib/candidate-api.server.ts` does. `Loaded<T>` is the type of that file.

`pow.ts`: a plain SHA-256 on `Uint32Array` words. `solvePow` makes the bytes of `<challenge>:` 1 time, keeps the hash state after its full 64-byte blocks, and for each nonce does only the last 1 or 2 blocks. It reads the bits with `challengeBits` (base64url of the payload with `atob`, then `JSON.parse`, then `bits` is a whole number from 1 to 32).

- [ ] **Step 1: Write the failing tests.**
  - `account-api-client.test.ts` (jsdom; `fetch` is a `vi.fn()` on `globalThis`):
    - `TC-R1-44-14 each helper sends the method, the path, the headers and only the keys of its DTO`: call each of the 13 helpers of the test case 1 time (OTP request, OTP verify, start, email, complete, log-in, log-out, reset OTP, reset verify, reset complete, contact OTP, contact verify, contact change). For each call: the method is `POST` (`DELETE` for `logOut`); the path is the path of the table, with no `?`; `headers['content-type']` is `application/json`; `credentials` is `same-origin`; `cache` is `no-store`; `Object.keys(JSON.parse(body)).sort()` is exactly the keys of the table. `requestContactOtp` with `target: 'old'` has no key `oldToken`. A call with no `botCheck` has no key `botCheck`.
    - `TC-R1-44-14 a 202 gives the 2 times and a 429 gives the header Retry-After`: `202` `{ status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 }` → `{ ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } }`. `429` `{ error: 'too_many_requests', requestId: 'r' }` with the header `Retry-After: 120` → `{ ok: false, kind: 'code', status: 429, code: 'too_many_requests', retryAfter: '120' }`.
    - `TC-R1-44-14 no helper writes to the console, a storage or a cookie`: spies on `console.log`, `console.info`, `console.debug`, `console.warn`, `console.error`, `Storage.prototype.setItem` and the setter of `document.cookie` have 0 calls after all calls (success and failure).
    - `TC-R1-44-02 each unknown answer gives the text of account.error.server`: for each helper and each of: (a) `500` `{"error":"internal_error","requestId":"r1"}`; (b) `422` `{"error":"new_unknown_code","requestId":"r2"}`; (c) `200` with the body `<html>`; (d) `502` with an empty body; (e) `fetch` rejects with `new TypeError('Failed to fetch')` → the result is `{ ok: false, kind: 'unavailable' }`, and `accountErrorMessage('en', <the context of the helper>, result)` is `We could not complete this now. Try again in a few minutes.` and does not contain `r1`, `r2`, `new_unknown_code`, `TypeError`, `502` or `<html>`.
    - `TC-R1-44-02 (f) a request with no answer is aborted after 10 000 ms`: with `vi.useFakeTimers()` and a `fetch` that rejects with an `AbortError` when its signal aborts: after `vi.advanceTimersByTime(9_999)` the signal is not aborted; after 1 ms more it is aborted and the result is `{ ok: false, kind: 'unavailable' }`. `ACCOUNT_API_TIMEOUT_MS` is `10_000`.
    - `TC-R1-44-35 (client) withBotCheck solves 1 challenge and sends the request again`: `call` gives `428 bot_check_required` then success; a `requestChallenge` answer with a real challenge of 8 bits (see `pow.test.ts`) → `call` ran 2 times, the second time with `{ challenge, nonce }`; `onSolving` got `true` then `false`. When the second answer is `428` again → `{ ok: false, kind: 'bot_check_failed' }` and `call` ran exactly 2 times.
  - `pow.test.ts` (node):
    - `R1-44 pow: sha256 is the SHA-256 of node:crypto`: for texts of 0, 1, 55, 56, 63, 64, 65, 119, 120 and 300 bytes, `Buffer.from(sha256(bytes)).toString('hex')` is `createHash('sha256').update(bytes).digest('hex')`.
    - `TC-R1-44-35 (solver) solvePow gives the nonce of solveChallenge and the adapter accepts it`: `const adapter = createPowAdapter({ redis: { set: async () => 'OK' } as unknown as Redis, hmacKey: 'k'.repeat(32), difficultyBits: 8, challengeTtlSeconds: 300 })`; for 20 challenges of `adapter.issue('login')`: `await solvePow(challenge)` is `solveChallenge(challenge)`, and `await adapter.verify('login', { challenge, nonce })` is `true`. With `difficultyBits: 16`, 1 challenge solves in less than 20 s.
    - `R1-44 pow: a bad challenge, an abort and the time limit give null`: `solvePow('x')` → `null`; an aborted signal → `null`; `limitMs: 0` → `null`. `hasLeadingZeroBits` gives the same result as `hasZeroBits` of `packages/bot-check/src/pow.ts` (copy its 6 lines into the test as the reference) for 1 000 random hashes and the bits 1, 7, 8, 9, 18.
  - `account-api-server.test.ts` (node, `fetch` mocked, `CANDIDATE_API_URL` set):
    - `TC-R1-44-40 (header user) loadSessionUser gives the name and the registration number, or nothing`: `200` with the 5 fields → `{ name: 'ANANYA MONDAL', registrationNo: 'WBPRB26R0000001' }`, and the request has the header `cookie: __Host-prb_session=<token>` and `cache: 'no-store'`; no token → `undefined` and no request; `401`, `500`, a rejected `fetch` → `undefined` (no throw).
    - `TC-R1-44-47 (loader) loadAccountView gives unauthorized with no session`: no token → `{ status: 'unauthorized' }`, no request; `401` → `{ status: 'unauthorized' }`; `500` → throws.
  - `account-sources.test.ts` (node): `TC-R1-44-15 the account sources use no storage, no console and no secret in a URL`: read each file of `lib/account-*.ts`, `lib/pow.ts`, `lib/bot-check.client.ts`, `lib/otp-state.ts`, `lib/return-to.ts`, `components/account/**`, and `app/**/{sign-up,log-in,log-out,reset-password,account}/**`. The list must have 1 file or more. No file contains `localStorage`, `sessionStorage`, `document.cookie`, `indexedDB`, `console.log`, `console.info` or `console.debug`. No file has `URLSearchParams`, `router.push(`, `location.assign(`, `href=` or a template text that starts with `/` on a line that also has one of the words `code`, `password`, `verificationToken`, `oldToken`, `newToken`, `registrationId` (build the forbidden words from parts, so the test file does not find itself).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal exec vitest run test/account-api-client.test.ts test/account-api-server.test.ts test/pow.test.ts test/account-sources.test.ts`. Expected: the imports fail; `account-sources.test.ts` fails because `lib/pow.ts` and `lib/bot-check.client.ts` are not there (the list has the files of Tasks 3 and 4 only: make the test also expect `lib/account-api.client.ts` in the list).
- [ ] **Step 3: Commit.** `test(red): TC-R1-44-02, TC-R1-44-14, TC-R1-44-15, TC-R1-44-35 (solver and client), TC-R1-44-40 (header user), TC-R1-44-47 (loader)`.
- [ ] **Step 4: Write the code.** The 4 files. In `test/ui-boundary.test.ts`, `API_CLIENTS` becomes `new Set(['lib/candidate-api.server.ts', 'lib/candidate-api.client.ts', 'lib/account-api.server.ts', 'lib/account-api.client.ts'])`, and its comment names R1-44.
- [ ] **Step 5: Run.** The 4 files pass. `pnpm --filter portal test` passes (TC-R1-38-89 and TC-R1-12-64 too).
- [ ] **Step 6: Commit.** `feat: API client, proof-of-work solver and account loader of the account screens`.

---

### Task 6: The shared parts of the screens and the shell

**Files:**

- Create: `apps/portal/lib/no-store-paths.ts`, `apps/portal/lib/account-paths.ts`, `apps/portal/lib/otp-state.ts`, `apps/portal/lib/use-hydrated.ts`, `apps/portal/lib/use-busy.ts`, `apps/portal/components/account/FormParts.tsx`, `apps/portal/components/account/useDocumentTitle.ts`, `apps/portal/components/account/useOtp.ts`, `apps/portal/components/account/OtpPanel.tsx`
- Modify: `apps/portal/proxy.ts`, `apps/portal/app/layout.tsx`, `apps/portal/lib/portal-env.ts`
- Test: `apps/portal/test/otp-state.test.ts`, `apps/portal/test/account-otp-panel.test.ts`, `apps/portal/test/account-paths.test.ts`; modify `apps/portal/test/security.test.ts` (1 new test)

**Interfaces:**

```ts
// lib/no-store-paths.ts (no import: proxy.ts uses it)
/** True for /sign-up, /sign-up/done, /log-in, /log-out, /reset-password, /account/change-mobile,
 *  /account/change-email and the same paths under /bn. */
export function isAccountPath(pathname: string): boolean;

// lib/account-paths.ts
export const ACCOUNT_ROUTES = {
  signUp: '/sign-up',
  signUpDone: '/sign-up/done',
  logIn: '/log-in',
  logOut: '/log-out',
  resetPassword: '/reset-password',
  changeMobile: '/account/change-mobile',
  changeEmail: '/account/change-email',
} as const;
/** True for /sign-up, /log-in, /reset-password and the same under /bn (with or without a query). */
export function isFlowPath(path: string): boolean;
export type LogInNotice = 'logged-out' | 'session-ended';
export function parseNotice(value: string | string[] | undefined): LogInNotice | undefined;
/** /log-in or /bn/log-in, with returnTo (encoded) and notice when given. */
export function logInHrefFor(
  lang: Lang,
  options?: { returnTo?: string; notice?: LogInNotice },
): string;

// lib/portal-env.ts
/** OTP_MAX_TRIES: the tries of 1 code, the same value as the setting of the OTP service.
 *  Default 5. Another form than a whole number in the range of loadOtpConfig throws. */
export function otpMaxTries(): number;

// lib/otp-state.ts (no React)
export interface OtpState {
  phase: 'idle' | 'sent';
  sendId: number; // +1 for each accepted send: the key of OtpInput
  triesLeft: number;
  expiresAt: number | null; // epoch ms of the browser clock
  resendAt: number | null; // epoch ms
  expired: boolean;
  error: { key: AccountMessageKey; params?: Record<string, string> } | null;
}
export type OtpEvent =
  | { type: 'sent'; now: number; expiresInSeconds: number; resendAfterSeconds: number }
  | { type: 'sendLimited'; now: number; retryAfter: string | null }
  | { type: 'invalid' }
  | { type: 'verifyLimited'; retryAfter: string | null }
  | { type: 'expired' }
  | { type: 'failed'; key: AccountMessageKey }
  | { type: 'reset' };
export function initialOtpState(maxTries: number): OtpState;
export function otpReducer(
  maxTries: number,
  lang: Lang,
  channel: 'sms' | 'email',
): (state: OtpState, event: OtpEvent) => OtpState;

// components/account/useOtp.ts ('use client')
export interface OtpControl {
  state: OtpState;
  sending: boolean;
  verifying: boolean;
  solving: boolean;
  /** The seconds to the next send (from resendAt), 0 when a send is possible. */
  waitSeconds: number;
  /** Sends a code (first send and resend). No request while a request runs. */
  send(): Promise<void>;
  /** Verifies. No request for a code that is not 6 digits, with no tries left, or after the expiry. */
  verify(code: string): Promise<void>;
  reset(): void;
}
export function useOtp(options: {
  lang: Lang;
  channel: 'sms' | 'email';
  maxTries: number;
  send: () => Promise<ApiResult<OtpSent>>; // the host wraps it in withBotCheck if needed
  verify: (code: string) => Promise<ApiResult<Verified>>;
  sendContext: ErrorContext;
  verifyContext: ErrorContext;
  onVerified: (verificationToken: string) => void | Promise<void>;
  onUnauthorized?: () => void; // a 401 of a route with a session
}): OtpControl;

// components/account/OtpPanel.tsx ('use client')
/** The code form: OtpInput, the validity text, the 2 live regions and the button Verify. */
export function OtpPanel(props: {
  lang: Lang;
  control: OtpControl;
  idPrefix: string;
  action: string; // action: the path of the page
  sentTo?: string; // the masked recipient; undefined: `hint` shows and no "Sent to"
  hint?: string;
}): ReactElement | null; // null while state.phase is 'idle'

// components/account/FormParts.tsx
export function NoScriptNotice(props: { lang: Lang }): ReactElement; // <noscript> + Notice warning
/** An error of a call. With `field`: an ErrorSummary. Without: a Notice danger (role="alert") that
 *  takes the focus, with the links under the text. */
export function FormAlert(props: {
  lang: Lang;
  errors: readonly { field?: string; message: string }[];
  links?: readonly { label: string; href: string }[];
}): ReactElement | null;
export function StatusLine(props: { id?: string; children: ReactNode }): ReactElement; // role="status"
export function HelpLine(props: { lang: Lang; text: string; helpline: string }): ReactElement;
export function StepHeading(props: { id: string; children: ReactNode }): ReactElement; // h2 tabindex -1

// components/account/useDocumentTitle.ts ('use client')
/** document.title = pageTitle(parts, { error }) of @prb/ui after each change. */
export function useDocumentTitle(parts: readonly string[], error: boolean): void;

// lib/use-hydrated.ts, lib/use-busy.ts ('use client')
export function useHydrated(): boolean; // useSyncExternalStore: false on the server, true in the browser
/** run(task) starts the task only when no task runs (a ref, not only state). */
export function useBusy(): { busy: boolean; run(task: () => Promise<void>): void };
```

Behaviour of `otpReducer` (owner answer 7: 5 tries, 600 s, 60 s):

- `sent`: phase `sent`, `sendId + 1`, `triesLeft = maxTries`, `expiresAt = now + expiresInSeconds * 1000`, `resendAt = now + resendAfterSeconds * 1000`, `expired` false, `error` null.
- `invalid`: `triesLeft - 1` (never below 0). The error is `account.error.otpWrongSms` or `account.error.otpWrongEmail` with `{n}`, or `account.error.otpNoTries` at 0.
- `verifyLimited`: the error `account.error.otpVerifyLimit` with `{time}` (or the `...Later` key). `triesLeft` does not change.
- `sendLimited`: the error `account.error.otpSendLimit` with `{time}` (or `...Later`); `resendAt = now + seconds * 1000` when the header is a valid number; the phase does not change (the boxes do not show after a first send that was limited).
- `expired`: `expired` true, the error `account.error.otpExpired`.
- `reset`: the initial state, with the same `sendId`.

Behaviour of `useOtp` and `OtpPanel`:

- A timer sets `expired` at `expiresAt`. A timer sets the text of the resend live region at `resendAt`.
- `OtpPanel` renders `<form method="post" action={action} noValidate>` with `OtpInput` (`key={state.sendId + ':' + clearCount}`, `id={idPrefix + '-otp'}`, `name="otp"`, `sentTo`, `hint`, `error`, `resendAfter={control.waitSeconds at the mount}`, `resendToken={state.sendId}`, `onResend={control.send}`), then `<p className="rb-hint">` with `account.otp.valid` (`{time}` = `formatWait(lang, expiresInSeconds)`), then `StatusLine` (shows `account.error.otpExpired` after the expiry, and `account.status.botCheck` while `solving`), then a region `<p className="rb-sr" aria-live="polite">` that gets exactly 2 texts for each send: `account.otp.resendWait` (`{time}` = `formatWait(lang, resendAfterSeconds)`) after the send and `account.status.resendReady` at `resendAt`; then the button `Verify` (`Button variant="primary" type="submit"`, `busy`, `busyLabel`, `disabled` before the hydration, `inactive` and `describedBy` when `triesLeft` is 0 or `expired`).
- The submit reads the code with `new FormData(form).getAll('otp').join('')`. A code that does not match `^[0-9]{6}$` shows `account.otp.incomplete` (`Enter the 6-digit code`) as the error of `OtpInput` and sends no request.
- After a `422 otp_invalid`, `clearCount + 1` (the boxes mount again and are empty) and the focus goes to `#<idPrefix>-otp`. After an accepted send, the focus goes to `#<idPrefix>-otp`.
- A verified code calls `onVerified(token)`. The token is not kept in `OtpState`.

- [ ] **Step 1: Write the failing tests.**
  - `otp-state.test.ts`:
    - `TC-R1-44-13 (a) each wrong code takes 1 try and the text names the tries left`: `maxTries` 5, after `sent`: 4 events `invalid` → `triesLeft` 4, 3, 2, 1 and `at('en', error.key, error.params)` is `The code is wrong or expired. Check the SMS and try again. Tries left: 4.` (then 3, 2, 1). With the channel `email`: `... Check the email and try again. Tries left: 4.`
    - `TC-R1-44-13 (b) the 5th wrong code leaves no try`: `triesLeft` 0, the text `You have no tries left for this code. Get a new code.`
    - `TC-R1-44-13 (c) an accepted send gives 5 tries and no error`: event `sent` → `triesLeft` 5, `error` null, `sendId` is 1 more.
    - `TC-R1-44-13 (d) a limited verify shows the wait and keeps the tries`: `verifyLimited` with `'120'` → the text `Too many tries. Try again in 2 minutes.`; `triesLeft` is the same.
    - `TC-R1-44-26 (state) a limited first send keeps the phase idle and sets the wait`: `sendLimited` with `'900'` from `idle` → phase `idle`, `resendAt` is `now + 900_000`, the text `You asked for too many codes. Try again in 15 minutes.`
    - `TC-R1-44-24 (state) the expiry sets the text`: `expired` → `This code has expired. Get a new code.`
  - `account-otp-panel.test.ts` (jsdom, `createElement`, a host component that calls `useOtp` with `vi.fn()` calls and renders `OtpPanel`; fake timers):
    - `TC-R1-44-12 (d) Verify with 5 digits sends no request and shows the error`: after a send, type `12345`, submit → `verify` has 0 calls; the text `Enter the 6-digit code` is in the element that `aria-describedby` of box 1 names.
    - `TC-R1-44-12 (a) to (c) the value that goes to verify is 6 ASCII digits`: paste `১২৩৪৫৬`, submit → `verify` got `'123456'`.
    - `TC-R1-44-13 (b) with no tries left Verify is inactive and has the reason as its description`: after 5 answers `422 otp_invalid`: the button has `aria-disabled="true"`, `aria-describedby` names an element with the text `You have no tries left for this code. Get a new code.`; a 6th submit gives no call. After the resend wait, `Resend OTP` is enabled; an accepted send gives empty boxes, no error text and `Verify` with no `aria-disabled`.
    - `TC-R1-44-23 (panel) after a wrong code the boxes are empty and the focus is on box 1`: the 6 inputs have the value `''`, `aria-invalid="true"`, and `document.activeElement` is box 1.
    - `TC-R1-44-24 (panel) no verify request goes for an expired code`: answer `expiresInSeconds: 600`; the text `The code is valid for 10 minutes.` shows; after 599 000 ms no element with `role="status"` has the expiry text; after 1 000 ms more the element with `role="status"` has `This code has expired. Get a new code.`; a submit of 6 digits gives 0 calls of `verify`.
    - `TC-R1-44-25 (panel) the live region gets 2 texts for each send`: record each text of the `aria-live="polite"` region with a `MutationObserver`; after the send (`resendAfterSeconds: 60`) and 60 000 ms: the texts are exactly `You can get a new code in 1 minute.` and `You can now get a new code.`; the resend button shows `Resend OTP in 1:00`, then `Resend OTP in 0:42` after 18 000 ms, then `Resend OTP`.
    - `TC-R1-44-32 (panel) a double submit sends 1 verify`: 2 submits before the first promise resolves → 1 call; the button has `aria-busy="true"` and the text `Verifying…`.
    - `TC-R1-44-16 (otp form) the code form posts and has no query`: `form.getAttribute('method')` is `post`; `action` has no `?`.
    - `TC-R1-44-17 (otp) the code field has the legend, the labels and the autocomplete`: a `fieldset` with the `legend` `Enter the 6-digit OTP`; `autocomplete="one-time-code"` only on box 1; `inputmode="numeric"` on the 6 boxes; `aria-label` `Digit 1 of 6` to `Digit 6 of 6`.
  - `account-paths.test.ts`:
    - `TC-R1-44-81 (shell) isFlowPath is true only for the sign-up, log-in and reset pages`: true for `/sign-up`, `/bn/sign-up`, `/log-in?returnTo=%2Fprofile`, `/bn/log-in`, `/reset-password`, `/bn/reset-password`; false for `/`, `/bn`, `/sign-up/done`, `/log-out`, `/account/change-mobile`, `/profile`, `/log-in-x`.
    - `TC-R1-44-47 (paths) logInHrefFor makes the log-in URL`: `logInHrefFor('en', { returnTo: '/account/change-mobile', notice: 'session-ended' })` is `/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended`; `logInHrefFor('bn', { notice: 'logged-out' })` is `/bn/log-in?notice=logged-out`; `logInHrefFor('en')` is `/log-in`. `parseNotice('logged-out')` and `parseNotice('session-ended')` come back; `parseNotice('x')`, `parseNotice(['logged-out'])`, `parseNotice(undefined)` give `undefined`.
    - `R1-44 setting: otpMaxTries reads OTP_MAX_TRIES`: not set → 5; `'3'` → 3; `'0'`, `'abc'`, `'5.5'` → throws `OTP_MAX_TRIES must be a whole number`.
  - `security.test.ts`, new test `TC-R1-44-77 (proxy) the account pages are never kept`: for each of `/sign-up`, `/sign-up/done`, `/log-in`, `/log-out`, `/reset-password`, `/account/change-mobile`, `/account/change-email` and the 7 paths under `/bn`: `proxy(new NextRequest('http://localhost' + path)).headers.get('Cache-Control')` is `no-store`, and the answer has a `Content-Security-Policy` with a nonce. `/` has no `Cache-Control` from the proxy. The policy has no `worker-src` and `connect-src 'self'` (the solver needs no change of the policy).
- [ ] **Step 2: Run and see the failure.** `pnpm --filter portal exec vitest run test/otp-state.test.ts test/account-otp-panel.test.ts test/account-paths.test.ts test/security.test.ts`. Expected: the imports fail; the new test of `security.test.ts` fails with `expected null to be 'no-store'`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-44-12, TC-R1-44-13, TC-R1-44-77 (proxy), panel parts of TC-R1-44-16, -17, -23, -24, -25, -26, -32, -47, -81`.
- [ ] **Step 4: Write the code.**
  - The new files as above.
  - `proxy.ts`: `if (NO_STORE_PATHS.has(pathname) || isAccountPath(pathname)) response.headers.set('Cache-Control', 'no-store');` with `import { isAccountPath } from './lib/no-store-paths';`. `no-store-paths.ts` has no import (the proxy must not load `@prb/ui`).
  - `portal-env.ts`: `otpMaxTries()`. Read `packages/notify/src/config.ts` for the range of `OTP_MAX_TRIES` and use the same range.
  - `app/layout.tsx`:

    ```tsx
    const { lang, path, display } = await requestShellContext();
    const flow = isFlowPath(path);
    // A flow page has only the brand, so it needs no user. An error of C gives no user.
    const user = flow ? undefined : await loadSessionUser((await cookies()).get(SESSION_COOKIE)?.value);
    ...
    <PortalShell ... user={user} flow={flow} currentNav={currentNavOf(path)}>
    ```
- [ ] **Step 5: Run.** The 4 files pass. `pnpm --filter portal test` passes. Build, then `pnpm --filter portal exec playwright test --project=chromium` and `--project=profile` pass (the layout change must not break R1-38 and R1-12).
- [ ] **Step 6: Commit.** `feat: OTP step, form parts and shell wiring of the account screens`.

---

### Task 7: Registration (`/sign-up`, `/sign-up/done`)

**Files:**

- Create: `apps/portal/components/account/SignUpFlow.tsx`, `apps/portal/components/account/sign-up-page.tsx`, `apps/portal/app/sign-up/page.tsx`, `apps/portal/app/sign-up/done/page.tsx`, `apps/portal/app/bn/sign-up/page.tsx`, `apps/portal/app/bn/sign-up/done/page.tsx`
- Test: `apps/portal/test/account-sign-up.test.ts`, `apps/portal/e2e/account/sign-up.spec.ts`, `apps/portal/e2e/account/sign-up-errors.spec.ts`

**Interfaces:**

- Uses: Tasks 2 to 6; `ApplicationStepper`, `PageHeader`, `TextField`, `DateOfBirth`, `ErrorSummary`, `Notice`, `Identifier`, `Button`, `pageTitle`, `languageHref`, `loadSiteSettings` of `@prb/ui`; `redirect` of `next/navigation`; `cookies` of `next/headers`.
- Produces:

```ts
// components/account/sign-up-page.tsx (server)
/** /sign-up: a session that is valid goes to /profile (or /bn/profile). If not: SignUpFlow. */
export function signUpPage(lang: Lang): Promise<ReactElement>;
/** /sign-up/done: no session goes to the log-in page. If not: the registration number and the name. */
export function signUpDonePage(lang: Lang): Promise<ReactElement>;
export function signUpMetadata(lang: Lang, page: 'flow' | 'done'): Metadata;

// components/account/SignUpFlow.tsx ('use client')
export function SignUpFlow(props: { lang: Lang; maxTries: number; now?: () => Date }): ReactElement;
```

The flow (all state in React memory; the URL is `/sign-up` for the 3 steps):

1. **Step 1, "Your details".** Fields: name (`TextField id="name"`, `autoComplete="name"`, `spellCheck={false}`, `required`, `maxLength={400}`), date of birth (`DateOfBirth id="dob" name="dob" required`), mobile (`TextField id="mobile"`, `prefix="+91"`, `type="tel"`, `inputMode="numeric"`, `autoComplete="tel-national"`, `required`, `maxLength={20}`). Button `Send OTP` (submit of the details form).
   - `Send OTP`: `checkName`, `checkDateOfBirth(parts, now())`, `checkMobile`. Errors: `ErrorSummary` in the order of the fields (links to `name`, `dob-day`, `mobile`), the text under each field, `document.title` with `Error: `, no request.
   - No error: `withBotCheck('otp_request', (botCheck) => requestRegistrationOtp({ channel: 'sms', recipient: mobile, ...(botCheck ? { botCheck } : {}) }))`. `202`: the 3 fields are read-only, the button `Change these details` shows (it goes back to the edit state and calls `control.reset()`), and `OtpPanel` shows with `sentTo={maskMobile(mobile)}`.
   - `onVerified(token)`: `withBotCheck('registration', (botCheck) => startRegistration({ name, dateOfBirth, mobile, verificationToken: token, ...(botCheck ? { botCheck } : {}) }))`. The name goes as typed; the server makes the stored form. `201`: keep `registrationId` in memory and go to step 2. `409`: `FormAlert` with `account.error.mobileTaken` and the links `Log in` (`/log-in`) and `reset your password` (`/reset-password`), in the language of the page. `422 verification_invalid`: `account.error.verificationInvalid`, `control.reset()`, the fields keep their values and are not read-only. `400`: `account.error.badRequest` in the `ErrorSummary` with the link to `name`. A `428` does not use the token (R1-06), so the second call sends the same token.
2. **Step 2, "Email ID".** Field: email (`TextField id="email"`, `type="email"`, `autoComplete="email"`, `spellCheck={false}`, `required`, `maxLength={320}`). `Send OTP` → `checkEmail` → `requestRegistrationOtp({ channel: 'email', recipient })` with `withBotCheck`. `OtpPanel` with `sentTo={maskEmail(email)}`. `onVerified`: `setRegistrationEmail({ registrationId, email, verificationToken })`. `204`: step 3. `409`: `account.error.emailTaken` with the link `Log in`; the field is not read-only, keeps its value and gets the focus. `422 registration_expired`: see step 3.
3. **Step 3, "Password".** Fields: `Password` (`id="password"`, `type="password"`, `autoComplete="new-password"`, `required`, `maxLength={512}`, `hint` = `account.password.rules`) and `Confirm password` (`id="confirm"`, the same attributes, no hint). Button `Create account` (`busyLabel` `Creating account…`).
   - `checkNewPassword(password, confirm, { name: <value of checkName>, mobile, dateOfBirth })`. An error shows under its field and in the summary; no request.
   - `completeRegistration({ registrationId, password })` inside `useBusy().run`. `201`: `window.location.assign(languageHref('/sign-up/done', lang))` (a full page load: the memory with the password and the IDs is gone, and the layout reads the new session).
   - `422 password_too_short`, `password_too_long`, `password_personal_data`: the text under `Password`; the 2 password fields mount again and are empty; the step stays 3.
   - `kind: 'unavailable'`: `account.error.server`; set `completeUnknown = true` (the request can have made the account).
   - `422 registration_expired`: with `completeUnknown`, `account.error.registrationMaybeDone` and the link `Log in`; if not, `account.error.registrationExpired` and the button `Start again`. `Start again` opens step 1 with the name, the date of birth and the mobile number in the fields (`defaultValue`), no OTP boxes, no token and no registration ID.
   - `409`: `account.error.accountTakenNow` with the link `Log in` and the button `Start again`.
   - `422 registration_incomplete`: `account.error.registrationIncomplete` and step 2.
4. Each step has `StepHeading` (`h2`); after a step change the focus goes to it. `useDocumentTitle([<step name>, 'Sign up'], hasErrors)`: `Your details – Sign up – WBPRB`, `Email ID – Sign up – WBPRB`, `Password – Sign up – WBPRB`.
5. While `withBotCheck` solves, a `StatusLine` of the step shows `account.status.botCheck`.
6. Each form is `<form method="post" action={languageHref('/sign-up', lang)} noValidate>`. Each submit button is `disabled` until `useHydrated()` is true. `NoScriptNotice` is at the top.

`/sign-up/done` (server): `loadAccountView(token)`; `unauthorized` → `redirect(logInHrefFor(lang))`. The page shows a `Notice tone="success"` with `Your account is ready`, the `h1` `Your registration number`, the number in `<Identifier>`, the name of the account, `account.done.keep`, and the primary link `Complete your profile` to `/profile` (or `/bn/profile`). The metadata has the title `Account created – WBPRB` and `robots: 'noindex'`.

- [ ] **Step 1: Write the failing unit tests** in `account-sign-up.test.ts` (jsdom, `createElement(SignUpFlow, { lang: 'en', maxTries: 5 })`, `vi.mock('../lib/account-api.client')`):
  - `TC-R1-44-18 an empty step 1 shows the error summary and sends no request`: select `Send OTP` → 0 calls of the API mock; the element with `role="alert"` has `tabindex="-1"`, the focus, the title `There are 3 problems` and 3 links with the texts `Enter your name`, `Enter your date of birth`, `Enter your mobile number as 10 digits, like 9876543210` and the `href` `#name`, `#dob-day`, `#mobile`; each of the 3 fields has `aria-invalid="true"`, and the error text is in the element that `aria-describedby` names (for the date: the `fieldset`); `document.title` is `Error: Your details – Sign up – WBPRB`; the fields have the values that the test typed before (type `x` in no field: all are empty). Then type `Riya Das`, `20`, `5`, `2004`, `9876500011` and select `Send OTP` → no element with `role="alert"`, the title is `Your details – Sign up – WBPRB`, 1 call of `requestRegistrationOtp` with `{ channel: 'sms', recipient: '9876500011' }`.
  - `TC-R1-44-16 (sign-up) each form posts and no field can go into a URL`: in each of the 3 steps (drive the flow with the mock): each `form` has `method="post"` and an `action` with no `?`.
  - `TC-R1-44-17 (sign-up) the fields have labels and autocomplete values`: the attributes of the lists above for step 1, step 2 and step 3; each required field has `required` and a label with an `aria-hidden` `*`; the password hint is before the field and `aria-describedby` of `#password` names it.
  - `TC-R1-44-32 (flow) a double submit of Create account sends 1 request`: 2 submits before the promise resolves → 1 call of `completeRegistration`; the button has `aria-busy="true"` and the text `Creating account…`.
  - `TC-R1-44-33 (flow) a lost answer, then registration_expired, shows the text that the account can exist`: first call → `{ ok: false, kind: 'unavailable' }` → the text of `account.error.server`; second call → `422 registration_expired` → the text of `account.error.registrationMaybeDone` and a link `Log in` to `/log-in`.
  - `TC-R1-44-30 (flow) Start again keeps the 3 values and drops the token`: after `422 registration_expired` with no lost answer: the text `The time to finish the registration ended. Start again.`; `Start again` → step 1, the fields have `Riya Das`, `20`, `5`, `2004`, `9876500011`; no OTP box.
  - `TC-R1-44-35 (flow) a 428 of the start sends the same token again with a solution`: `startRegistration` gives `428` then `201`; `requestChallenge` and `solvePow` are mocked → `startRegistration` got 2 calls with the same `verificationToken`, the second with `botCheck`; `verifyRegistrationOtp` got 1 call; while the solver waits, an element with `role="status"` has `Checking your browser. This can take a few seconds.` A second `428` shows `We could not check your browser. Try again.` and no third call.
- [ ] **Step 2: Write the failing e2e tests.** Each test uses the Given, When and Then of its test case in the test-case file, with the changes of the table "Changes to the test-case file". The main assertions:
  - `sign-up.spec.ts`:
    - `TC-R1-44-20 a new person registers with the mobile OTP, the email OTP and a password` (`V1280`, recorder): the path is `/sign-up` in the 3 steps; `Sent to +91 98XXXXX011`; the 7 requests in the order of the test case with the statuses `202, 200, 201, 202, 200, 204, 201`; then the path `/sign-up/done`, the text `Your account is ready`, `WBPRB26R0000001` in an element with the class `rb-id`, the link `Complete your profile` with `href="/profile"`; the cookie `__Host-prb_session` is `httpOnly`, `secure`, `sameSite: 'Strict'`; `/profile` opens and shows `RIYA DAS`; `accounts.accountRows()` is 1 row with `RIYA DAS`, `2004-05-20`, `9876500011`, `riya.das@example.test`; `accounts.auditActions('account.register')` is 1 row with `object_id` = the ID of the account; `world.messages()` has 1 SMS to `+919876500011` and 1 email to `riya.das@example.test` with a code; `rec.expectNoLeak(await accounts.logs())`.
    - `TC-R1-44-21 the registration in Bengali keeps a Bengali name in NFC`: `/bn/sign-up`; type the name with U+09AF U+09BC; `html[lang="bn"]` on each page; the `h1`, the labels and the buttons are the texts of `account.bn.json` (import the file in the test); the resend text has Bengali digits (`১:০০`); the end path is `/bn/sign-up/done` with `WBPRB26R0000001` in Latin digits; the name in the database is `'রিয়া দাস'.normalize('NFC')` (it has U+09DF); the page shows the same code points; no request of the run goes to another host than `localhost:3100`.
    - `TC-R1-44-37 no secret leaks in the registration flow`: the flow of TC-R1-44-20 with 1 wrong code on each OTP step and 1 resend (`accounts.clearOtpCooldowns()` and `page.clock`), reload `/sign-up/done` (still `WBPRB26R0000001`), go back 3 times: after the first back the path is `/profile` (change A8); on each page, each `input[type=password]` and each OTP box has the value `''`. Each URL of the run is `/sign-up` or `/sign-up/done` with no query, or a page after the flow. No answer body of `/candidate/v1/` contains a code that `W` sent. `rec.expectNoLeak(logs)`.
    - `TC-R1-44-81 (sign-up) the pages have the language, 1 h1 and the step title`: `/sign-up` → `html[lang="en"]`, 1 `h1`, the landmarks `banner`, `main`, `contentinfo`, no `navigation` landmark of the shell (change A15), the title `Your details – Sign up – WBPRB`; after step 1 `Email ID – Sign up – WBPRB`; after step 2 `Password – Sign up – WBPRB`; `/sign-up/done` → `Account created – WBPRB` and the 4 landmarks; `/bn/sign-up` → `lang="bn"` and the Bengali title of `account.bn.json`.
    - `R1-44 guard: /sign-up/done with no session goes to the log-in page`: the first answer is a redirect to `/log-in`; its body has no registration number.
  - `sign-up-errors.spec.ts`:
    - `TC-R1-44-22 the browser checks stop bad values and the server refuses a changed body`: (a) and (b): the recorder has no request to `/candidate/v1/`; the summary has 3 links ((b): `Enter your name in English letters or in Bengali letters, not both. Use 100 characters or fewer.`, `Enter a real date of birth. You must be 14 years or older.`, `Enter your mobile number as 10 digits, like 9876543210`); the typed values stay. The date of (b) is the IST day of the test minus 14 years plus 1 day. (c): `page.route` changes the name of the start body to `RIYA দাস` → status `400`; the summary shows `Check the details that you entered and try again.`; 0 account rows.
    - `TC-R1-44-23 a wrong code shows the tries left`: 4 wrong codes → `422` each and the texts with `Tries left: 4.` to `1.`; the boxes have `aria-invalid="true"`, are empty, the focus is on box 1; the 5th → `You have no tries left for this code. Get a new code.` and `Verify` has `aria-disabled="true"`; typing the right code and selecting `Verify` sends no request; then `page.clock.runFor(60_000)`, `accounts.clearOtpCooldowns()`, `Resend OTP` → `202`, and the new code verifies (`200`).
    - `TC-R1-44-24 a code expires after 10 minutes on the screen`: `page.clock.install()` before `Send OTP`; `The code is valid for 10 minutes.`; `runFor(599_000)` → no expiry text; `runFor(1_000)` → `getByRole('status')` has `This code has expired. Get a new code.`; `Verify` with the right code sends no request; `clearOtpCooldowns()`, `Resend OTP`, the new code → the flow goes to step 2.
    - `TC-R1-44-25 the resend control counts down and the live region gets 2 texts`: `Resend OTP in 1:00` and disabled; after `runFor(18_000)` `Resend OTP in 0:42`; after `runFor(42_000)` the button `Resend OTP` is enabled and has the class `rb-btn-tertiary`; the recorded texts of the `aria-live="polite"` region are exactly `You can get a new code in 1 minute.` and `You can now get a new code.`; `clearOtpCooldowns()`, `Resend OTP` → 1 request `202`, 1 more SMS, `Resend OTP in 1:00`, empty boxes.
    - `TC-R1-44-26 the limit of 5 codes in an hour shows with the wait`: `accounts.fillOtpSends('sms', '9876500011')`; `Send OTP` → `429` with `Retry-After` `s` from 1 to 3600; the page shows `You asked for too many codes. Try again in ` + `formatWait('en', s)` + `.`; no new SMS after the Given; no OTP box; the button `Send OTP` shows the wait (`formatCountdown('en', s)` inside 2 s).
    - `TC-R1-44-27 a second request in the resend wait shows the wait`: 2 pages; page 1 `202`; 18 s later (real time) page 2 → `429` with `Retry-After` from 40 to 43 and the text with `formatWait`; exactly 1 SMS; its code verifies in page 1.
    - `TC-R1-44-28 the email step checks the email and shows a taken email`: (a), (b) no request and the texts `Enter your email ID`, `Enter your email ID, like name@example.com`; (c) `409` → `An account with this email ID already exists. Enter another email ID, or log in.`, a link `Log in` to `/log-in`, no text about the mobile number, the email field has its value and the focus; (d) `Sent to ri***@example.test` and `The code is wrong or expired. Check the email and try again. Tries left: 4.`
    - `TC-R1-44-29 a taken mobile number shows the links to log in and to reset`: `409` → the text of `account.error.mobileTaken`, the links `/log-in` and `/reset-password`; the page has none of `ANANYA`, `ananya@example.test`, `WBPRB26R0000001`; 1 account row.
    - `TC-R1-44-30 an expired draft shows Start again`: `accounts.expireRegistrationDrafts()` → `422`; the text and `Start again`; step 1 has the 3 values and no OTP box; 0 account rows; no session cookie.
    - `TC-R1-44-31 the password rules of step 3`: (a) to (c) no request and the 3 texts under their fields; (d) `page.route` changes the password to `pw9876500011-ok` → `422`, the text of `passwordPersonalData` under `Password`, the 2 fields empty, the step is 3; (e) `201` and `/sign-up/done`.
    - `TC-R1-44-32 a double click sends 1 request`: the complete answer is held 1 s; a double click and `Enter` → exactly 1 `POST /candidate/v1/registration/complete`; `aria-busy="true"` and `Creating account…`; 1 account row, 1 audit row. Also: a double click on `Send OTP` of step 1 → 1 OTP request and 1 SMS; a double click on `Verify` → 1 verify request.
    - `TC-R1-44-33 a repeated complete after a lost answer does not make 2 accounts`: a write lock of `candidate_account` (`holdAccountWrites`) longer than the 10 s limit of the page (lead change) → `account.error.server`; `Create account` again → `422`; `account.error.registrationMaybeDone` with the link `Log in`; 1 account row.
    - `TC-R1-44-34 2 registrations of 1 mobile number at the same time make 1 account`: 2 contexts (`clearOtpCooldowns()` between the 2 mobile codes); `Promise.all` of the 2 clicks → 1 `201` and `/sign-up/done`; the other `409` and `account.error.accountTakenNow` with `Log in`; 1 account row, 1 audit row; the second context has no session cookie.
    - `TC-R1-44-35 the screen solves the bot check after 428`: `accounts.useUpBotCheck(page, 'registration')`; after the verify: `registration/start` → `428`; `bot-check/challenge` with `{"action":"registration"}` → `200`; the status text shows; `registration/start` with `botCheck` → `201`; 1 verify request only. Second test in the same file: `useUpBotCheck(page, 'otp_request')`, `Send OTP` → `428`, challenge with `otp_request`, `202`. Third: with `page.route` the second start answer is `428` again → `We could not check your browser. Try again.` and no third start.
    - `TC-R1-44-36 a token that is not valid asks for a new code`: `accounts.expireVerificationTokens()` after the verify answer (hold the start request with `page.route`, remove the keys, continue) → `422`; the text; empty boxes; the 3 fields keep their values; a new code gives `201`.
    - `TC-R1-44-38 (b) with no JavaScript the sign-up form sends nothing`: a context with `javaScriptEnabled: false`; fill step 1, press `Enter` → the recorder has no request after the page load; `Send OTP` is disabled; the text `Turn on JavaScript in your browser to use this page.` is visible.
- [ ] **Step 3: Run and see the failure.** Unit: the import of `../components/account/SignUpFlow` fails. E2e: `page.goto('/sign-up')` gives the not-found page, so the first locator of each test times out.
- [ ] **Step 4: Commit.** `test(red): TC-R1-44-18, TC-R1-44-20 to TC-R1-44-37, TC-R1-44-38 (b), sign-up parts of TC-R1-44-16, -17, -81`.
- [ ] **Step 5: Write the code** (the flow above; the page files).
- [ ] **Step 6: Run.** `pnpm --filter portal test`; build; `pnpm --filter portal exec playwright test --project=account e2e/account/sign-up.spec.ts e2e/account/sign-up-errors.spec.ts`. All pass.
- [ ] **Step 7: Commit.** `feat: registration screens of the portal (mobile OTP, email OTP, password)`.

---

### Task 8: Log-in and log-out (`/log-in`, `/log-out`)

**Files:**

- Create: `apps/portal/components/account/LogInForm.tsx`, `apps/portal/components/account/LogOutForm.tsx`, `apps/portal/components/account/log-in-page.tsx`, `apps/portal/app/log-in/page.tsx`, `apps/portal/app/log-out/page.tsx`, `apps/portal/app/bn/log-in/page.tsx`, `apps/portal/app/bn/log-out/page.tsx`
- Test: `apps/portal/test/account-log-in.test.ts`, `apps/portal/e2e/account/log-in.spec.ts`, `apps/portal/e2e/account/log-out.spec.ts`

**Interfaces:**

```ts
// components/account/log-in-page.tsx (server)
export type PageQuery = Promise<Record<string, string | string[] | undefined>>;
/** A valid session: redirect(safeReturnTo(returnTo, lang)). If not: LogInForm. */
export function logInPage(lang: Lang, query: PageQuery): Promise<ReactElement>;
/** No session: redirect to the log-in page. If not: LogOutForm. A GET never ends a session. */
export function logOutPage(lang: Lang): Promise<ReactElement>;

// components/account/LogInForm.tsx ('use client')
export function LogInForm(props: {
  lang: Lang;
  target: string; // safeReturnTo(...) from the server; the browser never reads returnTo
  notice?: 'logged-out' | 'session-ended';
  helpline: string;
}): ReactElement;

// components/account/LogOutForm.tsx ('use client')
export function LogOutForm(props: { lang: Lang }): ReactElement;
```

Behaviour:

- `/log-in` has the `h1` `Log in`, the text `Are you a new user?` with the link `Sign up` (`/sign-up`), the fields `Mobile number or registration number` (`id="login"`, `autoComplete="username"`, `spellCheck={false}`, `required`, `maxLength={30}`, the hint `account.logIn.hint`) and `Password` (`id="password"`, `type="password"`, `autoComplete="current-password"`, `required`, `maxLength={512}`), the button `Log in` (`busyLabel` `Logging in…`), the link `Forgot your password?` (`/reset-password`) and `HelpLine` with `account.logIn.help`. The links keep the language.
- The notice shows in a `StatusLine`: `account.status.loggedOut` or `account.error.sessionEnded`.
- `Log in`: `checkLogin`; an empty password gives `account.error.passwordRequired` (`Enter your password`); `loginPasswordTooLong(password)` gives `account.error.loginFailed` in the summary and no request. Then `withBotCheck('login', (botCheck) => logIn({ login: <as typed>, password, ...(botCheck ? { botCheck } : {}) }))` inside `useBusy().run`. The password stays in a variable of the handler for the second call; the field is not cleared between the 2 calls.
- `200`: `window.location.assign(props.target)`.
- `401` and `400`: `ErrorSummary` with `account.error.loginFailed` and the link to `#login`; the log-in field keeps its value; the password field mounts again and is empty. `429`: `account.error.loginLocked` with `formatWait`. `403`: `account.error.forbidden`. Each other failure: `account.error.server`. The log-in page never shows `account.error.badRequest`. The page shows the same markup for each `401`.
- `useDocumentTitle(['Log in'], hasErrors)`. The metadata title is `Log in – WBPRB`.
- `/log-out` has the `h1` `Log out`, the text `account.logOut.text`, the button `Log out` (`busyLabel` `Logging out…`) and the link `Stay logged in` to `/profile`. The click: `logOut()`; on `204` or `401`: `window.location.assign(logInHrefFor(lang, { notice: 'logged-out' }))`; if not: `account.error.server`.

- [ ] **Step 1: Write the failing unit tests** in `account-log-in.test.ts`:
  - `TC-R1-44-16 (log-in) the 2 forms post and have no query`: the form of `LogInForm` and of `LogOutForm`: `method="post"`, `action` with no `?`; the log-in form has no hidden input.
  - `TC-R1-44-17 (log-in) the fields have labels and autocomplete values`: `#login` has `autocomplete="username"`; `#password` has `type="password"` and `autocomplete="current-password"`; both have `required`, a label and the `*`.
  - `TC-R1-44-43 (form) the browser checks of the log-in form`: (a) both empty → 0 calls, the links `Enter your mobile number or registration number` and `Enter your password`; (b) `12345` → the text of `account.error.login`; (c) a password of 129 characters → 0 calls and `The mobile number, registration number or password is wrong. Check them and try again.`; a `400` answer of the mock → the same text and never the text of `account.error.badRequest`.
  - `TC-R1-44-42 (form) a 401 keeps the log-in text and empties the password`: the summary has the focus; `#login` has its value; `#password` is `''`.
  - `TC-R1-44-51 (form) a double submit sends 1 log-in`: 2 submits and `Enter` → 1 call; `aria-busy="true"`.
  - `TC-R1-44-52 (form) a 428 sends the same password again with a solution`: `logIn` gives `428` then `200` → 2 calls with the same `password`, the second with `botCheck`; `#password` still has its value between the calls.
  - `TC-R1-44-45 (form) the form goes only to the target of the server`: after `200`, `window.location.assign` (a spy) got exactly `props.target`; the component does not read `window.location.search`.
- [ ] **Step 2: Write the failing e2e tests.**
  - `log-in.spec.ts`:
    - `TC-R1-44-40 a candidate logs in with the mobile number` (`V390`, recorder): from `/` select `Log in`; the page has the `h1`, the 2 fields, `Forgot your password?` to `/reset-password`, `Are you a new user?` with `Sign up` to `/sign-up`, and the help line; 1 `POST /candidate/v1/session` with the body `{"login":"98765 00001","password":<the password>}` → `200`; the path is `/profile` and shows `ANANYA MONDAL`; the cookie has `httpOnly`, `secure`, `sameSite: 'Strict'`, `path: '/'`; the header has `Log out` and no `Log in`; `rec.expectNoLeak(logs)`.
    - `TC-R1-44-41 the registration number in small letters logs in`: `wbprb26r0000001` → `200`, `/profile`.
    - `TC-R1-44-42 the error does not tell which value is wrong` (Review Focus 5): (a), (b), (c) → `401` each; the summary text and the focus; `await page.locator('main').innerHTML()` with the typed log-in text removed is the same text for the 3 cases; the log-in field keeps its value; the password field is empty.
    - `TC-R1-44-43 the log-in form checks the values in the browser`: (a), (b) no request; (c) no request and the text of `account.error.loginFailed`.
    - `TC-R1-44-44 the log-in lock shows the wait`: 5 wrong tries → `401`; try 6 with the right password: `428`, the challenge, then `429` with `Retry-After` from 890 to 900 (change A10); the text `Too many wrong tries. Try again in 15 minutes.`; the page has no text that says that the password was right. Then 6 wrong tries with `9876500099` → the same text.
    - `TC-R1-44-45 the return path is safe`: (a) `/profile`; (b) `/bn/profile`; (c) to (g) `/profile`; the recorder has no request to another host than `localhost:3100`; no `dialog` event; each `Location` header of the run starts with exactly 1 `/`.
    - `TC-R1-44-46 a logged-in candidate does not see the log-in page`: (a) the first answer has the status 303 or 307 and `Location: /profile`, and the form does not show; (b) `/account/change-email`; (c) `/bn/profile`; (d), (e) `/profile`; the recorder has no `POST /candidate/v1/session` and no registration request; the value of the session cookie is the same after the 5 visits.
    - `TC-R1-44-51 a double click sends 1 log-in and counts 1 failure`: the answer is held 1 s → exactly 1 `POST /candidate/v1/session`; `aria-busy="true"`; then 4 more wrong tries give `401`, `401`, `401`, `401`, and the next gives the lock (`429` after the bot check).
    - `TC-R1-44-52 the log-in solves the bot check`: `accounts.useUpBotCheck(page, 'login')`; log in → `428`, `bot-check/challenge` with `{"action":"login"}`, the solved request → `200`, `/profile`; the candidate types the password 1 time; then 5 wrong log-ins of `A1` in a new test context are necessary for the lock (the `428` counted no failure).
    - `TC-R1-44-38 (a) with no JavaScript the log-in form sends nothing`: `javaScriptEnabled: false`; type and press `Enter` → no request; no URL of the run has the password or `9876500001` in a query; the JavaScript text shows.
    - `TC-R1-44-81 (log-in) the pages have the language, 1 h1 and the title`: `/log-in` → `lang="en"`, 1 `h1`, `Log in – WBPRB`, no `navigation` landmark (change A15); with the error summary the title is `Error: Log in – WBPRB`; `/bn/log-in` → `lang="bn"`; `/log-out` (logged in) → `Log out – WBPRB` and the 4 landmarks.
  - `log-out.spec.ts`:
    - `TC-R1-44-49 the log-out ends the session and clears the cookie`: on `/profile` select `Log out` in the header → `/log-out`; select the button `Log out` → 1 `DELETE /candidate/v1/session` with the header `origin: http://localhost:3100` → `204` with a `Set-Cookie` that clears `__Host-prb_session`; the context has no such cookie; the path is `/log-in` and `getByRole('status')` has `You are logged out.`; back and reload show the log-in page and no `ANANYA MONDAL`; a new request context with the cookie `__Host-prb_session=t` gets `401` from `GET /candidate/v1/account`.
    - `TC-R1-44-50 a GET of /log-out does not end the session`: hover over `Log out` for 2 s; `page.request.get('/log-out', { headers: { referer: 'https://evil.example/' } })`; the recorder has no `DELETE /candidate/v1/session`; `/profile` shows `ANANYA MONDAL`; `/log-out` shows a button `Log out`.
    - `R1-44 guard: /log-out with no session goes to the log-in page`.
- [ ] **Step 3: Run and see the failure.** Unit: the import fails. E2e: `/log-in` is the not-found page.
- [ ] **Step 4: Commit.** `test(red): TC-R1-44-38 (a), TC-R1-44-40 to TC-R1-44-46, TC-R1-44-49 to TC-R1-44-52, log-in parts of TC-R1-44-16, -17, -81`.
- [ ] **Step 5: Write the code.**
- [ ] **Step 6: Run.** Unit, build, the 2 spec files, and `--project=profile` (TC-R1-12-72 uses the URL `/log-in?returnTo=%2Fprofile`; it must stay green). All pass.
- [ ] **Step 7: Commit.** `feat: log-in and log-out screens of the portal`.

---

### Task 9: Password reset (`/reset-password`)

**Files:**

- Create: `apps/portal/components/account/ResetFlow.tsx`, `apps/portal/components/account/reset-page.tsx`, `apps/portal/app/reset-password/page.tsx`, `apps/portal/app/bn/reset-password/page.tsx`
- Test: `apps/portal/test/account-reset.test.ts`, `apps/portal/e2e/account/reset.spec.ts`

**Interfaces:**

```ts
// components/account/reset-page.tsx (server)
/** A valid session goes to /profile (or /bn/profile). If not: ResetFlow. */
export function resetPage(lang: Lang): Promise<ReactElement>;
// components/account/ResetFlow.tsx ('use client')
export function ResetFlow(props: { lang: Lang; maxTries: number; helpline: string }): ReactElement;
```

Behaviour:

- `h1` `Reset your password`; `Remembered it?` with the link `Log in`; `HelpLine` with `account.reset.help`.
- **Code step** (`h2` `Verify that the account is yours`): the field `Mobile number or registration number` (`id="login"`, `autoComplete="username"`, `spellCheck={false}`, `required`, `maxLength={30}`), the button `Send OTP`. `checkLogin`, then `withBotCheck('otp_request', (botCheck) => requestResetOtp({ login, ...(botCheck ? { botCheck } : {}) }))`. `202`: the field is read-only; `OtpPanel` with no `sentTo` and `hint={at(lang, 'account.reset.sent')}` (`If the details match an account, we sent a 6-digit code to the mobile number of that account.`). The screen never shows a masked number and never shows the typed number as the recipient. `verifyResetOtp({ login, code })` with the context `resetVerify`.
- **Password step** (`h2` `Set a new password`): `New password` (`id="password"`) and `Confirm new password` (`id="confirm"`), both `type="password"`, `autoComplete="new-password"`, `required`, `maxLength={512}`; the hint `account.password.rules`; the button `Reset password` (`busyLabel` `Resetting password…`); the text `account.reset.note`. `checkNewPassword(password, confirm)` with no person (the server checks the personal data). `completeReset({ login, verificationToken, newPassword })` inside `useBusy().run`.
  - `204`: the done view: a `StatusLine` with `Your password is changed. Log in with the new password.` and the link `Log in` (the language of the page). No cookie is set.
  - `422 password_*`: the text under `New password`; the 2 fields are empty; the step and the token stay.
  - `422 verification_invalid`: back to the code step with `account.error.verificationInvalid`; the log-in text is in its field; `control.reset()`.
- `useDocumentTitle(['Reset your password'], hasErrors)`.

- [ ] **Step 1: Write the failing unit tests** in `account-reset.test.ts`:
  - `TC-R1-44-16 (reset) each form posts and has no query`; `TC-R1-44-17 (reset) the fields have labels and autocomplete values` (`#login` `username`; the 2 password fields `new-password`; the hint tied with `aria-describedby`).
  - `TC-R1-44-57 (flow) the code step shows no recipient`: after `202` the page has the text of `account.reset.sent`, 6 boxes, `Resend OTP in 1:00`, and no text `Sent to`, no `XXXXX`, and none of the words `no account`, `not registered`, `not found`.
  - `TC-R1-44-59 (flow) a refused password keeps the token and the step`: `completeReset` gives `422 password_personal_data` then `204` → the text under `#password`, the fields empty, no OTP box; the 2 calls have the same `verificationToken`.
  - `TC-R1-44-60 (flow) verification_invalid goes back to the code step`: the text, the field `#login` with its value, no password field.
  - `TC-R1-44-61 (flow) a double submit sends 1 complete`.
- [ ] **Step 2: Write the failing e2e tests** in `reset.spec.ts`:
  - `TC-R1-44-55 a candidate resets the password with an OTP`: contexts `X` (logged in) and `Y` (recorder); in `Y`: `/log-in` → `Forgot your password?` → `/reset-password` with the `h1` and the help line; the 3 requests `202`, `200`, `204`; the done text and the link `Log in`; `Y` has no session cookie; the old password gives `401` on the log-in page; `NEWPW` gives `200`; in `X`, `/profile` goes to the log-in page; `accounts.auditActions('account.password_reset')` is 1 row with `object_id` = the ID of `A1`; `world.messages()` has the OTP SMS and a message of the template `account_security_notice_sms` to `+919876500001`; `rec.expectNoLeak(logs)`.
  - `TC-R1-44-56 the reset works with the registration number`: `WBPRB26R0000001`; the code goes to `+919876500001`; the same results.
  - `TC-R1-44-57 the reset screen is the same with and without an account` (Review Focus 5): (a), (b), (d) → `202`; the `main` HTML after `Send OTP`, with the typed text removed, is the same for the 3; it has the text of `account.reset.sent`, the boxes, `Resend OTP in 1:00`, and no `Sent to`; `W` sent 1 SMS (for (a) only); (c) `422` and `Tries left: 4.`; no page has `no account`, `not registered` or `not found`.
  - `TC-R1-44-58 5 wrong codes use up the code`: the texts with 4, 3, 2, 1, then `You have no tries left for this code. Get a new code.` and `Verify` with `aria-disabled="true"`; `page.clock.runFor(60_000)`, `clearOtpCooldowns()`, `Resend OTP`, the new code verifies.
  - `TC-R1-44-59 the server refuses personal data in the new password`: (a) no request; (b) `Mondal-14082003` → `422`, the text under `New password`, empty fields, no code step; (c) `204` and the done text.
  - `TC-R1-44-60 a token that is not valid goes back to the code step`: `expireVerificationTokens()` → `422`; the text; the code step with the log-in text; the old password of `A1` still logs in.
  - `TC-R1-44-61 a double click resets 1 time`: the answer is held 1 s → exactly 1 `POST /candidate/v1/password-reset/complete`; 1 audit row; the done text; no error.
  - `TC-R1-44-62 the reset in Bengali`: `/bn/log-in` → the Bengali link → `/bn/reset-password`; `lang="bn"`; the texts of `account.bn.json`; a wrong code shows `at('bn', 'account.error.otpWrongSms', { n: '৪' })`; after the reset the link goes to `/bn/log-in`.
  - `TC-R1-44-81 (reset) the page has the language, 1 h1 and the title`: `Reset your password – WBPRB`; no `navigation` landmark; `/bn/reset-password` has `lang="bn"`.
- [ ] **Step 3: Run and see the failure.** Unit: the import fails. E2e: `/reset-password` is the not-found page.
- [ ] **Step 4: Commit.** `test(red): TC-R1-44-55 to TC-R1-44-62, reset parts of TC-R1-44-16, -17, -81`.
- [ ] **Step 5: Write the code.**
- [ ] **Step 6: Run.** Unit, build, `e2e/account/reset.spec.ts`. All pass.
- [ ] **Step 7: Commit.** `feat: password reset screen of the portal`.

---

### Task 10: Change of the mobile number or the email ID, and the session warning

**Files:**

- Create: `apps/portal/components/account/ContactChangeFlow.tsx`, `apps/portal/components/account/SessionWarning.tsx`, `apps/portal/components/account/contact-page.tsx`, `apps/portal/app/account/change-mobile/page.tsx`, `apps/portal/app/account/change-email/page.tsx`, `apps/portal/app/bn/account/change-mobile/page.tsx`, `apps/portal/app/bn/account/change-email/page.tsx`
- Modify: `apps/portal/components/profile/ProfileScreen.tsx`
- Test: `apps/portal/test/account-contact.test.ts`, `apps/portal/test/account-session-warning.test.ts`, `apps/portal/e2e/account/contact-change.spec.ts`, `apps/portal/e2e/account/session.spec.ts`

**Interfaces:**

```ts
// components/account/contact-page.tsx (server)
/** No session: redirect(logInHrefFor(lang, { returnTo: <the path of the page> })). If not: the flow. */
export function contactPage(lang: Lang, channel: 'sms' | 'email'): Promise<ReactElement>;

// components/account/ContactChangeFlow.tsx ('use client')
export function ContactChangeFlow(props: {
  lang: Lang;
  channel: 'sms' | 'email';
  current: string; // the mobile number (10 digits) or the email ID of the account
  maxTries: number;
}): ReactElement;

// components/account/SessionWarning.tsx ('use client')
/** Reads GET /candidate/v1/session after the mount. Shows the Modal of @prb/ui 120 s before the
 *  idle end. At the idle end: DELETE /candidate/v1/session, then the log-in page. */
export function SessionWarning(props: { lang: Lang; returnTo: string }): ReactElement;
```

Behaviour of the flow (`h1` `Change mobile number` or `Change email ID`; the page shows the current value: `formatMobile(current)` of `components/profile/format.ts`, or the email ID):

1. **New value.** The field `New mobile number` (`id="new-value"`, `prefix="+91"`, `type="tel"`, `inputMode="numeric"`, `autoComplete="tel-national"`) or `New email ID` (`type="email"`, `autoComplete="email"`, `spellCheck={false}`); the button `Continue`. `checkMobile` or `checkEmail`; a value whose normal form is the normal form of `current` gives `account.error.contactMobileSame` or `account.error.contactEmailSame`. No request.
2. **Step 1 of 2, the current value.** `Send OTP` → `requestContactOtp({ channel, target: 'old', newValue })`; `OtpPanel` with `sentTo` = the mask of `current`; `verifyContactOtp({ channel, target: 'old', newValue, code })` → `oldToken` (memory). Step 2 is not in the page before this.
3. **Step 2 of 2, the new value.** `Send OTP` → `requestContactOtp({ channel, target: 'new', newValue, oldToken })`; `sentTo` = the mask of the new value; `verifyContactOtp({ ..., target: 'new' })` → `newToken`.
4. **Confirm.** The button `Change mobile number` or `Change email ID` (`busyLabel` `Changing…`) → `changeContact({ channel, newValue, oldToken, newToken })` inside `useBusy().run`.
   - `204`: a `StatusLine` with `Your mobile number is changed.` or `Your email ID is changed.`, and the link `Back to your profile`. The browser keeps the new session cookie of the answer.
   - `409`: `account.error.contactMobileTaken` or `account.error.contactEmailTaken`; back to state 1 with an empty field; the 2 tokens are dropped.
   - `422 verification_invalid`: `account.error.verificationInvalid`; back to state 1; `router.refresh()` so that the server page reads the current value again.
5. `429` of an OTP request: `account.error.otpSendLimit` with `formatWait` (this is also the limit of 3 new values in 1 IST day).
6. `401` of each call (`onUnauthorized` of `useOtp` too): `window.location.assign(logInHrefFor(lang, { returnTo: <the fixed path of the page>, notice: 'session-ended' }))`. The return path is a constant: it never has a typed value.
7. Each step has a `StepHeading`; the focus goes to it after a step change. `useDocumentTitle(['Change mobile number'], hasErrors)` or `['Change email ID']`. The metadata has `robots: 'noindex'`.

`SessionWarning`: `readSessionTimes()` after the mount; a timer at `idleExpiresInSeconds - 120` s opens `Modal` (`title` `Your session ends in 2 minutes`, the body `account.session.body`, `safeAction` `Stay logged in`, `otherAction` `Log out` to `/log-out`); `Stay logged in` → `extendSession()`, close, `readSessionTimes()` again and new timers; a timer at the idle end → `logOut()`, then `window.location.assign(logInHrefFor(lang, { returnTo, notice: 'session-ended' }))`. A `401` of `readSessionTimes` goes to the same URL. `contactPage` renders it with the flow.

`ProfileScreen.tsx`: directly after the `SectionRead` with `id="contact"`, and outside it, add:

```tsx
<p>
  <Button variant="secondary" href={languageHref(ACCOUNT_ROUTES.changeMobile, lang)}>
    {at(lang, 'account.contact.changeMobile')}
  </Button>{' '}
  <Button variant="secondary" href={languageHref(ACCOUNT_ROUTES.changeEmail, lang)}>
    {at(lang, 'account.contact.changeEmail')}
  </Button>
</p>
```

The element `#contact` keeps 0 links (TC-R1-12-65).

- [ ] **Step 1: Write the failing unit tests.**
  - `account-contact.test.ts`:
    - `TC-R1-44-16 (contact) each form posts and has no query`; `TC-R1-44-17 (contact) the fields have labels and autocomplete values`.
    - `TC-R1-44-67 (flow) the browser refuses a bad value and the current value`: `current` `9876500001`: `98765 00001` → `The new mobile number is the same as your current number. Enter a different number.`; `1234` → the mobile text; `current` `ananya@example.test`: `ANANYA@example.test` → `The new email ID is the same as your current email ID. Enter a different email ID.`; 0 calls.
    - `TC-R1-44-65 (flow) the 5 calls have the bodies of R1-06 and step 2 comes after step 1`: before the first verify the page has no heading of step 2; the calls are `requestContactOtp({ channel: 'sms', target: 'old', newValue: '9876500021' })` (no key `oldToken`), `verifyContactOtp(target 'old')`, `requestContactOtp({ ..., target: 'new', oldToken })`, `verifyContactOtp(target 'new')`, `changeContact({ channel: 'sms', newValue: '9876500021', oldToken, newToken })`.
    - `TC-R1-44-69 (flow) a taken value goes back to the first step with an empty field`.
    - `TC-R1-44-72 (flow) a double submit sends 1 change`.
    - `TC-R1-44-47 (flow) a 401 goes to the log-in page with a fixed return path`: `requestContactOtp` gives `401` → `window.location.assign` got `/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended`; the URL does not contain `9876500021`.
  - `account-session-warning.test.ts` (fake timers, `HTMLDialogElement.prototype.showModal` and `close` as spies):
    - `TC-R1-44-48 (component) the warning comes 120 s before the idle end`: `readSessionTimes` gives `idleExpiresInSeconds: 1800`; after 1 679 000 ms `showModal` has 0 calls; after 1 000 ms more 1 call, and the dialog has `Your session ends in 2 minutes` and the button `Stay logged in`; a click → 1 call of `extendSession`, `close` 1 call, `readSessionTimes` 2 calls; with no click, 120 000 ms later → 1 call of `logOut` and `window.location.assign('/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended')`.
- [ ] **Step 2: Write the failing e2e tests.**
  - `contact-change.spec.ts`:
    - `TC-R1-44-65 a candidate changes the mobile number with 2 OTPs`: contexts `X` (recorder, cookie `t1`) and `Z`; `/profile` → the link `Change mobile number` → `/account/change-mobile`; the current number `+91 98765 00001`; the 5 requests with the bodies of the test case and the statuses `202, 200, 202, 200, 204`; the session cookie of `X` is not `t1`; `getByRole('status')` has `Your mobile number is changed.`; `/profile` in `X` shows `+91 98765 00021`; `/profile` in `Z` goes to the log-in page; the database has `9876500021`; `accounts.auditActions('account.contact_change')` is 1 row with `old_value` `{"mobile":"9876500001"}` and `new_value` `{"mobile":"9876500021"}`; messages of `account_security_notice_sms` to `+919876500001` and `+919876500021`; `rec.expectNoLeak(logs)`.
    - `TC-R1-44-66 a candidate changes the email ID with 2 OTPs`: the 5 statuses; the cookie is still `t1`; `Your email ID is changed.`; the database value; 1 audit row with the 2 email values; `account_security_notice_sms` to `+919876500001` and `account_security_notice_email` to `ananya@example.test`.
    - `TC-R1-44-67 the same value and a bad value send no request`.
    - `TC-R1-44-68 each of the 2 codes has its own tries`: (a) `422`, `Tries left: 4.`, no step 2; (b) `200`, step 2 with `Sent to +91 98XXXXX021` after its `Send OTP`; (c) `Tries left: 4.`
    - `TC-R1-44-69 a taken number shows only after the 2 codes`: the 2 OTP requests `202`; the change `409`; `Another account uses this mobile number. Enter a different number.`; the first step with an empty field; no `SK. RAHAMAN` and no `WBPRB26R0000002` in the page; the database has no change; 0 audit rows of `account.contact_change`.
    - `TC-R1-44-70 the limit of 3 new values in 1 day shows with the wait`: the Given through `page.request` (3 new values, each after an old verification; `clearOtpCooldowns()` between the requests to the old number); then the screen: step 2 `Send OTP` → `429` with `Retry-After` `s`; the text with `formatWait('en', s)`; no SMS to `+919876500024`.
    - `TC-R1-44-71 2 changes at the same time change the number 1 time`: 2 pages; `Promise.all` of the 2 clicks; 1 page shows `Your mobile number is changed.`; the other got `422` and shows `Your code check is no longer valid. Get a new code and try again.` with the current number of the database, or got `401` and is on `/account/change-mobile` with the current number of the database (change A14); the database has 1 of the 2 numbers; 1 audit row.
    - `TC-R1-44-72 a double click changes 1 time`: exactly 1 `POST /candidate/v1/account/contact-change`; `Your email ID is changed.`; 1 audit row.
    - `TC-R1-44-73 the change of the mobile number in Bengali`: `/bn/profile` → the Bengali link → `/bn/account/change-mobile`; `lang="bn"`; the texts of `account.bn.json`; the mask is `+91 98XXXXX021` in Latin digits; the countdown and the tries left have Bengali digits.
    - `TC-R1-44-81 (contact) the pages have the language, 1 h1 and the title`: `Change mobile number – WBPRB`, `Change email ID – WBPRB`, the 4 landmarks, `<meta name="robots" content="noindex">`.
  - `session.spec.ts`:
    - `TC-R1-44-47 an ended session goes to the log-in page with a safe return path`: on `/account/change-mobile` with `9876500021` typed and `Continue` done; `accounts.endSessions()`; `Send OTP` → `401`; the URL is `/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended`; `getByRole('status')` has `Your session ended. Log in again.`; the URL does not contain `9876500021`; after the log-in of `A1` the path is `/account/change-mobile` and the field is empty. Also: a context with no cookie opens `/account/change-mobile` and `/account/change-email` → the first answer is a redirect to `/log-in?returnTo=%2Faccount%2Fchange-mobile` (and `...change-email`), and its body has none of `ANANYA`, `9876500001`, `ananya@example.test`.
    - `TC-R1-44-48 the session warning comes 2 minutes before the end`: `page.clock.install()`; open `/account/change-email`; `runFor(1_679_000)` → no open `dialog`; `runFor(1_000)` → `dialog[open]` with `Your session ends in 2 minutes`, the focus on `Stay logged in`; `Tab` 5 times keeps the focus in the dialog; `Enter` → 1 `POST /candidate/v1/session/extend` → `204`, the dialog closes; then `runFor` to the end of the new idle time → the URL is `/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended` with `Your session ended. Log in again.`
- [ ] **Step 3: Run and see the failure.** Unit: the imports fail. E2e: the link `Change mobile number` is not on `/profile`.
- [ ] **Step 4: Commit.** `test(red): TC-R1-44-47, TC-R1-44-48, TC-R1-44-65 to TC-R1-44-73, contact parts of TC-R1-44-16, -17, -81`.
- [ ] **Step 5: Write the code.**
- [ ] **Step 6: Run.** Unit, build, the 2 spec files, and `--project=profile` (TC-R1-12-65, TC-R1-12-74 and the others stay green). All pass.
- [ ] **Step 7: Commit.** `feat: contact change screens and session warning of the portal`.

---

### Task 11: The tests of all pages, the documents and the full run

**Files:**

- Test: `apps/portal/e2e/account/security.spec.ts`, `apps/portal/e2e/account/a11y.spec.ts`
- Modify: `README.md`, `.env.example`

These tests check the work of Tasks 6 to 10 on all pages. Write them and run them. A test that fails shows a defect: commit the tests as `test(red): ...`, then repair the defect in a `fix:` commit. If each test passes at the first run, commit them as `test: ...` and say so in the PR body.

- [ ] **Step 1: Write the e2e tests.**
  - `security.spec.ts`:
    - `TC-R1-44-76 no secret leaks in the log-in, change and reset flows`: 1 context with the recorder: log in (1 wrong password first), the email change of TC-R1-44-66 with 1 wrong code, log out, the reset of TC-R1-44-55 with 1 wrong code, log in with `NEWPW`. `rec.expectNoLeak(logs)`. The cookies of the context are only `__Host-prb_session` (`httpOnly`), `__Host-prb_device`, `prb_theme` and `prb_text_size`. The log of the portal (`PORTAL_LOG`) contains no password, no code, and no text `"password"`.
    - `TC-R1-44-77 the account pages are never kept`: (a) `/sign-up`, `/log-in`, `/reset-password`, `/bn/sign-up`; (b) with `A1` logged in: `/sign-up/done`, `/account/change-mobile`, `/account/change-email`, `/bn/account/change-mobile`. Each answer has `cache-control` with `no-store` and a `content-security-policy` with `'nonce-`. Each page of (b) has `meta[name="robots"][content="noindex"]`. With no session, the first answer of each page of (b) has none of `ANANYA`, `9876500001`, `WBPRB26R0000001`.
    - `TC-R1-44-78 an error of the service shows no technical detail`: (a) `page.route` answers `POST /candidate/v1/session` with `500` `{"error":"internal_error","requestId":"req-123"}` → `We could not complete this now. Try again in a few minutes.`; the page has none of `req-123`, `500`, `internal_error`, `at`; the log-in text stays, the password field is empty. (b) `route.abort('failed')` for `Send OTP` on `/sign-up` → the same text; the 3 values stay. (c) `403` `{"error":"forbidden","requestId":"r"}` for `/candidate/v1/otp/verify` → `We could not accept this request. Reload the page and try again.`
    - `TC-R1-44-83 a value of the candidate shows as text`: `o'brien+<b>x</b>@example.test` → refused with the email text; `page.locator('main b')` has 0 elements; no `dialog` event; `collectCspMessages(page)` is empty. With `o'brien@example.test`: `Sent to o'***@example.test`.
  - `a11y.spec.ts`:
    - `TC-R1-44-79 no axe violation on each page and state`: for each page of the routes table in `en` and `bn`, in the themes `light`, `dark`, `contrast` (`setDisplayCookies(context, { theme }, ORIGIN)`): the states empty, with the error summary, with the OTP boxes and the countdown, with an OTP error, with the bot check status (hold the challenge answer with `page.route`), with the done text; and the session dialog. `axeViolations(page)` is `[]` for each (use `expect.soft` with the page and the state in the message).
    - `TC-R1-44-80 the registration, the log-out and the log-in work with the keyboard only`: only `page.keyboard`; the first `Tab` of each page reaches `Skip to main content`; the full registration of `N1`; then `Log out` and the log-in. After each `Tab`, `document.activeElement` is not `body`, and its `outline-width` is `3px`. Typing in the OTP boxes moves the focus forward; `Backspace` in an empty box moves it back. After `Send OTP` the focus is on box 1. After each step change the focus is on the `h2` of the new step.
    - `TC-R1-44-82 the pages fit 320 px and 200 % zoom`: each page at `V320` with the text size `120`, and at `V1280` with `document.documentElement.style.zoom = '2'`, in the state with the error summary and the OTP boxes: `await page.evaluate(findReflowProblems, 320)` is `[]` at `V320`; `document.documentElement.scrollWidth <= window.innerWidth`; the 6 boxes are in the viewport; each `button`, `a.rb-btn` and `input` of `main` has a height of 48 px or more.
- [ ] **Step 2: Run.** `pnpm --filter portal exec playwright test --project=account e2e/account/security.spec.ts e2e/account/a11y.spec.ts`. Expected: pass, or a failure that names a defect.
- [ ] **Step 3: Commit** (`test(red): TC-R1-44-76 to TC-R1-44-80, TC-R1-44-82, TC-R1-44-83`, or `test: ...` when all pass). Repair each defect with its own `fix:` commit.
- [ ] **Step 4: Update the documents** (gate "Docs").
  - `README.md`, new section `### The account screens of the portal` after "The profile screens of the portal": the routes table; the page after the log-in; the 2 steps of the log-out; the query values `returnTo` and `notice`; the rule that the screens keep no secret in the browser; the bot check in the browser (proof of work, no worker); the session warning on `/account/*`.
  - `README.md`, the routing text (now: "each request whose path starts with `/candidate/v1/` to the candidate group"): the CDN or the ingress must send `/candidate/v1/otp/` to the OTP service, each other path under `/candidate/v1/` to the candidate group, and each other path to the portal. The candidate group and the OTP service must have the same `BOT_CHECK_HMAC_KEY` and the same `PORTAL_ORIGIN`. Mark this rule "to be confirmed" until the owner answers Q5.
  - `README.md`, settings table of the portal: `OTP_MAX_TRIES` (portal server; default 5; must be equal to the value of the OTP service).
  - `README.md`, "The profile browser tests": the project `account`; the switch `PRB_E2E_USE_TEST_SERVERS=1` with `TEST_POSTGRES_URL` and `TEST_REDIS_URL` (it drops each database `prb_*` of that server); the bot check adapter `pow` with 8 bits.
  - `.env.example`: a comment line `# OTP_MAX_TRIES=5` in the block of the portal server, with the note "the portal server reads it for the text 'Tries left'".
- [ ] **Step 5: The full run.** `pnpm lint && pnpm typecheck && pnpm format:check`; `pnpm --filter portal test` (line coverage 80 % or more); `pnpm --filter @prb/ui test`; `pnpm --filter @prb/accounts test`; `pnpm turbo run build --filter=portal --filter=console --filter=ui-gallery`; `pnpm --filter portal test:e2e` (the projects `chromium`, `profile` and `account`; no test skipped); `pnpm --filter console --filter ui-gallery test:e2e` if `packages/ui` changed a page of them. Check with `grep -c "TC-R1-44-" ` that each of the 75 IDs is in a test name.
- [ ] **Step 6: Commit.** `docs: account screens of the portal, routing rule and settings`.

---

## Owner questions

**Owner answers (2026-12-10, relayed by the lead session):** Q1 (a), Q2 (a), Q3 (a), Q4 (a),
Q5 (a) with the note for R1-32/R1-33 and the shared Redis, Q6 (b) (keep the 2 portal files now; a
later item moves the texts to `packages/ui/i18n`), Q7 (a), Q8 (a), Q9 (a). Q10 of the PR (the
Bengali texts) (a): they stay drafts for the Board's reader. The table below is the text of the
questions as the plan asked them.

| No. | Question                                                                                                                                                                                                                        | Options                                                                                                                                                                                                                                                    | Recommendation                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Which page comes after a log-in with no `returnTo`, and for a logged-in candidate on `/log-in`, `/sign-up` or `/reset-password`?                                                                                                | (a) `/profile`. (b) `/` until the dashboard (p07) is built.                                                                                                                                                                                                | (a). The dashboard item changes 1 constant in `lib/return-to.ts` later. The plan uses (a).                                                                                                                                                                                                          |
| Q2  | Is the session warning (p21) in R1-44?                                                                                                                                                                                          | (a) Yes, for `/account/*` only. (b) Yes, for each page with a session (also `/profile`). (c) In another item.                                                                                                                                              | (a). The component is ready for other pages; `/profile` is a file of R1-12 and the form pages do not exist. With (c), remove TC-R1-44-48 and `SessionWarning`. Known limit of (a): 2 tabs do not share the timer; a tab that is idle ends the session at its own idle end.                          |
| Q3  | Does the screen change Bengali digits to ASCII digits in the mobile number, the date of birth and the OTP?                                                                                                                      | (a) Yes. (b) No: the browser check refuses them.                                                                                                                                                                                                           | (a). Bengali keyboards on phones give these digits. The log-in field and the passwords go as typed. With (b), remove the `toAsciiDigits` steps of Tasks 2 and 4 and the Bengali rows of TC-R1-44-08 and TC-R1-44-12.                                                                                |
| Q4  | Are the routes `/reset-password`, `/account/change-mobile`, `/account/change-email` and the 2 links below `Contact details` of `/profile` correct?                                                                              | (a) Yes. (b) Other names.                                                                                                                                                                                                                                  | (a).                                                                                                                                                                                                                                                                                                |
| Q5  | How does the browser reach the OTP service in production? `README.md` says that each path under `/candidate/v1/` goes to the candidate group, but `POST /candidate/v1/otp/request` and `/verify` are routes of the OTP service. | (a) A path rule of the CDN or the ingress: `/candidate/v1/otp/` to `O`. (b) The candidate group forwards the 2 routes to `O` (an API change; not in this plan). (c) An origin of its own for `O` (needs CORS, a CSP change, and breaks the `Origin` rule). | (a): no code change; the e2e proxy does the same. The runbook for the deployment (R1-32 or R1-33) must have this rule. Note for the lead: `C` and `O` both verify challenges of the action `otp_request`; if they do not use the same Redis, 1 solved challenge can be used 1 time at each service. |
| Q6  | The texts of the account screens are in 2 files of `apps/portal/i18n/`. Owner answer 3 of the UX document says "one translation file per language".                                                                             | (a) Keep the 2 portal files; the Board reviewer gets 2 file pairs. (b) Move the keys to `packages/ui/i18n/*.json` after R1-13 and R1-24 merge (a move with no text change). (c) Move them now (merge conflicts with the 2 other sessions).                 | (b).                                                                                                                                                                                                                                                                                                |
| Q7  | Is the log-out in 2 steps (header link, then a button on `/log-out`) acceptable?                                                                                                                                                | (a) Yes. (b) 1 click: the header control becomes a button that sends the `DELETE` (a change of `PortalHeader` in `packages/ui`, and a way to give it the call).                                                                                            | (a) for this item; (b) as a follow-up if the owner wants it. A `GET` must never end a session in both options.                                                                                                                                                                                      |
| Q8  | The portal counts the tries left from its own setting `OTP_MAX_TRIES`. A different value in the portal and in `O`, or tries in another window, gives a wrong number.                                                            | (a) Accept; the deployment sets both from 1 value. (b) The API gives the tries left in the `422` body (an API change of R1-05 and R1-06). (c) Do not show the number.                                                                                      | (a) now. (b) is better later, but it changes the rule "a limited verify gives the same 422" (owner answer Q17 of R1-06), so it needs an owner decision.                                                                                                                                             |
| Q9  | The registration flow has no `Back` button on steps 2 and 3 (mockup p04 has one).                                                                                                                                               | (a) No `Back`; `Start again` after an expiry. (b) `Back` from step 3 to step 2.                                                                                                                                                                            | (a). The draft of R1-06 has 1 direction; a `Back` needs a check of what the API accepts for a second email.                                                                                                                                                                                         |

## Design conflicts

None. The plan changes no decision of the design. The differences from the test-case file are proposals of the test designer or conflicts between 2 test cases; they are in the table "Changes to the test-case file".

---

## Appendix A: `apps/portal/i18n/account.en.json`

The file has exactly these keys and texts. `account.bn.json` has the same keys.

```json
{
  "account.unit.second": "{n} second",
  "account.unit.seconds": "{n} seconds",
  "account.unit.minute": "{n} minute",
  "account.unit.minutes": "{n} minutes",
  "account.unit.hour": "{n} hour",
  "account.unit.hours": "{n} hours",

  "account.error.loginFailed": "The mobile number, registration number or password is wrong. Check them and try again.",
  "account.error.loginLocked": "Too many wrong tries. Try again in {time}.",
  "account.error.loginLockedLater": "Too many wrong tries. Try again later.",
  "account.error.otpWrongSms": "The code is wrong or expired. Check the SMS and try again. Tries left: {n}.",
  "account.error.otpWrongEmail": "The code is wrong or expired. Check the email and try again. Tries left: {n}.",
  "account.error.otpNoTries": "You have no tries left for this code. Get a new code.",
  "account.error.otpExpired": "This code has expired. Get a new code.",
  "account.error.otpSendLimit": "You asked for too many codes. Try again in {time}.",
  "account.error.otpSendLimitLater": "You asked for too many codes. Try again later.",
  "account.error.otpVerifyLimit": "Too many tries. Try again in {time}.",
  "account.error.otpVerifyLimitLater": "Too many tries. Try again later.",
  "account.error.botCheckFailed": "We could not check your browser. Try again.",
  "account.error.verificationInvalid": "Your code check is no longer valid. Get a new code and try again.",
  "account.error.registrationExpired": "The time to finish the registration ended. Start again.",
  "account.error.registrationMaybeDone": "Your account can already exist. Log in with your mobile number. If you cannot log in, start again.",
  "account.error.registrationIncomplete": "Verify your email ID before you set a password.",
  "account.error.mobileTaken": "An account with this mobile number already exists. Log in, or reset your password.",
  "account.error.emailTaken": "An account with this email ID already exists. Enter another email ID, or log in.",
  "account.error.accountTakenNow": "An account with this mobile number or email ID was made a short time ago. Log in, or start again.",
  "account.error.contactMobileTaken": "Another account uses this mobile number. Enter a different number.",
  "account.error.contactEmailTaken": "Another account uses this email ID. Enter a different email ID.",
  "account.error.contactMobileSame": "The new mobile number is the same as your current number. Enter a different number.",
  "account.error.contactEmailSame": "The new email ID is the same as your current email ID. Enter a different email ID.",
  "account.error.passwordTooShort": "Enter a password of at least 10 characters.",
  "account.error.passwordTooLong": "Enter a password of 128 characters or fewer.",
  "account.error.passwordPersonalData": "Do not use your name, mobile number or date of birth in the password.",
  "account.error.passwordMismatch": "Type the same password in both fields.",
  "account.error.currentPasswordWrong": "The current password is wrong. Check it and try again.",
  "account.error.passwordSame": "Enter a new password that is different from the current password.",
  "account.error.sessionEnded": "Your session ended. Log in again.",
  "account.error.forbidden": "We could not accept this request. Reload the page and try again.",
  "account.error.badRequest": "Check the details that you entered and try again.",
  "account.error.server": "We could not complete this now. Try again in a few minutes.",

  "account.error.nameRequired": "Enter your name",
  "account.error.name": "Enter your name in English letters or in Bengali letters, not both. Use 100 characters or fewer.",
  "account.error.dateOfBirthRequired": "Enter your date of birth",
  "account.error.dateOfBirth": "Enter a real date of birth. You must be 14 years or older.",
  "account.error.mobile": "Enter your mobile number as 10 digits, like 9876543210",
  "account.error.emailRequired": "Enter your email ID",
  "account.error.email": "Enter your email ID, like name@example.com",
  "account.error.loginRequired": "Enter your mobile number or registration number",
  "account.error.login": "Enter your 10-digit mobile number or your registration number, like WBPRB26R0412887",
  "account.error.passwordRequired": "Enter your password",

  "account.status.loggedOut": "You are logged out.",
  "account.status.resendReady": "You can now get a new code.",
  "account.status.botCheck": "Checking your browser. This can take a few seconds.",

  "account.otp.valid": "The code is valid for {time}.",
  "account.otp.resendWait": "You can get a new code in {time}.",
  "account.otp.incomplete": "Enter the 6-digit code",
  "account.otp.sentToEmail": "Sent to {address}",

  "account.action.sendOtp": "Send OTP",
  "account.action.sendingOtp": "Sending OTP…",
  "account.action.verify": "Verify",
  "account.action.verifying": "Verifying…",
  "account.action.continue": "Continue",
  "account.action.changeDetails": "Change these details",
  "account.action.startAgain": "Start again",
  "account.action.logIn": "Log in",
  "account.action.resetPassword": "reset your password",
  "account.noscript": "Turn on JavaScript in your browser to use this page.",

  "account.field.name": "Candidate's name",
  "account.field.name.hint": "Write it in English letters or in Bengali letters, not both. No title such as Sri or Smt.",
  "account.field.dateOfBirth": "Date of birth",
  "account.field.mobile": "Mobile number",
  "account.field.mobile.hint": "10 digits. We send a 6-digit code to this number.",
  "account.field.email": "Email ID",
  "account.field.email.hint": "We send a 6-digit code to this email ID.",
  "account.field.password": "Password",
  "account.field.confirm": "Confirm password",
  "account.field.newPassword": "New password",
  "account.field.confirmNew": "Confirm new password",
  "account.field.login": "Mobile number or registration number",
  "account.password.rules": "At least 10 characters. Do not use your name, mobile number or date of birth. Do not use a password from another website.",

  "account.signUp.title": "Sign up",
  "account.signUp.h1": "New applicant sign-up",
  "account.signUp.lead": "One account for all advertisements. Already have an account?",
  "account.signUp.steps": "Registration steps",
  "account.signUp.step1": "Your details",
  "account.signUp.step2": "Email ID",
  "account.signUp.step3": "Password",
  "account.signUp.details.h2": "Your details and mobile number",
  "account.signUp.details.intro": "Write your name and date of birth as in your Madhyamik admit card. Use a mobile number that you will keep. The Board sends every message about your application to it.",
  "account.signUp.email.h2": "Your email ID",
  "account.signUp.email.intro": "The Board also sends messages about your application to this email ID.",
  "account.signUp.password.h2": "Make a password",
  "account.signUp.password.intro": "You log in with your mobile number or your registration number and this password.",
  "account.signUp.create": "Create account",
  "account.signUp.creating": "Creating account…",

  "account.done.title": "Account created",
  "account.done.ready": "Your account is ready",
  "account.done.h1": "Your registration number",
  "account.done.number": "Registration number",
  "account.done.keep": "Write it down. You can log in with it or with your mobile number.",
  "account.done.profile": "Complete your profile",

  "account.logIn.title": "Log in",
  "account.logIn.newUser": "Are you a new user?",
  "account.logIn.signUp": "Sign up",
  "account.logIn.hint": "For example, 9876543210 or WBPRB26R0412887",
  "account.logIn.submit": "Log in",
  "account.logIn.busy": "Logging in…",
  "account.logIn.forgot": "Forgot your password?",
  "account.logIn.help": "Cannot log in?",

  "account.logOut.title": "Log out",
  "account.logOut.text": "Select Log out to end your session on this device.",
  "account.logOut.submit": "Log out",
  "account.logOut.busy": "Logging out…",
  "account.logOut.stay": "Stay logged in",

  "account.reset.title": "Reset your password",
  "account.reset.remembered": "Remembered it?",
  "account.reset.verify.h2": "Verify that the account is yours",
  "account.reset.verify.intro": "We send an OTP to the mobile number of your account.",
  "account.reset.sent": "If the details match an account, we sent a 6-digit code to the mobile number of that account.",
  "account.reset.password.h2": "Set a new password",
  "account.reset.note": "We log you out on all devices and send a message about the change.",
  "account.reset.submit": "Reset password",
  "account.reset.busy": "Resetting password…",
  "account.reset.done": "Your password is changed. Log in with the new password.",
  "account.reset.help": "You do not have this mobile number any more?",

  "account.contact.changeMobile": "Change mobile number",
  "account.contact.changeEmail": "Change email ID",
  "account.contact.currentMobile": "Current mobile number",
  "account.contact.currentEmail": "Current email ID",
  "account.contact.newMobile": "New mobile number",
  "account.contact.newEmail": "New email ID",
  "account.contact.intro": "We send 1 code to your current value and 1 code to the new value.",
  "account.contact.step1Mobile": "Step 1 of 2: verify your current mobile number",
  "account.contact.step2Mobile": "Step 2 of 2: verify your new mobile number",
  "account.contact.step1Email": "Step 1 of 2: verify your current email ID",
  "account.contact.step2Email": "Step 2 of 2: verify your new email ID",
  "account.contact.confirm.h2": "Confirm the change",
  "account.contact.confirm.text": "After the change, we log you out on your other devices.",
  "account.contact.busy": "Changing…",
  "account.contact.doneMobile": "Your mobile number is changed.",
  "account.contact.doneEmail": "Your email ID is changed.",
  "account.contact.back": "Back to your profile",

  "account.session.title": "Your session ends in 2 minutes",
  "account.session.body": "Stay logged in to continue.",
  "account.session.stay": "Stay logged in",
  "account.session.logOut": "Log out"
}
```

Rules for the file:

- JSON has no empty lines between groups in the real file if the formatter removes them; the groups above are only for reading.
- `account.otp.sentToEmail` is not used when `OtpInput` shows `otp.sentTo` of `@prb/ui` with the masked email; keep 1 of the 2 and remove the other key from both files before the commit of Task 3. `otp.sentTo` of `@prb/ui` (`Sent to {number}`) is the one that the tests expect.
- The helpline line is `account.logIn.help` (or `account.reset.help`), then `t(lang, 'frame.helpline', { number })` of `@prb/ui` when the helpline of `loadSiteSettings()` is not empty, then the link `t(lang, 'frame.helpLink')` to `/help`.
- TC-R1-44-01 (d) checks each value: no code name, no HTTP status number, no `!`, none of the words `Invalid input`, `Error:`, `Oops`, `sorry`.
