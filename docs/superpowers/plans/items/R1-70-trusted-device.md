# R1-70 Trusted-device cookie for sign-in: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each implementer follows superpowers:test-driven-development (`docs/process/delivery.md` §2 step 4).

**Goal:** A device that signed in before can sign in during an account lock of R1-46. An attacker who keeps an account locked with a slow stream of wrong tries (about 6 IP addresses, 1 try each minute) then no longer stops the owner. The candidate login and the staff login both get the trust. The trust skips only the lock of scope `account`. It skips no other check.

**Architecture:** A new Redis module `apps/api/src/common/login-trust/` holds the cookie codec and the trust store. The candidate runtime and the staff runtime each make 1 store with their own key prefix (`login:trust:`, `staff:trust:`), HMAC key and settings. The take script of the login limit (R1-46) gets a flag `trusted`. The login services read the trust before the take and write a new trust after the session exists. The services that change a password or reset a second factor revoke all trusts of the account. The key names and the revoke script are in `@prb/accounts`, so that the break-glass command of `@prb/staff` uses the same keys (as `login-limit-keys.ts` of R1-46). No migration, no PostgreSQL row at a login and no new audit action: a trust is a Redis record, as a session is.

**Tech Stack:** TypeScript, NestJS, ioredis (Lua scripts with `defineCommand`), `node:crypto` (HMAC-SHA256, `timingSafeEqual`), Zod settings, the meter of `@prb/telemetry`, Vitest with real PostgreSQL and Redis (`@prb/testing`, `@prb/test-world`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §16 (security) and §14 (audit log). Requirement: `ROADMAP.md` row R1-70 and the note "R1-46 follow-ups". Test cases: `docs/superpowers/plans/items/R1-70-trusted-device.test-cases.md` (40 cases, the 12 readings, the brief rules B1 to B10 and the section "Changed existing test cases").

**Lead rulings (2026-12-16):**

- Candidates and staff both get the trust. For staff, only step 2 or the enrolment verify sets it (they make the session). Step 1 never sets it.
- The store is in Redis, as the sessions are. Redis holds only keyed hashes. Each key has a bounded TTL. No `SCAN` and no `KEYS`.
- The proposals of the test designer are accepted: the cap of devices for each account (the oldest trust is dropped), the trusted-try limit (reading 12), the binding to the stored password hash (reading 11), and rule B8 (the current-password check of the password change honours the trust). B8 is open question 1 for the owner; the recommendation is "yes".
- The trusted take skips only the lock of scope `account`. It still counts the try. It still obeys the pair delay, the bot check, the staff IP limit and the second-factor lock.
- A login text with no account does the same Redis work and the same hash work as an account.
- Not in this item: the OTP limit keys (R1-71) and the login subject link (R1-72).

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

- Do not change `.github/workflows/ci.yml`, an existing migration, or an existing i18n key in `packages/ui/i18n`. This item adds no i18n key and no UI text.
- No migration. The central migration number `0022` stays free.
- Do not change `packages/notify/src/otp/keys.ts` (R1-71). Do not change the subject functions `accountSubject`, `loginSubject`, `staffAccountSubject` and `staffEmailSubject` (R1-72).
- Never log a cookie value, a token, a signature, a secret or a candidate value. The new log lines have the account ID, the request ID, `by`, `errorName` and `errorCode` only. A service never gets the raw `Cookie` header: the controller gives it the checked token.
- Redis holds only keyed hashes (HMAC-SHA256). No key name and no value of a trust has a token, a cookie value, a login text, an account ID or an IP address in clear.
- Each trust key has a TTL of at most `life + 60` s. No `SCAN` and no `KEYS` in product code.
- No setting turns off the account lock or makes each cookie trusted. Each number of the rules is a setting.
- The trust is not a session. No guard reads the trust cookie.
- No test-only code path in the API. A test makes an error with `vi.spyOn` on the store object of the runtime, or with the option `hasher` of the world.
- TDD: for each task, the `test(red)` commit comes before the code commit. The name of each test starts with its test case ID. A change of an existing test is also committed red first.
- Run the commands from the repository root `/home/user/prb-portal`.

## Review Focus

No Review Focus line of the build plan names R1-70. Review Focus 5 (owner R1-05) has the rule "the response does not show whether an account exists". This plan pins that rule for the trust with these test steps:

- Task 4 Step 1: `TC-R1-70-28` (the same `429` and `401`, the same Redis command names and key counts, and 1 verify, for a known and an unknown login with a trust cookie), `TC-R1-70-25` and `TC-R1-70-27`.
- Task 6 Step 1: `TC-R1-70-43` (the same for staff step 1).
- Task 4 Step 1: `TC-R1-70-23` (the `401` that ends a trust is equal to a `401` with no cookie).

## Decisions of the planner

- **P1. Names.** Module directory `apps/api/src/common/login-trust/` with `trust-cookie.ts`, `login-trust.scripts.ts` and `login-trust.store.ts`. Cookies: `__Host-prb_trust` (candidates) and `__Host-prb_staff_trust` (staff). Key prefixes: `login:trust:` and `staff:trust:`.
- **P2. The cookie value.** `<token>.<sig>`: `token` is `randomBytes(32).toString('base64url')` (43 characters). `sig` is the base64url of HMAC-SHA256(`hmacKey`, `"login-trust:v1:" + token`) (43 characters). The value has exactly 87 characters. `hmacKey` is `SESSION_HMAC_KEY` or `STAFF_SESSION_HMAC_KEY`: no new secret (reading 2). The label makes a session token (HMAC of `"session:" + token`) a different value.
- **P3. Keys.** For a prefix `<p>`, a token `t` and an account ID `id`, with `h(x)` = hex HMAC-SHA256(`hmacKey`, `x`):
  - record key `<p><h("login-trust:token:" + t)>`: a hash with the fields `acct` (`h("login-trust:account:" + id)`), `pw` (`h("login-trust:password:" + JSON.stringify([id, passwordHash]))`), `gen`, `createdAt`, `endsAt` (epoch ms of the service clock), and, after a wrong try, `fails` and `failAt`;
  - index key `<p>a:<h("login-trust:account:" + id)>`: a sorted set of the record keys of the account, with the score `createdAt`;
  - generation key `<p>g:<h("login-trust:account:" + id)>`: a number text. A missing key is `'0'`.

  The record value has a keyed hash of the account ID, not the account ID (reading 3 permits the ID; the lead ruling "only keyed hashes" is stricter).

- **P4. TTL.** `ttlSeconds = lifeSeconds + 60` (`LOGIN_LIMIT_CLEAN_UP_SECONDS`). The create script sets it on the record key and the index key, and on the generation key when that key exists. The revoke script sets it on the generation key. Thus the generation key never ends before a record of its account. The clock of the service decides the end of a trust (`now < endsAt`); the TTL only removes old keys.
- **P5. The generation and the order.** `revokeAll` deletes each record of the index, deletes the index and adds 1 to the generation, in 1 script. `create` gets the generation that the caller read before, and makes no record when the generation is not that value now. Each login reads the trust generation before it reads the account row that the step uses (candidate login: next to the session generation; staff step 2 and the enrolment verify: the first read after the IP limit). Each service that revokes does it after it ended or rotated the sessions. Thus a trust made by a login that started before a revocation is never valid (reading 10, `TC-R1-70-05`, `TC-R1-70-33`).
- **P6. The binding (reading 11).** `check` is true only when `pw` of the record is the keyed hash of the stored password hash now. A login rehash (new Argon2 settings) changes the stored hash: the login binds its new trust to the hash after the rehash, and the trusts of the other devices of the account end. This is fail-closed and rare (only after a change of the Argon2 settings).
- **P7. The trusted-try limit (reading 12).** A wrong password with a valid trust of the account calls `fail`. The `maxFailures`th call for 1 token in `windowSeconds` (from the last call) deletes the record. The settings are `*LOGIN_MAX_FAILURES` and `*LOGIN_FAILURE_WINDOW_SECONDS` of R1-46: no new setting.
- **P8. The take.** `take(subject, ip, { trusted: true })` is not refused by `lockedUntil`. It is refused by `delayedUntil` with the rest of the pair delay only. It counts on both counters and can set a new delay or lock (reading 7). The result has `passedAccountLock: true` when an account lock was active. The field is absent in each other result, so the R1-46 tests with `toEqual({ allowed: true, locks: [] })` do not change.
- **P9. The same work for an unknown login.** When the request has a well-formed trust cookie with a good signature, `check` runs 1 time for an account and for a login text with no account (then with the subject text and the dummy hash, and the result is `false`). A cookie with a bad form or a bad signature, and 2 cookies of the name, make no Redis call (`TC-R1-70-27`). The call of `fail` runs only when the trust of that account was valid: only the holder of a valid cookie of the account can see that 1 extra Redis call, and that holder knows the account.
- **P10. Errors.** An error of `generation` or `check` gives `500` (fail closed, `TC-R1-70-38` (c)). An error of `create` after the session exists gives 1 log line `login_trust_error` and the normal answer with no trust cookie (`TC-R1-70-38` (b)). An error of `revokeAll` after a committed change gives `500` with `changeCommitted: true`, as the other steps after the commit; the binding (P6) keeps the old trusts not valid (`TC-R1-70-32`).
- **P11. No new audit action (design §14).** A login writes no new audit row. A revocation is a step after a change that already writes its audit row (`account.password_change`, `account.password_reset`, `staff.password_change`, `staff.totp_reset`, `staff.totp_reset_cli`). Its `old_value`, `new_value` and `audit_change` rows do not change. The tests `TC-R1-70-30`, `-31`, `-45` and `-47` show those rows, and `TC-R1-70-20`, `-21`, `-40` and `-41` show that a login adds no row. See "Points for the lead and the owner" point 10.

## File Structure

```
packages/accounts/src/login-trust-keys.ts                key names, TTL, LOGIN_TRUST_REVOKE_LUA     (Task 2)
packages/accounts/src/index.ts                           the new exports                            (Task 2)
apps/api/src/common/login-trust/
  trust-cookie.ts             makeTrustValue(), readTrustValue(), trustTokenOf(), trustCookieText() (Task 2)
  login-trust.scripts.ts      the Lua scripts create, check, fail                                   (Task 2)
  login-trust.store.ts        createLoginTrust(), the types                                         (Task 2)
apps/api/src/common/login-limit/login-limit.scripts.ts, login-limit.store.ts   the flag trusted     (Task 3)
apps/api/src/common/login-limit/login-metrics.ts         trusted()                                  (Task 3)
apps/api/src/config.ts                                   2 new candidate settings                   (Task 1)
packages/staff/src/config.ts                             2 new staff settings; trustSeconds         (Tasks 1, 7)
apps/api/src/account/account.runtime.ts                  loginTrust                                 (Task 4)
apps/api/src/account/session/login.service.ts, session.controller.ts                               (Task 4)
apps/api/src/account/password/password.service.ts, password.controller.ts                          (Task 5)
apps/api/src/account/password-reset/password-reset.service.ts                                      (Task 5)
apps/api/src/staff/staff.runtime.ts                      loginTrust                                 (Task 6)
apps/api/src/staff/session/staff-login.service.ts, staff-session.controller.ts,
  enrolment.service.ts, enrolment.controller.ts                                                    (Task 6)
apps/api/src/staff/me/password.service.ts, me.controller.ts                                        (Task 7)
apps/api/src/staff/admin/staff-admin.service.ts          resetTotp                                  (Task 7)
packages/staff/src/login-trust.ts, totp-reset.ts, run-cli.ts, index.ts                             (Tasks 6, 7)
apps/api/test/login-trust-*.test.ts, login-trust-world.ts, login-trust-staff-world.ts   the tests
apps/portal/e2e/account/log-in-trust.spec.ts                                                       (Task 8)
apps/console/e2e/admin/sign-in-trust.spec.ts                                                       (Task 8)
README.md, .env.example, the test-case files of R1-70, R1-06 and R1-07                             (Task 9)
```

## Task order

| Task | Subject                                               | Test cases                                | Needs   | Can run in parallel with |
| ---- | ----------------------------------------------------- | ----------------------------------------- | ------- | ------------------------ |
| 1    | The settings                                          | 10                                        | —       | 2, 3                     |
| 2    | The cookie codec and the trust store                  | 01, 02, 03, 04, 05, 06                    | —       | 1, 3                     |
| 3    | The flag `trusted` of the take, and the metric        | 07                                        | —       | 1, 2                     |
| 4    | Candidate login                                       | 20 to 29, 34, 36, 38, 43 (f)              | 1, 2, 3 | 6                        |
| 5    | Candidate password change and password reset          | 30, 31, 32, 33, 35, 37 (candidate)        | 4       | 6, 7                     |
| 6    | Staff login: step 1, step 2 and the enrolment verify  | 40, 41, 42, 43 (a) to (e), 44, 46, 48 (b) | 1, 2, 3 | 4, 5                     |
| 7    | Staff password change, 2FA reset, break-glass command | 45, 47, 48 (a), 37 (staff)                | 6       | 5                        |
| 8    | Portal e2e and console e2e                            | 60, 61, 62                                | 5, 7    | 9                        |
| 9    | Documents, then the item gate                         | 11                                        | 1 to 7  | 8                        |

Parallel groups: {1, 2, 3}, then {4 → 5} with {6 → 7}, then {8, 9}. Tasks 4 and 5 change only files of `apps/api/src/account` and the candidate tests. Tasks 6 and 7 change only files of `apps/api/src/staff`, `packages/staff` and the staff tests. The 2 groups share only the test file `apps/api/test/login-trust-secrets.test.ts` (Task 5 writes the candidate test, Task 7 adds the staff test): when the 2 groups run at the same time, Task 7 adds its test after Task 5 is merged into the branch. The 2 e2e files of Task 8 are in 2 apps and can be written in parallel.

## Test conventions of this plan

- The conventions of the R1-46 plan apply: `T0` of the worlds, `w.at(seconds)` (a fraction is permitted), the addresses `IPA`, `IPB`, `IPC` and `ipn(n)` of `apps/api/test/login-lock-world.ts` and `login-lock-staff-world.ts`, `recordingHasher(calls)` (`VERIFY`), `dummyOf(app)`, `expectError`, `expectRefused`, `headerNames`, and `w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' })` before `w.c()`.
- `apps/api/test/login-trust-world.ts` (Task 4) and `apps/api/test/login-trust-staff-world.ts` (Task 6) add:
  - `TRUST_SET_COOKIE` = `/^__Host-prb_trust=([A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/` and `STAFF_TRUST_SET_COOKIE` (the same with `__Host-prb_staff_trust`). The attribute order is the order of `cookieText` of `@prb/http` (`Max-Age` is last). See "Test-case edits" point 1.
  - `jar()`: a cookie jar (`D1`, `D2`, `D3`). `jar.header()` gives the `Cookie` text or `undefined`. `jar.keep(res)` keeps the session cookie, the pending cookie and the trust cookie of an answer (a `Max-Age=0` deletes the cookie). It does not keep the device cookie of the bot check. `jar.trust()` gives the trust cookie value or `undefined`. `sendOn(app, jar, method, path, options)` sends with the jar and keeps the answer.
  - `trustOf(res)`: the value of the trust cookie of an answer, or `undefined`. It expects at most 1 match.
  - `lock(app, w, login)` (candidate) and `lockStaff(m, w, seeded)`: `w.at(0)`, then 1 wrong login (staff: 1 wrong step 1) from each of `ipn(1)` to `ipn(20)` with no cookie. An optional first address number gives `ipn(21)` to `ipn(40)` and so on.
  - `redisCommands(app)` (`REDISCMD`): `vi.spyOn(runtime.redis, 'sendCommand')`. It records the name of each command and its key count (for `evalsha` and `eval`: the second argument), and counts the commands with an argument that starts with `login:trust:` or `staff:trust:`. It records no other argument. `restore()` removes the spy.
- A store error in a test: `vi.spyOn(runtimeOf(c).loginTrust, 'create').mockRejectedValueOnce(new Error('test'))` (the services read `this.runtime.loginTrust` at each call). A pause after the verify: a `hasher` wrapper whose `verify` waits for a promise of the test after the inner verify.
- `TA1`, `TA1b`, `TA2`, `TS1`, `TU1`: the trust cookies of a normal sign-in at `w.at(-3600)`, as the test-case file says.
- A test that passes at once in its red step is recorded in the commit message. Then the implementer removes the rule in the code for a moment, sees the test fail, and puts the rule back (build plan Task 7 Step 6).

---

### Task 1: The settings

**Files:**

- Modify: `apps/api/src/config.ts`, `packages/staff/src/config.ts`
- Test: `apps/api/test/login-trust-config.test.ts`

**Interfaces:**

- `CandidateConfig` gets `loginTrustSeconds: number; // 86400 to 7776000, default 2592000` and `loginTrustMaxDevices: number; // 1 to 20, default 5`. `candidateSchema` gets `LOGIN_TRUST_SECONDS: wholeNumber(86400, 7776000, 2592000)` and `LOGIN_TRUST_MAX_DEVICES: wholeNumber(1, 20, 5)`, after `LOGIN_ACCOUNT_LOCK_SECONDS`.
- `StaffConfig` gets the same 2 fields. `staffSchema` gets `STAFF_LOGIN_TRUST_SECONDS: wholeNumber(86400, 7776000, 2592000)` and `STAFF_LOGIN_TRUST_MAX_DEVICES: wholeNumber(1, 20, 5)`, after `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS`.

- [ ] **Step 1: Write the failing test** `TC-R1-70-10 the 4 trust settings have bounds and defaults, and no setting turns off the lock` in `login-trust-config.test.ts`. `S1` is `accountTestEnv()` with the candidate group values and `S7` is `staffTestEnv()` with the admin group values, as `apps/api/test/login-limit-config.test.ts` makes them.
  - (a) No new setting: `loadApiConfig(S1).candidate` has `loginTrustSeconds` `2592000` and `loginTrustMaxDevices` `5`. `loadApiConfig(S7).staff` has the same 2 values.
  - (b) For each of the 4 settings: the lowest value and the highest value load (`86400`, `7776000`; `1`, `20`). Each of the values 1 below, 1 above, `''`, `'0'`, `'-1'`, `'3e6'`, `'2592000.5'` and `'30d'` throws `ConfigError` with `names` `toEqual([<that setting>])`, and `error.message` is equal for each bad value of 1 setting (so it has no value).
  - With `API_GROUP=candidate`, `STAFF_LOGIN_TRUST_SECONDS: '30d'` loads. With `API_GROUP=admin`, `LOGIN_TRUST_SECONDS: '30d'` loads.
  - The test reads the source text of `apps/api/src/config.ts` and `packages/staff/src/config.ts`: the only setting names that contain `TRUST` are the 4 new names and `TRUST_PROXY_HOPS`. With `NODE_ENV` `development` and `test`, the loaded config has the same 2 fields and no other field whose name contains `trust` (case-insensitive) except `trustProxyHops`.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/login-trust-config.test.ts`. Expected: FAIL, `loginTrustSeconds` is `undefined`. Commit: `git commit -m "test(red): TC-R1-70-10"`.
- [ ] **Step 3: Add the 4 settings** to the 2 schemas and the 2 config objects.
- [ ] **Step 4: Run** the same command, then `cd apps/api && npx vitest run test/config.test.ts test/login-limit-config.test.ts` and `pnpm --filter @prb/staff exec vitest run test/config.unit.test.ts`. Expected: PASS. A test that compares the full config object gets the 2 new fields (commit that test change first, red).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): settings of the trusted-device cookie"`

### Task 2: The cookie codec and the trust store

**Files:**

- Create: `packages/accounts/src/login-trust-keys.ts`, `apps/api/src/common/login-trust/trust-cookie.ts`, `apps/api/src/common/login-trust/login-trust.scripts.ts`, `apps/api/src/common/login-trust/login-trust.store.ts`
- Modify: `packages/accounts/src/index.ts` (the exports)
- Test: `apps/api/test/login-trust-cookie.test.ts`, `apps/api/test/login-trust-store.test.ts`

**Interfaces:**

- Consumes: `cookieText(name, value, options?: { maxAgeSeconds?: number }): string` of `@prb/http`; `LOGIN_LIMIT_CLEAN_UP_SECONDS` of `@prb/accounts`.
- Produces in `packages/accounts/src/login-trust-keys.ts` (decisions P3, P4):

```ts
export interface LoginTrustKeyDeps {
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: string; // login:trust: or staff:trust:
}
export function loginTrustAccountHash(deps: LoginTrustKeyDeps, accountId: string): string;
export function loginTrustRecordKey(deps: LoginTrustKeyDeps, token: string): string;
export function loginTrustIndexKey(deps: LoginTrustKeyDeps, accountId: string): string;
export function loginTrustGenerationKey(deps: LoginTrustKeyDeps, accountId: string): string;
export function loginTrustPasswordHash(
  deps: LoginTrustKeyDeps,
  accountId: string,
  passwordHash: string,
): string;
export function loginTrustTtlSeconds(lifeSeconds: number): number; // lifeSeconds + 60
// KEYS: 1 index, 2 generation. ARGV: 1 TTL s. Deletes each member key of the index and the index,
// INCR of the generation, EXPIRE of the generation. Result: the number of deleted records.
export const LOGIN_TRUST_REVOKE_LUA: string;
```

- Produces in `trust-cookie.ts` (decision P2):

```ts
export const TRUST_COOKIE = '__Host-prb_trust';
export const STAFF_TRUST_COOKIE = '__Host-prb_staff_trust';
// A new token and its cookie value <token>.<sig>.
export function makeTrustValue(hmacKey: string): { token: string; value: string };
// The token of a value with the form [A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43} and a good signature,
// else null. It never throws. A well-formed value runs crypto.timingSafeEqual 1 time; a value of
// another form runs it 0 times.
export function readTrustValue(hmacKey: string, text: string): string | null;
// The token of the trust cookie of a Cookie header. undefined: no header, no cookie of the name, 2
// or more cookies of the name, or a value that readTrustValue refuses.
export function trustTokenOf(
  cookieHeader: string | undefined,
  name: string,
  hmacKey: string,
): string | undefined;
// cookieText(name, value, { maxAgeSeconds: lifeSeconds })
export function trustCookieText(name: string, value: string, lifeSeconds: number): string;
```

`trust-cookie.ts` imports `crypto from 'node:crypto'` (the default import) and calls `crypto.timingSafeEqual`, so that a test can spy on it.

- Produces in `login-trust.store.ts`:

```ts
export interface LoginTrustDeps {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: 'login:trust:' | 'staff:trust:';
  lifeSeconds: number; // *LOGIN_TRUST_SECONDS
  maxDevices: number; // *LOGIN_TRUST_MAX_DEVICES
  maxFailures: number; // *LOGIN_MAX_FAILURES (the trusted-try limit, decision P7)
  windowSeconds: number; // *LOGIN_FAILURE_WINDOW_SECONDS
  now: () => Date;
}
// The account of a trust: its ID and its stored password hash now.
export interface TrustAccount {
  id: string;
  passwordHash: string;
}
export interface LoginTrust {
  // The trust generation of the account: a text, '0' when the key is not there. 1 GET.
  generation(accountId: string): Promise<string>;
  // A new trust with a full life. undefined: the generation is not the given generation now (a
  // revocation came after the read), and no record is made. replaces: the token of the trust
  // cookie of the request; its record is deleted only when it is a record of the same account.
  // Over the cap, the oldest records of the account are deleted. 1 Lua script.
  create(input: {
    account: TrustAccount;
    generation: string;
    replaces?: string;
  }): Promise<{ token: string; value: string } | undefined>;
  // true: the record of the token is there, is of this account, has the generation of the account
  // now, has the password hash of the account now, and now < endsAt. Read only. 1 Lua script
  // with 2 keys (the record and the generation), also when the result is false.
  check(token: string, account: TrustAccount): Promise<boolean>;
  // 1 wrong password with the trust. true: this call was the maxFailures-th in the window, and
  // the record is deleted. false: counted, or no record. 1 Lua script.
  fail(token: string, accountId: string): Promise<boolean>;
  // Ends all trusts of the account (LOGIN_TRUST_REVOKE_LUA). 1 Lua script, no key scan.
  revokeAll(accountId: string): Promise<void>;
}
export function createLoginTrust(deps: LoginTrustDeps): LoginTrust;
```

- The scripts of `login-trust.scripts.ts` (commands `loginTrustCreate`, `loginTrustCheck`, `loginTrustFail`; `revokeAll` registers `loginTrustRevoke` with `LOGIN_TRUST_REVOKE_LUA`):
  - `LOGIN_TRUST_CREATE_LUA`. `KEYS`: 1 new record, 2 index, 3 generation, 4 old record (the new record key again when there is no `replaces`). `ARGV`: 1 `acct`, 2 `pw`, 3 generation, 4 now ms, 5 `endsAt` ms, 6 TTL s, 7 cap. Rules, in this order: (1) when `(GET KEYS[3] or '0') ~= ARGV[3]`: result `0`, no write. (2) When `KEYS[4] ~= KEYS[1]` and `HGET KEYS[4] acct == ARGV[1]`: `DEL KEYS[4]` and `ZREM KEYS[2] KEYS[4]`. (3) `HSET` of `acct`, `pw`, `gen`, `createdAt`, `endsAt`; `EXPIRE KEYS[1]`. (4) `ZADD KEYS[2] <now> KEYS[1]`. (5) While `ZCARD KEYS[2] > cap`: `ZPOPMIN`, and `DEL` of that member. (6) `EXPIRE KEYS[2]`, and `EXPIRE KEYS[3]` (no effect when the key is not there). Result `1`.
  - `LOGIN_TRUST_CHECK_LUA`. `KEYS`: 1 record, 2 generation. `ARGV`: 1 `acct`, 2 `pw`, 3 now ms. `HMGET` of `acct`, `pw`, `gen`, `endsAt` and `GET` of the generation, always. Result `1` only when each of the 4 compares is true (`now < endsAt`), else `0`. No write.
  - `LOGIN_TRUST_FAIL_LUA`. `KEYS`: 1 record, 2 index. `ARGV`: 1 now ms, 2 window ms, 3 max failures. No record: result `0`. `fails` is forgotten when `now >= failAt + window`. `fails + 1`: when it is `>= max`, `DEL KEYS[1]`, `ZREM KEYS[2] KEYS[1]`, result `1`; else `HSET` of `fails` and `failAt`, result `0`. The script does not change the TTL.
  - An unexpected script result throws `new Error('unexpected_redis_result')`.

- [ ] **Step 1: Write the failing codec test** in `login-trust-cookie.test.ts` (no Redis). `KC` and `KS` are `testPassword('kc')` and `testPassword('ks')` of `@prb/testing`.
  - `TC-R1-70-01 the trust value is signed, has 87 characters and names no account`: (a) 1000 calls of `makeTrustValue(KC)`: `new Set(values).size` is `1000`; each value matches `/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/`; `readTrustValue(KC, value)` is `token`, and `value.startsWith(token + '.')`. The base64url decode of each token has 32 bytes. (b) With `vi.spyOn(crypto, 'timingSafeEqual')` (the default export of `node:crypto`):
    - for 1 value, each of the 86 positions outside the `.` with 1 changed character (another character of the base64url set): `null`, and 1 call of the spy for each;
    - a value of `makeTrustValue(KS)` read with `KC`, and `'u1' + value.slice(2)` (87 characters, an account ID in it): `null`, and 1 call of the spy for each;
    - the values of 86 and 88 characters, `''`, `'A'.repeat(4096)`, a value with `+`, `/`, `=` or a space in place of 1 character, a value with no `.`, a value with 2 `.`, `'null'`, and a session token of 43 characters: `null`, and 0 calls of the spy.

    No call throws.

  - In the same test: `trustTokenOf(undefined, TRUST_COOKIE, KC)`, a header with no trust cookie, `prb_trust=<value>`, `__Host-prb_staff_trust=<value>`, `__Host-prb_trust=` and a header with 2 cookies `__Host-prb_trust` (the good value and a forged value, in each order) give `undefined`. `a=b; __Host-prb_trust=<value>; c=d` gives the token. `trustCookieText(TRUST_COOKIE, value, 2592000)` is `` `__Host-prb_trust=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000` `` and has no `Domain`.
- [ ] **Step 2: Write the failing store tests** in `login-trust-store.test.ts`. The file starts 1 Redis with `startOwnRedis()`, runs `FLUSHALL` before each test, and has a fake clock (`at(seconds)`). `store(changes?)` makes a store with the key `KH1`, the prefix `login:trust:`, `lifeSeconds` 2592000 (`LIFE`), `maxDevices` 5, `maxFailures` 5 and `windowSeconds` 900. `U1` is `{ id: 'u1', passwordHash: 'hash-1' }` and `U2` is `{ id: 'u2', passwordHash: 'hash-2' }`. `make(s, account, replaces?)` is `s.create({ account, generation: await s.generation(account.id), replaces })` and expects a result.
  - `TC-R1-70-02 Redis holds only keyed hashes of a trust, with an end time`: `t1 = make(U1)` at `T0`. `check(t1.token, U1)` is `true` at `T0+LIFE-0.001` and `false` at `T0+LIFE`. At `T0+1`: `check(t1.token, U2)` is `false`; `check(makeTrustValue(KH1).token, U1)` is `false`. Each key of `redis.keys('*')` matches `/^login:trust:(a:|g:)?[0-9a-f]{64}$/`. `dumpRedis(redis)` contains none of `'u1'`, `'9876500001'`, `'203.0.113'`, `'hash-1'`, `t1.token`, `t1.value`, the signature part of `t1.value`, and `Buffer.from(t1.token, 'base64url').toString('hex')`. `redis.ttl(key)` of each key is `> 0` and `<= LIFE + 60`. A store with `KH2` and `make(U1)` makes key names that are not in the key list of `KH1`.
  - `TC-R1-70-02 [binding and tries] a trust is bound to the password hash and ends at the 5th wrong try`: `check(t1.token, { id: 'u1', passwordHash: 'hash-9' })` is `false`. For a new trust `t`: 4 calls `fail(t.token, 'u1')` give `false` and `check` stays `true`; the 5th gives `true`, `check` is `false`, and the index has no member for it. For a new trust: 4 calls at `T0`, then 1 call at `T0+900` gives `false` (a new window). `fail` of an unknown token gives `false` and makes no key.
  - `TC-R1-70-03 an account has at most LOGIN_TRUST_MAX_DEVICES trusts, and the oldest is dropped`: `s1 = make(U2)`. `make(U1)` at `T0`, `T0+1`, ..., `T0+5` (`t1` to `t6`): `check(t1)` is `false`; `t2` to `t6` are `true`; `redis.zcard(loginTrustIndexKey(deps, 'u1'))` is `5`; exactly 6 record keys (`/^login:trust:[0-9a-f]{64}$/`) are in Redis (5 of `u1` and `s1`); `check(s1.token, U2)` is `true`. A store with `maxDevices` 1 (after `FLUSHALL`): 2 creates, only the second token is valid. A store with `maxDevices` 20: 21 creates, 20 tokens are valid and the first is not. The TTL of the index key is `> 0` and `<= LIFE + 60`.
  - `TC-R1-70-04 revokeAll ends all trusts of 1 account in 1 script, with no key scan`: `t1`, `t2`, `t3` of `U1` and `s1` of `U2`. With `vi.spyOn(redis, 'sendCommand')`: `revokeAll('u1')` sends exactly 1 command. Then `check` of `t1`, `t2`, `t3` is `false` and `check(s1.token, U2)` is `true`. A second `revokeAll('u1')` resolves. `t4 = make(U1)`; `check(t4.token, U1)` is `true`. No recorded command of the store client in the whole test has the name `scan` or `keys` (the test reads Redis with another client). The TTL of the generation key is `> 0` and `<= LIFE + 60`.
  - `TC-R1-70-05 a trust made from a read before a revocation is not valid`: (a) `g = await s.generation('u1')`; `await s.revokeAll('u1')`; `await s.create({ account: U1, generation: g })` is `undefined`, and no record key is in Redis. (b) 20 runs: `g = await s.generation('u1')`, then `const [made] = await Promise.all([s.create({ account: U1, generation: g }), s.revokeAll('u1')])`. In each run, after both calls: when `made` is defined (the create ran first, and the revoke then deleted its record), `await s.check(made.token, U1)` is `false`; when `made` is `undefined`, the revoke ran first. In both cases no record key is in Redis, and a `make(U1)` after the run gives a token whose `check` is `true`.
  - `TC-R1-70-06 2 rotations of 1 trust at the same time give 2 new trusts and end the old one`: 10 runs. Each run: `t1 = make(U1)`; `g = await s.generation('u1')`; `Promise.all` of 2 calls `s.create({ account: U1, generation: g, replaces: t1.token })`. Both results are defined, the 2 tokens differ, `check` of both is `true`, `check(t1.token, U1)` is `false`. After the 10 runs `zcard` of the index is `<= 5`. Also: `make(U2, t1.token)` with a valid `t1` of `U1` keeps `t1` valid (a record of another account is not deleted, reading 5).
- [ ] **Step 3: Run** `cd apps/api && npx vitest run test/login-trust-cookie.test.ts test/login-trust-store.test.ts`. Expected: FAIL, the modules `trust-cookie.js` and `login-trust.store.js` are not found. Commit: `git commit -m "test(red): TC-R1-70-01, TC-R1-70-02, TC-R1-70-03, TC-R1-70-04, TC-R1-70-05, TC-R1-70-06"`.
- [ ] **Step 4: Write** `login-trust-keys.ts` and its exports in `packages/accounts/src/index.ts`, then `trust-cookie.ts`, the 3 scripts and the store.
- [ ] **Step 5: Run** the same command and `pnpm --filter @prb/accounts exec vitest run`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): trusted-device cookie codec and trust store"`

