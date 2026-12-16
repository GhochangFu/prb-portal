# R1-69 Zero-fee drives Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An application whose online fee total is 0 is complete at the final submit. Its payment state is `not_required`. The confirmation shows no "Pay the fee" button and says that the application is complete. The strip and the drive card never show `₹0`. An application with a fee stays as R1-16 made it (`pending`, inactive "Pay the fee"). The fee rules, the column `fee` and the column `payment_state` stay.

**Architecture:** `@prb/application` gets 1 new pure file, `payment.ts`: `paymentStateOf` (fee to payment state) and `isApplicationComplete` (for R1-68 and R1-23). `DraftView` gets the key `paymentState`, read from the `application` row. Drive migration `0012` adds 1 check that keeps `fee` and `payment_state` of a submitted row in agreement. `ApplicationSubmitService` writes the payment state of `paymentStateOf` into the row and into the audit event. The R1-04 trigger copies the value to the outbox and the worker copies it to `candidate_summary` (no change there). In the portal, `SubmittedPanel`, `ApplicationStrip` and `DriveCard` get 1 branch each, with 3 new text keys.

**Tech Stack:** TypeScript, NestJS (`apps/api`, group `candidate`), Kysely, PostgreSQL, Zod, Next.js and React 19 (`apps/portal`), Vitest (unit; integration with real PostgreSQL, Redis and an S3 store through `@prb/testing` and `@prb/test-world`), Playwright with `@axe-core/playwright` (project `profile`).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (here "design") §6.2 paragraph "Change of 2026-12-15 (owner decision): zero-fee drives", §6.3, §6.4, §13, §14, §16. `ROADMAP.md` row R1-69. Lead brief of 2026-12-15 (decisions L1 to L7). Test cases: `docs/superpowers/plans/items/R1-69-zero-fee-drives.test-cases.md` (TC-R1-69-01 to TC-R1-69-39).

**Branch:** `claude/compassionate-clarke-8a4j9f` (from `main` 521bd5d; lead decision: the session uses this branch).

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), the lines that apply to this item:

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend. Kysely, Zod, Vitest, Testcontainers, Playwright, pino.
- A separate database for each drive. A module never reads the tables of another module.
- Rules are data, not code. The payment state comes from the fee of the rule engine, never from a drive code. TC-R1-69-06.
- No dynamic SQL from user input. All queries use parameters (design §16).
- Each endpoint checks the login and the permission on the server (design §16). TC-R1-69-21 (c), TC-R1-69-22.
- Every data change writes to the audit log (design §14). TC-R1-69-16, TC-R1-69-17.
- Error responses show no technical detail (design §16). TC-R1-69-21.
- No secret in code, configuration files, tables, logs or test fixtures. Test data is synthetic.
- Repository text follows the repository style. The plan and the reports are in ASD-STE100.

Owner and lead rules for this item:

- **Do not change:** `.github/workflows/ci.yml`; each file of `drives/`; `apps/console`; an existing migration file; an existing key or value of `packages/ui/i18n/en.json` and `bn.json` (add new keys only, in both files; the Bengali values are drafts).
- **Migration name:** `packages/db/migrations/drive/0012_application_fee_payment.sql` (the number `0012` is reserved for R1-69). No central migration.
- **No general value list check of `payment_state`** in a database (lead decision L2: the worker tests write test values, for example `p1`).
- **Only this item writes `not_required`**, and only through `paymentStateOf`. No code compares a drive code to choose the payment state.
- **Never log a candidate value.** No log line gets the fee, the payment state, the category, the name, the place or a mobile number. No `console.` call in `apps/portal/components/**`.
- **Out of scope:** payment, repay, gateway, reconciliation (R1-18 to R1-20); the first complete application rule (R1-68); "My applications" and the text of the next action (R1-23); the PDF and the messages (R1-17).
- **Module rules of `TC-R1-14-54`** (`packages/repo-tests`): no drive code and no field ID of a drive file in `apps/api/src/application`, `apps/portal/components/apply` and `packages/application/src`; the entry `@prb/application/form` imports only `@prb/rules`, `@prb/drives` and `zod`; no `new Date()` and no `Date.now(` in these folders.
- **No inline style** (CSP). This item adds no CSS rule.
- **e2e tests use web-first waits only.** Do not add `page.waitForTimeout`. An axe test has a time limit of 90 s.
- **Existing tests:** do not delete a test. Do not add `skip` or `only`. Change an existing assertion only where this plan lists it ("Existing assertions that change").
- **Test names** start with the test case ID, for example `it('TC-R1-69-07 zero-fee submit: complete at the submit', ...)`. A test of a planner decision that has no test case starts with `R1-69 P<n>`.

## Review Focus

The Review Focus of the build plan has 5 lines (owners R1-18, R1-02, R1-03, R1-08 with R1-17, R1-05). No line names R1-69. No line is copied. Line 1 (a gateway response comes late or 2 times) stays with R1-18.

Points that the reviewers of this item must check:

1. `not_required` is written only when the online fee total of the fee row of the candidate is 0. No fee row gives `pending` (TC-R1-69-01 to -03, -06).
2. The fee and the payment state come from the values that the server reads at the submit. No value of the body sets them (TC-R1-69-10, -21).
3. The database refuses a submitted row whose `fee` and `payment_state` do not agree (TC-R1-69-12). The migration changes no row in silence (TC-R1-69-14).
4. A zero-fee submit is 1 transaction with 1 audit event; a repeated submit and 2 submits at the same time make 1 row (TC-R1-69-16, -18, -19).
5. The portal decides by `paymentState`, not by the fee (TC-R1-69-24).
6. No page shows `₹0` (TC-R1-69-25, -27, -28, -31 to -33).
7. No log line has a candidate value (TC-R1-69-35, -36).
8. No file of `drives/` changes (TC-R1-69-37). A fee drive behaves as before (TC-R1-69-08, -17, -30).

## Lead decisions

These are decisions of the lead agent. They are **not** owner approvals. The PR body lists the open points as questions for the owner.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | At the submit, `payment_state` = `not_required` when the online fee total of the candidate is 0, else `pending`; `state` stays `submitted`. A pure function `paymentStateOf` in `@prb/application`. No fee row (null `fee`) gives `pending`. The audit new value of `application.submitted` records the payment state. Only R1-69 writes `not_required`. |
| L2  | Drive migration `0012`: the check `application_fee_payment_check`: for a row with `submitted_at` not null, (`fee` = 0) = (`payment_state` = `not_required`). The migration fails on a bad row; no backfill. No edit of an existing migration. No general value list check of `payment_state`.                                                            |
| L3  | `DraftView` gets `paymentState: 'pending' \| 'not_required' \| 'paid' \| null` (null for a draft), read from the application row. The Zod schema gets the key.                                                                                                                                                                                           |
| L4  | Confirmation: `paymentState` `not_required` gives no Pay button, no pay note, and the text of the new key `submitted.complete` (en + bn draft). Else no change.                                                                                                                                                                                          |
| L5  | Strip: fee 0 gives the pair "Fee" with the value "No fee" (new key `frame.noFee`), never `₹0`. Drive card: fee 0 gives `drives.noFee` "No fee for your category". New keys only.                                                                                                                                                                         |
| L6  | Fixtures: the synthetic test drives `t_nofee_2024` (each fee row 0) and `t_mixfee_2024` (general 17000, SC/ST 0), built as `t_docs_2024`. No file of `drives/` is edited.                                                                                                                                                                                |
| L7  | No change of `.github/workflows/ci.yml`. Never log a candidate value.                                                                                                                                                                                                                                                                                    |

## Decisions of the planner

