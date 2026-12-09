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

> Superseded in part 2026-12-09: see Part 2 (89 cases).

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

> Superseded in part 2026-12-09: see Part 2, "Owner decisions of 2026-12-09".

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

> Superseded in part 2026-12-09: see Part 2, P23, Tasks 34 and 35.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 22 and 25.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 19, 20 and 21.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 23, 24, 26 and 28.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 28 and 29.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 27 and 34.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 26 and 32.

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

> Superseded in part 2026-12-09: see Part 2, Task 35.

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

> Superseded in part 2026-12-09: see Part 2, Task 34.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 38 and 40.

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

> Superseded in part 2026-12-09: see Part 2, Tasks 38 and 39.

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

> Superseded in part 2026-12-09: see Part 2, Task 41.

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

---

# Part 2: Owner review 2026-12-09 (Tasks 19 to 42)

The owner reviewed the built item on 2026-12-09 (draft pull request #37, branch
`claude/r1-12-candidate-profile`) and asked for changes. The test designer changed the test-case
file first: it has 89 cases now (TC-R1-12-01 to TC-R1-12-89). Section M (TC-R1-12-77 to
TC-R1-12-89) is new. 29 earlier cases have the mark "Changed 2026-12-09".

Part 2 does not change the text of Tasks 1 to 18. Those tasks are built. Where Part 1 and Part 2
do not agree, Part 2 is correct. The row of a test case in the test-case file is the source of each
test: its Given, When and Then. Part 2 gives the task, the file, the test name and the minimum
assertions.

Part 2 is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

## Owner decisions of 2026-12-09 (fixed)

Do not take these back to the owner. They replace the table "Open questions (not decided)" of
Part 1. Only Q9 has work in another item (R1-44).

| Question | Answer of the owner                                                              |
| -------- | -------------------------------------------------------------------------------- |
| Q1       | A. The name and the date of birth are read only in the profile.                  |
| Q2       | `category`: `UR`, `SC`, `ST`, `OBC`, `EWS`. 1 OBC. No `OBC-A`, no `OBC-B`.       |
| Q3       | A. The Board gives the education and language lists later.                       |
| Q4       | A. First digit 2 to 9. No Bengali digits. No uniqueness rule now.                |
| Q5       | A state master. West Bengal: district and police station masters. Another state: |
|          | free-text district name and police station name. PIN code 6 digits.              |
| Q6       | B. No subdivision select. The subdivision comes from the police station.         |
| Q7       | Keep the JSON loader and the made-up fixture. The README gives the file format.  |
| Q8       | A. A row that is not in a new file gives `master_row_missing`.                   |
| Q9       | The item R1-44 builds the log-in screen. `/log-in` has no page until then.       |
| Q10      | A. 1 version for the whole profile.                                              |
| Q11      | B. A stored Aadhaar number that does not decrypt never gives `500`.              |
| Q12      | The last 4 digits for staff are decided in R1-25.                                |
| Q13      | A. The Bengali label of `transgender` is `রূপান্তরকামী`.                           |

The real masters come later, in a different pull request of the lead session. No task of this plan
adds a real master row. No task copies data from the legacy system. The only real name in the
fixture is the row `WB` ("West Bengal").

## Superseded text of Part 1

| Part 1 text                                                       | Replaced by          |
| ----------------------------------------------------------------- | -------------------- |
| Header: "76 cases"; the goal words "district, subdivision and     | This part (89 cases) |
| police station from masters"; "the 3 master tables"               |                      |
| Table "Open questions (not decided)", rows Q1 to Q12              | The table above      |
| P10: "decryption of the stored Aadhaar (`500` on failure)"        | P23; Tasks 34, 35    |
| P12: "the 7 keys of `ADDRESS`"                                    | P20; Task 27         |
| Global Constraints: "the 4 tables"                                | 5 tables (Task 20)   |
| Task 2: `CATEGORIES` with `OBC-A`, `OBC-B`                        | Task 22              |
| Task 2: `AddressValues` with `subdivisionCode`; the address rules | Task 25              |
| Task 2: the free-text rule (no rule for a lone surrogate)         | Task 22              |
| Task 4: the columns and checks of `candidate_profile`; 3 masters  | Tasks 19, 20, 21     |
| Task 5: the file with 3 keys; `M0` with 15 rows; the counts       | Tasks 23, 24         |
| Task 5: `listSubdivisions`, `listPoliceStations`                  | Tasks 26, 28         |
| Task 8: the 2 routes with `subdivisions` in the path              | Tasks 28, 29         |
| Task 9: `AddressMasters`, `AddressView`, `aadhaarLast4`           | Tasks 27, 34         |
| Task 10: step 3 ("the decryption of a stored Aadhaar")            | Tasks 34, 35         |
| Task 11: `checkAddressMasters` with 3 codes; TC-R1-12-44, -45     | Tasks 26, 32         |
| Task 13: `saveAadhaar` ("the decrypted stored number")            | Task 35              |
| Task 14: "a missing key gives 500"; "gives 500 and no digit"      | Task 34              |
| Task 15: the keys `profile.category.OBC-A`, `.OBC-B`;             | Tasks 38, 40         |
| `addressLine`; the Aadhaar row                                    |                      |
| Task 17: the 3 selects with `Subdivision`; the subdivision texts  | Tasks 38, 39         |
| Task 18: TC-R1-12-70, TC-R1-12-76 (the address steps)             | Task 41              |
| "Tests of other items that change": TC-R1-06-58                   | Part 2 table (below) |

## Planner decisions of Part 2

The owner did not state these points. The lead agent can change one. Then the lead agent tells the
test designer.

| No. | Decision                                                                                  |
| --- | ----------------------------------------------------------------------------------------- |
| P19 | The write statement of an address takes the subdivision from the police station row       |
|     | (a fixed subquery). No TypeScript value holds the subdivision code of a body.             |
| P20 | `AddressInput` (the body) and `AddressValues` (after the rules) have the 9 keys of        |
|     | `ADDRESS`, in the order of the test-case notes. The audit values use these 9 keys.        |
| P21 | When `stateCode` is `null`, the rules give `required` on `stateCode` and do not check     |
|     | `districtCode`, `districtName`, `policeStationCode`, `policeStationName`.                 |
| P22 | The master check of a police station: not in the table: `master_unknown`; else the        |
|     | district of its subdivision is not `districtCode`: `master_mismatch`; else the row, its   |
|     | subdivision or its district is inactive: `master_inactive`. The check of the district     |
|     | and the check of the police station are independent (TC-R1-12-44 (f)).                    |
| P23 | 1 `AadhaarReader` for each request. It writes `aadhaar_decrypt_failed` at most 1 time.    |
|     | A removal never decrypts. A request that gives `409` builds no view, so it decrypts       |
|     | only when the section is `aadhaar` with a number (the retry rule).                        |
| P24 | The names of the new checks and foreign keys of `candidate_profile` (Tasks 19 and 21).    |
| P25 | The table `district` gets no state column: all districts are in West Bengal. The          |
|     | `active` value of a district does not depend on the state row.                            |
| P26 | The file check is the exported function `parseMastersFile`. The rule `master_wb_required` |
|     | runs after the row checks of the `states` list.                                           |
| P27 | A master name with a lone surrogate gives `master_name_invalid`. The helper is            |
|     | `hasLoneSurrogate` of `packages/profile/src/rules/text.ts`.                               |
| P28 | Portal: the unreadable Aadhaar row has the actions `Enter it again` and `Remove`, and no  |
|     | `Change`. The address text is `<line>, <police station>, <district>, <state> <PIN>`.      |
| P29 | Portal e2e: the error page test cannot use an unreadable Aadhaar number (it gives `200`   |
|     | now). It revokes `SELECT` on `candidate_profile` from `prb_app` for the test (Task 40).   |
| P30 | The unit parts of TC-R1-12-80 and TC-R1-12-85 are in `packages/repo-tests`.               |
|     | `packages/db` cannot import `@prb/profile` (a cycle).                                     |
| P31 | The Bengali texts of Task 38 are proposals of the planner, except the 3 texts that        |
|     | TC-R1-12-82 gives. A person who reads Bengali must check them before release.             |
| P32 | The change of the key `aadhaar` of the view (`view.ts` of `@prb/profile`) is in Task 34,  |
|     | with the service that uses it. A change in Task 27 breaks the API tests of Tasks 28 to    |
|     | 33.                                                                                       |
| P33 | TC-R1-12-35 and TC-R1-12-55 changed only in their Source cell. No test changes.           |

**The order of the checks of a `PUT` (replaces P10).** `413`; `Origin` `403`; session `401`; form
`400`; field rules `422`; read of the row; masters `422` (address only); same values: `200`, no
write; version: `409`; then the write in `withAudit`. The decryption of the stored Aadhaar number
is not a check: it never stops a request and never gives `500`.

## Test case → task (Part 2)

"Part" means: the task adds or changes 1 `it` with the ID and a text in brackets. The owner task
has the test of the test-case row.

| Test cases                               | Task | Test files                                                         |
| ---------------------------------------- | ---- | ------------------------------------------------------------------ |
| TC-R1-12-80                              | 19   | `packages/db/test/candidate-profile.test.ts`,                      |
|                                          |      | `packages/repo-tests/src/profile-migration.test.ts`                |
| TC-R1-12-08                              | 20   | `packages/db/test/candidate-profile.test.ts`                       |
| TC-R1-12-07, -09, -85                    | 21   | `packages/db/test/candidate-profile.test.ts`                       |
| Parts of TC-R1-12-64, -82                | 22   | `packages/profile/test/rules.unit.test.ts`                         |
| TC-R1-12-13, -14, -15                    | 23   | `packages/profile/test/masters-loader.test.ts`                     |
| TC-R1-12-86                              | 24   | `packages/profile/test/masters-loader.test.ts`                     |
| TC-R1-12-64; part of TC-R1-12-85         | 25   | `packages/profile/test/rules.unit.test.ts`,                        |
|                                          |      | `packages/repo-tests/src/profile-migration.test.ts`                |
| Parts of TC-R1-12-21, -44, -45, -83, -84 | 26   | `packages/profile/test/masters-check.test.ts`                      |
| Parts of TC-R1-12-25, -42, -84, -87      | 27   | `packages/profile/test/profile-store.test.ts`,                     |
|                                          |      | `profile-view.unit.test.ts`, `profile-changes.unit.test.ts`        |
| TC-R1-12-18, -21, -23                    | 28   | `apps/api/test/masters-routes.test.ts`                             |
| TC-R1-12-22, -29, -83                    | 29   | `apps/api/test/masters-routes.test.ts`, `profile-read.test.ts`     |
| TC-R1-12-30, -34                         | 30   | `apps/api/test/profile-personal.test.ts`                           |
| TC-R1-12-25, -42, -43                    | 31   | `apps/api/test/profile-address.test.ts`, `profile-aadhaar.test.ts` |
| TC-R1-12-44, -45, -87                    | 32   | `apps/api/test/profile-address.test.ts`                            |
| TC-R1-12-84                              | 33   | `apps/api/test/profile-address-state.test.ts`                      |
| TC-R1-12-59, -60                         | 34   | `apps/api/test/profile-keys.test.ts`                               |
| TC-R1-12-77, -78, -79                    | 35   | `apps/api/test/profile-unreadable.test.ts`                         |
| TC-R1-12-61                              | 36   | `apps/api/test/profile-secrets.test.ts`                            |
| TC-R1-12-89                              | 37   | `apps/api/test/profile-surrogate.test.ts`                          |
| TC-R1-12-82                              | 38   | `apps/portal/test/profile-messages.test.ts`                        |
| TC-R1-12-68, -69; part of TC-R1-12-64    | 39   | `apps/portal/e2e/profile/address-form.spec.ts`,                    |
|                                          |      | `apps/portal/test/profile-rules.test.ts`                           |
| TC-R1-12-65, -81                         | 40   | `apps/portal/e2e/profile/read-view.spec.ts`,                       |
|                                          |      | `aadhaar-unreadable.spec.ts`                                       |
| TC-R1-12-70, -76                         | 41   | `apps/portal/e2e/profile/bengali.spec.ts`, `full-flow.spec.ts`     |
| TC-R1-12-88                              | 42   | `packages/repo-tests/src/readme-masters.test.ts`                   |

Owner tasks: 1 + 1 + 3 + 0 + 3 + 1 + 1 + 0 + 0 + 3 + 3 + 2 + 3 + 3 + 1 + 2 + 3 + 1 + 1 + 1 + 2 +
2 + 2 + 1 = 40 test cases: the 13 new cases and 27 changed cases. The other 2 changed cases
(TC-R1-12-35, TC-R1-12-55) have no test change (P33). Each test case that uses `ADDR1` or `ADDR2`
and is not in this table keeps its intent with the new address form: Tasks 31, 32 and 33 change
those tests. No test case goes to "Design conflicts".

## Task order and the state of the build

Do the tasks in sequence, 19 to 42. Each task is 1 pair of commits: `test(red)`, then the code.

```
Database:   19 → 20 → 21
Package:    22 → 23 → 24 → 25 → 26 → 27          (@prb/profile)
API:        28 → 29 → 30 → 31 → 32 → 33 → 34 → 35 → 36 → 37
Portal:     38 → 39 → 40 → 41
Documents:  42 (and the full gate)
```

Tasks 19 to 21 and Task 22 touch different packages and can run in parallel. All other tasks run in
sequence.

Some checks fail between tasks, because a lower layer changes before the layer above it. This is
expected. Each task gives the commands that must pass at its end.

| Check                                              | Fails from | Passes again at the end of |
| -------------------------------------------------- | ---------- | -------------------------- |
| The address and `FULL` tests of `apps/api`         | Task 21    | Task 33                    |
| `pnpm --filter @prb/profile build` (types)         | Task 25    | Task 27                    |
| `pnpm --filter api test` (all files)               | Task 21    | Task 33, then each task    |
| `pnpm --filter portal typecheck`, the portal build | Task 22    | Task 40                    |
| The profile e2e tests of `apps/portal`             | Task 21    | Task 41                    |
| `pnpm lint && pnpm typecheck && pnpm test:ci`      | Task 21    | Task 42                    |

Do not run an API task (28 or later) before Task 27 passes its build command: `apps/api` loads
`@prb/profile` from `dist`.

**Guard tasks.** Tasks 30, 31, 32, 33, 36 and 37 add API tests for code that Tasks 19 to 27 and 35
build. Their new tests fail before the test files change (old values) and can pass at once after
the change. Use the rule of Task 14: write "guard tests" in the commit message; for each test case,
make the 1 change of the product code that the task names, see the failure, undo the change, and
write the result in the pull request text. A test that fails shows a fault: keep it, commit it as
red, then repair the product code.

## Global Constraints (Part 2)

The Global Constraints of Part 1 apply. These points are added or made more exact.

- The migration file stays `packages/db/migrations/central/0008_candidate_profile.sql`. It is not
  on `main`. Change it in place. Add no migration file.
- Do not change a line of the 2 function bodies at the end of the migration file
  (`audit_record_change()` and `audit_trigger_problems()`). Then the redaction list and its digest
  `46b2d02674e98c5a52bc66d19b88dbad1356d8a3ce99115615a61e10133789ee` do not change, and the tests
  that pin the digest (`packages/db/test/audit-redaction.unit.test.ts`, `audit-redaction.test.ts`,
  `packages/repo-tests/src/audit-files.test.ts`) need no change. Run them in Tasks 19 to 21 to show
  it. If a task must change a function body, stop and tell the lead agent.
- Keep the advisory lock `(7266, 1)` of the masters (`MASTERS_LOCK`). The loader takes it first,
  an address save takes it shared.
- Only `packages/profile/src` has SQL for the 5 tables `candidate_profile`, `state`, `district`,
  `subdivision` and `police_station`. Each statement is a fixed `sql` template with parameters.
- Each write of the 5 tables is inside `withAudit`. No code deletes a row of the 5 tables.
- Each error body is exactly `{ "error", "requestId" }`, except `profile_invalid` (also `fields`).
- Log lines: `aadhaar_decrypt_failed` has only `accountId`, `keyId`, `requestId` and the base
  fields of the logger.
- Do not touch `packages/drives`, `packages/drive-config`, the admin group of `apps/api`, a drive
  migration file, or `packages/rules`.
- Test data is made up. Nothing comes from the legacy system.
- Run `pnpm exec prettier --write` on each changed file before the commit.

## Review Focus (Part 2)

No Review Focus line of the build plan has "R1-12" as its owner. Lines 3 and 4 apply as in Part 1.

- **Line 3 (a change with direct SQL is in the audit log).** Test steps: Task 19 (TC-R1-12-80 (d),
  (i), (m)), Task 21 (TC-R1-12-85 (a), (e), (l); TC-R1-12-09 (i)), Task 34 (TC-R1-12-60: the SQL
  changes wrote `audit_change` rows with the marker only).
- **Line 4 (Bengali text in forms).** Test steps: Task 24 (TC-R1-12-86 (a)), Task 29 (TC-R1-12-83),
  Task 33 (TC-R1-12-84 (h)), Task 38 (TC-R1-12-82), Task 40 (TC-R1-12-81 (c)), Task 41
  (TC-R1-12-70).

## Conventions of the tests (Part 2)

These values replace the values of Part 1. They come from the test-case file.

- `M0`: `packages/profile/test/fixtures/masters-test.json` with 4 lists: 4 states, 3 districts, 5
  subdivisions, 7 police stations: 19 rows. The states: `WB` "West Bengal" "পশ্চিমবঙ্গ" (active);
  `TST1` "Test State One" "পরীক্ষা রাজ্য এক" (active); `TUT1` "Test Union Territory" "পরীক্ষা
  কেন্দ্রশাসিত অঞ্চল" (active); `TST9` "Closed State" "বন্ধ রাজ্য" (inactive).
- `PERS1`: `category` is `OBC`.
- `ADDR1`:
  `{ stateCode: 'WB', line: '12/3 Station Road, Ushagram', districtCode: 'TD1', districtName: null, policeStationCode: 'TP111', policeStationName: null, postOffice: 'Ushagram', pinCode: '713303', railwayStation: 'Asansol Junction' }`.
- `ADDR2`: the same form with `WB`, `১২ স্টেশন রোড, কৃষ্ণনগর`, `TD2`, `TP211`, `Krishnanagar`,
  `741101`, `Krishnanagar City Junction`.
- `ADDR3`:
  `{ stateCode: 'TST1', line: '45 Lake View Road', districtCode: null, districtName: 'Sample District', policeStationCode: null, policeStationName: 'Sample Town', postOffice: 'Sample Town', pinCode: '560001', railwayStation: 'Sample Town Halt' }`.
- `BAD(k9)`, `BAD(bit)`, `BAD(copy)`: the helper `bad(world, kind, accountId, fromAccountId?)` of
  `apps/api/test/profile-bad.ts` (Task 34). It runs as `prb_migrator` in 1 transaction with
  `prb.actor_id` `dba-test` and `prb.reason` `test`. `k9`: `aadhaar_key_id = 'k9'`. `bit`:
  `aadhaar_ciphertext = set_byte(aadhaar_ciphertext, 20, get_byte(aadhaar_ciphertext, 20) # 1)`.
  `copy`: the 2 Aadhaar columns of the row of `fromAccountId`. The version does not change.
- "The base fields of the logger": `baseFieldNames(c)` of `apps/api/test/profile-world.ts`.

---

## Task 19: Database checks of the Aadhaar columns

**Depends on:** nothing. **Test case:** TC-R1-12-80.

**Files:**

- Modify: `packages/db/migrations/central/0008_candidate_profile.sql`
- Modify (tests): `packages/db/test/candidate-profile.test.ts`
- Create (tests): `packages/repo-tests/src/profile-migration.test.ts`

**Interfaces (exact):** 2 new constraints of `candidate_profile`, after
`candidate_profile_aadhaar_check`:

```sql
constraint candidate_profile_aadhaar_length_check
  check (aadhaar_ciphertext is null or octet_length(aadhaar_ciphertext) = 40),
constraint candidate_profile_aadhaar_key_id_check
  check (aadhaar_key_id is null or aadhaar_key_id ~ '^[a-z0-9]{1,16}$'),
```

The pattern is the text of `AADHAAR_KEY_ID_PATTERN` (`packages/profile/src/aadhaar/key-ring.ts`).
The length is `AADHAAR_CIPHERTEXT_BYTES` (`crypto.ts`).

- [ ] **Step 1: Write the failing tests.**
  - `packages/db/test/candidate-profile.test.ts`:
    `it('TC-R1-12-80 the database refuses a wrong length and a wrong key ID', ...)`: `prepare(a1)`
    and 1 row of `validRow` for `u1` with 40 random bytes and `k2`. Each case is 1 `UPDATE` of
    this row in `asMigrator`, from the start state: (a) 39 bytes; (b) 41 bytes; (c) 0 bytes
    (`''::bytea`); (d) 40 other bytes; (e) `K2`; (f) `k-2`; (g) `k_2`; (h) `abcdefghijklmnopq`;
    (i) `abcdefghijklmnop`; (j) `''`; (k) `'k2 '`; (l) `aadhaar_ciphertext = null`; (m) both
    columns null; (n) `aadhaar_key_id = null`. (d), (i), (m): `rowCount` 1 and 1 new
    `audit_change` row with `operation` `UPDATE` and `db_user` `prb_migrator`. Each other case:
    `sqlState` `23514`, and the field `constraint` of the error is: (a), (b), (c)
    `candidate_profile_aadhaar_length_check`; (e), (f), (g), (h), (j), (k)
    `candidate_profile_aadhaar_key_id_check`; (l), (n) `candidate_profile_aadhaar_check`. After
    each refused case, the JSON of the row and the audit counts are the same as before.
  - `packages/repo-tests/src/profile-migration.test.ts`:
    `it('TC-R1-12-80 (unit) the checks of the file use the values of @prb/profile', ...)`: read
    the migration file. Exactly 1 match of `/aadhaar_key_id ~ '([^']+)'/`; its group is equal to
    `AADHAAR_KEY_ID_PATTERN.source` and to `^[a-z0-9]{1,16}$`. Exactly 1 match of
    `/octet_length\(aadhaar_ciphertext\) = ([0-9]+)/`; its number is `AADHAAR_CIPHERTEXT_BYTES`
    and 40. The file still has the text `(aadhaar_ciphertext is null) = (aadhaar_key_id is null)`.
- [ ] **Step 2: Run.**
      `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts; pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts`
      Expected: FAIL: (a) changes 1 row (no check); the file has no `octet_length`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-80"`
- [ ] **Step 4: Write the code.** The 2 constraints. Change the comment at the top of the file.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts test/audit-redaction.unit.test.ts test/audit-redaction.test.ts && pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts src/audit-files.test.ts && pnpm --filter api exec vitest run test/profile-aadhaar.test.ts test/profile-keys.test.ts`
      Expected: PASS. If an API test writes bytes of another length or another key ID form by
      SQL, change that test value to 40 bytes and a key ID of the pattern.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): length and key ID checks of the Aadhaar columns"`

## Task 20: The table `state`

**Depends on:** Task 19 (the same file). **Test case:** TC-R1-12-08.

**Files:**

- Modify: `packages/db/migrations/central/0008_candidate_profile.sql`
- Modify (tests): `packages/db/test/candidate-profile.test.ts`,
  `packages/db/test/audit-triggers.test.ts`, `packages/db/test/delete-guard-refusal.test.ts`,
  `packages/audit/test/with-audit.test.ts`

**Interfaces (exact):** before `create table district`:

```sql
create table state (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint state_pkey primary key (code),
  constraint state_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint state_name_en_check check (char_length(name_en) between 1 and 100),
  constraint state_name_bn_check check (char_length(name_bn) between 1 and 100)
);
```

Rights: add `state` to the `revoke all` list, and
`grant select on state, district, subdivision, police_station to prb_app, prb_read;`. No right for
`prb_otp_dir`. No `INSERT`, `UPDATE`, `DELETE` or `TRUNCATE` right for `prb_app`. The file adds no
trigger: the runner adds `audit_row` (argument `code`), `audit_truncate` and `audit_delete_guard`.

