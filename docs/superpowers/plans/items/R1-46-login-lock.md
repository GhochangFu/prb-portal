# R1-46 Login lock per account and IP address, with a growing delay: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each implementer follows superpowers:test-driven-development (`docs/process/delivery.md` §2 step 4).

**Goal:** A person who knows a staff e-mail address or a candidate mobile number cannot keep that account locked from the internet. The login of the candidates and step 1 of the staff login get 2 counters for each login subject: a counter for the subject and the IP address with a growing delay, and a counter for the subject from all IP addresses with a short fixed lock. A super admin can see and clear the lock of a staff account.

**Architecture:** One shared Redis module `apps/api/src/common/login-limit/` holds the delay formula, the Lua scripts, the store and the metric counters. The candidate runtime and the staff runtime each make 1 store with their own key prefix, HMAC key and settings. The login services, the change-password services, the candidate password reset and the staff management service call the store. The second-factor lock of the staff login keeps its store (`apps/api/src/staff/session/attempts.store.ts`) and gets 2 new read and clear functions. No migration: the audit actions are text, and the lock state is only in Redis.

**Tech Stack:** TypeScript, NestJS, ioredis (Lua scripts with `defineCommand`), Kysely and `withAudit` of `@prb/audit`, Zod settings, the meter of `@prb/telemetry`, Vitest with real PostgreSQL and Redis (`@prb/testing`, `@prb/test-world`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §16 (security) and §14 (audit log). Requirement: `ROADMAP.md` row R1-46, the R1-07 plan answer Q15, and the lead brief of R1-46 (decisions D1 to D9). Test cases: `docs/superpowers/plans/items/R1-46-login-lock.test-cases.md` (43 cases, and the section "Changed existing test cases").

**Lead rulings (2026-12-15):** the proposals 1 to 5 of the test designer are accepted (a refused request is not a take; the 20th take sets the first account lock; the setting bounds; the meaning of `loginLock`; the unlock gives `204` with `new_value` `{"by":"unlock"}`, and a failed audit write gives `500` and the lock stays). Proposal 6 (a test header `X-Test-Client-Ip`) is refused: see Task 15, Task 16 and "Points for the lead and the owner" point 1.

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

- Do not change `.github/workflows/ci.yml`, an existing migration, or an existing i18n key in `packages/ui/i18n`. This item adds no i18n key: the portal text `account.error.loginLocked` and the console text of `tooManyTriesMessage` are used as they are.
- No migration. The central migration number `0014` stays free.
- Never log a candidate value, a password, an OTP, a code or a token. The new and the changed log lines (`login_locked`, `login_refused`, `staff_login_locked`, `staff_login_refused`, `staff_login_unlock`) have no IP address and no full login text.
- Redis holds only keyed hashes (HMAC-SHA256) of a subject and of an IP limit key. No login text, no IP address and no account ID is in a key name or a value.
- No metric attribute has a login text, an IP address or an account ID. The only attribute keys are `group`, `step` and `scope`.
- Each number of the lock rules is a setting. The code has no fixed 5, 20, 60 or 900.
- No test-only code path in the API.
- TDD: for each task, the `test(red)` commit comes before the code commit. The name of each test starts with its test case ID. A change of an existing test is also committed red first.
- Run the commands from the repository root `/home/user/prb-portal`.

## Review Focus

No Review Focus line of the build plan names R1-46. Review Focus 5 (owner R1-05) has the rule "the response does not show whether an account exists". This plan pins that rule for the login with these test steps:

- Task 6 Step 1: `TC-R1-46-24` and `TC-R1-46-25` (the same `401` and the same `429` for a known and an unknown login, 1 verify each).
- Task 9 Step 1: `TC-R1-46-42` (the same for staff step 1).
- Task 7 Step 1 and Task 9 Step 1: `TC-R1-46-50` (each path runs exactly 1 verify).
- Task 14 Step 1: `TC-R1-46-51` (the medians of the answer times).

## Decisions of the planner

These decisions fill the gaps of the brief. Each one is also in "Points for the lead and the owner" when it needs a ruling.

- **P1. Names.** Module directory `apps/api/src/common/login-limit/`. Files: `delay.ts`, `login-limit.scripts.ts`, `login-limit.store.ts`, `login-metrics.ts`. Key prefixes: `login:lim:` (candidates) and `staff:lim:` (staff).
- **P2. Keys.** For a prefix `<p>`, a subject `s` and an IP address `ip`:
  - account key `<p>a:<hex HMAC-SHA256(hmacKey, "login-limit:account:" + s)>`;
  - pair key `<p>p:<hex HMAC-SHA256(hmacKey, "login-limit:pair:" + JSON.stringify([s, ipLimitKey(ip)]))>`;
  - claim key `<p>u:<hex HMAC-SHA256(hmacKey, "login-limit:unlock:" + s)>`.

  `ipLimitKey` is the function of `@prb/notify` (`packages/notify/src/ip.ts`): `ipLimitKey(ip: string): string`.

- **P3. Fields.** Account hash: `count`, `lastAt`, `lockedUntil`, `pairUntil`, `epoch`. Pair hash: `count`, `lastAt`, `delayedUntil`, `epoch`. All times are epoch milliseconds of the service clock. `pairUntil` is the latest end of a pair delay of the subject. It lets the candidate password reset know that a pair delay of another IP address is active, without a key scan.
- **P4. The epoch.** `unlockAll` adds 1 to `epoch` of the account hash. A pair hash whose `epoch` is not equal to the `epoch` of the account hash (no field is `0`) is empty. Each write of a pair key also writes the account key in the same script, and all keys get the same TTL at each write. Thus the account key never ends before a pair key of its subject, and the epoch is not lost while a pair key lives.
- **P5. TTL.** `ttlSeconds = windowSeconds + max(lockSeconds, accountLockSeconds) + 60`. With the defaults: 1860 s.
- **P6. A try counts at the take.** The store has no `fail` function. A take that sets a delay or a lock reports it. The service records the reported locks (1 audit row, 1 log line and 1 metric count for each) on each path that does not end in `succeed`: the wrong password, and an error after the take. A right password calls `succeed`, which removes the delay, and records nothing.
- **P7. The order of the staff unlock.** The audit row is written before Redis is cleared, so that a failed audit write leaves the lock (lead ruling 1). A short claim key in Redis makes 2 unlock requests at the same time give exactly 1 `204` (Task 12).
- **P8. The old Redis keys.** `login:try:<h>` and `staff:try:pw:<h>` are not read after the deployment. They end by their TTL (at most 960 s). A lock that is active at the deployment is thus dropped. The key `staff:try:2f:<h>` does not change.

## File Structure

```
apps/api/src/common/login-limit/
  delay.ts                    pairDelaySeconds() and the Lua text of the same formula   (Task 1)
  login-limit.scripts.ts      the Lua scripts take, succeed, unlock, release            (Tasks 2, 3)
  login-limit.store.ts        createLoginLimit(), loginLimitKeys(), the types           (Tasks 2, 3)
  login-metrics.ts            createLoginMetrics()                                      (Task 5)
apps/api/src/config.ts                                   3 new candidate settings      (Task 4)
packages/staff/src/config.ts                             3 new staff settings          (Task 4)
apps/api/src/account/account.runtime.ts                  loginLimit, loginMetrics      (Task 6)
apps/api/src/account/session/login.service.ts            the login                     (Tasks 6, 7)
apps/api/src/account/session/session.controller.ts       anonymousAuditOf              (Task 6)
apps/api/src/account/session/login-attempts.store.ts     only the 2 subject functions  (Task 6)
apps/api/src/account/session/login-attempts.scripts.ts   deleted                       (Task 6)
apps/api/src/account/password/password.service.ts        the change of password        (Task 8)
apps/api/src/account/password-reset/password-reset.service.ts   the reset             (Task 8)
apps/api/src/staff/staff.runtime.ts                      loginLimit, loginMetrics      (Task 9)
apps/api/src/staff/session/staff-login.service.ts        step 1                        (Task 9)
apps/api/src/staff/me/password.service.ts, me.controller.ts     the change of password (Task 10)
apps/api/src/staff/session/attempts.store.ts             state(), clear()              (Task 11)
apps/api/src/staff/admin/staff-admin.service.ts, staff-admin.controller.ts   loginLock, login-unlock (Tasks 11, 12)
apps/api/test/login-limit-*.test.ts, login-lock-*.test.ts, login-lock-world.ts   the tests
apps/api/test/timing/login-lock-timing.test.ts                                  (Task 14)
apps/portal/e2e/account/log-in-lock.spec.ts, apps/portal/e2e/profile/services.ts (Task 15)
apps/console/e2e/admin/sign-in-lock.spec.ts                                      (Task 16)
README.md, .env.example, the test-case files of R1-06, R1-07 and R1-44          (Task 17)
```

## Task order

| Task | Subject                                               | Needs     | Can run in parallel with |
| ---- | ----------------------------------------------------- | --------- | ------------------------ |
| 1    | The delay formula                                     | —         | 4, 5                     |
| 2    | The store: take, delay, lock, window, keys            | 1         | 4, 5                     |
| 3    | The store: succeed, state, unlock, claim              | 2         | 4, 5                     |
| 4    | The settings                                          | —         | 1, 2, 3, 5               |
| 5    | The metric counters                                   | —         | 1, 2, 3, 4               |
| 6    | Candidate login                                       | 3, 4, 5   | 9                        |
| 7    | Candidate login: login text, IP address, hash work    | 6         | 8, 9, 10, 11             |
| 8    | Candidate change of password and password reset       | 6         | 7, 9, 10, 11             |
| 9    | Staff step 1                                          | 3, 4, 5   | 6, 7, 8                  |
| 10   | Staff change of password                              | 9         | 7, 8, 11                 |
| 11   | Staff: second-factor state and `loginLock` in the GET | 9         | 7, 8, 10                 |
| 12   | Staff: the unlock route and the 2FA reset             | 11        | 7, 8, 10                 |
| 13   | No secret in rows, logs, metrics and Redis            | 8, 10, 12 | 14, 15, 16               |
| 14   | The timing test                                       | 6         | 13, 15, 16               |
| 15   | Portal e2e                                            | 6         | 13, 14, 16               |
| 16   | Console e2e                                           | 9         | 13, 14, 15               |
| 17   | Documents and the removal of old text                 | 1 to 16   | —                        |
| 18   | Item gate and pull request                            | 17        | —                        |

Tasks 6 to 8 change only files of `apps/api/src/account` and the account tests. Tasks 9 to 12 change only files of `apps/api/src/staff` and the staff tests. The 2 groups share no file after Task 5.

## Test conventions of this plan

- The worlds `useAccountWorld()` (`apps/api/test/account-world.ts`) and `useStaffWorld()` (`apps/api/test/staff-world.ts`) have `T0` = `2026-12-08T10:00:00.000Z`. The test-case file names `2026-12-15`. The tests use `w.at(seconds)`, so only the difference from `T0` matters. Do not change `T0` of the worlds.
- `IPC` of `account-world.ts` is `198.51.100.9`. The test-case file uses `IPC` = `203.0.113.9`, and `198.51.100.9` is also `IPN(9)`. The new tests take their addresses from `apps/api/test/login-lock-world.ts` (Task 6): `IPA` `203.0.113.7`, `IPB` `203.0.113.8`, `IPC` `203.0.113.9`, `ipn(n)` = `198.51.100.<n>`.
- A request "from `ip`" is `app.send(method, path, { ip })`: the world sets `X-Forwarded-For`, and the apps have `TRUST_PROXY_HOPS=1`.
- The candidate tests call `w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' })` before `w.c()`, and send no device cookie.
- `VERIFY` is `recordingHasher(calls)` of `login-lock-world.ts`: a wrapper for the option `hasher` of `w.c()` and `w.m()`. `calls.verify` is the list of the stored-hash arguments, and `calls.hash` is a count. `dummy` is `hasher.dummyHash` of the runtime of the app.
- `expectError(res, status, code)` of the worlds checks the status and the body `{ error, requestId }`.
- A failed audit write: `withBlockedAudit(w, action, fn)` of `staff-world.ts`. Task 6 changes its first parameter type to `{ central: StaffWorld['central'] }`, so that the account world can use it too.
- A test that passes at once in its red step (the code of an earlier task already gives the result) is recorded in the commit message. Then the implementer removes the rule in the code for a moment, sees the test fail, and puts the rule back (the rule of build plan Task 7 Step 6).

---

### Task 1: The delay formula

**Files:**

- Create: `apps/api/src/common/login-limit/delay.ts`
- Test: `apps/api/test/login-limit-delay.test.ts`

**Interfaces:**

- Produces:
  - `export interface PairDelayRule { maxFailures: number; baseSeconds: number; capSeconds: number }`
  - `export function pairDelaySeconds(count: number, rule: PairDelayRule): number` — `0` when `count < maxFailures`; else `min(baseSeconds * 2^(count - maxFailures), capSeconds)`. When `count - maxFailures` is more than 30, the result is `capSeconds` (no power is calculated). The result is always a finite integer.
  - `export const PAIR_DELAY_LUA: string` — the Lua text of a local function `pairDelay(count, maxFailures, baseSeconds, capSeconds)` with the same rule. The take script of Task 2 starts with this text.

- [ ] **Step 1: Write the failing test** `TC-R1-46-01 the pair delay grows 60, 120, 240, 480 and stops at the cap` in `login-limit-delay.test.ts`. The file starts 1 Redis with `startOwnRedis()` (`@prb/testing`) and stops it in `afterAll`.
  - With `{ maxFailures: 5, baseSeconds: 60, capSeconds: 900 }` and the counts `0, 1, 4, 5, 6, 7, 8, 9, 10, 64, 1000, Number.MAX_SAFE_INTEGER`: `expect(results).toEqual([0, 0, 0, 60, 120, 240, 480, 900, 900, 900, 900, 900])`.
  - For each result: `expect(Number.isSafeInteger(result)).toBe(true)`. No call throws.
  - With `{ 3, 1, 60 }` and the counts 2 to 10: `[0, 1, 2, 4, 8, 16, 32, 60, 60]`.
  - With `{ 5, 60, 3600 }` and the counts 8 to 12: `[480, 960, 1920, 3600, 3600]`.
  - The Lua text: for each count of the first list, `await redis.eval(PAIR_DELAY_LUA + ' return pairDelay(tonumber(ARGV[1]), 5, 60, 900)', 0, String(count))` gives the same number as `pairDelaySeconds`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-limit-delay.test.ts`. Expected: FAIL, the module `delay.js` is not found. Commit: `git commit -m "test(red): TC-R1-46-01"`.
- [ ] **Step 3: Write `delay.ts`** with the 3 exports above. No other export.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): pair delay formula of the login limit"`

### Task 2: The store: take, delay, lock, window, keys

**Files:**

- Create: `apps/api/src/common/login-limit/login-limit.scripts.ts`, `apps/api/src/common/login-limit/login-limit.store.ts`
- Test: `apps/api/test/login-limit-store.test.ts`

**Interfaces:**

- Consumes: `pairDelaySeconds`, `PAIR_DELAY_LUA` (Task 1); `ipLimitKey(ip: string): string` of `@prb/notify`.
- Produces in `login-limit.store.ts`:

```ts
export type LockScope = 'account_ip' | 'account';
export interface NewLock {
  scope: LockScope;
  seconds: number;
}
export type LimitTake =
  | { allowed: true; locks: NewLock[] } // the delays and locks that this take set; 'account_ip' first
  | { allowed: false; retryAfterSeconds: number };
export interface LoginLimitDeps {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: 'login:lim:' | 'staff:lim:';
  maxFailures: number; // *LOGIN_MAX_FAILURES
  delayBaseSeconds: number; // *LOGIN_DELAY_BASE_SECONDS
  lockSeconds: number; // *LOGIN_LOCK_SECONDS: the cap of the pair delay
  accountMaxFailures: number; // *LOGIN_ACCOUNT_MAX_FAILURES
  accountLockSeconds: number; // *LOGIN_ACCOUNT_LOCK_SECONDS
  windowSeconds: number; // *LOGIN_FAILURE_WINDOW_SECONDS
  now: () => Date;
}
export interface LoginLimit {
  take(subject: string, ip: string): Promise<LimitTake>;
  // Task 3 adds succeed, state, lockActive, unlockAll and claimUnlock.
}
export function createLoginLimit(deps: LoginLimitDeps): LoginLimit;
// The key names of a subject and an IP address (decision P2). For the store and for the tests.
export function loginLimitKeys(
  deps: Pick<LoginLimitDeps, 'hmacKey' | 'prefix'>,
  subject: string,
  ip: string,
): { account: string; pair: string; claim: string };
```

- The take script `LOGIN_LIMIT_TAKE_LUA` (1 script, `KEYS` = account key, pair key; `ARGV` = now ms, max failures, delay base s, cap s, account max failures, account lock s, window ms, TTL s). Its rules, in this order:
  1. Read the 2 hashes. A pair hash with another `epoch` than the account hash is empty (decision P4).
  2. The window: the account counter is forgotten (`count` 0, no `lockedUntil`) when `now >= max(lastAt, lockedUntil) + window`. The pair counter is forgotten when `now >= max(lastAt, delayedUntil) + window`.
  3. Refused: when `lockedUntil > now` or `delayedUntil > now`, the result is `{0, ceil(longer rest in ms / 1000)}`. The script writes nothing.
  4. Else: both counts + 1, `lastAt` = now. When the pair count is `>= max failures`: `delayedUntil = now + pairDelay(count) * 1000`, and `pairUntil` of the account hash is the later of its value and that time. When the account count is `>= account max failures`: `lockedUntil = now + account lock s * 1000`.
  5. The pair hash gets the `epoch` of the account hash. `EXPIRE` of both keys with the TTL.
  6. Result `{1, 0, pair delay s or 0, account lock s or 0}`.
- An unexpected script result throws `new Error('unexpected_redis_result')` (as the stores of R1-06 and R1-07).

- [ ] **Step 1: Write the failing tests** in `login-limit-store.test.ts`. The file starts 1 Redis with `startOwnRedis()`, runs `FLUSHALL` before each test, and has a fake clock (`at(seconds)`, where seconds can have a fraction). `store()` makes the store with the defaults (5, 60, 900, 20, 60, 900) and the prefix `login:lim:`. `S`, `S2` and `S3` are subject texts. `count(key)` reads the field `count`.
  - `TC-R1-46-02 the 5th take sets a delay of 60 s, and a refused take changes nothing`: the takes at `T0`, `T0+1`, `T0+2`, `T0+3` give `{ allowed: true, locks: [] }`. The take at `T0+4` gives `{ allowed: true, locks: [{ scope: 'account_ip', seconds: 60 }] }`. `T0+4.001` gives `{ allowed: false, retryAfterSeconds: 60 }`. `T0+63.001` and `T0+63.999` give `retryAfterSeconds: 1`. After the 3 refused takes: the pair count is `'5'`, the account count is `'5'`, and `delayedUntil` is `String(T0 + 64000)`. `T0+64` gives `{ allowed: true, locks: [{ scope: 'account_ip', seconds: 120 }] }`.
  - `TC-R1-46-03 the delay grows to the cap, and the counter is forgotten 900 s after the end of the last delay`: 5 takes at `T0`. The takes at `T0+60`, `T0+180`, `T0+420`, `T0+900`, `T0+1800` report the delays `120, 240, 480, 900, 900`. (a) The take at `T0+3599` reports `900` and the pair count is `'11'`. (b) In a second run of the same steps, the take at `T0+3600` gives `locks: []` and the pair count is `'1'`. After each take of the test: `await redis.ttl(key)` of the 2 keys is `> 0` and `<= 1860`, and the TTL of the account key is `>=` the TTL of the pair key.
  - `TC-R1-46-04 a counter is forgotten after 900 s with no try`: (a) 4 takes at `T0` to `T0+3`, then the take at `T0+902` reports `[{ scope: 'account_ip', seconds: 60 }]`. (b) A new subject: the same 4 takes, then the take at `T0+903` gives `locks: []`, and 3 more takes from `IPA` give `locks: []`. (c) A new subject: 19 takes from `ipn(1)` to `ipn(19)` at `T0`, then the take from `ipn(20)` at `T0+899` reports `[{ scope: 'account', seconds: 60 }]`. In a new run with the last take at `T0+900`: `locks: []` and the account count is `'1'`.
  - `TC-R1-46-05 the 20th take locks the account for 60 s, and an attacker gets at most 80 takes in 1 hour`: (a) the takes 1 to 19 from `ipn(1)` to `ipn(19)` at `T0` give `locks: []`. The take from `ipn(20)` gives `[{ scope: 'account', seconds: 60 }]`. At `T0+1`, the takes from `ipn(21)` and `ipn(1)` give `retryAfterSeconds: 59`. At `T0+59.5` from `ipn(22)`: `1`. At `T0+60` from `ipn(23)`: `{ allowed: true, locks: [{ scope: 'account', seconds: 60 }] }`. No pair key has the field `delayedUntil`. (b) A new subject: for each whole second from `T0` to `T0+3600`, the test takes from a new IP address again and again until 1 take is refused (at most 1000 takes in that second; each allowed take uses a new address `10.<a>.<b>.<c>`). `expect(allowed).toBe(80)`, and `expect(allowed).toBeLessThanOrEqual(100)`.
  - `TC-R1-46-06 a pair delay is for 1 subject and 1 IP address, and the account lock is for all IP addresses`: `S` has 5 takes from `IPA` at `T0`. At `T0+10`: the take of `S` from `IPB` and the take of `S2` from `IPA` give `{ allowed: true, locks: [] }`. At `T0+11`: the takes of `S` from `ipn(1)` to `ipn(13)` give `locks: []`, and the take from `ipn(14)` gives `[{ scope: 'account', seconds: 60 }]`. At `T0+20`, `S` from `IPA`: `retryAfterSeconds: 51`. At `T0+61`, `S` from `IPA` and from `IPB`: `retryAfterSeconds: 10`.
  - `TC-R1-46-09 takes at the same time cannot pass the limit`: (a) `await Promise.all` of 10 takes of `S` from `IPA` at 1 clock value: exactly 5 results have `allowed: true`, 5 have `{ allowed: false, retryAfterSeconds: 60 }`, and the pair count is `'5'`. (b) 30 takes of `S3` from `ipn(1)` to `ipn(30)`: exactly 20 allowed, 10 refused with `60`, and the account count is `'20'`. The test runs each part 20 times (a new subject each time) with the same result.
  - `TC-R1-46-10 Redis holds only keyed hashes`: a store with the HMAC key `KH1` (`testPassword('kh1')` of `@prb/testing`). 5 takes for each of the subjects `account:u1` and `login:9876500003`, from each of `203.0.113.7` and `2001:db8:1:2::1` (its IP limit key is `2001:db8:1:2::/64`). `const dump = await dumpRedis(redis)`: for each text of `['u1', '9876500003', '203.0.113.7', '2001:db8', '198.51.100', 'account:']`, `expect(dump.includes(text)).toBe(false)`. Each key name matches `/^login:lim:[ap]:[0-9a-f]{64}$/`. A second store with `KH2` and 1 take of `account:u1` from `203.0.113.7` makes 2 key names that are not in the key list of `KH1`. Also `loginLimitKeys({ hmacKey: KH1, prefix: 'login:lim:' }, 'account:u1', '203.0.113.7')` gives 2 names that are in the key list of `KH1`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-limit-store.test.ts`. Expected: FAIL, the module `login-limit.store.js` is not found. Commit: `git commit -m "test(red): TC-R1-46-02, TC-R1-46-03, TC-R1-46-04, TC-R1-46-05, TC-R1-46-06, TC-R1-46-09, TC-R1-46-10"`.
- [ ] **Step 3: Write the take script and the store** with `createLoginLimit` (only `take`) and `loginLimitKeys`. The store gives the settings to the script as `ARGV` values. It registers the script with `redis.defineCommand('loginLimitTake', { numberOfKeys: 2, lua })`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): login limit store with a pair delay and an account lock"`

### Task 3: The store: succeed, state, unlock, claim

**Files:**

- Modify: `apps/api/src/common/login-limit/login-limit.scripts.ts`, `apps/api/src/common/login-limit/login-limit.store.ts`
- Test: `apps/api/test/login-limit-store.test.ts`

**Interfaces:**

- Produces (added to `LoginLimit`):

```ts
export interface LoginLimitState {
  lockedSeconds: number; // the rest of the account lock, rounded up, or 0
  failures: number; // the account count in its window, or 0
}
export interface UnlockClaim {
  release(): Promise<void>; // deletes the claim key only when it still has the token of this claim
}
export interface LoginLimit {
  take(subject: string, ip: string): Promise<LimitTake>;
  // After a verified right password: the pair hash of this IP address is deleted, and count, lastAt
  // and lockedUntil of the account hash are deleted. epoch and pairUntil stay. 1 script.
  succeed(subject: string, ip: string): Promise<void>;
  // The account counter only. A pair delay is not in it. Read only (1 HMGET, the window rule).
  state(subject: string): Promise<LoginLimitState>;
  // true when the account lock is active, or a pair delay of the subject is active (pairUntil).
  lockActive(subject: string): Promise<boolean>;
  // Always: epoch + 1, and count, lastAt, lockedUntil and pairUntil are deleted (1 script, no key
  // scan). Gives true when a count in its window, an account lock or a pair delay was there.
  unlockAll(subject: string): Promise<boolean>;
  // SET <claim key> <random token> NX PX 10000. undefined when another claim is there.
  claimUnlock(subject: string): Promise<UnlockClaim | undefined>;
}
```

- [ ] **Step 1: Write the failing tests** in `login-limit-store.test.ts`.
  - `TC-R1-46-07 a right password clears the account counter and the pair counter of its IP address only`: `S` has 5 takes from `IPB` at `T0` and 3 takes from `IPA` at `T0+1`. At `T0+2`: `await store.succeed(S, IPA)`. Then `await store.state(S)` gives `{ lockedSeconds: 0, failures: 0 }`, and the pair key of `IPA` does not exist. At `T0+3`: 4 takes from `IPA` give `{ allowed: true, locks: [] }`. The take from `IPB` gives `{ allowed: false, retryAfterSeconds: 57 }`. `state(S)` gives `failures: 4`. `lockActive(S)` is `true` (the pair delay of `IPB`).
  - `TC-R1-46-08 the unlock clears each pair counter of the subject with the epoch, and scans no key`: the Given of the test case (`S`: 5 takes from `IPA` at `T0`; at `T0+60`, 1 from `IPA`, 3 from `IPB`, 11 from `ipn(1)` to `ipn(11)`; `S2`: 5 takes from `IPA` at `T0+60`). Before the unlock: `state(S)` gives `{ lockedSeconds: 60, failures: 20 }`. `vi.spyOn(redis, 'scan')` and `vi.spyOn(redis, 'keys')`. At `T0+65`: `unlockAll(S)` gives `true`. `state(S)` gives `{ lockedSeconds: 0, failures: 0 }`. `lockActive(S)` is `false`. `unlockAll(S)` again gives `false`. The take of `S` from `IPA` gives `locks: []` and the pair count is `'1'`. The 2 takes from `IPB` give `locks: []` and the pair count is `'2'`. The take of `S2` from `IPA` gives `{ allowed: false, retryAfterSeconds: 55 }`. The 2 spies have no call.
  - `TC-R1-46-08 (claim) 2 claims of 1 subject at the same time give 1 claim`: `await Promise.all([store.claimUnlock(S), store.claimUnlock(S)])` has exactly 1 value that is not `undefined`. After its `release()`, a new `claimUnlock(S)` gives a claim. A `release()` of the first claim after that does not delete the key of the new claim (`await redis.exists(claimKey)` is `1`). The claim key matches `/^login:lim:u:[0-9a-f]{64}$/` and has a TTL from 1 to 10 s.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-limit-store.test.ts`. Expected: FAIL, `store.succeed is not a function`. Commit: `git commit -m "test(red): TC-R1-46-07, TC-R1-46-08"`.
- [ ] **Step 3: Write the code.** The scripts `LOGIN_LIMIT_SUCCEED_LUA`, `LOGIN_LIMIT_UNLOCK_LUA` and `LOGIN_LIMIT_RELEASE_LUA` (compare the token, then `DEL`), and the 5 functions. `unlockAll` sets the TTL of decision P5 on the account key. The token of a claim is `randomBytes(16).toString('base64url')`.
- [ ] **Step 4: Run** the same command. Expected: PASS (all tests of Tasks 2 and 3).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): login limit store: succeed, state, unlock with an epoch, unlock claim"`

### Task 4: The settings

**Files:**

- Modify: `apps/api/src/config.ts`, `packages/staff/src/config.ts`
- Test: `apps/api/test/login-limit-config.test.ts`
- Modify (existing tests with a full expected object): `apps/api/test/config.test.ts`, `apps/api/test/staff-config.test.ts`

**Interfaces:**

- Produces in `CandidateConfig` (`apps/api/src/config.ts`):
  - `loginDelayBaseSeconds: number` — `LOGIN_DELAY_BASE_SECONDS`, 1 to 900, default 60;
  - `loginAccountMaxFailures: number` — `LOGIN_ACCOUNT_MAX_FAILURES`, 10 to 40, default 20;
  - `loginAccountLockSeconds: number` — `LOGIN_ACCOUNT_LOCK_SECONDS`, 60 to 300, default 60.
- Produces in `StaffConfig` (`packages/staff/src/config.ts`): the same 3 fields, from `STAFF_LOGIN_DELAY_BASE_SECONDS`, `STAFF_LOGIN_ACCOUNT_MAX_FAILURES` and `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS`, with the same bounds and defaults.
- The cross rule: when both values are valid and `LOGIN_DELAY_BASE_SECONDS > LOGIN_LOCK_SECONDS`, `loadApiConfig` throws `ConfigError` with the names `['LOGIN_DELAY_BASE_SECONDS', 'LOGIN_LOCK_SECONDS']`. `loadStaffConfig` does the same with `['STAFF_LOGIN_DELAY_BASE_SECONDS', 'STAFF_LOGIN_LOCK_SECONDS']`. A value that is not valid by itself gives only its own name.
- `LOGIN_MAX_FAILURES`, `LOGIN_LOCK_SECONDS`, `LOGIN_FAILURE_WINDOW_SECONDS` and their staff settings do not change.

- [ ] **Step 1: Write the failing test** `TC-R1-46-11 the 6 new settings have bounds, defaults and the base-not-more-than-cap rule` in `login-limit-config.test.ts`. The base environments are `S1` of `config.test.ts` (candidate) and `S7` of `staff-config.test.ts` (admin): copy how those files make them.
  - (a) No new setting: `config.candidate` has `loginDelayBaseSeconds: 60, loginAccountMaxFailures: 20, loginAccountLockSeconds: 60`, and `config.staff` (admin group) has the same 3 values.
  - (b) For each row of `[['LOGIN_DELAY_BASE_SECONDS', 1, 900], ['LOGIN_ACCOUNT_MAX_FAILURES', 10, 40], ['LOGIN_ACCOUNT_LOCK_SECONDS', 60, 300]]` and the same 3 rows with the prefix `STAFF_`: the lowest and the highest value load and give that number. Each of `String(min - 1)`, `String(max + 1)`, `''`, `'6e1'` and `'60.5'` throws `ConfigError` with `error.variables` equal to `[name]`, and `error.message` does not contain the value (for `''`, only the name check).
  - (c) `LOGIN_DELAY_BASE_SECONDS=120` with `LOGIN_LOCK_SECONDS=60`: `ConfigError` with `variables` `['LOGIN_DELAY_BASE_SECONDS', 'LOGIN_LOCK_SECONDS']`. The staff pair: `['STAFF_LOGIN_DELAY_BASE_SECONDS', 'STAFF_LOGIN_LOCK_SECONDS']`.
  - (d) `LOGIN_DELAY_BASE_SECONDS=60` with `LOGIN_LOCK_SECONDS=60` loads. The same for the staff pair.
  - (e) The candidate environment with `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS=1` loads. The admin environment with `LOGIN_DELAY_BASE_SECONDS=0` loads.
  - In the same red commit, add the 3 new fields with their defaults to each full expected config object of `config.test.ts` and `staff-config.test.ts` (those tests then fail until Step 3).
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-limit-config.test.ts test/config.test.ts test/staff-config.test.ts`. Expected: FAIL, `loginDelayBaseSeconds` is `undefined`. Commit: `git commit -m "test(red): TC-R1-46-11"`.
- [ ] **Step 3: Write the code.** Add the 3 entries to `candidateSchema` after `LOGIN_FAILURE_WINDOW_SECONDS`, and to `staffSchema` after `STAFF_LOGIN_LOCK_SECONDS`, with `wholeNumber(min, max, fallback)`. Add the cross rule after the parse: in `loadApiConfig`, push the 2 names into `names` when the schema result is a success and the rule fails; in `loadStaffConfig`, throw `new ConfigError([...])`.
- [ ] **Step 4: Run** `pnpm --filter api exec vitest run test/login-limit-config.test.ts test/config.test.ts test/staff-config.test.ts && pnpm --filter @prb/staff test`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(config): settings of the login delay and the account lock"`

### Task 5: The metric counters

**Files:**

- Create: `apps/api/src/common/login-limit/login-metrics.ts`
- Test: `apps/api/test/login-limit-metrics.test.ts`

**Interfaces:**

- Consumes: `Telemetry` of `@prb/telemetry` (`telemetry.meter.createCounter(name)`), `createTelemetryMemory()` and `startTelemetry()` for the test.
- Produces:

```ts
export type LoginGroup = 'candidate' | 'staff';
export interface LoginMetrics {
  failure(step: 'password' | 'second_factor'): void; // prb.login.failures { group, step }
  lock(scope: 'account' | 'account_ip'): void; // prb.login.locks { group, scope }
  refused(): void; // prb.login.refused { group }
}
// telemetry undefined: each function does nothing.
export function createLoginMetrics(
  telemetry: Telemetry | undefined,
  group: LoginGroup,
): LoginMetrics;
```

- [ ] **Step 1: Write the failing test** `TC-R1-46-33 (meter) the 3 login counters have only the attributes group, step and scope`. Make a memory and a handle: `startTelemetry({ exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false }, { serviceName: 'prb-api-candidate', exporter: 'memory', memory })`. Call `failure('password')` 2 times, `failure('second_factor')` 1 time, `lock('account_ip')` 1 time, `lock('account')` 1 time, `refused()` 3 times on `createLoginMetrics(handle, 'staff')`. `const points = (await memory.points()).filter((p) => p.metric.startsWith('prb.login.'))`. Expected, as `{ metric, attributes, sum }` in any order: `prb.login.failures` `{ group: 'staff', step: 'password' }` 2; `prb.login.failures` `{ group: 'staff', step: 'second_factor' }` 1; `prb.login.locks` `{ group: 'staff', scope: 'account_ip' }` 1; `prb.login.locks` `{ group: 'staff', scope: 'account' }` 1; `prb.login.refused` `{ group: 'staff' }` 3. `expect(points).toHaveLength(5)`. Also: `createLoginMetrics(undefined, 'candidate')` with each function called does not throw. Shut the handle down in `afterAll`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-limit-metrics.test.ts`. Expected: FAIL, the module is not found. Commit: `git commit -m "test(red): TC-R1-46-33 (meter)"`.
- [ ] **Step 3: Write `login-metrics.ts`.** The 3 counters are made 1 time in `createLoginMetrics`. No other attribute.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): login metric counters"`

### Task 6: Candidate login

**Files:**

- Modify: `apps/api/src/account/account.runtime.ts`, `apps/api/src/account/session/login.service.ts`, `apps/api/src/account/session/session.controller.ts`, `apps/api/src/account/session/login-attempts.store.ts`
- Delete: `apps/api/src/account/session/login-attempts.scripts.ts`
- Modify (so that the build is green; the behaviour of these 2 files is Task 8): `apps/api/src/account/password/password.service.ts`, `apps/api/src/account/password-reset/password-reset.service.ts`
- Create: `apps/api/test/login-lock-world.ts`, `apps/api/test/login-lock-candidate.test.ts`
- Modify (existing tests): `apps/api/test/account-lock.test.ts`, `apps/api/test/timing/login-timing.test.ts`, `apps/api/test/account-login-bot-check.test.ts`, `apps/api/test/queue-redis.test.ts`, `apps/api/test/staff-world.ts` (the parameter type of `withBlockedAudit`)

**Interfaces:**

- Consumes: `createLoginLimit`, `LoginLimit`, `LimitTake`, `NewLock`, `loginLimitKeys` (Tasks 2, 3); `createLoginMetrics`, `LoginMetrics` (Task 5); the 3 new fields of `CandidateConfig` (Task 4); `accountSubject(accountId: string): string` and `loginSubject(login: LoginId): string` (they stay in `login-attempts.store.ts`); `loginAuditContextOf(req, accountId, action)` and `anonymousAuditContextOf(req, action)` of `apps/api/src/audit/request-audit.ts`; `withAudit(db, context, fn)` of `@prb/audit`; `ACCOUNT_OBJECT_TYPE` of `@prb/accounts`.
- Produces:
  - `AccountRuntime.loginLimit: LoginLimit` and `AccountRuntime.loginMetrics: LoginMetrics`. The field `attempts` and the types `LoginAttempts` and `AttemptTake` of R1-06 are removed. `openAccountRuntime` makes the store with `prefix: 'login:lim:'`, `hmacKey: config.sessionHmacKey`, `maxFailures: config.loginMaxFailures`, `delayBaseSeconds: config.loginDelayBaseSeconds`, `lockSeconds: config.loginLockSeconds`, `accountMaxFailures: config.loginAccountMaxFailures`, `accountLockSeconds: config.loginAccountLockSeconds`, `windowSeconds: config.loginFailureWindowSeconds`, and the metrics with `createLoginMetrics(options.telemetry, 'candidate')`.
  - `LoginInput` gets `anonymousAuditOf: (action: AuditAction) => AuditContext`. The controller gives `(action) => anonymousAuditContextOf(req, action)`.
  - The order of `LoginService.check`: the 2 reads of the account and the generation (no change) → `take = await loginLimit.take(subject, input.ip)` → **refused:** `await hasher.verify(hasher.dummyHash, password)`, the log line `login_refused` (level info: `loginMasked`, `accountId` when an account exists, `requestId`; no `ip`), `loginMetrics.refused()`, then `CodedHttpException(429, 'too_many_requests', { retryAfterSeconds })` → **allowed:** the verify as now → **wrong:** the log line `login_failed` (no change), `loginMetrics.failure('password')`, the locks of the take (see below), `UnauthorizedException` → **right:** `await loginLimit.succeed(subject, input.ip)`, then as now.
  - The locks of a take, for each entry of `take.locks` in its order: the log line `login_locked` (level warn: `loginMasked`, `accountId` when an account exists, `scope`, `seconds`, `requestId`; no `ip`); 1 `withAudit(db, context, () => Promise.resolve())` with the action `account.login_locked`, `objectType: ACCOUNT_OBJECT_TYPE`, `objectId` the account ID or `null`, `newValue: { scope, seconds }`, and the context of `input.auditOf(account.id, …)` (actor the account, role `candidate`) or `input.anonymousAuditOf(…)` with no account; `loginMetrics.lock(scope)`.
  - An error after an allowed take (the verify throws): the service records the locks of the take in the same way (best effort: an error of the record is dropped), then the first error goes on to the `500` of `login()`.
  - In `password.service.ts` and `password-reset.service.ts`, only the calls change in this task: `attempts.take(subject)` → `loginLimit.take(subject, ip)`, `attempts.succeed(subject)` → `loginLimit.succeed(subject, ip)`, `attempts.fail(subject)` is removed, `attempts.clear(subject)` → `loginLimit.unlockAll(subject)`. Task 8 adds the dummy verify, the audit rows and the metrics there.
- `apps/api/test/login-lock-world.ts` exports: `IPA`, `IPB`, `IPC`, `ipn(n: number): string`; `recordingHasher(calls: { hash: number; verify: string[] })` (the wrapper of "Test conventions"); `wrongLogin(app, login, ip?)` (`POST /candidate/v1/session` with `P2`); `expectRefused(res, retryAfter: number)` (`429` `too_many_requests`, the header `retry-after` is `String(retryAfter)`, no cookie whose name is `__Host-prb_session`); `candidateKeys(w, subject, ip)` (calls `loginLimitKeys` with `w.env.SESSION_HMAC_KEY` and `'login:lim:'`); `lockRows(w, action)` (`w.auditEvents(action)`).

- [ ] **Step 1: Write the failing tests** in `login-lock-candidate.test.ts` (world `useAccountWorld()`; the Given and the When of each case are in the test-case file).
  - `TC-R1-46-20 a pair delay does not stop the owner on another IP address`: the 5 wrong logins from `IPA` give `401` `unauthorized`. At `T0+1`, `P1` from `IPA`: `expectRefused(res, 59)`. `P1` from `IPB`: `200` and 1 `__Host-prb_session` cookie. `await w.auditEvents('account.login_locked')` has length 1.
  - `TC-R1-46-21 the delay grows 60, 120, 240, 480, 900, and each new delay writes 1 audit row`: the 10 wrong logins of the list give `401`. `T0+63`: `expectRefused(res, 1)`. `T0+2703` with `P1`: `expectRefused(res, 1)`. `T0+2704` with `P1`: `200`. `T0+2705` wrong: `401`, and then the pair key of `IPA` has no field `delayedUntil`. `(await w.auditEvents('account.login_locked')).map((row) => row.new_value)` equals `[60, 120, 240, 480, 900, 900].map((seconds) => ({ scope: 'account_ip', seconds }))`. The audit counts grow by exactly 6 events and 0 changes.
  - `TC-R1-46-22 the 20th try from all IP addresses locks the account for 60 s`: (a) the 20 wrong logins give `401`. `T0+1` from `ipn(21)` and from `IPA` with `P1`: `expectRefused(res, 59)`. `T0+59`: `expectRefused(res, 1)`. `T0+60`: `200`. The rows `account.login_locked`: exactly 1, with `new_value` `{ scope: 'account', seconds: 60 }` and the `request_id` of the 20th answer. (b) In a new test (`TC-R1-46-22 (b) …`): the wrong login at `T0+60` gives `401`, and there are 2 rows, both `{ scope: 'account', seconds: 60 }`. `T0+61` with `P1` from `IPA`: `expectRefused(res, 59)`. In (a) and (b): `await w.keys('login:lim:p:*')` has no key with the field `delayedUntil`.
  - `TC-R1-46-23 the window is 900 s from the last try`: (a) the wrong login at `T0+899` gives `401`; `P1` at `T0+900`: `expectRefused(res, 59)`. (b) In a new world state: the wrong login at `T0+900` gives `401`; `P1` at `T0+901`: `200`.
  - `TC-R1-46-24 a wrong password and an unknown login give the same 401, also on the try that sets the delay`: for the 1st and the 5th answer of `9876500001` and of `9876500003`: `expectError(res, 401, 'unauthorized')`, `Object.keys(res.headers).sort()` is equal for the 4 answers, and `res.headers['retry-after']` is `undefined`. `calls.verify` has length 10 after the 10 logins.
  - `TC-R1-46-25 a refused login gets the same 429 after 1 verify of the dummy hash`: after the Given, set `calls.verify.length = 0`. (a) to (e) at `T0+10`: each `expectRefused(res, 50)`, the same sorted header names, and the body differs only in `requestId`. `calls.verify` equals `[dummy, dummy, dummy, dummy, dummy]`. The audit counts do not change in (a) to (e). At `T0+60`, the wrong login of `9876500001` from `IPA` gives `401`. At `T0+61`, `P1` from `IPA`: `expectRefused(res, 119)`.
  - `TC-R1-46-31 a new lock writes 1 audit row with the account or an anonymous actor, and a refused login writes none`: (a) the row has `actor_role: 'candidate'`, `actor_id: a1.id`, `object_type: 'candidate_account'`, `object_id: a1.id`, `ip: IPA`, `device: UA`, `new_value: { scope: 'account_ip', seconds: 60 }`. After the 3 refused logins at `T0+1` the count of rows is still 1. (b) the row has `actor_role: 'anonymous'`, `actor_id: null`, `object_id: null`, the same `new_value`, and `JSON.stringify(row)` does not contain `9876500003`. (c) after the 20th try: 1 row for `A2` with `{ scope: 'account', seconds: 60 }`. After the try at `T0+60`: 2 more rows, `{ scope: 'account_ip', seconds: 60 }` and `{ scope: 'account', seconds: 60 }`, with the same `request_id`. (d) `withBlockedAudit(w, 'account.login_locked', …)`: the 5th wrong login of `A1` from `IPB` gives `500` `internal_error`; `eventsOf(c, 'login_error')` has length 1, with `errorName` and with no key `loginMasked`, `password` or `ip`; after the block, the next login from `IPB` gives `429`. `await w.auditChanges()` has no new row in (a) to (d).
  - `TC-R1-46-34 (candidate) a stopped Redis gives 500 and runs no hash`: `await w.ra.stopServer()` (start it again in `finally` with `w.ra.startServer()`). `POST /candidate/v1/session` with `9876500001` and `P1`: `expectError(res, 500, 'internal_error')`, no `Set-Cookie` with `__Host-prb_session`. `calls.verify` has length 0. `eventsOf(c, 'login_error')` has length 1 with `errorName`; the log text has no `9876500001` and `expectNoSecret(c.logs.text, [P1])`.
- [ ] **Step 2: Change the existing tests of `account-lock.test.ts`** (the section "Changed existing test cases"). Each change goes into the red commit of this task.
  - `TC-R1-06-52`: new name `TC-R1-06-52 5 wrong tries delay the login for 60 s`. After the 5 steps: `calls.verify` is 5. `w.at(99)`: `expectLocked(res, 1)` and `calls.verify` is 6 (the dummy hash). `w.at(100)`: `200`. The log line `login_locked`: length 1, `toMatchObject({ accountId: a1.id, loginMasked: 'WBPRB26*******', scope: 'account_ip', seconds: 60 })`, and `expect(locked[0]).not.toHaveProperty('ip')`. `await w.auditEvents('account.login_locked')` has length 1.
  - `TC-R1-06-53`: `LOCK_SECONDS` of the file becomes `DELAY_SECONDS = 60`. (a) the 6th login: `expectLocked(res, 60)`. (b) and (c): no change of the steps or the results. The comment of (c) becomes "The wrong tries leave the window 900 s after the last wrong try".
  - `TC-R1-06-54`: the 5 answers `429` have `Retry-After` `60`. `expect(calls.verify).toBe(10)` in place of `toBeLessThanOrEqual(5)`. Then `P1`: `expectLocked(res, 60)` and `calls.verify` is 11.
  - `TC-R1-06-54 (500)`: new name `TC-R1-06-54 (500) 5 takes with a failed hash set the 60 s delay`. The 5 logins at `T0`, `T0+10`, `T0+20`, `T0+30`, `T0+40` give `500`. `eventsOf(c, 'login_locked')` has length 1 and `await w.auditEvents('account.login_locked')` has length 1 (decision P6). `w.at(50)`: `expectLocked(res, 50)`. `w.at(99.5)`: `expectLocked(res, 1)`. `w.at(100)`: `200`.
  - `TC-R1-06-55`: new name `TC-R1-06-55 a login and a log out write no row, and a lock writes 1 audit event`. `expectLocked(…, 60)`. `w.at(941)` stays. `await w.auditCounts()` equals `{ event: counts.event + 1, change: counts.change }`. `tableCounts` is equal for each table except `audit_event`. The keys: exactly 1 key matches `/^login:lim:a:[0-9a-f]{64}$/` and exactly 1 matches `/^login:lim:p:[0-9a-f]{64}$/`; no key starts with `login:try:`.
  - `TC-R1-06-56`: `resetCounters` deletes the keys `login:lim:*` and gives the count of the account keys (`login:lim:a:*`); the 2 `toBe(1)` checks stay.
  - `TC-R1-06-115`: `attemptKey` is replaced by `candidateKeys(w, 'account:' + a1.id, IPA)`. After 3 wrong logins: `hget(keys.account, 'count')` is `'3'`. After L2: `hget(keys.pair, 'delayedUntil')` is not `null`. After L1: `exists(keys.pair)` is `0` and `hget(keys.account, 'count')` is `null`. The next `P1` gives `200`.
  - `apps/api/test/timing/login-timing.test.ts` (TC-R1-06-51): the pattern `login:try:*` becomes `login:lim:*`, and the expected `counters` is 2 (1 account key and 1 pair key).
  - `account-login-bot-check.test.ts` line 54 and `queue-redis.test.ts` line 153: the pattern `login:try:*` becomes `login:lim:*`.
- [ ] **Step 3: Run** `pnpm --filter api exec vitest run test/login-lock-candidate.test.ts test/account-lock.test.ts`. Expected: FAIL (for example TC-R1-46-20: `P1` from `IPB` gives `429`, not `200`; TC-R1-06-52: `Retry-After` is `841`, not `1`). Commit: `git commit -m "test(red): TC-R1-46-20, TC-R1-46-21, TC-R1-46-22, TC-R1-46-23, TC-R1-46-24, TC-R1-46-25, TC-R1-46-31, TC-R1-46-34 (candidate), TC-R1-06-52, TC-R1-06-53, TC-R1-06-54, TC-R1-06-55, TC-R1-06-115"`.
- [ ] **Step 4: Write the code** of the Interfaces section. Remove `createLoginAttempts`, `LoginAttempts`, `AttemptTake` and the scripts file. Keep `accountSubject` and `loginSubject` with their signatures.
- [ ] **Step 5: Run** `pnpm --filter api exec vitest run test/login-lock-candidate.test.ts test/account-lock.test.ts test/account-login.test.ts test/account-login-bot-check.test.ts test/queue-redis.test.ts && pnpm --filter api exec vitest run --config vitest.timing.config.ts test/timing/login-timing.test.ts && pnpm --filter api typecheck`. Expected: PASS. `test/password-change.test.ts` and `test/password-reset.test.ts` can have failures now: Task 8 repairs them. No other test file of `apps/api` fails: run `pnpm --filter api exec vitest run` and record the result in the commit message.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): candidate login with a delay per account and IP address and an account lock"`

