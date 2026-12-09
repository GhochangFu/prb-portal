# R1-40 OpenTelemetry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The API (candidate group and admin group), the OTP service and the worker send traces and
metrics with OpenTelemetry (OTLP over HTTP), and each log line that a service writes in a span has
the trace identifier. A trace goes from a request to the job that the worker runs for it. No log
line, no span and no metric holds an OTP, a password, a TOTP secret, a recovery code, an Aadhaar
number, a cookie, a token or a URL with a password. The 2 Next.js apps are not in this plan (see
"Design conflicts / deferred").

**Architecture:** The item has 8 parts.

- **`@prb/telemetry` (new package, `packages/telemetry`).** The settings (`loadTelemetryConfig`),
  the start (`startTelemetry`, 1 handle `Telemetry` for each service), the exporters (OTLP over
  HTTP, standard error, memory, none), the trace carrier (`injectTraceCarrier`,
  `withTraceCarrier`), `withSpan`, the log fields (`traceLogFields`), the BullMQ telemetry adapter
  (`telemetry.bullmq()`), and the 2 client span helpers (`kyselyTraceLog`, `traceRedis`). It
  depends on `@prb/config` (for `ConfigError`) and on the OpenTelemetry packages. It imports no
  `bullmq`, no `express`, no `kysely` and no `ioredis`: it uses small structural types.
- **No global tracer provider and no global propagator.** Each service has its own handle with its
  own resource (`service.name`), so 4 services can run in 1 test process. Only the context manager
  (`AsyncLocalStorage`) is global. The handle of a trace is in the OpenTelemetry context, so a
  client span (PostgreSQL, Redis) belongs to the service that made the server span or the job span.
- **No auto-instrumentation.** All spans are explicit: an Express middleware (server span, HTTP
  metric), the BullMQ `telemetry` option (producer span, consumer span, job metric), a Kysely `log`
  function (PostgreSQL client spans) and a wrapper of `sendCommand` of an ioredis client (Redis
  client spans). Thus the load order of the modules has no effect.
- **`@prb/http` (change).** `httpTelemetry(telemetry)` (the middleware). The logger gets the pino
  `mixin` with `trace_id`, `span_id` and `trace_flags`, and 2 more redacted key parts. New entry
  `@prb/http/logger` with no NestJS import.
- **`apps/worker` (change).** `createWorkerLogger` uses `createLogger` of `@prb/http/logger` (the
  same redaction). `startWorker` gives the BullMQ adapter to each `Worker` and `Queue`.
- **`@prb/notify`, `@prb/audit`, `@prb/db`, `@prb/summary` (small changes).** The queue and the
  notification worker accept the BullMQ adapter. `openDatabase` gives `log: kyselyTraceLog()` to
  Kysely. The summary copy makes 1 span for each drive.
- **`apps/api`, `apps/otp` (change).** The loaders read the telemetry settings. `main.ts` starts
  the telemetry, gives the handle to `createApp`, and flushes at the stop.
- **Tests.** `@prb/testing` gets a fake OTLP receiver. The flow tests for "no secret" are in
  `apps/api/test/telemetry` (planner decision P7). The static check is in `packages/repo-tests`.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24 (`AsyncLocalStorage`), pnpm 11 with
`minimumReleaseAge: 10080`, pino 10, pino-http 11, BullMQ 6.7.10, Kysely 0.29, ioredis 6, NestJS 12,
Vitest, Testcontainers 12. New outside dependencies (exact versions, pinned):
`@opentelemetry/api` `1.10.0`; `@opentelemetry/sdk-trace` `3.1.1`; `@opentelemetry/sdk-metrics`
`3.1.1`; `@opentelemetry/core` `3.1.1`; `@opentelemetry/resources` `3.1.1`;
`@opentelemetry/context-async-hooks` `3.1.1`; `@opentelemetry/exporter-trace-otlp-http` `0.301.2`;
`@opentelemetry/exporter-metrics-otlp-http` `0.301.2`; `@opentelemetry/semantic-conventions`
`~1.29.0`. Do not use `3.1.2` or `0.302.0` (published 2026-12-02, less than 7 days old). Do not use
`@opentelemetry/sdk-trace-base` or `@opentelemetry/sdk-trace-node` 2.x (they need api < 1.10). Do
not add `bullmq-otel` (planner decision P3).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §17.1 (also §5.2, §6.4, §14, §15,
§16, §16.1). Test cases: `docs/superpowers/plans/items/R1-40-opentelemetry.test-cases.md` (67 cases,
TC-R1-40-01 to TC-R1-40-67). The row of a test case in that file is the source of each test: its
Given, When and Then, and its "Shared states and values" (`M`, `SVC`, `Hit`, `CE`, `ENVT`). This
plan gives the task, the file, the test name and the minimum assertions.

**Branch:** R1-39 and R1-40 go on 1 branch and 1 pull request. R1-39 comes first
(`docs/superpowers/plans/items/R1-39-queue-redis.md`). This plan uses `AppConfig.redisQueueUrl`,
`startOwnRedis({ password })`, the entry `worker/app` and `apps/api/test/queue-redis-world.ts` of
R1-39.

**Roadmap:** The lead agent changes the row R1-40 of `ROADMAP.md`. No task of this plan changes
`ROADMAP.md`.

---

## Global Constraints

From the build plan, and from the lead agent for this session:

- No secret in code, configuration files, tables, logs or test fixtures (spec §16). "pino for
  logs" (build plan, library choices).
- A `ConfigError` names the variable and never shows the value.
- Each endpoint checks the login and the permission on the server (spec §16). This item adds no
  route. TC-R1-40-66 shows that no telemetry route is open.
- Each data change writes to the audit log (spec §14). This item changes no data row. TC-R1-40-67
  shows that the audit rows do not change.
- Error responses show no technical detail (spec §16): no trace identifier in a response body and
  no `traceparent` or `traceresponse` response header.
- **No database migration.** TC-R1-40-47 needs one and is deferred.
- **Do not change `.github/workflows/ci.yml`.** The new package has a `test:ci` script, so turbo
  runs it in CI.
- **The 2 Next.js apps (`apps/portal`, `apps/console`) are out of this plan.**
- TDD (`docs/process/delivery.md` §2 step 4): the `test(red)` commit comes before the code commit.
  The name of each test starts with its test case ID.
- No `console.*` call in product code. Text for the standard error goes through
  `process.stderr.write`.
- Each commit message ends with the attribution lines that the session gives.

## Review Focus

The build plan Review Focus has no line that names R1-40. The reviewers of this item look at these
points:

1. **A value of a request, a job or a row is never a span attribute or a metric attribute.** Span
   attributes come from a fixed list (planner decision P4). Owner: Task 3 (TC-R1-40-91), Task 6
   (TC-R1-40-93), Task 11 (TC-R1-40-53, TC-R1-40-60 to TC-R1-40-65).
2. **Input that a caller or a queue writer controls does not join or break a trace.** Owner: Task 2
   (TC-R1-40-45), Task 8 (TC-R1-40-35), Task 10 (TC-R1-40-58).
3. **A collector that is down or slow does not slow or stop a service.** Owner: Task 7
   (TC-R1-40-16, TC-R1-40-18).
4. **The job data `{ v, enc }` of the queue `notification` does not change.** Owner: Task 10
   (TC-R1-40-32).
5. **The redaction is 1 rule for all loggers.** Owner: Task 5 (TC-R1-40-29) and Task 11
   (TC-R1-40-65 (a)).

## Facts that the planner did not check

The planner had no installed copy of the new packages and no library documentation tool. The first
step of Task 1 and of Task 2 checks these points in `node_modules` and corrects the names in the
code. A different name is not a reason to change the design of this plan.

- The export names of `@opentelemetry/sdk-trace` 3.1.1. This plan uses the names of the 2.x SDK:
  `BasicTracerProvider` (options `resource`, `spanProcessors`, `sampler`), `BatchSpanProcessor`,
  `SimpleSpanProcessor`, `InMemorySpanExporter`, `AlwaysOnSampler`, the types `ReadableSpan` and
  `SpanExporter`. For `@opentelemetry/sdk-metrics`: `MeterProvider` (options `resource`,
  `readers`), `PeriodicExportingMetricReader`, `InMemoryMetricExporter` or a `MetricReader` with
  `collect()`. For `@opentelemetry/resources`: `resourceFromAttributes`. For
  `@opentelemetry/context-async-hooks`: `AsyncLocalStorageContextManager`.
- The OTLP HTTP exporters send JSON (`Content-Type: application/json`) and accept the options
  `url` and `timeoutMillis`. They can read other `OTEL_EXPORTER_OTLP_*` variables themselves (open
  question 2).
- The `log` option of Kysely 0.29 accepts a function `(event: LogEvent) => void`, with
  `event.level` (`'query'` or `'error'`), `event.query.sql` and `event.queryDurationMillis`.
- `JobSchedulerTemplateOptions` of BullMQ 6.7.10 accepts `telemetry: { omitContext: true }`.
- NestJS 12 with `enableShutdownHooks()` ends the process by the signal after the hooks (exit code
  `null`), not with code `0`.

The planner read these facts in `node_modules/bullmq` 6.7.10 (`dist/esm/utils/index.js`,
`classes/worker.js`, `classes/queue.js`, `interfaces/telemetry.d.ts`): the `Telemetry` interface;
BullMQ puts the context text in the job options (`telemetry.metadata`), not in the job data; BullMQ
makes many `INTERNAL` spans (`getNextJob`, `complete`); it sets the attribute `bullmq.job.result`
(the JSON text of the job result) and the event attribute `bullmq.job.failed.reason` (the error
message); `moveToFailed` writes a new context text to the job when the active span has one.

## Planner decisions

- **P1. One handle for each service, no global provider.** `startTelemetry` returns a `Telemetry`
  handle. `createApp` (API, OTP service) and `startWorker` get it as an option. The handle that
  made a server span or a consumer span is a value of the OpenTelemetry context
  (`TELEMETRY_KEY`). `withSpan`, `kyselyTraceLog` and `traceRedis` read it from the active
  context. With no handle in the context they make no span.
- **P2. Explicit client spans.** TC-R1-40-12, TC-R1-40-13 and TC-R1-40-48 expect `pg` and `ioredis`
  client spans. The lead agent ruled out auto-instrumentation. This plan makes them with the Kysely
  `log` function and with a wrapper of `sendCommand`. "A `pg` span" is a span of kind `CLIENT` with
  `db.system.name` `postgresql`. "An `ioredis` span" is a span of kind `CLIENT` with
  `db.system.name` `redis`. A PostgreSQL span has `db.query.text` (the SQL text with `$1`
  parameters, 2000 characters at most) and never a parameter value. A Redis span has only
  `db.operation.name` (the command name), never a key or an argument. The health check clients and
  the queue clients get no client spans. (Open question 7.)
- **P3. Own BullMQ adapter, not `bullmq-otel`.** Reasons from the BullMQ source: the adapter must
  drop `bullmq.job.result` and `bullmq.job.failed.reason`; it must not record `INTERNAL` spans; it
  must not fail on a bad context text (TC-R1-40-35); it must not carry baggage (TC-R1-40-40); it
  must record the job metric. The context text of a job is the plain `traceparent` text
  `00-<32 hex>-<16 hex>-01`.
