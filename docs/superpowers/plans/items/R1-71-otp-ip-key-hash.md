# R1-71 OTP limit keys with a keyed hash of the IP address: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each implementer follows superpowers:test-driven-development (`docs/process/delivery.md` §2 step 4).

**Goal:** The Redis key names of the IP limit of the OTP service (R1-05) hold a keyed hash of the client IP address, not the address. Before this item the name is `otp:ip:<kind>:<IP limit key>:<window number>` with the IPv4 address or the IPv6 `/64` network in clear. After this item no key name and no value of Redis has an IP address. The limit rules do not change.

**Architecture:** 1 new pure function `otpIpHash` in `packages/notify/src/otp/keys.ts` makes the hash. The OTP service (`packages/notify/src/otp/service.ts`) calls it at the 2 places where it calls `ipLimitKey` now. `otpIpCounterKey` keeps its form and gets the hash in place of the IP limit key. The Lua scripts, the settings, the routes, the answers and the log lines do not change. The OTP service app (`apps/otp`), the candidate API group and the admin API group (`apps/api`) get the change through `createOtpService` of `@prb/notify`: no product file of an app changes. No migration, no new setting, no new secret.

**Tech Stack:** TypeScript, `node:crypto` (HMAC-SHA256), ioredis, Vitest with real PostgreSQL and Redis (`@prb/testing`, `@prb/test-world`), Supertest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §16 (security), §5.2 and §15 (the OTP limits in Redis), §14 (audit log). Requirement: `ROADMAP.md` row R1-71 and the note "R1-46 follow-ups". Test cases: `docs/superpowers/plans/items/R1-71-otp-ip-key-hash.test-cases.md` (23 cases, the 4 readings, the brief rules B1 to B8 and the section "Changed existing test cases").

**Lead rulings (2026-12-22):**

- The hash is HMAC-SHA256 with `config.otpHmacKey` (`OTP_HMAC_KEY`) of the text `ip:<IP limit key>`, as lower-case hex (64 characters). No new secret.
- The key name keeps its form: `otp:ip:<kind>:<IP hash>:<window number>`.
- `ipLimitKey` runs before each Redis command. An address that is not valid gives `NotifyError('invalid_ip')` and no Redis command.
- A running system gets no migration script. The new code does not read the old keys. The old keys expire by their TTL (window + 60 s; 660 s with the defaults). The IP limits start again for at most 1 window at the deploy. The README and the pull request say so.
- R1-71 adds no log field and no log event. The field `ip` of the lines `otp_request` and `otp_verify` (R1-05) is not in the scope. It is an owner question in the pull request.
- R1-71 and R1-72 are in 1 branch and 1 pull request. They share only `README.md` and `ROADMAP.md`.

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