### Task 7: Candidate login: login text, IP address, hash work, metrics

**Files:**

- Modify: `apps/api/test/account-world.ts` (1 line), `apps/api/src/account/session/login.service.ts` (only when a test of this task needs a repair)
- Test: `apps/api/test/login-lock-candidate-input.test.ts`

**Interfaces:**

- Consumes: the login of Task 6; `createTelemetryMemory()` of `@prb/telemetry`; `useAccountWorld({ telemetry: { memory } })`.
- Produces: in `apiEnv` of `account-world.ts`, the line `TRUST_PROXY_HOPS: '1'` becomes `TRUST_PROXY_HOPS: w.env.TRUST_PROXY_HOPS ?? '1'`, so that `w.configure({ TRUST_PROXY_HOPS: '0' })` works for the next app. This is test support, not product code.

- [ ] **Step 1: Write the tests** in `login-lock-candidate-input.test.ts` (`const memory = createTelemetryMemory(); const world = useAccountWorld({ telemetry: { memory } })`).
  - `TC-R1-46-26 the spellings of 1 login are 1 subject, and a bad login text takes no try`: (a) the 5 wrong logins give `401`, and `P1` with `WBPRB26R0000001` gives `429`. (b) the 5 give `401`, the 6th gives `429`. (c) Record `const before = await w.dump()` and `calls.verify.length`. Each of the 10 logins with `৯৮৭৬৫০০০০১` gives `expectError(res, 400, 'bad_request')`. `calls.verify.length` does not change, and `await w.dump()` equals `before`.
  - `TC-R1-46-27 the IP address is the X-Forwarded-For entry of the trusted proxy only`: (a) the 5 logins with `ip: '10.0.0.<n>, 203.0.113.7'` give `401`. `P1` with `ip: '10.0.0.6, 203.0.113.7'`: `429`. `P1` with `ip: '203.0.113.8'`: `200`. (b) `w.configure({ TRUST_PROXY_HOPS: '0' })`, `const c0 = await w.c()`: the 5 wrong logins of `9876500002` with `ip: '203.0.113.<n>'` (10 to 14) give `401`, and the right password of `A2` with `ip: '203.0.113.15'` gives `429`. (c) On `C`: record `w.dump()`, `tableCounts` (copy the helper of `account-lock.test.ts`) and `calls.verify.length`. 1 login with `ip: "1.2.3.4'; drop table candidate_account;--"`: `expectError(res, 400, 'bad_request')`. The 3 recorded values do not change. `res.text` does not match `/drop|table|select|syntax/i`.
  - `TC-R1-46-28 an IPv6 /64 is 1 IP key, and an IPv4-mapped address is its IPv4 address`: (a) 5 wrong logins of `A1` from `2001:db8:1:2::1` to `2001:db8:1:2::5` give `401`. `P1` from `2001:db8:1:2::ffff`: `429`. `P1` from `2001:db8:1:3::1`: `200`. (b) 4 wrong logins of `A2` from `203.0.113.7` and 1 from `::ffff:203.0.113.7` give `401`; the right password from `203.0.113.7`: `429`. (c) 1 login from `fe80::1%eth0`: `expectError(res, 400, 'bad_request')`, and `w.dump()` does not change.
  - `TC-R1-46-50 (candidate) each path runs exactly 1 verify and makes no hash`: for 1 request of each path, `calls.verify.length` grows by exactly 1 and `calls.hash` stays 0. (1) a wrong login of `A1` from `IPA`: the argument equals `a1.passwordHash`. (2) an unknown login: `dummy`. (3a) `A1` from `IPB` after 5 wrong logins from `IPB`, wrong password: `dummy`. (3b) the same with `P1`: `dummy`. (3c) `9876500003` from `IPB` after 5 wrong logins: `dummy`. (3d) `A2` from `IPC` after 20 wrong logins from `ipn(1)` to `ipn(20)`: `dummy`. `dummy.slice(0, 31)` equals `a1.passwordHash.slice(0, 31)` (`$argon2id$v=19$m=19456,t=2,p=1$`). Then 10 requests of (3a) with `Promise.all`: `calls.verify.length` grows by exactly 10, and each new entry is `dummy`.
  - `TC-R1-46-33 (candidate) the login counters count the wrong tries, the new locks and the refused requests`: 5 wrong logins of `A1` from `IPA`, 2 refused logins of `A1` from `IPA`, 20 wrong logins of `A2` from `ipn(1)` to `ipn(20)`, then 1 right login of `A1` from `IPB`. `const points = (await memory.points()).filter((p) => p.service === 'prb-api-candidate' && p.metric.startsWith('prb.login.'))`. Expected as `{ metric, attributes, sum }`: `prb.login.failures` `{ group: 'candidate', step: 'password' }` 25; `prb.login.locks` `{ group: 'candidate', scope: 'account_ip' }` 1; `prb.login.locks` `{ group: 'candidate', scope: 'account' }` 1; `prb.login.refused` `{ group: 'candidate' }` 2. `expect(points).toHaveLength(4)`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-lock-candidate-input.test.ts`. Expected: TC-R1-46-27 (b) FAILS (`w.configure` has no effect on `TRUST_PROXY_HOPS`: the right password gives `200`). The other tests can pass at once: use the rule of "Test conventions" (remove the rule, see the failure, put it back) and record it. Commit: `git commit -m "test(red): TC-R1-46-26, TC-R1-46-27, TC-R1-46-28, TC-R1-46-50 (candidate), TC-R1-46-33 (candidate)"`.
- [ ] **Step 3: Change `apiEnv`** of `account-world.ts` as in the Interfaces section. Repair the login service only when a test shows a fault.
- [ ] **Step 4: Run** `pnpm --filter api exec vitest run test/login-lock-candidate-input.test.ts test/account-world.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "test(api): login limit of the candidates: login text, IP address, hash work, metrics"`

### Task 8: Candidate change of password and password reset

**Files:**

- Modify: `apps/api/src/account/password/password.service.ts`, `apps/api/src/account/password-reset/password-reset.service.ts`
- Test: `apps/api/test/login-lock-candidate-password.test.ts`
- Modify (existing tests): `apps/api/test/password-change.test.ts`, `apps/api/test/password-reset.test.ts`

**Interfaces:**

- Consumes: `runtime.loginLimit`, `runtime.loginMetrics` (Task 6); `auditContextOf(req, action)` and `anonymousAuditContextOf(req, action)`; `clientIpOf(req)` of `@prb/http`.
- Produces in `PasswordService.commit` (it gets the parameter `ip: string`, which `change` already reads with `clientIpOf(req)`):
  - `take = await loginLimit.take(accountSubject(account.id), ip)`;
  - refused: `await hasher.verify(hasher.dummyHash, current)`, `loginMetrics.refused()`, the log line `login_refused` (`accountId`, `requestId`; no `ip`), `429` with `Retry-After`;
  - a wrong current password: `loginMetrics.failure('password')`; for each entry of `take.locks`: the log line `login_locked` (`accountId`, `scope`, `seconds`, `requestId`), 1 `withAudit` with `auditContextOf(req, { action: 'account.login_locked', objectType: ACCOUNT_OBJECT_TYPE, objectId: account.id, newValue: { scope, seconds } })`, and `loginMetrics.lock(scope)`; then `422` `current_password_wrong`;
  - a right current password: `await loginLimit.succeed(subject, ip)`.
- Produces in `PasswordResetService`:
  - in `complete`, before `consumeVerification`: also make `unlockContext = anonymousAuditContextOf(req, { action: 'account.login_unlock', objectType: ACCOUNT_OBJECT_TYPE, objectId: account.id, newValue: { by: 'password_reset' } })`;
  - in `afterReset` (it gets `unlockContext`), in place of the step `attempts.clear(...)`: 1 step that does `if (await loginLimit.lockActive(subject)) await withAudit(db, unlockContext, () => Promise.resolve());` and then `await loginLimit.unlockAll(subject)`. An error of this step goes into `failures`, as the other steps do (the answer is then `500` with `changeCommitted: true`).

- [ ] **Step 1: Write the failing tests** in `login-lock-candidate-password.test.ts`.
  - `TC-R1-46-29 the change of password uses the counters of the login with the IP address of the request`: `K1` is the cookie of a login of `A1` from `IPA`. The 4 changes with `P2` from `IPA` give `422` `current_password_wrong`. The wrong login from `IPA` gives `401`. Set `calls.verify.length = 0`. The change with `P1` and `P3` from `IPA`: `expectRefused(res, 60)`, `calls.verify` equals `[dummy]`, and the stored hash of `A1` did not change. The login with `P1` from `IPB`: `200` (cookie `K2`). The change with `K2`, `P1` and `P3` from `IPB`: `204`. `await w.auditEvents('account.login_locked')` has length 1 (from the login, the 5th try).
  - `TC-R1-46-29 (lock by the change) the 5th wrong current password writes 1 account.login_locked row`: 5 changes with `P2` from `IPA` give `422`. 1 row with `actor_role: 'candidate'`, `actor_id: a1.id`, `object_id: a1.id`, `new_value: { scope: 'account_ip', seconds: 60 }`, and the `request_id` of the 5th answer.
  - `TC-R1-46-30 a password reset clears each counter and writes account.login_unlock when a lock was there`: (a) after the Given and the reset to `P3` from `IPC` at `T0+10` (use `resetFlow` of `password-reset.test.ts`; move it to `account-flows.ts` if it is not exported): at `T0+11`, `P3` from `IPA` gives `200`. The 4 wrong logins from `IPB` give `401`, and the pair key of `IPB` has no `delayedUntil`. `P3` from `IPB` gives `200`. `await w.auditEvents('account.login_unlock')` has length 1: `actor_role: 'anonymous'`, `actor_id: null`, `object_type: 'candidate_account'`, `object_id: a1.id`, `ip: '203.0.113.9'`, `new_value: { by: 'password_reset' }`, and its `request_id` equals the `request_id` of the row `account.password_reset`. (b) In a new test (`TC-R1-46-30 (b) …`): after 3 wrong logins and the reset, 4 wrong logins from `IPA` give `401` and `P3` gives `200`. `await w.auditEvents('account.login_unlock')` equals `[]`.
- [ ] **Step 2: Change the existing tests.**
  - `password-reset.test.ts`, `TC-R1-06-73 a reset ends all sessions and removes the lock`: add `expect(await w.auditEvents('account.login_unlock')).toHaveLength(1)` with `new_value` `{ by: 'password_reset' }`.
  - `password-reset.test.ts`, `TC-R1-06-73 (Redis error)`: `expect(await w.keys('login:try:*')).toHaveLength(1)` becomes `expect(await w.keys('login:lim:a:*')).toHaveLength(1)`. After the complete: `(await loginLimitOf(c).state('account:' + a1.id))` equals `{ lockedSeconds: 0, failures: 0 }`, where `loginLimitOf(c)` is `c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false }).loginLimit`. `await w.auditEvents('account.login_unlock')` has length 1.
  - `password-change.test.ts`: the helper `attemptKey` (lines 116 to 121) uses `candidateKeys`; line 320 becomes `expect(await w.keys('login:lim:*')).toEqual([])`. `TC-R1-06-76` keeps its steps (the same IP address, within 60 s); where it reads the Redis fields `windowStart` or `lockedUntil` of the old key, it reads `count` of the account key and `delayedUntil` of the pair key.
- [ ] **Step 3: Run** `pnpm --filter api exec vitest run test/login-lock-candidate-password.test.ts test/password-change.test.ts test/password-reset.test.ts`. Expected: FAIL (TC-R1-46-29: `calls.verify` is `[]`, not `[dummy]`; TC-R1-46-30: no row `account.login_unlock`). Commit: `git commit -m "test(red): TC-R1-46-29, TC-R1-46-30, TC-R1-06-73"`.
- [ ] **Step 4: Write the code** of the Interfaces section. Update the comments at the top of the 2 files.
- [ ] **Step 5: Run** the command of Step 3. Expected: PASS. Then `pnpm --filter api exec vitest run test/account-*.test.ts test/password-*.test.ts test/contact-change.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): change of password and password reset of a candidate use the login limit"`