- [ ] **Step 1: Write the failing tests.** `packages/db/test/candidate-profile.test.ts`:
  - `TABLES` is `['state', 'district', 'subdivision', 'police_station', 'candidate_profile']`. A
    new list `STATES` with the 4 rows of `M0`. `seedMasters` inserts the states first.
  - `it('TC-R1-12-08 the logins have only the rights they need', ...)`: as `prb_app`: `insert`,
    `update` and `delete` on each of the 4 master tables, `delete from candidate_profile`,
    `truncate candidate_profile`, `update candidate_profile set account_id = ...`: each `42501`;
    `select` on each of the 5 tables passes. As `prb_read`: `select *` and
    `select aadhaar_ciphertext` from `candidate_profile`: `42501`;
    `select father_name, aadhaar_key_id`: 1 row; `select code from state`: 4 rows. As
    `prb_otp_dir`: `select` on each of the 5 tables: `42501`. The JSON of the row and the audit
    counts are the same after the refused statements.
  - The lists of the central tables in the tests of other items (find each with a search for
    `police_station`): `audit-triggers.test.ts` (`KEYS` gets `state: ['code']`; the list `data`
    gets `'state'` before `'district'`; the sorted list `all` gets `'state'` after
    `'schema_migration'`); `delete-guard-refusal.test.ts` (the sorted list gets `'state'` after
    `'schema_migration'`); `packages/audit/test/with-audit.test.ts` (`state: ['SELECT']` for
    `prb_app` and for `prb_read`; the comment says "the 4 master tables").
- [ ] **Step 2: Run.** `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts`
      Expected: FAIL, the relation `state` does not exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-08"`
- [ ] **Step 4: Write the code.** The table and the rights. Change the comments of the file: 4
      master tables, 5 tables.
- [ ] **Step 5: Run.** `pnpm --filter @prb/db test && pnpm --filter @prb/audit test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): state master table"`

## Task 21: Address columns with the state, and their checks

**Depends on:** Task 20. **Test cases:** TC-R1-12-07, TC-R1-12-09, TC-R1-12-85.

**Files:**

- Modify: `packages/db/migrations/central/0008_candidate_profile.sql`
- Modify (tests): `packages/db/test/candidate-profile.test.ts`

**Interfaces (exact):** the address columns of `candidate_profile`, all `text`, in this order:
`perm_state_code`, `perm_line`, `perm_district_code`, `perm_district_name`,
`perm_subdivision_code`, `perm_police_station_code`, `perm_police_station_name`,
`perm_post_office`, `perm_pin_code`, `perm_railway_station`; then `comm_same_as_perm boolean`; then
the same 10 columns with the prefix `comm_`. The constraints of the permanent address (they
replace `candidate_profile_perm_check` of today):

```sql
constraint candidate_profile_perm_check
  check (num_nonnulls(perm_state_code, perm_line, perm_post_office, perm_pin_code,
    perm_railway_station) in (0, 5)),
constraint candidate_profile_perm_no_state_check
  check (perm_state_code is not null or num_nonnulls(perm_district_code, perm_district_name,
    perm_subdivision_code, perm_police_station_code, perm_police_station_name) = 0),
constraint candidate_profile_perm_wb_check
  check (perm_state_code is distinct from 'WB' or (num_nonnulls(perm_district_code,
    perm_subdivision_code, perm_police_station_code) = 3 and num_nonnulls(perm_district_name,
    perm_police_station_name) = 0)),
constraint candidate_profile_perm_other_state_check
  check (perm_state_code is null or perm_state_code = 'WB' or (num_nonnulls(perm_district_code,
    perm_subdivision_code, perm_police_station_code) = 0 and num_nonnulls(perm_district_name,
    perm_police_station_name) = 2)),
constraint candidate_profile_perm_district_name_check
  check (char_length(perm_district_name) between 1 and 100),
constraint candidate_profile_perm_police_station_name_check
  check (char_length(perm_police_station_name) between 1 and 100),
constraint candidate_profile_perm_pin_code_check check (perm_pin_code ~ '^[1-9][0-9]{5}$'),
constraint candidate_profile_perm_state_fkey
  foreign key (perm_state_code) references state (code),
```

The foreign keys `candidate_profile_perm_subdivision_fkey` and
`candidate_profile_perm_police_station_fkey` stay as they are.

The address for communication:

- `candidate_profile_comm_same_check`: `comm_same_as_perm is not true or num_nonnulls(<the 10
comm columns>) = 0`.
- `candidate_profile_comm_none_check`: the same with `is not null`.
- `candidate_profile_comm_other_check`: `comm_same_as_perm is not false or
num_nonnulls(comm_state_code, comm_line, comm_post_office, comm_pin_code, comm_railway_station)
= 5`.
- `candidate_profile_comm_wb_check`, `candidate_profile_comm_other_state_check`,
  `candidate_profile_comm_district_name_check`, `candidate_profile_comm_police_station_name_check`,
  `candidate_profile_comm_pin_code_check`, `candidate_profile_comm_state_fkey`: the text of the
  `perm` constraint with the prefix `comm_`.
- The 2 foreign keys `candidate_profile_comm_subdivision_fkey` and
  `candidate_profile_comm_police_station_fkey` stay.

Rights: add the 6 new columns (`perm_state_code`, `perm_district_name`,
`perm_police_station_name` and the 3 `comm_` columns) to the `update (...)` grant of `prb_app` and
to the `select (...)` grant of `prb_read`.

The text `'WB'` is in exactly 4 places of the file (2 for `perm`, 2 for `comm`). Task 25 adds the
unit test that compares it with `WEST_BENGAL_STATE_CODE`.

- [ ] **Step 1: Write the failing tests.** `packages/db/test/candidate-profile.test.ts`. The list
      `ADDRESS` has the 10 column names. `validRow` has `perm_state_code` `'WB'`, the 2 name
      columns null and `category` `'OBC'`.
  - `it('TC-R1-12-07 the 5 tables have the columns, the keys, the checks and the triggers', ...)`:
    from `information_schema.columns`: the exact column names and types of the 5 tables. From
    `pg_constraint`: each constraint name of this task and of Task 19, also
    `candidate_profile_aadhaar_length_check` and `candidate_profile_aadhaar_key_id_check`. No
    column of `candidate_profile` is named `name`, `date_of_birth`, `mobile`, `email` or
    `aadhaar_last4`. For each address: the 4 code columns (`state`, `district`, `subdivision`,
    `police_station`) and the 2 name columns have the type `text`. Each of the 5 tables has
    `audit_row`, `audit_truncate`, `audit_delete_guard`. `auditTriggerProblems` gives `[]`. No
    column of the schema `public` matches `/key/` except `aadhaar_key_id`, and none matches
    `/secret/`.
  - `it('TC-R1-12-09 the database refuses a wrong master pair and a half Aadhaar', ...)`: each
    insert has `perm_state_code` `WB` and the 2 name columns null. (a) `TD1`, `TS11`, `TP121`;
    (b) `TD2`, `TS11`, `TP111`; (h) an `account_id` with no account: `23503`. (c) 40 bytes and
    key ID null; (d) key ID `k1` and bytes null; (e) `perm_pin_code` `013303`; (f) `perm_line`
    set and `perm_district_code` null; (g) `comm_same_as_perm` true and `comm_line` set: `23514`.
    (i) `TD1`, `TS11`, `TP111`: 1 row and 1 `audit_change` `INSERT` row with `db_user`
    `prb_migrator`.
  - `it('TC-R1-12-85 the database checks the state rules of an address', ...)`: account `u2`, each
    insert from no row, as `prb_migrator`: the cases (a) to (m) of the test-case file. (a), (e),
    (l): 1 row and 1 `audit_change` `INSERT` row with `db_user` `prb_migrator`. (i) (state
    `ZZ1`): `23503`. Each other case: `23514`, and the `constraint` field of the error starts with
    `candidate_profile_perm_` or `candidate_profile_comm_`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts`
      Expected: FAIL, the column `perm_state_code` does not exist.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-07, TC-R1-12-09, TC-R1-12-85"`
- [ ] **Step 4: Write the code.** The columns, the constraints, the rights and the comment of the
      table. Do not change the 2 function bodies.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/db test && pnpm --filter @prb/audit test && pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts src/profile-migration.test.ts`
      Expected: PASS. From this commit, an address save of `apps/api` fails until Task 27 (see
      "Task order and the state of the build").
- [ ] **Step 6: Commit.** `git commit -m "feat(db): address columns with state and free-text names"`

## Task 22: Rules: 5 categories, and no lone surrogate in a text

**Depends on:** nothing. **Test cases:** parts of TC-R1-12-64 and TC-R1-12-82.

**Files:**

- Modify: `packages/profile/src/rules/codes.ts`, `packages/profile/src/rules/text.ts`
- Modify (tests): `packages/profile/test/rules.unit.test.ts`

**Interfaces (exact):**

```ts
// codes.ts
export const CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;

// text.ts
// True when the text has a UTF-16 surrogate (U+D800 to U+DFFF) that is not part of a valid pair.
export function hasLoneSurrogate(value: string): boolean;
// checkText: a lone surrogate gives { ok: false, code: 'invalid_character' }.
```

`hasLoneSurrogate` reads the text with `for (const char of value)`: a lone surrogate is then 1
item whose `codePointAt(0)` is in `0xD800..0xDFFF`. `isForbidden` of `text.ts` refuses the same
range, so `checkText` gives `invalid_character` before the trim. The name rule (`checkName`) and
`checkAadhaar` already refuse a lone surrogate: this task adds only their tests.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/rules.unit.test.ts`:
  - Change `TC-R1-12-64 personal: ...`: the category inputs of TC-R1-12-34: `OBC-C`, `obc`,
    `OBC-A`, `OBC-B` give `[{ path: 'category', code: 'value_not_allowed' }]`; `''` gives
    `required`; `OBC` and `EWS` pass with the same value.
  - `it('TC-R1-12-64 lone surrogates: the inputs of TC-R1-12-89 give the codes', ...)`:
    `checkPersonal` with `fatherName` `'SUBRATA \ud800'` gives
    `[{ path: 'fatherName', code: 'name_invalid' }]`; `motherName` `'\udc00'` gives
    `name_invalid`. `checkEducation` with `board` `'WB \ud800 Board'` gives
    `[{ path: 'items.0.board', code: 'invalid_character' }]`; `rollNumber` `'0412\udbff'` gives
    `[{ path: 'items.0.rollNumber', code: 'invalid_character' }]`; `board` `'WB 😀 Board'`
    passes with the same text. `checkAadhaar('2341 2341 234\ud800')` is
    `{ ok: false, error: 'aadhaar_invalid' }`. `hasLoneSurrogate`: `'\ud800'`, `'\ude00\ud83d'`
    and `'a\ud83d'` give true; `''`, `'abc'` and `'😀'` give false. No result has U+FFFD.
  - `it('TC-R1-12-82 (rules) the category list and the gender list', ...)`: `CATEGORIES` is
    `toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS'])`; `GENDERS` is
    `toStrictEqual(['male', 'female', 'transgender'])`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`
      Expected: FAIL: `EWS` gives `value_not_allowed`; the board with `\ud800` passes.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-64 (categories, lone surrogates), TC-R1-12-82 (rules)"`
- [ ] **Step 4: Write the code.** The 2 files.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts test/aadhaar-check.unit.test.ts && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): categories UR, SC, ST, OBC, EWS; no lone surrogate in a text"`

## Task 23: The loader loads the states; `M0` with 4 states

**Depends on:** Tasks 20, 22. **Test cases:** TC-R1-12-13, TC-R1-12-14, TC-R1-12-15.

**Files:**

- Modify: `packages/profile/src/masters/loader.ts`,
  `packages/profile/test/fixtures/masters-test.json`, `packages/profile/test/masters-world.ts`
- Modify (tests): `packages/profile/test/masters-loader.test.ts`

**Interfaces (exact):** the file is
`{ "states": [...], "districts": [...], "subdivisions": [...], "policeStations": [...] }`. Each
key is required. A state row and a district row have exactly `code`, `nameEn`, `nameBn`, `active`.
In `loader.ts`: `type Table = 'state' | 'district' | 'subdivision' | 'police_station'`, and
`TABLES` has this order. The checks of the file, the read of the tables, the `master_row_missing`
check, the insert and the update each include `state` first (a state has no parent). The
statements for `state` are new fixed `sql` templates in the form of the `district` statements. The
signature of `loadMasters` does not change.

The fixture gets the list `states` as the first key, with the 4 rows of "Conventions of the tests
(Part 2)".

- [ ] **Step 1: Write the failing tests.**
  - `masters-world.ts`: `MasterFile` gets `states`; `MasterRow.table` gets `'state'`; `fileRows`
    and `sortRows` put `state` first; `reset()` also runs `delete from state` (last); `rows()` and
    `updatedAt()` also read `state`.
  - `it('TC-R1-12-13 loads the 19 rows with 1 audit event', ...)`: exit code 0; stdout is exactly
    `{"event":"masters_loaded","inserted":19,"updated":0,"unchanged":0}`; the 4 tables are equal
    to `M0` (4 rows in `state`); 1 `audit_event` with `action` `master.load`, `actor_role`
    `system`, `actor_id` null, `ip` null, `reason` `R1-12 test seed`, `object_type` `master`,
    `new_value` `{ file: sha256(M0), inserted: 19, updated: 0 }`; 19 `audit_change` rows with
    `operation` `INSERT`, the `txid` of the event, `db_user` `prb_migrator` and `request_id` null;
    `checkAuditChain` gives no break.
  - `it('TC-R1-12-14 a second load of the same file writes nothing', ...)`: stdout
    `{"event":"masters_loaded","inserted":0,"updated":0,"unchanged":19}`; each `updated_at` is the
    same; the audit counts are the same.
  - `it('TC-R1-12-15 changes a name, makes a row inactive and adds a row', ...)`: stdout
    `{"event":"masters_loaded","inserted":1,"updated":2,"unchanged":17}`; the row counts are 4, 3,
    5, 8; the other assertions stay.
  - TC-R1-12-16, TC-R1-12-17 and TC-R1-12-19: no new intent. Change only the counts that include
    the states.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      Expected: FAIL: the loader refuses the key `states` (`master_file_invalid`).
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-13, TC-R1-12-14, TC-R1-12-15"`
- [ ] **Step 4: Write the code.** `loader.ts` and the fixture.
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts test/masters-check.test.ts && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): the masters loader loads states"`

## Task 24: The loader rules of the state list, and the file check

**Depends on:** Task 23. **Test case:** TC-R1-12-86.

**Files:**

- Modify: `packages/profile/src/masters/loader.ts`, `packages/profile/src/index.ts`
- Modify (tests): `packages/profile/test/masters-loader.test.ts`

**Interfaces (exact):**

```ts
// masters/loader.ts
export type MasterLoadErrorCode = /* the 9 codes of today */ 'master_wb_required';
export interface MasterFileRow {
  code: string;
  parent: string | null; // null for a state and a district
  nameEn: string; // NFC
  nameBn: string; // NFC
  active: boolean;
}
export interface MasterLists {
  state: MasterFileRow[];
  district: MasterFileRow[];
  subdivision: MasterFileRow[];
  police_station: MasterFileRow[];
}
// The file check of the loader, with no database (today: the private function parseFile).
// Throws MasterLoadError.
export function parseMastersFile(fileText: string): MasterLists;
```

Rules (exact):

- After the row checks of the `states` list: when the list has no row `WB`
  (`WEST_BENGAL_STATE_CODE` comes in Task 25; use the text `'WB'` in a private constant
  `REQUIRED_STATE` now, and Task 25 replaces it), or the row `WB` has `active` false:
  `new MasterLoadError('master_wb_required', 'WB')`.
- A name (`nameEn`, `nameBn`) for which `hasLoneSurrogate` gives true: `master_name_invalid` with
  the code of the row. This check runs before `normalize('NFC')`.
- `index.ts` exports `parseMastersFile`, `MasterFileRow`, `MasterLists`.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/masters-loader.test.ts`:
  - `it('TC-R1-12-86 loads a change of the states and refuses a bad state list', ...)`: from the
    state after `M0`. (a) `M5` (`TST1` `nameBn` `পরীক্ষা রাজ্য ১`, `TUT1` `active` false, new
    `TST2` "Test State Two" "পরীক্ষা রাজ্য দুই" active): exit code 0, stdout
    `{"event":"masters_loaded","inserted":1,"updated":2,"unchanged":17}`, 1 new `master.load`
    event, 2 `audit_change` `UPDATE` rows with `table_name` `state` (`TST1`: the old and the new
    `name_bn`; `TUT1`: `active` true then false), 1 `INSERT` row of `state` for `TST2`. Then,
    each from the state after (a), `M5` with 1 change: (b) no key `states`; (h) a state row with
    the key `districtCode`: `master_file_invalid`, `row` null. (c) no row `WB`; (d) `WB` with
    `"active": false`: `master_wb_required`, `row` `WB`. (e) a state code `wb`:
    `master_code_invalid`. (f) `TST2` 2 times: `master_duplicate`, `TST2`. (g) no row `TST1`:
    `master_row_missing`, `TST1`. (i) `TST2` `nameEn` of 101 code points; (j) `TST2` `nameBn`
    with the JSON escape `\ud800` (the file text has the 6 characters `\ud800`):
    `master_name_invalid`, `TST2`. Each of (b) to (j): exit code 1, exactly 1 stderr line, the
    rows and the audit counts the same. (k) the file of (a) again: exit code 0,
    `{"event":"masters_loaded","inserted":0,"updated":0,"unchanged":20}`, no audit row.
  - `it('TC-R1-12-88 (file check) parseMastersFile checks a file with no database', ...)`:
    `parseMastersFile(m0Text)` gives lists of 4, 3, 5 and 7 rows; a text that is not JSON throws
    `MasterLoadError` with `master_file_invalid`; `M0` with no row `WB` throws
    `master_wb_required` with `row` `WB`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      Expected: FAIL: (c) and (d) give exit code 0; (j) does not give `master_name_invalid`;
      `parseMastersFile` is not exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-86"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): West Bengal is required in the state list; file check"`

## Task 25: Rules: the address with a state

**Depends on:** Task 22. **Test cases:** TC-R1-12-64 (owner), part of TC-R1-12-85.

**Files:**

- Modify: `packages/profile/src/rules/codes.ts`, `address.ts`, `forms.ts`, `index.ts`,
  `packages/profile/src/masters/loader.ts` (the constant)
- Modify (tests): `packages/profile/test/rules.unit.test.ts`,
  `packages/repo-tests/src/profile-migration.test.ts`

**Interfaces (exact):**

```ts
// codes.ts
export const WEST_BENGAL_STATE_CODE = 'WB';
export const LIMITS = {
  line: 200,
  districtName: 100,
  policeStationName: 100,
  postOffice: 100,
  railwayStation: 100,
  board: 200,
  rollNumber: 30,
  items: 10,
  yearMin: 1950,
} as const;

// address.ts
// The address of a body, after the body form. The 9 keys of ADDRESS, in this order.
export interface AddressInput {
  stateCode: string | null;
  line: string;
  districtCode: string | null;
  districtName: string | null;
  policeStationCode: string | null;
  policeStationName: string | null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}
// The address after the rules: the same 9 keys; stateCode is not null.
export interface AddressValues extends AddressInput {
  stateCode: string;
}
export interface AddressSection {
  permanent: AddressValues;
  communicationSameAsPermanent: boolean;
  communication: AddressValues | null;
}
export function checkAddress(input: {
  permanent: AddressInput;
  communicationSameAsPermanent: boolean;
  communication: AddressInput | null;
}): RuleResult<AddressSection>;

// forms.ts
export function parseAddressForm(body: unknown): FormResult<{
  version: number;
  permanent: AddressInput;
  communicationSameAsPermanent: boolean;
  communication: AddressInput | null;
}>;
```

Rules (exact):

- Form: an address is a strict object with exactly the 9 keys. `stateCode`, `districtCode` and
  `policeStationCode`: a string that matches `MASTER_CODE_PATTERN`, or `null`. `districtName` and
  `policeStationName`: a string or `null`. A body with the key `subdivisionCode` gives
  `{ ok: false }`.
- The order of the errors of 1 address is the order of the 9 keys.
- `stateCode` `null`: `required`. Then the 4 keys of the district and the police station are not
  checked (P21).
- `stateCode` is `WEST_BENGAL_STATE_CODE`: `districtCode` `null`: `required`. `districtName` not
  `null`: `not_allowed`. `policeStationCode` `null`: `required`. `policeStationName` not `null`:
  `not_allowed`.
- `stateCode` is another code: `districtCode` not `null`: `not_allowed`. `districtName` `null`:
  `required`; else `checkText(districtName, LIMITS.districtName)`. `policeStationCode` not `null`:
  `not_allowed`. `policeStationName` `null`: `required`; else
  `checkText(policeStationName, LIMITS.policeStationName)`.
- `line`, `postOffice`, `pinCode`, `railwayStation`: as today, for each state.
- The value: the 9 keys, with the checked texts. For West Bengal the 2 names are `null`. For
  another state the 2 codes are `null`.
- `index.ts` (rules) exports `WEST_BENGAL_STATE_CODE` and the type `AddressInput`.
- `loader.ts`: `REQUIRED_STATE` of Task 24 becomes `WEST_BENGAL_STATE_CODE`.

- [ ] **Step 1: Write the failing tests.**
  - `rules.unit.test.ts`, change
    `it('TC-R1-12-64 address: the inputs of TC-R1-12-43, -47, -48, -84 and -89 give the codes', ...)`.
    Each row has the body, the form result and the codes. The test calls `parseAddressForm` and
    then `checkAddress`. The rows: TC-R1-12-47 (a) to (n) with `ADDR1` in the new form;
    TC-R1-12-43 (b), (c); TC-R1-12-48 (b), (c), (d), and (f) (form `{ ok: false }`); TC-R1-12-44
    (b) (the extra key `subdivisionCode`: form `{ ok: false }`); TC-R1-12-84: (a) passes with the
    value of `ADDR3`; (b) `[{ path: 'permanent.districtCode', code: 'not_allowed' }]`; (c)
    `permanent.policeStationCode` `not_allowed`; (d), (e) `permanent.districtName` `required`; (f)
    passes; (g) `permanent.districtName` `too_long` then `permanent.policeStationName` `too_long`;
    (h) passes, and the 2 values are NFC; (i) `permanent.policeStationName` `required`; (j)
    `permanent.districtName` `not_allowed`; (k) `permanent.policeStationName` `not_allowed`; (l)
    `permanent.districtCode` `required`; (m) `permanent.policeStationCode` `required`; (p)
    `permanent.stateCode` `required` (1 item only); (q) `stateCode` `wb` and (s) no key
    `districtName`: form `{ ok: false }`; (r) `permanent.pinCode` `pin_invalid`. TC-R1-12-89: (c)
    `permanent.line`, (d) `permanent.postOffice`, (e) `permanent.railwayStation`, (f)
    `permanent.districtName` (with `ADDR3`): each `invalid_character`; (j) `districtCode`
    `'TD1\ud800'`: form `{ ok: false }`; (k) `line` `'12/3 Road 😀'` passes with the same text.
  - `packages/repo-tests/src/profile-migration.test.ts`:
    `it('TC-R1-12-85 (unit) the state checks of the file use WEST_BENGAL_STATE_CODE', ...)`: the
    matches of `/(?:perm|comm)_state_code (?:is distinct from|=) '([^']+)'/g` in the migration
    file: exactly 4, and each group is equal to `WEST_BENGAL_STATE_CODE` (`WB`).
- [ ] **Step 2: Run.**
      `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts; pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts`
      Expected: FAIL: the form refuses the key `stateCode`; `WEST_BENGAL_STATE_CODE` is not
      exported.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-64 (address), TC-R1-12-85 (unit)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`
      Expected: PASS. The build of the package fails until Task 27 (`masters/store.ts` and
      `profile/store.ts` use `subdivisionCode`). Do Tasks 26 and 27 next. After Task 27, run the
      repo test of this task again.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): address rules with a state"`