- Do not change `packages/profile`, `packages/application`, `packages/eligibility`, or the profile and application pages of the portal (pull request #121, R1-93). The e2e test of this item is in `apps/portal/e2e/account/` and only imports from `apps/portal/e2e/profile/`.
- Do not change `apps/api/src/account/session/` (R1-72, same branch).
- Do not change `.github/workflows/ci.yml`, a migration, a Lua script, a setting or `.env.example`.
- No product file of `apps/otp/src` and `apps/api/src` changes. If a test of Task 1 needs such a change, stop and tell the lead agent.
- No IP address, no IP hash, no `otp:ip:` key name and no secret in a log line. This item adds no log call.
- No `SCAN` and no `KEYS` in product code. The new code never reads, writes or deletes an old key.
- No test has a real key. `K1` is `env.OTP_HMAC_KEY` of the test world. `K2` is `notifyTestEnv().OTP_HMAC_KEY` of a new call (a new value for each call).
- A test computes the expected hash with `createHmac` of `node:crypto`. It does not use `otpIpHash` for the expected value (but TC-R1-71-01 and TC-R1-71-03 call `otpIpHash` as the function under test).
- TDD: the `test(red)` commits come before the code commit. The name of each test starts with its test case ID. A change of an existing test is also committed red first.
- Run the commands from the repository root `/home/user/prb-portal`. Use `corepack pnpm`. The package names of the apps are in their `package.json` (`otp`, `api`, `portal`).
- The apps read `@prb/notify` from its build. Run `corepack pnpm --filter @prb/notify build` after each change of `packages/notify/src` and before each test run of an app.

## Review Focus

No Review Focus line of the build plan names R1-71. Review Focus 5 has R1-05 as its owner:

> 5. **OTP abuse: many requests for one mobile number or from one IP address, and guesses.** Expected: the limits refuse the request after the configured count, a used or expired OTP is refused, and the response does not show whether an account exists. Owner: R1-05 (tests `rate limit per mobile and per IP`, `no account enumeration`).

R1-71 changes the key of the IP limit, so this plan pins the IP part of that line again:

- Task 1 Step 2: `TC-R1-71-12` (120 requests, the 121st is refused, `retryAfterSeconds` 600 and 1), `TC-R1-71-13` (240 verifies), `TC-R1-71-14` (the `/64` group and the IPv4-mapped address), `TC-R1-71-15` (requests at the same time).
- Task 1 Step 4: `TC-R1-71-21` (`429` with `Retry-After: 600` through the route) and `TC-R1-71-23` (the staff reset request gives the same `202` at the IP limit: the answer does not show whether an account exists).

## Decisions of the planner

- **P1. The function.** `otpIpHash(hmacKey: string, ip: string): string` is in `packages/notify/src/otp/keys.ts`. Its input is the IP address, not the IP limit key. It calls `ipLimitKey(ip)` and gives `createHmac('sha256', hmacKey).update('ip:' + ipLimitKey(ip)).digest('hex')`. Thus no caller can make a hash of a text that `ipLimitKey` did not check and make normal, and `invalid_ip` comes before the hash. `@prb/notify` exports the function (`packages/notify/src/index.ts`). This is a small change of reading 1 of the test-case file (there the input is the IP limit key). For an IPv4 address the 2 forms give the same value. See "Test-case edits" point 1.
- **P2. Domain separation.** The inputs of `OTP_HMAC_KEY` are `recipient:<channel>:<recipient>` (`recipientHash`), `token:<token>` (the token hash), the input of `otpHash` (`packages/notify/src/otp/code.ts`) and now `ip:<IP limit key>`. No text of one kind is a text of another kind (`TC-R1-71-03`).
- **P3. The key name.** `otpIpCounterKey(kind: 'req' | 'verify', ipHash: string, windowNumber: number): string` gives `otp:ip:<kind>:<ipHash>:<windowNumber>`. Only the name of the second parameter changes (`ipKey` to `ipHash`). The kind is in the name, not in the hash: the request key and the verify key of 1 address have the same hash part (reading 2).
- **P4. The order in the service.** `requestOtp`: `checkTarget`, then `otpIpHash` (in the place of `ipLimitKey`, line 141), then the directory read and the script. `verifyOtp`: `checkTarget`, the code check, then `otpIpHash` (line 204), then the script. No Redis command comes before `otpIpHash`. The script arguments keep their order and their count: the 4th key of `otpRequest` and the 2nd key of `otpTakeTry` are the new names.
- **P5. No migration (reading 3).** The new code makes only new names. It sends no `SCAN`, no `KEYS`, no `DEL` and no `EXPIRE` for an old key. An old key expires at most 660 s (window 600 s + 60 s) after its last write. In the window of the deploy, 1 IP address can get at most 2 times `OTP_IP_LIMIT` requests and 2 times `OTP_VERIFY_IP_LIMIT` verifies. While old and new replicas run at the same time, each set counts on its own keys: the README says to deploy the OTP service and the 2 API groups together.
- **P6. No log change (reading 4).** The service has no log call. The controller of `apps/otp` does not change. `TC-R1-71-25` shows that the lines keep their field names and have no IP hash and no key name.
- **P7. No audit row (design §14).** The IP counters are in Redis and are not data of record, as in R1-05 (`TC-R1-05-63`). R1-71 changes no table row and adds no audit action. `TC-R1-71-26` shows it.
- **P8. No new endpoint (design §16).** R1-71 adds no route and changes no login rule. `TC-R1-71-27` shows that the route lists do not change and that a refused call (`400`, and `401` for a caller with no session) writes no `otp:ip:` key.
- **P9. The e2e case stays e2e.** The e2e stack has a Redis client: the fixture `connections` of `apps/portal/e2e/profile/fixtures.ts` has `connections.redis` (`PRB_E2E_REDIS_URL`), and `apps/portal` already uses `@prb/testing`. `TC-R1-71-40` is a Playwright test. It is not moved to the integration level.
- **P10. 2 tasks.** Task 1 has all tests of the code and the code. Its tests are in 2 `test(red)` commits (the package, then the apps), and the code is in 1 `fix:` commit after them. Task 2 has the documents.

## File Structure

```
packages/notify/src/otp/keys.ts            otpIpHash(); otpIpCounterKey(kind, ipHash, window)     (Task 1)
packages/notify/src/otp/service.ts         the 2 calls of otpIpHash; the header comment           (Task 1)
packages/notify/src/index.ts               the export otpIpHash                                   (Task 1)
packages/notify/test/otp-ip-keys.unit.test.ts     new: TC-R1-71-01, -02, -03                      (Task 1)
packages/notify/test/otp-ip-keys.test.ts          new: TC-R1-71-10 to -19                         (Task 1)
packages/notify/test/otp-service.test.ts          the helper ipCounter; TC-R1-05-10 (service)     (Task 1)
packages/notify/test/support/otp-world.ts         ipCounterKey(), KEYRE, CLEAR, serviceWithEnv()  (Task 1)
apps/otp/test/otp-world.ts                        ipCounterKey(), KEYRE, CLEAR                    (Task 1)
apps/otp/test/otp-ip-keys.test.ts                 new: TC-R1-71-20, -21, -26, -27                 (Task 1)
apps/otp/test/otp-ip-log.test.ts                  new: TC-R1-71-25                                (Task 1)
apps/otp/test/bot-check.test.ts                   new test TC-R1-71-22                            (Task 1)
apps/otp/test/otp-limits.test.ts, otp-verify.test.ts   the changed R1-05 tests                    (Task 1)
apps/api/test/otp-ip-keys-world.ts                new: ipCounterKey(), KEYRE, CLEAR               (Task 1)
apps/api/test/otp-ip-keys.test.ts                 new: TC-R1-71-23, TC-R1-71-27 (API)             (Task 1)
apps/api/test/login-lock-secrets.test.ts          TC-R1-71-24: the filter goes away               (Task 1)
apps/api/test/queue-redis.test.ts                 the changed R1-39 tests                         (Task 1)
apps/portal/e2e/account/otp-ip-keys.spec.ts       new: TC-R1-71-40                                (Task 1)
apps/api/test/otp-ip-key-docs.test.ts             new: TC-R1-71-30                                (Task 2)
README.md, ROADMAP.md                                                                             (Task 2)
docs/superpowers/plans/items/R1-05-otp-notification.md, .test-cases.md     1 note each            (Task 2)
docs/superpowers/plans/items/R1-71-otp-ip-key-hash.test-cases.md           the edits of this plan (Task 2)
```

## Task order

| Task | Subject                                       | Test cases             | Needs |
| ---- | --------------------------------------------- | ---------------------- | ----- |
| 1    | The IP hash, the key name, and all code tests | 01 to 03, 10 to 27, 40 | —     |
| 2    | Documents, then the item gate                 | 30                     | 1     |

Task 2 can start when the `fix:` commit of Task 1 is on the branch. R1-72 can run in parallel with the 2 tasks: it shares only `README.md` and `ROADMAP.md` (Task 2 Step 3 and Step 5).

## Test conventions of this plan

- `K1`, `K2`, `H(k, x)`, `IPA`, `IPB`, `IPM`, `IP6A`, `IP6B`, `IP6C`, `KEYRE` and `CLEAR` are those of the test-case file. `H(k, x)` is `createHmac('sha256', k).update('ip:' + x).digest('hex')`.
- `T0` and `W0` depend on the world:
  - `packages/notify/test/support/otp-world.ts` and the default of `apps/otp/test/otp-world.ts`: `T0` is `2026-12-07T10:00:00.000Z`, `W0` is `2994396`. `T0` is the first millisecond of its window.
  - `apps/api/test/account-world.ts` and `staff-world.ts`: `T0` is `2026-12-08T10:00:00.000Z`, `W0` is `2994540`.
  - A test of an app reads the window with `windowNumber(w.now(), 600)` of `@prb/notify`. Only the tests of `packages/notify` use the literal `2994396`.
- The test helper `ipCounterKey(hmacKey: string, kind: 'req' | 'verify', ip: string, window: number): string` gives `` `otp:ip:${kind}:${H(hmacKey, ipLimitKey(ip))}:${String(window)}` ``. It uses `createHmac` and `ipLimitKey` of `@prb/notify` (in `packages/notify`: of `../../src/index.js`). It does not use `otpIpHash` or `otpIpCounterKey`. The same 3 exports (`ipCounterKey`, `KEYRE`, `CLEAR`) are in `packages/notify/test/support/otp-world.ts`, in `apps/otp/test/otp-world.ts` and in the new `apps/api/test/otp-ip-keys-world.ts`.
- `expectNoClear(text: string): void` (next to `CLEAR` in each of the 3 files): `for (const value of CLEAR) expect(text).not.toContain(value)`.
- `REDISCMD` (only in `packages/notify/test/otp-ip-keys.test.ts`): `vi.spyOn(w.redis, 'sendCommand')`. For each call it keeps the command name (lower-case) and the arguments as text. `w.redis` is the client of the service. The dump of the world uses another client (`admin`), so a dump adds no entry.
- `serviceWithEnv(changes: Record<string, string>): OtpService` is a new method of `OtpWorld` (`packages/notify/test/support/otp-world.ts`): a new service with `loadOtpConfig({ NODE_ENV: 'test', ...env, ...changes })` and a new notifier on the same Redis client, queue and clock, with the directory D. It does not replace `w.service`.
- A test that passes at once in its red step is recorded in the commit message. Then, after the green step, the implementer breaks the rule in the code for a moment, sees the test fail, and puts the rule back (build plan Task 7 Step 6). The steps name these tests.

---

### Task 1: The IP hash, the key name, and all code tests

**Files:**

- Change: `packages/notify/src/otp/keys.ts`, `packages/notify/src/otp/service.ts`, `packages/notify/src/index.ts`
- New tests: `packages/notify/test/otp-ip-keys.unit.test.ts`, `packages/notify/test/otp-ip-keys.test.ts`, `apps/otp/test/otp-ip-keys.test.ts`, `apps/otp/test/otp-ip-log.test.ts`, `apps/api/test/otp-ip-keys.test.ts`, `apps/api/test/otp-ip-keys-world.ts`, `apps/portal/e2e/account/otp-ip-keys.spec.ts`
- Changed tests: `packages/notify/test/otp-service.test.ts`, `packages/notify/test/support/otp-world.ts`, `apps/otp/test/otp-world.ts`, `apps/otp/test/otp-limits.test.ts`, `apps/otp/test/otp-verify.test.ts`, `apps/otp/test/bot-check.test.ts`, `apps/api/test/login-lock-secrets.test.ts`, `apps/api/test/queue-redis.test.ts`

**Interfaces:**

Existing interfaces that the task uses (do not change them):

```ts
// packages/notify/src/ip.ts
export function ipLimitKey(ip: string): string; // throws NotifyError('invalid_ip')
// packages/notify/src/recipient.ts
export function recipientHash(hmacKey: string, channel: Channel, normal: string): string;
// packages/notify/src/otp/keys.ts
export function windowNumber(now: Date, windowSeconds: number): number;
// packages/notify/src/config.ts
interface OtpConfig {
  otpHmacKey: string;
  ipLimit: number;
  ipWindowSeconds: number;
  verifyIpLimit: number;
  verifyIpWindowSeconds: number; /* ... */
}
// packages/notify/src/otp/service.ts
export function createOtpService(deps: {
  redis: Redis;
  config: OtpConfig;
  notifier: Notifier;
  directory: RecipientDirectory;
  now?: () => Date;
}): OtpService;
```

New and changed interfaces:

```ts
// packages/notify/src/otp/keys.ts
// The keyed hash of the IP limit key of an address: lower-case hex of HMAC-SHA256(hmacKey,
// 'ip:' + ipLimitKey(ip)). Throws NotifyError('invalid_ip').
export function otpIpHash(hmacKey: string, ip: string): string;

// ipHash: the result of otpIpHash. The name is otp:ip:<kind>:<ipHash>:<windowNumber>.
export function otpIpCounterKey(
  kind: 'req' | 'verify',
  ipHash: string,
  windowNumber: number,
): string;
```

- [ ] **Step 1: Write the test helpers of the package.**

  In `packages/notify/test/support/otp-world.ts` add the exports `KEYRE` (`/^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/`), `CLEAR` (`['203.0.113.7', '203.0.113.8', '198.51.100.', '2001:db8', '::/64', '::ffff:']`), `expectNoClear`, `ipCounterKey` (see the conventions) and the constants `IPM`, `IP6A`, `IP6B`, `IP6C`. Add the method `serviceWithEnv` to `OtpWorld`.

  In `packages/notify/test/otp-service.test.ts`:
  - Change the helper `ipCounter` (line 91): `return world().redis.get(ipCounterKey(world().env.OTP_HMAC_KEY, kind, ip, window));`. Remove the import `otpIpCounterKey`.
  - In `TC-R1-05-10 (service)` add `'203.0.113.7'` to the list `secrets` (line 119).

- [ ] **Step 2: Write the failing tests of the package.**

  `packages/notify/test/otp-ip-keys.unit.test.ts` (imports `otpIpHash`, `otpIpCounterKey`, `recipientHash` of `../src/index.js`):

  - `it('TC-R1-71-01 the key name has the keyed hash of the IP limit key', ...)`: with a test key `K1` (`notifyTestEnv().OTP_HMAC_KEY`):
    - `otpIpCounterKey('req', otpIpHash(K1, '203.0.113.7'), 2994396)` is `` `otp:ip:req:${H(K1, '203.0.113.7')}:2994396` `` and has 83 characters.
    - `otpIpCounterKey('verify', otpIpHash(K1, '203.0.113.7'), 2994396)` is `` `otp:ip:verify:${H(K1, '203.0.113.7')}:2994396` `` and has 86 characters.
    - `otpIpCounterKey('req', otpIpHash(K1, '2001:db8:1:2::1'), 2994397)` is `` `otp:ip:req:${H(K1, '2001:db8:1:2::/64')}:2994397` ``.
    - Each name matches `KEYRE` and passes `expectNoClear`. The text between `otp:ip:req:` and `:2994396` is equal to the text between `otp:ip:verify:` and `:2994396`.
  - `it('TC-R1-71-02 the spelling variants of 1 address give 1 key name', ...)`: `name(ip)` is `otpIpCounterKey('req', otpIpHash(K1, ip), 2994396)`.
    - (a) `name` of `203.0.113.7`, `::ffff:203.0.113.7`, `::ffff:cb00:7107` and `::FFFF:203.0.113.7`: a `Set` of the 4 names has the size 1.
    - (b) `name` of `2001:db8:1:2::1`, `2001:db8:1:2:ffff:ffff:ffff:ffff`, `2001:DB8:1:2::1`, `2001:0db8:0001:0002:0000:0000:0000:0001` and `2001:db8:1:2::abcd`: size 1.
    - (c) `203.0.113.8`, `2001:db8:1:3::1`, `::203.0.113.7`, `64:ff9b::203.0.113.7`, `0.0.0.0`, `::`: the `Set` of the 6 names has the size 5, and `name('::203.0.113.7')` is equal to `name('::')`. No name of (c) is the name of (a) or the name of (b).
  - `it('TC-R1-71-03 the IP hash has its own input text and is different for each key', ...)`: with `K1` and `K2`:
    - `otpIpHash(K1, '203.0.113.7')` is `H(K1, '203.0.113.7')` and matches `/^[0-9a-f]{64}$/`.
    - The 6 values are all different (a `Set` of size 6): `otpIpHash(K1, '203.0.113.7')`, `otpIpHash(K2, '203.0.113.7')`, `createHmac('sha256', K1).update('203.0.113.7').digest('hex')`, `recipientHash(K1, 'sms', '9876500001')`, `recipientHash(K1, 'email', 'ip@example.test')`, and `createHmac('sha256', K1).update('token:' + 'A'.repeat(43)).digest('hex')`.
    - No value of the 6 has the text `K1` or `K2`.
    - `otpIpHash(K1, 'fe80::1%eth0')` and `otpIpHash(K1, '2001:db8:1:2::/64')` throw `NotifyError` with the code `invalid_ip` (decision P1: the input is an address).

  `packages/notify/test/otp-ip-keys.test.ts` (`useOtpWorld()`; the helpers `target`, `request`, `verify`, `nextCode`, `numbers`, `state` and the `vi.mock('node:crypto', ...)` block are the same as in `otp-service.test.ts`; `counter(kind, ip, window = 2994396)` is `w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, kind, ip, window))`):

  - `it('TC-R1-71-10 Redis has the IP hash and no IP address after a request and 2 verifies', ...)`: `nextCode(482913)`. `request()` gives `ACCEPTED`. Then `w.keys('otp:ip:*')` is exactly `[ipCounterKey(K1, 'req', IPA, 2994396)]`, its value is `'1'`, and its TTL (`w.redis.ttl`) is from 1 to 660. `verify('000001')` gives `{ verified: false }`. `verify('482913')` gives a verified result with a token of 43 characters. Then `counter('verify', IPA)` is `'2'` and `w.keys('otp:ip:*')` has exactly 2 names. After each of the 3 steps: each `otp:ip:` name matches `KEYRE`, and `w.dump()` passes `expectNoClear` and has no `K1`, no `482913` and (after the last step) no token.
  - `it('TC-R1-71-11 the /64 group and the IPv4-mapped address share 1 hashed key', ...)`: 1 request each, with the recipients `9876511000` to `9876511005`, from `IP6A`, `IP6B`, `2001:DB8:1:2::abcd`, `IP6C`, `IPA`, `IPM`: each gives `ACCEPTED`. Then `verify('000001', { recipient: '9876511000', ip: IP6B })` gives `{ verified: false }`. Then `counter('req', IP6A)` is `'3'`, `counter('req', IP6C)` is `'1'`, `counter('req', IPA)` is `'2'`, `counter('verify', IP6A)` is `'1'`. `w.keys('otp:ip:*')` has exactly 4 names, each matches `KEYRE`. `w.dump()` passes `expectNoClear`.
  - `it('TC-R1-71-12 120 requests for each IP address, then limited until the window ends', ...)` (Review Focus 5): 120 requests from `IPA` for `9876510000` to `9876510119` give `ACCEPTED`; `counter('req', IPA)` is `'120'`. `before = await w.dump()`. `9876510120` from `IPA` gives `{ status: 'limited', retryAfterSeconds: 600 }` and `w.dump()` is `before`. `9876510121` from `IPB` gives `ACCEPTED`. `w.at(599)`: `9876510122` from `IPA` gives `{ status: 'limited', retryAfterSeconds: 1 }`. `w.at(600)`: `9876510122` from `IPA` gives `ACCEPTED`, and `counter('req', IPA, 2994397)` is `'1'`.
  - `it('TC-R1-71-13 240 verifies for each IP address, then limited', ...)` (Review Focus 5): the steps of `TC-R1-05-33 (service)` (49 open codes `482913` for `9876520000` to `9876520048`, requested from `IPB`; 240 wrong verifies from `IPA`, 5 for each of the first 48 numbers, each gives `{ verified: false }`). Then `counter('verify', IPA)` is `'240'`. `verify('482913', { recipient: '9876520048' })` from `IPA` gives `{ status: 'limited', retryAfterSeconds: 600 }` and `(await state('9876520048')).tries` is `'0'`. The same from `IPB` gives a verified result.
  - `it('TC-R1-71-14 the addresses of 1 /64 and the IPv4-mapped address share 1 limit', ...)`: `w.configure({ OTP_IP_LIMIT: '30' })`. 15 requests from `IP6A` and 15 from `IP6B` (30 numbers) give `ACCEPTED`. 1 from `2001:db8:1:2::abcd` gives `{ status: 'limited', retryAfterSeconds: 600 }`. 1 from `IP6C` gives `ACCEPTED`. Then `await w.redis.flushall()` and new numbers (the "new world" of the test case): 15 from `IPA` and 15 from `IPM` give `ACCEPTED`; 1 from `::ffff:cb00:7107` gives `{ status: 'limited', retryAfterSeconds: 600 }`.
  - `it.each(RUNS)('TC-R1-71-15 (a) run %i: 40 requests at the same time from 1 address give 30', ...)` and `it.each(RUNS)('TC-R1-71-15 (b) run %i: 40 requests at the same time from 1 /64 give 30', ...)`, with `RUNS = Array.from({ length: 10 }, (_, i) => i + 1)`. Each run has a new world with `OTP_IP_LIMIT=30`. (a) `Promise.all` of 40 requests (40 numbers) from `IPA`: 30 `accepted` and 10 `limited`; `counter('req', IPA)` is `'30'`; `w.keys('otp:state:*')` has 30 names; `w.queue.getJobs()` has 30 jobs. (b) `Promise.all` of 40 requests, 10 from each of `IP6A`, `IP6B`, `2001:db8:1:2::abcd`, `2001:db8:1:2::abce`: 30 `accepted` and 10 `limited`; `w.keys('otp:ip:req:*')` has exactly 1 name and its value is `'30'`.
  - `it('TC-R1-71-16 a double request and a repeated verify count as R1-05', ...)`: `nextCode(482913)` 2 times. `Promise.all` of 2 equal `request()` calls: 1 `accepted` and 1 `limited`. `counter('req', IPA)` is `'1'`. Then `verify('000001')` 2 times, 1 after the other: each gives `{ verified: false }`. `counter('verify', IPA)` is `'2'` and `(await state()).tries` is `'2'`.
  - `it('TC-R1-71-17 the old keys with the clear address are not read and not changed', ...)`: the test writes with the `admin` client of the world (add `w.redis` calls before the spy starts): `set('otp:ip:req:203.0.113.7:2994396', '120', 'EX', 660)`, `set('otp:ip:verify:203.0.113.7:2994396', '240', 'EX', 660)`, `set('otp:ip:req:2001:db8:1:2::/64:2994396', '120', 'EX', 660)`. It reads the value and the TTL of each old key. Start `REDISCMD`. `w.at(1)`. `request({ recipient: '9876512000' })` from `IPA` and `request({ recipient: '9876512001', ip: IP6A })` give `ACCEPTED`. `verify('000001', { recipient: '9876512000' })` gives `{ verified: false }`. Stop `REDISCMD`. Then `counter('req', IPA)`, `counter('req', IP6A)` and `counter('verify', IPA)` are each `'1'`. Each old key has the same value as before, and its TTL is not more than before. `REDISCMD` has no command with the name `scan`, `keys`, `del` or `expire`, and no argument of a command starts with `otp:ip:req:203.`, `otp:ip:verify:203.` or `otp:ip:req:2001:`. This test shows the reset of 1 window at the deploy (decision P5).
  - `it('TC-R1-71-18 2 services with 1 key share the count, and a new key starts it again', ...)`: `S1 = w.service`, `S2 = w.serviceWithEnv({})`, `K2 = notifyTestEnv().OTP_HMAC_KEY`, `S3 = w.serviceWithEnv({ OTP_HMAC_KEY: K2 })`. 60 `requestOtp` calls from `IPA` on `S1` and 60 on `S2` (120 numbers) give `ACCEPTED`; `counter('req', IPA)` is `'120'`. 1 more on `S1` and 1 more on `S2`: `{ status: 'limited', retryAfterSeconds: 600 }`. 1 on `S3`: `ACCEPTED`, and `w.redis.get(ipCounterKey(K2, 'req', IPA, 2994396))` is `'1'`.
  - `it('TC-R1-71-19 an address that is not valid gives invalid_ip and no Redis command', ...)`: start `REDISCMD` (first run 1 valid `request` and clear the spy, so that the scripts are loaded). For each `ip` of `''`, `'203.0.113.7%eth0'`, `'fe80::1%eth0'`, `'২০৩.০.১১৩.৭'`, `'203.0.113.256'`, `' 203.0.113.7'`, `'203.0.113.7:8080'`, `"203.0.113.7' or 1=1 --"`, `'*'` and `'1'.repeat(4096)`: `request({ recipient: '9876513000', ip })` and `verify('000001', { recipient: '9876513000', ip })` each reject with a `NotifyError` whose `code` is `invalid_ip` and whose `message` is `invalid_ip` (so the message does not have the input text). `REDISCMD` has 0 calls after each call. At the end `w.keys('otp:ip:*')` has only the key of the first valid request.

- [ ] **Step 3: Run the tests of the package and see them fail. Commit.**

  ```
  corepack pnpm --filter @prb/notify exec vitest run test/otp-ip-keys.unit.test.ts test/otp-ip-keys.test.ts test/otp-service.test.ts
  ```

  Expected failures:
  - `TC-R1-71-01`, `-02`, `-03`: `otpIpHash is not a function` (no export).
  - `TC-R1-71-10`, `-11`, `-12`, `-13`, `-15`, `-16`, `-17`, `-18`: the hashed key does not exist (`null`), or the name does not match `KEYRE`, or the dump has `203.0.113.7`.
  - `TC-R1-05-10 (service)`: the dump has `203.0.113.7`. `TC-R1-05-35 (service)` and `TC-R1-05-36 (service)`: `ipCounter` gives `null`.
  - `TC-R1-71-14` and `TC-R1-71-19` pass at once (the limit rules and the `invalid_ip` order are those of R1-05). Record this in the commit message.

  ```
  git add packages/notify/test
  git commit -m "test(red): TC-R1-71-01, -02, -03, -10 to -19; TC-R1-05-10, -35, -36 (service) with the IP hash (TC-R1-71-14 and -19 pass at once)"
  ```

- [ ] **Step 4: Write the failing tests of the apps.**

  **Helpers.** Add `KEYRE`, `CLEAR`, `expectNoClear` and `ipCounterKey` to `apps/otp/test/otp-world.ts`, and make the new file `apps/api/test/otp-ip-keys-world.ts` with the same 4 exports (imports: `createHmac` of `node:crypto`, `ipLimitKey` of `@prb/notify`, `expect` of `vitest`).

  **`apps/otp/test/otp-ip-keys.test.ts`** (`useOtpApiWorld({ postgres: true })`; `sms(recipient, purpose)` as in `otp-limits.test.ts`; `key(w, kind, ip)` is `ipCounterKey(w.env.OTP_HMAC_KEY, kind, ip, windowNumber(w.now(), 600))`):

  - `it('TC-R1-71-20 the hashed key is of the address of the trusted proxy only', ...)`: `app = await w.candidate({ trustProxyHops: 1 })`.
    - `app.post(REQUEST, sms('9876540031'), '198.51.100.99, 203.0.113.7')`: `expectAccepted`. `w.redis.get(key(w, 'req', IPA))` is `'1'`. `w.redis.exists(key(w, 'req', '198.51.100.99'))` is `0`, and `w.keys('*198.51.100.99*')` is `[]`.
    - `request(app.server).post(REQUEST).set('Origin', ORIGIN).set('X-Forwarded-For', "203.0.113.7'; drop table notification_log; --").send(sms('9876540032'))`: `expectError(res, 400, 'bad_request')`, and `w.keys('otp:ip:*')` has the same list as before this request.
    - `app.post(VERIFY, { ...sms('9876540031'), code: <a wrong code> }, '198.51.100.99, 203.0.113.7')`: `expectInvalid` (`422` `otp_invalid`). `w.redis.get(key(w, 'verify', IPA))` is `'1'`.
    - Each name of `w.keys('otp:ip:*')` matches `KEYRE`. `w.dump()` passes `expectNoClear`. The query `select to_regclass('public.notification_log') is not null as found` (with `w.central`) gives `true`.
  - `it('TC-R1-71-21 the routes give 429 with Retry-After 600 at the IP limits', ...)` (Review Focus 5): `w.configure({ OTP_IP_LIMIT: '30', OTP_VERIFY_IP_LIMIT: '2' })`. 30 requests from `IPA` (`9876550000` to `9876550029`): `expectAccepted`. The 31st (`9876550030`): `expectLimited(res, 600)`. 2 verifies of `9876550000` with a wrong code from `IPA`: `expectInvalid`. The 3rd: `expectLimited(res, 600)`. (`expectLimited` and `expectInvalid` check the exact bodies of R1-05.)
  - `it('TC-R1-71-26 a request and a verify write no audit row and no table row', ...)` (delivery §3 audit gate, design §14.1, decision P7): `before = await w.auditCounts()` and the row count of each table of `prb_central` (the helper `tableCounts` of `otp-delivery.test.ts`: move it to `otp-world.ts` with no change and import it in the 2 files). 1 request from `IPA` and 1 right verify (`w.codeOf(await w.jobOf(...))`). Then the counts are equal to `before`. Also: `git diff --stat main -- packages/db apps/*/migrations` is not part of the test; the gate checks that R1-71 adds no migration.
  - `it('TC-R1-71-27 a refused call writes no IP key, and the routes do not change', ...)` (design §16, decision P8): each bad body of the list `BAD_BODIES` of `otp-request.test.ts` (export the list from that file, or copy 3 of its entries: no `purpose`, a `channel` `fax`, a `recipient` `5876500001`) on `REQUEST` and on `VERIFY` gives `400`, and `w.keys('otp:ip:*')` is `[]` at the end.

  **`apps/otp/test/otp-ip-log.test.ts`** (`useOtpApiWorld()`, no PostgreSQL; this file stops Redis, so it has only this test):

  - `it('TC-R1-71-25 the log lines keep their fields and have no IP hash and no key name', ...)` (decision P6): `w.configure({ OTP_IP_LIMIT: '1' })`, `app = await w.candidate()`. From `IPA`: 1 accepted request (`9876560000`), 1 refused request (`9876560001`, `429`), 1 wrong verify of `9876560000` (`422`), 1 right verify (`200`). Then `await w.own.stopServer()`, 1 request and 1 verify (each `expectError(res, 500, 'internal_error')`), and `await w.own.startServer()` in a `finally` block. The lines are `app.logs.lines.map((line) => JSON.parse(line))`:
    - The list of the `event` values that start with `otp_` is, in order: `otp_request`, `otp_request`, `otp_verify`, `otp_verify`, `otp_request_failed`, `otp_verify_failed`. The `result` values of the first 4 are `accepted`, `limited`, `invalid`, `verified`.
    - Each line `otp_request` and `otp_verify` has exactly the keys `BASE_KEYS` and `event`, `purpose`, `channel`, `recipientMasked`, `ip`, `result`, `requestId`. Each failed line has exactly the keys `BASE_KEYS` and `event`, `errorName`, `requestId`, and optionally `errorCode`. `BASE_KEYS` is a literal list in the test: the keys that the logger of `apps/otp` adds to each line (read them from a line of this red run; they include `level`, `time` and `msg`).
    - `app.logs.text` does not have `H(K1, '203.0.113.7')`, the text `otp:ip:` or `K1`. The text of each failed line does not have `203.0.113.7`.
    - The 2 `500` bodies have exactly the keys `error` and `requestId` (`expectError` checks it) and their text has no `otp:`.

  **`apps/otp/test/bot-check.test.ts`**: add after `TC-R1-06-36`:

  - `it('TC-R1-71-22 the R1-05 counters under the bot check have the IP hash', ...)`: the steps of `TC-R1-06-36` (`app = await w.candidate({ env: DEFAULTS })`; 10 requests from `IPA` with no solution give `202`; the 11th with no solution gives `428` `bot_check_required` and `r105Counters(w)` does not change; the 11th with a solved challenge gives `202`, with the helpers of the file). Then: each name of `w.keys('otp:ip:req:*')` matches `KEYRE`; there is exactly 1 such name and its value is `'11'`. Each name of `w.keys('bot:*')` matches the R1-06 forms (literal patterns in the test, from the key functions of `packages/bot-check/src`). `w.dump()` passes `expectNoClear`.

  **Changed R1-05 tests of `apps/otp`:**
  - `otp-limits.test.ts` line 39: `ipCounter` becomes `w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, 'req', ip, windowNumber(w.now(), 600)))`. Remove the imports `ipLimitKey` and `otpIpCounterKey`.
  - `otp-verify.test.ts` `TC-R1-05-19` (line 122): after `toHaveLength(1)` add `expect((await w.keys('otp:ip:req:*'))[0]).toMatch(KEYRE)`.
  - `bot-check.test.ts` `r105Counters` and `otp-delivery.test.ts` `TC-R1-05-39`: no change of the text.

  **`apps/api/test/otp-ip-keys.test.ts`** (2 worlds in 1 file, as `login-lock-secrets.test.ts`: `accounts = useAccountWorld({ queueRedis: 'own' })` and `staff = useStaffWorld()`):

  - `it('TC-R1-71-23 (candidate) the candidate group writes only hashed IP keys, on REDIS_URL', ...)`: `w = accounts()`, `w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' })`, `await w.seedA1()`, `c = await w.c()`. `token = await w.tok('registration', 'sms', '9123456780', { direct: true })`. `c.send('post', '/candidate/v1/registration/start', { body: { name: 'Ananya Mondal', dateOfBirth: '2003-08-14', mobile: '9123456780', verificationToken: token }, ip: IPA })` gives `201`. `c.send('post', '/candidate/v1/password-reset/otp', { body: { login: A1.mobile }, ip: IPA })` gives `202`. Then: `w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, 'req', IPA, windowNumber(w.now(), 600)))` is `'1'`. Each name of `w.redis.keys('otp:ip:*')` matches `KEYRE`. `w.queueRedis.keys('otp:*')` is `[]`. `dumpRedis(w.redis)` and `dumpRedis(w.queueRedis)` (`@prb/testing`) pass `expectNoClear`.
  - `it('TC-R1-71-23 (staff) the admin group writes only hashed IP keys, and the 6th request gives the same 202', ...)` (Review Focus 5): `w = staff()`, `w.configure({ OTP_IP_LIMIT: '5' })`, `await w.seed('PA1')`, `{ m, jobs } = await resetApp(w)`. `RQ(m, 'unknown<n>@prb.example.test', { ip: IPB })` for `n` 1 to 5, then `RQ(m, 'pa1@prb.example.test', { ip: IPB })`. Each of the 6 answers: `expectAcc(res)` (`202` with the body `ACC_BODY`) and `res.headers['retry-after']` is `undefined`. `jobs.resets()` has 0 jobs (the IP limit refused the request of PA1 in the service, as `TC-R1-45-18 (c)`). `w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, 'req', IPB, windowNumber(w.now(), 600)))` is `'5'`. Each name of `w.keys('otp:ip:*')` matches `KEYRE`. `w.dump()` passes `expectNoClear`. See "Test-case edits" point 2 for the `202`.
  - `it('TC-R1-71-27 (API) a call with no session writes no IP key', ...)` (design §16, the caller with no permission): `w = accounts()`, `c = await w.c()`. `c.send('post', '/candidate/v1/account/contact-change/otp', { body: { channel: 'sms', value: '9123456781' }, ip: IPA })` with no cookie gives `expectError(res, 401, 'unauthorized')`. `w.keys('otp:ip:*')` is `[]`. (If the body keys of the route are other names, use the names of `apps/api/src/account/contact-change/`; the `401` comes before the body rule or after it, and the key list is empty in the 2 cases.)

  **`apps/api/test/login-lock-secrets.test.ts`** (`TC-R1-71-24`, brief B5):
  - `expectPlainRedis`: remove the 2 comment lines 91 and 92 and the filter. The first line becomes `const blocks = dump.split(/\n(?! )/);`. Add: `const otpBlocks = blocks.filter((block) => block.startsWith('otp:ip:')); expect(otpBlocks.length).toBeGreaterThan(0); for (const block of otpBlocks) { expect(block.split('\n')[0]?.split(' ')[0]).toMatch(KEYRE); expectNoClear(block); }`.
  - `TC-R1-46-32 (candidate)`: before the line `w.at(70)`, add `expect((await c.send('post', '/candidate/v1/password-reset/otp', { body: { login: '9876500002' }, ip: IPA })).status).toBe(202);`. The test has then OTP keys of `IPA` (this request) and of `IPC` (`w.tok`).
  - `TC-R1-46-32 (staff)`: before the line `const ips = [IPA, IPB, IPC];`, add `expect((await RQ(m, 'nobody@prb.example.test', { ip: IPB })).status).toBe(202);` (`RQ` of `staff-reset-world.ts`).
  - Add 2 new tests that own the ID (the 2 old tests keep their names): `it('TC-R1-71-24 the Redis check of the login limit has no exclusion of otp:ip:', ...)` reads the text of this test file (`readFileSync(new URL(import.meta.url))`) and expects that it has no `!block.startsWith('otp:ip:')` filter: the text `filter((block) => !block.startsWith(` is not in the file. The behaviour is in the 2 changed tests; this test stops a return of the exclusion.

  **`apps/api/test/queue-redis.test.ts`** (`TC-R1-39-19`, `-20`): in `otpSteps`, after line 114, add `for (const key of await ra.keys('otp:ip:*')) expect(key).toMatch(KEYRE);`.

  **`apps/portal/e2e/account/otp-ip-keys.spec.ts`** (`test` and `expect` of `./support`, `N1` of `./support`, `contextWithIp` and `signUpToStep2` of `./flows`, `dumpRedis` of `@prb/testing`):

  - `test('TC-R1-71-40 the Redis of the stack has the IP hash and not the address after a sign-up', async ({ browser, world, connections }) => { ... })`: `context = await contextWithIp(browser, '203.0.113.7')` (the stack has `TRUST_PROXY_HOPS=2`). `page = await context.newPage()`. `await signUpToStep2(page, world, N1)` (the OTP request, the code of the fake sender, the verify; the page then shows step 2, as before R1-71). `keys = await connections.redis.keys('otp:ip:*')`: at least 1 name starts with `otp:ip:req:` and at least 1 with `otp:ip:verify:`; each name matches `/^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/`. `await dumpRedis(connections.redis)` does not have `203.0.113.7`. `await context.close()`.

- [ ] **Step 5: Run the tests of the apps and see them fail. Commit.**

  ```
  corepack pnpm --filter @prb/notify build
  corepack pnpm --filter otp exec vitest run test/otp-ip-keys.test.ts test/otp-ip-log.test.ts test/bot-check.test.ts test/otp-limits.test.ts test/otp-verify.test.ts test/otp-delivery.test.ts
  corepack pnpm --filter api exec vitest run test/otp-ip-keys.test.ts test/login-lock-secrets.test.ts test/queue-redis.test.ts
  corepack pnpm --filter portal exec playwright test e2e/account/otp-ip-keys.spec.ts
  ```

  Expected failures (the build of `@prb/notify` is still the code of `main`):
  - `TC-R1-71-20`, `-22`, `-23` (candidate), `-23` (staff), `-40`: the hashed key is `null`, or a name does not match `KEYRE`, or the dump has `203.0.113.7` or `203.0.113.8`.
  - `TC-R1-46-32 (candidate)` and `(staff)`: an `otp:ip:` block has an IP address. `TC-R1-05-30`, `-32`, `-35`, `-36` (OTP service) of `otp-limits.test.ts` where they read `ipCounter`, `TC-R1-05-19`, `TC-R1-39-19`, `-20`, `-22`, `-23`: `null` or no match of `KEYRE`.
  - `TC-R1-71-21`, `-25`, `-26`, `-27`, `-27 (API)` and `TC-R1-71-24` (the file test) pass at once: they pin rules that R1-71 must not change. Record this in the commit message.
  - If `TC-R1-46-32` fails for another cause (the new reset request gives a status that is not `202`), stop and tell the lead agent. Do not change the expected status.

  ```
  git add apps/otp/test apps/api/test apps/portal/e2e/account/otp-ip-keys.spec.ts
  git commit -m "test(red): TC-R1-71-20 to -27, -40; the R1-05, R1-39 and R1-46 tests with the IP hash (TC-R1-71-21, -24, -25, -26, -27 pass at once)"
  ```

- [ ] **Step 6: Write the code.**

  `packages/notify/src/otp/keys.ts`:
  - The header comment becomes: "The Redis keys of the OTP service. A key holds a keyed hash of the recipient, of the token or of the IP limit key, never the recipient, the code, the token or an IP address."
  - Add the imports `createHmac` of `node:crypto` and `ipLimitKey` of `../ip.js`.
  - Add `otpIpHash` with the signature of "Interfaces": `return createHmac('sha256', hmacKey).update(`ip:${ipLimitKey(ip)}`).digest('hex');`.
  - `otpIpCounterKey`: rename the parameter `ipKey` to `ipHash`. The template stays `` `otp:ip:${kind}:${ipHash}:${String(windowNumber)}` ``.

  `packages/notify/src/otp/service.ts`:
  - Line 3 of the header comment: "key or a value holds only keyed hashes, never a code, a recipient, a token or an IP address."
  - Remove the import of `ipLimitKey`. Add `otpIpHash` to the import of `./keys.js`.
  - `requestOtp` line 141: `const ipHash = otpIpHash(hmacKey, input.ip);`. Line 165: `otpIpCounterKey('req', ipHash, ipWindow)`.
  - `verifyOtp` line 204: `const ipHash = otpIpHash(hmacKey, input.ip);`. Line 212: `otpIpCounterKey('verify', ipHash, ipWindow)`.
  - No other line changes. No Lua script changes.

  `packages/notify/src/index.ts`: add `otpIpHash` to the export list of `./otp/keys.js` (after `otpCooldownKey`).

- [ ] **Step 7: Run all tests and see them pass.**

  ```
  corepack pnpm --filter @prb/notify test
  corepack pnpm --filter @prb/notify build
  corepack pnpm --filter otp test
  corepack pnpm --filter api test
  corepack pnpm --filter @prb/repo-tests test
  corepack pnpm --filter portal exec playwright test e2e/account
  ```

  Expected: all pass, no test is skipped. The 3 files of `TC-R1-05-14`, `TC-R1-05-66` and `TC-R1-05-67` (`apps/otp/test/otp-request.test.ts`, `apps/otp/test/otp-routes.test.ts`, `apps/api/test/no-otp.test.ts`) pass, and `git diff main -- apps/otp/test/otp-routes.test.ts apps/api/test/no-otp.test.ts` is empty (`TC-R1-71-27`: the route lists and the login rules do not change). `git diff --stat main -- apps/otp/src apps/api/src` is empty for R1-71.

- [ ] **Step 8: Break each rule that passed at once, then put it back.**

  For each case, make the change, run the named test, see it fail, and remove the change (`git checkout -- packages/notify/src` and build again):
  - `TC-R1-71-19`: in `otpIpHash`, replace `ipLimitKey(ip)` with `ip`. Expected: no `invalid_ip`. (`TC-R1-71-02` and `TC-R1-71-14` also fail: the `/64` group has more than 1 key.)
  - `TC-R1-71-21`: in `service.ts`, give `otpIpCounterKey('req', ipHash + String(nowMs), ipWindow)`. Expected: no `429`.
  - `TC-R1-71-25`: in `apps/otp/src/otp/otp.controller.ts`, add `ipHash: 'x'` to `fields` of `request`. Expected: the key list is not equal.
  - `TC-R1-71-24`: put the filter back in `expectPlainRedis`. Expected: the file test fails.
  - `TC-R1-71-26` and `TC-R1-71-27` pin "no change" of R1-05 rules with no code of R1-71 to break. Record them as pins in the pull request.

- [ ] **Step 9: Static checks and commit.**

  ```
  corepack pnpm lint
  corepack pnpm typecheck
  corepack pnpm format:check
  git add packages/notify/src
  git commit -m "fix: hash the client IP address in the Redis key names of the OTP limit (R1-71)"
  ```

---

### Task 2: Documents, then the item gate

**Files:**

- New test: `apps/api/test/otp-ip-key-docs.test.ts`
- Change: `README.md`, `ROADMAP.md`, `docs/superpowers/plans/items/R1-05-otp-notification.md`, `docs/superpowers/plans/items/R1-05-otp-notification.test-cases.md`, `docs/superpowers/plans/items/R1-71-otp-ip-key-hash.test-cases.md`

**Interfaces:** none. The test reads files with `readFileSync(new URL('../../../<name>', import.meta.url), 'utf8')`, as `apps/api/test/login-trust-docs.test.ts`.

- [ ] **Step 1: Write the failing test.**

  `apps/api/test/otp-ip-key-docs.test.ts`:

  - `it('TC-R1-71-30 the README and the ROADMAP have the hashed IP keys and the upgrade note', ...)`:
    - `rows` is the list of the lines of `README.md` that start with `|`. 1 row starts with ``| `otp:ip:req:<IP hash>:<window number>` `` and 1 row starts with ``| `otp:ip:verify:<IP hash>:<window number>` ``.
    - The section "Limits and Redis keys" (from `### Limits and Redis keys` to `### The queue and the retry rule`) has the texts `` `<IP hash>` ``, `` `ip:<IP limit key>` ``, `HMAC-SHA256` and `a code, a recipient, a token or an IP address`.
    - The paragraph that starts with ``- A new `OTP_HMAC_KEY` `` has the text `each IP address`.
    - The paragraph that starts with `Upgrade note (R1-71)` has the texts `` `otp:ip:<kind>:<IP limit key>:<window number>` ``, `not read`, `660 s`, `1 window`, `2 times` and `together`.
    - The staff key row (the row that has `otp:state:staff_password_reset:<h>`) has `` `otp:ip:req:<h>:<n>` `` and `` `otp:ip:verify:<h>:<n>` ``.
    - Outside the upgrade note, no line of the README matches `/otp:ip:[^`]*<(IP limit key|k|ip)>/`.
    - `ROADMAP.md`: the line that starts with `| R1-71 ` has `` `review` `` or `` `done` `` and matches `/https:\/\/github\.com\/GhochangFu\/prb-portal\/pull\/\d+/`.

- [ ] **Step 2: Run the test and see it fail. Commit.**

  ```
  corepack pnpm --filter api exec vitest run test/otp-ip-key-docs.test.ts
  ```

  Expected failure: no row with `<IP hash>`.

  ```
  git add apps/api/test/otp-ip-key-docs.test.ts
  git commit -m "test(red): TC-R1-71-30"
  ```

- [ ] **Step 3: Change the README.**

  - Line 1163, the first item of the list "A change of a key":

    ```
    - A new `OTP_HMAC_KEY` makes all open codes and tokens not valid, and changes the Redis keys of
      each recipient and of each IP address (the limits for each recipient and for each IP address
      start again).
    ```

  - The first paragraph of "Limits and Redis keys" (line 1170): the last sentence becomes:

    ```
    A key or a value never holds a code, a recipient, a token or an IP address: `<recipient hash>`,
    `<token hash>` and `<IP hash>` are HMAC-SHA256 values with `OTP_HMAC_KEY`. `<IP hash>` is the
    HMAC-SHA256 of the text `ip:<IP limit key>` (64 hex characters, R1-71).
    ```

  - The 2 table rows (lines 1180 and 1181): `otp:ip:req:<IP hash>:<window number>` and `otp:ip:verify:<IP hash>:<window number>`. The Content cells do not change. Run the formatter so that the table columns are aligned.
  - The first list item under the table (line 1184) stays: it says what the IP limit key is.
  - Add after the list (before `### The queue and the retry rule`):

    ```
    Upgrade note (R1-71): before R1-71 the keys of the IP limit were
    `otp:ip:<kind>:<IP limit key>:<window number>`, with the address in clear. After the deploy of
    R1-71 these old keys are not read. There is no migration script. Each old key expires after its
    window + 60 s (660 s with the defaults). Thus the IP limits start again for 1 window at the
    deploy: in that window, 1 IP address can get at most 2 times `OTP_IP_LIMIT` requests and 2 times
    `OTP_VERIFY_IP_LIMIT` verifies. Deploy the OTP service and the 2 API groups together: an old and
    a new replica do not share a count. Deploy at a time with few candidates.
    ```

  - Line 2981 (the staff key table): `otp:ip:req:<k>:<n>` becomes `otp:ip:req:<h>:<n>`, and `otp:ip:verify:<k>:<n>` becomes `otp:ip:verify:<h>:<n>`.
  - The log table ("Log events", line 1267) does not change (decision P6).