### Task 3: The flag `trusted` of the take, and the metric

**Files:**

- Modify: `apps/api/src/common/login-limit/login-limit.scripts.ts`, `apps/api/src/common/login-limit/login-limit.store.ts`, `apps/api/src/common/login-limit/login-metrics.ts`
- Test: `apps/api/test/login-limit-store.test.ts` (1 new test), and the R1-46 test file of `createLoginMetrics` (1 new test; find it with a search for `createLoginMetrics` in `apps/api/test`)

**Interfaces:**

- `LimitTake` becomes:

```ts
export type LimitTake =
  // passedAccountLock is present only when a trusted take passed an active account lock.
  | { allowed: true; locks: NewLock[]; passedAccountLock?: true }
  | { allowed: false; retryAfterSeconds: number };
```

- `LoginLimit.take` becomes `take(subject: string, ip: string, options?: { trusted?: boolean }): Promise<LimitTake>`.
- `LOGIN_LIMIT_TAKE_LUA` gets `ARGV[9]` (`1` trusted, else `0`). Rule 3 becomes: with `trusted`, refuse only when `delayedUntil > now`, with `{0, ceil((delayedUntil - now) / 1000)}`; else the R1-46 rule. The result becomes `{1, 0, delaySeconds, lockSeconds, passed}`, where `passed` is `1` when `trusted` and `lockedUntil > now` before the write. No other rule changes: a trusted take counts on both counters and can set a new delay and a new lock.
- `LoginMetrics` gets `trusted(): void; // prb.login.trusted { group }`.