### Task 9: Staff step 1

**Files:**

- Modify: `apps/api/src/staff/staff.runtime.ts`, `apps/api/src/staff/session/staff-login.service.ts`
- Modify (so that the build is green; the behaviour is Task 10): `apps/api/src/staff/me/password.service.ts`, `apps/api/src/staff/me/me.controller.ts`
- Test: `apps/api/test/login-lock-staff.test.ts`
- Modify (existing tests): `apps/api/test/staff-login.test.ts`, `apps/api/test/staff-runtime-pool.test.ts` (the name `passwordTries` in a comment or a check)

**Interfaces:**

- Consumes: `createLoginLimit`, `createLoginMetrics`; the 3 new fields of `StaffConfig` (Task 4); `staffAccountSubject(accountId: string): string` and `staffEmailSubject(email: string): string` of `apps/api/src/staff/session/attempts.store.ts` (no change); `createStaffAttempts` for the second factor (no change).
- Produces:
  - `StaffRuntime.loginLimit: LoginLimit` and `StaffRuntime.loginMetrics: LoginMetrics`. The field `passwordTries` is removed. `secondFactorTries` stays, made with `createStaffAttempts({ prefix: 'staff:try:2f:', maxFailures: config.loginMaxFailures, lockSeconds: config.loginLockSeconds, windowSeconds: config.loginFailureWindowSeconds, … })` as now. The store: `prefix: 'staff:lim:'`, `hmacKey: config.sessionHmacKey`, and the 6 staff settings. The metrics: `createLoginMetrics(options.telemetry, 'staff')`.
  - The order of `StaffLoginService.checkPassword`: `takeIp` (no change: a request that the IP limit refuses runs no hash) → the 2 reads and the generation (no change) → `take = await loginLimit.take(subject, input.ip)` → **refused:** `await hasher.verify(hasher.dummyHash, password)`, the log line `staff_login_refused` (level info: `emailMasked`, `accountId` when an account exists, `requestId`; no `ip`), `loginMetrics.refused()`, `429` with `Retry-After` → **failed** (no account, wrong password, `!canLogIn`, expired first password): the log line `staff_login_failed` and the audit row `staff.login_failed` (no change), `loginMetrics.failure('password')`, then for each entry of `take.locks`: the log line `staff_login_locked` (level warn: `emailMasked`, `accountId` when an account exists, `scope`, `seconds`, `requestId`; no `ip`), 1 `withAudit` with the action `staff.login_locked`, `objectType: STAFF_OBJECT_TYPE`, `objectId` the account ID or `null`, `newValue: { scope, seconds }` (the context of `input.auditOf(account, …)` or `input.anonymousAuditOf(…)`), and `loginMetrics.lock(scope)`; then `401` → **right:** `await loginLimit.succeed(subject, input.ip)`, then the check of the second-factor lock and the rest as now.
  - An error after an allowed take: the locks of the take are recorded in the same way (best effort), then the first error goes on (decision P6).
  - `refuseSecondFactor` also calls `loginMetrics.failure('second_factor')`. Its audit row `staff.login_locked` with `{ factor: 'second_factor' }` does not change, and it adds to no lock counter.
  - In `me/password.service.ts`, only the calls change in this task: the input of `change` gets `ip: string` (the controller gives `clientIpOf(req)`), `passwordTries.take(subject)` → `loginLimit.take(subject, input.ip)`, `passwordTries.succeed(subject)` → `loginLimit.succeed(subject, input.ip)`, and `refuseCurrent` gets the `take` (the call of `fail` is removed; it writes `staff.login_locked` with `{ scope, seconds }` for each entry of `take.locks`). Task 10 adds the dummy verify, the metrics and the tests.