- [ ] **Step 4: Change the item documents.**

  - `docs/superpowers/plans/items/R1-05-otp-notification.test-cases.md` and `R1-05-otp-notification.md`: add 1 note at the top, after the title: "Note (R1-71, 2026-12-22): the key name of the IP limit holds a keyed hash of the IP limit key (`otp:ip:<kind>:<IP hash>:<window number>`), not the IP limit key. See `R1-71-otp-ip-key-hash.md`. No test case has a new number."
  - `docs/superpowers/plans/items/R1-71-otp-ip-key-hash.test-cases.md`: make the edits of the section "Test-case edits" of this plan (after the lead agent approved them).

- [ ] **Step 5: Change the ROADMAP row (after the pull request has a number).**

  In `ROADMAP.md` row R1-71: the state `todo` becomes `review`, and the pull request cell gets `[#<n>](https://github.com/GhochangFu/prb-portal/pull/<n>)`. The lead agent gives `<n>` (R1-71 and R1-72 have the same pull request). Until then the ROADMAP part of `TC-R1-71-30` fails: this commit is the last commit before the checks must be green.

- [ ] **Step 6: Run the test and the checks. Commit.**

  ```
  corepack pnpm --filter api exec vitest run test/otp-ip-key-docs.test.ts
  corepack pnpm format:check
  corepack pnpm lint
  ```

  Expected: pass.

  ```
  git add README.md ROADMAP.md docs/superpowers/plans/items
  git commit -m "docs: the hashed IP keys of the OTP limit and the upgrade note (R1-71)"
  ```

