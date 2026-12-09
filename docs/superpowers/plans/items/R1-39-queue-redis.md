# R1-39 Separate Redis for the Queues Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The BullMQ queues and workers use the Redis of the new setting `REDIS_QUEUE_URL`. The
sessions, the OTP state, the limits, the bot check and the drafts stay on the Redis of `REDIS_URL`.
When `REDIS_QUEUE_URL` is not set or empty, the queues use `REDIS_URL`, as today. A service that
adds jobs reports the queue Redis in its health check.

**Architecture:** The item has 5 parts.

- **`@prb/config` (change).** `AppConfig.redisQueueUrl`. The API loader (`loadApiConfig`) and the
  worker loader (`loadWorkerConfig`) get it through `loadConfig`.
- **`apps/otp` (change).** `OtpAppConfig.redisQueueUrl` in the own loader. `OtpRuntimeService` opens
  a second ioredis client for the queue `notification`. `HealthService` checks the 2 Redis servers.
- **`apps/api`, candidate group (change).** `openAccountRuntime` opens a second ioredis client for
  the queue `notification`. `HealthService` checks the queue Redis for the candidate group only. The
  admin group does not change (it adds no job).
- **`apps/worker` (change).** The one `connection` of `startWorker` uses `config.redisQueueUrl`. The
  worker opens no client on `REDIS_URL`. A new package entry `worker/app` lets the tests of
  `apps/api` start the real worker.
- **`@prb/testing` (change).** `startOwnRedis` gets the option `password`.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, pnpm 11, Zod 4, ioredis 6, BullMQ
6.7.10, NestJS 12, Vitest with V8 coverage, Testcontainers 12 (`redis:7-alpine`), supertest. No new
outside dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §15 (also §5.2, §16, §16.1,
§17.1). Test cases: `docs/superpowers/plans/items/R1-39-queue-redis.test-cases.md` (42 cases,
TC-R1-39-01 to TC-R1-39-42). The row of a test case in that file is the source of each test: its
Given, When and Then. This plan gives the task, the file, the test name and the minimum assertions.

**Branch:** R1-39 and R1-40 go on 1 branch and 1 pull request. R1-39 comes first. The plan of R1-40
is `docs/superpowers/plans/items/R1-40-opentelemetry.md`.

**Roadmap:** The lead agent changes the row R1-39 of `ROADMAP.md`. No task of this plan changes
`ROADMAP.md`.

---

## Global Constraints

From the build plan (`docs/superpowers/plans/2026-12-05-release-1-build-plan.md`), and from the lead
agent for this session:

- No secret in code, configuration files, tables, logs or test fixtures (spec §16). A
  `ConfigError` names the variable and never shows the value.
- Each endpoint checks the login and the permission on the server (spec §16). This item adds no
  route. `GET /health` stays public, as before.
- Each data change writes to the audit log (spec §14). This item changes no data row.
  TC-R1-39-39 shows that a job from the queue Redis still writes its audit rows.
- Error responses show no technical detail (spec §16).
- **No database migration.** If a task finds that it needs one, stop and tell the lead agent.
- **Do not change `.github/workflows/ci.yml`.** The CI gives 1 Redis (`TEST_REDIS_URL`). Each test
  of this item that needs 2 servers uses `startOwnRedis()` of `@prb/testing`. It always starts a new
  container, also in CI (`packages/testing/src/own-redis.ts`).
- TDD (`docs/process/delivery.md` §2 step 4): the `test(red)` commit comes before the code commit.
  The name of each test starts with its test case ID.
- Use the names of the code on `main`. Do not rename an interface of an earlier item.
- Each commit message ends with the attribution lines that the session gives.

## Review Focus

The build plan Review Focus has no line that names R1-39. The reviewers of this item look at these
points:

1. **No queue key on the Redis of `REDIS_URL`, and no other key on the queue Redis.** Owner: Task 6
   (TC-R1-39-22).
2. **A slow or lost queue Redis does not slow a login.** Owner: Task 6 (TC-R1-39-24, TC-R1-39-27).
3. **No URL, host or password of a Redis in a health body, a log line or a process output.** Owner:
   Task 5 (TC-R1-39-28) and Task 4 (TC-R1-39-42).
4. **The development stack does not change.** With no `REDIS_QUEUE_URL`, all keys are on 1 Redis.
   Owner: Task 4 (TC-R1-39-18) and Task 6 (TC-R1-39-23).

## Planner decisions

- **P1. The health field is `queueRedis`**, as in the test cases.
- **P2. The health check always uses its own second client for the queue Redis**, also when the 2
  URLs are equal. Thus TC-R1-39-32 gives `redis` and `queueRedis` the same state with 1 server.
- **P3. The queue client of the API and of the OTP service** has the options
  `{ maxRetriesPerRequest: 1, commandTimeout: 2000 }` and an `error` listener that does nothing, as
  the other client has. The client of the worker keeps `{ maxRetriesPerRequest: null }` (BullMQ
  needs it for the blocking commands).
- **P4. The tests that need the API, the OTP service and the real worker in 1 process are in
  `apps/api/test`.** `apps/api` has the dev dependency `otp` already. It gets the dev dependency
  `worker`, and `apps/worker` gets the entry `worker/app`.
- **P5. `.env.example` gets `REDIS_QUEUE_URL` as a comment line.** The list of `TC-R1-05-78` does
  not change.
- **P6. Guard tests.** Some test cases describe behaviour that `main` has already (for example
  TC-R1-39-23, TC-R1-39-27). Such a test passes at the `test(red)` commit. Each task names its guard
  tests. The message of the `test(red)` commit lists them after the word `guard:`.
- **P7. Planner test ID.** TC-R1-39-90 (a kept ID) is the test of the option `password` of
  `startOwnRedis`. The lead agent can give it another number.

## Parallel groups

| Group | Tasks                  | Condition                 |
| ----- | ---------------------- | ------------------------- |
| A     | Task 1, Task 2, Task 3 | Start at once.            |
| B     | Task 4, Task 5, Task 7 | After group A.            |
| C     | Task 6                 | After Task 4 and Task 5.  |