- [ ] **Step 1: Write the failing tests** in `login-lock-staff.test.ts` (world `useStaffWorld()`; the addresses come from `login-lock-world.ts`).
  - `TC-R1-46-40 a wrong step 1 delays the account for 1 IP address only, with staff.login_locked rows`: the 6 wrong tries of `SA1` from `IPA` give `401`. `T0+65` from `IPA` with `Q1`: `expectError(res, 429, 'too_many_requests')`, `retry-after` `'119'`, and `pending` is `undefined`. From `IPB`: `200` `{ next: 'totp' }`. Then the 5 wrong tries of `nobody@prb.example.test` from `IPA` at `T0+100` give `401`. `staff.login_failed` for `SA1`: 6 rows. `staff.login_locked`: 3 rows in order: `expectActor(row, sa1.account, IPA, answer)` with `object_id: sa1.account.id` and `new_value` `{ scope: 'account_ip', seconds: 60 }`; the same with `seconds: 120`; then `actor_role: 'anonymous'`, `actor_id: null`, `object_id: null`, `{ scope: 'account_ip', seconds: 60 }`. The audit counts do not change at the `429`.
  - `TC-R1-46-41 the 20th wrong step 1 locks the account for 60 s, and the IP limit stays`: (a) the 20 give `401`. `T0+1` with `Q1` from `IPA`: `429`, `retry-after` `'59'`. `T0+60`: `200` `{ next: 'totp' }`. `staff.login_locked`: 1 row `{ scope: 'account', seconds: 60 }`. (b) In a new test: 20 wrong step 1 requests from `IPA` with the e-mails `nobody<n>@prb.example.test` (n = 1 to 20) give `401`. Step 1 of `SA1` with `Q1` from `IPA`: `429`. `(await w.auditEvents('staff.login_locked')).filter((row) => row.object_id === sa1.account.id)` equals `[]`, and `calls.verify.length` did not grow at that `429` (the IP limit). From `IPB`: `200`.
  - `TC-R1-46-42 staff step 1 gives the same 401 and the same 429 for a known and an unknown e-mail`: the 5th answers of `SA1` and of `nobody`: `expectError(res, 401, 'unauthorized')`, the same sorted header names, no `retry-after`. Set `calls.verify.length = 0`. (a), (b), (c) at `T0+10`: `429` `too_many_requests`, `retry-after` `'50'`, the same sorted header names, no pending cookie. `calls.verify` equals `[dummy, dummy, dummy]`.
  - `TC-R1-46-34 (staff) a stopped Redis gives 500 and runs no hash`: `await w.stopRedis()`. Step 1 of `SA1` with `Q1`: `expectError(res, 500, 'internal_error')`, `setCookiesOf(res)` equals `[]`, `calls.verify` has length 0, `eventsOf(m, 'staff_login_error')` has length 1 with `errorName`, and the log text has no `sa1@prb.example.test` and `expectNoSecret(m.logs.text, [Q1])`.
  - `TC-R1-46-50 (staff) each path runs exactly 1 verify and makes no hash`: `w.configure({ STAFF_LOGIN_IP_LIMIT: '1000' })`. The 6 paths and the 10 parallel requests of `TC-R1-46-50 (candidate)` (Task 7), with `SA1`, `nobody@prb.example.test` and `PA1` (the account lock). The same checks: path (1) verifies `sa1.account.passwordHash`, the others verify `dummy`, `calls.hash` stays 0, and the first 31 characters of `dummy` and of the hash of `SA1` are equal.
  - `TC-R1-46-33 (staff) the login counters count the wrong tries, the new locks and the refused requests`: a memory handle for the app: `startTelemetry({ exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false }, { serviceName: 'prb-api-admin', exporter: 'memory', memory })`, and `w.m({ telemetry })` (shut it down in `afterAll`). 5 wrong step 1 of `SA1` from `IPA`, 1 refused step 1 from `IPA`, then from `IPB` step 1 with `Q1` and 2 wrong TOTP codes. Expected points with the prefix `prb.login.`: `prb.login.failures` `{ group: 'staff', step: 'password' }` 5; `prb.login.failures` `{ group: 'staff', step: 'second_factor' }` 2; `prb.login.locks` `{ group: 'staff', scope: 'account_ip' }` 1; `prb.login.refused` `{ group: 'staff' }` 1. `toHaveLength(4)`.
