# R1-08 Duplicate Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** When a candidate saves the father's name or the mother's name, the system compares the
account with the other accounts that have the same date of birth. The compare uses the name, the
date of birth, the father's name and the mother's name (owner answer Q1 of 2026-12-10), with
tolerance for spelling in English and in Bengali script. A match never blocks
the candidate. It makes 1 entry in a central queue. A staff member with the permission reads the
queue and decides: `duplicate` (the system links the 2 accounts, and merges nothing) or
`not_duplicate`. Each data change is in the audit log.

**Architecture:** Back end only. No screen (R1-26). The item has 7 parts.

- **`@prb/db` (change).** 1 new central migration file `0010_duplicate_check.sql`: the tables
  `duplicate_entry`, `candidate_link` and `duplicate_check_work`, their rights, the index
  `candidate_account_date_of_birth_idx`, the trigger `duplicate_check_enqueue` on
  `candidate_profile`, and the grant with no drive in `staff_permission_grant`. The redaction list
  does not change: no new column holds a secret.
- **`@prb/duplicates` (new package `packages/duplicates`).** The match rule (a pure function), the
  SQL of the 3 new tables, the check step of the worker, and `linkedAccountsOf`. Only this package
  has SQL for the 3 tables.
- **`@prb/accounts`, `@prb/profile` (small additions).** 3 read functions. Thus `@prb/duplicates`
  reads no table of another module (design §5.1).
- **`@prb/staff` (small change).** The code `duplicate.check` in the catalogue, and a grant with no
  drive for a code whose only scope is `all`.
- **`@prb/http` (small change).** 3 new error codes.
- **`apps/api`, admin group (change).** The folder `apps/api/src/duplicate/` with 3 routes under
  `/admin/v1/duplicates`, behind `StaffGuard`. 1 new line in `apps/api/src/groups.ts`. A small
  change of `StaffAdminService.grant`. The candidate group gets no new route and no new code.
- **`apps/worker` (minimal change).** 1 queue, 1 processor and 1 job scheduler, which call
  `runDuplicateCheckJob` of `@prb/duplicates`. No new setting.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24 (`String.prototype.normalize`,
`node:crypto` `createHash`, `randomUUID`), NestJS 12, class-validator, Kysely 0.29, `pg` 8,
PostgreSQL 16, Redis 7, BullMQ 6, Vitest 5 with V8 coverage, Testcontainers 12, supertest. No new
outside dependency. No phonetic library and no transliteration library.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §7, §10, §14, §16 (also §5.1,
§6.1, §11.2 item 6, §15, §17.1). Test cases:
`docs/superpowers/plans/items/R1-08-duplicate-check.test-cases.md` (85 cases, TC-R1-08-01 to
TC-R1-08-85; the cases 76 to 85 come from the owner answers and the review of 2026-12-10). The row of a test case in that file is the source of each test: its Given, When and
Then. This plan gives the task, the file, the test name and the minimum assertions.

**Roadmap:** The lead agent changes the row R1-08 of `ROADMAP.md` (state, plan link, pull request
link, and the dependency R1-12). No task of this plan changes `ROADMAP.md`.

---

## Facts from the lead agent (2026-12-09)

- R1-12 is merged on `main` (commit 3a8e28c). `candidate_profile.father_name` is available. The
  test-case file says in its Q9 that R1-12 is in review. That text is not correct. This plan does
  not change the test-case file.
- The migration file is `packages/db/migrations/central/0010_duplicate_check.sql`. No other number.
- No task changes `.github/workflows/ci.yml`, `packages/config`, `apps/*/src/main.ts` or
  `apps/api/src/app.factory.ts`.
- Nothing in this plan was an owner decision on 2026-12-09. Each product choice was a proposal.
  The section "Open questions for the owner" lists them. The owner answered them on 2026-12-10: see
  the next section.

## Owner answers (2026-12-10)

The project owner gave these answers to the open questions. They are decisions, not proposals.

- **Q1:** the consonant-key rule, threshold 80, AND the mother's name is a 4th required field.
  Match = equal date of birth + name, father's name and mother's name each at level >= 80. "Always
  required": an account with no father's name OR no mother's name (or no token after cleaning) is
  not compared until it has both. (Honorifics for the mother's name: treat like the father's name
  — strip leading honorifics such as LATE/LT/SMT/SRIMATI/MRS/শ্রীমতী/স্বর্গীয়া/স্বর্গীয়/মৃত; add
  the female forms you need.)
- **Q2:** compare across scripts (already so).
- **Q3:** option B — the 3 surname pairs AND Ganguly/Gangopadhyay (4 pairs; add the needed
  SURNAME_KEYS entries, e.g. GANGULY/GANGULI/GANGOPADHYAY/গঙ্গোপাধ্যায়/গাঙ্গুলী → one key).
- **Q4** A, **Q6** A, **Q7** A, **Q8** A, **Q9** A, **Q10** A, **Q11** A (update the test-case
  file to match the plan: TC-57, TC-47, TC-65 differences and e2e level), **Q12** A.
- **Q5:** option A extended: the trigger on candidate_profile writes 1 work row when a new or
  different father's name OR mother's name is saved (and the new value is not null). Migration
  0010 is not merged: change `0010_duplicate_check.sql` in place.
- The queue entry list item and the detail route also show the mother's names of both accounts
  (same pattern as the father's names; module boundaries stay: no SQL on candidate_profile outside
  packages/profile/src).

What the plan changes for these answers (the builder of 2026-12-10):

- The match rule (the section "The match rule" below): the 4th field `motherName`, the female
  honorifics, the 4th surname pair, and 2 fixes of the review (a side of only initials, and the
  Bengali digits and dandas are separators).
- P2: the trigger also reacts to the mother's name. `0010_duplicate_check.sql` changes in place
  (it is not merged).
- P4: a work item that failed in a job run is not taken again in the same run (review fix), so
  100 or more items that fail each time do not block the newer items.
- `readParentNames` of `@prb/profile` (new, Task 4) gives the father's and the mother's name.
  The list item and the detail of the queue give `fatherName` and `motherName` of each account.
  The list item had no father's name before; the builder adds both names to the list item, so
  that the list shows the "same pattern" as the detail.
- `fields` of an entry has the 4th key `motherName`. The score is the mean of the 3 levels.
- The new test cases TC-R1-08-76 to TC-R1-08-85 (test-case file).

## Planner decisions (names and values that the design leaves to the builder)