The tasks of 1 group change different files.

---

## Task 1: `REDIS_QUEUE_URL` in `@prb/config`, the API loader and the worker loader

**Files:**

- Modify: `packages/config/src/index.ts`, `packages/config/src/index.test.ts`
- Modify (tests only): `apps/api/test/config.test.ts`, `apps/worker/test/config.test.ts`,
  `apps/api/test/timing/main.test.ts`, `apps/worker/test/timing/main.test.ts`

**Interfaces:**

- Produces: `AppConfig.redisQueueUrl: string`. `ApiConfig` and `WorkerConfig` are `AppConfig & ...`,
  so they get the field with no change of `apps/api/src/config.ts` and `apps/worker/src/config.ts`.

- [ ] **Step 1: Write the failing tests in `packages/config/src/index.test.ts`.** `ENV` and `CE` are
      in the test-case file ("Shared states and values").
  - `TC-R1-39-01 no REDIS_QUEUE_URL gives the value of REDIS_URL`: `redisQueueUrl` and `redisUrl`
    are `redis://127.0.0.1:6379`.
  - `TC-R1-39-02 an empty REDIS_QUEUE_URL gives the value of REDIS_URL`.
  - `TC-R1-39-03 a set REDIS_QUEUE_URL is used and REDIS_URL does not change`: `redisQueueUrl` is
    `redis://queue-redis:6380`.
  - `TC-R1-39-04 the TLS form, a password and a database number are accepted unchanged`: the 3
    values of the row.
  - `TC-R1-39-05 REDIS_QUEUE_URL has the rule of REDIS_URL`: the 14 values of `V`. The first 6
    work for both settings. Each other value gives `CE('REDIS_URL')` in (1) and
    `CE('REDIS_QUEUE_URL')` in (2).
  - `TC-R1-39-06 a bad scheme names REDIS_QUEUE_URL only`: the message is exactly
    `Invalid or missing settings: REDIS_QUEUE_URL`.
  - `TC-R1-39-07 no host, no scheme and only spaces are refused`: 3 values, each
    `CE('REDIS_QUEUE_URL')`.
  - `TC-R1-39-08 the error does not show the value`: `e.message`, `String(e)`, `e.stack` and
    `JSON.stringify(e)` contain none of `queue-pw-4471`, `queue-redis`, `6380`, `ftp:`.
  - `TC-R1-39-09 a bad REDIS_URL with no REDIS_QUEUE_URL names REDIS_URL only`.
  - `TC-R1-39-10 2 bad URLs give 1 error with the 2 names`: `variables` is exactly
    `['REDIS_URL', 'REDIS_QUEUE_URL']`.
  - `TC-R1-39-11 a good queue URL with a bad REDIS_URL names REDIS_URL only`.
- [ ] **Step 2: Write the failing loader tests.**
  - `apps/worker/test/config.test.ts`: `TC-R1-39-13 the worker reads REDIS_QUEUE_URL`: (a), (b) and
    (c) of the row. (c) gives `variables` exactly `['REDIS_QUEUE_URL', 'AUDIT_RETENTION_DAYS']`.
  - `apps/api/test/config.test.ts`: `TC-R1-39-14 the 2 groups read REDIS_QUEUE_URL`: with the
    setting, `redisQueueUrl` is `redis://queue-redis:6380` for both groups. Without it,
    `redisQueueUrl` equals `redisUrl`.
  - `apps/api/test/timing/main.test.ts`: `TC-R1-39-15 (api) main.js stops on a bad REDIS_QUEUE_URL`.
    `apps/worker/test/timing/main.test.ts`: `TC-R1-39-15 (worker) main.js stops on a bad
REDIS_QUEUE_URL`. Use the way of the tests of these files to start `dist/main.js`. Value:
    `ftp://:queue-pw-4471@queue-redis:6380`. Assert: exit code `1`; the standard error is exactly
    `Invalid or missing settings: REDIS_QUEUE_URL\n`; the standard output is empty; no output
    contains `queue-pw-4471` or `queue-redis`.
- [ ] **Step 3: Run the tests and see them fail.**
      `pnpm --filter @prb/config exec vitest run src/index.test.ts`. Expected: the 11 new tests fail
      (`redisQueueUrl` is `undefined`, or no `ConfigError`). Then
      `pnpm --filter worker exec vitest run test/config.test.ts` and
      `pnpm --filter api exec vitest run test/config.test.ts`: TC-R1-39-13 and TC-R1-39-14 fail.
      Then `pnpm --filter api test:timing:ci` and `pnpm --filter worker test:timing:ci`: the 2 tests
      TC-R1-39-15 fail (the process does not stop with code `1`).
- [ ] **Step 4: Commit.** `test(red): TC-R1-39-01 to TC-R1-39-11, TC-R1-39-13, TC-R1-39-14, TC-R1-39-15 (api, worker)`
- [ ] **Step 5: Write the code in `packages/config/src/index.ts`.**
  - Add to `AppConfig`, after `redisUrl`:
    `redisQueueUrl: string; // REDIS_QUEUE_URL; not set or empty: the value of REDIS_URL (design §15)`
  - Add to `schema`, directly after `REDIS_URL` (the order gives the order of the names in the
    error):

    ```ts
    // Not set or empty: the queues use REDIS_URL. A value of only spaces is not empty.
    REDIS_QUEUE_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      urlWithScheme(['redis:', 'rediss:']).optional(),
    ),
    ```

  - In `loadConfig`: `redisQueueUrl: s.REDIS_QUEUE_URL ?? s.REDIS_URL,`
  - Export the rule for the OTP loader (Task 2 uses it):
    `export function redisUrlSchema()` that returns `urlWithScheme(['redis:', 'rediss:'])`. Use it
    for `REDIS_URL` and `REDIS_QUEUE_URL` in `schema`.

- [ ] **Step 6: Run the tests and see them pass.** `pnpm --filter @prb/config test`, then
      `pnpm turbo run build --filter=api --filter=worker`, then the commands of Step 3. Then
      `pnpm typecheck`. Expected: all pass. A test file that makes an `AppConfig` object by hand now
      needs `redisQueueUrl`: add it with the value of `redisUrl`.