- [ ] **Step 2: Change the existing tests of `staff-login.test.ts`.**
  - `TC-R1-07-19 (vle_operator)`: after the 5 tries, `(await w.auditEvents('staff.login_locked'))[0]?.new_value` equals `{ scope: 'account_ip', seconds: 60 }`. The 6th try stays (the same IP address, the clock does not move).
  - `TC-R1-07-64 (first password expiry)`: the same check of `new_value`.
  - `TC-R1-07-21`: new name `TC-R1-07-21 5 wrong passwords delay step 1 for 60 s`. `w.at(5)`: `429`, `retry-after` `'59'`, and `calls.verify` is 6 (the dummy hash). `w.at(63)`: `429`, `'1'`. `w.at(64)`: `200` and a pending cookie. After the `200`: `await w.keys('staff:lim:p:*')` equals `[]` and no account key has the field `count`. The log line check `{ emailMasked: 'sa***@prb.example.test' }` stays, with `expect(locked[0]).not.toHaveProperty('ip')` and `toMatchObject({ scope: 'account_ip', seconds: 60 })`.
  - `TC-R1-07-21 (audit)`: the 2 `new_value` checks become `toStrictEqual({ scope: 'account_ip', seconds: 60 })`. The check `not.toContain('nobody@')` stays.