- **P4. Fixed attribute lists.**
  - Server span: `http.request.method`, `http.route` (only when a route matched),
    `http.response.status_code`, `url.path` (only when a route matched and the route has no `:`
    parameter), `error.type` (the status text, only for `5xx`). Span name: `<METHOD> <route>`, or
    `<METHOD>` with no route.
  - HTTP metric `http.server.request.duration` (histogram, unit `s`): `http.request.method`,
    `http.route`, `http.response.status_code`, `error.type`. A method that is not one of `GET`,
    `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` is `_OTHER`.
  - Job spans: `messaging.system` `bullmq`, `messaging.destination.name`, `messaging.operation.name`
    (`add` or `process`), `prb.job.name`, `bullmq.job.id`, `bullmq.job.attempts.made`. No event from
    BullMQ. A failed job gives the status `ERROR` and 1 event `exception` with `exception.type`
    only (the error name). No error message is in a span (open point O7).
  - Job metric `prb.worker.job.duration` (histogram, unit `s`): `prb.queue`, `prb.job.name`,
    `prb.job.result` (`completed` or `failed`). A job name that is not in the list that the worker
    gives is `other`.
  - Summary copy: `prb.drive`, `prb.summary.processed`, `prb.summary.written`.
- **P5. A new root span for each request.** The middleware starts the server span with
  `root: true`. It does not read `traceparent`, `tracestate` or `baggage` (TC-R1-40-58).
- **P6. The logger stays in `packages/http/src/logger.ts`** (TC-R1-40-65 (a)). The worker imports
  it from the new entry `@prb/http/logger`. `@nestjs/common` becomes an optional peer dependency of
  `@prb/http`, because the worker has no NestJS.
- **P7. The flow tests are in `apps/api/test/telemetry`, not in `packages/repo-tests`.** They need
  the test worlds of `apps/api/test` (accounts, staff, profile), the entry `otp/app` and the entry
  `worker/app`. `packages/repo-tests` keeps the static check (TC-R1-40-65) and a test that the flow
  test file has the 5 test case IDs. (Open question 8.)
- **P8. Each request makes a span, also `GET /health`.** The sampler is `AlwaysOnSampler` (open
  point O8).
- **P9. The stop.** `main.ts` of the API and of the OTP service handles `SIGTERM` and `SIGINT`
  itself: close the app, flush the telemetry (5 s at most), `process.exit(0)` (TC-R1-40-18). For
  this, `createApp` gets the option `signals?: boolean` (default `true`: `enableShutdownHooks()` as
  today; `main.ts` gives `false`).
- **P10. A scheduled job starts its own trace.** The 2 scheduler template options get
  `telemetry: { omitContext: true }` (TC-R1-40-39).
- **P11. The console exporter writes to the standard error** (open point O4): 1 JSON line for each
  span, with `process.stderr.write`. It exports no metrics.
- **P12. Guard tests** are as in the R1-39 plan (decision P6 there).
- **P13. Planner test IDs (kept IDs).** TC-R1-40-90 (docs), TC-R1-40-91 (BullMQ adapter, unit),
  TC-R1-40-92 (client span helpers, unit), TC-R1-40-93 (middleware, unit), TC-R1-40-94 (fake OTLP
  receiver), TC-R1-40-95 (the flow test file has its IDs). The lead agent can give other numbers.

## Parallel groups

| Group | Tasks                  | Condition                                                                   |
| ----- | ---------------------- | --------------------------------------------------------------------------- |
| A     | Task 1                 | After R1-39.                                                                |
| B     | Task 2, Task 12        | After Task 1.                                                               |
| C     | Task 3, Task 4, Task 5 | After Task 2.                                                               |
| D     | Task 6                 | After Task 5 (both change `packages/http`).                                 |
| E     | Task 7, Task 8         | After Task 3, Task 4 and Task 6.                                            |
| F     | Task 9                 | After Task 7 (it changes `account-world.ts`, which starts the OTP service). |
| G     | Task 10                | After Task 8 and Task 9.                                                    |
| H     | Task 11                | After Task 10.                                                              |

The tasks of 1 group change different files.

## The interfaces of `@prb/telemetry`

All tasks use these signatures. `Tracer`, `Meter`, `Span`, `Attributes` and `Context` are types of
`@opentelemetry/api`.

```ts
export type TelemetryExporter = 'otlp' | 'console' | 'none';

export interface TelemetryConfig {
  exporter: TelemetryExporter;
  endpoint: string | null; // OTEL_EXPORTER_OTLP_ENDPOINT; null when the exporter is not otlp
  metricIntervalMs: number; // OTEL_METRIC_EXPORT_INTERVAL, 1000 to 300000, default 60000
  warnDisabled: boolean; // true: startTelemetry writes 1 warn line telemetry_disabled
}

export function loadTelemetryConfig(env: NodeJS.ProcessEnv): TelemetryConfig;

export interface TelemetryLogger {
  warn(fields: object, message: string): void;
}

export interface MemoryPoint {
  service: string; // service.name of the resource
  metric: string; // for example http.server.request.duration
  attributes: Record<string, unknown>;
  count: number;
  sum: number;
}

export interface TelemetryMemory {
  readonly spans: ReadableSpan[]; // the ended spans of each handle that uses this memory
  points(): Promise<MemoryPoint[]>; // forceFlush of each handle, then all data points
  clear(): void;
}

export function createTelemetryMemory(): TelemetryMemory;

export interface StartTelemetryOptions {
  serviceName: 'prb-api-candidate' | 'prb-api-admin' | 'prb-otp' | 'prb-worker';
  logger?: TelemetryLogger;
  exporter?: 'memory'; // test option: it replaces config.exporter
  memory?: TelemetryMemory; // test option: 1 memory for many handles; default a new memory
}

export interface Telemetry {
  readonly enabled: boolean; // false with the exporter none
  readonly serviceName: string;
  readonly tracer: Tracer; // a no-op tracer when not enabled
  readonly meter: Meter; // a no-op meter when not enabled
  readonly memory: TelemetryMemory | null;
  // The value for the option `telemetry` of a BullMQ Queue or Worker. undefined when not enabled.
  bullmq(options?: { jobNames?: readonly string[] }): BullmqTelemetry | undefined;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>; // 5 s at most; never rejects
}

export function startTelemetry(config: TelemetryConfig, options: StartTelemetryOptions): Telemetry;

// The context key of the handle (planner decision P1).
export function withTelemetry(context: Context, telemetry: Telemetry): Context;
export function activeTelemetry(): Telemetry | undefined;

// {} outside a span and with an invalid span context.
export function traceLogFields(): { trace_id?: string; span_id?: string; trace_flags?: string };

// { traceparent } of the active span, or {}. Never tracestate, never baggage.
export function injectTraceCarrier(): { traceparent?: string };

// Runs fn in a new span `name`. A valid carrier gives the parent. A bad carrier gives a root span.
// The handle: the 4th parameter, else the handle of the active context, else the first handle
// that the process started. With no handle: fn runs with no span.
export function withTraceCarrier<T>(
  carrier: unknown,
  name: string,
  fn: () => T | Promise<T>,
  telemetry?: Telemetry,
): Promise<T>;

// A child span of the active span, with the handle of the active context. No handle: fn(undefined).
export function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: (span: Span | undefined) => Promise<T>,
): Promise<T>;

// Structural copy of the Telemetry interface of bullmq/dist/esm/interfaces/telemetry.d.ts.
export interface BullmqTelemetry {
  tracer: unknown;
  contextManager: unknown;
} // exact shape in Task 3

// The value for the option `log` of `new Kysely(...)`.
export function kyselyTraceLog(): (event: KyselyLogEvent) => void;

// Wraps client.sendCommand. Returns the same client.
export function traceRedis<
  T extends { sendCommand(command: RedisCommandLike, ...rest: unknown[]): unknown },
>(client: T): T;
```

---

## Task 1: The package `@prb/telemetry` and the settings

**Files:**

- Create: `packages/telemetry/package.json`, `tsconfig.json`, `tsconfig.build.json`,
  `vitest.config.ts`, `eslint` use as in `packages/config`; `packages/telemetry/src/index.ts`,
  `src/config.ts`, `src/config.test.ts`

**Interfaces:**

- Consumes: `ConfigError` of `@prb/config`.
- Produces: `loadTelemetryConfig`, `TelemetryConfig`, `TelemetryExporter`.

- [ ] **Step 1: Make the package.** Copy the form of `packages/config` (`"type": "module"`, entry
      `./dist/index.js`, the scripts `build`, `lint`, `typecheck`, `test`, `test:ci`, coverage
      threshold 80 % lines). Dependencies: `@prb/config` `workspace:*` and the 9 OpenTelemetry
      packages with the exact versions of "Tech Stack". Run `pnpm install`. If pnpm refuses a
      version because of `minimumReleaseAge`, stop and tell the lead agent. Then read the `.d.ts`
      files of the installed packages and write the real export names in a comment at the top of
      `src/index.ts` (see "Facts that the planner did not check").
- [ ] **Step 2: Write the failing tests in `src/config.test.ts`.** `ENVT` here is
      `{ NODE_ENV: 'test' }` plus the change of the row.
  - `TC-R1-40-01 no setting gives the exporter none and the interval 60000`: `exporter` `'none'`,
    `endpoint` `null`, `metricIntervalMs` `60000`, `warnDisabled` `false`.
  - `TC-R1-40-02 an endpoint gives the exporter otlp`: `endpoint` `http://otel-collector:4318`.
  - `TC-R1-40-03 an https endpoint and an endpoint with a path are accepted in production`: the 2
    values; `endpoint` is the given text, unchanged.
  - `TC-R1-40-04 (settings) otlp with no endpoint gives none and no error`: (1) and (2) of the row:
    `exporter` `'none'`, `warnDisabled` `true`. Also (planner): `NODE_ENV` `production` with no
    telemetry setting gives `exporter` `'none'` and `warnDisabled` `true`; `TELEMETRY_EXPORTER`
    `none` gives `warnDisabled` `false`.
  - `TC-R1-40-05 a bad endpoint names OTEL_EXPORTER_OTLP_ENDPOINT`: the 5 values.
  - `TC-R1-40-06 the error does not show the endpoint`: `e.message`, `String(e)`, `e.stack`,
    `JSON.stringify(e)` contain none of `otel-pw-5531`, `otel-collector`, `4318`.
  - `TC-R1-40-07 TELEMETRY_EXPORTER accepts otlp, console and none`: (a) to (g) of the row.
  - `TC-R1-40-08 console is refused in production`: (a), (b) `'console'`; (c)
    `CE('TELEMETRY_EXPORTER')`.
  - `TC-R1-40-09 the metric interval is a whole number from 1000 to 300000`: (a) to (i) of the row.
- [ ] **Step 3: Run and see them fail.** `pnpm --filter @prb/telemetry exec vitest run src/config.test.ts`.
      Expected: `loadTelemetryConfig` is not exported.
- [ ] **Step 4: Commit.** `test(red): TC-R1-40-01 to TC-R1-40-09`
- [ ] **Step 5: Write `src/config.ts`.** Rules, in this order of the names in the error:
      `OTEL_EXPORTER_OTLP_ENDPOINT`, `TELEMETRY_EXPORTER`, `OTEL_METRIC_EXPORT_INTERVAL`.
  - `OTEL_EXPORTER_OTLP_ENDPOINT`: not set or `''` is "no endpoint". Else `URL.canParse`, protocol
    `http:` or `https:`, a host name that is not empty. A user name or a password in the URL is
    refused. A value of only spaces is refused.
  - `TELEMETRY_EXPORTER`: not set or `''`: `otlp` when an endpoint is there, else `none`. Else
    exactly `otlp`, `console` or `none`. `console` is refused when `NODE_ENV` is not `development`
    and not `test`. `otlp` with no endpoint gives `none` with `warnDisabled` `true`.
  - `OTEL_METRIC_EXPORT_INTERVAL`: not set or `''`: `60000`. Else the pattern `^[0-9]{4,6}$` and a
    value from `1000` to `300000`.
  - Collect the names of all bad settings and throw 1 `ConfigError(names)`. Never use a Zod issue
    text.
- [ ] **Step 6: Run and see them pass.** `pnpm --filter @prb/telemetry test`, `pnpm lint`,
      `pnpm --filter @prb/repo-tests test` (the dependency tests accept the new package).