## Task 26: Masters store: states, police stations of a district, the address check

**Depends on:** Tasks 23, 25. **Test cases:** parts of TC-R1-12-21, -44, -45, -83, -84.

**Files:**

- Modify: `packages/profile/src/masters/store.ts`, `packages/profile/src/index.ts`
- Modify (tests): `packages/profile/test/masters-check.test.ts`

**Interfaces (exact):**

```ts
// The active states, order by name_en, code.
export function listStates(db: Kysely<unknown>): Promise<MasterItem[]>;
// The active police stations of the active subdivisions of the district, order by name_en, code.
// undefined: the district is not there, or it is not active.
export function listPoliceStationsOfDistrict(
  db: Kysely<unknown>,
  districtCode: string,
): Promise<MasterItem[] | undefined>;
// No change of the signature. New rules (P22).
export function checkAddressMasters(
  db: Kysely<unknown> | Transaction<unknown>,
  prefix: 'permanent' | 'communication',
  address: AddressValues,
): Promise<FieldError[]>;
```

The statement of `listPoliceStationsOfDistrict` (the result goes through the helper `children`):

```sql
select p.code, p.name_en, p.name_bn
  from district d
  left join (subdivision s join police_station p on p.subdivision_code = s.code and p.active)
    on s.district_code = d.code and s.active
 where d.code = ${districtCode} and d.active
 order by p.name_en, p.code
```

The statement of `checkAddressMasters` (1 row always):

```sql
select st.active as st_active,
       d.active as d_active,
       p.code as p_code,
       ps.district_code as p_district_code,
       p.active and ps.active and pd.active as p_active
  from (select 1) as one
  left join state st on st.code = ${address.stateCode}
  left join district d on d.code = ${address.districtCode}
  left join police_station p on p.code = ${address.policeStationCode}
  left join subdivision ps on ps.code = p.subdivision_code
  left join district pd on pd.code = ps.district_code
```

The errors, in this order:

1. `${prefix}.stateCode`: `st_active` null: `master_unknown`; false: `master_inactive`.
2. When `address.stateCode` is not `WEST_BENGAL_STATE_CODE`: no other check.
3. `${prefix}.districtCode`: `d_active` null: `master_unknown`; false: `master_inactive`.
4. `${prefix}.policeStationCode`: `p_code` null: `master_unknown`; else `p_district_code` is not
   `address.districtCode`: `master_mismatch`; else `p_active` false: `master_inactive`.

`index.ts` exports `listStates` and `listPoliceStationsOfDistrict`. Keep `listSubdivisions` and
`listPoliceStations` in this task: the masters controller imports them until Task 28.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/masters-check.test.ts` (the
      masters world with `M0`):
  - `it('TC-R1-12-44 an unknown code and a police station of another district', ...)`:
    `checkAddressMasters(db, 'permanent', ...)` with `ADDR1` and: (a) `TP211`:
    `[{ path: 'permanent.policeStationCode', code: 'master_mismatch' }]`; (c) `TP999`:
    `master_unknown` on the police station; (d) `TD2` with `TP111`: `master_mismatch` on the
    police station; (f) `TD8`: `permanent.districtCode` `master_unknown`, then
    `permanent.policeStationCode` `master_mismatch`. With the prefix `communication` and `ADDR2`
    with `TP111`: `communication.policeStationCode` `master_mismatch`. `ADDR1`: `[]`.
  - `it('TC-R1-12-45 a row or a parent that is not active', ...)`: (a) `TP119`: `master_inactive`
    on the police station; (b) `TP191`: the same (its subdivision `TS19` is inactive); (c) `TD9`
    with `TP911`: `permanent.districtCode` `master_inactive`, then
    `permanent.policeStationCode` `master_inactive`.
  - `it('TC-R1-12-84 (masters) the state of an address', ...)`: `ADDR3`: `[]`; `ADDR3` with
    `TST9`: `[{ path: 'permanent.stateCode', code: 'master_inactive' }]`; with `ZZ1`:
    `master_unknown`.
  - `it('TC-R1-12-83 (masters) the active states sorted by the English name', ...)`: `listStates`
    gives the codes `['TST1', 'TUT1', 'WB']` with their names.
  - `it('TC-R1-12-21 (masters) the police stations of a district', ...)`: `TD1`: the codes
    `['TP111', 'TP112', 'TP121']`; `TD2`: `['TP211']`; `TD9` and `TD3`: `undefined`.
  - The 2 lock tests of this file (TC-R1-12-49) stay. Give their addresses the new form.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-check.test.ts`
      Expected: FAIL: `listStates` is not a function.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-21, -44, -45, -83, -84 (masters store)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-check.test.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): masters store with states; police stations by district"`

## Task 27: Profile store, changes and view for the new address

**Depends on:** Tasks 21, 26. **Test cases:** parts of TC-R1-12-25, -42, -84, -87.

**Files:**

- Modify: `packages/profile/src/profile/store.ts`, `view.ts`, `changes.ts` (only if the types need
  it), `packages/profile/src/index.ts`, `packages/profile/test/masters-world.ts`
- Create (tests): `packages/profile/test/profile-store.test.ts`,
  `packages/profile/test/profile-view.unit.test.ts`
- Modify (tests): `packages/profile/test/profile-changes.unit.test.ts`

**Interfaces (exact):**

```ts
// profile/store.ts
// ProfileRow: no change of the keys. permanent and communication are AddressValues (9 keys) or
// null. An address is null when its state column is null.
export interface AddressMasters {
  state: MasterView;
  district: MasterView | null; // null for an address in another state
  subdivision: MasterView | null; // the subdivision of the police station
  policeStation: MasterView | null;
}
export function readAddressMasters(
  db: Kysely<unknown>,
  values: AddressValues,
): Promise<AddressMasters>;
// writeSection: no change of the signature.

// profile/view.ts
export interface AddressView {
  state: MasterView;
  line: string;
  district: MasterView | null;
  districtName: string | null;
  subdivision: MasterView | null;
  policeStation: MasterView | null;
  policeStationName: string | null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}
```

Rules (exact):

- `readProfileRow` reads the 20 address columns except the 2 subdivision columns.
- `writeSection` for `address` (the insert and the update): it sets the 10 columns of each
  address. The subdivision column is not a parameter (P19):
  `perm_subdivision_code = (select ps.subdivision_code from police_station ps where ps.code =
${p.policeStationCode})`, and the same for `comm_`. For an address in another state the police
  station code is null, so the subquery gives null. When `communication` is null, the 10 `comm_`
  columns are null.
- `readAddressMasters`: 1 fixed statement from `state st` with
  `left join police_station p on p.code = ${values.policeStationCode}`, then `subdivision s` on
  `p.subdivision_code` and `district d` on `s.district_code`, `where st.code =
${values.stateCode}`. `active`: the state `st.active`; the district `d.active`; the subdivision
  `s.active and d.active`; the police station `p.active and s.active and d.active`. No row: throw
  `new Error('address_masters_missing')`. For West Bengal, a null police station row also throws.
- `buildProfileView`: the key order of `AddressView` is the order above. The address section is
  complete when the permanent address is there, and for each stored address the state is active,
  and (West Bengal) the district, the subdivision and the police station are active. The key
  `aadhaar` does not change in this task (P32).
- `sectionDiff`: an address value has the 9 keys. The code needs no change if it compares each
  key of the 2 objects.

- [ ] **Step 1: Write the failing tests.**
  - `masters-world.ts`: a helper `seedAccount()` that gives the ID of a new candidate account. It
    uses `hashPassword`, `insertAccount` of `@prb/accounts` and `withAudit`, in the way of
    `seedAccount` of `apps/api/test/account-world.ts`. The helper has no SQL text. `reset()` also
    removes the rows of `candidate_profile` (first).
  - `profile-store.test.ts` (the masters world with `M0`, the pool of `prb_app`, each write in
    `withAudit` with a candidate context):
    - `it('TC-R1-12-42 (row) the first address save writes the state and the subdivision', ...)`:
      `writeSection(trx, id, 0, { section: 'address', values: { permanent: ADDR1, communicationSameAsPermanent: true, communication: null } })`
      gives 1. The row: `perm_state_code` `WB`, `perm_district_code` `TD1`,
      `perm_subdivision_code` `TS11`, `perm_police_station_code` `TP111`, the 2 name columns
      null, the 10 `comm_` columns null. `readProfileRow` gives `permanent` `toStrictEqual(ADDR1)`.
    - `it('TC-R1-12-87 (row) the subdivision follows the police station', ...)`: after the write
      above, a write with version 1 and `TP121`: the row has `perm_subdivision_code` `TS12`. The
      `audit_change` row has `TS11` in `old_row` and `TS12` in `new_row`.
    - `it('TC-R1-12-84 (row) an address in another state has names and no codes', ...)`: a write
      of `ADDR3`: `perm_state_code` `TST1`, the 3 code columns null, `perm_district_name`
      `Sample District`, `perm_police_station_name` `Sample Town`. Then `ADDR1` with same
      `false` and `communication` `ADDR3`: the `comm_` columns hold `TST1` and the 2 names.
      `readAddressMasters` of `ADDR3` gives the state `TST1` with `active` true and the 3 other
      keys null; of `ADDR1` gives `WB`, `TD1`, `TS11`, `TP111`, each with `active` true.
  - `profile-view.unit.test.ts`:
    `it('TC-R1-12-25 (view) the address view has the state, the names and the subdivision', ...)`:
    `buildProfileView` with a row with `ADDR1` and masters: `address.permanent` is
    `toStrictEqual` the object with the 10 keys (`districtName` null, `policeStationName` null),
    and `Object.keys` has the order above. With `ADDR3`: exactly the object of TC-R1-12-84 (a).
    `completeSections` has `address` in both cases; it has no `address` when the state has
    `active` false, and none when the subdivision has `active` false.
  - `profile-changes.unit.test.ts`: change `TC-R1-12-42 the address gives only the keys that
change`: addresses with the 9 keys; the same address gives null; `ADDR1` to `ADDR3` gives
    `oldValue` `{ permanent: ADDR1 }` and `newValue` `{ permanent: ADDR3 }`; no value has the key
    `subdivisionCode`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/profile-store.test.ts test/profile-view.unit.test.ts test/profile-changes.unit.test.ts`
      Expected: FAIL: the insert gives SQLSTATE `23514` (no state column in the statement); the
      view has no key `state`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-25 (view), TC-R1-12-42, -84, -87 (row)"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile test && pnpm --filter @prb/profile build && pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts src/profile-migration.test.ts`
      Expected: PASS. In `profile-boundaries.test.ts`, change `PROFILE_TABLES` to
      `/candidate_profile|police_station|subdivision|district|\bstate\b/` in this task (the
      table `state` is a profile table).
- [ ] **Step 6: Commit.** `git commit -m "feat(profile): profile store and view with state; subdivision from the police station"`

## Task 28: API test world; the police stations of a district

**Depends on:** Task 27. **Test cases:** TC-R1-12-18, TC-R1-12-21, TC-R1-12-23.

**Files:**

- Modify: `apps/api/src/masters/masters.controller.ts`, `packages/profile/src/masters/store.ts`
  and `packages/profile/src/index.ts` (remove `listSubdivisions` and `listPoliceStations`: no
  caller is left)
- Modify (tests): `apps/api/test/profile-world.ts`, `apps/api/test/masters-routes.test.ts`,
  `apps/api/test/account-routes.test.ts` (TC-R1-06-58)

**Interfaces (exact):**

```ts
// masters.controller.ts: @Controller('candidate/v1/masters'), no @Public()
@Get('districts')                        districts(@Req() req: Request): Promise<MasterItem[]>
@Get('districts/:code/police-stations')  policeStations(@Param('code') code: string, @Req() req: Request): Promise<MasterItem[]>
// The 2 methods with `subdivisions` in the path are removed. policeStations uses
// listPoliceStationsOfDistrict. A code that isMasterCode refuses: 400. undefined: 404.
```

`profile-world.ts`: `PERS1`, `ADDR1`, `ADDR2` and the new `ADDR3` have the values of "Conventions
of the tests (Part 2)". `MastersFile` gets `states`. The reset of each test also runs
`delete from public.state` (after `district`).

- [ ] **Step 1: Write the failing tests.** `apps/api/test/masters-routes.test.ts`:
  - `it('TC-R1-12-21 hides inactive rows and refuses a bad code', ...)`: (a)
    `GET /masters/districts/TD1/police-stations`: `200`, `res.text` exactly
    `[{"code":"TP111","nameEn":"Asansol (North)","nameBn":"আসানসোল (উত্তর)"},{"code":"TP112","nameEn":"Asansol (South)","nameBn":"আসানসোল (দক্ষিণ)"},{"code":"TP121","nameEn":"Durgapur","nameBn":"দুর্গাপুর"}]`;
    (b) `TD9` and (c) `TD3`: `expectError(res, 404, 'not_found')`; (d) `TD2`: the codes
    `['TP211']`; (e) `GET /masters/districts/TD1/subdivisions` and (f)
    `GET /masters/subdivisions/TS11/police-stations`: `404` `not_found`; (g)
    `/masters/districts/TD1'%20OR%20'1'%3D'1/police-stations` and (h) `td1`:
    `expectError(res, 400, 'bad_request')`. No `res.text` matches
    `/stack|select |SQLSTATE|police_station|subdivision_code|district_code/i`.
  - `it('TC-R1-12-23 gives no old list after a master load', ...)`: the first
    `GET /masters/districts/TD1/police-stations` has `TP121`; after `loadFile(M1)`, the same `GET`
    at once gives `200` and the codes `['TP113', 'TP111', 'TP112']` in this order.
  - `it('TC-R1-12-18 a Bengali name in NFD and a name with SQL text are stored and given as text', ...)`:
    the load of `M2` gives stdout
    `{"event":"masters_loaded","inserted":0,"updated":1,"unchanged":18}`; `district` has 3 rows;
    `name_bn` of `TP211` is the NFC text; `GET /masters/districts/TD2/police-stations` gives
    `nameEn` `Kotwali'); DROP TABLE district;--` and the NFC `nameBn`, compared as `Buffer`.
  - TC-R1-06-58 in `account-routes.test.ts`: remove the 2 routes with `subdivisions`; add
    `GET /candidate/v1/masters/districts/:code/police-stations`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/masters-routes.test.ts`
      Expected: FAIL: (a) gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-18, TC-R1-12-21, TC-R1-12-23"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter @prb/profile test && pnpm --filter api exec vitest run test/masters-routes.test.ts test/account-routes.test.ts`
      Expected: PASS, except TC-R1-12-22 (Task 29 changes it).
- [ ] **Step 6: Commit.** `git commit -m "feat(api): police stations of a district; no subdivision routes"`

## Task 29: The states route

**Depends on:** Task 28. **Test cases:** TC-R1-12-22, TC-R1-12-29, TC-R1-12-83.

**Files:**

- Modify: `apps/api/src/masters/masters.controller.ts`
- Modify (tests): `apps/api/test/masters-routes.test.ts`, `apps/api/test/profile-read.test.ts`,
  `apps/api/test/account-routes.test.ts` (TC-R1-06-58)

**Interfaces (exact):**

```ts
@Get('states') states(@Req() req: Request): Promise<MasterItem[]> // listStates; the first method
```

The route needs a session (`LoginGuard`; no `@Public()`). It has no cache. A database error gives 1
log line `profile_read_failed` and `500`, as the other masters routes.

- [ ] **Step 1: Write the failing tests.**
  - `masters-routes.test.ts`:
    - `it('TC-R1-12-83 gives the active states sorted by the English name', ...)`: (a) with `K1`:
      `200`; `content-type` `application/json; charset=utf-8`; `cache-control` `no-store`;
      `res.text` exactly
      `[{"code":"TST1","nameEn":"Test State One","nameBn":"পরীক্ষা রাজ্য এক"},{"code":"TUT1","nameEn":"Test Union Territory","nameBn":"পরীক্ষা কেন্দ্রশাসিত অঞ্চল"},{"code":"WB","nameEn":"West Bengal","nameBn":"পশ্চিমবঙ্গ"}]`;
      each `nameBn` is equal to its `normalize('NFC')`. (b) no cookie:
      `expectError(res, 401, 'unauthorized')`. (c) after `loadFile(M6)` (`TST1` `active` false),
      the same `GET` at once: the codes `['TUT1', 'WB']`. (d)
      `GET /masters/states/WB/districts`: `404` `not_found`.
    - `it('TC-R1-12-22 needs a session, not an Origin', ...)`: the 3 routes `/masters/states`,
      `/masters/districts`, `/masters/districts/TD1/police-stations` with (a) no cookie and (c) a
      session that is idle 1801 s: `401` `unauthorized`; (b) `K1` and `origin: null`: `200`.
  - `profile-read.test.ts`: `TC-R1-12-29`: add `GET /candidate/v1/masters/states` to the requests
    on the admin group: `404` `not_found`. (This part passes at once: the admin group has no
    masters module.)
  - TC-R1-06-58: add `GET /candidate/v1/masters/states`. The list has 27 routes again (18 of
    R1-06 and 9 of R1-12).
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/masters-routes.test.ts test/profile-read.test.ts`
      Expected: FAIL: `GET /masters/states` gives `404`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-22, TC-R1-12-29, TC-R1-12-83"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter api exec vitest run test/masters-routes.test.ts test/profile-read.test.ts test/account-routes.test.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): states route"`

## Task 30: API tests of the 5 categories (guard task)

**Depends on:** Tasks 22, 28. **Test cases:** TC-R1-12-30, TC-R1-12-34.

**Files:**

- Modify (tests): `apps/api/test/profile-personal.test.ts`

No product code changes: the rule is in Task 22.

- [ ] **Step 1: Change the tests.**
  - `TC-R1-12-30`: the body has `category` `OBC`; the answer and the `new_value` of the
    `audit_event` have `OBC`. The other assertions stay.
  - `TC-R1-12-34`: (a) `gender` `other`: `[{ path: 'gender', code: 'value_not_allowed' }]`; (b)
    `OBC-C`, (c) `obc`, (f) `OBC-A`, (g) `OBC-B`:
    `[{ path: 'category', code: 'value_not_allowed' }]`; (d) `''`: `required`; (e) `transgender`
    and `SC`: `200`, version 2; (h) `EWS`: `200`, version 3, `category` `EWS`. The refused
    requests are in `expectNoChange`.
  - Each other test of the file that has the text `OBC-A`: change it to `OBC`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-personal.test.ts`
      Expected: PASS (guard tests).
- [ ] **Step 3: Show that the tests can fail.** Put `'OBC-A'` in `CATEGORIES` of `codes.ts`,
      build `@prb/profile`, run step 2: TC-R1-12-34 (f) fails. Take `'EWS'` out: TC-R1-12-34 (h)
      and TC-R1-12-30 do not fail for (h) only, so for TC-R1-12-30 change `OBC` to `OBC-B` in the
      list: TC-R1-12-30 fails with `422`. Undo each change and build again. Write the 2 results
      in the pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-30, TC-R1-12-34 (guard tests, categories)"`

## Task 31: API tests of the address with a state (guard task)

**Depends on:** Tasks 27, 28. **Test cases:** TC-R1-12-25, TC-R1-12-42, TC-R1-12-43.

**Files:**

- Modify (tests): `apps/api/test/profile-address.test.ts`, `apps/api/test/profile-aadhaar.test.ts`
  (TC-R1-12-25), `apps/api/test/profile-first-save.test.ts`
- Modify: `apps/api/src/profile/profile.service.ts` (only the comment at the top of the file)

No product code changes, except the comment: the code is in Tasks 25 to 27.

- [ ] **Step 1: Change the tests.**
  - `it('TC-R1-12-42 saves the permanent address with typed master columns', ...)`: `200`,
    version 2. `address.permanent` has `state`
    `{ code: 'WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true }`, `district` `TD1`,
    `subdivision` `TS11`, `policeStation` `TP111` (each with `active` true), `districtName` null,
    `policeStationName` null, and the 4 text values of `ADDR1`. `completeSections` contains
    `address`. The row: `perm_state_code` `WB`, `perm_district_code` `TD1`,
    `perm_subdivision_code` `TS11`, `perm_police_station_code` `TP111`, `perm_district_name` and
    `perm_police_station_name` null, `comm_same_as_perm` true, the 10 `comm_` columns null. 1
    `audit_event` `profile.address_update`: `new_value` is
    `{ permanent: ADDR1, communicationSameAsPermanent: true }`; `Object.keys` of
    `new_value.permanent` are the 9 keys; the JSON text of `old_value` and `new_value` has no
    `subdivisionCode`. 1 `audit_change` `UPDATE` row.
  - `it('TC-R1-12-43 saves another address for communication with Bengali text', ...)`: (a)
    `200`, version 3, `address.communication.line` equal to `১২ স্টেশন রোড, কৃষ্ণনগর` as `Buffer`;
    the row has `comm_state_code` `WB`, `comm_district_code` `TD2`, `comm_subdivision_code`
    `TS21`, `comm_police_station_code` `TP211`. (b)
    `[{ path: 'communication', code: 'not_allowed' }]`. (c)
    `[{ path: 'communication', code: 'required' }]`. (b), (c) in `expectNoChange`.
  - `it('TC-R1-12-25 the full profile gives the last 4 digits and no secret', ...)` in
    `profile-aadhaar.test.ts`: `version` 5; `aadhaar` `toStrictEqual({ last4: '2346' })`;
    `address.permanent.state` is the `WB` object; `district`, `subdivision` (`TS11`) and
    `policeStation` have the form `{ code, nameEn, nameBn, active: true }`; `districtName` and
    `policeStationName` null; `communicationSameAsPermanent` true; `communication` null;
    `completeSections` `['personal', 'contact', 'address', 'education', 'languages']`. `res.text`
    and the headers contain no secret text and no key ID; `res.text` does not match
    `/cipher|keyId/i`.
  - `profile-first-save.test.ts`: `TC-R1-12-42 (first save)`: the body has the new form; the row
    has `perm_state_code` `WB` and `perm_subdivision_code` `TS11`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-address.test.ts -t "TC-R1-12-4[23]" && pnpm --filter api exec vitest run test/profile-aadhaar.test.ts test/profile-first-save.test.ts`
      Expected: PASS (guard tests). The tests of `profile-aadhaar.test.ts` pass, because `FULL`
      uses the new `ADDR1`.
- [ ] **Step 3: Show that the tests can fail.** In `buildProfileView`, leave out the key `state`
      of an address; build `@prb/profile`; TC-R1-12-42 and TC-R1-12-25 fail. Undo. In
      `writeSection`, write `comm_state_code` as null always; TC-R1-12-43 (a) fails (`500`, the
      check of the table). Undo and build. Write the results in the pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-25, TC-R1-12-42, TC-R1-12-43 (guard tests, address with state)"`

## Task 32: API tests: the subdivision of the police station; master errors (guard task)

**Depends on:** Task 31. **Test cases:** TC-R1-12-44, TC-R1-12-45, TC-R1-12-87.

**Files:**

- Modify (tests): `apps/api/test/profile-address.test.ts`