- [ ] **Step 3: Run** `pnpm --filter api exec vitest run test/login-lock-staff.test.ts test/staff-login.test.ts`. Expected: FAIL (TC-R1-46-40: step 1 from `IPB` gives `429`, not `200`; TC-R1-07-21: `retry-after` is `'899'`). Commit: `git commit -m "test(red): TC-R1-46-40, TC-R1-46-41, TC-R1-46-42, TC-R1-46-34 (staff), TC-R1-46-50 (staff), TC-R1-46-33 (staff), TC-R1-07-19, TC-R1-07-21, TC-R1-07-64"`.
- [ ] **Step 4: Write the code** of the Interfaces section. Update the comment at the top of `staff-login.service.ts` and of `staff.runtime.ts`.
- [ ] **Step 5: Run** `pnpm --filter api exec vitest run test/login-lock-staff.test.ts test/staff-login.test.ts test/staff-second-factor.test.ts test/staff-enrolment.test.ts test/staff-stores.test.ts test/staff-runtime-pool.test.ts test/staff-routes.test.ts && pnpm --filter api typecheck`. Expected: PASS (TC-R1-07-22, TC-R1-07-32 and TC-R1-07-46 pass with no change). `test/staff-password.test.ts` can have failures now: Task 10 repairs them.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff step 1 with a delay per account and IP address and an account lock"`

### Task 10: Staff change of password

**Files:**

- Modify: `apps/api/src/staff/me/password.service.ts`
- Test: `apps/api/test/login-lock-staff-password.test.ts`
- Modify (existing tests): `apps/api/test/staff-password.test.ts`

**Interfaces:**

- Consumes: `runtime.loginLimit`, `runtime.loginMetrics`, the input field `ip` (Task 9).
- Produces in `StaffPasswordService.change`: a refused take does `await hasher.verify(hasher.dummyHash, current)`, `loginMetrics.refused()`, the log line `staff_login_refused` (`accountId`, `requestId`), then `429` with `Retry-After`. `refuseCurrent` also calls `loginMetrics.failure('password')` and, for each new lock, `loginMetrics.lock(scope)`. Its log line `staff_login_locked` has `accountId`, `scope`, `seconds` and `requestId`.

- [ ] **Step 1: Write the failing test** `TC-R1-46-43 the staff change of password uses the counters of step 1` in `login-lock-staff-password.test.ts`: `PU1` is logged in from `IPA` (session `ST`). The 5 `PUT /admin/v1/me/password` with a wrong `currentPassword` from `IPA` give `422` `current_password_wrong`. `staff.login_locked`: 1 row with `new_value` `{ scope: 'account_ip', seconds: 60 }` and the `request_id` of the 5th answer. Set `calls.verify.length = 0`. A 6th change with the right current password from `IPA`: `429`, `retry-after` `'60'`, and `calls.verify` equals `[dummy]`. Step 1 of `PU1` with `Q4` from `IPA`: `429`, `retry-after` `'60'`. From `IPB`: `200` `{ next: 'totp' }`.
- [ ] **Step 2: Change the existing tests of `staff-password.test.ts`.**
  - `TC-R1-07-84 the password rules, and 5 wrong current passwords lock the login`: the last step 1 uses `{ ip: IPA }` in place of `'203.0.113.24'` (the delay is for the same IP address). Add: step 1 from `'203.0.113.24'` with the current password gives `200`.
  - `TC-R1-07-84 (audit)`: `expect(locked[0]?.new_value).toStrictEqual({ scope: 'account_ip', seconds: 60 })`.
- [ ] **Step 3: Run** `pnpm --filter api exec vitest run test/login-lock-staff-password.test.ts test/staff-password.test.ts`. Expected: FAIL (`calls.verify` is `[]`, not `[dummy]`). Commit: `git commit -m "test(red): TC-R1-46-43, TC-R1-07-84"`.
- [ ] **Step 4: Write the code.** Update the comment at the top of the file.
- [ ] **Step 5: Run** the command of Step 3. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): staff change of password uses the login limit"`

### Task 11: Staff: second-factor state and `loginLock` in the GET

**Files:**

- Modify: `apps/api/src/staff/session/attempts.store.ts`, `apps/api/src/staff/admin/staff-admin.service.ts`, `apps/api/src/staff/admin/staff-admin.controller.ts`
- Test: `apps/api/test/login-lock-staff-view.test.ts`
- Modify (existing tests): `apps/api/test/staff-admin.test.ts`, `apps/api/test/staff-stores.test.ts`

**Interfaces:**

- Produces in `StaffAttempts` (`attempts.store.ts`; the scripts and the 4 functions that exist do not change):
  - `state(subject: string): Promise<{ lockedSeconds: number; failures: number }>` — 1 `HMGET` of `count`, `windowStart`, `lockedUntil`. `lockedSeconds` is the rest of the lock, rounded up, or 0. `failures` is `count` when a lock is active, or when no lock is set and `windowStart + window > now`; else 0.
  - `clear(subject: string): Promise<void>` — `DEL` of the key.
- Produces in `staff-admin.service.ts`:
  - `export interface LoginLockView { lockedSeconds: number; failures: number }`
  - `export type StaffDetailView = StaffView & { loginLock: LoginLockView }`
  - `get(call: AdminCall, id: string): Promise<StaffDetailView>` — after the `withAudit` read (1 row `staff.read`, no change), it adds `loginLock`.
  - `private async loginLockOf(id: string): Promise<LoginLockView>` — `a = await loginLimit.state(staffAccountSubject(id))`, `b = await secondFactorTries.state(staffAccountSubject(id))`; the result is `{ lockedSeconds: Math.max(a.lockedSeconds, b.lockedSeconds), failures: a.failures + b.failures }`.
  - `list` does not change: a list item has no `loginLock`.
- The route `GET /admin/v1/staff/:id` keeps `@RequirePermission('staff.manage', { kind: 'all' })`. Its return type is `Promise<StaffDetailView>`.

- [ ] **Step 1: Write the failing tests.**
  - In `staff-stores.test.ts`: `TC-R1-46-44 (store) the second-factor store gives its state and clears it`: with `tries('staff:try:2f:')` and a subject: no try gives `{ lockedSeconds: 0, failures: 0 }`. After 3 × (`take`, `fail`) at `T0`: `{ lockedSeconds: 0, failures: 3 }`. After 2 more: at `T0+100`, `{ lockedSeconds: 800, failures: 5 }`. A second subject with 2 × (`take`, `fail`) at `T0`: at `T0+899`, `failures: 2`; at `T0+900`, `failures: 0`. After `clear(subject)`: `{ lockedSeconds: 0, failures: 0 }`, `lockedSeconds(subject)` is 0, and `await redis.keys('staff:try:2f:*')` has 1 key (the second subject).
  - In `login-lock-staff-view.test.ts`: `TC-R1-46-44 a super admin sees the login lock of 1 account, and the list does not have it`: after the Given, at `T0+10`, `SA1` reads the 4 accounts: `res.body.loginLock` is `{ lockedSeconds: 0, failures: 0 }` (`PU1`), `{ lockedSeconds: 0, failures: 3 }` (`PU2`), `{ lockedSeconds: 50, failures: 20 }` (`PA1`), `{ lockedSeconds: 0, failures: 5 }` (`PU3`). Each item of `GET /admin/v1/staff` has no key `loginLock`. The audit counts grow by 1 `staff.read` for each read of 1 account, 1 `staff.list_read`, and 0 changes. `JSON.stringify` of the 5 bodies matches no `/\d+\.\d+\.\d+\.\d+/` and has no `$argon2id$`.
  - `TC-R1-46-44 (second factor) the lock of the second factor shows in loginLock`: in a new test: step 1 of `PU2` with `Q5` and 5 wrong TOTP codes at `T0` (each with the pending cookie; the 5th ends it). At `T0+100`, the GET of `PU2` gives `loginLock` `{ lockedSeconds: 800, failures: 5 }`.
  - In `staff-admin.test.ts`, change `TC-R1-07-82`: `expect(one.body).toStrictEqual({ ...expected, loginLock: { lockedSeconds: 0, failures: 0 } })`. The check of the list items (`VIEW_KEYS`) stays.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-lock-staff-view.test.ts test/staff-stores.test.ts test/staff-admin.test.ts`. Expected: FAIL (`store.state is not a function`; `loginLock` is `undefined`). Commit: `git commit -m "test(red): TC-R1-46-44, TC-R1-07-82"`.
- [ ] **Step 3: Write the code.**
- [ ] **Step 4: Run** the command of Step 2. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): loginLock in the read of 1 staff account"`

### Task 12: Staff: the unlock route and the 2FA reset

**Files:**

- Modify: `apps/api/src/staff/admin/staff-admin.service.ts`, `apps/api/src/staff/admin/staff-admin.controller.ts`
- Test: `apps/api/test/login-lock-staff-unlock.test.ts`
- Modify (existing tests): `apps/api/test/staff-routes.test.ts` (the route lists of TC-R1-07-56)

**Interfaces:**

- Consumes: `loginLockOf` (Task 11); `loginLimit.claimUnlock`, `loginLimit.unlockAll` (Task 3); `secondFactorTries.clear` (Task 11); `ReasonDto` of `staff-admin.dto.ts`; `notSelf`, `reasonOf`, `noChange`, `staffNotFound` of `staff-admin.service.ts`; `findStaffById(db, id)` of `@prb/staff`.
- Produces:
  - The route in `StaffAdminController`:

    ```ts
    @RequirePermission('staff.manage', { kind: 'all' })
    @Post(':id/login-unlock')
    @HttpCode(204)
    loginUnlock(
      @Param('id', new ParseUUIDPipe()) id: string,
      @Body() body: ReasonDto,
      @Req() req: Request,
    ): Promise<void>
    ```

  - `StaffAdminService.loginUnlock(call: AdminCall, id: string, reason?: string): Promise<void>`, inside `guarded`. The order:
    1. `notSelf(call, id)` → `409` `self_change_refused`.
    2. `reasonOf(reason)` → `422` `reason_required`.
    3. `findStaffById(db, id)`; no account → `404` `staff_not_found`.
    4. `claim = await loginLimit.claimUnlock(subject)`; `undefined` → `409` `no_change`.
    5. In `try … finally { await claim.release().catch(() => undefined) }`:
       1. `before = await this.loginLockOf(id)`; `failures === 0 && lockedSeconds === 0` → `409` `no_change`.
       2. `await withAudit(db, call.auditOf({ action: 'staff.login_unlock', objectType: STAFF_OBJECT_TYPE, objectId: id, oldValue: before, newValue: { by: 'unlock' }, reason, reasonRequired: true }), () => Promise.resolve())`. An error here gives `500`, and Redis is not changed.
       3. `await loginLimit.unlockAll(subject)`, then `await secondFactorTries.clear(subject)`.
       4. The log line `staff_login_unlock` (level info: `accountId` = the actor, `targetId` = the target, `requestId`; no reason text).
  - `StaffAdminService.resetTotp` (the 2FA reset): after `totpSteps.clear(id)`, `before = await this.loginLockOf(id)`. When `before.failures > 0 || before.lockedSeconds > 0`: 1 `withAudit` with `call.auditOf({ action: 'staff.login_unlock', objectType: STAFF_OBJECT_TYPE, objectId: id, oldValue: before, newValue: { by: 'totp_reset' }, reason: why, reasonRequired: true })`, then `unlockAll`, `secondFactorTries.clear` and the log line `staff_login_unlock`. Else no row and no Redis write.