- [ ] **Step 1: Write the failing tests.**
  - In `login-limit-store.test.ts`: `TC-R1-70-07 a trusted take passes the account lock, counts, and obeys the pair delay`. Subject `S`: 1 take from each of `ipn(1)` to `ipn(20)` at `T0`. At `T0+1`: (a) `take(S, IPA)` gives `{ allowed: false, retryAfterSeconds: 59 }`, and the account count stays `'20'`. (b) `take(S, IPA, { trusted: true })` gives `toEqual({ allowed: true, locks: [{ scope: 'account', seconds: 60 }], passedAccountLock: true })`; the account count is `'21'` and `lockedUntil` is `String(T0 + 61000)`. (c) 4 more trusted takes from `IPA`: each is allowed; the last one has `locks` `[{ scope: 'account_ip', seconds: 60 }, { scope: 'account', seconds: 60 }]` and the pair count `'5'`. (d) 1 more trusted take from `IPA` gives `{ allowed: false, retryAfterSeconds: 60 }`, and both counts do not change. (e) A trusted take from `IPB` is allowed and the account count is `'26'`. (f) At `T0+80`, `take(S, IPC)` gives `toStrictEqual({ allowed: true, locks: [{ scope: 'account', seconds: 60 }] })` (no field `passedAccountLock`), and the account count is `'27'`. Also: a trusted take of a subject with no lock gives `toStrictEqual({ allowed: true, locks: [] })`.
  - In the metrics test file: `TC-R1-70-37 [metric unit] the counter prb.login.trusted has only the attribute group`: with a memory telemetry handle, `createLoginMetrics(handle, 'staff').trusted()` adds 1 data point of `prb.login.trusted` with the attributes `toEqual({ group: 'staff' })`. With `telemetry` `undefined`, `trusted()` does nothing.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/login-limit-store.test.ts` and the metrics test file. Expected: FAIL, (b) is refused with `59`, and `trusted` is not a function. Commit: `git commit -m "test(red): TC-R1-70-07, TC-R1-70-37 (metric unit)"`.
- [ ] **Step 3: Change** the take script, `takeResult`, `take` and `createLoginMetrics`. The store sends `options?.trusted === true ? 1 : 0` as the 9th argument.
- [ ] **Step 4: Run** `cd apps/api && npx vitest run test/login-limit-store.test.ts test/login-limit-delay.test.ts` and the metrics test file. Expected: PASS, with each R1-46 test of those files. A test that counts the counters of `createLoginMetrics` counts 4 (commit that change red first).
- [ ] **Step 5: Commit.** `git commit -m "feat(api): trusted take of the login limit and its metric"`

### Task 4: Candidate login

**Files:**

- Modify: `apps/api/src/account/account.runtime.ts`, `apps/api/src/account/session/login.service.ts`, `apps/api/src/account/session/session.controller.ts`
- Test: `apps/api/test/login-trust-world.ts` (new helpers), `apps/api/test/login-trust-candidate.test.ts`, `apps/api/test/login-trust-candidate-edge.test.ts`
- Changed test: `apps/api/test/account-login.test.ts`

**Interfaces:**

- Consumes: `createLoginTrust`, `LoginTrust`, `TrustAccount` (Task 2); `TRUST_COOKIE`, `trustTokenOf`, `trustCookieText` (Task 2); `take(subject, ip, { trusted })` and `loginMetrics.trusted()` (Task 3); `config.loginTrustSeconds`, `config.loginTrustMaxDevices` (Task 1).
- `AccountRuntime` gets `loginTrust: LoginTrust; // the trusted devices of R1-70 (prefix login:trust:)`. `openAccountRuntime` makes it with `{ redis, hmacKey: config.sessionHmacKey, prefix: 'login:trust:', lifeSeconds: config.loginTrustSeconds, maxDevices: config.loginTrustMaxDevices, maxFailures: config.loginMaxFailures, windowSeconds: config.loginFailureWindowSeconds, now }`.
- `LoginInput` gets `trustToken?: string; // the checked token of the trust cookie of the request (trustTokenOf)`.
- `LoginResult` gets `trustValue?: string; // the value of the new trust cookie; absent when the trust write failed or was refused`.
- `SessionController.login` gives `trustToken` from `trustTokenOf(req.headers.cookie, TRUST_COOKIE, this.runtime.config.sessionHmacKey)` (after the bot check), and, when `result.trustValue` is defined, appends `trustCookieText(TRUST_COOKIE, result.trustValue, this.runtime.config.loginTrustSeconds)` after the session cookie.
- `LoginService.check` changes, in this order:
  1. After `sessions.generation(...)` and before the second `findAccountByLogin`: `const trustGeneration = await loginTrust.generation(known === undefined ? loginSubject(input.login) : known.id)`.
  2. After `subject`: `const trustAccount: TrustAccount = account === undefined ? { id: loginSubject(input.login), passwordHash: hasher.dummyHash } : { id: account.id, passwordHash: account.passwordHash }`, and `const trusted = input.trustToken !== undefined && (await loginTrust.check(input.trustToken, trustAccount))`. With no account the result is always `false`.
  3. `loginLimit.take(subject, input.ip, { trusted })`. When the take has `passedAccountLock`: 1 log line `this.logger.info({ event: 'login_lock_trusted', accountId: account.id, requestId: input.requestId }, 'login lock trusted')` and `loginMetrics.trusted()`.
  4. On the wrong-password path, before `record()`: when `trusted`, `if (await loginTrust.fail(token, account.id))` then 1 log line `{ event: 'login_trust_revoked', accountId, by: 'trusted_failures', requestId }` (level info).
  5. `rehash` returns `Promise<string>`: the new stored hash when it wrote one, else `account.passwordHash`.
  6. After `endPrevious`: `issueTrust`. It calls `loginTrust.create({ account: { id: account.id, passwordHash: <the hash of 5> }, generation: trustGeneration, ...(input.trustToken === undefined ? {} : { replaces: input.trustToken }) })`. `undefined` gives no cookie. An error gives 1 log line `this.logger.error({ event: 'login_trust_error', ...errorFields(error), accountId: account.id, requestId: input.requestId }, 'login trust error')` and no cookie; the login still gives `200`.
