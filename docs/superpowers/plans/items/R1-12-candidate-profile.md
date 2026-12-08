# R1-12 Candidate Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A candidate with a session keeps one current profile in the central database: personal
details, permanent address and address for communication (district, subdivision and police station
from masters), education, languages, and an optional Aadhaar number. The Aadhaar number is stored
encrypted and only its last 4 digits go to the client. A loader fills the 3 master tables. The
portal shows the profile (p08) and one edit form for each section. Each data change is in the audit
log. No Aadhaar number and no key is in an audit row, a log line, an answer or Redis.

**Architecture:** The item has 6 parts.

- **`@prb/profile` (new package, `packages/profile`).** Entry `.` (server): the Aadhaar key ring,
  the AES-256-GCM functions, the SQL of the tables `candidate_profile`, `district`, `subdivision`
  and `police_station`, the profile view, the masters loader and its CLI. Entry `./rules` (safe for
  the browser, no `node:` import): the field rules, the body forms (Zod) and the Verhoeff check.
  Only this package has SQL for the 4 tables.
- **`@prb/db` (change).** 1 new central migration file (placeholder name
  `central/0008_candidate_profile.sql`). The trigger check accepts a list of (migration file,
  digest) pairs: the newest applied file with a redaction list gives the digest. The drive
  databases keep the function body of `0006_audit_redaction`.
- **`@prb/http` (change).** 3 new error codes, and the key `fields` in the body of
  `profile_invalid` only.
- **`apps/api`, candidate group (change).** `MastersModule` (3 `GET` routes) and `ProfileModule`
  (`GET /candidate/v1/profile` and 5 `PUT` routes) behind `LoginGuard`. 2 new settings
  (`AADHAAR_ENC_KEYS`, `AADHAAR_ENC_ACTIVE_KEY_ID`). The admin group gets no route and reads no
  key.
- **`@prb/ui` (small change).** New texts in `i18n/en.json` and `i18n/bn.json`. `SelectField` gets
  2 optional properties.
- **`apps/portal` (change).** `/profile` and `/bn/profile`: a server page reads the profile from
  the candidate group with the session cookie. The edit forms are client components that call
  `/candidate/v1/*` on the same origin and use the rules of `@prb/profile/rules`.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24 (`node:crypto`
`createCipheriv('aes-256-gcm')`, `randomBytes`, `createSecretKey`), NestJS 12, Zod 4, Kysely 0.29,
`pg` 8, PostgreSQL 16, Redis 7, Next.js 16 (App Router), React, Vitest 5 with V8 coverage,
Testcontainers 12, supertest, Playwright with `@axe-core/playwright`. pnpm 11. No new outside
dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §6.2 (points 1 and 5) and §7
(also §5.1, §9.5, §11.1 items 2 and 4, §14, §16, §16.1, §17.1). Test cases:
`docs/superpowers/plans/items/R1-12-candidate-profile.test-cases.md` (76 cases, TC-R1-12-01 to
TC-R1-12-76). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** The lead agent changes the row R1-12 of `ROADMAP.md` (state, plan link, pull request
link). No task of this plan changes `ROADMAP.md`.

---

## Owner decisions (fixed, 2026-12-08)

Do not take these back to the owner.

1. The name, the date of birth, the mobile number and the e-mail address stay plain text in the
   central database (database encryption at rest). Field-level encryption is only for Aadhaar.
2. Aadhaar is optional. It is stored encrypted. The key comes from the environment only, with a
   key ID for rotation. Only the last 4 digits are shown. The number is never in a log line and
   never goes to the client in full. The server checks the Verhoeff check digit.
3. The R1-06 contact-change flow owns the mobile number and the e-mail address. The profile does
   not change them and does not copy that flow.

## Open questions (not decided)

The questions Q1 to Q12 of the test-case file are open. The lead agent told the planner to build
the proposal of the test designer for each question. These are proposals, not owner decisions. An
owner answer can change the plan.

| Question | What this plan builds (the proposal)                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------- |
| Q1       | The name and the date of birth are read only in the profile. No route changes them.                                        |
| Q2       | `gender`: `male`, `female`, `transgender`. `category`: `UR`, `SC`, `ST`, `OBC-A`, `OBC-B`.                                 |
| Q3       | Education: 0 to 10 items, 5 levels, year 1950 to the IST year. Languages: `bengali`, `nepali`; `read_write_speak`, `none`. |
| Q4       | The first digit of Aadhaar is 2 to 9. Bengali digits are refused. No uniqueness rule.                                      |
| Q5       | Only the masters of the master file. No rule for an address in another state.                                              |
| Q6       | A subdivision select between the district and the police station.                                                          |
| Q7       | No real master data. The loader format is the JSON format of the test-case notes.                                          |
| Q8       | The loader refuses a file that does not hold a row of the database (`master_row_missing`).                                 |
| Q9       | No log-in screen. A page with no session goes to `/log-in?returnTo=...`. This page does not exist yet (`404`).             |
| Q10      | 1 version for the whole profile.                                                                                           |
| Q11      | A missing key gives `500` for the profile of each account that uses it. No job encrypts old rows again.                    |
| Q12      | No clear last 4 digits in a table or an audit row. The candidate group decrypts at each read. The admin group has no key.  |

## Planner decisions (names and values that the design leaves to the builder)

The design (§20) and the test-case notes leave these to the builder. The lead agent can change one.
Then the lead agent tells the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The package is `@prb/profile` with the entries `.` and `./rules`. `./rules` has no `node:` import and no import of `kysely`, `pg` or `@prb/audit`.                                                                                                                                                                                                                                                                                                                                                             |
| P2  | The name rule comes from `@prb/accounts`. `packages/accounts/package.json` gets the entry `./name` for the file `rules/name.ts` (a file with no `node:` import). `@prb/profile/rules` imports `normalizeName` from `@prb/accounts/name`. No copy of the name rule.                                                                                                                                                                                                                                             |
| P3  | The masters loader is in `@prb/profile`, not in `@prb/db`. Cause: the loader needs `withAudit` of `@prb/audit`, and `@prb/audit` already depends on `@prb/db` (a cycle). The command is `pnpm --filter @prb/profile cli masters load --file <path> --reason <text>`. It uses the login of the migrations (`prb_migrator`). The test-case notes say "a command of the database CLI": the command words (`masters load --file --reason`) and the outputs are the same.                                           |
| P4  | The master fixture `M0` is `packages/profile/test/fixtures/masters-test.json` (the test-case file says `packages/db/test/fixtures/`). The loader tests are in `packages/profile/test`.                                                                                                                                                                                                                                                                                                                         |
| P5  | The migration file has the placeholder name `0008_candidate_profile` (see "Migration number").                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P6  | Redaction list: only the new central file replaces `audit_record_change()` and `audit_trigger_problems()`. The drive databases keep the body of `0006_audit_redaction` (see "Redaction list design").                                                                                                                                                                                                                                                                                                          |
| P7  | The largest JSON body of the candidate group is 16384 bytes (`CANDIDATE_BODY_LIMIT_BYTES`, a constant). The limit is on the JSON parser of the group, so it also applies to the R1-06 routes (their bodies are much smaller). A larger body gives `413` `payload_too_large` before the guard.                                                                                                                                                                                                                  |
| P8  | `LoginGuard`: in the candidate group, the `Origin` check of a method that changes data runs first, also on a route that needs a session. So a request with no cookie and a wrong `Origin` gives `403` (TC-R1-12-36 (e)), and a request of another site makes no Redis read. Today the guard gives `401` first.                                                                                                                                                                                                 |
| P9  | Body form: each profile route takes `@Body() body: unknown` and calls a `parse...Form` function of `@prb/profile/rules` (Zod strict objects). A bad form gives `400`. No class-validator class for these bodies, so the browser and the server use the same code.                                                                                                                                                                                                                                              |
| P10 | The order of the checks of a `PUT`: `413`; `Origin` `403`; session `401`; form `400`; field rules `422`; read of the row and decryption of the stored Aadhaar (`500` on failure, before a write); masters `422` (address only); same values: `200`, no write; version: `409`; then the write in `withAudit`. When the field rules fail, the answer has only the field errors (no master check).                                                                                                                |
| P11 | Address save and master load: the address save takes `pg_advisory_xact_lock_shared(7266, 1)` at the start of its transaction and checks the masters again. The loader takes `pg_advisory_xact_lock(7266, 1)` first. Each takes this lock before each other lock, so no deadlock with the audit chain locks `(7263, n)`. Before the implementer uses `7265`, search the sources for `7265`; if it is used, take the next free number. (Implementation: R1-07 uses `(7265, 1)`, so the masters use `(7266, 1)`.) |
| P12 | Audit values. Personal: the changed keys of `fatherName`, `motherName`, `gender`, `category`. Address: the changed keys of `permanent`, `communicationSameAsPermanent`, `communication` (an address object has the 7 keys of `ADDRESS`, or is `null`). Education: `{ "education": [...] }`. Languages: `{ "languages": [...] }`. Aadhaar: `{ "aadhaar": {"redacted":true,"changed":true} }` or `{ "aadhaar": null }`.                                                                                          |
| P13 | The master code in the path of a masters route and in a body must match `^[A-Z0-9]{1,16}$`, else `400`.                                                                                                                                                                                                                                                                                                                                                                                                        |
| P14 | The masters lists are sorted with `order by name_en, code`. No cache in the candidate group.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P15 | Portal: the edit form of a section opens with the query `?edit=<section>` (`personal`, `address`, `education`, `languages`, `aadhaar`). After a save, the browser goes to `?saved=<section>` and the page shows the status message.                                                                                                                                                                                                                                                                            |
| P16 | Portal: the server page calls the candidate group at the new setting `CANDIDATE_API_URL` (server side only; required). In production, the CDN or the ingress sends `/candidate/v1/*` of the portal origin to the candidate group (§16.1). The portal has no forwarding code. The e2e tests use a small reverse proxy of `node:http` in the test setup for this.                                                                                                                                                |
| P17 | Portal e2e: the origin is `http://localhost:3100` (the proxy), with `NODE_ENV=test` (R1-06 planner decision P7 allows `http:`). If Chromium refuses the `Secure` cookie `__Host-prb_session` on `http://localhost`, the proxy uses HTTPS with a certificate that the setup makes at run time (see Task 15 step 1).                                                                                                                                                                                             |
| P18 | A profile route writes these log events: `profile_updated`, `profile_conflict`, `profile_update_failed`, `profile_read_failed`, `aadhaar_decrypt_failed`. The loader writes `masters_loaded` and `masters_load_failed` on stdout and stderr.                                                                                                                                                                                                                                                                   |

---

## Test case → task

| Test cases                                                    | Task | Test files                                                                                                                                                                       |
| ------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-12-03                                                   | 1    | `packages/profile/test/aadhaar-check.unit.test.ts`                                                                                                                               |
| TC-R1-12-64                                                   | 2    | `packages/profile/test/rules.unit.test.ts` (Task 17 adds the part `(portal sources)` in `apps/portal/test/profile-rules.test.ts`)                                                |
| TC-R1-12-02, -04, -05, -06                                    | 3    | `packages/profile/test/key-ring.unit.test.ts`, `packages/profile/test/aadhaar-crypto.unit.test.ts` (Task 6 adds the part `(m)` of TC-R1-12-02 in `apps/api/test/config.test.ts`) |
| TC-R1-12-07, -08, -09, -11                                    | 4    | `packages/db/test/candidate-profile.test.ts`, `packages/db/test/audit-redaction.test.ts`, `packages/db/test/audit-redaction.unit.test.ts`                                        |
| TC-R1-12-13, -14, -15, -16, -17, -19                          | 5    | `packages/profile/test/masters-loader.test.ts`                                                                                                                                   |
| TC-R1-12-01                                                   | 6    | `apps/api/test/config.test.ts`, `packages/repo-tests/src/env-example.test.ts`, `packages/repo-tests/src/profile-key-source.test.ts`                                              |
| (no test case; support tests)                                 | 7    | `packages/http/test/http.test.ts`, `apps/api/test/profile-base.test.ts`                                                                                                          |
| TC-R1-12-18, -20, -21, -22, -23                               | 8    | `apps/api/test/masters-routes.test.ts`                                                                                                                                           |
| TC-R1-12-12, -24, -29                                         | 9    | `apps/api/test/profile-read.test.ts`, `packages/repo-tests/src/profile-boundaries.test.ts`                                                                                       |
| TC-R1-12-30, -31, -32, -33, -34, -35, -38, -39, -41           | 10   | `apps/api/test/profile-personal.test.ts`                                                                                                                                         |
| TC-R1-12-40, -42, -43, -44, -45, -46, -47, -48, -49           | 11   | `apps/api/test/profile-address.test.ts`                                                                                                                                          |
| TC-R1-12-50, -51, -52                                         | 12   | `apps/api/test/profile-education-languages.test.ts`                                                                                                                              |
| TC-R1-12-10, -25, -27, -28, -36, -53, -54, -55, -56, -57, -58 | 13   | `apps/api/test/profile-aadhaar.test.ts`, `apps/api/test/profile-access.test.ts`                                                                                                  |
| TC-R1-12-26, -37, -59, -60, -61, -62, -63                     | 14   | `apps/api/test/profile-keys.test.ts`, `apps/api/test/profile-secrets.test.ts`, `apps/api/test/profile-cross.test.ts`                                                             |
| TC-R1-12-65, -66, -72                                         | 15   | `apps/portal/e2e/profile/read-view.spec.ts`, `apps/portal/e2e/profile/session.spec.ts`                                                                                           |
| TC-R1-12-67, -73                                              | 16   | `apps/portal/e2e/profile/personal-form.spec.ts`                                                                                                                                  |
| TC-R1-12-68, -69, -75                                         | 17   | `apps/portal/e2e/profile/address-form.spec.ts`                                                                                                                                   |
| TC-R1-12-70, -71, -74, -76                                    | 18   | `apps/portal/e2e/profile/bengali.spec.ts`, `aadhaar-form.spec.ts`, `a11y.spec.ts`, `full-flow.spec.ts`                                                                           |

Count: 1 + 1 + 4 + 4 + 6 + 1 + 0 + 5 + 3 + 9 + 9 + 3 + 11 + 7 + 3 + 2 + 3 + 4 = 76. Each test case
has exactly 1 owner task. The name of each test starts with its ID. 2 test cases have a part in a
later task, because the part needs code of that task: TC-R1-12-02 `(m)` (Task 6) and TC-R1-12-64
`(portal sources)` (Task 17). The later task adds 1 more `it` with the same ID and the text in
brackets. No test case goes to "Design conflicts". TC-R1-12-77 to TC-R1-12-99 are in no task.

## Task order and parallel work

Each task is 1 pair of commits: `test(red)` and then the code commit.

```
Wave 1 (parallel):  Task 1 → (Task 2 | Task 3)      Task 4      Task 7
Wave 2 (parallel):  Task 5 (after 1, 4)             Task 6 (after 3)
Wave 3 (in sequence, all in apps/api):
                    Task 8 (after 5, 6, 7) → Task 9 (after 2, 3) → Task 10 → Task 11 → Task 12 → Task 13
Wave 4 (parallel):  Task 14 (after 13)              Task 15 (after 13) → Task 16 → Task 17 → Task 18
```

- **Independent tasks:** Task 4 (`packages/db`) and Task 7 (`packages/http`, 2 files of
  `apps/api`) touch no file of Tasks 1 to 3. Tasks 2 and 3 touch different directories of
  `packages/profile` (`src/rules`, `src/aadhaar`); the 2 tasks both add lines to
  `packages/profile/src/index.ts` and `src/rules/index.ts` (merge by hand). Task 14 (`apps/api`
  tests) and Tasks 15 to 18 (`apps/portal`, `packages/ui`) touch different files.