- [ ] **Step 7: The item gate.**

  The lead agent runs `.claude/workflows/item-gate.js` (delivery §2 step 5). For the Tests gate: each ID `TC-R1-71-01` to `-03`, `-10` to `-27`, `-30` and `-40` is at the start of a test name (`grep -rn "TC-R1-71-" packages apps --include=*.ts`). For the TDD gate: `git log --oneline` has the 2 `test(red)` commits of Task 1 before the `fix:` commit, and the `test(red)` commit of Task 2 before the `docs:` commit.

---

## Test-case edits

The plan differs from the text of the test-case file at these points. The lead agent approves them, and Task 2 Step 4 writes them into the test-case file.

1. **Reading 1 and TC-R1-71-01, -03.** `otpIpHash(hmacKey, ip)` gets the IP address and calls `ipLimitKey` (decision P1, lead ruling). The expected values of the 2 cases do not change. `TC-R1-71-03` also checks that the text of an IP limit key (`2001:db8:1:2::/64`) as input gives `invalid_ip`.
2. **TC-R1-71-23, the 6th staff reset request.** The test-case text says `429` with a `Retry-After`. The real answer on `main` is `202` with the body `{ status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 }`, no `Retry-After` and no job (`apps/api/test/staff-reset-request.test.ts`, `TC-R1-45-18 (c)` "the IP limit gives ACC and no job": the answer of the staff reset request does not show a limit of the OTP service, Review Focus 5). The plan uses the real answer. The counter value `5` of the test case is correct.
3. **TC-R1-71-23, the worlds.** The candidate part runs on the account world with a queue Redis (`RA` and `RQ`). The admin part runs on the staff world (fake clock, `resetApp`), which has 1 Redis. The rule "the admin group writes no `otp:` key on `RQ`" stays with `TC-R1-39-21` and `TC-R1-39-22` (`apps/api/test/queue-redis.test.ts`), which now also check `KEYRE`.
4. **TC-R1-71-24.** The file `login-lock-secrets.test.ts` has no test `TC-R1-46-33`. Its 2 tests are `TC-R1-46-32 (candidate)` and `TC-R1-46-32 (staff)`. The staff test has no OTP step on `main`, and the candidate test has only the OTP of `w.tok` from `IPC`: the plan adds 1 reset request to each (from `IPA` and from `IPB`).
5. **`T0` and `W0`.** For the worlds of `apps/api`, `T0` is `2026-12-08T10:00:00.000Z` and `W0` is `2994540`. The tests of the apps read the window from the clock of the world.
6. **TC-R1-71-40** stays at the level e2e (decision P9).
7. **TC-R1-71-14, "a new world".** The second part runs in the same test after `FLUSHALL`.