- [ ] **Step 1: Write the failing tests** in `login-lock-staff-unlock.test.ts`. `unlock(m, cookie, id, body, options?)` sends `POST /admin/v1/staff/<id>/login-unlock`.
  - `TC-R1-46-45 a super admin clears the login lock with a reason, and 1 audit row records it`: `SA1` is logged in from `IPC` (`w.login(m, sa1, { ip: IPC })`). After the Given, at `T0+65`: the unlock of `PU1` with `{ reason: 'Ticket 5521, user called' }` from `IPC` gives `204` and an empty body. `staff.login_unlock`: 1 row with `expectActor(row, sa1.account, IPC, res)`, `object_type: 'staff_account'`, `object_id: pu1.account.id`, `reason: 'Ticket 5521, user called'`, `old_value` `{ lockedSeconds: 55, failures: 20 }`, `new_value` `{ by: 'unlock' }`. `await w.auditChanges()` has no new row. Step 1 of `PU1` with `Q4` from `IPA` gives `200`, and `w.login(m, pu1, { ip: IPA })` passes. The unlock of `PU2` with `{ reason: 'Ticket 5522' }` gives `204`; there are then 2 rows; `w.login(m, pu2, { ip: IPB })` passes. `eventsOf(m, 'staff_login_unlock')` has length 2, each with `accountId: sa1.account.id` and the `targetId`, and `m.logs.text` has no `Ticket 5521`.
  - `TC-R1-46-46 the unlock refuses no change, the own account, a bad reason, a bad target and another Origin`: record the audit counts and `w.dump()` before each refused request, and check that both are equal after it. (a) `PU1` (no try), reason `x`: `409` `no_change`. (b) the own ID of `SA1` after 3 wrong step 1 of `SA1` from `ipn(1)`: `409` `self_change_refused`, and `(await m.runtime().loginLimit.state('account:' + sa1.account.id)).failures` is 3. (c) `PU2` (3 failures) with `{}` and with `{ reason: '   ' }`: `422` `reason_required`; with a reason of 1001 code points: `400` `bad_request`. (d) `randomUUID()`: `404` `staff_not_found`. (e) the ID `abc`: `400` `bad_request`. (f) `PU2` with `{ reason: 'x', id: pu1.account.id }`: `400` `bad_request`. (g) `PU2` with `origin: 'https://portal.prb.example.test'`: `403` `forbidden`. Last: `PU2` with a reason of 1000 code points: `204`, 1 new row `staff.login_unlock`, and the state of `PU2` is `{ lockedSeconds: 0, failures: 0 }`.
  - `TC-R1-46-47 only a super admin with a session can unlock or read the lock`: `PU2` has an account lock (20 wrong step 1 from `ipn(1)` to `ipn(20)`). Record the audit counts and `w.dump()` after the sessions exist. The unlock of `PU2` with a valid reason: as `PA1` and as `PU1`: `expectError(res, 403, 'forbidden')`. As `VO1` (`w.sessionFor(m, vo1)`): `401`. With no cookie: `401` `unauthorized`. With only the pending cookie of step 1 of `SA1`: `401` `unauthorized`. `GET /admin/v1/staff/<PU2>` as `PA1`: `403`. `w.auditEvents('staff.login_unlock')` equals `[]`, and the keys `staff:lim:*` and their values did not change (compare the `hgetall` of each key). The route check: `m.app.get(StaffRouteCheck).routes()` has 1 entry with `method: 'POST'` and `path: '/admin/v1/staff/:id/login-unlock'`, `isPublic: false`, and `access` equal to `[{ kind: 'permission', code: 'staff.manage', scope: { kind: 'all' } }]` (use the shape that `access.decorators.ts` gives).
  - `TC-R1-46-48 2 unlocks at the same time give 1 audit row, and a failed audit write keeps the lock`: (a) `SA1` and `SA2` are logged in, and `PU1` has an account lock. `Promise.all` of the 2 unlocks: the sorted statuses are `[204, 409]`, and the `409` is `no_change`. `SA1` again: `409` `no_change`. Exactly 1 row `staff.login_unlock`. The test runs (a) 20 times (a new lock of `PU1` each time: 20 wrong step 1 from 20 addresses with `STAFF_LOGIN_IP_LIMIT=1000`; clear the row count with a new watermark value, that is, compare `rows.length` before and after). (b) `PU1` is locked again. `withBlockedAudit(w, 'staff.login_unlock', () => unlock(…))`: `500` `internal_error`, no new row, and step 1 of `PU1` gives `429`. After the block: the unlock gives `204` and 1 new row. `await w.keys('staff:lim:u:*')` equals `[]` after each request.
  - `TC-R1-46-49 the 2FA reset clears the login lock and writes staff.login_unlock when a lock or a count was there`: `PU1` has the Given of TC-R1-46-45. At `T0+65`: `POST /admin/v1/staff/<PU1>/totp-reset` with `{ reason: 'Phone lost, ticket 4411' }`: `204`. `staff.totp_reset`: 1 row. `staff.login_unlock`: 1 row with `expectActor(row, sa1.account, IPA, res)`, the same `request_id`, `reason: 'Phone lost, ticket 4411'`, `old_value` `{ lockedSeconds: 55, failures: 20 }`, `new_value` `{ by: 'totp_reset' }`. Step 1 of `PU1` with `Q4` from `IPA`: `200` `{ next: 'enrol' }`. The 2FA reset of `PU2` (no try) with a reason: `204`, 1 more `staff.totp_reset`, and still 1 `staff.login_unlock`.
  - In `staff-routes.test.ts` (TC-R1-07-56): add `'POST /admin/v1/staff/:id/login-unlock'` to `ADMIN_ROUTES` (in its sorted place) and the entry `['POST /admin/v1/staff/:id/login-unlock', 'post', `${STAFF}/${id}/login-unlock`, { reason }]` to `protectedCalls()`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-lock-staff-unlock.test.ts test/staff-routes.test.ts`. Expected: FAIL (the unlock gives `404` `not_found`: no route). Commit: `git commit -m "test(red): TC-R1-46-45, TC-R1-46-46, TC-R1-46-47, TC-R1-46-48, TC-R1-46-49, TC-R1-07-56"`.
- [ ] **Step 3: Write the code** of the Interfaces section. Update the comment at the top of the service and of the controller.
- [ ] **Step 4: Run** `pnpm --filter api exec vitest run test/login-lock-staff-unlock.test.ts test/staff-routes.test.ts test/staff-admin.test.ts test/staff-admin-grants.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): login unlock of a staff account by a super admin, also at the 2FA reset"`

### Task 13: No secret in rows, logs, metrics and Redis

**Files:**

- Test: `apps/api/test/login-lock-secrets.test.ts`
- Modify: a product file only when the test shows a leak

- [ ] **Step 1: Write the test** `TC-R1-46-32 (candidate) no audit value, log line, metric attribute or Redis value of the login limit has a secret` and `TC-R1-46-32 (staff) …` (2 tests, 1 for each world, each with a memory handle as in Tasks 7 and 9).
  - The candidate test runs the steps of TC-R1-46-21, TC-R1-46-22 (a), TC-R1-46-25 and TC-R1-46-30 (a). The staff test runs the steps of TC-R1-46-40 and TC-R1-46-45.
  - `const texts = [...IPs of the run, '9876500001', '9876500002', '9876500003', '9876500004', '98******01', 'WBPRB26R0000001', 'sa1@prb.example.test', 'nobody@prb.example.test', 'sa***@prb.example.test', P1, P2, P3, Q1, Q2, '$argon2id$']`.
  - Rows: for each row of `w.auditEvents()` and `w.auditChanges()`, `JSON.stringify([row.old_value, row.new_value])` (and `old_row`, `new_row`) contains no entry of `texts`. The rows `staff.login_failed` are not in this check for the masked e-mail only (their `new_value` `{ emailMasked }` is the R1-07 rule): check them for the other entries.
  - Log lines: for each line whose `event` is in `['login_locked', 'login_refused', 'staff_login_locked', 'staff_login_refused', 'staff_login_unlock']`: `expect(line).not.toHaveProperty('ip')`, and `JSON.stringify(line)` contains no full mobile number, no full e-mail address, no registration number, no IP address of the run and no password. The masked login and the account ID are allowed. The run has 1 line or more of each event of its group.
  - Metrics: for each point whose metric starts with `prb.login.`: each attribute key is in `['group', 'step', 'scope']`, and each attribute value is in `['candidate', 'staff', 'password', 'second_factor', 'account', 'account_ip']`.
  - Redis: `await w.dump()` contains no entry of `texts`, no account ID of the run, and no IP address of the run. Each key that starts with `login:lim:` or `staff:lim:` matches `/^(login|staff):lim:[apu]:[0-9a-f]{64}$/`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-lock-secrets.test.ts`. Expected: PASS at once when Tasks 6 to 12 obey the Interfaces. Use the rule of "Test conventions": add `ip: input.ip` to the line `login_locked` for a moment, see the test fail, and remove it. Commit: `git commit -m "test(red): TC-R1-46-32"` (the message records that the test passed at once and which rule was removed for the check).
- [ ] **Step 3: Repair** each leak that the test shows, in the file that makes it. Run the test again. Expected: PASS.
- [ ] **Step 4: Commit** only when Step 3 changed a file: `git commit -m "fix(api): no secret in the lines of the login limit"`.

### Task 14: The timing test

**Files:**

- Test: `apps/api/test/timing/login-lock-timing.test.ts`

**Interfaces:**

- Consumes: the timing run of `apps/api/vitest.timing.config.ts` (1 file at a time), the pattern of `apps/api/test/timing/login-timing.test.ts` (an app on a real port, `fetch`, `performance.now()`, `median`, `annotate`).

- [ ] **Step 1: Write the test** `TC-R1-46-51 (timing) the answer time of a refused login does not show the password or the account`.
  - World `useAccountWorld()` (the fake clock stays at `T0`, so a delay does not end), `w.configure({ BOT_CHECK_IP_FREE: '100000', BOT_CHECK_DEVICE_FREE: '100000' })`, `A1` and `A2` with the real Argon2id settings of `S1`.
  - Set-up: 5 wrong logins of `A2` from `IPB` (the delay of the pair `A2` and `IPB`).
  - The paths: (1) `A1` with `P2` from `IPA`, expected `401`; (2) `9876500003` with `P2` from `IPA`, expected `401`; (3a) `A2` with `P1` (a wrong password for `A2`) from `IPB`, expected `429`; (3b) `A2` with the right password of `A2` from `IPB`, expected `429`.
  - 5 warm-up requests, then 30 rounds; each round sends 1 request of each path in the order (1), (2), (3a), (3b). After each 4 rounds, the test calls `loginLimit.unlockAll('account:' + a1.id)` and `loginLimit.unlockAll('login:9876500003')` on the store of the runtime of the app (so (1) and (2) never get a delay). The delay of `A2` stays.
  - `expect(times.get(path)).toHaveLength(30)` for each path. `expect(Math.abs(median(path) - median(path1))).toBeLessThan(50)` for (2), (3a) and (3b). `await annotate(JSON.stringify(report), 'timing')` with the 4 medians, rounded to 0.1 ms.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run --config vitest.timing.config.ts test/timing/login-lock-timing.test.ts`. Expected: PASS at once (Task 6 gives the dummy verify). Use the rule of "Test conventions": remove the dummy verify of the refused path in `login.service.ts` for a moment, see the test fail for (3a) and (3b), and put it back. Commit: `git commit -m "test(red): TC-R1-46-51"` (the message records the check).
- [ ] **Step 3: Run** `pnpm --filter api run test:timing:ci` 3 times. Expected: PASS each time. If it fails on a slow computer, do not make the limit larger: give the result to the lead agent (the limit of 50 ms is a proposed value of the test designer).

### Task 15: Portal e2e

**Files:**

- Modify: `apps/portal/e2e/profile/services.ts`
- Create: `apps/portal/e2e/account/log-in-lock.spec.ts`
- Modify (existing test): `apps/portal/e2e/account/log-in.spec.ts`

**How the IP address reaches the API today (checked in the code):** the browser calls `/candidate/v1/…` on the 1 origin. The e2e proxy (`apps/portal/e2e/profile/proxy.ts`) adds its remote address (`127.0.0.1`) at the end of `X-Forwarded-For` and sends the request to `C`. The portal server (Next.js) does not call `C` for the login. `C` has `TRUST_PROXY_HOPS=1`, so `req.ip` is `127.0.0.1` for each browser context. An `X-Forwarded-For` header of a context is the first entry: with 1 hop it is not trusted (this is the rule that TC-R1-46-27 pins).

**Interfaces:**

- Produces: in `services.ts`, `TRUST_PROXY_HOPS: '2'` in `env` (the settings of `C`) and `trustProxyHops: 2` for `O`. No change of `proxy.ts`, of the API or of the portal app. The stack then has 2 trusted hops, as production has (the CDN or WAF, then the load balancer: design §16.1). A browser context sets `extraHTTPHeaders: { 'x-forwarded-for': '<ip>' }`: this entry is the entry that the CDN adds in production. A context with no header keeps `127.0.0.1` (the header then has 1 entry), so the other e2e tests do not change.
- Consumes: `formatWait(lang, seconds)` of `apps/portal/lib/account-format.ts`; `record(context)` of `e2e/account/recorder.ts`; `logInOnPage` of `e2e/account/flows.ts`; the helpers `logInStatus`, `nextLogIn`, `summary` of `log-in.spec.ts` (move them to `e2e/account/flows.ts` and import them in both files); `expectNoAxeViolations` of `e2e/helpers.ts`.

- [ ] **Step 1: Write the failing tests** in `log-in-lock.spec.ts`. `contextWithIp(browser, ip, options?)` is `browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-forwarded-for': ip }, ...options })`.
  - `TC-R1-46-60 the log-in page shows the wait after 5 wrong tries`: a context with `203.0.113.7`, `REC = record(context)`, `REC.addSecret(A1.password)`. On `/log-in`: 5 log-ins with `9876500001` and `Wrong-Password-1`: each last status is `401`, and the summary contains the text of TC-R1-44-42 (`LOGIN_FAILED`). The 6th log-in with the right password: the last status is `429`. The header `retry-after` of that answer is a number `s` with `45 <= s <= 60`. The summary contains `` `Too many wrong tries. Try again in ${formatWait('en', String(s))}.` `` (give `formatWait` the header text as the page does). `page.getByRole('main')` does not contain `LOGIN_FAILED` and contains no text `Welcome`. `await expect(page).toHaveURL(`${ORIGIN}/log-in`)`. `await REC.expectNoLeak(await accounts.logs())`.
  - `TC-R1-46-61 the wait message is in Bengali with Bengali digits`: a context with `203.0.113.8`. The same steps on `/bn/log-in`. The summary contains `` `অনেকবার ভুল চেষ্টা হয়েছে। ${formatWait('bn', String(s))} পরে আবার চেষ্টা করুন।` ``. The text of the summary matches no `/[0-9]/`. `await expectNoAxeViolations(page)`.
  - `TC-R1-46-62 the owner logs in from another IP address while the first address waits`: context `X` with `203.0.113.7`: 5 wrong log-ins, then 1 more (the summary shows the wait message). Context `Y` with `203.0.113.8` and `record(Y)`: log in with `9876500001` and the right password: `await expect(pageY).toHaveURL(`${ORIGIN}/profile`)`, `pageY.getByRole('main')` shows `ANANYA MONDAL`, no text `Too many wrong tries`, and the answers of `POST /candidate/v1/session` in the recorder of `Y` end with status `200`.