- The registration and each guard do not change. The log out: see open question 4 (the owner chose (b): the log out ends the trust of the device).

- [ ] **Step 1: Write the failing tests** in `login-trust-candidate.test.ts` (world `useAccountWorld({ telemetry: { memory } })` where a test reads `METRICS`). First write the helpers of `login-trust-world.ts` ("Test conventions").
  - `TC-R1-70-20 only a successful login sets the trust cookie`: on `D1` from `IPA` at `T0`: (a) a wrong login `401`, (b) `9876500003` `401`, (c) `origin: 'https://evil.example'` `403`, (d) a body `{ login: '9876500001' }` `400`: `trustOf(res)` is `undefined` for each. (e) `P1`: `200`, `res.body` `toStrictEqual({ registrationNumber: 'WBPRB26R0000001' })`, 1 session cookie, exactly 1 `Set-Cookie` that matches `TRUST_SET_COOKIE`, and it does not contain `Domain`. `w.auditCounts()` and the row count of each table of `prb_central` are equal to the values before (e). `(await w.keys('login:trust:*')).filter((k) => /^login:trust:[0-9a-f]{64}$/.test(k))` has length 1. (f) A new app with `BOT_CHECK_IP_FREE: '0'`: `P1` with no solution gives `428` and no trust cookie. (g) Registration step 3 of a new account on `D2` (the flow of `account-flows.ts`): the answers have no `Set-Cookie` that starts with `__Host-prb_trust=`.
  - `TC-R1-70-21 a trusted device logs in during an account lock`: `TA1` on `D1`; `lock(c, w, '9876500001')`. At `T0+1`: `D2` from `IPB` with `P1`: `expectRefused(res, 59)`. `D1` from `IPA` with `P1`: `200`, the normal body, a session cookie, a new trust value that is not `TA1`. `calls.verify` of that request is `[<the hash of A1>]`. `eventsOf(c, 'login_lock_trusted')` has 1 line with `accountId` `u1` and a `requestId`, and with no key `ip`, `loginMasked`, `cookie` or `token`; `expectNoSecret(c.logs.text, [TA1, <new value>, <their tokens>])`. The memory has 1 point of `prb.login.trusted` with `{ group: 'candidate' }`. `w.auditCounts()` did not change after the lock. `D2` from `IPB` again: `200`. Then a new lock (`ipn(21)` to `ipn(40)`), and a login with the saved `TA1` in a new jar: `429` (the replay is not valid).
  - `TC-R1-70-22 a wrong password with a trust counts, and the 5th ends the trust`: `TA1`, lock. On `D1` from `IPA` at `T0+1` to `T0+5`: 5 wrong logins give `401`. `eventsOf(c, 'login_locked')` after the lock: 5 lines with `scope` `account` and 1 line with `scope` `account_ip`. `w.auditEvents('account.login_locked')` has 1 new row with `new_value` `{ scope: 'account_ip', seconds: 60 }`, `actor_role` `candidate`, `actor_id` `u1`, and no new row with `scope` `account`. `eventsOf(c, 'login_trust_revoked')` has 1 line with `by` `trusted_failures`. `T0+6` on `D1` from `IPA` with `P1`: `expectRefused(res, 59)`. `T0+7` on `D1` from `IPB`: `58`. `T0+8` on `D2` from `IPC`: `57`. `calls.verify` of each of the 3 is `[dummy]`.
  - `TC-R1-70-23 the trusted-try limit ends a trust after 5 wrong tries, with no signal`: run 1: `TA1`, lock, at `T0+1` 1 wrong login on `D1` from each of `ipn(31)` to `ipn(34)` (`401`), then `P1` from `ipn(35)`: `200` and a new trust cookie. Run 2 (a second test `TC-R1-70-23 (run 2)`): wrong logins from `ipn(31)` to `ipn(35)` give `401`; 1 line `login_trust_revoked` with `by` `trusted_failures`; `P1` from `ipn(36)` on `D1`: `expectRefused(res, 59)` and `setCookiesOf(res)` has no trust cookie. The 5th `401` and a `401` of a wrong login with no cookie (the account `A2`, no lock): equal status, equal `headerNames`, and bodies equal except `requestId`.
  - `TC-R1-70-24 the bot check still applies to a trusted login`: `BOT_CHECK_IP_FREE: '1'`, `BOT_CHECK_DEVICE_FREE: '1000'`. `TA1`, lock, 1 request of `IPA` before. At `T0+1` on `D1` from `IPA`: `P1` with no `botCheck` gives `428` `bot_check_required`; the fields of the account key of the limit do not change; `calls.verify` is empty for it; no `Set-Cookie` of the trust; `redisCommands` counts 0 trust commands. Then `P1` with a correct solution of a `login` challenge: `200`, a session cookie and a new trust cookie.
  - `TC-R1-70-25 a trust of another account does not pass the lock`: `TA2` on `D3`, `TA1` on `D1` (value saved), lock `A1`. At `T0+1`: (a) `D3` from `IPB`, `9876500001` with `P1`, and (b) with `P2`: `expectRefused(res, 59)`, `headerNames` equal to a refused login with no cookie, `calls.verify` `[dummy]`, the account count stays `'20'`, no trust `Set-Cookie`. (c) `D1` from `IPA`, `9876500002` with the password of `A2`: `200`, and `D1` has a new trust. (d) `T0+2`, `D1` from `IPA`, `9876500001` with `P1`: `expectRefused(res, 58)`. (e) `T0+3` from `IPA`, a new jar with the saved `TA1`: `200`. Then lock `A2` in a later window and log in `A2` on `D3`: `200` (`TA2` stayed valid).
  - `TC-R1-70-26 a trust has a fixed life`: (a) `D1` logs in at `w.at(30 - 2592000)`; lock; `P1` on `D1` from `IPA` at `w.at(29.999)`: `200` and a trust cookie that matches `TRUST_SET_COOKIE` (`Max-Age=2592000`). (b) The same Given, `P1` at `w.at(30)`: `expectRefused(res, 30)` and no `Set-Cookie`. (c) The same Given, and `D1` also logs in at `w.at(-86400)`; lock; `P1` at `w.at(30)`: `200`. The 3 parts are 3 tests with the names `TC-R1-70-26 (a)`, `(b)`, `(c)`.
  - `TC-R1-70-27 a forged or malformed trust cookie is a request with no trust cookie`: lock `A1` (a valid `TA1` exists, value saved). At `T0+1` from `IPA`, `P1` with each `Cookie` header of the test-case row (no trust cookie; 1 changed character in the token; in the signature; 86 characters; 4096 characters; `__Host-prb_trust=`; `prb_trust=<TA1>`; `__Host-prb_staff_trust=<TA1>`; the session token of `A1` as the value; `makeTrustValue(<another key>).value` in the candidate name; 2 cookies `__Host-prb_trust`). Each: `expectRefused(res, 59)`, never `400`, no `Set-Cookie`, `headerNames` equal, `calls.verify` `[dummy]`. For each header with a bad form or a bad signature, and for the 2 cookies: `redisCommands` counts 0 commands with a `login:trust:` key. Then `TA1` alone: `200`.
  - `TC-R1-70-28 a trust cookie gives no signal that an account exists`: `A1`, `A2`, `TA1` on `D1`. Lock `A2` and lock `9876500003` (from `ipn(1)` to `ipn(20)` at `T0`). At `T0+10` from `IPA`: (a) `D1`, `9876500003` with `P1`; (b) `D1`, `9876500002` with the password of `A2`; (c) no cookie, `9876500003` with `P2`; (d) `D1`, `9876500003` with `P2`. Each: `expectRefused(res, 50)`, `res.body` has exactly `error` and `requestId`, `headerNames` equal, no `Set-Cookie`, `calls.verify` `[dummy]`. The `redisCommands` lists (name and key count) of (a) and (b) are `toEqual`. At `T0+100` from `IPB`: (e) `D1`, `9876500004` with `P2`; (f) `D1`, `9876500002` with `P2`; (g) no cookie, `9876500004` with `P2`: each `401`, bodies equal except `requestId`, 1 verify each. Then lock `A1` and `P1` on `D1`: `200` (`TA1` did not change).
  - `TC-R1-70-29 the trust is of the account, not of the login text`: for each of `'+91 98765 00001'`, `'+919876500001'`, `'wbprb26r0000001'`, `'WBPRB26R0000001'` (a loop with a new `TA1` and a new lock in a later window each time): `P1` on `D1` from `IPA` during the lock gives `200` and a new trust cookie. `'৯৮৭৬৫০০০০১'` with `P1`: `400` `bad_request`, `calls.verify` empty, 0 trust commands, no `Set-Cookie`.
- [ ] **Step 2: Write the failing tests** in `login-trust-candidate-edge.test.ts`.
  - `TC-R1-70-34 2 logins with 1 trust cookie at the same time`: 20 runs (a new lock window and a new `TA1` in each run). `TA1` saved; lock. At `T0+1`: `Promise.all` of 2 logins of `A1` with `P1` and `TA1` from `IPA`. Both `200`; 2 different session tokens; 2 different new trust values. Then a new lock (`ipn(41)` to `ipn(60)`): the saved `TA1` gives `429`; each of the 2 new values gives `200`.
  - `TC-R1-70-36 the trust cookie is not a session, and the log out keeps it`: `D1` with `TA1` only. `GET /candidate/v1/session`, `GET /candidate/v1/account` and `PUT /candidate/v1/account/password` give `401` `unauthorized`. Then log in on `D1` (`200`); `DELETE /candidate/v1/session`: `204` and `setCookiesOf(out)` is `toEqual([<the clear of the session cookie>])`; lock; `P1` on `D1` at `T0+1`: `200`. Then a login on `D1` with `origin: 'https://evil.example'`: `403`, 0 trust commands, no `Set-Cookie`. This test is also the permission test of §16 for this task: a caller with a trust cookie and no session gets `401` on each route that needs a login.
  - `TC-R1-70-38 an error of the trust store never opens a lock and shows no detail`: (a) `w.ra.stopServer()` (start it again at the end of the test); `P1` on `D1`: `500`, `res.body` `toStrictEqual({ error: 'internal_error', requestId })`, no session cookie, no trust cookie, `calls.verify` empty. (b) `vi.spyOn(runtimeOf(c).loginTrust, 'create').mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'ETEST' }))`; `P1` on `D1` (no lock): `200` with the session cookie and no trust cookie; `eventsOf(c, 'login_trust_error')` has 1 line with `errorName`, `errorCode` `ETEST`, `accountId`, and no key `message` or `stack`; then lock and `P1` with the old `TA1`: `200`. (c) Lock; `vi.spyOn(..., 'check').mockRejectedValueOnce(new Error('boom'))`; `P1` on `D1` at `T0+1`: `500` `internal_error`, no session cookie, and `res.text` does not contain `boom`. The 3 parts are 3 tests `TC-R1-70-38 (a)`, `(b)`, `(c)`.
  - `TC-R1-70-43 (f) a staff trust value is not a candidate trust`: lock `A1`; at `T0+10`, `P1` with `__Host-prb_trust=<makeTrustValue(<a staff test key>).value>`: `expectRefused(res, 50)`, and `w.auditCounts()` does not change.