- [ ] **Step 1: Change the tests.**
  - `it('TC-R1-12-44 refuses a police station of another district', ...)`: `PUT` address,
    version 2, same `true`, `permanent` = `ADDR1` with: (a) `policeStationCode` `TP211`:
    `expectFieldErrors(res, [{ path: 'permanent.policeStationCode', code: 'master_mismatch' }])`;
    (b) the extra key `subdivisionCode: 'TS11'`: `expectError(res, 400, 'bad_request')`; (c)
    `TP999`: `master_unknown` on `permanent.policeStationCode`; (d) `districtCode` `TD2`:
    `master_mismatch` on `permanent.policeStationCode`; (e) same `false` and `communication` =
    `ADDR2` with `TP111`: `master_mismatch` on `communication.policeStationCode`; (f)
    `districtCode` `TD8`: `permanent.districtCode` `master_unknown`, then
    `permanent.policeStationCode` `master_mismatch`. All in `expectNoChange`.
  - `it('TC-R1-12-45 refuses an inactive master row', ...)`: (a) `TP119`: 1 item
    `permanent.policeStationCode` `master_inactive`; (b) `TP191`: the same 1 item; (c) `TD9` and
    `TP911`: `permanent.districtCode` `master_inactive`, then `permanent.policeStationCode`
    `master_inactive`. All in `expectNoChange`.
  - `it('TC-R1-12-87 the stored subdivision is the subdivision of the police station', ...)`:
    `A1` with `PERS1`, version 1. (a) version 1, `ADDR1`: `200`, version 2, the row has
    `perm_subdivision_code` `TS11`, `address.permanent.subdivision` is
    `{ code: 'TS11', nameEn: 'Asansol Sadar', nameBn: 'আসানসোল সদর', active: true }`. (b) version
    2, `TP121`: `200`, version 3, the row has `TS12` and `TP121`; the `audit_change` row has
    `perm_subdivision_code` `TS11` in `old_row` and `TS12` in `new_row`; the JSON text of
    `old_value` and `new_value` of the `audit_event` has no `subdivisionCode`. (c) version 3,
    `TP211`: `master_mismatch` on `permanent.policeStationCode`, in `expectNoChange`. (d)
    `loadFile(M7)` (`TS12` `active` false), then `GET`: `200`, `address.permanent.subdivision`
    has `code` `TS12` and `active` false, `completeSections` has no `address`. (e) version 3,
    `TP121` and `postOffice` `Ushagram Bazar`: `master_inactive` on
    `permanent.policeStationCode`, in `expectNoChange`. (f) version 3, `ADDR1`: `200`, version 4,
    `perm_subdivision_code` `TS11`, `completeSections` has `address`.
  - Keep the intent of TC-R1-12-40, -46, -47, -48, -49 of this file and give their bodies the new
    form (no `subdivisionCode`; the keys `stateCode`, `districtName`, `policeStationName`).
    TC-R1-12-48: the pattern of "no technical detail" also has `perm_|comm_`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-address.test.ts`
      Expected: PASS (guard tests).
- [ ] **Step 3: Show that the tests can fail.** (1) In `checkAddressMasters`, give no
      `master_mismatch`: TC-R1-12-44 (a) fails (`500` from the foreign key). (2) Take `ps.active`
      out of `p_active`: TC-R1-12-45 (b) fails. (3) In the update statement of the address, take
      `perm_subdivision_code` out of the `set` list: TC-R1-12-87 (b) fails. Undo each change and
      build `@prb/profile`. Write the 3 results in the pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-44, TC-R1-12-45, TC-R1-12-87 (guard tests, masters of an address)"`

## Task 33: API tests of an address in another state (guard task)

**Depends on:** Task 32. **Test case:** TC-R1-12-84.

**Files:**

- Create (tests): `apps/api/test/profile-address-state.test.ts`
- Modify (tests): each other file of `apps/api/test` that has a body with `subdivisionCode` or an
  assertion on an address (search for `subdivisionCode`, `subdivision_code` and `OBC-A`):
  `profile-cross.test.ts`, `profile-secrets.test.ts`, `profile-access.test.ts`

- [ ] **Step 1: Write the tests.** `profile-address-state.test.ts`:
      `it('TC-R1-12-84 an address in another state has free-text names and no master codes', ...)`:
      `A1` with `PERS1`, version 1. Each request: `PUT` address with `K1`, the current version,
      same `true`. (a) `ADDR3`: `200`, version 2; `address.permanent` is `toStrictEqual`
      `{ state: { code: 'TST1', nameEn: 'Test State One', nameBn: 'পরীক্ষা রাজ্য এক', active: true }, line: '45 Lake View Road', district: null, districtName: 'Sample District', subdivision: null, policeStation: null, policeStationName: 'Sample Town', postOffice: 'Sample Town', pinCode: '560001', railwayStation: 'Sample Town Halt' }`;
      `completeSections` has `address`; the row has `perm_state_code` `TST1`, the 3 code columns
      null and the 2 names; 1 `audit_event` `profile.address_update`. (b) to (s): the `fields` or
      the `400` of the test-case file, exactly: (b) `permanent.districtCode` `not_allowed`; (c)
      `permanent.policeStationCode` `not_allowed`; (d), (e) `permanent.districtName` `required`;
      (f) `200`; (g) `permanent.districtName` `too_long`, then `permanent.policeStationName`
      `too_long`; (h) `200`, the 2 names in the row and in the answer are equal to the NFC text
      as `Buffer`; (i) `permanent.policeStationName` `required`; (j) `permanent.districtName`
      `not_allowed`; (k) `permanent.policeStationName` `not_allowed`; (l)
      `permanent.districtCode` `required`; (m) `permanent.policeStationCode` `required`; (n)
      `permanent.stateCode` `master_inactive`; (o) `permanent.stateCode` `master_unknown`; (p)
      `permanent.stateCode` `required`; (q), (s) `400` `bad_request`; (r) `permanent.pinCode`
      `pin_invalid`. (t) after (a): `ADDR1`: `200`; the row has `WB`, `TD1`, `TS11`, `TP111` and
      the 2 name columns null; the `audit_change` row has the 2 names in `old_row` and JSON null
      in `new_row`. Each refused request is in `expectNoChange`. No answer is `500`.
- [ ] **Step 2: Run.** `pnpm --filter api test`
      Expected: PASS for all files (the first full pass of `apps/api` after Task 21). The tests
      of TC-R1-12-59 and TC-R1-12-60 still expect `500`: Task 34 changes them.
- [ ] **Step 3: Show that the test can fail.** In `checkAddress`, give no `not_allowed` for
      `districtCode` of another state; build `@prb/profile`: (b) fails. Undo and build. Write the
      result in the pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-84 (guard test, address in another state)"`

## Task 34: A read with an unreadable Aadhaar number gives `200`

**Depends on:** Task 33. **Test cases:** TC-R1-12-59, TC-R1-12-60.

**Files:**

- Create: `apps/api/src/profile/aadhaar-reader.ts`
- Modify: `apps/api/src/profile/profile.service.ts`, `packages/profile/src/profile/view.ts`,
  `packages/profile/src/index.ts`
- Create (tests): `apps/api/test/profile-bad.ts`
- Modify (tests): `apps/api/test/profile-keys.test.ts`,
  `packages/profile/test/profile-view.unit.test.ts`

**Interfaces (exact):**

```ts
// packages/profile/src/profile/view.ts
export type AadhaarView = { last4: string } | { unreadable: true };
// ProfileView.aadhaar: AadhaarView | null
// buildProfileView input: `aadhaar: AadhaarView | null` replaces `aadhaarLast4: string | null`.

// apps/api/src/profile/aadhaar-reader.ts
export type StoredAadhaar =
  { state: 'none' } | { state: 'readable'; number: string } | { state: 'unreadable' };
// 1 reader for each request. read() decrypts the stored value with decryptAadhaar. An
// AadhaarCryptoError gives { state: 'unreadable' } and 1 log line (level error):
//   { event: 'aadhaar_decrypt_failed', accountId, keyId: stored.keyId, requestId }
// The reader writes this line at most 1 time. It keeps the result for the same key ID and bytes,
// so a second read of the same value does not decrypt again. Each other error goes to the caller.
export class AadhaarReader {
  constructor(ring: AadhaarKeyRing, logger: Logger, requestId: string, accountId: string);
  read(stored: AadhaarCipherText | null): StoredAadhaar;
}
// none: null. readable: { last4: number.slice(-4) }. unreadable: { unreadable: true }.
export function aadhaarViewOf(stored: StoredAadhaar): AadhaarView | null;

// apps/api/test/profile-bad.ts
export type BadKind = 'k9' | 'bit' | 'copy';
export function bad(
  w: ProfileWorld,
  kind: BadKind,
  accountId: string,
  fromAccountId?: string, // required for 'copy'
): Promise<void>;
```

In this task only `ProfileService.read` uses the reader:
`aadhaarViewOf(reader.read(row?.aadhaar ?? null))`. The method `save` and its helpers `last4Of`
and `decrypt` stay (Task 35 changes them); `save` gives `{ last4 }` or null to the view. The log
line has no error field, no `err`, no `stack` and no message of the error.

- [ ] **Step 1: Write the failing tests.**
  - `profile-view.unit.test.ts`:
    `it('TC-R1-12-60 (view) the view has last4, the unreadable flag or null', ...)`:
    `buildProfileView` with `aadhaar` `{ unreadable: true }` gives `aadhaar` exactly
    `{ unreadable: true }`; with `{ last4: '2346' }` gives it; with null gives null. Aadhaar does
    not change `completeSections`.
  - `profile-keys.test.ts`:
    - `it('TC-R1-12-59 an old key ID decrypts after a key change; a missing key gives the flag', ...)`:
      (a) and (b) as today. (c) `C` with `k2:<KEY2>` only: `A1`: `200`, `{ last4: '1012' }`.
      `A2`: `200`; `aadhaar` `toStrictEqual({ unreadable: true })`; `personal` has the values of
      `PERS1`; `version` 2; exactly 1 log line `aadhaar_decrypt_failed` with `accountId` `u2` and
      `keyId` `k1`; the row of `A2` is the same (`k1` and the bytes). No log field value contains
      `KEY1` or `KEY2`.
    - `it('TC-R1-12-60 a copied or changed ciphertext gives the flag and no digit', ...)`:
      `FULL(A1)`, and `FULL(A2)` with `AA2`. (a) `bad(w, 'copy', u2, u1)`, `GET` with `K2`; (b)
      as `prb_migrator`: 1 bit of the last byte (byte 39) of the bytes of `u1`, `GET` with `K1`;
      (c) `bad(w, 'k9', u1)`, `GET` with `K1`. Each: `200`; `aadhaar`
      `toStrictEqual({ unreadable: true })`; `completeSections` has the 5 names; each other
      section has its values; `res.text` contains no `2346` and no `last4`. Each `GET` gives
      exactly 1 line `aadhaar_decrypt_failed` for its `requestId`; `Object.keys` of the line are
      exactly the base fields plus `event`, `accountId`, `keyId`, `requestId` (`accountId` `u2`,
      `u1`, `u1`; `keyId` `k2`, `k2`, `k9`). No line `profile_read_failed`. No line has a level
      above `error`. The profile row and the audit counts are the same before and after each
      `GET`. The `audit_change` rows of the SQL changes have only the marker for
      `aadhaar_ciphertext`.
    - Change the helper `expectDecryptFailed` to `expectUnreadable` with these assertions.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/profile-view.unit.test.ts; pnpm --filter api exec vitest run test/profile-keys.test.ts`
      Expected: FAIL: the view has no `aadhaar` value; each `GET` gives `500`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-59, TC-R1-12-60"`
- [ ] **Step 4: Write the code.** Leave the test `TC-R1-12-60 (save)` as it is in this task (a
      save still gives `500`).
- [ ] **Step 5: Run.** `pnpm --filter @prb/profile build && pnpm --filter @prb/profile test && pnpm --filter api test`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): a profile read with an unreadable Aadhaar number gives a flag, not 500"`

## Task 35: Saves with an unreadable Aadhaar number

**Depends on:** Task 34. **Test cases:** TC-R1-12-77, TC-R1-12-78, TC-R1-12-79.

**Files:**

- Modify: `apps/api/src/profile/profile.service.ts`
- Create (tests): `apps/api/test/profile-unreadable.test.ts`
- Modify (tests): `apps/api/test/profile-keys.test.ts` (delete the test `TC-R1-12-60 (save)`:
  TC-R1-12-79 replaces it)

**Interfaces (exact):** in `profile.service.ts`:

```ts
interface SavePlan {
  section: SectionChange['section'];
  action: string;
  // stored: the stored number through the reader of the request. A plan calls it only when it
  // needs the number.
  diff(row: ProfileRow | undefined, stored: () => StoredAadhaar): SectionDiff | null;
  change(accountId: string): SectionChange;
  masters?: MasterCheck;
  // The Aadhaar value of the answer after a write; undefined: the stored number does not change.
  aadhaarAfter?: AadhaarView | null;
}
```

Rules (exact):

- `save` makes 1 `AadhaarReader`. It gives `() => reader.read(row?.aadhaar ?? null)` to
  `plan.diff`. The old step "a stored number that does not decrypt stops the change" goes away.
  The helpers `last4Of` and `decrypt` go away.
- The view of an answer (`unchanged`, and after a write when `aadhaarAfter` is undefined) uses
  `aadhaarViewOf(reader.read(row?.aadhaar ?? null))`. `save` calls this only when it builds a
  view. So a request that gives `409` does not decrypt for the view.
- Removal (`aadhaar` null): `diff` does not call `stored`. No stored value: null (no write). A
  stored value: `{ oldValue: { aadhaar: AADHAAR_AUDIT_MARKER }, newValue: { aadhaar: null } }`.
  `aadhaarAfter` is null.
- A number: `diff` calls `stored()` 1 time. `none`: `{ aadhaar: null }` then the marker.
  `readable` and the same number: null (no write, no new encryption). `readable` and another
  number, or `unreadable`: the marker then the marker. `aadhaarAfter` is
  `{ last4: number.slice(-4) }`.
- Each other section: `diff` does not call `stored`. The write statements do not name the 2
  Aadhaar columns (as today).
- After `VersionMoved`, `plan.diff(fresh, ...)` uses the same reader.
- A request never gives `500` because of the decryption, and never writes `profile_update_failed`
  for it.

- [ ] **Step 1: Write the failing tests.** `profile-unreadable.test.ts` (a log recorder on `C`;
      the helper `bad`):
  - `it('TC-R1-12-77 the removal works with no decryption', ...)`: 3 rounds (`k9`, `bit`,
    `copy`), each from a new `FULL(A1)` and `FULL(A2)` with `AA2`. (a) `PUT` aadhaar,
    `{ version: 5, aadhaar: null }`: `200`, version 6, `aadhaar` null; the 2 columns of `u1` are
    null; 1 `audit_event` `profile.aadhaar_remove` with `old_value`
    `{ aadhaar: { redacted: true, changed: true } }` and `new_value` `{ aadhaar: null }`; the
    `audit_change` row has the marker in `old_row` and JSON null in `new_row`; 1 log line
    `profile_updated` with `section` `aadhaar`, `result` `changed`; no line
    `aadhaar_decrypt_failed` and no `profile_update_failed` for the request. (b) the same with
    version 6: `200`, version 6, in `expectNoChange`, 1 line `profile_updated` with `result`
    `unchanged`. (c) a 4th round from `bit`: version 4: `expectError(res, 409, 'profile_changed')`
    in `expectNoChange`; no line `aadhaar_decrypt_failed`. In each round the row of `u2` is the
    same as before.
  - `it('TC-R1-12-78 a new number replaces an unreadable number', ...)`: the same 3 rounds. (a)
    `{ version: 5, aadhaar: '4567 8901 2341' }`: `200`, version 6, `aadhaar`
    `toStrictEqual({ last4: '2341' })`; `aadhaar_key_id` `k2`; 40 new bytes; the test decrypts
    them with `KEY2` and the additional data `aadhaar:v1:<u1>:k2` and gets `456789012341`; 1
    `audit_event` `profile.aadhaar_set` with the marker in `old_value` and in `new_value`;
    exactly 1 line `aadhaar_decrypt_failed` (the keys of TC-R1-12-60; `keyId` `k9`, `k2`, `k2`
    for the 3 rounds) and 1 line `profile_updated` with `result` `changed`. (b) the same request
    again with version 5: `200`, version 6, in `expectNoChange`; no line
    `aadhaar_decrypt_failed`. (c) a 4th round from `bit`: version 5 and `2341 2341 2346`: `200`,
    version 6, `{ last4: '2346' }`, new bytes with `k2`. (d) a 5th round from `k9`: version 4 and
    `4567 8901 2341`: `409` `profile_changed` in `expectNoChange`. In the `copy` round: no
    `res.text` of a request of `A1` contains `1012`, and the row of `u2` still decrypts to `AA2`.
  - `it('TC-R1-12-79 a save of another section does not touch the Aadhaar columns', ...)`:
    `FULL(A1)`, `FULL(A2)` with `AA2`, `bad(w, 'bit', u1)`. `X0` = the bytes and the key ID of
    `u1`. With `K1` and the current version: (a) personal with `fatherName`
    `SUBRATA KUMAR MONDAL`; (b) address with `ADDR2`, same `true`; (c) education `[]`; (d)
    languages `[{ language: 'bengali', ability: 'read_write_speak' }]`: `200`, versions 6, 7, 8,
    9; each answer has `aadhaar` `toStrictEqual({ unreadable: true })` and the new values of the
    section; after each, the 2 columns are equal to `X0` (the bytes as `Buffer`); each
    `audit_change` row has `{ redacted: true, changed: false }` for `aadhaar_ciphertext` in
    `old_row` and `new_row`, and the same `aadhaar_key_id` in both; no `old_value` or `new_value`
    of the 4 `audit_event` rows has the key `aadhaar`. (e) the request of (a) again with version
    5: `200`, version 9, in `expectNoChange`, `{ unreadable: true }`. (f) from a new `FULL(A1)`
    with `bad(w, 'k9', u1)`: the request of (a): `200`, version 6, the same checks. Each of the 6
    requests gives exactly 1 line `aadhaar_decrypt_failed` for its `requestId`, no
    `profile_update_failed`, and no status `500`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-unreadable.test.ts`
      Expected: FAIL: each request on a row with an unreadable number gives `500`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-77, TC-R1-12-78, TC-R1-12-79"`
- [ ] **Step 4: Write the code.** Change the comment at the top of `profile.service.ts`.
- [ ] **Step 5: Run.** `pnpm --filter api test` Expected: PASS (also TC-R1-12-53 to -58 and
      TC-R1-12-10: the Aadhaar route did not change for a readable number).
- [ ] **Step 6: Commit.** `git commit -m "feat(api): removal, replace and other saves work with an unreadable Aadhaar number"`

## Task 36: The secret search with the new flows (guard task)

**Depends on:** Task 35. **Test case:** TC-R1-12-61.

**Files:**

- Modify (tests): `apps/api/test/profile-secrets.test.ts`

- [ ] **Step 1: Change the test.**
      `it('TC-R1-12-61 the Aadhaar number is only in the column aadhaar_ciphertext', ...)`: add
      the flows of TC-R1-12-77, TC-R1-12-78 and TC-R1-12-79 (1 round each, with `bad`) and the
      `GET` requests of TC-R1-12-59 and TC-R1-12-60 to the flows of the test. The places that
      the test reads do not change. New assertion: each answer body with the key `aadhaar` has
      null, an object with only the key `last4` (4 digits), or exactly `{ unreadable: true }`.
      `expectNoSecret` uses `secretTexts(world)`, read after each flow (the stored bytes change).
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-secrets.test.ts`
      Expected: PASS (guard test).
- [ ] **Step 3: Show that the test can fail.** In `AadhaarReader`, add `keyId` and the hex of the
      bytes as a field `bytes` to the log line: the test fails. Undo. Write the result in the
      pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-61 (guard test, flows with an unreadable number)"`

## Task 37: A lone surrogate gives `422` at the API (guard task)

**Depends on:** Tasks 22, 33. **Test case:** TC-R1-12-89.

**Files:**

- Create (tests): `apps/api/test/profile-surrogate.test.ts`

No product code changes: the rule is in Tasks 22 and 25.

- [ ] **Step 1: Write the test.**
      `it('TC-R1-12-89 a lone surrogate in a text field gives 422, not 500', ...)`: a log
      recorder on `C`. `A1` with `PERS1`, `ADDR1` and `EDU1`, version 3. Each body is a raw JSON
      text with the escape as written (for example the 6 characters `\ud800`): build the text
      with `JSON.stringify` of the valid body and replace a marker text with the escape; send it
      with `world.put(section, K1, text, { headers: { 'Content-Type': 'application/json' } })`.
      (a) `fatherName` `"SUBRATA \ud800"`:
      `expectFieldErrors(res, [{ path: 'fatherName', code: 'name_invalid' }])`. (b) `motherName`
      `"\udc00"`: `motherName` `name_invalid`. (c) `permanent.line` `"12/3 Road \ud800"`; (d)
      `permanent.postOffice` `"Usha\udfffgram"`; (e) `permanent.railwayStation` `"\ude00\ud83d"`;
      (f) `permanent` = `ADDR3` with `districtName` `"Sample \ud800"`; (g) `items.0.board`
      `"WB \ud800 Board"`; (h) `items.0.rollNumber` `"0412\udbff"`: each
      `[{ path: <the path>, code: 'invalid_character' }]`. (i) `aadhaar`
      `"2341 2341 234\ud800"`: `res.body` `toStrictEqual({ error: 'aadhaar_invalid', requestId })`
      with `422`. (j) `permanent.districtCode` `"TD1\ud800"`: `400` `bad_request`. (k)
      `permanent.line` `"12/3 Road 😀"`: `200`; `convert_to(perm_line, 'UTF8')` ends with the
      bytes `f0 9f 98 80`. (a) to (j) are in `expectNoChange`. After all requests: the JSON text
      of the profile row has no U+FFFD; no status is `500`; no log line `profile_update_failed`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-surrogate.test.ts`
      Expected: PASS (guard test).
- [ ] **Step 3: Show that the test can fail.** Take the range `0xD800..0xDFFF` out of
      `isForbidden` of `text.ts`; build `@prb/profile`: (c) fails (`500`, or `200` with U+FFFD in
      the row). Undo and build. Write the result in the pull request text.
- [ ] **Step 4: Commit.** `git commit -m "test: TC-R1-12-89 (guard test, lone surrogate)"`

## Task 38: Portal texts and keys

**Depends on:** Tasks 22, 25. **Test case:** TC-R1-12-82.

**Files:**

- Modify: `packages/ui/i18n/en.json`, `packages/ui/i18n/bn.json`,
  `apps/portal/components/profile/messages.ts`
- Modify (tests): `apps/portal/test/profile-messages.test.ts`

**Interfaces (exact):** `CATEGORY_KEYS` has the keys `UR`, `SC`, `ST`, `OBC`, `EWS`, in this
order, with the values `profile.category.<code>`. `ERROR_KEYS` loses the 4 keys
`profile.error.subdivisionCode.*` and gets the new keys below.

New keys (`en.json`; `bn.json` gets each key):

| Key                                                 | English text                                           |
| --------------------------------------------------- | ------------------------------------------------------ |
| `profile.category.OBC`                              | Other Backward Classes (OBC)                           |
| `profile.category.EWS`                              | Economically Weaker Sections (EWS)                     |
| `profile.aadhaar.unreadable`                        | We cannot read your Aadhaar number. Enter it again.    |
| `profile.aadhaar.enterAgain`                        | Enter it again                                         |
| `profile.field.state`                               | State                                                  |
| `profile.select.state`                              | Select state                                           |
| `profile.error.stateCode.required`                  | Select your state                                      |
| `profile.error.stateCode.master_unknown`            | This state is not in the list now. Select another one. |
| `profile.error.stateCode.master_inactive`           | This state is not in the list now. Select another one. |
| `profile.error.districtName.required`               | Enter your district                                    |
| `profile.error.policeStationName.required`          | Enter your police station                              |
| `profile.error.districtName.too_long`,              | The words of `profile.error.postOffice.too_long`,      |
| `profile.error.policeStationName.too_long`          | with the name of the field                             |
| `profile.error.districtName.invalid_character`,     | The words of                                           |
| `profile.error.policeStationName.invalid_character` | `profile.error.postOffice.invalid_character`           |
| `profile.error.districtCode.not_allowed`,           | This field is not used for the state that you          |
| `profile.error.policeStationCode.not_allowed`,      | selected                                               |
| `profile.error.districtName.not_allowed`,           |                                                        |
| `profile.error.policeStationName.not_allowed`       |                                                        |

Changed key: `profile.error.policeStationCode.master_mismatch` is
`Select a police station of the chosen district`.

Removed keys (both files): `profile.category.OBC-A`, `profile.category.OBC-B`,
`profile.field.subdivision`, `profile.select.subdivision`, and the 4 keys
`profile.error.subdivisionCode.*`.

Bengali texts (`bn.json`). TC-R1-12-82 gives 3: `profile.category.OBC` `অন্যান্য অনগ্রসর শ্রেণি
(ওবিসি)`; `profile.category.EWS` `আর্থিকভাবে দুর্বল শ্রেণি (ইডব্লিউএস)`;
`profile.gender.transgender` `রূপান্তরকামী` (it is in the file now; the test pins it). Proposals of
the planner (P31): `profile.aadhaar.unreadable` `আমরা আপনার আধার নম্বর পড়তে পারছি না। আবার লিখুন।`;
`profile.aadhaar.enterAgain` `আবার লিখুন`; `profile.field.state` `রাজ্য`. For each other new key,
write the Bengali text in the words of the `bn.json` text of the same key for the district (for
example `profile.select.district`, `profile.error.districtCode.required`), with `রাজ্য` (state),
`জেলা` (district) or `থানা` (police station). Each Bengali value is NFC.

- [ ] **Step 1: Write the failing tests.** `apps/portal/test/profile-messages.test.ts`:
  - `it('TC-R1-12-82 the category, gender, state and Aadhaar texts are in en and bn', ...)`:
    `CATEGORIES` is `toStrictEqual(['UR', 'SC', 'ST', 'OBC', 'EWS'])`; `GENDERS` is
    `toStrictEqual(['male', 'female', 'transgender'])`; `Object.keys(CATEGORY_KEYS)` is the same
    5 codes in this order. `en.json`: the 5 texts `Unreserved (UR)`, `Scheduled Caste (SC)`,
    `Scheduled Tribe (ST)`, `Other Backward Classes (OBC)`, `Economically Weaker Sections (EWS)`.
    `bn.json`: the same 5 keys; the 2 texts of TC-R1-12-82 for `OBC` and `EWS`; each value is
    equal to its `normalize('NFC')` and matches `/[ঀ-৿]/`. No key of the 2 files starts
    with `profile.category.OBC-`. `bn.json` `profile.gender.transgender` is `রূপান্তরকামী`. The
    keys `profile.aadhaar.unreadable`, `profile.aadhaar.enterAgain` and `profile.field.state` are
    in both files, with a Bengali letter in the `bn.json` value. No key of the 2 files has the
    text `subdivision`.
  - In the same test: for each pair of field and code that TC-R1-12-84, TC-R1-12-87 and
    TC-R1-12-89 give, `errorKey('address', path, code)` (or the section of the pair) is not
    `profile.error.generic`, and the key is in both files. The pairs: `districtCode`
    `not_allowed`, `required`; `policeStationCode` `not_allowed`, `required`, `master_mismatch`,
    `master_inactive`; `districtName` `required`, `too_long`, `not_allowed`, `invalid_character`;
    `policeStationName` `required`, `too_long`, `not_allowed`; `stateCode` `required`,
    `master_unknown`, `master_inactive`; `pinCode` `pin_invalid`; `fatherName` `name_invalid`;
    `motherName` `name_invalid`; `line`, `postOffice`, `railwayStation`, `board`, `rollNumber`
    `invalid_character`.
  - Change `TC-R1-12-68 (texts) ...`: the paths of the address form have no `subdivisionCode`,
    and have `stateCode`, `districtName` and `policeStationName`.
- [ ] **Step 2: Run.** `pnpm --filter portal exec vitest run test/profile-messages.test.ts`
      Expected: FAIL: `CATEGORY_KEYS` has `OBC-A`; the key `profile.category.EWS` is not there.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-82"`