| No. | Decision                                                                                                                                                                                                                                                                                                               | Reason                                                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The migration file is `0012_application_fee_payment.sql`.                                                                                                                                                                                                                                                              | The name says what the check guards.                                                                                                                                                                                                                    |
| P2  | The check is null-safe: `submitted_at is null or (fee is not distinct from 0) = (payment_state is not distinct from 'not_required')`. Result for a submitted row: `fee` null with `pending` is accepted (TC-R1-69-13); `fee` null with `not_required` is refused; `fee` `0.00` with a null `payment_state` is refused. | With plain `=`, a null value makes the check "unknown", and PostgreSQL accepts the row. Then a submitted row could have `not_required` with no fee. L1 says: never `not_required` without a fee of 0.                                                   |
| P3  | Before the `alter table`, a `do $$ ... $$` block counts the bad rows and raises `application_fee_payment_check: <n> submitted row(s) do not agree` with `errcode` `23514` and `constraint` `application_fee_payment_check`.                                                                                            | TC-R1-69-14 wants the constraint name and the count in the error. The message of `alter table` has no count. The runner gives the message as `detail`; it has no candidate value. `migration-scan.ts` accepts a `do $$` block.                          |
| P4  | `payment.ts` is in the entry `@prb/application/form` (it imports only a type of `@prb/drives`). It has the constant `PAYMENT_STATES` = `['pending', 'not_required', 'paid']`; the view type and the Zod schema use it.                                                                                                 | 1 place for the 3 values. The portal reads the type from `./form`.                                                                                                                                                                                      |
| P5  | A submitted row whose stored `payment_state` is not 1 of the 3 values makes the read fail (`500`, log line `application_draft_failed` with the name of the error only). The API does not guess a state.                                                                                                                | The view enum is strict. Only a direct SQL change can make such a row.                                                                                                                                                                                  |
| P6  | `paymentState` is after `place` in the view. The portal schema has no default for it: deploy the API before the portal (as R1-60 P6).                                                                                                                                                                                  | An old API answer with no payment state must not look like a draft.                                                                                                                                                                                     |
| P7  | `paymentStateOf(result.fee)` runs before `nextApplicationSeq`.                                                                                                                                                                                                                                                         | A bad amount (it throws) then uses no number of the sequence.                                                                                                                                                                                           |
| P8  | No log line gets the payment state or the fee.                                                                                                                                                                                                                                                                         | On a mixed drive, the payment state tells the fee class of the category (TC-R1-69-35).                                                                                                                                                                  |
| P9  | API fixtures: `t_nofee_2024` and `t_mixfee_2024` keep the window of `wbp_cons_2024` v1 (numbers `TN24000001`, `TM24000001`, clock `T1`). The drive list world removes each `t_*` drive before each test.                                                                                                               | As `fileDrive` of `files-world.ts`.                                                                                                                                                                                                                     |
| P10 | e2e fixture: `t_nofee_2024` has the dates of `wbp_cons_2024` v1 moved 3 years back (`opensAt` `2021-03-07T00:00:01+05:30`), its own names, and the clock `T_NOFEE` = `2021-03-10T06:30:00.000Z`. The first number is `TN21000001`. `t_mixfee_2024` is not recorded in e2e (no e2e case uses it).                       | The e2e world keeps a recorded drive. A drive in the window of `T1` adds a card to each drive list test (TC-R1-69-38). `t_docs_2024` uses 2022; 2021 keeps the 2 fixtures apart. The test-case file permits the move ("only the 2 year digits change"). |
| P11 | The fee edits of the 2 fixtures are written 3 times: `packages/application/test/support/drives.ts`, `apps/api/test/zero-fee-world.ts`, `apps/portal/e2e/profile/drives/zero-fee-world.ts`.                                                                                                                             | The same pattern as `t_docs_2024`. The 3 test supports have no shared package.                                                                                                                                                                          |
| P12 | `apps/portal/components/apply/steps.ts` does not change: `stripOfView` and `stripOfItem` already keep `feePaise` `0`. TC-R1-69-26 pins it. `packages/summary`, `apps/worker`, the central migrations and `packages/db/src/schema.ts` do not change.                                                                    | The outbox trigger of `0003` copies `payment_state` as text.                                                                                                                                                                                            |
| P13 | The confirmation of a row with `paid` stays as now (the Pay button). R1-18 changes it when it writes `paid`.                                                                                                                                                                                                           | L4 "Else unchanged". No code writes `paid` before R1-18.                                                                                                                                                                                                |

## Changes to the test-case file (the lead agent makes them before the build)

| TC                      | Change                                                                                                                                                                                                                                                | Reason                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-69-10             | After the `409` `profile_changed`, the test saves the section `personal` again (`PUT` with `{}`), reads the new digest, then sends `S`.                                                                                                               | The stored category of the draft is not the category of the profile; without the save the answer is `409` `section_incomplete` (R1-14 section state). |
| TC-R1-69-12             | 3 more rows: `fee` null with `not_required` fails; `fee` `0.00` with a null `payment_state` fails; `fee` `170.00` with a null `payment_state` is accepted.                                                                                            | P2.                                                                                                                                                   |
| TC-R1-69-14 (b)         | The result of `migrateAllDrives` is `status` `failed`, `migration` `0012_application_fee_payment`, `sqlState` `23514`, `detail` `application_fee_payment_check: 1 submitted row(s) do not agree`.                                                     | P3.                                                                                                                                                   |
| TC-R1-69-15             | The last sentence does not apply: the plan adds no check on `candidate_summary.payment_state`.                                                                                                                                                        | L2.                                                                                                                                                   |
| TC-R1-69-28 to -34, -36 | The e2e clock is `T_NOFEE`; the number is `TN21000001`; the date text is `Submitted on 10 March 2021, 12:00 pm`. The cases on `wbp_cons_2024` keep `T1`.                                                                                              | P10.                                                                                                                                                  |
| TC-R1-69-32             | At `T_NOFEE` the card of `wbp_cons_2024` is an "upcoming" card; it shows `Fee for your category: ₹170`. The test also opens the list at `T1` with a new account: the card of `wbp_cons_2024` (open) shows `₹170` and no card of `t_nofee_2024` shows. | P10. The fee line of a card does not depend on the window.                                                                                            |
| TC-R1-69-35             | The part "TC-R1-69-14 (b)" is checked in `packages/db` on the result of the runner (no API logger is in that path).                                                                                                                                   | The migration runner is not a part of the API.                                                                                                        |

## Existing assertions that change

| File                                                                                                                                                                                                                       | Change                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/application/test/view.unit.test.ts`                                                                                                                                                                              | `VIEW_KEYS`: `'paymentState'` after `'place'`. The 2 tests `TC-R1-16-34` give `paymentState: 'pending'` in `submitted`.                                    |
| `packages/db/test/audit-default-rights.test.ts`, `delete-guard-runner.test.ts` (2 lists), `draft-declarations-migration.test.ts`, `summary-migrate.test.ts` (2 lists), `packages/test-world/src/support.test.ts` (2 lists) | Each list of drive migration names gets `0012_application_fee_payment` (or `0012_application_fee_payment.sql`) after `0011_application_submit`.            |
| `apps/portal/test/apply-fixtures.ts`                                                                                                                                                                                       | `draftView` gets `paymentState: null` (a fixture, no assertion). Each other test object of the type `DraftView` that `pnpm typecheck` names gets the key.  |
| `apps/portal/e2e/profile/drives/submit-world.ts`                                                                                                                                                                           | `openPreview`, `submitAndWait` and `submitByRequest` get an optional last parameter `code` (default `DBW`); `bothFiles` is exported. No assertion changes. |

No other existing assertion changes. `TC-R1-16-20`, `TC-R1-16-37` and `TC-R1-16-38` pass with no change (TC-R1-69-08).

## File structure

```
packages/application/
  src/payment.ts                         NEW  PAYMENT_STATES, PaymentState, isPaymentState, paymentStateOf, isApplicationComplete
  src/form.ts                            + exports of payment.ts
  src/view-types.ts                      DraftView.paymentState
  src/view-schema.ts                     paymentState in the Zod schema
  src/view.ts                            buildDraftView: submitted.paymentState
  test/payment.unit.test.ts              NEW  TC-01 to -05, -37 (fee rows)
  test/support/drives.ts                 + noFeeDrive, mixFeeDrive
  test/view.unit.test.ts                 + TC-20 (unit); VIEW_KEYS