- [ ] **Step 7: Commit.** `feat(telemetry): package @prb/telemetry with the telemetry settings (R1-40)`

## Task 2: The handle, the exporters, the carrier and the log fields

**Files:**

- Create in `packages/telemetry/src`: `telemetry.ts`, `memory.ts`, `stderr-exporter.ts`,
  `context.ts`, `carrier.ts`, `telemetry.test.ts`, `carrier.test.ts`
- Create: `packages/testing/src/otlp-receiver.ts`, `packages/testing/src/otlp-receiver.test.ts`;
  modify `packages/testing/src/index.ts`

**Interfaces:**

- Produces: `startTelemetry`, `Telemetry`, `createTelemetryMemory`, `withTelemetry`,
  `activeTelemetry`, `traceLogFields`, `injectTraceCarrier`, `withTraceCarrier`, `withSpan` (see
  "The interfaces of `@prb/telemetry`").
- Produces in `@prb/testing`:
  `startOtlpReceiver(): Promise<{ url: string; requests: { path: string; body: unknown }[]; stop(): Promise<void> }>`.
  It listens on `127.0.0.1` on a free port, accepts `POST /v1/traces` and `POST /v1/metrics` with a
  JSON body (1 MB at most), answers `200` `{}`, and answers `404` for each other request.

- [ ] **Step 1: Write the failing tests.**
  - `packages/testing/src/otlp-receiver.test.ts`: `TC-R1-40-94 the receiver keeps the JSON body of
/v1/traces and /v1/metrics and refuses other paths`.
  - `packages/telemetry/src/telemetry.test.ts`:
    - `TC-R1-40-04 (start) a disabled telemetry writes 1 warn line and no URL`: `startTelemetry`
      with the config of TC-R1-40-04 (1) and a pino logger on a captured stream. Exactly 1 line
      with `level` `40` and `event` `telemetry_disabled`. The line has no `http`. `enabled` is
      `false`. A span of `telemetry.tracer` has an invalid span context.
    - `TC-R1-40-94 (export) the exporter otlp sends to <endpoint>/v1/traces and /v1/metrics`: a
      handle with the receiver URL and `metricIntervalMs` `1000`; 1 span and 1 histogram value;
      after `shutdown()`, the receiver has 1 request for each path, and the trace body has the
      resource attribute `service.name` with the `serviceName` of the options.
    - `TC-R1-40-94 (2 handles) 2 handles with 1 memory keep their own service.name`: the spans of
      the handles `prb-otp` and `prb-worker` are in 1 `memory.spans`, each with its
      `resource.attributes['service.name']`.
    - `TC-R1-40-94 (down) shutdown with no collector ends in 6 s or less and does not reject`:
      endpoint `http://127.0.0.1:1`.
  - `packages/telemetry/src/carrier.test.ts` (a memory handle `prb-worker`):
    - `TC-R1-40-41 the carrier of an active span is its traceparent`: exactly
      `{ traceparent: '00-' + S.traceId + '-' + S.spanId + '-01' }`; `JSON.stringify` has 200 bytes
      or less; no key other than `traceparent`.
    - `TC-R1-40-42 no active span gives an empty carrier`: `{}`.
    - `TC-R1-40-43 a carrier continues the trace`: returns `42`; `A.traceId` is `S.traceId`; the
      parent of `A` is `S.spanId`; the name is `summary.copy.batch`; the span is in `memory.spans`
      (ended) after the call.
    - `TC-R1-40-44 an error of fn goes to the caller and the span has the status ERROR`: the call
      rejects with the same object `E1`.
    - `TC-R1-40-45 a bad carrier gives a new root span and never baggage`: the 11 carriers of the
      row. For the first 10: no throw, the span has no parent, and its trace is not
      `4bf92f3577b34da6a3ce929d0e0e4736`. For the last: trace `4bf92f3577b34da6a3ce929d0e0e4736`,
      parent `00f067aa0ba902b7`; `propagation.getActiveBaggage()` in `fn` is `undefined`; no span
      attribute contains `রহিম শেখ` or `9876543210`.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/testing exec vitest run src/otlp-receiver.test.ts`
      and `pnpm --filter @prb/telemetry test`. Expected: the functions are not exported.
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-04 (start), TC-R1-40-41 to TC-R1-40-45, TC-R1-40-94`
- [ ] **Step 4: Write the code.**
  - `otlp-receiver.ts` with `node:http`.
  - `context.ts`: `TELEMETRY_KEY = createContextKey('prb.telemetry')`, `withTelemetry`,
    `activeTelemetry`, `traceLogFields` (`trace.getActiveSpan()`; `{}` when there is no span or
    `isSpanContextValid` is false; `trace_flags` is the flags as 2 hex characters).
  - `telemetry.ts` `startTelemetry`:
    - The first handle of the process sets the global context manager
      (`context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())`). A
      counter of the handles; the `shutdown()` of the last handle calls `context.disable()`.
      Never call `trace.setGlobalTracerProvider`, `metrics.setGlobalMeterProvider` or
      `propagation.setGlobalPropagator`. Never call `diag.setLogger`.
    - Exporter `none` (and not `options.exporter === 'memory'`): `enabled` `false`; the tracer and
      the meter are the no-op objects of the API (`trace.getTracer('prb')` and
      `metrics.getMeter('prb')` with no global provider). If `config.warnDisabled` and a logger is
      there: `logger.warn({ event: 'telemetry_disabled' }, 'telemetry disabled: no OTLP endpoint')`.
    - Else: a resource with only `service.name`; a tracer provider with `AlwaysOnSampler` and 1
      span processor; a meter provider with 1 reader.
      - `otlp`: `BatchSpanProcessor(new OTLPTraceExporter({ url: endpoint + '/v1/traces',
timeoutMillis: 5000 }))`; `PeriodicExportingMetricReader({ exporter: new
OTLPMetricExporter({ url: endpoint + '/v1/metrics', timeoutMillis: 5000 }),
exportIntervalMillis: config.metricIntervalMs })`. Join the endpoint and the path with exactly
        1 `/`.
      - `console`: `SimpleSpanProcessor(new StderrSpanExporter())`; no metric reader.
      - `memory`: `SimpleSpanProcessor` with an exporter that pushes to `memory.spans`; a metric
        reader that `memory.points()` collects.
    - `shutdown()`: `Promise.race` of the 2 provider shutdowns and a timer of 5000 ms; catch each
      error; never reject.
  - `stderr-exporter.ts`: for each span 1 line
    `JSON.stringify({ name, kind, traceId, spanId, parentSpanId, status, attributes, resource })`
    and `\n`, with `process.stderr.write`.
  - `carrier.ts`: `TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/`. `parse(text:
unknown)`: a string of 55 characters that matches, a trace ID and a span ID that are not all
    `0`; else `undefined`. `injectTraceCarrier`, `withTraceCarrier` (the parent context is
    `trace.setSpanContext(ROOT_CONTEXT, { traceId, spanId, traceFlags, isRemote: true })`, so no
    baggage of the caller goes in; a bad carrier gives the option `root: true`; the carrier must be
    a plain object, else it is bad; only the key `traceparent` is read) and `withSpan`. Both set
    the status `ERROR` with no message when `fn` rejects, end the span in `finally`, and run `fn`
    in `context.with(withTelemetry(trace.setSpan(parent, span), telemetry), fn)`.
- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/telemetry test`,
      `pnpm --filter @prb/testing test`, `pnpm lint`, `pnpm typecheck`.
- [ ] **Step 6: Commit.** `feat(telemetry): handle, exporters, trace carrier and log fields (R1-40)`

## Task 3: The BullMQ adapter, and the queue of `@prb/notify`

**Files:**

- Create: `packages/telemetry/src/bullmq.ts`, `packages/telemetry/src/bullmq.test.ts`
- Modify: `packages/notify/src/worker.ts`, `packages/notify/package.json` (dependency
  `@prb/telemetry` for the type only: use `import type`)

**Interfaces:**

- Produces: `Telemetry.bullmq(options?)` returns an object with the shape of the BullMQ interface
  `Telemetry` (`tracer.startSpan(name, options, context)`, `contextManager.with`, `.active`,
  `.root`, `.getMetadata`, `.fromMetadata`). `BullmqTelemetry` is that shape, written in
  `bullmq.ts` with no import of `bullmq`.
- Produces in `@prb/notify`:
  `openNotificationQueue(options: { connection: Redis; prefix?: string; telemetry?: BullmqTelemetry }): Queue`
  and `NotificationWorkerDeps.telemetry?: BullmqTelemetry`. Both give it to the BullMQ option
  `telemetry` only when it is not `undefined`.

- [ ] **Step 1: Write the failing tests in `packages/telemetry/src/bullmq.test.ts`** (a memory
      handle; the tests call the adapter as `trace()` of `bullmq/dist/esm/utils/index.js` does: no
      Redis).
  - `TC-R1-40-91 (kinds) only PRODUCER and CONSUMER spans are recorded`: `startSpan('getNextJob
q', { kind: 0 })` gives a span that is not in `memory.spans` after `end()`. Kind `3` and kind
    `4` are there, with the kinds `PRODUCER` and `CONSUMER`.
  - `TC-R1-40-91 (attributes) the span keeps only the attributes of the fixed list`: after
    `setAttributes({ 'bullmq.queue.name': 'notification', 'bullmq.queue.operation': 'process',
'bullmq.job.name': 'send', 'bullmq.job.id': 'j1', 'bullmq.job.result': '{"x":"482913"}',
'bullmq.worker.id': 'w', 'bullmq.job.attempts.made': 1 })` and
    `addEvent('job failed', { 'bullmq.job.failed.reason': 'secret-text-7' })`, the span has exactly
    the keys `messaging.system`, `messaging.destination.name` (`notification`),
    `messaging.operation.name` (`process`), `prb.job.name` (`send`), `bullmq.job.id`,
    `bullmq.job.attempts.made`. It has no event. The text of the span has no `482913` and no
    `secret-text-7`.
  - `TC-R1-40-91 (status) recordException gives ERROR and only the error name`: after
    `recordException(Object.assign(new Error('pw-in-message'), { name: 'NotifyError' }))` and
    `end()`: status `ERROR`, 1 event `exception` with `exception.type` `NotifyError`, no
    `pw-in-message` in the text. A `CONSUMER` span that ends with no exception has the status `OK`.
  - `TC-R1-40-91 (metadata) the context text is the traceparent, and a bad text gives a root
context`: `getMetadata(ctx)` of a context with a recorded span `Q` is
    `00-<Q.traceId>-<Q.spanId>-01`. It is `''` for a context with no span and for the context that
    an `INTERNAL` span made with `setSpanOnContext`. `fromMetadata(active, m)` for `m` =
    `not-a-traceparent`, the all-zero trace ID, 10000 times `a`, and `{"traceparent":"..."}` gives
    a context with no span and no baggage. For a valid text it gives the remote span context and
    no baggage, also when `active` has the baggage entry `mobile` = `9876543210`.
  - `TC-R1-40-91 (consumer root) a CONSUMER span with no parent context is a root span`, also when
    the call is in an active span.
  - `TC-R1-40-91 (metric) the end of a CONSUMER span records prb.worker.job.duration`: 1 point with
    exactly the keys `prb.queue`, `prb.job.name`, `prb.job.result`; `completed` with no exception,
    `failed` after `recordException`. With `bullmq({ jobNames: ['send'] })`, the job name
    `x-9876543210` gives `prb.job.name` `other`.
  - `TC-R1-40-91 (off) a handle that is not enabled gives undefined`.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/telemetry exec vitest run src/bullmq.test.ts`.
      Expected: `telemetry.bullmq` is not a function.
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-91`
- [ ] **Step 4: Write `bullmq.ts`.**
  - `tracer.startSpan(name, options, context)`:
    - kind `0`, `1` or `2`: return the no-op span. Its `setSpanOnContext(ctx)` returns
      `ctx.setValue(NO_PROPAGATION_KEY, true)` and keeps the active span of `ctx` (so the log lines
      keep their `trace_id`). All other methods do nothing.
    - kind `3` (`PRODUCER`): a real span, child of `context ?? context.active()`.
    - kind `4` (`CONSUMER`): a real span with the parent `context`; with no `context`, the option
      `root: true`. Keep the start time (`performance.now()`).
    - The real span is a wrapper with the methods of the BullMQ `Span` interface.
      `setAttribute`/`setAttributes` map and filter (planner decision P4): `bullmq.queue.name` to
      `messaging.destination.name`; `bullmq.queue.operation` to `messaging.operation.name`;
      `bullmq.job.name` to `prb.job.name`; keep `bullmq.job.id` and `bullmq.job.attempts.made`;
      drop each other key. `addEvent` does nothing. `recordException(e)` sets a flag, the status
      `ERROR` (no message) and, 1 time, the event `exception` with `exception.type` (`e.name` when
      `e` is an object with a string `name`, else `Error`). `setSpanOnContext(ctx)` returns
      `withTelemetry(trace.setSpan(ctx, span), telemetry).deleteValue(NO_PROPAGATION_KEY)`.
      `end()`: a `CONSUMER` span with no exception gets the status `OK`; a `CONSUMER` span records
      the histogram `prb.worker.job.duration` in seconds; then end the span.
  - `contextManager`: `with(ctx, fn)` is `context.with(ctx, fn)`; `active()` is `context.active()`;
    `root()` is `ROOT_CONTEXT`; `getMetadata(ctx)` gives `''` when `NO_PROPAGATION_KEY` is set or
    the span context is not valid, else the `traceparent` text; `fromMetadata(_active, text)` gives
    `trace.setSpanContext(ROOT_CONTEXT, parsed)` or `ROOT_CONTEXT` (it uses `parse` of
    `carrier.ts` and never `JSON.parse`).
  - `packages/notify/src/worker.ts`: the 2 optional `telemetry` values.
- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/telemetry test`,
      `pnpm --filter @prb/notify test`, `pnpm --filter @prb/repo-tests test` (the boundary tests of
      `notify` accept the type import; if one refuses it, write the type in `@prb/notify` as a
      structural type with no import and tell the lead agent).
- [ ] **Step 6: Commit.** `feat(telemetry): BullMQ telemetry adapter with a fixed attribute list (R1-40)`

## Task 4: Client spans for PostgreSQL and Redis

**Files:**

- Create: `packages/telemetry/src/clients.ts`, `packages/telemetry/src/clients.test.ts`
- Modify: `packages/audit/src/connection.ts`, `packages/db/src/connection.ts`,
  `packages/db/src/drive-connections.ts` (each `new Kysely(...)`), and the `package.json` of
  `@prb/audit` and `@prb/db` (dependency `@prb/telemetry`)

**Interfaces:**

- Produces: `kyselyTraceLog()` and `traceRedis(client)`.
- `KyselyLogEvent` is
  `{ level: 'query' | 'error'; query: { sql: string }; queryDurationMillis: number }`.
  `RedisCommandLike` is `{ name: string; promise: Promise<unknown> }`.

- [ ] **Step 1: Write the failing tests in `clients.test.ts`** (a memory handle; fake events and a
      fake client; no database).
  - `TC-R1-40-92 (pg) a query event in a span gives 1 CLIENT span with the SQL text and no value`:
    in `withSpan` of a handle, call the log function with
    `{ level: 'query', query: { sql: 'select * from t where a = $1', parameters: ['234123412346'] }, queryDurationMillis: 12 }`. 1 new span:
    kind `CLIENT`, name `SELECT`, parent = the active span, `db.system.name` `postgresql`,
    `db.query.text` the SQL text, a duration from 11 to 13 ms. The text of the span has no
    `234123412346`. An event with `level` `'error'` gives the status `ERROR` and no error message.
    A SQL text of 5000 characters gives a `db.query.text` of 2000 characters.
  - `TC-R1-40-92 (pg, no span) a query event with no handle in the context makes no span`.
  - `TC-R1-40-92 (redis) a command in a span gives 1 CLIENT span with only the command name`: a
    fake client whose `sendCommand` returns `command.promise`. `traceRedis(client)` returns the
    same object. In `withSpan`: `client.sendCommand({ name: 'set', args: ['otp:state:x',
'482913'], promise })`. 1 span: kind `CLIENT`, name `SET`, `db.system.name` `redis`,
    `db.operation.name` `SET`; no other attribute; the text has no `482913` and no `otp:state`. A
    rejected promise gives the status `ERROR`. Outside a span: no span, and the call passes
    through.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/telemetry exec vitest run src/clients.test.ts`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-92`
- [ ] **Step 4: Write the code.**
  - `kyselyTraceLog`: with `activeTelemetry()`; `startTime = Date.now() -
event.queryDurationMillis`; `tracer.startSpan(<first word of the SQL, upper case, letters
only, else 'QUERY'>, { kind: SpanKind.CLIENT, startTime, attributes })`; `ERROR` for the level
    `error`; `span.end()`. Never read `event.query.parameters` and never read `event.error`.
  - `traceRedis`: replace `client.sendCommand` with a function that starts the span, calls the
    original function with the same arguments and `this`, ends the span when `command.promise`
    settles, and returns the original result. An error in the span code must not change the
    command (use `try`/`catch` around the span code only).
  - `openDatabase` of `@prb/audit` and of `@prb/db`, and the `Kysely` of `drive-connections.ts`:
    add `log: kyselyTraceLog()`.
- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/telemetry test`,
      `pnpm --filter @prb/audit test`, `pnpm --filter @prb/db test`, `pnpm --filter @prb/repo-tests test`
      (TC-R1-06-127 and the boundary tests).
- [ ] **Step 6: Commit.** `feat(telemetry): explicit client spans for PostgreSQL and Redis (R1-40)`

## Task 5: The logger: trace fields, 2 more redacted keys, 1 rule for the worker

**Files:**

- Modify: `packages/http/src/logger.ts`, `packages/http/package.json` (entry `./logger`, dependency
  `@prb/telemetry`, `peerDependenciesMeta`), `apps/worker/src/logger.ts`,
  `apps/worker/package.json` (dependency `@prb/http`)
- Create: `packages/http/src/logger.trace.test.ts`, `apps/worker/test/logger.test.ts`

**Interfaces:**

- `createLogger(settings: LoggerSettings, stream?: DestinationStream): Logger` keeps its signature.
  It gets `mixin: () => traceLogFields()`.
- `createWorkerLogger(config: WorkerConfig, stream?: DestinationStream): Logger` keeps its
  signature. Its body is
  `return createLogger({ logLevel: config.logLevel, base: { service: 'worker' } }, stream);` with
  `import { createLogger } from '@prb/http/logger';`.
- `packages/http/package.json`: `"exports"` gets
  `"./logger": { "types": "./dist/logger.d.ts", "default": "./dist/logger.js" }`, and
  `"peerDependenciesMeta": { "@nestjs/common": { "optional": true } }`.

- [ ] **Step 1: Write the failing tests.** `M` is a memory handle of `@prb/telemetry`.
  - `packages/http/src/logger.trace.test.ts`:
    - `TC-R1-40-19 a line in an active span has trace_id, span_id and trace_flags`: `trace_id`
      matches `/^[0-9a-f]{32}$/` and is `S.traceId`; `span_id` is `S.spanId`; `trace_flags` is
      `'01'`; `event` `x`, `msg` `m`, `service` `otp`.
    - `TC-R1-40-20 a line outside a span has no trace field and is valid JSON`: 2 lines, each with
      `level`, `time`, `msg`, `service`, and no key `trace_id`, `span_id` or `trace_flags`.
    - `TC-R1-40-26 (http logger) Bengali text stays byte for byte`: `reason` is
      `ভুল আবেদন — দ্বিতীয় কপি মুছে ফেলা হলো`, `msg` is `নোট`, and the 2 trace fields are there.
    - `TC-R1-40-30 (http logger) the keys of the recovery codes and the TOTP codes are redacted`:
      `recoveryCode`, `recoveryCodes`, `totpCode`, `totpSecret`, `otpauthUri` and `totp` are
      `[Redacted]`; `code` is `second_factor_invalid`; the line has none of `ABCD-EFGH-JKLM`,
      `NPQR-STUV-WXYZ`, `305721`, `JBSWY3DPEHPK3PXP`.
  - `apps/worker/test/logger.test.ts`:
    - `TC-R1-40-21 the worker logger has the trace fields in a span and none outside`: the
      assertions of TC-R1-40-19 and TC-R1-40-20, and `service` `worker` in each line.
    - `TC-R1-40-26 (worker logger) Bengali text stays byte for byte`.
    - `TC-R1-40-28 the worker logger redacts the sensitive keys`: the object `O` of the row;
      the 10 named fields are `[Redacted]`; `event`, `job`, `code` and `slotPeriod` stay; the line
      has none of the 8 values.
    - `TC-R1-40-29 the 2 loggers write the same line for the same object`: remove `time`, `pid`,
      `hostname`, `service`, `group`; `toEqual`; neither line contains `pw-3` or `pw-4`.
    - `TC-R1-40-30 (worker logger)`: as above.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/http exec vitest run src/logger.trace.test.ts`
      and `pnpm --filter worker exec vitest run test/logger.test.ts`. Expected: no trace fields;
      `recoveryCode` and `totpCode` are not redacted; the worker logger redacts nothing.
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-19, TC-R1-40-20, TC-R1-40-21, TC-R1-40-26, TC-R1-40-28, TC-R1-40-29, TC-R1-40-30`
- [ ] **Step 4: Write the code.**
  - `logger.ts`: add `'recoverycode'` and `'totpcode'` to `SENSITIVE_PARTS` (not `'totp'`: the key
    `totpEnabled` is not a secret; the key `totp` is hidden by `hasOtpWord` already). Add
    `mixin: () => traceLogFields()` to `options`. Change the header comment: the logger of the API,
    the OTP service and the worker.
  - The package files and `apps/worker/src/logger.ts` as in "Interfaces". Remove the direct call
    `pino(` from `apps/worker/src/logger.ts`.
- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/http test`, `pnpm --filter worker test`,
      `pnpm --filter api test`, `pnpm --filter otp test` (a test that compares a full log line can
      need no change: the fields are there only in a span). Then
      `pnpm --filter @prb/repo-tests test`. If Docker is there, build the worker image
      (`docker build -f apps/worker/Dockerfile .`) and start it with a bad setting: it must stop
      with the `ConfigError` text, not with a module error for `@nestjs/common`.
- [ ] **Step 6: Commit.** `feat(http): trace fields in each log line, and 1 redaction rule for the worker logger (R1-40)`

## Task 6: The HTTP middleware

**Files:**

- Create: `packages/http/src/telemetry.middleware.ts`, `packages/http/src/telemetry.middleware.test.ts`
- Modify: `packages/http/src/index.ts` (export `httpTelemetry`)

**Interfaces:**

- Produces:
  `httpTelemetry(telemetry: Telemetry): (req: Request, res: Response, next: NextFunction) => void`
  (the types of `express`, type import only). With `telemetry.enabled` false it only calls
  `next()`.

- [ ] **Step 1: Write the failing tests** (a small NestJS test app as the other tests of
      `packages/http` make it, with `app.use(httpTelemetry(M))` first, the routes `GET /a/:id`,
      `GET /plain` and `GET /boom` (throws), and supertest).
  - `TC-R1-40-93 (span) a request gives 1 SERVER root span with the route template`:
    `GET /a/9876543210?mobile=9876543210` with the headers `traceparent`
    `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`, `Cookie` and `Authorization`. The
    span: kind `SERVER`, name `GET /a/:id`, no parent, a trace other than
    `4bf92f3577b34da6a3ce929d0e0e4736`, attributes exactly `http.request.method` `GET`,
    `http.route` `/a/:id`, `http.response.status_code` `200`. The text of the span has no
    `9876543210`. `GET /plain` also has `url.path` `/plain`.
  - `TC-R1-40-93 (no route) a path with no route has no http.route and no url.path`: `404`; the
    span name is `GET`.
  - `TC-R1-40-93 (error) a 500 gives the status ERROR and error.type`.
  - `TC-R1-40-93 (metric) each request records http.server.request.duration with the fixed keys`:
    the keys of each point are a subset of `http.request.method`, `http.route`,
    `http.response.status_code`, `error.type`; the method `PROPFIND` gives `_OTHER`.
  - `TC-R1-40-93 (log) the line of pino-http at the end of the request has the trace_id of the
span` (with `createHttpLogger` after the middleware).
  - `TC-R1-40-93 (off) a handle that is not enabled makes no span and the request works`.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter @prb/http exec vitest run src/telemetry.middleware.test.ts`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-93`
- [ ] **Step 4: Write the middleware.**

  ```ts
  export function httpTelemetry(telemetry: Telemetry) {
    const duration = telemetry.meter.createHistogram('http.server.request.duration', { unit: 's' });
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!telemetry.enabled) {
        next();
        return;
      }
      const method = KNOWN_METHODS.has(req.method) ? req.method : '_OTHER';
      const started = performance.now();
      // root: true. The headers traceparent, tracestate and baggage of the caller are not read:
      // they are input that the caller controls (legacy problem 1).
      const span = telemetry.tracer.startSpan(method, {
        kind: SpanKind.SERVER,
        root: true,
        attributes: { 'http.request.method': method },
      });
      const ctx = withTelemetry(trace.setSpan(ROOT_CONTEXT, span), telemetry);
      // The listeners of the request and the response (for example the line of pino-http) run in
      // the context of the span.
      context.bind(ctx, req);
      context.bind(ctx, res);
      let done = false;
      const finish = (): void => {
        /* 1 time: route, status, metric, span.end() */
      };
      res.once('finish', finish);
      res.once('close', finish);
      context.with(ctx, next);
    };
  }
  ```

  `finish`: `route` is `req.route?.path` when it is a string, with `req.baseUrl` before it; set
  `http.route` and the span name `<method> <route>` only then; `url.path` only when the route has
  no `:` and no `*`; `http.response.status_code` is `res.statusCode`; for a status of 500 or more
  set the status `ERROR` and `error.type` = the status as text; record the histogram in seconds
  with the same attributes (no `url.path`); end the span. Register `finish` before
  `createHttpLogger` adds its listeners is not necessary: the fields come from the context.

- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/http test`, `pnpm lint`.
- [ ] **Step 6: Commit.** `feat(http): middleware for server spans and the HTTP metric (R1-40)`