- [ ] **Step 4: Write the code.** The 2 JSON files and `messages.ts`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/ui test && pnpm --filter portal exec vitest run test/profile-messages.test.ts`
      Expected: PASS. (`pnpm --filter portal typecheck` fails until Task 40.)
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): texts for 5 categories, the state and an unreadable Aadhaar number"`

## Task 39: Portal address form: state select, no subdivision select

**Depends on:** Tasks 29, 38. **Test cases:** TC-R1-12-68, TC-R1-12-69, part of TC-R1-12-64.

**Files:**

- Modify: `apps/portal/lib/candidate-api.client.ts`,
  `apps/portal/components/profile/MasterSelects.tsx`, `AddressFields.tsx`, `AddressForm.tsx`
- Modify (tests): `apps/portal/e2e/profile/world.ts`, `address-form.spec.ts`,
  `apps/portal/test/profile-client.test.ts`, `apps/portal/test/profile-rules.test.ts`

**Interfaces (exact):**

```ts
// candidate-api.client.ts
export type MastersPath = 'states' | 'districts' | `districts/${string}/police-stations`;

// MasterSelects.tsx
// The stored place of an address. '' is "no value".
export interface AddressPlace {
  stateCode: string;
  districtCode: string;
  policeStationCode: string;
  districtName: string;
  policeStationName: string;
}
export interface MasterSelectsProps {
  lang: Lang;
  prefix: string;
  stored: AddressPlace | undefined;
  errorOf: (field: string) => string | undefined;
  children?: ReactNode;
}
```

Rules (exact):

- `MasterSelects` shows, in this order: the select `State` (`${prefix}.stateCode`, the list of
  `loadMasters('states')`, the empty option `Select state`), then the district field, then the
  police station field.
- No state is selected: `District` and `Police station` are 2 disabled selects with only their
  empty option.
- The state is `WEST_BENGAL_STATE_CODE` (import it from `@prb/profile/rules`; no text `'WB'` in
  `apps/portal`): `District` is a select (`${prefix}.districtCode`, the list of
  `loadMasters('districts')`). `Police station` is a select (`${prefix}.policeStationCode`, the
  list of ``loadMasters(`districts/${code}/police-stations`)``). It is disabled until a district
  is selected. A change of the district gives it a new React `key`, so it has no selected value.
- Another state: `District` and `Police station` are 2 `TextField` (`${prefix}.districtName`,
  `${prefix}.policeStationName`), empty or with the stored names. The page has no select for them.
- A change of the state gives the 2 lower fields a new `key`.
- The page has no field with the label `Subdivision`.
- A stored code that is not in its list shows as no selection. A list that does not load shows
  the notice `profile.mastersFailed`, and its select stays disabled.
- `AddressForm.addressOf` builds an `AddressInput`: `stateCode` `''` gives null. For West Bengal:
  an empty code gives null, and the 2 names are null. For another state: the 2 codes are null, and
  the 2 names are the texts of the fields. For no state: the 4 values are null.
- The browser check is `checkAddress` of `@prb/profile/rules` only. 1 filter stays: when
  `${prefix}.districtCode` has the code `required`, the form drops the `required` error of
  `${prefix}.policeStationCode` (that select is disabled, so a link to it does nothing).
- `AddressFields` gives `stored` from the view: the codes of `state`, `district`, `policeStation`
  (or `''`), and `districtName`, `policeStationName` (or `''`).

`e2e/profile/world.ts`: `PERS1`, `ADDR1`, `ADDR2` and the new `ADDR3` have the values of
"Conventions of the tests (Part 2)". `reset()` also runs `delete from public.state` (after
`district`).

- [ ] **Step 1: Write the failing tests.**
  - `apps/portal/test/profile-client.test.ts`: `TC-R1-12-69 (client) ...`: `loadMasters('states')`
    and `loadMasters('districts/TD1/police-stations')` call
    `/candidate/v1/masters/states` and `/candidate/v1/masters/districts/TD1/police-stations`.
  - `apps/portal/test/profile-rules.test.ts`: `TC-R1-12-64 (portal sources) ...`: add: no source
    file of `apps/portal` (without `e2e` and `test`) contains `'WB'`, `"WB"` or `` `WB` ``;
    `MasterSelects.tsx` and `AddressForm.tsx` import from `@prb/profile/rules`; no source file
    contains `subdivision` (any letter case).
  - `address-form.spec.ts`:
    - `test('TC-R1-12-68 the browser check runs at Save; the server check still runs', ...)`:
      `A2` with `PERS1`, version 1. (a) Open `Edit address`. Select `West Bengal`, select
      `Paschim Bardhaman`, fill the other values of `ADDR1`, select no police station, type the
      PIN code `71330`. `Save`. No request with the method `PUT` goes out. `getByRole('alert')`
      has the title `There are 2 problems` and the links `Select your police station` and
      `Enter the PIN code as 6 digits, like 713303`; the alert has the focus; a click on each
      link moves the focus to its field; each of the 2 fields has `aria-invalid="true"` and an
      `aria-describedby` whose element has the error text. (b) Correct the 2 fields. With
      `page.route('**/candidate/v1/profile/address', ...)`, change
      `permanent.policeStationCode` to `TP211` in the body (the district stays `TD1`). `Save`:
      the answer is `422`; the summary has the title of `errsum.one` of `en.json` and 1 link;
      under `Police station` the page shows the text of
      `profile.error.policeStationCode.master_mismatch` of `en.json`
      (`Select a police station of the chosen district`); the profile row is the same as before.
    - `test('TC-R1-12-69 the state, the district and the police station depend on each other', ...)`:
      keyboard only. The options of `State` are
      `['Select state', 'Test State One', 'Test Union Territory', 'West Bengal']` (no
      `Closed State`). Before a state is selected: `District` and `Police station` are disabled.
      After `West Bengal`: `District` is a `select` with
      `['Select district', 'Nadia', 'Paschim Bardhaman']`, and `Police station` is disabled.
      After `Paschim Bardhaman`: `Police station` has `Asansol (North)`, `Asansol (South)`,
      `Durgapur` after the empty option (no `Closed PS`, no `Hidden PS`). After
      `Asansol (North)` and then `Nadia`: `Police station` has the value `''` and only `Kotwali`
      after the empty option. `getByLabel('Subdivision')` has the count 0. After
      `Test State One`: `getByLabel('District')` and `getByLabel('Police station')` are `input`
      elements of the type `text` with the value `''`; the fieldset has only 1 `select` (the
      state).
    - Change the 2 support tests `TC-R1-12-68 (empty selects)` and `TC-R1-12-69 (load failure)`
      for the new fields. Keep their intent.
- [ ] **Step 2: Run.** `pnpm --filter portal exec vitest run test/profile-client.test.ts test/profile-rules.test.ts; pnpm build && pnpm --filter portal exec playwright test --project=profile e2e/profile/address-form.spec.ts`
      Expected: FAIL: the portal build fails (types), and the form has no field `State`.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-64 (portal sources), TC-R1-12-68, TC-R1-12-69"`
- [ ] **Step 4: Write the code.** The build of the portal can pass only after Task 40
      (`format.ts` and `ProfileScreen.tsx` use the old view). To run the e2e tests of this task,
      do the type changes of Task 40 step 4 for `format.ts` and `ProfileScreen.tsx` in the
      smallest form here (the address text and the Aadhaar row compile; their final form and
      their tests are in Task 40).
- [ ] **Step 5: Run.** `pnpm --filter portal exec vitest run && pnpm build && pnpm --filter portal exec playwright test --project=profile e2e/profile/address-form.spec.ts`
      Expected: PASS for these files (`TC-R1-12-75` of the same file too).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): address form with a state; no subdivision select"`

## Task 40: Portal read view: state in the address, unreadable Aadhaar row

**Depends on:** Tasks 35, 39. **Test cases:** TC-R1-12-65, TC-R1-12-81.

**Files:**

- Modify: `apps/portal/components/profile/format.ts`, `ProfileScreen.tsx`
- Modify (tests): `apps/portal/e2e/profile/world.ts`, `read-view.spec.ts`, `error-page.spec.ts`,
  `apps/portal/test/profile-format.test.ts`
- Create (tests): `apps/portal/e2e/profile/aadhaar-unreadable.spec.ts`

**Interfaces (exact):**

```ts
// format.ts
// `${line}, ${police station}, ${district}, ${state} ${pinCode}`. The police station and the
// district: the master name of the language, or the free-text name for another state. The state:
// the master name of the language.
export function addressLine(address: AddressView, lang: Lang): string;

// e2e/profile/world.ts (World)
// BAD(bit) or BAD(k9) of the test-case file on the row of the account, as prb_migrator with
// prb.actor_id dba-test and prb.reason test. It replaces breakStoredAadhaar.
badAadhaar(accountId: string, kind: 'bit' | 'k9'): Promise<void>;
// Takes the SELECT right on candidate_profile from prb_app, so each profile read of C gives 500.
// reset() gives the right back (`grant select on candidate_profile to prb_app`).
breakProfileRead(): Promise<void>;
```

The Aadhaar row of the read view:

- `aadhaar` null: `Not given` and the action `Change` (as today).
- `{ last4 }`: `XXXX XXXX <last4>`, `Change`, `Remove` (as today).
- `{ unreadable: true }`: the text of `profile.aadhaar.unreadable`, a link with the text of
  `profile.aadhaar.enterAgain` to `?edit=aadhaar`, and `Remove` (to `?edit=aadhaar&remove=1`). No
  `Change`, no `XXXX XXXX`, no `Not given`. Use `'unreadable' in profile.aadhaar` to tell the 2
  objects apart.

- [ ] **Step 1: Write the failing tests.**
  - `profile-format.test.ts`: `TC-R1-12-65 (format) ...`: `addressLine` of the view of `ADDR1` in
    `en` is `12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman, West Bengal 713303`;
    in `bn` it has `আসানসোল (উত্তর)`, `পশ্চিম বর্ধমান` and `পশ্চিমবঙ্গ`. Of the view of `ADDR3` in
    `en`: `45 Lake View Road, Sample Town, Sample District, Test State One 560001`.
  - `read-view.spec.ts`: `TC-R1-12-65 ...`: the category row shows
    `Other Backward Classes (OBC)`; the address row shows
    `12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman, West Bengal 713303` and
    `Same as the permanent address`. The other assertions stay.
  - `aadhaar-unreadable.spec.ts`:
    `test('TC-R1-12-81 the read view shows an unreadable Aadhaar number with an action', ...)`:
    `FULL(A1)`, `world.badAadhaar(u1, 'bit')`, `A1` logged in, a recorder of the answer bodies.
    (a) `/profile`: the `h1` `Your profile` is visible (no error page); the Aadhaar row has the
    text of `profile.aadhaar.unreadable` of `en.json` and a link with the text of
    `profile.aadhaar.enterAgain` whose `href` ends with `?edit=aadhaar`; the row has no text
    `XXXX XXXX` and no text `Not given`; the other sections show their values;
    `5 of 5 sections complete`. (b) Select the link, type `4567 8901 2341`, `Save`: the read view
    shows `XXXX XXXX 2341` and `getByRole('status')` has the text of `profile.saved.aadhaar`. (c)
    `world.badAadhaar(u1, 'bit')` again; `/bn/profile`: `html` has `lang="bn"`; the row has the
    `bn.json` texts of the 2 keys. (d) `/profile`: select `Remove` on the Aadhaar row and
    confirm: the row shows `Not given`. (e) `axeViolations` on the pages of (a) and (c):
    `toEqual([])`. In all steps: no recorded answer body and no `page.content()` contains
    `456789012341`, `4567 8901 2341`, `234123412346`, or the hex or base64 form of the stored
    bytes (`world.secretTexts()`).
  - `error-page.spec.ts`: the test `R1-12 base: an error of C shows the error page ...` uses
    `world.breakProfileRead()` in place of `breakStoredAadhaar` (P29). The assertions stay.
- [ ] **Step 2: Run.** `pnpm --filter portal exec vitest run test/profile-format.test.ts; pnpm build && pnpm --filter portal exec playwright test --project=profile e2e/profile/read-view.spec.ts e2e/profile/aadhaar-unreadable.spec.ts e2e/profile/error-page.spec.ts`
      Expected: FAIL: the address text has no state; the Aadhaar row has no text for an
      unreadable number.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-65, TC-R1-12-81"`
- [ ] **Step 4: Write the code.**
- [ ] **Step 5: Run.** `pnpm --filter portal typecheck && pnpm --filter portal test && pnpm build && pnpm --filter portal exec playwright test --project=profile e2e/profile/read-view.spec.ts e2e/profile/aadhaar-unreadable.spec.ts e2e/profile/error-page.spec.ts e2e/profile/aadhaar-form.spec.ts e2e/profile/session.spec.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): state in the address text; unreadable Aadhaar row"`

## Task 41: Portal: Bengali profile and the full flow with the new address

**Depends on:** Task 40. **Test cases:** TC-R1-12-70, TC-R1-12-76.

**Files:**

- Modify (tests): `apps/portal/e2e/profile/bengali.spec.ts`, `full-flow.spec.ts`, `a11y.spec.ts`,
  `list-forms.spec.ts` and `personal-form.spec.ts` (only where a test has an old value)
- Modify: a file of `apps/portal/components/profile` only when a test of this task shows a fault

- [ ] **Step 1: Change the tests.**
  - `bengali.spec.ts`: `TC-R1-12-70 ...`: after the save of the father's name, open the Bengali
    `Edit` of the address. The state options contain `পশ্চিমবঙ্গ`; the district options contain
    `নদিয়া` and `পশ্চিম বর্ধমান`; the police station options contain `আসানসোল (উত্তর)`. The page has
    no select or label with the `bn.json` text that Task 38 removed. The category row shows the
    `bn.json` text of `profile.category.OBC`. The other assertions stay.
  - `full-flow.spec.ts`: `TC-R1-12-76 ...`: the address step: the permanent address with the
    values of `ADDR1` (`West Bengal`, `Paschim Bardhaman`, `Asansol (North)`); communication
    `No`; then `Test State One`, the text `Sample District` in `District`, `Sample Town` in
    `Police station`, and the other values of `ADDR3`. After the reload:
    `5 of 5 sections complete`; the address for communication shows `Sample District`,
    `Sample Town` and `Test State One`; Aadhaar shows `XXXX XXXX 2346`. The `action` values of
    the `audit_event` rows of `A3` after `account.register` are exactly
    `['profile.personal_update', 'profile.aadhaar_set', 'profile.address_update', 'profile.education_update', 'profile.languages_update']`.
    `world.checkChain()` gives no break.
  - `a11y.spec.ts` (TC-R1-12-74, no new intent): the address form with the 2 errors of
    TC-R1-12-68 uses the new steps (state, district, no police station, PIN code `71330`). Add
    the address form with `Test State One` selected to the pages of the `axe` run.
- [ ] **Step 2: Run.** `pnpm build && pnpm --filter portal exec playwright test --project=profile`
      Expected: the tests of this task that use an old step FAIL before the change of the test
      (no select `Subdivision`). After the change: PASS. If TC-R1-12-70 or TC-R1-12-76 fails
      after the change, it shows a fault of Tasks 38 to 40: commit the test as red, then repair
      the code.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-70, TC-R1-12-76"` (when a test
      passes at once: write "guard tests" in the message, show 1 failure for each test case, for
      example show `nameEn` for `bn` in the state select, and write the result in the pull
      request text).
- [ ] **Step 4: Write the code** (only when step 2 shows a fault).
- [ ] **Step 5: Run.** `pnpm --filter portal typecheck && pnpm --filter portal test && pnpm --filter portal test:e2e`
      Expected: PASS (all projects of the portal).
- [ ] **Step 6: Commit.** `git commit -m "feat(portal): Bengali profile and full flow with the state"`

## Task 42: README, the masters file format, and the full gate

**Depends on:** Task 41. **Test case:** TC-R1-12-88.

**Files:**

- Modify: `README.md`
- Create (tests): `packages/repo-tests/src/readme-masters.test.ts`

- [ ] **Step 1: Write the failing test.** `readme-masters.test.ts`:
      `it('TC-R1-12-88 the README gives the JSON format of the masters file', ...)`: read
      `README.md`. Under the heading `### The masters loader` (up to the next heading of level 2
      or 3) there is exactly 1 heading `#### The masters file`. The text of this section (up to
      the next heading) contains each of `` `states` ``, `` `districts` ``, `` `subdivisions` ``,
      `` `policeStations` ``, `` `code` ``, `` `nameEn` ``, `` `nameBn` ``, `` `active` ``,
      `` `districtCode` ``, `` `subdivisionCode` ``, `` `WB` ``, `` `master_wb_required` ``,
      `` `master_row_missing` `` and `` `"active": false` ``. The section has exactly 1 code
      block that starts with ` ```json `. `parseMastersFile(block)` does not throw, and each of
      its 4 lists has 1 row or more. Each row of the result is `toStrictEqual` a row of
      `parseMastersFile(<the text of M0>)` with the same code in the same list.
- [ ] **Step 2: Run.** `pnpm --filter @prb/repo-tests exec vitest run src/readme-masters.test.ts`
      Expected: FAIL: the heading `#### The masters file` is not there.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-88"`
- [ ] **Step 4: Write the documents.** `README.md`, section "Candidate profile":
  - The first paragraphs: the state, district, subdivision and police station masters; there is
    no real master data yet; the real masters come later in a different change, with the same
    loader and file format; no row comes from the legacy system.
  - "Profile routes": `aadhaar` is `null`, `{ "last4" }` or `{ "unreadable": true }`. `category`:
    `UR`, `SC`, `ST`, `OBC`, `EWS`. An address is
    `{ stateCode, line, districtCode, districtName, policeStationCode, policeStationName, postOffice, pinCode, railwayStation }`,
    with the rule of West Bengal (`WB`) and of another state. The address view has `state`,
    `district`, `districtName`, `subdivision`, `policeStation`, `policeStationName`. The masters
    routes are `GET /masters/states`, `GET /masters/districts`,
    `GET /masters/districts/:code/police-stations`. Remove the 2 rows with `subdivisions`.
  - "The version rule": the order of the checks of Part 2. A stored number that does not decrypt
    never stops a request: the read gives `{ "unreadable": true }`; the removal does not
    decrypt; a new number replaces it; a save of another section does not touch the 2 Aadhaar
    columns.
  - "Profile error codes": `internal_error` has no Aadhaar cause.
  - "Field codes": the limits `districtName` 100 and `policeStationName` 100; `not_allowed` also
    for a field that the state of the address does not use; `master_mismatch`: the police station
    is not in the district; `invalid_character` also for a lone surrogate; `name_invalid` also
    for a lone surrogate in a name.
  - "Profile audit actions": an address value has the 9 keys; the subdivision is only in
    `audit_change`.
  - "Profile log events": `aadhaar_decrypt_failed`: the answer is not `500`; the line comes at
    most 1 time for each request; what the operator does (put the old key back in the ring, or
    the candidate enters the number again).
  - "The masters loader": the 4 keys; the error `master_wb_required`; and the new section
    `#### The masters file` with: the 4 lists and their row keys; the code pattern
    `^[A-Z0-9]{1,16}$`; names of 1 to 100 code points, stored in NFC; the rule that the row `WB`
    must be in `states` and active; the rule that the file must hold each row of the tables (a
    row becomes inactive with `"active": false`); the rule that a row never moves to another
    parent; and exactly 1 `json` block with these rows of `M0`: the states `WB` and `TST1`, the
    district `TD1`, the subdivision `TS11`, the police station `TP111`.
  - "The profile screens of the portal": the state select, the 2 forms of the district and police
    station fields, no subdivision select, the unreadable Aadhaar row.
  - "Database operations (runbook)", only if it names the profile tables: 5 tables.
- [ ] **Step 5: Run the full gate commands.**

  ```sh
  pnpm install --frozen-lockfile
  pnpm lint && pnpm typecheck && pnpm format:check
  pnpm test:ci
  pnpm --filter portal --filter console --filter ui-gallery test:e2e
  pnpm --filter otp test:timing:ci && pnpm --filter api test:timing:ci && pnpm --filter worker test:timing:ci
  ```

  Expected: PASS. Line coverage of `packages/profile`, `packages/db`, `apps/api` and
  `packages/ui` is 80 % or more. Search the sources (not `docs`, not `packages/rules`) for
  `OBC-A`, `subdivisionCode`, `listSubdivisions`, `breakStoredAadhaar` and `aadhaarLast4`: no
  match is left.

- [ ] **Step 6: Commit.** `git commit -m "docs: profile README for the owner review; masters file format"`
      Then change the pull request text: the list of "Changes outside the item's own files
      (Part 2)" and the results of the guard tasks.

---

## Tests of other items that change (Part 2)