- [ ] **Step 3: Change the existing test** `TC-R1-06-48` in `account-login.test.ts`: `expect(setCookiesOf(res)).toHaveLength(2)` becomes `toHaveLength(3)` (the session cookie, the device cookie and the trust cookie), and the comment says so.
- [ ] **Step 4: Run** `cd apps/api && npx vitest run test/login-trust-candidate.test.ts test/login-trust-candidate-edge.test.ts test/account-login.test.ts`. Expected: FAIL, no `Set-Cookie` matches `TRUST_SET_COOKIE`, and the trusted logins get `429`. Record in the commit message each test that passes at once (for example the parts of `TC-R1-70-36` with `401`). Commit: `git commit -m "test(red): TC-R1-70-20 to TC-R1-70-29, TC-R1-70-34, TC-R1-70-36, TC-R1-70-38, TC-R1-70-43 (f), TC-R1-06-48"`.
- [ ] **Step 5: Write the code**: the runtime field, the 6 changes of `LoginService.check`, and the controller.
- [ ] **Step 6: Run** the same command, then all candidate tests: `cd apps/api && npx vitest run test/account-*.test.ts test/login-lock-candidate*.test.ts test/login-lock-secrets.test.ts test/password-*.test.ts test/registration-*.test.ts test/telemetry`. Expected: PASS. A test that fails because it asserts the full list of `Set-Cookie` values or of Redis keys after a `200` login gets the trust cookie or the keys `login:trust:*` (see "Existing tests that change"). Commit each such test change before the code commit (`test(red)`); when it is found only here, commit it as `test:` with the reason in the message.
- [ ] **Step 7: Commit.** `git commit -m "feat(api): trusted-device cookie of the candidate login"`

### Task 5: Candidate password change and password reset

**Files:**

- Modify: `apps/api/src/account/password/password.service.ts`, `apps/api/src/account/password/password.controller.ts`, `apps/api/src/account/password-reset/password-reset.service.ts`
- Test: `apps/api/test/login-trust-candidate-revoke.test.ts`, `apps/api/test/login-trust-secrets.test.ts` (the candidate test)

**Interfaces:**

- `PasswordService.change(input: ChangeInput, req: Request): Promise<{ session: SessionCookieChange; trustValue?: string }>`. `PasswordController.change` calls `appendSessionCookie(res, result.session)` and, when `result.trustValue` is defined, appends `trustCookieText(TRUST_COOKIE, result.trustValue, config.loginTrustSeconds)` (the controller gets `ACCOUNT_RUNTIME`).
- `PasswordService.commit` (rule B8): before the take, `const trustToken = trustTokenOf(req.headers.cookie, TRUST_COOKIE, config.sessionHmacKey)` and `const trusted = trustToken !== undefined && (await loginTrust.check(trustToken, { id: account.id, passwordHash: account.passwordHash }))`. Then `loginLimit.take(subject, ip, { trusted })`. A take with `passedAccountLock` writes the log line `login_lock_trusted` and `loginMetrics.trusted()`, as the login. A wrong current password with `trusted` calls `loginTrust.fail` and writes `login_trust_revoked` with `by` `trusted_failures` when it gives `true`. `commit` returns the new stored hash (`Promise<string>`).
- `PasswordService.afterChange`, after `rotateOrEndAll` (decision P5: the sessions first): `loginTrust.revokeAll(account.id)`. An error goes into `failures` (then `500` with `password_change_failed` and `changeCommitted: true`, as today). With no error: 1 log line `{ event: 'login_trust_revoked', accountId, by: 'password_change', requestId }` (info). Then, only when the rotation gave a token and `revokeAll` did not fail: `create({ account: { id, passwordHash: <new hash> }, generation: await loginTrust.generation(id) })`; an error gives the log line `login_trust_error` and no trust cookie; `undefined` gives no trust cookie.
- `PasswordResetService.afterReset`: 1 more step after `sessions.endAll` and before the clear of the limit: `await step(() => loginTrust.revokeAll(account.id))`, and the log line `login_trust_revoked` with `by` `password_reset` when the step did not fail. The reset sets no trust cookie.

- [ ] **Step 1: Write the failing tests** in `login-trust-candidate-revoke.test.ts`.
  - `TC-R1-70-30 the password change revokes all trusts and gives the device a new trust`: `D1` with `TA1` and session `K1`; `D2` with `TA1b`. At `T0-10` on `D1` from `IPA`: `PUT /candidate/v1/account/password` with `{ currentPassword: P1, newPassword: P3 }`: `204`, a new session cookie and a trust cookie that matches `TRUST_SET_COOKIE` (`TA1c`, not `TA1`). `w.auditEvents('account.password_change')` has 1 row; its `old_value`, `new_value` and the `audit_change` rows of `candidate_account` are `toEqual` to the rows of the same change in `apps/api/test/password-change.test.ts` (the hash marker, no trust data; `JSON.stringify` of the rows does not contain `trust`). No other new action. `eventsOf(c, 'login_trust_revoked')` has 1 line with `by` `password_change`. Exactly 1 record key `/^login:trust:[0-9a-f]{64}$/` is in Redis. Then lock `A1` with `P2`. At `T0+1` with `P3`: `D2` from `IPB`: `expectRefused(res, 59)`; a new jar with the saved `TA1` from `IPC`: `429`; `D1` from `IPA`: `200`.
  - `TC-R1-70-31 the password reset revokes all trusts and sets no trust cookie`: `D1` with `TA1`, `D2` with `TA1b`. At `T0-10` on `D1` from `IPC`: the reset of `A1` to `P3` (the 3 requests of `account-flows.ts`, as `TC-R1-06-69`): none of the 3 answers has a `Set-Cookie` that starts with `__Host-prb_trust=`. 1 row `account.password_reset` with the same `old_value` and `new_value` as before (no trust data), and no other new action. 1 line `login_trust_revoked` with `by` `password_reset`. Lock `A1` with `P2`. At `T0+1` with `P3`: `D1` from `IPA` and `D2` from `IPB`: `expectRefused(res, 59)`. At `T0+60` on `D1` from `IPA`: `200` and a new trust cookie.
  - `TC-R1-70-32 a trust is bound to the stored password hash`: run 1: `H3 = await hashPassword(P3, ARGON2)`; `w.pg.guardOff('prb_central', ...)` sets `candidate_account.password_hash` of `u1` to `H3` (no API, no Redis change). Lock `A1` with `P2`. At `T0+1` on `D1` (`TA1`) from `IPA` with `P3`: `expectRefused(res, 59)`. Run 2 (a second test `TC-R1-70-32 (run 2)`): `vi.spyOn(runtimeOf(c).loginTrust, 'revokeAll').mockRejectedValueOnce(new Error('boom'))`; the reset of `TC-R1-70-31`: `/complete` gives `500` `internal_error`; `eventsOf(c, 'password_reset_failed')` has 1 line with `errorName` and `changeCommitted: true`; a login with `P3` and no cookie gives `200` (the new password is set); then lock, and `D1` (`TA1`) with `P3` at `T0+1`: `429`.
  - `TC-R1-70-33 no trust of a login survives a password change that came after its verify`: 20 runs. `D1` with `TA1` and `K1`. The `hasher` option wraps `verify`: the verify of the paused login waits for a gate after the inner verify. Start a login of `A1` with `P1` on `D2` (no cookie). While it waits: on `D1`, the change from `P1` to `P3` gives `204`. Open the gate: the login gives `401`, with no session cookie and no trust cookie, and `eventsOf(c, 'login_session_refused')` has 1 more line. The record keys `/^login:trust:[0-9a-f]{64}$/` of Redis: exactly 1 (the new trust of `D1`). Each run changes the password back in its set-up, or uses a new account, and stays under the day limit of 3 changes (use a new account for each run).
  - `TC-R1-70-35 the current-password check of the password change honours the trust`: `D1` with `TA1` and `K1`; `D2` with `K2` and no trust cookie; lock. At `T0+1`: `D2` from `IPB`, `PUT .../password` with `P1` and `P3`: `expectRefused(res, 59)`, and the stored hash of `u1` does not change. `D1` from `IPA`, the same: `204`, with 1 `account.password_change` row, 1 line `login_trust_revoked` and a new trust cookie. A jar with `TA1` only (no session cookie), the same request: `401` `unauthorized` (the permission test of §16 for this route: the trust is not a login).
- [ ] **Step 2: Write the failing test** `TC-R1-70-37 (candidate) no trust value is in a log, a row, a metric, Redis or an answer body` in `login-trust-secrets.test.ts`, with the shape of `login-lock-secrets.test.ts` (`LOG_LEVEL: 'debug'`, a memory telemetry handle). The test runs the steps of `TC-R1-70-21`, `-22`, `-25`, `-27`, `-30` and `-31` and collects each trust value of each `Set-Cookie`, each forged value that it sent, and for each: the token, the signature, and the hex form of the token. `expectNoSecret` of: `c.logs.text`; `JSON.stringify` of all `audit_event` and `audit_change` rows; each text column of each table of `prb_central` (the query of `login-lock-secrets.test.ts`); `JSON.stringify` of the metric points; `await w.dump()`; each answer body. The request log lines have no `cookie` and no `set-cookie` value (the logger of `@prb/http` hides them). Each key of `w.keys('login:trust:*')` matches `/^login:trust:(a:|g:)?[0-9a-f]{64}$/`, and `w.dump()` does not contain `u1`, `9876500001` or `203.0.113`. The attribute keys of each point of `prb.login.trusted` are `toEqual(['group'])` with the value `candidate`.
- [ ] **Step 3: Run** `cd apps/api && npx vitest run test/login-trust-candidate-revoke.test.ts test/login-trust-secrets.test.ts`. Expected: FAIL: the change sets no trust cookie; no line `login_trust_revoked`; 3 record keys instead of 1 in `TC-R1-70-30`; `D1` gets `429` in `TC-R1-70-35`. `TC-R1-70-32` run 1 and `TC-R1-70-33` can pass at once (decision P6 and the session generation): record it in the commit message. Commit: `git commit -m "test(red): TC-R1-70-30, TC-R1-70-31, TC-R1-70-32, TC-R1-70-33, TC-R1-70-35, TC-R1-70-37 (candidate)"`.
- [ ] **Step 4: Write the code** of the 3 files.
- [ ] **Step 5: Run** the same command, then `cd apps/api && npx vitest run test/password-change.test.ts test/password-reset.test.ts test/account-session.test.ts test/login-lock-candidate-password.test.ts`. Expected: PASS. The tests of a `'clear'` answer (`toEqual([CLEAR_SESSION])`) do not change: a cleared session sets no trust.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): candidate password change and reset revoke the trusted devices"`

### Task 6: Staff login: step 1, step 2 and the enrolment verify

**Files:**

- Modify: `apps/api/src/staff/staff.runtime.ts`, `apps/api/src/staff/session/staff-login.service.ts`, `apps/api/src/staff/session/staff-session.controller.ts`, `apps/api/src/staff/session/enrolment.service.ts`, `apps/api/src/staff/session/enrolment.controller.ts`
- Create: `packages/staff/src/login-trust.ts` with only `export const STAFF_LOGIN_TRUST_PREFIX = 'staff:trust:';` (Task 7 adds the revoke), and its export in `packages/staff/src/index.ts`
- Test: `apps/api/test/login-trust-staff-world.ts`, `apps/api/test/login-trust-staff.test.ts`

**Interfaces:**

- `StaffRuntime` gets `loginTrust: LoginTrust; // the trusted devices of R1-70 (prefix staff:trust:)`, made with `{ redis, hmacKey, prefix: STAFF_LOGIN_TRUST_PREFIX, lifeSeconds: config.loginTrustSeconds, maxDevices: config.loginTrustMaxDevices, maxFailures: config.loginMaxFailures, windowSeconds: config.loginFailureWindowSeconds, now }`.
- `staff-session.controller.ts` gets `export function trustOf(req: Request, hmacKey: string): { trustToken?: string }` (`trustTokenOf(req.headers.cookie, STAFF_TRUST_COOKIE, hmacKey)`, with the shape of `previousOf`). `EnrolmentController` gets `@Inject(STAFF_RUNTIME)`.
- `StaffLoginService`:
  - `passwordStep(input: { email: string; password: string; trustToken?: string } & StaffLoginContext)`. In `checkPassword`, after `subject` and before the take: `trustAccount` is `{ id: account.id, passwordHash: account.passwordHash }`, or `{ id: staffEmailSubject(input.email), passwordHash: hasher.dummyHash }` with no account; `trusted` as in Task 4; `loginLimit.take(subject, input.ip, { trusted })`. A take with `passedAccountLock`: `this.logger.info({ event: 'staff_login_lock_trusted', accountId: account.id, requestId: input.requestId }, 'staff login lock trusted')` and `loginMetrics.trusted()`. On the `401` path of step 1, when `trusted`: `loginTrust.fail(token, account.id)`, and `{ event: 'staff_login_trust_revoked', accountId, by: 'trusted_failures', requestId }` when it gives `true`. The IP limit (`takeIp`) stays the first check. The second-factor lock check after `succeed` does not change. Step 1 sets no trust cookie.
  - `secondFactor(input: { pending: PendingLogin; factor: SecondFactor; previousToken?: string; trustToken?: string } & StaffLoginContext): Promise<{ token: string; trustValue?: string }>`. In `checkSecondFactor`, the first statement after `takeIp`: `const trustGeneration = await loginTrust.generation(input.pending.record.accountId)` (decision P5), given to `complete`.
  - `completeLogin(account, input: { pending: PendingLogin; previousToken?: string; trustToken?: string; trustGeneration: string } & StaffLoginContext, change): Promise<{ token: string; trustValue?: string }>`. `complete`, after the clean-up and before the log line `staff_login_succeeded`: `loginTrust.create({ account: { id: account.id, passwordHash: account.passwordHash }, generation: input.trustGeneration, replaces: input.trustToken })`. `undefined` gives no cookie. An error gives `{ event: 'staff_login_trust_error', ...errorFields(error), accountId, requestId }` (error) and no cookie.