A decision with the mark **(differs)** is not the text of the test-case file. The lead agent tells
the test designer.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | The package is `@prb/duplicates` (`packages/duplicates`), with 1 entry `.`. Its `package.json`, `tsconfig*.json`, `turbo.json` and `vitest.config.ts` are copies of `packages/staff` (no script `cli`). Dependencies: `@prb/accounts`, `@prb/audit`, `@prb/profile`, `kysely`. Dev dependencies: `@prb/db`, `@prb/test-world`, `@prb/testing`, `@types/pg`, `pg`.                                                                                                                                                                                                                                                                                            |
| P2  | **What starts a check.** The trigger `duplicate_check_enqueue` on `candidate_profile` writes 1 row in `duplicate_check_work` in the transaction of the save, when the father's name or the mother's name is new or different and the new value is not null (owner answer Q5, 2026-12-10). A save that changes both names writes 1 row. The worker processes the rows (design §15: "A business event does not depend on Redis. It is an outbox row in PostgreSQL"). The candidate request does no compare. No file under `apps/api/src/profile` or `packages/profile/src/rules` changes.                                                                      |
| P3  | The name and the date of birth start no check: `prb_app` has no `UPDATE` right on `candidate_account.name` and `candidate_account.date_of_birth` (central `0007`), and no route changes them (R1-12 Q1). The item that adds such a route adds the trigger.                                                                                                                                                                                                                                                                                                                                                                                                   |
| P4  | The worker runs the job `duplicate-check` on the queue `duplicate-check` each 5 s (`DUPLICATE_CHECK_INTERVAL_MS = 5000`, a constant). 1 batch has 100 work items (`DUPLICATE_CHECK_BATCH = 100`). 1 job run does at most 50 batches. No new setting. A work item that failed (or that another run had) in a job run is not taken again in the same job run (`pendingWork` gets the IDs to skip), and the job stops when a batch finds no work item. The next job run tries the failed items again. The pending items come in the order of the number `id` (the fix of 2026-12-10: the statement ordered by the text of the number, so `10` came before `2`). |
| P5  | 1 work item is 1 `withAudit` transaction (`read committed`): lock the work row (`for update skip locked`), compare, insert the new entries (`on conflict (account_a, account_b) do nothing`), set `processed_at`. An error rolls back all of it, writes 1 log line `duplicate_check_failed`, and the next run tries the item again.                                                                                                                                                                                                                                                                                                                          |
| P6  | **Module boundary (§5.1).** `@prb/duplicates` has no SQL with the names `candidate_account` or `candidate_profile`. It calls `findAccountsBornOn` and `findAccountIdentities` of `@prb/accounts` and `readParentNames` of `@prb/profile` (new, Task 4; it replaces `readFatherNames` after the owner answers). The search is 2 statements, not 1 join. The foreign keys, the index on `candidate_account` and the trigger on `candidate_profile` are database objects of the file `0010` (as the foreign key of R1-07 to `drive_database`).                                                                                                                  |
| P7  | **The match rule** is `matchIdentity(a, b)`. The date of birth must be equal. The name, the father's name and the mother's name each get a level `0`, `80`, `90` or `100`. `FIELD_THRESHOLD = 80`. `match` is true when the date is equal and the 3 levels are `80` or more (owner answer Q1). `score` is `Math.round((nameLevel + fatherLevel + motherLevel) / 3)` when the date is equal, else `0`. The section "The match rule" has the exact steps. No edit distance.                                                                                                                                                                                    |
| P8  | V12, V13 and V14 give "match", through a fixed list of 4 surname pairs (test-case Q7; owner answer Q3 B: Chatterjee, Banerjee, Mukherjee and Ganguly). V04, V19, V20, V21, V28 and V29 give "match" (the proposed values).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P9  | The canonical order of a pair is the order of the lower-case UUID texts (the same order as the PostgreSQL type `uuid`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P10 | **Permission.** The new code is `'duplicate.check': { scopes: ['all'], roles: ['super_admin', 'prb_user'] }`. A `prb_user` gets it through a grant with no drive (`drive_code` null). The existing code `duplicate.review` (scope `drive`) does not change: R1-16 uses it. See "Design conflicts" 1 and owner question 4.                                                                                                                                                                                                                                                                                                                                    |
| P11 | The unique rule of a grant with no drive is the new index `staff_permission_grant_all_key` on `(account_id, code)` where `revoked_at is null and drive_code is null`. The index of R1-07 does not change. `CONFLICT_KEYS` of `packages/staff/src/store.ts` gets the new name with the kind `grant`.                                                                                                                                                                                                                                                                                                                                                          |
| P12 | The database has no list of the codes that can have no drive. The catalogue decides (`checkGrant`), as in R1-07. A row with no drive and a code of scope `drive` gives no access: `covers()` compares the drive of the grant with the drive of the target.                                                                                                                                                                                                                                                                                                                                                                                                   |
| P13 | **(differs)** A read of the queue writes 1 `audit_event` and no `audit_change` row: `duplicate.list_read` (the list) and `duplicate.read` (1 entry, `object_id` the entry ID). Cause: design §14 point 1 ("The API logs each action of each user"), and the merged R1-07 code does the same (`staff.list_read`, `staff.read` in `apps/api/src/staff/admin/staff-admin.service.ts`). The test-case file says in Q6 "No, as the read routes of R1-07"; the R1-07 routes do write the event. TC-R1-08-57 thus gets the Then: "Both give `200`. The audit counts change by 2 events and 0 changes. `e12` does not change." See owner question 8.                 |
| P14 | **(differs)** TC-R1-08-47, account `VO1`: a `vle_operator` cannot log in to the admin group, and `StaffGuard` ends its sessions and gives `401` (R1-07, guard step 7). The test makes the session of `VO1` with the session store and expects `401` for `ALL3`. `PA1`, `PU1` and `PU5` get `403`.                                                                                                                                                                                                                                                                                                                                                            |
| P15 | **(differs in form)** TC-R1-08-65: 1 test with 20 rounds in 1 PostgreSQL. Each round has 2 new accounts and 1 new open entry. A new PostgreSQL for each round adds no check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P16 | TC-R1-08-55 (d): an entry ID in capital letters gives `200` (`ParseUUIDPipe` accepts it, and the statement casts the parameter to `uuid`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P17 | The cursor of the list is `<payload>.<check>`. `payload` is base64url of `<status>\|<detected_at text>\|<entry id>`. `check` is the first 16 hex digits of the SHA-256 of the payload text. The server refuses (`400`) a cursor whose check is wrong, whose payload is not the canonical base64url text of its bytes, or whose status is not the status of the request. The cursor is not a secret and gives no right: each request has the permission check.                                                                                                                                                                                                |
| P18 | The limits of the body of `DD`: `decision` matches `^(duplicate\|not_duplicate)$`; `reason` is an optional string of at most 4000 code points in the DTO (else `400`), and the service gives `422` `reason_required` for no content and `422` `reason_too_long` for more than 1000 code points.                                                                                                                                                                                                                                                                                                                                                              |
| P19 | Log events. Worker: `duplicate_check_failed` (`accountId`, `workId`, `errorName`, `errorCode`; `errorFields` of `@prb/audit` gives only the name and the code of the error, never its message, its PostgreSQL `detail` or a parameter), `duplicate_check_run` (`processed`, `skipped`, `failed`, `entries`; only when `processed + failed > 0`). Admin group: `duplicate_decided` (`entryId`, `decision`, `actorId`, `requestId`), `duplicate_admin_error` (`accountId` of the staff member, `requestId`, `errorName`, `errorCode`). No line has a name, a date of birth, a father's name, a mother's name or a reason.                                      |
| P20 | The advisory lock keys `7262` to `7266` are in use. This item uses no advisory lock.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| P21 | The level `e2e` is an API flow over HTTP (`fetch`) against the candidate group and the admin group on real ports, with the job function `runDuplicateCheckJob` on a 200 ms timer in the test process. `apps/worker/test/duplicate-jobs.test.ts` shows that the real `startWorker` runs the same function (an app does not import another app). The lead agent must confirm this level.                                                                                                                                                                                                                                                                       |

## The match rule (exact steps)

All functions are pure and are in `packages/duplicates/src/match/`. Write each Bengali constant
with `.normalize('NFC')`.

**Step 1, `cleanText(text)`.** `text.normalize('NFC')`. Remove U+200C and U+200D. Remove `'`
(U+0027) and U+2019. Make Latin letters upper case. Replace each code point that is not `A` to `Z`
and not in U+0980 to U+09FF with a space. The Bengali digits U+09E6 to U+09EF and the signs U+09F2
to U+09FB (currency and fraction signs) are also replaced with a space; the dandas U+0964 and
U+0965 are not in the Bengali block, so they are spaces too (review fix, 2026-12-10). Make each run
of spaces 1 space. Trim. (NFC makes U+09DF the pair U+09AF U+09BC, so V23 is equal.)

**Step 2, tokens.** Split at the space. For the father's name and the mother's name only (`kind`
`'father'` or `'mother'`): while the list has more than 1 token and the first token is in
`HONORIFICS`, remove the first token. `HONORIFICS` = `LATE`, `LT`, `SRI`, `SHRI`, `SREE`, `SHREE`,
`MR`, `SMT`, `SRIMATI`, `SHRIMATI`, `SREEMATI`, `MRS`, `শ্রী`, `শ্রীমতী`, `শ্রীমতি`, `স্বর্গীয়`,
`স্বর্গীয়া`, `মৃত` (owner answer Q1: the female forms for the mother's name; 1 list for both
parents).

**Step 3, the key of a token.**

1. A token in `SHORT_FORMS` has the key `MHMD`: `MD`, `MOHD`, `MHD`, `মোঃ`, `মো`, `মোহাঃ`, `মুঃ`.
   (The compare is on the token text, not on the key: `MADHU` also has the letters `M`, `D`.)
2. Else read the token from left to right and write consonant codes. A vowel writes no code.
   - Latin, longest text first: `CHH`→`C`, `KSH`→`KS`, `CH`→`C`, `SH`→`S`, `KH`→`K`, `GH`→`G`,
     `JH`→`J`, `TH`→`T`, `DH`→`D`, `PH`→`F`, `BH`→`B`, `RH`→`R`. Then 1 letter: `B`→`B`, `C`→`K`,
     `D`→`D`, `F`→`F`, `G`→`G`, `H`→`H`, `J`→`J`, `K`→`K`, `L`→`L`, `M`→`M`, `N`→`N`, `P`→`P`,
     `Q`→`K`, `R`→`R`, `S`→`S`, `T`→`T`, `V`→`B`, `W`→`B`, `X`→`KS`, `Y`→`Y`, `Z`→`J`. `A`, `E`,
     `I`, `O`, `U` are vowels.
   - Bengali: `ক খ`→`K`, `গ ঘ`→`G`, `ঙ ঞ ণ ন ং`→`N`, `চ ছ`→`C`, `জ ঝ`→`J`, `ট ঠ ত থ ৎ`→`T`,
     `ড ঢ দ ধ`→`D`, `প`→`P`, `ফ`→`F`, `ব ভ`→`B`, `ম`→`M`, `র`→`R`, `ল`→`L`, `শ ষ স`→`S`, `হ`→`H`,
     `ঋ ৃ`→`R`. `ড` or `ঢ` with U+09BC →`R`. `য` with U+09BC →`Y`. U+09CD then `য` →`Y`. `য` in
     each other place →`J`. The other vowels, the vowel signs, `ঁ` and `ঃ` write no code.
   - Double consonant: do not write a code that is equal to the code before it when no vowel is
     between them (Latin: the 2 letters are adjacent; Bengali: U+09CD is between them).
   - When the token starts with a Latin vowel, or with a Bengali vowel letter U+0985 to U+0994
     that is not `ঋ`, the key starts with the marker `A`.
3. Then `SURNAME_KEYS` changes the key: `CTPDYY`→`CTRJ`, `CYTRJ`→`CTRJ`, `BNDYPDYY`→`BNRJ`,
   `BNDPDYY`→`BNRJ`, `BYNRJ`→`BNRJ`, `MKPDYY`→`MKRJ`, `GNGLY`→`GNGL`, `GNGPDYY`→`GNGL` (owner
   answer Q3 B: `GANGULY`, `GANGULI`, `GANGOPADHYAY`, `গঙ্গোপাধ্যায়`, `গাঙ্গুলী` have the key `GNGL`).
4. A token with an empty key is removed. A Latin token of 1 letter is an initial
   (`initial: true`).

**Step 4, the level of 2 texts** (`nameLevel(a, b, kind)`, `kind` is `'name'`, `'father'` or
`'mother'`):

- `100`: the texts after steps 1 and 2 are equal (and have 1 token or more).
- `0`: a side whose tokens are all initials (and the texts are not equal). An initial alone does
  not identify a person: `A` and `ARUN` are not the same name (review fix, 2026-12-10).
- `90`: the joined keys are equal. The joined key is the key of the first token, then the keys of
  the other tokens without their marker `A`; a code that is equal to the last code of the token
  before it is not written again.
- `80`: the token sets match. `S` is the shorter list and `L` the longer list. Each token of `S`
  takes 1 different token of `L`: first the tokens that are not initials (equal keys), then the
  initials (an initial matches a token whose key starts with the key of the initial; 2 initials
  match when their keys are equal). All tokens of `S` have a partner, at least 1 token of `S` that
  is not an initial has a partner with an equal key, and `L` has no more token, or `L` has exactly 1
  more token and `S` has 2 tokens or more.
- `0`: all other cases, also when a side has no token.

**Step 5, the result.** A side whose father's name or mother's name is `null`, or has no token
after step 1, gives `{ match: false, notCompared: true }` (owner answer Q1: both names are always
required). Else `{ match, score, fields: { name, dateOfBirth, fatherName, motherName } }` with
`dateOfBirth = a.dateOfBirth === b.dateOfBirth`, `name = nameLevel >= 80`,
`fatherName = fatherLevel >= 80`, `motherName = motherLevel >= 80`, and
`match = dateOfBirth && name && fatherName && motherName`.

Examples that the implementer must get: `SK. RAHAMAN` → `SK`, `RHMN`; `SHAIKH RAHMAN` → `SK`,
`RHMN`; `MOHAMMED` → `MHMD`; `CHATTOPADHYAY` → `CTPDYY` → `CTRJ`; `ANANYA` → `ANNY`; `ANUPAM` →
`ANPM`; `অনন্যা` → `ANNY`; `মণ্ডল` and `মন্ডল` → `MNDL`; `রহিম শেখ` → `RHM`, `SK`; `আব্দুল করিম` →
`ABDL`, `KRM`; `ROY`, `RAY` and `রায়` → `RY`; `ABDUL RAHAMAN` and `ABDULRAHAMAN` → joined
`ABDLRHMN`; `GANGULY`, `গাঙ্গুলী` and `GANGOPADHYAY` → `GNGL`; `মিতা` and `MITA` → `MT`.

Known limits (not in the test cases; the README lists them): `SINGH` and `সিংহ` do not match; a
Latin name that starts with `Y` and its Bengali form with `ই` do not match; 2 persons with the same
date of birth, the same father and names with the same consonants (for example `RINA` and `RUNA`)
match and go to the queue.

## Test case → task

The owner task has the `it` of the whole test case. A part in another task has the same ID and a
text in brackets, for example `TC-R1-08-41 (schema) ...`.

| Test cases                          | Owner task | Test files                                                                                                                                                              |
| ----------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-08-01, -02, -03, -05          | 1          | `packages/db/test/duplicate-check.test.ts`                                                                                                                              |
| TC-R1-08-06 to -20                  | 2          | `packages/duplicates/test/match.unit.test.ts`, `packages/duplicates/test/key.unit.test.ts`                                                                              |
| TC-R1-08-39, -40                    | 3          | `packages/staff/test/catalogue.unit.test.ts`, `packages/staff/test/store.test.ts` (part of -41)                                                                         |
| (parts of -04)                      | 4          | `packages/accounts/test/store.test.ts`, `packages/profile/test/profile-store.test.ts`                                                                                   |
| TC-R1-08-04                         | 5          | `packages/duplicates/test/search.test.ts`, `packages/duplicates/test/store.test.ts` (parts of -03, -58, -64, -68)                                                       |
| TC-R1-08-21 to -30, -33 to -38      | 6          | `packages/duplicates/test/check.test.ts`, `apps/api/test/duplicate-check.test.ts`, `apps/api/test/duplicate-check-names.test.ts`                                        |
| TC-R1-08-41                         | 7          | `apps/api/test/duplicate-grant.test.ts`                                                                                                                                 |
| TC-R1-08-32, -42, -51 to -57        | 8          | `apps/api/test/duplicate-queue.test.ts` (parts of -43, -47)                                                                                                             |
| TC-R1-08-31, -43 to -50, -58 to -72 | 9          | `apps/api/test/duplicate-access.test.ts`, `apps/api/test/duplicate-decision.test.ts`, `apps/api/test/duplicate-errors.test.ts`                                          |
| (parts of -23, -74)                 | 10         | `apps/worker/test/duplicate-jobs.test.ts`                                                                                                                               |
| TC-R1-08-73, -74, -75               | 11         | `packages/repo-tests/src/duplicate-docs.test.ts`, `packages/repo-tests/src/duplicate-boundaries.test.ts` (part of -35), `apps/api/test/e2e/duplicate-flows.e2e.test.ts` |

Count: 4 + 15 + 2 + 0 + 1 + 16 + 1 + 9 + 24 + 0 + 3 = 75. Each test case has exactly 1 owner task.

The test cases of the owner answers and of the review (2026-12-10):

| Test cases                                          | Test files                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| TC-R1-08-79 to -83 (and the rule parts of -76, -77) | `packages/duplicates/test/match.unit.test.ts`, `packages/duplicates/test/key.unit.test.ts`             |
| TC-R1-08-76, -77, -84, -85                          | `packages/duplicates/test/check.test.ts`                                                               |
| TC-R1-08-78                                         | `apps/api/test/duplicate-check.test.ts`, `packages/db/test/duplicate-check.test.ts` (the trigger part) |

Count with them: 75 + 10 = 85.
No test case goes to "Design conflicts".

## Task order and parallel work

```
Wave 1 (parallel):  Task 1    Task 2    Task 4
Wave 2 (parallel):  Task 3 (after 1)    Task 5 (after 1, 2, 4)
Wave 3 (parallel):  Task 6 (after 5)    Task 7 (after 1, 3)
Wave 4 (parallel):  Task 8 (after 6, 7)    Task 10 (after 6)
Wave 5:             Task 9 (after 8)
Wave 6:             Task 11 (after 9, 10)
```

- Task 2 makes the package `packages/duplicates` and `src/index.ts`. Tasks 5 and 6 add their
  export lines. After Task 2, run `pnpm install` to make the lock file again.
- Task 6 makes the test world `apps/api/test/duplicate-world.ts`. Tasks 7 to 9 and 11 change the
  world only to add a helper.
- Task 8 adds the 3 new error codes to `@prb/http`.

---

## Global Constraints

From the build plan and from the lead agent. Each task must obey them.

- TypeScript, ES modules (NodeNext, relative imports with `.js`). ESLint `strictTypeChecked`. No
  `any`, no `eslint-disable`, no `nosemgrep`.
- NestJS, 1 code base, the groups `candidate` and `admin` (`API_GROUP`, §5.1). The duplicate routes
  are only in the admin group.
- A module never reads the tables of another module (§5.1). Only `packages/duplicates/src` has SQL
  for `duplicate_entry`, `candidate_link` and `duplicate_check_work`. No source file outside
  `packages/accounts/src` has the text `candidate_account` in a code line
  (`packages/repo-tests/src/accounts-boundaries.test.ts`): use `ACCOUNT_OBJECT_TYPE` of
  `@prb/accounts` for the `objectType` of the audit event of the check.
- No dynamic SQL from user input (§16). Each value is a parameter of the Kysely `sql` tag. No
  `sql.raw`, `sql.lit`, `sql.id`, `sql.ref`, `sql.table` in `packages/duplicates/src` and
  `apps/api/src/duplicate`.
- Each endpoint checks the login and the permission on the server (§16). Each new route has
  exactly 1 marker `@RequirePermission('duplicate.check', { kind: 'all' })`. The body, the query
  and the headers of the browser never set the actor, the accounts of a pair or the status.
- Every data change writes to the audit log (§14). Each write of the 3 new tables is inside
  `withAudit` of `@prb/audit`, and a test shows the rows.
- A match never blocks the candidate (§7). No candidate answer, no candidate route and no session
  changes because of an entry, a decision or a link.
- No secret in code, configuration files, tables, logs or test fixtures (§16). The item adds no
  secret and no setting. `.env.example` does not change.
- Error responses show no technical detail (§16): exactly `{ "error": <code>, "requestId": <uuid> }`
  (`SafeErrorFilter`). A database error never goes to the filter as it is: the service catches it,
  writes 1 log line with `errorFields(error)`, and throws `InternalServerErrorException`.
- No log line has a name, a date of birth, a father's name, a mobile number, an e-mail address or a
  reason text (§17.1).
- **Lead: files that this item must not change.** `.github/workflows/ci.yml`, `packages/config/**`,
  `apps/*/src/main.ts`, `apps/api/src/app.factory.ts`, `apps/api/src/app.module.ts`. The only
  registration is 1 line in `apps/api/src/groups.ts`. The worker change is the 4 files of Task 10.
- **Lead: TDD.** Each task: the red tests (each name starts with a TC ID), the commit
  `test(red): TC-...`, then the code commit. A code commit never adds a test.
- Do not edit an applied migration file (`0001` to `0009`).
- Test data is synthetic. The tests use real PostgreSQL and Redis in test containers. No test is
  skipped. Line coverage of `@prb/duplicates`, `@prb/staff`, `@prb/accounts`, `@prb/profile`,
  `@prb/db`, `@prb/http`, `api` and `worker` is 80 % or more.
- Run `pnpm exec prettier --write` on each changed file before the commit.
- Each commit message ends with the 2 attribution lines that the session of the implementer gives
  (`Co-Authored-By: ...` and `Claude-Session: ...`).

## Review Focus

1 line of the build plan has "R1-08" as an owner. It is copied here, with the test steps that pin
it.

- **Line 4.** "Names in Bengali, and names in English with different spellings or spaces.
  Expected: the duplicate check finds "Sk. Rahaman" and "Shaikh Rahman" with the same date of birth
  and father's name; forms and PDFs show Bengali text correctly. Owners: R1-08 (test
  `matches common spelling variants`) and R1-17 (test `renders Bengali name in PDF`)."
  Test steps: Task 2 step 1 (`TC-R1-08-08 matches common spelling variants`), Task 6 step 1
  (TC-R1-08-38, the same pair through the database), Task 11 step 1 (TC-R1-08-74, the same pair
  through HTTP). The PDF part is R1-17.

1 more line applies through the test cases.

- **Line 3 (R1-03, used again).** "Someone changes data with direct SQL, not through the API.
  Expected: the audit trigger records the change with the database user, and the hash chain check
  still passes." Test steps: Task 1 step 1 (TC-R1-08-03, TC-R1-08-05).

## Conventions of the tests

These come from the test-case file ("In all sections"). Use the same names in the test code.

- `T0` is `2026-12-09T10:00:00.000Z`. `at(n)` sets the clocks of `C`, `M` and `W8` to `T0+n`.
- `E8` is `useDuplicateWorld()` of `apps/api/test/duplicate-world.ts` (Task 6). It extends
  `useProfileWorld()` (PostgreSQL in state A with all central files, Redis with `FLUSHALL`, the
  candidate group `C`, the masters `M0`). Before each test it removes, with `guardOff`, the rows of
  `candidate_link`, `duplicate_entry`, `duplicate_check_work`, `staff_recovery_code`,
  `staff_permission_grant` and `staff_account`.
- `IPA` `203.0.113.7`. `UA` `prb-test/1.0`. The origin of `M` is
  `https://console.prb.example.test`.
- `C1` to `C10`, `PU4`, `PU5`, `R1`, `e12`, `{X, Y}`, `DL`, `DG`, `DD`, `ALL3`, `settle()` and
  `W8` have the meaning of the test-case file. `W8` is `runDuplicateCheck` of `@prb/duplicates`
  with the pool of `prb_app`.
- "No personal data" is `expectNoPersonalData(text, w)`: the text has none of the names, dates of
  birth, fathers' names, mobile numbers and e-mail addresses of the candidates of the test, and not
  `R1`.

## Changes outside the item's own files

| No. | File                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Change                                                                                                                                                                                                                                                                                                                                                           | Cause                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| X1  | `packages/staff/src/catalogue.ts`, `packages/staff/src/store.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Task 3                                                                                                                                                                                                                                                                                                                                                           | The new code and the grant with no drive.                                            |
| X2  | `apps/api/src/staff/admin/staff-admin.service.ts`, `apps/api/src/staff/me/me.controller.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                       | Task 7: `driveCode` is `string \| null` in the 2 views; no `driveCode` in the body is `null`, not `''`.                                                                                                                                                                                                                                                          | TC-R1-08-41.                                                                         |
| X3  | `packages/accounts/src/store.ts`, `packages/accounts/src/index.ts`, `packages/profile/src/profile/store.ts`, `packages/profile/src/index.ts`                                                                                                                                                                                                                                                                                                                                                                                      | Task 4: 3 new read functions. No existing function changes.                                                                                                                                                                                                                                                                                                      | P6.                                                                                  |
| X4  | `packages/db/test/staff-account.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | The column list of `staff_permission_grant`: `['drive_code', 'text', true]`.                                                                                                                                                                                                                                                                                     | Task 1 makes the column nullable.                                                    |
| X5  | The tests that list the applied central files or the tables of `prb_central`. Search the test folders for `0009_staff_account` and `STAFF_ACCOUNT_MIGRATION`: `packages/db/test/{audit-default-rights,audit-redaction,candidate-account,candidate-profile,delete-guard-runner,drive-config-version,notification-log,summary-migrate}.test.ts`, `packages/audit/test/anchor-migration.test.ts`, `packages/summary/test/rebuild.test.ts`, `packages/test-world/src/support.test.ts`, `packages/repo-tests/src/audit-files.test.ts`. | Add `0010_duplicate_check` after the staff file, and the 3 new tables, only where a list is complete.                                                                                                                                                                                                                                                            | The new file.                                                                        |
| X6  | `apps/api/test/profile-cross.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The count of `audit_change` rows of the 3 saves is 4, not 3 (the save of a new father's name adds 1 `INSERT` on `duplicate_check_work`). In TC-R1-12-63, read the changes without the rows of `duplicate_check_work`. Run all tests of `@prb/profile` and `api`: each other count of all `audit_change` rows of a save that changes the father's name is 1 more. | P2.                                                                                  |
| X7  | `apps/api/test/staff-world.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Task 6: export `seedStaffAccount` and `loginStaff` (the code of `seedWith` and of `login`, moved, with no change of behaviour). `GrantSeed.driveCode` is `string \| null`.                                                                                                                                                                                       | The world of `E8` needs the staff accounts in the PostgreSQL of the candidate world. |
| X8  | `apps/worker/test/audit-jobs.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The exact value of `QUEUES` gets `duplicateCheck: 'duplicate-check'`.                                                                                                                                                                                                                                                                                            | Task 10.                                                                             |
| X9  | `packages/http/src/error.filter.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Task 8: 3 new codes in `HttpErrorCode`.                                                                                                                                                                                                                                                                                                                          | New errors.                                                                          |
| X10 | `README.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Task 11.                                                                                                                                                                                                                                                                                                                                                         | Docs gate.                                                                           |

Each such edit of a test is in the `test(red)` commit of its task.

---

## Task 1: The migration `0010_duplicate_check` (`@prb/db`)

**Depends on:** nothing. **Parallel with:** Tasks 2 and 4.

**Files:**

- Create: `packages/db/migrations/central/0010_duplicate_check.sql`
- Create (tests): `packages/db/test/duplicate-check.test.ts`
- Modify (tests): rows X4 and X5

**Interfaces (exact).** The file, in this order. Start it with a comment block in the style of
`0009_staff_account.sql`.

```sql
create table duplicate_entry (
  id              uuid        not null,
  account_a       uuid        not null,
  account_b       uuid        not null,
  score           smallint    not null,
  match_fields    jsonb       not null,
  status          text        not null,
  detected_at     timestamptz not null,
  decided_at      timestamptz,
  decided_by      uuid,
  decision_reason text,
  constraint duplicate_entry_pkey primary key (id),
  constraint duplicate_entry_pair_key unique (account_a, account_b),
  constraint duplicate_entry_account_a_fkey foreign key (account_a)
    references candidate_account (id),
  constraint duplicate_entry_account_b_fkey foreign key (account_b)
    references candidate_account (id),
  constraint duplicate_entry_decided_by_fkey foreign key (decided_by)
    references staff_account (id),
  constraint duplicate_entry_order_check check (account_a < account_b),
  constraint duplicate_entry_score_check check (score between 0 and 100),
  constraint duplicate_entry_status_check
    check (status in ('open', 'duplicate', 'not_duplicate')),
  constraint duplicate_entry_decision_check check (
    (status = 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 0)
    or (status <> 'open' and num_nonnulls(decided_at, decided_by, decision_reason) = 3)),
  constraint duplicate_entry_reason_check
    check (decision_reason is null or char_length(decision_reason) between 1 and 1000)
);
create index duplicate_entry_queue_idx on duplicate_entry (status, detected_at, id);
create index duplicate_entry_account_b_idx on duplicate_entry (account_b);

create table candidate_link (
  id        uuid        not null,
  account_a uuid        not null,
  account_b uuid        not null,
  entry_id  uuid        not null,
  linked_at timestamptz not null,
  linked_by uuid        not null,
  constraint candidate_link_pkey primary key (id),
  constraint candidate_link_pair_key unique (account_a, account_b),
  constraint candidate_link_entry_id_key unique (entry_id),
  constraint candidate_link_account_a_fkey foreign key (account_a)
    references candidate_account (id),
  constraint candidate_link_account_b_fkey foreign key (account_b)
    references candidate_account (id),
  constraint candidate_link_entry_id_fkey foreign key (entry_id) references duplicate_entry (id),
  constraint candidate_link_linked_by_fkey foreign key (linked_by) references staff_account (id),
  constraint candidate_link_order_check check (account_a < account_b)
);
create index candidate_link_account_b_idx on candidate_link (account_b);

create table duplicate_check_work (
  id           bigint      generated always as identity,
  account_id   uuid        not null,
  created_at   timestamptz not null default now(),
  processed_at timestamptz,
  constraint duplicate_check_work_pkey primary key (id),
  constraint duplicate_check_work_account_id_fkey foreign key (account_id)
    references candidate_account (id)
);
create index duplicate_check_work_pending_idx on duplicate_check_work (id)
  where processed_at is null;

create index candidate_account_date_of_birth_idx on candidate_account (date_of_birth);
```

Rights (each right is explicit, as in `0009`):

- `revoke all on duplicate_entry, candidate_link, duplicate_check_work from public, prb_app, prb_read;`
- `prb_app`: `select, insert` on the 3 tables;
  `update (status, decided_at, decided_by, decision_reason)` on `duplicate_entry`;
  `update (processed_at)` on `duplicate_check_work`. No `UPDATE` on `candidate_link`. No `DELETE`,
  no `TRUNCATE`.
- `prb_read`: `select` on the 3 tables.

The trigger (the function runs with the rights of the caller; `prb_app` has `INSERT` on the work
table):

```sql
create function duplicate_check_enqueue() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if new.father_name is not null
     and (TG_OP = 'INSERT' or new.father_name is distinct from old.father_name) then
    insert into public.duplicate_check_work (account_id) values (new.account_id);
  end if;
  return null;
end $$;
revoke all on function duplicate_check_enqueue() from public;
create trigger duplicate_check_enqueue after insert or update of father_name
  on candidate_profile for each row execute function duplicate_check_enqueue();
```

The grant with no drive (P10 to P12):

```sql
alter table staff_permission_grant alter column drive_code drop not null;
alter table staff_permission_grant add constraint staff_permission_grant_no_drive_check
  check (drive_code is not null or (board_code is null and venue_code is null));
create unique index staff_permission_grant_all_key on staff_permission_grant (account_id, code)
  where revoked_at is null and drive_code is null;
```

The file does not replace `audit_record_change()` or `audit_trigger_problems()`, and
`REDACTION_LISTS` of `packages/db/src/audit-triggers.ts` does not change. The runner adds the
triggers `audit_row` (argument `id`), `audit_truncate` and `audit_delete_guard` to the 3 tables
after the file.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/duplicate-check.test.ts` (the world
      and the helpers of `packages/db/test/staff-account.test.ts`; seed accounts with
      `packages/db/test/support/accounts.ts`).
  - `it('TC-R1-08-01 the migration makes the 3 tables with their audit triggers, and a second run applies nothing', ...)`:
    on a database with the files up to `0009_staff_account`, `runCli(['migrate'])` gives exit code
    0 and the central result has `applied` `['0010_duplicate_check']`. The 3 tables exist, with the
    columns above (name, type, null allowed). Each has the enabled triggers `audit_delete_guard`,
    `audit_row` (argument `id`) and `audit_truncate`. The second run gives exit code 0 and applies
    nothing. `select * from audit_trigger_problems()` gives 0 rows, and `auditTriggerProblems(admin)`
    gives `[]`. The index `candidate_account_date_of_birth_idx` exists.
  - `it('TC-R1-08-02 prb_app has only the rights that it needs', ...)`: as `prb_app`,
    `has_table_privilege` gives `true` for `SELECT` and `INSERT` on `duplicate_entry` and
    `candidate_link`, and `false` for `DELETE` and `TRUNCATE` on the 3 tables and for `UPDATE` on
    `candidate_link`. `has_column_privilege(..., 'UPDATE')` on `duplicate_entry` is `true` only
    for `status`, `decided_at`, `decided_by`, `decision_reason` (check each of the 10 columns). As
    `prb_app` with the test actor, each of `delete from duplicate_entry`,
    `truncate candidate_link`, `update candidate_link set linked_by = null` and
    `update duplicate_entry set account_a = account_b` fails with SQLSTATE `42501`. The owner of
    each new table is not `prb_app` (`pg_tables.tableowner`).
  - `it('TC-R1-08-03 the database refuses a pair of 1 account, a pair in the wrong order, a second row of a pair and a bad status', ...)`:
    as `prb_migrator` with the test actor: (a) `(ua, ua)` → `23514`; (b) `(ub, ua)` → `23514`; (c)
    `(ua, ub)` with `open` succeeds; (d) the same pair again → `23505`; (e) status `merged` →
    `23514`; (f) status `duplicate` with `decided_by` null → `23514`; `candidate_link (ua, ua)`
    with the entry of (c) → `23514`. Exactly 1 new `audit_change` row `INSERT` on
    `duplicate_entry`, with `db_user` `prb_migrator`.
  - `it('TC-R1-08-05 a change with SQL is in the audit log with the database user, and the chain check passes', ...)`:
    seed `e12` (`open`) and 1 `staff_account` row by SQL. As `prb_migrator`, run the `update` of
    the test case. 1 `audit_change` row `UPDATE` on `duplicate_entry` with `db_user`
    `prb_migrator`, `old_row.status` `open`, `new_row.status` `not_duplicate`. Then `link()` and
    the chain check of R1-03 (`checkAuditChain` of `@prb/audit`, as
    `packages/db/test/audit-link.test.ts` does it) passes for `audit_event` and `audit_change`.
  - `it('TC-R1-08-34 (trigger) only a new or different father name that is not null makes a work row', ...)`:
    as `prb_migrator`: insert a `candidate_profile` row with `father_name` null → 0 work rows;
    update `father_name` to `SUBRATA MONDAL` → 1 row with `processed_at` null; update `mother_name`
    only → 1 row; `update ... set father_name = 'SUBRATA MONDAL'` (the same value) → 1 row; update
    to `SUBRATA MANDAL` → 2 rows; update to null → 2 rows; insert a second profile with a father's
    name → 3 rows.
  - `it('TC-R1-08-41 (schema) a grant can have no drive, 1 time for each account and code', ...)`:
    as `prb_app` with the test actor: a grant row with `drive_code` null succeeds; a second active
    row with the same account and code → `23505` (`staff_permission_grant_all_key`); a row with
    `drive_code` null and `board_code` `B1` → `23514`. A row with a drive still succeeds.
  - Rows X4 and X5.
- [ ] **Step 2: Run** `pnpm --filter @prb/db exec vitest run test/duplicate-check.test.ts`.
      Expected: FAIL, the relation `duplicate_entry` does not exist. Commit:
      `git commit -m "test(red): TC-R1-08-01, TC-R1-08-02, TC-R1-08-03, TC-R1-08-05"`.
- [ ] **Step 3: Write the file** `0010_duplicate_check.sql` as above.
- [ ] **Step 4: Run** `pnpm --filter @prb/db test`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): duplicate check tables, work trigger, grant with no drive"`

## Task 2: The match rule (`@prb/duplicates`)

**Depends on:** nothing. **Parallel with:** Tasks 1 and 4.

**Files:**

- Create: `packages/duplicates/package.json`, `tsconfig.json`, `tsconfig.build.json`, `turbo.json`,
  `vitest.config.ts` (P1)
- Create: `packages/duplicates/src/index.ts`, `src/match/clean.ts`, `src/match/key.ts`,
  `src/match/match.ts`
- Create (tests): `packages/duplicates/test/match.unit.test.ts`,
  `packages/duplicates/test/key.unit.test.ts`, `packages/duplicates/test/support/variants.ts` (the
  table V01 to V48 of the test-case file, with the Bengali texts written with `\u` escapes where a
  code point is not visible: V23 and V24)

**Interfaces (exact).**

```ts
// src/match/clean.ts
export function cleanText(text: string): string; // step 1
export const HONORIFICS: ReadonlySet<string>;
// Steps 1 and 2: the tokens of a name or of a father's name.
export function tokensOf(text: string, kind: 'name' | 'father'): string[];

// src/match/key.ts
export interface NameToken {
  key: string; // step 3, never empty
  initial: boolean;
}
export const SHORT_FORMS: ReadonlySet<string>;
export const SURNAME_KEYS: Readonly<Record<string, string>>;
export function tokenKey(token: string): string; // '' when the token writes no code and no marker
export function nameTokens(text: string, kind: 'name' | 'father'): NameToken[];
export function joinedKey(tokens: readonly NameToken[]): string;

// src/match/match.ts
export interface IdentityInput {
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  fatherName: string | null;
}
export interface MatchFields {
  name: boolean;
  dateOfBirth: boolean;
  fatherName: boolean;
}
export type MatchLevel = 0 | 80 | 90 | 100;
export type MatchResult =
  { match: boolean; score: number; fields: MatchFields } | { match: false; notCompared: true };
export const FIELD_THRESHOLD = 80;
export const MAX_SCORE = 100;
export function nameLevel(a: string, b: string, kind: 'name' | 'father'): MatchLevel; // step 4
export function matchIdentity(a: IdentityInput, b: IdentityInput): MatchResult; // step 5
```

`src/index.ts` exports all names of `match.ts`, and `cleanText`. The functions do not change their
arguments, read no clock and use no random value.

- [ ] **Step 1: Write the failing tests.** `pair(v)` gives the 2 inputs of a row of the variant
      table: the date `2000-01-01` and the father `ABDUL KARIM` on both sides, except V20 and V21
      (the name `SUBRATA MONDAL` on both sides, the fathers of the row).
  - `packages/duplicates/test/key.unit.test.ts`:
    `it('TC-R1-08-08 (keys) the keys of the examples of the plan', ...)`: each example of the
    section "The match rule" gives the keys of that section (`nameTokens(...).map((t) => t.key)`
    and `joinedKey`). `tokenKey('MADHU')` is `MD`, and `nameTokens('MADHU DAS', 'name')[0]?.key` is
    not `MHMD`.
  - `packages/duplicates/test/match.unit.test.ts`:
    - `it('TC-R1-08-06 the rule is symmetric, gives the same result each time, and V01 has the highest score', ...)`:
      V01 gives `{ match: true, score: MAX_SCORE, fields: { name: true, dateOfBirth: true, fatherName: true } }`.
      For each of the 38 rows: `matchIdentity(a, b)`, `matchIdentity(b, a)` and a second
      `matchIdentity(a, b)` are equal with `toStrictEqual`. The score of each row is `<= MAX_SCORE`.
    - `it('TC-R1-08-07 case, spaces and the order of the parts', ...)`: V02, V03, V04 →
      `match: true`, `fields.name: true`.
    - `it('TC-R1-08-08 matches common spelling variants', ...)`: the 2 calls of the test case
      (`Sk. Rahaman` and `Shaikh Rahman`, then `SK. RAHAMAN` and `SHAIKH RAHMAN`, the date
      `1999-01-31`, the father `ABDUL KARIM`) each give
      `{ match: true, fields: { name: true, dateOfBirth: true, fatherName: true } }`
      (`toMatchObject`). **This is the test of Review Focus line 4.**
    - `it('TC-R1-08-09 the forms of Mohammad', ...)`: the 15 pairs of 2 different forms of
      `MOHAMMAD ALI`, `MOHAMMED ALI`, `MUHAMMAD ALI`, `MOHD ALI`, `MD. ALI`, `MD ALI`, and V06 to
      V09 → `match: true`. V44 → `match: false`.
    - `it('TC-R1-08-10 the forms of Sheikh', ...)`: the 10 pairs of `SK RAHIM`, `SK. RAHIM`,
      `SHEIKH RAHIM`, `SHAIKH RAHIM`, `SHEKH RAHIM`, and V10, V11 → `match: true`. V45 →
      `match: false`.
    - `it('TC-R1-08-11 the 2 forms of a Bengali surname', ...)`: V12, V13, V14 → `match: true`
      (P8). `ANANYA CHATTERJEE` and `ANANYA BANERJEE` → `match: false`.
    - `it('TC-R1-08-12 vowel variants, a double consonant, an initial and a missing middle name', ...)`:
      V15 to V19 → `match: true`.
    - `it('TC-R1-08-13 the father name has the same tolerance', ...)`: V20, V21, and the fathers
      `SUBRATA MONDAL` and `SUBRATA MANDAL` → `match: true`, `fields.fatherName: true`.
    - `it('TC-R1-08-14 Bengali script: identical text, 2 Unicode forms, a zero width joiner', ...)`:
      V22, V23, V24 → `match: true`. Each input is `toStrictEqual` to a `structuredClone` made
      before the call.
    - `it('TC-R1-08-15 Bengali vowel signs and the short form of Mohammad', ...)`: V25 to V28, and
      the fathers `সুব্রত মণ্ডল` and `সূব্রত মন্ডল` → `match: true`.
    - `it('TC-R1-08-16 Bengali script against romanised text', ...)`: V29 → `match: true`.
      `রহিম শেখ` and `KARIM SHEIKH` → `match: false`.
    - `it('TC-R1-08-17 different names do not match', ...)`: V40 to V48 → `match: false`,
      `fields.name: false`. V43 → `fields.dateOfBirth: true`, `fields.fatherName: true`,
      `match: false`.
    - `it('TC-R1-08-18 only an equal date of birth matches', ...)`: (a) `match: true`; (b) to (f)
      `match: false`, `fields.dateOfBirth: false`.
    - `it('TC-R1-08-19 a different father name, and no father name', ...)`: (a) `match: false`,
      `fields.fatherName: false`; (b) to (e) `toStrictEqual({ match: false, notCompared: true })`.
      No call throws.
    - `it('TC-R1-08-20 the longest names and names with SQL text', ...)`: (a) to (f) →
      `match: true`. No call throws. Each call ends in less than 50 ms (`performance.now()`).
- [ ] **Step 2: Run** `pnpm install && pnpm --filter @prb/duplicates exec vitest run`. Expected:
      FAIL, `matchIdentity` is not exported. Commit:
      `git commit -m "test(red): TC-R1-08-06 to TC-R1-08-20"`.
- [ ] **Step 3: Write the code** of the 3 files with the steps of the section "The match rule".
      Each loop reads the text 1 time from left to right (no regular expression with a nested
      repeat).
- [ ] **Step 4: Run** `pnpm --filter @prb/duplicates test`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(duplicates): match rule for names in English and Bengali"`

## Task 3: The permission `duplicate.check` (`@prb/staff`)

**Depends on:** Task 1. **Parallel with:** Task 5.

**Files:**

- Modify: `packages/staff/src/catalogue.ts`, `packages/staff/src/store.ts`
- Modify (tests): `packages/staff/test/catalogue.unit.test.ts`, `packages/staff/test/store.test.ts`

**Interfaces (exact).** The current signatures on `main` stay:
`allows(role: string, grants: readonly GrantView[], code: string, target: Target): boolean` and
`checkGrant(role: StaffRole, code: string, scope: GrantScope): GrantRefusal | null`.

```ts
// catalogue.ts: 1 new line in PERMISSIONS, after 'duplicate.review'
'duplicate.check': { scopes: ['all'], roles: ['super_admin', 'prb_user'] },

export interface GrantScope {
  driveCode: string | null; // null: a grant with no drive, only for a code with the scope `all`
  boardCode: string | null;
  venueCode: string | null;
}
```

- `covers(grant, target)`: a revoked grant gives `false`. For the target `all`: `true` only when
  `grant.driveCode`, `grant.boardCode` and `grant.venueCode` are `null`. For each other target: a
  grant with `driveCode` `null` gives `false`; the other lines do not change.
- `grantScopeKind(scope)`: `driveCode === ''` → `undefined` (as now). `driveCode === null` → `'all'`
  when the board and the venue are `null`, else `undefined`. The other lines do not change.
- `allows` and `checkGrant` do not change. Update their comments.
- `store.ts`: `GrantRow.drive_code` is `string | null`. `CONFLICT_KEYS` gets
  `staff_permission_grant_all_key: 'grant'`. `insertGrant` keeps its signature (its input is
  `GrantScope & { id: string; accountId: string; code: string; now: Date }`).

- [ ] **Step 1: Write the failing tests.**
  - `catalogue.unit.test.ts`:
    - `it('TC-R1-08-39 duplicate.check is for super_admin and for a prb_user with a grant with no drive', ...)`:
      `PERMISSIONS['duplicate.check']` is `toStrictEqual({ scopes: ['all'], roles: ['super_admin', 'prb_user'] })`.
      `G` is `{ code: 'duplicate.check', driveCode: null, boardCode: null, venueCode: null, revokedAt: null }`.
      With the target `{ kind: 'all' }`: (a) `super_admin`, `[]` → `true`; (b) `prb_user`, `[G]` →
      `true`; (c) `G` with `revokedAt` set → `false`; (d) `prb_admin`, `[]` → `false`; (e)
      `vle_operator`, `[G]` → `false`; (f) `prb_user` with an active grant `duplicate.review` in
      `kpsi26` → `false`; (g) `prb_user`, `[]` → `false`; (h)
      `allows('prb_user', [G], 'helpdesk.search', { kind: 'all' })` → `false`. Also:
      `allows('prb_user', [G], 'duplicate.check', { kind: 'drive', driveCode: 'kpsi26' })` →
      `false`. The existing tests of the file do not change.
    - `it('TC-R1-08-40 a grant of duplicate.check has no drive', ...)`: `checkGrant` gives (a)
      `null`; (b) `scope_not_allowed`; (c) `permission_not_allowed`; (d) `role_takes_no_grants`;
      (e) `scope_not_allowed`; (f) `scope_not_allowed`.
  - `store.test.ts`:
    `it('TC-R1-08-41 (store) insertGrant writes a grant with no drive, and a second one is a conflict', ...)`:
    `insertGrant` in `withAudit` with `driveCode: null` gives a grant with `driveCode` `null`;
    `activeGrantsOf` gives it; the same input with a new `id` rejects with `StaffConflictError` of
    the kind `grant`; 1 `audit_change` row `INSERT` on `staff_permission_grant`.
- [ ] **Step 2: Run** `pnpm --filter @prb/staff exec vitest run test/catalogue.unit.test.ts test/store.test.ts`.
      Expected: FAIL (`PERMISSIONS['duplicate.check']` is `undefined`; the type check of the test
      fails for `driveCode: null`). Commit: `git commit -m "test(red): TC-R1-08-39, TC-R1-08-40"`.
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run** `pnpm --filter @prb/staff test && pnpm typecheck`. Expected: PASS. The type
      check shows each place where `driveCode` was a `string`: Task 7 repairs the 2 places in
      `apps/api`. If `pnpm typecheck` fails only in `apps/api/src/staff`, do the type part of Task
      7 step 3 in this commit and say so in the message.
- [ ] **Step 5: Commit.** `git commit -m "feat(staff): permission duplicate.check with a grant with no drive"`

## Task 4: The read functions of the accounts and of the profile

**Depends on:** nothing. **Parallel with:** Tasks 1 and 2.

**Files:**

- Modify: `packages/accounts/src/store.ts`, `packages/accounts/src/index.ts`
- Modify: `packages/profile/src/profile/store.ts`, `packages/profile/src/index.ts`
- Modify (tests): `packages/accounts/test/store.test.ts`,
  `packages/profile/test/profile-store.test.ts`

**Interfaces (exact).** `Db` is `Kysely<unknown> | Transaction<unknown>`, as in the 2 files.

```ts
// packages/accounts/src/store.ts
export interface AccountIdentity {
  id: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  registeredAt: Date; // created_at
}
// The statement of findAccountsBornOn (a test reads its plan with EXPLAIN).
export function accountsBornOnStatement(
  dateOfBirth: string,
  exceptId: string,
): RawBuilder<AccountIdentityRow>;
// The accounts with the date of birth, without the account exceptId, in the order of id. A date
// that is not YYYY-MM-DD, or an exceptId that is not a UUID: [].
export async function findAccountsBornOn(
  db: Db,
  dateOfBirth: string,
  exceptId: string,
): Promise<AccountIdentity[]>;
// The accounts with the IDs, in the order of id. An ID that is not a UUID is ignored.
export async function findAccountIdentities(
  db: Db,
  ids: readonly string[],
): Promise<AccountIdentity[]>;

// packages/profile/src/profile/store.ts
export function fatherNamesStatement(
  accountIds: readonly string[],
): RawBuilder<{ account_id: string; father_name: string }>;
// The father's name of each account of the list that has one. The key is the account ID.
export async function readFatherNames(
  db: Kysely<unknown> | Transaction<unknown>,
  accountIds: readonly string[],
): Promise<Map<string, string>>;
```

- The statement of the accounts:
  `select id::text as id, registration_no, name, pg_catalog.to_char(date_of_birth, 'YYYY-MM-DD') as date_of_birth, created_at as registered_at from public.candidate_account where date_of_birth = ${dateOfBirth}::date and id <> ${exceptId}::uuid order by id`.
  `findAccountIdentities` uses `where id = any(${ids}::uuid[]) order by id`.
- The statement of the fathers:
  `select account_id::text as account_id, father_name from candidate_profile where account_id = any(${accountIds}::uuid[]) and father_name is not null`.
- An empty list gives an empty result with no statement.

- [ ] **Step 1: Write the failing tests.**
  - `packages/accounts/test/store.test.ts`:
    `it('TC-R1-08-04 (accounts) the search by date of birth gives the other accounts of that date', ...)`:
    3 accounts with `2003-08-14` and 1 with `2003-08-15`. `findAccountsBornOn(db, '2003-08-14', id1)`
    gives the 2 other accounts, in the order of `id`, with `registeredAt` a `Date`. A date
    `14-08-2003`, and an `exceptId` `abc`, give `[]`. `findAccountIdentities(db, [id1, 'abc', id4])`
    gives 2 rows; `findAccountIdentities(db, [])` gives `[]`.
  - `packages/profile/test/profile-store.test.ts`:
    `it('TC-R1-08-04 (profile) readFatherNames gives only the accounts with a father name', ...)`:
    3 accounts: a profile with a father's name, a profile with `father_name` null, no profile. The
    map has 1 key. `readFatherNames(db, [])` gives an empty map.
- [ ] **Step 2: Run** the 2 test files. Expected: FAIL, the functions are not exported. Commit:
      `git commit -m "test(red): TC-R1-08-04 (accounts, profile)"`.
- [ ] **Step 3: Write the code** and the export lines.
- [ ] **Step 4: Run** `pnpm --filter @prb/accounts test && pnpm --filter @prb/profile test && pnpm --filter @prb/repo-tests test`.
      Expected: PASS (also `accounts-boundaries.test.ts` and `profile-boundaries.test.ts`).
- [ ] **Step 5: Commit.** `git commit -m "feat(accounts, profile): identity read functions for the duplicate check"`

## Task 5: The store, the search and the links (`@prb/duplicates`)

**Depends on:** Tasks 1, 2, 4. **Parallel with:** Task 3.

**Files:**

- Create: `packages/duplicates/src/store.ts`, `packages/duplicates/src/search.ts`
- Modify: `packages/duplicates/src/index.ts`
- Create (tests): `packages/duplicates/test/store.test.ts`,
  `packages/duplicates/test/search.test.ts`, `packages/duplicates/test/support/world.ts` (the
  world of `packages/staff/test/support/world.ts`: `startAuditWorld()` with `stateA()`, and SQL
  seed helpers for accounts, profiles and 1 staff row, as the superuser with the test actor)

**Interfaces (exact).**

```ts
// src/store.ts
export const DUPLICATE_ENTRY_OBJECT_TYPE = 'duplicate_entry';
export type DuplicateStatus = 'open' | 'duplicate' | 'not_duplicate';
export type DuplicateDecision = 'duplicate' | 'not_duplicate';

export interface DuplicateEntry {
  id: string;
  accountA: string;
  accountB: string;
  score: number;
  fields: MatchFields;
  status: DuplicateStatus;
  detectedAt: Date;
  detectedAtText: string; // the database text with microseconds, for the cursor
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionReason: string | null;
}

// The canonical order (P9). Throws Error('duplicate_pair_invalid') when the 2 IDs are equal or
// one is not a UUID.
export function pairOf(x: string, y: string): { accountA: string; accountB: string };

// Call it inside withAudit. status open, detected_at now. A pair that has a row is not written
// again (on conflict (account_a, account_b) do nothing). Returns the number of new rows.
export async function insertEntries(
  trx: Transaction<unknown>,
  input: {
    rows: readonly {
      id: string;
      accountA: string;
      accountB: string;
      score: number;
      fields: MatchFields;
    }[];
    now: Date;
  },
): Promise<number>;

export async function findEntry(db: Db, id: string): Promise<DuplicateEntry | undefined>;

// The entries with the status, in the order of detected_at, then id, after the position `after`.
export async function listEntries(
  db: Db,
  input: { status: DuplicateStatus; limit: number; after?: { detectedAtText: string; id: string } },
): Promise<DuplicateEntry[]>;

// Call it inside withAudit. Changes the row only when its status is open. 'not_found': no row
// with the ID. 'already_decided': the status is not open.
export async function decideEntry(
  trx: Transaction<unknown>,
  input: { id: string; decision: DuplicateDecision; decidedBy: string; reason: string; now: Date },
): Promise<DuplicateEntry | 'not_found' | 'already_decided'>;

// Call it inside withAudit.
export async function insertLink(
  trx: Transaction<unknown>,
  input: {
    id: string;
    accountA: string;
    accountB: string;
    entryId: string;
    linkedBy: string;
    now: Date;
  },
): Promise<void>;

// The accounts that are linked to the account, directly or through other links, without the
// account, in the order of id. Not a UUID: []. R1-16 calls this function.
export async function linkedAccountsOf(db: Db, accountId: string): Promise<string[]>;

export interface WorkItem {
  id: string;
  accountId: string;
}
export async function pendingWork(db: Db, limit: number): Promise<WorkItem[]>; // order by id
// true when this transaction locked the unprocessed row (for update skip locked).
export async function claimWork(trx: Transaction<unknown>, id: string): Promise<boolean>;
export async function markWorkProcessed(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<void>;

// src/search.ts
export interface CandidateIdentity extends IdentityInput {
  id: string;
}
// subject: the account with its father's name (null when it has none); undefined when no account
// has the ID. candidates: each other account with the same date of birth and a father's name.
export async function findCandidates(
  db: Db,
  accountId: string,
): Promise<{ subject: CandidateIdentity | undefined; candidates: CandidateIdentity[] }>;
```

- `decideEntry`:
  `update public.duplicate_entry set status = ..., decided_at = ..., decided_by = ...::uuid, decision_reason = ... where id = ...::uuid and status = 'open' returning ...`.
  With no row: `select 1 from public.duplicate_entry where id = ...::uuid` decides between
  `not_found` and `already_decided`. A second transaction waits for the row lock of the first and
  then sees the new status (`read committed`).
- `listEntries`: `where status = ... and (detected_at, id) > (...::timestamptz, ...::uuid)` (only
  with `after`), `order by detected_at, id limit ...`. `detectedAtText` is
  `pg_catalog.to_char(detected_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.
- `linkedAccountsOf`:

  ```sql
  with recursive linked (id) as (
    select $1::uuid
    union
    select case when l.account_a = k.id then l.account_b else l.account_a end
      from linked k
      join public.candidate_link l on l.account_a = k.id or l.account_b = k.id
  )
  select id::text as id from linked where id <> $1::uuid order by id
  ```

- `findCandidates` calls `findAccountIdentities`, `findAccountsBornOn` (of `@prb/accounts`) and
  `readFatherNames` (of `@prb/profile`). It has no SQL text.
- Each write goes through a function `write()` as in `packages/staff/src/store.ts`: an error of
  SQLSTATE class 22 or 23 becomes `DuplicateStoreError` (the SQLSTATE and the constraint name
  only). Each other error is given as it is.

- [ ] **Step 1: Write the failing tests.**
  - `packages/duplicates/test/search.test.ts`:
    `it('TC-R1-08-04 the candidate search uses the index and gives only the accounts of the same date with a father name', ...)`:
    seed `C1`, `C2`, `C5`, `C6`, `C7`, `C10` with their fathers, and 5,000 more accounts (1
    statement with `generate_series`, the dates `1990-01-01` plus `n` days, each with a profile
    row and a father's name). `analyze`. Then
    ``sql`explain (format json) ${accountsBornOnStatement('2003-08-14', u2)}` `` and
    ``sql`explain (format json) ${fatherNamesStatement([u1, u5, u7, u10])}` ``: no node of the 2
    plans has `Node Type` `Seq Scan`; the first plan has a node with `Index Name`
    `candidate_account_date_of_birth_idx`; the second has a node with `Index Name`
    `candidate_profile_pkey`. `findCandidates(db, u2)` gives the subject `u2` and the candidate IDs
    `[u1, u5, u7, u10]` sorted (`toStrictEqual` with the sorted list): not `u2`, not `u6`.
    `findCandidates(db, randomUUID())` gives `{ subject: undefined, candidates: [] }`.
  - `packages/duplicates/test/store.test.ts` (each write in `withAudit` with a system context):
    - `it('TC-R1-08-03 (store) pairOf gives the canonical order, and insertEntries writes a pair 1 time', ...)`:
      `pairOf(ub, ua)` and `pairOf(ua.toUpperCase(), ub)` give `{ accountA: ua, accountB: ub }`;
      `pairOf(ua, ua)` and `pairOf('abc', ub)` throw. `insertEntries` with 1 row gives 1; the same
      pair again (a new `id`) gives 0, and the table has 1 row with the first `id`.
    - `it('TC-R1-08-58 (store) decideEntry and insertLink write the decision and the link', ...)`:
      `decideEntry` with `duplicate` gives the entry with the status, `decidedBy`, `decidedAt` and
      the reason; `insertLink`; `linkedAccountsOf(db, ua)` is `[ub]` and
      `linkedAccountsOf(db, ub)` is `[ua]`; `linkedAccountsOf(db, 'abc')` is `[]`. The audit rows:
      1 `UPDATE` on `duplicate_entry`, 1 `INSERT` on `candidate_link`.
    - `it('TC-R1-08-64 (store) decideEntry gives already_decided and not_found', ...)`: a second
      `decideEntry` of the same entry → `'already_decided'`, and the row does not change; a random
      UUID and the text `abc` → `'not_found'`.
    - `it('TC-R1-08-68 (store) linkedAccountsOf follows links through other accounts', ...)`: the
      links `{a, b}` and `{b, c}` → `linkedAccountsOf(db, a)` is `[b, c]` sorted, and of `c` is
      `[a, b]` sorted; an account with no link → `[]`.
    - `it('TC-R1-08-52 (store) listEntries gives pages in the order of detected_at and id', ...)`:
      3 open entries and 1 decided entry; 2 of the open entries have the same `detected_at`. With
      `limit: 2`, then `after` the last row of the page: the 3 open entries come 1 time each, in
      the order of `detected_at`, then `id`.
    - `it('TC-R1-08-27 (store) claimWork gives a work row to 1 transaction', ...)`: 2 open
      transactions: the first `claimWork(id)` → `true`, the second → `false`. After
      `markWorkProcessed` and the commit, `claimWork(id)` → `false`, and `pendingWork` does not
      give the row.
- [ ] **Step 2: Run** `pnpm --filter @prb/duplicates exec vitest run test/store.test.ts test/search.test.ts`.
      Expected: FAIL, `findCandidates` is not exported. Commit:
      `git commit -m "test(red): TC-R1-08-04"`.
- [ ] **Step 3: Write the code** and the export lines.
- [ ] **Step 4: Run** `pnpm --filter @prb/duplicates test`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(duplicates): entry store, candidate search, linked accounts"`

## Task 6: The check step and the test world

**Depends on:** Task 5. **Parallel with:** Task 7.

**Files:**

- Create: `packages/duplicates/src/check.ts`, `packages/duplicates/src/job.ts`
- Modify: `packages/duplicates/src/index.ts`, `apps/api/package.json` (dependency
  `@prb/duplicates`)
- Create (tests): `packages/duplicates/test/check.test.ts`, `apps/api/test/duplicate-world.ts`,
  `apps/api/test/duplicate-check.test.ts`, `apps/api/test/duplicate-check-names.test.ts`
- Modify (tests): rows X6 and X7

**Interfaces (exact).**

```ts
// src/check.ts
import type { AuditLogger } from '@prb/audit';

export const DUPLICATE_CHECK_ACTOR = 'duplicate-check';
export const DUPLICATE_CHECK_ACTION = 'duplicate.check';
export const DUPLICATE_CHECK_BATCH = 100;

export interface DuplicateCheckDeps {
  db: Kysely<unknown>; // prb_central as prb_app
  logger: AuditLogger;
  now?: () => Date; // default: the real time
  batchSize?: number; // default DUPLICATE_CHECK_BATCH
}
export interface DuplicateCheckRun {
  processed: number; // the work items that this run marked
  skipped: number; // the work items that another run had
  failed: number;
  entries: number; // the new entries
}
// 1 work item in 1 withAudit transaction (P5). It never throws.
export async function checkWorkItem(
  deps: DuplicateCheckDeps,
  work: WorkItem,
): Promise<{ result: 'processed' | 'skipped' | 'failed'; entries: number }>;
// 1 batch: pendingWork, then checkWorkItem for each item, in the order of id.
export async function runDuplicateCheck(deps: DuplicateCheckDeps): Promise<DuplicateCheckRun>;

// src/job.ts
export const DUPLICATE_CHECK_MAX_BATCHES = 50;
export interface DuplicateJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}
// Opens a pool of 2 connections (openDatabase and parseConnectionUrl of @prb/audit), runs
// batches until a batch has processed 0 or DUPLICATE_CHECK_MAX_BATCHES is reached, closes the
// pool (also on an error), and gives the sums.
export async function runDuplicateCheckJob(deps: DuplicateJobDeps): Promise<DuplicateCheckRun>;
```

`checkWorkItem`, inside
`withAudit(db, context, fn, { isolationLevel: 'read committed', newValue: (entries) => ({ entries }) })`
with the context
`{ actorId: DUPLICATE_CHECK_ACTOR, actorRole: 'system', action: DUPLICATE_CHECK_ACTION, objectType: ACCOUNT_OBJECT_TYPE, objectId: work.accountId, ip: null }`:

1. `claimWork(trx, work.id)`. `false` → throw an internal `Skipped` error (the transaction rolls
   back, with no audit row); the result is `skipped`.
2. `findCandidates(trx, work.accountId)`. No subject, or a subject with no father's name → 0
   entries.
3. For each candidate: `matchIdentity(subject, candidate)`. A result with `match: true` gives the
   row `{ id: randomUUID(), ...pairOf(subject.id, candidate.id), score, fields }`.
4. `insertEntries(trx, { rows, now })`. Its count is the `entries` of the audit event.
5. `markWorkProcessed(trx, work.id, now)`.

Each other error: 1 line
`logger.error({ event: 'duplicate_check_failed', accountId, workId, ...errorFields(error) }, 'duplicate check failed')`,
and the result `failed`. `runDuplicateCheck` writes 1 info line `duplicate_check_run` with the 4
counts when `processed + failed > 0`.

**The world `apps/api/test/duplicate-world.ts`.** `useDuplicateWorld()` gives
`DuplicateWorld extends ProfileWorld`:

```ts
export const T0 = Date.parse('2026-12-09T10:00:00.000Z');
export const R1 = 'Same person: same photo and same address';
export const DUPLICATES = '/admin/v1/duplicates';
export type CandidateName = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10';
export const CANDIDATES: Record<
  CandidateName,
  { name: string; dateOfBirth: string; mobile: string; father: string }
>;

export interface Candidate {
  account: CandidateAccount;
  cookie: string; // K<n>
}
export interface DuplicateWorld extends ProfileWorld {
  at(seconds: number): void; // T0 + seconds on the clocks of C, M and W8
  // Registers the candidate with the seed of R1-06 and logs in. saved (default true): the
  // candidate saves the father of its row with PUT /candidate/v1/profile/personal.
  candidate(name: CandidateName, options?: { saved?: boolean }): Promise<Candidate>;
  register(input: { name: string; dateOfBirth: string; mobile: string }): Promise<Candidate>;
  saveFather(
    candidate: Candidate,
    fatherName: string,
    change?: Record<string, unknown>,
  ): Promise<request.Response>;
  runW8(): Promise<DuplicateCheckRun>; // 1 run of runDuplicateCheck
  settle(): Promise<void>; // runW8 until pendingWork is empty; at most 20 runs, else an error
  workerLog: LogRecorder; // the logger of W8
  workRows(): Promise<Row[]>;
  entries(): Promise<Row[]>; // duplicate_entry, order by detected_at, id
  entryOf(x: Candidate, y: Candidate): Promise<Row | undefined>;
  links(): Promise<Row[]>;
  // An entry (and its decision and link) written with the store functions in withAudit.
  seedEntry(
    x: Candidate,
    y: Candidate,
    options?: { status?: DuplicateStatus; decidedBy?: Seeded; reason?: string },
  ): Promise<string>;
  staff(name: 'SA1' | 'PA1' | 'PU1' | 'VO1' | 'PU4' | 'PU5'): Promise<Seeded>;
  admin(): Promise<StaffApiApp>; // M: createApp with the admin settings of this test and the clock
  staffLogin(app: StaffApiApp, seeded: Seeded): Promise<string>; // the Cookie header text
  expectNoPersonalData(text: string): void;
}
```

- `PU4`: `prb_user`, `pu4@prb.example.test`, the name `MOUMITA SEN`, the grant
  `{ code: 'duplicate.check', driveCode: null }`. `PU5`: `prb_user`, `pu5@prb.example.test`, the
  grant `{ code: 'duplicate.review', driveCode: 'kpsi26' }`. The others are `SEEDS` of
  `staff-world.ts`. Each has an active 2FA.
- The world keeps 1 `staffTestEnv()` for each test: the seed and `M` use the same `STAFF_TOTP_KEY`.
- The world calls `stateA('kpsi26')` as the profile world does, so that `kpsi26` is in
  `drive_database`. If the account world gives no option for the drives, add the option
  `drives?: string[]` to `useAccountWorld` (a test file; no change of behaviour for its users).

- [ ] **Step 1: Write the failing tests.**
  - `packages/duplicates/test/check.test.ts` (SQL seeds of `support/world.ts`; a logger that keeps
    its lines):
    - `it('TC-R1-08-27 a work item that is processed 2 times makes 1 entry', ...)`: `C1` and `C2`
      with their fathers. `checkWorkItem` for the work row of `u2` → `processed`, 1 entry. As
      `prb_migrator`, set its `processed_at` to null. `checkWorkItem` again → `processed`, 0
      entries. No log line `duplicate_check_failed`. 1 row in `duplicate_entry`. Exactly 1
      `audit_change` `INSERT` on `duplicate_entry`.
    - `it('TC-R1-08-30 each matching pair goes to the queue', ...)`: `C1`, `C2`, `C5`, `C10` with
      their fathers. `runDuplicateCheck` until `pendingWork` is empty. 3 rows: `{C1, C2}`,
      `{C1, C10}`, `{C2, C10}`, each `open`. No row has `u5`.
    - `it('TC-R1-08-33 another date of birth and another father make no entry', ...)`: `C6`, `C7`
      with their fathers, checked; then `C1` gets its father. 0 rows in `duplicate_entry`. The
      `audit_event` `duplicate.check` of `u1` has `new_value` `{ entries: 0 }`, and the only
      `audit_change` row with its `txid` is the `UPDATE` of `duplicate_check_work`.
    - `it('TC-R1-08-35 names with SQL text are only data', ...)`: `X1` and `X2` as the test case,
      and 1 more work row for `X2` as `prb_migrator`. The runs end with `failed` 0. The tables
      `duplicate_entry` and `candidate_account` exist (`to_regclass`). 1 row: `{X1, X2}`.
    - `it('TC-R1-08-23 (step) a failed item stays unprocessed, and the run goes on with the next item', ...)`:
      2 work rows; `revoke insert on duplicate_entry from prb_app` (grant it again in `finally`).
      1 run gives `failed` 1 for the item with a match and `processed` 1 for the item with no
      match. The failed row has `processed_at` null. 1 line `duplicate_check_failed` with
      `accountId`, `workId` and `errorCode` `42501`.
    - `it('TC-R1-08-29 (step) 2 runs at the same time make 1 entry', ...)`: `C1` and `C2` with
      their fathers; `Promise.all` of 2 `runDuplicateCheck` with 2 pools, until no work row
      remains. 1 row in `duplicate_entry`; 1 `audit_change` `INSERT`; no failed item.
    - `it('TC-R1-08-21 (job) runDuplicateCheckJob opens its pool, runs the batches and closes the pool', ...)`:
      with `world.appUrl`: the sums, and after the call the server has no connection of the job
      (`pg_stat_activity`). A URL of a closed port rejects, and no pool stays open.
  - `apps/api/test/duplicate-check.test.ts` (`E8`; no admin app is necessary):
    - `it('TC-R1-08-21 a save of the father name makes 1 open entry and 1 audit event of the check', ...)`:
      the Then of the test case: the `PUT` is `200`; exactly 1 row `{C1, C2}`, `open`,
      `match_fields` `{ name: true, dateOfBirth: true, fatherName: true }`, `detected_at` >= `T0`,
      `decided_at` null; 1 `audit_event` `duplicate.check` with `actor_role` `system`, `actor_id`
      `duplicate-check`, `object_id` `u2`, `new_value` `{ entries: 1 }`; 1 `audit_change` `INSERT`
      on `duplicate_entry` with the same `txid`; the chain check passes.
    - `it('TC-R1-08-22 a match does not block the candidate', ...)`: both `PUT` answers are `200`
      with the same body keys and the same header names; no answer text of `C` has `duplicate`,
      `link` or `u1`; `GET /candidate/v1/profile` has the father `SUBRATA MANDAL`; log out and log
      in gives `200`; the row `candidate_account` of `C2` is `toStrictEqual` to the row before the
      `PUT`.
    - `it('TC-R1-08-23 a failed check does not fail the save, and the next run makes the entry', ...)`:
      revoke `INSERT` on `duplicate_entry` from `prb_app`; the `PUT` is `200` and the profile has
      the new father; `runW8()` writes 1 line `duplicate_check_failed` with `accountId` `u2` and an
      `errorCode`, and `expectNoPersonalData` of the line; 0 entries, and the work row of `u2` has
      `processed_at` null; grant again; `settle()`; 1 entry `{C1, C2}`, `open`.
    - `it('TC-R1-08-24 an account with no father name is not compared', ...)`: 0 rows after the
      first `settle()`, 1 row `{C1, C10}` after the second.
    - `it('TC-R1-08-25 a candidate is never matched to itself', ...)`: 0 rows in `duplicate_entry`
      and in `candidate_link`; 2 `audit_event` `duplicate.check`, each with `{ entries: 0 }`.
    - `it('TC-R1-08-26 a repeated check makes no second entry for the pair', ...)`: 1 row with the
      same `id`, `status` and `detected_at`; each new `duplicate.check` has `{ entries: 0 }` and no
      `audit_change` `INSERT` on `duplicate_entry`.
    - `it('TC-R1-08-28 the pair in the other order is the same pair', ...)`: 0, 1, 1 entries after
      the 3 `settle()` calls.
    - `it('TC-R1-08-29 2 saves and 2 runs at the same time make 1 entry', ...)`: `Promise.all` of
      the 2 `PUT`s (both `200`), then `Promise.all` of 2 `runW8()` in a loop until no work row
      remains; 1 row `{C1, C2}`; 1 `audit_change` `INSERT`; no line `duplicate_check_failed`; no
      log line has `23505` or `duplicate key`.
    - `it('TC-R1-08-34 a save with no change of the father name starts no check', ...)`: both
      answers are `200`; `workRows()` has the same length as before.
    - `it('TC-R1-08-36 the log lines and the audit values of the check have no personal data', ...)`:
      do the steps of TC-R1-08-21 and TC-R1-08-23; `expectNoPersonalData` of `workerLog.text()`
      and of the JSON text of `old_value` and `new_value` of each `duplicate.check` event.
  - `apps/api/test/duplicate-check-names.test.ts`:
    - `it('TC-R1-08-37 Bengali names, and a Bengali name against a romanised name', ...)`: (a) 1
      entry `{C8, C9}`; (b) the `PUT` of `X4` is `200`; (c) 2 entries: `{C8, C9}` and `{X3, X4}`;
      the stored names of `C8`, `C9` and `X4` are equal as `Buffer` to the NFC bytes of the input.
    - `it('TC-R1-08-38 the check finds Sk. Rahaman and Shaikh Rahman, and changes no name', ...)`: 1
      entry `{C3, C4}`, `open`; the stored names are `SK. RAHAMAN` and `SHAIKH RAHMAN`. **Review
      Focus line 4 at the level of the database.**
  - Rows X6 and X7.
- [ ] **Step 2: Run**
      `pnpm --filter @prb/duplicates exec vitest run test/check.test.ts` and
      `pnpm --filter api exec vitest run test/duplicate-check.test.ts test/duplicate-check-names.test.ts`.
      Expected: FAIL, `runDuplicateCheck` is not exported. Commit:
      `git commit -m "test(red): TC-R1-08-21 to TC-R1-08-30, TC-R1-08-33 to TC-R1-08-38"`.
- [ ] **Step 3: Write the code** of `check.ts` and `job.ts`, and the export lines.
- [ ] **Step 4: Run** `pnpm --filter @prb/duplicates test && pnpm --filter api test && pnpm --filter @prb/profile test`.
      Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(duplicates): check step for the work items of a father name save"`

## Task 7: A grant with no drive in the staff management

**Depends on:** Tasks 1, 3. **Parallel with:** Task 6.

**Files:**

- Modify: `apps/api/src/staff/admin/staff-admin.service.ts`, `apps/api/src/staff/me/me.controller.ts`
- Create (tests): `apps/api/test/duplicate-grant.test.ts` (the world `useStaffWorld()`)

**Interfaces (exact).** `StaffPermissionView.driveCode` and `MePermission.driveCode` become
`string | null`. In `StaffAdminService.grant`, the scope is
`{ driveCode: input.driveCode ?? null, boardCode: input.boardCode ?? null, venueCode: input.venueCode ?? null }`
(now: `input.driveCode ?? ''`). `GrantDto` does not change: a body with no `driveCode` is the grant
with no drive. No route, no status and no error code changes.

- [ ] **Step 1: Write the failing test.**
  - `it('TC-R1-08-41 a super admin gives duplicate.check with no drive, 1 time', ...)`: `SA1`
    logged in, `PU6` (`w.seedAccount({ email: 'pu6@prb.example.test', name: 'PU SIX', role: 'prb_user', enrolled: true })`).
    (a) `POST /admin/v1/staff/<id>/permissions` with
    `{ code: 'duplicate.check', reason: 'Duplicate queue work' }` → `201` with `grantId`;
    `grantRows` has 1 row with `drive_code` null; 1 `audit_event` `staff.permission_grant` with
    `expectActor(row, SA1.account, IPA, res)` and `new_value.driveCode` null. (b) the same request
    → `409` `grant_exists`, 1 row. (c) with `driveCode: 'kpsi26'` → `422` `scope_not_allowed`, 1
    row. (d) log in `PU6`; `GET /admin/v1/me` → `permissions` is
    `toStrictEqual([{ code: 'duplicate.check', driveCode: null, boardCode: null, venueCode: null }])`.
    Also: `{ code: 'helpdesk.search', reason }` with no drive → `422` `scope_not_allowed` (the
    R1-07 rule stays).
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/duplicate-grant.test.ts`. Expected:
      FAIL, (a) gives `422` `scope_not_allowed`. Commit: `git commit -m "test(red): TC-R1-08-41"`.
- [ ] **Step 3: Write the code.** Update the 2 comments that say "No driveCode is the drive ''".
- [ ] **Step 4: Run** `pnpm --filter api test`. Expected: PASS (also the R1-07 files
      `staff-admin-grants.test.ts` and `staff-routes.test.ts`).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): grant with no drive for duplicate.check"`

## Task 8: The queue routes (list, see one)

**Depends on:** Tasks 6, 7. **Parallel with:** Task 10.

**Files:**

- Modify: `packages/http/src/error.filter.ts` (the type `HttpErrorCode`)
- Create: `apps/api/src/duplicate/duplicate.module.ts`, `duplicate.controller.ts`,
  `duplicate.service.ts`, `duplicate.dto.ts`, `cursor.ts`
- Modify: `apps/api/src/groups.ts` (`admin: [AdminMetaModule, DuplicateModule]`)
- Create (tests): `apps/api/test/duplicate-queue.test.ts`, `apps/api/test/duplicate-cursor.unit.test.ts`

**Interfaces (exact).**

```ts
// packages/http/src/error.filter.ts: 3 new members of HttpErrorCode
  | 'duplicate_not_found' // 404
  | 'duplicate_already_decided' // 409
  | 'reason_too_long' // 422

// apps/api/src/duplicate/cursor.ts
export interface CursorPosition {
  status: DuplicateStatus;
  detectedAtText: string;
  id: string;
}
export function encodeCursor(position: CursorPosition): string; // P17
export function decodeCursor(text: string, status: DuplicateStatus): CursorPosition | undefined;

// apps/api/src/duplicate/duplicate.dto.ts
export class ListQueryDto {
  @IsOptional() @IsString() @Matches(/^(open|duplicate|not_duplicate)$/) status?: string;
  @IsOptional() @IsString() @Matches(/^([1-9][0-9]?|100)$/) limit?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/) cursor?: string;
}

// apps/api/src/duplicate/duplicate.service.ts
export interface DuplicateCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}
export interface QueueAccount {
  registrationNo: string;
  name: string;
}
export interface QueueItem {
  id: string;
  status: DuplicateStatus;
  detectedAt: string; // ISO 8601
  score: number;
  accounts: [QueueAccount, QueueAccount]; // in the order of registrationNo
}
export interface EntryAccount extends QueueAccount {
  dateOfBirth: string;
  fatherName: string | null;
  registeredAt: string;
}
export interface EntryView {
  id: string;
  status: DuplicateStatus;
  detectedAt: string;
  score: number;
  fields: MatchFields;
  accounts: [EntryAccount, EntryAccount];
  decision: { decision: DuplicateDecision; reason: string; decidedAt: string; decidedBy: { name: string } } | null;
}

@Injectable()
export class DuplicateService {
  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}
  list(call: DuplicateCall, query: ListQueryDto): Promise<{ items: QueueItem[]; nextCursor: string | null }>;
  get(call: DuplicateCall, id: string): Promise<EntryView>;
}

// apps/api/src/duplicate/duplicate.controller.ts
@Controller('admin/v1/duplicates')
export class DuplicateController {
  @RequirePermission('duplicate.check', { kind: 'all' })
  @Get()
  list(@Query() query: ListQueryDto, @Req() req: Request): Promise<{ items: QueueItem[]; nextCursor: string | null }>;

  @RequirePermission('duplicate.check', { kind: 'all' })
  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request): Promise<EntryView>;
}
```

- `callOf(req)` is the function of `staff-admin.controller.ts`:
  `{ actor: staffOf(req).account, auditOf: (action) => auditContextOf(req, action), requestId: requestIdOf(req) }`.
- `list`: the defaults are `status` `open` and `limit` 50. A cursor that `decodeCursor` refuses
  gives `BadRequestException`. 1 `withAudit` with
  `call.auditOf({ action: 'duplicate.list_read', objectType: DUPLICATE_ENTRY_OBJECT_TYPE })` (P13):
  `listEntries` with `limit + 1`, then `findAccountIdentities` (of `@prb/accounts`) for the
  accounts of the page. `nextCursor` is the cursor of the last item of the page when 1 more row
  exists, else `null`.
- `get`: 1 `withAudit` with
  `{ action: 'duplicate.read', objectType: DUPLICATE_ENTRY_OBJECT_TYPE, objectId: id }`: `findEntry`
  (none → `CodedHttpException(404, 'duplicate_not_found')`, which rolls back the audit row),
  `findAccountIdentities`, `readFatherNames` (of `@prb/profile`), and for a decided entry
  `findStaffById` (of `@prb/staff`) for the name. The accounts have their current values.
- No answer has an account UUID, a mobile number, an e-mail address or a hash.
- Each method runs in `guarded()` (the function of `StaffAdminService`, with the event
  `duplicate_admin_error`): an `HttpException` goes to the caller; each other error gives 1 log
  line and `InternalServerErrorException`.
- `DuplicateModule` is `@Module({ controllers: [DuplicateController], providers: [DuplicateService] })`.
  `STAFF_RUNTIME` and `LOGGER` come from the global modules.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/duplicate-cursor.unit.test.ts`:
    `it('TC-R1-08-52 (cursor) a changed cursor is refused', ...)`: `decodeCursor(encodeCursor(p), p.status)`
    is `toStrictEqual(p)`. For each position of the cursor text, the text with that character
    changed to another character of `A-Za-z0-9_-` gives `undefined`. A cursor of the status `open`
    with the status `duplicate` gives `undefined`. `xyz` gives `undefined`.
  - `apps/api/test/duplicate-queue.test.ts` (`E8`, `PU4` logged in):
    - `it('TC-R1-08-51 the list gives the open entries, oldest first, with only the data of the task', ...)`:
      the Then of the test case; `Object.keys` of each item is
      `['id', 'status', 'detectedAt', 'score', 'accounts']` (sorted compare), and of each account
      `['registrationNo', 'name']`; `nextCursor` null; the answer text has none of the 6 account
      UUIDs, none of the mobile numbers and e-mail addresses, not `aadhaar`, not `$argon2id$`.
    - `it('TC-R1-08-52 the limits of the query', ...)`: (a) to (e) as the test case; (f) each of
      the 10 values gives `400` `bad_request` (`expectError`), and no body has `select` or
      `duplicate_entry`.
    - `it('TC-R1-08-53 an empty queue', ...)`: `200`, body `toStrictEqual({ items: [], nextCursor: null })`.
    - `it('TC-R1-08-54 one entry, with the current values and the decision', ...)`: the Then of the
      test case; the keys of each account are exactly `registrationNo`, `name`, `dateOfBirth`,
      `fatherName`, `registeredAt`; the second answer has
      `decision` `{ decision: 'not_duplicate', reason: R1, decidedAt: <T0+300 as ISO>, decidedBy: { name: 'MOUMITA SEN' } }`.
      (Seed the decided entry with `seedEntry`; Task 9 adds the route.)
    - `it('TC-R1-08-55 the entry ID of the path', ...)`: (a) `404` `duplicate_not_found`; (b), (c),
      (f) `400` `bad_request`; (d) `200` (P16); (e) `404` `duplicate_not_found`. No body has a SQL
      text or a name.
    - `it('TC-R1-08-56 Bengali text in the answers', ...)`: the names and the fathers are in the
      answer bytes as the NFC bytes of the database (`Buffer.from(res.text).includes(...)`); the
      `Content-Type` is `application/json; charset=utf-8`.
    - `it('TC-R1-08-57 a read changes no data and writes 1 audit event', ...)`: both `200`; the
      audit counts change by `{ event: 2, change: 0 }`; the events are `duplicate.list_read` and
      `duplicate.read` (`object_id` the ID of `e12`) with `expectActor` of `PU4`; the row of `e12`
      is equal to the row before (P13, **differs**).
    - `it('TC-R1-08-32 an open entry stays open when the data changes', ...)`: `e12` is `open`; no
      new entry; `DG(e12)` gives `fatherName` `TAPAS GHOSH` for the account of `C2`.
    - `it('TC-R1-08-42 a revoked grant stops the access at the next request', ...)`: `DL` `200`;
      `SA1` sends `DELETE /admin/v1/staff/<PU4 id>/permissions/<grantId>` with a reason → `204` and
      1 `audit_event` `staff.permission_revoke`; `DL` with the same session → `403`.
    - `it('TC-R1-08-43 (list, get) no cookie gives 401', ...)` and
      `it('TC-R1-08-47 (list, get) a caller without the permission gets 403', ...)`: `DL({})` and
      `DG(e12)` with no cookie → `401`; with the session of `PU1` (the grant `helpdesk.search`) →
      `403` with the body `{ error: 'forbidden', requestId }`; the audit counts do not change.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/duplicate-queue.test.ts test/duplicate-cursor.unit.test.ts`.
      Expected: FAIL, `GET /admin/v1/duplicates` gives `404`. Commit:
      `git commit -m "test(red): TC-R1-08-32, TC-R1-08-42, TC-R1-08-51 to TC-R1-08-57"`.
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run** `pnpm --filter @prb/http test && pnpm --filter api test`. Expected: PASS (also
      `staff-route-check.test.ts`: each new route has 1 marker).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): duplicate queue list and entry routes"`

## Task 9: The decision route

**Depends on:** Task 8.

**Files:**

- Modify: `apps/api/src/duplicate/duplicate.controller.ts`, `duplicate.service.ts`,
  `duplicate.dto.ts`
- Create (tests): `apps/api/test/duplicate-decision.test.ts`,
  `apps/api/test/duplicate-access.test.ts`, `apps/api/test/duplicate-errors.test.ts`

**Interfaces (exact).**

```ts
// duplicate.dto.ts
export class DecisionDto {
  @IsString() @Matches(/^(duplicate|not_duplicate)$/) decision!: string;
  @IsOptional() @IsString() @Matches(/^[\s\S]{0,4000}$/u) reason?: string | null;
}

// duplicate.service.ts
decide(
  call: DuplicateCall,
  id: string,
  input: { decision: DuplicateDecision; reason?: string | null },
): Promise<{ id: string; status: DuplicateDecision; decidedAt: string }>;

// duplicate.controller.ts
@RequirePermission('duplicate.check', { kind: 'all' })
@Post(':id/decision')
@HttpCode(200)
decide(
  @Param('id', new ParseUUIDPipe()) id: string,
  @Body() body: DecisionDto,
  @Req() req: Request,
): Promise<{ id: string; status: DuplicateDecision; decidedAt: string }>;
```

`decide`, in `guarded()`:

1. The reason: `undefined`, `null` or only white space → `CodedHttpException(422, 'reason_required')`.
   More than 1000 code points (`Array.from(reason).length`) →
   `CodedHttpException(422, 'reason_too_long')`. The stored reason is the sent text, with no trim.
2. `at = runtime.now()`. The context:
   `call.auditOf({ action: 'duplicate.decide', objectType: DUPLICATE_ENTRY_OBJECT_TYPE, objectId: id, oldValue: { status: 'open' }, newValue: { status: decision }, reason, reasonRequired: true })`.
3. `withAudit(runtime.db, context, fn, { isolationLevel: 'read committed' })`:
   `decideEntry(trx, { id, decision, decidedBy: call.actor.id, reason, now: at })`. `'not_found'` →
   throw `CodedHttpException(404, 'duplicate_not_found')`. `'already_decided'` → throw
   `CodedHttpException(409, 'duplicate_already_decided')`. For `duplicate`:
   `insertLink(trx, { id: randomUUID(), accountA: entry.accountA, accountB: entry.accountB, entryId: entry.id, linkedBy: call.actor.id, now: at })`.
   The accounts come only from the stored entry. An error rolls back the decision, the link and the
   audit row.
4. After the commit: 1 info line
   `{ event: 'duplicate_decided', entryId: id, decision, actorId: call.actor.id, requestId: call.requestId }`.
5. The answer `{ id, status: decision, decidedAt: at.toISOString() }`.

The decision changes no row of `candidate_account` and `candidate_profile`, and no session.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/duplicate-decision.test.ts` (`E8`; `C1`, `C2`, `e12`; `PU4` logged in):
    - `it('TC-R1-08-58 a confirmed duplicate links the 2 accounts and is in the audit log', ...)`:
      at `T0+600`: `200` with `toStrictEqual({ id: e12, status: 'duplicate', decidedAt: <T0+600 ISO> })`;
      the row of `e12` (`status`, `decided_by`, `decided_at`, `decision_reason` `R1`); 1 row in
      `candidate_link` (`{C1, C2}`, `entry_id`, `linked_by`); 1 `audit_event` `duplicate.decide`
      with `expectActor` of `PU4`, `object_type` `duplicate_entry`, `object_id`, `old_value`
      `{ status: 'open' }`, `new_value` `{ status: 'duplicate' }`, `reason` `R1`; its
      `audit_change` rows (the same `txid`) are exactly 1 `UPDATE` on `duplicate_entry` and 1
      `INSERT` on `candidate_link`; the chain check passes.
    - `it('TC-R1-08-59 a link merges nothing and blocks nothing', ...)`: `linkedAccountsOf` gives
      `[u2]` and `[u1]`; the rows of `candidate_account` and `candidate_profile` of `C1` and `C2`
      are `toStrictEqual` to the rows before the decision; the decision has no `audit_change` row
      on these 2 tables; both log ins give `200`; each `GET /candidate/v1/account` gives its own
      registration number and name.
    - `it('TC-R1-08-60 not_duplicate makes no link', ...)`: the Then of the test case;
      `linkedAccountsOf(db, u1)` is `[]`.
    - `it('TC-R1-08-61 the reason is necessary, and has at most 1000 code points', ...)`: (a) to
      (d) `422` `reason_required`; (h) `422` `reason_too_long`; after each refused value the entry
      is `open` and the audit counts are the same; (e), (f), (g) `200`, and `decision_reason` is
      equal to the sent text.
    - `it('TC-R1-08-62 the decision is 1 of 2 fixed values', ...)`: (a) to (h) `400` `bad_request`;
      `e12` is `open`; 0 links; the audit counts do not change.
    - `it('TC-R1-08-63 the accounts and the actor come from the server', ...)`: (a) to (d) `400`
      with no change; (e) `200`; the link is `{C1, C2}`; no row of the 2 tables has `u5`;
      `decided_by`, `linked_by` and the `actor_id` of the audit row are the ID of `PU4`.
    - `it('TC-R1-08-64 a decided entry takes no second decision', ...)`: (a) `200` then `409`
      `duplicate_already_decided`; (b) `200` then `409`, `{C3, C4}` stays `not_duplicate` with no
      link; (c) `409`; in total 1 link and 2 `audit_event` `duplicate.decide`.
    - `it('TC-R1-08-65 2 opposite decisions at the same time: 1 wins', ...)`: 20 rounds (P15). In
      each round `Promise.all` of the 2 requests: the statuses are `[200, 409]` in any order; the
      `409` has `duplicate_already_decided`; the status of the entry is the decision of the `200`;
      the links of the pair are 1 or 0 by that decision; 1 `audit_event` `duplicate.decide` for the
      entry, with the actor of the `200`. No answer text and no log line of `M` has `23505`,
      `40001` or `deadlock`.
    - `it('TC-R1-08-66 the same decision 2 times at the same time: 1 link', ...)`: `[200, 409]`; 1
      link; 1 `audit_event`.
    - `it('TC-R1-08-67 the entry ID of the path of a decision', ...)`: (a) `404`
      `duplicate_not_found`; (b), (c) `400`; (d) `404`; `e12` is `open`; the audit counts do not
      change.
    - `it('TC-R1-08-68 a link goes through other accounts, and the third entry stays open', ...)`:
      `linkedAccountsOf(db, u1)` is the sorted list of `u2` and `u10`; of `u10` the sorted list of
      `u1` and `u2`; 2 link rows; the entry `{C1, C10}` is `open`.
    - `it('TC-R1-08-69 the decision and the link are 1 change', ...)`: revoke `INSERT` on
      `candidate_link` from `prb_app` (grant again in `finally`): `500` `internal_error` with
      `expectError`; `e12` is `open`, 0 links, the audit counts are as before; after the grant the
      same request gives `200`, 1 link, 1 `audit_event` `duplicate.decide`.
    - `it('TC-R1-08-70 a reason with SQL text and a reason in Bengali are only data', ...)`: both
      `200`; `to_regclass('public.candidate_link')` is not null and the table has 1 row; the stored
      reasons and the `reason` of the 2 `audit_event` rows are equal to the sent texts as `Buffer`;
      `DG` gives the same texts.
    - `it('TC-R1-08-31 a decided pair stays decided after a new check', ...)`: after the 2 saves
      and `settle()`: 2 entry rows with the same IDs and statuses; 1 link row; no new
      `audit_change` row on `duplicate_entry` or `candidate_link`.
    - `it('TC-R1-08-72 each decision writes 1 log line with no personal data', ...)`: do the
      decisions of TC-R1-08-58, -60 and -69. Each `200` has 1 line `duplicate_decided` with
      exactly the fields `entryId`, `decision`, `actorId`, `requestId` and the base fields of the
      logger. `expectNoPersonalData` of all log lines of `M`; no line has the session token or a
      cookie value.
  - `apps/api/test/duplicate-access.test.ts` (`E8`; `C1`, `C2`, `e12` `open`; `ALL3`):
    - `it('TC-R1-08-43 no cookie and a wrong cookie give 401', ...)`: 6 answers, each `401` with
      `expectError(res, 401, 'unauthorized')`; no answer text has a name or a registration number;
      `e12` is `open`; the audit counts do not change.
    - `it('TC-R1-08-44 a login with no second factor gives 401', ...)`: the pending cookie, and the
      pending token in the cookie `__Host-prb_staff`: each `401`.
    - `it('TC-R1-08-45 an account that must change its password gets 403', ...)`: each `403`
      `password_change_required`.
    - `it('TC-R1-08-46 a disabled account has no session', ...)`: each `401`.
    - `it('TC-R1-08-47 a caller without the permission gets 403', ...)`: `PA1`, `PU1`, `PU5`: each
      of the 9 answers is `403` with the body `toStrictEqual({ error: 'forbidden', requestId })`;
      no body has the text `duplicate.check`. `VO1` with a session of the session store: each
      `401` (P14, **differs**). `e12` is `open`; 0 links; the audit counts do not change.
    - `it('TC-R1-08-48 the Origin rule and the media type of a decision', ...)`: (a) `403`; (b)
      `403`; (c) `415` `unsupported_media_type`; `e12` is `open`; the audit counts do not change.
    - `it('TC-R1-08-49 the candidate group has no duplicate route, and a candidate session is no staff session', ...)`:
      (a) `404`; (b) each `401`; (c) `404`.
    - `it('TC-R1-08-50 each duplicate route declares the permission', ...)`:
      `app.get(StaffRouteCheck, { strict: false }).routes()` has exactly 3 routes whose path starts
      with `/admin/v1/duplicates`: `GET /admin/v1/duplicates`, `GET /admin/v1/duplicates/:id`,
      `POST /admin/v1/duplicates/:id/decision`; each has `isPublic` `false` and `access`
      `toStrictEqual([{ kind: 'permission', code: 'duplicate.check', scope: { kind: 'all' } }])`.
  - `apps/api/test/duplicate-errors.test.ts`:
    `it('TC-R1-08-71 each error answer of the duplicate routes is { error, requestId } only', ...)`:
    a table of 1 request for each error of TC-R1-08-43 to -69 (the statuses `400`, `401`, `403`,
    `404`, `409`, `415`, `422`, `500`, with their codes). Each body is `toStrictEqual({ error, requestId })`.
    No body text and no header value has `duplicate_entry`, `candidate_link`, `SQLSTATE`, a 5
    character SQLSTATE of the test, `   at` (a stack line), `/src/`, `.ts` or a candidate name.
- [ ] **Step 2: Run** the 3 test files with `pnpm --filter api exec vitest run`. Expected: FAIL,
      `POST /admin/v1/duplicates/:id/decision` gives `404`. Commit:
      `git commit -m "test(red): TC-R1-08-31, TC-R1-08-43 to TC-R1-08-50, TC-R1-08-58 to TC-R1-08-72"`.
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run** `pnpm --filter api test`. Expected: PASS, coverage 80 % or more.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): duplicate decision with link and audit"`

## Task 10: The worker job

**Depends on:** Task 6. **Parallel with:** Tasks 8 and 9.

This is the only change of `apps/worker`. It is 1 new file and small additions in 3 files. No
setting, no change of `apps/worker/src/main.ts` and `apps/worker/src/config.ts`.

**Files:**

- Create: `apps/worker/src/processors/duplicate.processor.ts`
- Modify: `apps/worker/src/queues.ts`, `apps/worker/src/worker.ts`, `apps/worker/package.json`
  (dependency `@prb/duplicates`)
- Create (tests): `apps/worker/test/duplicate-jobs.test.ts`
- Modify (tests): row X8

**Interfaces (exact).**

```ts
// queues.ts: 1 new member of QUEUES, and
//   duplicateCheck: 'duplicate-check',
export const DUPLICATE_JOBS = { check: 'duplicate-check' } as const;
export const DUPLICATE_CHECK_INTERVAL_MS = 5000;

// processors/duplicate.processor.ts
export interface DuplicateProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  now?: (() => Date) | undefined;
}
export function createDuplicateProcessor(
  deps: DuplicateProcessorDeps,
): (job: Job) => Promise<unknown>;
```

- The processor: `job.name === DUPLICATE_JOBS.check` →
  `runDuplicateCheckJob({ centralDatabaseUrl: config.centralDatabaseUrl, logger, now })` (an error
  is thrown again with `cleanError`). Each other name → `throw new Error('unknown_job')`.
- `worker.ts`: 1 more `Worker` on `QUEUES.duplicateCheck` (`concurrency: 1`), in the list
  `workers`; `logFailures(worker, logger, 'duplicate')` (the type of the kind gets `'duplicate'`);
  1 more `Queue` in the list `queues`; inside `if (options.schedule ?? true)`:
  `upsertJobScheduler(DUPLICATE_JOBS.check, { every: DUPLICATE_CHECK_INTERVAL_MS }, { name: DUPLICATE_JOBS.check, opts: SUMMARY_TEMPLATE_OPTIONS })`.
  1 attempt: the next run of the scheduler is the retry.

- [ ] **Step 1: Write the failing tests** in `apps/worker/test/duplicate-jobs.test.ts` (the world
      of `apps/worker/test/summary-jobs.test.ts`: `startAuditWorld()`, `startRedis()`, a prefix
      for each test, `LogCapture`; SQL seeds as in `packages/duplicates/test/support/world.ts`).
  - `it('TC-R1-08-74 (worker) the worker runs the duplicate check for a work item', ...)`: `C3` and
    `C4` with their fathers (2 work rows). `startWorker(config, { prefix, schedule: false, logStream })`;
    add the job `duplicate-check` to the queue and wait with `QueueEvents`. The job result has
    `processed` 2 and `entries` 1; `duplicate_entry` has 1 row; no work row has `processed_at`
    null.
  - `it('TC-R1-08-74 (schedule) the worker registers the scheduler duplicate-check each 5 s', ...)`:
    with `schedule` not set: the queue `duplicate-check` has exactly 1 job scheduler with the key
    `duplicate-check` and `every` `5000`. With `schedule: false`: none.
  - `it('TC-R1-08-23 (job) a failed item gives a log line with no personal data, and the job does not fail', ...)`:
    revoke `INSERT` on `duplicate_entry` from `prb_app` (grant again in `finally`); the job ends
    with `failed` 1; the log has 1 line `duplicate_check_failed` with `accountId`, `workId`,
    `errorCode` `42501`; the log text has none of the names, dates and fathers of the seeds; no
    line `duplicate_job_failed`.
  - `it('TC-R1-08-74 (unknown job) another job name on the queue fails with unknown_job', ...)`: 1
    line `duplicate_job_failed`.
  - Row X8.
- [ ] **Step 2: Run** `pnpm --filter worker exec vitest run test/duplicate-jobs.test.ts`. Expected:
      FAIL, `QUEUES.duplicateCheck` is `undefined`. Commit:
      `git commit -m "test(red): TC-R1-08-74 (worker), TC-R1-08-23 (job)"`.
- [ ] **Step 3: Write the code.** Then `pnpm install`.
- [ ] **Step 4: Run** `pnpm --filter worker test && pnpm --filter @prb/repo-tests test`. Expected:
      PASS (also the image tests: the worker image gets `@prb/duplicates` through `pnpm deploy`).
- [ ] **Step 5: Commit.** `git commit -m "feat(worker): duplicate check job each 5 s"`

## Task 11: Documents, source checks and the full API flows

**Depends on:** Tasks 9, 10.

**Files:**

- Modify: `README.md`
- Create (tests): `packages/repo-tests/src/duplicate-docs.test.ts`,
  `packages/repo-tests/src/duplicate-boundaries.test.ts`,
  `apps/api/test/e2e/duplicate-flows.e2e.test.ts`

**README.** A new section `## Duplicate check` after `## Staff accounts`, with the parts: the
match rule (the steps, the 3 lists, the known limits); what starts a check (the trigger, the work
table, the job `duplicate-check` each 5 s, the worker step); the 3 tables; the 3 routes with their
bodies; the error codes `duplicate_not_found`, `duplicate_already_decided`, `reason_too_long`; the
audit actions `duplicate.check`, `duplicate.decide`, `duplicate.list_read`, `duplicate.read`; the
log events; `linkedAccountsOf` and the R1-16 part that is not built; the runbook line "a line
`duplicate_check_failed` that repeats each 5 s for the same `workId`: read the `errorCode`, repair
the cause, the next run processes the item". In `### Roles and permissions`: the new catalogue row
``| `duplicate.check` | all (a grant with no drive) | `super_admin`, `prb_user` |``, and the
sentence "A grant names 1 drive of `drive_database`, and at most 1 board or 1 venue. Only a grant
of `duplicate.check` has no drive." In `## Layout`: the line of `packages/duplicates`.

- [ ] **Step 1: Write the failing tests.**
  - `packages/repo-tests/src/duplicate-docs.test.ts`:
    `it('TC-R1-08-73 the README names the permission, the routes, the audit actions and the worker step, and .env.example has no new setting', ...)`:
    the README has a table row with `duplicate.check`, `all` and the 2 roles; the texts
    `GET /admin/v1/duplicates`, `GET /admin/v1/duplicates/:id`,
    `POST /admin/v1/duplicates/:id/decision`, `duplicate.check`, `duplicate.decide`,
    `duplicate-check` and `duplicate_check_work`. No line of `.env.example` has `DUPLICATE`
    (any letter case).
  - `packages/repo-tests/src/duplicate-boundaries.test.ts` (the helpers of
    `staff-boundaries.test.ts`):
    `it('TC-R1-08-35 (source) only packages/duplicates/src has SQL for the 3 tables, and it has no raw SQL', ...)`:
    for each of `duplicate_entry`, `candidate_link`, `duplicate_check_work`: the source files with
    the word in a code line are all in `packages/duplicates/src/`, and `store.ts` is one of them.
    No file of `packages/duplicates/src/` and `apps/api/src/duplicate/` has `sql.raw`, `sql.lit`,
    `sql.id`, `sql.ref`, `sql.table`, `.unsafe(` or `console.log`. No file of
    `packages/duplicates/src/` has the text `candidate_profile`.
  - `apps/api/test/e2e/duplicate-flows.e2e.test.ts` (`E8`; `C` and `M` listen on free ports of
    `127.0.0.1`, as `staff-flows.e2e.test.ts` and `account-flows.e2e.test.ts` do it; each step is
    a `fetch`; a timer calls `runDuplicateCheckJob({ centralDatabaseUrl: w.pg.appUrl, logger, now })`
    each 200 ms, and the test stops it in `finally`; "wait until the worker has no work item" reads
    `duplicate_check_work` each 100 ms, for at most 10 s):
    - `it('TC-R1-08-74 register 2 accounts of 1 person, see the entry in the queue, confirm the duplicate', ...)`:
      `registrationFlow` of `apps/api/test/account-flows.ts` for `Sk. Rahaman` (`1999-01-31`,
      `9876500002`) and `Shaikh Rahman` (`1999-01-31`, `9876500003`); the fathers `Abdul Karim` and
      `ABDUL KARIM` with `PUT /candidate/v1/profile/personal`; each candidate answer is `200` or
      `201`. `PU4` logs in with the password and the TOTP code. `DL({})` has 1 item with the 2
      registration numbers; `DG` has `fields` `{ name: true, dateOfBirth: true, fatherName: true }`;
      `DD` with `duplicate` and `R1` gives `200` with `status` `duplicate`. Both candidates log in
      with `200`. The chain check passes for `audit_event` and `audit_change`. The actions of
      `audit_event`, in the order of `id`, have this sub-sequence: `account.register`,
      `account.register`, `duplicate.check` (with `new_value` `{ entries: 1 }`), `staff.login`,
      `duplicate.decide`. (Read the 2 action names of R1-06 and R1-07 in the README sections
      "Audit actions"; use those exact texts.) **Review Focus line 4 through HTTP.**
    - `it('TC-R1-08-75 a pair that is not a duplicate does not come back to the queue', ...)`: the
      candidates `ANANYA MONDAL` and `ANANYA MANDAL` with their entry; `DD` with `not_duplicate`
      and a reason → `200`; the second candidate saves the father `SUBRATA MONDAL` → `200`; wait
      for the worker; `DL` with `status=open` gives `items` `[]`; `DL` with `status=not_duplicate`
      gives 1 item; `candidate_link` has 0 rows.
- [ ] **Step 2: Run** `pnpm --filter @prb/repo-tests exec vitest run src/duplicate-docs.test.ts src/duplicate-boundaries.test.ts`
      and `pnpm --filter api exec vitest run test/e2e/duplicate-flows.e2e.test.ts`. Expected:
      `duplicate-docs.test.ts` FAILS (the README has no row `duplicate.check`). The boundary test
      and the 2 flows can pass at once, because Tasks 1 to 10 made the code. For each test that
      passes at once: break its rule in a local change that you do not commit (for the boundary
      test, add the word `duplicate_entry` to a code line of `apps/api/src/duplicate/duplicate.service.ts`;
      for the flows, stop the timer of the job), see the test fail, and name the test and this
      check in the commit message. Commit:
      `git commit -m "test(red): TC-R1-08-73, TC-R1-08-74, TC-R1-08-75"`.
- [ ] **Step 3: Write the README text.**
- [ ] **Step 4: Run** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`. Expected:
      PASS. Line coverage of each changed package is 80 % or more. Search the test names:
      `grep -rhoE "TC-R1-08-[0-9]{2}" apps packages --include=*.test.ts | sort -u | wc -l`.
      Expected: `75` (`85` after the owner answers of 2026-12-10).
- [ ] **Step 5: Commit.** `git commit -m "docs: duplicate check in the README"`

---

## What R1-08 builds of the rule "only the first complete application stays valid"

Design §7: "In each drive, only the first complete application stays valid. The system holds the
others for a decision by the PRB admin." This rule needs applications (R1-16, M3).

**Change of 2026-12-15 (owner answer OQ10 of #83):** The last 3 parts below were for R1-16;
R1-16 does not build them. An application is complete only after the server check of the payment (design §6.2
step 3), so the rule cannot act at the submit. Roadmap item R1-68 (after R1-18) builds them.

| Part                                                                                                                                                                                                                                                | Item           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| The table `candidate_link` (1 row for each confirmed pair, with the entry, the staff member and the time).                                                                                                                                          | R1-08 (Task 1) |
| `linkedAccountsOf(db, accountId)` of `@prb/duplicates`: the linked accounts of 1 account, also through other links.                                                                                                                                 | R1-08 (Task 5) |
| The permission `duplicate.review` with the scope `drive` (it is in the catalogue of R1-07; this item does not change it).                                                                                                                           | R1-07          |
| When an application becomes complete: call `linkedAccountsOf`, find the complete applications of the linked accounts in the drive, keep the first one valid and hold the others.                                                                    | R1-68          |
| A link that is made after 2 linked accounts have complete applications in 1 drive: hold the later applications. R1-68 decides how it learns of a new link (a read at each state change, or an outbox event that R1-68 adds). R1-08 writes no event. | R1-68          |
| The state "held" of an application, the queue of held applications for each drive, and the decision of the PRB admin.                                                                                                                               | R1-68          |

## Design conflicts

1. **Design §10, the row "PRB user":** "Each permission applies to one drive, and when necessary to
   one board or venue."
   **Problem:** the duplicate pairs are pairs of accounts. An account is valid for all drives
   (§7), and the results are in the central database (§6.1). A pair has no drive, so a permission
   for the queue cannot apply to 1 drive. §10 also gives the duplicate check to the PRB user, so
   the queue cannot be only for the super admin.
   **What the plan builds (the proposal, not a decision):** the code `duplicate.check` with the
   scope `all`, and a grant with no drive for a `prb_user` (P10 to P12). Only this code can have
   such a grant. All other codes keep the rule of §10.
   **Other options:** see owner question 4.

No other decision of the design is changed. No test case goes to this section.

## Open questions for the owner

**Answered by the owner on 2026-12-10** (see "Owner answers (2026-12-10)"): Q1 A with the mother's
name as a 4th required field; Q2 A; Q3 B (4 surname pairs); Q4 A; Q5 A, extended to the mother's
name; Q6 A; Q7 A; Q8 A; Q9 A; Q10 A; Q11 A; Q12 A. The table below is the text of the questions
of 2026-12-09.

| No. | Question                                                                                                          | Options                                                                                                                                                                                                                                                                                                                                                                                                                                | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The match rule and the threshold.                                                                                 | A: the rule of this plan: equal date of birth, and for the name and the father's name a compare of consonant keys with fixed levels (`100` equal text, `90` equal keys, `80` other order, initial, or 1 more part) and the threshold `80`. B: A, and also 1 wrong consonant in a long name (edit distance). C: only equal text after case and spaces.                                                                                  | A. It gives each result of V01 to V48, it is easy to explain to a PRB user, and it has no library. B finds more typing errors, but it also finds more twins and brothers. The known limit of A: 2 persons with the same date, the same father and names with the same consonants (`RINA`, `RUNA`) go to the queue.                                                                                                          |
| 2   | Does the check compare a name in Bengali script with a romanised name (V29, test-case Q2)?                        | A: yes, through the same consonant keys. B: no, only the same script.                                                                                                                                                                                                                                                                                                                                                                  | A. With B, a person who registers 1 time in each script is not found. If the answer is B: TC-R1-08-16 and TC-R1-08-37 change.                                                                                                                                                                                                                                                                                               |
| 3   | Is `CHATTERJEE` the same surname as `CHATTOPADHYAY` (V12 to V14, test-case Q7)?                                   | A: yes, a fixed list of 3 pairs (Chatterjee, Banerjee, Mukherjee). B: A and `GANGULY` / `GANGOPADHYAY`. C: no list.                                                                                                                                                                                                                                                                                                                    | A now; the Board can give more pairs later (1 line for each pair).                                                                                                                                                                                                                                                                                                                                                          |
| 4   | The permission of the queue (test-case Q1; Design conflict 1).                                                    | A: the new code `duplicate.check`, scope `all`, for `super_admin` and for a `prb_user` with a grant with no drive. The changes of R1-07: 1 line in the catalogue, 2 small functions, `drive_code` nullable, 1 new index. B: the new code only for `super_admin` in R1-08 (no grant change); a PRB user cannot do the work. C: use `duplicate.review` (scope `drive`): a PRB user with that grant in any drive reads the central queue. | A. It is the smallest change that keeps §10 "PRB user: duplicate check". B is against §10. C lets a grant of 1 drive open data of all candidates, and it mixes the account check with the application rule of R1-16. If the answer is B: TC-R1-08-39 (b), -40 (a), -41, -42 and the account `PU4` change.                                                                                                                   |
| 5   | What starts a check, and when.                                                                                    | A: the save of a new or different father's name writes 1 work row in the same transaction (a trigger); the worker compares each 5 s. B: the candidate request compares in its own transaction. C: the API adds a job after the commit.                                                                                                                                                                                                 | A. B makes the save slower at the peak and a compare error fails the save. C loses the check when the process stops between the commit and the job. Effects of A: the save and the work row are 1 transaction; the save has 1 more `audit_change` row; an account with no father's name is not compared until it has one (test-case Q3); the name and the date of birth start no check, because no route changes them (P3). |
| 6   | The split with R1-16.                                                                                             | A: the table above: R1-08 builds the link and `linkedAccountsOf`; R1-16 builds "the first complete application stays valid", the held state and the decision of the PRB admin. B: R1-08 waits for R1-16.                                                                                                                                                                                                                               | A.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 7   | Can a staff member change a decision or remove a link? Does a new check open a decided pair again (test-case Q5)? | A: no. A decided pair stays decided, and `prb_app` has no `UPDATE` or `DELETE` right on `candidate_link`. A wrong link needs a later item (an "unlink" with a reason, by a PRB admin or a super admin). B: an "unlink" route in R1-08. C: a `not_duplicate` pair opens again when the name or the father's name changes.                                                                                                               | A for R1-08, and a new roadmap item for the unlink before R1-16 goes live: a wrong link will then hold an application.                                                                                                                                                                                                                                                                                                      |
| 8   | Does a read of the queue write an audit row (test-case Q6)?                                                       | A: yes, 1 `audit_event` and no `audit_change` (`duplicate.list_read`, `duplicate.read`), as the read routes of R1-07 do in the merged code. B: no audit row for a read.                                                                                                                                                                                                                                                                | A (P13). The queue shows names, dates of birth and fathers' names of candidates, and §14 point 1 says "each action of each user". This differs from the test-case file: TC-R1-08-57 changes. If the answer is B: remove the 2 `withAudit` calls of the reads and use the Then of the test-case file.                                                                                                                        |
| 9   | Is a link transitive (test-case Q8)? A linked to B, B linked to C.                                                | A: yes for `linkedAccountsOf`; the open entry of A and C stays open. B: no.                                                                                                                                                                                                                                                                                                                                                            | A.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 10  | Is the date of birth compared with a tolerance (test-case Q4)?                                                    | A: no, only an equal date. B: 1 day, or day and month swapped.                                                                                                                                                                                                                                                                                                                                                                         | A. The search uses the index on the date. B needs 2 or 3 searches for each check and gives more wrong entries.                                                                                                                                                                                                                                                                                                              |
| 11  | The level `e2e` with no browser (P21), and the 3 differences from the test-case file (P13, P14, P15).             | A: accept. B: change them.                                                                                                                                                                                                                                                                                                                                                                                                             | A. The lead agent must confirm, and tells the test designer.                                                                                                                                                                                                                                                                                                                                                                |
| 12  | The roadmap row R1-08 names only R1-06 and R1-07 (test-case Q9).                                                  | A: add R1-12 to its dependencies.                                                                                                                                                                                                                                                                                                                                                                                                      | A. This is a change for the lead agent. R1-12 is merged.                                                                                                                                                                                                                                                                                                                                                                    |