| Test case                       | File                                          | Change                                  | Task   |
| ------------------------------- | --------------------------------------------- | --------------------------------------- | ------ |
| TC-R1-06-58                     | `apps/api/test/account-routes.test.ts`        | The 9 routes of R1-12 are: the profile  | 28, 29 |
|                                 |                                               | `GET`, the 5 `PUT`, and the masters     |        |
|                                 |                                               | routes `states`, `districts`,           |        |
|                                 |                                               | `districts/:code/police-stations`.      |        |
| The lists of the central tables | `packages/db/test/audit-triggers.test.ts`,    | The table `state` (key `code`; `SELECT` | 20     |
| (R1-03, R1-42)                  | `delete-guard-refusal.test.ts`,               | for `prb_app` and `prb_read`).          |        |
|                                 | `packages/audit/test/with-audit.test.ts`      |                                         |        |
| TC-R1-06-10, TC-R1-42-68        | `packages/db/test/audit-redaction*.test.ts`,  | No change. The function bodies and the  | none   |
|                                 | `packages/repo-tests/src/audit-files.test.ts` | digest do not change.                   |        |

## Changes outside the item's own files (Part 2)

The item's own files are as in Part 1. These changes of Part 2 are outside them.

| File                                                 | Change                                    | Task   |
| ---------------------------------------------------- | ----------------------------------------- | ------ |
| `packages/db/test/audit-triggers.test.ts`,           | The table `state` in the lists.           | 20     |
| `packages/db/test/delete-guard-refusal.test.ts`,     |                                           |        |
| `packages/audit/test/with-audit.test.ts`             |                                           |        |
| `packages/repo-tests/src/profile-boundaries.test.ts` | `state` in the pattern of profile tables. | 27     |
| `apps/api/test/account-routes.test.ts`               | TC-R1-06-58: the 3 masters routes.        | 28, 29 |
| `packages/ui/i18n/en.json`, `bn.json`                | New, changed and removed keys.            | 38     |
| `README.md`                                          | The section "Candidate profile".          | 42     |

Not touched: `packages/drives`, `packages/drive-config`, `packages/rules`, the admin group of
`apps/api`, each drive migration file, `packages/db/src` (no source change in Part 2),
`packages/http`, `apps/api/src/common`, `apps/api/src/app.factory.ts`, `apps/api/src/groups.ts`,
`.env.example`, `packages/ui/src`. No new migration file. No new dependency.

## Notes for the lead agent (Part 2)

1. **The migration file changes in place.** A database that has the old file applied (a local dev
   stack) does not get the new columns. Make the local databases again. The test containers are
   new at each run. If the runner keeps a checksum of an applied file, it refuses the changed
   file on an old database: this is correct.
2. **`packages/rules` (R1-09) uses `OBC-A` and `OBC-B`** in its test vectors and fixtures. Part 2
   does not touch that package. The lead agent decides with the owner when the rule engine gets
   the 1 `OBC` category.
3. **Guard tasks.** Tasks 30, 31, 32, 33, 36 and 37 (and possibly 41) add tests that can pass at
   once. Each names the change that must make it fail. The pull request text gets the results.
4. **Checks that fail between tasks.** See "Task order and the state of the build". The branch
   passes all checks again only at the end of Task 42.
5. **The error page test of the portal (P29).** It needed a `500` of `C`, and it used an
   unreadable Aadhaar number for this. That gives `200` now. Task 40 takes the `SELECT` right from
   `prb_app` for the test and gives it back in `reset()`. If the lead agent wants another way,
   change Task 40.
6. **Bengali texts (P31).** The planner wrote 3 Bengali texts and asks the implementer for the
   others in the words of the texts next to them. A person who reads Bengali must check them.
7. **The unreadable Aadhaar row keeps `Remove` (P28).** TC-R1-12-81 (d) uses it. The row has no
   `Change`, because `Enter it again` opens the same form.
8. **TC-R1-12-13 and `request_id`.** Part 1 says "its `request_id`" for the `audit_change` rows of
   a load. The test-case file says `request_id` null (the R1-03 rule for a login that is not
   `prb_app`). Task 23 follows the test-case file. If the built test has another assertion that
   passes, keep it and tell the test designer.
9. **The view change is in Task 34 (P32).** It is a change of `packages/profile` in an API task.
   This keeps the API tests of Tasks 28 to 33 correct.
10. **`listSubdivisions` and `listPoliceStations`** go away in Task 28, not in Task 26, because
    the masters controller imports them until then.
11. **The district list has no state.** `GET /masters/districts` gives the districts of West
    Bengal. The table `district` has no state column (P25). When the real masters come, this does
    not change.
12. **Library facts.** Part 2 uses no new library function. The planner did not check 2 small
    points in the documents: that superagent sends a string body as it is when the
    `Content-Type` is set (Task 37 step 1; if not, use `Buffer.from(text)`), and that the
    PostgreSQL error object of `pg` has the field `constraint` (Task 19 uses it; the tests of
    R1-06 already use `sqlState`).

## Design conflicts (Part 2)

None. No decision of the design changes. The owner answers of 2026-12-09 are in the test-case
file. The points that the owner did not state are in "Planner decisions of Part 2".
---

# Part 2b: masters file format (owner answer 2026-12-09)

The owner gave a second answer to Q7 on 2026-12-09. It changes the format of the masters file.
The test designer changed the test-case file first (commit `9a4eb0c`). It has 95 cases now:
TC-R1-12-01 to TC-R1-12-89 and TC-R1-12-100 to TC-R1-12-105. Section N (TC-R1-12-100 to
TC-R1-12-105) is new. 19 earlier cases have the mark "Changed 2026-12-09 (master format)".

Part 2b does not change the text of Part 2. Where Part 2 and Part 2b do not agree, Part 2b is
correct. An implementer reads the Part 2 text of a task, and then the row and the section of that
task in "Changes to Part 2 tasks". The row of a test case in the test-case file is the source of
each test.

Part 2b is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

## Owner answers of 2026-12-09, second answer (fixed)

Do not take these back to the owner.

| No. | Answer of the owner                                                                    |
| --- | -------------------------------------------------------------------------------------- |
| 1   | The state code is the ISO 3166-2:IN code. West Bengal is `IN-WB`, not `WB`.            |
| 2   | A police station can name 1 commissionerate. The file gets the list `commissionerates` |
|     | The loader refuses an unknown or inactive commissionerate code.                        |
| 3   | Codes are strings. The real codes are numeric IDs as text. `"17"` must be accepted.    |
| 4   | `nameBn` is required. A missing or empty `nameBn` is refused.                          |

Decisions that the test-case file records (fixed for this plan):

- `STATE_CODE_PATTERN` is `^IN-[A-Z0-9]{2}$`. `WEST_BENGAL_STATE_CODE` is `IN-WB`.
- `MASTER_CODE_PATTERN` stays `^[A-Z0-9]{1,16}$`. It accepts `17`, `0` and `017`.
- A new table `commissionerate`, and a nullable foreign key column
  `police_station.commissionerate_code`. The commissionerate is not a parent of a police station.
- The commissionerate is only in the masters. No column of `candidate_profile`, no key of a view,
  no route and no audit value of a profile action has it. `prb_app` gets no right on the table.
- The loader errors `master_commissionerate_unknown` and `master_commissionerate_inactive`.
- `nameBn`: a missing key or `null` gives `master_file_invalid`. An empty text or a text with
  only white space gives `master_name_invalid`. The loader does not check the script.
- The `row` of a loader error is the code text when it matches `^[A-Za-z0-9-]{1,16}$`, else `null`
  (`SAFE_CODE` accepts `-`).

No legacy data. The real masters come later, in a different pull request of the lead session. No
task of this plan adds a real master row, except the 4 state rows of the fixture, which have the
real ISO codes and names (public data). The commissionerate codes `17` and `19` are made up. They
only have the form of a numeric ID.

## Planner decisions of Part 2b

The owner and the test-case file did not state these points. The lead agent can change one. Then
the lead agent tells the test designer.

| No. | Decision                                                                                |
| --- | --------------------------------------------------------------------------------------- |
| P34 | 6 new tasks (43 to 48). Their place in the order is in "Task order (Part 2b)".          |
| P35 | Task 20 stays a small task: the table `state` with the ISO check. The table             |
|     | `commissionerate` is Task 43. The part of TC-R1-12-08 for `commissionerate` is in       |
|     | Task 43.                                                                                |
| P36 | `STATE_CODE_PATTERN`, `isStateCode` and `WEST_BENGAL_STATE_CODE` come in Task 44, not   |
|     | in Task 25. The private constant `REQUIRED_STATE` of Task 24 is not made. The unit      |
|     | part of TC-R1-12-85 moves from Task 25 to Task 44.                                      |
| P37 | Task 23 loads all 5 lists and writes `commissionerate_code` at an insert. Task 45 adds  |
|     | the 2 commissionerate errors, and the update when the code changes.                     |
| P38 | The loader does not check the form of a reference code (`districtCode`,                 |
|     | `subdivisionCode`, `commissionerateCode`). A reference that is not a code of its list   |
|     | gives `master_parent_unknown` or `master_commissionerate_unknown`. This follows         |
|     | TC-R1-12-100 (m) and TC-R1-12-16 (a). See "Points for the test designer", point 2.      |
| P39 | `MasterFileRow` gets the key `commissionerate: string \| null` (null for each row that  |
|     | is not a police station). `MasterLists` gets the list `commissionerate`.                |
| P40 | The names of the new database objects: the constraints `commissionerate_pkey`,          |
|     | `commissionerate_code_check`, `commissionerate_name_en_check`,                          |
|     | `commissionerate_name_bn_check`, `police_station_commissionerate_code_fkey`. The column |
|     | `commissionerate_code` is after `subdivision_code`.                                     |
| P41 | The white space rule of a master name: the NFC text for which `trim()` gives `''` is    |
|     | refused. The rule is for `nameEn` and `nameBn`. The database checks do not change.      |
| P42 | TC-R1-12-103 and TC-R1-12-105 each have a loader part (`packages/profile/test`, with    |
|     | the exit codes of the CLI) and an API part (`apps/api/test`). TC-R1-12-104 has its      |
|     | parts (d) and (e) in Tasks 25 and 24, where the form and `parseMastersFile` are built.  |
| P43 | TC-R1-12-85 (n) has 2 forms in Task 21. See "Points for the test designer", point 1.    |

## Test case → task (Part 2b)

| Test cases   | Task | Test files                                                           |
| ------------ | ---- | -------------------------------------------------------------------- |
| TC-R1-12-100 | 45   | `packages/profile/test/masters-loader.test.ts`                       |
| TC-R1-12-101 | 43   | `packages/db/test/candidate-profile.test.ts` (state part: Task 20)   |
| TC-R1-12-102 | 47   | `apps/api/test/profile-commissionerate.test.ts`,                     |
|              |      | `packages/repo-tests/src/profile-boundaries.test.ts`                 |
| TC-R1-12-103 | 48   | `apps/api/test/profile-numeric-codes.test.ts` (loader part: Task 46) |
| TC-R1-12-104 | 44   | `packages/profile/test/rules.unit.test.ts`,                          |
|              |      | `packages/repo-tests/src/profile-migration.test.ts`                  |
|              |      | (part (e): Task 24; part (d): Task 25)                               |
| TC-R1-12-105 | 46   | `packages/profile/test/masters-loader.test.ts` (API part: Task 48)   |

The 19 changed cases stay with their Part 2 tasks: TC-R1-12-08 (Task 20; part in Task 43), -07,
-09, -85 (Task 21; unit part of -85 in Task 44), -13, -14, -15 (Task 23), -86 (Task 24), -64
(Tasks 25, 39, 44), -18, -21 (Task 28), -83 (Task 29), -25, -42, -43 (Task 31), -84 (Task 33),
-69 (Task 39), -76 (Task 41), -88 (Task 42). No test case goes to "Design conflicts".

## Task order (Part 2b)

This replaces the order of Part 2. Each new task is 1 pair of commits, or 1 test commit for a
guard task.

```
Database:   19 → 20 → 43 → 21
Package:    22 → 44 → 23 → 24 → 45 → 46 → 25 → 26 → 27      (@prb/profile)
API:        28 → 29 → 30 → 31 → 32 → 33 → 34 → 35 → 36 → 37 → 47 → 48
Portal:     38 → 39 → 40 → 41
Documents:  42 (and the full gate)
```

- Task 43 runs after Task 20 and before Task 21.
- Task 44 runs after Tasks 21, 22 and 43 (it reads the migration file) and before Task 23.
- Tasks 45 and 46 run after Task 24 and before Task 25. Task 25 breaks the build of the package
  until Task 27, so the loader work must be complete before it.
- Tasks 47 and 48 run after Task 37 and before Task 38. They are guard tasks (see "Guard tasks"
  of Part 2).

The table of the checks that fail between tasks (Part 2) does not change.

## Global Constraints (Part 2b)

The Global Constraints of Part 1 and Part 2 apply. These points are added or made more exact.

- The migration file stays `packages/db/migrations/central/0008_candidate_profile.sql`. Change it
  in place. Add no migration file.
- Do not change a line of the 2 function bodies at the end of the migration file. The digest
  `46b2d02674e98c5a52bc66d19b88dbad1356d8a3ce99115615a61e10133789ee` does not change. Tasks 20,
  43 and 21 run the tests that pin the digest. If a task must change a function body, stop and
  tell the lead agent.
- Keep the advisory lock `(7266, 1)` (`MASTERS_LOCK`).
- Only `packages/profile/src` has SQL for the 6 tables `candidate_profile`, `state`,
  `commissionerate`, `district`, `subdivision` and `police_station`. Each statement is a fixed
  `sql` template with parameters.
- Only `packages/profile/src/masters/loader.ts` has the text `commissionerate` in a statement. No
  file of `apps/api/src` has the text `commissionerate`.
- Each write of the 6 tables is inside `withAudit`. No code deletes a row of the 6 tables.
- Test data is made up, except the 4 ISO state rows. Nothing comes from the legacy system.
- A code is text. No code changes a master code to a number, trims it or changes its case.
- Each line of a changed document has 100 columns or less. Run `pnpm exec prettier --write` on
  each changed file before the commit.

## Review Focus (Part 2b)

- **Line 3 (a change with direct SQL is in the audit log).** Test steps: Task 20 (TC-R1-12-101
  (l)), Task 43 (TC-R1-12-101 (b), (c), (h)).
- **Line 4 (Bengali text in forms).** Test steps: Task 45 (TC-R1-12-100 (c): a Bengali name of a
  commissionerate), Task 46 (TC-R1-12-105 (h), (i), (j)), Task 48 (TC-R1-12-103 (b)).
- **Audit of each data change (design §14).** Task 45: TC-R1-12-100 (a), (c), (n) show the
  `audit_event` `master.load` and the `audit_change` rows. Task 43 shows the trigger rows.
- **Login and permission on the server (design §16).** Part 2b adds no endpoint. TC-R1-12-22
  (Task 29) is the test of a caller with no session for each masters route. TC-R1-12-102 (c),
  (d) show that there is no commissionerate route. TC-R1-12-08 (Task 43) shows that `prb_app`
  has no right on `commissionerate`.

## Conventions of the tests (Part 2b)

These values replace the values of "Conventions of the tests (Part 2)".

- `M0`: `packages/profile/test/fixtures/masters-test.json` with 5 lists in this key order:
  `states`, `commissionerates`, `districts`, `subdivisions`, `policeStations`. 4 + 2 + 3 + 5 + 7 =
  21 rows.
  - States: `IN-WB` "West Bengal" "পশ্চিমবঙ্গ" (active); `IN-AS` "Assam" "আসাম" (active);
    `IN-DL` "Delhi" "দিল্লি" (active); `IN-LD` "Lakshadweep" "লাক্ষাদ্বীপ" (inactive).
  - Commissionerates: `17` "Test Commissionerate Seventeen" "পরীক্ষা কমিশনারেট সতেরো"
    (active); `19` "Closed Commissionerate" "বন্ধ কমিশনারেট" (inactive).
  - Districts, subdivisions, police stations: the rows of Part 1. `TP111` and `TP112` have
    `"commissionerateCode": "17"`. `TP121` has `"commissionerateCode": null`. `TP119`, `TP191`,
    `TP211` and `TP911` have no key `commissionerateCode`.
- `ADDR1` and `ADDR2`: `stateCode` is `'IN-WB'`. The other 8 keys do not change.
- `ADDR3`: `stateCode` is `'IN-AS'`. The other 8 keys do not change.
- The state object of a view, for `ADDR1` and `ADDR2`:
  `{ code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true }`. For `ADDR3`:
  `{ code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true }`.
- The old fixture values `WB`, `TST1`, `TUT1`, `TST9`, `Test State One`, `Test Union Territory`
  and `Closed State` are in no test at the end. `WB` stays only as an input that is refused
  (TC-R1-12-84 (q), TC-R1-12-85 (n), TC-R1-12-86 (e), TC-R1-12-101 (i), TC-R1-12-104).

---

## Changes to Part 2 tasks

In each task from 20 to 42: where the Part 2 text has the state code `WB`, read `IN-WB`. Where it
has `TST1`, read `IN-AS` ("Assam", "আসাম"). Where it has `TUT1`, read `IN-DL` ("Delhi",
"দিল্লি"). Where it has `TST9`, read `IN-LD` ("Lakshadweep", "লাক্ষাদ্বীপ"). Where it has "5
tables" or "the 4 master tables", read "6 tables" and "the 5 master tables". Where it has "19
rows", read "21 rows".

| Task | Change                                                                   | Detail below |
| ---- | ------------------------------------------------------------------------ | ------------ |
| 20   | Mid-build. `state_code_check` is the ISO pattern. A new test commit.     | Yes          |
| 21   | `'IN-WB'` in the 4 state checks. TC-R1-12-07 reads 6 tables.             | Yes          |
| 22   | No change.                                                               | No           |
| 23   | 5 lists. `M0` has 21 rows. State codes use `STATE_CODE_PATTERN`.         | Yes          |
| 24   | `master_wb_required` with `IN-WB`. `M5` is new. `SAFE_CODE` accepts `-`. | Yes          |
| 25   | `stateCode` uses `STATE_CODE_PATTERN`. The constant is from Task 44.     | Yes          |
| 26   | Test values only: `IN-LD`, `IN-ZZ`, the 3 active state codes.            | Yes          |
| 27   | Test values. `PROFILE_TABLES` also has `commissionerate`.                | Yes          |
| 28   | The API test world: 5 lists, the new addresses. TC-R1-12-18 count 20.    | Yes          |
| 29   | TC-R1-12-83: the body with the 3 ISO rows; `M6`; the path of (d).        | Yes          |
| 30   | No change.                                                               | No           |
| 31   | The state object and the row values have `IN-WB`.                        | Yes          |
| 32   | No change (the addresses come from the test world).                      | No           |
| 33   | TC-R1-12-84: `IN-AS`, (n) `IN-LD`, (o) `IN-ZZ`, (q) 2 requests, new (u). | Yes          |
| 34   | No change.                                                               | No           |
| 35   | No change.                                                               | No           |
| 36   | No change.                                                               | No           |
| 37   | No change (`ADDR3` of (f) comes from the test world).                    | No           |
| 38   | No change.                                                               | No           |
| 39   | State options `Assam`, `Delhi`, `West Bengal`. No text `IN-WB`.          | Yes          |
| 40   | The address text of `ADDR3` ends with `Assam 560001`.                    | Yes          |
| 41   | `Assam` in place of `Test State One`.                                    | Yes          |
| 42   | README: 5 lists, the 2 code rules, the 2 new errors, a new example.      | Yes          |

### Task 20 (mid-build): exact state now

The state of the branch: the red commit `a5643ee` (TC-R1-12-08) is there. The working tree has an
uncommitted change of `packages/db/migrations/central/0008_candidate_profile.sql`: the table
`state`, `state` in the `revoke all` list and in the `grant select` line, and the changed
comments. That change has the old code check `'^[A-Z0-9]{1,16}$'` (Part 2 text). Do not commit it
as it is. Do not amend `a5643ee`.

The code of Task 20 must be this now (only the line of `state_code_check` is different from the
working tree):

```sql
create table state (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint state_pkey primary key (code),
  constraint state_code_check check (code ~ '^IN-[A-Z0-9]{2}$'),
  constraint state_name_en_check check (char_length(name_en) between 1 and 100),
  constraint state_name_bn_check check (char_length(name_bn) between 1 and 100)
);
```

The rights of Part 2 Task 20 do not change in this task (Task 43 changes the 2 lines again). The
comment above the master tables gets 1 sentence: the code of a state is its ISO 3166-2:IN code,
and the pattern is the text of `STATE_CODE_PATTERN` of `packages/profile/src/rules/codes.ts`.

The steps that are left:

- [ ] **Step 2b: Change the tests (a second red commit).**
      `packages/db/test/candidate-profile.test.ts`:
  - The list `STATES` has the 4 state rows of `M0` (Part 2b): `IN-WB`, `IN-AS`, `IN-DL`, `IN-LD`
    (inactive).
  - In TC-R1-12-08, the refused insert of `prb_app` into `state` uses the code `IN-TX`.
  - A new test with the name
    `TC-R1-12-101 (state code) the database refuses a state code that is not an ISO code`:
    `prepare()`. As `prb_migrator` (`asMigrator`), each from the start state: (i)
    `insert into state` with the code `'WB'`; (j) `'IN-wb'`; (k) `'IN-WBX'`: `refusal(...)` is
    `{ code: '23514', constraint: 'state_code_check' }`; the count of `state` rows and the audit
    counts are the same as before. (l) `'IN-TR'`, `Tripura`, `ত্রিপুরা`, `true`: `rowCount` 1,
    and 1 new `audit_change` row with `table_name` `state`, `operation` `INSERT` and `db_user`
    `prb_migrator`.
- [ ] **Step 2c: Run.** `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts`
      Expected: FAIL. With the working tree as it is: the seed of `IN-WB` gives SQLSTATE `23514`
      (`state_code_check` with the old pattern).
- [ ] **Step 3b: Commit only the test file.**
      `git add packages/db/test/candidate-profile.test.ts`
      `git commit -m "test(red): TC-R1-12-08 (ISO state codes), TC-R1-12-101 (state code)"`
