# R1-72 Login subject link: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each implementer follows superpowers:test-driven-development (`docs/process/delivery.md` §2 step 4).

**Goal:** A `429` or a `401` of the candidate login no longer shows that a mobile number and a registration number are 1 account. The lock strength of R1-46 stays: the total of password checks of 1 account does not grow. The trusted-device rule of R1-70 stays.

**Architecture:** Each candidate login takes 1 try on 2 layers of the same login limit store. The visible layer has 1 subject for each login text (`login:<text>`), for a known and for an unknown text. Only this layer gives `429` with `Retry-After`. The hidden layer has the subject of the account (`account:<id>`), or a decoy subject of the text (`decoy:<text>`) when no account exists, so the Redis work is the same. When only the hidden layer refuses, the answer is the answer of a wrong password: 1 verify of the dummy hash and `401`. The 2 layers are 2 calls of `loginLimit.take` (the visible call first). The Lua scripts and the interface `LoginLimit` do not change. The password reset clears the account subject and the 2 text subjects of the account. No migration, no new setting, no new route, no new audit action, no new metric name.

**Tech Stack:** TypeScript, NestJS, ioredis (the Lua scripts of R1-46, not changed), Vitest with real PostgreSQL and Redis (`@prb/testing`, `@prb/test-world`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §16 (security) and §14 (audit log). Requirement: `ROADMAP.md` row R1-72 and the note "R1-46 follow-ups". Test cases: `docs/superpowers/plans/items/R1-72-login-subject-link.test-cases.md` (34 cases, the 10 rules and the section "Changed existing test cases").

**Lead design (2026-12-22):**

- The visible subject of a text is `loginSubject(login)`, for a known and for an unknown text. The hidden subject is `accountSubject(id)`, or `decoy:<loginText>` for an unknown text (new helper `decoySubject`).
- 2 calls of `loginLimit.take`: the visible call first, then the hidden call, both with `{ trusted }`.
- The visible layer refuses: `429` with `Retry-After`, as R1-46. The hidden take does not run.
- The visible layer allows and the hidden layer refuses: 1 verify of the dummy hash, `401` (`UnauthorizedException`), 1 log line `login_refused` with the field `layer` `account` (no IP address), 1 count of `prb.login.refused`. The new locks of the visible take are recorded. No line `login_failed`. The visible try stays counted.
- `passedAccountLock` is true when one of the 2 takes passed an account lock.
- The new locks of the 2 layers in 1 request are merged for each scope: 1 log line and 1 metric count for each scope.
- A right password runs `succeed` on the 2 subjects with the IP address. It does not clear the other text.
- The password reset reads `lockActive` of 3 subjects (the account, the mobile number, the registration number), writes 1 audit row if one is active, and runs `unlockAll` on each of the 3. The password change does not change (the account subject only).
- A Redis error of a take gives `500`, as today.
- The field `ip` of the R1-06 lines `login_failed` and `login_succeeded` does not change in this item (owner question 4).
- R1-71 (the OTP IP key hash, `packages/notify`) is in the same branch. The 2 items share only `README.md` and `ROADMAP.md`.

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`):

- No dynamic SQL from user input. All queries use parameters (spec §16). A Lua script is a fixed text: each value is a `KEYS` or an `ARGV` entry.
- Each endpoint checks the login and the permission on the server (spec §16).
- Passwords use Argon2id. No fixed OTP and no master password (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16).
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- A module never reads the tables of another module (spec §5.1).
- Test data is synthetic. Integration tests use real PostgreSQL and Redis.

For this item:

- Do not change `packages/profile`, `packages/application`, `packages/eligibility`, or the profile pages and the application pages of the portal (pull request #121, R1-93).
- Do not change `apps/api/src/common/login-limit/login-limit.scripts.ts`, the interface `LoginLimit` of `login-limit.store.ts`, `.github/workflows/ci.yml`, a migration, or an i18n key. This item adds no UI text.
- Do not change `packages/notify` (R1-71), the staff login (1 login text: the e-mail address) or `password.service.ts` (the password change).
- No setting turns off a layer or makes the 2 layers 1 subject.
- No IP address, no full login text and no secret in a log line of the limit (`login_locked`, `login_refused`, `login_lock_trusted`, `login_error`). Redis holds only keyed hashes: no key name and no value has a login text, an account ID, a subject text or an IP address.
- The hidden subject never comes from the request: it comes from the account row that the server read, or from the parsed login text.
- No test-only code path in the API. A test makes an error with `vi.spyOn` on the store object of the runtime.
- TDD: for each task, the `test(red)` commit comes before the code commit. The name of each test starts with its test case ID. A change of an existing test is also committed red first.
- Run the commands from the repository root `/home/user/prb-portal`. Use `corepack pnpm`. The package name of `apps/api` is `api`; the package name of `apps/portal` is `portal`.

## Review Focus

No Review Focus line of the build plan names R1-72. Review Focus 5 (owner R1-05) has the rule "the response does not show whether an account exists". This item extends the rule: the response does not show that 2 login texts are 1 account. These test steps pin it:

- Task 1 Step 2: `TC-R1-72-20`, `TC-R1-72-21`, `TC-R1-72-23`, `TC-R1-72-24` (equal answers for the other text of the account and for a text of another account or of no account), and `TC-R1-72-28` (the same Redis command names and key counts for a known and an unknown text).
- Task 1 Step 4: `TC-R1-72-51` (the answer time of a hidden refusal).

## Decisions of the planner

- **P1. Names.** All new functions are in `apps/api/src/account/session/login-attempts.store.ts`: `decoySubject`, `loginSubjects`, `accountSubjects`, `mergeLocks`, `takeLayers`, `succeedLayers`. The test-case file proposes `takeLayers(visible, hidden, ip, options)`; this plan uses `takeLayers(limit, subjects, ip, options)`.
- **P2. The subjects.** `visible` is `` `login:${loginText(login)}` `` (`loginSubject`, not changed). `hidden` is `` `account:${accountId}` `` (`accountSubject`, not changed) or `` `decoy:${loginText(login)}` ``. `loginSubjects` reads no ID from the login text.
- **P3. The order.** The bot check, the `Origin` check and the body check stay first (the controller and the guards do not change). Then the visible take. Then, only when the visible take is allowed, the hidden take. A refused take changes nothing in Redis (R1-46). Thus a visible refusal runs 1 limit script, and each other login runs 2.
- **P4. The merge of the locks.** `mergeLocks(visible, hidden)` gives at most 1 entry for each scope, `account_ip` first, then `account`. The `seconds` of a scope is the longer value of the 2 layers (reading 3 of the test-case file). When the hidden layer refuses, the result has the locks of the visible take only.
- **P5. The audit mark.** `auditLockOnce` always uses the hidden subject (reading 3 of the test-case file: "The audit mark is the mark of the hidden subject"). Thus there is at most 1 row `account.login_locked` for each account (or text with no account) and scope in a window, as the owner ruled for R1-46 on 2026-12-16. `TC-R1-72-27` ("exactly 1 new row") and `TC-R1-72-40` (b) ("no new row") need this rule. The lead design has another rule for a lock of the visible layer only (the mark of the visible subject). See "Points for the lead and the owner" point 7: with that rule the 2 test cases change, and 1 account can get 3 rows for each scope in a window.
- **P6. The hidden refusal.** In this order: 1 verify of the dummy hash; 1 log line `login_refused` with `layer` `account`; `loginMetrics.refused()`; the record of the new locks of the visible take (log line, metric, audit mark); `UnauthorizedException`. No call of `loginTrust.fail`, no `login_failed` line, no `loginMetrics.failure`, no rehash, no session, no trust cookie. A failed audit write in the record gives `500`, as on the wrong-password path.
- **P7. The log field.** `login_refused` of the login gets the field `layer`: `login` for a visible refusal, `account` for a hidden refusal. The `login_refused` line of the password change does not change.
- **P8. The clear.** A right password runs `succeed(visible, ip)` and then `succeed(hidden, ip)`. The password reset clears `accountSubjects(account)`: `[accountSubject(id), loginSubject(mobile), loginSubject(registrationNo)]`.
- **P9. No audit action is new (design §14).** The item writes no new PostgreSQL data. The 2 audit rows of the limit stay: `account.login_locked` (shown by `TC-R1-72-40`) and `account.login_unlock` (shown by `TC-R1-72-33`).

## File Structure

```
apps/api/src/account/session/login-attempts.store.ts   the subjects and the 2 layers            (Task 1)
apps/api/src/account/session/login.service.ts          check(): 2 takes, the hidden refusal     (Task 1)
apps/api/src/account/password-reset/password-reset.service.ts   afterReset(): 3 subjects        (Task 2)
apps/api/test/login-layers-store.test.ts               TC-R1-72-01 to -06                       (Task 1)
apps/api/test/login-layers-candidate.test.ts           TC-R1-72-20 to -29, -50                  (Task 1)
apps/api/test/login-layers-clear.test.ts               TC-R1-72-30, -31, -32, -34 to -38        (Task 1)
apps/api/test/login-layers-audit.test.ts               TC-R1-72-40, -41, -43                    (Task 1)
apps/api/test/timing/login-lock-timing.test.ts         TC-R1-72-51, TC-R1-46-51 (changed)       (Task 1)
apps/api/test/timing/login-timing.test.ts              TC-R1-06-51 (changed)                    (Task 1)
apps/api/test/account-lock.test.ts, login-lock-candidate-input.test.ts,
  password-reset.test.ts, login-lock-secrets.test.ts   the changed existing tests               (Task 1)
apps/api/test/login-layers-reset.test.ts               TC-R1-72-33, TC-R1-72-42                 (Task 2)
apps/api/test/login-limit-config.test.ts               TC-R1-72-10                              (Task 3)
apps/api/test/login-layers-docs.test.ts                TC-R1-72-11                              (Task 3)
apps/portal/e2e/account/log-in-lock.spec.ts            TC-R1-72-60                              (Task 3)
README.md, ROADMAP.md, the test-case files of R1-72, R1-46 and R1-06                            (Task 3)
```

## Task order

| Task | Subject                                              | Test cases                                                   | Needs |
| ---- | ---------------------------------------------------- | ------------------------------------------------------------ | ----- |
| 1    | The subjects, the 2 layers and the login service     | 01 to 06, 20 to 29, 30, 31, 32, 34 to 38, 40, 41, 43, 50, 51 | —     |
| 2    | The password reset clears 3 subjects                 | 33, 42                                                       | 1     |
| 3    | Settings guard, documents, portal e2e, then the gate | 10, 11, 60                                                   | 1, 2  |

The 3 tasks run in this order. Between the code commit of Task 1 and the code commit of Task 2, the existing test `TC-R1-46-30` (`login-lock-candidate-password.test.ts`) is red: the reset does not clear the visible subject yet. This is the expected state. Do not push the branch between the 2 tasks.

## Test conventions of this plan

- The conventions of the R1-46 plan and of the R1-70 plan apply: `T0`, `w.at(seconds)` (a fraction is permitted), `IPA`, `IPB`, `IPC`, `ipn(n)`, `recordingHasher(calls)` (`VERIFY`), `dummyOf(app)`, `runtimeOf(app)`, `loginFrom`, `wrongLogin`, `expectRefused`, `headerNames`, `candidateKeys` of `apps/api/test/login-lock-world.ts`; `jar`, `loginOn`, `trustOf`, `lock`, `redisCommands`, `resetOn` of `apps/api/test/login-trust-world.ts`; `w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' })` before `w.c()`.
- `M1` is `'9876500001'`, `R1` is `'WBPRB26R0000001'`, `M2` is `'9876500002'`, `R2` is `a2.registrationNo`. `P1` is the right password of `A1`. `P2` is a wrong password of `A1` and the right password of `A2`. `P3` is a wrong password of `A2`.
- Add these helpers to `apps/api/test/login-lock-world.ts` (Task 1 Step 1):
  - `expectWrong401(res)`: "the 401" of the test-case file. `expectError(res, 401, 'unauthorized')`, `res.headers['retry-after']` is `undefined`, and no `Set-Cookie` starts with `__Host-prb_session=` or `__Host-prb_trust=`.
  - `expectEqualAnswers(a, b)`: the same status, `headerNames(a)` `toEqual(headerNames(b))`, the bodies `toEqual` after the delete of `requestId`, and `retry-after` equal (or absent in both).
  - `delay(app, w, login, ip, password = P2)`: `w.at(0)`, then 5 logins of `login` with `password` from `ip`; each is `401`. ("Delay `X` at `ip`".)
  - `subjectsOf(text, accountId?)`: `loginSubjects(parseLogin(text), accountId)` (`parseLogin` of `@prb/accounts`).
  - `pairCount(w, subject, ip)` and `accountCount(w, subject)`: `HGET` of `count` of `candidateKeys(w, subject, ip).pair` and `.account`.
- "No session": no `__Host-prb_session` cookie in the answer, the number of keys `/^sess:[0-9a-f]{64}$/` did not grow, and no new log line `login_succeeded`.
- A test that passes at once in its red step is recorded in the commit message. Then the implementer removes the rule in the code for a moment, sees the test fail, and puts the rule back (build plan Task 7 Step 6).
- The forbidden text `login:` in a Redis dump means the subject prefix. Each key name starts with `login:lim:`. So the tests use the pattern `/login:(?!lim:)/` ("Test-case edits" point 2).

---

### Task 1: The subjects, the 2 layers and the login service

**Files:**

- Modify: `apps/api/src/account/session/login-attempts.store.ts`, `apps/api/src/account/session/login.service.ts`
- Test (new): `apps/api/test/login-layers-store.test.ts`, `apps/api/test/login-layers-candidate.test.ts`, `apps/api/test/login-layers-clear.test.ts`, `apps/api/test/login-layers-audit.test.ts`
- Test (changed): `apps/api/test/login-lock-world.ts` (the helpers), `apps/api/test/account-lock.test.ts`, `apps/api/test/login-lock-candidate-input.test.ts`, `apps/api/test/password-reset.test.ts`, `apps/api/test/login-lock-secrets.test.ts`, `apps/api/test/timing/login-timing.test.ts`, `apps/api/test/timing/login-lock-timing.test.ts`

**Interfaces:**

- Consumes (they do not change): `loginText(login: LoginId): string` and `parseLogin(value: unknown): LoginId` of `@prb/accounts`; `LoginLimit.take(subject: string, ip: string, options?: { trusted?: boolean }): Promise<LimitTake>`; `LoginLimit.succeed(subject: string, ip: string): Promise<void>`; `NewLock` (`{ scope: 'account_ip' | 'account'; seconds: number }`); `auditLockOnce(limit, subject, scope, write)`; `accountSubject(accountId: string): string`; `loginSubject(login: LoginId): string`.
- Produces in `login-attempts.store.ts`:

```ts
// The hidden subject of a login text with no account. It is not loginSubject(login) and it does not
// start with account:.
export function decoySubject(login: LoginId): string; // `decoy:${loginText(login)}`

export interface LoginSubjects {
  visible: string; // loginSubject(login): the layer that gives 429
  hidden: string; // accountSubject(accountId), or decoySubject(login) with no account
}
// accountId comes from the account row that the server read, never from the request.
export function loginSubjects(login: LoginId, accountId?: string): LoginSubjects;

// The 3 subjects of an account for the password reset: the account, the mobile number, the
// registration number.
export function accountSubjects(
  account: Pick<CandidateAccount, 'id' | 'mobile' | 'registrationNo'>,
): [string, string, string];

// At most 1 entry for each scope ('account_ip' first), with the longer seconds.
export function mergeLocks(visible: NewLock[], hidden: NewLock[]): NewLock[];

export type LayerTake =
  // passedAccountLock is present only when a trusted take of one of the layers passed an account lock.
  | { allowed: true; locks: NewLock[]; passedAccountLock?: true }
  // The visible layer refused. The hidden take did not run. No counter changed.
  | { allowed: false; refusedBy: 'login'; retryAfterSeconds: number }
  // The visible take is counted, and locks has its new locks. The hidden take changed nothing.
  | { allowed: false; refusedBy: 'account'; locks: NewLock[] };

// 1 try on the 2 layers: limit.take(subjects.visible, ip, options), then, only when it is allowed,
// limit.take(subjects.hidden, ip, options). An error of a take is thrown.
export function takeLayers(
  limit: Pick<LoginLimit, 'take'>,
  subjects: LoginSubjects,
  ip: string,
  options?: { trusted?: boolean },
): Promise<LayerTake>;

// After a verified right password: limit.succeed(subjects.visible, ip), then
// limit.succeed(subjects.hidden, ip).
export function succeedLayers(
  limit: Pick<LoginLimit, 'succeed'>,
  subjects: LoginSubjects,
  ip: string,
): Promise<void>;
```

- `LoginService.check` changes. Its signature and `LoginInput` and `LoginResult` do not change.
  1. `const subject = ...` becomes `const subjects = loginSubjects(input.login, account?.id);`. The reads of `sessions.generation`, `loginTrust.generation` and `trustAccount` do not change (they use `loginSubject(input.login)` with no account).
  2. `const take = await takeLayers(loginLimit, subjects, input.ip, { trusted });`
  3. When `!take.allowed`: `await hasher.verify(hasher.dummyHash, password)`; `this.logger.info({ event: 'login_refused', ...limitFields, layer: take.refusedBy }, 'login refused')`; `loginMetrics.refused()`. Then for `refusedBy === 'login'`: `throw new CodedHttpException(429, 'too_many_requests', { retryAfterSeconds: take.retryAfterSeconds })`. For `refusedBy === 'account'`: `await this.recordLocks(take.locks, subjects.hidden, account?.id, input, limitFields)`, then `throw new UnauthorizedException()`.
  4. The line `login_lock_trusted` and `loginMetrics.trusted()`: 1 time when `take.passedAccountLock === true && account !== undefined`, as today.
  5. `record` calls `this.recordLocks(take.locks, subjects.hidden, account?.id, input, limitFields)` (decision P5). `recordLocks` does not change.
  6. `await loginLimit.succeed(subject, input.ip)` becomes `await succeedLayers(loginLimit, subjects, input.ip)`.
  7. The comment at the top of the 2 files says the new rules.

- [ ] **Step 1: Write the failing store tests** in `login-layers-store.test.ts`. Use the set-up of `login-limit-store.test.ts`: `startOwnRedis()`, `FLUSHALL` before each test, the fake clock `at(seconds)`, `store(key?)` with the defaults (5, 60, 900, 20, 60, 900) and the prefix `login:lim:`, `keys(subject, ip)`, `count(key)`, `ipn(n)`. No PostgreSQL and no app. `VM` is `'login:9876500001'`, `VR` is `'login:WBPRB26R0000001'`, `H` is `'account:u1'`. `L(v)` is `{ visible: v, hidden: H }`. First add the helpers of "Test conventions" to `login-lock-world.ts`.
  - `TC-R1-72-01 each login text has its own visible subject, and the hidden subject is the account or a decoy of the text`: `loginSubjects(parseLogin('9876500001'), 'u1')` `toEqual({ visible: 'login:9876500001', hidden: 'account:u1' })`. `loginSubjects(parseLogin('WBPRB26R0000001'), 'u1')` `toEqual({ visible: 'login:WBPRB26R0000001', hidden: 'account:u1' })`. Each of `'+91 98765 00001'` and `'+919876500001'` with `'u1'` gives the result of `'9876500001'`; `'wbprb26r0000001'` gives the result of `'WBPRB26R0000001'`. `loginSubjects(parseLogin('9876500003'))`: `visible` is `'login:9876500003'`; `hidden` is not `visible`, does not start with `'account:'`, and 2 calls give the same text. The hidden subjects of `'9876500003'`, `'9876500004'` and `'WBPRB26R0000009'` are 3 different texts. `loginSubjects(parseLogin('9876500001'), 'u9').hidden` is `'account:u9'` (the ID is the argument only). `accountSubjects({ id: 'u1', mobile: '9876500001', registrationNo: 'WBPRB26R0000001' })` `toEqual(['account:u1', 'login:9876500001', 'login:WBPRB26R0000001'])`. `mergeLocks([{ scope: 'account_ip', seconds: 120 }], [{ scope: 'account_ip', seconds: 60 }, { scope: 'account', seconds: 60 }])` `toEqual([{ scope: 'account_ip', seconds: 120 }, { scope: 'account', seconds: 60 }])`.
  - `TC-R1-72-02 a refusal of the hidden layer is not a refusal of the login layer`: 5 times `takeLayers(limit, L(VM), IPA)` at `T0`: takes 1 to 4 `toEqual({ allowed: true, locks: [] })`; take 5 `toEqual({ allowed: true, locks: [{ scope: 'account_ip', seconds: 60 }] })` (1 entry). At `T0+1`: `takeLayers(limit, L(VR), IPA)` `toEqual({ allowed: false, refusedBy: 'account', locks: [] })` and the result has no key `retryAfterSeconds`; `count(keys(VR, IPA).pair)` is `'1'`; `count(keys(H, IPA).pair)` and `count(keys(H, IPA).account)` are `'5'`. Then, with `vi.spyOn(redis, 'sendCommand')`: `takeLayers(limit, L(VM), IPA)` `toEqual({ allowed: false, refusedBy: 'login', retryAfterSeconds: 59 })`; the spy has exactly 1 command with the name `evalsha`; `dumpRedis(redis)` is equal before and after this call. At `T0+60`: `takeLayers(limit, L(VR), IPA)` `toEqual({ allowed: true, locks: [{ scope: 'account_ip', seconds: 120 }] })` (pair take 6 of `H`).
  - `TC-R1-72-03 2 texts do not give more password checks than 1 subject`: (a) the loop of `TC-R1-46-05` (b) (`second` 0 to 3600, at most 1000 tries in each second, a new address for each try, stop the second at the first try that is not allowed by both layers), with `L(VM)` for an odd try number and `L(VR)` for an even try number: `allowed` (both layers) is `<= 80`. (b) In a second key space (a store with another HMAC key): the same loop with `limit.take('login:9876500009', nextIp())`: `allowedOne`. `allowed <= allowedOne`. (c) After `FLUSHALL`, from `IPA` at `T0`: 5 `takeLayers` with `L(VM)` are allowed; 5 with `L(VR)` have `refusedBy` `'account'`, and the 5th has `locks` `[{ scope: 'account_ip', seconds: 60 }]`; `count(keys(VR, IPA).pair)` is `'5'`; 1 more with `L(VR)` `toEqual({ allowed: false, refusedBy: 'login', retryAfterSeconds: 60 })`.
  - `TC-R1-72-04 takes of 2 texts at the same time cannot pass the limit of the account`: 20 runs, each after `FLUSHALL`. (a) `Promise.all` of 10 `takeLayers(limit, L(VM), IPA)` and 10 `takeLayers(limit, L(VR), IPA)`: exactly 5 results have `allowed` true, exactly 10 have `refusedBy` `'login'` (5 for each text), exactly 5 have `refusedBy` `'account'`. The pair counts of `VM`, `VR` and `H` at `IPA` are `'5'`, `'5'`, `'5'`. (b) After `FLUSHALL`: 30 takes at the same time, take `k` from `ipn(k)`, `L(VM)` for an odd `k` and `L(VR)` for an even `k`: exactly 20 allowed and 10 with `refusedBy` `'account'`. The account counts are `VM` `'15'`, `VR` `'15'`, `H` `'20'`.
  - `TC-R1-72-05 a trust passes the account lock of both layers, not the pair delay`: at `T0`, `takeLayers(limit, L(VM), ipn(n))` for `n` 1 to 20. At `T0+1`: (a) `takeLayers(limit, L(VR), IPA)` has `refusedBy` `'account'`. (b) The same with `{ trusted: true }`: `allowed` true and `passedAccountLock` true. (c) `takeLayers(limit, L(VM), IPB, { trusted: true })`: `allowed` true and `passedAccountLock` true. (d) `takeLayers(limit, L(VM), IPC)` `toEqual({ allowed: false, refusedBy: 'login', retryAfterSeconds: 59 })`. At `T0+2`: 5 times `takeLayers(limit, L(VM), ipn(41), { trusted: true })` (each allowed). At `T0+3`: (e) `takeLayers(limit, L(VR), ipn(41), { trusted: true })` has `refusedBy` `'account'`. (f) `takeLayers(limit, L(VM), ipn(41), { trusted: true })` `toEqual({ allowed: false, refusedBy: 'login', retryAfterSeconds: 59 })`. Also: `takeLayers` with no lock and `{ trusted: true }` `toStrictEqual({ allowed: true, locks: [] })` (no key `passedAccountLock`).
  - `TC-R1-72-06 Redis holds only keyed hashes of the subjects of both layers`: a store with `KH1`. For each of `subjectsOf('9876500001', 'u1')`, `subjectsOf('WBPRB26R0000001', 'u1')`, `subjectsOf('9876500003')`, `subjectsOf('WBPRB26R0000009')` and each of the IP addresses `'203.0.113.7'` and `'2001:db8:1:2::1'`: 5 `takeLayers`. `dumpRedis(redis)` contains none of `'9876500001'`, `'WBPRB26R0000001'`, `'9876500003'`, `'WBPRB26R0000009'`, `'u1'`, `'account:'`, `'decoy'`, `'203.0.113.7'`, `'2001:db8'`, and does not match `/login:(?!lim:)/`. Each key name matches `/^login:lim:[apm]:[0-9a-f]{64}$/`. A store with `KH2`: 1 `take` of `'account:u1'` and 1 `take` of `decoySubject(parseLogin('9876500003'))` make 4 key names that are not in the key list of `KH1`. `loginLimitKeys({ hmacKey: KH1, prefix }, 'decoy:9876500003', IPA).account` is not `loginLimitKeys({ hmacKey: KH1, prefix }, 'login:9876500003', IPA).account`.
- [ ] **Step 2: Write the failing API tests.** Each test uses `useAccountWorld()`, `BOT_FREE`, `seedA1()` (and `seedA2()` where the text names `A2`), and `recordingHasher(calls)`. A "run" in a new `E` is a new world (a new test, or a loop that makes a new world).
  - In `login-layers-candidate.test.ts`:
    - `TC-R1-72-20 the other text of an account gets the answers of a text of another account` (4 runs, `it.each` over `[R1, P2]`, `[M2, P3]`, `['WBPRB26R0000009', P2]`, `['9876500003', P2]`; the test keeps the answers of each run in a module list and the last run compares them): `delay(c, w, M1, IPA)`. `const cmd = redisCommands(c)`. At `w.at(1)`: request 6 is `loginFrom(c, X, wrong, IPA)`: `expectWrong401`; `calls.verify` of this request has 1 entry (run 1, 3, 4: `dummyOf(c)`; run 2: `a2.passwordHash`); keep `cmd.list.map(({ name, keys }) => ({ name, keys }))`. At `w.at(2)`: 4 more, each `expectWrong401`. At `w.at(3)`: 1 more: `expectRefused(res, 59)`. After the 4 runs: `expectEqualAnswers` of request 6 of each run with run 1, the same for the last request, and the 4 command lists are `toEqual`.
    - `TC-R1-72-21 the other order: a delay of the registration number does not show on the mobile number`: run 1: `delay(c, w, R1, IPA)`; at `w.at(1)`, `loginFrom(c, M1, P2, IPA)`: `expectWrong401`, `calls.verify` of it is `[dummyOf(c)]`. Run 2 (a new world): `delay(c, w, R2, IPA, P3)`; the same request: `expectWrong401`, `calls.verify` of it is `[a1.passwordHash]`. `expectEqualAnswers` of the 2.
    - `TC-R1-72-22 a hidden refusal checks no password and makes no session`: `A1` from `w.seedAccount({ ...A1, argon2: ARGON2_T1 })` (as `TC-R1-06-43`). `delay(c, w, M1, IPA)`. Keep `w.auditCounts()`. (a) `w.at(1)`: `loginFrom(c, R1, P1, IPA)`. (b) `w.at(2)`: `Promise.all` of 2 of the same. (c) `w.at(59.999)`: 1 of the same. Each of the 4 answers: `expectWrong401`, "no session", and `calls.verify` of the 4 is 4 times `dummyOf(c)`. `calls.hash` is `0`. `w.auditEvents('account.password_rehash')` is `[]`, and `w.auditCounts()` did not change. (d) `w.at(60)`: the same request: `200`, a session cookie, 1 trust cookie (`trustOf(res)` is defined), `res.body` `toStrictEqual({ registrationNumber: 'WBPRB26R0000001' })`. (e) A second test `TC-R1-72-22 (e) the hidden delay is for 1 IP address`: the same Given; at `w.at(1)`, `loginFrom(c, R1, P1, IPB)`: `200`.
    - `TC-R1-72-23 an account lock does not show on the other text`: run 1: `lock(c, w, M1)`. At `w.at(1)`: `loginFrom(c, R1, P2, ipn(21))`: `expectWrong401`. `loginFrom(c, R1, P1, ipn(22))`: `expectWrong401`, "no session", `calls.verify` of it `[dummyOf(c)]`. `loginFrom(c, M1, P1, ipn(23))`: `expectRefused(res, 59)`. At `w.at(60)`: `loginFrom(c, R1, P1, ipn(24))`: `200`. Run 2 (a new world): `lock(c, w, M1)`; at `w.at(1)`, `loginFrom(c, M2, P3, ipn(21))`: `expectWrong401`. `expectEqualAnswers` of this answer and the first answer of run 1.
    - `TC-R1-72-24 the visible lock of the other text comes as for another account`: run 1: `lock(c, w, M1)`; at `w.at(1)`: 1 `wrongLogin(c, R1, ipn(n))` for `n` 21 to 40, then `loginFrom(c, R1, P1, ipn(41))`. Run 2 (a new world): `lock(c, w, M1)`; at `w.at(1)`: 1 `loginFrom(c, M2, P3, ipn(n))` for `n` 21 to 40, then `loginFrom(c, M2, P2, ipn(41))`. In both runs: the 20 answers pass `expectWrong401`, and the last passes `expectRefused(res, 60)`. `expectEqualAnswers` of the 2 runs, try for try (21 pairs).
    - `TC-R1-72-25 the delay and the lock of a text give 429 on that text, as in R1-46`: (a) `delay(c, w, R1, IPA)`; `w.at(1)`: `loginFrom(c, R1, P1, IPA)`: `expectRefused(res, 59)`, "no session", `calls.verify` of it `[dummyOf(c)]`; `loginFrom(c, M1, P1, IPA)`: `expectWrong401`. (b) A new world: `lock(c, w, R1)`; `w.at(1)`: `loginFrom(c, R1, P1, IPA)`: `expectRefused(res, 59)`. (c) 3 more tests `TC-R1-72-25 (c1)`, `(c2)`, `(c3)`: the steps and the assertions of `TC-R1-46-20`, `TC-R1-46-21` and `TC-R1-46-22` in `login-lock-candidate.test.ts`, with `R1` in place of `'9876500001'` (the masked text of the log lines is `WBPRB26*******`).
    - `TC-R1-72-26 mixed texts and IP addresses do not give more password checks`: (a) at `T0`: request `k` (1 to 30) is `wrongLogin(c, k % 2 === 1 ? M1 : R1, ipn(k))`: each `expectWrong401`. `calls.verify.slice(0, 20)` is 20 times `a1.passwordHash`, and `calls.verify.slice(20, 30)` is 10 times `dummyOf(c)`. `w.at(1)`: `loginFrom(c, R1, P1, ipn(31))` and `loginFrom(c, M1, P1, ipn(32))`: `expectWrong401` and "no session". `w.at(60)`: `loginFrom(c, M1, P1, ipn(33))`: `200`. (b) A new world, at `T0` from `IPA`: 5 `wrongLogin(c, M1)`, then 5 `wrongLogin(c, R1)`: `calls.verify.filter((h) => h === a1.passwordHash)` has length `5`. `w.at(1)`: `loginFrom(c, M1, P1, IPA)` and `loginFrom(c, R1, P1, IPA)`: `expectRefused(res, 59)` for each.
    - `TC-R1-72-27 20 wrong logins of 2 texts at the same time check the password 5 times`: 20 runs, each with a new world. Keep `w.auditEvents('account.login_locked').length`. `Promise.all` of 10 `wrongLogin(c, M1, IPA)` and 10 `wrongLogin(c, R1, IPA)`: exactly 10 pass `expectWrong401` and exactly 10 pass `expectRefused(res, 60)`. `calls.verify` has exactly 5 times `a1.passwordHash` and exactly 15 times `dummyOf(c)`. `pairCount` of `'login:9876500001'`, `'login:WBPRB26R0000001'` and `` `account:${a1.id}` `` at `IPA` is `'5'` each. Exactly 1 new row `account.login_locked`, with `new_value` `{ scope: 'account_ip', seconds: 60 }`.
    - `TC-R1-72-28 a known and an unknown login text do the same Redis work`: `const cmd = redisCommands(c)`. For each of `[M1, P2]`, `['9876500003', P2]`, `['WBPRB26R0000009', P2]`, `[R1, P2]` from `IPA`: delete the keys `login:lim:*` (with `w.redis`), `cmd.clear()`, send the login: `expectWrong401`; the list of `{ name, keys }` is `toEqual` to the list of the first request; `(await w.keys('login:lim:a:*'))` has length 2 and `(await w.keys('login:lim:p:*'))` has length 2, and `w.keys('login:lim:*')` has length 4. `expectEqualAnswers` of each answer with the first. Then a second test `TC-R1-72-28 (count) 1 try counts 1 time on each layer`: a new world; 5 `wrongLogin(c, '9876500003', IPA)` give `expectWrong401`; the 6th gives `expectRefused(res, 60)`.
    - `TC-R1-72-29 the spellings of 1 text are 1 visible subject`: (a) from `IPA` at `T0`: `wrongLogin` with `'9876500001'`, `'+91 98765 00001'`, `'+919876500001'`, `'9876500001'`, `'+91 98765 00001'`: each `expectWrong401`; then `loginFrom(c, '+919876500001', P1, IPA)`: `expectRefused(res, 60)`. (b) From `IPB`: 4 `wrongLogin(c, 'wbprb26r0000001', IPB)` and 1 `wrongLogin(c, 'WBPRB26R0000001', IPB)`: each `expectWrong401`; then `loginFrom(c, R1, P1, IPB)`: `expectRefused(res, 60)`. (c) `loginFrom(c, M1, P1, IPC)`: `200`. (d) `const before = await w.dump()`; 5 times `loginFrom(c, '৯৮৭৬৫০০০০১', P1, IPA)` and 5 times `loginFrom(c, 'WBPRB২৬R0000001', P1, IPA)`: each `expectError(res, 400, 'bad_request')`; `calls.verify` did not grow; `await w.dump()` is `before`.
    - `TC-R1-72-50 a hidden refusal runs exactly 1 verify of the dummy hash and makes no hash`: `delay(c, w, M1, IPA)`. `w.at(1)` from `IPA`: (h1) `loginFrom(c, R1, P2, IPA)`: `expectWrong401`; (h2) `loginFrom(c, R1, P1, IPA)`: `expectWrong401`; (v) `loginFrom(c, M1, P1, IPA)`: `expectRefused(res, 59)`. For each: `calls.verify` grew by exactly `[dummyOf(c)]`, and `calls.hash` is `0`. Then `Promise.all` of 10 requests (h1): exactly 3 pass `expectWrong401` and exactly 7 pass `expectRefused(res, 60)`; `calls.verify` grew by 10 times `dummyOf(c)`; `calls.hash` is `0`.
  - In `login-layers-clear.test.ts`:
    - `TC-R1-72-30 a trusted device logs in with the other text during an account lock`: world with `telemetry: { memory }` as `login-trust-candidate.test.ts` makes it. `D1` is a jar that logged in with `M1` and `P1` at `w.at(-600)` from `IPA` (`TA1`). `D2` is an empty jar. `lock(c, w, M1)`. `w.at(1)`: `loginOn(c, D2, R1, P1, IPB)`: `expectWrong401`, "no session". `loginOn(c, D1, R1, P1, IPA)`: `200`, a session cookie, `trustOf(res)` is defined and is not `TA1`. `w.at(2)`: `loginOn(c, D2, R1, P1, IPB)`: `200`. `w.at(3)`: `loginFrom(c, M1, P1, IPC)` with no cookie: `expectRefused(res, 57)`. `w.at(4)`: `loginOn(c, D1, M1, P1, IPA)`: `200`. `eventsOf(c, 'login_lock_trusted')` has 2 lines, each with `accountId` `a1.id` and a `requestId`, with no key `ip`, and `c.logs.text` has no trust value of the test. The memory has `prb.login.trusted` with `{ group: 'candidate' }` and the sum `2`.
    - `TC-R1-72-31 a trust does not pass the hidden pair delay, and a hidden refusal does not count a trusted try`: `D1` with `TA1` (as above). `delay(c, w, M1, IPA)` with no cookie. `const fail = vi.spyOn(runtimeOf(c).loginTrust, 'fail')`. `w.at(1)`: `loginOn(c, D1, R1, P1, IPA)`, then `loginOn(c, D1, R1, P2, IPA)`: each `expectWrong401`, "no session", no `Set-Cookie` that starts with `__Host-prb_trust=`. `fail` was not called. `w.at(2)`: `loginOn(c, D1, R1, P1, IPB)`: `200` and `trustOf(res)` is defined.
    - `TC-R1-72-32 a right password clears both layers of its text, and not the other text`: from `IPA`. `T0`: 2 `wrongLogin(c, M1)` and 2 `wrongLogin(c, R1)`. `w.at(1)`: `loginFrom(c, M1, P1, IPA)`: `200`. `w.at(2)`: 4 `wrongLogin(c, M1)`: each `expectWrong401`; `loginFrom(c, M1, P1, IPA)`: `200`. `w.at(3)`: 3 `wrongLogin(c, R1)`: each `expectWrong401`; `loginFrom(c, R1, P1, IPA)`: `expectRefused(res, 60)`. After each `200`: `w.redis.exists(candidateKeys(w, H, IPA).pair)` is `0` and `w.redis.hget(candidateKeys(w, H, IPA).account, 'count')` is `null`, with `H` `` `account:${a1.id}` ``.
    - `TC-R1-72-34 the password change counts on the account subject only`: `K1` is `await w.login(c, M1, P1, IPA)`. From `IPA` at `T0`: 4 times `PUT /candidate/v1/account/password` with `K1` and `{ currentPassword: P2, newPassword: P3 }`: each `expectError(res, 422, 'current_password_wrong')`. `wrongLogin(c, R1, IPA)`: `expectWrong401`. `loginFrom(c, R1, P1, IPA)` and `loginFrom(c, M1, P1, IPA)`: `expectWrong401` and "no session". The change with `{ currentPassword: P1, newPassword: P3 }`: `expectRefused(res, 60)`, and the stored hash of `a1` did not change. `loginFrom(c, M1, P1, IPB)`: `200`.
    - `TC-R1-72-35 a refused request takes no try on a layer`: this is the permission test of §16 for this item. `const dumpOf = async () => (await w.dump()).split(/\n(?! )/).filter((block) => block.startsWith('login:lim:')).join('\n')`. For each request: `dumpOf()` is equal before and after, and `calls.verify` did not grow. (a) `c.send('put', '/candidate/v1/account/password', { body: { currentPassword: P2, newPassword: P3 }, ip: IPA })` with no cookie: `expectError(res, 401, 'unauthorized')`. (b) `c.send('post', SESSION, { body: { login: R1, password: P1 }, ip: IPA, origin: 'https://evil.example' })`: `expectError(res, 403, 'forbidden')`. (c) `c.send('post', SESSION, { body: { login: R1 }, ip: IPA })`: `expectError(res, 400, 'bad_request')`. (d) A second test `TC-R1-72-35 (d)` in a new world with `BOT_CHECK_IP_FREE: '1'` and `BOT_CHECK_DEVICE_FREE: '1000'`: 1 request of `IPA` (the set-up of `TC-R1-70-24`), then `loginFrom(c, R1, P1, IPA)` with no solution: `expectError(res, 428, 'bot_check_required')`.
    - `TC-R1-72-36 the visible subject of a text stays when an account gets the text`: no account has `'9876500003'`. `delay(c, w, '9876500003', IPA)`. `w.at(10)`: the registration of `A3` with the mobile `'9876500003'` and a new valid password `P5` from `IPC` (the 3 steps of the registration flow in `apps/api/test/account-flows.ts`; the world needs `w.startW()`). `w.at(11)`: `loginFrom(c, '9876500003', P5, IPA)`: `expectRefused(res, 49)`. `loginFrom(c, '9876500003', P5, IPB)`: `200`.
    - `TC-R1-72-37 the R1-46 keys of a running system are the hidden layer and the visible layer of an unknown text`: before `w.c()`: a store `createLoginLimit({ redis: w.redis, hmacKey: w.env.SESSION_HMAC_KEY, prefix: 'login:lim:', maxFailures: 5, delayBaseSeconds: 60, lockSeconds: 900, accountMaxFailures: 20, accountLockSeconds: 60, windowSeconds: 900, now: () => new Date(T0) })`; 5 `take(`` `account:${a1.id}` ``, IPA)` and 5 `take('login:9876500003', IPA)`. Then `w.c()`. `w.at(1)` from `IPA`: `loginFrom(c, M1, P1, IPA)` and `loginFrom(c, R1, P1, IPA)`: `expectWrong401` and "no session"; `loginFrom(c, '9876500003', P2, IPA)`: `expectRefused(res, 59)`; `loginFrom(c, M1, P1, IPB)`: `200`. `w.at(60)`: `loginFrom(c, M1, P1, IPA)`: `200`.
    - `TC-R1-72-38 the boundaries of the hidden layer` (4 tests `(a)` to `(d)`, each with a new world): (a) 4 `wrongLogin(c, M1, IPA)` at `T0`; `w.at(899)`: `wrongLogin(c, R1, IPA)`: `expectWrong401`; `w.at(900)`: `loginFrom(c, R1, P1, IPA)`: `expectWrong401` and "no session". (b) 4 `wrongLogin(c, M1, IPA)` at `T0`; `w.at(900)`: `wrongLogin(c, R1, IPA)`: `expectWrong401`; `w.at(901)`: `loginFrom(c, R1, P1, IPA)`: `200`. (c) At `T0`: `wrongLogin(c, M1, ipn(n))` for `n` 1 to 19 and `wrongLogin(c, R1, ipn(20))`: each `expectWrong401`; `w.at(1)`: `loginFrom(c, M1, P1, ipn(21))`: `expectWrong401` and "no session"; `w.at(60)`: `loginFrom(c, R1, P1, ipn(22))`: `200`. (d) At `T0`: `wrongLogin(c, M1, ipn(n))` for `n` 1 to 18 and `wrongLogin(c, R1, ipn(19))`; `w.at(1)`: `loginFrom(c, M1, P1, ipn(20))`: `200`.
  - In `login-layers-audit.test.ts` (a world with a memory telemetry handle where the test reads `METRICS`):
    - `TC-R1-72-40 a hidden refusal writes login_refused with the layer, and the audit row of a lock stays 1 for each account and scope`: this is the audit test of design §14 for Task 1. Keep `w.auditCounts()` and the row count of each table of `prb_central` (`tableCounts` of `login-lock-candidate-input.test.ts`). (a) `delay(c, w, M1, IPA)`: `w.auditEvents('account.login_locked')` has 1 row with `actor_role` `'candidate'`, `actor_id` `a1.id`, `object_type` `'candidate_account'`, `object_id` `a1.id`, `ip` `'203.0.113.7'`, `new_value` `{ scope: 'account_ip', seconds: 60 }`; `eventsOf(c, 'login_locked')` has 1 line with `loginMasked` `'98******01'`, `accountId` `a1.id`, `scope` `'account_ip'`, `seconds` `60`. (b) `w.at(1)`: 5 `wrongLogin(c, R1, IPA)`: each `expectWrong401`. `eventsOf(c, 'login_refused')` has 5 lines, each with `layer` `'account'`, `accountId` `a1.id`, `loginMasked` `'WBPRB26*******'`, and no key `ip`. `eventsOf(c, 'login_failed')` still has 5 lines (the 5 of (a)). `eventsOf(c, 'login_locked')` has 2 lines; the second has `scope` `'account_ip'`, `seconds` `60` and `loginMasked` `'WBPRB26*******'`. `w.auditEvents('account.login_locked')` still has 1 row. (c) `w.at(2)`: 5 `wrongLogin(c, '9876500003', IPB)`: 1 new row with `actor_role` `'anonymous'`, `actor_id` `null`, `object_id` `null`, and `JSON.stringify(row)` does not contain `'9876500003'`. The memory: `prb.login.failures` `{ group: 'candidate', step: 'password' }` sum `10`; `prb.login.locks` `{ group: 'candidate', scope: 'account_ip' }` sum `3`; `prb.login.refused` `{ group: 'candidate' }` sum `5`. `w.auditCounts()`: `event` grew by 2 and `change` did not grow. No table of `prb_central` other than `audit_event` got a row.
    - `TC-R1-72-41 1 text only gives the lines, the rows and the counts of R1-46`: (1) the steps of `TC-R1-46-33 (candidate)` (`login-lock-candidate-input.test.ts`): the 4 data points of that test (`failures` 25, `locks` `account_ip` 1 and `account` 1, `refused` 2), and `points` has length 4. (2) A second test `TC-R1-72-41 (lines)` with the steps of `TC-R1-46-21`: `eventsOf(c, 'login_locked').map((line) => line.seconds)` `toEqual([60, 120, 240, 480, 900, 900])`, and `w.auditEvents('account.login_locked')` has the 3 rows of that test.
    - `TC-R1-72-43 an error of the hidden take gives 500 and no password check`: (a) `const limit = runtimeOf(c).loginLimit; const real = limit.take.bind(limit); vi.spyOn(limit, 'take').mockImplementationOnce(real).mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'ETEST' }))`. `loginFrom(c, R1, P1, IPA)`: `expectError(res, 500, 'internal_error')`, `res.body` `toStrictEqual({ error: 'internal_error', requestId: expect.any(String) })`, no session cookie, no trust cookie, `calls.verify` is empty, `res.text` does not contain `boom`. `eventsOf(c, 'login_error')` has 1 line with `errorName` and `errorCode` `'ETEST'`, and with no key `message`, `stack`, `ip` or `loginMasked`. (b) The same request with no hook: `200`. (c) `await w.ra.stopServer()` (start it again in `finally`): `loginFrom(c, R1, P1, IPA)`: `expectError(res, 500, 'internal_error')` and `calls.verify` did not grow.
- [ ] **Step 3: Change the existing tests** (the section "Existing tests that change" has the old and the new value of each).
  - `account-lock.test.ts`: `TC-R1-06-52`, `TC-R1-06-55`, `TC-R1-06-56`.
  - `login-lock-candidate-input.test.ts`: `TC-R1-46-26` (a).
  - `password-reset.test.ts`: `TC-R1-06-73 (Redis error)`.
  - `login-lock-secrets.test.ts`: `TC-R1-46-32 (candidate)`.
  - `timing/login-timing.test.ts`: `TC-R1-06-51 (timing)`.
- [ ] **Step 4: Change the timing test file** `timing/login-lock-timing.test.ts`.
  - Move the body of the test into a function `run(pathNames, annotate)` of the file. `unlock` becomes: `unlockAll` of `` `account:${a1.id}` ``, `'login:9876500001'`, `'login:9876500003'` and `decoySubject(parseLogin('9876500003'))`, and, when path `'4'` runs, `unlockAll` of `` `login:${a2.registrationNo}` `` (not of the account subject of `A2`: its delay must stay).
  - `TC-R1-46-51 (timing)` keeps its name and its 4 paths, with the new `unlock`.
  - New: `TC-R1-72-51 (timing) the answer time of a hidden refusal does not show the account`: the 4 paths and path `'4'`: `login(a2.registrationNo, P3, IPB)` with the expected status `401`. 5 warm-up rounds, then 30 rounds. `Math.abs(medianOf('4') - medianOf('1'))` is less than `20` (`MEDIAN_LIMIT_MS`), and the 3 limits of `TC-R1-46-51` stay. `annotate` reports the 5 medians.
- [ ] **Step 5: Run and see the tests fail.**
  - `corepack pnpm --filter api exec vitest run test/login-layers-store.test.ts test/login-layers-candidate.test.ts test/login-layers-clear.test.ts test/login-layers-audit.test.ts test/account-lock.test.ts test/login-lock-candidate-input.test.ts test/password-reset.test.ts test/login-lock-secrets.test.ts`
  - `corepack pnpm --filter api exec vitest run --config vitest.timing.config.ts test/timing/login-timing.test.ts test/timing/login-lock-timing.test.ts`
  - Expected: FAIL. `login-layers-store.test.ts`: `loginSubjects` and `takeLayers` are not exported. `TC-R1-72-20` run 1, `-21`, `-22`, `-23`, `-25` (a), `-30`, `-31`, `-34`, `-37`, `-38`, `-50`: the request with the other text gets `429`, not `401`. `TC-R1-72-28`: 2 keys `login:lim:*`, not 4. `TC-R1-72-40`: no line `login_refused` with `layer`. `TC-R1-72-43` (a): `200`, not `500`. `TC-R1-06-51`: 2 counters, not 4. `TC-R1-72-51`: path 4 gets `429`. Tests that can pass at once: `TC-R1-72-29`, `-35`, `-36` (the `429` part), `-41`, `-43` (c), `-25` (b) and (c), `TC-R1-46-32` (the new forbidden text). Write them in the commit message and do the check of "Test conventions" for them after Step 6.
  - Commit: `git commit -m "test(red): TC-R1-72-01 to TC-R1-72-06, TC-R1-72-20 to TC-R1-72-32, TC-R1-72-34 to TC-R1-72-38, TC-R1-72-40, TC-R1-72-41, TC-R1-72-43, TC-R1-72-50, TC-R1-72-51; changed TC-R1-06-51, -52, -55, -56, -73, TC-R1-46-26, -32, -51"`
- [ ] **Step 6: Write the code**: the 6 functions of `login-attempts.store.ts`, then the 7 changes of `LoginService.check`.
- [ ] **Step 7: Run** the 2 commands of Step 5, then `corepack pnpm --filter api exec vitest run test/account-login.test.ts test/account-login-bot-check.test.ts test/account-session.test.ts test/login-lock-candidate.test.ts test/login-trust-candidate.test.ts test/login-trust-candidate-edge.test.ts test/login-trust-candidate-revoke.test.ts test/login-trust-secrets.test.ts test/password-change.test.ts test/login-limit-store.test.ts`. Expected: PASS. Then `corepack pnpm --filter api exec vitest run test/login-lock-candidate-password.test.ts`. Expected: only `TC-R1-46-30` fails (`429` at the login after the reset); Task 2 repairs it. If another existing test fails, read "Existing tests that change", row "Found at the run".
- [ ] **Step 8: Commit.** `git commit -m "fix(api): the login limit does not link the mobile number and the registration number (R1-72)"`

### Task 2: The password reset clears 3 subjects

**Files:**

- Modify: `apps/api/src/account/password-reset/password-reset.service.ts`
- Test: `apps/api/test/login-layers-reset.test.ts`

**Interfaces:**

- Consumes: `accountSubjects(account)` (Task 1); `LoginLimit.lockActive(subject: string): Promise<boolean>`; `LoginLimit.unlockAll(subject: string): Promise<boolean>`; `withAudit(db, unlockContext, () => Promise.resolve())`.
- `PasswordResetService.afterReset(account, ip, requestId, unlockContext)` keeps its signature. Its step "the clear of the login limit" becomes:

```ts
await step(async () => {
  const subjects = accountSubjects(account);
  // Each of the 3 subjects is read. 1 audit row when a delay or a lock of one of them is active.
  let active = false;
  for (const subject of subjects) {
    if (await loginLimit.lockActive(subject)) active = true;
  }
  if (active) await withAudit(db, unlockContext, () => Promise.resolve());
  for (const subject of subjects) await loginLimit.unlockAll(subject);
});
```

- The import `accountSubject` of the file becomes `accountSubjects`. The comment at the top of the file says: the reset clears the account subject and the 2 text subjects.

- [ ] **Step 1: Write the failing tests** in `login-layers-reset.test.ts` (world with `w.startW()`; the reset is `resetOn(c, w, jar(), login, '9876500001', P4, IPC)` of `login-trust-world.ts`; `P4` of `account-world.ts`).
  - `TC-R1-72-33 the password reset clears the account subject and the 2 text subjects`: this is the audit test of design §14 and the test of legacy problem 6 (a reset needs the OTP) for Task 2. Given for (a) and (b): `A1` and `A2`; at `T0`: `delay(c, w, R1, IPA)`; `lock(c, w, M1)`; 5 `loginFrom(c, M2, P3, IPA)`. Keep `w.auditCounts()`.
    - (a) `w.at(10)`: the reset with the login `'9876500001'`: the third answer is `204`. `w.at(11)`: `loginFrom(c, R1, P4, IPA)`: `200`. `loginFrom(c, M1, P4, IPB)`: `200`. `loginFrom(c, M2, P2, IPA)`: `429`. `w.auditEvents('account.login_unlock')` has exactly 1 row: `actor_role` `'anonymous'`, `actor_id` `null`, `object_type` `'candidate_account'`, `object_id` `a1.id`, `ip` `'203.0.113.9'`, `new_value` `{ by: 'password_reset' }`, and `request_id` of the row `account.password_reset`.
    - (b) A second test `TC-R1-72-33 (b)` in a new world: the reset with the login `'WBPRB26R0000001'`, then the same 3 logins and the same row.
    - (c) A third test `TC-R1-72-33 (c) a reset with no delay clears the counts and writes no unlock row` in a new world: at `T0` from `IPA`: 2 `wrongLogin(c, R1)` and 2 `wrongLogin(c, M1)` ("Test-case edits" point 3). `w.at(10)`: the reset. `w.at(11)` from `IPA`: 4 `wrongLogin(c, M1)`: each `expectWrong401`; `loginFrom(c, M1, P4, IPA)`: `200`; 4 `wrongLogin(c, R1)`: each `expectWrong401`; `loginFrom(c, R1, P4, IPA)`: `200`. `w.auditEvents('account.login_unlock')` is `[]`.
    - (d) A fourth test `TC-R1-72-33 (d) a delay of a text subject only writes the unlock row`: a new world; `delay(c, w, R1, IPA)`; `loginFrom(c, M1, P1, IPB)`: `200` (it clears the account count of `H`; the pair delay of `H` at `IPA` stays). `w.redis.del(candidateKeys(w, `` `account:${a1.id}` ``, IPA).account)` (the test removes the hidden record, so only the text subject has a delay). `w.at(10)`: the reset. `w.auditEvents('account.login_unlock')` has 1 row. `w.at(11)`: `loginFrom(c, R1, P4, IPA)`: `200`.
  - `TC-R1-72-42 no IP address and no login text in a log line of the limit, an audit value, a metric or Redis`: a world with `LOG_LEVEL: 'debug'` and a memory telemetry handle (the shape of `login-lock-secrets.test.ts`). Run, each in the same world at later clock values and with new addresses where a step needs a clean counter: the steps of `TC-R1-72-20` (run 1), `-23` (run 1), `-26` (a), `-30`, `-33` (a) and `-40`. Then:
    - each line of `records(c)` with the event `login_locked`, `login_refused`, `login_lock_trusted` or `login_error` has no key `ip`, and its JSON text contains none of `IPA`, `IPB`, `IPC`, `ipn(1)` to `ipn(41)`, `'9876500001'`, `'9876500002'`, `'9876500003'`, `'WBPRB26R0000001'`, `'WBPRB26R0000009'`, `a2.registrationNo`; at least 1 line of `login_locked`, `login_refused` and `login_lock_trusted` is there;
    - `JSON.stringify([row.old_value, row.new_value])` of each `audit_event` row contains no IP address of the run and no login text;
    - each attribute key of each data point `prb.login.*` is in `['group', 'step', 'scope']`;
    - the blocks of `w.dump()` that start with `login:lim:` contain none of the login texts, `a1.id`, `a2.id`, `'account:'`, `'decoy'` or an IP address of the run, and do not match `/login:(?!lim:)/`; each key of `w.keys('login:lim:*')` matches `/^login:lim:[apm]:[0-9a-f]{64}$/`.
- [ ] **Step 2: Run** `corepack pnpm --filter api exec vitest run test/login-layers-reset.test.ts test/login-lock-candidate-password.test.ts`. Expected: FAIL. `TC-R1-72-33` (a) and (b): `loginFrom(c, R1, P4, IPA)` gets `429` (the delay of `login:WBPRB26R0000001` stays), and `M1` from `IPB` gets `429` (the lock of `login:9876500001` stays). (c): the 3rd wrong login of each text sets its delay, so the login with `P4` gets `429`. (d): no unlock row. `TC-R1-46-30` is red from Task 1. `TC-R1-72-42` can pass at once except its step of `-33` (a): record it. Commit: `git commit -m "test(red): TC-R1-72-33, TC-R1-72-42"`.
- [ ] **Step 3: Write the code** of `afterReset`.
- [ ] **Step 4: Run** the command of Step 2, then all tests of the package: `corepack pnpm --filter api exec vitest run`. Expected: PASS, no skipped test.
- [ ] **Step 5: Commit.** `git commit -m "fix(api): the password reset clears the login limit of the account and of its 2 login texts (R1-72)"`

### Task 3: Settings guard, documents, portal e2e, then the item gate

**Files:**

- Modify: `README.md`, `ROADMAP.md`, `docs/superpowers/plans/items/R1-72-login-subject-link.test-cases.md`, `docs/superpowers/plans/items/R1-46-login-lock.test-cases.md`, `docs/superpowers/plans/items/R1-06-candidate-accounts.test-cases.md`
- Test: `apps/api/test/login-limit-config.test.ts` (1 new test), `apps/api/test/login-layers-docs.test.ts` (new), `apps/portal/e2e/account/log-in-lock.spec.ts` (1 new test)

**Interfaces:**

- Consumes: `loadApiConfig` and the function of `login-limit-config.test.ts` that makes `S1`; `contextWithIp`, `logInStatus`, `retryAfterOf`, `summary` of `apps/portal/e2e/account/flows.ts`; `record` of `recorder.ts`; `A1`, `ORIGIN` of `../profile/world`; the constants `WRONG` and `LOGIN_FAILED` and the function `waitEn` of `log-in-lock.spec.ts`.
- The e2e stack does not change. The hidden delay of `TC-R1-72-60` comes from the product only: the 5 wrong log-ins with the mobile number from `203.0.113.7` set the pair delay of the account subject for that address. The test needs no test hook and no direct Redis write.

- [ ] **Step 1: Write the guard test** `TC-R1-72-10 no setting turns off a layer of the login limit` in `login-limit-config.test.ts`. `loadApiConfig(S1)` loads. `Object.keys(loadApiConfig(S1).candidate).sort()` is `toEqual` to a literal list in the test: write the list from the result on `main` (run the expression 1 time before Task 1 and copy the names; the list has no new name). The source text of `apps/api/src/config.ts` has no setting name that matches `/LAYER|DECOY|HIDDEN|VISIBLE|SUBJECT/`. With `NODE_ENV` `'development'` and `'test'`, the key list is the same list. The test passes at once (the item adds no setting). Do the check of "Test conventions": add a setting `LOGIN_HIDDEN_LAYER` to the schema for a moment, see the test fail, remove it.
- [ ] **Step 2: Write the failing docs test** `TC-R1-72-11 the README has the 2 layers of the login limit, the 401 of a hidden refusal, the clears and the deployment note` in `login-layers-docs.test.ts` (the shape of `login-lock-docs.test.ts`). `text` is `README.md` with each run of white space as 1 space.
  - `text` does not contain `Its subject is 1 account (with the mobile number or the registration number)`.
  - `text` contains each of: `Each login text (the mobile number, the registration number, or a text with no account) has its own subject`; `hidden counter`; `the answer of a wrong password`; `with no password check`; `A right password clears both layers`; `clears the account and its 2 login texts`; `` `decoy:<text>` ``; `` `login_refused` `` in a table row that also contains `` `layer` ``.
  - The paragraph that starts with `**Deployment of R1-72.**` contains `No migration`, `` `401` `` and `900 s`.
  - The table rows that start with `` | `login:lim:a:<h>` `` and `` | `login:lim:p:<h>` `` contain, between them, `` `login:<text>` ``, `` `account:<account ID>` `` and `` `decoy:<text>` ``.
  - Added at the run: the ROADMAP row R1-72 is `` `review` `` (or `` `done` ``), has the link of the item plan, and its PR cell is empty or has the link `[#<n>](https://github.com/GhochangFu/prb-portal/pull/<n>)`. Thus the test passes before the lead agent adds the PR link.
- [ ] **Step 3: Write the e2e test** `TC-R1-72-60 a wrong-login message, not the wait message, for the other login text during a hidden delay` in `log-in-lock.spec.ts` (`test.setTimeout(90_000)`). `world.seedAccount(A1)`; the registration number of `A1` is `'WBPRB26R0000001'` (use the value that `seedAccount` gives when it gives one). Context `X` is `contextWithIp(browser, '203.0.113.7')` with `record(x)` (`REC`) and `rec.addSecret(A1.password)`. On `/log-in` in `X`: 5 times `logInStatus(pageX, A1.mobile, WRONG)` is `401`. Then `logInStatus(pageX, 'WBPRB26R0000001', A1.password)` is `401` (`logInStatus` waits for the solved request when the page asks for the bot check); `summary(pageX)` contains `LOGIN_FAILED`; the main text does not contain `Too many wrong tries`; `toHaveURL(ORIGIN + '/log-in')`. Then `logInStatus(pageX, A1.mobile, A1.password)` is `429`; `summary(pageX)` contains `` `Too many wrong tries. Try again in ${waitEn(seconds)}.` `` with `seconds` from `retryAfterOf(pageX)` (45 to 60). Context `Y` is `contextWithIp(browser, '203.0.113.8')`: `logInStatus(pageY, 'WBPRB26R0000001', A1.password)` is `200` and `toHaveURL(ORIGIN + '/profile')`. `await rec.expectNoLeak(await accounts.logs())`. Web-first assertions only, no fixed wait. Close each context in `finally`.
- [ ] **Step 4: Run.**
  - `corepack pnpm --filter api exec vitest run test/login-limit-config.test.ts test/login-layers-docs.test.ts`. Expected: `TC-R1-72-11` FAILS (the README has the old sentence); `TC-R1-72-10` passes.
  - `corepack pnpm --filter portal exec playwright test e2e/account/log-in-lock.spec.ts`. Expected on a branch with Tasks 1 and 2: `TC-R1-72-60` passes at once. Do the check of "Test conventions": in `login.service.ts`, make the hidden refusal throw the `429` for a moment, see `TC-R1-72-60` fail (the page shows the wait message), and put the `401` back.
  - Commit: `git commit -m "test(red): TC-R1-72-10, TC-R1-72-11, TC-R1-72-60"` (the message names the 2 tests that pass at once and the check).
- [ ] **Step 5: Write the documents**, in Simplified Technical English.
  - `README.md`, the section on the login limit of the candidates (near line 1335):
    - Replace the first paragraph. New text: the limit has 2 layers. Each login text (the mobile number, the registration number, or a text with no account) has its own subject; its pair delay and its account lock give `429` with `Retry-After`. The account also has a hidden counter of the tries of both texts (for a text with no account: a decoy counter of the text, so the Redis work is the same). When only the hidden counter refuses, the login gets `401`, the answer of a wrong password, with no password check, no session and 1 verify of the dummy hash. Thus the answer does not show that 2 login texts are 1 account. The total of password checks of 1 account stays at the R1-46 limits.
    - In the paragraph on the window and the clears: "A right password clears both layers of its login text (not the counters of the other login text)"; "A password reset clears the account and its 2 login texts and writes 1 audit row `account.login_unlock` when a delay or a lock of one of them was there"; the password change uses only the counters of the account, and its `429` stays (the caller has a session).
    - The audit sentence: the first new delay or lock of an account (or of a login text with no account) and a scope in a window writes the row.
    - Add the paragraph `**Deployment of R1-72.**`: No migration. The existing keys of `account:<account ID>` stay valid as the hidden layer, and the existing keys of `login:<text>` of a text with no account are the visible layer. The decoy keys and the keys of the texts of the accounts start empty. A delay or a lock of an account that is active at the deployment gives `401` (not `429`) to both login texts until its end (at most 900 s). After a rollback, the old code does not read the new keys; they end by their TTL (at most 1860 s).
    - The "Trusted devices" text: a valid trust passes the account lock of both layers, not a pair delay.
    - The table of Redis keys (rows `login:lim:a:<h>` and `login:lim:p:<h>`): the subject is `login:<text>` (each login text), `account:<account ID>` (the hidden layer), or `decoy:<text>` (the hidden layer of a text with no account).
    - The table of audit actions, row `account.login_locked`: "at most 1 row for each account (or login text with no account) and scope in a window".
    - The table of log lines, row `login_refused`: fields `accountId` (when known), `loginMasked`, `layer` (`login` or `account`; absent for the password change), `requestId` (no `ip`); "`429` (`layer` `login`), or `401` with no password check (`layer` `account`)".
  - The test-case files: the edits of "Test-case edits".
  - `ROADMAP.md`: the row R1-72 gets the state `review`, the link `[item plan](docs/superpowers/plans/items/R1-72-login-subject-link.md)` and the pull request link (the lead agent gives the number). The note "R1-46 follow-ups" gets "(in review)" at R1-72. The row R1-71 is the work of the R1-71 plan: merge the 2 edits of the table with care.
- [ ] **Step 6: Run** `corepack pnpm --filter api exec vitest run test/login-layers-docs.test.ts test/login-lock-docs.test.ts test/login-trust-docs.test.ts`. Expected: PASS (`TC-R1-46-12` and `TC-R1-70-11` do not read the old sentence; they need no change).
- [ ] **Step 7: Run the gates of the branch:** `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm format:check`, `corepack pnpm --filter api exec vitest run --coverage`, `corepack pnpm --filter api exec vitest run --config vitest.timing.config.ts`, `corepack pnpm --filter portal exec playwright test e2e/account/log-in-lock.spec.ts e2e/account/log-in-trust.spec.ts e2e/account/log-in.spec.ts --repeat-each=2`. Expected: PASS, no skipped test, and the line coverage of `apps/api` is 80 % or more.
- [ ] **Step 8: Commit.** `git commit -m "docs: the 2 layers of the login limit (R1-72)"`
- [ ] **Step 9: Item gate and pull request** (lead agent): `.claude/workflows/item-gate.js` until `passed: true`; then the pull request (1 pull request with R1-71) with the owner questions of "Points for the lead and the owner" in its body. The pull request body says the deployment note. Do not merge.

---

## Existing tests that change

| File and test                                                                                                          | Old                                                                                                                 | New                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account-lock.test.ts`, `TC-R1-06-52`                                                                                  | At `T0+99`: `expectLocked(await loginOf(c, '9876500001', P1), 1)`                                                   | `expectError(res, 401, 'unauthorized')`, no `retry-after` header and no session cookie (the 5 tries of 2 texts set the hidden delay). `calls.verify` stays `6`. `T0+100`: `200`. The 1 log line `login_locked` and the 1 audit row do not change.                   |
| `account-lock.test.ts`, `TC-R1-06-55`                                                                                  | `expectLocked(await loginOf(c, 'WBPRB26R0000001', P1), DELAY_SECONDS)`; 1 key `login:lim:a:`, 1 `p:`                | `expectError(res, 401, 'unauthorized')`. 3 keys `login:lim:a:` and 3 keys `login:lim:p:` (`login:9876500001`, `login:WBPRB26R0000001` and the account). The audit count (`event + 1`) and the other checks do not change.                                           |
| `account-lock.test.ts`, `TC-R1-06-56`                                                                                  | `expect(await resetCounters(w)).toBe(1)` (2 places)                                                                 | `toBe(2)` (the text subject and the account subject). The comment says 2 counters.                                                                                                                                                                                  |
| `login-lock-candidate-input.test.ts`, `TC-R1-46-26` (a)                                                                | `expectError(await loginFrom(c, 'WBPRB26R0000001', P1, IPA), 429, 'too_many_requests')`                             | `expectError(res, 401, 'unauthorized')` and no `retry-after` header. The comment: the spellings of 1 text are 1 subject; the mobile number and the registration number are 2 subjects. The test name becomes `... the spellings of 1 login text are 1 subject ...`. |
| `password-reset.test.ts`, `TC-R1-06-73 (Redis error)`                                                                  | `expect(await w.keys('login:lim:a:*')).toHaveLength(1)`                                                             | `toHaveLength(2)`. Found by the planner; it is not in the list of the test-case file.                                                                                                                                                                               |
| `login-lock-secrets.test.ts`, `TC-R1-46-32 (candidate)`                                                                | The forbidden list of `expectPlainRedis`                                                                            | The list also has `'decoy'` and `'account:'`, and the Redis text does not match `/login:(?!lim:)/`. The steps do not change.                                                                                                                                        |
| `timing/login-timing.test.ts`, `TC-R1-06-51 (timing)`                                                                  | `counters: 2`                                                                                                       | `counters: 4` (2 for each layer), for the known and for the unknown text. The comment says 4.                                                                                                                                                                       |
| `timing/login-lock-timing.test.ts`, `TC-R1-46-51 (timing)`                                                             | `unlock` clears `account:<A1>` and `login:9876500003`                                                               | `unlock` also clears `login:9876500001` and the decoy subject of `9876500003` (Task 1 Step 4).                                                                                                                                                                      |
| Found at the run (Task 1 Step 7, Task 2 Step 4)                                                                        | A test that expects `429` for the other text of an account, or a count of keys `login:lim:*`                        | Change it by the rules of this plan, and add a row here. A change that is found only after the code commit is committed as `test:` with the reason in the message.                                                                                                  |
| Found at the run: `login-layers-store.test.ts`, `TC-R1-72-05` (d)                                                      | `retryAfterSeconds` 59                                                                                              | `retryAfterSeconds` 60: the trusted take (c) at `T0+1` counts and sets a new account lock of the visible subject (R1-70: a trusted take can set a new lock). Commit `test:` after the green run of Task 1.                                                          |
| Found at the run: `login-lock-secrets.test.ts`, `TC-R1-46-32 (candidate)`; `login-layers-reset.test.ts`, `TC-R1-72-42` | The check `/login:(?!lim:)/` on the full dump                                                                       | The check reads only the dump blocks that start with `login:lim:`: the bot keys `bot:dev:login:*` match `/login:(?!lim:)/`.                                                                                                                                         |
| Found at the run: `password-change.test.ts`, `TC-R1-06-76`                                                             | After the delay of the password change: `expectError(await loginOf(c, '9876500001', P1), 429, 'too_many_requests')` | `expectError(res, 401, 'unauthorized')` and no `retry-after` header: the password change counts on the account subject only (the hidden layer).                                                                                                                     |
| Found at the run: `account-login-bot-check.test.ts`, `TC-R1-06-102` (a)                                                | 2 limit counters, each with the count 1                                                                             | 4 limit counters (2 for each layer), each with the count 1. Commit `test:` after the green run of Task 1.                                                                                                                                                           |
| Found at the run: `password-reset.test.ts`, `TC-R1-06-73`                                                              | —                                                                                                                   | Red between the code commits of Task 1 and Task 2 (the reset does not clear the text subject yet), as `TC-R1-46-30`. No change of the test.                                                                                                                         |

The planner read these tests and expects no change: `TC-R1-46-20` to `-25`, `-27`, `-28`, `-31`, `-33`, `-34`, `-50` and `-73` (1 text for each account: the 2 layers have equal counts, the merge gives 1 lock for each scope, and the audit mark is the mark of the account subject as before); `TC-R1-46-29` (the password change and 1 login text); `TC-R1-06-53`, `-54`, `-76` and `-115`; `TC-R1-70-21` to `-29`; the tests that read `candidateKeys(w, 'account:<id>', ip)`; `TC-R1-46-12` and `TC-R1-70-11` (they do not read the old README sentence); all staff tests. `TC-R1-46-30` is red between Task 1 and Task 2 and passes again with no change of the test.

## Test-case edits

Task 3 Step 5 writes these edits into the test-case files. No edit changes a rule of the lead design.

1. **Names (R1-72 file, notes and `TC-R1-72-01` to `-06`).** `takeLayers(visible, hidden, ip, options)` is `takeLayers(limit, { visible, hidden }, ip, options)`. A refusal by `account` has the field `locks` (the new locks of the visible take): `{ allowed: false, refusedBy: 'account', locks }`.
2. **The forbidden text `login:` (`TC-R1-72-06`, `-42`).** Each key name starts with `login:lim:`. The check is: no text `login:` that is not followed by `lim:`.
3. **`TC-R1-72-33` (c).** "3 wrong logins of `R1` and 3 of `M1`" are 6 tries of the account subject: the 5th sets the hidden delay, and rule 5 then writes the row `account.login_unlock`. The case becomes "2 wrong logins of `R1` and 2 of `M1`" (4 tries of the account subject, no delay), and "without the clear, the 3rd wrong login of each text is its 5th try". The plan adds part (d) for a delay of a text subject only.
4. **Reading 3.** The `seconds` of a merged lock is the longer value (as the file says). The audit mark is the mark of the hidden subject (as the file says). Add: with 2 API processes, the 2 takes of 2 requests can come in another order, and a lock of 1 text can then give 2 log lines and 2 counts (1 for each layer); the audit row stays 1.
5. **`TC-R1-72-51`.** It is a second test in `login-lock-timing.test.ts`; `TC-R1-46-51` keeps its 4 paths.
6. **R1-46 file.** `TC-R1-46-26` (a), `TC-R1-46-32` and `TC-R1-46-51`: the new text of the section "Changed existing test cases" of the R1-72 file.
7. **R1-06 file.** `TC-R1-06-51`, `-52`, `-55` (3 keys `login:lim:a:` and 3 keys `login:lim:p:`), `-56`, and `TC-R1-06-73` (2 account keys after 5 wrong logins of 1 text).
8. **`TC-R1-46-12` and `TC-R1-70-11`.** No change: the 2 tests do not read the sentence.

## Points for the lead and the owner

Open questions for the owner (for the pull request body, 1 for each point, the recommendation first):

1. **The answer to the owner of the account during a hidden delay or lock.** The owner who types the right password with the other login text gets "wrong login or password" (`401`) until the hidden delay or lock ends (60 s for the account lock; 60 s to 900 s for a delay of 1 IP address). (a) Keep the `401` with the text of R1-44 (recommended, planned: no link, no change of a page). (b) A later UX item changes the portal text of each login `401` to a text that also names "too many tries". A `429` only for a right password is not an option: it shows that the password is right.
2. **A right password and the other text.** (a) The login clears only the layers that it used (recommended, planned: `TC-R1-72-30`, `-32`). (b) It also clears the visible counters of the other text of the account.
3. **The merge of the locks.** (a) 1 log line and 1 metric count for each scope in 1 request, so the R1-46 numbers stay (recommended, planned). (b) 1 for each layer.
4. **The field `ip` of the R1-06 log lines `login_failed` and `login_succeeded`.** They are not lines of the limit. (a) Keep them in this item (planned; the audit rows also have the IP address). (b) Remove `ip` from them now: 1 more test case and 2 changed lines of `login.service.ts`. Recommended when the owner wants "no IP address in a log line" for all login lines.
5. **The deployment.** A delay or a lock that is active at the deployment gives `401` (not `429`) for at most 900 s. Recommended: accept, and say it in the pull request.
6. **The names.** The decoy subject `decoy:<text>`, the log field `layer`, and no line `login_failed` and no count of `prb.login.failures` for a hidden refusal. Recommended: accept.

Points for the lead:

7. **The audit mark (decision P5) is not the rule of the lead design for a lock of the visible layer only.** The lead design says: such a lock keeps its own subject for the audit mark. This plan uses the hidden subject for each mark, because `TC-R1-72-27` ("exactly 1 new row") and `TC-R1-72-40` (b) ("no new row") need it, and because the owner ruled "at most 1 row for each subject, scope and window" on 2026-12-16. With the rule of the lead design: `recordLocks` gets the subject of each lock (`mergeLocks` keeps it), `TC-R1-72-40` (b) expects 1 new row with the actor `u1`, `TC-R1-72-27` expects 2 or 3 new rows (the number is not fixed), and 1 account can get 3 rows for each scope in a window. The change is about 10 lines. The lead decides.
8. **The merge takes the longer `seconds`** (reading 3), not always the value of the hidden layer. The 2 values differ only when the visible count of a text is higher than the count of the account subject (after a right password with the other text). No test case shows the difference.
9. **The task split.** The changed existing tests and the timing tests are in the red commit of Task 1, not in Task 3: the delivery rule and the test-case file want a changed test red before the code. Task 3 has the settings guard, the documents and the e2e test.
10. **`TC-R1-46-30` is red between Task 1 and Task 2.** The reset must clear the text subject. The 2 tasks go into the branch together.
11. **An error between the 2 takes.** When the hidden take throws, the visible try stays counted and its new locks get no log line and no audit row (the lock itself is in Redis). The answer is `500`. The planner accepts this limit: a repair needs an error type that carries the locks.
12. **2 takes are not 1 script.** With 1 API process and 1 Redis connection, the hidden takes have the order of the visible takes, so the R1-46 tests with tries at the same time (`TC-R1-06-54`) keep 1 log line for each lock. With 2 processes, see "Test-case edits" point 4. If `TC-R1-06-54` is not stable, tell the lead: the repair is 1 Lua script for the 2 layers, which the lead design excludes.
13. **A change of the mobile number.** The visible subject of the old number stays as the subject of a text with no account, and the visible subject of the new number keeps its old counts. The contact change does not clear them. No test case asks for it.
14. **CI time.** The item adds 6 test files to `test (apps)` and 1 timing test (about 150 logins). `TC-R1-72-27` makes 20 worlds; `TC-R1-72-03` runs 2 loops of 3601 steps against Redis. Report the job time in the pull request.

## Design conflicts

None. Design §16 has no rule for the subjects of the login limit, and no decision of §14 or §16 changes: each endpoint still checks the login and the permission on the server, no setting and no path skips a layer, no secret is in a table, a log line or a key name, and each audit row of the limit stays.