packages/db/
  migrations/drive/0012_application_fee_payment.sql   NEW
  test/application-fee-payment-migration.test.ts      NEW  TC-12, -13, -14, -35 (migration)
  test/*.test.ts (lists of drive migration names)     + '0012_application_fee_payment'
packages/test-world/src/support.test.ts  + '0012_application_fee_payment'
packages/repo-tests/
  src/zero-fee-source.test.ts            NEW  TC-06
  src/drives-unchanged.test.ts           + TC-37 (hashes)
apps/api/
  src/application/application.store.ts   NewApplication.paymentState; ApplicationRow.paymentState
  src/application/application-submit.service.ts   paymentStateOf; audit key paymentState
  src/application/application-draft.service.ts    SubmittedFacts; paymentState in the submitted view
  test/zero-fee-world.ts                 NEW  Z0, ZM, PS, feeDrive, draftOn
  test/zero-fee-submit.test.ts           NEW  TC-07 to -11, -15 to -18, -20 to -22, P5
  test/zero-fee-concurrency.test.ts      NEW  TC-19
  test/zero-fee-logs.test.ts             NEW  TC-35
packages/ui/
  i18n/en.json, i18n/bn.json             + frame.noFee, drives.noFee, submitted.complete
  src/layout/ApplicationStrip.tsx        fee 0 gives frame.noFee
  test/components/ApplicationStrip.test.tsx   + TC-25
  test/i18n-r1-69.test.ts                NEW  the 3 keys
apps/portal/
  components/apply/preview/SubmittedPanel.tsx   the branch of paymentState
  components/drives/DriveCard.tsx        fee 0 gives drives.noFee
  test/apply-fixtures.ts                 paymentState: null
  test/zero-fee-screen.test.ts           NEW  TC-23, -24, -26, -27
  e2e/profile/drives/submit-world.ts     optional code parameters
  e2e/profile/drives/zero-fee-world.ts   NEW  fixture `zero`
  e2e/profile/drives/zero-fee-flow.spec.ts   NEW  TC-28 to -32, -36, -38
  e2e/profile/drives/zero-fee-a11y.spec.ts   NEW  TC-33, -34
README.md                                zero-fee drives; migration 0012; runbook point 22
```

Commands (from the repository root):

- 1 unit or integration file: `pnpm --dir <package folder> exec vitest run <file>`.
- All tests of a package: `pnpm --dir <package folder> test`.
- After a change of `packages/application` or `packages/ui`, before a test of `apps/api` or `apps/portal`: `pnpm --dir packages/application run build` (and the same for `packages/ui`).
- e2e: `pnpm --dir apps/portal exec playwright test --project=profile <spec file>`.

---

### Task 1: The rule (`@prb/application`)

**Files:**

- Create: `packages/application/src/payment.ts`, `packages/application/test/payment.unit.test.ts`
- Modify: `packages/application/src/form.ts`, `packages/application/test/support/drives.ts`

**Interfaces:**

```ts
// packages/application/src/payment.ts
import type { CandidateFee } from '@prb/drives';

/** The values of application.payment_state that the portal knows. Only R1-18 writes 'paid'. */
export const PAYMENT_STATES = ['pending', 'not_required', 'paid'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

export function isPaymentState(value: unknown): value is PaymentState;

/**
 * The payment state of a new submitted application (design §6.2, change of 2026-12-15).
 * 'not_required' only when the engine gave a fee row and its online total is 0. No fee row gives
 * 'pending'. Throws RangeError('fee_invalid') when online is not a safe integer of 0 or more.
 */
export function paymentStateOf(fee: CandidateFee): 'not_required' | 'pending';

/** state 'submitted' and paymentState 'not_required' or 'paid'. */
export function isApplicationComplete(state: string | null, paymentState: string | null): boolean;
```

```ts
// packages/application/test/support/drives.ts
/** t_nofee_2024: wbp_cons_2024 with applicationFee 0, processingCharge 0, channels.online 0 in each fee row. */
export function noFeeDrive(): LoadedDrive;
/** t_mixfee_2024: as noFeeDrive, but the row fee_full is not changed. */
export function mixFeeDrive(): LoadedDrive;
```

- [ ] **Step 1: Write the failing tests** in `packages/application/test/payment.unit.test.ts`.
  - `TC-R1-69-01 fee 0 gives not_required`: `paymentStateOf({ rowId: 'fee_full', online: 0 })` and `paymentStateOf({ rowId: 'fee_full', online: 0, esahaj: 2300 })` are `'not_required'`.
  - `TC-R1-69-02 fee > 0 gives pending; boundary 1 paisa`: `online` `1`, `2000`, `17000`, `27000` each give `'pending'`.
  - `TC-R1-69-03 no fee row; bad amounts`: `{ code: 'no_fee_rule', params: {} }` and `{ code: 'missing_value', params: { fields: [] } }` give `'pending'`. `online` `-1`, `1.5`, `Number.NaN` each throw `RangeError`.
  - `TC-R1-69-04 the definition of complete`: `isApplicationComplete` gives `true`, `true`, `false`, `false`, `false`, `false` for (`submitted`, `not_required`), (`submitted`, `paid`), (`submitted`, `pending`), (`submitted`, `null`), (`draft`, `not_required`), (`cancelled`, `paid`).
  - `TC-R1-69-05 the fixtures give the expected fees`: with `effectiveValues(drive.rules, stored, profileOf({ category }))` (the stored values: the profile values, `svcH(3, 0, 0)`, `EDU_W`; as `record.unit.test.ts`), `result.fee` is: `noFeeDrive()` with `G`: `{ rowId: 'fee_full', online: 0, esahaj: 2300 }`; with `C`: `{ rowId: 'fee_sc_st', online: 0, esahaj: 2300 }`; `mixFeeDrive()` with `G`: `online` `17000`; with `C`: `online` `0`. Each `result.overall` is `'eligible'`. `noFeeDrive().facts.driveCode` is `'t_nofee_2024'`; `mixFeeDrive().facts.driveCode` is `'t_mixfee_2024'`.
  - `TC-R1-69-37 the 4 drive files keep a fee for each category`: for each code of `DRIVE_CODES` and each row of `repoDrive(code).rules.fee.rows`: `applicationFee + processingCharge + (channels.online ?? 0)` is `2000`, `17000` or `27000`, and `paymentStateOf({ rowId: row.id, online: total })` is `'pending'`. (A guard for the files: it passes when the function exists.)
  - `R1-69 P4 isPaymentState`: `true` for the 3 values; `false` for `'free'`, `''`, `null`, `1`. `PAYMENT_STATES` equals `['pending', 'not_required', 'paid']`. `formEntry.paymentStateOf` and `mainEntry.paymentStateOf` are the same function.
- [ ] **Step 2: Run** `pnpm --dir packages/application exec vitest run test/payment.unit.test.ts`. Expected: FAIL, `Cannot find module '../src/payment.js'` (and `noFeeDrive` is not exported).
- [ ] **Step 3: Commit** `test(red): TC-R1-69-01, TC-R1-69-02, TC-R1-69-03, TC-R1-69-04, TC-R1-69-05, TC-R1-69-37`.
- [ ] **Step 4: Write the code.**

```ts
export function isPaymentState(value: unknown): value is PaymentState {
  return typeof value === 'string' && (PAYMENT_STATES as readonly string[]).includes(value);
}

export function paymentStateOf(fee: CandidateFee): 'not_required' | 'pending' {
  if (!('rowId' in fee)) return 'pending';
  if (!Number.isSafeInteger(fee.online) || fee.online < 0) throw new RangeError('fee_invalid');
  return fee.online === 0 ? 'not_required' : 'pending';
}

export function isApplicationComplete(state: string | null, paymentState: string | null): boolean {
  return state === 'submitted' && (paymentState === 'not_required' || paymentState === 'paid');
}
```

`form.ts`: `export { PAYMENT_STATES, isApplicationComplete, isPaymentState, paymentStateOf } from './payment.js';` and `export type { PaymentState } from './payment.js';`. `support/drives.ts`: the 2 fixtures with `editedDrive('wbp_cons_2024', ...)` and `renamed(config, code)`; the edit sets `applicationFee = 0`, `processingCharge = 0`, `channels.online = 0` and keeps `channels.esahaj` `2300`.

- [ ] **Step 5: Run** `pnpm --dir packages/application test`. Expected: PASS; `payment.ts` has 100 % line coverage.
- [ ] **Step 6: Commit** `feat(application): payment state of a zero-fee application (R1-69)`.

### Task 2: `paymentState` in the draft view

**Files:**

- Modify: `packages/application/src/view-types.ts`, `view-schema.ts`, `view.ts`, `packages/application/test/view.unit.test.ts`
- Modify: `apps/api/src/application/application.store.ts`, `application-draft.service.ts`
- Modify: `apps/portal/test/apply-fixtures.ts`

**Interfaces:**

```ts
// view-types.ts, after `place`
/** The payment state of the application row (R1-69). null for a draft. */
paymentState: PaymentState | null;

// view-schema.ts, after `place` (no default: planner decision P6)
paymentState: z.enum(PAYMENT_STATES).nullable(),

// view.ts, buildDraftView input
submitted?: { applicationNo: string; submittedAt: Date; place: string; paymentState: PaymentState };
// output, after `place`
paymentState: submitted?.paymentState ?? null,

// application.store.ts
export interface ApplicationRow { /* ... */ /** As stored. The draft service checks it. */ paymentState: string | null; }

// application-draft.service.ts
/** The values of a submitted application that the view needs (R1-16, R1-69). */
export interface SubmittedFacts {
  applicationNo: string;
  submittedAt: Date;
  place: string;
  paymentState: PaymentState;
}
```

- [ ] **Step 1: Write the failing tests** in `packages/application/test/view.unit.test.ts`.
  - Change `VIEW_KEYS` (the key `'paymentState'` after `'place'`) and give `paymentState: 'pending'` in the `submitted` input of the 2 tests `TC-R1-16-34`.
  - `TC-R1-69-20 (unit) paymentState in the view`: `buildDraftView` with no `submitted` gives `paymentState` `null`. With `submitted: { applicationNo: 'TN24000001', submittedAt, place: 'Kolkata', paymentState: 'not_required' }` on `noFeeDrive()` it gives `paymentState` `'not_required'` and `fee` `{ onlinePaise: 0 }`. With `'pending'` on `CONS` it gives `'pending'` and `fee` `{ onlinePaise: 17000 }`.
  - `TC-R1-69-20 (schema) the schema of paymentState`: from the JSON of a view, `parseDraftView` gives a view for `paymentState` `'not_required'`, `'pending'`, `'paid'` and `null`; it gives `null` for `'free'`, for `''` and for a view with no key `paymentState`.
- [ ] **Step 2: Run** `pnpm --dir packages/application exec vitest run test/view.unit.test.ts`. Expected: FAIL: the view has no key `paymentState`; the schema accepts the view with no key.
- [ ] **Step 3: Commit** `test(red): TC-R1-69-20 (unit)`.
- [ ] **Step 4: Write the code.**
  - `@prb/application`: the 3 changes of "Interfaces".
  - `application.store.ts`, `readApplication`: add `'payment_state'` to the select; the result gets `paymentState: row.payment_state`.
  - `application-draft.service.ts`: `DraftContext.submitted` and the last parameter of `viewOf` have the type `SubmittedFacts`. `submittedOf` checks the stored value and gives it back:

    ```ts
    if (!isPaymentState(application.paymentState)) {
      throw new Error('the payment state is not readable');
    }
    // in the result: paymentState: application.paymentState
    ```

    `contextOf` and `submittedView` put `paymentState` into their `submitted` object. No other change of the service.

  - `apps/portal/test/apply-fixtures.ts`: `draftView` gets `paymentState: null` after `place`.
- [ ] **Step 5: Run** `pnpm --dir packages/application test`, `pnpm --dir packages/application run build`, `pnpm typecheck`, `pnpm --dir apps/api exec vitest run test/submit.test.ts`, `pnpm --dir apps/portal test`. Expected: PASS. Give `paymentState` to each test object that the type check names.
- [ ] **Step 6: Commit** `feat: paymentState in the draft view (R1-69)`.

### Task 3: Drive migration `0012`

**Files:**

- Create: `packages/db/migrations/drive/0012_application_fee_payment.sql`, `packages/db/test/application-fee-payment-migration.test.ts`
- Modify: the lists of drive migration names ("Existing assertions that change")

**Interface (the complete file):**

```sql
-- R1-69 (lead decision L2): a submitted application has the fee 0 exactly when its payment state
-- is 'not_required' (design §6.2, change of 2026-12-15). The check reads submitted_at, not the
-- state (as application_submitted_check of 0011). It is null-safe (planner decision P2): no fee
-- (null) is never 'not_required'. The block stops the migration when a submitted row does not
-- agree; it changes no row. The message has the constraint name and the count only.
do $$
declare
  bad bigint;
begin
  select count(*) into bad from application
    where submitted_at is not null
      and (fee is not distinct from 0) <> (payment_state is not distinct from 'not_required');
  if bad > 0 then
    raise exception 'application_fee_payment_check: % submitted row(s) do not agree', bad
      using errcode = '23514', constraint = 'application_fee_payment_check';
  end if;
end $$;

alter table application
  add constraint application_fee_payment_check check (
    submitted_at is null
    or (fee is not distinct from 0) = (payment_state is not distinct from 'not_required'));
```

- [ ] **Step 1: Write the failing tests** in `packages/db/test/application-fee-payment-migration.test.ts` (the world, `withLogin`, `withTestActor`, `failure` and the row template of `application-submit-migration.test.ts`; the insert helper takes `fee: string | null`, `paymentState: string | null`, `state` and `submittedAt: boolean`). Change the lists of migration names in the same step.
  - `R1-69 L2 the migration 0012 is in the history after 0011`: `names.indexOf('0012_application_fee_payment')` is `names.indexOf('0011_application_submit') + 1`.
  - `TC-R1-69-12 the check refuses a wrong pair`, as `prb_app` with the test actor. Submitted rows (`fee`, `payment_state`): (a) `0.00`, `pending`; (b) `170.00`, `not_required`; (c) `0.00`, `paid` each fail with `{ code: '23514', constraint: 'application_fee_payment_check' }`. (d) `0.00`, `not_required`; (e) `170.00`, `pending`; (f) `170.00`, `paid` are accepted. (g) `update application set payment_state = 'pending'` on the row of (d) fails with the same pair. (h) `update application set fee = 0` on the row of (e) fails with the same pair. P2: (`null`, `not_required`) fails; (`0.00`, `null`) fails; (`170.00`, `null`) is accepted. The update (g) as the superuser fails too. After the test, `select fee::text, payment_state` of (d) and (e) gives `0.00` / `not_required` and `170.00` / `pending`.
  - `TC-R1-69-13 rows that are not submitted are not checked`: accepted: `state` `draft`, no `submitted_at`, (`0.00`, `pending`); `state` `submitted`, no `submitted_at` (a row of the R1-04 tests), (`0.00`, `pending`) and (`0.00`, `p1`); a submitted row with `fee` null and `pending`.
  - `TC-R1-69-14 (a) the migration on a database with old rows`: a drive database made with `testFolder('drive', {}, undefined, { only: [...] })` that holds the 11 files `0001_standard_schema` to `0011_application_submit` (`world.stateC()`, then `createDriveDatabase({ code: 'drive_a' }, { url: world.migratorUrl, migrationsDir })`). 2 submitted rows `170.00` / `pending`. `migrateAllDrives({ url: world.migratorUrl })` equals `{ status: 'ok', drives: [{ code: 'drive_a', applied: ['0012_application_fee_payment'] }], skipped: [] }`. The rows (`to_jsonb`) are equal before and after. The counts of `audit_change` and `summary_outbox` do not change.
  - `TC-R1-69-14 (b) the migration stops on a bad row`: the same start, and 1 more submitted row `0.00` / `pending` (name `Rahim Sk`). The result equals `{ status: 'failed', drives: [], failedDrive: 'drive_a', reason: 'migration_failed', migration: '0012_application_fee_payment', sqlState: '23514', detail: 'application_fee_payment_check: 1 submitted row(s) do not agree', migrated: [], notStarted: [], skipped: [] }`. The history has no `0012_application_fee_payment`; `pg_constraint` has no `application_fee_payment_check`; the rows are equal before and after. Then, as `prb_app` with the test actor, `update application set payment_state = 'not_required'` on the bad row; a second `migrateAllDrives` gives `status` `ok` with `applied` `['0012_application_fee_payment']`; a third gives `applied` `[]`.
  - `TC-R1-69-35 (migration) the failure has no candidate value`: `JSON.stringify` of the failed result of (b) holds no `Rahim`, no `candidate_id` value and no `application_no` value of the rows.
  - `R1-69 the audit triggers are complete`: `select * from audit_trigger_problems()` gives no row.
- [ ] **Step 2: Run** `pnpm --dir packages/db exec vitest run test/application-fee-payment-migration.test.ts`. Expected: FAIL: the history has no `0012_application_fee_payment`; (a), (b), (c) are accepted.
- [ ] **Step 3: Commit** `test(red): TC-R1-69-12, TC-R1-69-13, TC-R1-69-14, TC-R1-69-35 (migration)`.
- [ ] **Step 4: Write the code:** the migration file above. No other file of `packages/db/src` changes.
- [ ] **Step 5: Run** `pnpm --dir packages/db test`, `pnpm --dir packages/test-world test`, `pnpm --dir packages/summary test`, `pnpm --dir apps/worker test`, and `pnpm --dir apps/api exec vitest run test/submit.test.ts test/submit-refusals.test.ts test/submit-concurrency.test.ts test/submit-lock.test.ts` (TC-R1-69-13: the R1-04 and R1-16 suites). Expected: PASS with no change of these suites other than the name lists.
- [ ] **Step 6: Commit** `feat(db): drive migration 0012, fee and payment state agree (R1-69)`.

### Task 4: The submit writes the payment state (`apps/api`)

**Files:**

- Create: `apps/api/test/zero-fee-world.ts`, `zero-fee-submit.test.ts`, `zero-fee-concurrency.test.ts`, `zero-fee-logs.test.ts`, `packages/repo-tests/src/zero-fee-source.test.ts`
- Modify: `apps/api/src/application/application.store.ts`, `application-submit.service.ts`, `packages/repo-tests/src/drives-unchanged.test.ts`

**Interfaces:**

```ts
// application.store.ts
export interface NewApplication {
  /* ... */
  /** paymentStateOf of the fee of the candidate (R1-69). */
  paymentState: 'pending' | 'not_required';
}
// insertApplication: payment_state: row.paymentState   (no literal state in the store)

// application-submit.service.ts, in write(), before nextApplicationSeq (P7)
const paymentState = paymentStateOf(result.fee);
// insertApplication({ ..., paymentState, ... })
// audit: { applicationNo, paymentState, configVersion, rulesVersion, place, checklist, declaration, declarations }
```

```ts
// apps/api/test/zero-fee-world.ts (the submit world of R1-16 plus the 2 fixtures)
export const Z0 = 't_nofee_2024';
export const ZM = 't_mixfee_2024';
/** PS: as P1 with the category SC. The name is set with setAccountName. */
export const PS: CandValues = { dob: '1995-06-15', gender: 'male', category: 'SC', state: 'IN-WB' };

interface FeeRow {
  id: string;
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}
function feeRows(config: Record<string, unknown>): FeeRow[]; // config.rules.fee.rows
function zero(row: FeeRow): void {
  // channels.esahaj stays 2300
  row.applicationFee = 0;
  row.processingCharge = 0;
  row.channels.online = 0;
}
export const FEE_DRIVES = {
  t_nofee_2024: (config) => {
    feeRows(config).forEach(zero);
  },
  t_mixfee_2024: (config) => {
    feeRows(config)
      .filter((row) => row.id !== 'fee_full')
      .forEach(zero);
  },
} as const;
/** Records the fixture as version 1 with testDrive of draft-world.ts (as fileDrive). */
export function feeDrive(w: ProfileWorld, code: keyof typeof FEE_DRIVES): Promise<void>;
/** D4 on a drive: cand, the name when given, then fillDraft(c, made, code, D4_SECTIONS). */
export function draftOn(
  w: ProfileWorld,
  c: ApiApp,
  code: string,
  values?: CandValues,
  name?: string,
): Promise<Cand & { version: number }>;
```

Each test file uses `useSubmitWorld()`, sets the clock to `T1`, and calls `feeDrive` for the fixtures that it uses.

- [ ] **Step 1: Write the failing tests.**

  `apps/api/test/zero-fee-submit.test.ts`:
  - `TC-R1-69-07 zero-fee submit: complete at the submit`: `P1` with `draftOn(w, c, Z0)`; `submit(c, cookie, Z0, B0(version))` gives `200` with `state` `'submitted'`, `applicationNo` `'TN24000001'`, `paymentState` `'not_required'`, `fee` `{ onlinePaise: 0 }`, `submittedAt` `'2024-03-10T06:30:00.000Z'`. `driveRows(w, Z0, 'application')` has 1 row; `applicationOf` gives `state` `'submitted'`, `fee` `'0.00'`, `payment_state` `'not_required'`, `submitted_at` equal to `T1`. `isApplicationComplete(row.state, row.payment_state)` is `true`. The drive database has no table whose name starts with `payment` (`information_schema.tables`).
  - `TC-R1-69-08 fee drive: no change from R1-16`: `draftD4(w, c)`; `200`; `applicationNo` `'WC24000001'`, `paymentState` `'pending'`; row `fee` `'170.00'`, `payment_state` `'pending'`, `state` `'submitted'`; `isApplicationComplete` is `false`.
  - `TC-R1-69-09 the fee of the category decides (mixed drive)`: `P1` then `PS` (name `RINA SARDAR`) on `ZM`: `TM24000001`, `'170.00'`, `'pending'`; then `TM24000002`, `'0.00'`, `'not_required'`. `PS` on `wbp_cons_2024` (a new account): `fee` `'20.00'`, `payment_state` `'pending'`.
  - `TC-R1-69-10 the fee comes from the values at the submit`: `PS` with `draftOn(w, c, ZM, PS)`; `d = await digestOf(c, cookie, ZM)`; `changePersonal(w, cookie, { category: 'UR' })`; `submit` with `{ ...B0(version), checklistDigest: d }` gives `409` `profile_changed`, and `applicationOf` is `undefined`. Then `saveSection(c, cookie, ZM, 'personal', version, {})` (`200`, the new version), and `submit` with `B0(newVersion)` gives `200`; the row has `caste` `'G'`, `fee` `'170.00'`, `payment_state` `'pending'`.
  - `TC-R1-69-11 a refused zero-fee submit writes nothing`: `cand(w, c, P1)`, then `fillDraft(c, made, Z0, D4_SECTIONS, [['photo', F1]], ['photo'])`; `countsOf` before; `submit` gives `409` with the body `{ error: 'upload_incomplete', slots: ['signature'], requestId }`; `countsOf` is equal; `driveRows(w, Z0, 'application')` is `[]`.
  - `TC-R1-69-15 not_required reaches the summary`: after the submit of TC-07, `driveRows(w, Z0, 'summary_outbox')` has 1 row whose `payload` matches `{ application_no: 'TN24000001', application_state: 'submitted', payment_state: 'not_required', candidate_id, version: 1, deleted: false }` and whose `processed_at` is null. After `runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger })`, the `candidate_summary` row of (`candidate_id`, `t_nofee_2024`) has `application_state` `'submitted'` and `payment_state` `'not_required'`, and the outbox row has `processed_at`.
  - `TC-R1-69-16 audit rows of a zero-fee submit`: the new `audit_event` rows of `Z0` are exactly 1: `action` `'application.submitted'`, `object_type` `'application'`, `object_id` the `id` of the row, `actor_id` the account, `actor_role` `'candidate'`; `new_value` matches `{ applicationNo: 'TN24000001', paymentState: 'not_required', configVersion: 1, rulesVersion: 't_nofee_2024.v1' }`. `driveChanges(w, Z0, 'application')` is 1 `INSERT` whose `new_row` has `payment_state` `'not_required'` and `Number(new_row.fee)` `0`. The `application_draft` changes of the same `txid` are 1 `UPDATE`. After `w.pg.link(driveDb(Z0))`, `checkAuditChain` gives `status` `'ok'` for `audit_event` and `audit_change`.
  - `TC-R1-69-17 audit of a fee submit`: on `wbp_cons_2024`, `new_value` matches `{ applicationNo: 'WC24000001', paymentState: 'pending' }`.
  - `TC-R1-69-18 a second zero-fee submit gives the same answer`: after the first `200`, `countsOf`; (a) `submit` with `B0(version)`; (b) `submit` with `{ ...B0(1), place: 'Howrah' }`. Both give `200` and a body equal to the first body. `countsOf` is equal. The row keeps `payment_state` `'not_required'` and `place` `'Kolkata'`.
  - `TC-R1-69-20 paymentState in the DraftView`: (a) `P1` with `draftOn(w, c, Z0)`: `readDraft` and `start` (`200`) give `paymentState` `null`; (b) after the submit: both give `'not_required'` and `fee` `{ onlinePaise: 0 }`; (c) on `wbp_cons_2024` after the submit: `'pending'` and `{ onlinePaise: 17000 }`. `parseDraftView` of each body is not null.
  - `TC-R1-69-21 the browser cannot set the fee or the state`: `draftD4(w, c)`; `countsOf` before. (a) `{ ...B0(v), paymentState: 'not_required' }` and (b) `{ ...B0(v), fee: 0 }` give `400` with the body `{ error: 'bad_request', requestId }`. (c) `submit(c, undefined, DBW, B0(v))` gives `401`. `countsOf` is equal. No answer text holds `stack`, `SQL` or `23514`. Then `B0(v)` gives `200`, `payment_state` `'pending'`, `fee` `'170.00'`.
  - `TC-R1-69-22 another candidate cannot read the state`: after TC-07, a second account (`P1` values, name `RAHUL DAS`) sends `readDraft(c, cookie, Z0)`: `404` with the body `{ error: 'draft_not_found', requestId }`; the text holds no `TN24000001`, no `not_required` and no `ANANYA`.
  - `R1-69 P5 a stored payment state that the portal does not know`: after the submit of TC-08, the superuser sets `payment_state = 'p1'` (`w.pg.guardOff`); `readDraft` gives `500`; the answer text holds no `p1`; 1 log line has `event` `application_draft_failed`.

  `apps/api/test/zero-fee-concurrency.test.ts`:
  - `TC-R1-69-19 2 zero-fee submits at the same time` (`{ timeout: 300_000 }`): 2 apps `a`, `b`; 20 runs, each with a new `draftOn(w, a, Z0)`: `Promise.all` of 2 `submit`. Both `200`; the same `applicationNo` (`/^TN24\d{6}$/`) and `submittedAt`; both `paymentState` `'not_required'`. For the account: 1 `application` row with `payment_state` `'not_required'`, 1 outbox row, 1 event `application.submitted`. No answer has the status `500`; no log line holds `23514` or `40P01`.

  `apps/api/test/zero-fee-logs.test.ts`:
  - `TC-R1-69-35 no candidate value in an API log`: run the flows of TC-07, TC-09 (`P1` and `PS`, name `RINA SARDAR`, on `ZM`), 1 parallel pair of TC-19 and the 3 refusals of TC-21. Then, for each line and each span of `logTexts()`: no text `ANANYA`, `RINA SARDAR`, `1995-06-15`, `Kolkata`, and no mobile number of the accounts of the test. Each line parses as JSON; no key at any depth is `category`, `caste`, `fee`, `paymentState` or `payment_state`; no string value at any depth is `SC`, `UR`, `C` or `G`. The lines have `event` `application_submitted` and `application_submit_repeated`.

  `packages/repo-tests/src/zero-fee-source.test.ts` (the helpers `productSources`, `sourcesOf` and `code` of `application-submit-source.test.ts`; move them to a shared file of `packages/repo-tests/src` if that is cleaner):
  - `TC-R1-69-06 only the submit writes not_required`: the product sources (`apps/api/src`, `packages/*/src`) whose code holds `not_required` are exactly `['packages/application/src/payment.ts']`. The sources of `apps/portal/components` whose code holds `not_required` are exactly `['apps/portal/components/apply/preview/SubmittedPanel.tsx']` (this line is red until Task 6; write it in Task 6 Step 1). The SQL files of `packages/db/migrations` that hold `not_required` are exactly `['drive/0012_application_fee_payment.sql']`. The code of `application.store.ts` holds `payment_state: row.paymentState` and holds no `'pending'`. The code of `application-submit.service.ts` holds `paymentStateOf(result.fee)`. No file that holds `payment_state`, `paymentState` or `not_required` (product sources and `apps/portal/components`) holds `wbp_`, `kp_`, `t_nofee` or `t_mixfee`.

  `packages/repo-tests/src/drives-unchanged.test.ts`:
  - `TC-R1-69-37 no published drive file is edited`: the same check as `TC-R1-16-03` (the list of 13 files and each SHA-256 of `HASHES`). A guard: it passes before the code.

- [ ] **Step 2: Run** `pnpm --dir apps/api exec vitest run test/zero-fee-submit.test.ts test/zero-fee-concurrency.test.ts test/zero-fee-logs.test.ts` and `pnpm --dir packages/repo-tests exec vitest run src/zero-fee-source.test.ts`. Expected: FAIL. Each submit on `t_nofee_2024` gives `500` (the store writes `pending` with the fee `0.00`, and the check `application_fee_payment_check` refuses the row). TC-16 and TC-17: `new_value` has no `paymentState`. TC-06: the store holds `'pending'`. TC-08, TC-21 and the hash test of TC-37 pass (they pin the behaviour that must not change).
- [ ] **Step 3: Commit** `test(red): TC-R1-69-06 to TC-R1-69-11, TC-R1-69-15 to TC-R1-69-22, TC-R1-69-35, TC-R1-69-37`.
- [ ] **Step 4: Write the code.** The 2 changes of "Interfaces". In the store, change the file comment and the comment of `insertApplication` (the payment state comes from the service). In the service, add 1 line to the file comment: the payment state is `paymentStateOf` of the fee of the engine (R1-69); no log line has it. Do not change a log line.
- [ ] **Step 5: Run** `pnpm --dir apps/api test` and `pnpm --dir packages/repo-tests test`. Expected: PASS (the Task 6 line of TC-06 is not written yet).
- [ ] **Step 6: Commit** `feat(api): a zero-fee application is complete at the submit (R1-69)`.

### Task 5: Texts and the strip (`packages/ui`)

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`, `packages/ui/src/layout/ApplicationStrip.tsx`, `packages/ui/test/components/ApplicationStrip.test.tsx`
- Create: `packages/ui/test/i18n-r1-69.test.ts`

**Interface (the new keys; each after the named key, in both files):**

| Key                  | After               | en                                                                       | bn (draft for the Bengali reader of the Board)              |
| -------------------- | ------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `frame.noFee`        | `frame.fee`         | `No fee`                                                                 | `ফি নেই`                                                    |
| `drives.noFee`       | `drives.fee`        | `No fee for your category`                                               | `আপনার শ্রেণির জন্য কোনো ফি নেই`                              |
| `submitted.complete` | `submitted.payNote` | `Your application is complete. No fee is required for this application.` | `আপনার আবেদন সম্পূর্ণ হয়েছে। এই আবেদনের জন্য কোনো ফি লাগবে না।` |

- [ ] **Step 1: Write the failing tests.**
  - `packages/ui/test/i18n-r1-69.test.ts`, `R1-69 L4 L5 the 3 new text keys`: `t('en', key)` and `t('bn', key)` give the values of the table; no value has a placeholder.
  - `packages/ui/test/components/ApplicationStrip.test.tsx`, a new `describe('ApplicationStrip (R1-69)')` with `advtNo` `'PRB/01/2024'` and `lastDate` `'2024-04-05T23:59:59+05:30'`:
    - `TC-R1-69-25 (a) (b) fee 0 shows No fee, never ₹0`: for `feePaise={0}` and for `fee={0}`, in `en`: the `dt` texts are `['Advt. no.', 'Fee', 'Last date']` and the `.rb-strip-value` texts are `['PRB/01/2024', 'No fee', '5 April 2024, 11:59 pm']`; the text of the host matches none of `/₹\s?0/`, `/₹০/`. In `bn`: the pair `ফি` / `ফি নেই`; no `₹`. With `category="General"` the order is `Advt. no.`, `Category`, `Fee`, `Last date`, with 3 `.rb-strip-sep` and the class `rb-strip-warning` on the last pair only.
    - `TC-R1-69-25 (c) to (f) a fee above 0 and no fee value`: `feePaise={1}` gives `₹0.01`; `2000` gives `₹20`; `17000` gives `₹170` (`bn`: `₹১৭০`); no `fee` and no `feePaise` gives no Fee pair (`['Advt. no.', 'Last date']`).
- [ ] **Step 2: Run** `pnpm --dir packages/ui exec vitest run test/i18n-r1-69.test.ts test/components/ApplicationStrip.test.tsx`. Expected: FAIL: the keys do not exist; the strip shows `₹0`.
- [ ] **Step 3: Commit** `test(red): TC-R1-69-25`.
- [ ] **Step 4: Write the code.** The 3 keys in both files. In `ApplicationStrip.tsx`:

```tsx
// R1-69: a fee of 0 shows the text "No fee", never ₹0.
const feeValue =
  feePaise !== undefined
    ? feePaise === 0
      ? t(lang, 'frame.noFee')
      : formatPaise(feePaise, lang)
    : fee === undefined
      ? undefined
      : fee === 0
        ? t(lang, 'frame.noFee')
        : formatMoney(fee, lang);
// in `pairs`:
...(feeValue === undefined ? [] : [{ key: 'frame.fee' as const, value: feeValue }]),
```

Change the JSDoc of `fee` and `feePaise`: "0 shows 'No fee'".

- [ ] **Step 5: Run** `pnpm --dir packages/ui test`. Expected: PASS (the key parity tests of `i18n-r1-58` and `i18n-r1-60` pass). `git diff main -- packages/ui/i18n | grep '^-[^-]'` gives no line (no existing key or value changed).
- [ ] **Step 6: Commit** `feat(ui): the strip shows "No fee" for a fee of 0 (R1-69)`.

### Task 6: Confirmation and drive card (`apps/portal`)

**Files:**

- Modify: `apps/portal/components/apply/preview/SubmittedPanel.tsx`, `apps/portal/components/drives/DriveCard.tsx`, `packages/repo-tests/src/zero-fee-source.test.ts`
- Create: `apps/portal/test/zero-fee-screen.test.ts`

**Interfaces:** no new export. `SubmittedPanel` reads `view.paymentState`. `DriveCard` reads `drive.fee.onlinePaise`.

- [ ] **Step 1: Write the failing tests** in `apps/portal/test/zero-fee-screen.test.ts` (`// @vitest-environment jsdom`; the mocks of `submitted-screen.test.ts`). The helper `shown(changes)` gives `draftView('wbp_cons_2024', { state: 'submitted', applicationNo: 'TN24000001', submittedAt: '2024-03-10T06:30:00.000Z', place: 'Kolkata', paymentState: 'not_required', fee: { onlinePaise: 0 }, ...changes })`. The panel is the `section` with `aria-labelledby="rb-apply-section-title"` of `SubmittedScreen`.
  - `TC-R1-69-23 confirmation with no fee`: `en`: the `h2` is `Application submitted`; the panel text holds `TN24000001`, `Submitted on 10 March 2024, 12:00 pm` and `Your application is complete. No fee is required for this application.`; `queryAllByRole('button', { name: 'Pay the fee' })` has length 0; the container text holds no `Payment is not open yet.`; `container.querySelector('#rb-pay-note')` is null; no element has `aria-describedby="rb-pay-note"`; the container text holds no `₹`. `bn`: the panel text holds `আপনার আবেদন সম্পূর্ণ হয়েছে। এই আবেদনের জন্য কোনো ফি লাগবে না।`, `TN24000001`, and no `ফি জমা দিন` and no `ফি জমা দেওয়ার ব্যবস্থা এখনও চালু হয়নি।`.
  - `TC-R1-69-24 confirmation with a fee does not change`: `shown({ paymentState: 'pending', applicationNo: 'WC24000001', fee: { onlinePaise: 17000 } })`: 1 button `Pay the fee` with `aria-disabled="true"` and `aria-describedby="rb-pay-note"`; the text `Payment is not open yet.` in `#rb-pay-note`; no text of `submitted.complete`. `shown({ paymentState: 'pending', fee: { onlinePaise: 0 } })` also shows the button and no text of `submitted.complete` (the page decides by `paymentState`). `shown({ paymentState: 'not_required', fee: { onlinePaise: 17000 } })` shows the complete text and no button.
  - `TC-R1-69-26 the strip values of the page`: `stripOfView(draftView('wbp_cons_2024', { fee: { onlinePaise: 0 } }), 'en').feePaise` is `0` (not `undefined`); `stripOfItem(driveItem('wbp_cons_2024', { fee: { onlinePaise: 0 } })).feePaise` is `0`. `ApplyHead` with each strip shows the pair `Fee` / `No fee` and no `₹`. With `fee: null`, `feePaise` is `undefined` and the strip has no `dt` `Fee`.
  - `TC-R1-69-27 drive card: no ₹0`: `DriveCard` with `driveItem('wbp_cons_2024', { fee })`: (a) `{ onlinePaise: 0 }`: `en` the card text holds `No fee for your category` and no `₹`; `bn` holds `আপনার শ্রেণির জন্য কোনো ফি নেই` and no `₹`. (b) `{ onlinePaise: 2000 }`: `Fee for your category: ₹20`; `bn`: `আপনার শ্রেণির ফি: ₹২০`. (c) `null`: the card text holds no `Fee for your category` and no `No fee`.
  - In `packages/repo-tests/src/zero-fee-source.test.ts`, add the portal line of TC-R1-69-06 (Task 4 Step 1).
- [ ] **Step 2: Run** `pnpm --dir apps/portal exec vitest run test/zero-fee-screen.test.ts` and `pnpm --dir packages/repo-tests exec vitest run src/zero-fee-source.test.ts`. Expected: FAIL: TC-23 finds the button `Pay the fee`; TC-27 (a) finds `₹0`; TC-06 finds no `not_required` in `SubmittedPanel.tsx`. TC-26 passes (it pins `steps.ts` and the strip of Task 5).
- [ ] **Step 3: Commit** `test(red): TC-R1-69-06 (portal), TC-R1-69-23, TC-R1-69-24, TC-R1-69-26, TC-R1-69-27`.
- [ ] **Step 4: Write the code.**

```tsx
// SubmittedPanel.tsx (the file comment gets: R1-69, a zero-fee application is complete)
const complete = view.paymentState === 'not_required';
// after the "Submitted on" paragraph:
{
  complete ? (
    <p>{t(lang, 'submitted.complete')}</p>
  ) : (
    <>
      <p>
        <Button variant="primary" inactive describedBy={PAY_NOTE_ID}>
          {t(lang, 'submitted.pay')}
        </Button>
      </p>
      <p id={PAY_NOTE_ID}>{t(lang, 'submitted.payNote')}</p>
    </>
  );
}
```

```tsx
// DriveCard.tsx
{
  drive.fee === null ? null : (
    <p>
      {drive.fee.onlinePaise === 0
        ? t(lang, 'drives.noFee')
        : t(lang, 'drives.fee', { amount: formatPaise(drive.fee.onlinePaise, lang) })}
    </p>
  );
}
```

- [ ] **Step 5: Run** `pnpm --dir packages/ui run build`, `pnpm --dir apps/portal test`, `pnpm --dir packages/repo-tests test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(portal): confirmation and drive card of a zero-fee application (R1-69)`.

### Task 7: End-to-end tests

These tests are the acceptance tests of Tasks 2 to 6. This task has no product code. Each test must pass at its first run. If a test fails, it shows a defect: commit the failing test as `test(red): TC-R1-69-<nn>`, then repair the code in a `fix:` commit.

**Files:**

- Create: `apps/portal/e2e/profile/drives/zero-fee-world.ts`, `zero-fee-flow.spec.ts`, `zero-fee-a11y.spec.ts`
- Modify: `apps/portal/e2e/profile/drives/submit-world.ts` (optional `code` parameters; export `bothFiles`)

**Interfaces:**

```ts
// zero-fee-world.ts: the fixture `zero` on the fixture `upload` of upload-world.ts
export const Z0 = 't_nofee_2024';
export const ZW = '/drives/t_nofee_2024/apply';
export const Z_CONF = `${ZW}?section=submitted`;
/** The clock of the tests of Z0 (planner decision P10). */
export const T_NOFEE = '2021-03-10T06:30:00.000Z';
export const Z_NAME = 'No-fee test drive 2021';
export const Z_NAME_BN = 'ফি ছাড়া পরীক্ষামূলক ড্রাইভ ২০২১';
export const Z_NUMBER = 'TN21000001';