- [ ] **Step 4: Write the code.** Change the 1 line of `state_code_check` in the working tree, and
      the comment. Do not change the 2 function bodies.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/db test && pnpm --filter @prb/audit test`
      Expected: PASS (also `test/audit-redaction.unit.test.ts` and `test/audit-redaction.test.ts`:
      the digest is the same).
- [ ] **Step 6: Commit.**
      `git commit -am "feat(db): state master table with ISO 3166-2:IN codes"`

### Task 21

- The text `'WB'` of the 4 constraints `candidate_profile_perm_wb_check`,
  `candidate_profile_perm_other_state_check`, `candidate_profile_comm_wb_check` and
  `candidate_profile_comm_other_state_check` is `'IN-WB'`. The text `'IN-WB'` is in exactly 4
  places of the file. The file has no text `'WB'`. Task 44 adds the unit test that compares it
  with `WEST_BENGAL_STATE_CODE` (not Task 25).
- TC-R1-12-07: the test name is
  `TC-R1-12-07 the 6 tables have the columns, the keys, the checks and the triggers`. `TABLES`
  has 6 names (Task 43 added `commissionerate`). New assertions: `pg_get_constraintdef` of
  `state_code_check` contains `'^IN-[A-Z0-9]{2}$'`; of `commissionerate_code_check`,
  `district_code_check`, `subdivision_code_check` and `police_station_code_check` contains
  `'^[A-Z0-9]{1,16}$'`. `police_station.commissionerate_code` has the type `text` and
  `is_nullable` `YES`, and `police_station_commissionerate_code_fkey` is a foreign key to
  `commissionerate (code)`. No column of `candidate_profile` has the text `commissionerate` in
  its name. Each of the 6 tables has the 3 triggers.
- TC-R1-12-09: `validRow` and each insert have `perm_state_code` `'IN-WB'`.
- TC-R1-12-85: the cases (a) to (m) of the test-case file with `IN-WB` and `IN-AS`. (i) is the
  state `IN-ZZ` with the 3 codes null and the 2 names: `23503`. (n), the old form `WB`, has 2
  forms (P43): (n1) `WB` with the 3 codes of (a) and the 2 names null: `23514`, and the
  `constraint` field is `candidate_profile_perm_other_state_check`; (n2) `WB` with the 3 codes
  null and the 2 names: `23503`, and the `constraint` field is
  `candidate_profile_perm_state_fkey`.
- The commit message of step 3 is the same. Step 5 also runs
  `pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts`.

### Task 23

The task name is now "The loader loads the 5 lists; `M0` with 21 rows". **Depends on:** Tasks 20,
22, 43, 44.

- The file is
  `{ "states", "commissionerates", "districts", "subdivisions", "policeStations" }`. Each of the
  5 keys is required. A state row and a commissionerate row have exactly `code`, `nameEn`,
  `nameBn`, `active`. A police station row also has the optional key `commissionerateCode`:

  ```ts
  policeStations: z.array(
    z.strictObject({
      ...base,
      subdivisionCode: z.string(),
      commissionerateCode: z.string().nullable().optional(),
    }),
  ),
  ```

- `type Table = 'state' | 'commissionerate' | 'district' | 'subdivision' | 'police_station'`.
  `TABLES` has this order. The checks, the read of the tables, the `master_row_missing` check, the
  inserts and the updates use this order. So a commissionerate is written before a police station.
- The code check of a row: a state row uses `STATE_CODE_PATTERN`; each other row uses
  `MASTER_CODE_PATTERN` (both from `../rules/codes.js`).
- The private types `Row` and `DbRow` get `commissionerate: string | null`. For a police station
  it is `commissionerateCode ?? null`. For each other row it is `null`.
- `readTables` reads `state` and `commissionerate` (parent `null`) and, for `police_station`,
  `commissionerate_code as commissionerate`. The insert of a police station writes
  `commissionerate_code = ${row.commissionerate}`. The statements for `state` and
  `commissionerate` are new fixed `sql` templates in the form of the `district` statements.
- In this task the loader does not check the commissionerate code and does not see a change of
  it. Task 45 adds that.
- `loadMasters`: `total` is the sum of the 5 lists. The signature does not change.
- The fixture: the content of `M0` in "Conventions of the tests (Part 2b)".
- `masters-world.ts`: `MasterFile` gets `states` and `commissionerates`. `MasterFileRow` gets
  `commissionerateCode?: string | null`. `MasterRow.table` gets `'state'` and
  `'commissionerate'`, and `MasterRow` gets `commissionerate: string | null`. `fileRows` and
  `sortRows` use the order of `TABLES`. `reset()` removes the rows of these tables, in this
  order: `police_station`, `subdivision`, `district`, `commissionerate`, `state`. `rows()` and
  `updatedAt()` read the 5 tables; `rows()` reads `commissionerate_code`.
- The tests:
  - `TC-R1-12-13 loads the 21 rows with 1 audit event`: stdout
    `{"event":"masters_loaded","inserted":21,"updated":0,"unchanged":0}`. `state` has the codes
    `IN-AS`, `IN-DL`, `IN-LD`, `IN-WB`. `commissionerate` has `17` and `19`.
    `police_station.commissionerate_code` is `17` for `TP111` and `TP112`, and null for the other
    5 rows. `new_value` is `{ file: sha256(M0), inserted: 21, updated: 0 }`. 21 `audit_change`
    `INSERT` rows. The other assertions of Part 2 stay.
  - `TC-R1-12-14`: `unchanged` 21.
  - `TC-R1-12-15`: stdout `{"event":"masters_loaded","inserted":1,"updated":2,"unchanged":19}`.
    The row counts are 4, 2, 3, 5, 8. The new row `TP113` has no key `commissionerateCode`, and
    its `audit_change` `INSERT` row has `commissionerate_code` JSON null.
  - TC-R1-12-16, -17, -19: change only the counts.
- Step 2, expected: FAIL: the loader refuses the keys `states` and `commissionerates`
  (`master_file_invalid`).
- Step 6: `git commit -m "feat(profile): the masters loader loads states and commissionerates"`

### Task 24

- No private constant `REQUIRED_STATE`. The rule uses `WEST_BENGAL_STATE_CODE` of
  `../rules/codes.js` (Task 44): no row `IN-WB` in `states`, or the row has `active` false:
  `new MasterLoadError('master_wb_required', WEST_BENGAL_STATE_CODE)`.
- `SAFE_CODE` is `/^[A-Za-z0-9-]{1,16}$/`. Change its comment.
- `MasterFileRow` has also `commissionerate: string | null`. `MasterLists` has also
  `commissionerate: MasterFileRow[]` (P39).
- TC-R1-12-86: `M5` = `M0` with `IN-AS` `nameBn` `অসম`, `IN-DL` `active` false, and a new state
  `IN-TR` "Tripura" "ত্রিপুরা" (active). (a) stdout
  `{"event":"masters_loaded","inserted":1,"updated":2,"unchanged":19}`; the 2 `UPDATE` rows of
  `state` are `IN-AS` (`name_bn` `আসাম` then `অসম`) and `IN-DL` (`active` true then false); the
  `INSERT` row is `IN-TR`. (c), (d): `master_wb_required`, `row` `IN-WB`. (e) 1 run for each new
  state code: `WB` (`row` `WB`), `in-wb` (`in-wb`), `IN-wb` (`IN-wb`), `IN_WB` (null), `IN-W`
  (`IN-W`), `IN-WBX` (`IN-WBX`), `IN-` (`IN-`), `17` (`17`): each `master_code_invalid`. (f)
  `master_duplicate`, `IN-TR`. (g) no row `IN-AS`: `master_row_missing`, `IN-AS`. (i), (j): the
  row `IN-TR`: `master_name_invalid`, `IN-TR`. (k) `unchanged` 22.
- `TC-R1-12-88 (file check)`: `parseMastersFile(m0Text)` gives lists of 4, 2, 3, 5 and 7 rows; the
  row `TP111` has `commissionerate` `'17'` and the row `TP121` has `commissionerate` null; `M0`
  with no row `IN-WB` throws `master_wb_required` with `row` `IN-WB`.
- A new test in the same step:
  `it('TC-R1-12-104 (file check) the 2 code rules of the file', ...)`: `parseMastersFile` of `M0`
  does not throw; of `M0` with the state code `17` in place of `IN-AS` throws
  `master_code_invalid`; of `M0` with a new district with the code `IN-WB` throws
  `master_code_invalid`.
- Step 3: `git commit -m "test(red): TC-R1-12-86, TC-R1-12-104 (file check)"`

### Task 25

- Do not add `WEST_BENGAL_STATE_CODE` (Task 44 made it, with the value `'IN-WB'`). Do not change
  `packages/profile/src/masters/loader.ts` in this task.
- Form: `stateCode` is a string that matches `STATE_CODE_PATTERN`, or `null`. `districtCode` and
  `policeStationCode`: a string that matches `MASTER_CODE_PATTERN`, or `null`. A JSON number
  gives `{ ok: false }`. A body with the key `commissionerateCode` gives `{ ok: false }` (the
  object is strict).
- The tests of `rules.unit.test.ts`: the rows use the new `ADDR1` and `ADDR3`. TC-R1-12-84 (q):
  `stateCode` `in-as`, and `stateCode` `WB`: each form `{ ok: false }`. New row TC-R1-12-84 (u),
  `ADDR1` with `stateCode` `IN-AS`: the 4 items, in this order: `permanent.districtCode`
  `not_allowed`, `permanent.districtName` `required`, `permanent.policeStationCode`
  `not_allowed`, `permanent.policeStationName` `required`.
- A new test: `it('TC-R1-12-104 (body form) the code rules of the address form', ...)`:
  `parseAddressForm` of a body with `ADDR1` gives `ok` true; with `stateCode` `WB` gives
  `{ ok: false }`; with `districtCode` `IN-WB` gives `{ ok: false }`; with `districtCode` `17`
  and `policeStationCode` `170101` gives `ok` true; with `districtCode` the number `17` gives
  `{ ok: false }`.
- The test `TC-R1-12-85 (unit)` is not in this task (Task 44). The step 2 and step 5 commands
  run only `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`.
- Step 3:
  `git commit -m "test(red): TC-R1-12-64 (address), TC-R1-12-104 (body form)"`

### Task 26

- No change of a statement. No statement of `masters/store.ts` names `commissionerate`.
- `TC-R1-12-84 (masters)`: `ADDR3` gives `[]`; with `IN-LD`: `master_inactive` on
  `permanent.stateCode`; with `IN-ZZ`: `master_unknown`.
- `TC-R1-12-83 (masters)`: `listStates` gives the codes `['IN-AS', 'IN-DL', 'IN-WB']`.

### Task 27

- The row values of the tests: `perm_state_code` `IN-WB` for `ADDR1`, `IN-AS` for `ADDR3`.
  `readAddressMasters` of `ADDR3` gives the state `IN-AS`.
- `readAddressMasters`, `readProfileRow`, `writeSection` and `buildProfileView` do not read
  `commissionerate` or `commissionerate_code`. `MasterView` has no new key.
- `masters-world.ts`: `reset()` removes the rows of `candidate_profile` first, then the 5 master
  tables in the order of Task 23.
- `profile-boundaries.test.ts`: `PROFILE_TABLES` is
  `/candidate_profile|police_station|subdivision|district|commissionerate|\bstate\b/`.

### Task 28

- `profile-world.ts`: `ADDR1`, `ADDR2`, `ADDR3` have the values of Part 2b. `MastersFile` gets
  `states` and `commissionerates`; `MastersFileRow` gets `commissionerateCode?: string | null`.
  The reset runs `delete from public.commissionerate` after `public.district`, and then
  `delete from public.state`.
- TC-R1-12-18: stdout (or the result of `loadFile`) has `inserted` 0, `updated` 1, `unchanged` 20.
- TC-R1-12-21 (a): the body is the same text. Add: each item has exactly the keys `code`,
  `nameEn`, `nameBn`.

### Task 29

- TC-R1-12-83 (a): `res.text` is exactly this text, on 1 line with no space:

  ```
  [{"code":"IN-AS","nameEn":"Assam","nameBn":"আসাম"},
  {"code":"IN-DL","nameEn":"Delhi","nameBn":"দিল্লি"},
  {"code":"IN-WB","nameEn":"West Bengal","nameBn":"পশ্চিমবঙ্গ"}]
  ```

  (c) `M6` = `M0` with `IN-AS` `active` false: the codes `['IN-DL', 'IN-WB']`. (d)
  `GET /masters/states/IN-WB/districts`: `404` `not_found`.

### Task 31

- TC-R1-12-42 and TC-R1-12-25: `state` is
  `{ code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true }`. The row has
  `perm_state_code` `IN-WB`. TC-R1-12-43 (a): `comm_state_code` `IN-WB`.
- TC-R1-12-25, new assertion: `res.text` does not match `/commissionerate/i`.

### Task 33

- (a): `address.permanent.state` is
  `{ code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true }`; the row has
  `perm_state_code` `IN-AS`.
- (n) `stateCode` `IN-LD`: `permanent.stateCode` `master_inactive`. (o) `IN-ZZ`:
  `permanent.stateCode` `master_unknown`. (q) 2 requests, `stateCode` `in-as` and `stateCode`
  `WB`: each `400` `bad_request`. (t): the row has `IN-WB`.
- New (u), `ADDR1` with `stateCode` `IN-AS`: `expectFieldErrors` with the 4 items of Task 25 (u),
  in that order, in `expectNoChange`.

### Task 39

- The rule that the portal has no state code text: no source file of `apps/portal` (without
  `e2e` and `test`) contains `'IN-WB'`, `"IN-WB"` or `` `IN-WB` ``, and none contains the text
  `IN-[A-Z0-9]` or `[A-Z0-9]{1,16}` (no copy of a code pattern). Import `WEST_BENGAL_STATE_CODE`
  from `@prb/profile/rules`.
- `e2e/profile/world.ts`: the addresses of Part 2b. `reset()` runs
  `delete from public.commissionerate` after `public.district`, and then
  `delete from public.state`.
- TC-R1-12-69: the options of `State` are `['Select state', 'Assam', 'Delhi', 'West Bengal']` (no
  `Lakshadweep`). The last step selects `Assam`. New assertion: `getByLabel('Commissionerate')`
  has the count 0.
- No source file of `apps/portal` contains `commissionerate` (any letter case). Add this to
  `TC-R1-12-64 (portal sources)`.

### Task 40

- `addressLine` of the view of `ADDR3` in `en` is
  `45 Lake View Road, Sample Town, Sample District, Assam 560001`.

### Task 41

- TC-R1-12-76: the state of the address for communication is `Assam`. After the reload the
  address for communication shows `Sample District`, `Sample Town` and `Assam`.
- `a11y.spec.ts`: the address form with `Assam` selected.

### Task 42

- `readme-masters.test.ts`, TC-R1-12-88. The section `#### The masters file` contains each of:
  `` `states` ``, `` `commissionerates` ``, `` `districts` ``, `` `subdivisions` ``,
  `` `policeStations` ``, `` `code` ``, `` `nameEn` ``, `` `nameBn` ``, `` `active` ``,
  `` `districtCode` ``, `` `subdivisionCode` ``, `` `commissionerateCode` ``,
  `` `^IN-[A-Z0-9]{2}$` ``, `ISO 3166-2:IN`, `` `^[A-Z0-9]{1,16}$` ``, `` `"17"` ``,
  `` `IN-WB` ``, `` `master_wb_required` ``, `` `master_row_missing` `` and
  `` `"active": false` ``. It does not contain `` `WB` ``.
- The error table of the loader (the table under `### The masters loader` that has
  `master_file_invalid`): it has a row for `master_commissionerate_unknown` and a row for
  `master_commissionerate_inactive`; the row of `master_code_invalid` contains both pattern
  texts.
- The `json` block: exactly 1. `parseMastersFile(block)` does not throw. Each of the 5 lists has
  1 row or more. 1 police station row or more has `commissionerate` not null. Each row is
  `toStrictEqual` a row of `parseMastersFile(<the text of M0>)` with the same code in the same
  list.
- The README text of step 4, in place of the Part 2 text of "The masters loader":
  - the 5 keys, and the order in which the loader checks and writes them;
  - the row keys; `commissionerateCode` is optional, a string or `null`; no key and `null` mean
    "no commissionerate";
  - the 2 code rules: `^IN-[A-Z0-9]{2}$` (the ISO 3166-2:IN code) for a state, and
    `^[A-Z0-9]{1,16}$` for each other code; each code is a JSON string, for example `"17"`; the
    system compares codes as text, so `"17"` and `"017"` are 2 codes;
  - `nameEn` and `nameBn` are required and not empty, 1 to 100 code points, stored in NFC;
    `nameBn` can hold the English name until the Board gives the Bengali name;
  - a police station can name only an active commissionerate of the same file; to close a
    commissionerate, 1 file makes it inactive and removes it from each police station;
  - the row `IN-WB` must be in `states` and active;
  - the file must hold each row of the tables (a row becomes inactive with `"active": false`); a
    row never moves to another parent;
  - the error table with the 12 codes of the test-case file;
  - exactly 1 `json` block with these rows of `M0`: the states `IN-WB` and `IN-AS`, the
    commissionerate `17`, the district `TD1`, the subdivision `TS11`, the police station `TP111`
    (with `"commissionerateCode": "17"`).
- Other README points: the first paragraphs name the state, commissionerate, district,
  subdivision and police station masters; the address rule names `IN-WB`; "Profile routes" says
  that no answer has the commissionerate; "Database operations (runbook)": 6 tables.
- The search of step 5 also has `TST1`, `TUT1`, `TST9` and `REQUIRED_STATE`: no match is left in
  the sources.

---

## Task 43: The table `commissionerate` and the column of a police station

**Runs after:** Task 20. **Before:** Task 21. **Test cases:** TC-R1-12-101 (owner), part of
TC-R1-12-08.

**Files:**

- Modify: `packages/db/migrations/central/0008_candidate_profile.sql`
- Modify (tests): `packages/db/test/candidate-profile.test.ts`,
  `packages/db/test/audit-triggers.test.ts`, `packages/db/test/delete-guard-refusal.test.ts`,
  `packages/audit/test/with-audit.test.ts`

**Interfaces (exact):** after `create table state` and before `create table district`:

```sql
create table commissionerate (
  code       text        not null,
  name_en    text        not null,
  name_bn    text        not null,
  active     boolean     not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commissionerate_pkey primary key (code),
  constraint commissionerate_code_check check (code ~ '^[A-Z0-9]{1,16}$'),
  constraint commissionerate_name_en_check check (char_length(name_en) between 1 and 100),
  constraint commissionerate_name_bn_check check (char_length(name_bn) between 1 and 100)
);
```

In `create table police_station`: the column `commissionerate_code text` (null allowed) after
`subdivision_code`, and after `police_station_subdivision_code_fkey`:

```sql
constraint police_station_commissionerate_code_fkey foreign key (commissionerate_code)
  references commissionerate (code),
```

Rights (they replace the 2 lines of Task 20):

```sql
revoke all on state, commissionerate, district, subdivision, police_station, candidate_profile
  from public, prb_app, prb_read, prb_otp_dir;
grant select on state, district, subdivision, police_station to prb_app;
grant select on state, commissionerate, district, subdivision, police_station to prb_read;
```

`prb_app` gets no right on `commissionerate`. `prb_otp_dir` gets nothing. The file adds no
trigger: the runner adds `audit_row` (argument `code`), `audit_truncate` and `audit_delete_guard`.
Do not change the 2 function bodies.

- [ ] **Step 1: Write the failing tests.** `packages/db/test/candidate-profile.test.ts`:
  - `TABLES` gets `'commissionerate'` after `'state'`. A new list `COMMISSIONERATES` with the 2
    rows of `M0`. `seedMasters` inserts the commissionerates after the states, and it writes
    `commissionerate_code` `'17'` for `TP111` and `TP112` (null for the other 5 rows).
  - Change `TC-R1-12-08 the logins have only the rights they need`: as `prb_app`: `insert`,
    `update` and `delete` on `commissionerate`, and `select * from commissionerate`: each `42501`.
    As `prb_read`: `select code from commissionerate`: 2 rows. As `prb_otp_dir`:
    `select * from commissionerate`: `42501`. The other assertions stay.
  - `it('TC-R1-12-101 the commissionerate of a police station and the code checks', ...)`:
    `prepare()`. As `prb_migrator` (`asMigrator`), each case from the start state:
    - (a) `update police_station set commissionerate_code = '18' where code = 'TP121'`:
      `{ code: '23503', constraint: 'police_station_commissionerate_code_fkey' }`.
    - (b) the same with `'17'`: `rowCount` 1; 1 new `audit_change` row with `table_name`
      `police_station`, `operation` `UPDATE`, `db_user` `prb_migrator`, and
      `new_row.commissionerate_code` `'17'`.
    - (c) `update police_station set commissionerate_code = null where code = 'TP111'`:
      `rowCount` 1; 1 new `audit_change` `UPDATE` row with `db_user` `prb_migrator`.
    - (d) `insert into commissionerate` with the code `'1-7'`; (e) `''`; (f)
      `'12345678901234567'`: `{ code: '23514', constraint: 'commissionerate_code_check' }`.
    - (g) the code `'20'`, `name_en` `Test Commissionerate Twenty`, `name_bn` `''`:
      `{ code: '23514', constraint: 'commissionerate_name_bn_check' }`.
    - (h) the row of (g) with `name_bn` `পরীক্ষা কমিশনারেট কুড়ি`: `rowCount` 1; 1 new
      `audit_change` row with `table_name` `commissionerate`, `operation` `INSERT`, `db_user`
      `prb_migrator`.
    - After each refused case: the JSON of the rows of `commissionerate` and `police_station`,
      and the counts of `audit_event` and `audit_change`, are the same as before.
    - The cases (i) to (l) are in the test `TC-R1-12-101 (state code)` of Task 20. Keep it.
  - The lists of the central tables in the tests of other items (find each with a search for
    `police_station`): `audit-triggers.test.ts` (`KEYS` gets `commissionerate: ['code']`; the
    list `data` gets `'commissionerate'` after `'state'`; the sorted list `all` gets
    `'commissionerate'` at its place in the sort order); `delete-guard-refusal.test.ts` (the
    sorted list gets `'commissionerate'`); `packages/audit/test/with-audit.test.ts`
    (`commissionerate: ['SELECT']` for `prb_read`; for `prb_app` the form that the test uses for
    a table with no right; the comment says "the 5 master tables").
- [ ] **Step 2: Run.** `pnpm --filter @prb/db exec vitest run test/candidate-profile.test.ts`
      Expected: FAIL, the relation `commissionerate` does not exist.
- [ ] **Step 3: Commit.**
      `git commit -m "test(red): TC-R1-12-101, TC-R1-12-08 (commissionerate)"`
- [ ] **Step 4: Write the code.** The table, the column, the foreign key and the rights. Change
      the comments of the file: 5 master tables, 6 tables; a commissionerate is not a parent; no
      code of the API reads it.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/db test && pnpm --filter @prb/audit test`
      `pnpm --filter @prb/repo-tests exec vitest run src/audit-files.test.ts`
      Expected: PASS. The digest of the redaction list is the same.
- [ ] **Step 6: Commit.**
      `git commit -m "feat(db): commissionerate master table; commissionerate of a police station"`

## Task 44: Rules: the state code pattern and the West Bengal code

**Runs after:** Tasks 21, 22, 43. **Before:** Task 23. **Test cases:** TC-R1-12-104 (owner), the
unit part of TC-R1-12-85, part of TC-R1-12-64.

**Files:**

- Modify: `packages/profile/src/rules/codes.ts`, `packages/profile/src/rules/index.ts` (and
  `packages/profile/src/index.ts`, if it lists the rule exports by name)
- Modify (tests): `packages/profile/test/rules.unit.test.ts`,
  `packages/repo-tests/src/profile-migration.test.ts`

**Interfaces (exact):**

```ts
// codes.ts
// The code of a state: its ISO 3166-2:IN code, for example IN-WB.
export const STATE_CODE_PATTERN = /^IN-[A-Z0-9]{2}$/;
// True when the value has the form of a state code (STATE_CODE_PATTERN).
export function isStateCode(value: string): boolean;
// The state row of West Bengal. An address with this state uses the district and police station
// masters.
export const WEST_BENGAL_STATE_CODE = 'IN-WB';
// MASTER_CODE_PATTERN and isMasterCode: no change (/^[A-Z0-9]{1,16}$/).
```

`rules/index.ts` exports the 3 new names. No other file changes: the form, the loader and the
portal use them in Tasks 23, 24, 25 and 39.

- [ ] **Step 1: Write the failing tests.**
  - `packages/profile/test/rules.unit.test.ts`:
    `it('TC-R1-12-104 the state code rule and the master code rule', ...)`:
    - (a) `isStateCode` is true for `IN-WB`, `IN-AS`, `IN-DL`, `IN-LD`, `IN-TR`. It is false for
      `WB`, `in-wb`, `IN-wb`, `IN_WB`, `IN-W`, `IN-WBX`, `IN-`, `''`, `' IN-WB'`, `'IN-WB '`,
      `US-CA`, `'IN-W\ud800'`.
    - (b) `isMasterCode` is true for `17`, `0`, `017`, `TD1`, `1234567890123456`. It is false for
      `''`, `12345678901234567`, `td1`, `1.7`, `-17`, `'17 '`, `১৭`, `IN-WB`.
    - (c) `STATE_CODE_PATTERN.source` is `^IN-[A-Z0-9]{2}$`. `MASTER_CODE_PATTERN.source` is
      `^[A-Z0-9]{1,16}$`. `WEST_BENGAL_STATE_CODE` is `IN-WB`.
      `isStateCode(WEST_BENGAL_STATE_CODE)` is true. The 2 patterns have no flag (`flags` is
      `''`).
  - `packages/repo-tests/src/profile-migration.test.ts`:
    - `it('TC-R1-12-104 (migration) the code checks of the file use the 2 patterns', ...)`: the
      matches of `/constraint (\w+)_code_check check \(code ~ '([^']+)'\)/g` in the migration
      file: exactly 5. The names are `state`, `commissionerate`, `district`, `subdivision`,
      `police_station`. The pattern text of `state` is equal to `STATE_CODE_PATTERN.source`. The
      pattern text of each of the 4 others is equal to `MASTER_CODE_PATTERN.source`.
    - `it('TC-R1-12-85 (unit) the state checks of the file use WEST_BENGAL_STATE_CODE', ...)`:
      the matches of `/(?:perm|comm)_state_code (?:is distinct from|=) '([^']+)'/g` in the
      migration file: exactly 4, and each group is equal to `WEST_BENGAL_STATE_CODE` and to
      `IN-WB`. The file does not contain the text `'WB'`.