## Found at the run (2026-12-22)

The implementers found these points. The test-case file has them in the section "Edits after the
item plan and the run".

- **TC-R1-71-23, the staff part.** The 6th staff reset request gives `202` (lead ruling, "Test-case
  edits" point 2).
- **Task 1 Step 8, the break of TC-R1-71-21.** The break used the limit `config.ipLimit + 1` in the
  service for a moment, not the key name with the time of Step 8.
- **TC-R1-71-27, the API body.** The refused call of the candidate API group has the body
  `{ channel, target, newValue }`.
- **TC-R1-71-25, the base fields.** The base fields of each log line are `level`, `time`, `service`
  and `msg`.
- **TC-R1-71-30, the ROADMAP part.** The test accepts an empty PR cell or the PR link, so it passes
  before the pull request exists (point 4 below is thus closed).

## Points for the lead and the owner

These are the open questions of the test-case file, with the recommendation first. They go into the pull request body. None changes a decision of the design.

1. **The field `ip` of the log lines `otp_request` and `otp_verify` (R1-05).** (a) Keep it (recommended for R1-71: the operator uses it to find an attack from 1 address, and the item is about Redis key names). (b) Remove it. (c) Write the keyed hash in its place. With (b) or (c), `TC-R1-71-25` and the README log table change in a new item.
2. **The reset of the IP limits at the deploy.** (a) Accept it and deploy at a quiet time, not during the application peak of the EFR Rifleman 2027 drive (recommended; at most 2 times the limit for 1 window of 600 s). (b) A one-time script that copies each old count into its new key (it needs `SCAN` on the live Redis and the HMAC key in the script).
3. **The hash key.** (a) `OTP_HMAC_KEY` with the label `ip:` (recommended: no new secret, as R1-46 uses `SESSION_HMAC_KEY`). (b) A new secret `OTP_IP_HMAC_KEY`.
4. **The ROADMAP part of TC-R1-71-30** accepts an empty PR cell or the PR link (found at the run). The lead agent adds the PR link after the pull request exists.

## Design conflicts

None.