- [ ] **Step 7: Commit.** `feat(config): setting REDIS_QUEUE_URL with REDIS_URL as the default (R1-39)`

## Task 2: `REDIS_QUEUE_URL` in the loader of the OTP service

**Files:**

- Modify: `apps/otp/src/config.ts`
- Modify (tests): `apps/otp/test/config.test.ts`, `apps/otp/test/timing/main.test.ts`,
  `apps/otp/test/helpers.ts` (`testConfig`), `apps/api/test/account-world.ts` (the settings object
  of `o()`)

**Interfaces:**

- Consumes: `ConfigError`, `namesOf`, `portalOriginSchema` of `@prb/config` (as today). This task
  must not wait for Task 1: it keeps its own URL rule, as the loader has today.
- Produces: `OtpAppConfig.redisQueueUrl: string`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/otp/test/config.test.ts`: `TC-R1-39-12 the OTP service reads REDIS_QUEUE_URL`: (a) and (b)
    give `redisQueueUrl` `redis://127.0.0.1:6379`; (c) gives `redis://queue-redis:6380` and
    `redisUrl` `redis://127.0.0.1:6379`; (d) gives `variables` exactly
    `['OTP_PORT', 'REDIS_QUEUE_URL']`, and the error text has no `queue:6379`.
  - `apps/otp/test/timing/main.test.ts`: `TC-R1-39-15 (otp) main.js stops on a bad REDIS_QUEUE_URL`,
    with the assertions of Task 1 Step 2.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter otp exec vitest run test/config.test.ts`
      (TC-R1-39-12 fails: `redisQueueUrl` is `undefined`). `pnpm --filter otp test:timing:ci`
      (TC-R1-39-15 (otp) fails).
- [ ] **Step 3: Commit.** `test(red): TC-R1-39-12, TC-R1-39-15 (otp)`
- [ ] **Step 4: Write the code in `apps/otp/src/config.ts`.**
  - `OtpAppConfig`, after `redisUrl`: `redisQueueUrl: string; // REDIS_QUEUE_URL; default REDIS_URL`
  - Move the Redis rule of `schemaOf` into a local function `redisUrl()` and use it 2 times. Add,
    directly after `REDIS_URL`:
    `REDIS_QUEUE_URL: z.preprocess((value) => (value === '' ? undefined : value), redisUrl().optional()),`
  - In `loadOtpAppConfig`: `redisQueueUrl: s.REDIS_QUEUE_URL ?? s.REDIS_URL,`
  - `apps/otp/test/helpers.ts` `testConfig(redisUrl, directoryDatabaseUrl)`: add
    `redisQueueUrl: redisUrl`. `apps/api/test/account-world.ts` `o()`: add
    `redisQueueUrl: ownRedis.url`.
- [ ] **Step 5: Run and see them pass.** `pnpm --filter otp test`, `pnpm --filter otp test:timing:ci`,
      `pnpm --filter api typecheck`.
- [ ] **Step 6: Commit.** `feat(otp): the OTP service reads REDIS_QUEUE_URL (R1-39)`

## Task 3: Test harness: a Redis with a password, and the entry `worker/app`

**Files:**

- Modify: `packages/testing/src/own-redis.ts`, `packages/testing/src/own-redis.test.ts`
- Modify: `apps/worker/package.json` (entry `./app`), `apps/api/package.json` (dev dependency
  `worker`)
- Create: `apps/worker/src/app.ts`

**Interfaces:**

- Produces: `startOwnRedis(options?: { password?: string }): Promise<OwnRedis>`. With a password,
  the server starts with `--requirepass <password>`. `OwnRedis.url` stays `redis://<host>:<port>`
  (no password in it). The internal `PING` of the helper uses the password.
- Produces: the entry `worker/app`, which exports `startWorker`, `loadWorkerConfig` and the types
  `WorkerConfig`, `WorkerOptions`, `RunningWorker`.

- [ ] **Step 1: Write the failing test in `packages/testing/src/own-redis.test.ts`.**
      `TC-R1-39-90 a server with a password refuses a client without it`: start
      `startOwnRedis({ password: 'queue-pw-4471' })`. `PING` with the password gives `PONG`. `PING`
      with no password rejects with an error whose message has `NOAUTH`. `own.url` does not contain
      `queue-pw-4471`.
- [ ] **Step 2: Run and see it fail.** `pnpm --filter @prb/testing exec vitest run src/own-redis.test.ts`.
      Expected: the `PING` with no password gives `PONG` (the option is not there).
- [ ] **Step 3: Commit.** `test(red): TC-R1-39-90`
- [ ] **Step 4: Write the code.**
  - `own-redis.ts`: add the option. Command: `['redis-server', '--save', '', '--appendonly', 'no',
...(password === undefined ? [] : ['--requirepass', password])]`. Give the password to the
    internal `ping(url, password)` as the ioredis option `password`.
  - `apps/worker/src/app.ts`:

    ```ts
    // The entry worker/app (in the form of otp/app): a test of another app starts the real worker.
    export { loadWorkerConfig } from './config.js';
    export type { WorkerConfig } from './config.js';
    export { startWorker } from './worker.js';
    export type { RunningWorker, WorkerOptions } from './worker.js';
    ```

  - `apps/worker/package.json`: add
    `"exports": { "./app": { "types": "./dist/app.d.ts", "default": "./dist/app.js" } }`.
  - `apps/api/package.json` `devDependencies`: `"worker": "workspace:*"`. Run `pnpm install`.

- [ ] **Step 5: Run and see it pass.** `pnpm --filter @prb/testing test`,
      `pnpm turbo run build --filter=worker`, `pnpm --filter @prb/repo-tests test` (the image tests
      and the boundary tests still pass), `pnpm lint`.
- [ ] **Step 6: Commit.** `test(testing): own Redis with a password; entry worker/app (R1-39)`

## Task 4: The worker uses the queue Redis

**Files:**