export interface Zero {
  /** Records and publishes Z0 (a second call records nothing). */
  drive(): Promise<void>;
  /** D4z: a new account, the 3 sections of D3, the 2 files and the 2 upload declarations on Z0. */
  draft(page: Page, who?: CandValues): Promise<AccountInput>;
}
export const test = base.extend<{ zero: Zero }>({/* ... */});
```

`zero.drive()` is a copy of `docsFiles` and `docsDrive` of `upload-world.ts` with this edit:

```ts
edit: (edited) => {
  Object.assign(edited, {
    opensAt: '2021-03-07T00:00:01+05:30',
    closesAt: '2021-04-05T23:59:59+05:30',
    editWindow: { opensAt: '2021-04-08T00:00:00+05:30', closesAt: '2021-04-14T23:59:59+05:30', maxEdits: 1 },
    names: { en: Z_NAME, bn: Z_NAME_BN },
  });
  const fee = (edited.rules as { fee: { rows: FeeRow[] } }).fee;
  for (const row of fee.rows) {
    row.applicationFee = 0;
    row.processingCharge = 0;
    row.channels.online = 0;
  }
},
```

`zero.draft` uses `drives.cand`, `apply.draft(page, Z0)`, `apply.save(page, section, version, values, Z0)` for `personal` `{}`, `service` `SVC_H(3, 0, 0)` and `education` `EDUCATION`, then `bothFiles(page, upload, Z0)`.

- [ ] **Step 1: Change `submit-world.ts`:** `openPreview(page, lang = 'en', code = DBW)`, `submitAndWait(page, name = 'Submit application', code = DBW)`, `submitByRequest(page, code = DBW)` use the paths of `code`; `bothFiles` gets `export`. Run `pnpm --dir apps/portal exec playwright test --project=profile e2e/profile/drives/submit-flow.spec.ts`. Expected: PASS (no assertion changed).
- [ ] **Step 2: Write the tests** in `zero-fee-flow.spec.ts`. Each test of `Z0` calls `zero.drive()` and `drives.setClock(T_NOFEE)` before `zero.draft`. The helper `feePair(page)` gives the `.rb-strip-value` text of the `div.rb-strip-item` of `main` whose `dt` is `Fee` (or `ফি`). The helper `noZeroRupee(page)` expects that the text of `body` does not match `/₹\s?[0০]/`.
  - `TC-R1-69-28 zero-fee flow at 1280 px`: `V1280`; `openPreview(page, 'en', Z0)`, `fillPreview(page, 'Kolkata')`, `submitAndWait(page, 'Submit application', Z0)` is `200`. The URL is `ORIGIN + Z_CONF`. The `h2` `Application submitted` has the focus. The panel shows `TN21000001`, `Submitted on 10 March 2021, 12:00 pm` and the text of `submitted.complete`. `getByRole('button', { name: 'Pay the fee' })` has the count 0; `getByText('Payment is not open yet.')` has the count 0. `feePair` is `No fee`; `noZeroRupee`. The stepper has 5 items, each `Completed`. The `h1` is `Z_NAME`.
  - `TC-R1-69-29 zero-fee flow at 390 px; reload`: the same flow at `V390`. After the submit, after `page.reload()`, and after `page.goto(ZW)`: the panel shows `TN21000001` and the text of `submitted.complete`, no button `Pay the fee`; `document.documentElement.scrollWidth` is `390`; `findReflowProblems(390)` gives `[]`; `cutTexts(page, '.rb-strip-value')` gives `[]`; `feePair` is `No fee`.
  - `TC-R1-69-30 fee drive flow does not change` (for `V1280` and `V390`; clock `T1`; `draftD4` of `submit-world.ts`): after the submit on `wbp_cons_2024`: the button `Pay the fee` has `aria-disabled="true"` and the accessible description `Payment is not open yet.`; the panel shows `WC24000001`; `feePair` is `₹170`; no text of `submitted.complete`.
  - `TC-R1-69-31 strip during the steps` (for `V1280` and `V390`): with `zero.draft`, on `${ZW}?section=personal` and `${ZW}?section=uploads`: `feePair` is `No fee`; `noZeroRupee`.
  - `TC-R1-69-32 drive list cards` (for `V1280` and `V390`): at `T_NOFEE` with `drives.cand(page, P1)`: on `/drives`, the `article` with the `h2` `Z_NAME` shows `No fee for your category` and its text holds no `₹`; the `article` with the `h2` `WBP Constable / Lady Constable 2024` shows `Fee for your category: ₹170`. At 390 px `findReflowProblems(390)` gives `[]`. Then `drives.setClock(T1)` and a new `drives.cand(page, P1)`: the card `WBP Constable / Lady Constable 2024` shows `Fee for your category: ₹170`.
  - `TC-R1-69-38 the fixture does not leak into other tests`: after `zero.drive()`, at `T1` with `drives.cand(page, P1)`: `/drives` has 3 cards (`main article`), no `h2` is `Z_NAME`, and no link has an `href` that holds `t_nofee_2024`.
  - `TC-R1-69-36 no candidate value in the browser log`: with `page.on('console')` and `page.on('pageerror')`, run the flow of TC-28, then open `/bn${Z_CONF}`, `/bn${ZW}?section=personal` and `/bn/drives`. No message holds `ANANYA`, `15 June 1995`, `1995-06-15`, `Kolkata` or `TN21000001`.
- [ ] **Step 3: Write the tests** in `zero-fee-a11y.spec.ts`.
  - `TC-R1-69-33 Bengali pages` (for `V1280` and `V390`; an account submitted on `Z0` with `submitByRequest(page, Z0)`): `/bn${Z_CONF}`: the panel shows `t('bn', 'submitted.complete')` and `TN21000001` (Latin digits); `getByRole('button', { name: t('bn', 'submitted.pay') })` has the count 0; `feePair` is `ফি নেই`. `/bn/drives`: the card `Z_NAME_BN` shows `t('bn', 'drives.noFee')`. A second account with `zero.draft` (not submitted): `/bn${ZW}?section=personal`: `feePair` is `ফি নেই`. On each page: `noZeroRupee`; `cutTexts(page, '.rb-strip-value, .rb-panel-body p, article p')` gives `[]`; `findReflowProblems(width)` gives `[]`.
  - `TC-R1-69-34 axe in the 3 themes (<page>)`: 4 tests, each with `test.setTimeout(90_000)`, for the pages `Z_CONF` (submitted on `Z0`), `CONF` of `wbp_cons_2024` (clock `T1`, `submitted` of `submit-world.ts`), `${ZW}?section=personal` (a draft, not submitted) and `/drives` at `T_NOFEE`. For each theme of `THEMES`, each language `en` and `bn`, each viewport `V1280` and `V390` (the loop of `TC-R1-16-55`): `axeViolations(page)` equals `[]`; `page.locator('h1')` has the count 1; `headingSkips(page)` equals `[]`. On `Z_CONF`: the text of `submitted.complete` is in a `p` element (plain text; no icon and no colour alone), and no button has the name of `submitted.pay`.
- [ ] **Step 4: Run** `pnpm --dir apps/portal exec playwright test --project=profile e2e/profile/drives/zero-fee-flow.spec.ts e2e/profile/drives/zero-fee-a11y.spec.ts`. Expected: PASS. The lead agent can run this step.
- [ ] **Step 5: Run** the drive list specs of R1-13 and the apply specs of R1-59 and R1-16 (TC-R1-69-38): `pnpm --dir apps/portal exec playwright test --project=profile e2e/profile/drives`. Expected: PASS with no change of an existing spec.
- [ ] **Step 6: Commit** `test(e2e): TC-R1-69-28 to TC-R1-69-34, TC-R1-69-36, TC-R1-69-38`.

### Task 8: Documents and the full run

**Files:**

- Modify: `README.md`

- [ ] **Step 1: Documents.** `README.md`:
  - After the section "The application number": a section "Zero-fee applications (R1-69)". Content: the rule of `paymentStateOf` (the online total of the fee row of the candidate is 0; no fee row gives `pending`); `isApplicationComplete`; the key `paymentState` of the draft view; the confirmation, the strip and the drive card; the audit key `paymentState` of `application.submitted`. State that this item makes no drive a zero-fee drive: a drive has no fee when the fee rows of its published version give 0, and no file of `drives/` changes in R1-69.
  - After the section "The drive migration `0011_application_submit`": a section "The drive migration `0012_application_fee_payment`" with the check text and the 3 results of planner decision P2.
  - "Database operations (runbook)", a new point 22, "The deployment of R1-69": the migration adds 1 check (an `ACCESS EXCLUSIVE` lock and 1 scan of `application`; run it outside an application window). It stops with `application_fee_payment_check: <n> submitted row(s) do not agree` when a submitted row does not agree; it changes no row. The query that finds the rows: `select id, application_no from application where submitted_at is not null and (fee is not distinct from 0) <> (payment_state is not distinct from 'not_required')`. A PRB admin decides the correction; the correction is an audited update; then run the migration again. Order: migration, API, portal (the portal schema has no default for `paymentState`).
  - If a test of `packages/repo-tests` reads the runbook list or the migration list of the README, add the name there in a red step first.
- [ ] **Step 2: TC-R1-69-39, the full run.**
  - `pnpm lint`, `pnpm typecheck`, `pnpm format:check`: PASS.
  - `pnpm test`: PASS. Line coverage of `packages/application`, `packages/db`, `packages/ui`, `apps/api`, `apps/portal` is 80 % or more; `packages/application/src/payment.ts` is 100 %.
  - `pnpm --dir apps/portal exec playwright test`: PASS.
  - `git diff main --stat -- '*.test.ts' '*.test.tsx' '*.spec.ts'` shows no deleted test file. `git diff main | grep -E '^\+.*\.(skip|only)\('` gives no line.
  - `git diff --name-only main -- .github/workflows/ci.yml drives apps/console` gives no line. `git diff --name-status main -- packages/db/migrations` shows only `A packages/db/migrations/drive/0012_application_fee_payment.sql`.
  - Each ID `TC-R1-69-01` to `TC-R1-69-39` is in a test name: `for n in $(seq -w 1 39); do grep -rqs "TC-R1-69-$n" packages apps --include='*.test.ts' --include='*.test.tsx' --include='*.spec.ts' || echo "missing $n"; done` gives no line. (`TC-R1-69-39` has no test of its own: add its ID to the name of the hash test, `TC-R1-69-37, TC-R1-69-39 no published drive file is edited; the full run is the gate`, or keep this step as its record and tell the lead agent.)
- [ ] **Step 3: Commit** `docs: zero-fee applications and the drive migration 0012 (R1-69)`.
- [ ] **Step 4: PR body.** List the lead decisions L1 to L7, the planner decisions P1 to P13, the changes to the test-case file, the open questions and the design conflict below.

## Test case map

| Task | Test cases                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| 1    | TC-R1-69-01, -02, -03, -04, -05, -37 (fee rows)                                                             |
| 2    | TC-R1-69-20 (unit, schema)                                                                                  |
| 3    | TC-R1-69-12, -13, -14, -35 (migration)                                                                      |
| 4    | TC-R1-69-06, -07, -08, -09, -10, -11, -15, -16, -17, -18, -19, -20 (API), -21, -22, -35 (API), -37 (hashes) |
| 5    | TC-R1-69-25                                                                                                 |
| 6    | TC-R1-69-06 (portal), -23, -24, -26, -27                                                                    |
| 7    | TC-R1-69-28, -29, -30, -31, -32, -33, -34, -36, -38                                                         |
| 8    | TC-R1-69-39                                                                                                 |

## Open questions for the owner (PR body)

1. **Q1. Strip with no fee.** (a) the pair `Fee` / `No fee` (L5; the plan builds it); (b) no Fee pair (the ROADMAP words "no fee in the strip"). For (b), `ApplicationStrip` shows no pair for a fee of 0, and TC-R1-69-25, -26, -28, -29, -31, -33 change their expected text.
2. **Q2. No fee row, or a null `fee`.** The plan gives `pending` and never `not_required` (L1, P2). Other option: refuse the submit.
3. **Q3. Migration `0012` on a database with a bad row.** The plan stops the migration (L2, P3). Other option: the migration sets such rows to `not_required` (this writes audit and outbox rows through the triggers).
4. **Q4. Which drive is a zero-fee drive.** Each file of `drives/` has a fee above 0 for each category (TC-R1-69-37), and this item edits no file. A current drive takes no fee only after a new version with fee rows of 0 is published. A draft keeps the version it started with (design §8.4) until the corrigendum re-check (R1-54). Who makes and publishes these versions, and in which item?
5. **Q5. "Last date to apply and pay".** The drive card uses the existing key `drives.lastDate` (`Last date to apply and pay: {date}`) also for a zero-fee drive. The plan does not change it (no existing key changes; not in L5). Option: a new key `drives.lastDateNoFee` (`Last date to apply: {date}`) for a fee of 0.
6. **Q6. Bengali texts.** The 3 `bn` values are drafts for the Bengali reader of the Board.
7. **Q7. The stricter check (P2).** A submitted row with a null `fee` and `not_required`, or with `fee` `0.00` and a null `payment_state`, is refused. L2 names only the 2 non-null columns.

## Design conflicts

1. **Design §6.4 "the next action for the candidate" and §6.2 (change of 2026-12-15) "the next action of the candidate summary (§6.4) does not ask for a payment"; ROADMAP R1-69 "the candidate summary and its next action say that the application is complete".**
   - Decision: the candidate summary holds the next action, and for a zero-fee application it does not ask for a payment.
   - Problem: on `main`, `candidate_summary` (central migration `0003`, R1-04) has no next-action column, and no code makes a next action. R1-23 ("My applications ... with the next action", `todo`) owns the page and the text. This plan cannot show that "the next action says that the application is complete".
   - Proposal: R1-69 delivers `payment_state` `not_required` in the outbox and in `candidate_summary` (TC-R1-69-15) and the function `isApplicationComplete(state, paymentState)`. R1-23 makes the next action from (`application_state`, `payment_state`) with this function, so a complete application has no "pay the fee" action. The lead agent adds this to the row R1-23 of `ROADMAP.md`, or the owner asks for a next-action column in this item (then a central migration and a new test case `TC-R1-69-40` are needed).