- **Not independent:** Tasks 8 to 13 change the same files of `apps/api` and of
  `packages/profile/src/profile`. Do them in sequence. Tasks 15 to 18 change the same portal
  components. Do them in sequence.

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`, no `nosemgrep`.
- NestJS for the back end. One code base with the groups `candidate` and `admin` (`API_GROUP`,
  §5.1). `MastersModule` and `ProfileModule` are only in `GROUP_MODULES.candidate`.
- A module never reads the tables of another module (§5.1). Only `packages/profile/src` has SQL for
  `candidate_profile`, `district`, `subdivision` and `police_station`. The profile reads the
  account only through `findAccountById` of `@prb/accounts`. No file of the item has the text
  `candidate_account`, except the migration file.
- No dynamic SQL from user input (§16). Each value is a parameter of the Kysely `sql` tag. No
  `sql.raw(`, `sql.lit(`, `sql.id(`, `sql.ref(`, `sql.table(`. Each SQL statement is a fixed text.
- Each endpoint checks the login and the permission on the server (§16). `LoginGuard` denies by
  default. No route of this item has `@Public()`. The account ID comes only from the session.
- No secret in code, configuration files, tables, logs or test fixtures (§16). Each test key is 32
  new random bytes at each run. `.env.example` has the 2 key names only in comment lines with a
  fake value that is not a key.
- Every data change writes to the audit log (§14). Each write of the 4 tables is inside `withAudit`
  of `@prb/audit`. No code deletes a row of the 4 tables.
- Error responses show no technical detail (§16). Each error body is exactly
  `{ "error": <code>, "requestId": <uuid> }`, except `profile_invalid`, which also has `fields`. A
  database error never goes to the filter as it is: each service catches the error of its database
  call, writes 1 log line with `errorFields(error)` of `@prb/audit` (the name and the code only),
  and throws `InternalServerErrorException`.
- Log lines (§17.1): only the events of planner decision P18, with `accountId`, `section`,
  `result`, `keyId`, `requestId`. Never a name, a date of birth, a mobile number, an e-mail
  address, an address text, a PIN code, an Aadhaar number or its digits, a ciphertext or a key.
- Test data is synthetic. Nothing comes from the legacy system: no legacy master row, no legacy
  value list.
- The tests use real PostgreSQL and Redis in test containers. No test is skipped.
- Line coverage of each changed package is 80 % or more. `packages/profile` has the coverage
  settings of `packages/notify/vitest.config.ts`.
- All text of a screen comes from `packages/ui/i18n/en.json` and `bn.json`. `bn.json` has each key
  of `en.json`. The portal uses only components of `@prb/ui`.
- Do not touch `packages/drives`, `packages/drive-config`, the admin group of `apps/api`, or a
  drive migration file (parallel items R1-10 and R1-07).
- Run `pnpm exec prettier --write` on each changed file before the commit.

## Review Focus

No Review Focus line of the build plan has "R1-12" as its owner. Lines 3 and 4 apply through the
test cases. They are copied here, with the test steps that pin them.

- **Line 3 (R1-03, used again).** "Someone changes data with direct SQL ... the audit trigger
  records the change with the database user, and the hash chain check still passes." Test steps:
  Task 14 (TC-R1-12-63), Task 13 (TC-R1-12-10 (c)), Task 4 (TC-R1-12-09 (i)).
- **Line 4 (the part for forms).** "Names in Bengali, and names in English with different spellings
  or spaces. ... forms and PDFs show Bengali text correctly." The profile stores a name as given
  (NFC) and does not change a spelling. Test steps: Task 8 (TC-R1-12-18), Task 10 (TC-R1-12-31,
  TC-R1-12-32), Task 18 (TC-R1-12-70).

## Conventions of the tests

These come from the test-case file ("In all sections"). Use the same names in the test code.

- `S2`: `accountTestEnv()` of `@prb/testing` (Task 6 adds the 2 key settings: `k1` and `k2`, active
  `k2`; `KEY1` and `KEY2` are `randomBytes(32).toString('base64')` at each run).
- `T0` is `2026-12-08T10:00:00.000Z`. `IPA` `203.0.113.7`, `UA` `prb-test/1.0`, `ORIGIN`
  `https://portal.prb.example.test`: the constants of `apps/api/test/account-world.ts`.
- `E`: `useProfileWorld()` of `apps/api/test/profile-world.ts` (Task 8). It wraps
  `useAccountWorld()`. Before each test it removes the rows of the 4 tables and loads `M0` with
  `loadMasters`.
- `A1`, `A2`, `K1`, `K2`: `seedA1()`, `seedA2()` and `login` of the account world. `u1` and `u2`
  are the UUIDs of the 2 accounts.
- `PERS1`, `ADDR1`, `ADDR2`, `EDU1`, `LANG1`, `AA1` (`234123412346`), `AA2` (`987654321012`), `AA3`
  (`456789012341`), `AAbad` (`234123412347`), `AA0` (`123412341234`): constants of
  `apps/api/test/profile-world.ts`, with the exact values of the test-case file.
- `FULL(A)`: the helper `full(cookie, aadhaar = AA1)`: `PERS1`, `ADDR1` with same `true`, `EDU1`,
  `LANG1`, then the Aadhaar. Version 5.
- "No change": the helper `expectNoChange(world, accountId, fn)`: the JSON of the profile row and
  the counts of `auditCounts()` are the same before and after `fn`.
- "The secret texts": the helper `secretTexts(world)`: the 5 Aadhaar values, their spaced forms,
  `KEY1`, `KEY2`, and the hex and base64 forms of each stored `aadhaar_ciphertext`.
- A search of log lines reads each field value except `time`.
- The planner checked `AA1`, `AA2`, `AA3` and `AA0` by hand with the Verhoeff tables of Task 1:
  each has a correct check digit. `AAbad` has a wrong check digit.

---

## Task 1: Package `@prb/profile` and the Aadhaar check

**Depends on:** nothing. **Parallel with:** Tasks 4, 7.

**Files:**

- Create: `packages/profile/package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`,
  `src/rules/index.ts`, `src/rules/aadhaar.ts`
- Create (tests): `packages/profile/test/aadhaar-check.unit.test.ts`
- Modify: `pnpm-lock.yaml` (by `pnpm install`)

**Interfaces (exact):**

```ts
// packages/profile/src/rules/aadhaar.ts
export type AadhaarCheck = { ok: true; value: string } | { ok: false; error: 'aadhaar_invalid' };
// The white space at the 2 ends is removed. The input is 12 ASCII digits, or 3 groups of 4 ASCII
// digits with 1 space (U+0020) between the groups. The first digit is 2 to 9. The last digit is
// the Verhoeff check digit. value is the 12 digits. The failure has no other detail.
export function checkAadhaar(input: string): AadhaarCheck;
```

`package.json`: name `@prb/profile`, the fields of `packages/accounts/package.json`, and

```json
"exports": {
  ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
  "./rules": { "types": "./dist/rules/index.d.ts", "default": "./dist/rules/index.js" }
}
```

The Verhoeff tables (rows as digit texts). `d` (10 rows): `0123456789`, `1234067895`,
`2340178956`, `3401289567`, `4012395678`, `5987604321`, `6598710432`, `7659821043`, `8765932104`,
`9876543210`. `p` (8 rows): `0123456789`, `1576283094`, `5803796142`, `8916043527`, `9453126870`,
`4286573901`, `2793806415`, `7046913258`. The check: `c = 0`; for `i` from 0 over the digits from
the right, `c = d[c][p[i % 8][digit]]`; the number is valid when `c` is 0.

- [ ] **Step 1: Write the failing test.** `packages/profile/test/aadhaar-check.unit.test.ts`:
  - `it('TC-R1-12-03 accepts a valid number and refuses each other input', ...)`: with
    `checkAadhaar`: (a) `234123412346`, (b) `2341 2341 2346`, (c) `' 234123412346 '` give
    `{ ok: true, value: '234123412346' }`; (d) gives `987654321012`; (e) gives `456789012341`. Each
    of (f) `234123412347`, (g) `123412341234`, (h) `23412341234`, (i) `2341234123460`, (j) `''`,
    (k) `'   '`, (l) `2341234I2346`, (m) `২৩৪১২৩৪১২৩৪৬`, (n) `2341-2341-2346`, (o)
    `2341  2341 2346`, (p) `234 1234 12346` gives exactly
    `toStrictEqual({ ok: false, error: 'aadhaar_invalid' })`. For each failure,
    `JSON.stringify(result)` matches no `/[0-9]{4}/`.
  - `it('TC-R1-12-03 (q) finds each change of 1 digit', ...)`: the 108 inputs (12 places, 9 other
    digits) all fail. Assert the count 108.
  - `it('TC-R1-12-03 (r) finds each swap of 2 adjacent different digits', ...)`: each input fails.
    Assert that the number of inputs is more than 0.
- [ ] **Step 2: Run.** `pnpm install && pnpm --filter @prb/profile exec vitest run test/aadhaar-check.unit.test.ts`
      Expected: FAIL, `checkAadhaar` is not exported (the file `src/rules/aadhaar.ts` is empty).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-03"`
- [ ] **Step 4: Write the code.** `checkAadhaar` with the tables above. The pattern is
      `^[2-9][0-9]{3}( ?)[0-9]{4}\1[0-9]{4}$` after `trim()` of only U+0020, U+0009, U+000A, U+000D
      (use a fixed class, not `\s`, so no other Unicode space is removed). `src/rules/index.ts`
      exports it. `src/index.ts` exports `./rules/index.js`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/aadhaar-check.unit.test.ts && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): package and Aadhaar check with Verhoeff"`

## Task 2: Field rules and body forms (`@prb/profile/rules`)

**Depends on:** Task 1. **Parallel with:** Tasks 3, 4, 7.

**Files:**

- Create: `packages/profile/src/rules/codes.ts`, `text.ts`, `name.ts`, `personal.ts`,
  `address.ts`, `education.ts`, `languages.ts`, `forms.ts`
- Modify: `packages/profile/src/rules/index.ts`, `packages/profile/package.json` (dependencies
  `@prb/accounts`, `zod`), `packages/accounts/package.json` (entry `./name`)
- Create (tests): `packages/profile/test/rules.unit.test.ts`

**Interfaces (exact):**

```ts
// codes.ts
export type FieldCode =
  | 'required'
  | 'too_long'
  | 'name_invalid'
  | 'name_mixed_script'
  | 'value_not_allowed'
  | 'invalid_character'
  | 'pin_invalid'
  | 'year_out_of_range'
  | 'too_many'
  | 'duplicate'
  | 'not_allowed'
  | 'master_unknown'
  | 'master_inactive'
  | 'master_mismatch';
export interface FieldError {
  path: string;
  code: FieldCode;
}
export type RuleResult<T> = { ok: true; value: T } | { ok: false; fields: FieldError[] };
export type FormResult<T> = { ok: true; value: T } | { ok: false };
export const GENDERS = ['male', 'female', 'transgender'] as const;
export const CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B'] as const;
export const EDUCATION_LEVELS = [
  'madhyamik',
  'higher_secondary',
  'graduation',
  'post_graduation',
  'other',
] as const;
export const LANGUAGES = ['bengali', 'nepali'] as const;
export const ABILITIES = ['read_write_speak', 'none'] as const;
export const MASTER_CODE_PATTERN = /^[A-Z0-9]{1,16}$/;
export const PIN_CODE_PATTERN = /^[1-9][0-9]{5}$/;
export const LIMITS = {
  line: 200,
  postOffice: 100,
  railwayStation: 100,
  board: 200,
  rollNumber: 30,
  items: 10,
  yearMin: 1950,
} as const;

// personal.ts
export interface PersonalValues {
  fatherName: string;
  motherName: string;
  gender: Gender;
  category: Category;
}
export function checkPersonal(input: {
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
}): RuleResult<PersonalValues>;

// address.ts
export interface AddressValues {
  line: string;
  districtCode: string;
  subdivisionCode: string;
  policeStationCode: string;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}
export interface AddressSection {
  permanent: AddressValues;
  communicationSameAsPermanent: boolean;
  communication: AddressValues | null;
}
export function checkAddress(input: {
  permanent: AddressValues;
  communicationSameAsPermanent: boolean;
  communication: AddressValues | null;
}): RuleResult<AddressSection>;

// education.ts, languages.ts
export interface EducationItem {
  level: EducationLevel;
  board: string;
  year: number;
  rollNumber: string | null;
}
export function checkEducation(
  items: readonly { level: string; board: string; year: number; rollNumber: string | null }[],
  istYear: number,
): RuleResult<EducationItem[]>;
export interface LanguageItem {
  language: Language;
  ability: Ability;
}
export function checkLanguages(
  items: readonly { language: string; ability: string }[],
): RuleResult<LanguageItem[]>;
export function istYearOf(now: Date): number; // the year of now + 5 h 30 min in UTC

// forms.ts: the JSON form of each body (Zod strictObject; types only, no field rule). version is
// an integer from 0 to 2147483647.
export function parsePersonalForm(body: unknown): FormResult<{
  version: number;
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
}>;
export function parseAddressForm(body: unknown): FormResult<
  { version: number } & {
    permanent: AddressValues;
    communicationSameAsPermanent: boolean;
    communication: AddressValues | null;
  }
>;
export function parseEducationForm(body: unknown): FormResult<{
  version: number;
  items: { level: string; board: string; year: number; rollNumber: string | null }[];
}>;
export function parseLanguagesForm(
  body: unknown,
): FormResult<{ version: number; items: { language: string; ability: string }[] }>;
export function parseAadhaarForm(
  body: unknown,
): FormResult<{ version: number; aadhaar: string | null }>;
```

Rules (exact):

- Name (`fatherName`, `motherName`): trim, each run of spaces made 1 space, NFC. Empty:
  `required`. More than 100 code points: `too_long`. A Latin letter and a character of the Bengali
  block (U+0980 to U+09FF) in 1 name: `name_mixed_script`. Then `normalizeName(value)` of
  `@prb/accounts/name`: when it throws: `name_invalid`. The value is the result of
  `normalizeName`.
- Free text: trim, each run of white space made 1 space, NFC. Refused with `invalid_character`:
  U+0000 to U+001F, U+007F to U+009F, U+2028, U+2029, U+202A to U+202E, U+2066 to U+2069, and
  each other character of the Unicode category `Cf` except U+200C and U+200D. The control check
  runs on the input before the trim. Empty: `required` (`rollNumber` can be `null`; an empty
  `rollNumber` text gives `required`). Longer than the limit of `LIMITS` in code points:
  `too_long`.
- `pinCode`: empty after trim: `required`; else no match of `PIN_CODE_PATTERN`: `pin_invalid`.
- `gender`, `category`, `level`, `language`, `ability`: `''`: `required`; not in the list:
  `value_not_allowed`.
- Address: `communicationSameAsPermanent` `true` and `communication` not `null`: path
  `communication`, `not_allowed`. `false` and `null`: path `communication`, `required`.
- Education: more than 10 items: path `items`, `too_many` (no other error). `year` not in
  `1950..istYear`: `year_out_of_range`. A second item with the same level, except `other`: path
  `items.<n>.level`, `duplicate`.
- Languages: more than 10 items: `too_many`. A second item with the same language: path
  `items.<n>.language`, `duplicate`.
- Forms: an unknown key, a missing key or a wrong JSON type gives `{ ok: false }`. A master code
  must match `MASTER_CODE_PATTERN`. `year` is an integer. `aadhaar` is a string or `null`.
- The order of the errors is the order of the keys in the interfaces above (`permanent` before
  `communication`; `items.0` before `items.1`).

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/rules.unit.test.ts`. One table
      for each section: each row has the body, the expected form result, and the expected codes.
      The test calls `parse...Form(body)` (the function that the API calls) and then `check...`
      (the function that the API and the portal form call).
  - `it('TC-R1-12-64 personal: the inputs of TC-R1-12-31, -33 and -34 give the codes of the integration tests', ...)`:
    all cases of TC-R1-12-31 (a) to (d), TC-R1-12-33 (a) to (h) and TC-R1-12-34 (a) to (e). For
    example: `SUBRATA মণ্ডল` gives `[{ path: 'fatherName', code: 'name_mixed_script' }]`;
    `SUBRATA 2` gives `name_invalid`; 101 Latin letters give `too_long`; `'   '` gives `required`;
    `fatherName: null` gives the form result `{ ok: false }`; `category: 'obc-a'` gives
    `value_not_allowed`; `Subrata  Mondal` gives the value `SUBRATA MONDAL`; the NFD text of
    TC-R1-12-31 (a) gives the NFC text.
  - `it('TC-R1-12-64 address: the inputs of TC-R1-12-47 and TC-R1-12-43 give the codes ...', ...)`:
    each case of TC-R1-12-47 (a) to (n) with its path (`permanent.pinCode`, `permanent.line`,
    `permanent.postOffice`, `permanent.railwayStation`), the cases (b) and (c) of TC-R1-12-43, the
    cases (b), (c), (d) of TC-R1-12-48 (`invalid_character`), and case (f) of TC-R1-12-48 (form
    result `{ ok: false }`).
  - `it('TC-R1-12-64 education and languages: the inputs of TC-R1-12-51 and TC-R1-12-52 give the codes ...', ...)`:
    each case of TC-R1-12-51 with `istYear` 2026 for (a) to (i) and (l) to (o); (j) with
    `istYearOf(new Date('2026-12-31T18:29:59Z'))` (2026, so 2027 fails) and (k) with
    `istYearOf(new Date('2026-12-31T18:30:00Z'))` (2027, so 2027 passes). Each case of TC-R1-12-52.
  - `it('TC-R1-12-64 Aadhaar: the inputs of TC-R1-12-54 ...', ...)`: (a) to (j) pass
    `parseAadhaarForm` and fail `checkAadhaar`; (k) (a JSON number) fails `parseAadhaarForm`.
  - `it('TC-R1-12-64 the name check agrees with normalizeName', ...)`: for a list of 30 names
    (Latin, Bengali, mixed, with signs, with U+200C): `checkPersonal` accepts the name if and only
    if `normalizeName` of `@prb/accounts` does not throw, and the value is equal.
  - `it('TC-R1-12-64 the rules entry has no node import', ...)`: no file of
    `packages/profile/src/rules` has an import that starts with `node:`, or of `kysely`, `pg`,
    `@prb/audit`, `@prb/db`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`
      Expected: FAIL, the functions are not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-64"`
- [ ] **Step 4: Write the code.** The files above. In `packages/accounts/package.json` add the
      entry `"./name"` in the form of the entry `"."`, for `dist/rules/name.js`. Read
      `packages/accounts/src/rules/name.ts` first: if it imports a file with a `node:` import,
      stop and tell the lead agent.
- [ ] **Step 5: Run.** `pnpm install && pnpm --filter @prb/accounts build && pnpm --filter @prb/profile exec vitest run && pnpm --filter @prb/accounts test && pnpm --filter @prb/repo-tests exec vitest run src/accounts-boundaries.test.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): field rules and body forms"`

## Task 3: Aadhaar key ring and encryption

**Depends on:** Task 1. **Parallel with:** Tasks 2, 4, 7.

**Files:**

- Create: `packages/profile/src/aadhaar/key-ring.ts`, `packages/profile/src/aadhaar/crypto.ts`
- Modify: `packages/profile/src/index.ts`, `packages/profile/package.json` (dependency
  `@prb/config`)
- Create (tests): `packages/profile/test/key-ring.unit.test.ts`,
  `packages/profile/test/aadhaar-crypto.unit.test.ts`

**Interfaces (exact):**

```ts
// key-ring.ts
export const AADHAAR_KEY_ID_PATTERN = /^[a-z0-9]{1,16}$/;
export const AADHAAR_KEY_BYTES = 32;
export class AadhaarKeyRing {
  readonly activeKeyId: string;
  readonly keyIds: readonly string[]; // in the order of the setting
  has(keyId: string): boolean;
  toJSON(): { activeKeyId: string; keyIds: readonly string[] };
  // also [inspect.custom](): the same object. The keys are in a #private Map of KeyObject.
}
// Reads AADHAAR_ENC_KEYS and AADHAAR_ENC_ACTIVE_KEY_ID. Throws the ConfigError of @prb/config.
export function loadAadhaarKeyRing(env: Record<string, string | undefined>): AadhaarKeyRing;
// For tests and for loadAadhaarKeyRing. Each key must have 32 bytes.
export function createAadhaarKeyRing(
  keys: ReadonlyMap<string, Buffer>,
  activeKeyId: string,
): AadhaarKeyRing;

// crypto.ts
export interface AadhaarCipherText {
  keyId: string;
  bytes: Buffer;
} // bytes: IV 12 + ciphertext 12 + tag 16 = 40
export class AadhaarCryptoError extends Error {
  readonly code: 'aadhaar_decrypt_failed' | 'aadhaar_key_unknown' | 'aadhaar_plain_invalid';
}
export const AADHAAR_CIPHERTEXT_BYTES = 40;
export function encryptAadhaar(
  ring: AadhaarKeyRing,
  accountId: string,
  aadhaar: string,
): AadhaarCipherText;
export function decryptAadhaar(
  ring: AadhaarKeyRing,
  accountId: string,
  stored: AadhaarCipherText,
): string;
```

The additional data is the UTF-8 text `aadhaar:v1:<account ID>:<key ID>`. `crypto.ts` gets a key
from the ring through a function that only this package can call (a module-level `WeakMap` or a
symbol method; not a public method that gives the bytes). `AadhaarCryptoError` has the message
equal to its code and no `cause`.

- [ ] **Step 1: Write the failing tests.**
  - `key-ring.unit.test.ts`:
    `it('TC-R1-12-02 refuses each bad key setting and names the setting and the rule', ...)`: with
    `loadAadhaarKeyRing` and `KEY1`, `KEY2` made at run time: the cases (a) to (l) of the
    test-case file. (f) (exactly 32 bytes) and (j) (a key ID of 16 characters) load. Each other
    case throws an `instanceof ConfigError` of `@prb/config`. The error names
    `AADHAAR_ENC_KEYS` for (a), (d), (e), (g), (h), (i), (k), (l) and `AADHAAR_ENC_ACTIVE_KEY_ID`
    for (b), (c). For each thrown error, the text
    `String(error) + error.message + inspect(error, { depth: 5 }) + JSON.stringify(error)` contains
    no part of 8 characters or more of `KEY1` or `KEY2` (check each substring of length 8 of each
    key text).
    `it('TC-R1-12-02 a ring does not show its keys', ...)`: `JSON.stringify(ring)` and
    `inspect(ring, { depth: 5, showHidden: true })` contain no part of 8 characters of a key, in
    base64 or in hex.
  - `aadhaar-crypto.unit.test.ts`:
    - `it('TC-R1-12-04 encrypts to 40 bytes with a new IV', ...)`: 2 results for `AA1` and `u1`:
      each `keyId` is `k2`, each `bytes.length` is 40, `bytes` are not equal,
      `bytes.includes(Buffer.from('234123412346'))` is false, each decrypts to `234123412346`.
    - `it('TC-R1-12-05 refuses changed bytes, another account and another key', ...)`: (a) 1 bit
      changed in byte 0, 20 and 39; (b) account `u2`; (c) `keyId` `k1`; (e) the first 39 bytes:
      each throws `AadhaarCryptoError` with `code` `aadhaar_decrypt_failed`. (d) `keyId` `k3`:
      `aadhaar_key_unknown`. No error text contains a key part of 8 characters, the hex or base64
      of `X`, or `2341`, `2346`.
    - `it('TC-R1-12-06 an old key ID decrypts after a key change', ...)`: the rings `R1`, `R2`,
      `R3` with `createAadhaarKeyRing`; the 5 steps and results of the test-case file.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/key-ring.unit.test.ts test/aadhaar-crypto.unit.test.ts`
      Expected: FAIL, the functions are not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-02, TC-R1-12-04, TC-R1-12-05, TC-R1-12-06"`
- [ ] **Step 4: Write the code.** Read `packages/bot-check/src/config.ts` and throw `ConfigError`
      in the same way (do not change `@prb/config`). The rules of the list: split at `,`; each
      item is `<id>:<base64>`; the ID matches `AADHAAR_KEY_ID_PATTERN`; each ID 1 time; the base64
      text is canonical (`Buffer.from(text, 'base64').toString('base64') === text`) and gives 32
      bytes; 1 item or more; the active ID is in the list. An error message has the setting name
      and a fixed rule text (for example `key_length`, `key_id_form`, `key_id_duplicate`,
      `not_base64`, `empty`, `active_id_unknown`, `required`), never a value. The keys are
      `createSecretKey(bytes)`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run` Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): Aadhaar key ring and AES-256-GCM"`

## Task 4: Redaction lists with versions, and the migration `candidate_profile`

**Depends on:** nothing. **Parallel with:** Tasks 1, 2, 3, 7.

**Files:**

- Create: `packages/db/migrations/central/0008_candidate_profile.sql`
- Modify: `packages/db/src/audit-triggers.ts`, `packages/db/src/migration-runner.ts`
- Create (tests): `packages/db/test/candidate-profile.test.ts`
- Modify (tests): `packages/db/test/audit-redaction.test.ts`,
  `packages/db/test/audit-redaction.unit.test.ts`, `packages/repo-tests/src/audit-files.test.ts`,
  and each test that names the list of the central migration files (see "Migration number")

**Interfaces (exact):**

```ts
// packages/db/src/audit-triggers.ts
export const CANDIDATE_PROFILE_MIGRATION = '0008_candidate_profile';
export interface RedactionList {
  migration: string; // the migration file that sets this function body
  columns: readonly (readonly [table: string, column: string])[];
  digest: string; // auditFunctionDigest(auditRecordChangeSource(columns))
}
// Oldest first. A database uses the newest list whose file is applied in that database.
export const REDACTION_LISTS: readonly RedactionList[]; // [0]: 0006_audit_redaction, 1 pair, digest 8f5dd9d2b8c4a04524eca8a4522207738f70a89a9c1bd6aaf3be5fba322dd7b9
// [1]: CANDIDATE_PROFILE_MIGRATION, 2 pairs
export const AUDIT_REDACTED_COLUMNS; // the columns of the newest list: [['candidate_account','password_hash'],['candidate_profile','aadhaar_ciphertext']]
export function auditRecordChangeSource(columns = AUDIT_REDACTED_COLUMNS): string; // no change of signature
export function redactionListFor(applied: ReadonlySet<string>): RedactionList | undefined; // the newest list whose migration is in the set
// redactionMigration not given: the function reads the migration history of the database (the
// same table and column that migration-runner.ts reads) and uses redactionListFor.
export function auditTriggerProblems(
  db: QueryExecutorProvider,
  redactionMigration?: string,
): Promise<TriggerProblem[]>;
export function ensureAuditTriggers(
  trx,
  migration,
  required,
  guardRequired,
  redactionMigration: string | undefined,
): Promise<void>; // was: redactionRequired: boolean
```

The digest becomes a query parameter of the check (today it is a literal in the query text). When
no list file is applied, the check does not look at the digest (as today before `0006`). The
runner keeps the set of applied names (the history at the start plus each file of the run) and
gives `redactionListFor(set)?.migration` to `ensureAuditTriggers`. It never takes the digest from
a table that a migration file can change.

The migration file (exact names):

- `district (code text primary key check (code ~ '^[A-Z0-9]{1,16}$'), name_en text not null, name_bn text not null, active boolean not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
  with checks `char_length(name_en) between 1 and 100` and the same for `name_bn`.
- `subdivision`: the same columns, and `district_code text not null references district (code)`,
  `unique (code, district_code)`.
- `police_station`: the same columns, and
  `subdivision_code text not null references subdivision (code)`,
  `unique (code, subdivision_code)`.
- `candidate_profile`: `account_id uuid primary key references candidate_account (id)`,
  `version integer not null check (version >= 1)`, `father_name`, `mother_name`, `gender`,
  `category` (text, null allowed), `aadhaar_ciphertext bytea`, `aadhaar_key_id text`, check
  `(aadhaar_ciphertext is null) = (aadhaar_key_id is null)`; `perm_line`, `perm_district_code`,
  `perm_subdivision_code`, `perm_police_station_code`, `perm_post_office`, `perm_pin_code`,
  `perm_railway_station` (text); `comm_same_as_perm boolean`; the 7 columns `comm_*`;
  `education jsonb not null default '[]'`, `languages jsonb not null default '[]'`, `created_at`,
  `updated_at`.
  Checks: the 7 `perm_*` columns are all null or all not null (`num_nonnulls(...) in (0, 7)`);
  `comm_same_as_perm is not true or num_nonnulls(comm_*) = 0`;
  `comm_same_as_perm is not null or num_nonnulls(comm_*) = 0`;
  `comm_same_as_perm is not false or num_nonnulls(comm_*) = 7`;
  `perm_pin_code ~ '^[1-9][0-9]{5}$'` and the same for `comm_pin_code`.
  Foreign keys: `(perm_subdivision_code, perm_district_code)` to
  `subdivision (code, district_code)`; `(perm_police_station_code, perm_subdivision_code)` to
  `police_station (code, subdivision_code)`; the same 2 for `comm_*`.
- `create or replace function public.audit_record_change()` with the body of
  `auditRecordChangeSource()` (2 pairs), and `create or replace function` for
  `public.audit_trigger_problems()` with the body of `0006_audit_redaction` and the new digest.
  Copy the form of `central/0006_audit_redaction.sql` (owner, `search_path`, `security definer`
  settings, rights).
- Rights: `grant select on district, subdivision, police_station to prb_app, prb_read`;
  `grant select, insert on candidate_profile to prb_app`;
  `grant update (<each column except account_id and created_at>) on candidate_profile to prb_app`;
  `grant select (<each column except aadhaar_ciphertext>) on candidate_profile to prb_read`. No
  grant to `prb_otp_dir`. No `DELETE` and no `TRUNCATE` grant.
- The file adds no audit trigger: the runner adds `audit_row`, `audit_truncate` and
  `audit_delete_guard`.

The new digest: the implementer runs `auditFunctionDigest(auditRecordChangeSource(columns))` for
the 2 pairs 1 time and writes the result in `REDACTION_LISTS[1].digest` and in the migration file.
The planner cannot calculate a SHA-256 value. The unit test below fails when the value is wrong.

- [ ] **Step 1: Write the failing tests.**
  - `packages/db/test/audit-redaction.unit.test.ts`:
    - `it('TC-R1-12-11 (unit) the function body of the R1-12 file is auditRecordChangeSource()', ...)`:
      the body of `audit_record_change()` in `central/0008_candidate_profile.sql` (read with the
      helper that the test of `0006` uses) is equal to `auditRecordChangeSource()`.
      `AUDIT_REDACTED_COLUMNS` is
      `[['candidate_account','password_hash'],['candidate_profile','aadhaar_ciphertext']]`. For
      each list of `REDACTION_LISTS`, `auditFunctionDigest(auditRecordChangeSource(list.columns))`
      is `list.digest`. `REDACTION_LISTS[0].digest` is
      `8f5dd9d2b8c4a04524eca8a4522207738f70a89a9c1bd6aaf3be5fba322dd7b9`.
    - `it('TC-R1-12-11 (unit) no drive file has the name of the central list file', ...)`: no file
      of `packages/db/migrations/drive` is named `0008_candidate_profile.sql`, and the drive file
      `0006_audit_redaction.sql` still has the body `auditRecordChangeSource(REDACTION_LISTS[0].columns)`.
  - `packages/db/test/audit-redaction.test.ts`:
    - `it('TC-R1-12-11 (a) the digest of 0006 is valid until the new file is applied', ...)`: a
      central database with the files up to `0007_candidate_account`: `auditTriggerProblems(db)`
      gives `[]`; then `migrateCentral` runs with no error.
    - `it('TC-R1-12-11 (b) a new central database has the 2 pairs', ...)`: `[]` problems;
      `pg_get_functiondef` of `audit_record_change` contains `'candidate_account'`,
      `'password_hash'`, `'candidate_profile'`, `'aadhaar_ciphertext'`.
    - `it('TC-R1-12-11 (c) the body of 0006 on a migrated central database is a problem', ...)`:
      as the owner, replace the body with `auditRecordChangeSource(REDACTION_LISTS[0].columns)`:
      `auditTriggerProblems` gives exactly 1 problem with the function `audit_record_change` and
      the problem `redaction_list_changed`; `migrateCentral` with 1 more test file
      (`9001_r112_probe`) rejects with `MigrationError` and the code `audit_trigger_disabled`.
    - `it('TC-R1-12-11 (d) a new drive database has no problem', ...)`: `[]`.
  - `packages/db/test/candidate-profile.test.ts` (rows by SQL as `prb_migrator` with `prb.actor_id`
    `dba-test` and `prb.reason` `test`; a small master seed by SQL with the rows of `M0`; an
    account row made with the helper of `candidate-account.test.ts`):
    - `it('TC-R1-12-07 the 4 tables have the columns, the keys, the checks and the audit triggers', ...)`:
      from `information_schema.columns`: the exact column names and types above. No column of
      `candidate_profile` is named `name`, `date_of_birth`, `mobile` or `email`. The 6 code
      columns of the 2 addresses have the type `text`. Each of the 4 tables has the triggers
      `audit_row`, `audit_truncate`, `audit_delete_guard`. `auditTriggerProblems` gives `[]`. No
      column of `information_schema.columns` in the schema `public` has a name that matches
      `/key/` except `aadhaar_key_id` (a key ID is not a key), and no column name matches
      `/secret/`.
    - `it('TC-R1-12-08 the logins have only the rights they need', ...)`: with 1 profile row for
      `u1` (with 40 random bytes and `k2`): as `prb_app`: `insert`, `update`, `delete` on each
      master table, `delete from candidate_profile`, `truncate candidate_profile`,
      `update candidate_profile set account_id = ...`: each SQLSTATE `42501`. As `prb_read`:
      `select *` and `select aadhaar_ciphertext`: `42501`; `select father_name, aadhaar_key_id`: 1
      row. As `prb_otp_dir`: `select` on each of the 4 tables: `42501`. As `prb_app`: `select` on
      the 4 tables passes. The row JSON and the audit counts are the same after the refused
      statements. (The test-case file says `FULL(A1)`. This test makes the same row state by SQL,
      because `packages/db` has no API.)
    - `it('TC-R1-12-09 the database refuses a wrong master pair and a half Aadhaar', ...)`: the
      cases (a) to (i): (a), (b), (h): `23503`; (c) to (g): `23514`; (i): 1 row and 1
      `audit_change` row with `operation` `INSERT` and `db_user` `prb_migrator`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/db exec vitest run test/audit-redaction.unit.test.ts test/audit-redaction.test.ts test/candidate-profile.test.ts`
      Expected: FAIL, `REDACTION_LISTS` is not exported and the migration file is not there.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-07, TC-R1-12-08, TC-R1-12-09, TC-R1-12-11"`
- [ ] **Step 4: Write the code.** The migration file and the 2 source files. Change each caller of
      `ensureAuditTriggers` (the fifth argument). Then change the tests of other items that this
      changes (see "Tests of other items that change": TC-R1-06-10, TC-R1-42-68, the migration
      name lists).
- [ ] **Step 5: Run.** `pnpm --filter @prb/db test && pnpm --filter @prb/audit test && pnpm --filter @prb/summary test && pnpm --filter @prb/test-world test && pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): candidate_profile and masters tables, redaction list with versions"`

## Task 5: Masters store, loader and CLI

**Depends on:** Tasks 1, 4. **Parallel with:** Task 6.

**Files:**

- Create: `packages/profile/src/masters/store.ts`, `loader.ts`, `packages/profile/src/cli.ts`,
  `packages/profile/src/run-cli.ts`
- Modify: `packages/profile/src/index.ts`, `packages/profile/package.json` (dependencies
  `@prb/audit`, `@prb/db`, `kysely`, `zod`; the script `cli` in the form of `packages/db`)
- Create (tests): `packages/profile/test/masters-loader.test.ts`,
  `packages/profile/test/fixtures/masters-test.json` (`M0`: the 15 made-up rows of the test-case
  file), `packages/profile/test/masters-world.ts`

**Interfaces (exact):**

```ts
// masters/store.ts
export const MASTERS_LOCK = [7266, 1] as const;
export interface MasterItem {
  code: string;
  nameEn: string;
  nameBn: string;
}
export function listDistricts(db: Kysely<unknown>): Promise<MasterItem[]>; // active, order by name_en, code
// undefined: the parent is not there, or it or its parent is not active.
export function listSubdivisions(
  db: Kysely<unknown>,
  districtCode: string,
): Promise<MasterItem[] | undefined>;
export function listPoliceStations(
  db: Kysely<unknown>,
  subdivisionCode: string,
): Promise<MasterItem[] | undefined>;

// masters/loader.ts
export type MasterLoadErrorCode =
  | 'master_file_invalid'
  | 'master_duplicate'
  | 'master_code_invalid'
  | 'master_name_invalid'
  | 'master_parent_unknown'
  | 'master_parent_changed'
  | 'master_row_missing'
  | 'reason_required'
  | 'master_load_failed';
export class MasterLoadError extends Error {
  readonly code: MasterLoadErrorCode;
  readonly row: string | null;
}
export interface MasterLoadResult {
  inserted: number;
  updated: number;
  unchanged: number;
}
// db: a pool with the login prb_migrator on prb_central.
export function loadMasters(
  db: Kysely<unknown>,
  input: { fileText: string; reason: string },
): Promise<MasterLoadResult>;

// run-cli.ts (the form of packages/db/src/run-cli.ts; the same CliIo type)
export function runProfileCli(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  io: CliIo,
): Promise<number>;
```

`loadMasters` steps: (1) `reason.trim()` empty: `reason_required`. (2) `JSON.parse` and a Zod
strict form with the 3 required keys and strict rows: else `master_file_invalid`, `row` null. (3)
In the order districts, subdivisions, police stations, row by row: code pattern
(`master_code_invalid`, `row` the code text when it is a string of 1 to 16 characters of
`[A-Za-z0-9]`, else null); names in NFC, 1 to 100 code points (`master_name_invalid`); a code 2
times in 1 list (`master_duplicate`); a parent that is not in the file (`master_parent_unknown`).
(4) `withAudit(db, context, fn, { newValue })` with `isolationLevel` `read committed`: first
`select pg_catalog.pg_advisory_xact_lock(7266, 1)`; read the 3 tables; a database row that is not
in the file: `master_row_missing` (the first in the order district, subdivision, police station,
then by code); a row with another parent: `master_parent_changed`; insert the new rows (parents
first); update each row with a changed `name_en`, `name_bn` or `active` (also `updated_at`). (5)
When `inserted + updated` is 0, `fn` throws a private marker error, so the transaction rolls back
and no audit row is written; `loadMasters` then gives the result. (6) Each other error:
`master_load_failed`, `row` null, with no `cause`.

The audit context: `actorRole` `system`, `actorId` null, `ip` null, `device` null, `action`
`master.load`, `objectType` `master`, `objectId` null, `reason` the reason text, `requestId`
`randomUUID()`. `newValue`: `{ file: <SHA-256 hex of fileText as UTF-8>, inserted, updated }`.

The CLI: `masters load --file <path> --reason <text>`. It opens the central database with the
same settings and the same function that `cli migrate` of `@prb/db` uses for the login
`prb_migrator` (read `packages/db/src/run-cli.ts`; import the function, do not copy it). stdout: 1
line `{"event":"masters_loaded","inserted":n,"updated":n,"unchanged":n}`, exit code 0. stderr: 1
line `{"event":"masters_load_failed","error":<code>,"row":<code or null>}`, exit code 1. No other
output. A missing `--reason`: `reason_required`. A file that cannot be read:
`master_file_invalid`.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/masters-loader.test.ts`, with
      `masters-world.ts` (a central database with all files from `startAuditWorld` of
      `@prb/test-world`; a pool for `prb_migrator` and a pool for `prb_app`; the helper
      `run(args)` calls `runProfileCli` with a recorder for stdout and stderr; files written to a
      directory of `mkdtemp`):
  - `it('TC-R1-12-13 loads the 15 rows with 1 audit event', ...)`: exit code 0; stdout is exactly
    `{"event":"masters_loaded","inserted":15,"updated":0,"unchanged":0}`; the 3 tables are equal
    to `M0`; 1 `audit_event` with `action` `master.load`, `actor_role` `system`, `actor_id` null,
    `ip` null, `reason` `R1-12 test seed`, `object_type` `master`, `new_value`
    `{ file: sha256(M0), inserted: 15, updated: 0 }`; 15 `audit_change` rows with `operation`
    `INSERT` and its `request_id`; `checkAuditChain` gives no break.
  - `it('TC-R1-12-14 a second load of the same file writes nothing', ...)`: stdout
    `{"event":"masters_loaded","inserted":0,"updated":0,"unchanged":15}`; each `updated_at` is the
    same; the audit counts are the same.
  - `it('TC-R1-12-15 changes a name, makes a row inactive and adds a row', ...)`: `M1`: stdout
    `{"event":"masters_loaded","inserted":1,"updated":2,"unchanged":13}`; 1 new `master.load`
    event; 2 `UPDATE` rows (`TP112`: old and new `name_bn`; `TP121`: `active` `true` then
    `false`); 1 `INSERT` row for `TP113`; the row counts are 3, 5, 8.
  - `it('TC-R1-12-16 refuses an unknown parent, a changed parent and a missing row', ...)`: (a)
    `master_parent_unknown` `TP131`; (b) `master_parent_changed` `TP111`; (c)
    `master_parent_changed` `TS12`; (d) `master_row_missing` `TP112`. Each: exit code 1, exactly 1
    stderr line, the rows and the audit counts the same.
  - `it('TC-R1-12-17 refuses a bad file and a missing reason', ...)`: the cases (a) to (k) with
    the codes and rows of the test-case file; (d) and (f) give exit code 0 (each from a new
    database state after TC-R1-12-13).
  - `it('TC-R1-12-19 (a) the login prb_app cannot load', ...)`: `loadMasters(appDb, M1)` rejects
    with `master_load_failed`; through the CLI helper with the `prb_app` URL: exit code 1 and the
    stderr line; no row changed; no audit row.
  - `it('TC-R1-12-19 (b) 2 loads at the same time never mix', ...)`: 10 rounds, each from the
    state after `M0`: `Promise.allSettled` of `M1` and `M3`. Each result is a success, or the
    `M3` run fails with `master_row_missing` `TP113`. The final rows are equal to the rows of `M1`
    or of `M3` (never a mix). The number of new `master.load` events is the number of successful
    runs with `inserted + updated > 0`.
- [ ] **Step 2: Run.** `pnpm install && pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      Expected: FAIL, `loadMasters` is not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-13, TC-R1-12-14, TC-R1-12-15, TC-R1-12-16, TC-R1-12-17, TC-R1-12-19"`
- [ ] **Step 4: Write the code.** The files above. Before you write the audit context, read
      `validateAuditContext` in `packages/audit/src`: if the role `system` or a null `ip` is not
      accepted, stop and tell the lead agent.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): masters store, loader and CLI"`

## Task 6: Key settings of the candidate group

**Depends on:** Task 3. **Parallel with:** Task 5.

**Files:**

- Modify: `apps/api/src/config.ts`, `apps/api/package.json` (dependency `@prb/profile`),
  `packages/testing/src/account-env.ts`, `packages/repo-tests/package.json` (dependency
  `@prb/profile`, TC-R1-06-127), `.env.example`, `README.md`
- Modify (tests): `apps/api/test/config.test.ts`, `apps/api/test/timing/main.test.ts` (only if it
  builds its own environment), `packages/testing/test/account-env.test.ts`,
  `packages/repo-tests/src/env-example.test.ts`
- Create (tests): `packages/repo-tests/src/profile-key-source.test.ts`

**Interfaces (exact):**

```ts
// apps/api/src/config.ts
export interface CandidateConfig {
  /* the fields of R1-06 */ aadhaarKeys: AadhaarKeyRing;
}
// loadApiConfig: for API_GROUP=candidate, aadhaarKeys = loadAadhaarKeyRing(env). The list of the
// setting names gets 'AADHAAR_ENC_KEYS', 'AADHAAR_ENC_ACTIVE_KEY_ID' at the end (after
// 'BOT_CHECK_ADAPTER'). For API_GROUP=admin the 2 settings are not read.

// packages/testing/src/account-env.ts: accountTestEnv() also gives
//   AADHAAR_ENC_KEYS = `k1:${randomBytes(32).toString('base64')},k2:${randomBytes(32).toString('base64')}`
//   AADHAAR_ENC_ACTIVE_KEY_ID = 'k2'
```

`.env.example` gets 2 comment lines (no active line):

```
# AADHAAR_ENC_KEYS=k1:<base64 of 32 random bytes from the secret manager>
# AADHAAR_ENC_ACTIVE_KEY_ID=k1
```

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/config.test.ts`:
    - `it('TC-R1-12-01 the settings give the key ring and do not show a key', ...)`: with `S2`:
      `config.candidate.aadhaarKeys.keyIds` is `['k1', 'k2']` and `activeKeyId` is `k2`. A text
      that a test ring (`createAadhaarKeyRing` with the bytes of `KEY1` and `KEY2`) encrypts with
      `k1` and with `k2` decrypts with the ring of the settings (so each key has the 32 bytes of
      the setting). `JSON.stringify(config)` and `inspect(config, { depth: 10, showHidden: true })`
      contain no part of 8 characters of `KEY1` or `KEY2`.
    - `it('TC-R1-12-02 (m) the candidate group does not start with no key in production', ...)`:
      `NODE_ENV=production` and no `AADHAAR_ENC_KEYS`: `loadApiConfig` throws `ConfigError` that
      names `AADHAAR_ENC_KEYS`. The start function of `apps/api` (as in
      `test/timing/main.test.ts`) ends with a failure and its output has no key text.
  - `packages/repo-tests/src/env-example.test.ts`:
    `it('TC-R1-12-01 .env.example has the key names only in comment lines', ...)`: exactly 1 line
    starts with `# AADHAAR_ENC_KEYS=` and exactly 1 with `# AADHAAR_ENC_ACTIVE_KEY_ID=`; no line
    starts with `AADHAAR_`; in the line of `AADHAAR_ENC_KEYS`, no part after `:` is a canonical
    base64 text that gives 32 bytes.
  - `packages/repo-tests/src/profile-key-source.test.ts`:
    `it('TC-R1-12-01 a key comes only from the settings loader', ...)`: in `packages/profile/src`
    and `apps/api/src`, the text `AADHAAR_ENC_KEYS` is only in
    `packages/profile/src/aadhaar/key-ring.ts` and `apps/api/src/config.ts`. No file of
    `packages/profile/src/aadhaar` imports `node:fs`, `kysely`, `pg` or `ioredis`. No source file
    of the 2 directories has `process.env.AADHAAR`.
- [ ] **Step 2: Run.** `pnpm install && pnpm --filter api exec vitest run test/config.test.ts && pnpm --filter @prb/repo-tests exec vitest run src/env-example.test.ts src/profile-key-source.test.ts`
      Expected: FAIL, `aadhaarKeys` is not a field of the settings, and `.env.example` has no key
      name.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-01, TC-R1-12-02 (m)"`
- [ ] **Step 4: Write the code and the documents.** `README.md`: the 2 settings in the settings
      table (candidate group only; from the secret manager), the command that makes a key
      (`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`), and
      the rotation steps (add the new key with a new ID, set the active ID, keep the old key while
      a row uses it). Then change the R1-06 tests of "Tests of other items that change"
      (TC-R1-06-03, TC-R1-06-04).
- [ ] **Step 5: Run.** `pnpm --filter api test && pnpm --filter @prb/testing test && pnpm --filter @prb/repo-tests test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): Aadhaar key settings of the candidate group"`

## Task 7: Shared HTTP changes (error codes, guard order, body limit)

**Depends on:** nothing. **Parallel with:** Tasks 1 to 4. This task owns no test case of the item.
Its tests are support tests for Tasks 10 to 13. Their names start with `R1-12 base`.

**Files:**

- Modify: `packages/http/src/error.filter.ts`, `apps/api/src/common/login.guard.ts`,
  `apps/api/src/app.factory.ts`
- Modify (tests): `packages/http/test/http.test.ts`
- Create (tests): `apps/api/test/profile-base.test.ts`

**Interfaces (exact):**

```ts
// packages/http/src/error.filter.ts
export type HttpErrorCode =
  /* the codes of today */
  | 'profile_invalid' // 422: the body also has fields
  | 'profile_changed' // 409
  | 'aadhaar_invalid'; // 422
export interface HttpFieldError {
  path: string;
  code: string;
}
export class CodedHttpException extends HttpException {
  readonly fields: readonly HttpFieldError[] | undefined;
  constructor(
    status: number,
    code: HttpErrorCode,
    options?: { retryAfterSeconds?: number; fields?: readonly HttpFieldError[] },
  );
}
// SafeErrorFilter: when the code is 'profile_invalid' and fields is given, the body is
// { error, fields: [{ path, code }], requestId }. The filter copies only path and code of each
// item. Each other body stays exactly { error, requestId }.

// apps/api/src/app.factory.ts
export const CANDIDATE_BODY_LIMIT_BYTES = 16384;
// for config.apiGroup === 'candidate': app.useBodyParser('json', { limit: CANDIDATE_BODY_LIMIT_BYTES })
```

`LoginGuard.canActivate` (planner decision P8): the first check, before the `@Public()` check, is
`if (check !== undefined && !originOk(req, check)) throw new ForbiddenException();`. The later
`sameSite` code then goes away (the value is always true there): the session `use` call gets
`touch: noTouch !== true`. The admin group (`check === undefined`) does not change.

- [ ] **Step 1: Write the failing tests.**
  - `packages/http/test/http.test.ts`:
    `it('R1-12 base: profile_invalid has fields, each other error has only error and requestId', ...)`:
    a test route throws `new CodedHttpException(422, 'profile_invalid', { fields: [{ path: 'a.b', code: 'required', value: 'x' } as never] })`:
    the body is `toStrictEqual({ error: 'profile_invalid', fields: [{ path: 'a.b', code: 'required' }], requestId })`.
    A route that throws `new CodedHttpException(409, 'profile_changed', { fields: [...] })`: the
    body is exactly `{ error: 'profile_changed', requestId }`.
  - `apps/api/test/profile-base.test.ts` (with `useAccountWorld()`):
    - `it('R1-12 base: a change from another site with no session gives 403', ...)`:
      `POST /candidate/v1/account/contact-change/otp` with no cookie and
      `origin: 'https://evil.example.test'`: `expectError(res, 403, 'forbidden')`. The same
      request with no cookie and the portal origin: `401`. With `K1` and the wrong origin: `403`,
      and the idle end of the session in Redis does not move.
    - `it('R1-12 base: a JSON body of 16385 bytes gives 413', ...)`: `POST /candidate/v1/session`
      with a JSON body of 16385 bytes (white space fills it): `expectError(res, 413, 'payload_too_large')`.
      A body of 16384 bytes does not give `413`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/http exec vitest run test/http.test.ts && pnpm --filter api exec vitest run test/profile-base.test.ts`
      Expected: FAIL: the code `profile_invalid` is not in the type and the body has no `fields`;
      the first request gives `401`; the body of 16385 bytes does not give `413`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): R1-12 base (error fields, Origin before session, body limit)"`
- [ ] **Step 4: Write the code.** The 3 files. The planner did not check `useBodyParser` in the
      NestJS 12 documents. If the method is not there, use `NestFactory.create(root, { ...nestOptions, bodyParser: false })`
      for the candidate group and add the JSON parser of Express with the limit; the answer of a
      body that is too large must still go through `SafeErrorFilter` (`413` `payload_too_large`).
- [ ] **Step 5: Run.** `pnpm --filter @prb/http test && pnpm --filter api test && pnpm --filter otp test`
      Expected: PASS. If an R1-06 test fails because of the new order (`403` in place of `401`),
      do not change it: tell the lead agent with the test ID.
- [ ] **Step 6: Commit.** `git commit -m "feat(http): profile error codes; Origin check first; body limit of the candidate group"`

## Task 8: Masters read routes

**Depends on:** Tasks 5, 6, 7.

**Files:**

- Create: `apps/api/src/masters/masters.module.ts`, `apps/api/src/masters/masters.controller.ts`
- Modify: `apps/api/src/groups.ts` (add `MastersModule` at the end of `GROUP_MODULES.candidate`)
- Create (tests): `apps/api/test/profile-world.ts`, `apps/api/test/masters-routes.test.ts`
- Modify (tests): `apps/api/test/account-world.ts` (the reset removes the rows of
  `candidate_profile` before the rows of `candidate_account`),
  `apps/api/test/account-routes.test.ts` (TC-R1-06-58: 3 more routes)

**Interfaces (exact):**

```ts
// masters.controller.ts: @Controller('candidate/v1/masters'), no @Public()
@Get('districts')                               districts(): Promise<MasterItem[]>
@Get('districts/:code/subdivisions')            subdivisions(@Param('code') code: string): Promise<MasterItem[]>
@Get('subdivisions/:code/police-stations')      policeStations(@Param('code') code: string): Promise<MasterItem[]>
// code with no match of MASTER_CODE_PATTERN: BadRequestException (400). A store result undefined:
// NotFoundException (404). The database is runtime.db (ACCOUNT_RUNTIME). A database error: 1 log
// line { event: 'profile_read_failed', ...errorFields(error), requestId } and 500.

// apps/api/test/profile-world.ts
export interface ProfileWorld extends AccountWorld {
  loadFile(file: unknown, reason?: string): Promise<MasterLoadResult>; // loadMasters with the prb_migrator pool
  m0(): MastersFile; // a new copy of the fixture
  put(section: 'personal' | 'address' | 'education' | 'languages' | 'aadhaar', cookie: string | undefined, body: unknown, options?: { origin?: string | null; headers?: Record<string, string> }): Promise<request.Response>;
  getProfile(cookie: string | undefined): Promise<request.Response>;
  full(cookie: string, aadhaar?: string): Promise<void>;
  profileRow(accountId: string): Promise<Row | undefined>; // as prb_migrator; bytea as Buffer
  ring(): AadhaarKeyRing; // made from the key texts of the world environment
}
export function useProfileWorld(options?: { realClock?: boolean }): () => ProfileWorld;
export function expectNoChange(w: ProfileWorld, accountId: string, fn: () => Promise<void>): Promise<void>;
export function secretTexts(w: ProfileWorld): Promise<string[]>;
export function expectFieldErrors(res: request.Response, fields: { path: string; code: string }[]): void; // 422, { error: 'profile_invalid', fields, requestId }
```

- [ ] **Step 1: Write the failing tests.** `apps/api/test/masters-routes.test.ts`:
  - `it('TC-R1-12-20 gives the active districts sorted by the English name', ...)`: `200`;
    `content-type` `application/json; charset=utf-8`; `cache-control` `no-store`; `res.text` is
    exactly
    `[{"code":"TD2","nameEn":"Nadia","nameBn":"নদিয়া"},{"code":"TD1","nameEn":"Paschim Bardhaman","nameBn":"পশ্চিম বর্ধমান"}]`;
    each `nameBn` is equal to its `normalize('NFC')`.
  - `it('TC-R1-12-21 hides inactive rows and refuses a bad code', ...)`: (a) the exact body of
    the test-case file; (b), (c), (e), (f): `expectError(res, 404, 'not_found')`; (d) the codes
    `['TP111', 'TP112']` in this order; (g) `/masters/districts/TD1'%20OR%20'1'%3D'1/subdivisions`
    and (h) `td1`: `expectError(res, 400, 'bad_request')`. No `res.text` matches
    `/stack|select |SQLSTATE|district\b.*\bcode|police_station|subdivision_code/i`.
  - `it('TC-R1-12-22 needs a session, not an Origin', ...)`: the 3 routes with (a) no cookie and
    (c) a session that is idle 1801 s (`at(1801)`): `expectError(res, 401, 'unauthorized')`; (b)
    `K1` and `origin: null`: `200`.
  - `it('TC-R1-12-23 gives no old list after a master load', ...)`: the first `GET` has `TP121`;
    after `loadFile(M1)`, the same `GET` at once gives `200` and `[]`.
  - `it('TC-R1-12-18 a Bengali name in NFD and a name with SQL text are stored and given as text', ...)`:
    `loadFile(M2)` gives `{ inserted: 0, updated: 1, unchanged: 14 }` (through `run` of the CLI:
    stdout `{"event":"masters_loaded","inserted":0,"updated":1,"unchanged":14}`); `district` has 3
    rows; `name_bn` of `TP211` is the NFC text (it contains U+09CB and no U+09C7 U+09BE); the
    `GET` of the police stations of `TS21` gives `nameEn` `Kotwali'); DROP TABLE district;--` and
    the NFC `nameBn`, compared as `Buffer`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/masters-routes.test.ts`
      Expected: FAIL, each route gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-18, TC-R1-12-20, TC-R1-12-21, TC-R1-12-22, TC-R1-12-23"`
- [ ] **Step 4: Write the code.** The module, the controller, the line in `groups.ts`. Change
      TC-R1-06-58 (see "Tests of other items that change").
- [ ] **Step 5: Run.** `pnpm --filter api test` Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): masters read routes"`

## Task 9: Profile read

**Depends on:** Tasks 2, 3, 8.

**Files:**

- Create: `packages/profile/src/profile/store.ts`, `packages/profile/src/profile/view.ts`,
  `apps/api/src/profile/profile.module.ts`, `profile.controller.ts`, `profile.service.ts`
- Modify: `packages/profile/src/index.ts`, `apps/api/src/groups.ts` (add `ProfileModule` at the
  end of `GROUP_MODULES.candidate`)
- Create (tests): `apps/api/test/profile-read.test.ts`,
  `packages/repo-tests/src/profile-boundaries.test.ts`
- Modify (tests): `apps/api/test/account-routes.test.ts` (TC-R1-06-58: 1 more route)

**Interfaces (exact):**

```ts
// packages/profile/src/profile/store.ts
export interface ProfileRow {
  accountId: string; version: number;
  fatherName: string | null; motherName: string | null; gender: string | null; category: string | null;
  aadhaar: AadhaarCipherText | null;
  permanent: AddressValues | null; communicationSameAsPermanent: boolean | null; communication: AddressValues | null;
  education: EducationItem[]; languages: LanguageItem[];
}
export function readProfileRow(db: Kysely<unknown> | Transaction<unknown>, accountId: string): Promise<ProfileRow | undefined>;
export interface MasterView { code: string; nameEn: string; nameBn: string; active: boolean } // active: the row and its parents
export interface AddressMasters { district: MasterView; subdivision: MasterView; policeStation: MasterView }
export function readAddressMasters(db: Kysely<unknown>, address: AddressValues): Promise<AddressMasters>;

// packages/profile/src/profile/view.ts
export type SectionName = 'personal' | 'contact' | 'address' | 'education' | 'languages';
export interface ProfileView { /* PV of the test-case notes, the keys in that order */ }
export function buildProfileView(input: {
  account: { name: string; dateOfBirth: string; mobile: string; email: string };
  row: ProfileRow | undefined;
  permanentMasters: AddressMasters | null; communicationMasters: AddressMasters | null;
  aadhaarLast4: string | null;
}): ProfileView;

// apps/api/src/profile/profile.controller.ts: @Controller('candidate/v1/profile'), no @Public()
@Get() profile(@Req() req: Request): Promise<ProfileView>
// profile.service.ts
read(req: Request): Promise<ProfileView>; // sessionAccountOf(runtime, req), then the row
```

`read`: the account comes from `sessionAccountOf(this.runtime, req)`. The row and the masters come
from the store. When the row has a ciphertext, `decryptAadhaar(runtime.config.aadhaarKeys, accountId, row.aadhaar)`
gives the number and the service keeps only `slice(-4)`. In this task, an error of the decryption
or of the database gives 1 log line `profile_read_failed` (`errorFields(error)`, `requestId`) and
`InternalServerErrorException` (Task 14 adds the event `aadhaar_decrypt_failed`). `completeSections`
follows the test-case notes: `contact` always; `personal` when the 4 fields are not null;
`address` when `permanent` is there and each master of each stored address has `active` `true`;
`education` and `languages` with 1 item or more.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/profile-read.test.ts`:
    - `it('TC-R1-12-24 an account with no profile row gives version 0 and writes nothing', ...)`:
      `200`; `cache-control` `no-store`; `res.text` is exactly the JSON text of the test-case
      file; no row of `candidate_profile`; the audit counts are the same.
    - `it('TC-R1-12-29 the admin group has no profile route and needs no key', ...)`: the settings
      `S2` without the 2 `AADHAAR_` settings and with `API_GROUP=admin`: `loadApiConfig` and
      `createApp` pass; `GET /candidate/v1/profile`, `PUT /candidate/v1/profile/personal` and
      `GET /candidate/v1/masters/districts` with `K1` and the portal origin each give
      `expectError(res, 404, 'not_found')`.
  - `packages/repo-tests/src/profile-boundaries.test.ts`:
    - `it('TC-R1-12-12 the profile code reads no table of another module and has no dynamic SQL', ...)`:
      the directories `packages/profile/src`, `apps/api/src/profile` and `apps/api/src/masters`
      each exist and have 1 `.ts` file or more. No file of them contains `candidate_account`,
      `summary_outbox`, `console.log`, `sql.raw(`, `sql.lit(`, `sql.id(`, `sql.ref(` or
      `sql.table(`. Each template text that contains `select `, `insert `, `update ` or `delete `
      (any case) starts directly after `sql` or `sql<...>`. No line has a text in quotes with one
      of these 4 words next to `+`. No file imports a name of `@prb/db` that matches
      `/drive/i`, and no file imports `@prb/drives` or `@prb/summary`. Only files of
      `packages/profile/src` contain `candidate_profile`, `police_station`, `subdivision` or
      `district` inside a `sql` template.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-read.test.ts && pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts`
      Expected: FAIL: `GET /candidate/v1/profile` gives `404`; the directory
      `apps/api/src/profile` is not there.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-12, TC-R1-12-24, TC-R1-12-29"`
- [ ] **Step 4: Write the code.** The files above. Each SQL statement is a fixed `sql` template
      with parameters.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter api test && pnpm --filter @prb/repo-tests test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): profile read"`

## Task 10: Personal details (the write path)

**Depends on:** Tasks 7, 9.

**Files:**

- Create: `packages/profile/src/profile/changes.ts`
- Modify: `packages/profile/src/profile/store.ts`, `packages/profile/src/index.ts`,
  `apps/api/src/profile/profile.controller.ts`, `apps/api/src/profile/profile.service.ts`
- Create (tests): `apps/api/test/profile-personal.test.ts`
- Modify (tests): `apps/api/test/account-routes.test.ts` (TC-R1-06-58: 1 more route in each of
  Tasks 10 to 13)

**Interfaces (exact):**

```ts
// packages/profile/src/profile/store.ts
export type SectionChange =
  | { section: 'personal'; values: PersonalValues }
  | { section: 'address'; values: AddressSection }
  | { section: 'education'; items: EducationItem[] }
  | { section: 'languages'; items: LanguageItem[] }
  | { section: 'aadhaar'; value: AadhaarCipherText | null };
// expectedVersion 0: insert ... on conflict (account_id) do nothing returning version (the new
// version is 1). Else: update ... set <the columns of the section>, version = version + 1,
// updated_at = now() where account_id = $1 and version = $2 returning version.
// Result: the new version, or undefined when no row was written (the version moved).
export function writeSection(trx: Transaction<unknown>, accountId: string, expectedVersion: number, change: SectionChange): Promise<number | undefined>;

// packages/profile/src/profile/changes.ts
// The changed keys of the section with the old and the new values (planner decision P12), or
// null when the values of the section are the same as the stored values.
export function sectionDiff(row: ProfileRow | undefined, change: Exclude<SectionChange, { section: 'aadhaar' }>): { oldValue: Record<string, unknown>; newValue: Record<string, unknown> } | null;

// apps/api/src/profile/profile.controller.ts
@Put('personal') personal(@Req() req: Request, @Body() body: unknown): Promise<ProfileView>
// apps/api/src/profile/profile.service.ts
savePersonal(req: Request, body: unknown): Promise<ProfileView>;
```

In this task, `writeSection` has the 2 statements of the section `personal` only. Each later task
adds the 2 fixed statements of its section. The service has 1 private method for the common
steps, in the order of planner decision P10:

1. `parsePersonalForm(body)`: not ok: `BadRequestException`.
2. `checkPersonal(...)`: not ok: `new CodedHttpException(422, 'profile_invalid', { fields })`.
3. `sessionAccountOf`, `readProfileRow` and the decryption of a stored Aadhaar (for the answer).
4. `sectionDiff(row, change)` is null: 1 log line
   `{ event: 'profile_updated', accountId, section, result: 'unchanged', requestId }` and the
   current `PV`.
5. `body.version !== (row?.version ?? 0)`: 1 log line
   `{ event: 'profile_conflict', accountId, section, requestId }` and
   `new CodedHttpException(409, 'profile_changed')`.
6. `withAudit(runtime.db, auditContextOf(req, { action: 'profile.personal_update', objectType: 'candidate_profile', objectId: accountId, oldValue, newValue }), (trx) => writeSection(trx, accountId, version, change))`.
   When `writeSection` gives `undefined`, `fn` throws a private marker error (the form of
   `password.service.ts`), so the transaction and its audit row roll back. Then the service reads
   the row again: the same values give step 4, else step 5.
7. 1 log line `profile_updated` with `result` `changed`. The answer is the `PV` of the new row.
8. Each other error of steps 3 and 6: 1 log line
   `{ event: 'profile_update_failed', accountId, section, changeCommitted: <boolean>, ...errorFields(error), requestId }`
   and `InternalServerErrorException`.

- [ ] **Step 1: Write the failing tests.** `apps/api/test/profile-personal.test.ts`:
  - `it('TC-R1-12-30 the first save makes the row, 1 audit event and 1 log line', ...)`: at `T0`,
    the body of the test-case file with `version` 0. `200`; `version` 1; `personal` has
    `SUBRATA MONDAL`, `MITA MONDAL`, `female`, `OBC-A`; `completeSections` is
    `['personal', 'contact']`; 1 row for `u1`; 1 `audit_event` with `action`
    `profile.personal_update`, `actor_role` `candidate`, `actor_id` `u1`, `object_type`
    `candidate_profile`, `object_id` `u1`, `ip` `203.0.113.7`, `device` `prb-test/1.0`,
    `old_value` `{ fatherName: null, motherName: null, gender: null, category: null }`,
    `new_value` the 4 new values; 1 `audit_change` `INSERT` row with the same `request_id`; 1 log
    line `profile_updated` with `section` `personal`, `result` `changed`; `checkAuditChain` gives
    no break.
  - `it('TC-R1-12-31 stores a Bengali name in NFC and refuses a mixed script', ...)`: (a) `200`,
    version 2, the stored and the returned `fatherName` equal to the NFC text as `Buffer`,
    `motherName` `মিতা মণ্ডল`; (b) `expectFieldErrors(res, [{ path: 'fatherName', code: 'name_mixed_script' }])`;
    (c) `name_invalid`; (d) `200`, version 3, the text has U+200C; (b), (c) in `expectNoChange`.
  - `it('TC-R1-12-32 keeps each spelling as given', ...)`: (a) `SK. RAHAMAN`, version 2; (b)
    `200`, version 2, in `expectNoChange`; (c) `SHAIKH RAHMAN`, version 3; (d) `O'BRIEN-DAS`,
    version 4.
  - `it('TC-R1-12-33 the length limits of a name', ...)`: (a), (b), (f): `200`; (c), (g):
    `too_long`; (d), (e): `required`; (h): `expectError(res, 400, 'bad_request')`; the refused
    requests in `expectNoChange`.
  - `it('TC-R1-12-34 refuses a value outside the lists', ...)`: the 5 cases.
  - `it('TC-R1-12-35 refuses each unknown key, a bad version and a body that is too large', ...)`:
    (a) to (i): `400` `bad_request`; (j) 16385 bytes: `413` `payload_too_large`; (k) exactly
    16384 bytes with `motherName` `MITA ROY`: `200`, version 2. For (a) to (j): the account row
    (through `findAccountById`) and the profile row are the same.
  - `it('TC-R1-12-38 2 saves at the same time: 1 wins, 1 gets 409', ...)`: 20 rounds with
    `Promise.all`; the statuses sorted are `[200, 409]` in each round; the `409` body is
    `{ error: 'profile_changed', requestId }`; the stored `fatherName` is the value of the `200`;
    20 new `profile.personal_update` events; the last version is `v + 20`.
  - `it('TC-R1-12-39 2 first saves at the same time make 1 row', ...)`: `[200, 409]`; 1 row for
    `u2`; 1 `audit_event` and 1 `audit_change` `INSERT`.
  - `it('TC-R1-12-41 a repeated save writes nothing', ...)`: (a) `200` version 1; (b) the same
    `res.body` as (a), `updated_at` the same, no new audit row, 1 new log line `profile_updated`
    with `result` `unchanged`; (c) `200`, version 1, no write; (d)
    `expectError(res, 409, 'profile_changed')` in `expectNoChange`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-personal.test.ts`
      Expected: FAIL, `PUT /candidate/v1/profile/personal` gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-30, TC-R1-12-31, TC-R1-12-32, TC-R1-12-33, TC-R1-12-34, TC-R1-12-35, TC-R1-12-38, TC-R1-12-39, TC-R1-12-41"`
- [ ] **Step 4: Write the code.** The files above.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter api test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): personal details of the profile"`

## Task 11: Address with masters

**Depends on:** Task 10.

**Files:**

- Modify: `packages/profile/src/masters/store.ts`, `packages/profile/src/profile/store.ts`,
  `packages/profile/src/profile/changes.ts`, `apps/api/src/profile/profile.controller.ts`,
  `apps/api/src/profile/profile.service.ts`
- Create (tests): `apps/api/test/profile-address.test.ts`

**Interfaces (exact):**

```ts
// packages/profile/src/masters/store.ts
// The errors of the 3 codes of 1 address, in the order district, subdivision, police station.
// For each code: not in the table: master_unknown; else (subdivision, police station) the parent
// column is not the code of the body: master_mismatch; else the row or one of its parents is
// inactive: master_inactive. Paths: `${prefix}.districtCode`, `.subdivisionCode`,
// `.policeStationCode`.
export function checkAddressMasters(db: Kysely<unknown> | Transaction<unknown>, prefix: 'permanent' | 'communication', address: AddressValues): Promise<FieldError[]>;
export function lockMastersShared(trx: Transaction<unknown>): Promise<void>; // select pg_catalog.pg_advisory_xact_lock_shared(7266, 1)

// apps/api
@Put('address') address(@Req() req: Request, @Body() body: unknown): Promise<ProfileView>
saveAddress(req: Request, body: unknown): Promise<ProfileView>; // action 'profile.address_update'
```

`saveAddress` uses the common steps of Task 10 with 2 additions (planner decisions P10, P11).
After step 3: `checkAddressMasters` for `permanent` and then for `communication` (when it is not
null), with `runtime.db`; errors give `422` `profile_invalid`. In step 6, the first statements of
`fn` are `lockMastersShared(trx)` and the same master checks again with `trx`; when they give
errors, `fn` throws a second private marker error that holds the field errors, and the service
gives `422` `profile_invalid` (no audit row).

- [ ] **Step 1: Write the failing tests.** `apps/api/test/profile-address.test.ts`:
  - `it('TC-R1-12-42 saves the permanent address with typed master columns', ...)`: `200`,
    version 2; `address.permanent` has the values of `ADDR1` with `district`
    `{ code: 'TD1', nameEn: 'Paschim Bardhaman', nameBn: 'পশ্চিম বর্ধমান', active: true }` and the
    same form for `TS11` and `TP111`; `completeSections` contains `address`; the row has
    `perm_district_code` `TD1`, `perm_subdivision_code` `TS11`, `perm_police_station_code`
    `TP111`, `comm_same_as_perm` true, the 7 `comm_*` columns null; 1 `audit_event`
    `profile.address_update` with `old_value`
    `{ permanent: null, communicationSameAsPermanent: null, communication: null }` without the
    keys that did not change (here `communication` did not change: it is not in the value) and
    `new_value` `{ permanent: ADDR1, communicationSameAsPermanent: true }`; 1 `audit_change`
    `UPDATE` row.
  - `it('TC-R1-12-43 saves another address for communication with Bengali text', ...)`: (a)
    `200`, version 3, `address.communication.line` equal to `১২ স্টেশন রোড, কৃষ্ণনগর` as `Buffer`,
    the `comm_*` code columns `TD2`, `TS21`, `TP211`; (b)
    `[{ path: 'communication', code: 'not_allowed' }]`; (c)
    `[{ path: 'communication', code: 'required' }]`; (b), (c) in `expectNoChange`.
  - `it('TC-R1-12-44 refuses a police station of another subdivision or district', ...)`: the 5
    cases with the exact `fields` of the test-case file; all in `expectNoChange`.
  - `it('TC-R1-12-45 refuses an inactive master row', ...)`: (a) 1 item; (b) 2 items in the order
    `permanent.subdivisionCode`, `permanent.policeStationCode`; (c) 3 items in the order district,
    subdivision, police station; each `master_inactive`; all in `expectNoChange`.
  - `it('TC-R1-12-46 a row that becomes inactive after the save', ...)`: after `loadFile` (`M0`
    with `TP112` `active` false): (a) `address.permanent.policeStation.active` is false and
    `completeSections` does not contain `address`; (b)
    `[{ path: 'permanent.policeStationCode', code: 'master_inactive' }]`; (c) `200`, version 3,
    `completeSections` contains `address`.
  - `it('TC-R1-12-47 the limits of the PIN code and of the free text', ...)`: the cases (a) to
    (n), each with the current version; (n) stores `12/3 Station Road`.
  - `it('TC-R1-12-48 SQL text and HTML text are data; control characters are refused', ...)`: (a)
    `200`, `perm_line` is the exact text, `to_regclass('public.candidate_profile')` is not null;
    (b), (c), (d): `[{ path: 'permanent.line', code: 'invalid_character' }]`; (e) `200`, the text
    stored as given; (f) `expectError(res, 400, 'bad_request')`. No `res.text` matches
    `/stack|select |SQLSTATE|candidate_profile|police_station|23503|23514/i`.
  - `it('TC-R1-12-49 a save and a master load at the same time', ...)`: 10 rounds, each from the
    start state (`TP112` stored, `M0` loaded): `Promise.all` of the `PUT` with `ADDR1` and
    `loadFile(M4)`. The load resolves. The `PUT` status is `200` or `422` (with
    `permanent.policeStationCode` `master_inactive`), never `500`. When it is `200`: the `seq` of
    its `profile.address_update` event is lower than the `seq` of the `master.load` event of the
    round.
  - `it('TC-R1-12-40 a save of 2 sections at the same time: 1 wins', ...)`: 10 rounds: the
    statuses sorted are `[200, 409]`; the section of the `409` is the same as before the round;
    the version goes up by 1 in each round.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-address.test.ts`
      Expected: FAIL, `PUT /candidate/v1/profile/address` gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-40, TC-R1-12-42, TC-R1-12-43, TC-R1-12-44, TC-R1-12-45, TC-R1-12-46, TC-R1-12-47, TC-R1-12-48, TC-R1-12-49"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter api test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): profile address with masters"`

## Task 12: Education and languages

**Depends on:** Task 11.

**Files:**

- Modify: `packages/profile/src/profile/store.ts`, `changes.ts`,
  `apps/api/src/profile/profile.controller.ts`, `profile.service.ts`
- Create (tests): `apps/api/test/profile-education-languages.test.ts`

**Interfaces (exact):**

```ts
@Put('education') education(@Req() req: Request, @Body() body: unknown): Promise<ProfileView>
@Put('languages') languages(@Req() req: Request, @Body() body: unknown): Promise<ProfileView>
saveEducation(req: Request, body: unknown): Promise<ProfileView>; // 'profile.education_update'; checkEducation(items, istYearOf(runtime.now()))
saveLanguages(req: Request, body: unknown): Promise<ProfileView>; // 'profile.languages_update'
```

The `jsonb` value is a parameter (`${JSON.stringify(items)}::jsonb`). The comparison of "the same
values" uses the checked items (deep equal, the same order).

- [ ] **Step 1: Write the failing tests.** `apps/api/test/profile-education-languages.test.ts`:
  - `it('TC-R1-12-50 saves the education list with 1 audit event', ...)`: `200`, version 3,
    `education` `toStrictEqual(EDU1)`, `completeSections` contains `education`; 1 `audit_event`
    `profile.education_update` with `old_value` `{ education: [] }` and `new_value`
    `{ education: EDU1 }`; 1 `audit_change` `UPDATE` row.
  - `it('TC-R1-12-51 the limits of the education list and the IST year', ...)`: the cases (a) to
    (o) with the exact `fields`; (j) with `world.at` at `2026-12-31T18:29:59Z` gives
    `[{ path: 'items.0.year', code: 'year_out_of_range' }]`; (k) at `2026-12-31T18:30:00Z` gives
    `200`; (n) gives `400`; the refused requests in `expectNoChange`.
  - `it('TC-R1-12-52 saves the languages and refuses a value outside the lists', ...)`: (a)
    `200`, version 4, 1 `audit_event` `profile.languages_update` with `old_value`
    `{ languages: [] }` and `new_value` `{ languages: LANG1 }`; (b), (c), (d) with the exact
    `fields`, in `expectNoChange`; (e) `200`, version 5, `completeSections` does not contain
    `languages`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-education-languages.test.ts`
      Expected: FAIL, the 2 routes give `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-50, TC-R1-12-51, TC-R1-12-52"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter api test` Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): profile education and languages"`

## Task 13: Aadhaar route, and the access checks of all profile routes

**Depends on:** Task 12.

**Files:**

- Modify: `packages/profile/src/profile/store.ts`, `apps/api/src/profile/profile.controller.ts`,
  `profile.service.ts`
- Create (tests): `apps/api/test/profile-aadhaar.test.ts`, `apps/api/test/profile-access.test.ts`

**Interfaces (exact):**

```ts
@Put('aadhaar') aadhaar(@Req() req: Request, @Body() body: unknown): Promise<ProfileView>
saveAadhaar(req: Request, body: unknown): Promise<ProfileView>;
export const AADHAAR_AUDIT_MARKER = { redacted: true, changed: true } as const; // in profile.service.ts
```

`saveAadhaar` steps: `parseAadhaarForm` (`400`); for a string, `checkAadhaar` (not ok:
`new CodedHttpException(422, 'aadhaar_invalid')`); the row and the decrypted stored number; the
same number (or `null` and no stored number): `200`, `unchanged`, no new encryption; the version
check (`409`); then `withAudit` with `action` `profile.aadhaar_set` (a number) or
`profile.aadhaar_remove` (`null`), `oldValue` `{ aadhaar: <marker or null> }`, `newValue`
`{ aadhaar: <marker or null> }`, and `writeSection` with
`encryptAadhaar(runtime.config.aadhaarKeys, accountId, number)` or `null`. The number is in no log
line, no error and no audit value. The answer has `aadhaar: { last4 }` from the new number.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/profile-aadhaar.test.ts`:
    - `it('TC-R1-12-53 stores the number encrypted and gives only the last 4 digits', ...)`:
      `200`, version 5, `aadhaar` `toStrictEqual({ last4: '2346' })`; `octet_length` 40;
      `aadhaar_key_id` `k2`; `position(convert_to('234123412346','UTF8') in aadhaar_ciphertext)`
      is 0, and the same for `2341 2341 2346`; `decryptAadhaar(world.ring(), u1, row)` gives
      `234123412346`; and the test decrypts with `node:crypto`, `KEY2` and the additional data
      `aadhaar:v1:<u1>:k2`; 1 `audit_event` `profile.aadhaar_set` with `old_value`
      `{ aadhaar: null }` and `new_value` `{ aadhaar: { redacted: true, changed: true } }`; the
      JSON text of `old_value`, `new_value`, `old_row`, `new_row` contains no secret text and
      does not match `/last4|2346/`.
    - `it('TC-R1-12-54 refuses each bad number with the same answer', ...)`: (a) to (j):
      `res.body` `toStrictEqual({ error: 'aadhaar_invalid', requestId })`; (k):
      `400` `bad_request`; all in `expectNoChange`; no answer text, no audit text and no log
      field value (except `time`) contains an input of (a) to (k), with or without spaces.
    - `it('TC-R1-12-55 a new number replaces the old bytes', ...)`: (a) `200`, version 6,
      `last4` `1012`; the new bytes are not the old bytes and decrypt to `987654321012`; a search
      of `audit_change` and `audit_event` (as text) for the hex of the old bytes finds nothing; 1
      `profile.aadhaar_set` event with the marker in `old_value` and in `new_value`. (b) `200`,
      version 2, `last4` `2346`.
    - `it('TC-R1-12-56 removes the number; a repeat writes nothing', ...)`: (a) `200`, version 6,
      `aadhaar` null, `completeSections` the same, the 2 columns null, 1 `profile.aadhaar_remove`
      event with `old_value` the marker and `new_value` `{ aadhaar: null }`; the `audit_change`
      row has the marker in `old_row` and JSON null in `new_row`. (b) `200`, version 6, in
      `expectNoChange`.
    - `it('TC-R1-12-57 the same number again makes no new encryption', ...)`: (a), (b): `200`,
      version 5, the bytes and the key ID equal to the bytes before, no audit row, 1 log line
      `profile_updated` with `result` `unchanged` for each; (c) `409` in `expectNoChange`.
    - `it('TC-R1-12-58 2 Aadhaar saves at the same time: 1 wins', ...)`: 10 rounds; `[200, 409]`;
      the bytes decrypt to the number of the `200`; `GET` gives its last 4 digits; 1 new
      `audit_event` for each round.
    - `it('TC-R1-12-10 the audit rows have the marker, never the bytes', ...)`: (a) `old_row`
      `aadhaar_ciphertext` JSON null, `new_row` `{ redacted: true, changed: true }`, `new_row`
      `aadhaar_key_id` `k2`; (b) both rows `{ redacted: true, changed: false }`; (c) the SQL
      `UPDATE` as `prb_migrator`: 1 `audit_change` with `db_user` `prb_migrator` and the marker
      with `changed` true in both; no text of the 2 audit tables contains a secret text;
      `checkAuditChain` gives no break.
    - `it('TC-R1-12-25 the full profile gives the last 4 digits and no secret', ...)`: the values
      of the test-case file; `completeSections`
      `['personal', 'contact', 'address', 'education', 'languages']`; `res.text` and the headers
      contain no secret text and no `k1`/`k2` key ID; `res.text` does not match `/cipher|keyId/i`.
  - `apps/api/test/profile-access.test.ts` (each test over the list
    `PROFILE_ROUTES`: `GET /profile` and the 5 `PUT` routes, each with a valid body that changes
    a value of `FULL(A1)`):
    - `it('TC-R1-12-27 each profile route needs the session cookie', ...)`: (a) no cookie; (b) a
      random 43-character token (`randomToken()`); (c) idle 1801 s; (d) the token in
      `Authorization: Bearer` with no cookie: each `expectError(res, 401, 'unauthorized')`; all in
      `expectNoChange`.
    - `it('TC-R1-12-36 each change needs the Origin of the portal', ...)`: the 5 `PUT` routes
      with (a) `origin: null`; (b) `https://evil.example.test`; (c)
      `https://portal.prb.example.test.evil.test`; (d) `http://portal.prb.example.test`; (e) no
      cookie and (b): each `expectError(res, 403, 'forbidden')`; all in `expectNoChange`.
    - `it('TC-R1-12-28 an account ID from the browser has no effect', ...)`: (a)
      `GET /candidate/v1/profile?accountId=<u2>`: `200`, `aadhaar.last4` `2346`, and `res.text`
      does not contain `1012`; (b) `GET /candidate/v1/profile/<u2>`: `404` `not_found`; (c) the
      extra key `accountId`: `400`, the rows of `A1` and `A2` the same; (d) the header
      `X-Account-Id`: `200`, no change, and the row of `A2` still decrypts to `AA2`. No route of
      the candidate group has a path parameter that matches `/account/i` (read the routes as
      TC-R1-06-58 does).
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-aadhaar.test.ts test/profile-access.test.ts`
      Expected: FAIL, `PUT /candidate/v1/profile/aadhaar` gives `404` (so `FULL` fails too).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-10, TC-R1-12-25, TC-R1-12-27, TC-R1-12-28, TC-R1-12-36, TC-R1-12-53, TC-R1-12-54, TC-R1-12-55, TC-R1-12-56, TC-R1-12-57, TC-R1-12-58"`
- [ ] **Step 4: Write the code.** Change TC-R1-06-58 for the last route (see "Tests of other items
      that change").
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter api test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): optional encrypted Aadhaar of the profile"`

## Task 14: Key failures, log rules and cross checks

**Depends on:** Task 13. **Parallel with:** Tasks 15 to 18.

**Files:**

- Modify: `apps/api/src/profile/profile.service.ts`, `README.md`
- Create (tests): `apps/api/test/profile-keys.test.ts`, `apps/api/test/profile-secrets.test.ts`,
  `apps/api/test/profile-cross.test.ts`

**Interfaces (exact):** A decryption that throws `AadhaarCryptoError` (in `read` and in step 3 of
each save) gives exactly 1 log line
`{ event: 'aadhaar_decrypt_failed', accountId, keyId, requestId }` (`keyId` is the stored
`aadhaar_key_id`; no error field, no other value) and `InternalServerErrorException`. No write
runs after it. It gives no line `profile_read_failed`.

- [ ] **Step 1: Write the tests.**
  - `apps/api/test/profile-keys.test.ts`:
    - `it('TC-R1-12-59 an old key ID decrypts after a key change; a missing key gives 500', ...)`:
      with `world.configure` for the 3 key settings of the test-case file. (a) both rows have
      `k1`. (b) the `GET` gives `{ last4: '2346' }`, and the bytes and `k1` are the same after the
      `GET` and after the `PUT` personal; after the set of `AA2`, `aadhaar_key_id` is `k2`. (c)
      `A1`: `200` with `{ last4: '1012' }`; `A2`: `res.body`
      `toStrictEqual({ error: 'internal_error', requestId })` with `500`, and exactly 1 log line
      `aadhaar_decrypt_failed` with `accountId` `u2` and `keyId` `k1`. No log field value
      contains `KEY1` or `KEY2`.
    - `it('TC-R1-12-60 a copied or changed ciphertext gives 500 and no digit', ...)`: (a), (b),
      (c) by SQL as `prb_migrator`: each `GET` gives `500` with exactly
      `{ error: 'internal_error', requestId }`; no `res.text` contains `2346`; each gives exactly
      1 line `aadhaar_decrypt_failed` with the keys `event`, `accountId`, `keyId`, `requestId` and
      the base fields of the logger only (`accountId` `u2`, `u1`, `u1`; `keyId` `k2`, `k2`,
      `k9`); the `audit_change` rows of the SQL changes have the marker only.
  - `apps/api/test/profile-secrets.test.ts`:
    - `it('TC-R1-12-37 a log line has the event fields only, never profile data', ...)`: make
      `FULL(A1)`; send 1 request for each `422` case of TC-R1-12-31, TC-R1-12-44 and
      TC-R1-12-54, and 1 request that gives `409`. Each change gives 1 line `profile_updated`
      whose keys are exactly `accountId`, `section`, `result`, `requestId` plus the base fields
      (take the base field names from a line of R1-06, for example `login_ok`). The `409` gives 1
      line `profile_conflict`. No field value of a line of `C` (also the HTTP request log), except
      `time`, contains `SUBRATA`, `MITA`, `Station Road`, `713303`, `Ushagram`,
      `West Bengal Board`, `ANANYA`, `9876500001`, `ananya@example.test`, a secret text, or the
      JSON text of a request body.
    - `it('TC-R1-12-61 the Aadhaar number is only in the column aadhaar_ciphertext', ...)`: the
      flows of TC-R1-12-53 to TC-R1-12-60 in 1 test, with the worker running (`startW`). Then
      read: all log lines of `C` and of the worker, each recorded answer body and header,
      `audit_event`, `audit_change`, `notification_log`, `summary_outbox` and the candidate
      summary tables (as JSON text), `world.dump()` (Redis), the export of `runAuditDailyCopy`
      for the day (the form of TC-R1-06-11), and each file under `apps/api/test` and
      `packages/profile/test` whose name has `snap`. `expectNoSecret(text, await secretTexts(world))`
      for each. Each answer body with the key `aadhaar` has only `{ last4 }` or null.
  - `apps/api/test/profile-cross.test.ts`:
    - `it('TC-R1-12-26 a contact change of R1-06 shows in the profile and does not change the row', ...)`:
      the mobile change with the helpers of `account-flows.ts` (`contactToken`, 2 OTPs) to
      `9876500004`; the `GET` with the new cookie gives `contact.mobile` `9876500004`; the profile
      row JSON is the same (version 5); no new `audit_change` row with `table_name`
      `candidate_profile`.
    - `it('TC-R1-12-62 a profile change does not change a submitted application of a drive', ...)`:
      a drive database `prb_drive_t1` made with the drive creation of `@prb/db` (the function that
      `cli create-drive` calls; the form of the tests of `packages/db`); 1 `application` row by
      SQL with the values of the test-case file (read the columns of the drive migration; when a
      column that is not null has no value in the test case, use a made-up value). After the 3
      changes (`200` each): the JSON of the `application` row is the same; the counts of
      `audit_event`, `audit_change`, `summary_outbox` of the drive are the same; the JSON of the
      central summary tables is the same; the new audit rows are only in `prb_central`.
    - `it('TC-R1-12-63 a change with SQL is in the audit log with the database user', ...)`: the
      2 `UPDATE` statements as `prb_migrator` (each in 1 transaction with `prb.actor_id`
      `dba-test` and `prb.reason` `test`); 2 new `audit_change` rows with `operation` `UPDATE`,
      `db_user` `prb_migrator`, the old and the new value of `father_name` and of `name_en`; the
      first has `aadhaar_ciphertext` `{ redacted: true, changed: false }` in both rows;
      `checkAuditChain` gives no break.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-keys.test.ts test/profile-secrets.test.ts test/profile-cross.test.ts`
      Expected: TC-R1-12-59 and TC-R1-12-60 FAIL (the log line is `profile_read_failed`, not
      `aadhaar_decrypt_failed`). The other 5 tests check the work of Tasks 4 to 13 together. A
      test of them that passes at once is correct here: write "guard tests" in the commit message.
      For each guard test, do 1 change of the product code that must make it fail (for example
      TC-R1-12-37: add `fatherName` to the log line; TC-R1-12-61: put the number in `newValue`;
      TC-R1-12-63: run the `UPDATE` with the trigger disabled in a copy of the test), see the
      failure, undo the change, and write the result in the pull request text. A test that fails
      shows a fault: keep the failing test, commit it as red, then repair the product code.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-26, TC-R1-12-37, TC-R1-12-59, TC-R1-12-60, TC-R1-12-61, TC-R1-12-62, TC-R1-12-63"`
- [ ] **Step 4: Write the code and the documents.** The log event `aadhaar_decrypt_failed`.
      `README.md`: the section "Candidate profile" with the route table, the error codes with
      their status, the field codes, the version rule, the 7 audit actions, the log events, the
      loader command with its outputs and error codes, and the sentence that there is no real
      master data yet.
- [ ] **Step 5: Run.** `pnpm --filter api test && pnpm --filter @prb/profile test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): Aadhaar decryption failure event; profile documents"`

## Task 15: Portal test setup and the profile read view

**Depends on:** Task 13. **Parallel with:** Task 14.

**Files:**

- Create: `apps/portal/lib/portal-env.ts`, `apps/portal/lib/candidate-api.server.ts`,
  `apps/portal/app/profile/page.tsx`, `apps/portal/app/bn/profile/page.tsx`,
  `apps/portal/components/profile/ProfileScreen.tsx`, `ProfileSummary.tsx`, `SectionRead.tsx`,
  `format.ts`
- Create (tests): `apps/portal/e2e/profile/global-setup.ts`, `global-teardown.ts`, `world.ts`,
  `proxy.ts`, `fixtures.ts`, `read-view.spec.ts`, `session.spec.ts`,
  `apps/portal/test/profile-format.test.ts`
- Modify: `apps/portal/package.json` (dependency `@prb/profile`; devDependencies `api`, `otp`,
  `@prb/test-world`, `@prb/testing`, `@prb/accounts`, `@prb/db`, `@prb/audit`, `@prb/notify`,
  `pg`, `testcontainers` as the other packages have them), `apps/portal/playwright.config.ts`,
  `apps/portal/proxy.ts`, `apps/api/package.json` (the entry `./app`, in the form of the entry
  `otp/app` of `apps/otp`: it exports `createApp` and `loadApiConfig`),
  `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`,
  `apps/portal/test/ui-boundary.test.ts` (TC-R1-38-89)

**Interfaces (exact):**

```ts
// apps/portal/lib/portal-env.ts (the only file of apps/portal/lib that reads process.env)
export function candidateApiUrl(): string; // CANDIDATE_API_URL: required, an http: or https: origin; else it throws

// apps/portal/lib/candidate-api.server.ts ('server-only'; one of the 2 files that can have `fetch(`)
export type Loaded<T> = { status: 'ok'; value: T } | { status: 'unauthorized' };
export function loadProfile(sessionToken: string | undefined): Promise<Loaded<ProfileView>>; // GET /candidate/v1/profile
export function loadAccount(
  sessionToken: string | undefined,
): Promise<Loaded<{ registrationNumber: string }>>; // GET /candidate/v1/account (R1-06)
// Each call sends only the header cookie `__Host-prb_session=<token>`, with cache: 'no-store'.
// No token, or 401: 'unauthorized'. Each other status: throw (the error page of the portal).

// apps/portal/components/profile/format.ts
export function initialsOf(name: string): string; // the first grapheme of the first and of the last word: 'ANANYA MONDAL' → 'AM'
export function formatMobile(mobile: string): string; // '9876500001' → '+91 98765 00001'
export function aadhaarMask(last4: string): string; // 'XXXX XXXX 2346' (Latin digits in each language)
export function addressLine(address: AddressView, lang: Lang): string; // `${line}, ${policeStation name}, ${district name} ${pinCode}`
```

The page (`/profile` with `lang` `en`, `/bn/profile` with `bn`; `export const dynamic = 'force-dynamic'`):
it reads the cookie `__Host-prb_session` with `cookies()` of `next/headers`. `unauthorized`:
`redirect('/log-in?returnTo=%2Fprofile')` (`/bn/log-in?returnTo=%2Fbn%2Fprofile` for `bn`; build
the paths with `PORTAL_ROUTES` and `languageHref` of `@prb/ui`). Else it shows p08: `PageHeader`
(`h1` `Your profile`), the intro text, the summary card (classes `rb-profile-card`,
`rb-profile-id`, `rb-profile-name`, `rb-profile-meter`, `rb-verified`; the `progress` element has
`max` 5 and `value` the length of `completeSections`), the navigation with the label
`Profile sections` and 5 links (a tick for each complete section, with a text for screen
readers), then 5 sections with `ReviewList` and an `Edit` link (`?edit=<section>`; the accessible
name is `Edit personal details`, `Edit address`, `Edit education`, `Edit language`). The contact
section has no `Edit` link and no input (R1-06 owns the data; question Q9). The Aadhaar row has
`Change` (`?edit=aadhaar`), and `Remove` when a number is stored. An empty value shows
`Not given`. The text `You can apply to open advertisements.` shows only with 5 complete sections.
`apps/portal/proxy.ts` sets `Cache-Control: no-store` on each answer of `/profile` and
`/bn/profile`. React writes each value as text (no `dangerouslySetInnerHTML`).

New text keys (`en.json`; `bn.json` gets each key with the Bengali text; take the English texts
of p08 from `docs/ux/mockups/pages/p08-profile.html`; when a key with the same text exists, use
it): `profile.title` "Your profile"; `profile.intro` "Each new application copies these details.
A change here does not change an application that you submitted."; `profile.registrationNo`
"Registration no. {no}"; `profile.mobileVerified` "Mobile number verified";
`profile.emailVerified` "Email ID verified"; `profile.sectionsComplete` "{n} of 5 sections
complete"; `profile.canApply` "You can apply to open advertisements."; `profile.sectionsNav`
"Profile sections"; `profile.section.personal` "Personal details"; `.contact` "Contact details";
`.address` "Address"; `.education` "Education"; `.languages` "Language"; `profile.complete`
"Complete"; `profile.notGiven` "Not given"; `profile.edit` "Edit"; `profile.edit.personal` "Edit
personal details"; `.address` "Edit address"; `.education` "Edit education"; `.languages` "Edit
language"; `profile.field.name` "Candidate's name"; `.dateOfBirth` "Date of birth"; `.fatherName`
"Father's name"; `.motherName` "Mother's name"; `.gender` "Gender"; `.category` "Category";
`.aadhaar` "Aadhaar number (optional)"; `.mobile` "Mobile number"; `.email` "Email ID";
`.permanentAddress` "Permanent address"; `.communicationAddress` "Address for communication";
`profile.sameAsPermanent` "Same as the permanent address"; `profile.gender.male` "Male";
`.female` "Female"; `.transgender` "Transgender"; `profile.category.UR` "Unreserved (UR)"; `.SC`
"Scheduled Caste (SC)"; `.ST` "Scheduled Tribe (ST)"; `.OBC-A` "Other Backward Classes (OBC-A)";
`.OBC-B` "Other Backward Classes (OBC-B)"; `profile.aadhaar.change` "Change";
`profile.aadhaar.remove` "Remove".

The e2e setup (planner decisions P16, P17):

- `playwright.config.ts` gets a second project `profile`: `testDir` `e2e/profile`, `baseURL`
  `http://localhost:3100`, `workers` 1, `fullyParallel` false, the 3 viewports from
  `e2e/helpers.ts`. The existing project keeps `testIgnore` for `e2e/profile`. `globalSetup` and
  `globalTeardown` are the 2 new files. The `webServer` (`next start` on `127.0.0.1:3101`) gets
  the environment `CANDIDATE_API_URL=http://127.0.0.1:3102`.
- `global-setup.ts` starts, in the Playwright process: PostgreSQL and Redis of
  `@prb/test-world`, with all central migrations; the candidate group `C`
  (`createApp(loadApiConfig(env))` of `api/app`) on `127.0.0.1:3102` with `S2`,
  `PORTAL_ORIGIN=http://localhost:3100`, `NODE_ENV=test`, `TRUST_PROXY_HOPS=1`,
  `BOT_CHECK_ADAPTER=fake`; the OTP service (`otp/app`) and the worker
  (`startNotificationWorker` of `@prb/notify`) with the fake SMS adapter and the memory e-mail
  adapter, each wrapped so that each message is 1 JSON line in a file of `mkdtemp` (for the OTP
  codes of TC-R1-12-76; the file is removed in the teardown); the proxy. It writes the database
  URLs, the Redis URL, the 2 key texts and the message file path into `process.env` values with
  the prefix `PRB_E2E_` (the test workers get them). No value goes to a file of the repository.
- `proxy.ts`: `startProxy(port, { api, portal })` with `node:http`: a path that starts with
  `/candidate/v1/` goes to `C`, each other path to `next start`. It adds the remote address at the
  end of `X-Forwarded-For` and copies each other header, the method, the body and the answer as
  they are. No other logic.
- `world.ts` and `fixtures.ts`: a Playwright fixture `world` with: `reset()` (before each test:
  remove the rows of `candidate_profile` and `candidate_account` in the way of
  `apps/api/test/account-world.ts`, remove the master rows, `FLUSHDB` of Redis, `loadMasters`
  with `M0`); `seedAccount(input)` (the same calls of `@prb/accounts` and `withAudit` as
  `seedAccount` of `account-world.ts`); `logIn(page, input)`
  (`page.request.post('/candidate/v1/session', { headers: { origin: 'http://localhost:3100' }, data })`
  with the body form of the R1-06 login; the cookie of the answer is then in the browser
  context); `api(page)` for the profile `PUT` routes through `page.request` (to make `FULL`);
  `profileRow`, `auditEvents(accountId)`, `checkChain()` (`checkAuditChain`), `messages()`.

- [ ] **Step 1: Write the failing tests.** First write the probe
      `it('R1-12 base: the session cookie of C works through the proxy', ...)` in
      `session.spec.ts`: after `logIn`, `context.cookies()` has `__Host-prb_session` with
      `secure` true and `httpOnly` true, and `page.request.get('/candidate/v1/profile')` gives
      `200`. The planner did not check in the documents that Chromium keeps a `Secure` cookie
      with the prefix `__Host-` on `http://localhost`. If the probe fails after the code of step
      4, change the proxy to HTTPS: `global-setup.ts` makes a key and a certificate for
      `localhost` at run time with the `openssl` command in the `mkdtemp` directory, the proxy
      uses `node:https`, the project gets `ignoreHTTPSErrors: true`, and the origin is
      `https://localhost:3100`. Then the tests:
  - `apps/portal/test/profile-format.test.ts` (Vitest):
    `it('TC-R1-12-65 (format) the initials, the mobile number, the mask and the address line', ...)`:
    `initialsOf('ANANYA MONDAL')` is `AM`; `initialsOf('অনন্যা মণ্ডল')` is `অম`;
    `formatMobile('9876500001')` is `+91 98765 00001`; `aadhaarMask('2346')` is
    `XXXX XXXX 2346`; `addressLine` of `ADDR1` with the masters in `en` is
    `12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman 713303`.
  - `read-view.spec.ts`:
    - `test('TC-R1-12-65 the read view shows the full profile and no full Aadhaar number', ...)`:
      at `V1280`: each text of the test-case file with `getByRole` and `getByText` (the `h1`, the
      intro text, `AM`, `ANANYA MONDAL`, `Registration no. WBPRB26R0000001`,
      `Mobile number verified`, `Email ID verified`, `5 of 5 sections complete`); the `progress`
      element has `max` `5` and `value` `5`; the navigation `Profile sections` has the 5 link
      names in order, each with the tick; the 7 rows of the personal details with their values
      (`14 August 2003`, `Female`, `Other Backward Classes (OBC-A)`, `XXXX XXXX 2346`); the
      contact section has `+91 98765 00001` and `ananya@example.test`, and
      `locator('input, select, textarea')` in it has the count 0; the address text and
      `Same as the permanent address`. At `V390`: the bounding boxes of the 5 sections have the
      same `x` and each `y` is below the section before (1 column). `page.content()` contains no
      secret text (`234123412346`, `2341 2341 2346`, the key texts, the hex and base64 of the
      stored bytes).
    - `test('TC-R1-12-66 a new account has 1 of 5 sections complete', ...)`:
      `1 of 5 sections complete`; `progress` `value` `1`; only the link `Contact details` has
      the tick; the sections personal, address, education and language each show `Not given` and
      an `Edit` link; the Aadhaar row shows `Not given`;
      `getByText('You can apply to open advertisements.')` has the count 0.
  - `session.spec.ts`:
    `test('TC-R1-12-72 a page with no session goes to the log-in page and is never kept', ...)`:
    (a) a new context: `page.goto('/profile')`; the first answer (`page.on('response')`) has a
    redirect status and the header `location` `/log-in?returnTo=%2Fprofile`; its body and the
    final page contain none of `ANANYA`, `SUBRATA`, `9876500001`, `2346`; the URL ends with
    `/log-in?returnTo=%2Fprofile` (this page gives `404` today, question Q9). (b) after `logIn`:
    the answer of `/profile` has a `cache-control` that contains `no-store`; after
    `page.request.delete('/candidate/v1/session', { headers: { origin } })`, `page.goBack()` and
    `page.reload()`: the URL is the log-in URL and the page shows no `ANANYA MONDAL`.
- [ ] **Step 2: Run.** `pnpm install && pnpm --filter portal build && pnpm --filter portal exec vitest run test/profile-format.test.ts; pnpm --filter portal exec playwright test --project=profile e2e/profile/read-view.spec.ts e2e/profile/session.spec.ts`
      Expected: FAIL: `format.ts` has no function; `/profile` gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-65, TC-R1-12-66, TC-R1-12-72"`
- [ ] **Step 4: Write the code.** The files above. Change TC-R1-38-89 (see "Tests of other items
      that change"). Check the ports 3100 and 3102 against the Playwright settings of
      `apps/console` and `apps/ui-gallery`; take other free ports if one is used.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test && pnpm --filter portal build && pnpm --filter portal test && pnpm --filter portal test:e2e`
      Expected: PASS (the R1-38 e2e tests too).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): profile read view"`

## Task 16: Portal edit forms for personal details, education and languages

**Depends on:** Task 15.

**Files:**

- Create: `apps/portal/lib/candidate-api.client.ts`,
  `apps/portal/components/profile/PersonalForm.tsx`, `EducationForm.tsx`, `LanguagesForm.tsx`,
  `useSectionSave.ts`, `messages.ts`
- Modify: `apps/portal/components/profile/ProfileScreen.tsx`, `packages/ui/i18n/en.json`,
  `bn.json`, `apps/portal/test/ui-boundary.test.ts`
- Create (tests): `apps/portal/e2e/profile/personal-form.spec.ts`,
  `apps/portal/test/profile-messages.test.ts`

**Interfaces (exact):**

```ts
// apps/portal/lib/candidate-api.client.ts ('use client'; the second file that can have `fetch(`)
export type SaveResult =
  | { status: 'saved' }
  | { status: 'invalid'; fields: { path: string; code: string }[] } // 422 profile_invalid
  | { status: 'aadhaar_invalid' } // 422 aadhaar_invalid
  | { status: 'conflict' } // 409 profile_changed
  | { status: 'unauthorized' } // 401
  | { status: 'failed' }; // each other status, or a network error
export function saveSection(
  section: 'personal' | 'address' | 'education' | 'languages' | 'aadhaar',
  body: unknown,
): Promise<SaveResult>; // PUT /candidate/v1/profile/<section>, same origin, JSON
export function loadMasters(
  path: 'districts' | `districts/${string}/subdivisions` | `subdivisions/${string}/police-stations`,
): Promise<{ code: string; nameEn: string; nameBn: string }[] | undefined>;

// apps/portal/components/profile/messages.ts
// The text key of a field error. An unknown pair gives the key 'profile.error.generic'.
export function errorKey(section: string, path: string, code: string): string;
```

Each form is a client component with the fields of `@prb/ui` (`TextField`, `SelectField`,
`ChoiceGroup`, `Button`, `ErrorSummary`, `Notice`). The fields are uncontrolled. On `Save`: read
the `FormData`, build the body with the `version` that the server page gave, call the `check...`
function of `@prb/profile/rules`. Errors: show `ErrorSummary` (it takes the focus) and the error
text under each field (`aria-invalid`, `aria-describedby`); send no request. No error:
`saveSection`. `saved`: go to `?saved=<section>` and refresh; the read view then shows a `Notice`
with `role="status"` (`Personal details saved.`, `Education saved.`, `Language saved.`).
`invalid`: show the errors of the server with `errorKey`. `conflict`: a `Notice` with
`role="alert"` and the text `Your profile changed in another window. Your changes are not saved.
Reload the page to see the new details.`. `unauthorized`: `window.location.assign` to the log-in
URL. `failed`: a `Notice` with `role="alert"` and a general text. The personal form shows
`Candidate's name` and `Date of birth` as text (`ReviewList`), with no input. The gender and the
category are `SelectField` lists made from `GENDERS` and `CATEGORIES` of `@prb/profile/rules`.
The education form shows the stored items and the action `Add a qualification` (up to 10 items);
each item has `Level`, `Board`, `Year`, `Roll number` and `Remove`. The languages form has 1
`ChoiceGroup` for each language of `LANGUAGES` with `Read, write and speak` and `No`. A form
never has its own rule: no regular expression and no length number in `apps/portal`.

New text keys: `profile.save` "Save"; `profile.cancel` "Cancel"; `profile.saved.personal`
"Personal details saved."; `.address` "Address saved."; `.education` "Education saved.";
`.languages` "Language saved."; `.aadhaar` "Aadhaar number saved."; `profile.conflict` (the text
above); `profile.failed` "We could not save your changes. Try again."; `profile.error.generic`
"Check this field"; 1 key for each pair of field and code that a form can show, for example
`profile.error.fatherName.required` "Enter your father's name", `.too_long`, `.name_invalid`,
`.name_mixed_script`, and the same for `motherName`; `profile.error.gender.required` "Select your
gender"; `profile.error.category.required` "Select your category"; the education and language
texts (`profile.education.add` "Add a qualification", `profile.education.level.madhyamik`
"Madhyamik", `.higher_secondary` "Higher Secondary", `.graduation` "Graduation",
`.post_graduation` "Post-graduation", `.other` "Other", `profile.language.bengali` "Bengali",
`.nepali` "Nepali", `profile.ability.read_write_speak` "Read, write and speak", `.none` "No").

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/profile-messages.test.ts`:
    `it('TC-R1-12-67 (texts) each field code of the 3 forms has a text in en and bn', ...)`: for
    each path of the personal, education and languages forms and each code that the rules can
    give for it, `errorKey` gives a key that is in `en.json` and in `bn.json`.
  - `personal-form.spec.ts`:
    - `test('TC-R1-12-67 the personal form saves, shows the status and writes 1 audit event', ...)`:
      `A2` with no profile row. Select the link `Edit personal details`. The form shows
      `SK. RAHAMAN` and `31 January 1999` as text; `getByLabel("Candidate's name")` and
      `getByLabel('Date of birth')` have the count 0. Type `Abdul  Karim` and `রহিমা বিবি`;
      select `Male` and `Unreserved (UR)`; select `Save`. Exactly 1 request
      `PUT /candidate/v1/profile/personal` with the status `200` (`page.on('response')`). The
      read view shows `ABDUL KARIM` and `রহিমা বিবি`; `2 of 5 sections complete`;
      `getByRole('status')` has the text `Personal details saved.`.
      `world.auditEvents(u2)` has exactly 1 `profile.personal_update`.
    - `test('TC-R1-12-73 a save from a second tab gets the conflict message', ...)`: 2 pages of 1
      context on `?edit=personal`. Page 1: `SUBRATA KUMAR MONDAL`, `Save`: the read view shows
      it. Page 2: `MITA ROY`, `Save`: `getByRole('alert')` has the exact conflict text. The row
      has `father_name` `SUBRATA KUMAR MONDAL`, `mother_name` `MITA MONDAL`, `version` 2.
- [ ] **Step 2: Run.** `pnpm --filter portal exec vitest run test/profile-messages.test.ts; pnpm --filter portal build && pnpm --filter portal exec playwright test --project=profile e2e/profile/personal-form.spec.ts`
      Expected: FAIL: `messages.ts` has no function; the link `Edit personal details` opens no
      form.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-67, TC-R1-12-73"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test && pnpm --filter portal build && pnpm --filter portal test && pnpm --filter portal exec playwright test --project=profile`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): edit forms for personal details, education and languages"`

## Task 17: Portal address form with dependent masters

**Depends on:** Task 16.

**Files:**

- Create: `apps/portal/components/profile/AddressForm.tsx`, `AddressFields.tsx`,
  `MasterSelects.tsx`
- Modify: `apps/portal/components/profile/ProfileScreen.tsx`, `messages.ts`,
  `packages/ui/src/form/SelectField.tsx` (the 2 optional properties), `packages/ui/i18n/en.json`,
  `bn.json`
- Create (tests): `apps/portal/e2e/profile/address-form.spec.ts`,
  `apps/portal/test/profile-rules.test.ts`
- Modify (tests): the unit test file of `SelectField` in `packages/ui`

**Interfaces (exact):**

```ts
// packages/ui SelectField: 2 new optional properties. With no new property, the HTML is the same as today.
disabled?: boolean; // the select has the attribute disabled
onValueChange?: (value: string) => void; // called at each change event of the select
```

`MasterSelects`: 3 `SelectField` (`District`, `Subdivision`, `Police station`). The district list
comes from `loadMasters('districts')` at the first render of the form. A change of the district
loads its subdivisions, and gives the 2 lower selects a new React `key`, so they have no selected
value. `Subdivision` is disabled until a district is selected. `Police station` is disabled until
a subdivision is selected. The first option of each select is the empty option (`Select district`,
`Select subdivision`, `Select police station`). An option shows `nameEn` for `en` and `nameBn` for
`bn`. A stored code that is not in the list (an inactive row) shows as no selection. The address
for communication: a `ChoiceGroup` "Is your address for communication the same as your permanent
address?" with `Yes` and `No`; `No` shows the second block of fields. The PIN code field has
`inputmode="numeric"`. An empty select gives the code `required` in the browser before the form
check (the body form needs a master code).

New text keys: `profile.field.line` "House, street and locality"; `.district` "District";
`.subdivision` "Subdivision"; `.policeStation` "Police station"; `.postOffice` "Post office";
`.pinCode` "PIN code"; `.railwayStation` "Nearest railway station"; `profile.select.district`
"Select district"; `.subdivision` "Select subdivision"; `.policeStation` "Select police station";
`profile.communicationSame` (the question text above); `profile.yes` "Yes"; `profile.no` "No";
`profile.error.districtCode.required` "Select your district"; `.subdivisionCode.required` "Select
your subdivision"; `.policeStationCode.required` "Select your police station";
`.pinCode.required` and `.pinCode.pin_invalid` "Enter the PIN code as 6 digits, like 713303";
`.policeStationCode.master_mismatch` "Select a police station of the chosen subdivision";
`.subdivisionCode.master_mismatch` "Select a subdivision of the chosen district"; 1 text for each
`master_unknown` and `master_inactive` ("This district is not in the list now. Select another
one." and the same for the 2 other levels); the texts of `line`, `postOffice`, `railwayStation`
for `required`, `too_long`, `invalid_character`.

- [ ] **Step 1: Write the failing tests.**
  - The unit test of `SelectField` in `packages/ui`:
    `it('R1-12 base: SelectField can be disabled and reports a change', ...)`.
  - `apps/portal/test/profile-rules.test.ts`:
    `it('TC-R1-12-64 (portal sources) the forms use the rules of @prb/profile and have no copy', ...)`:
    each of `PersonalForm.tsx`, `AddressForm.tsx`, `EducationForm.tsx`, `LanguagesForm.tsx`
    imports its `check...` function from `@prb/profile/rules` (`AadhaarForm.tsx` is added in Task
    18). No source file of `apps/portal` (without `e2e` and `test`) contains `[0-9]{5}`,
    `[1-9][0-9]`, `[2-9]`, `{12}`, `\d{`, `U+0980`, `ঀ`, `1576283094` (a row of the Verhoeff
    table) or `normalize('NFC')`. No source file imports `@prb/profile` without `/rules` (the
    server entry must not go to the browser).
  - `address-form.spec.ts`:
    - `test('TC-R1-12-68 the browser check runs at Save; the server check still runs', ...)`: (a)
      fill `ADDR1` with no police station and the PIN code `71330`; `Save`. No request with the
      method `PUT` goes out. `getByRole('alert')` has the title `There are 2 problems` and the
      links `Select your police station` and `Enter the PIN code as 6 digits, like 713303`; the
      alert has the focus; a click on each link moves the focus to its field; each of the 2
      fields has `aria-invalid="true"` and an `aria-describedby` whose element has the error
      text. (b) correct the 2 fields; with `page.route('**/candidate/v1/profile/address', ...)`
      change `permanent.policeStationCode` to `TP121` in the body; `Save`: the answer is `422`;
      the summary has the title of `errsum.one` of `en.json` (`There is a problem`; see "Notes
      for the lead agent" point 3); the text
      `Select a police station of the chosen subdivision` is under `Police station`; the profile
      row is the same as before.
    - `test('TC-R1-12-69 the 3 selects depend on each other and work with the keyboard', ...)`:
      keyboard only (`Tab`, arrow keys or typed letters, `page.keyboard`). The options of
      `District` are `['Select district', 'Nadia', 'Paschim Bardhaman']`. Before a district is
      selected, `Subdivision` and `Police station` are disabled. After `Paschim Bardhaman`:
      `Subdivision` has `Asansol Sadar` and `Durgapur` after the empty option. After
      `Asansol Sadar`: `Police station` has `Asansol (North)` and `Asansol (South)`. After
      `Nadia`: the 2 lower selects have the value `''`, and `Subdivision` has only
      `Krishnanagar Sadar` after the empty option. No option text has `Closed`.
    - `test('TC-R1-12-75 a stored HTML text shows as text', ...)`: the address line
      `<img src=x onerror="window.__x=1">` set through the API. On `/profile` and on
      `?edit=address`: `getByText('<img src=x onerror="window.__x=1">')` is visible (in the form:
      the value of the field `House, street and locality`); `locator('img[src="x"]')` has the
      count 0; `page.evaluate(() => (window as { __x?: unknown }).__x)` is `undefined`; no
      `dialog` event; no console message with `Content Security Policy`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/ui test; pnpm --filter portal exec vitest run test/profile-rules.test.ts; pnpm --filter portal build && pnpm --filter portal exec playwright test --project=profile e2e/profile/address-form.spec.ts`
      Expected: FAIL: `SelectField` has no property `disabled`; `AddressForm.tsx` is not there;
      the link `Edit address` opens no form.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-64 (portal sources), TC-R1-12-68, TC-R1-12-69, TC-R1-12-75"`
- [ ] **Step 4: Write the code.** If the gallery of `apps/ui-gallery` lists the properties of
      `SelectField`, add the 2 properties there in the way of the other properties.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test && pnpm --filter portal build && pnpm --filter portal test && pnpm --filter portal exec playwright test --project=profile && pnpm --filter ui-gallery test:e2e`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): address form with dependent masters"`

## Task 18: Portal Aadhaar form, Bengali, accessibility and the full flow

**Depends on:** Task 17.

**Files:**

- Create: `apps/portal/components/profile/AadhaarForm.tsx`,
  `apps/portal/e2e/profile/registration.ts`
- Modify: `apps/portal/components/profile/ProfileScreen.tsx`, `messages.ts`,
  `packages/ui/i18n/en.json`, `bn.json`, `apps/portal/test/profile-rules.test.ts`
  (`AadhaarForm.tsx` in the list), `README.md`
- Create (tests): `apps/portal/e2e/profile/aadhaar-form.spec.ts`, `bengali.spec.ts`,
  `a11y.spec.ts`, `full-flow.spec.ts`

**Interfaces (exact):** `AadhaarForm` (`?edit=aadhaar`): 1 `TextField` `Aadhaar number (optional)`
with `inputMode="numeric"`, `autoComplete="off"` and an empty start value (the page never has the
full number). `Save`: `checkAadhaar` of `@prb/profile/rules`; not ok: the text
`Enter a valid 12-digit Aadhaar number` under the field with `aria-invalid="true"`, no request;
ok: `saveSection('aadhaar', { version, aadhaar: value })`. `aadhaar_invalid` from the server shows
the same text. `Remove` on the read view opens `?edit=aadhaar&remove=1`: the text
`Remove your Aadhaar number from your profile?` and the button `Remove Aadhaar number`, which
sends `{ version, aadhaar: null }`. The component keeps the typed number in no state after the
save and writes nothing to `localStorage` or `sessionStorage`. If `TextField` of `@prb/ui` does
not pass `inputMode` and `autoComplete` to the input, add the 2 optional properties in the way of
Task 17 (with a unit test in `packages/ui`).

`registration.ts`: `registerAccount(request, world, input)`: the steps of `registrationFlow` of
`apps/api/test/account-flows.ts` with the Playwright `APIRequestContext` (the same routes and
bodies; the bot check with the fake adapter; the OTP codes from `world.messages()`).

New text keys: `profile.error.aadhaar.invalid` "Enter a valid 12-digit Aadhaar number";
`profile.aadhaar.removeQuestion` "Remove your Aadhaar number from your profile?";
`profile.aadhaar.removeConfirm` "Remove Aadhaar number"; `profile.aadhaar.hint` "12 digits. We
store it encrypted and show only the last 4 digits.".

- [ ] **Step 1: Write the failing tests.**
  - `aadhaar-form.spec.ts`:
    `test('TC-R1-12-71 the browser never gets the full Aadhaar number back', ...)`: record each
    answer body of the page (`page.on('response')`, text bodies). (a) `Change`, type
    `2341 2341 2347`, `Save`: the error text is under the field; the field has
    `aria-invalid="true"`; no `PUT` request went out. (b) type `2341 2341 2346`, `Save`: the read
    view shows `XXXX XXXX 2346`; before the save, the input has `inputmode="numeric"` and
    `autocomplete="off"`. (c) `Change`: the input value is `''`. (d) `Remove`, then
    `Remove Aadhaar number`: the read view shows `Not given`. In all steps: no recorded answer
    body, no `page.content()` after a save, and no value of `localStorage` or `sessionStorage`
    contains `234123412346` or `2341 2341 2346`.
  - `bengali.spec.ts`:
    `test('TC-R1-12-70 the Bengali profile shows Bengali text and keeps identifiers in Latin digits', ...)`:
    `/bn/profile`: `html` has `lang="bn"`; the `h1`, the section headings and the labels are
    equal to the values of `bn.json` (the test reads the file; keys `profile.title`,
    `profile.section.*`, `profile.field.*`). Select the Bengali edit link of the personal
    details, type `সুব্রত মণ্ডল`, save: the read view shows a text equal to
    `'সুব্রত মণ্ডল'.normalize('NFC')` (compare the code points). The date of birth is
    `formatDate` of `@prb/ui` with `bn` (Bengali digits; no Latin digit in it).
    `WBPRB26R0000001` and `XXXX XXXX 2346` are on the page with Latin digits. In the address
    form: the district options contain `নদিয়া` and `পশ্চিম বর্ধমান`; the police station select
    shows `আসানসোল (উত্তর)`.
  - `a11y.spec.ts`:
    `test('TC-R1-12-74 the profile pages have no axe violation and fit 320 px', ...)`: with
    `axeViolations` and `setDisplayCookies` of `e2e/helpers.ts`: for each theme `light`, `dark`,
    `contrast`: `/profile`, `/bn/profile`, the 5 edit forms, and the address form with the 2
    errors of TC-R1-12-68: `toEqual([])`. At `V320` with the text size `120`:
    `document.documentElement.scrollWidth` is 320 or less; no element with text has
    `scrollWidth > clientWidth` with `overflow` `hidden` (the check of TC-R1-38-76; use its
    helper).
  - `full-flow.spec.ts`:
    `test('TC-R1-12-76 a new account fills the whole profile through the screens', ...)`: `A3`
    with `registerAccount`; log in; through the screens only: the personal details, the Aadhaar
    (`2341 2341 2346`), the address (`ADDR1`, `No`, `ADDR2`), the education (`EDU1`) and the
    languages (`LANG1`); reload `/profile`: `5 of 5 sections complete`, each section with its
    values, `XXXX XXXX 2346`. The `action` values of the `audit_event` rows of `A3` after
    `account.register` are exactly `['profile.personal_update', 'profile.aadhaar_set',
'profile.address_update', 'profile.education_update', 'profile.languages_update']`.
    `world.checkChain()` gives no break.
- [ ] **Step 2: Run.** `pnpm --filter portal build && pnpm --filter portal exec playwright test --project=profile e2e/profile/aadhaar-form.spec.ts e2e/profile/bengali.spec.ts e2e/profile/a11y.spec.ts e2e/profile/full-flow.spec.ts`
      Expected: FAIL: the link `Change` opens no form (TC-R1-12-71, TC-R1-12-74, TC-R1-12-76).
      TC-R1-12-70 can pass at once (it uses the code of Tasks 15 to 17): then it is a guard test;
      do 1 change that must make it fail (for example show `nameEn` for `bn`), see the failure,
      undo it, and write the result in the pull request text.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-70, TC-R1-12-71, TC-R1-12-74, TC-R1-12-76"`
- [ ] **Step 4: Write the code and the documents.** `README.md`: the portal setting
      `CANDIDATE_API_URL`, the rule that the CDN or the ingress sends `/candidate/v1/*` of the
      portal origin to the candidate group, and how to run the profile e2e tests.
- [ ] **Step 5: Run the full gate commands.**

  ```sh
  pnpm install --frozen-lockfile
  pnpm lint && pnpm typecheck && pnpm format:check
  pnpm test:ci
  pnpm --filter portal --filter console --filter ui-gallery test:e2e
  pnpm --filter otp test:timing:ci && pnpm --filter api test:timing:ci && pnpm --filter worker test:timing:ci
  ```

  Expected: PASS. Line coverage of `packages/profile`, `packages/db`, `packages/http`, `apps/api`
  and `packages/ui` is 80 % or more.

- [ ] **Step 6: Commit.** `git commit -m "feat(portal): Aadhaar form, Bengali profile and full flow"`

---

## Migration number

The file has the placeholder name `packages/db/migrations/central/0008_candidate_profile.sql`.
The name obeys `MIGRATION_NAME_PATTERN` (`^[0-9]{4}_[a-z0-9_]+$`), sorts after each `00NN` file of
the parallel items (R1-10 and R1-07 each add a central file), and sorts before the `9xxx` files of
the tests. The lead agent takes the next free central number at the final merge.

The rename (example: to `0010_candidate_profile`):

```sh
git mv packages/db/migrations/central/0008_candidate_profile.sql packages/db/migrations/central/0010_candidate_profile.sql
git grep -l '0008_candidate_profile' | xargs sed -i 's/0008_candidate_profile/0010_candidate_profile/g'
pnpm --filter @prb/db test && pnpm --filter @prb/audit test && pnpm --filter @prb/summary test && pnpm --filter @prb/test-world test && pnpm --filter @prb/repo-tests test && pnpm --filter api test
```

The files that name the migration: `packages/db/src/audit-triggers.ts`
(`CANDIDATE_PROFILE_MIGRATION`; each other source file uses the constant), and the tests that
have the list of the central files: `packages/audit/test/anchor-migration.test.ts`,
`packages/db/test/audit-default-rights.test.ts`, `candidate-account.test.ts`,
`delete-guard-runner.test.ts`, `notification-log.test.ts`, `summary-migrate.test.ts`,
`audit-redaction.test.ts`, `audit-redaction.unit.test.ts`, `candidate-profile.test.ts`,
`packages/summary/test/rebuild.test.ts`, `packages/test-world/src/support.test.ts`,
`packages/repo-tests/src/audit-files.test.ts`, and `README.md`. The rename changes no function
body, so the digest does not change. The new name must sort after each central file that is
already applied in a database (the runner gives `migration_order` if not). No database has the
file `0800` applied before the merge, except test containers. At the merge the file took the number `0008` (main had 0001 to 0007).

## Redaction list design (TC-R1-12-11)

The smallest safe design is: 1 list of `(migration file, columns, digest)` in the code; the newest
applied file with a list gives the digest; only the new central file sets the new body; the drive
databases keep the body of `0006_audit_redaction`.

- **Why no drive file.** No drive table has an Aadhaar column in this item, and the trigger
  function writes a marker only for a `(table, column)` pair that is there. A drive file would add
  a file to `packages/db/migrations/drive` and to the drive lists of the tests, which the parallel
  item R1-10 changes. When R1-16 puts an Aadhaar value in a drive table, R1-16 adds a drive file
  and 1 more item to the list.
- **Why it is safe.** The check is not weaker: a central database with the new file applied
  accepts only the new digest (TC-R1-12-11 (c)); a database with only `0006` applied accepts only
  the digest of `0006` (TC-R1-12-11 (a), (d)). The runner takes the applied names from its own
  history read and its own run, not from a function or a table that a migration file can change.
  A unit test pins that no drive file has the name of the central list file.
- **The consequence.** The function body of the central database and of a drive database is not
  the same text after this item. TC-R1-06-10 (a) and TC-R1-42-68 change for this (below).

## Tests of other items that change

| Test case                                                                               | File                                                                       | Change                                                                                                                                                                                                                                                                                                                                                           | Cause                    | Task    |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------- |
| TC-R1-06-10                                                                             | `packages/db/test/audit-redaction.unit.test.ts`, `audit-redaction.test.ts` | The list has 2 pairs. The file text check is for each item of `REDACTION_LISTS`: central `0006` and drive `0006` have the body of list 1; the R1-12 file has the body of list 2. Step (b) removes `candidate_profile.aadhaar_ciphertext` or `candidate_account.password_hash` from the body of a migrated central database: each gives `redaction_list_changed`. | Redaction of Aadhaar     | 4       |
| TC-R1-42-68                                                                             | `packages/repo-tests/src/audit-files.test.ts`                              | The query text of the runner has a parameter in place of the digest. The test puts each digest of `REDACTION_LISTS` in that place and compares with the body of `audit_trigger_problems()` in the file of that list. The count of digests in the source is the length of `REDACTION_LISTS`.                                                                      | Digest as a parameter    | 4       |
| Tests with the list of the central migration files                                      | See "Migration number"                                                     | The list gets `0008_candidate_profile`.                                                                                                                                                                                                                                                                                                                          | New file                 | 4       |
| TC-R1-06-03                                                                             | `apps/api/test/config.test.ts`                                             | (a) the expected settings object has `aadhaarKeys` (compare `toJSON()`). (order) the list of names ends with `AADHAAR_ENC_KEYS`, `AADHAAR_ENC_ACTIVE_KEY_ID`. (names) the text "no setting starts with `AADHAAR`" changes: only the candidate group reads the 2 names, and the admin group reads none.                                                           | Owner decision 2         | 6       |
| TC-R1-06-04                                                                             | `packages/repo-tests/src/env-example.test.ts`                              | Before `loadApiConfig` of the parsed `.env.example`, the test adds the 2 key settings made at run time (the file has them only as comment lines).                                                                                                                                                                                                                | Owner decision 2         | 6       |
| TC-R1-05-78                                                                             | `packages/repo-tests/src/env-example.test.ts`                              | No change of the sorted list of names: the 2 names are only in comment lines, and the test reads the active lines. See "Notes for the lead agent" point 2.                                                                                                                                                                                                       | TC-R1-12-01              | 6       |
| `account-env` test                                                                      | `packages/testing/test/account-env.test.ts`                                | The 2 new names; each key text is new at each call.                                                                                                                                                                                                                                                                                                              | `S2`                     | 6       |
| TC-R1-06-127                                                                            | `packages/repo-tests/src/build-order.test.ts` (no text change)             | `@prb/repo-tests` gets the dependency `@prb/profile`, because `apps/api/src/config.ts` imports it.                                                                                                                                                                                                                                                               | Key ring in the settings | 6       |
| TC-R1-06-87 and each test that reads "each error body has only `error` and `requestId`" | `apps/api/test/account-routes.test.ts`, `packages/http/test/http.test.ts`  | The body of `profile_invalid` also has `fields`. Each other error body stays exactly `{ error, requestId }`.                                                                                                                                                                                                                                                     | Field errors             | 7       |
| TC-R1-06-58                                                                             | `apps/api/test/account-routes.test.ts`                                     | `ALL_ROUTES` gets 9 routes (18 + 9 = 27): 3 in Task 8, 1 in Task 9, 1 in each of Tasks 10, 11, 13, and 2 in Task 12. The text "No route has `aadhaar` in its path" changes: only `PUT /candidate/v1/profile/aadhaar` has it, and it is not public. The list of `@Public()` routes does not change.                                                               | Routes of R1-12          | 8 to 13 |
| TC-R1-38-89 (portal)                                                                    | `apps/portal/test/ui-boundary.test.ts`                                     | The text `fetch(` is allowed only in `apps/portal/lib/candidate-api.server.ts` and `apps/portal/lib/candidate-api.client.ts`. Each other source file still must not have it.                                                                                                                                                                                     | The portal calls the API | 15, 16  |

## Changes outside the item's own files

The item's own files are `packages/profile/**`, `apps/api/src/profile/**`,
`apps/api/src/masters/**`, `apps/portal/app/profile/**`, `apps/portal/app/bn/profile/**`,
`apps/portal/components/profile/**`, `apps/portal/lib/**`, `apps/portal/e2e/profile/**`, the new
test files, and the new migration file. Each other change is small and is in this list.

| File                                                                                                                                                                                                    | Change                                                                                      | Task           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------- |
| `packages/accounts/package.json`                                                                                                                                                                        | The entry `./name` (no source change).                                                      | 2              |
| `packages/db/src/audit-triggers.ts`, `packages/db/src/migration-runner.ts`                                                                                                                              | The list of redaction lists; the fifth argument of `ensureAuditTriggers`.                   | 4              |
| `packages/db/test/*`, `packages/audit/test/anchor-migration.test.ts`, `packages/summary/test/rebuild.test.ts`, `packages/test-world/src/support.test.ts`, `packages/repo-tests/src/audit-files.test.ts` | The name of the new file in the lists; TC-R1-06-10; TC-R1-42-68.                            | 4              |
| `apps/api/src/config.ts`                                                                                                                                                                                | `aadhaarKeys` and 2 names at the end of the list.                                           | 6              |
| `packages/testing/src/account-env.ts`                                                                                                                                                                   | 2 settings.                                                                                 | 6              |
| `packages/repo-tests/package.json`, `packages/repo-tests/src/env-example.test.ts`                                                                                                                       | 1 dependency; TC-R1-06-04.                                                                  | 6              |
| `.env.example`, `README.md`                                                                                                                                                                             | 2 comment lines; new sections.                                                              | 6, 14, 18      |
| `packages/http/src/error.filter.ts`                                                                                                                                                                     | 3 codes and `fields`.                                                                       | 7              |
| `apps/api/src/common/login.guard.ts`                                                                                                                                                                    | The `Origin` check first (planner decision P8).                                             | 7              |
| `apps/api/src/app.factory.ts`                                                                                                                                                                           | 1 constant and 1 line for the body limit of the candidate group.                            | 7              |
| `apps/api/src/groups.ts`                                                                                                                                                                                | 2 names at the end of `GROUP_MODULES.candidate` (1 line each). No change of the admin list. | 8, 9           |
| `apps/api/package.json`                                                                                                                                                                                 | The dependency `@prb/profile`; the entry `./app`.                                           | 6, 15          |
| `apps/api/test/account-world.ts`, `account-routes.test.ts`, `config.test.ts`                                                                                                                            | The reset of the profile rows; TC-R1-06-58; TC-R1-06-03.                                    | 6, 8 to 13     |
| `packages/ui/i18n/en.json`, `bn.json`, `packages/ui/src/form/SelectField.tsx` (and `TextField.tsx` only if needed)                                                                                      | New keys; optional properties.                                                              | 15 to 18       |
| `apps/portal/package.json`, `playwright.config.ts`, `proxy.ts`, `test/ui-boundary.test.ts`                                                                                                              | Dependencies; the project `profile`; `no-store`; TC-R1-38-89.                               | 15             |
| `pnpm-lock.yaml`                                                                                                                                                                                        | By `pnpm install`.                                                                          | 1, 2, 5, 6, 15 |
| `ROADMAP.md`                                                                                                                                                                                            | The row R1-12 (the lead agent).                                                             | none           |

Not touched: `packages/drives`, `packages/drive-config`, the admin group of `apps/api`, each drive
migration file, `packages/config`, the lists of tables and migrations of `packages/test-world`
except the 1 name in `support.test.ts`. If `packages/test-world` has a list of the tables of the
central database (for example for `stateA`), the implementer of Task 4 adds the 4 table names
there and tells the lead agent.

## CI and documents

- `.github/workflows/ci.yml`: the step "e2e (Playwright)" already runs
  `pnpm --filter portal --filter console --filter ui-gallery test:e2e`. The profile project needs
  Docker in that job (Testcontainers) and the build of `api` and `otp` before it. The implementer
  of Task 15 checks that the Turborepo task `test:e2e` of `portal` builds its `devDependencies`
  first. If the job has no Docker, tell the lead agent (the change of the workflow file is a
  shared change).
- `README.md`: the sections of Tasks 6, 14 and 18.

## Notes for the lead agent

1. **Library facts that the planner did not check.** The Context7 tools did not load in the
   planning session. These points come from memory and each has a probe step and a second way in
   its task: (a) `app.useBodyParser('json', { limit })` of NestJS (Task 7 step 4); (b) Chromium
   keeps a `Secure` cookie with the prefix `__Host-` on `http://localhost` (Task 15 step 1); (c)
   the global `ValidationPipe` does not check a parameter `@Body() body: unknown` (Task 10: the
   tests TC-R1-12-33 (h) and TC-R1-12-35 show it; if the pipe refuses the body, give the
   parameter its own pipe that calls the `parse...Form` function); (d) Next.js 16 keeps the
   header `Cache-Control: no-store` that `proxy.ts` sets on a dynamic page (TC-R1-12-72 (b)
   checks that the header contains `no-store`).
2. **The test-case file and this plan differ in these proposals.** The test designer must change
   the test-case file (the planner writes only the plan file):
   - the loader is a command of `@prb/profile`, not of the database CLI (planner decision P3);
   - `M0` is `packages/profile/test/fixtures/masters-test.json`, and the loader tests are in
     `packages/profile/test` (P4);
   - the migration name is the placeholder `0008_candidate_profile`, not `0008_candidate_profile`
     (P5);
   - the table "tests that change" says that the sorted list of names of TC-R1-05-78 gets the 2
     key names. TC-R1-12-01 says that the 2 names are only in comment lines. Both cannot be
     true. This plan follows TC-R1-12-01: TC-R1-05-78 does not change, and TC-R1-06-04 gets the
     keys at run time;
   - TC-R1-12-08 runs in `packages/db` with a row made by SQL, not with `FULL(A1)`;
   - more tests of other items change than the 4 rows of the test-case file (see "Tests of other
     items that change": TC-R1-06-03, TC-R1-06-04, TC-R1-06-127, TC-R1-42-68, TC-R1-38-89, the
     migration name lists).
3. **TC-R1-12-68 (b) and the text of `@prb/ui`.** The test case expects the title
   `There is 1 problem`. `ErrorSummary` of R1-38 shows `There is a problem` for 1 error
   (`errsum.one` of `en.json`). This plan keeps the R1-38 text and the test reads the title from
   `en.json`. The lead agent decides with the test designer: change the test case, or change
   `errsum.one` (this changes R1-38 tests and the UX mockup texts).
4. **`LoginGuard` order (planner decision P8).** TC-R1-12-36 (e) needs `403` for a change with no
   cookie and a wrong `Origin`. Today the guard gives `401` for it on a route with a session. The
   plan moves the `Origin` check to the front for the candidate group. The planner found no R1-06
   test that pins the old order, but did not run the suite. Task 7 step 5 reports a failing R1-06
   test in place of a change of it.
5. **Body limit (planner decision P7).** The limit of 16384 bytes applies to each JSON body of
   the candidate group. A later item with a larger body (for example the application form) must
   raise the limit for its routes.
6. **The contact section has no `Change` action** (question Q9: no screen for the R1-06
   contact-change flow yet). p08 shows `Change` there. The plan shows the 2 values as text only.
7. **The log-in page does not exist** (question Q9). TC-R1-12-72 checks the redirect URL
   `/log-in?returnTo=%2Fprofile`, which gives `404` until an item builds the page.
8. **The SHA-256 digest of the new function body** is not in this plan. The implementer of Task 4
   calculates it with `auditFunctionDigest`, and a unit test pins it.
9. **Advisory lock number.** The plan used `(7265, 1)` for the masters (the runner uses `7262`,
   the audit jobs `7263`, the summary `7264`). The parallel item R1-07 (staff accounts) uses
   `(7265, 1)`, so the implementation uses `(7266, 1)`. Check again at the merge.
10. **Guard tests.** In Task 14, 5 test cases (TC-R1-12-26, -37, -61, -62, -63) and in Task 18,
    TC-R1-12-70 check code of earlier tasks and can pass at once. The plan asks for 1 mutation
    for each and the result in the pull request (the way of R1-06 Task 16).
11. **The portal server calls the candidate group** with the session cookie only. It sends no
    `X-Forwarded-For`, so `req.ip` of these `GET` requests is the address of the portal. The
    `PUT` requests come from the browser through the CDN and have the client address. If the
    owner wants the client address on the page reads too, a later change adds a trusted header.

## Design conflicts

None. No decision of the design changes. The open points are proposals of the test-case file
(questions Q1 to Q12, not decided) and the notes for the lead agent above.