- Modify: `apps/worker/src/worker.ts`
- Create: `apps/worker/test/queue-redis.test.ts`, `apps/worker/test/queue-redis-audit.test.ts`
- Modify (test): `apps/worker/test/timing/main.test.ts`

**Interfaces:**

- Consumes: `WorkerConfig.redisQueueUrl` (Task 1), `startOwnRedis` (`@prb/testing`), the R1-04 test
  world of `@prb/test-world` (as `apps/worker/test/summary-jobs.test.ts` uses it).
- Produces: `startWorker(config, options)` keeps its signature. Its one ioredis `connection` uses
  `config.redisQueueUrl`. The worker makes no client for `config.redisUrl`.

- [ ] **Step 1: Write the failing tests in `apps/worker/test/queue-redis.test.ts`.** The file starts
      `RA`, `RQ` and `RB` with `startOwnRedis()` in `beforeAll`, and does `FLUSHALL` on each before
      each test. `P` is `t39-<8 random hex>`. The worker environment is the environment of
      `notify-world.ts` (`settings`), with `REDIS_URL` and `REDIS_QUEUE_URL` as the row says.
  - `TC-R1-39-16 all queues and the 6 schedulers are on the queue Redis`: `startWorker(config,
{ prefix: P, schedule: true, logStream })`. A `Queue('system', { connection: <RQ>, prefix: P })`
    of the test adds `system.ping` with data `{}`; `job.waitUntilFinished` (10 s) gives
    `{ pong: true }`. `getJobSchedulers()` on `RQ` gives `audit-daily-copy` and `audit-chain-check`
    on `audit`, `audit-link` on `audit-link`, `audit-anchor` on `audit-anchor`, `summary-copy` on
    `summary-copy`, `drive-statistics` on `drive-statistics`. `DBSIZE` of `RA` is `0` after the
    start and after the job.
  - `TC-R1-39-17 the worker starts with no Redis on REDIS_URL`: `REDIS_URL`
    `redis://127.0.0.1:1`. `startWorker` resolves in 10 s or less. The job result is
    `{ pong: true }`. No log line has `level` >= `50`.
  - `TC-R1-39-18 an empty REDIS_QUEUE_URL keeps the queues on REDIS_URL`: the 6 schedulers are on
    `RA`. `DBSIZE` of `RQ` is `0`. (Guard test: it passes on `main`.)
  - `TC-R1-39-38 2 workers and a repeated start give each scheduler 1 time`: the row. `RQ` has
    exactly the 6 schedulers. 2 adds of `system.ping` with the job ID `ping-39-1` give 1 job with
    the result `{ pong: true }`. `KEYS P:*` on `RA` and on `RB` is empty.
- [ ] **Step 2: Write the failing test in `apps/worker/test/queue-redis-audit.test.ts`.**
      `TC-R1-39-39 a job from the queue Redis writes its audit rows`: the R1-04 world with
      `drive_a` ready and the application `A-0001`. The worker has `REDIS_URL` = `RA`,
      `REDIS_QUEUE_URL` = `RQ`, `schedule: false`. Add `summary-copy` on `RQ`. Assert: the result
      entry of `drive_a` has `status` `copied`, `processed` `1`, `written` `1`;
      `prb_central.candidate_summary` has the row of `A-0001`; 1 new `audit_event` row with `action`
      `summary.copy` in `prb_central` and 1 with `action` `summary.outbox_processed` in the drive
      database, each with `actor_id` `summary-copy` and `actor_role` `system`; `DBSIZE` of `RA` is
      `0`.
- [ ] **Step 3: Write the test in `apps/worker/test/timing/main.test.ts`.**
      `TC-R1-39-42 a password in REDIS_QUEUE_URL is not in an output`: start `dist/main.js` with
      `REDIS_QUEUE_URL` `redis://:queue-pw-4471@127.0.0.1:1`. Wait 5 s. Send `SIGTERM`. Wait for the
      exit (10 s at most; if the process is still there, send `SIGKILL` and continue). Assert: no
      line of the standard output or the standard error contains `queue-pw-4471`; each line of the
      standard output that is not empty parses as JSON. (Guard test.)
- [ ] **Step 4: Run and see them fail.** `pnpm --filter worker exec vitest run test/queue-redis.test.ts test/queue-redis-audit.test.ts`.
      Expected: TC-R1-39-16, TC-R1-39-38 and TC-R1-39-39 fail (the schedulers and the job keys are
      on `RA`; the job on `RQ` gets no result). TC-R1-39-17 fails (`startWorker` does not resolve).
      TC-R1-39-18 and TC-R1-39-42 pass (guard).
- [ ] **Step 5: Commit.** `test(red): TC-R1-39-16, TC-R1-39-17, TC-R1-39-38, TC-R1-39-39; guard: TC-R1-39-18, TC-R1-39-42`
- [ ] **Step 6: Write the code in `apps/worker/src/worker.ts`.** Change 1 line and its comment:

  ```ts
  // The Redis of the queues (design §15). BullMQ needs maxRetriesPerRequest: null for its
  // blocking commands. The worker opens no client on REDIS_URL.
  const connection = new Redis(config.redisQueueUrl, { maxRetriesPerRequest: null });
  ```

  Check with `Grep` that `apps/worker/src` has no other use of `config.redisUrl`.

- [ ] **Step 7: Run and see them pass.** `pnpm --filter worker test`,
      `pnpm turbo run build --filter=worker && pnpm --filter worker test:timing:ci`.
- [ ] **Step 8: Commit.** `feat(worker): the queues use the Redis of REDIS_QUEUE_URL (R1-39)`

## Task 5: The OTP service: a queue client and the health check

**Files:**

- Modify: `apps/otp/src/otp/otp.runtime.ts`, `apps/otp/src/app.factory.ts`,
  `apps/otp/src/app.module.ts`, `apps/otp/src/tokens.ts`, `apps/otp/src/health/health.service.ts`,
  `apps/otp/src/health/health.controller.ts`
- Create: `apps/otp/test/queue-redis.test.ts`
- Modify (tests that compare the health body): `apps/otp/test/health.test.ts`,
  `packages/repo-tests/src/dev-stack.test.ts` (line with `checks: { redis: 'up' }`),
  `packages/repo-tests/src/images-otp.test.ts`