## Task 7: The OTP service

**Files:**

- Modify: `apps/otp/src/config.ts`, `apps/otp/src/main.ts`, `apps/otp/src/app.factory.ts`,
  `apps/otp/src/otp/otp.runtime.ts`, `apps/otp/package.json` (dependency `@prb/telemetry`)
- Modify (tests): `apps/otp/test/helpers.ts`, `apps/otp/test/otp-world.ts`,
  `apps/otp/test/config.test.ts`, `apps/otp/test/timing/main.test.ts`
- Create: `apps/otp/test/telemetry.test.ts`, `apps/otp/test/timing/telemetry-export.test.ts`

**Interfaces:**

- `OtpAppConfig.telemetry: TelemetryConfig`. `loadOtpAppConfig` adds
  `...namesOf(() => loadTelemetryConfig(env))` after the names of the bot check.
- `CreateAppOptions` of `apps/otp`: `telemetry?: Telemetry` and `signals?: boolean` (default
  `true`).
- `OtpAppOptions.telemetry?: Telemetry` (`createApp` copies its option into it).
- `apps/otp/test/otp-world.ts`: `AppChanges.telemetry?: Telemetry`. `testConfig` gets
  `telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false }`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/otp/test/config.test.ts`: `TC-R1-40-10 (otp) a bad endpoint is named with the other bad