- `EnrolmentService.verify(input: { pending: PendingLogin; code: string; previousToken?: string; trustToken?: string } & StaffLoginContext): Promise<{ token: string; recoveryCodes: string[]; trustValue?: string }>`: it reads `loginTrust.generation(pending.record.accountId)` before its `findStaffById`, and gives `trustGeneration` and `trustToken` to `completeLogin`.
- The 2 controllers append `trustCookieText(STAFF_TRUST_COOKIE, result.trustValue, config.loginTrustSeconds)` after the 2 cookies of today, when `trustValue` is defined.

- [ ] **Step 1: Write the failing tests** in `login-trust-staff.test.ts` (world `useStaffWorld()`), after the helpers of `login-trust-staff-world.ts`.
  - `TC-R1-70-40 only step 2 and the enrolment verify set the staff trust cookie`: `SA1`, an account with no 2FA (`w.seedAccount` with `enrolled: false`; the role of `SA2`), and 1 unused recovery code `R1` of `SA1` (made as `staff-second-factor.test.ts` makes its codes). On `D1`: step 1 with `Q1`: `200` `{ next: 'totp' }`, `setCookiesOf(res)` has length 1 and matches `PENDING_SET_COOKIE`. Step 2 with a wrong code (`wrongCodes`): `401` `second_factor_invalid`, no trust cookie. Step 2 with a right code: `204`, 1 match of `SESSION_SET_COOKIE`, the pending clear (`Max-Age=0`), and 1 match of `STAFF_TRUST_SET_COOKIE` with no `Domain`; `setCookiesOf(res)` has length 3. On `D2`: step 1, then step 2 with `{ recoveryCode: R1 }`: the same 3 cookies. On `D3`: step 1 of the account with no 2FA, the enrolment start, the enrolment verify: `200` with 10 recovery codes and 1 match of `STAFF_TRUST_SET_COOKIE`. On a new jar: step 1 of `SA1` only, then `DELETE /admin/v1/session`: no trust cookie, and the number of record keys `/^staff:trust:[0-9a-f]{64}$/` did not grow. The audit rows: exactly 1 `staff.login`, 1 `staff.recovery_code_used` and 1 `staff.totp_enrolled`, each with the `new_value` of the R1-07 tests (`JSON.stringify` does not contain `trust`).
  - `TC-R1-70-41 a trusted staff device passes the account lock, and step 2 stays`: `TS1` on `D1` (value saved); `lockStaff(m, w, sa1)`. At `T0+1`: `D2` from `IPB`, step 1 with `Q1`: `429` with `Retry-After: 59`, no pending cookie. `D1` from `IPA`, step 1: `200` `{ next: 'totp' }`, the pending cookie, no trust cookie. Step 2 with a right code: `204`, the session cookie and a new trust value (not `TS1`). `w.auditEvents('staff.login')` has 1 new row, and `w.auditCounts()` grew by that 1 event only. `eventsOf(m, 'staff_login_lock_trusted')` has 1 line. The memory has 1 point of `prb.login.trusted` with `{ group: 'staff' }`. After a new lock, the saved `TS1` in a new jar gets `429`.
  - `TC-R1-70-42 the pair delay, the IP limit and the second-factor lock stay for a trusted staff device`: (a) `TS1`, lock. On `D1` from `IPA` at `T0+1` to `T0+4`: 4 wrong step 1 give `401`, with 4 new rows `staff.login_failed`. `T0+5`: step 1 with `Q1` gives `200` `{ next: 'totp' }`; step 2 gives `204` and a new trust on `D1`. `T0+6` to `T0+10`: 5 wrong step 1 give `401`; `w.auditEvents('staff.login_locked')` has 1 new row with `new_value` `{ scope: 'account_ip', seconds: 60 }`. `T0+11`: step 1 with `Q1`: `429` with `Retry-After: 59`. (b) A second test: lock `SA1`; 20 step 1 of unknown e-mails from `IPA` (the IP limit, `STAFF_LOGIN_IP_LIMIT` 20); on `D1` from `IPA` step 1 with `Q1`: `429`, and `calls.verify` is empty for it (the IP limit refused it before the hash, as R1-07). (c) A third test: step 1 of `SA1` with `Q1` and 5 wrong TOTP codes (the second-factor lock); lock `SA1`; on `D1` step 1 with `Q1`: `429` (the trusted take is allowed, the password is right, then the second-factor lock refuses).
  - `TC-R1-70-43 a staff trust cookie gives no signal that an account exists`: `SA1`, `PU1`, `TS1` on `D1`, `TU1` on `D3`. Lock `SA1` and lock `nobody@prb.example.test` (20 wrong step 1 each, from `ipn(1)` to `ipn(20)` and `ipn(21)` to `ipn(40)`). At `T0+10` from `IPA`: (a) `D3`, step 1 of `SA1` with `Q1`; (b) `D1`, step 1 of `nobody@prb.example.test` with `Q2`; (c) no cookie, the same; (d) `__Host-prb_staff_trust=<makeTrustValue(<a candidate test key>).value>`, step 1 of `SA1` with `Q1`; (e) `TS1` with 1 changed character, step 1 of `SA1` with `Q1`. Each: `429` `{ error: 'too_many_requests', requestId }` with `Retry-After: 50`, `headerNames` equal, `setCookiesOf(res)` `toEqual([])`, `calls.verify` `[dummy]`. The `redisCommands` lists of (a) and (b) are `toEqual`. `w.auditCounts()` does not change in (a) to (e). (Part (f) is in Task 4.)
  - `TC-R1-70-44 the trust is of the staff account, not of the e-mail text`: `TS1`, lock. At `T0+1` on `D1` from `IPA`: step 1 with the e-mail `' SA1@PRB.Example.Test '` and `Q1`: `200` `{ next: 'totp' }`.
  - `TC-R1-70-46 the login unlock keeps the trust, and a trust never opens a disabled account`: `SA1` logged in on its own jar; `TU1` on `D1`; lock `PU1`. (a) At `T0+1`, `SA1` sends `POST /admin/v1/staff/<PU1>/login-unlock` with a reason: `204` and 1 row `staff.login_unlock`. At `T0+2`, lock `PU1` again (`ipn(21)` to `ipn(40)`). At `T0+3` on `D1`, step 1 with `Q4`: `200` `{ next: 'totp' }`. (b) `SA1` disables `PU1` (the route of R1-07); on `D1` step 1 with `Q4`: `expectError(res, 401, 'unauthorized')`, with `headerNames` and body form equal to the same request with no cookie.
  - `TC-R1-70-48 (b) the staff trust cookie is not a session and skips no step`: a jar with `TU1` only: `GET /admin/v1/me` gives `401` `unauthorized`; `POST /admin/v1/session/second-factor` with a right TOTP code gives `401` `unauthorized`. This is the permission test of §16 for this task.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/login-trust-staff.test.ts`. Expected: FAIL, no `Set-Cookie` matches `STAFF_TRUST_SET_COOKIE`, and the trusted step 1 gets `429`. Commit: `git commit -m "test(red): TC-R1-70-40, TC-R1-70-41, TC-R1-70-42, TC-R1-70-43, TC-R1-70-44, TC-R1-70-46, TC-R1-70-48 (b)"`.
- [ ] **Step 3: Write the code** of the 5 files and the prefix constant.
- [ ] **Step 4: Run** the same command, then `cd apps/api && npx vitest run test/staff-*.test.ts test/login-lock-staff*.test.ts test/e2e/staff-flows.e2e.test.ts`. Expected: PASS. The R1-07 tests use `toContain` and `tokenIn` for the cookies of step 2, so they do not change; `TC-R1-07-17` (`toHaveLength(1)` at step 1) stays true. A test that asserts the full list of Redis keys after a staff login gets the keys `staff:trust:*` (see "Existing tests that change").
- [ ] **Step 5: Commit.** `git commit -m "feat(api): trusted-device cookie of the staff login"`

### Task 7: Staff password change, 2FA reset and the break-glass command

**Files:**

- Modify: `apps/api/src/staff/me/password.service.ts`, `apps/api/src/staff/me/me.controller.ts`, `apps/api/src/staff/admin/staff-admin.service.ts`, `packages/staff/src/login-trust.ts`, `packages/staff/src/totp-reset.ts`, `packages/staff/src/run-cli.ts`, `packages/staff/src/config.ts`, `packages/staff/src/index.ts`
- Test: `apps/api/test/login-trust-staff-revoke.test.ts`, `apps/api/test/login-trust-secrets.test.ts` (the staff test), `packages/staff/test/cli.test.ts`, `packages/staff/test/cli.unit.test.ts`

**Interfaces:**

- `StaffPasswordService.change(input: { state: StaffRequestState; currentPassword: string; newPassword: string; trustToken?: string; auditOf; requestId; ip }): Promise<{ token: string; trustValue?: string } | 'clear'>`. Rule B8: the check and the trusted take as in Task 6 step 1, with the lines `staff_login_lock_trusted` and `staff_login_trust_revoked` (`by` `trusted_failures` on a wrong current password). After the commit and after `rotateOrEndAll`: `loginTrust.revokeAll(account.id)`; an error gives the log line `staff_password_change_error` with `changeCommitted: true` and `500`; with no error, `{ event: 'staff_login_trust_revoked', accountId, by: 'password_change', requestId }`. Then, only when the rotation gave a token: `create` with the new hash and a new read of the generation; an error gives `staff_login_trust_error` and no trust cookie. `MeController.changePassword` gives `...trustOf(req, config.sessionHmacKey)` (the controller gets `STAFF_RUNTIME`) and appends the trust cookie.
- `StaffAdminService.resetTotp`: after `this.runtime.totpSteps.clear(id)`: `await this.runtime.loginTrust.revokeAll(id)` and `this.logger.info({ event: 'staff_login_trust_revoked', accountId: call.actor.id, targetId: id, by: 'totp_reset', requestId: call.requestId }, 'staff login trust revoked')`. No revoke before the TOTP transaction: the order is the permission, `notSelf`, the reason, the transaction, then the revoke (a refusal revokes nothing). A `409 no_change` (the transaction found no 2FA, after all checks) still runs the same revoke and log line before the `409` (a repair: a retry after a revoke that failed after the commit ends the trusts; no new audit event); an error there gives `500` (item gate 2, test cases point 15).
- `packages/staff/src/login-trust.ts`:

```ts
export const STAFF_LOGIN_TRUST_PREFIX = 'staff:trust:';
export interface StaffTrustRevoke {
  // Ends all trusts of the account: LOGIN_TRUST_REVOKE_LUA of @prb/accounts with the keys of the API.
  revokeAll(accountId: string): Promise<void>;
}
export function createStaffTrustRevoke(
  redis: Pick<StaffLoginLimitRedis, 'eval'>,
  settings: { hmacKey: string; trustSeconds: number }, // STAFF_SESSION_HMAC_KEY, STAFF_LOGIN_TRUST_SECONDS
): StaffTrustRevoke;
```

- `StaffLoginUnlockConfig` gets `trustSeconds: number; // STAFF_LOGIN_TRUST_SECONDS` (`loadStaffLoginUnlockConfig` picks it from `staffSchema`).
- `resetSuperAdminTotp(db, input: { email: string; now: Date; login?: StaffLoginUnlock; trust?: StaffTrustRevoke }): Promise<StaffTotpResetResult>`; `StaffTotpResetResult` gets `trustRevoked: boolean`. When `trust` is given: `await input.trust.revokeAll(id)` after the TOTP transaction and before the clear of the login limit; `trustRevoked` is true. No revoke before the transaction: a refusal (`staff_not_found`, `not_super_admin`, `staff_not_active`) writes nothing in Redis. When the transaction finds no 2FA after its checks (`no_change`, or the rollback with a held login limit), the revoke still runs (a repair after a revoke that failed after the commit): with a held limit `trustRevoked` is true; at `no_change` the error `StaffTotpResetError('no_change', id)` carries `trustRevokedFor`, and the command writes the line `staff_login_trust_revoked_cli` before the error line (item gate 2, test cases point 15).
- `run-cli.ts`: `resetSuperAdmin2fa` makes `createStaffTrustRevoke(redis, { hmacKey: limit.sessionHmacKey, trustSeconds: limit.trustSeconds })`, gives it as `trust`, and writes `io.out(JSON.stringify({ event: 'staff_login_trust_revoked_cli', account: result.id, email: masked }))` when `result.trustRevoked`.