**Interfaces:**

- Consumes: `OtpAppConfig.redisQueueUrl` (Task 2), `startOwnRedis({ password })` (Task 3).
- Produces:
  - `OtpRuntime.redisQueueUrl: string` (after `redisUrl`).
  - `AppModule.forRedis(redisUrl: string, redisQueueUrl: string, extraModules: Type[] = [])`, with
    the new token `REDIS_QUEUE_URL` in `apps/otp/src/tokens.ts`.
  - `HealthService.queueRedisState(): Promise<CheckState>`.
  - `HealthBody.checks: { redis: CheckState; queueRedis: CheckState }`. The status is `200` only
    when both are `'up'`.

- [ ] **Step 1: Write the failing tests in `apps/otp/test/queue-redis.test.ts`.** `RA` and `RQ` are
      2 `startOwnRedis()` servers. `RQP` is `startOwnRedis({ password: 'queue-pw-4471' })`. Each
      test makes the app with `createApp({ ...testConfig(RA.url), redisQueueUrl: <as the row says>,
trustProxyHops: 1 }, { logStream, otp: { queuePrefix: P, directory: <the directory D> } })`.
      A test that needs the 10 s wait or the cooldown uses the real clock.
  - `TC-R1-39-33 the health check reports the 2 Redis servers`: (1) `200`, body exactly
    `{ status: 'ok', service: 'otp', checks: { redis: 'up', queueRedis: 'up' } }`. (2) After
    `RQ.stopServer()`: `503`, body exactly
    `{ status: 'error', service: 'otp', checks: { redis: 'up', queueRedis: 'down' } }`.
  - `TC-R1-39-25 a stopped queue Redis gives a safe 500 and keeps the OTP state`: (1) `500`, body
    exactly `{ error: 'internal_error', requestId: <x-request-id> }`, in 5 s or less; 1 log line
    with `event` `otp_request_failed` and the same `requestId`; no log line and no body contains
    `HP(RQ)`; `RA` has the keys `otp:state:registration:<h>` and `otp:cooldown:<h>`. (2) 10 s
    later: `429` with `Retry-After` from `1` to `50`. This is the behaviour of the current order
    (open point O1 of the test-case file; `ROADMAP.md` has the follow-up).
  - `TC-R1-39-26 a stopped REDIS_URL Redis adds no job`: `500` in 5 s or less. `getJobCounts()` of
    the queue `notification` on `RQ` gives `0` for each state.
  - `TC-R1-39-28 a wrong queue password is in no output`: spy on `process.stdout.write` and
    `process.stderr.write` for the time of the test. (1) `GET /health` gives `503`, body exactly
    `{ status: 'error', service: 'otp', checks: { redis: 'up', queueRedis: 'down' } }`. (2) The OTP
    request gives `500` `internal_error`. (3) After 3 s: no log line, no response body and no
    captured output text contains `wrong-pw-9902`, `queue-pw-4471` or `HP(RQP)`.
  - `TC-R1-39-35 the start does not wait for the queue Redis, and the service recovers`: (1)
    `createApp` and `listen(0)` end in 5 s or less with `RQ` stopped. (2) `503`, `queueRedis`
    `'down'`. (3) After `RQ.startServer()`: a `200` with `queueRedis` `'up'` comes in 10 s or less.
    (4) `202`, and `RQ` has 1 key `P:notification:<jobId>`.
  - `TC-R1-39-36 2 requests at the same time give 1 job and 1 state`: 1 answer `202`, 1 answer `429`
    with `Retry-After`; the sum of `getJobCounts()` on `RQ` is `1`; `RA` has exactly 1 key
    `otp:state:registration:*`.
- [ ] **Step 2: Change the tests that compare the health body.** `apps/otp/test/health.test.ts`
      (`TC-R1-05-74`), `packages/repo-tests/src/dev-stack.test.ts` and
      `packages/repo-tests/src/images-otp.test.ts`: the `checks` of a healthy OTP service are
      `{ redis: 'up', queueRedis: 'up' }`. With 1 stopped Redis for both, `checks` are
      `{ redis: 'down', queueRedis: 'down' }`.
- [ ] **Step 3: Run and see them fail.** `pnpm --filter otp exec vitest run test/queue-redis.test.ts test/health.test.ts`.
      Expected: each new test fails (no key `queueRedis`; the job keys are on `RA`; `createApp`
      does not accept `redisQueueUrl` in the runtime).
- [ ] **Step 4: Commit.** `test(red): TC-R1-39-25, TC-R1-39-26, TC-R1-39-28, TC-R1-39-33, TC-R1-39-35, TC-R1-39-36`
- [ ] **Step 5: Write the code.**
  - `otp.runtime.ts`: add `redisQueueUrl: string` to `OtpRuntime`. In the constructor, after
    `this.redis`:

    ```ts
    // The Redis of the queue (design §15). Its own client: a slow queue Redis does not stop the
    // commands of the OTP state. The same time limits as the other client.
    this.queueRedis = new Redis(runtime.redisQueueUrl, {
      maxRetriesPerRequest: 1,
      commandTimeout: COMMAND_TIMEOUT_MS,
    });
    this.queueRedis.on('error', ignore);
    this.queue = openNotificationQueue({
      connection: this.queueRedis,
      ...(options.queuePrefix === undefined ? {} : { prefix: options.queuePrefix }),
    });
    ```

    `onModuleDestroy`: close the queue, then `this.queueRedis.disconnect()` and
    `this.redis.disconnect()`, then the directory. `createOtpService` and `createBotCheckGate` keep
    `this.redis`.

  - `app.factory.ts`: `redisQueueUrl: config.redisQueueUrl` in `runtime`;
    `AppModule.forRedis(config.redisUrl, config.redisQueueUrl, [sharedModule(logger, runtime)])`.
  - `health.service.ts`: a second lazy client with the same 4 options for
    `@Inject(REDIS_QUEUE_URL) redisQueueUrl: string`; `queueRedisState()` in the form of
    `redisState()`; `onModuleDestroy` disconnects both.
  - `health.controller.ts`:

    ```ts
    const [redis, queueRedis] = await Promise.all([
      this.health.redisState(),
      this.health.queueRedisState(),
    ]);
    const ok = redis === 'up' && queueRedis === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error', service: 'otp', checks: { redis, queueRedis } };
    ```