settings`: `variables` exactly `['OTP_PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']`; the error text
    has no `otel-collector`.
  - `apps/otp/test/timing/main.test.ts`: `TC-R1-40-11 (otp) main.js stops on a bad endpoint`: exit
    code `1`; the standard error is exactly
    `Invalid or missing settings: OTEL_EXPORTER_OTLP_ENDPOINT\n`; the standard output is empty; no
    output contains `otel-pw-5531` or `otel-collector`.
  - `apps/otp/test/telemetry.test.ts` (`useOtpApiWorld()`, 1 memory handle `prb-otp` for the file,
    `memory.clear()` before each test):
    - `TC-R1-40-23 the line otp_request has the trace of the SERVER span`: `202`; the line with
      `event` `otp_request` and `result` `accepted` has `trace_id` = the trace of the `SERVER` span
      with `http.route` `/candidate/v1/otp/request`, and its `span_id` is the ID of a span of this
      trace.
    - `TC-R1-40-27 with the exporter none no line has a trace field`: an app with no `telemetry`
      option; `202`; each line parses as JSON and has no key `trace_id`, `span_id`, `trace_flags`;
      the line `otp_request` has its `requestId`.
    - `TC-R1-40-51 the HTTP metric of the OTP service counts by route and status`: 2 requests;
      `memory.points()` has, for the service `prb-otp`, the metric
      `http.server.request.duration` and the route `/candidate/v1/otp/request`, the count `1`
      with status `202` and the count `1` with `429`.
    - `TC-R1-40-54 the span has no query, no cookie and no Authorization header`: the request of
      the row. The `SERVER` span has no `url.query`; `url.path` is exactly
      `/candidate/v1/otp/verify`; no attribute key starts with `http.request.header.` or
      `http.response.header.`; the text of each span of the trace has none of `482913`,
      `sess-cookie-3391`, `auth-tok-7720`, `?code=`.
  - `apps/otp/test/timing/telemetry-export.test.ts` (the built entry `dist/main.js` as a child
    process, `startOtlpReceiver()` of `@prb/testing`, `startOwnRedis()`, and a PostgreSQL world
    for the directory when the request needs it):
    - `TC-R1-40-12 the OTP service sends traces and metrics over OTLP HTTP`: the receiver has at
      least 1 `POST /v1/traces` and 1 `POST /v1/metrics`; resource `service.name` `prb-otp`; a
      span of kind `SERVER` (OTLP kind `2`) with `http.request.method` `POST` and `http.route`
      `/candidate/v1/otp/request`; a span of kind `CLIENT` (OTLP kind `3`) with `db.system.name`
      `redis` and the same trace ID; the metric `http.server.request.duration`.
    - `TC-R1-40-16 a collector that is down does not slow or stop the service`: 20 `GET /health`,
      each `200` in less than 1000 ms; the process runs after 10 s more; each line of the
      standard output parses as JSON.
    - `TC-R1-40-17 the console exporter writes the spans to the standard error`: the standard
      error has a line that parses as JSON with `http.route` `/health`; each line of the standard
      output parses as JSON.
    - `TC-R1-40-18 the last spans go out at the stop`: (a) the receiver has the span of
      `GET /health` before the exit, exit code `0`; (b) with `TELEMETRY_EXPORTER` `none` the
      receiver gets no request, exit code `0`; (c) with the receiver stopped, exit code `0` in 10 s
      or less.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter otp exec vitest run test/config.test.ts test/telemetry.test.ts`;
      `pnpm turbo run build --filter=otp && pnpm --filter otp test:timing:ci`. Expected: no
      `ConfigError` for the endpoint; no span; no request at the receiver. TC-R1-40-27 passes
      (guard).
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-10 (otp), TC-R1-40-11 (otp), TC-R1-40-12, TC-R1-40-16, TC-R1-40-17, TC-R1-40-18, TC-R1-40-23, TC-R1-40-51, TC-R1-40-54; guard: TC-R1-40-27`
- [ ] **Step 4: Write the code.**
  - `config.ts`: the field and the names (see "Interfaces").
  - `app.factory.ts`: `const telemetry = options.telemetry;` If it is there:
    `app.use(httpTelemetry(telemetry))` directly after `app.set('trust proxy', ...)` and before
    `app.use(createHttpLogger(logger))`. Give it to the runtime options:
    `options: { ...(options.otp ?? {}), ...(telemetry === undefined ? {} : { telemetry }) }`.
    `if (options.signals ?? true) app.enableShutdownHooks();`
  - `otp.runtime.ts`: `traceRedis(this.redis)` for the client of `REDIS_URL` (not for the queue
    client); `openNotificationQueue({ connection: this.queueRedis, ...prefix, ...(bullmq ===
undefined ? {} : { telemetry: bullmq }) })` with
    `const bullmq = options.telemetry?.bullmq();`.
  - `main.ts`:

    ```ts
    const telemetry = startTelemetry(config.telemetry, {
      serviceName: 'prb-otp',
      logger: createLogger({ logLevel: config.logLevel, base: { service: 'otp' } }),
    });
    const app = await createApp(config, { telemetry, signals: false });
    const stop = (): void => {
      void app
        .close()
        .catch(() => undefined)
        .then(() => telemetry.shutdown())
        .then(() => process.exit(0));
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    await app.listen(config.port);
    ```

- [ ] **Step 5: Run and see them pass.** `pnpm --filter otp test`,
      `pnpm turbo run build --filter=otp && pnpm --filter otp test:timing:ci`.
- [ ] **Step 6: Commit.** `feat(otp): traces, metrics and trace fields in the OTP service (R1-40)`

## Task 8: The worker and the summary copy

**Files:**

- Modify: `apps/worker/src/config.ts`, `apps/worker/src/main.ts`, `apps/worker/src/worker.ts`,
  `apps/worker/src/app.ts`, `apps/worker/package.json`, `packages/summary/src/jobs/copy.ts`,
  `packages/summary/package.json` (dependency `@prb/telemetry`)
- Modify (tests): `apps/worker/test/config.test.ts`, `apps/worker/test/timing/main.test.ts`
- Create: `apps/worker/test/telemetry-jobs.test.ts`, `apps/worker/test/telemetry-summary.test.ts`,
  `apps/worker/test/timing/telemetry-export.test.ts`

**Interfaces:**

- `WorkerConfig.telemetry: TelemetryConfig`. `loadWorkerConfig` adds
  `...variablesOf(() => loadTelemetryConfig(env))` as the last entry of `variables`.
- `WorkerOptions.telemetry?: Telemetry`.
- `startWorker`: `const bullmq = options.telemetry?.bullmq({ jobNames: [...] });` with the job
  names `system.ping`, the names of `AUDIT_JOBS`, `AUDIT_ANCHOR_JOB`, the names of `SUMMARY_JOBS`
  and `NOTIFICATION_JOB` (`send`). Each `new Worker(...)` and each `new Queue(...)` of the file and
  `startNotificationWorker` get `...(bullmq === undefined ? {} : { telemetry: bullmq })`.

- [ ] **Step 1: Write the failing tests.**
  - `apps/worker/test/config.test.ts`: `TC-R1-40-10 (worker)`: `variables` exactly
    `['PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']`.
  - `apps/worker/test/timing/main.test.ts`: `TC-R1-40-11 (worker) main.js stops on a bad endpoint`
    (the assertions of Task 7).
  - `apps/worker/test/telemetry-jobs.test.ts` (1 `startOwnRedis()`, the worker environment of
    `notify-world.ts`, a memory handle `prb-worker`, `startWorker(config, { prefix: P, schedule:
false, logStream, telemetry })`, a plain `Queue` of the test with no `telemetry` option):
    - `TC-R1-40-34 a job with no trace context gets a new root trace`: result `{ pong: true }`;
      the `CONSUMER` span with `messaging.destination.name` `system` has no parent; its trace is
      not the trace of an earlier span.
    - `TC-R1-40-35 a bad trace context does not fail the job`: 3 jobs with
      `opts.telemetry.metadata` = (a), (b), (c) of the row. Each result `{ pong: true }`; each
      `CONSUMER` span has no parent and a valid trace ID that is not all `0`; no log line has
      `level` >= `50`.
    - `TC-R1-40-38 the same job ID 2 times gives 1 CONSUMER span`: a `Queue` with
      `telemetry: telemetry.bullmq()`; in `withSpan`, add `system.ping` with the job ID `ping-40-1`
      2 times. Exactly 1 `CONSUMER` span with `bullmq.job.id` `ping-40-1`; result `{ pong: true }`.
    - `TC-R1-40-52 the job metric counts by queue, job name and result`: 2 jobs `system.ping` and 1
      job `summary-rebuild` with the data `{}`. `prb.worker.job.duration` has the count `2` for
      (`system`, `system.ping`, `completed`) and the count `1` for (`summary-rebuild`,
      `summary-rebuild`, `failed`); the keys of each point are exactly `prb.queue`,
      `prb.job.name`, `prb.job.result`; no attribute value is a job ID.
  - `apps/worker/test/telemetry-summary.test.ts` (the R1-04 test world as
    `summary-jobs.test.ts` uses it):
    - `TC-R1-40-24 the line of a failed summary job has the trace of its CONSUMER span`: a
      summary hook that throws `new Error('hook_failed')`. The line with `event`
      `summary_job_failed` has `trace_id` = the trace of the `CONSUMER` span of the job; that span
      has the status `ERROR`.
    - `TC-R1-40-39 each scheduled run has its own trace`: `schedule: true`,
      `SUMMARY_COPY_INTERVAL_SECONDS` `1`; wait for 2 `CONSUMER` spans with
      `messaging.destination.name` `summary-copy` and `prb.job.name` `summary-copy`; each has no
      parent; the 2 trace IDs are different.
    - `TC-R1-40-46 the outbox and the migrations do not change`: in `withSpan`, insert the
      application `A-0001` with the R1-04 helper. The payload of the new `summary_outbox` row has
      exactly the 9 keys of the row. The columns are `id`, `application_id`, `version`, `payload`,
      `created_at`, `processed_at`. The definition of `summary_outbox_payload_check`
      (`pg_get_constraintdef`) has no `trace`. For the list of migration files: when the git
      reference `origin/main` is there, `git ls-tree -r --name-only origin/main --
packages/db/migrations` equals the list of the files of the working tree; in each case, no
      migration file name and no migration file text has `traceparent` or `trace_id`. (Guard
      test.)
    - `TC-R1-40-48 the summary copy has 1 span for each drive and no personal data`: the drives and
      the 3 applications of the row. The result entry of `drive_a` has `processed` `3`. 1
      `CONSUMER` span `C` with `prb.job.name` `summary-copy`. 2 child spans named
      `summary.copy.drive`, each with the parent `C.spanId`, with `prb.drive` `drive_a` and
      `drive_b`. The span of `drive_a` has `prb.summary.processed` `3`. At least 1 span with
      `db.system.name` `postgresql` has `C.traceId`. No span of the trace has `A-0001`, `A-0002`,
      `A-0003`, `C-0001`, `C-0002`, `Rahim Sk`, `RAHIM SK` or `রহিম শেখ` in its text.
  - `apps/worker/test/timing/telemetry-export.test.ts`:
    `TC-R1-40-15 the worker sends traces and metrics over OTLP HTTP`: the built entry with the
    receiver URL and `OTEL_METRIC_EXPORT_INTERVAL` `1000`. Result `{ pong: true }`; resource
    `service.name` `prb-worker`; a span of kind `CONSUMER` (OTLP kind `5`) with
    `messaging.destination.name` `system`; the metric `prb.worker.job.duration` with `prb.queue`
    `system` and `prb.job.result` `completed`.
- [ ] **Step 2: Run and see them fail.** `pnpm --filter worker exec vitest run test/config.test.ts test/telemetry-jobs.test.ts test/telemetry-summary.test.ts`;
      `pnpm turbo run build --filter=worker && pnpm --filter worker test:timing:ci`. Expected: no
      spans, no metric points, no `ConfigError`. TC-R1-40-46 passes (guard).
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-10 (worker), TC-R1-40-11 (worker), TC-R1-40-15, TC-R1-40-24, TC-R1-40-34, TC-R1-40-35, TC-R1-40-38, TC-R1-40-39, TC-R1-40-48, TC-R1-40-52; guard: TC-R1-40-46`
- [ ] **Step 4: Write the code.**
  - `config.ts`, `worker.ts` and `app.ts` (export the type) as in "Interfaces".
  - `worker.ts`: `TEMPLATE_OPTIONS` and `SUMMARY_TEMPLATE_OPTIONS` get
    `telemetry: { omitContext: true }` (planner decision P10). If the type refuses it, tell the
    lead agent and use this other way: the adapter option `bullmq({ rootProducers: true })`, with
    which `getMetadata` gives `''` in the context of a `CONSUMER` span.
  - `main.ts`: `startTelemetry(config.telemetry, { serviceName: 'prb-worker', logger:
createWorkerLogger(config) })` before `startWorker(config, { telemetry })`. `stop`:
    `worker.close()`, then `telemetry.shutdown()`, then `process.exit(0)`.
  - `packages/summary/src/jobs/copy.ts` `runSummaryCopy`: wrap the `run` function:

    ```ts
    run: (databases, ref, counts) =>
      withSpan('summary.copy.drive', { 'prb.drive': counts.drive }, async (span) => {
        try {
          await copyDrive(deps, databases, ref, counts);
        } finally {
          span?.setAttributes({
            'prb.summary.processed': counts.processed,
            'prb.summary.written': counts.written,
          });
        }
      }),
    ```

- [ ] **Step 5: Run and see them pass.** `pnpm --filter @prb/summary test`, `pnpm --filter worker test`,
      `pnpm turbo run build --filter=worker && pnpm --filter worker test:timing:ci`,
      `pnpm --filter @prb/repo-tests test`.
- [ ] **Step 6: Commit.** `feat(worker): job spans, job metric and summary copy spans (R1-40)`

## Task 9: The API (candidate group and admin group)

**Files:**

- Modify: `apps/api/src/config.ts`, `apps/api/src/main.ts`, `apps/api/src/app.factory.ts`,
  `apps/api/src/account/account.runtime.ts`, `apps/api/src/staff/staff.runtime.ts`,
  `apps/api/package.json` (dependency `@prb/telemetry`)
- Modify (tests): `apps/api/test/account-world.ts`, `apps/api/test/staff-world.ts`,
  `apps/api/test/profile-world.ts` (pass a handle), `apps/api/test/config.test.ts`,
  `apps/api/test/timing/main.test.ts`
- Create: `apps/api/test/telemetry/api-telemetry.test.ts`,
  `apps/api/test/telemetry/api-secrets.test.ts`, `apps/api/test/timing/telemetry-export.test.ts`

**Interfaces:**

- `ApiConfig` gets `telemetry: TelemetryConfig`. `loadApiConfig` adds
  `names.push(...namesOf(() => loadTelemetryConfig(env)))` as the last names in both branches.
- `CreateAppOptions` of `apps/api`: `telemetry?: Telemetry` and `signals?: boolean` (default
  `true`). `AccountAppOptions.telemetry?: Telemetry` and `StaffAppOptions.telemetry?: Telemetry`
  (`createApp` copies its option into them).
- `apps/api/test/account-world.ts`: `useAccountWorld` gets the option
  `telemetry?: { memory: TelemetryMemory }`. With it, `c()`, `m()` and `o()` each make their app
  with a memory handle on that memory: `prb-api-candidate`, `prb-api-admin`, `prb-otp`. The world
  shuts the handles down after each test. `world.memory` gives the memory.

- [ ] **Step 1: Write the failing tests.**
  - `apps/api/test/config.test.ts`: `TC-R1-40-10 (api)`: `variables` exactly
    `['PORT', 'OTEL_EXPORTER_OTLP_ENDPOINT']`.
  - `apps/api/test/timing/main.test.ts`: `TC-R1-40-11 (api) main.js stops on a bad endpoint`.
  - `apps/api/test/telemetry/api-telemetry.test.ts`:
    - `TC-R1-40-22 each line of a request has the trace of its SERVER span`: `401`; 1 `SERVER`
      span `S` with `http.route` `/candidate/v1/session`; each line whose `requestId` is the
      `x-request-id` has `trace_id` = `S.traceId` (also the line of `pino-http` with `res`); no
      other line has this `trace_id`.
    - `TC-R1-40-25 a 500 has no trace in the answer and the status ERROR in the span`: a test
      module with `GET /candidate/v1/test/boom`. `500`; body exactly
      `{ error: 'internal_error', requestId }`; no header `traceparent` and no header
      `traceresponse`; the line with `msg` `unhandled error` has the `trace_id` of the `SERVER`
      span; that span has the status `ERROR` and `http.response.status_code` `500`.
    - `TC-R1-40-49 the HTTP metric of the API counts by route template and status`: the 4 requests
      of the row with the masters helper of R1-12. For the service `prb-api-candidate`: count `1`
      for `/health` with `200`; count `2` for
      `/candidate/v1/masters/districts/:code/police-stations` with `200`; count `1` for
      `/candidate/v1/session` with `401`; each sum is more than `0`; each attribute key is one of
      `http.request.method`, `http.route`, `http.response.status_code`, `url.scheme`,
      `network.protocol.name`, `network.protocol.version`, `error.type`.
    - `TC-R1-40-50 a path with no route is not a metric attribute`: `404`; the point of the request
      has `http.response.status_code` `404` and no `http.route`; no attribute value of a point has
      `9876543210`.
    - `TC-R1-40-66 no telemetry route is open`: handles with the exporter `otlp` to
      `startOtlpReceiver()`. `GET /metrics` and `GET /v1/traces` on the candidate group, the admin
      group and the OTP service, with no cookie: each `404` with the body
      `{ error: 'not_found', requestId }`. (Guard test.)
    - `TC-R1-40-67 the audit rows are the same with and without telemetry`: run the login and the
      password change 2 times (a new world state each time, the same fake clock): (a) with no
      handle, (b) with memory handles. The new `audit_event` and `audit_change` rows are equal
      when the row ID, the time, the request ID and the hash chain columns are removed. No column
      name and no value has `trace`. (Guard test.)
  - `apps/api/test/telemetry/api-secrets.test.ts`:
    - `TC-R1-40-56 no database URL and no Redis password is in a span`: the candidate app with
      `REDIS_URL` `redis://:redis-pw-8841@<host>:<port>` of
      `startOwnRedis({ password: 'redis-pw-8841' })`. `200`; the text of no span contains the
      password of `prb_app` of the test world or `redis-pw-8841`; no span has the attribute
      `db.connection_string`.
    - `TC-R1-40-57 a pg span has the SQL text with parameters and no value`: the 3 requests of the
      row (profile helper of R1-12). At least 1 span with `db.system.name` `postgresql`; each
      such span has a `db.query.text`; none has the attribute `db.postgresql.values`; the text of
      no span contains `234123412346`, `2341 2341 2346` or `9876543210`.
    - `TC-R1-40-59 no TOTP secret, URI, code or recovery code is in a span`: the staff login and
      the enrolment with the R1-07 helpers. The text of no span contains the secret `S` or the
      URI `U`; `Hit(Z, text)` is false for each span; no span has a recovery code, with `-` or
      without.
  - `apps/api/test/timing/telemetry-export.test.ts` (the built entry as a child process):
    - `TC-R1-40-13 the candidate group sends traces and metrics over OTLP HTTP`: `200`; resource
      `service.name` `prb-api-candidate`; the `SERVER` span with `http.route`
      `/candidate/v1/session`; in the same trace at least 1 span with `db.system.name`
      `postgresql` and 1 with `db.system.name` `redis`; the metric
      `http.server.request.duration`.
    - `TC-R1-40-14 the admin group has the service name prb-api-admin`.
- [ ] **Step 2: Write `Hit` as a test helper** in `apps/api/test/telemetry/hit.ts`:
      `hit(value: string, text: string): boolean` (an occurrence where the character before and
      the character after are not in `[0-9A-Za-z]`), and `spanText(span)` (`JSON.stringify` of the
      attributes, the events, the links and the resource attributes). Add unit checks of `hit` in
      the first test of `api-secrets.test.ts` (`hit('482913', 'x 482913 y')` is true;
      `hit('482913', '14829130')` is false).
- [ ] **Step 3: Run and see them fail.** `pnpm --filter api exec vitest run test/config.test.ts test/telemetry`;
      `pnpm turbo run build --filter=api && pnpm --filter api test:timing:ci`. Expected: no spans
      and no points. TC-R1-40-66 and TC-R1-40-67 pass (guard).
- [ ] **Step 4: Commit.** `test(red): TC-R1-40-10 (api), TC-R1-40-11 (api), TC-R1-40-13, TC-R1-40-14, TC-R1-40-22, TC-R1-40-25, TC-R1-40-49, TC-R1-40-50, TC-R1-40-56, TC-R1-40-57, TC-R1-40-59; guard: TC-R1-40-66, TC-R1-40-67`
- [ ] **Step 5: Write the code.**
  - `config.ts` as in "Interfaces".
  - `app.factory.ts`: `app.use(httpTelemetry(telemetry))` directly after `app.set('trust proxy',
...)` and before `createHttpLogger`; the 2 runtime options; `signals` as in Task 7.
  - `account.runtime.ts`: `traceRedis(redis)` for the client of `REDIS_URL`; the queue gets
    `telemetry: options.telemetry?.bullmq()` when it is not `undefined`.
  - `staff.runtime.ts`: `traceRedis(redis)`.
  - `main.ts`: as Task 7, with
    `serviceName: config.apiGroup === 'admin' ? 'prb-api-admin' : 'prb-api-candidate'` and the
    logger base `{ group: config.apiGroup }`.
- [ ] **Step 6: Run and see them pass.** `pnpm --filter api test`,
      `pnpm turbo run build --filter=api && pnpm --filter api test:timing:ci`,
      `pnpm --filter portal typecheck` (the portal e2e setup uses `loadApiConfig` and `createApp`).
- [ ] **Step 7: Commit.** `feat(api): traces, metrics and trace fields in the 2 API groups (R1-40)`

## Task 10: A trace from a request to its job

**Files:**

- Create: `apps/api/test/telemetry/svc-world.ts` (test support),
  `apps/api/test/telemetry/job-trace.test.ts`
- Modify only if a test fails: the files of Task 3, Task 7, Task 8 or Task 9

**Interfaces:**

- `svc-world.ts`: `useSvcWorld(options?)` = `useAccountWorld({ telemetry: { memory }, realClock:
true, queueRedis: 'same' })` plus `startRealWorker` of `queue-redis-world.ts` (R1-39) with the
  option `telemetry` = a memory handle `prb-worker` on the same memory and a `LogCapture` for
  `L(W)`. It gives `spans()`, `points()`, `logs(service)` and `clear()`.

All tests of this task are integration tests of code that Task 3, Task 7, Task 8 and Task 9 made.
Write them first, run them, and commit them as `test(red)` with the list of the tests that fail and
the list of the guard tests. Repair each fault in the file of its task, with a `fix:` commit.

- [ ] **Step 1: Write the tests in `job-trace.test.ts`.**
  - `TC-R1-40-31 the job of an OTP request is in the trace of the request`: the `SERVER` span `S`;
    1 `PRODUCER` span `Q` with `messaging.destination.name` `notification`, `Q.traceId` =
    `S.traceId`, and a parent that is `S` or a span of the trace of `S`; 1 `CONSUMER` span `C` with
    `messaging.destination.name` `notification`, `C.traceId` = `S.traceId` and the parent
    `Q.spanId`; the lines of the worker for this job have `trace_id` = `S.traceId`.
  - `TC-R1-40-32 the trace context is outside the job data`: the worker is not started.
    `HGETALL P:notification:<jobId>`: `JSON.parse(data)` has exactly the keys `v` and `enc`, `v`
    is `1`; `decryptJobPayload` gives an object with exactly the 7 keys `templateCode`, `channel`,
    `recipient`, `variables`, `purpose`, `expiresAt`, `queuedAt`; a field other than `data`
    contains the text `00-<S.traceId>-<Q.spanId>-01`.
  - `TC-R1-40-33 the job of a password reset is in the trace of the API request`: `202`; the
    `CONSUMER` span has the trace of the `SERVER` span with `http.route`
    `/candidate/v1/password-reset/otp`, and its parent is the `PRODUCER` span.
  - `TC-R1-40-36 a retried job has 2 CONSUMER spans with the same parent`: the first send fails
    with a temporary error, `NOTIFY_BACKOFF_MS` `1000`. 2 `CONSUMER` spans with the trace of the
    request and the parent `Q.spanId`; the first has the status `ERROR`, the second `OK`;
    `prb.worker.job.duration` for `prb.queue` `notification` and `prb.job.name` `send` has the
    count `1` for `failed` and the count `1` for `completed`.
  - `TC-R1-40-37 2 requests at the same time keep their own traces`: `NOTIFY_CONCURRENCY` `20`. 2
    different traces `T1` and `T2`; the `CONSUMER` span of each job has the trace of its request;
    no line of the worker or of the OTP service with `trace_id` `T1` has the job ID or the
    `requestId` of `T2`, and the reverse.
  - `TC-R1-40-40 baggage does not go to the job or to the worker`: in a span of the `prb-otp`
    handle, with `propagation.setBaggage(...)` for `mobile` = `9876543210` in the active context,
    add 1 job with a notifier on a queue that has `telemetry: <prb-otp handle>.bullmq()`. No field
    of the job hash other than `data` has `9876543210` or `baggage`. A test template or a test
    adapter reads `propagation.getActiveBaggage()` in the worker: it is `undefined`. No attribute
    of the `CONSUMER` span has `9876543210`.
  - `TC-R1-40-55 no OTP code is in a span`: the OTP flow; `hit(C, spanText(span))` is false for
    each span; no span with `db.system.name` `redis` has the attribute `db.statement` or
    `db.query.text`.
  - `TC-R1-40-58 a trace context of the caller is not used`: `GET /health` on the candidate group
    and on the OTP service with the 3 headers of the row. For each: the `SERVER` span has no
    parent and a trace other than `4bf92f3577b34da6a3ce929d0e0e4736`; no span attribute has
    `9876543210` or `k=v`; the log lines of the request have the new trace.
- [ ] **Step 2: Run.** `pnpm --filter api exec vitest run test/telemetry/job-trace.test.ts`. Write
      down which tests fail and why.
- [ ] **Step 3: Commit.** `test(red): <the tests that fail>; guard: <the tests that pass>`
- [ ] **Step 4: Repair each fault** in the file of its task. Probable faults: the retry writes a
      new context text to the job (TC-R1-40-36: check `NO_PROPAGATION_KEY` in `getMetadata`); a
      listener runs outside the context (TC-R1-40-31: the lines of the worker).
- [ ] **Step 5: Run and see them pass.** `pnpm --filter api test`, `pnpm --filter worker test`,
      `pnpm --filter otp test`.
- [ ] **Step 6: Commit.** `fix(telemetry): <the fault>` for each repair, or no commit when no test
      failed.

## Task 11: No secret in a log line, a span or a metric

**Files:**

- Create: `apps/api/test/telemetry/no-secret-flows.ts` (test support: the flows),
  `apps/api/test/telemetry/no-secret-flows.test.ts`,
  `packages/repo-tests/src/telemetry-source.test.ts`
- Modify only if a test fails: the product file that writes the value

**Interfaces:**

- `no-secret-flows.ts`: `runFlows(svc): Promise<FlowValues>` runs the 5 flows of TC-R1-40-60 with
  the helpers of `account-flows.ts`, `staff-world.ts`, `staff-totp.ts` and `profile-world.ts`, and
  returns each secret value with its kind: `{ kind: 'otp code' | 'password' | 'totp secret' |
'otpauth uri' | 'totp code' | 'recovery code' | 'aadhaar number' | 'session cookie' | 'pending
cookie' | 'verification token' | 'registration id'; value: string }[]`.
  `runFailurePaths(svc, values)` runs the paths of TC-R1-40-63. `captureAll(svc): Promise<string>`
  gives the text `X`: all log lines of the 4 services, the captured writes of `process.stdout` and
  `process.stderr`, `spanText` of each span and `JSON.stringify` of each metric point.
- The passwords `PW1`, `PW2`, `SPW` of the test-case file are fixed texts there. Use
  `testPassword(...)` of `@prb/testing` for them, as the other tests of `apps/api` do (no password
  text in the repository). `AAD` `234123412346` is the valid test number of R1-12.

- [ ] **Step 1: Write the tests in `no-secret-flows.test.ts`** (`useSvcWorld()`; the test clock for
      the TOTP step as the R1-07 tests do it).
  - `TC-R1-40-61 the search finds a canary in each log stream and in a span`: 1 line `{ event:
'canary', note: 'canary-5531' }` with the logger of each of the 4 services, and the attribute
    `prb.test.canary` = `canary-5531` on 1 span. The search finds `canary-5531` 5 times. `X` has at
    least 1 log line with `group` `candidate`, `group` `admin`, `service` `otp`, `service`
    `worker`, and at least 1 span of each `service.name` `prb-api-candidate`, `prb-api-admin`,
    `prb-otp`, `prb-worker`. (The canary attribute is set in the test only. TC-R1-40-65 (c) reads
    product files only.)
  - `TC-R1-40-60 no OTP, password, TOTP value, recovery code or Aadhaar number is in an output`:
    `LOG_LEVEL` `info`. Each flow step gives its success status. For each value (each recovery
    code also without `-` and in lower case; `AADS` too): `hit(v, X)` is false. The message of a
    failed check is `<kind> found in the output`, never the value.
  - `TC-R1-40-62 no session cookie, pending cookie, verification token or registration ID is in an
output`.
  - `TC-R1-40-63 the failure paths write no value`: each status and code of the row; `hit` is false
    for `000000`, `666666`, the wrong password, `Z1`, `R1`, `234123412347`, `2341 2341 2347`; each
    log line of `X` parses as JSON.
  - `TC-R1-40-64 the same result with LOG_LEVEL debug`.
  - `TC-R1-40-53 no personal data is in a metric attribute`: after the flows with
    `X-Forwarded-For` `203.0.113.9`: no attribute value of a point contains `9876543210`,
    `rahim.sk@example.in`, `203.0.113.9`, `রহিম শেখ`, the candidate ID or the staff e-mail; no
    attribute key is `client.address`, `user_agent.original`, `url.full`, `url.query`,
    `enduser.id` or `http.client_ip`.
- [ ] **Step 2: Write the tests in `packages/repo-tests/src/telemetry-source.test.ts`.**
  - `TC-R1-40-65 the source has 1 pino call, no console call and no secret attribute key`: read
    the `*.ts` files of `apps/api/src`, `apps/otp/src`, `apps/worker/src` and `packages/*/src`,
    without test files (`*.test.ts`, a folder `test`), `packages/repo-tests`, `packages/testing`
    and `packages/ui`. (a) only `packages/http/src/logger.ts` has `pino(`. (b) no file has
    `console.log(`, `console.info(`, `console.warn(`, `console.error(` or `console.debug(`. (c) no
    text in quotes that is the first argument of `setAttribute(`, or a key of the object of
    `setAttributes(`, or a key of an `attributes: {` object, contains (any case) `password`, `otp`,
    `secret`, `token`, `aadhaar`, `recovery`, `cookie` or `authorization`. (d) no file has
    `enhancedDatabaseReporting: true`. (e) no file has `headersToSpanAttributes`.
  - `TC-R1-40-65 (checks) the patterns find each kind of problem`: fixture texts with 1 problem
    of each kind.
  - `TC-R1-40-95 the flow test file has the test case IDs`: the text of
    `apps/api/test/telemetry/no-secret-flows.test.ts` has `TC-R1-40-53`, `TC-R1-40-60`,
    `TC-R1-40-61`, `TC-R1-40-62`, `TC-R1-40-63` and `TC-R1-40-64`, and no `.skip` and no `.todo`.
- [ ] **Step 3: Run.** `pnpm --filter api exec vitest run test/telemetry/no-secret-flows.test.ts`
      and `pnpm --filter @prb/repo-tests exec vitest run src/telemetry-source.test.ts`. These are
      tests of the code of Task 3 to Task 9. Write down which tests fail. A test that fails here
      found a leak: do not change the test.
- [ ] **Step 4: Commit.** `test(red): <the tests that fail>; guard: <the tests that pass>`
- [ ] **Step 5: Repair each leak** in the product file that writes the value (remove the field or
      give it a redacted key). Do not add a value filter to the logger. If the leak is the message
      of an error (`err.message` in the line `unhandled error`, open point O7), stop and tell the
      lead agent.
- [ ] **Step 6: Run and see them pass.** `pnpm --filter api test`,
      `pnpm --filter @prb/repo-tests test`.
- [ ] **Step 7: Commit.** `fix: <the leak>` for each repair, or no commit when no test failed.

## Task 12: Docs

**Files:**

- Modify: `README.md`, `.env.example`, `packages/repo-tests/src/env-example.test.ts`

- [ ] **Step 1: Write the failing test in `env-example.test.ts`.**
      `TC-R1-40-90 the README and .env.example name the telemetry settings`: the README has a
      section `## Telemetry`. It has a table row that starts with `` | `OTEL_EXPORTER_OTLP_ENDPOINT` ``
      (with `http://`, `https://`, `/v1/traces` and `/v1/metrics`), a row for
      `` `TELEMETRY_EXPORTER` `` (with `otlp`, `console`, `none`) and a row for
      `` `OTEL_METRIC_EXPORT_INTERVAL` `` (with `1000 to 300000` and `Default 60000`). The section
      names `prb-api-candidate`, `prb-api-admin`, `prb-otp`, `prb-worker`, `trace_id`, `span_id`,
      `http.server.request.duration` and `prb.worker.job.duration`. `.env.example` has exactly 1
      line that starts with each of `# OTEL_EXPORTER_OTLP_ENDPOINT=`, `# TELEMETRY_EXPORTER=`,
      `# OTEL_METRIC_EXPORT_INTERVAL=60000`; `parseEnv` gives none of the 3 keys;
      `loadTelemetryConfig(parsed).exporter` is `'none'`.
- [ ] **Step 2: Run and see it fail.** `pnpm --filter @prb/repo-tests exec vitest run src/env-example.test.ts`.
      Add `@prb/telemetry` `workspace:*` to the dev dependencies of `@prb/repo-tests`
      (TC-R1-06-127).
- [ ] **Step 3: Commit.** `test(red): TC-R1-40-90`
- [ ] **Step 4: Write the docs.**
  - `README.md`, new section `## Telemetry` before `## Database operations (runbook)`: the 3
    settings with their rules; the 4 service names; the log fields; the 2 metrics with their
    attributes; the attribute lists of planner decision P4; "A request starts a new trace. The
    headers `traceparent`, `tracestate` and `baggage` of a caller are not used."; "A job carries
    the trace context in its options, not in its data."; "With no endpoint the service runs and
    sends nothing. In production it writes 1 warn line `telemetry_disabled`."; "A collector that is
    down does not stop a service. Spans are lost after the buffer is full."; "`console` writes the
    spans to the standard error and is for development only."; "The 2 web apps send no telemetry
    yet."; the rule for developers: an attribute key is a fixed text, an attribute value is never
    a value of a request body, a row or a job.
  - `README.md` `## Settings`: a sentence with a link to the new section. Add `@prb/telemetry` to
    `## Layout`.
  - Runbook, new point 17: "**Telemetry (R1-40).** Give `OTEL_EXPORTER_OTLP_ENDPOINT` to the API
    groups, the OTP service and the worker. The endpoint is a collector in the private network.
    Do not put a user name or a password in the URL. Check after a deployment that each of the 4
    service names sends spans."
  - `.env.example`, at the end: a comment block with the 3 comment lines.
- [ ] **Step 5: Run and see it pass.** `pnpm --filter @prb/repo-tests test`, `pnpm format:check`.
- [ ] **Step 6: Commit.** `docs: telemetry settings in the README, the runbook and .env.example (R1-40)`

## After the last task

- [ ] Run `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`, and the 3
      `test:timing:ci` scripts after a build.
- [ ] Check with `Grep` that each ID from `TC-R1-40-01` to `TC-R1-40-67`, except `TC-R1-40-47`, is
      in a test name.
- [ ] Coverage of `packages/telemetry`, `packages/http`, `apps/api`, `apps/otp` and `apps/worker`
      is 80 % or more. `main.ts` is out of the coverage, as today.
- [ ] `pnpm audit --prod --audit-level high` passes with the new dependencies.

## Test case map

| Task | Test cases                                                                          |
| ---- | ----------------------------------------------------------------------------------- |
| 1    | TC-R1-40-01, -02, -03, -04 (settings), -05, -06, -07, -08, -09                      |
| 2    | TC-R1-40-04 (start), -41, -42, -43, -44, -45, -94 (planner)                         |
| 3    | TC-R1-40-91 (planner)                                                               |
| 4    | TC-R1-40-92 (planner)                                                               |
| 5    | TC-R1-40-19, -20, -21, -26, -28, -29, -30                                           |
| 6    | TC-R1-40-93 (planner)                                                               |
| 7    | TC-R1-40-10 (otp), -11 (otp), -12, -16, -17, -18, -23, -27, -51, -54                |
| 8    | TC-R1-40-10 (worker), -11 (worker), -15, -24, -34, -35, -38, -39, -46, -48, -52     |
| 9    | TC-R1-40-10 (api), -11 (api), -13, -14, -22, -25, -49, -50, -56, -57, -59, -66, -67 |
| 10   | TC-R1-40-31, -32, -33, -36, -37, -40, -55, -58                                      |
| 11   | TC-R1-40-53, -60, -61, -62, -63, -64, -65, -95 (planner)                            |
| 12   | TC-R1-40-90 (planner)                                                               |
| none | TC-R1-40-47 (deferred, see below)                                                   |

## Open questions for the owner

1. **The 2 Next.js apps (O1).** Options: (a) a second item for `apps/portal` and `apps/console`,
   with its own test cases; (b) do them in this item later, before the row is `done`.
   Recommendation: (a), and the row R1-40 says "API, worker and OTP service".
2. **The setting names (O2).** This plan uses `OTEL_EXPORTER_OTLP_ENDPOINT`, `TELEMETRY_EXPORTER`
   and `OTEL_METRIC_EXPORT_INTERVAL`. The OTLP exporter libraries can also read other
   `OTEL_EXPORTER_OTLP_*` variables themselves (for example `OTEL_EXPORTER_OTLP_HEADERS`, which
   can hold a token). `@prb/telemetry` does not check them. Options: (a) keep the 3 names and say
   in the README that the other standard variables are not supported; (b) also check
   `OTEL_EXPORTER_OTLP_HEADERS` (a secret from the secret manager) when the chosen cloud needs a
   token. Recommendation: (a) now, (b) with the deployment item.
3. **A trace context of the caller (O3).** Each request starts a new trace. Options: (a) keep it;
   (b) accept `traceparent` from a trusted caller (the Next.js servers) with a shared secret or a
   network rule. Recommendation: (a) now; decide (b) with the item of question 1.
4. **The console exporter (O4).** It writes to the standard error and is refused in production.
   Recommendation: keep it.
5. **The key `code` (O5).** The loggers do not hide the key `code` (it is the error code). The
   flow tests search the values. Recommendation: keep it.
6. **Error messages (O7).** No span holds an error message. The log line `unhandled error` of
   `SafeErrorFilter` still writes `err.message`. Options: (a) keep the log line; (b) write only the
   error name and code. Recommendation: (a) in this item; a new item for (b), because it changes
   the diagnosis of each service.
7. **Client spans (planner decision P2).** Options: (a) explicit PostgreSQL and Redis client
   spans, as planned; (b) no client spans in this item: remove Task 4, and change TC-R1-40-12,
   TC-R1-40-13 and TC-R1-40-48. Recommendation: (a). It is small and the SQL text has no value.
8. **The place of the flow tests (planner decision P7).** The lead scope says "a repo test in
   `packages/repo-tests`". The flows need the test worlds of `apps/api/test`. Options: (a) the
   flow tests in `apps/api/test/telemetry`, and the static check in `packages/repo-tests`, as
   planned; (b) move the test worlds to a shared package first. Recommendation: (a).
9. **Sampling and the health check spans (O8).** Each request is sampled, also `GET /health`.
   Options: (a) keep it until the load test; (b) a sample rate setting now; (c) no span for
   `GET /health`. Recommendation: (a). The load test of §11.3 gives the numbers for (b).
10. **The stop of the API and the OTP service (planner decision P9).** After this item they end
    with exit code `0` on `SIGTERM`, after the flush of the telemetry (5 s at most).
    Recommendation: accept the change.
11. **`url.path` (planner decision P4).** A server span has `url.path` only for a route with no
    parameter, because a path parameter can be an ID. Recommendation: accept.
12. **CI time.** This item adds many integration tests and 3 files of child process tests. The
    `test` job is near its limit of 45 min. No task changes `ci.yml`. Follow-up for the lead
    agent: split the `test` job before or with this pull request.
13. **Telemetry off (O9) and the kept IDs.** With the exporter `none`, no log line has a trace
    field. The planner used the kept IDs TC-R1-40-90 to TC-R1-40-95. Recommendation: accept both.

## Design conflicts / deferred

1. **TC-R1-40-47, design §6.4 and §17.1 (the link from a request to the outbox copy).** Decision
   of the design: a business event is an outbox row in PostgreSQL, and each app sends traces. The
   problem: `summary_outbox` has no column for a trace carrier, and
   `summary_outbox_payload_check` refuses an extra payload key. The link needs a migration, and
   this session has none. Proposal: a later item adds a nullable column (for example
   `trace_carrier jsonb`) to `summary_outbox`, the trigger does not fill it, the API sets it with
   `injectTraceCarrier()`, and the copy job reads it with `withTraceCarrier` or as a span link.
   That item owns TC-R1-40-47. This plan gives the 2 helpers and their tests (TC-R1-40-41 to
   TC-R1-40-45) and the guard TC-R1-40-46.
2. **Design §17.1 "Each app sends traces and metrics".** The 2 Next.js apps are not in this plan
   (lead agent decision for this session, open question 1). After this plan the item R1-40 does
   not meet the full sentence of the design. Proposal: the owner splits the roadmap row, or keeps
   R1-40 open until the web apps have their telemetry.