- [ ] **Step 2: Change `TC-R1-44-44`** in `log-in.spec.ts`: the constant `LOCKED` is removed. `expect(seconds).toBeGreaterThanOrEqual(45)` and `toBeLessThanOrEqual(60)`. The 2 text checks become ``toContainText(`Too many wrong tries. Try again in ${formatWait('en', String(seconds))}.`)`` (for the second context, read the `retry-after` of its own `429`).
- [ ] **Step 3: Run** the portal e2e run for the 2 files (see `apps/portal/package.json` and `playwright.config.ts` for the command and the project; for example `pnpm --filter portal exec playwright test e2e/account/log-in-lock.spec.ts e2e/account/log-in.spec.ts`). Expected: TC-R1-46-62 FAILS (`Y` gets `429`: both contexts have `127.0.0.1`). TC-R1-46-60, TC-R1-46-61 and TC-R1-44-44 pass when Task 6 is merged in the branch. Commit: `git commit -m "test(red): TC-R1-46-60, TC-R1-46-61, TC-R1-46-62, TC-R1-44-44"`.
- [ ] **Step 4: Change `services.ts`** as in the Interfaces section. Update the comment of `proxy.ts` and of `services.ts` (the 2 hops).
- [ ] **Step 5: Run** the full portal e2e run (`pnpm --filter portal run test:e2e`, or the script name of `apps/portal/package.json`). Expected: PASS, no skipped test.
- [ ] **Step 6: Commit.** `git commit -m "test(portal): e2e of the log-in wait message and of 2 IP addresses"`

### Task 16: Console e2e

**Files:**

- Create: `apps/console/e2e/admin/sign-in-lock.spec.ts`

**How the IP address reaches the API today (checked in the code):** the browser calls `POST /admin/v1/session` on the 1 origin. `one-origin.ts` adds `127.0.0.1` at the end of `X-Forwarded-For` and sends the request to `M` (`TRUST_PROXY_HOPS=1`). The console server (Next.js) calls `M` only for server pages, with 1 `X-Forwarded-For` entry (`apps/console/lib/admin-api.server.ts`); it is not in the path of the sign-in. Other console tests use `extraHTTPHeaders` with 1 hop, so the setting of the stack does not change.

**Interfaces:**

- Consumes: `control.mStart(env?: Record<string, string>)` and `control.reset()` of `apps/console/e2e/admin/control.ts` (they exist); the fixtures `world` and `control` of `fixtures.ts`; `world.seed('SA1')`.
- Produces: no product change and no change of `services.ts`. The test starts `M` with `await control.mStart({ TRUST_PROXY_HOPS: '2' })`. The fixture (or the test, in `finally`) calls `control.reset()`, which starts `M` again with the default settings.

- [ ] **Step 1: Write the failing test** `TC-R1-46-63 the sign-in page shows the wait after 5 wrong passwords`: `const sa1 = await world.seed('SA1')`; `await control.mStart({ TRUST_PROXY_HOPS: '2' })`; a context with `extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.7' }`. On `/sign-in`: 5 sign-ins with `sa1.email` and `wrong-password-123`: each status of `POST /admin/v1/session` is `401`, and the summary contains `The e-mail address or the password is not correct.` The 6th sign-in with `sa1.password`: the status is `429`, and the header `retry-after` is a number from 1 to 60. The summary contains `Too many tries. Try again after 1 minute.` `await expect(page).toHaveURL(/\/sign-in(\?|$)/)`. The visible text of `body` does not contain `203.0.113.7`, `sa1@` twice (only the value of the e-mail field can have it: check `page.locator('body').innerText()`), `locked`, `password is correct` or `account`. The cookies of the context have no `__Host-prb_staff_pending`.
- [ ] **Step 2: Run** the console e2e run for the file (see `apps/console/package.json` and `playwright.config.ts`; for example `pnpm --filter console exec playwright test e2e/admin/sign-in-lock.spec.ts`). Expected: PASS when Task 9 is merged in the branch (the console text exists since R1-24). Use the rule of "Test conventions": run the test 1 time against `main` (or with the take of step 1 removed for a moment) and see it fail. Commit: `git commit -m "test(red): TC-R1-46-63"` (the message records the check).
- [ ] **Step 3: Run** the full console e2e run. Expected: PASS, no skipped test.

### Task 17: Documents and the removal of old text

**Files:**

- Modify: `README.md`, `.env.example`
- Modify: `docs/superpowers/plans/items/R1-06-candidate-accounts.test-cases.md`, `docs/superpowers/plans/items/R1-07-staff-accounts.test-cases.md`, and the test-case file of R1-44 (find it with the ID `TC-R1-44-44`)
- Test: `apps/api/test/login-lock-docs.test.ts`

- [ ] **Step 1: Write the failing test** `TC-R1-46-12 the README and .env.example have the 6 new settings, the rules, the unlock route and the metric names`. It reads the 2 files from the repository root (`new URL('../../../README.md', import.meta.url)`).
  - `.env.example`: for each of `LOGIN_DELAY_BASE_SECONDS=60`, `LOGIN_ACCOUNT_MAX_FAILURES=20`, `LOGIN_ACCOUNT_LOCK_SECONDS=60`, `STAFF_LOGIN_DELAY_BASE_SECONDS=60`, `STAFF_LOGIN_ACCOUNT_MAX_FAILURES=20`, `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS=60`: 1 line `# <text>` (the form of the lines 98 to 100 of the file).
  - `README.md`: each of the 6 names is in a table row that also has its bounds and default (`1 to 900`, `Default 60`; `10 to 40`, `Default 20`; `60 to 300`, `Default 60`). The text has `60, 120, 240, 480`, `900`, `POST /admin/v1/staff/:id/login-unlock`, `prb.login.failures`, `prb.login.locks`, `prb.login.refused`, `login:lim:a:`, `login:lim:p:`, `staff:lim:a:` and `staff:lim:p:`. The text has no `login:try:` and no `staff:try:pw:`.
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/login-lock-docs.test.ts`. Expected: FAIL (no line `# LOGIN_DELAY_BASE_SECONDS=60`). Commit: `git commit -m "test(red): TC-R1-46-12"`.
- [ ] **Step 3: Write the documents.**
  - `.env.example`: the 3 candidate lines after line 100, the 3 staff lines after line 125.
  - `README.md`, the candidate part (near the lines 1203 to 1221 and 1444): the 2 counters, the growth 60, 120, 240, 480 and 900 s, the account lock, the window from the last try, the `429` with 1 verify of the dummy hash, the audit rows `account.login_locked` and `account.login_unlock`, the new rows of the settings table, the Redis keys of decision P2, and decision P8 (the old keys end by their TTL).
  - `README.md`, the staff part (near the lines 2149 to 2151, 2225 and 2252): the same rules with the `STAFF_LOGIN_*` settings, the IP limit and the second-factor lock that do not change, the field `loginLock` of `GET /admin/v1/staff/:id`, the route `POST /admin/v1/staff/:id/login-unlock` (permission `staff.manage`, a reason, `204`, `409` `no_change`, `409` `self_change_refused`), the audit rows `staff.login_locked` (`{ scope, seconds }`) and `staff.login_unlock` (`{ by }`), and the operation "clear the lock of a staff account".
  - `README.md`, the telemetry part: the 3 metric names with their attributes.
  - `README.md`, the part for operations (reverse proxy): `TRUST_PROXY_HOPS` must be the exact count of the trusted proxies. A value that is too high lets a client choose its IP address and so avoid the pair delay; a value that is too low makes all clients 1 IP address.
  - The 3 test-case files: change each test case of the section "Changed existing test cases" as that section says, with the note "changed by R1-46".
- [ ] **Step 4: Run** `pnpm --filter api exec vitest run test/login-lock-docs.test.ts && pnpm format:check`. Expected: PASS.
- [ ] **Step 5: Search for old text.** Run a search for `login:try`, `staff:try:pw`, `passwordTries`, `LOGIN_FAIL_LUA`, `LOGIN_TAKE_LUA` and `locked 900 s after 5 wrong tries` in `apps/` and `packages/`. Expected: only `staff:try:pw:` in `attempts.store.ts` (the type of `prefix`) and in `staff-stores.test.ts`. Update each comment that describes the old lock.
- [ ] **Step 6: Commit.** `git commit -m "docs: login limit settings, rules, unlock route and metrics"`

### Task 18: Item gate and pull request

- [ ] **Step 1: Run all checks.** `pnpm lint && pnpm typecheck && pnpm format:check && pnpm test`, the timing run of `apps/api`, and the e2e runs of `apps/portal` and `apps/console`. Expected: PASS, no skipped test. Line coverage of `apps/api` is 80 % or more.
- [ ] **Step 2: Check the test cases.** Each of the 43 IDs `TC-R1-46-01` to `TC-R1-46-63` of the test-case file is at the start of a test name: `TC-R1-46-01` to `10` (Tasks 1 to 3), `11` (Task 4), `12` (Task 17), `20` to `25`, `31`, `34` (Task 6), `26` to `28`, `50`, `33` (Tasks 5, 7 and 9), `29`, `30` (Task 8), `32` (Task 13), `40` to `42` (Task 9), `43` (Task 10), `44` (Task 11), `45` to `49` (Task 12), `51` (Task 14), `60` to `62` (Task 15), `63` (Task 16).
- [ ] **Step 3: Run the item gate.** `item-gate` with `{ itemId: 'R1-46', base: 'main', specSections: ['§14', '§16'] }`. Repair each confirmed "important" finding with a failing test first. Run the gate again until `passed` is `true`.
- [ ] **Step 4: Pull request.** Fill in the template. Set R1-46 to `review` in `ROADMAP.md`. The pull request text lists the points of the next section that the owner must answer.

---

## Points for the lead and the owner

1. **The IP address of a browser context in the e2e tests (lead ruling 2).** With `TRUST_PROXY_HOPS=1` it is not possible: each e2e stack has 1 real proxy that adds `127.0.0.1` as the last entry, and that entry is the only trusted one. The plan uses `TRUST_PROXY_HOPS=2` in the e2e stacks (portal: `services.ts`, for all tests; console: only in the test, with `control.mStart`). The `X-Forwarded-For` header of a context is then the entry of the first trusted proxy (the CDN of design §16.1). No API code, no proxy code and no web app code changes. This is not the value 1 that the ruling names. The other choice is a change of the 2 e2e proxies, which is test-only logic.
2. **Log lines without the IP address.** TC-R1-46-32 forbids an IP address in `login_locked` and `staff_login_locked`. The R1-06 line `login_locked` has `ip` today, and TC-R1-06-52 checks it. The plan removes `ip` from these lines and changes that check. The request log line and the audit row keep the IP address (the `requestId` joins them).
3. **A lock after an error (decision P6).** A take that sets a delay, and whose hash work then fails, still writes the audit row and the log line of the lock. Thus TC-R1-06-54 (500) now expects 1 `login_locked` line and 1 audit row, not 0.
4. **The order of the staff unlock (decision P7).** The audit row is written first, then Redis is cleared. If Redis fails after the audit row, the answer is `500`, the row `staff.login_unlock` exists, and the lock stays; a second request clears it and writes a second row. The claim key lives 10 s at most.
5. **`unlockAll` always adds 1 to the epoch.** The staff unlock route gives `409` `no_change` only from `loginLock` (the account counter and the second factor), as the accepted proposal 4 says. When it gives `204`, it also clears each pair delay of the account.
6. **`pairUntil` can be too late in 1 rare case** (a right login that ran at the same time as the wrong login that set the delay of the same IP address). A password reset in the next 60 s then writes 1 row `account.login_unlock` although no delay is active.
7. **Metrics.** A wrong current password of a change of password counts in `prb.login.failures` with `step: 'password'`. A lock of the second factor does not count in `prb.login.locks` (the brief gives only the scopes `account` and `account_ip`).
8. **The account counter can be forgotten while a pair delay runs** (rule 5 of the test-case file, as written: each counter has its own window). With 1 IP address at the cap, the account count starts again at each try (1 try in 900 s).
9. **Existing tests that change and are not in the section "Changed existing test cases":** the full expected config objects of `config.test.ts` and `staff-config.test.ts` (3 new fields); the Redis key patterns in `account-login-bot-check.test.ts`, `queue-redis.test.ts`, `password-change.test.ts`, `password-reset.test.ts`, `login-timing.test.ts` (TC-R1-06-51 expects 2 keys for each login, not 1) and `staff-login.test.ts`; the route lists of TC-R1-07-56; `TC-R1-06-56` (the helper `resetCounters`).
10. **Values of the test-case file that differ from the worlds:** `T0` (`2026-12-15` in the file, `2026-12-08` in the worlds) and `IPC` (`203.0.113.9` in the file, `198.51.100.9` in `account-world.ts`). The new tests use their own address constants and `w.at(seconds)`.
11. **TC-R1-46-26 (c)** expects `400` for a login in Bengali digits from the R1-06 parser (`parseLogin` of `@prb/accounts`). The planner did not run it. If the parser accepts Bengali digits, the test case goes back to the lead.
12. **A lock that is active at the deployment is dropped** (decision P8).

## Design conflicts

None with the design document: §16 and §14 give no number and no rule for a login lock, and the plan obeys each rule of §16 (server-side permission check, no secret, no technical detail) and §14 (1 audit row for each new lock and each unlock).

One earlier owner value changes. It is not in the design document, but the owner gave it:

- **Source:** R1-06 owner value "locked 900 s after 5 wrong tries" and the UX owner answer 7 of R1-44 ("locked for 15 minutes after 5 wrong tries"); R1-07 answer Q15 A ("a lock per account").
- **Decision:** 5 wrong tries lock the account for 15 minutes.
- **Problem:** R1-46 replaces it: 5 wrong tries from 1 IP address give a delay of 60 s that grows to 900 s, for that IP address only; 20 wrong tries from all IP addresses lock the account for 60 s. The portal then shows "Try again in 1 minute", not "15 minutes" (TC-R1-44-44).
- **Proposal:** the owner approves the brief decisions D1 to D9 and the 5 accepted proposals of the test designer before the merge. All numbers are settings, so the owner can give other values with no code change.