- [ ] **Step 6: Run and see them pass.** `pnpm --filter otp test`. If step (4) of TC-R1-39-35 gives
      `500` (the BullMQ `Queue` does not recover after a failed start), stop and tell the lead
      agent: do not add a retry without a decision. `account-world.ts` of `apps/api` describes a
      related fault ("the start of the queue fail, and each later enqueue of C fails too").
- [ ] **Step 7: Run the tests of the other users.** `pnpm --filter @prb/repo-tests test`. The tests
      `test:dev-stack` and `test:images` run in their own CI jobs: run
      `pnpm --filter @prb/repo-tests test:dev-stack` locally when Docker is there.
- [ ] **Step 8: Commit.** `feat(otp): queue client on REDIS_QUEUE_URL and health check queueRedis (R1-39)`

## Task 6: The candidate group of the API: a queue client, the health check and the full service set

**Files:**

- Modify: `apps/api/src/account/account.runtime.ts`, `apps/api/src/app.factory.ts`,
  `apps/api/src/app.module.ts`, `apps/api/src/health/health.service.ts`,
  `apps/api/src/health/health.controller.ts`
- Create: `apps/api/test/queue-redis-world.ts` (test support), `apps/api/test/queue-redis.test.ts`,
  `apps/api/test/queue-redis-health.test.ts`
- Modify (tests that compare the health body): `apps/api/test/health.test.ts`,
  `apps/api/test/app.e2e.test.ts`, `packages/repo-tests/src/dev-stack.test.ts`,
  `packages/repo-tests/src/images-api.test.ts` (only where the candidate group is compared)

**Interfaces:**

- Consumes: `AppConfig.redisQueueUrl` (Task 1), `worker/app` (Task 3), the OTP service of Task 5
  (`createApp` of `otp/app`), the worker of Task 4.
- Produces:
  - `AccountConnections.redisQueueUrl: string`.
  - `HealthService` constructor:
    `constructor(databaseUrl: string, redisUrl: string, queueRedisUrl: string | null)`.
    `queueRedisState(): Promise<CheckState | null>` (`null` when the URL is `null`).
  - `HealthBody.checks: { postgres: CheckState; redis: CheckState; queueRedis?: CheckState }`. The
    candidate group has the key `queueRedis`. The admin group does not.

- [ ] **Step 1: Write the test support `apps/api/test/queue-redis-world.ts`.** It is the world of
      `account-world.ts` with 2 Redis servers. Do not copy the file: add the option
      `queueRedis?: 'own' | 'same'` to `useAccountWorld` (default `'same'`: 1 server, as today).
      With `'own'`, the world starts a second `startOwnRedis()` (`RQ`), flushes it before each test,
      gives `REDIS_QUEUE_URL` = `RQ.url` to `apiEnv` and `redisQueueUrl` to `o()`, opens its test
      queue on `RQ`, and gives `world.queueRedis` (a client of `RQ`), `world.ra` and `world.rq`
      (the 2 `OwnRedis` objects). `queue-redis-world.ts` adds `startRealWorker(w, changes?)`: it
      calls `startWorker(loadWorkerConfig(env), { prefix: w.queuePrefix, schedule: false,
logStream, now, smsAdapter: w.fs, emailAdapter: w.fe })` of `worker/app`, with the worker
      environment of `apps/worker/test/notify-world.ts` and the 2 URLs.
- [ ] **Step 2: Write the failing tests in `apps/api/test/queue-redis.test.ts`**
      (`useAccountWorld({ queueRedis: 'own', realClock: true })`).
  - `TC-R1-39-19 an OTP job goes to the queue Redis and the OTP keys stay on REDIS_URL`: the 3
    steps of the row on the OTP service `w.o()`, with the real worker. After (1): `RQ` has exactly
    1 key `P:notification:<jobId>` of a job; `JSON.parse` of its field `data` has exactly the keys
    `v` and `enc`, and `v` is `1`; `RA` has `otp:state:registration:*`, `otp:cooldown:*`,
    `otp:rcpt:*`, `otp:ip:req:*` and at least 1 key `bot:*`; `RA` has no key `P:*`; `RQ` has no key
    `otp:*` or `bot:*`. (3) `200` with a verification token; the job is completed on `RQ`.
  - `TC-R1-39-20 the candidate group adds jobs on the queue Redis and keeps its state on REDIS_URL`:
    the 4 steps of the row with the account `A1` of the world. (1) `202`; `RQ` has 1 new key
    `P:notification:<jobId>`; `RA` has `otp:state:password_reset:*`. (2) `401` `login_failed`; `RA`
    has `login:try:*`. (3) `200`; `RA` has `sess:*`, `sess:acct:*`, `sess:gen:*`. (4) the success
    answer of R1-06; `RA` has `reg:draft:*`. At the end `RQ` has no key `otp:*`, `sess:*`,
    `login:*` or `reg:*`.
  - `TC-R1-39-21 the admin group keeps its sessions on REDIS_URL and adds no job`: the staff login
    with the R1-07 helper (`apps/api/test/staff-world.ts`), on an admin app with the 2 URLs. `204`
    and the staff session cookie; `RA` has `staff:sess:*`; `DBSIZE` of `RQ` is `0`.
  - `TC-R1-39-22 the 2 Redis servers hold different keys`: run the steps of TC-R1-39-19,
    TC-R1-39-20 and TC-R1-39-21 in 1 test on the same servers. Then add 1 job for each of the 6
    scheduler names to its queue on `RQ` and wait until each job is finished (completed or
    failed). The worker gets the option `store` with the object store of `startObjectStore()`
    (`@prb/testing`), as `test/e2e/account-flows.e2e.test.ts` does. `SCAN` both servers. Each key
    of `RQ` starts with `P:`. No key of `RA` starts with `P:`. Each key of `RA` starts with one of
    `otp:`, `bot:`, `sess:`, `login:`, `reg:draft:`, `contact:new:`, `pwchange:`, `staff:`.
  - `TC-R1-39-37 a retried job stays on the queue Redis`: the SMS adapter fails the first send
    with a temporary error (the R1-05 test option of the fake adapter), `NOTIFY_BACKOFF_MS`
    `1000`. The job on `RQ` is completed with `attemptsMade` `2`; exactly 1 delivered message for
    `MOB`; `RA` has no key `P:*`.
  - `TC-R1-39-24 a paused queue Redis does not slow a login`: 1 login first. Then
    `CLIENT PAUSE 3000 ALL` on `RQ` and at once the login. `200`, the session cookie, in less than
    1000 ms; the new `sess:*` keys are on `RA`. (Guard test when the login adds no job. If it
    fails after Step 6, the login path adds a job: stop and tell the lead agent.)
  - `TC-R1-39-27 a stopped queue Redis does not stop a login`: `200` in less than 1000 ms, then
    `GET /candidate/v1/session` gives `200` with the session of `A1`.