- [ ] **Step 2: Run.**
      `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`
      `pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts`
      Expected: FAIL: `isStateCode` is not a function; `STATE_CODE_PATTERN` and
      `WEST_BENGAL_STATE_CODE` are `undefined`.
- [ ] **Step 3: Commit.**
      `git commit -m "test(red): TC-R1-12-104, TC-R1-12-85 (unit)"`
- [ ] **Step 4: Write the code.** The 2 files.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/profile exec vitest run test/rules.unit.test.ts`
      `pnpm --filter @prb/profile build`
      `pnpm --filter @prb/repo-tests exec vitest run src/profile-migration.test.ts`
      Expected: PASS.
- [ ] **Step 6: Commit.**
      `git commit -m "feat(profile): ISO state code pattern; West Bengal is IN-WB"`

## Task 45: The loader rules of the commissionerate of a police station

**Runs after:** Task 24. **Before:** Task 46. **Test case:** TC-R1-12-100.

**Files:**

- Modify: `packages/profile/src/masters/loader.ts`
- Modify (tests): `packages/profile/test/masters-loader.test.ts`

**Interfaces (exact):** `MasterLoadErrorCode` gets 2 codes after the 10 codes of Task 24:

```ts
  | 'master_commissionerate_unknown'
  | 'master_commissionerate_inactive';
```

Rules (exact):

- The check of a police station row, after the parent check (`master_parent_unknown`): when
  `commissionerateCode` is a string, and it is not a code of the list `commissionerates` of the
  same file: `master_commissionerate_unknown`, and the `row` is the code of the police station.
  Else, when that commissionerate row has `active` false: `master_commissionerate_inactive`, and
  the `row` is the code of the police station.
- The check is for each police station row, active or inactive. No key and `null` are the same:
  no check.
- The loader does not check the form of `commissionerateCode` (P38): `""` gives
  `master_commissionerate_unknown`.
- The order of the errors does not change: the file form; the 5 lists in the order of `TABLES`,
  row by row (the code, the names, a duplicate code, the parent, the commissionerate);
  `master_wb_required` after the rows of `states`; then, in the transaction,
  `master_row_missing` and `master_parent_changed`.
- A row of `police_station` is "changed" also when `commissionerate_code` of the table is not the
  value of the file. The update statement of `police_station` also sets
  `commissionerate_code = ${row.commissionerate}`. A change of the commissionerate is never
  `master_parent_changed`.
- The file must hold each commissionerate row of the table (`master_row_missing`, the rule of
  Task 23).
- No statement deletes a row. The lock and `withAudit` do not change.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/masters-loader.test.ts`, a new
      test with the name
      `TC-R1-12-100 loads the commissionerate of a police station and refuses a bad one`. Each
      case starts with `seed()` (`M0` loaded, 21 rows). The file of each case is `M0` with the
      change:
  - (a) `M8`: `TP121` `"commissionerateCode": "17"` and `TP111` `"commissionerateCode": null`.
    Exit code 0. stdout `{"event":"masters_loaded","inserted":0,"updated":2,"unchanged":19}`. 1
    new `audit_event` `master.load`. Exactly 2 `audit_change` rows, both `UPDATE` of
    `police_station`: `TP121` with `commissionerate_code` JSON null in `old_row` and `'17'` in
    `new_row`; `TP111` with `'17'` then JSON null.
  - (b) no key `commissionerateCode` in `TP121`: exit code 0, stdout
    `{"event":"masters_loaded","inserted":0,"updated":0,"unchanged":21}`, the audit counts are
    the same.
  - (c) a new commissionerate `18` "Test Commissionerate Eighteen" "পরীক্ষা কমিশনারেট আঠারো"
    (active) and `TP211` `"commissionerateCode": "18"`: exit code 0, stdout
    `{"event":"masters_loaded","inserted":1,"updated":1,"unchanged":20}`; the `id` of the
    `audit_change` `INSERT` row of `commissionerate` `18` is lower than the `id` of the `UPDATE`
    row of `TP211`.
  - (d) `TP111` `"commissionerateCode": "18"`:
    `expectFailure(result, 'master_commissionerate_unknown', 'TP111')`.
  - (e) `TP121` `"commissionerateCode": "19"`: `master_commissionerate_inactive`, `TP121`.
  - (f) `TP119` `"commissionerateCode": "19"`: `master_commissionerate_inactive`, `TP119`.
  - (g) `17` `"active": false` (the police stations do not change):
    `master_commissionerate_inactive`, `TP111`.
  - (h) no key `commissionerates`; (i) a commissionerate row with the extra key `districtCode`;
    (l) `TP111` `"commissionerateCode": 17` (a JSON number): `master_file_invalid`, `row` null.
  - (j) the row `17` 2 times: `master_duplicate`, `17`.
  - (k) no row `19`: `master_row_missing`, `19`.
  - (m) `TP111` `"commissionerateCode": ""`: `master_commissionerate_unknown`, `TP111`.
  - Each of (d) to (m): exit code 1, exactly 1 stderr line, and the case is in `expectNoChange`
    (the rows and the audit counts are the same).
  - (n) `M9`: `17` `"active": false`, and `TP111` and `TP112` `"commissionerateCode": null`. Exit
    code 0. stdout `{"event":"masters_loaded","inserted":0,"updated":3,"unchanged":18}`. The row
    `17` of `commissionerate` has `active` false. No row of `police_station` has
    `commissionerate_code` `17`.
  - After all cases: the row counts of the 5 tables never went down (no run deletes a row).
    `checkAuditChain` gives no break.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      Expected: FAIL: (a) gives `unchanged` 21 and no update; (d) gives `master_load_failed` (the
      foreign key of the table); (e), (f), (g) give exit code 0.
- [ ] **Step 3: Commit.** `git commit -m "test(red): TC-R1-12-100"`
- [ ] **Step 4: Write the code.** Change the comment at the top of `loader.ts`.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      `pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.**
      `git commit -m "feat(profile): the loader checks the commissionerate of a police station"`

## Task 46: The loader refuses a name with only white space; numeric text codes

**Runs after:** Task 45. **Before:** Task 25. **Test cases:** TC-R1-12-105 (owner; its `GET` is in
Task 48), the loader part of TC-R1-12-103.

**Files:**

- Modify: `packages/profile/src/masters/loader.ts`
- Modify (tests): `packages/profile/test/masters-loader.test.ts`

**Interfaces (exact):** the private function `name(value, code)` of `loader.ts`, in this order:

1. `hasLoneSurrogate(value)`: `master_name_invalid` (Task 24).
2. `nfc = value.normalize('NFC')`.
3. `codePointCount(nfc)` is less than 1 or more than 100, or `nfc.trim() === ''`:
   `new MasterLoadError('master_name_invalid', code)`.
4. The result is `nfc` (not trimmed: a name is stored as given, in NFC).

The rule is the same for `nameEn` and `nameBn`, in each of the 5 lists. The loader does not check
the script of `nameBn`. A missing key `nameBn` or the value `null` already gives
`master_file_invalid` (the file form of Task 23): this task adds the tests for it.

- [ ] **Step 1: Write the failing tests.** `packages/profile/test/masters-loader.test.ts`:
  - `it('TC-R1-12-105 nameBn is required and is not empty', ...)`. Each case starts with
    `seed()`. The file of each case is `M0` with 1 change:
    - (a) `TD2` with no key `nameBn`; (b) `TD2` `"nameBn": null`: `master_file_invalid`, `row`
      null.
    - (c) `TD2` `"nameBn": ""`; (d) `TD2` `"nameBn": "   "`: `master_name_invalid`, `TD2`.
    - (e) the state `IN-AS` `"nameBn": ""`: `master_name_invalid`, `IN-AS`.
    - (f) the commissionerate `17` `"nameBn": ""`: `master_name_invalid`, `17`.
    - (g) `TP211` `"nameBn": "\t"`: `master_name_invalid`, `TP211`.
    - Each of (a) to (g): exit code 1, exactly 1 stderr line, in `expectNoChange`.
    - (h) `TD2` `"nameBn": "Nadia"`: exit code 0, stdout
      `{"event":"masters_loaded","inserted":0,"updated":1,"unchanged":20}`; exactly 1
      `audit_change` row, an `UPDATE` of `district` `TD2`, with `name_bn` `নদিয়া` in `old_row`
      and `Nadia` in `new_row`.
    - (j) after (h), load `M0` again: exit code 0, the same stdout as (h); `name_bn` of `TD2` is
      equal to `'নদিয়া'.normalize('NFC')`, compared as `Buffer`.
    - (i) from a new `seed()`: `TD2` `"nameBn": "ন"`: exit code 0, `updated` 1.
    - Also `TD2` `"nameEn": "  "`: `master_name_invalid`, `TD2` (P41).
  - `it('TC-R1-12-103 (loader) codes are text: numeric IDs load, other forms do not', ...)`.
    `seed()`. `M10` = `M0` with: a district `17` "Test District Seventeen" "পরীক্ষা জেলা
    সতেরো" (active); a district `017` "Test District Zero One Seven" "পরীক্ষা জেলা শূন্য এক
    সাত" (active); a subdivision `1701` "Test Subdivision" "পরীক্ষা মহকুমা" (`17`, active); a
    police station `170101` "Test PS" "পরীক্ষা থানা" (`1701`, `"commissionerateCode": "17"`,
    active).
    - (a) Load `M10`: exit code 0, stdout
      `{"event":"masters_loaded","inserted":4,"updated":0,"unchanged":21}`; the table `district`
      has the 2 rows `17` and `017`; `rows()` is equal to `fileRows(M10)`.
    - Then, each from the database after (a), `M10` with 1 new district row: (k) the code is the
      JSON number `18`: `master_file_invalid`, `row` null; (l) `"1.7"`: `master_code_invalid`,
      `row` null; (m) `"-17"`: `master_code_invalid`, `row` `-17`; (n) `"১৭"`:
      `master_code_invalid`, `row` null; (o) `"17 "`: `master_code_invalid`, `row` null. Each:
      exit code 1, in `expectNoChange`.
    - (p) a new district with the code `"1234567890123456"`: exit code 0, `inserted` 1.
- [ ] **Step 2: Run.** `pnpm --filter @prb/profile exec vitest run test/masters-loader.test.ts`
      Expected: FAIL: TC-R1-12-105 (d) and (g) give exit code 0. The test `TC-R1-12-103 (loader)`
      can pass at once (the rules of Tasks 23 and 24): it is a guard test. Show 1 failure: change
      `MASTER_CODE_PATTERN` to `/^[A-Z][A-Z0-9]{0,15}$/`, see (a) fail with
      `master_code_invalid`, undo the change, and write the result in the pull request text.
- [ ] **Step 3: Commit.**
      `git commit -m "test(red): TC-R1-12-105, TC-R1-12-103 (loader, guard test)"`
- [ ] **Step 4: Write the code.** Only the function `name`.
- [ ] **Step 5: Run.**
      `pnpm --filter @prb/profile test && pnpm --filter @prb/profile build`
      Expected: PASS.
- [ ] **Step 6: Commit.**
      `git commit -m "feat(profile): the loader refuses a master name with only white space"`

## Task 47: The commissionerate is not outside the masters (guard task)

**Runs after:** Task 37. **Before:** Task 48. **Test case:** TC-R1-12-102.

**Files:**

- Create (tests): `apps/api/test/profile-commissionerate.test.ts`
- Modify (tests): `packages/repo-tests/src/profile-boundaries.test.ts`

No product code changes: the form of Task 25 is strict, the stores of Tasks 26 and 27 do not read
the commissionerate, and no commissionerate route was made. A test that fails shows a fault: keep
it, commit it as red, then repair the product code.

- [ ] **Step 1: Write the tests.**
  - `apps/api/test/profile-commissionerate.test.ts`:
    `it('TC-R1-12-102 no answer, no route and no audit value has the commissionerate', ...)`:
    the profile world (`TP111` names `17`), a log recorder on `C`, `FULL(A1)` (version 5). With
    `K1`:
    - (a) `GET /candidate/v1/masters/districts/TD1/police-stations`: `200`; for each item,
      `Object.keys(item)` is `toEqual(['code', 'nameEn', 'nameBn'])`.
    - (b) `GET /candidate/v1/profile`: `200`; `address.permanent.policeStation` is
      `toStrictEqual`
      `{ code: 'TP111', nameEn: 'Asansol (North)', nameBn: 'আসানসোল (উত্তর)', active: true }`;
      `res.text` does not match `/commissionerate/i`.
    - (c) `GET /candidate/v1/masters/commissionerates`; (d)
      `GET /candidate/v1/masters/commissionerates/17/police-stations`:
      `expectError(res, 404, 'not_found')`.
    - (e) `PUT` address with version 5, same `true`, `communication` null, and `permanent`
      `{ ...ADDR1, commissionerateCode: '17' }`: `expectError(res, 400, 'bad_request')`, in
      `expectNoChange`.
    - (f) `loadFile(M9)` (`M0` with `17` `active` false, and `TP111` and `TP112`
      `commissionerateCode` null) gives `{ inserted: 0, updated: 3, unchanged: 18 }`. Then
      `GET /candidate/v1/profile`: `200`; `completeSections` contains `'address'`;
      `address.permanent.policeStation.active` is true.
    - (g) `PUT` address, version 5, same `true`, `ADDR1` with `postOffice` `Ushagram Bazar`:
      `200`, version 6. The new `audit_event` has `action` `profile.address_update`; the JSON
      text of its `old_value` and of its `new_value` does not match `/commissionerate/i`.
    - No answer of the test has the status `500`. No log line of `C` has a field name or a field
      value (without `time`) that matches `/commissionerate/i`.
  - `packages/repo-tests/src/profile-boundaries.test.ts`:
    `it('TC-R1-12-102 (unit) only the loader reads the commissionerate', ...)`: no `.ts` file of
    `apps/api/src` contains the text `commissionerate` (any letter case). The files
    `packages/profile/src/profile/view.ts`, `packages/profile/src/profile/store.ts` and
    `packages/profile/src/masters/store.ts` do not contain it. The file
    `packages/profile/src/masters/loader.ts` contains it (so the test reads the right folder).
- [ ] **Step 2: Run.**
      `pnpm --filter api exec vitest run test/profile-commissionerate.test.ts`
      `pnpm --filter @prb/repo-tests exec vitest run src/profile-boundaries.test.ts`
      Expected: PASS (guard tests).
- [ ] **Step 3: Show that the tests can fail.** (1) In `listPoliceStationsOfDistrict`, add
      `p.commissionerate_code` to the select list and a key `commissionerateCode` to each item;
      build `@prb/profile`: (a) fails, and the unit test fails. Undo. (2) In `forms.ts`, make the
      address object not strict (`z.object`); build: (e) fails. Undo and build. Write the 2
      results in the pull request text.
- [ ] **Step 4: Commit.**
      `git commit -m "test: TC-R1-12-102 (guard tests, the commissionerate stays in the masters)"`

## Task 48: Numeric text codes at the API; an English name in `nameBn` (guard task)

**Runs after:** Task 47. **Before:** Task 38. **Test cases:** TC-R1-12-103 (owner), the API part of
TC-R1-12-105.

**Files:**

- Create (tests): `apps/api/test/profile-numeric-codes.test.ts`

No product code changes: the rules are in Tasks 23 to 27 and 44.

- [ ] **Step 1: Write the tests.** `apps/api/test/profile-numeric-codes.test.ts`:
  - `it('TC-R1-12-103 a code is text: "17" works, and "017" is another code', ...)`: the profile
    world; `A1` with `PERS1` (version 1). `M10` is the file of Task 46.
    - (a) `loadFile(M10)` gives `{ inserted: 4, updated: 0, unchanged: 21 }`.
    - (b) `GET /candidate/v1/masters/districts` with `K1`: `200`; `res.text` is exactly the JSON
      text of this list (1 line, no space), and each `code` is a JSON string:

      ```
      [{"code":"TD2","nameEn":"Nadia","nameBn":"নদিয়া"},
      {"code":"TD1","nameEn":"Paschim Bardhaman","nameBn":"পশ্চিম বর্ধমান"},
      {"code":"17","nameEn":"Test District Seventeen","nameBn":"পরীক্ষা জেলা সতেরো"},
      {"code":"017","nameEn":"Test District Zero One Seven",
       "nameBn":"পরীক্ষা জেলা শূন্য এক সাত"}]
      ```

    - (c) `GET /candidate/v1/masters/districts/17/police-stations`: `200`; `res.text` is exactly
      `[{"code":"170101","nameEn":"Test PS","nameBn":"পরীক্ষা থানা"}]`.
    - (d) `GET /candidate/v1/masters/districts/017/police-stations`: `200`; `res.text` is `[]`.
    - (e) `PUT` address, version 1, same `true`, `ADDR1` with `districtCode` `'17'` and
      `policeStationCode` `'170101'`: `200`, version 2; `address.permanent.district.code` is the
      string `'17'` (`typeof` is `string`); the row has `perm_district_code` `17`,
      `perm_subdivision_code` `1701`, `perm_police_station_code` `170101`; 1 new `audit_event`
      `profile.address_update` whose `new_value.permanent.districtCode` is the string `'17'`.
    - (f) version 2, `ADDR1` with `districtCode` `'017'` and `policeStationCode` `'170101'`:
      `422` `profile_invalid` with exactly 1 field: the path `permanent.policeStationCode` and
      the code `master_mismatch` (`expectFieldErrors`).
    - (g) version 2, `districtCode` the JSON number `17`; (h) `districtCode` `'১৭'`; (i)
      `districtCode` `' 17'`: `expectError(res, 400, 'bad_request')`.
    - (j) `GET /candidate/v1/masters/districts/%E0%A7%A7%E0%A7%AD/police-stations`:
      `expectError(res, 400, 'bad_request')`.
    - (f) to (j) are in `expectNoChange`. No answer has the status `500`.
    - (k) to (p) are in `TC-R1-12-103 (loader)` of Task 46. In this test, 1 check with the test
      world is sufficient: `loadFile` of `M10` with a new district with the code `'1.7'` rejects
      with an error that has `code` `master_code_invalid` and `row` null.
  - `it('TC-R1-12-105 (API) the English name in nameBn is given as it is', ...)`: `loadFile` of
    `M0` with `TD2` `nameBn` `'Nadia'` gives `{ inserted: 0, updated: 1, unchanged: 20 }`.
    `GET /candidate/v1/masters/districts` with `K1`: `200`; `res.text` contains
    `{"code":"TD2","nameEn":"Nadia","nameBn":"Nadia"}`.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/profile-numeric-codes.test.ts`
      Expected: PASS (guard tests).
- [ ] **Step 3: Show that the tests can fail.** (1) Change `MASTER_CODE_PATTERN` to
      `/^[A-Z][A-Z0-9]{0,15}$/`; build `@prb/profile`: TC-R1-12-103 (a) fails
      (`master_code_invalid`). Undo. (2) In the function `name` of `loader.ts`, refuse a `nameBn`
      with no Bengali letter; build: TC-R1-12-105 (API) fails. Undo and build. Write the 2
      results in the pull request text.
- [ ] **Step 4: Run all API tests.** `pnpm --filter api test` Expected: PASS.
- [ ] **Step 5: Commit.**
      `git commit -m "test: TC-R1-12-103, TC-R1-12-105 (guard tests, numeric text codes)"`

---

## Tests of other items that change (Part 2b)

- **The lists of the central tables (R1-03, R1-42)**, Task 43:
  `packages/db/test/audit-triggers.test.ts`, `packages/db/test/delete-guard-refusal.test.ts` and
  `packages/audit/test/with-audit.test.ts` get the table `commissionerate` (key `code`; `SELECT`
  only for `prb_read`).
- **TC-R1-12-12**, Task 27: `PROFILE_TABLES` of
  `packages/repo-tests/src/profile-boundaries.test.ts` also has `commissionerate`.
- **TC-R1-06-10, TC-R1-42-68**: no change. The function bodies and the digest do not change.
- **TC-R1-06-58**: no change by Part 2b. There is no new route.

## Changes outside the item's own files (Part 2b)

Part 2b adds only these to the list of Part 2: the 3 test files of the lists of the central
tables (Task 43, the same files as Task 20). Not touched: the same list as in Part 2. No new
migration file. No new dependency. No new route. No new i18n key.

## Notes for the lead agent (Part 2b)

1. **Task 20 is mid-build.** Its section in "Changes to Part 2 tasks" gives the exact steps. The
   planner read the working tree file (there was no shell for `git diff`): it has the table
   `state` with the old check `'^[A-Z0-9]{1,16}$'`. Only that line and 1 comment sentence change.
   The red commit `a5643ee` stays; a second test commit comes before the code commit.
2. **The real masters.** The pull request of the lead session with the real file needs: 36 state
   rows with ISO codes (also `IN-WB`, active), the 20 commissionerates, and the legacy numeric IDs
   as text codes of 1 to 16 characters. The English name can be in `nameBn`. This plan adds none
   of these rows.
3. **`prb_app` cannot read `commissionerate`.** A later item that shows the commissionerate adds
   the grant in a new migration file, and changes the unit test of Task 47 for the file that
   reads it.
4. **`police_station.commissionerate_code` is in `audit_change`.** The trigger row of a police
   station has the column. This is correct: it is a master value, not a profile value.
5. **A local database with the old file.** As in Part 2, note 1: make the local databases again.
6. **Guard tasks.** Tasks 47 and 48, and the test `TC-R1-12-103 (loader)` of Task 46, can pass
   at once. Each names the change that must make it fail. The pull request text gets the results.
7. **Library facts.** Part 2b uses no new library function. The planner did not check 1 point in
   the documents: that `z.string().nullable().optional()` of the zod version of the repository
   accepts a missing key, `null` and a string, and refuses a number (Task 23; TC-R1-12-100 (b),
   (l) show it).

## Points for the test designer

The lead agent takes these 2 points to the test designer. They are not design conflicts.

1. **TC-R1-12-85 (n).** The row says: the state `WB` with the 3 codes of (a) gives SQLSTATE
   `23503`. PostgreSQL does the `CHECK` constraints of a row before the foreign key trigger. A
   state that is not `IN-WB` with the 3 master codes fails
   `candidate_profile_perm_other_state_check` first, so the result is `23514`. The test-case
   notes ("Data") give this check. Proposal (P43, in Task 21): (n1) `WB` with the 3 codes:
   `23514`; (n2) `WB` with the 3 codes null and the 2 names: `23503`. The 2 forms show that the
   old code is refused. (i) (`IN-ZZ`) uses the form of (n2).
2. **The form of a reference code in the masters file.** "Notes for the planner" say that
   `districtCode`, `subdivisionCode` and `commissionerateCode` must match `MASTER_CODE_PATTERN`,
   and that a string with the wrong form gives `master_code_invalid`. TC-R1-12-100 (m) says that
   `"commissionerateCode": ""` gives `master_commissionerate_unknown`. The plan follows the row
   of the test case (P38): the loader does not check the form of a reference code, because a
   reference with a wrong form is never a code of its list. Proposal: change the sentence of the
   notes.

## Design conflicts (Part 2b)

None. No decision of the design changes. The second owner answer of 2026-12-09 is in the
test-case file. The points that the owner did not state are in "Planner decisions of Part 2b".