- [ ] **Step 1: Write the failing tests** in `login-trust-staff-revoke.test.ts`.
  - `TC-R1-70-45 the staff password change and the 2FA reset revoke all trusts`: (a) `SA1` logged in on `D3` from `IPC`; `PU1` with `TU1` and a session on `D1`, and a second trust on `D2`. At `T0-10` on `D1`: `PUT /admin/v1/me/password` with `{ currentPassword: Q4, newPassword: Q9 }`: `204`, a new session token and 1 match of `STAFF_TRUST_SET_COOKIE` (a new value). 1 row `staff.password_change` with the `old_value`, `new_value` and `audit_change` rows of the same change in the R1-07 test (no trust data). 1 line `staff_login_trust_revoked` with `by` `password_change`. Lock `PU1` (wrong password `Q2`). At `T0+1` with `Q9`: step 1 on `D2`: `429` with `Retry-After: 59`; step 1 on `D1`: `200` `{ next: 'totp' }`. (b) A second test with the same Given: at `T0-10`, `SA1` sends `POST /admin/v1/staff/<PU1>/totp-reset` with `{ reason: 'Phone lost, ticket 4411' }`: `204`, 1 row `staff.totp_reset` as in the R1-07 test (and no `staff.login_unlock`, because no count was there), `JSON.stringify` of the new rows does not contain `trust`. 1 line `staff_login_trust_revoked` with `by` `totp_reset`. Lock `PU1`. At `T0+1` with `Q4`: step 1 on `D1` and on `D2`: `429` with `Retry-After: 59`. (c) A caller without the permission (`PA1` on the `totp-reset` route of `PU1`, as the R1-07 test of that route): `403`, no line `staff_login_trust_revoked`, and during a lock of `PU1` step 1 on `D1` with `Q4` gives `200` (the trusts of the target stay valid; §16).
  - `TC-R1-70-47 (api) the break-glass command ends the trusts of the super admin with the keys of the API`: `SA1` has trusts on `D1` and `D2`. At `T0-10`: `await resetSuperAdminTotp(db, { email: 'sa1@prb.example.test', now: w.now(), login: createStaffLoginUnlock(w.redis, ...), trust: createStaffTrustRevoke(w.redis, { hmacKey: w.env.STAFF_SESSION_HMAC_KEY, trustSeconds: 2592000 }) })` (the set-up of `TC-R1-46-74 (api)` in `login-lock-staff-unlock.test.ts`): the result has `totpReset: true` and `trustRevoked: true`. Lock `SA1`. On `D1` step 1 with `Q1` at `T0+1`: `429` with `Retry-After: 59`. At `T0+61`: `200` `{ next: 'enrol' }`. The audit rows are those of `TC-R1-46-74` (`staff.totp_reset_cli`; no `staff.login_unlock` when no limit was held), with no trust data.
  - `TC-R1-70-48 (a) the current-password check of the staff password change honours the trust`: `PU1`: `D1` with `TU1` and a session; `D2` with a session and no trust cookie; lock `PU1`. At `T0+1`: `D2`, `PUT /admin/v1/me/password` with `Q4` and `Q9`: `429` with `Retry-After: 59`, and the stored hash does not change. `D1`, the same: `204`.
- [ ] **Step 2: Write the failing CLI tests and the secrets test.**
  - In `packages/staff/test/cli.test.ts`: `TC-R1-70-47 [break-glass CLI] the command ends the trusts of the super admin`. The set-up of `TC-R1-46-74 [break-glass CLI]` (a database with `SA1` and a Redis of its own). The test writes 2 trust records of `SA1` with the key functions of `@prb/accounts` (`loginTrustRecordKey`, `loginTrustIndexKey`: `HSET` of a record and `ZADD` of the index). Run `reset-super-admin-2fa --email sa1@prb.example.test`: exit 0; the 2 record keys and the index key are not in Redis; `GET` of `loginTrustGenerationKey(...)` is `'1'` with a TTL `> 0` and `<= 2592060`; the output has 1 line `{"event":"staff_login_trust_revoked_cli","account":<id>,"email":<masked>}` and no line has the full e-mail. On a new database with the same Given and no `REDIS_URL`: exit 1, the row of `SA1` does not change, and the 2 records stay in Redis.
  - In `packages/staff/test/cli.unit.test.ts`: `TC-R1-70-47 [reset-super-admin-2fa] the command gives a trust revoke to the reset and writes its line`: with a fake `resetTotp` that returns `{ id, totpReset: true, loginUnlock: false, trustRevoked: true }`, the input of the fake has a `trust` object with a function `revokeAll`, and the output has the line `staff_login_trust_revoked_cli`. With `trustRevoked: false`: no such line. A bad `STAFF_LOGIN_TRUST_SECONDS` (`'30d'`): exit 1, the error line names only that setting, and the fake is not called.
  - In `login-trust-secrets.test.ts`: `TC-R1-70-37 (staff) no staff trust value is in a log, a row, Redis or an answer body`: the steps of `TC-R1-70-41` and `TC-R1-70-45`, with the same checks as the candidate test, the key pattern `/^staff:trust:(a:|g:)?[0-9a-f]{64}$/`, no `sa1@prb.example.test` and no account ID in `w.dump()`, and the attribute value `staff` of `prb.login.trusted`.
- [ ] **Step 3: Run** `cd apps/api && npx vitest run test/login-trust-staff-revoke.test.ts test/login-trust-secrets.test.ts` and `pnpm --filter @prb/staff exec vitest run test/cli.test.ts test/cli.unit.test.ts`. Expected: FAIL: `createStaffTrustRevoke` is not exported; the old trusts pass the lock after the 2FA reset; no trust cookie at the change; `D1` gets `429` in `TC-R1-70-48 (a)`. Commit: `git commit -m "test(red): TC-R1-70-45, TC-R1-70-47, TC-R1-70-48 (a), TC-R1-70-37 (staff)"`.
- [ ] **Step 4: Write the code**: `packages/staff` first (the revoke, the config field, `resetSuperAdminTotp`, the CLI), then the 3 API files.
- [ ] **Step 5: Run** the same commands, then `pnpm --filter @prb/staff exec vitest run` and `cd apps/api && npx vitest run test/staff-admin.test.ts test/login-lock-staff-password.test.ts test/login-lock-staff-unlock.test.ts`. Expected: PASS. The R1-46 CLI tests that compare the full result object of `resetSuperAdminTotp` get `trustRevoked` (commit that test change red first).
- [ ] **Step 6: Commit.** `git commit -m "feat(staff): password change, 2FA reset and break-glass command revoke the trusted devices"`

### Task 8: Portal e2e and console e2e

**Files:**

- Create: `apps/portal/e2e/account/log-in-trust.spec.ts`, `apps/console/e2e/admin/sign-in-trust.spec.ts`
- Create (a move of an existing helper): `apps/console/e2e/admin/sign-in-flows.ts`

**Interfaces:**

- Consumes the e2e set-up of `TC-R1-46-60` and `TC-R1-46-63`, as it is on `main`: no test header. A browser context sets `extraHTTPHeaders: { 'x-forwarded-for': ip }`. The portal stack has `TRUST_PROXY_HOPS=2` (`apps/portal/e2e/profile/services.ts`); the console test starts M with `control.mStart({ TRUST_PROXY_HOPS: '2' })`. See "Test-case edits" point 2.
- Portal helpers: `contextWithIp` and `retryAfterOf` (move the 2 small functions of `log-in-lock.spec.ts` to `apps/portal/e2e/account/flows.ts` and import them in both spec files), `logInStatus`, `summary`, `record`, `axeViolations` of `../helpers`, `A1`, `ORIGIN`, `world.seedAccount`.
- Console helpers: the function `signIn` of `sign-in-lock.spec.ts` (move it to `sign-in-flows.ts` and import it in both spec files), `world.seed`, `world.code`, `control.clock`, `E2E_ORIGIN`, `UA`, `SESSION`.
- The 20 wrong tries go through the origin of the browser with the request client of Playwright, 1 context for each address: `playwright.request.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.<n>', origin: ORIGIN } })`, then `post('/candidate/v1/session', { data: { login: A1.mobile, password: WRONG } })` (console: `post(SESSION, { data: { email, password: 'wrong-password-123' } })` with `userAgent: UA`). Each answer is `401`. Dispose each context.
- Rules of the e2e tests: web-first assertions only (`expect(locator)...`, `expect.poll`, `toPass`), no fixed wait. A click on a page after its load is repeated until the target opens or the request goes (as `TC-R1-58-43` and `signIn`). Accessibility checks use `axeViolations(page)` of the app helper. Each context is closed in `finally`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-70-60 a browser that logged in before logs in during an account lock` (`log-in-trust.spec.ts`, `test.setTimeout(90_000)`): `world.seedAccount(A1)`. Context `X` (`203.0.113.7`) with `REC`: log in on `/log-in` (`logInStatus` is `200`, `toHaveURL(ORIGIN + '/profile')`). `const cookie = (await x.cookies()).find((c) => c.name === '__Host-prb_trust')`: `httpOnly` `true`, `secure` `true`, `sameSite` `'Strict'`, `path` `'/'`, `domain` is the host of `ORIGIN` with no leading `.`, and `expires` is from `Date.now() / 1000 + 2591990` to `+ 2592010`. Log out with the control of the page (the steps of `session.spec.ts`); the trust cookie stays in `x.cookies()` and no `__Host-prb_session` cookie stays. Then the 20 wrong logins from `198.51.100.1` to `198.51.100.20`. Context `Y` (`203.0.113.8`): `logInStatus(pageY, A1.mobile, A1.password)` is `429`; `summary(pageY)` contains `Too many wrong tries. Try again in`; `toHaveURL(ORIGIN + '/log-in')`. In `X`: `logInStatus` is `200` and `toHaveURL(ORIGIN + '/profile')`. `expect(await axeViolations(pageY)).toEqual([])`. The main text of the 2 pages has no word `trust` (no new text). `rec.addSecret` of the trust cookie value, and `await rec.expectNoLeak(await accounts.logs())`.
  - `TC-R1-70-61 a password change ends the trust of the other browser` (`test.setTimeout(120_000)`): contexts `X` (`203.0.113.7`) and `Z` (`203.0.113.9`) each log in 1 time as `A1`; `Z` logs out. In `X`: change the password on the password-change page of R1-44 (the steps of the change in `apps/portal/e2e/account/security.spec.ts`, `TC-R1-44-76`); the trust cookie value of `X` is a new value. `X` logs out. Then the 20 wrong logins. `Z`: `logInStatus` with the new password is `429`, and the wait message shows. `X`: `logInStatus` with the new password is `200` and `toHaveURL(ORIGIN + '/profile')`.
  - `TC-R1-70-62 a staff browser that signed in before signs in during an account lock` (`sign-in-trust.spec.ts`, `test.setTimeout(120_000)`): `world.seed('SA1')`, `control.mStart({ TRUST_PROXY_HOPS: '2' })`, `control.clock(T0)`. Contexts `X` (`203.0.113.7`), `Y` (`203.0.113.8`) and `W` (`203.0.113.9`), each with `userAgent: UA`. `X`: `signIn` (status `200`), type `await world.code('SA1')` on the code step, and wait for the console home. `x.cookies()` has `__Host-prb_staff_trust` with the attributes of `TC-R1-70-60`. Sign out; the trust cookie stays. `W`: `signIn` with `Q1` (status `200`), then `pageW.goto('/sign-in')` (leave the code page); `w.cookies()` has no `__Host-prb_staff_trust`. Then the 20 wrong step 1 of `SA1`. `control.clock(T0 + 30_000)` (a new TOTP step; the lock of 60 s on the clock of M is still active). `X`: `signIn` gives `200`, the code step shows, and with `await world.code('SA1')` the console home opens. `Y` and `W`: `signIn` gives `429`; the alert contains `Too many tries. Try again after 1 minute.`; `toHaveURL(/\/sign-in(\?|$)/)`; no new pending cookie.
- [ ] **Step 2: Run** `pnpm --filter portal exec playwright test e2e/account/log-in-trust.spec.ts` and `pnpm --filter console exec playwright test e2e/admin/sign-in-trust.spec.ts` (use the package names and the e2e script of the 2 `package.json` files when they differ). On a branch with Tasks 1 to 7 the tests pass at once. So do the check of "Test conventions": remove the `{ trusted }` argument of the take in `login.service.ts` and in `staff-login.service.ts` for a moment, see `TC-R1-70-60` and `TC-R1-70-62` fail with `429` in `X` and `TC-R1-70-61` pass for the wrong reason only in `Z`, and put the argument back. Record this in the commit message. Commit: `git commit -m "test(red): TC-R1-70-60, TC-R1-70-61, TC-R1-70-62"`.
- [ ] **Step 3: Repair** only what the e2e tests show (expected: no product change). Run `log-in-lock.spec.ts` and `sign-in-lock.spec.ts` again after the move of the helpers.
- [ ] **Step 4: Run** the 2 commands of Step 2 with `--repeat-each=3`, and the 2 R1-46 spec files. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "test(e2e): trusted-device cookie in the portal and the console"`

### Task 9: Documents, then the item gate

**Files:**

- Modify: `README.md`, `.env.example`, `docs/superpowers/plans/items/R1-70-trusted-device.test-cases.md`, `docs/superpowers/plans/items/R1-06-candidate-accounts.test-cases.md`, `docs/superpowers/plans/items/R1-07-staff-accounts.test-cases.md`
- Test: `apps/api/test/login-trust-docs.test.ts`