- [ ] **Step 3: Write the guard test in the same file, in a second `describe` with
      `useAccountWorld({ queueRedis: 'same', realClock: true })` and a running `RQ` that no service
      uses.** `TC-R1-39-23 with no REDIS_QUEUE_URL all keys are on REDIS_URL`: the 3 steps of
      TC-R1-39-19; the job key and the `otp:*` keys are on `RA`; `DBSIZE` of `RQ` is `0`.
- [ ] **Step 4: Write the failing tests in `apps/api/test/queue-redis-health.test.ts`.**
  - `TC-R1-39-29 the candidate group reports the queue Redis`: `200`, body exactly
    `{ status: 'ok', group: 'candidate', checks: { postgres: 'up', redis: 'up', queueRedis: 'up' } }`.
    The body text has no `redis://`, no host name of a test server and no port of a test server.
  - `TC-R1-39-30 a stopped queue Redis gives 503 in 5 s or less`: body exactly
    `{ status: 'error', group: 'candidate', checks: { postgres: 'up', redis: 'up', queueRedis: 'down' } }`.
  - `TC-R1-39-31 a stopped REDIS_URL Redis gives 503 and queueRedis up`: `checks` exactly
    `{ postgres: 'up', redis: 'down', queueRedis: 'up' }`.
  - `TC-R1-39-32 1 Redis for both gives the same state for both`: (1) `200`,
    `{ postgres: 'up', redis: 'up', queueRedis: 'up' }`. (2) `503`,
    `{ postgres: 'up', redis: 'down', queueRedis: 'down' }`.
  - `TC-R1-39-34 the admin group does not report the queue Redis`: with `RQ` stopped: `200`, body
    exactly `{ status: 'ok', group: 'admin', checks: { postgres: 'up', redis: 'up' } }`.
- [ ] **Step 5: Change the tests that compare the health body of the candidate group**
      (`health.test.ts`, `app.e2e.test.ts`, `dev-stack.test.ts`, `images-api.test.ts`): `checks`
      has `queueRedis`. The body of the admin group does not change.
- [ ] **Step 6: Run and see them fail.** `pnpm --filter api exec vitest run test/queue-redis.test.ts test/queue-redis-health.test.ts`.
      Expected: TC-R1-39-20, TC-R1-39-22, TC-R1-39-29 to TC-R1-39-32 fail (the job of the
      candidate group is on `RA`; no key `queueRedis`). TC-R1-39-19, TC-R1-39-21, TC-R1-39-23,
      TC-R1-39-24, TC-R1-39-27, TC-R1-39-34 and TC-R1-39-37 can pass (guard: Task 4 and Task 5
      made their code).
- [ ] **Step 7: Commit.** `test(red): TC-R1-39-20, TC-R1-39-22, TC-R1-39-29 to TC-R1-39-32; guard: TC-R1-39-19, TC-R1-39-21, TC-R1-39-23, TC-R1-39-24, TC-R1-39-27, TC-R1-39-34, TC-R1-39-37`
- [ ] **Step 8: Write the code.**
  - `account.runtime.ts`: `AccountConnections.redisQueueUrl: string`. After `redis`:

    ```ts
    // The Redis of the queue (design §15): its own client with the same time limits.
    const queueRedis = new Redis(connections.redisQueueUrl, {
      maxRetriesPerRequest: 1,
      commandTimeout: COMMAND_TIMEOUT_MS,
    });
    queueRedis.on('error', ignore);
    const queue = openNotificationQueue({
      connection: queueRedis,
      ...(options.queuePrefix === undefined ? {} : { prefix: options.queuePrefix }),
    });
    ```

    `onModuleDestroy`: after `queue.close()`, call `queueRedis.disconnect()` and
    `redis.disconnect()`. `AccountRuntime.redis` stays the client of `REDIS_URL`. Change the header
    comment of the file: the queue has its own client.

  - `app.factory.ts` `groupCoreModules`: add `redisQueueUrl: config.redisQueueUrl` to
    `connections`.
  - `app.module.ts`:
    `new HealthService(config.centralDatabaseUrl, config.redisUrl, config.apiGroup === 'candidate' ? config.redisQueueUrl : null)`.
  - `health.service.ts`: the third constructor parameter; a second lazy client when it is not
    `null`; `queueRedisState()`.
  - `health.controller.ts`: run the 3 checks with `Promise.all`. `ok` is true when `postgres` and
    `redis` are `'up'` and `queueRedis` is `'up'` or `null`. Add the key `queueRedis` to `checks`
    only when it is not `null`.
  - `test/account-world.ts` `runtimeIdle`: wait for the queue client too, if the runtime gives it.
    If not, keep the wait of `queueReady()`.

- [ ] **Step 9: Run and see them pass.** `pnpm --filter api test`, `pnpm --filter @prb/repo-tests test`,
      `pnpm typecheck`, `pnpm lint`.
- [ ] **Step 10: Commit.** `feat(api): candidate group queue client on REDIS_QUEUE_URL and health check queueRedis (R1-39)`

## Task 7: Docs: README, runbook and `.env.example`

**Files:**

- Modify: `README.md`, `.env.example`, `packages/repo-tests/src/env-example.test.ts`

- [ ] **Step 1: Write the failing tests in `packages/repo-tests/src/env-example.test.ts`.**
  - `TC-R1-39-40 the README names REDIS_QUEUE_URL, the same value for the 3 services and the policy
of the queue Redis`: the section `## Settings` has a row that starts with
    `` | `REDIS_QUEUE_URL` `` and contains `redis://`, `rediss://` and `REDIS_URL`. The section
    `## OTP and notifications` contains a sentence with `REDIS_QUEUE_URL` and the words
    `OTP service`, `candidate group` and `worker`. The section `## Database operations (runbook)`
    has a point 16 that contains `REDIS_QUEUE_URL` and `maxmemory-policy noeviction`.
  - `TC-R1-39-41 .env.example has REDIS_QUEUE_URL as a comment line`: exactly 1 line starts with
    `# REDIS_QUEUE_URL=`; `parseEnv(text).REDIS_QUEUE_URL` is `undefined`;
    `loadConfig(parsed).redisQueueUrl` equals `parsed.REDIS_URL`.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/repo-tests exec vitest run src/env-example.test.ts`.
      Expected: no row and no line. (TC-R1-39-41 needs the code of Task 1.)
- [ ] **Step 3: Commit.** `test(red): TC-R1-39-40, TC-R1-39-41`
- [ ] **Step 4: Write the docs.**
  - `README.md` `## Settings`, after the row of `REDIS_URL`:
    `` | `REDIS_QUEUE_URL` | `redis://` or `rediss://` (TLS) URL of the Redis of the job queues. Not set or empty: `REDIS_URL`. | ``
    (run `pnpm format` for the column widths).
  - `README.md` `## OTP and notifications`, `### Settings`: the OTP service reads `REDIS_QUEUE_URL`
    too. Add: "The OTP service, the candidate group and the worker must have the same
    `REDIS_QUEUE_URL` (or all 3 have none). If not, a job waits on a Redis that no worker reads."
    In `### Limits and Redis keys` and in `Candidate accounts` > `### Redis keys`: the keys
    `<prefix>:notification:*` and all other BullMQ keys are on the Redis of `REDIS_QUEUE_URL`.
  - `README.md` health text (search for `"checks"` and `/health`): the candidate group and the OTP
    service report `queueRedis`. The admin group does not. The worker has no health endpoint.
  - Runbook, new point 16: "**The Redis of the queues (R1-39).** `REDIS_QUEUE_URL` gives the Redis
    of the BullMQ queues. It must run without cluster mode (or with 1 shard) and with
    `maxmemory-policy noeviction`: with another policy Redis can remove a waiting job. Give the
    same value to the OTP service, the candidate group and the worker. Change the value only when
    the queues are empty: a job on the old Redis is not moved. The Redis of `REDIS_URL` keeps
    `noeviction` (points 11 and 13)."
  - `.env.example`, after the line `REDIS_URL=...`:

    ```
    # The Redis of the job queues (R1-39). Not set: the queues use REDIS_URL, as in this dev stack.
    # REDIS_QUEUE_URL=redis://127.0.0.1:6380
    ```

- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/repo-tests test`, `pnpm format:check`.
      `TC-R1-05-78` still passes (the list of the setting names does not change).
- [ ] **Step 6: Commit.** `docs: REDIS_QUEUE_URL in the README, the runbook and .env.example (R1-39)`

## After the last task

- [ ] Run `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`.
- [ ] Check with `Grep` that each ID from `TC-R1-39-01` to `TC-R1-39-42` is in a test name.
- [ ] Coverage of `packages/config`, `apps/otp`, `apps/api` and `apps/worker` is 80 % or more.

## Test case map

| Task | Test cases                                                                         |
| ---- | ---------------------------------------------------------------------------------- |
| 1    | TC-R1-39-01 to -11, -13, -14, -15 (api, worker)                                    |
| 2    | TC-R1-39-12, -15 (otp)                                                             |
| 3    | TC-R1-39-90 (planner)                                                              |
| 4    | TC-R1-39-16, -17, -18, -38, -39, -42                                               |
| 5    | TC-R1-39-25, -26, -28, -33, -35, -36                                               |
| 6    | TC-R1-39-19, -20, -21, -22, -23, -24, -27, -29, -30, -31, -32, -34, -37            |
| 7    | TC-R1-39-40, -41                                                                   |

## Open questions for the owner

1. **A failed job add after the OTP state write (open point O1).** With 2 Redis servers, the queue
   Redis can be down while the other is up. The candidate then gets `500` and must wait for the
   cooldown (up to 60 s). Options: (a) keep it (TC-R1-39-25 tests it); (b) release the cooldown
   when the add fails. Recommendation: (a) in this item. `ROADMAP.md` has the follow-up of R1-05
   for (b) already.
2. **The admin group (O2).** It adds no job, so its health check does not report the queue Redis.
   Options: (a) keep it; (b) report it now. Recommendation: (a). The first item that makes the
   admin group add a job changes the health check.
3. **The worker has no health endpoint (O3).** Options: (a) no change in this item; (b) a small
   HTTP port in the worker; (c) a check of the container service that reads a heartbeat key.
   Recommendation: (a), and decide with the deployment item (R1-32, R1-33).
4. **The policy `noeviction` of the queue Redis (O4).** This item only writes the runbook point.
   Options: (a) only the runbook; (b) the worker reads `CONFIG GET maxmemory-policy` at the start
   and writes a warn line; (c) the worker refuses the start. Recommendation: (a) now. A managed
   Redis can refuse the `CONFIG` command, so (b) and (c) need a test with the chosen cloud.
5. **CI time.** The new tests start about 10 more Redis containers. The `test` job is near its
   limit of 45 min (`ROADMAP.md` CI note). No task changes `ci.yml`. Follow-up for the lead agent:
   split the `test` job.

## Design conflicts

None.