- [ ] **Step 1: Write the failing test** `TC-R1-70-11 the README and .env.example have the trust settings, the cookies, the keys, the revocations, the log lines and the metric` in `login-trust-docs.test.ts`, with the shape of `login-lock-docs.test.ts`.
  - `.env.example` has the 4 lines `LOGIN_TRUST_SECONDS=2592000`, `LOGIN_TRUST_MAX_DEVICES=5`, `STAFF_LOGIN_TRUST_SECONDS=2592000`, `STAFF_LOGIN_TRUST_MAX_DEVICES=5` (a comment line `# NAME=value` is accepted, as for the other optional settings).
  - `README.md` has 1 table row for each of the 4 settings, with the bounds (`86400 to 7776000`, `1 to 20`) and the default (`2592000`, `5`).
  - `README.md` contains the 2 full headers `__Host-prb_trust=<value>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=<LOGIN_TRUST_SECONDS>` and the same for `__Host-prb_staff_trust` with `<STAFF_LOGIN_TRUST_SECONDS>`.
  - The tables of Redis keys have the rows `login:trust:<h>`, `login:trust:a:<h>`, `login:trust:g:<h>`, `staff:trust:<h>`, `staff:trust:a:<h>` and `staff:trust:g:<h>`.
  - `README.md` names the events that revoke: the candidate password change, the candidate password reset, the staff password change, the staff 2FA reset, the command `reset-super-admin-2fa`, and the 5th wrong try with 1 trust.
  - `README.md` contains each of `login_lock_trusted`, `staff_login_lock_trusted`, `login_trust_error`, `staff_login_trust_error`, `login_trust_revoked`, `staff_login_trust_revoked`, `staff_login_trust_revoked_cli`, and a row `prb.login.trusted` in the metric table with `group`.
  - The paragraph that starts with `**The limit of the account lock.**` contains `a trusted device` and `during an account lock`, and does not contain `Until then`. The staff text that refers to it (near `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS`) contains `trusted device`.
- [ ] **Step 2: Run** `cd apps/api && npx vitest run test/login-trust-docs.test.ts`. Expected: FAIL, `.env.example` has no `LOGIN_TRUST_SECONDS`. Commit: `git commit -m "test(red): TC-R1-70-11"`.
- [ ] **Step 3: Write the documents.** In `README.md`: the 4 setting rows; a section "Trusted devices" for the candidate login and for the staff login (what the trust is, what it skips and what it does not skip, the fixed life, the cap, the trusted-try limit, the binding to the password hash, the revocations, and that the keys come from `SESSION_HMAC_KEY` and `STAFF_SESSION_HMAC_KEY`, so a rotation of a key ends all trusts of its group); the new text of "The limit of the account lock"; the key rows; the log lines and the metric; in the runbook part, the line `staff_login_trust_revoked_cli` of the break-glass command and its new setting `STAFF_LOGIN_TRUST_SECONDS`. In `.env.example`: the 4 lines. In the test-case files: the edits of "Test-case edits". Write the text in Simplified Technical English.
- [ ] **Step 4: Run** `cd apps/api && npx vitest run test/login-trust-docs.test.ts test/login-lock-docs.test.ts`. Expected: PASS. If `TC-R1-46-12` asserts the old text of the paragraph (the words `Until then` or `roadmap item R1-70`), change that assertion in a `test(red)` commit first.
- [ ] **Step 5: Run the gates of the branch:** `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `cd apps/api && npx vitest run`, `pnpm --filter @prb/staff exec vitest run`, `pnpm --filter @prb/accounts exec vitest run`. Expected: PASS, no skipped test, and the line coverage of `apps/api`, `@prb/staff` and `@prb/accounts` is 80 % or more.
- [ ] **Step 6: Commit.** `git commit -m "docs: trusted-device cookie of the sign-in (R1-70)"`
- [ ] **Step 7: Item gate and pull request** (lead agent): `.claude/workflows/item-gate.js` until `passed: true`; then the pull request with the open questions of "Points for the lead and the owner" in its body. The ROADMAP row changes by the rules of `docs/process/delivery.md`.

---

## Existing tests that change

| File and test                                                                                                              | Old                                          | New                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/account-login.test.ts`, `TC-R1-06-48`                                                                       | `expect(setCookiesOf(res)).toHaveLength(2)`  | `toHaveLength(3)`: the session cookie, the device cookie and the trust cookie (Task 4 Step 3)                                                   |
| The R1-46 test of `createLoginMetrics` (if it counts the counters)                                                         | 3 counters                                   | 4 counters (Task 3 Step 4)                                                                                                                      |
| `apps/api/test/config.test.ts`, `packages/staff/test/config.unit.test.ts` (if a full object is compared)                   | the config object of R1-46                   | 2 more fields for each group (Task 1 Step 4)                                                                                                    |
| `packages/staff/test/cli.test.ts`, `cli.unit.test.ts`, `TC-R1-46-74` (if a full result or the full output is compared)     | `{ id, totpReset, loginUnlock }`             | `{ id, totpReset, loginUnlock, trustRevoked }`, and 1 more output line `staff_login_trust_revoked_cli` when the 2FA was removed (Task 7 Step 5) |
| `apps/api/test/login-lock-secrets.test.ts`, `TC-R1-46-32` (if each key of `login:*` or `staff:*` must match `KEY_PATTERN`) | `/^(login\|staff):lim:[apum]:[0-9a-f]{64}$/` | the test filters the keys `*:lim:*`, or the pattern also accepts `(login\|staff):trust:(a:\|g:)?[0-9a-f]{64}` (Tasks 4 and 6)                   |
| `apps/api/test/login-lock-docs.test.ts`, `TC-R1-46-12` (if it asserts the old paragraph)                                   | the words `Until then`                       | the new text (Task 9 Step 4)                                                                                                                    |

The planner read these tests and expects no change: `TC-R1-07-17` (step 1 sets only the pending cookie), the R1-07 step 2 and enrolment tests (`toContain` and `tokenIn`), the log out tests (`toEqual([<clear>])`), the `'clear'` tests of the password change in `account-session.test.ts`, the key lists of `account-lock.test.ts` (line 372 to 387), `staff-stores.test.ts` and `telemetry/api-telemetry.test.ts` (they filter by pattern or use their own store), and `TC-R1-46-32` and `TC-R1-46-33` for the metric points (they send no trust cookie). The rows with "(if ...)" are files that the planner did not read to the end: the implementer of the named task runs them and changes them only when they fail.

## Test-case edits

Task 9 Step 3 writes these edits into `R1-70-trusted-device.test-cases.md`. No edit changes a rule of the brief.

1. **The attribute order of the header (reading 1, `TC-R1-70-20`, `-40`, `-11`).** `cookieText` of `@prb/http` writes `Max-Age` last: `__Host-prb_trust=<87 characters>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`. The test-case file has `Max-Age` after `Path`. The order of attributes has no meaning for a browser. The tests use the order of `cookieText`.
2. **The e2e client address (`TC-R1-70-60`, `-62`).** The header `X-Test-Client-Ip` does not exist: the lead refused it in R1-46 (proposal 6). The tests use the set-up that `TC-R1-46-60` and `TC-R1-46-63` have on `main`: the `x-forwarded-for` header of the browser context and 2 trusted hops.
3. **`TC-R1-70-47` has 3 tests** (as `TC-R1-46-74`): `[break-glass CLI]` and `[reset-super-admin-2fa]` in `packages/staff/test` (the command, its settings and its output), and `(api)` in `apps/api/test` (the lock and step 1 with the keys of the API). A package test cannot start the API.
4. **`TC-R1-70-43` (f) and the value of `TS1` in `TC-R1-70-27`.** The candidate world and the staff world are 2 test worlds. The candidate tests use a value that `makeTrustValue` signs with another key in place of `TS1`, and the staff test uses such a value in place of `TA1`. The result is the same: the signature is not valid for the group.
5. **`TC-R1-70-37` and `TC-R1-70-48`** are split by group and part: `(candidate)`, `(staff)` and `[metric unit]`; `(a)` and `(b)`.
6. **The store API names (`TC-R1-70-02` to `-06`).** `create(u1)` is `generation` then `create({ account, generation })`; `beginCreate` and `commitCreate` are `generation` and `create`; `rotate(t1, u1)` is `create` with `replaces`. `check` gets the account with its stored password hash (reading 11). In `TC-R1-70-05` (b), a create that runs after the revocation with the old generation makes no trust (it is refused); a valid trust needs a new read of the generation.
7. **Reading 3.** The record value has a keyed hash of the account ID, not the ID. The key names are `login:trust:<h>`, `login:trust:a:<h>` and `login:trust:g:<h>` (and `staff:trust:...`).
8. **"Changed existing test cases".** In `R1-06-candidate-accounts.test-cases.md`: a `200` login and a `204` password change with a new token also set `__Host-prb_trust`. In `R1-07-staff-accounts.test-cases.md` (`TC-R1-07-41` and the step 2 cases): the answer that makes the session also sets `__Host-prb_staff_trust`.

## Points for the lead and the owner

Open questions for the owner (for the pull request body, each with the options and the recommendation):

1. **B8: does the current-password check of the password change honour the trust?** (a) Yes (planned: `TC-R1-70-35`, `-48`). (b) No: the 2 tests expect `429` on `D1`, and the check, the trusted take and `fail` are removed from the 2 password services. Recommendation: (a). An owner under a lock attack can then change the password on the trusted device; the cost is about 15 lines for each service.
2. **Reading 12: the trusted-try limit.** (a) The 5th wrong try with 1 trust in the window ends the trust (planned, no new setting). (b) No limit: a stolen cookie gives 20 tries each 60 s during a lock, the same as with no lock. Recommendation: (a). It is 1 small script and 1 call.
3. **The defaults.** 30 days and 5 devices for both groups. Option: a shorter staff life (for example 7 days, `STAFF_LOGIN_TRUST_SECONDS=604800`). Recommendation: keep 30 days; the setting permits a change with no code.
4. **The log out keeps the trust** (planned). Option: the log out deletes the trust of the device. Recommendation: keep it. The trust opens only the account lock, and the password (and for staff the second factor) is still necessary. A shared computer keeps the cookie, as it keeps the device cookie of the bot check.
   **Answer (owner, 2026-12-17): (b), the log out deletes the trust of that device**, for both groups. `DELETE /candidate/v1/session` and `DELETE /admin/v1/session` read the trust cookie with `trustTokenOf` and call the new store method `revoke(token, accountId)` (1 Lua script `LOGIN_TRUST_REVOKE_ONE_LUA`: delete the record and its index entry only when its `acct` is the keyed hash of the account of the session; else no write). The answer always clears the trust cookie (`cookieText(name, '', { maxAgeSeconds: 0 })`). A Redis error there gives 1 log line `login_trust_error` / `staff_login_trust_error` with `by` `logout` and does not stop the log out; a real delete gives `login_trust_revoked` / `staff_login_trust_revoked` with `by` `logout`; no audit row. The other devices keep their trusts. Tests: `TC-R1-70-08`, `-39`, `-49`; `TC-R1-70-36` ("the log out keeps it") now expects the log out to end the trust. The plan text of `TC-R1-70-36` and `TC-R1-70-60` above describes the old rule; the test-case file (point 16 of "Edits after the plan and the code") has the new rule.
5. **A change of the mobile number and a disable of a staff account do not revoke** (planned). A disabled account cannot sign in (`TC-R1-70-46`). Recommendation: no change now.
6. **Reading 11: the binding to the password hash** (planned). The staff password reset by an admin does not exist (R1-45); the binding ends the trusts at that reset with no extra code, and R1-45 adds its own revocation test. A side effect: a login rehash after a change of the Argon2 settings ends the trusts of the other devices of the account (decision P6).
7. **Readings 1 and 2: the cookie names, the value form and no new secret** (planned). A rotation of `SESSION_HMAC_KEY` or `STAFF_SESSION_HMAC_KEY` ends all trusts of the group, as it ends all sessions.
8. **No new UI text** (planned): no page lists or removes the trusted devices.
9. **Registration step 3 sets no trust** (planned, `TC-R1-70-20` (g)). Option: it sets one. Recommendation: keep it; the first login sets the trust.

Points for the lead:

10. **The audit gate.** This item has no new PostgreSQL data change and no new audit action (lead ruling). A revocation is a Redis step of a change that already has its audit row. If the audit reviewer wants a record of a revocation in the audit log, the smallest option is a field in `new_value` of the existing rows, but the test designer and the lead ruled that those values do not change. Say so in the pull request.
11. **The scope.** No proposal of the test designer was dropped: none makes the plan much larger. The 2-step API of `TC-R1-70-05` is 1 read and 1 argument (no extra function). The record has no clear account ID (stricter than reading 3, no extra cost).
12. **A residual race.** `TC-R1-70-34` needs both `check` calls before the first `create`. The Argon2 verify between them (tens of milliseconds) makes this true in practice. When the second `check` comes after the first `create`, that request gets the normal `429` (fail closed), and the first request has cleared the lock, so a retry passes. If the test is not stable over 20 runs, the repair is in the test (start the 2 requests behind a `hasher` gate), not a new rule in the store.
13. **The break-glass command and a login at the same time.** The command ends no session (R1-07: the guard ends a session of an account with no 2FA at its next request). Step 2 reads the trust generation before it reads the account row, so a step 2 that started before the command makes no valid trust.
14. **The e2e clock.** `TC-R1-70-62` sets the clock of M 30 s forward for a new TOTP step. The account lock of 60 s must still be active then: do not set it 60 s or more forward.
15. **CI time.** The new API tests add 9 test files to `test (apps)` (22 to 26 min now, limit 45 min). The tests with 20 runs (`TC-R1-70-33`, `-34`) each make 20 locks of 20 hashes: keep the 20 runs in 1 app. Report the job time in the pull request.

## Design conflicts

None. Design §16 has no rule for a trusted-device cookie, and no decision of §14 or §16 changes: each endpoint still checks the login and the permission on the server, the trust is not a session and not a master password, no secret is in a table, a log or a key name, and each PostgreSQL data change of the touched flows keeps its audit row in its transaction.
