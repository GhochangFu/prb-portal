# WBPRB recruitment portal

The new recruitment portal of the West Bengal Police Recruitment Board: one candidate portal and
one candidate account for all drives, a separate PostgreSQL database for each drive, and an admin
console.

- Design: [docs/superpowers/specs/2026-12-05-prb-portal-design.md](docs/superpowers/specs/2026-12-05-prb-portal-design.md)
- Animated data-flow document: [docs/flow/prb-data-flow.html](docs/flow/prb-data-flow.html)
- Roadmap and item states: [ROADMAP.md](ROADMAP.md)
- Build plan: [docs/superpowers/plans/2026-12-05-release-1-build-plan.md](docs/superpowers/plans/2026-12-05-release-1-build-plan.md)
- How an item is delivered: [docs/process/delivery.md](docs/process/delivery.md)
- Discovery of the legacy system: [docs/discovery/00-summary.md](docs/discovery/00-summary.md)

## Prerequisites

- Node.js 24 (`.nvmrc`) and pnpm 11 (`corepack enable`)
- Docker (development stack and integration tests)

## Layout

| Path                        | Content                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`                  | NestJS API. One code base, 2 deployment groups: `API_GROUP=candidate` or `admin`.                                                                                               |
| `apps/otp`                  | NestJS OTP service: the 2 OTP routes (request and verify). Redis, and 1 read-only login to the directory.                                                                       |
| `apps/worker`               | BullMQ worker for the queue jobs.                                                                                                                                               |
| `apps/recorder`             | The process that records a sent configuration draft (R1-108). Only PostgreSQL, with the login `prb_recorder`; no port, no Redis.                                                |
| `apps/portal`               | Next.js candidate portal.                                                                                                                                                       |
| `apps/console`              | Next.js admin console.                                                                                                                                                          |
| `apps/ui-gallery`           | Next.js gallery of the `@prb/ui` components. Only for the browser tests; it has no image.                                                                                       |
| `packages/config`           | `loadConfig()`: typed and validated settings.                                                                                                                                   |
| `packages/db`               | `@prb/db`: roles, migrations, drive databases, drive connections, flat views, and the migration tool.                                                                           |
| `packages/summary`          | `@prb/summary`: the candidate summary jobs (copy, statistics, rebuild).                                                                                                         |
| `packages/notify`           | `@prb/notify`: OTP and notifications (limits in Redis, queue, adapters, `notification_log`).                                                                                    |
| `packages/rules`            | `@prb/rules`: the rule engine of a drive configuration (browser and server).                                                                                                    |
| `packages/drives`           | `@prb/drives`: the loader, the compare and the test candidate runner of a drive configuration file (browser and server).                                                        |
| `packages/drive-config`     | `@prb/drive-config`: the command `drive-config` (`check`, `record`, `open-points`), the read functions, the publish of the versions, the configuration drafts and the recorder. |
| `packages/http`             | `@prb/http`: the logger (with redaction) and the error filter of `apps/api` and `apps/otp`.                                                                                     |
| `packages/telemetry`        | `@prb/telemetry`: the traces and metrics of the services (OpenTelemetry, see "Telemetry").                                                                                      |
| `packages/accounts`         | `@prb/accounts`: the rules of the candidate accounts and the Argon2id password hash.                                                                                            |
| `packages/duplicates`       | `@prb/duplicates`: the duplicate check (the match rule, the store of the 3 duplicate tables, the worker step and job).                                                          |
| `packages/holds`            | `@prb/holds`: the held applications (R1-68): the rule "the first complete application stays valid", its store, the worker step and job.                                         |
| `packages/contact-requests` | `@prb/contact-requests`: the staff change of lost contact details (R1-105): the time rules, the body parser, the masks, the store.                                              |
| `packages/bot-check`        | `@prb/bot-check`: the own proof-of-work bot check (no third-party CAPTCHA).                                                                                                     |
| `packages/ui`               | `@prb/ui`: tokens, self-hosted fonts, portal and console shells, components. See `packages/ui/README.md`.                                                                       |
| `packages/testing`          | `startPostgres()`, `startRedis()` for integration tests.                                                                                                                        |
| `packages/repo-tests`       | Checks of the repository files, the images and the dev stack.                                                                                                                   |
| `infra/dev`                 | Local development stack (Docker Compose).                                                                                                                                       |
| `infra/test-server`         | The portal on 1 AWS test server (Docker Compose), with its steps. Not for production.                                                                                           |
| `drives/`                   | The drive configuration files, their test candidates and runner reports, and the open point list (see "Drive configuration").                                                   |

## Commands

| Command                                                                          | Use                                                                                                        |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm install`                                                                   | Install the dependencies.                                                                                  |
| `pnpm build`                                                                     | Build all packages and apps.                                                                               |
| `pnpm lint`                                                                      | ESLint.                                                                                                    |
| `pnpm typecheck`                                                                 | TypeScript checks.                                                                                         |
| `pnpm test`                                                                      | Unit and integration tests (Docker, or the `TEST_*_URL` below).                                            |
| `pnpm format:check`                                                              | Check the formatting.                                                                                      |
| `pnpm --filter @prb/db cli bootstrap`                                            | Make the 7 roles and `prb_central`. Needs a superuser URL.                                                 |
| `pnpm --filter @prb/db migrate`                                                  | Migrate the central database, then each drive database. Exit code 1 names the failed database (runbook 2). |
| `pnpm --filter @prb/db cli create-drive <code>`                                  | Make a drive database. `--host` and `--port` for another server.                                           |
| `pnpm --filter @prb/staff cli create-super-admin --email <email> --name <name>`  | Make the first super admin (after `migrate`). Shows the first password 1 time (runbook 12).                |
| `pnpm --filter @prb/staff cli reset-super-admin-2fa --email <email>`             | Break glass: remove the 2FA and clear the login limit of an active super admin (runbook 12).               |
| `pnpm --filter portal test:e2e`                                                  | Browser test of the portal (after `pnpm build`). Also `console` and `ui-gallery`.                          |
| `pnpm --filter @prb/rules test:browser`                                          | The rule engine vectors in headless Chromium (2 time zones).                                               |
| `pnpm --filter @prb/drive-config cli check <file>`                               | Run the test candidates of a configuration file. No database. Exit code 0, 1 or 2.                         |
| `pnpm --filter @prb/drive-config cli record <file> --actor <id> --reason <text>` | Make the drive database if necessary, and record the version and its test candidate file (runbook 9).      |
| `pnpm --filter @prb/drive-config cli open-points`                                | Print the open points for the owner, with the test candidates that differ from the legacy result.          |
| `pnpm --filter @prb/drives test:browser`                                         | The runner on the 4 acceptance drives in headless Chromium; compares with the committed reports.           |
| `pnpm --filter @prb/drives candidates:write`                                     | Write `drives/*/v1.candidates.json` and `drives/*/v1.report.json` again from the acceptance tables.        |
| `pnpm --filter ui-gallery dev`                                                   | The component gallery on port 3103. One page for each fixture.                                             |
| `node packages/ui/scripts/generate-tokens.mjs`                                   | Write `packages/ui/src/styles/tokens.css` again from `docs/design-system/tokens.json` (after the build).   |
| `pnpm --filter @prb/repo-tests test:images`                                      | Checks of the images (after `docker build`, see `IMAGES`).                                                 |
| `pnpm --filter @prb/repo-tests test:dev-stack`                                   | Starts the dev stack and checks it, then stops it.                                                         |

The 3 `@prb/db` commands and the 3 `@prb/drive-config cli` commands need `pnpm build` first. When `migrate` fails on the central database,
the output names no drive. Run `cli bootstrap` on each server that holds a drive
database, before `create-drive --host` on that server (runbook 4).

The integration tests use real PostgreSQL 18 and Redis 7. Without settings, they start containers
with Testcontainers (Docker must run). To use servers that already run, set `TEST_POSTGRES_URL`
and `TEST_REDIS_URL` (the CI does this).

`pnpm test:ci` runs at most 4 package tasks at the same time (`turbo run test:ci --concurrency=4`,
owner decision of 2026-12-08). In CI the `test` job runs in 10 parallel jobs, each with its own
PostgreSQL and Redis: `test (audit)`, `test (db)` and `test (apps)` for the packages,
`test (api-1)`, `test (api-2)` and `test (api-3)` for the API suite, and `test (e2e-pages)`,
`test (e2e-portal-1)`, `test (e2e-portal-2)` and `test (e2e-console)` for the browser tests. A job of
the packages runs `pnpm test:ci` with a filter of package names (for example
`pnpm test:ci --filter=@prb/audit`);
`test (apps)` takes each package that the other jobs do not name. The packages of 1 job share its
PostgreSQL and Redis; with all packages in parallel, the database tests came near their 60 s limit.

The API suite runs in 3 parts (`pnpm --filter api test:ci:part --shard=1/3`). Vitest puts each test
file into 1 part, so a new test file needs no change of the workflow. A part does not have the full
coverage and checks no coverage limit. The job `test-merge` merges the reports of the 3 parts
(`packages/repo-tests/src/merge-parts.ts`). It fails when a part is missing, when a test file did not
run exactly 1 time, when the merged coverage is below a limit of `apps/api/vitest.config.ts`, or when
a `test` job failed or stopped. `pnpm --filter api test` runs the whole suite with its limits.

The browser tests run in 4 parts, and each test runs in exactly 1 part:

- `test (e2e-pages)`: the tests that need no Docker (the Playwright project `chromium` of each app,
  and the browser tests of `@prb/rules` and `@prb/drives`).
- `test (e2e-portal-1)` and `test (e2e-portal-2)`: the portal tests that start containers, in 2
  Playwright shards (`--shard=1/2` and `--shard=2/2`). Playwright puts whole test files into a shard.
- `test (e2e-console)`: the console tests that start containers.

A container that starts or stops changes the network of the runner, and Chromium then stops its open
requests (`net::ERR_NETWORK_CHANGED`). So the tests of 2 of these parts never run on 1 runner.

A pull request has 24 checks: the 10 `test` jobs, `test-merge`, the 6 `build` jobs, `format`,
`secret-scan`, `sast`, `lint`, `typecheck`, `dependency-scan` and `dev-stack`.

The artifact `test-reports-<part>` of a run (for example `test-reports-e2e-portal-1`) keeps the page
snapshot (`error-context.md`) of each failed
browser test and, for the session warning tests of the console, the calls and page loads
(`page-events.txt`).

## Run locally

1. Start the development stack: PostgreSQL 18 (port 5432), Redis 7 (6379), S3 storage (SeaweedFS, 9000, buckets `prb-dev` and `prb-audit-dev`) and Mailpit
   (SMTP 1025, web 8025). Each port is on `127.0.0.1` only.

   ```sh
   docker compose -f infra/dev/docker-compose.yml up -d --wait
   ```

2. Copy the settings. `.env.example` has fake values only. Git ignores `.env`. The candidate group
   needs an Aadhaar key (see [Aadhaar keys](#aadhaar-keys)): make a new key for your `.env` only.

   ```sh
   cp .env.example .env
   echo "AADHAAR_ENC_KEYS=k1:$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))")" >> .env
   echo "AADHAAR_ENC_ACTIVE_KEY_ID=k1" >> .env
   ```

3. Make the roles and the databases. This makes the roles `prb_owner`, `prb_migrator`, `prb_app`,
   `prb_admin` (the login of the admin group of the API), `prb_read`, `prb_otp_dir` (the login of the OTP service to the recipient directory) and `prb_recorder` (the login of the recorder), and the databases `prb_central` and `prb_drive_dev`. A developer with an old
   volume runs `docker compose -f infra/dev/docker-compose.yml down --volumes` first. A developer with an
   old `.env` adds `PRB_RECORDER_PASSWORD` from `.env.example` and runs `cli bootstrap` again before
   `migrate`.

   ```sh
   pnpm install && pnpm build
   pnpm --filter @prb/db cli bootstrap
   pnpm --filter @prb/db migrate
   pnpm --filter @prb/db cli create-drive dev
   ```

   For the admin group, make the first super admin 1 time. The output shows the first password 1
   time (runbook 12).

   ```sh
   pnpm --filter @prb/staff cli create-super-admin --email sa1@prb.example.test --name "Dev Admin"
   ```

4. Start the API (group `candidate`; the admin group is below) and check it.

   ```sh
   pnpm --filter api dev
   curl -s localhost:3000/health
   ```

   Expected: `{"status":"ok","group":"candidate","checks":{"postgres":"up","redis":"up","queueRedis":"up"}}`.
   `queueRedis` is the Redis of `REDIS_QUEUE_URL` (R1-39). The admin group adds no job, so its
   body has no `queueRedis`. The worker has no health endpoint.

   Start the OTP service (port `OTP_PORT`) and check it:

   ```sh
   pnpm --filter otp dev
   curl -s localhost:3100/health
   ```

   Expected: `{"status":"ok","service":"otp","checks":{"redis":"up","queueRedis":"up"}}`. The status
   is `503` when one of the 2 checks is `down`.

   Start the worker. It sends the OTP of each SMS and each email. `dev:sms-log` is the worker with
   1 change: each SMS goes to a file, so you can read the OTP of a mobile number (the fake adapter
   keeps an SMS in memory only). The worker prints the name of the file at start (default
   `prb-dev-sms.log` in the temporary folder of the system; set `SMS_LOG_FILE` for another file).
   The script refuses a `NODE_ENV` that is not `development` and an `SMS_ADAPTER` that is not
   `fake`. The emails go to Mailpit: open `http://127.0.0.1:8025`.

   ```sh
   pnpm --filter worker dev:sms-log
   ```

   **File uploads (R1-15).** The candidate group and the worker read the first 10 settings. `.env.example`
   has the values of the dev stack; the 2 keys there are fake.

   | Variable                     | Default                                             | Values                                                                                                                      |
   | ---------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
   | `FILES_S3_BUCKET`            | none (required)                                     | The bucket of the files. Dev stack: `prb-dev`.                                                                              |
   | `FILES_S3_ENDPOINT`          | not set: AWS S3                                     | The origin of the store for the API and the worker (no path). Dev: `http://localhost:9000`.                                 |
   | `FILES_S3_PUBLIC_ENDPOINT`   | none (required)                                     | The origin of the store that the browser uses (the signed links). Dev: `http://localhost:9000`.                             |
   | `FILES_S3_REGION`            | none (required)                                     | The region of the bucket.                                                                                                   |
   | `FILES_S3_ACCESS_KEY_ID`     | not set: the default credentials of the SDK         | Set it with `FILES_S3_SECRET_ACCESS_KEY` (both or none).                                                                    |
   | `FILES_S3_SECRET_ACCESS_KEY` | not set: the default credentials of the SDK         | Set it with `FILES_S3_ACCESS_KEY_ID` (both or none).                                                                        |
   | `UPLOAD_LINK_TTL_SECONDS`    | `300`                                               | 1 to 900. Seconds that an upload link works.                                                                                |
   | `READ_LINK_TTL_SECONDS`      | `60`                                                | 1 to 300. Seconds that a read link (the preview of a file) works.                                                           |
   | `UPLOAD_CONFIRM_TTL_SECONDS` | `1800`                                              | 60 to 86400. Seconds after the link in which the browser can confirm the upload.                                            |
   | `UPLOAD_LINKS_PER_HOUR`      | `60`                                                | 1 to 1000. Upload links for 1 candidate and 1 drive in 1 hour.                                                              |
   | `FILES_SCAN`                 | `off` in development and test; else none (required) | `off` or `required`. Admin group only. `required`: staff open a file of a candidate only after a clean virus scan (R1-173). |

   The candidate group reads the settings at the first file request. The admin group reads the same
   settings at the first file link of the helpdesk search (R1-25). For this link, its storage login
   needs `s3:GetObject` and, with `FILES_SCAN=required`, also `s3:GetObjectTagging` and
   `s3:GetObjectVersion`. A missing or bad setting
   gives `503` `storage_unavailable` and 1 log line with the names of the settings, never a value.
   The worker makes the print copies of the photo and the signature (queue `file-print`; the sweep
   `file-print-sweep` adds a job for each checked file with no copy every 60 s). Without
   `FILES_S3_BUCKET` the worker logs `file_print_worker_disabled` and makes no copy. The portal
   needs `FILES_S3_PUBLIC_ENDPOINT` too (its Content-Security-Policy allows that origin, and the
   link of the official PDF goes only to it); see the
   `apps/portal/.env.local` lines below.

   The development store has no login: it accepts each key, and an object can be read with no
   signature. This is for development only. `s3-init` sets the CORS of `prb-dev` at each start: PUT
   and GET from `http://localhost:3101` (the portal) and `http://localhost:3102` (the console, the upload
   of an official PDF) only. The store of production needs its own keys, a private
   bucket, default encryption and CORS for the portal origin and the console origin only (R1-32).

   A row of `application_file` with `print_state` `failed`: repair the cause, then set `print_state`
   to `none` with a named SQL login; the sweep queues it. When the old job
   `print-<drive code>-<file id>` is in the failed set of the queue `file-print`, the sweep retries
   that job with all its attempts (BullMQ keeps 1 job for each job ID, so an add does nothing). A
   job that fails on its last attempt sets `print_state` `failed` (code `internal_error` for an
   error that is not a print error). The codes `unreadable`, `checksum_mismatch`, `print_too_large`
   and `file_missing` cannot succeed on a retry: the first attempt sets `failed` and the job stops
   (no 5 tries), so repair the stored file first. When the row cannot be changed, the worker logs
   `print_copy_not_marked` and the row stays `none` for the sweep.

   The portal server reads its settings from `apps/portal`, not from the root `.env`. The profile
   pages need `CANDIDATE_API_URL`, the origin of the candidate group (see
   [The profile screens of the portal](#the-profile-screens-of-the-portal)). `dev:origin` also
   needs `OTP_URL`, the origin of the OTP service:

   ```sh
   echo "CANDIDATE_API_URL=http://localhost:3000" > apps/portal/.env.local
   echo "OTP_URL=http://localhost:3100" >> apps/portal/.env.local
   echo "FILES_S3_PUBLIC_ENDPOINT=http://localhost:9000" >> apps/portal/.env.local
   pnpm --filter portal dev:origin
   ```

   Then open `http://localhost:3101`. The pages call `/candidate/v1/` on their own origin, so
   `pnpm --filter portal dev` alone cannot sign up or log in. `dev:origin` starts a proxy of 1 origin
   on port 3101 and `next dev` on port 3110: the proxy sends each path that starts with
   `/candidate/v1/otp/` to `OTP_URL`, each other path that starts with `/candidate/v1/` to
   `CANDIDATE_API_URL`, and each other path to `next dev`. `PORTAL_ORIGIN` of the candidate group
   and of the OTP service must be `http://localhost:3101` (the value of `.env.example`). The proxy
   also forwards the web socket of `next dev`.

   The admin console needs the admin group of the API and `ADMIN_API_URL`, the origin of the
   admin group (see [The admin console](#the-admin-console)). Start the admin group on a second
   port. The values of the environment have priority over the values of `.env`:

   ```sh
   API_GROUP=admin PORT=3001 \
     CENTRAL_DATABASE_URL=postgres://prb_admin:prb_admin_dev_only@127.0.0.1:5432/prb_central \
     pnpm --filter api dev
   ADMIN_API_URL=http://localhost:3001 pnpm --filter console dev:origin
   ```

   Then open `http://localhost:3102`. `dev:origin` starts a proxy of 1 origin on port 3102 and
   `next dev` on port 3106: the proxy sends each path that starts with `/admin/v1/` to
   `ADMIN_API_URL`, and each other path to `next dev`. It reads `ADMIN_API_URL` only from the
   environment, not from a file. `CONSOLE_ORIGIN` of the admin group must be
   `http://localhost:3102` (the value of `.env.example`).

   The recorder records a configuration draft that a super admin sent (R1-108, see
   [The recorder](#the-recorder)). It reads its settings from `apps/recorder/.env`, not from the root
   `.env`: it does not start when `MIGRATION_DATABASE_URL` is there.

   ```sh
   cat > apps/recorder/.env <<'END'
   NODE_ENV=development
   LOG_LEVEL=info
   RECORDER_DATABASE_URL=postgres://prb_recorder:fake-dev-recorder-password@127.0.0.1:5432/prb_central
   RECORDER_RESERVED_DRIVE_CODES=
   END
   pnpm --filter recorder dev
   ```

   With no reserved drive code it writes 1 warn line `recorder_no_reserved_codes`. The recorder takes a
   sent draft in about 5 s. The worker sends the alerts of the super admins to Mailpit.

5. Stop the stack: `docker compose -f infra/dev/docker-compose.yml down`.

## Settings

| Variable                                    | Values                                                                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                  | `development`, `test` or `production`                                                                                                                                               |
| `API_GROUP`                                 | `candidate` or `admin`                                                                                                                                                              |
| `PORT`                                      | 1 to 65535                                                                                                                                                                          |
| `CENTRAL_DATABASE_URL`                      | `postgres://` or `postgresql://` URL                                                                                                                                                |
| `REDIS_URL`                                 | `redis://` or `rediss://` (TLS) URL                                                                                                                                                 |
| `REDIS_QUEUE_URL`                           | `redis://` or `rediss://` (TLS) URL of the Redis of the job queues. Not set or empty: `REDIS_URL`.                                                                                  |
| `LOG_LEVEL`                                 | `fatal`, `error`, `warn`, `info` or `debug`                                                                                                                                         |
| `DRIVE_POOL_MAX`                            | 1 to 50, default 5. Connections of one API process to one drive database.                                                                                                           |
| `SUMMARY_COPY_INTERVAL_SECONDS`             | 1 to 60, default 5. Seconds between 2 copy runs of the worker.                                                                                                                      |
| `SUMMARY_BATCH_SIZE`                        | 1 to 10000, default 1000. Rows in a batch of the summary jobs.                                                                                                                      |
| `MIGRATION_DATABASE_URL`                    | `postgres://` URL of `prb_migrator`. Only the commands of `@prb/db`, `@prb/staff` and `@prb/drive-config`. The recorder refuses to start with it.                                   |
| `BOOTSTRAP_DATABASE_URL`                    | Superuser URL. Only `cli bootstrap`.                                                                                                                                                |
| `PRB_MIGRATOR_PASSWORD`, `PRB_APP_PASSWORD` | Passwords for `prb_migrator` and `prb_app`. Only `cli bootstrap`.                                                                                                                   |
| `PRB_ADMIN_PASSWORD`                        | Password for `prb_admin`. Only `cli bootstrap`. Required.                                                                                                                           |
| `PRB_OTP_DIR_PASSWORD`                      | Password for `prb_otp_dir`. Only `cli bootstrap`. Required.                                                                                                                         |
| `PRB_RECORDER_PASSWORD`                     | Password for `prb_recorder`. Only `cli bootstrap`. Required (R1-108).                                                                                                               |
| `RECORDER_DATABASE_URL`                     | `postgres://` or `postgresql://` URL of the login `prb_recorder` to `prb_central`. Recorder only. Required.                                                                         |
| `RECORDER_RESERVED_DRIVE_CODES`             | The drive codes, with commas, that the recorder refuses because the technical team makes them from files. Recorder only. It must be there; an empty value means "no reserved code". |

2 checks run when a service loads its settings and `NODE_ENV` is not `development` or `test` (R1-35). With no `NODE_ENV` they run
too. The error names the setting, never the value:

- An HMAC key, an encryption key or an S3 key of `.env.example` is refused. Make a new key for each environment. A key that starts
  with `fake-`, or with the base64 form of it, is only for development and tests. The database passwords are not checked, except the password in `RECORDER_DATABASE_URL`: the recorder refuses one that starts with
  `fake-`.
- `FILES_S3_ENDPOINT` and `FILES_S3_PUBLIC_ENDPOINT` must be `https:` addresses.

The worker checks `FILES_S3_*` at its start. The API checks them at the first use of the file store: with a bad value it starts,
and each file request gives `503`. `FILES_SCAN` is different: the admin group checks it at the start, and does not start with a
bad value, or with no value when `NODE_ENV` is not `development` or `test`.

The settings of the candidate accounts are in [Candidate accounts](#candidate-accounts). The
settings of the staff accounts are in [Staff accounts](#staff-accounts). The settings of the console
are in [The admin console](#the-admin-console). The telemetry settings are in
[Telemetry](#telemetry).

`CENTRAL_DATABASE_URL` is the login `prb_app` for the candidate group and the worker, and the login
`prb_admin` for the admin group (R1-117). Its user and password are also the login of each drive
database. The API stops at the start when the URL has the login of the other group (the message
names `CENTRAL_DATABASE_URL`).

Since R1-45 (the staff password reset) the admin group (`API_GROUP=admin`) also needs
`OTP_HMAC_KEY` and `NOTIFY_JOB_KEY`, with the same values as the OTP service, the candidate group
and the worker. It reads the `OTP_*` settings and `REDIS_QUEUE_URL` too (see
[OTP and notifications](#otp-and-notifications)). An admin group without the 2 keys does not start.

The candidate group reads `DRIVE_POOL_MAX` (1 to 50, default 5) for the application drafts. It
reads the setting at the first draft request, not at the start of the service. At the first draft
request for a drive, it opens 1 pool for that drive database, with the login of
`CENTRAL_DATABASE_URL`, and closes it when the API stops. A bad `DRIVE_POOL_MAX` does not stop the
service: each draft request then gives `500` and the log line `application_draft_failed`. Look for
that log line after you change the setting.

A bad or missing setting of the start stops the service with exit code 1. The message names the
variables and never shows a value.

### The database login of the admin group (R1-117)

- `prb_admin` is a member of `prb_app`: it has each right of `prb_app` in each database, also from
  later migrations. `prb_app` is not a member of `prb_admin`. To give a right to the admin group
  only, a migration grants it to `prb_admin` and not to `prb_app`.
- The audit triggers have the same rules for the 2 logins: no write without the actor context, no
  delete without it, and no change of the audit tables. The column `db_user` of the audit log shows
  which login made a change.
- A function that tests `session_user` must name the 2 logins. A test finds a function that names
  only `prb_app`.
- The admin group cannot change a drive database that does not have the migration
  `0032_admin_drive_login` (the drive is "not ready"). The audit functions of such a drive do not
  know this login. The audit log view only reads, so it opens such a drive.

### Display and site settings of the portal and the console

- `packages/ui/site-settings.json`: the contact details of the Board (address, helpline, hours,
  e-mail address, office telephone and hours, web address) for the footer and the help and policy
  pages, in English and Bengali. An empty value is not shown.
- `packages/ui/i18n/en.json` and `packages/ui/i18n/bn.json`: the English and Bengali texts. A
  Bengali reader of the Board must check `bn.json`. Each key must be in the 2 files.
- `PORTAL_BENGALI` (a setting of the portal server, R1-151): Bengali is hidden until the value is `1`.
  Restart the portal after a change. The texts and the pages stay in the code, and the tests of the
  Bengali pages run with `1`.
- 2 session cookies keep the display settings: `prb_text_size` (`90`, `100` or `120`) and
  `prb_theme` (`light`, `dark` or `contrast`). They are `HttpOnly` and `SameSite=Lax`, and `Secure` when `NODE_ENV` is `production`.
  The route `POST /display` of each app sets them and answers `303`.
- The cookie `prb_console_menu` (`full` or `small`, 1 year) keeps the size of the side menu of the
  console (R1-161). It has the same flags. The route `POST /menu-size` of the console sets it. With no
  cookie, the width of the screen sets the size.
- `@prb/ui/console.css` has the look of the console: its colours, its font (IBM Plex) and its frame.
  Only the console and the gallery load it. Each selector has `.rb-console`, so the portal cannot change.

### Help and policy texts of the portal

The texts of the help page, About us and the 6 policies are the JSON files of
`apps/portal/content/texts/`. Each text has a state for each language: `draft` or `approved`.

- In production a draft gives 404, and the footer and the sitemap have no link to it. If only the
  English text is approved, the Bengali page shows it with a line that says so.
- To see the drafts in development, set `PORTAL_SHOW_DRAFTS=1` in `apps/portal/.env.local`. Each
  draft has the mark "Draft". In production the portal does not start with this value.
- `[GAP: ...]` in a text is a point that the Board must answer. Do not put an invented answer there.
- To approve a text after the decision of the Board: replace each `[GAP: ...]`, then set `state` to
  `approved`, `version`, and `approvedOn` to the date of the approval (`YYYY-MM-DD`). Approve
  English first. Change the expected list of TC-R1-104-03 and TC-R1-104-22 in
  `apps/portal/test/page-texts.test.ts`. The portal refuses an approved text with a gap, with no
  date or with no version.
- A contact detail is a name in the text, for example `{email}`. The value comes only from
  `packages/ui/site-settings.json`.
- A time or a limit is also a name, for example `{idleTime}`. The portal server reads the value from its
  settings (`textSettings` in `apps/portal/lib/portal-env.ts`) and writes it in minutes, hours or days.
  The portal, the candidate group and the OTP service need the same values of `OTP_TTL_SECONDS`,
  `OTP_RESEND_COOLDOWN_SECONDS`, `OTP_RECIPIENT_LIMIT`, `OTP_RECIPIENT_WINDOW_SECONDS`,
  `OTP_RECIPIENT_DAY_LIMIT`, `SESSION_IDLE_SECONDS`, `SESSION_ABSOLUTE_SECONDS` and `LOGIN_TRUST_SECONDS`. If they are different,
  the text is wrong: no check compares them. With a value outside the limits the portal does not start.
- To add a value: a setting in `textSettings`, a name in `apps/portal/lib/text-values.ts`, and the name in
  the text.

## Audit log

The audit log keeps a record of each action and each data change. Nobody can change a record
after it is written. This section tells how it works and what an operator must do.

### The tables

`prb_central` and each drive database have 2 audit tables each.

| Table          | Content                                                          | Who writes it                                  |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------- |
| `audit_event`  | An action of a person or of a job (who, what, when, IP address). | `withAudit` of `@prb/audit`.                   |
| `audit_change` | A row change of a data table, also a change made with SQL.       | The triggers `audit_row` and `audit_truncate`. |

The tables accept `INSERT` only. A trigger refuses `UPDATE`, `DELETE` and `TRUNCATE`. The only
exception is the function `audit_link`, which sets the 4 link columns of a new row (`seq`,
`prev_hash`, `hash`, `linked_at`).

Each write to a data table as `prb_app` or `prb_admin` must run inside `withAudit(db, context, fn)`. The function
sets the actor context for the transaction, runs `fn`, and writes one `audit_event` row in the same
transaction. When one of these logins changes a data table without this context, the trigger refuses the
change. Do not set the `prb.*` settings by hand, except for an approved manual delete (see below).
In the code, only 2 places of `@prb/db` set them: `releaseClaim` (the role `system` and a fixed
reason) and the migration runner (it clears them before each file).

The migration `0002_audit_log.sql` changed during the item. A dev database that was made on this
branch before the merge must be made again (`docker compose ... down --volumes`, then the
commands of "Run locally").

### Approved manual delete

Each `DELETE` and each `TRUNCATE` on a data table needs the actor context in the same transaction
(trigger `audit_delete_guard`, item R1-42). This rule is for each login: `prb_app`, `prb_admin`, `prb_migrator`,
a superuser and a person with SQL. Without the context, the database refuses the statement with
SQLSTATE `42501` and the message `audit_delete_context_missing`. The data tables are all tables of
schema `public` except `audit_event` and `audit_change`, in `prb_central` and in each drive
database. The audit tables stay `INSERT` only, also with the context.

The rule for the context:

- `prb.actor_role` must have a value, for each login.
- For a login other than `prb_app` and `prb_admin` (a superuser, a person with SQL), `prb.reason` and
  `prb.actor_id` must also have a value.
- Only `prb_migrator` (the migration runner and `releaseClaim`) can use the role `system` without
  `prb.actor_id`.
- A value of only spaces is no value.

Do a manual delete only when it is approved. Use your own staff ID as the actor, and write the
approval (for example the order number) in the reason. Set the 3 values with `is_local` `true`
(the third argument of `set_config`), in the transaction of the delete. A value with `is_local`
`true` stops at the end of the transaction. Example for 1 application of a drive database:

```sql
begin;
select set_config('prb.actor_id', 'adm-0007', true),
       set_config('prb.actor_role', 'super_admin', true),
       set_config('prb.reason', 'Duplicate application, order PRB/2026/17', true);
delete from application where application_no = 'A-0001';
commit;
```

`audit_change` then has 1 `DELETE` row with `db_user` (the real login), `actor_id`,
`actor_role` and `reason`. Before `commit`, examine the count of deleted rows. If it is not
correct, use `rollback`.

Limits:

- A setting with `is_local` `false`, and a default of `alter role ... set` or
  `alter database ... set`, also count. Do not use them for the `prb.*` settings. A repo test
  (`packages/repo-tests/src/audit-context.test.ts`) fails if a source file sets a `prb.*` setting
  with `is_local` other than `true`. It cannot find an `alter role ... set` or an
  `alter database ... set` that a person does on a server.
- The actor of a manual delete is the value that you set. The database cannot check it. `db_user`
  shows the real login.
- A superuser or the table owner can switch the trigger off (for example
  `session_replication_role = replica` or `alter table ... disable trigger`), drop the trigger, or
  change the body of `audit_require_context()`. Then the database refuses nothing and records
  nothing. The trigger check of the migration runner and of `audit_trigger_problems()` finds a
  disabled, dropped or changed trigger. It does not find a changed function body.
- A migration file that deletes or truncates rows must set the context in the file (the role
  `system` and a reason; the runner logs in as `prb_migrator`). The runner clears the context before each file, so the context of one
  file does not apply to the next file.
- A `DELETE` on `notification_log` writes no `audit_change` row (the table has no `audit_row`).
  Only a `TRUNCATE` of it is recorded.

### The jobs

The worker runs 3 audit queues, each 1 job at a time: `audit-link` (only the job `audit-link`),
`audit` (`audit-daily-copy` and `audit-chain-check`) and `audit-anchor` (only the job
`audit-anchor`). The anchor has its own queue too, so that a long chain check or daily copy does not
stop the anchor of an hour. The link has its own queue because a chain
check or a daily copy can run for a long time: on a shared queue, no row would be linked during that
time, and the chain check would report rows that only wait for the link (`unlinked_row_too_old`).
At start, the worker removes a scheduler `audit-link` from the queue `audit` (from an older worker
version), so that the link does not run twice.

Each job has 5 attempts. After a failure, BullMQ waits 1 minute before the second attempt, then 2,
4 and 8 minutes. Times use the zone `Asia/Kolkata`.

| Job                 | When                                               | What it does                                                                                                                                                                                                                                                                                           |
| ------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audit-link`        | Every `AUDIT_LINK_INTERVAL_SECONDS`                | Gives each new row its place in the hash chain (`seq`, `prev_hash`, `hash`, `linked_at`).                                                                                                                                                                                                              |
| `audit-daily-copy`  | Every day at 01:00 (`0 1 * * *`, Asia/Kolkata)     | Copies each closed day to the write-once bucket. Writes one `audit_copy` row for each table and each closed day.                                                                                                                                                                                       |
| `audit-anchor`      | Every hour at minute 5 (`5 * * * *`, Asia/Kolkata) | Writes the last linked `seq` and its `hash` of each audit table to the write-once bucket: 1 object for each run. Writes 1 `audit_anchor_run` row for each database and table of the run, also for a failed run (R1-65). A run at or after 01:00 also puts the daily summary of the day before (R1-43). |
| `audit-chain-check` | Every day at 02:00 (`0 2 * * *`, Asia/Kolkata)     | Checks the chain, the copies and the anchors of the window (`AUDIT_CHECK_WINDOW_DAYS`, R1-43). A job with the data `{ "full": true }` checks all. Writes one `audit_chain_check` row for each database and table entry (also `unavailable`, but not `failed`).                                         |

The jobs are idempotent: a second run of the same job does no harm. Two workers make each job one
time, because the job names are fixed.

Each job works table by table: both audit tables of `prb_central`, then of each ready drive. A
table gets an entry with a status:

- A drive that does not answer gives `unavailable` entries and 1 `audit_database_unavailable`
  line. The job goes on with the next database.
- Any other error of one table gives that entry the status `failed` and 1 `audit_table_failed`
  line. The job goes on with the next table and database.
- These errors stop the whole run at once: an error of `prb_central` (except an `AuditJobError` of
  one table of the copy job), and a store that does not answer.

Timeouts: a store call fails after 5 s without a connection or 120 s without an answer, and the
server ends a job database session that stays idle in a transaction for 15 minutes.

At the end of the run, the job writes its info line, with a `failed` count. Then `audit-link` and
`audit-daily-copy` fail with `AuditJobError` `tables_failed` when an entry is `failed`, so BullMQ
tries again and `audit_job_failed` shows the failure. `audit-anchor` does not fail for a `failed`
entry: it put the anchors of the other tables, and a retry would put a second object. Its info line
names each failed table in `failedTables` (`database/table`), and the next hourly run reads the
table again. It fails only when it wrote no object (the store check, the central database or the
put). `audit-chain-check` does not fail for a `failed` entry, because a retry would write the rows
of the other entries again. It writes no `audit_chain_check` row for a `failed` entry.

A drive whose link fails each time (for example a drive without the migration 0002) makes each
scheduled `audit-link` job fail with `tables_failed` and try again up to 5 times. With the default
interval of 60 seconds, this gives about 5 `audit_job_failed` lines and 10 `audit_table_failed`
lines each minute until the drive is repaired.

`audit_link` never sets a `linked_at` that is lower than that of the row before. The row guard
refuses a link with a `linked_at` lower than that of the row before, or more than 5 minutes after
the database clock.

When the worker stops, it waits for the audit job that runs. If the container stops the process
first, BullMQ runs the job again. This is safe.

The daily copy writes 2 objects for each table and each day, with Object Lock mode `COMPLIANCE`:
`audit/<database>/<table>/YYYY/MM/DD.ndjson` and `YYYY/MM/DD.manifest.json`. One table's copy of
one day must be 512 MiB or less (`MAX_COPY_OBJECT_BYTES`). The chain check reports `copy_mismatch`
for a bigger object.

The copies are stored with SSE-S3 (`ServerSideEncryption: AES256`): the store encrypts them with its
own keys, and no key is in our settings. AWS S3 has SSE-S3 by default. A SeaweedFS store needs an
SSE key-encryption key (`s3.sse.kek`, or `WEED_S3_SSE_KEK`), else it refuses each put. The dev
stack makes one on the first start and keeps it in the `s3-data` volume (`/data/sse.kek`).

The copy job builds the data object of one table and one day in memory, as one text. A V8 string
holds at most about 512 Mi characters (2^29 − 24 in Node.js 24). The copy cannot make a bigger day:
that table fails on each run (a `failed` entry on a drive; on `prb_central`, the whole run fails).
The copy is not written in parts. R1-35 must measure the size of the peak day of the audit tables
and confirm that it is far under this limit.

Before it copies a table, the copy job reads the `audit_copy` row with the highest day. The table
fails (a `failed` entry) when that day is after the last closed day (`copy_day_after_last`), or
when the manifest of that day in the store (its oldest version) is missing or has another
`lastSeq` or `sha256` (`copy_manifest_mismatch`). A row with a `linked_at` that a date cannot hold
fails with `linked_at_invalid`.

With the store, the chain check also checks the coverage of the copies. A linked row whose
`linked_at` is before 00:00 IST of the day before the check day must be in a copy. When such a row
has a `seq` above the highest `lastSeq` of the manifests of the table, the check reports
`copy_mismatch` at the lowest such `seq`. This finds a copy job that stopped: a forged
`audit_copy` row, or a table that fails on each run.

### The anchors

Each hour, `audit-anchor` writes 1 object for the run (design 14.4, revision 3):

- The key is `audit-anchor/YYYY/MM/DD/HH/mmssSSS-<32 hexadecimal characters>.json`, with the IST
  clock of the job. The last part is random, so no person can put an object at the key of a future
  run.
- The body holds `anchoredAt` and the list `anchors`, each `{ database, table, seq, hash }`. `seq`
  and `hash` are null for a table with no linked row. A drive that did not answer, and a drive
  that was not `ready` at the start of the run, have no anchor in the object (the drive gets its
  first anchor in the next run).
- A table with no linked row at the first read is read again after the job takes the advisory lock
  of the link of that table (`audit_link` holds it while it links). So the job waits for a link
  that runs (at most 10 minutes, `lock_timeout`), and then anchors the rows of that link. A table
  with a linked row takes no lock. When the wait is longer than 10 minutes, the table gets a
  `failed` entry and 1 `audit_table_failed` line with `errorCode` `55P03` (also for `prb_central`),
  and no anchor; the job puts the other anchors. The next hourly run reads the table again.
- The object has mode `COMPLIANCE` and SSE-S3, and is kept `AUDIT_RETENTION_DAYS` days from the end
  of the IST day of the run. An object is 1 048 576 bytes or less (`MAX_ANCHOR_BYTES`).
- A retry and 2 workers put 2 objects with 2 keys. This is correct.

The chain check reads the oldest version of each anchor object and compares each anchor with the
row at its `seq`. The scheduled check reads only the objects of its window (see "The windowed
chain check" below); a full check reads each object under `audit-anchor/`. Two more rules (owner
answers Q-a and Q-c of R1-41; in a windowed check they use only the anchors of the window):

- The 2-hour rule: a table with a linked row needs an anchor at most 2 hours old
  (`ANCHOR_MAX_AGE_MS`). An anchor with `seq` null (an empty anchor) does not count: it is never
  compared with a row. The time of an anchor is the lower of `anchoredAt` and the time the store
  wrote the object (`LastModified` of its oldest version), so an object with a forged `anchoredAt`
  in the future does not count longer. The 2 hours start at the newest anchor of the table, or at
  `linked_at` of its first linked row when that is later (a new drive has 2 hours to get its first
  anchor), and end at the time when the check read the anchors (the check time, taken just before
  it lists them; the run reads them 1 time, so a long run does not make the later tables late). A
  table with no linked row needs no anchor. A table over the limit gets `anchor_missing`.
- An empty anchor of a table with a linked row must be older than `linked_at` of its first linked
  row (5 minutes are allowed for the clocks, `EMPTY_ANCHOR_SKEW_MS`): the job takes `anchoredAt`
  before its reads, and its read after the link lock saw no linked row (a link that ran was waited
  for, and each later link sets `linked_at` after the lock). A later empty anchor gets
  `anchor_mismatch` at the `seq` of the first linked row.
- An anchor of a database that is not a `ready` database of the check gets 1 entry `anchor_orphan`
  (`seq` null). A `ready` drive that does not answer is `unavailable`, not an orphan.

The limit: a change after the last anchor, with the chain calculated again before the next anchor
run, is not found by the anchors (at most 1 hour plus the retries of a run). `pgaudit` (R1-33) is
the guard for this window.

Release order: run the migration `0006_audit_anchor` before the new worker starts. Without it, the
chain check run fails when it writes a row with the reason `anchor_mismatch`, `anchor_missing` or
`anchor_orphan` (SQLSTATE `23514`).

### The anchor run table (R1-65)

Each run of `audit-anchor` writes its result to the central table `audit_anchor_run` (migration
`0029_audit_anchor_run`): 1 row for each database and audit table of the run, all in 1 `withAudit`
transaction (actor `audit-anchor`, role `system`, action `audit.anchor_run`). The columns: `id`,
`run_id` (1 uuid for each run), `run_at` (the clock of the run), `database_name`, `table_name`,
`status`, `last_seq`, `error_code`, `recorded_at`.

| `status`      | When                                                                | `last_seq`                                   | `error_code`                                                 |
| ------------- | ------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------ |
| `anchored`    | The table has an anchor in the object that the run put              | The anchored `seq`; null for an empty anchor | null                                                         |
| `skipped`     | The drive was not `ready` at the start of the run                   | null                                         | null                                                         |
| `unavailable` | The database did not answer                                         | null                                         | null                                                         |
| `failed`      | The read of the table failed                                        | null                                         | `lock_timeout` or `table_failed`                             |
| `not_put`     | The table was read, but the put of the object failed                | null (no object holds that `seq`)            | `storage_error` or `anchor_invalid`                          |
| `run_failed`  | The run failed before the tables were known (no database, no table) | null                                         | `bucket_not_write_once`, `storage_error` or `central_failed` |

The table is not evidence: the anchor objects in the write-once bucket are the proof, and the chain
check never reads the run table. It only lets the console show the time of the last anchor. A
failed write of the run rows gives 1 line `audit_anchor_run_record_failed`; after a good put the run
does not fail for it (a retry would put a second object). `prb_app` has `SELECT` and `INSERT` on
the table, `prb_read` has no right. Staff read it only through `GET /admin/v1/audit/chains`
(`audit.read`).

### The daily summary (R1-43)

A run of `audit-anchor` at or after 01:00 IST of day D + 1 puts 1 summary object of the IST day D:

- The key is `audit-anchor-day/YYYY/MM/DD/<32 hexadecimal characters>.json` (a random last part).
- The body is canonical JSON `{ "anchors", "day", "objectCount" }`: for each database and table, the
  anchor with the highest `seq` of day D (`{ database, table, seq, hash }`), and the number of
  anchor objects of day D. It holds no row value.
- Mode `COMPLIANCE`, kept `AUDIT_RETENTION_DAYS` days, as an anchor object. No signature.
- The run puts it only when day D has 1 or more anchor objects and no summary yet. Only the day
  before the run is looked at: a missed summary is not written later. At 01:00 the 23:05 run of day
  D has finished, so `objectCount` is complete. A backfill of a missed summary is item R1-79.
- Exactly 1 writer for each day: the run looks for a summary, reads the anchors and puts the
  summary only while it holds the advisory lock `(7263, 21)` of `prb_central` (in 1 short
  transaction). A run that cannot take that lock at once writes no summary. Just before the put,
  the run checks that its lock session is still alive (the pool ends a session that is idle in a
  transaction for 15 minutes); if it is not, the run writes no summary.
- A storage error of this step gives 1 line `audit_anchor_day_failed`, and the run does not fail.

### The windowed chain check (R1-43)

The scheduled `audit-chain-check` job reads only a window of IST days, so the time of the check
does not grow with the history:

- The anchor days are the IST day of the check and the `AUDIT_CHECK_WINDOW_DAYS` (W) days before it
  (W + 1 day prefixes `audit-anchor/YYYY/MM/DD/`). The start day is the day before the first anchor
  day.
- The start point of each table is, in this order: the point of the table in the summaries of the
  start day; else the anchor with the lowest `seq` in the window; else `seq` 1 (a full walk of that
  table). A summary that was put before the end of its day, or that cannot be read, is not a start
  point and gives `anchor_mismatch`.
- The walk reads the rows from the start `seq` (s) up. Row s must have the hash of the start point
  (`anchor_mismatch` at s if not). Rows below s are not read: the result and the row of
  `audit_chain_check` have `firstCheckedSeq` / `first_checked_seq` s (1 for a full walk, null for a
  table with no linked row; null in a full check). The console shows "Rows before seq s were not
  checked".
- The copy days are the start day and the anchor days (W + 2 day prefixes of the manifests). The
  coverage rule of the copies counts only rows with `linked_at` at or after 00:00 IST of the start
  day, and a `seq` above the higher of the highest `lastSeq` of these manifests and s.
- The 2-hour rule, the empty-anchor rule and the orphan rule use only the anchors of the window. A
  point of a summary is not an anchor for these rules.

The limit: a change to rows below s is not found by a windowed check. Run a full check for this,
for example after a restore or before an audit retention step: add 1 job `audit-chain-check` with
the data `{ "full": true }` to the queue `audit` (the worker settings and Redis of the
environment). The full check reads all anchors, all copies and each row from `seq` 1, and writes
`first_checked_seq` null. Each other job data value runs the windowed check.

Release order: run the migration `0029_audit_anchor_run` before the new worker starts. Without it,
the anchor job cannot write its run rows (1 line `audit_anchor_run_record_failed` each hour), and
the chain check run fails when it writes its rows (the column `first_checked_seq` is missing).

The hash text writes a number the way PostgreSQL `jsonb` does. For example, `1e21` becomes
`1000000000000000000000`, and `-0` becomes `0`.

### Values

| Variable                                               | Values                                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `AUDIT_S3_BUCKET`                                      | Bucket name (3 to 63 characters). The bucket must have Object Lock. Dev: `prb-audit-dev`.                                            |
| `AUDIT_S3_ENDPOINT`                                    | Optional. `http://` or `https://` URL of an S3-compatible store, with no user name or password. Not set: AWS S3.                     |
| `AUDIT_S3_REGION`                                      | Optional. Default `ap-south-1`.                                                                                                      |
| `AUDIT_S3_ACCESS_KEY_ID`, `AUDIT_S3_SECRET_ACCESS_KEY` | Optional. Set both or none. None: the SDK finds its own credentials (for example a role of the host).                                |
| `AUDIT_RETENTION_DAYS`                                 | 1 to 36500. No default. Days to keep each copy, counted from the end of its IST day.                                                 |
| `AUDIT_LINK_INTERVAL_SECONDS`                          | 10 to 3600. Default 60.                                                                                                              |
| `AUDIT_UNLINKED_MAX_AGE_MINUTES`                       | 5 to 10080. Default 60. Age in minutes × 60 must be more than the interval in seconds. A 1-hour interval needs an age of 61 or more. |
| `AUDIT_CHECK_WINDOW_DAYS`                              | 1 to 366. Default 7. The window days of the scheduled chain check (R1-43).                                                           |
| `TRUST_PROXY_HOPS`                                     | 0 to 10. Default 0, but no default in production. Setting of the API, the OTP service and the console.                               |

A bad setting stops the worker. The message names the variables and never shows a value.

`AUDIT_S3_ENDPOINT` can be `http://` only when `NODE_ENV` is `development` or `test`. In
`production`, or with no `NODE_ENV`, use `https://` or AWS S3 (not set).

`TRUST_PROXY_HOPS` must be the exact number of proxies in front of the API. A number that is too
high lets a client choose the IP address that the audit log keeps. A number that is too low keeps
the IP address of a proxy. The login limit of R1-46 counts per IP address too: a number that is
too high lets a client choose its IP address and so avoid the delay of 1 IP address; a number that
is too low makes all clients 1 IP address, so the delay of 1 attacker stops each user. With a CDN
or WAF and then a load balancer (design §16.1) the number is 2.

With `NODE_ENV=production`, the API (both groups) and the OTP service do not start when
`TRUST_PROXY_HOPS` is not set, and each page request of the console fails: the error names
`TRUST_PROXY_HOPS` (R1-46 owner review). The default 0 is only for development and test. Before a deployment:

1. Lock the origin: only the CDN or WAF and the load balancer can reach the API, the OTP service
   and the console (a security group or a firewall rule of the hosts). A client that reaches the origin
   directly can write any `X-Forwarded-For` entry.
2. Count the proxies that add an `X-Forwarded-For` entry in front of the services, and set
   `TRUST_PROXY_HOPS` to that number (2 with a CDN or WAF and then a load balancer). Use the same
   value for the API, the OTP service and the console.

### Retention

The Board keeps the audit log for 10 years after the end of the recruitment (design section 19,
item 3; owner decision of 2026-12-24). `AUDIT_RETENTION_DAYS` still has no default: it counts from the
day of the copy, so the operator adds the length of the recruitment to the 10 years. A copy with mode
`COMPLIANCE` cannot be deleted before its date, by any user, also not by the root user of the
store. A value that is too high cannot be undone for the copies that exist. Set the value with
care.

No code deletes an audit row, an anchor object, a daily summary, a copy or a run row, and no setting
does (R1-43, R1-65). The rule for a later retention item (not built): the retention value is a
setting with no default; an audit row, an anchor, a copy or a summary can go only when it is older
than the retention value and than the start day of the window (so the value must be more than
`AUDIT_CHECK_WINDOW_DAYS` + 2 days), when a readable summary that was put in time holds a point of
its table with a higher or equal `seq` and stays, when the last windowed check of its chain was
`ok`, and (for an object) after its Object Lock date. Design §14 item 3 says that no login can
delete an audit row: a deletion of audit rows needs an owner decision first. Run rows are not
evidence and can go after their own period (an open question for the owner).

### Log events

The worker writes JSON log lines. A line never holds a URL, a key or a value of a row.

| Event                            | Level | Fields                                                         | What it means and what to do                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ----- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_link_run`                 | info  | `linked`, `skipped`, `unavailable`, `failed`                   | The link job ended. No action.                                                                                                                                                                                                                                                                                                                                                                             |
| `audit_daily_copy_run`           | info  | `copied`, `alreadyCopied`, `skipped`, `unavailable`, `failed`  | The copy job ended. No action.                                                                                                                                                                                                                                                                                                                                                                             |
| `audit_anchor_run`               | info  | `anchored`, `skipped`, `unavailable`, `failed`, `failedTables` | The anchor job ended and put its object. `failedTables` lists each `failed` table as `database/table`; look for its `audit_table_failed` line. When the event is missing for an hour, look for `audit_job_failed` with `job` `audit-anchor`.                                                                                                                                                               |
| `audit_anchor_run_record_failed` | error | `errorName`, `errorCode`                                       | The anchor job could not write its rows to `audit_anchor_run`. The anchor object is put; the console shows an older last anchor time. Check `prb_central` and the migration `0029_audit_anchor_run`.                                                                                                                                                                                                       |
| `audit_anchor_day_failed`        | error | `errorName`, `errorCode`                                       | The anchor job could not put the daily summary of the day before. The run does not fail. The windowed check then starts the tables at the lowest anchor of the window. Check the store.                                                                                                                                                                                                                    |
| `audit_chain_check_run`          | info  | `ok`, `broken`, `unavailable`, `failed`                        | The check job ended. When `broken` is more than 0, look for `audit_chain_broken` or `audit_unlinked_too_old`. When `failed` is more than 0, look for `audit_table_failed`.                                                                                                                                                                                                                                 |
| `audit_database_unavailable`     | error | `database`, `drive`                                            | A drive database did not answer. The job goes on with the other databases. Check the drive database and the network. The next run does the missing work.                                                                                                                                                                                                                                                   |
| `audit_table_failed`             | error | `database`, `table`, `errorName`, `errorCode`                  | One table of one database failed with an error that is not "does not answer" (for example SQLSTATE `42883` on a drive without the audit migration, an `AuditJobError` code of the copy, or `55P03` when the anchor job waited more than 10 minutes for the link lock of a table with no linked row). The job goes on with the other tables. Find the cause with `errorName` and `errorCode`. See "Errors". |
| `audit_close_failed`             | error | `errorName`, `errorCode`                                       | The close of a database pool failed after the chain check wrote its rows, or after the anchor job read the tables (the anchor job still puts its object). The run does not fail. No action, unless it comes back on each run.                                                                                                                                                                              |
| `audit_store_check_failed`       | error | `reason`                                                       | The store check failed, and the copy job or the anchor job stopped before any put. `reason` is `bucket_not_write_once` or `store_error`. See "Errors".                                                                                                                                                                                                                                                     |
| `audit_job_failed`               | error | `job`, `attempt`, `errorName`, `errorCode`                     | An attempt of a job failed. There is no message, because a message can hold a URL. BullMQ tries again. When all 5 attempts fail, find the cause with `errorName` and `errorCode` (for example `ECONNREFUSED` or a SQLSTATE).                                                                                                                                                                               |
| `audit_chain_broken`             | error | `database`, `table`, `seq`, `reason`                           | The chain or a copy does not match. Stop all changes to the records of that table. Tell the project owner. See "Reasons of a broken chain".                                                                                                                                                                                                                                                                |
| `audit_unlinked_too_old`         | error | `database`, `table`, `id`                                      | A row has no link for longer than `AUDIT_UNLINKED_MAX_AGE_MINUTES`. The link job does not run or does not work. Check the worker and the lines `audit_job_failed` and `audit_database_unavailable`.                                                                                                                                                                                                        |

For `audit_chain_broken`, the field `reason` is one of:

- `hash_mismatch`: a row does not match its hash. A record was changed.
- `prev_hash_mismatch`: a row does not point to the row before it.
- `missing_row`: a row is missing in the chain, or a copy has a row that the table has not.
- `copy_mismatch`: a write-once copy does not match the table, a copy object is bigger than 512 MiB,
  or a row older than the day before the check day has no copy (the coverage rule).
- `trigger_missing`: a data table has no correct audit trigger. The field `triggerTable` names it.
- `anchor_mismatch`: the row at an anchored `seq` is missing or has another hash than the anchor,
  or an object under `audit-anchor/` cannot be read (`seq` is null: a bad key, bad JSON, a bad
  field, or more than 1 048 576 bytes), or the table has an empty anchor (`seq` null) more than 5
  minutes after `linked_at` of its first linked row (`seq` is that of the first linked row: the
  anchor job did not see linked rows). A person changed rows and calculated the chain again, rows
  were removed or hidden from the anchor job, a database was restored to a time before the anchor,
  or a person with the store keys put an object. Stop all changes to the records of that table.
  Tell the project owner. Do not delete an object. After a point-in-time restore of a database,
  each later check reports `anchor_mismatch` for it: the restore runbook (R1-32, R1-33) must tell
  how the team records this.
- `anchor_missing` (`seq` null): the table has a linked row and no anchor with a `seq` of the last 2
  hours before the check read the anchors (the 2-hour rule; an empty anchor does not count). The
  anchor job does not run, fails, or cannot read this table. Look for `audit_anchor_run` (its
  `failedTables`), `audit_table_failed`, `audit_store_check_failed` and `audit_job_failed` with
  `job` `audit-anchor`, and repair the cause. The next anchor run ends it.
- `anchor_orphan` (`seq` null): the store has an anchor of a database that is not a `ready`
  database (the field `database` names it, `table` is the first table with an anchor). The drive
  was removed or set to another state, or a person with the store keys put an object. Check
  `drive_database` for that database. Tell the project owner. Do not delete an object.

### Errors

The audit jobs throw `AuditJobError` with one of these codes. A code of one table gives that table
a `failed` entry and an `audit_table_failed` line with the code as `errorCode`; the run goes on.

- `bucket_not_write_once`: the bucket has no Object Lock. The copy job and the anchor job write
  nothing. Use a bucket
  with Object Lock. Then the next run works.
- `copy_object_differs`: an object of the copy already exists in the store, and its bytes are not
  the bytes that the job made. That table fails on each run; the other tables are copied. Anyone
  with the worker's S3 key can cause it, with any object at the key of a later day. What to do:
  1. Read the key from the store: `audit/<database>/<table>/YYYY/MM/DD.ndjson` (or
     `.manifest.json`) of the first day after the last `audit_copy` day of the table.
  2. Compare the object with the rows of the table of that IST day. Find out who wrote it and why
     it differs (the store's access log).
  3. Do not delete the object (it cannot be deleted before its date). Tell the project owner. Until
     the cause is fixed, the copy of that table does not move on, and after 2 days the chain check
     reports `copy_mismatch` for it.
- `copy_day_after_last`: the highest `audit_copy` day of a table is after the last closed day (for
  example a forged row). That table fails on each run. Tell the project owner.
- `copy_manifest_mismatch`: the manifest of the highest `audit_copy` day of a table is missing in
  the store, or its `lastSeq` or `sha256` is not that of the `audit_copy` row (for example a forged
  row). That table fails on each run. Tell the project owner.
- `linked_at_invalid`: a linked row has a `linked_at` that a date cannot hold (`infinity`, or a
  year after 9999). A record was changed. Tell the project owner.
- `tables_failed`: thrown by `audit-link` and `audit-daily-copy` (not `audit-anchor`) at the end of
  a run with at least 1 `failed` entry, after the info line. Look for the `audit_table_failed` lines
  of the run.
- `anchor_too_large`: the anchor object of a run would be over 1 048 576 bytes (about 3 400
  drives). The run puts nothing. Tell the project owner: the layout of the anchors must change.
- `anchor_database_invalid`: an anchor of a run has a database name that the chain check does not
  read (not 1 to 63 characters of `a` to `z`, `0` to `9` and `_`). The run puts nothing. A
  `drive_database` row has a bad `database_name`. Tell the project owner.

### Audit acceptance test (R1-36)

The files `apps/api/test/audit-acceptance-*.test.ts` show that each function and each change with
direct SQL is in the audit log. The file `audit-acceptance-catalog.ts` has 1 entry for each route,
job and command: the audit actions and the changed tables, or the reason why there is no event.
An item that adds a route, a job or a command adds its entry and runs the function in the test file
of its area. Without the entry, TC-R1-36-01 or TC-R1-36-02 fails and names what is missing. The
result and the open points are in the
[report](docs/reviews/2026-12-r1-36-audit-acceptance.md).

### Audit log view and export (R1-28)

The admin group reads the audit log of the central database and of each drive database with the
state `ready` (design §14). The module `apps/api/src/audit-view/` has its own read pools: 4
connections to the central database and 2 to each ready drive database. The read functions are in
`packages/audit/src/read/` (fixed SQL text, each request value a parameter). The write path of the
audit log does not change.

| Route                            | Permission     | Answer                                                                                                            |
| -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/audit/events`     | `audit.read`   | `200` `{ "range", "databases", "items", "nextCursor" }`, newest first. 1 event `audit.list_read`.                 |
| `GET /admin/v1/audit/events/:id` | `audit.read`   | `200` the record with `oldValue` and `newValue` (source change: `oldRow`, `newRow`). 1 event `audit.event_read`.  |
| `GET /admin/v1/audit/export`     | `audit.export` | `200` a CSV file, streamed (`Transfer-Encoding: chunked`). 1 event `audit.export`, written before the first byte. |
| `GET /admin/v1/audit/chains`     | `audit.read`   | `200` the chain status of each audit table. 1 event `audit.chain_status_read`.                                    |

The parameters (each 1 text; an unknown key, a repeated key or a bad value gives `400`
`bad_request` with no detail):

- `source`: `event` (the default, the table `audit_event`) or `change` (the table `audit_change`,
  the database log of the triggers).
- `db`: `central` (the default) or the code of a ready drive. Another drive code gives `404`
  `drive_not_found`.
- `from` and `to`: both or none. An ISO 8601 time with an offset (`Z` or `+05:30`). `from` is
  included, `to` is not. With none, the range is the last 24 h. The range can be 31 days or less.
- `actorId` (`[A-Za-z0-9._:-]`, 1 to 100), `actorRole` (1 of the 7 actor roles).
- Source `event`: `action` (`[a-z0-9_.]`, 1 to 100), `objectType` (`[a-z_]`, 1 to 64), `objectId`
  (1 to 200 code points, no control character, only with `objectType`).
- Source `change`: `tableName` (`^[a-z_][a-z0-9_]{0,62}$`), `operation` (`INSERT`, `UPDATE`,
  `DELETE` or `TRUNCATE`), `rowId` (1 to 200 code points, only with `tableName`: the row key has 1
  key and its text value is equal).
- `limit` (list only): 1 to 200, default 50. `cursor` (list only): the `nextCursor` of the page
  before. A cursor of another filter gives `400`. The list has no total count.
- The detail takes only `db` and `source`.
- Each compare is exact (no search in a part of a text).

Limits: the page size is 1 to 200 (default 50); the default range is 24 h; the maximum range is
31 days; the export has at most 100,000 rows (`422` `export_too_large` above, with no file); the
export reads batches of `AUDIT_EXPORT_BATCH` = 1000 rows in 1 `repeatable read` snapshot.

1 export at a time for each database (`central` or a drive code; counted in each API process). An
export holds 1 connection of the read pool of its database (4 central, 2 for each drive) until the
end of the file, so the list and the detail of the database keep a connection while it runs. A
second export of the same database gets `429` `audit_export_in_progress` with `Retry-After: 5`,
with no file and no audit event (after the checks of the filter, `400`, and of the drive, `404`).
An export of another database runs.

Statement limits: each statement of a list, detail or chain status read stops after 8 s
(`AUDIT_READ_TIMEOUT_MS`, the read pools; below the 10 s of the console), and each statement of an
export (the count and each batch) after 30 s (`AUDIT_EXPORT_STATEMENT_TIMEOUT_MS`, set in the
export transaction). A statement that passes its limit gives `503` `audit_database_unavailable` (for
the central database and for a drive database), 1 log line `audit_view_statement_timeout` and no
audit event; its connection is free again. A drive pool of a drive that is no longer ready is
closed in the background after the last request that uses it (an error of the close is 1 log line
`audit_view_pool_close_error`).

The read events (actor: the staff member; `ip` and `device` of the browser):

| Action                    | Object                                       | `new_value`                                                    |
| ------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `audit.list_read`         | `audit_event` or `audit_change`              | `{ "filter", "limit", "page": "first" \| "next", "returned" }` |
| `audit.event_read`        | `audit_event` or `audit_change`, `<db>:<id>` | none                                                           |
| `audit.export`            | `audit_event` or `audit_change`              | `{ "filter", "fileName", "rows" }`                             |
| `audit.chain_status_read` | `audit_chain`                                | none                                                           |

`filter` has `db`, `from`, `to` (UTC) and each filter value that is given (and `"source":
"change"` for the database log). A read whose audit event cannot be written gives `500` and no
data. The read events show in the list as all other events.

| Error code                   | Status | Cause                                                                          |
| ---------------------------- | ------ | ------------------------------------------------------------------------------ |
| `audit_event_not_found`      | 404    | No record with the id in the database                                          |
| `export_too_large`           | 422    | The filter has more than 100,000 rows                                          |
| `audit_export_in_progress`   | 429    | An export of the same database runs                                            |
| `audit_database_unavailable` | 503    | The database of a ready drive does not answer, or a statement passed its limit |

| Log event                         | When                                                                     |
| --------------------------------- | ------------------------------------------------------------------------ |
| `audit_view_database_unavailable` | A drive database of the audit view does not answer (the drive code only) |
| `audit_view_read_error`           | Another error of a read (`500`); no filter value, no row value, no host  |
| `audit_view_export_error`         | An error after the first byte of an export; the stream ends              |
| `audit_view_statement_timeout`    | A statement passed its limit (8 s read, 30 s export); `503`              |
| `audit_view_pool_close_error`     | The background close of a retired drive pool failed (no host)            |

The CSV file: UTF-8 with a BOM, lines end with `\r\n`, a cell with `,`, `"`, `\r` or `\n` is in
quotes. Formula rule (before the quotes): a cell that starts with `=`, `+`, `-`, `@`, `＠`
(U+FF20), `＝` (U+FF1D), `＋` (U+FF0B), `－` (U+FF0D), a tab or a carriage return gets a `'` in
front. The file name is `audit-<db>-<from>-<to>.csv` (source change: `audit-changes-…`), the times
as `YYYYMMDDTHHMMSSZ`. The header of source event is
`id,recorded_at,database,actor_id,actor_role,ip,device,action,object_type,object_id,reason,order_no,request_id,old_value,new_value`.
A value that the write path redacted stays redacted.

The chain status has 1 entry for `audit_event` and 1 for `audit_change` of the central database
and of each ready drive, with the last row of `audit_chain_check` (or `null`: "No data"). A check
row of a database that is no longer a drive is added at the end. The time of the last anchor
comes from the anchor run table (R1-65): `anchorSource` is `"run_table"`. Each entry has
`lastAnchorAt` (`run_at` of the newest `anchored` row of the chain, or null), `anchorState`
(`"not_recorded"` when the chain has no `anchored` row, `"stale"` when `lastAnchorAt` is more than 2
hours (`ANCHOR_STALE_MS`) before the read time, else `"recent"`) and `lastRunStatus` (the status of
the newest run row of the chain, or null). `lastCheck` has `firstCheckedSeq` (R1-43). The view
shows the IST time of the last anchor, 'Not recorded' only when the chain has no `anchored` run row, and the warning
"Late: no anchor for more than 2 hours" for `stale`. When `firstCheckedSeq` is more than 1, it
shows "Rows before seq N were not checked". The view starts no check and no job.
The `lastCheck` fields `checkedRows`, `lastSeq`, `firstBrokenSeq` and `firstCheckedSeq` (PostgreSQL `bigint`) are
decimal texts (for example `"510"`) or `null`, so that a value above 2^53 keeps each digit.

### Dev stack

The dev stack makes the bucket `prb-audit-dev` with Object Lock, and the bucket `prb-dev` of the
file uploads with CORS for `http://localhost:3101` and `http://localhost:3102` only. The dev store has no login: it
accepts any keys. The keys of `.env.example` are fake. `pgaudit` (the SQL logs of design section
14.2) comes with R1-33.

## Candidate summary and drive statistics

The candidate summary is a small copy of a few values of each application. It lives in
`prb_central`, so that a list or a count does not need to open each drive database. This section
tells how it works and what an operator must do. The code is in `packages/summary`. The worker
starts the jobs.

### The tables

| Table                 | Database      | Content                                                                                                                                                                        | Who writes it                                                                                                 |
| --------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `summary_outbox`      | Each drive    | One row for each change of a summary value (the 8 values of one application and the flag `deleted`; since R1-84 also the edit count and the drive version), also for a delete. | The triggers `summary_outbox` and `summary_outbox_delete` of `application`. The copy job sets `processed_at`. |
| `candidate_summary`   | `prb_central` | One row for each application: candidate, state, payment state, stage, version, and since R1-84 the edit count and the drive version.                                           | The jobs `summary-copy` and `summary-rebuild`.                                                                |
| `drive_statistic`     | `prb_central` | The count of the applications of a drive for each group (see "The jobs").                                                                                                      | The jobs `drive-statistics` and `summary-rebuild`.                                                            |
| `drive_statistic_run` | `prb_central` | One row for each drive: when the counts were made, and their totals.                                                                                                           | The jobs `drive-statistics` and `summary-rebuild`.                                                            |

A summary row with `deleted` true is not an application of the candidate. Its application was
deleted in the drive database. The row stays as a mark that keeps the version, with
`candidate_id` null. A reader (for example "My applications" or the duplicate check) must not
show it or count it.

Rule 1: the drive database is the master copy. No decision reads the summary. A decision is, for
example, a check of the rules, a payment, or a change of a state. The summary only shows data.
The test `TC-R1-04-64` fails when a file outside `packages/summary/src` uses the summary tables.

`prb_app` has these rights: `select` and `update (processed_at)` on `summary_outbox`;
`select`, `insert` and `update` on `candidate_summary` and `drive_statistic_run`; also `delete` on
`drive_statistic`. `prb_read` has `select` on `candidate_summary` (R1-170) and no right on the other 3 tables. All writes are audited (see "Audit
rows").

### The triggers of `application`

The migration `0003_outbox_summary.sql` of the drive databases adds 6 columns to `application`:
`candidate_id`, `state`, `stage`, `district`, `summary_version` and `changed_at`. It also adds 3
triggers.

- `summary_version` (before insert or update): sets `summary_version` and `changed_at`. A new row
  gets version 1. An update raises the version by 1 only when one of these 5 values changes:
  `application_no`, `candidate_id`, `state`, `payment_state` or `stage` (since the drive migrations
  `0018` and `0039` also `edit_count` and `config_version`). Else the version and the
  time stay. A change of `district` alone does not raise the version.
- `summary_outbox` (after insert or update): writes 1 outbox row for each insert and for each
  update that raised the version. The row holds the 8 values, the version and `deleted` false. The
  function runs as its owner, because no login has `insert` on `summary_outbox`.
- `summary_outbox_delete` (after delete, the same function): writes 1 outbox row for each delete.
  Its version is the old version + 1. The payload holds the old values, `candidate_id` null,
  `changed_at` the time of the delete, and `deleted` true.

Code never sets `summary_version` or `changed_at`. A value that code sets has no effect. A row
that was not changed after the migration has `summary_version` 0 and no outbox row. The rebuild
skips it.

### The jobs

The worker runs 3 summary queues, each 1 job at a time, each with its own worker. A long rebuild
does not stop the copy or the statistics.

| Job                | Queue              | When                                              | What it does                                                                                                                                                                                                      |
| ------------------ | ------------------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary-copy`     | `summary-copy`     | Every `SUMMARY_COPY_INTERVAL_SECONDS` (default 5) | Copies the unprocessed outbox rows of each ready drive to `candidate_summary`, in batches of `SUMMARY_BATCH_SIZE` rows, then marks them processed.                                                                |
| `drive-statistics` | `drive-statistics` | Every minute                                      | Counts the applications of each ready drive by stage, state, category (`caste`; UR with the answer "EWS: yes" counts as `EWS`), gender, district and post. It writes `drive_statistic` and `drive_statistic_run`. |
| `summary-rebuild`  | `summary-rebuild`  | On demand only. It has no schedule.               | Makes the summary rows again from the drive databases, then calculates the statistics again. Use it as a repair (see "The rebuild").                                                                              |

The copy and the statistics have 1 attempt for each job. The next run of the scheduler is the
retry. The scheduler IDs are the job names, so 2 workers do not run a job twice. When the worker
stops, it waits for the jobs that run.

The summary is a copy, so it can be some seconds late. A change of an application shows in
`candidate_summary` after the next copy run, so after about `SUMMARY_COPY_INTERVAL_SECONDS`
seconds when no job waits. The statistics can be up to 1 minute late, and more on a large drive.
`drive_statistic_run.calculated_at` shows the time of the last count.

The copy of one batch works in this order:

1. A drive transaction reads the oldest unprocessed outbox rows (up to the batch size) and locks
   them. A second run skips the locked rows.
2. For each application, the payload with the highest version is used.
3. A central transaction writes the summary rows. It first inserts or updates the rows of the
   payloads with no candidate. Then it clears each candidate that moved to an other application.
   Then it inserts or updates the rows of the payloads with a candidate.
4. The drive transaction marks the outbox rows as processed.

The rules of the write:

- A summary row changes only when the version is higher. It also changes when the version is
  equal and a value differs. This is a repair.
- A lower version never replaces a higher version.
- `candidate_id` of a summary row can be null. A payload with no candidate is written by the
  same rules as each other payload. When the application has no summary row, the copy inserts a
  row with `candidate_id` null. Thus the version of a release is always kept, and an older
  payload with a candidate cannot be written after it.
- The key `(candidate_id, drive_code)` is unique. When a candidate moves to an other application
  of the drive, the copy first sets `candidate_id` of the old summary row to null. The version
  and the other values of that row stay. A later copy or rebuild of that application repairs its
  values.
- The payload of a delete is a payload with no candidate and `deleted` true. The copy writes it by
  the same rules: the summary row gets `deleted` true, `candidate_id` null and the new version.
  When the application has no summary row, the copy inserts the row as a mark. No job deletes a
  summary row. A later payload with a higher version sets `deleted` back to false.
- If the mark fails after the central commit, the next run reads the rows again and counts them
  as `ignored`. This is safe.

The statistics job counts in one drive snapshot (repeatable read, read only). It locks the
statistics of the drive, so 2 runs of the same drive write one after the other. It deletes the
rows that have no group, updates the rows with another count, and inserts the new groups. A group
value can be null. Null is a group of its own. An error of the drive read rolls back the central
transaction, so the old rows stay.

### Audit rows

Each job writes audit rows in the same transaction as its data. The actor is the job name, the
role is `system`, and the object is the drive (`objectType` `drive`, `objectId` the drive code).
The column `new_value` of the `audit_event` row holds only counts.

| Action                       | Database      | Written by                            | `new_value`                                                                                       |
| ---------------------------- | ------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `summary.copy`               | `prb_central` | `summary-copy`                        | `processed`, `written`, `ignored` (`ignored` = processed - written)                               |
| `summary.outbox_processed`   | The drive     | `summary-copy`                        | `processed`                                                                                       |
| `drive_statistics.calculate` | `prb_central` | `drive-statistics`, `summary-rebuild` | `applications`, `groups`, `inserted`, `updated`, `deleted`                                        |
| `summary.rebuild`            | `prb_central` | `summary-rebuild`                     | `read`, `written`, `unchanged`, `newer`, `skipped`; or `deleted` (a batch that marks orphan rows) |

The jobs write one audit row for each batch. The statistics job and the rebuild write nothing to
the drive database. A batch with no outbox row writes no audit row. A batch of the rebuild that
looks for orphan rows writes an audit row only when it marks a row. The triggers `audit_row`
also write an `audit_change` row for each changed summary row, also for a row that a clear
changed.

### The rebuild

The rebuild makes the summary rows again from the drive databases. Use it when:

- a summary row is wrong or missing, or
- a summary row has no application in the drive database (an orphan row, see below).

After a restore of a drive database from a backup, the rebuild does not repair the summary rows
that have a higher version than the drive (see Q7). They stay until the owner decides.

The rebuild reads the applications of each ready drive in batches of `SUMMARY_BATCH_SIZE`, in the
order of the application ID. It writes by the rules of the copy. It also calculates the
statistics of the drive after the last batch, so one rebuild repairs both. The result of a drive
has these counts: `read`, `written`, `unchanged`, `newer` (the summary row has a higher version:
no write), `skipped` (the application has version 0: it was not changed after the migration 0003) and `deleted` (see below). An application with no candidate is not skipped: it gets a
summary row with `candidate_id` null.

After the last batch of a drive, the rebuild marks the orphan rows: the summary rows of the drive
with `deleted` false whose application is not in the drive database. It sets `deleted` true and
`candidate_id` null, and keeps the version. It reads these rows in batches of
`SUMMARY_BATCH_SIZE`. A row changes only when it still has the version that the rebuild read, so
a copy at the same time wins. The count `deleted` of the result is the count of the marked rows.

What the rebuild does not do:

- It never lowers a version.
- It never deletes a summary row.
- It does not mark an outbox row.
- It does not write to the drive database.

The rebuild is safe while the copy runs. A lower version never replaces a higher version, so the
copy and the rebuild can write the same rows.

Start of a rebuild. R1-04 has no command and no screen to start the rebuild (open point O12).
Until a decision is made, a developer adds the job `summary-rebuild` to the queue
`summary-rebuild`, with the data `{}` (all ready drives) or `{ "driveCode": "<code>" }` (one
drive). The data must be one of these 2 forms. Else the job fails with `invalid_job_data`. The
rebuild has no schedule and no start by an API.

### Values

| Variable                        | Values                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `SUMMARY_COPY_INTERVAL_SECONDS` | Optional. 1 to 60. Default 5. Seconds between 2 runs of `summary-copy`.                      |
| `SUMMARY_BATCH_SIZE`            | Optional. 1 to 10000. Default 1000. Outbox rows (copy) or applications (rebuild) in a batch. |

A bad setting stops the worker. The message names the variables and never shows a value.

### Log events

The worker writes JSON log lines. A line holds the drive code and counts only. It never holds a
URL or a value of an application.

| Event                       | Level | Fields                                                                                              | What it means and what to do                                                                                                                               |
| --------------------------- | ----- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary_copy_run`          | info  | the sums of `processed`, `written`, `ignored`; `drivesSkipped`, `drivesUnavailable`, `drivesFailed` | The copy job ended. No action.                                                                                                                             |
| `drive_statistics_run`      | info  | the sums of `applications`, `groups`, `inserted`, `updated`, `deleted`; the 3 drive counts          | The statistics job ended. No action.                                                                                                                       |
| `summary_rebuild_run`       | info  | the sums of `read`, `written`, `unchanged`, `newer`, `skipped`; the 3 drive counts                  | The rebuild ended. No action.                                                                                                                              |
| `summary_drive_unavailable` | error | `job`, `drive`                                                                                      | The drive server does not answer. The job goes on with the next drive. The next run tries again. Check the drive database and the network.                 |
| `summary_drive_failed`      | error | `job`, `drive`, `errorName`, `errorCode`                                                            | One drive failed with an error that is not "does not answer". Read `errorCode`. The outbox rows stay, and the next run tries again. See "Errors".          |
| `summary_job_failed`        | error | `job`, `attempt`, `errorName`, `errorCode`                                                          | An attempt of a job failed (also `drives_failed`). There is no message, because a message can hold a URL. Find the cause with `errorName` and `errorCode`. |

A `drivesSkipped` count is the number of drives that are not `ready`. Those drives get no line.

### Errors

- `drives_failed` (`SummaryJobError`): thrown at the end of a run with at least 1 `failed` drive,
  after the info line. Look for the `summary_drive_failed` lines of the run. The other drives are
  done. The scheduler runs the job again at the next time.
- `invalid_summary_payload`: an outbox row has a payload that the parser refuses (a key is missing
  or is not allowed, or a value has a wrong type). The drive fails on each run and its outbox rows
  stay. The database check of the payload makes this very unlikely. Look at the rows with a
  developer. Do not change the outbox rows by hand.
- `invalid_job_data`: the data of a `summary-rebuild` job is not `{}` or `{ "driveCode": "<code>" }`.
- `invalid_drive_code`: the `driveCode` of a rebuild is not a database name (a lower case letter,
  then up to 52 lower case letters, digits or `_`).
- `drive_not_found`: the `driveCode` of a rebuild has no row in `drive_database`. Nothing is written.
- `drive_not_ready`: the drive of a rebuild is not `ready`. Nothing is written.
- `invalid_batch_size`: the batch size is not a whole number from 1 to 10000. The settings check
  stops this first.

The 4 errors `invalid_job_data`, `invalid_drive_code`, `drive_not_found` and `drive_not_ready`
stop a rebuild before any write. The rebuild has no scheduler. A job that fails is tried again only as far as the options of
the job say.

### Limits

- The outbox has no clean-up (open point O3). The table grows by 1 row for each change of a
  summary value. Processed rows stay.
- The rebuild has no command and no screen (open point O12). See "The rebuild".
- The summary can be late. Do not use it for a decision.
- A candidate that moves to an other application is cleared from the old summary row at the next
  copy or rebuild. Until then, a list can show the old row.
- The migration `0003_outbox_summary.sql` changed during the item. A dev database that was made
  on this branch before the merge must be made again (`docker compose ... down --volumes`, then
  the commands of "Run locally").

## OTP and notifications

A person asks for a one-time password (OTP) by SMS or email and then verifies it. The code is in
`packages/notify` (`@prb/notify`). The OTP service `apps/otp` (its own container, owner decision
O1) has the 2 routes. It changes only Redis and adds a job to the queue `notification`: it never
sends (owner decision O2). The API (`apps/api`) has no route of the OTP service; its candidate
group uses the same OTP code for the password reset and the contact change (see
[Candidate accounts](#candidate-accounts)), and its admin group uses it for the staff password
reset (purpose `staff_password_reset`, R1-45, see [Staff accounts](#staff-accounts)). The worker sends the message and writes 1 row of
`notification_log` for each message. This section tells how it works and what an operator must
do.

### The routes

The 2 routes are public (a person who registers or resets a password has no session). The body is
strict: a body with another key, a missing key or a bad value gives `400` `bad_request`.

Each request of the OTP service with a method other than `GET`, `HEAD` or `OPTIONS` (the 2 routes
and the challenge route) needs the header `Origin` equal to `PORTAL_ORIGIN`, else `403`
`forbidden`, and the type `application/json` (a parameter such as `; charset=utf-8` is allowed),
else `415` `unsupported_media_type` (owner review 2 I2). This is the rule of the candidate group
(1 copy: `originAllowed` of `@prb/http`, and `portalOriginSchema` of `@prb/config` for the
setting): a form of another site cannot ask for OTPs from the browsers of its visitors. 1 guard of `apps/otp`
does both checks before the route: a refused request changes no bot-check counter, no OTP state
and no limit, and adds no job. `GET /health` needs no `Origin`.

| Route                            | Body                                                                      | Answers                                                                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /candidate/v1/otp/request` | `{ "purpose", "channel", "recipient" }`                                   | `202` `{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}` (the values of the settings). `429` `{"error":"too_many_requests","requestId"}` with `Retry-After` (whole seconds, rounded up); at the limit of the day the error is `daily_limit_reached` (R1-122). |
| `POST /candidate/v1/otp/verify`  | `{ "purpose", "channel", "recipient", "code" }`; `code` is 6 ASCII digits | `200` `{"verified":true,"verificationToken":"<43 characters>"}`. `422` `{"error":"otp_invalid","requestId"}` for each failed verify (wrong, expired, used or no code). `429` as above.                                                                                            |

- `purpose`: `registration` or `password_reset`. The service also has `contact_change`, but only
  for a call behind the login (R1-06), and `staff_password_reset` (channel `email`), only for the
  admin group (R1-45). They are not on these routes.
- `channel`: `sms` or `email`.
- `recipient`: a mobile number (`9876500001`, `+91 98765 00001`, `09876500001`, 20 characters or
  less; the 10 digits start with 6 to 9) or an email address (254 characters or less).
- The verification token is valid 1 time, for its purpose, channel and recipient, for
  `OTP_VERIFICATION_TTL_SECONDS`. R1-06 consumes it.
- A `password_reset` for a recipient without an account gives the same answers and writes a state
  of the same form in Redis, but sends no message. Its stored hash is a random value, so no code
  verifies it. Before R1-06 no account exists: a `password_reset` sends no message.
  A limit also does not show: a refused `password_reset` gives the `202` of an accepted request, never
  `429`, and sends no message (R1-122). The log line has `limited`.
- A server error gives `500` `{"error":"internal_error","requestId"}`.
- R1-06: the body of `/otp/request` can also have `botCheck` (the bot check, action
  `otp_request`). Above a free limit, a request without a correct solution gets `428`
  `{"error":"bot_check_required","requestId"}` (see [The bot check](#the-bot-check)).

### Settings

`OTP_HMAC_KEY`, `NOTIFY_JOB_KEY` and `ZEPTOMAIL_API_KEY` are secrets. They come from the secret
manager into the environment (R1-32, R1-33). Never put a real key in a file. The OTP service reads `OTP_PORT`,
`NODE_ENV`, `REDIS_URL`, `REDIS_QUEUE_URL`, `LOG_LEVEL`, `TRUST_PROXY_HOPS` and `PORTAL_ORIGIN`; its only database setting is
`OTP_DIRECTORY_DATABASE_URL` (see [Candidate accounts](#candidate-accounts)). The OTP service, the
candidate group, the admin group and the worker must have the same `REDIS_QUEUE_URL` (or all 4
have none). If not, a job waits on a Redis that no worker reads. The candidate group
of the API reads the OTP settings too (owner answer Q1). It uses the 2 keys, the 10
`OTP_*` numbers, `NOTIFY_ATTEMPTS` and `NOTIFY_BACKOFF_MS` (the options of a job). Since R1-45 the
admin group reads the same settings for the staff password reset: it needs `OTP_HMAC_KEY` and
`NOTIFY_JOB_KEY` with the values of the worker, else it does not start. The worker
uses all settings when `SMS_ADAPTER` or `EMAIL_ADAPTER` is set, and none when both are not set (see
[Adapters](#adapters)).

| Variable                       | Values                                                                                                                                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTP_PORT`                     | Required for the OTP service. 1 to 65535. Its HTTP port (`3100` in development). OTP service only.                                                                                                                                  |
| `OTP_HMAC_KEY`                 | Required. 32 characters or more. The key of the hashes of the codes, the recipients and the tokens.                                                                                                                                 |
| `NOTIFY_JOB_KEY`               | Required. Standard base64 of exactly 32 bytes (44 characters). The AES-256-GCM key of the job data.                                                                                                                                 |
| `OTP_TTL_SECONDS`              | 60 to 900. Default 600. Life of a code.                                                                                                                                                                                             |
| `OTP_MAX_TRIES`                | 1 to 10. Default 5. Verifies for 1 code.                                                                                                                                                                                            |
| `OTP_RESEND_COOLDOWN_SECONDS`  | 30 to 600. Default 60. Time between 2 requests for 1 recipient. The password reset of a candidate has its own wait time; all other purposes have 1 together (R1-122).                                                               |
| `OTP_RECIPIENT_LIMIT`          | 1 to 100. Default 5. Accepted requests for 1 recipient in 1 window. `password_reset`, `staff_password_reset` and all other purposes together each have their own count (R1-122), also for the limit of the day.                     |
| `OTP_RECIPIENT_WINDOW_SECONDS` | 600 to 86400. Default 3600.                                                                                                                                                                                                         |
| `OTP_RECIPIENT_DAY_LIMIT`      | 1 to 100. Default 15. Accepted requests for 1 recipient in 1 day (R1-122). `contact_request` has its own limits. The day is the Indian day (from 00:00 IST).                                                                        |
| `OTP_IP_LIMIT`                 | 1 to 10000. Default 120. Accepted requests from 1 IP address in 1 window.                                                                                                                                                           |
| `OTP_IP_WINDOW_SECONDS`        | 60 to 86400. Default 600.                                                                                                                                                                                                           |
| `OTP_VERIFY_IP_LIMIT`          | 1 to 10000. Default 240. Verifies from 1 IP address in 1 window.                                                                                                                                                                    |
| `OTP_VERIFY_IP_WINDOW_SECONDS` | 60 to 86400. Default 600.                                                                                                                                                                                                           |
| `OTP_VERIFICATION_TTL_SECONDS` | 60 to 1800. Default 600. Life of a verification token.                                                                                                                                                                              |
| `TEST_SERVER_OTP_CODE`         | Only for a test server (R1-139). Not set: each code is random. 6 digits that replace each OTP of the candidates, not of the staff. See "The fixed code of a test server".                                                           |
| `NOTIFY_ATTEMPTS`              | 1 to 10. Default 4. Attempts of 1 job.                                                                                                                                                                                              |
| `NOTIFY_BACKOFF_MS`            | 100 to 60000. Default 2000. First wait before a retry (exponential).                                                                                                                                                                |
| `NOTIFY_CONCURRENCY`           | 1 to 100. Default 20. Jobs at the same time in 1 worker. Worker only.                                                                                                                                                               |
| `SMS_ADAPTER`                  | `fake` or `relay`. Worker only. Not set together with `EMAIL_ADAPTER`: no notification worker.                                                                                                                                      |
| `SMS_RELAY_URL`                | Required with `SMS_ADAPTER=relay`, ignored with `fake`. No default. An `https://` origin: a host name and an optional port, with no path, user, query or fragment. The code adds `/api/Notification/send-smsserv-php`. Worker only. |
| `EMAIL_ADAPTER`                | `memory`, `smtp` or `zeptomail`. Worker only. Not set together with `SMS_ADAPTER`: no notification worker.                                                                                                                          |
| `SMTP_URL`                     | `smtp://` or `smtps://` URL with a host, with no query (`?`) and no fragment (`#`). Required with `EMAIL_ADAPTER=smtp`. Worker only.                                                                                                |
| `ZEPTOMAIL_API_KEY`            | Required with `EMAIL_ADAPTER=zeptomail`, ignored with another adapter. A secret. 16 to 1024 visible ASCII characters with no space: only the key, without `Zoho-enczapikey`. Worker only.                                           |
| `ZEPTOMAIL_API_URL`            | Required with `EMAIL_ADAPTER=zeptomail`, ignored with another adapter. No default. An `https://` origin: a host name and an optional port, with no path, user, query or fragment. The code adds `/v1.1/email`. Worker only.         |
| `EMAIL_FROM`                   | Required. The sender address of the emails. Worker only.                                                                                                                                                                            |
| `SMS_DLT_ENTITY_ID`            | 19 digits. The DLT entity ID. Required with `SMS_ADAPTER=fake`. Optional with `relay`, which does not use it: do not set it, or set 19 digits (an empty value is refused). Worker only.                                             |
| `NOTIFY_ALLOW_FAKE_SENDERS`    | `true` or `false`. Default `false`. `true` allows `fake` and `memory` outside development and test.                                                                                                                                 |

A bad or missing setting stops the service with exit code 1. The message names the variables and
never shows a value.

A change of a key has these results (there is no rotation with 2 keys):

- A new `OTP_HMAC_KEY` makes all open codes and tokens not valid, and changes the Redis keys of
  each recipient and of each IP address (the limits for each recipient and for each IP address
  start again).
- A new `NOTIFY_JOB_KEY` makes each waiting job fail with `invalid_job_payload`. Those persons
  must ask again after the cooldown.

### The fixed code of a test server

`TEST_SERVER_OTP_CODE` (R1-139, owner decision of 2026-12-28) is for a demonstration with invented
candidates, when no SMS and no e-mail goes out. The OTP service and the candidate group must have
the same value. Do not give it to the admin group.

- With `NODE_ENV=production`, the 2 services start with it only when the host of `PORTAL_ORIGIN` has
  the word `test` or `demo` between dots or hyphens (for example `test.prb.example`). With another
  host they stop at the start. So the production portal must not have such a host. With
  `NODE_ENV=development` or `test`, a portal on the same computer is accepted too.
- Each start writes 1 log line `test_server_code_enabled` (`warn`), without the code.
- The other rules stay: the life of a code, the tries, the waits and the limits.
- The staff password reset always uses a random code.
- A person who knows the code can pass each OTP step of each candidate. Keep real personal data off
  this server, and let only known addresses open it.

### Limits and Redis keys

Each change of Redis is 1 atomic script. A refused request changes no key. When more than 1 limit
refuses a request, `Retry-After` is the longest wait. A window is fixed: its number is
`floor(epoch seconds / window seconds)`. A key or a value never holds a code, a recipient, a token
or an IP address: `<recipient hash>`, `<token hash>` and `<IP hash>` are HMAC-SHA256 values with
`OTP_HMAC_KEY`. `<IP hash>` is the HMAC-SHA256 of the text `ip:<IP limit key>` (64 hex characters,
R1-71).

| Key                                                    | Content                                                                                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `otp:state:<purpose>:<recipient hash>`                 | Hash with `hash` (of the code), `expiresAt`, `tries`. A new request replaces the code.                                                                           |
| `otp:cooldown:<recipient hash>`                        | The end of the cooldown (epoch ms), for all purposes but `password_reset`.                                                                                       |
| `otp:cooldown:password_reset:<recipient hash>`         | The end of the cooldown of `password_reset` (epoch ms, R1-122).                                                                                                  |
| `otp:rcpt:[<reset>:]<recipient hash>:<window number>`  | Accepted requests for the recipient in the window. `<reset>` is `password_reset` or `staff_password_reset`; the other purposes have no name in the key (R1-122). |
| `otp:rcpt-day:[<reset>:]<recipient hash>:<day number>` | Accepted requests for the recipient in the day (R1-122).                                                                                                         |
| `otp:ip:req:<IP hash>:<window number>`                 | Accepted requests from the IP address in the window.                                                                                                             |
| `otp:ip:verify:<IP hash>:<window number>`              | Verifies from the IP address in the window (also a verify with no code to verify).                                                                               |
| `otp:token:<token hash>`                               | Hash with `binding` (purpose and recipient hash) and `expiresAt` of a verification token.                                                                        |

- The IP limit key of an IPv4 address is the address. Of an IPv6 address, it is the `/64` network
  (`2001:db8:1:2::/64`). The OTP service reads the address of the caller with `TRUST_PROXY_HOPS`.
- The try that reaches `OTP_MAX_TRIES` removes the state. A right code on that try still verifies.
- Each key has a TTL for the clean-up only: the life of its value plus 60 s. A decision never uses
  a TTL.
- Redis must run without cluster mode (or with 1 shard) and with the policy `noeviction`. A
  restart without persistence removes the limits and the open codes (R1-33).
- The `otp:*` keys are on the Redis of `REDIS_URL`. The keys `<prefix>:notification:*` and all
  other BullMQ keys are on the Redis of `REDIS_QUEUE_URL` (R1-39).

Upgrade note (R1-71): before R1-71 the keys of the IP limit were
`otp:ip:<kind>:<IP limit key>:<window number>`, with the address in clear. After the deploy of
R1-71 these old keys are not read. There is no migration script. Each old key expires after its
window + 60 s (660 s with the defaults). Thus the IP limits start again for 1 window at the
deploy: in that window, 1 IP address can get at most 2 times `OTP_IP_LIMIT` requests and 2 times
`OTP_VERIFY_IP_LIMIT` verifies. Deploy the OTP service and the 2 API groups together: an old and a
new replica do not share a count. Deploy at a time with few candidates.

### The queue and the retry rule

The OTP service adds 1 job `send` to the queue `notification` for each accepted request. The job data is
`{ v: 1, enc }`: the payload is encrypted with `NOTIFY_JOB_KEY` (AES-256-GCM, bound to the job ID).
Only the OTP service and the worker can read it. An OTP job has the priority 1, another message 10.

| Result of a send                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What the worker does                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 1 row `sent`. Log `notification_sent`.                                                                                                                                          |
| Transient error: `transient_send_error` (also an SMTP connection error, a time-out or an answer 4xx; also a ZeptoMail connection error, time-out (10 s), answer 429 or 5xx; also an SMS relay connection error, time-out (10 s), answer 429 or 5xx), or `send_error` (an adapter error of another class)                                                                                                                                                                                                                                                                                                                                                                                      | Retry after `NOTIFY_BACKOFF_MS`, then after 2 times, 4 times ... that wait, up to `NOTIFY_ATTEMPTS` attempts. Log `notification_retry`. After the last attempt: 1 row `failed`. |
| Permanent error: `permanent_send_error` (also an SMTP answer 5xx; also each other ZeptoMail answer 3xx or 4xx; also each other SMS relay answer 3xx or 4xx), `smtp_tls_required` (the server has no TLS, see [Adapters](#adapters)), `zeptomail_key_refused` (answer 401), `zeptomail_unexpected_answer` (a 2xx answer without the code `EM_104`), `sms_relay_ip_refused` (answer 403), `sms_relay_not_accepted` (a 2xx answer without the status `OK`), `sms_relay_number_failed` (the status `OK`, but a state of the number that is not `success`), `sms_template_not_registered` (the text waits for approval, or the header is not `WBPRBR`), or a template error (a `NotifyError` code) | No retry. 1 row `failed` with the code as `error_code`. Log `notification_failed`.                                                                                              |
| The OTP expired before the send                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No send. 1 row `expired`. Log `notification_expired`.                                                                                                                           |
| The job data cannot be read (`invalid_job_payload`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | No retry and no row (the recipient is not known). Log `notification_failed`.                                                                                                    |
| A row for the job exists already                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | No send. Log `notification_duplicate`.                                                                                                                                          |
| The log row cannot be written (`log_store_error`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Retry as a transient error.                                                                                                                                                     |

A send is "1 time or more": if the row insert fails after a send, the retry sends the same code
again. BullMQ keeps the last 1000 completed and the last 5000 failed jobs.

### Adapters

| Channel | Adapter     | Provider    | Use                                                                                        |
| ------- | ----------- | ----------- | ------------------------------------------------------------------------------------------ |
| `sms`   | `fake`      | `fake`      | Development and tests. Keeps the messages in the memory of the worker and sends nothing.   |
| `sms`   | `relay`     | `relay`     | The SMS relay (`SMS_RELAY_URL`). See [SMS relay](#sms-relay).                              |
| `email` | `memory`    | `memory`    | Development and tests. Keeps the messages in the memory of the worker and sends nothing.   |
| `email` | `smtp`      | `smtp`      | An SMTP server (`SMTP_URL`). Outside development and test, TLS is required (see below).    |
| `email` | `zeptomail` | `zeptomail` | The ZeptoMail API (`ZEPTOMAIL_API_URL`, `ZEPTOMAIL_API_KEY`). See [ZeptoMail](#zeptomail). |

TLS for the email connection (owner decision O15): with a `NODE_ENV` that is not `development` or
`test`, the SMTP adapter requires TLS. A `smtps://` URL uses TLS from the start. A `smtp://` URL
must get STARTTLS (`requireTLS`). The adapter checks the certificate and uses TLS 1.2 or later. A
server without TLS gets no message: the job fails at once with the code `smtp_tls_required` (no
retry, 1 row `failed`). In development and test (Mailpit) TLS is not required. `SMTP_URL` with a
query or a fragment is refused in each `NODE_ENV`: nodemailer reads options from the query (for
example `ignoreTLS`), and they would win over the TLS rule.

With a `NODE_ENV` that is not `development` or `test`, the worker refuses `fake` and `memory`.
Owner decision O7: `NOTIFY_ALLOW_FAKE_SENDERS=true` allows them, for example on a staging system
or for a load test. Then the worker writes 1 log line `notification_fake_senders_enabled` (`warn`,
with `smsAdapter` and `emailAdapter`) at each start of the notification worker: an adapter `fake`
or `memory` sends no real message. The value must be exactly `true` or `false`; another value stops
the start. The OTP service does not read this setting.

A production worker sets `SMS_ADAPTER=relay`, and `EMAIL_ADAPTER` to `zeptomail` or `smtp`. It
starts without `NOTIFY_ALLOW_FAKE_SENDERS`. The relay adapter does not send an SMS text that waits
for approval (see [SMS relay](#sms-relay)).

A worker can also have neither `SMS_ADAPTER` nor `EMAIL_ADAPTER` (not set, or empty). Then the
worker starts without the notification worker and reads no other notify setting (the 2 keys are not
necessary). The audit and summary jobs run. At the start, the worker writes 1 log line
`notification_worker_disabled` (`warn`). The jobs of the queue `notification` wait until a worker
with adapters starts. When only 1 of the 2 adapter settings is set, the start stops and the
message names the other.

#### ZeptoMail

Each e-mail shows the sender name "West Bengal Police Recruitment Board" (`EMAIL_FROM_NAME`, also with
`smtp`) and the address of `EMAIL_FROM`.

The adapter sends `POST <ZEPTOMAIL_API_URL>/v1.1/email` with the header
`Authorization: Zoho-enczapikey <key>`. The body has only the plain text, and click and open
tracking are off. The adapter follows no redirect. The time limit of a call is 10 s, and the adapter
reads at most 64 KiB of the answer.

- **Accepted is not delivered.** `sent` in `notification_log` means that ZeptoMail accepted the
  message (code `EM_104`). `provider_message_id` is the `request_id` of ZeptoMail, or `unknown`.
  The delivery is visible only in the ZeptoMail console.
- **A second message.** After a time-out the worker tries again, and ZeptoMail has no duplicate
  protection. Thus 1 person can get the same message 2 times. Both messages have the same
  `client_reference`: the `job_id` of `notification_log`.
- **To change the ZeptoMail key:**
  1. Make a new key in the ZeptoMail console.
  2. Put it in the secret manager as `ZEPTOMAIL_API_KEY`.
  3. Start the worker again.
  4. Send 1 test message (see below).
  5. Delete the old key in the console.

  Waiting jobs stay in the queue and go out with the new key.

- **When ZeptoMail does not answer:** each job tries again (`notification_retry` with
  `transient_send_error`), and after the last attempt it gets 1 row `failed`. A failed OTP is not
  sent later: the person asks again. Check the status page of the provider and the outgoing HTTPS of
  the worker.
- **`zeptomail_key_refused`:** the key is wrong, deleted or of another agent. There is no retry.
  Change the key.
- **`zeptomail_unexpected_answer`:** ZeptoMail answered 2xx without `EM_104`. There is no retry,
  because ZeptoMail could have accepted the message. Find the `client_reference` in the ZeptoMail
  console.

The command for 1 test message (after `pnpm build`):

```bash
pnpm --filter @prb/notify cli send-test-email --to <address> --reason <text>
```

In the worker container, use
`node node_modules/@prb/notify/dist/cli.js send-test-email --to <address> --reason <text>`. The
command uses the settings of the worker and `CENTRAL_DATABASE_URL`, and refuses
`EMAIL_ADAPTER=memory`. It first writes 1 `audit_event` row (`notification.test_email`, with the
reason, the provider and the masked address). Without the row, nothing is sent. The reason must not have the address or a key. It tries 1 time and
writes no `notification_log` row. Its lines have only the masked address, but `pnpm` prints the full
command line with the address and the reason. The result is 1 JSON line:

| Result                 | Line                                                                                          | Exit code |
| ---------------------- | --------------------------------------------------------------------------------------------- | --------- |
| Accepted               | `test_email_accepted` with `provider`, `recipient` (masked), `providerMessageId`, `reference` | 0         |
| Not accepted           | `test_email_failed` with the code in `error`, and `reference`                                 | 1         |
| No audit row, not sent | `test_email_failed` with `error` `audit_log_error`, and `cause`                               | 1         |

`reference` is the `client_reference` of the message and the `request_id` of the audit row. A bad
argument or setting gives 1 text line and exit code 1.

#### SMS relay

The adapter sends `POST <SMS_RELAY_URL>/api/Notification/send-smsserv-php` as JSON, with no login.
`senderId` is `<header>#<DLT template ID>#implicit`, and the number has 10 digits. The adapter
follows no redirect. The time limit of a call is 10 s, and the adapter reads at most 64 KiB of the
answer.

- **The guard.** The adapter sends only a registered text with the header `WBPRBR`. It refuses each
  other message with `sms_template_not_registered`, with no request and no retry. Today these are
  the 3 codes of the text WBPRB_ACC_ALERT, which waits for approval (see
  [DLT values](#dlt-values)): each SMS gets 1 row `failed`, and the action of the candidate does not
  fail. A notice that also has an e-mail still goes out by e-mail: also the notice of a change of the
  mobile number (R1-120, see [Notices](#notices)).
- **Before each deploy,** run the check of the SMS templates (after `pnpm build`):

  ```bash
  pnpm --filter @prb/notify cli check-sms-templates
  ```

  In the worker container, use `node node_modules/@prb/notify/dist/cli.js check-sms-templates`. The
  command needs no setting, no database and no network, and it sends nothing. It prints 1 JSON line
  for each SMS template, with `code`, `approvedText`, `dltTemplateId` (`null` when the text is not
  registered) and `registered`. The exit code 0 means that each template is registered. The
  exit code 1 means that a template is not registered: the lines with `"registered":false` show
  which one. The relay adapter does not send these SMS. The worker writes the same codes in the log
  line `sms_templates_not_registered` at each start with `SMS_ADAPTER=relay`.

- **The IP list.** The relay permits only the IP addresses on its list. The worker needs a
  fixed outgoing IP address (R1-32), and the company team puts it on the list.
- **`sms_relay_ip_refused`:** the relay answered 403: the IP address of the worker is not on the
  list. There is no retry. Tell the company team.
- **Accepted is not delivered.** `sent` in `notification_log` means that the relay answered 2xx with
  the status `OK`, and with no other state of the number than `success`. `provider_message_id` is the `msgid` of the relay, or `unknown`. The portal does
  not get a delivery report.
- **A second message.** After a time-out the worker tries again, and the relay has no request ID.
  Thus 1 person can get the same SMS 2 times.
- **When the relay does not answer:** each job tries again (`notification_retry` with
  `transient_send_error`), and after the last attempt it gets 1 row `failed`. A failed OTP is not
  sent later: the person asks again. Check the outgoing HTTPS of the worker, then tell the company
  team.
- **`sms_relay_not_accepted`:** the relay answered 2xx without the status `OK`. There is no retry,
  because the relay could have accepted the message.
- **`sms_relay_number_failed`:** the relay answered with the status `OK`, but the state of the number
  is not `success`. There is no retry. The log does not have the state. Tell the company team the
  time and the template ID.
- **The speed.** `NOTIFY_CONCURRENCY` is the only control of the number of requests at the same
  time in 1 worker process. The relay has no speed limit: it passes each message to the SMS gateway
  at once. The worker has no limit of SMS for each second. This is a
  risk that the owner accepted (2026-12-23): if the gateway refuses many SMS at one time, some can
  be lost.

The command for 1 test SMS (after `pnpm build`):

```bash
pnpm --filter @prb/notify cli send-test-sms --to <10 digit mobile number> --reason <text>
```

In the worker container, use
`node node_modules/@prb/notify/dist/cli.js send-test-sms --to <10 digit mobile number> --reason <text>`.
Use this command on staging to check the number format and the answer of the relay. It uses the
settings of the worker and `CENTRAL_DATABASE_URL`, and refuses `SMS_ADAPTER=fake`. It first writes 1
`audit_event` row (`notification.test_sms`, with the reason, the provider and the masked number).
Without the row, nothing is sent. The reason must not have the number or a key. The command sends 1
fixed approved text with the word `TEST` in place of the code and the time. It tries 1 time and
writes no `notification_log` row. Its lines have only the masked number, but `pnpm` prints the full
command line with the number and the reason. The result is 1 JSON line:

| Result                 | Line                                                                                        | Exit code |
| ---------------------- | ------------------------------------------------------------------------------------------- | --------- |
| Accepted               | `test_sms_accepted` with `provider`, `recipient` (masked), `providerMessageId`, `reference` | 0         |
| Not accepted           | `test_sms_failed` with the code in `error`, and `reference`                                 | 1         |
| No audit row, not sent | `test_sms_failed` with `error` `audit_log_error`, and `cause`                               | 1         |

`reference` is the `request_id` of the audit row. The relay does not get it. A bad argument or
setting gives 1 text line and exit code 1.

### The table `notification_log`

`prb_central` has 1 row for each message (migration `0004_notification_log.sql`). The columns are
`job_id` (unique), `purpose`, `channel`, `template_code`, `dlt_template_id` (required for a sent SMS),
`recipient_masked` (`98******01`, `kn***@example.test`), `status` (`sent`, `failed`, `expired`),
`provider`, `provider_message_id`, `attempts`, `error_code`, `queued_at` and `finished_at`.

Since R1-113 (owner decision D1 of 2026-12-23, migration `0033_notification_text.sql`) the row also
has the message, for questions of candidates and for queries:

| Column         | Content                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `subject`      | The subject of an e-mail. Null for an SMS.                                                      |
| `message_text` | The text that the worker gave to the provider. An OTP is there in clear.                        |
| `recipient`    | The full recipient in normal form: 10 digits, or the e-mail address in small letters.           |
| `expires_at`   | The end time of an OTP. Null for the other messages. An OTP row without it counts as not ended. |

- `sent`, `failed` and `expired` rows all have the text. Read `status` to know if it was sent.
- The staff password reset (purpose `staff_password_reset`) has `******` in place of its code. The
  message itself has the code.
- The text is null when it cannot be made (a template error, see `error_code`) or when it has the
  character U+0000, which PostgreSQL cannot store. The row is there all the same.
- An SMS that is not sent because its text waits for approval (`sms_template_not_registered`) has a
  `failed` row with its text.
- A row from before this migration has no text and cannot get one later.
- A `failed` or `expired` SMS whose template is not known has a null `dlt_template_id`.
- The index `notification_log_recipient_idx` is for a search by recipient and time. The search page
  is below (R1-114).
- Run `cli bootstrap` (it makes the login `prb_admin`, R1-117), then the migration, then start the new
  worker. The migration fails with no change when `prb_admin` does not exist.
- **The table and its backups are personal data, with codes.** A code ends after
  `OTP_TTL_SECONDS` (10 minutes), so an old backup has no live code. No job deletes a row. The
  retention period is 10 years after the end of the recruitment (design §19, item 3).
- **Keep the text out of the server log of PostgreSQL.** The worker sends it as a bound parameter.
  On the central server, keep `log_parameter_max_length = 0` and
  `log_parameter_max_length_on_error = 0`, and do not run `auto_explain` with parameter logging. A
  refused insert can still write "Failing row contains" with the text to the server log.

- `prb_app` can insert a row and select only the column `job_id` (the worker looks for the row of a
  job). It cannot read a message, because the text of a live OTP is in clear. `prb_admin`, the login
  of the admin group, can select the table, for the search page. No login can change or delete a row.
  `prb_read` has no right.
- Owner decision O5: a message writes only its `notification_log` row, with no `audit_event` row
  and no `audit_change` row. The table has the audit trigger `audit_truncate` and no trigger
  `audit_row`. This exception is a fixed name in the trigger check: a trigger `audit_row` on the
  table is the problem `audit_row_not_allowed`.
- An OTP request and a verify write no table. The OTP service writes log lines only (owner
  decision O4).

### The search of the saved messages

`POST /admin/v1/messages/search` of the admin group (R1-114, owner decision D2 of 2026-12-23) finds
the messages. It needs the permission `message.search`. The console page is `/messages`.

- The JSON body is `{ "kind", "value" }`, never a query parameter. `kind` is `mobile`, `email` or
  `application_no`. The value must be complete: there is no search by a part.
- A message has no application number. A search by application number finds the candidate of the
  number (in all drives), then the messages to the mobile number and the e-mail address that the
  account has **now**. To find a message to an old number, search by that number. When the number
  belonged to another person before, the result also has the messages to that person.
- The answer is `{ kind, applicationFound, more, items }` with at most 100 messages, newest first.
  `applicationFound` is `null` for the other 2 kinds. `more` is `true` when there are more messages.
- Each item has the masked recipient, the status, the provider data, the subject and the text.
  `textState` tells about the text:

| `textState` | Meaning                                                                                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shown`     | `text` has the message.                                                                                                                                    |
| `code_live` | The message has a code that can still work. `subject` and `text` are `null`. `codeEndsAt` is the time from which the text shows, or `null` when not known. |
| `not_saved` | The row has no text.                                                                                                                                       |

- The database query hides the code, so the API never has the text of a live code. The text shows
  60 seconds after the end time of the code. A message with an unknown template and no end time, or an
  OTP row with no end time, stays hidden.
- A row from before R1-113 has no recipient: no search finds it.
- A message to a staff member is found by the e-mail address of that person.
- Each answer with `200` writes 1 audit event `message.search` with the kind, the number of results,
  the message IDs and, for an application number, the candidate IDs. It never has the search text, a
  recipient or a message. When the event cannot be written, there is no answer. A refused search
  (`400`, `401`, `403`) writes no event.
- An error of the database gives `500` and 1 log line `message_search_error` with no value.

### Log events

No line holds a code, a token, a full recipient, a message text, a key or the message of an
error. Only the row of `notification_log` has the text and the full recipient.

| Event                               | Level | Fields                                                                                                               | What it means and what to do                                                                                                                                      |
| ----------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `otp_request`                       | info  | `purpose`, `channel`, `recipientMasked`, `ip`, `result` (`accepted`, `limited`), `requestId`                         | OTP service. A request. Many `limited` lines from 1 `ip` can be an attack.                                                                                        |
| `otp_verify`                        | info  | the same; `result` `verified`, `invalid` or `limited`                                                                | OTP service. A verify. Many `invalid` lines for 1 recipient can be a guess attack.                                                                                |
| `otp_request_failed`                | error | `errorName`, `errorCode`, `requestId`                                                                                | OTP service. The request gave `500` (for example Redis does not answer). Check Redis.                                                                             |
| `otp_verify_failed`                 | error | `errorName`, `errorCode`, `requestId`                                                                                | OTP service. The verify gave `500`. Check Redis.                                                                                                                  |
| `notification_sent`                 | info  | `jobId`, `attempt`, `channel`, `templateCode`, `purpose`, `provider`                                                 | Worker. The message is sent. No action.                                                                                                                           |
| `notification_retry`                | warn  | the same and `errorCode`                                                                                             | Worker. An attempt failed; BullMQ tries again. Check the provider when it comes often.                                                                            |
| `notification_expired`              | warn  | the same                                                                                                             | Worker. The OTP expired in the queue. Many lines: the worker is too slow or stopped.                                                                              |
| `notification_duplicate`            | warn  | the same                                                                                                             | Worker. The job ran again after its row was written. No action.                                                                                                   |
| `notification_failed`               | error | `jobId`, `attempt`, `errorCode`, the payload fields when readable; `errorName` and `causeCode` for `log_store_error` | Worker. The message is not sent. Read `errorCode`. `invalid_job_payload` after a key change is expected (see Settings).                                           |
| `notification_fake_senders_enabled` | warn  | `smsAdapter`, `emailAdapter`                                                                                         | Worker, at each start with `NOTIFY_ALLOW_FAKE_SENDERS=true`. An adapter `fake` or `memory` sends no real message. Expected on a staging system only.              |
| `sms_templates_not_registered`      | warn  | `templateCodes`                                                                                                      | Worker, at each start with `SMS_ADAPTER=relay` when an SMS text waits for approval. The relay adapter does not send these templates. See [SMS relay](#sms-relay). |

### DLT values

The SMS templates are in `packages/notify/src/templates.ts`. Each one sends exactly 1 of the 5
approved texts of the Board, with the DLT template ID of that text and the header `WBPRBR`. 1 of
the 5, WBPRB_ACC_ALERT, still waits for approval. Never change a word, a space or a point of a
text. The texts are in English only, and no message has a password. A value has 1 to 30 characters.

| Approved text        | Text                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WBPRB_OTP_VALIDATE` | `Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is {#var#} valid upto {#var#}. Please do not share it with anyone. WBPRBR` |
| `WBPRB_ACC_`         | `Your account creation is successful. UID: {#var#}, PWD: {#var#} for West Bengal Police Recruitment Board. Thank you.`                                          |
| `WBPRB_APPLSUB`      | `Your Application form Sl.No - {#var#} is successfully submitted for West Bengal Police Recruitment Board. Refer this no for any further communication. WBPRB`  |
| `WBPRB_newpwd`       | `Your new password for the UID : {#var#} is {#var#} for West Bengal Police Recruitment Board. Thank you.`                                                       |
| `WBPRB_ACC_ALERT`    | `A change of your {#var#} for West Bengal Police Recruitment Board was {#var#}. If it was not you, contact the WBPRB helpdesk at once. WBPRB`                   |

| SMS template code                | Approved text        | DLT template ID       | Values, in order                            |
| -------------------------------- | -------------------- | --------------------- | ------------------------------------------- |
| `otp_registration_sms`           | `WBPRB_OTP_VALIDATE` | `1207166005457296983` | the code; the end time                      |
| `otp_password_reset_sms`         | `WBPRB_OTP_VALIDATE` | `1207166005457296983` | the code; the end time                      |
| `otp_contact_change_sms`         | `WBPRB_OTP_VALIDATE` | `1207166005457296983` | the code; the end time                      |
| `otp_application_edit_sms`       | `WBPRB_OTP_VALIDATE` | `1207166005457296983` | the code; the end time                      |
| `otp_contact_request_sms`        | `WBPRB_OTP_VALIDATE` | `1207166005457296983` | the code; the end time                      |
| `account_registered_sms`         | `WBPRB_ACC_`         | `1207166005430640863` | the registration number; `as chosen by you` |
| `account_password_changed_sms`   | `WBPRB_newpwd`       | `1207166005406234130` | the registration number; `now active`       |
| `account_security_notice_sms`    | `WBPRB_ACC_ALERT`    | waits for approval    | `contact details`; `completed`              |
| `application_complete_sms_en`    | `WBPRB_APPLSUB`      | `1207166005441553170` | the application number                      |
| `application_complete_sms_bn`    | `WBPRB_APPLSUB`      | `1207166005441553170` | the application number                      |
| `application_edited_sms_en`      | `WBPRB_APPLSUB`      | `1207166005441553170` | the application number                      |
| `application_edited_sms_bn`      | `WBPRB_APPLSUB`      | `1207166005441553170` | the application number                      |
| `contact_request_warning_sms_en` | `WBPRB_ACC_ALERT`    | waits for approval    | `contact details`; `requested`              |
| `contact_request_done_sms_en`    | `WBPRB_ACC_ALERT`    | waits for approval    | `contact details`; `completed`              |

- **The `_bn` codes** (SMS and e-mail) give the English text. No new job uses them: they stay only
  for a job that waits in the queue at the deploy.
- **A text that waits for approval** has `registered: false` and a placeholder ID, because
  `notification_log` needs 19 digits. The `fake` adapter sends it, and the `relay` adapter refuses
  it (see [SMS relay](#sms-relay)). When the text has its DLT template ID, put the ID and
  `registered: true` in `APPROVED_SMS_TEXTS` of `templates.ts`.
- **The start check.** The OTP service and the worker refuse to start when an SMS template has no
  valid DLT template ID (19 digits) or header, or when a registered text has a placeholder ID.
- **The end time of an OTP SMS** is the time when the code expires, in Indian time, as
  `dd/MM/yyyy HH:mm:ss`. It comes from the job, so it does not depend on the settings of the worker.
- **The OTP e-mails** give the life of a code from `OTP_TTL_SECONDS` (owner review 2 M6):
  `Math.floor(OTP_TTL_SECONDS / 60)` minutes, at least 1, so a text never gives more time than the
  code has ("1 minute" for 1). The worker makes these texts from its own `OTP_TTL_SECONDS`
  (`templatesFor` of `@prb/notify`), so the OTP service, the 2 groups of the API and the worker must
  have the same value.

Do not copy a secret of the legacy system into the repository.

### Dev emails (Mailpit)

With `.env.example`, the worker sends the emails to Mailpit of the dev stack (SMTP 1025). Open
`http://127.0.0.1:8025` to read them. The code of the staff password reset (R1-45, the template
`otp_staff_password_reset_email`) is there too. The fake SMS adapter keeps the SMS messages in the memory of
the worker only.

## Candidate accounts

A candidate has 1 account for all drives (R1-06). The account has a registration number, a name,
a date of birth, a mobile number, an e-mail address and a password. The mobile number and the
e-mail address are each unique, and each has an OTP. The candidate logs in with the mobile number
or the registration number. Aadhaar is not in this item: it comes with the profile in R1-12
(owner answer Q10). The code is in `apps/api/src/account`, `packages/accounts` (`@prb/accounts`:
the password rules, the Argon2id hash, the name and date rules, the SQL of `candidate_account`)
and `packages/bot-check` (`@prb/bot-check`).

### Settings

The candidate group of the API (`apps/api`, `API_GROUP=candidate`) reads the settings of the
table below, and the OTP settings and the bot-check settings. The admin group reads none of them,
except the 3 Argon2 settings (see [Staff accounts](#staff-accounts)).
The OTP service reads the bot-check settings and `OTP_DIRECTORY_DATABASE_URL`.

The OTP service and the candidate group must have the same `REDIS_URL`, `OTP_HMAC_KEY`,
`NOTIFY_JOB_KEY` and `BOT_CHECK_HMAC_KEY`. The Redis of `REDIS_URL` must have the policy
`noeviction` (`maxmemory-policy noeviction`): it holds the OTP state, the sessions, the drafts, the
locks and the bot-check marks, and an evicted key would end a session or a lock early. The session
generation keys `sess:gen:<h>` have no TTL: an evicted generation would let a value come back
(runbook 10).

`SESSION_HMAC_KEY` and `BOT_CHECK_HMAC_KEY` are secrets. They come from the secret manager into
the environment. Never put a real key in a file. A bad or missing setting stops the service with
exit code 1. The message names the variables and never shows a value. The Argon2 settings are
inside the limits that the verify of a stored hash accepts (memory 8 to 1048576 KiB, time 1 to 10,
parallelism 1 to 16). A right login makes a new hash with the settings when the stored hash has
lower settings (1 audit row `account.password_rehash`).

The login limit (R1-46, ASVS 2.2.1) is only in Redis. It has 2 layers (R1-72):

- The visible layer. Each login text (the mobile number, the registration number, or a text with
  no account) has its own subject, `login:<text>`. Only the pair delay and the account lock of this
  layer give `429` with `Retry-After`.
- The hidden layer. The account has a hidden counter of the tries of both login texts, with the
  subject `account:<account ID>`. A login text with no account has a decoy counter of the text,
  with the subject `decoy:<text>`, so the Redis work is the same for a known and an unknown text.

Each login takes 1 try on the visible layer and then, only when the visible layer allows it, 1 try
on the hidden layer. When only the hidden counter refuses, the login gets `401` `unauthorized`, the
answer of a wrong password, with no password check, no session and 1 verify of the dummy hash. Thus
the answer does not show that 2 login texts are 1 account. During such a hidden delay or lock, the
right password with the other login text of the account also gets `401`, until the delay or the
lock ends (60 s for the account lock, 60 s to 900 s for a delay of 1 IP address). The total of the
password checks of 1 account stays at the limits of R1-46. Each subject of each layer has 2
counters:

- The pair counter: the subject and the IP address of the request (an IPv4 address, or the `/64`
  network of an IPv6 address). The 5th wrong try (`LOGIN_MAX_FAILURES`) from 1 IP address sets a
  delay of 60 s (`LOGIN_DELAY_BASE_SECONDS`), and each next wrong try from that address doubles it:
  60, 120, 240, 480, then 900 s (`LOGIN_LOCK_SECONDS`, the cap). The delay stops only that IP
  address: the owner logs in from another address.
- The account counter: the subject from all IP addresses. The 20th wrong try
  (`LOGIN_ACCOUNT_MAX_FAILURES`) locks the subject for 60 s (`LOGIN_ACCOUNT_LOCK_SECONDS`) for all IP
  addresses.

**The limit of the account lock.** 1 lock is short, but an attacker can repeat it. The account
count stays at 20 or more while the tries come inside the window, so 1 more wrong try just after
the end of a lock sets the next lock. With about 6 IPv4 addresses or IPv6 `/64` networks, 1 try
each minute never sets a pair delay (each address gets about 2 tries in 900 s, fewer than 5). So
the attacker keeps the account locked almost all the time, for as long as the attack lasts, with
about 60 tries an hour. The real user then gets `429` at almost each try, also from a new IP
address (or `401` with the other login text, R1-72). A password reset (or, for a staff account,
an unlock or a 2FA reset) clears the count, but 20 more tries lock the account again. The repair is the cookie of a trusted device (R1-70,
see "Trusted devices" below): a trusted device (a browser that signed in before) signs in
during an account lock, so the attack no longer stops the owner on that device. A new device of
the owner still gets `429` during the lock. Watch the metric `prb.login.locks` with `scope` `account`, the
metric `prb.login.trusted` and the log lines `login_locked` and `login_lock_trusted` (the audit
rows `account.login_locked` come at most 1 time in each window, see below).

The window of each counter is `LOGIN_FAILURE_WINDOW_SECONDS` from the last try: a try after the end
of the window is try 1 of a new window. A try counts before the hash, so tries at the same time
cannot pass the limit. A login that the visible layer delays or locks gets `429`
`too_many_requests` with `Retry-After`, after 1 verify of the dummy hash: a wrong password, an
unknown login and a locked login thus give the same answer after the same hash work (Review Focus
5). A login that the visible layer refuses is not a try. A login that only the hidden layer refuses
stays 1 try of the visible layer, and gives 1 log line `login_refused` with `layer` `account`. A
right password clears both layers of its login text (not the counters of the other login text): the
delay of its IP address and the account count of the visible subject and of the hidden subject. The
new delays and locks of the 2 layers in 1 request give 1 log line `login_locked` and 1 count in the
metric `prb.login.locks` for each scope. The first new delay or lock of an account (or of a login
text with no account) and a scope in a window also writes 1 audit row `account.login_locked` with
`new_value` `{ "scope", "seconds" }` (`scope` `account_ip` for a delay, `account` for the account
lock; the account as the actor, or anonymous with no account), also when the try then ends in a
`500`. The next delays and locks of the same account (or login text) and scope in the next
`LOGIN_FAILURE_WINDOW_SECONDS` write no audit row (owner review of 2026-12-16): a spray of wrong
tries over many login texts cannot grow the audit table with 1 row for each lock. The mark of the
window is the Redis key `login:lim:m:<h>` of the hidden subject; a failed audit write deletes it
again, and an unlock deletes it. A password reset clears the account and its 2 login texts (the
counters of `account:<account ID>`, of the mobile number and of the registration number) and writes
1 audit row `account.login_unlock` (`new_value` `{ "by": "password_reset" }`) when a delay or a lock
of one of them was there. The change of password (`PUT /candidate/v1/account/password`) uses only
the counters of the account (`account:<account ID>`) with the IP address of the request. Its
refusal stays `429` with `Retry-After` (the caller has a session). A delay or a lock that the
change of password sets is in the hidden layer: a login then gets `401`, not `429`.

**Deployment of R1-72.** No migration. The existing keys of `account:<account ID>` stay valid as
the hidden layer, and the existing keys of `login:<text>` of a text with no account are the visible
layer. The decoy keys and the keys of the login texts of the accounts start empty. A delay or a lock
of an account that is active at the deployment gives `401` (not `429`) to both login texts until
its end (at most 900 s). After a rollback, the old code does not read the new keys; they end by
their TTL (at most 1860 s).

The Redis keys of the limit have only keyed hashes (HMAC-SHA256 with `SESSION_HMAC_KEY`), never a
login text, an IP address or an account ID: `login:lim:a:<h>` (the account counter),
`login:lim:p:<h>` (the pair counter), `login:lim:m:<h>` (the audit mark of 1 subject and 1 scope,
for 1 window) and `login:lim:u:<h>` (not used by the candidates). The keys
of the old lock of R1-06 are not read after the deployment; they end by their TTL (at most 960 s),
so a lock that is active at the deployment is dropped.

**Trusted devices.** (R1-70) Each login that makes a session (`200`) also sets the cookie
`__Host-prb_trust` (see [Sessions](#sessions)) and writes a trust of that device for
`LOGIN_TRUST_SECONDS` (30 days) from the login: a fixed life, also when the device is not used.
The registration sets no trust; the first login does. The trust is not a session: no route reads
it as a login. The log out ends the trust of the device: `DELETE /candidate/v1/session` reads the
trust cookie of the request (as the login does), deletes that trust when it is a trust of the
account of the session (1 log line `login_trust_revoked` with `by` `logout`; a cookie of another
account or a forged cookie changes nothing in Redis), and always clears the cookie
(`__Host-prb_trust=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`). The other devices of
the account keep their trusts. A Redis error at that delete gives 1 log line `login_trust_error`
with `by` `logout`; the session still ends and the cookie is still cleared. A later login of the same account with a valid trust
cookie skips only the account lock of the login limit, on both layers (the visible and the hidden
layer, R1-72). It does not skip the password check, the delay of 1 IP address (of either layer) or
the bot check. A trusted try still counts on both counters of both layers, and it can set a new
delay or lock. Each trusted login during an account
lock writes 1 log line `login_lock_trusted` and counts in the metric `prb.login.trusted`; the
login, its audit row and its answer are the same as a login with no lock. A login that passes the
lock clears the account count, as each right login does. Each login with a trust cookie gives a new
value of the cookie and ends the old value (a copy of an old value is not valid). The rules:

- A trust is valid only for its account, only while the generation of the account is the
  generation at the login, and only while the stored password hash of the account is the hash at
  the login. Thus a password change by any path ends it.
- An account has at most `LOGIN_TRUST_MAX_DEVICES` (5) trusts: a new trust above the cap ends the
  oldest trust of the account.
- The 5th wrong password (`LOGIN_MAX_FAILURES`) with 1 trust cookie in
  `LOGIN_FAILURE_WINDOW_SECONDS` ends that trust (1 log line `login_trust_revoked` with `by` `trusted_failures`). A stolen cookie
  thus gives at most 5 tries during the locks.
- A login with no account and a valid cookie does the same Redis work and the same hash work as a
  login of an account (Review Focus 5). A cookie with a bad form or a bad signature, or 2 cookies
  of the name, are no cookie: no Redis read.
- An error of Redis at the read of a trust gives `500` (fail closed: never a pass of the lock). An
  error at the write of a new trust after the session exists gives the normal answer with no trust
  cookie and 1 log line `login_trust_error`.
- The keys and the cookie signature come from `SESSION_HMAC_KEY`: a rotation of the key ends all
  trusts of the candidates, as it ends all sessions.
- The current-password check of `PUT /candidate/v1/account/password` uses the trust of the device
  in the same way.

**The revocation of the trusts.** These events end all trusts of the account, after the end or the
rotation of its sessions: the candidate password change (`PUT /candidate/v1/account/password`; the
device of the change gets a new trust with its new session token), the candidate password reset,
the staff password change (`PUT /admin/v1/me/password`; the device of the change gets a new
trust), the staff 2FA reset (`POST /admin/v1/staff/:id/totp-reset`) and the break-glass command
`reset-super-admin-2fa` (staff, see [Database operations](#database-operations-runbook) point 12).
The 2FA reset and the break-glass command keep the password hash, so the binding to the hash does
not end the old trusts: the order is each check (a refusal ends no trust and writes nothing in
Redis), the TOTP change, then the end of the trusts. An error of that end gives `500` or exit code
1 after the change; a retry finds no 2FA (`409` `no_change`, or the command error `no_change`) and,
since all checks passed, still ends the trusts (an end can run again), with its log line and no
new audit row.
Each revocation writes 1 log line (`login_trust_revoked`, `staff_login_trust_revoked` or the output line
`staff_login_trust_revoked_cli`) and no new audit row: the change already writes its audit row. The
5th wrong try with 1 trust (see above) ends only that trust. The log out ends only the trust of its device (the
candidate log out and the staff log out `DELETE /admin/v1/session`, which clears
`__Host-prb_staff_trust` in the same way; log lines with `by` `logout`, no audit row). A change of
the mobile number and a disable of a staff account do not end a trust (a disabled account cannot
sign in).

The login also has the
bot check (action `login`, with the same free limits as the OTP request and the registration):
above a limit, a login without a solution gets `428` before any account is read.

| Variable                          | Values                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_HMAC_KEY`                | Required. 32 characters or more. The key of the keyed hash of the session ID.                                                                                                                                                                                                            |
| `SESSION_IDLE_SECONDS`            | 300 to 7200. Default 1800. A session ends after this time with no request.                                                                                                                                                                                                               |
| `SESSION_ABSOLUTE_SECONDS`        | 3600 to 86400. Default 28800. A session ends after this time from the login.                                                                                                                                                                                                             |
| `LOGIN_MAX_FAILURES`              | 3 to 10. Default 5. Wrong logins of 1 subject from 1 IP address in 1 window that set the first delay (also a login text with no account).                                                                                                                                                |
| `LOGIN_LOCK_SECONDS`              | 60 to 3600. Default 900. The cap of the delay of 1 IP address. A delayed login gets `429` with `Retry-After` after 1 verify of the dummy hash.                                                                                                                                           |
| `LOGIN_FAILURE_WINDOW_SECONDS`    | 60 to 86400. Default 900. The window of each counter, from the last try. A right login deletes the delay of its IP address and the account count.                                                                                                                                        |
| `LOGIN_DELAY_BASE_SECONDS`        | 1 to 900. Default 60. The first delay of 1 IP address; each next wrong try doubles it up to `LOGIN_LOCK_SECONDS`. Not more than `LOGIN_LOCK_SECONDS`.                                                                                                                                    |
| `LOGIN_ACCOUNT_MAX_FAILURES`      | 10 to 40. Default 20. Wrong logins of 1 subject from all IP addresses in 1 window that lock the subject.                                                                                                                                                                                 |
| `LOGIN_ACCOUNT_LOCK_SECONDS`      | 60 to 300. Default 60. Time of the lock of a subject for all IP addresses.                                                                                                                                                                                                               |
| `LOGIN_TRUST_SECONDS`             | 86400 to 7776000. Default 2592000 (30 days). The life of the trust of a device (R1-70), from the login that made it, and the `Max-Age` of `__Host-prb_trust`.                                                                                                                            |
| `LOGIN_TRUST_MAX_DEVICES`         | 1 to 20. Default 5. Trusts of 1 account; a new trust above the cap ends the oldest.                                                                                                                                                                                                      |
| `REGISTRATION_DRAFT_TTL_SECONDS`  | 600 to 3600. Default 1800. Life of a registration draft.                                                                                                                                                                                                                                 |
| `ARGON2_MEMORY_KIB`               | 19456 to 1048576. Default 19456. Argon2id memory for a new hash.                                                                                                                                                                                                                         |
| `ARGON2_TIME_COST`                | 2 to 10. Default 2. Argon2id passes.                                                                                                                                                                                                                                                     |
| `ARGON2_PARALLELISM`              | 1 to 8. Default 1. Argon2id lanes.                                                                                                                                                                                                                                                       |
| `PORTAL_ORIGIN`                   | Required (the 2 groups of the API and the OTP service). The origin of the portal: `https://host`, or `http://host` in development and test. No path, query or fragment. The admin group writes it in the e-mail that tells a candidate how to confirm a contact change request (R1-105). |
| `BOT_CHECK_ADAPTER`               | Required. `pow` or `fake`. `fake` lets each robot through: refused when `NODE_ENV` is not `development` or `test`.                                                                                                                                                                       |
| `BOT_CHECK_HMAC_KEY`              | Required with `pow`. 32 characters or more. The key of the challenge signature and of the keyed hashes.                                                                                                                                                                                  |
| `BOT_CHECK_DIFFICULTY_BITS`       | 8 to 28. Default 18. Leading zero bits that the solution needs.                                                                                                                                                                                                                          |
| `BOT_CHECK_CHALLENGE_TTL_SECONDS` | 60 to 900. Default 300. Life of a challenge.                                                                                                                                                                                                                                             |
| `BOT_CHECK_IP_FREE`               | 1 to 10000. Default 10. Requests of 1 IP address for 1 action in 1 window with no challenge.                                                                                                                                                                                             |
| `BOT_CHECK_DEVICE_FREE`           | 1 to 10000. Default 5. Requests of 1 device for 1 action in 1 window with no challenge.                                                                                                                                                                                                  |
| `BOT_CHECK_WINDOW_SECONDS`        | 60 to 86400. Default 600. The window of the 2 limits above.                                                                                                                                                                                                                              |
| `PUBLIC_DRIVES_IP_LIMIT`          | 1 to 100000. Default 120. Requests of 1 IP address to the 2 public routes of the drives (R1-97, R1-103) in 60 seconds.                                                                                                                                                                   |
| `PUBLIC_DRIVES_CACHE_SECONDS`     | 0 to 300. Default 60. The life of the facts of the 2 public routes in the memory of 1 API process. 0: no cache.                                                                                                                                                                          |
| `DRAFT_PDF`                       | `fallback` (default), `required` or `off`. The draft PDF before the final submit (R1-153). `fallback`: necessary, but the candidate can check the preview page when no PDF can be made. `required`: no such way. `off`: no draft PDF and no check.                                       |
| `REUSE_DOCUMENTS_DRIVES`          | Default empty: no drive. The codes of the drives that offer the documents of an earlier application (R1-172), with a comma between them. Candidate group only. A change needs a restart.                                                                                                 |
| `REUSE_DOCUMENTS_NEVER`           | Default empty. The IDs of more documents that are always new, with a comma between them. `noc_certificate` is always in the list.                                                                                                                                                        |
| `OTP_DIRECTORY_DATABASE_URL`      | Required for the OTP service. `postgres://` or `postgresql://` URL of the login `prb_otp_dir`. OTP service only.                                                                                                                                                                         |
| `AADHAAR_ENC_KEYS`                | Required (the candidate group and the admin group). From the secret manager. The Aadhaar keys: `<id>:<base64>,...`. Each ID is 1 to 16 of `a-z` and `0-9`; each key is 32 bytes.                                                                                                         |
| `AADHAAR_ENC_ACTIVE_KEY_ID`       | Required (the candidate group and the admin group). The ID of the key that encrypts a new Aadhaar number (the admin group only decrypts). It must be an ID of `AADHAAR_ENC_KEYS`.                                                                                                        |

`OTP_TTL_SECONDS` is 600 by default (10 minutes): see [OTP and notifications](#settings-1). The OTP
e-mails give its whole minutes, and an OTP SMS gives the end time of the code (see
[DLT values](#dlt-values)).

#### Aadhaar keys

`AADHAAR_ENC_KEYS` and `AADHAAR_ENC_ACTIVE_KEY_ID` are secrets of the candidate group (R1-12) and
of the admin group (R1-25). They come from the secret manager into the environment. The admin group
only decrypts, for the last 4 digits in the helpdesk search; it never encrypts. `.env.example` has
them only in comment lines, with no key. A bad or missing setting stops the candidate group or the
admin group with exit code 1; the message names the setting and never shows a key. This
command makes a new key:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

To change the key (rotation):

1. Make a new key. Add it to `AADHAAR_ENC_KEYS` with a new ID, for example
   `k1:<old key>,k2:<new key>`.
2. Set `AADHAAR_ENC_ACTIVE_KEY_ID` to the new ID and restart the candidate group. A new Aadhaar
   number is encrypted with the new key. A stored number keeps its key ID and decrypts with its
   old key.
3. Keep the old key in `AADHAAR_ENC_KEYS` while a row uses it (`aadhaar_key_id` of
   `candidate_profile`). Remove it only when no row uses it. If you remove a key too soon, the
   numbers of that key become unreadable: the profile shows `{ "unreadable": true }`, and the log
   gets the event `aadhaar_decrypt_failed` with the key ID. Put the key back to repair it.

### Routes

All routes are in the candidate group under `/candidate/v1`. The OTP service has the challenge
route too, and `POST /candidate/v1/otp/request` with the bot check. `GET /health`,
`GET /candidate/v1/meta`, `GET /candidate/v1/public/drives` and
`GET /candidate/v1/public/advertisements`
(see [The public list of the drives](#the-public-list-of-the-drives)) are public. Each other route
needs a session (deny by default): with no valid session cookie it gives `401`. A request that
changes data with a wrong `Origin` gets `403` before this check (see [Sessions](#sessions)). No
route takes an account ID or a registration number of another account: the account is always the
account of the session.

Each body is strict: an unknown key, a missing key or a value of a wrong type gives `400`
`bad_request`. A token field is a text of 1 to 100 characters; a token of a bad form gives the same
`422` as a used token. `ACC` is `{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}`.
A JSON body of the candidate group has at most 16384 bytes; a larger body gives `413`
`payload_too_large`.

| Route                                 | Session                          | Body                                                          | Answers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | -------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /bot-check/challenge`           | public                           | `{ "action" }`: `otp_request`, `registration` or `login`      | `200` `{ "challenge", "difficultyBits", "expiresInSeconds" }`. Writes nothing to Redis.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /registration/start`            | public; bot check `registration` | `{ name, dateOfBirth, mobile, verificationToken, botCheck? }` | Step 1, with a `registration` token of the mobile number. `201` `{ "registrationId", "expiresInSeconds": 1800 }`. `409` `account_exists` after the token is used when the number has an account. `422` `verification_invalid`. `400` for a bad name, date or number.                                                                                                                                                                                                                                                                                                                                    |
| `POST /registration/email`            | public                           | `{ registrationId, email, verificationToken }`                | Step 2, with a `registration` token of the address. `204`. `409` `account_exists` after the token is used when the address has an account. `422` `registration_expired` (no draft), `verification_invalid`.                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST /registration/complete`         | public                           | `{ registrationId, password }`                                | Step 3. `201` `{ "registrationNumber" }` and the session cookie. `422` `registration_expired`, `registration_incomplete` (no step 2), a password code. `409` `account_exists` when another registration took the number or the address in the meantime. The session of the cookie of the request (if any) ends.                                                                                                                                                                                                                                                                                         |
| `POST /session`                       | public; bot check `login`        | `{ login, password, botCheck? }`                              | Log in with the mobile number or the registration number. `200` `{ "registrationNumber" }` and the session cookie. `401` for a wrong login text and for a wrong password (1 error for both). `429` with `Retry-After` when the login is locked.                                                                                                                                                                                                                                                                                                                                                         |
| `GET /session`                        | yes (does not extend)            | —                                                             | `200` `{ "idleExpiresInSeconds", "absoluteExpiresInSeconds" }` (whole seconds, rounded up).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST /session/extend`                | yes                              | —                                                             | `204`. "Stay logged in": the idle end moves.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DELETE /session`                     | yes                              | —                                                             | `204`. Log out: the session ends and the cookie gets `Max-Age=0`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /account`                        | yes                              | —                                                             | `200` `{ registrationNumber, name, dateOfBirth, mobile, email }`. No hash and no other column.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `PUT /account/password`               | yes                              | `{ currentPassword, newPassword }`                            | `204` and the cookie of a new session token (a cleared cookie when a password reset ended the session first). `422` `current_password_wrong` (it counts as a wrong login), `password_same` (the new password is the current password after NFC), a password code. `429` with `Retry-After` when the login is locked, or after 3 changes of the account in the IST day (to 00:00 IST).                                                                                                                                                                                                                   |
| `POST /account/contact-change/otp`    | yes                              | `{ channel, target, newValue, oldToken? }`                    | `202` `ACC`. `target` `old`: the code goes to the current value of the account. `target` `new`: `oldToken` is required, a `contact_change` token of the current value; it is checked and not used. `422` `verification_invalid` for a wrong `oldToken`. `429` for an R1-05 limit (`daily_limit_reached` for the limit of the codes in 1 day, R1-122), and for a 4th different new value of the account in 1 IST day (`Retry-After` to the end of the IST day). A new value that an R1-05 limit refuses takes no place of the day (owner review 2 M3). `400` for a new value equal to the current value. |
| `POST /account/contact-change/verify` | yes                              | `{ channel, target, newValue, code }`                         | `200` `{ "verified": true, "verificationToken" }`. `422` `otp_invalid`. `429` for an R1-05 limit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST /account/contact-change`        | yes                              | `{ channel, newValue, oldToken, newToken }`                   | `204`; for the mobile number also the cookie of a new session token (a cleared cookie when a password reset ended the session first). Both tokens are always used. `422` `verification_invalid`. `409` `account_exists` after both tokens are used when another account has the new value.                                                                                                                                                                                                                                                                                                              |
| `POST /password-reset/otp`            | public; bot check `otp_request`  | `{ login, botCheck? }`                                        | `202` `ACC`. The code goes only to the mobile number of the account. The answer is the same with no account and when an R1-05 limit refuses the request (owner answer Q17): then no message goes out.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /password-reset/verify`         | public                           | `{ login, dateOfBirth, code }`                                | `200` `{ "verified": true, "verificationToken" }`. `422` `otp_invalid`, also when an R1-05 limit refuses the verify (owner answer Q17). `422` `verification_invalid` for a right code with another date of birth or with no account (R1-159).                                                                                                                                                                                                                                                                                                                                                           |
| `POST /password-reset/complete`       | public                           | `{ login, dateOfBirth, verificationToken, newPassword }`      | `204`. The order of the checks: the body (`400`), the length of the password (`422`), the token without use (`422` `verification_invalid` for a wrong token or no account), the date of birth (another date uses up the token, `422` `verification_invalid`, R1-159), the personal-data rule (`422` `password_personal_data`; the token stays), then the use of the token. So a wrong token never shows account data.                                                                                                                                                                                   |

- A registration number with no account gets a decoy mobile number at `/password-reset/otp`, so
  its answers and its cooldown are the same as for an account. The decoy gets no message.
- A token of a mobile number that the account does not have now is refused (`422`
  `verification_invalid`), also with the registration number (R1-05 O12).
- The password: 10 to 128 code points after Unicode NFC. It must not contain the name (only its
  letters, in lower case), the 10 digits of the mobile number, or the date of birth as
  `DDMMYYYY`, `YYYYMMDD` or `DDMMYY`.

### Error codes

Each error body is exactly `{ "error": <code>, "requestId": <uuid> }`. No answer shows a technical
detail, a value of a row or whether an account exists (only the person who can read the code
of a number or an address learns that it has an account).
Only `profile_invalid` also has `fields`:
`{ "error": "profile_invalid", "fields": [{ "path", "code" }], "requestId" }`, with 1 item for each
field that fails, in the order of the body (for example `{ "path": "permanent.pinCode", "code":
"pin_invalid" }`). An item never holds the value.

| Code                      | Status | When                                                                                                                                                  |
| ------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad_request`             | 400    | A bad body, a bad value, a contact value equal to the current value.                                                                                  |
| `unauthorized`            | 401    | No valid session; a wrong login text or a wrong password.                                                                                             |
| `forbidden`               | 403    | A request of the candidate group or of the OTP service that changes data (also with no session), with no `Origin` or another one.                     |
| `not_found`               | 404    | No such route.                                                                                                                                        |
| `method_not_allowed`      | 405    | The route has no such method.                                                                                                                         |
| `account_exists`          | 409    | The mobile number or the e-mail address has an account (after its token is used).                                                                     |
| `account_staff_locked`    | 403    | A login with the right password of an account with a staff lock (R1-116). A wrong password gives `401` as before.                                     |
| `payload_too_large`       | 413    | The body is too large.                                                                                                                                |
| `unsupported_media_type`  | 415    | The body is not JSON. On the OTP service: each request that changes data with a `Content-Type` that is not `application/json`.                        |
| `otp_invalid`             | 422    | A wrong, expired or used code, or no code.                                                                                                            |
| `verification_invalid`    | 422    | A wrong, used or expired verification token, or a token of another value.                                                                             |
| `registration_expired`    | 422    | The registration draft ended or does not exist.                                                                                                       |
| `registration_incomplete` | 422    | Step 3 before step 2.                                                                                                                                 |
| `password_too_short`      | 422    | Less than 10 code points.                                                                                                                             |
| `password_too_long`       | 422    | More than 128 code points.                                                                                                                            |
| `password_personal_data`  | 422    | The password contains the name, the mobile number or the date of birth.                                                                               |
| `current_password_wrong`  | 422    | The current password of a password change is wrong.                                                                                                   |
| `password_same`           | 422    | The new password of a password change is the current password (after NFC). Also a password reset with the old password after a staff unlock (R1-116). |
| `profile_invalid`         | 422    | A field of a profile change fails a rule (also a master code). The body also has `fields`.                                                            |
| `profile_changed`         | 409    | The `version` of a profile change is not the stored version, and the values are not the stored values.                                                |
| `aadhaar_invalid`         | 422    | The Aadhaar number is not 12 digits, starts with 0 or 1, or has a wrong check digit.                                                                  |
| `bot_check_required`      | 428    | The request needs a correct solution of a challenge (each failure gives this code).                                                                   |
| `too_many_requests`       | 429    | A limit, the login lock or the day limit of the password change. `Retry-After` gives the whole seconds to wait.                                       |
| `daily_limit_reached`     | 429    | The recipient has no more codes in this IST day (R1-122). The password reset never gives it. `Retry-After` gives the whole seconds to wait.           |
| `internal_error`          | 500    | A server error. The log line has the name and the code of the error, never its message.                                                               |

### Sessions

The session cookie has no `Max-Age` and no `Expires`:

```text
__Host-prb_session=<43 characters base64url>; Path=/; HttpOnly; Secure; SameSite=Strict
```

The cookie of a trusted device (R1-70, see "Trusted devices" in [Settings](#settings-2)) is set
with the session cookie of each login that makes a session, and of a password change that keeps
the session:

```text
__Host-prb_trust=<value>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=<LOGIN_TRUST_SECONDS>
```

The value has 87 characters: a token of 32 random bytes (43 characters base64url), a dot, and the
HMAC-SHA256 signature of the token with `SESSION_HMAC_KEY` (43 characters). It is not a session.

- The prefix `__Host-` (ASVS V3.4.4) makes the browser keep the cookie only with `Secure`,
  `Path=/` and no `Domain`: a subdomain cannot set or replace it.
- The server reads only this cookie, never the header `Authorization`. The session ID is never in
  a log line or a row: Redis has only its keyed hash.
- Each answer of the candidate group has `Cache-Control: no-store`, also an error, a `401`, a
  `403` and a `404`: no browser of a shared computer and no CDN keeps an answer (design §7,
  §16.1). One middleware of `apps/api` sets it before the guard and the route.
- A session ends after `SESSION_IDLE_SECONDS` (1800) with no request, and after
  `SESSION_ABSOLUTE_SECONDS` (28800) from the login (owner answer Q3). Each request with the
  session moves the idle end, except `GET /session`. The clock of the service decides each end.
- Each request of the candidate group with a method other than `GET`, `HEAD` or `OPTIONS` needs
  the header `Origin` equal to `PORTAL_ORIGIN`, else `403` (owner answer Q14). This holds also for
  the routes with no session (the login, the registration, the password reset, the challenge): a
  form of another site cannot log a browser in to another account (login CSRF). The check comes
  before any work of the route: no bot-check count, no OTP, no draft, no cookie. Since R1-12 it
  also comes before the session check: a request with a wrong `Origin` gets `403`, not `401`, with
  or without a session. A request with a session and a wrong `Origin` does not move the idle end.
- A login never uses the cookie of the request as the new token. When the request has a session
  cookie, that session ends after the new session exists and before the log line
  `login_succeeded`; an error of that end gives `500` and no cookie. Registration step 3 does the
  same (owner review 2 M7); an error of that end gives `500` with `changeCommitted` and no cookie.
- Each account has a session generation `sess:gen:<h>` (owner review 2 M4). The end of all
  sessions (a password reset) and a rotation (a password change, a change of the mobile number)
  increase it. A login reads the account 1 time for its ID, then the generation, then the account
  again: the hash of the second read is the hash that the login verifies (item gate run 4 G4). The
  new session is made only when the generation did not change in the meantime; else the login
  gives `401` with no cookie (log line `login_session_refused`). Registration step 3 reads it before the commit of the account; a
  refusal there gives `401` with no cookie, after the notices.
- A new session removes from the set `sess:acct:<h>` each session key that is not there now (a
  session that the Redis TTL ended, owner review 2 M1), so the set does not grow with no limit.
- After a change (owner answer Q9): a password reset ends all sessions of the account and removes
  the login lock. A password change and a change of the mobile number end the other sessions; the
  current session gets a new token (a new `Set-Cookie`). A change of the e-mail address ends no
  session.
- A rotation makes the new session only when the session of the request is still there (item gate
  run 4 G5). When a password reset (or another end of the sessions) came first, the rotation still
  ends all sessions of the account but makes no session. The change is done: the answer is its
  normal `204` with a `Set-Cookie` that clears `__Host-prb_session` (`Max-Age=0`), and 1 log line
  `session_rotate_refused`. The candidate logs in again.
- A password change (owner review 2 I1): a new password equal to the current password (both in
  NFC) gives `422` `password_same`, before any hash. An account has at most 3 password changes in
  1 IST day. A change takes a place of the counter `pwchange:<h>:<IST day>` (1 Lua script) after
  the session and `Origin` checks and before the check of the current password, so a limited
  account runs no hash; a change that does not commit gives its place back. The 4th change of the
  day gives `429` `too_many_requests` with `Retry-After` to 00:00 IST of the next day, and no
  notice.

### The bot check

An own proof-of-work challenge behind an adapter (owner decision 2026-12-08). No third party gets
data and the browser loads no outside script. `pow` is the adapter for all systems; `fake` lets
each robot through and only runs with `NODE_ENV` `development` or `test`.

- The challenge is `<payload>.<signature>`. `payload` is the base64url of the JSON
  `{"v":1,"id":<uuid v4>,"action":<action>,"exp":<epoch seconds>,"bits":<difficulty>}`.
  `signature` is the base64url of HMAC-SHA256 with `BOT_CHECK_HMAC_KEY` of the text
  `bot-check:v1:<payload>`. A challenge is valid `BOT_CHECK_CHALLENGE_TTL_SECONDS` (300).
- The solution is the body field `botCheck: { "challenge", "nonce" }`. `nonce` is 1 to 32
  characters of `[A-Za-z0-9]`. The solution is correct when SHA-256 of `<challenge>:<nonce>` starts
  with `bits` zero bits (`BOT_CHECK_DIFFICULTY_BITS`, 18).
- The check order: the form, the signature (constant time), the action of the route, `exp` later
  than the clock of the service, the solution, then the one-time mark in Redis. Each failure gives
  the same `428` `bot_check_required`.
- The limits: for each action, 1 counter for each IP address and 1 for each device (the cookie
  `__Host-prb_device=<43 characters>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`;
  the prefix `__Host-` needs `Secure`, `Path=/` and no `Domain`, owner review 2 M5), in
  fixed windows of `BOT_CHECK_WINDOW_SECONDS` (600). Each request counts, also a refused one. When
  a counter is above its free limit (`BOT_CHECK_IP_FREE` 10, `BOT_CHECK_DEVICE_FREE` 5), the
  request needs a correct solution. Under the free limits a solution is not checked and gets no
  mark. A new device gets the device cookie, also with a refusal.
- The 4 routes with the bot check: `POST /candidate/v1/otp/request` of the OTP service (action
  `otp_request`), `POST /registration/start` (action `registration`), `POST /password-reset/otp`
  (action `otp_request`) and `POST /session` (action `login`, owner answer Q16). The check runs
  after the checks of the body and before the R1-05 limits and before a token is used. A refused
  request changes no OTP state, no R1-05 counter and no token. A refused login reads no account,
  takes no try of the lock and runs no hash.

### Redis keys

The account keys use the Redis of `REDIS_URL` (also the R1-05 `otp:*` keys, through the OTP code
of the candidate group). The keys `<prefix>:notification:*` and all other BullMQ keys are on the
Redis of `REDIS_QUEUE_URL` (R1-39). A key never holds a mobile number, an e-mail address, an account ID, an
IP address or a token in clear: `<h>` is the hex HMAC-SHA256 with `SESSION_HMAC_KEY` (the `sess`,
`reg`, `login`, `contact` and `pwchange` keys) or with `BOT_CHECK_HMAC_KEY` (the `bot` keys). The
clock of the service decides each end (a time in the value); the Redis TTL is for the clean-up only
(the end plus 60 s).

| Key                             | Content                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sess:<h>`                      | A session: hash with `accountId`, `createdAt`, `lastSeenAt` (epoch ms). `<h>` of `session:<token>`.                                                                                                                                                                                                                                                                                               |
| `sess:acct:<h>`                 | The set of the session keys of 1 account. `<h>` of `account:<account ID>`. A new session removes the members whose key is not there now.                                                                                                                                                                                                                                                          |
| `sess:gen:<h>`                  | The session generation of 1 account (a number; not there is `0`). The end of all sessions and a rotation increase it. `<h>` as `sess:acct:<h>`. No TTL: the key never expires, so the generation never goes back to an earlier value (item gate run 5 G8). Each increase also removes a TTL of an earlier version. 1 small key for each account that had a reset or a change.                     |
| `reg:draft:<h>`                 | A registration draft: JSON `{ name, dateOfBirth, mobile, email?, expiresAt }`. The name, the date and the number are in clear in the value. `<h>` of `registration:<registrationId>`.                                                                                                                                                                                                             |
| `login:lim:a:<h>`               | The account counter of the login limit (R1-46): hash with `count`, `lastAt`, `lockedUntil`, `pairUntil`, `epoch`. `<h>` of `login-limit:account:<subject>`; the subject is `login:<text>` (each login text: the 10 digits or the registration number; the visible layer), `account:<account ID>` (the hidden layer), or `decoy:<text>` (the hidden layer of a login text with no account, R1-72). |
| `login:lim:p:<h>`               | The pair counter of the login limit: hash with `count`, `lastAt`, `delayedUntil`, `epoch`. `<h>` of `login-limit:pair:` and the JSON of the subject (as `login:lim:a:<h>`) and the IP limit key. A pair hash whose `epoch` is not the `epoch` of the account hash is empty (a password reset adds 1).                                                                                             |
| `login:trust:<h>`               | A trust of 1 device (R1-70): hash with `acct` (the keyed hash of the account ID), `pw` (the keyed hash of the stored password hash), `gen`, `createdAt`, `endsAt` and, after a wrong try, `fails` and `failAt`. `<h>` of `login-trust:token:<token>`. TTL `LOGIN_TRUST_SECONDS` plus 60 s.                                                                                                        |
| `login:trust:a:<h>`             | The sorted set of the trust keys of 1 account (score `createdAt`). `<h>` of `login-trust:account:<account ID>`.                                                                                                                                                                                                                                                                                   |
| `login:trust:g:<h>`             | The trust generation of 1 account (a number; not there is `0`). A revocation adds 1. TTL `LOGIN_TRUST_SECONDS` plus 60 s from the last trust or revocation.                                                                                                                                                                                                                                       |
| `contact:new:<h>:<IST day>`     | The set of the keyed hashes of the new contact values of 1 account in 1 IST day (at most 3, owner answer Q18). `<h>` of `contact-account:<account ID>`. A request that added a value removes it again when an R1-05 limit refuses its OTP (owner review 2 M3) or when `requestOtp` fails (item gate run 5 G9).                                                                                    |
| `pwchange:<h>:<IST day>`        | The count of the password changes of 1 account in 1 IST day (at most 3 committed changes, owner review 2 I1). `<h>` of `pwchange-account:<account ID>`.                                                                                                                                                                                                                                           |
| `bot:ip:<action>:<h>:<window>`  | The requests of 1 IP address for 1 action in 1 window. `<h>` of `ip:<IP limit key>`.                                                                                                                                                                                                                                                                                                              |
| `bot:dev:<action>:<h>:<window>` | The requests of 1 device for 1 action in 1 window. `<h>` of `device:<device ID>`.                                                                                                                                                                                                                                                                                                                 |
| `bot:used:<h>`                  | The one-time mark of a challenge, until `exp` plus 60 s. `<h>` of `used:<challenge id>`.                                                                                                                                                                                                                                                                                                          |

### Audit actions

Each write of `candidate_account` is in `withAudit`: 1 `audit_event` row and the `audit_change`
rows of the trigger, in 1 transaction. The trigger writes the marker
`{"redacted":true,"changed":true}` (or `false`) for `password_hash`, never the hash. No code
deletes a row of `candidate_account`. A login, a failed login and a log out write only log lines
(owner decision: sessions and counters are in Redis). A new delay or lock of the login limit and
its clear by a password reset write 1 audit event each (R1-46), with no `audit_change` row.

| Action                    | Actor                    | When                                                                                                                                                                                                                                                                              |
| ------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account.register`        | `anonymous`, no actor ID | Step 3 made the account.                                                                                                                                                                                                                                                          |
| `account.password_reset`  | `anonymous`, no actor ID | A password reset.                                                                                                                                                                                                                                                                 |
| `account.password_change` | `candidate`, the account | A password change.                                                                                                                                                                                                                                                                |
| `account.password_rehash` | `candidate`, the account | A login made a new hash with higher Argon2 settings.                                                                                                                                                                                                                              |
| `account.contact_change`  | `candidate`, the account | A change of the mobile number or the e-mail address. `old_value` and `new_value` have the old and the new value.                                                                                                                                                                  |
| `account.contact_change`  | `anonymous`, no actor ID | A completed staff request (R1-105). Masked values: see [the contact change requests](#audit-actions-of-the-contact-change-requests).                                                                                                                                              |
| `account.login_locked`    | `candidate`, the account | A new delay (`new_value` `{ "scope": "account_ip", "seconds" }`) or lock (`{ "scope": "account", "seconds" }`) of the login limit, at most 1 row for each account (or login text with no account) and scope in a window. With no account: `anonymous`, no actor ID, no object ID. |
| `account.login_unlock`    | `anonymous`, no actor ID | A password reset cleared a delay or a lock of the login limit (`new_value` `{ "by": "password_reset" }`).                                                                                                                                                                         |
| `account.staff_lock`      | the super admin          | A staff lock (R1-116), with the reason: see [the staff lock](#staff-lock-of-a-candidate-account).                                                                                                                                                                                 |
| `account.staff_unlock`    | the super admin          | The end of a staff lock, with the reason.                                                                                                                                                                                                                                         |
| `account.staff_lock_read` | the super admin          | A read of the lock state (`new_value` `{ "locked" }`, no reason text).                                                                                                                                                                                                            |

The object is `candidate_account` with the account ID. `ip`, `device` (the `User-Agent`) and
`request_id` come from the request.

### Log events

No line holds a name, a date of birth, a full mobile number, a full e-mail address, a password, a
hash, a code, a token or the message of an error. `loginMasked` is the R1-05 mask of a mobile
number (`98******01`) or the first 7 characters of a registration number and `*******`. An error
line has `errorName` and `errorCode` (`errorFields` of `@prb/audit`). When an error comes after the
commit of a change, the line has `changeCommitted: true`: the change is done, but a step after it
(the sessions, the notices) failed, and the answer is `500`.

| Event                       | Level | Fields                                                                                                                            | What it means                                                                                                                                                     |
| --------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registration_started`      | info  | `recipientMasked`, `ip`, `requestId`                                                                                              | Step 1 made a draft.                                                                                                                                              |
| `registration_completed`    | info  | `accountId`, `ip`, `requestId`                                                                                                    | Step 3 made the account.                                                                                                                                          |
| `registration_failed`       | error | `errorName`, `errorCode`, `requestId`, `changeCommitted` (after the commit)                                                       | A registration step gave `500`. Check Redis and PostgreSQL.                                                                                                       |
| `login_succeeded`           | info  | `accountId`, `loginMasked`, `ip`, `requestId`                                                                                     | A login.                                                                                                                                                          |
| `login_failed`              | info  | `loginMasked`, `ip`, `requestId`                                                                                                  | A wrong login text or password. Many lines for 1 login or 1 `ip` can be an attack.                                                                                |
| `login_locked`              | warn  | `accountId` (when known), `loginMasked`, `scope`, `seconds`, `requestId` (no `ip`)                                                | A wrong try (or a try that then failed) that set a delay (`account_ip`) or a lock (`account`).                                                                    |
| `login_staff_locked`        | info  | `accountId`, `loginMasked`, `ip`, `requestId`                                                                                     | A login with the right password of an account with a staff lock (R1-116): `403`.                                                                                  |
| `account_access_end_failed` | error | `errorName`, `errorCode`, `accountId`, `requestId`                                                                                | A request of a session that a staff lock ended: the end of the sessions in Redis failed. The request is refused all the same, and the next one tries again.       |
| `login_refused`             | info  | `accountId` (when known), `loginMasked`, `layer` (`login` or `account`; absent for the change of password), `requestId` (no `ip`) | A login or a change of password during a delay or a lock: `429` (`layer` `login`), or `401` with no password check (`layer` `account`, R1-72).                    |
| `login_session_refused`     | info  | `accountId`, `loginMasked`, `ip`, `requestId`                                                                                     | A right login during a password reset, a password change or a change of mobile: `401`, no session.                                                                |
| `login_lock_trusted`        | info  | `accountId`, `requestId`                                                                                                          | A login (or a password change) with a valid trust cookie passed the account lock (R1-70).                                                                         |
| `login_trust_revoked`       | info  | `accountId`, `by` (`password_change`, `password_reset`, `trusted_failures` or `logout`), `requestId`                              | All trusts of the account ended, or (`trusted_failures`, `logout`) the trust of 1 device ended.                                                                   |
| `login_trust_error`         | error | `errorName`, `errorCode`, `accountId`, `by` (only `logout`), `requestId`                                                          | The write of a new trust failed after the session exists: the answer has no trust cookie. With `by` `logout`: the delete at the log out failed; the log out ends. |
| `login_error`               | error | `errorName`, `errorCode`, `requestId`                                                                                             | The login gave `500`.                                                                                                                                             |
| `session_rotate_refused`    | info  | `accountId`, `requestId`                                                                                                          | A password change or a change of mobile committed, but a password reset ended the current session first: no new session, the answer clears the cookie. No action. |
| `logout`                    | info  | `accountId`, `ip`, `requestId`                                                                                                    | A log out.                                                                                                                                                        |
| `session_check_failed`      | error | `errorName`, `errorCode`, `requestId`                                                                                             | The login guard could not read the session (Redis): `500`.                                                                                                        |
| `session_end_failed`        | error | `errorName`, `errorCode`, `requestId`                                                                                             | A login or `GET /account` could not end a session: `500`.                                                                                                         |
| `account_read_failed`       | error | `errorName`, `errorCode`, `requestId`                                                                                             | `GET /account` gave `500`.                                                                                                                                        |
| `password_rehash_skipped`   | info  | `accountId`, `requestId`                                                                                                          | A newer password won the race; no write. No action.                                                                                                               |
| `password_rehash_failed`    | error | `accountId`, `requestId`, `errorName`, `errorCode`                                                                                | The new hash at a login failed; the login goes on.                                                                                                                |
| `password_reset_completed`  | info  | `accountId`, `ip`, `requestId`                                                                                                    | A password reset.                                                                                                                                                 |
| `password_reset_limited`    | info  | `ip`, `requestId`, `step` (`otp` or `verify`)                                                                                     | The R1-05 limit refused a reset step. The answer does not show it. No recipient.                                                                                  |
| `password_reset_refused`    | info  | `reason` (`date_of_birth`), `accountId`, `ip`, `requestId`, `step` (`verify` or `complete`)                                       | A person with the right code gave another date of birth (R1-159). No date and no recipient.                                                                       |
| `password_reset_failed`     | error | `errorName`, `errorCode`, `requestId`, `changeCommitted` (after the commit)                                                       | A reset gave `500`.                                                                                                                                               |
| `password_changed`          | info  | `accountId`, `ip`, `requestId`                                                                                                    | A password change.                                                                                                                                                |
| `password_change_failed`    | error | `errorName`, `errorCode`, `requestId`, `changeCommitted` (after the commit)                                                       | A password change gave `500`.                                                                                                                                     |
| `contact_change_otp`        | info  | `accountId`, `channel`, `target`, `result` (`accepted`, `limited`, `account_limit`, `old_token_invalid`), `ip`, `requestId`       | 1 OTP request of a contact change (owner answer Q18). No recipient, also not masked.                                                                              |
| `contact_changed`           | info  | `accountId`, `channel`, `ip`, `requestId`                                                                                         | A change of the mobile number or the e-mail address.                                                                                                              |
| `contact_change_failed`     | error | `errorName`, `errorCode`, `requestId`, `changeCommitted` (after the commit)                                                       | A contact change gave `500`.                                                                                                                                      |
| `bot_check_required`        | info  | `action`, `ip`, `requestId`                                                                                                       | A request above a free limit with no solution: `428`.                                                                                                             |
| `bot_check_failed`          | info  | `action`, `ip`, `requestId`                                                                                                       | A wrong, expired, used or other-action solution: `428`. Many lines can be a robot.                                                                                |
| `notice_enqueue_failed`     | error | `templateCode`, `channel`, `errorName`, `errorCode`, `requestId`                                                                  | The change is done, but its notice job was not added: the person gets no notice. Check Redis.                                                                     |

### Notices

After a change the candidate group adds notice jobs to the queue `notification` (owner answer
Q11); the worker sends them. An error of the queue does not fail the answer
(`notice_enqueue_failed`). The texts of the SMS are in [DLT values](#dlt-values). An SMS text that
waits for approval does not go out through the relay (see [SMS relay](#sms-relay)). Until then, a
change of the mobile number or the e-mail address gives a notice by e-mail only. An account with no
e-mail address (a legacy account) gets no e-mail notice.

| Template                        | Channel | DLT template ID       | When                                                                                                                                                                                                               |
| ------------------------------- | ------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `account_registered_sms`        | sms     | `1207166005430640863` | After a registration, with the variable `registrationNumber`.                                                                                                                                                      |
| `account_registered_email`      | email   | —                     | After a registration, with the variable `registrationNumber`.                                                                                                                                                      |
| `account_password_changed_sms`  | sms     | `1207166005406234130` | After a password reset or a password change of a candidate (to the mobile number), with the variable `registrationNumber`.                                                                                         |
| `account_security_notice_sms`   | sms     | waits for approval    | After a change of the mobile number (to the old and the new number); after a change of the e-mail address (to the mobile number).                                                                                  |
| `account_security_notice_email` | email   | —                     | After a password reset or a password change of a candidate (R1-122); after a change of the mobile number, to the e-mail address of the account (R1-120); after a change of the e-mail address, to the old address. |

## Candidate profile

The profile of a candidate (R1-12): the personal details, the address with the state, district and
police station, the education list, the language list and the optional Aadhaar number. The data is
in `candidate_profile` of `prb_central`, 1 row for each account. The name, the date of birth, the
mobile number and the e-mail address come from the account of R1-06: the profile shows them, and
only the routes of R1-06 change them. The Aadhaar number is stored encrypted with a key of
`AADHAAR_ENC_KEYS` (see [Aadhaar keys](#aadhaar-keys)); an answer shows only its last 4 digits.

The masters are 5 tables: the states, the commissionerates, the districts, the subdivisions and the
police stations. A police station can have a commissionerate. The commissionerate is a master of
its own: only the master data routes of the admin group show it, no route of a candidate shows it
and no address holds it. The subdivision is only a link between the district and the police station:
an address does not hold it.

The real masters are in `masters/v1.json`. Load them with the masters loader (see
[The masters loader](#the-masters-loader)). After the first load, a super admin can also change them
in the console (see [Master data in the console](#master-data-in-the-console)). The file has:

- the 36 states and union territories (28 states, 8 union territories), with the ISO 3166-2:IN
  codes after the change of 2023-11-23 (for example `IN-OD` for Odisha, `IN-TS` for Telangana);
- the 20 commissionerates and police districts, the 23 districts, the 68 subdivisions and the 537
  police stations of West Bengal. These rows come from the masters of the legacy system (season
  database of 2024, read on 2026-12-09). The codes are the legacy numeric IDs as text. 237 police
  stations have a commissionerate.

Owner decisions of 2026-12-09 for this file:

- The name of a police station is the legacy name without the ending `PS` and without extra white
  space. The women police stations keep `(W)` and their own code.
- `nameBn` holds the English name until the Board gives the Bengali names. A person who reads
  Bengali must give these names before release.
- Each row is active. The legacy masters have no active flag.

The test file `packages/profile/test/fixtures/masters-test.json` has made-up rows only.

### Profile routes

All routes are in the candidate group under `/candidate/v1` and need a session (`401` without a
valid session cookie). A `PUT` also needs the `Origin` of the portal (`403`); this check comes
before the session check. The account is always the account of the session. Each body is strict:
an unknown key, a missing key or a value of a wrong type gives `400` `bad_request`. A district or
police station code must match `^[A-Z0-9]{1,16}$` and a state code must match `^IN-[A-Z0-9]{2}$`
(else `400`). The answer of a `GET` of the profile and of each successful `PUT` is the profile view
`PV`: `{ version, personal, contact, aadhaar, address, education, languages, completeSections }`.
`aadhaar` is `null`, `{ "last4" }` or `{ "unreadable": true }` (the stored number does not
decrypt). `completeSections` lists, in this order, the sections that are complete: `personal`,
`contact` (always), `address`, `education`, `languages`.

An address is
`{ stateCode, line, districtCode, districtName, policeStationCode, policeStationName, postOffice, pinCode, railwayStation }`.
The rule depends on the state:

- West Bengal (`stateCode` is `IN-WB`): `districtCode` and `policeStationCode` are required, and
  the police station must be in the district. `districtName` and `policeStationName` must be
  `null`.
- Another state: `districtName` and `policeStationName` are required free text (at most 100 code
  points each). `districtCode` and `policeStationCode` must be `null`.

The state must be an active state of the masters. The address in an answer has `state`,
`district`, `districtName`, `subdivision`, `policeStation` and `policeStationName`: a master row is
`{ code, nameEn, nameBn, active }`. The subdivision is the subdivision of the police station and is
`null` for another state. No answer has the commissionerate.

| Route                                          | Body                                                                                            | Answers                                                                                                                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /profile`                                 | —                                                                                               | `200` `PV`. An account with no row gets version `0` and no write. `Cache-Control: no-store`.                                                                                             |
| `PUT /profile/personal`                        | `{ version, fatherName, motherName, gender, category, name?, dateOfBirth? }`                    | `200` `PV`. `name` and `dateOfBirth` (R1-152) can be absent: then they do not change (see below). `gender`: `male`, `female`, `transgender`. `category`: `UR`, `SC`, `ST`, `OBC`, `EWS`. |
| `PUT /profile/address`                         | `{ version, permanent, communicationSameAsPermanent, communication }`                           | `200` `PV`. The address form is above. `communication` is `null` when the 2 addresses are the same.                                                                                      |
| `PUT /profile/education`                       | `{ version, items: [{ level, board, year, rollNumber }] }`                                      | `200` `PV`. At most 10 items, each `level` 1 time, except `other` (it can repeat). `year` from 1950 to the year of today in IST.                                                         |
| `PUT /profile/languages`                       | `{ version, items: [{ language, ability }] }`                                                   | `200` `PV`. `language`: `bengali`, `nepali`; `ability`: `read_write_speak`, `none`.                                                                                                      |
| `PUT /profile/aadhaar`                         | `{ version, aadhaar }`: 12 digits, or 3 groups of 4 digits with 1 space between them, or `null` | `200` `PV`. `null` removes the number. A bad number gives `422` `aadhaar_invalid`. A JSON number gives `400`.                                                                            |
| `GET /masters/states`                          | —                                                                                               | `200` `[{ code, nameEn, nameBn }]`: the active states, sorted by `nameEn`, then `code`.                                                                                                  |
| `GET /masters/districts`                       | —                                                                                               | `200` `[{ code, nameEn, nameBn }]`: the active districts, sorted by `nameEn`, then `code`.                                                                                               |
| `GET /masters/districts/:code/police-stations` | —                                                                                               | `200` the active police stations of the active subdivisions of an active district; `404` when the district is not there or not active.                                                   |

The masters routes have no cache: each request reads the database, so a master load shows at once.
The district list has no state: the districts are the districts of West Bengal.

### The version rule

Each row has a `version`. A new account has version `0`, and each write adds 1. A `PUT` sends the
version that the browser read. The order of the checks of a `PUT` is: `413`; `Origin` (`403`);
session (`401`); body form (`400`); field rules (`422`); the read of the row; the masters (`422`,
address only); then:

- the values are the stored values: `200` with the current view, no write and no audit row (a retry
  after a lost answer, also with an old version);
- else the version is not the stored version: `409` `profile_changed`;
- else the write, in 1 transaction (read committed) with the audit rows. When 2 changes of the same
  row run at the same time, 1 writes and the other gets `409` (or `200` when its values are now the
  stored values). Never 2 writes with the same version, never a `500`.

The decryption of the stored Aadhaar number is not a check. A stored number that does not decrypt
(its key ID is not in the key ring, or its bytes are wrong) never stops a request and never gives
`500`:

- a read gives `"aadhaar": { "unreadable": true }`;
- the removal (`"aadhaar": null`) does not decrypt the number: it clears the 2 Aadhaar columns;
- a new number replaces the stored number; an unreadable number is never the same as it;
- a save of another section does not touch the 2 Aadhaar columns.

The Aadhaar number is compared with the decrypted stored number: the same number writes nothing and
makes no new encryption. Only a change encrypts it again, with the active key.

### The name and the date of birth (R1-152)

The candidate can change `name` and `dateOfBirth` until the first submitted application of the
account, in any drive (owner decision of 2026-12-29). The rules are those of the sign-up
(`@prb/accounts`). A body with the 2 stored values changes nothing.

- The source of the lock is the drive databases, not `candidate_summary` (a copy that can be late).
  After the version check, the API looks in each drive that is ready for a submitted application of
  the account. One is there: `409` `identity_locked`. A drive does not answer in time: `503`
  `drive_unavailable`, and nothing is saved.
- A submit and a change take the same account key in the drive database (an advisory lock), so they
  run one after the other. The change holds the key of each ready drive until the central write is
  committed. 2 changes at the same moment: 1 writes, the other gets `409` `profile_changed`.
- The change writes the audit event `account.identity_change` and 1 row in `duplicate_check_work`. A
  match that staff decided stays decided.
- `prb_app` can update only the columns that migration `central/0042_account_identity_change` gives.

### Profile error codes

| Code                | Status | When                                                                                                                  |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| `bad_request`       | 400    | The body form is wrong, or a master code in the path has a wrong form.                                                |
| `unauthorized`      | 401    | No valid session.                                                                                                     |
| `forbidden`         | 403    | A `PUT` without the `Origin` of the portal.                                                                           |
| `not_found`         | 404    | A police station list of a district that is not there or not active.                                                  |
| `profile_changed`   | 409    | The `version` is not the stored version, and the values are not the stored values.                                    |
| `identity_locked`   | 409    | R1-152: a new `name` or `dateOfBirth`, and the account has a submitted application. Nothing is saved.                 |
| `payload_too_large` | 413    | A JSON body of more than 16384 bytes.                                                                                 |
| `profile_invalid`   | 422    | A field fails a rule (also a master code). The body also has `fields` (see the field codes).                          |
| `aadhaar_invalid`   | 422    | The Aadhaar number does not have 12 digits, starts with 0 or 1, or has a wrong Verhoeff check digit. No other detail. |
| `drive_unavailable` | 503    | R1-152: a new `name` or `dateOfBirth`, and a drive database does not answer. Nothing is saved.                        |
| `internal_error`    | 500    | An error of the database or of Redis. No detail. A stored Aadhaar number that does not decrypt is not a cause.        |

### Field codes

An item of `fields` is `{ path, code }`. The path is the key of the field in the body, for example
`fatherName`, `permanent.pinCode` or `items.1.level`. An item never holds the value.

| Code                    | When                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `required`              | The value is empty after the spaces at the 2 ends are removed.                                                                                                                |
| `too_long`              | The text has more code points than the limit (`line` 200, `districtName` 100, `policeStationName` 100, `postOffice` 100, `railwayStation` 100, `board` 200, `rollNumber` 30). |
| `name_invalid`          | A name has a character that the name rule of R1-06 does not allow, or a lone surrogate.                                                                                       |
| `name_mixed_script`     | A name has Latin and Bengali letters.                                                                                                                                         |
| `date_of_birth_invalid` | R1-152: the date of birth is not a date, or fails the age rule of the sign-up.                                                                                                |
| `value_not_allowed`     | The value is not in the list of the field (`gender`, `category`, `level`, `language`, `ability`).                                                                             |
| `invalid_character`     | A free text has a control character, a lone surrogate or another character that is not allowed.                                                                               |
| `pin_invalid`           | The PIN code is not 6 digits that do not start with 0.                                                                                                                        |
| `year_out_of_range`     | The year is before 1950 or after the year of today in IST.                                                                                                                    |
| `too_many`              | A list has more than 10 items.                                                                                                                                                |
| `duplicate`             | A `level` (not `other`) or a `language` is 2 times in the list.                                                                                                               |
| `not_allowed`           | `communication` is not `null` while `communicationSameAsPermanent` is `true`, or a field is set that the state does not use.                                                  |
| `master_unknown`        | The master code is not in the table.                                                                                                                                          |
| `master_inactive`       | The master row is not active.                                                                                                                                                 |
| `master_mismatch`       | The police station is not in the district.                                                                                                                                    |

### Profile audit actions

Each write is in `withAudit`: 1 `audit_event` row and the `audit_change` rows of the trigger, in 1
transaction. The trigger writes the marker `{"redacted":true,"changed":true}` (or `false`) for
`aadhaar_ciphertext`, never the bytes. A change of a row by SQL is in `audit_change` too, with the
database user.

| Action                     | Actor                    | `old_value` and `new_value`                                                                  |
| -------------------------- | ------------------------ | -------------------------------------------------------------------------------------------- |
| `account.identity_change`  | `candidate`, the account | R1-152: the changed keys of a save that changes `name` or `dateOfBirth`.                     |
| `profile.personal_update`  | `candidate`, the account | The changed keys of `fatherName`, `motherName`, `gender`, `category`.                        |
| `profile.address_update`   | `candidate`, the account | The changed keys of `permanent`, `communicationSameAsPermanent`, `communication`.            |
| `profile.education_update` | `candidate`, the account | `{ "education": [...] }`.                                                                    |
| `profile.languages_update` | `candidate`, the account | `{ "languages": [...] }`.                                                                    |
| `profile.aadhaar_set`      | `candidate`, the account | `{ "aadhaar": null }` or the marker, then the marker. Never the number or its digits.        |
| `profile.aadhaar_remove`   | `candidate`, the account | The marker, then `{ "aadhaar": null }`.                                                      |
| `master.load`              | `system`, no actor ID    | `new_value`: `{ file (sha256 of the file), inserted, updated }`; `reason` is the `--reason`. |

An address value has the 9 keys of the address form. The subdivision has no key in it: it is only
in `audit_change`, as a column of the row. The object of a profile action is `candidate_profile`
with the account ID; `ip`, `device` and `request_id` come from the request. The object of
`master.load` is `master`.

### Profile log events

A line has the base fields of the logger and the fields below only. No line holds a value of the
profile, a name, a mobile number, an e-mail address, the Aadhaar number or its digits, a
ciphertext or a key.

| Event                    | Level | Fields                                                                           | What it means                                                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ----- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile_updated`        | info  | `accountId`, `section`, `result` (`changed` or `unchanged`), `requestId`         | A `PUT` gave `200`.                                                                                                                                                                                                                                                                                                                                 |
| `profile_conflict`       | info  | `accountId`, `section`, `requestId`                                              | A `PUT` gave `409` `profile_changed`.                                                                                                                                                                                                                                                                                                               |
| `profile_update_failed`  | error | `accountId`, `section`, `changeCommitted`, `errorName`, `errorCode`, `requestId` | A `PUT` gave `500`.                                                                                                                                                                                                                                                                                                                                 |
| `profile_read_failed`    | error | `errorName`, `errorCode`, `requestId`                                            | A `GET` of the profile or of a masters list gave `500` (database or Redis).                                                                                                                                                                                                                                                                         |
| `aadhaar_decrypt_failed` | error | `accountId`, `keyId` (the stored key ID), `requestId`                            | The stored number does not decrypt: its key ID is not in `AADHAAR_ENC_KEYS`, or the bytes or the row are not the bytes of the encryption. The answer is not `500`: the view has `{ "unreadable": true }`. The line comes at most 1 time for each request. The operator puts the old key back in the ring, or the candidate enters the number again. |

### The masters loader

```sh
pnpm --filter @prb/profile cli masters load --file <path> --reason <text>
```

The loader uses `MIGRATION_DATABASE_URL` (the login `prb_migrator`, as `cli migrate` of `@prb/db`).
The loader refuses a login that is not the migration login (not a member of `prb_owner`), for
example `prb_app` or `prb_admin`, with `master_load_failed`.
The file is JSON with 5 lists: `states`, `commissionerates`, `districts`, `subdivisions` and
`policeStations`. The format is in [The masters file](#the-masters-file). The loader checks the
lists and writes them in this order: states, commissionerates, districts, subdivisions, police
stations. A row comes after the rows it names. The file must have each row of the tables: the
loader never deletes a row (a row is made inactive with `"active": false`), and it never moves a
row to another parent. All changes are in 1 transaction with 1 `master.load` audit event; a file
that changes nothing writes nothing. The load takes the lock of the masters, so a save of an
address waits for it and then checks the new rows.

The output is 1 JSON line. On success, exit code 0 and on stdout:
`{"event":"masters_loaded","inserted":<n>,"updated":<n>,"unchanged":<n>}`. On failure, exit code
1 and on stderr: `{"event":"masters_load_failed","error":<code>,"row":<code of the row or null>}`.
The row is a code only when it has the form of a code; a code that is not safe to print is `null`.

| Error                             | When                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `reason_required`                 | No `--reason`, or an empty reason or only white space.                                                                          |
| `master_file_invalid`             | No `--file`, the file cannot be read, or it is not JSON of the form of the file (a missing list, an unknown key, a wrong type). |
| `master_code_invalid`             | The code of a state does not match `^IN-[A-Z0-9]{2}$`, or the code of another row does not match `^[A-Z0-9]{1,16}$`.            |
| `master_name_invalid`             | `nameEn` or `nameBn` is empty, has only white space, has a lone surrogate, or has more than 100 code points.                    |
| `master_duplicate`                | A code is 2 times in the same list.                                                                                             |
| `master_parent_unknown`           | The `districtCode` of a subdivision or the `subdivisionCode` of a police station is not in the file.                            |
| `master_row_missing`              | A row of the tables is not in the file.                                                                                         |
| `master_parent_changed`           | The file gives a row another parent.                                                                                            |
| `master_wb_required`              | The state `IN-WB` is not in `states`, or it is not active.                                                                      |
| `master_commissionerate_unknown`  | The `commissionerateCode` of a police station is not in `commissionerates`.                                                     |
| `master_commissionerate_inactive` | The `commissionerateCode` of a police station is a commissionerate that is not active.                                          |
| `master_load_failed`              | A wrong command, or another error (for example of the database). No detail.                                                     |

#### The masters file

The file is 1 JSON object with exactly these 5 keys, each a list: `states`, `commissionerates`,
`districts`, `subdivisions` and `policeStations`. A missing key, an unknown key or a list that is
not a list gives `master_file_invalid`. A list can be empty, except `states`, which must have the
row `IN-WB`.

Each row has `code`, `nameEn`, `nameBn` and `active`. A subdivision also has `districtCode`. A
police station also has `subdivisionCode` and, if it has one, `commissionerateCode`.

- **Codes.** Each code is a JSON string. A state code is the ISO 3166-2:IN code and must match
  `^IN-[A-Z0-9]{2}$`, for example `IN-WB`. Each other code must match `^[A-Z0-9]{1,16}$`. A code
  that is a number in the source data is written as text, for example `"17"`. The system compares
  codes as text, so `"17"` and `"017"` are 2 codes.
- **Names.** `nameEn` and `nameBn` are required and not empty. Each has 1 to 100 code points and
  is stored in NFC. A missing or `null` `nameBn` gives `master_file_invalid`. `nameBn` can hold
  the English name until the Board gives the Bengali name.
- **Commissionerate.** `commissionerateCode` is optional: a string, or `null`. No key and `null`
  mean "no commissionerate". A police station can name only an active commissionerate of the same
  file. To close a commissionerate, 1 file makes it inactive and removes it from each police
  station.
- **West Bengal.** The row `IN-WB` must be in `states` and must be active
  (`master_wb_required`).
- **The tables are complete.** The file must hold each row of the tables (`master_row_missing`).
  A row is closed with `"active": false`, never removed. A row never moves to another parent
  (`master_parent_changed`).

Example of a file, with made-up rows:

```json
{
  "states": [
    { "code": "IN-WB", "nameEn": "West Bengal", "nameBn": "পশ্চিমবঙ্গ", "active": true },
    { "code": "IN-AS", "nameEn": "Assam", "nameBn": "আসাম", "active": true }
  ],
  "commissionerates": [
    {
      "code": "17",
      "nameEn": "Test Commissionerate Seventeen",
      "nameBn": "পরীক্ষা কমিশনারেট সতেরো",
      "active": true
    }
  ],
  "districts": [
    { "code": "TD1", "nameEn": "Paschim Bardhaman", "nameBn": "পশ্চিম বর্ধমান", "active": true }
  ],
  "subdivisions": [
    {
      "code": "TS11",
      "districtCode": "TD1",
      "nameEn": "Asansol Sadar",
      "nameBn": "আসানসোল সদর",
      "active": true
    }
  ],
  "policeStations": [
    {
      "code": "TP111",
      "subdivisionCode": "TS11",
      "commissionerateCode": "17",
      "nameEn": "Asansol (North)",
      "nameBn": "আসানসোল (উত্তর)",
      "active": true
    }
  ]
}
```

### The profile screens of the portal

The portal shows the profile at `/profile` and `/bn/profile` (p08). `?edit=<form>` opens a form in
place of the read view of its section: `personal`, `address`, `education`, `languages` or
`aadhaar`. `?edit=aadhaar&remove=1` asks the candidate to confirm the removal of the Aadhaar
number. The address form has a state select (the active states of `GET /masters/states`). For
`IN-WB` the form shows a district select and a police station select (the stations of the chosen
district). For another state it shows 2 text fields, the district name and the police station
name. There is no subdivision select. The Aadhaar field is always empty: the page never gets the
full number, and it shows only `XXXX XXXX` and the last 4 digits. When the stored number does not
decrypt, the Aadhaar row says that the number cannot be read; it has `Remove`, and the candidate
can enter the number again. The browser keeps no Aadhaar number (no `localStorage`, no
`sessionStorage`, no URL); the form clears the field after a save.

The personal form has the name and the date of birth as inputs until the first submitted
application, and then as values with the reason (R1-152). The list of the applications can be late:
then the server refuses the save, and the form keeps the other answers. `/profile/preview` and
`/bn/profile/preview` show the full profile read only, with 1 link "Change" for each section and the
button "My details are correct". The save that completes the profile opens it. The button only shows a
confirmation and the link to the advertisements: nothing is stored, and it stops no application.

| Variable                       | Values                                                                                                                                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CANDIDATE_API_URL`            | Required (portal server). The origin of the candidate group, for example `http://api-candidate:3000`: an `http:` or `https:` origin with no path. The server pages call it with the session cookie; the browser never sees it.                                                  |
| `OTP_MAX_TRIES`                | Portal server. 1 to 10. Default 5. The portal counts the text `Tries left` of the OTP steps from it. It must be equal to `OTP_MAX_TRIES` of the OTP service.                                                                                                                    |
| `PUBLIC_DRIVES_COPY_SECONDS`   | Portal server. 0 to 60. Default 5. The home page and the page of an advertisement use their copy of the public drives for this time, then they ask the candidate group again. 0: they ask at each page load. When a request fails, the copy serves until it is 120 seconds old. |
| `GUIDES_DIR`                   | Portal server (R1-144). An absolute path. Not set: no drive has a guide "How to apply". The folder has 1 folder for each drive (`<drive code>/guide.json` and its pictures). The portal only reads it, and it serves only the pictures that `guide.json` names.                 |
| `PORTAL_BENGALI`               | Portal server (R1-151). 0 or 1. Default 0. 0: no page has a language link, and each `/bn` address goes to the same English address with a temporary redirect (`307`). 1: the Bengali pages and the language links show. It does not change a drive file, an SMS or an e-mail.   |
| `OTP_TTL_SECONDS`              | Portal server (R1-104). 60 to 900. Default 600. The life of a code in the help text. It must be equal to the setting of the OTP service.                                                                                                                                        |
| `OTP_RESEND_COOLDOWN_SECONDS`  | Portal server (R1-104). 30 to 600. Default 60. The wait before a new code in the help text. It must be equal to the setting of the OTP service.                                                                                                                                 |
| `OTP_RECIPIENT_LIMIT`          | Portal server (R1-104). 1 to 100. Default 5. The number of codes in the help text. It must be equal to the setting of the OTP service.                                                                                                                                          |
| `OTP_RECIPIENT_WINDOW_SECONDS` | Portal server (R1-104). 600 to 86400. Default 3600. The time for this number of codes in the help text. It must be equal to the setting of the OTP service.                                                                                                                     |
| `OTP_RECIPIENT_DAY_LIMIT`      | Portal server (R1-122). 1 to 100. Default 15. The number of codes in a day in the help text. It must be equal to the setting of the OTP service.                                                                                                                                |
| `SESSION_IDLE_SECONDS`         | Portal server (R1-104). 300 to 7200. Default 1800. The end of a session with no activity in the help and privacy texts. It must be equal to the setting of the candidate group.                                                                                                 |
| `SESSION_ABSOLUTE_SECONDS`     | Portal server (R1-104). 3600 to 86400. Default 28800. The longest session in the help and privacy texts. It must be equal to the setting of the candidate group.                                                                                                                |
| `LOGIN_TRUST_SECONDS`          | Portal server (R1-104). 86400 to 7776000. Default 2592000. The life of the device cookie in the privacy text. It must be equal to the setting of the candidate group.                                                                                                           |

The browser calls the candidate group and the OTP service on the origin of the portal. The CDN or
the ingress must send each request whose path starts with `/candidate/v1/otp/` to the OTP service,
each other request whose path starts with `/candidate/v1/` to the candidate group, and each other
path to the portal. So the session cookie `__Host-prb_session` and the `Origin` rule work with 1
origin. The candidate group and the OTP service must have the same `BOT_CHECK_HMAC_KEY` and the
same `PORTAL_ORIGIN`. This routing rule is to be confirmed: the owner did not yet answer the
question of how the browser reaches the OTP service in production (R1-44 plan, owner question Q5).

#### The profile browser tests

```sh
pnpm build
pnpm --filter portal exec playwright test --project=profile
```

The project `profile` needs Docker. Its setup project starts PostgreSQL (all central migrations),
Redis, the candidate group, the OTP service, the notification worker with the fake adapters and a
proxy of 1 origin on `http://localhost:3100`, which does the work of the CDN (`/candidate/v1/otp/`
to the OTP service, each other `/candidate/v1/` path to the candidate group, each other path to the
portal). New Aadhaar keys are made at each run. The bot check uses the adapter `pow` with 8 bits,
and a device makes 5 requests of an action before the first challenge. The tests run one at a time
on 1 database; each test starts with no account, an empty Redis and the test masters. To use a
Chromium that is already installed, set `PLAYWRIGHT_CHROMIUM_PATH`. The project `account` (the
account screens, R1-44) uses the same services:

```sh
pnpm --filter portal exec playwright test --project=account
```

The web server of the tests writes the output of the portal to a file in the temporary directory
of the system; the account tests check that no log has a password, a code or a token.
`pnpm --filter portal test:e2e` runs the 2 projects with the other browser tests of the portal.

### The guide "How to apply" of a drive

`/drives/<code>/how-to-apply` (and `/bn/...`) shows each screen from the sign-up to the PDF (R1-144):
the picture, a mark and a text for each field, and a pointer that moves from field to field. The page is
public. The link to it is on the page of the advertisement and on the start page of the application, only
when the drive has a guide. The guide is a folder in `GUIDES_DIR`, not in git.

The script `apps/portal/guide/cli.ts` makes the folder. It works only on this computer or on a test
server (https, with `test` or `demo` in the host name), because it signs up an invented candidate and
submits an application. The one-time code comes only from `GUIDE_OTP_CODE`:

```sh
GUIDE_OTP_CODE=<code> node apps/portal/guide/cli.ts --base-url <address> --drive-file <file> --out <folder>
```

- The labels, the help texts and the places of the fields come from the pages. The sentences are in
  `apps/portal/guide/texts/general.json` (all drives) and in the drive file (1 drive). The drive file has
  the values of the invented candidate too.
- `rules` in the drive file (R1-160, optional): the rules of the recruitment in clear words, in groups with a
  title. The script copies them to the guide. The page of the guide shows them before the steps, and the
  page of the advertisement shows them in place of its list "Other rules". They show only when the guide is
  for the published version of the drive. A person writes them, so compare them with the drive file.
- The script stops before a picture that shows a one-time code, a password, 12 digits as an Aadhaar
  number, or the word "General" as a category.
- The guide has a screen for the details and the documents, the larger view of a file, and the draft PDF
  (R1-153). The candidate's details are answers in the drive file, as each other field.
- `--check` compares the version in the guide with the published version of the drive. The page does the
  same, and an old guide has a note.

The steps for the test server are in
[its runbook](infra/test-server/README.md#add-the-guide-how-to-apply-of-a-drive-r1-144). The browser test
`apps/portal/e2e/profile/drives/guide.spec.ts` runs the script for the invented drive `t_guide_2018`.

### The account screens of the portal

The portal has the screens of the candidate account (R1-44) in English and in Bengali:

| Page                                                      | English                  | Bengali                     | Session |
| --------------------------------------------------------- | ------------------------ | --------------------------- | ------- |
| Registration: details and mobile OTP, email OTP, password | `/sign-up`               | `/bn/sign-up`               | No      |
| Account created (the registration number)                 | `/sign-up/done`          | `/bn/sign-up/done`          | Yes     |
| Log in                                                    | `/log-in`                | `/bn/log-in`                | No      |
| Log out                                                   | `/log-out`               | `/bn/log-out`               | Yes     |
| Reset your password (OTP to the mobile number)            | `/reset-password`        | `/bn/reset-password`        | No      |
| Change mobile number (2 OTPs)                             | `/account/change-mobile` | `/bn/account/change-mobile` | Yes     |
| Change email ID (2 OTPs)                                  | `/account/change-email`  | `/bn/account/change-email`  | Yes     |

- With no session, `/account/change-mobile` and `/account/change-email` go to the log-in page with
  `returnTo` (the path of the page), and `/sign-up/done` and `/log-out` go to the log-in page. With
  a session, `/sign-up` and `/reset-password` go to `/profile`, and `/log-in` goes to `returnTo`
  (see below).
- After the log-in the browser goes to `returnTo`, or to `/profile` (`/bn/profile` on a Bengali
  page). `returnTo` is used only when it is a path of the portal with letters, digits, `_`, `-` and
  `/` (and a query of these, `=` and `&`), of 512 characters or fewer, and not a log-in, log-out,
  sign-up or reset page. Each other value gives `/profile`.
- The log-in page reads `notice` from the query: `logged-out` (`You are logged out.`) or
  `session-ended` (`Your session ended. Log in again.`). Each other value is ignored.
- The log-out has 2 steps: the header link `Log out` opens `/log-out`, and the button `Log out` on
  that page sends `DELETE /candidate/v1/session`. A `GET /log-out` never ends a session.
- The screens keep no secret in the browser: no OTP, password, verification token or registration
  ID in a URL, `localStorage`, `sessionStorage`, `indexedDB`, a cookie that the script can read or
  a log line. The flow state is in the memory of the page only. Each form sends with
  `method="post"`. Each submit button is disabled until the page runs its script; with no
  JavaScript the page shows a notice (`account.noscript`).
- The account pages have `Cache-Control: no-store` and `<meta name="robots" content="noindex">`.
- The bot check runs in the browser: after `428 bot_check_required` the screen gets a challenge,
  solves the proof of work on the main thread in time slices of 12 ms (no Web Worker, so the
  Content-Security-Policy does not change) and sends the request again with the solution. While
  it solves, the page shows a status text (`account.status.botCheck`).
- The session warning is on `/account/change-mobile` and `/account/change-email`. The page reads
  `GET /candidate/v1/session` (this route does not move the idle end). 2 minutes before the idle
  end it reads the times again. When no other call moved the idle end, a dialog opens with the
  buttons `Stay logged in` (`POST /candidate/v1/session/extend`) and `Log out`. At the idle end
  the page reads the times again. When the session has no time left, the page sends
  `DELETE /candidate/v1/session` and goes to the log-in page with `notice=session-ended`.
- The texts are in `apps/portal/i18n/account.en.json` and `apps/portal/i18n/account.bn.json`.

## Final submit (R1-16)

The candidate sends the application of 1 drive after the last step of the form. The portal shows
the step `?section=preview`: the answers in 4 groups, the checklist, the declaration and the place.
After the submit, each URL of the application page shows the confirmation and the answers in
read-only form (`?section=submitted`). The payment is not open yet (R1-18): the button `Pay the fee`
is disabled.

### The route of the submit

`POST /candidate/v1/drives/<code>/application/submit` is in the candidate group. It needs the
`Origin` of the portal (`403`) and a session (`401`). The account is always the account of the
session. The answer is `200` with the view of the submitted application (`state` `submitted`,
`applicationNo`, `submittedAt`). `GET`, `PUT`, `PATCH` and `DELETE` on this path give `404`.

The body is strict. It has only these 6 keys; another key gives `400` `bad_request`:

| Key               | Value                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `version`         | Required. The `version` of the draft that the browser read (1 to 2147483647).                                    |
| `checklist`       | The IDs of the ticked boxes (at most 64, each `/^[a-z][a-z0-9_]{0,63}$/`). Absent: no box is ticked.             |
| `declaration`     | `true` when the candidate agrees to the declaration. Absent: `false`.                                            |
| `place`           | The place of the declaration (a text). Absent: no place.                                                         |
| `language`        | `en` or `bn`, the language of the page at the tick. Absent: `en`. The stored declaration record keeps it.        |
| `checklistDigest` | Required. The digest of the values that the boxes of the checklist showed: 64 lower-case hex digits (see below). |

No value of the body goes into a form column. The columns of the application come from the stored
draft and from the profile of `prb_central` that the server reads in the submit.

The boxes of the checklist are the list `previewChecklist` of the drive file, else the default
list: the name, the birth date field of the age rule, `gender`, `category`, `domicile_state` and
the post (when the form has the post field). A field gives a box only when the form has it and it
is visible. Then the boxes `photo` and `signature` come always. The portal and the server use the
same function (`checklistOf` of `@prb/application`).

The digest of the checklist (owner decision of 2026-12-15, OQ6): the preview sends
`checklistDigestOf(view)` of `@prb/application/form`, the SHA-256 (hex) of the canonical JSON of
the boxes: the list of `[box ID, value]` in the order of the checklist, where the value is the name
of the profile for `name`, the stored value of the field for a field box and `post` (`null` when it
has none), and `null` for `photo` and `signature` (a new file changes the `version`). The value is
the stored value, not the text of a language, so the digest is the same in English and Bengali. The
server makes the same digest from the profile and the draft at the submit (the same function; a
pure SHA-256 of `@prb/application`, `sha256Hex`, the same in the browser and in Node). A difference
gives `409` `profile_changed` with no write: the profile changed a value of a box after the preview
was read (for example the name, or the category in another tab). The page then loads the latest
view: the preview mounts again with the new values and no box ticked, the heading takes the focus,
the live region reads the message, and the same message is visible in the notice above the answers
(`#rb-submit-notice`, with no live role and no focus; it goes at the next press of "Submit
application"). A `409` `draft_changed` of the submit does the same with the message of a changed
draft. When the change makes a section of the form differ from the profile, the page shows that
section (with the message in the live region only). A value that no box shows (for example the father's name)
does not change the digest; the profile snapshot holds the value at the submit. No log line holds
the digest.

### Codes of the submit

Each error body is `{ error, requestId }`. Some codes also have 1 list of IDs (the column "Extra
key"). No body has a value of the form, of the profile or a rule text.

| Code                          | Status | Extra key         | When                                                                                                                                                                    |
| ----------------------------- | ------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bad_request`                 | 400    | -                 | The body form is wrong, or a `checklist` ID is not a box of this application.                                                                                           |
| `drive_not_found`             | 404    | -                 | The drive is not a ready drive.                                                                                                                                         |
| `draft_not_found`             | 404    | -                 | The account has no draft for this drive.                                                                                                                                |
| `drive_not_open`              | 409    | -                 | The application window of the drive is not open.                                                                                                                        |
| `draft_changed`               | 409    | -                 | `version` is not the stored version of the draft.                                                                                                                       |
| `profile_changed`             | 409    | -                 | `checklistDigest` is not the digest of the values of the boxes now (the profile changed after the preview was read).                                                    |
| `profile_incomplete`          | 409    | `missingSections` | A required section of the profile is missing, or the gender, the category or the state is not set.                                                                      |
| `section_incomplete`          | 409    | `sections`        | A section of the form is not complete. The IDs of the sections, in order.                                                                                               |
| `upload_incomplete`           | 409    | `slots`           | A required photo, signature or document has no checked file. The slots, in order.                                                                                       |
| `upload_declarations_missing` | 422    | `declarations`    | An upload declaration of R1-60 (`photo`, `signature`) is not stored, or has an old text version. The IDs, in order.                                                     |
| `not_eligible`                | 409    | `rules`           | The rules of the version of the draft do not pass. The failed rule IDs, then the unknown rule IDs.                                                                      |
| `checklist_not_ticked`        | 422    | `items`           | A box of the checklist is not ticked. The IDs of the boxes, in order.                                                                                                   |
| `declaration_not_ticked`      | 422    | -                 | `declaration` is not `true`.                                                                                                                                            |
| `place_required`              | 422    | -                 | `place` is absent, or empty after trim.                                                                                                                                 |
| `place_invalid`               | 422    | -                 | `place` has a control character, a bidi control (U+202A to U+202E, U+2066 to U+2069), a bidi mark (U+200E, U+200F, U+061C), U+2028 or U+2029. ZWNJ and ZWJ are allowed. |
| `place_too_long`              | 422    | -                 | `place` has more than 50 code points (after NFC and trim).                                                                                                              |
| `application_submitted`       | 409    | -                 | A save of a section, an upload link, an upload confirm or the PUT of an upload declaration of a submitted application (the lock).                                       |
| `internal_error`              | 500    | -                 | Another error, also a drive with no free application number. No detail.                                                                                                 |
| `drive_unavailable`           | 503    | -                 | The drive database does not answer. Try again later.                                                                                                                    |

The order of the checks of a submit is:

1. `Origin` (`403`), session (`401`), body form (`400`);
2. the drive (`404` `drive_not_found`), the draft (`404` `draft_not_found`);
3. a draft that is submitted: `200` with the stored result, no write and no audit row (a repeated
   submit, for example after a lost answer);
4. the window (`409` `drive_not_open`), the `version` (`409` `draft_changed`), the profile (`409`
   `profile_incomplete`), the digest of the checklist (`409` `profile_changed`), the form sections (`409` `section_incomplete`), the uploads (`409`
   `upload_incomplete`), the 2 upload declarations of R1-60 (`422` `upload_declarations_missing`),
   the rules (`409` `not_eligible`);
5. the checklist (`400` for an ID that is not a box, then `422` `checklist_not_ticked`), the
   declaration (`422` `declaration_not_ticked`), the place (`422` `place_required`,
   `place_invalid`, `place_too_long`).

The place field of the preview has no native `maxlength`: `maxlength` counts UTF-16 units before
NFC, and the server counts code points after NFC (U+09DC, U+09DD and U+09DF become 2 code points).
The page checks the place with `parsePlace` of `@prb/application/form`, the function of the server,
and shows the same error (`Enter a place of 50 characters or fewer.`) before any request.

The checks of step 4 and 5 and the writes are in 1 transaction (read committed). The draft row is
locked with `select ... for update` before each check that reads the draft, so 2 submits, or a save
and a submit, cannot both write. Then the transaction takes the next number of the drive, inserts
the `application` row (`state` `submitted`, `payment_state` `pending`; the trigger of R1-04 writes
the `summary_outbox` row), marks the draft and writes 1 audit event. A refusal or a failure leaves
no row, no outbox row and no audit row.

The submit uses the version of the **draft** for the form, the rules, the checklist and the
declaration, and stores its `config_version` and `rules_version` (owner decision of 2026-12-15,
OQ3 (b); design §8.4). A new published version does not change a draft: the corrigendum re-check
(R1-54) moves the drafts to the new version after the approval of a PRB admin. The window of the
submit is the window of the current version, as for the start, the read and the save.

### The lock

After the submit, the draft is locked:

- a save of a section, an upload link, an upload confirm and the PUT of an upload declaration
  (`/application/declarations/<id>`, R1-60) give `409` `application_submitted`, before any other
  check of the request;
- the read and the start of the application give the view of the submitted application: the drive
  at the version of the application, the stored values and the profile snapshot, never the current
  profile;
- a database trigger refuses each update of a submitted draft row. The service checks come first;
  the trigger is the second guard. A write that the trigger refuses also gives `409`
  `application_submitted`.

### The upload declarations of R1-60

R1-60 owns the 2 upload declarations (owner decision of 2026-12-15): the upload step stores them in
`application_draft.declarations` (drive migration `0010_draft_declarations`) as
`{ photo, signature }`, each `{ textKey, textVersion, lang, tickedAt }`. The submit reads this
column (`storedDeclarationsOf` of `@prb/application`) and compares each declaration with the
current text of the API (`DECLARATION_TEXTS`). A declaration that is not stored, or that has an old
`textVersion`, gives `422` `upload_declarations_missing` with the list `declarations`; the
candidate ticks it again on the upload step. Else the submit copies both objects into
`application.declarations`. The preview keeps its own 2 checklist boxes `photo` and `signature`.

### The drive migration `0011_application_submit`

`packages/db/migrations/drive/0011_application_submit.sql` adds to each drive database (it runs
after `0010_draft_declarations` of R1-60; the runner orders the files by their full name):

- the sequence `application_no_seq` (1 for each drive, gaps are permitted). `prb_app` has only
  `usage` on it;
- the columns of `application`: `config_version`, `rules_version`, `profile_snapshot`, `place`,
  `declaration`, `checklist`, `declarations` (a JSON object, the copy of the upload declarations)
  and `submitted_at`. When `submitted_at` is set, each of these columns must be set;
- the columns of `application_draft`: `submitted_at` and `application_id` (unique, a foreign key
  to `application`);
- the function and the trigger `application_draft_lock` (`before update` on `application_draft`).

The profile snapshot is the profile view without the Aadhaar data and without the list of the
complete sections. The declaration record is
`{ source, set, itemIds, language, tickedAt }`: it has the set and the item IDs, not the text.

### The drive migration `0012_application_fee_payment`

`packages/db/migrations/drive/0012_application_fee_payment.sql` (R1-69) runs after
`0011_application_submit`. It adds the check `application_fee_payment_check` to `application`:

```sql
submitted_at is null
or (fee is not distinct from 0) = (payment_state is not distinct from 'not_required')
```

A submitted row has the fee 0 exactly when its payment state is `not_required`. The check is
null-safe: a submitted row with no fee (`null`) and `pending` is accepted; a row with no fee and
`not_required`, or with the fee `0.00` and no payment state, is refused. A row that is not
submitted is not checked. Before the check, a block counts the submitted rows that do not agree
and stops the migration (`23514`) with `application_fee_payment_check: <n> submitted row(s) do
not agree`; it changes no row.

### The application number

The number is the prefix of the drive, then the 2-digit year of the drive, then the value of
`application_no_seq` padded with `0` to 7 digits: `wbp_cons_2024` gives `WC240000001`
(`applicationNumberOf` of `@prb/application`, the only place of the format; owner decision of
2026-12-15, OQ1 (c)). The prefix is the first letter of each of the first 2 parts of the drive
code that start with a letter: `WC`, `WS`, `KC`, `KS`. The year is the year of
`ageReferenceDate` of the drive file (`driveYearOf`, R1-164), thus the year of the recruitment: a
drive of 2026 that opens in January 2027 has `26`. The clock is never used. The number is unique in
1 drive only.

**Large drives:** a value up to 9,999,999 gives 11 characters (R1-155, owner decision of 2026-12-30;
design §9.5 has more than 1,000,000 applications in 1 drive). A larger value makes a longer number:
the function never cuts a digit and never fails for a large value. Before R1-155 the value had 6
digits. A stored number does not change, and the staff search finds both lengths.

### Zero-fee applications (R1-69)

By the owner decision of 2026-12-15 (design §6.2), an application whose fee is 0 is complete at
the final submit:

- `paymentStateOf(fee)` of `@prb/application` gives the payment state of the submit:
  `not_required` when the online total of the fee row of the candidate is 0, else `pending`. No
  fee row gives `pending`. Only the submit writes `not_required`; `state` stays `submitted`.
- `isApplicationComplete(state, paymentState)`: `state` is `submitted` and the payment state is
  `not_required` or `paid`. R1-23 and R1-68 read it.
- The draft view has the key `paymentState` (`pending`, `not_required`, `paid`, or `null` for a
  draft). The audit event `application.submitted` records `paymentState` in its new value. The
  summary outbox and `candidate_summary` carry the value through the R1-04 trigger.
- The portal: the confirmation of a `not_required` application says that the application is
  complete and shows no "Pay the fee" button. The strip of the application page shows
  `Fee | No fee` for a fee of 0 (never `₹0`); the drive card shows `No fee for your category` and `Last date to apply` (not `... and pay`).

This item makes no drive a zero-fee drive, and no file of `drives/` changes: each 2024 test drive
has a fee above 0 for each category. A drive has no fee when the fee rows of its published version
give 0. The tests use the synthetic drives `t_nofee_2024` and `t_mixfee_2024`.

### The 2 keys of the drive file

A drive file can have 2 optional top-level keys. A file without them keeps its canonical text and
its hash. No file of `drives/` has them yet.

- `previewChecklist`: 1 to 40 entries. Each entry is the `id` of a form field or the pseudo ID
  `name` or `post`, 1 time only. `photo` and `signature` are not permitted (`reserved_id`): these
  2 boxes are always there.
- `declaration`: `{ "items": [...] }` with 1 to 20 items. Each item has only `id`
  (`/^[a-z][a-z0-9_]{0,31}$/`, 1 time only), `en` and `bn` (not empty, no space at an end, at most
  2000 code points).

```json
"previewChecklist": ["name", "dob", "gender", "post"],
"declaration": {
  "items": [
    { "id": "a", "en": "All the information that I gave is true.", "bn": "আমার দেওয়া সব তথ্য সত্য।" }
  ]
}
```

The loader also reserves the section IDs `preview` and `submitted` (as `uploads`).

### The default declaration sets

A drive file with no `declaration` gets a default set of 2024. The texts are the portal text keys
`declaration.<set>.<id>` of `packages/ui/i18n`:

| Set             | Items      | Which drive                                                                  |
| --------------- | ---------- | ---------------------------------------------------------------------------- |
| `constable2024` | `a` to `e` | Each drive whose form does not have the field `paper_language`.              |
| `si2024`        | `a` to `f` | Each drive whose form has the field `paper_language` (so also `kp_si_2023`). |

A released set never changes its text: **a new wording is a new set name**. The stored
declaration record has only the set name and the item IDs, so a change of the text of a set would
change the meaning of the stored records. A test pins the SHA-256 of the texts of the 2 sets.

### Audit action and log events of the submit

The submit writes 1 audit event `application.submitted` (actor `candidate`, the account). The
object is `application` with the `id` of the new row. `new_value` has `applicationNo`,
`configVersion`, `rulesVersion`, `place`, `checklist`, `declaration` and `declarations` (the 2
copied upload declarations). A repeated submit writes no audit event.

A line has the base fields of the logger and the fields below only. No line has a value of the
form, of the profile, the place or a declaration text.

| Event                           | Level | Fields                                                          | What it means                                                                                                                      |
| ------------------------------- | ----- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `application_submitted`         | info  | `accountId`, `driveCode`, `configVersion`, `requestId`          | A submit gave `200` and wrote the application.                                                                                     |
| `application_submit_repeated`   | info  | `accountId`, `driveCode`, `requestId`                           | A submit of a submitted application gave `200` with the stored result. No write.                                                   |
| `application_submit_refused`    | info  | `accountId`, `driveCode`, `code`, `requestId`                   | A submit gave a code of the table above with the status `404`, `409` or `422`. `driveCode` is `null` for a code with a wrong form. |
| `application_draft_unavailable` | warn  | `accountId`, `driveCode`, `errorName`, `errorCode`, `requestId` | A submit (or another draft request) gave `503` `drive_unavailable`.                                                                |
| `application_draft_failed`      | error | `accountId`, `driveCode`, `errorName`, `errorCode`, `requestId` | A submit (or another draft request) gave `500`. The line has the name and the code of the error, never its message.                |

## Application PDF and confirmation (R1-17)

The worker makes 1 application PDF for each submitted application and stores it in the object
store of the files. The candidate downloads it from the confirmation page. When the application is
complete, the candidate gets 1 confirmation SMS and 1 confirmation e-mail. The code is in
`packages/documents` (`@prb/documents`) and `apps/worker/src/documents.ts`.

### Settings of the PDF

Only the worker reads these settings. `.env.example` has them as comments.

| Variable                       | Default                         | Values                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PDF_CHROMIUM_PATH`            | not set: the Playwright browser | An absolute path, 1 to 255 characters. The worker image sets `/usr/bin/chromium` (Debian `chromium`).                                                                                                                                                                                                                                                                                                           |
| `PDF_RENDER_TIMEOUT_MS`        | `30000`                         | 1000 to 120000. Milliseconds for 1 render. A longer render fails with `renderer_unavailable`.                                                                                                                                                                                                                                                                                                                   |
| `APPLICATION_PDF_CHECKSUM_KEY` | not set                         | The key of the checksum on a legacy-layout application PDF (R1-76). 32 to 256 characters. A secret: in production it comes from the secret manager. A value that starts with `fake-` stops a production worker. Not set: a drive with the template `application_pdf_legacy` gets no PDF (error `checksum_key_missing`). A change of the key gives each new PDF a new checksum and does not change a stored PDF. |

The worker also needs the file settings of R1-15 (`FILES_S3_*`). Without `FILES_S3_BUCKET` it logs
`documents_worker_disabled` and makes no PDF and no confirmation. Without the notify settings it
makes the PDF but sends no confirmation. A bad setting stops the worker; the message names the
variables and never shows a value.

### The queues

| Queue             | Jobs                                             | What it does                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`       | `application-pdf`, `confirmation`                | 2 jobs at a time. Job IDs `pdf-<drive code>-<application id>` and `confirmation-<drive code>-<application id>`, data `{ driveCode, applicationId }`, 5 attempts, exponential backoff from 5 s.      |
| `documents-sweep` | `documents-sweep` (scheduler, 60 s)              | For each drive: adds a job `application-pdf` for each submitted application with no document row, and a job `confirmation` for each complete application with fewer than 2 message rows.            |
| `draft-documents` | `draft-pdf`, `draft-pdf-sweep` (scheduler, 30 s) | The draft PDF before the final submit (R1-153). 4 jobs at a time, 5 attempts, 5 s between them. The sweep adds a lost job again and deletes old files. See "The draft PDF before the final submit". |

After the commit, the submit adds the job `application-pdf` (R1-155), so the PDF normally comes some
seconds after the submit. When the add fails (the log line `application_pdf_not_queued`), the submit
succeeds and the next sweep adds the job. Only the sweep adds the jobs of the messages and the PDF
after an edit: these come up to about 1 minute later. The sweep retries a failed job of the same ID with all its attempts, and replaces a
completed job (for example a confirmation job that ran before the payment was complete).

The confirmation goes out only for a complete application: `state = 'submitted'` and
`payment_state` `not_required` (after R1-69) or `paid` (after R1-18). The job adds the SMS and the
e-mail to the queue `notification` of R1-05 (templates `application_complete_sms_en` and
`application_complete_email_en`, in English for each language of the candidate) and then writes the
2 rows of `application_message`. A
candidate with no e-mail address gets a row `skipped` for the e-mail.

### The object store

- Each PDF is the object `documents/<drive code>/<26 random base32 characters>`. A new PDF is made
  only when the data of the application, the images or the template changed (`source_digest`); the
  download gives the row with the highest `id`.
- The worker role needs `PutObject` on `documents/*` and `GetObject` on `print/*` (the print
  copies of the photo and the signature). The PDF uses only print copies (design §12.1, §12.3):
  when a print copy failed or was skipped, the job stops with the permanent error
  `print_copy_missing` and makes no PDF.
- The API role (candidate group) signs `GetObject` links for `documents/*`.

### The draft PDF before the final submit (R1-153)

On the last step the candidate opens a PDF of the form as it is now, and then ticks "I checked the
draft". The submit needs both; the server checks it. The setting is `DRAFT_PDF` of the candidate group.

- **The source.** The API makes the same record that the submit writes, stores it as a private file and
  keeps its SHA-256 digest in `application_draft_pdf`. The worker prints this record with the template
  and the code of the final PDF. Each page has the mark `DRAFT - NOT SUBMITTED`; there is no application
  number, no barcode and no checksum.
- **A change makes the draft old.** The submit makes the record again. It must have the digest of a
  confirmed row. The digest covers the answers, the profile values, the files, the place and the language.
- **The way out.** With `fallback`, when the PDF failed or is not made after 60 seconds, the candidate can
  tick "I checked my answers on this page". The row and the audit then say `preview`.
- **The limit.** 20 new drafts in 1 hour for 1 account and drive. After that a request gives the way out.
- **The files** are `draft-documents/<public ID>...` in the files bucket. The sweep deletes them after the
  submit, after a new draft, or after 24 hours. Only the worker needs the right to delete.
- **The load.** 1 PDF takes about 0.2 s on the build computer, but the test server (t3a.large, 2 vCPU)
  made only about 1 PDF each second (measured on 2026-12-31 with a synthetic page). Size the workers of
  production from a load test on the real server.
- **The turns (R1-155).** 1 worker renders 2 PDFs at a time, drafts and final PDFs together. A waiting
  draft goes first, because its candidate waits on the page. After 3 drafts in a row a waiting final PDF
  has its turn (`apps/worker/src/render-turns.ts`).
- Audit events: `application.draft_pdf_requested`, `_made`, `_failed`, `_opened`, `_confirmed` and
  `_removed`. The log lines of the worker start with `draft_pdf_`.

### The table of the documents in the PDF (R1-153)

When a document of the drive has `details`, the application PDF and its draft print the table "Documents
submitted": 1 row for each uploaded document, with its name, number, issue date and authority. The
photograph and the signature are not in it. A drive with no `details` keeps its template and its PDF.
An application that already has a PDF keeps it.

- The table is 1 block, directly before the declaration, and never goes over 2 pages. The legacy form
  keeps 2 pages: the letters become smaller, not less than 7 points for capital letters.
- The drive check refuses a drive whose longest values cannot fit (`legacy_layout_overflow`). Use
  `maxLength` 30 for a number and 60 for an authority.
- The check counts the documents that 1 application can need together (R1-156). Documents for 2
  options of the same list are never together. A condition on a date, a number or a text counts as
  possible.
- Do not put a detail field in the `pdf` lines: it prints 2 times. For the driving licence use
  `details: ["licence_no"]`.

### The download route

`GET /candidate/v1/drives/:driveCode/application/pdf` needs a session. It gives `302` with
`Location` set to a signed link (`READ_LINK_TTL_SECONDS`, file name `<application number>.pdf`,
`Cache-Control: no-store`). Codes: `404` `drive_not_found`, `404` `application_not_found` (no
submitted application of the account), `404` `pdf_not_ready` (no PDF yet), `503`
`storage_unavailable` (a bad file setting or a signing error). Each signed link (the `302`) writes
1 audit event `application.pdf_downloaded` with no data change: the candidate, the object
`application` and its ID, no value, no key and no link (owner decision of 2026-12-16). A refusal
writes no audit event. The route writes the log line `application_pdf_link_issued` with the
account, the drive and the application.

### Audit and log events

The PDF job writes 1 audit event `application.pdf_made` (actor `documents`) for each new row of
`application_document`. The confirmation job writes 1 audit event `application.confirmation_queued`
for the 2 rows of `application_message`. The edit-notice job (R1-22) writes 1 audit event
`application.edit_notice_queued` (actor `documents`, the edit number and the channel states only)
for the 2 rows of kind `edit` of an edit. The worker lines start with `application_pdf_`,
`confirmation_`, `edit_notice_` and `documents_sweep_`. No line has a value of the application, a
file key, a signed link or a message text.

### The drive migration `0018_application_edit` (R1-22)

`packages/db/migrations/drive/0018_application_edit.sql` runs after `0016_application_hold`. It
adds:

- the column `application.edit_count` (0 to 10); a change of it gives a new summary version;
- the table `application_edit`: `id`, `application_id`, `edit_no` (1 to 10, unique for each
  application), `from_version`, `to_version`, `config_version`, `old_values`, `new_values` (the
  changed fields only), `edited_by` and `edited_at`. `prb_app` can only select and insert;
- the column `edit_no` of `application_document` and of `application_message` (0: the submit);
  the kind `edit` of `application_message` and the unique key
  `(application_id, kind, edit_no, channel)` in place of `(application_id, kind, channel)`;
- the kind `edit_notice` of `document_todo`.

**Deploy note.** The documents worker of an older release writes the messages with
`on conflict (application_id, kind, channel)`. After this migration that statement fails and the
job tries again. Stop the documents worker, run `pnpm --filter @prb/db migrate`, then start the
documents worker of this release.

### The upload in the edit window (R1-85)

When an edit makes a document necessary that the submitted application does not need, the candidate
uploads it on the edit page before the save. The document rules (`requiredIf`) of the drive version of
the application decide it. There is no new setting and no new table.

- `POST /candidate/v1/drives/<code>/application/edit/files` gives the link for 1 upload. The body has
  the version of the application, the changes, the slot and the file facts of R1-15. The API runs the
  plan of the edit on the changes. Only a document that the changes make necessary gets a link; each
  other document gives `409` `document_not_needed`. A file of the submitted application never changes.
- `POST .../application/edit/files/<uploadId>/confirm` examines the stored file (type, size, checksum),
  as R1-15 does. The answer is the edit view; `uploads` lists the files that no save uses yet.
- The checks of the edit (state, window, count, version) and the limits of R1-15 apply. The upload has
  no OTP: a file alone does not change the application. The save still needs the 2 OTPs.
- The 2 routes write the audit events of R1-15 with the number of the edit.

### A PDF with a password (R1-174)

A candidate PDF that needs a password to open is refused at the confirm step: `422` `file_invalid` with the code
`password_protected`. A PDF that opens without a password and only limits print or copy is accepted. The check is
`needsPassword` in `packages/files`. It applies to the draft, the edit window and the copy of an earlier document; the official
PDF of an advertisement keeps its own rule. There is no migration and no setting. Update the portal first, then the
API: an old portal page shows "The upload failed. Try again." for the new code.

### The documents of an earlier application (R1-172)

A candidate can use a document of an earlier submitted application, with its details, in the draft of
another drive: 1 press for each document. The API copies the file and the details into the draft.
After that, the 2 applications have no link: a change of one never changes the other. There is no
migration and no central document library.

The switch is `REUSE_DOCUMENTS_DRIVES`. For a drive that is not in the list, the list of the offers is
empty, the 2 other routes give `404`, and the API reads no other drive.

**Which document is offered.** All these rules are necessary:

- The application is of the same account, in another drive, submitted and not cancelled. The newest
  one that passes the rules counts, for each document.
- The draft needs the document, and it has no file for it yet. The photo, the signature, `noc_certificate` and the IDs
  of `REUSE_DOCUMENTS_NEVER` are always new.
- The 2 drive files have the same document ID, the same details and the same answers that make the document
  necessary (for example the same category).
- The details pass the rules of the new drive, also its date rules. The file passes its limits.

| Route (`/candidate/v1/drives/<code>/application/...`) | Answer                                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET earlier-documents`                               | `documents`: the slot, the application number, the type, the size and the details |
| `GET earlier-documents/<slot>/link`                   | A short read link for "View", and the application number                          |
| `POST earlier-documents/<slot>/use`                   | The draft view after the copy. The body: `version` and `applicationNo`            |

| Error                        | Status | Meaning                                                                   |
| ---------------------------- | ------ | ------------------------------------------------------------------------- |
| `earlier_document_not_found` | 404    | The switch is off, or no application has this document for the draft      |
| `earlier_document_changed`   | 409    | A newer application has the document: the candidate must look at it again |
| `file_invalid`               | 422    | The stored file is missing, needs a password or is not that of the record |
| `drive_unavailable`          | 503    | An earlier drive did not answer in 2 seconds                              |

The other errors are those of the upload (`draft_changed`, `drive_not_open`, `application_submitted`,
`too_many_uploads`, `storage_unavailable`). When 1 earlier drive does not answer, or the candidate has
more than 10 earlier drives, the page shows no offer: the newest document is not known. An offer can come a short time after the submit of the earlier
application, because the API finds the drives in `candidate_summary`.

A copy counts as 1 upload for `UPLOAD_LINKS_PER_HOUR`, also when it loses a race. It writes the 2 audit events of an
upload: `application.file_link_issued`, then `application.file_added` with the source (the drive code and
the upload ID). No log line has a path, a link,
a checksum or a detail.

**Before the switch of a drive.** Examine the drive files of the new and the earlier drives:

1. The same document has the same ID, and its details have the same IDs and the same types. If not, the page shows
   no offer for this document.
2. The No Objection Certificate has the ID `noc_certificate`. If not, put its ID in
   `REUSE_DOCUMENTS_NEVER`. The API cannot find a typing error in this setting, so look at the page after the start.
3. The new drive has the date rules of the EWS certificate and of the renewed OBC certificate. Without
   a date rule, the page also offers an old certificate.

### The migrations `0039_summary_edit_count` (R1-84, R1-86)

The central file adds `edit_count` and `config_version` to `candidate_summary`. The drive file adds the
2 values to the outbox payload and writes 1 outbox row for each application with a summary version, so
the copy job fills the old rows. No manual rebuild is necessary. "My applications" shows no edit link
for a row with no count (the time between the migration and the first copy run). Deploy steps: point 29
of the deployment list.

### The legacy layout (R1-76)

A drive version with `"templates": { "applicationPdf": "application_pdf_legacy" }` gets the PDF in
the layout of the legacy KP Constable 2024 form: A4, 2 pages, English labels, the title of the
optional drive-file key `formTitle.en`, and the legacy fields of the R1-61 profile snapshot. Each
page has 3 security marks: a tiled watermark, a Code 39 barcode and a checksum (HMAC-SHA256 with
the key `APPLICATION_PDF_CHECKSUM_KEY`). Another drive version gets `application_pdf_standard`
version `1` with no change.

- Without the key, the job of a legacy drive stops with the permanent error
  `checksum_key_missing`. The key is a secret from the secret manager; never put a value in a file.
- The checksum is computed at each render and is not stored. A change of the key gives a new PDF
  row at the next run of the job for an application; a stored PDF does not change.
- A page 2 text that is too long (more than 3000 code points, in most cases the declaration texts)
  stops the job with `legacy_layout_overflow`. No text is cut silently.
- The other permanent errors: `legacy_code_missing`, `barcode_text_invalid`,
  `checksum_input_invalid`, `legacy_value_invalid`.
- The PDF has no encryption and no print-only protection (a follow-up item).

The rules, the codes and the operator steps are in
[packages/documents/README.md](packages/documents/README.md).

### The lines of the drive file in the legacy PDF (R1-88)

A drive file can have the optional top-level key `pdf` (only with the template
`application_pdf_legacy`). It gives the education rows (`examinations`) and the lines (`lines`:
field, label `en` and the optional `bn`, `hidden` rule) that page 2 of the legacy PDF prints, in the order of the
file. Plan: [R1-88](docs/superpowers/plans/items/R1-88-pdf-lines-by-drive.md).

- A drive file with no key `pdf` keeps its hash and the PDF of R1-76 (template version `4` since
  R1-94: no EWS line). No file of `drives/` has the key.
- With the key, the job uses version `3` (version `5` since R1-94). The fixed part of the layout (header, photo, signature,
  declaration, watermark, Code 39, checksum) does not change; the 7 R1-76 rows of the constable
  fields print only when the drive lists them as lines.
- Limits: labels of 1 to 50 code points; `25 - 7 * (examinations - 1)` lines (25, 18, 11, 4); a line
  for a `text` field needs `maxLength` 200 or less. Gender, category and the birth date are fixed
  and cannot be lines.
- A field hidden by `showIf` prints `Not Applicable` or no line (`hidden`: `not_applicable` or
  `omit`); an empty value prints nothing after the colon.
- A page 2 that cannot hold its text stops the job with `legacy_layout_overflow` (never a cut text).
  The lines change only with a new published drive version.
- R1-90: the drive file check (upload and publish) refuses a `pdf` block whose longest possible
  values cannot fit page 2, with `{ path: 'pdf', code: 'legacy_layout_overflow' }`. The check
  counts a name of 100 and a board of 200 code points, the longest value of each line (`text`:
  its `maxLength`; `pick_list`: the longest English label; `Not Applicable`) and the longest
  declaration texts. To repair the file, use shorter labels, a smaller `maxLength`, or fewer lines
  or examination rows. The check runs only at the upload (`drive-config record`) and at the
  publish steps (prepare, approve, publish): the publish refuses the version with
  `legacy_layout_overflow` (API 422). A version that is already stored always loads again, for
  example in the PDF job (owner answer Q4 (b) of #122). Plan:
  [R1-90](docs/superpowers/plans/items/R1-90-legacy-layout-overflow.md).

### The category EWS on the legacy PDF (R1-94)

The category line shows `Category : EWS` for an EWS candidate: the stored category `E` (the own
option of a drive), or `G` with the stored answer `ews` true (the value of the profile category
EWS). No PDF has a separate EWS line. Each other category prints its option label. The watermark,
the barcodes and the checksum keep the drive code (`G` or `E`). A drive with no key `pdf` gets
template version `4` (version 2 without the EWS line); versions 1 and 2 stay for their stored PDFs.
A line of the field `ews` in a `pdf` block does not print, and a drive with the key `pdf` gets
version `5` (the texts of version 3 with this model; version 3 stays for its stored PDFs). Plan:
[R1-94](docs/superpowers/plans/items/R1-94-pdf-category-ews.md).

## Legacy fields (R1-61)

R1-61 adds the legacy fields to the profile and to the 3 drives of 2024 (revamp §5 D5, §9.2 to
§9.4.1). Plan: [R1-61](docs/superpowers/plans/items/R1-61-legacy-fields.md).

### New profile keys

| Section     | Key                             | Rule                                                                                                                                                                                                  |
| ----------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `personal`  | `maritalStatus`                 | `unmarried` or `married`, or `null` (not answered yet).                                                                                                                                               |
| `personal`  | `husbandName`                   | Only with `married`: `unmarried` and a name gives `not_allowed`. The name rule of the other names, with a maximum of 45 characters.                                                                   |
| `personal`  | `religion`, `religionOther`     | `religion` is 1 code of the list (`hinduism`, `islam`, `christianity`, `sikhism`, `jainism`, `buddhism`, `jewish`, `other`). `religionOther` is text of 30 characters or less, and only with `other`. |
| `personal`  | `community`                     | `rajbansi`, `garwali` or `gorkha`, or `null`. `rajbansi` needs the category `SC` (`community_category`).                                                                                              |
| `education` | `marks` or `grade` of each item | `marks` is from 0 to 100 with 2 decimals at most (`marks_out_of_range`, then `too_many_decimals`). `grade` is text of 10 characters or less. An item can have both.                                   |
| `address`   | `confirmPermanentStateCode`     | A key of the body, next to `permanent`. It must be equal to `permanent.stateCode` (`confirm_mismatch`). It is not stored.                                                                             |

The rules are pure functions of `@prb/profile/rules`: the browser and the server call the same
functions. The name field shows a hint "As in your Madhyamik admit card" (`profile.hint.name`).
The religion and the community are plain in `audit_event` and `audit_change`.

### Rule D5: the start rule does not change

`completeSections` and `REQUIRED_SECTIONS` do not change: a candidate with the 5 old sections can
start an application. The profile view has a second indicator, `pendingSections`, directly after
`completeSections`: `personal` is pending when it is complete and `maritalStatus` is `null`;
`education` is pending when it is complete and 1 or more items have no `marks` and no `grade`. The
profile screen shows a notice for each pending section. The final submit refuses with
`409 profile_incomplete` and `missingSections` when `pendingSections` is not empty (the same code
as an incomplete profile). The profile snapshot of a draft does not hold `pendingSections`; a
stored snapshot without the new keys is read with `null` for them.

### The migration

The central migration `0024_profile_legacy_fields` adds 5 nullable columns to `candidate_profile`:
`marital_status`, `husband_name`, `religion`, `religion_other` and `community`, with CHECK
constraints that accept each old row (all 5 columns `null`). The trigger `audit_row` covers the
new columns; the column rights of `prb_app` (update) and `prb_read` (select) are the same as for the
old columns. The marks and the grade are keys of the JSON items of the education list: no column.

The central migration `0041_profile_obc_community` (R1-142) adds the nullable column
`obc_community`, only for the category OBC (a CHECK constraint). The 66 codes are in
`packages/profile/src/rules/obc-communities.ts`. An OBC profile of before this migration has `null`:
its personal section is pending, and the candidate cannot submit before the value is given.

### The `v2` drive files

`kp_cons_2024`, `wbp_cons_2024` and `wbp_si_2024` each have `v2.json`, `v2.candidates.json` and
`v2.report.json` with the legacy fields (`govt_employed`, `govt_organisation` and `criminal_case` in all 3
drives; `nco_registration_no`, `msp_area` and `msp_discipline` only in the 2 constable drives,
`kp_cons_2024` and `wbp_cons_2024`), the legacy labels and help texts, and the
full legacy preview checklist. A published version does not change: the `v1` files stay byte for
byte as they are (a hash test guards them), and `kp_si_2023` has no `v2`. The format has no new
key. The `v2` file of a drive differs from `v1` by new fields and texts, and in `kp_cons_2024` and
`wbp_cons_2024` by the label and the help of `nco` and the labels of `msp` (the Meritorious Sports
Person quota, owner answer of 2026-12-17), `msp_from` and `msp_to` ("Represented in the game or event: from date" and "... to date", the
meaning of the legacy item 14c, owner answer of 2026-12-17).

The `wbp_si_2024` rule "departmental employee gives government employment Yes and the organisation
`KP`" is not in `v2` (the rule engine has no derived value; roadmap R1-73). The candidate answers
both fields.

### Profile pseudo IDs of `previewChecklist`

The key `previewChecklist` accepts the pseudo IDs `father_name`, `mother_name`, `perm_district`,
`perm_police_station`, `perm_post_office`, `perm_pin_code` and `community`, with the old `name` and
`post`. A profile ID gives a box of the kind `profile` (no field). The box `community` shows only
when the profile has a community. The entry `nco` (the field `nco`, the constant `STANDARD_FIELDS.exemptedCategory`; not
`nco_registration_no`, which has a normal field box) gives the box of the exempted category (kind
`exempted`, "I belong to the exempted category: Yes"), shown when the field is visible. The entry
`msp` (the field `msp`, the constant `STANDARD_FIELDS.mspClaim`) gives the box of the Meritorious
Sports Person quota (kind `sportsPerson`, "I am a Meritorious Sports Person: Yes"), shown when the
field is visible. The digest holds the value of the field for the 2 kinds. `@prb/application` makes the boxes, the digest and
the declaration set from them; no file of `apps/api/src/application`, `apps/portal/components/apply`
or `packages/application/src` names a drive code or a field ID of a drive file. The preview shows
the group "From your profile" from `DraftView.profile`.

### The `_v2` declaration sets

A form with the standard field `criminal_case` gets the sets `constable2024_v2` or `si2024_v2`.
Item (d) of these sets takes its wording from the answer of `criminal_case`: Yes, No, or, with no
answer, the "I have / have not" text. The stored declaration record does not change. The PDF of
R1-17 prints declaration (d) of the `_v2` sets from the `criminal_case` answer in the same way. The
sets of 2024 (`constable2024`, `si2024`) keep their text.

### Operator steps for a new drive version

1. `pnpm --filter @prb/drive-config cli record drives/<code>/v2.json --actor <actor> --reason "..."`
   (see [Make a new version](#make-a-new-version)). The record of the next version needs the
   previous version (`version_gap` otherwise).
2. The publish with 2 super admins (see [Publish a version](#publish-a-version)).
3. The refresh of `v_application` with the new form keys: call `refreshFlatViews` of `@prb/db`.
   No command does this yet (known limit, roadmap R1-33). Until then the flat view has no column
   for a new key.

### Log rule

No log line, no span attribute and no span event holds a value of the profile. A line has only the
keys of the R1-12 and R1-16 log rules (`accountId`, `section`, `result`, `requestId`, a code).

## Staff accounts

A staff member has a personal account in the admin group of the API (`API_GROUP=admin`, R1-07).
The login has 2 steps: a password, then an authenticator code or a recovery code. The code is in
`apps/api/src/staff` and `packages/staff` (`@prb/staff`).

### Settings

The admin group of the API reads the settings of the table below and the 3 Argon2 settings of
[Candidate accounts](#settings-2) (the same ranges and defaults). The candidate group reads none of
them. A bad or missing setting stops the service with exit code 1. The message names the variables
and never shows a value.

`STAFF_SESSION_HMAC_KEY` and `STAFF_TOTP_KEY` are secrets. They come from the secret manager into
the environment. Never put a real key in a file. `STAFF_TOTP_KEY` encrypts the authenticator
secrets in the database: a new key makes each stored secret unreadable. Each stored secret is bound
to its account (AES-256-GCM with the account ID as associated data): a copy in another account row
cannot be read.

| Variable                             | Values                                                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CONSOLE_ORIGIN`                     | Required. The origin of the console: `https://host`, or `http://host` in development and test. No path, query or fragment.                                                                                              |
| `STAFF_SESSION_HMAC_KEY`             | Required. 32 characters or more. The key of the keyed hashes of the staff sessions and of the Redis keys.                                                                                                               |
| `STAFF_TOTP_KEY`                     | Required. Standard base64 of exactly 32 bytes (44 characters). The key that encrypts the authenticator secrets and makes the recovery-code hashes.                                                                      |
| `STAFF_SESSION_IDLE_SECONDS`         | 300 to 3600. Default 900. A session ends after this time with no request.                                                                                                                                               |
| `STAFF_SESSION_ABSOLUTE_SECONDS`     | 3600 to 43200. Default 28800. A session ends after this time from the login.                                                                                                                                            |
| `STAFF_PENDING_SECONDS`              | 60 to 600. Default 300. Time from the right password to the second step of the login.                                                                                                                                   |
| `STAFF_LOGIN_MAX_FAILURES`           | 3 to 10. Default 5. Wrong passwords of 1 account (or e-mail) from 1 IP address in 1 window that set the first delay; also the wrong codes that lock the second factor.                                                  |
| `STAFF_LOGIN_FAILURE_WINDOW_SECONDS` | 60 to 86400. Default 900. The window of each counter (of step 1: from the last try).                                                                                                                                    |
| `STAFF_LOGIN_LOCK_SECONDS`           | 60 to 3600. Default 900. The cap of the delay of 1 IP address, and the time of a lock of the second factor.                                                                                                             |
| `STAFF_LOGIN_DELAY_BASE_SECONDS`     | 1 to 900. Default 60. The first delay of 1 IP address; each next wrong password doubles it up to `STAFF_LOGIN_LOCK_SECONDS`. Not more than `STAFF_LOGIN_LOCK_SECONDS`.                                                  |
| `STAFF_LOGIN_ACCOUNT_MAX_FAILURES`   | 10 to 40. Default 20. Wrong passwords of 1 account (or e-mail) from all IP addresses in 1 window that lock step 1.                                                                                                      |
| `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS`   | 60 to 300. Default 60. Time of the lock of step 1 of 1 account for all IP addresses.                                                                                                                                    |
| `STAFF_LOGIN_TRUST_SECONDS`          | 86400 to 7776000. Default 2592000 (30 days). The life of the trust of a device (R1-70), from the session that made it, and the `Max-Age` of `__Host-prb_staff_trust`. The command `reset-super-admin-2fa` reads it too. |
| `STAFF_LOGIN_TRUST_MAX_DEVICES`      | 1 to 20. Default 5. Trusts of 1 staff account; a new trust above the cap ends the oldest.                                                                                                                               |
| `STAFF_LOGIN_IP_LIMIT`               | 5 to 1000. Default 20. Login requests of 1 IP limit key in 1 window: an IPv4 address, or the `/64` network of an IPv6 address.                                                                                          |
| `STAFF_LOGIN_IP_WINDOW_SECONDS`      | 60 to 3600. Default 600. The window of the IP limit.                                                                                                                                                                    |
| `STAFF_FIRST_PASSWORD_TTL_SECONDS`   | 3600 to 604800. Default 259200 (72 h). A first password (the command `create-super-admin` and the create) expires after this time. The command reads it too.                                                            |
| `CONTACT_CHANGE_DAILY_LIMIT`         | 1 to 100. Default 10. The requests for a change of a lost mobile number or e-mail address that 1 staff member can open in 1 day (R1-105).                                                                               |

### Routes of the login

All routes are in the admin group under `/admin/v1`. Each route has exactly 1 access marker
(deny by default); the app does not start when a route has none. `GET /health`,
`GET /admin/v1/meta`, `POST /admin/v1/session`, `DELETE /admin/v1/session` and the 3 routes of the
password reset (`POST /admin/v1/password-reset/otp`, `/verify` and `/complete`, R1-45) are public. A
request that changes data needs the header `Origin` of `CONSOLE_ORIGIN` (else `403`) and, with a
body, `Content-Type: application/json` (else `415`). Each body is strict: an unknown key, a
missing key or a value of a wrong type gives `400` `bad_request`.

- `POST /admin/v1/session` (public), body `{ "email", "password" }`: step 1. The e-mail is
  compared in its normal form (no white space at the 2 ends, lower case). A bad e-mail or a
  password of more than 256 code points gives `400`. A wrong e-mail, a wrong password, a
  disabled account and an account with the role `vle_operator` give the same `401`
  `unauthorized`, after exactly 1 Argon2 verify, and each counts as a failure (design §5.1: the
  VLE login is in the candidate group, R1-21). `200`
  `{ "next": "totp" | "enrol" }` and only the pending cookie. A lock or the IP limit gives `429`
  `too_many_requests` with `Retry-After`.
- `POST /admin/v1/session/second-factor` (the pending cookie), body `{ "code" }` (6 digits) or
  `{ "recoveryCode" }` (exactly 1 of the 2, else `400`): step 2. `204`, the session cookie, and the
  pending cookie with `Max-Age=0`. A wrong, used or old code gives `401` `second_factor_invalid`.
  An account with no 2FA gives `409` `enrolment_required`. No pending state gives `401`
  `unauthorized`.
- `POST /admin/v1/session/enrol` (the pending cookie of an account with no active 2FA), no body:
  the enrolment start. `200` `{ "secret", "otpauthUri" }`: a new authenticator secret (32
  characters of base32) and its `otpauth://totp/...` URI for the QR code. The answer is the only
  place of the secret: the database keeps it encrypted with `STAFF_TOTP_KEY`. A second start with
  the same pending state gives `409` `enrolment_started` (step 1 again gives a new pending state
  and a new secret). A start whose write failed (`500`) stores no secret, and a new start with the
  same pending state works. An account with an active 2FA gives `409` `already_enrolled`.
- `POST /admin/v1/session/enrol/verify` (the pending cookie), body `{ "code" }` (6 digits): the
  first code of the authenticator app. `200` `{ "recoveryCodes": [10 codes XXXX-XXXX-XXXX] }`, the
  session cookie and the pending cookie with `Max-Age=0`. The 2FA is then active. The answer is the
  only place of the recovery codes: the database keeps only a keyed hash of each code. A wrong code
  gives `401` `second_factor_invalid` and counts for the lock of the second factor. No enrolment
  start gives `409` `enrolment_required`.
- A recovery code is valid 1 time, only for its own account, in the second-factor route
  (`{ "recoveryCode" }`). The case, the dashes and white space do not matter. No route shows a code
  again: when the codes are used, a super admin resets the 2FA.
- `DELETE /admin/v1/session` (public; it reads the session cookie): ends the session, writes 1
  audit event `staff.logout`, and gives `204` with the session cookie and `Max-Age=0`. With no
  session it gives `204` and writes no audit row. The audit event commits before the session ends:
  when the audit write or the end fails, the answer is `500`, the session can stay, and a retry ends
  it.
- `GET /admin/v1/me` (a session): the own account and the own active grants.
- `PUT /admin/v1/me/password` (a session), body `{ "currentPassword", "newPassword" }` (each 1 to
  1024 characters, else `400`): the password change. See
  [The first password and the password change](#the-first-password-and-the-password-change).
- `GET /admin/v1/session` (a session, also with a first password; R1-52): the time to the end of
  the session. `200` `{ "expiresInSeconds", "endsBy": "idle" | "absolute" }`: the whole seconds to
  the earlier of the idle end and the absolute end. The read never moves the idle end, with or
  without `X-Prb-Background: 1`: only the extend below moves it.
- `POST /admin/v1/session/extend` (a session, also with a first password; R1-52), body `{}`:
  "Stay signed in" of the console, a real action of the person. It writes 1 audit event
  `staff.session_extended` with `new_value` `{ "expiresInSeconds" }` (never a token), then moves
  the idle end. `200` with the body of `GET /admin/v1/session`. The extend never moves the absolute
  end. A request with `X-Prb-Background: 1` gives `400` and does not move the end. A failed audit
  write gives `500`, 1 log line `staff_session_extend_failed`, and does not move the end. A
  session that ended in the meantime gives `401`.
- `POST /admin/v1/password-reset/otp`, `/verify` and `/complete` (public): the staff password
  reset. See [Password reset of a staff member](#password-reset-of-a-staff-member).

### The first password and the password change

- The command `create-super-admin` and `POST /admin/v1/staff` make a first password: 20 random
  characters of `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789`. It is shown 1 time
  (the command output or the answer of the create). Give it to the person on a safe path.
- A first password is a one-time password: it is valid only until the forced change, and it
  expires `STAFF_FIRST_PASSWORD_TTL_SECONDS` after it was made (default 72 h; the column
  `staff_account.first_password_expires_at`, null for a password that the person chose). Step 1
  with an expired first password gives `401` as a wrong password (the same work, a counted
  failure) and writes `staff.login_failed` with `new_value`
  `{ "emailMasked", "reason": "first_password_expired" }`. Then a super admin disables the
  account and makes a new one.
- An account with a first password (`passwordMustChange` `true`) logs in and enrols the
  authenticator as usual. Then it can only use `GET /admin/v1/me`,
  `PUT /admin/v1/me/password` and the log out. Each other route gives `403`
  `password_change_required` and changes nothing.
- The password rules: 12 to 256 code points (in NFC), and no part of the e-mail before the `@` and
  no word of the name of 3 or more code points (case does not matter). A refusal gives `422`
  `password_too_short`, `password_too_long` or `password_personal_data`. A new password that is
  the current password gives `422` `password_same`.
- A wrong current password gives `422` `current_password_wrong` and counts as a wrong password of
  step 1 of the login, with the IP address of the request (the login limit below): a delay or a
  lock stops step 1 and the password change (`429` `too_many_requests` with `Retry-After`).
- A first password after its end (`first_password_expires_at`) is a wrong current password: the
  change gives `422` `current_password_wrong`, counted and audited as above.
- A change writes the new Argon2id hash, sets `password_must_change` to `false` (and
  `first_password_expires_at` to null) and writes 1 audit
  event `staff.password_change` (the hash only as the redacted marker). Each other session of the
  account ends, and the answer `204` gives the session a new token in the cookie
  `__Host-prb_staff`. When the new session cannot be made, all sessions of the account end and the
  answer clears the cookie: log in again with the new password.
- R1-07 had no staff password reset (design §16 asks for an OTP for a password reset). R1-45 adds
  it: see [Password reset of a staff member](#password-reset-of-a-staff-member). For an account
  that cannot reset (no active 2FA), a super admin disables the account and makes a new one. The
  new account can have the same e-mail: only an active account holds its e-mail. An enable of the
  old account then gives `409` `staff_email_taken`.

### Password reset of a staff member

A staff member who forgot the password sets a new password with a one-time code that goes to the
staff e-mail (R1-45, design §16). The reset is self-service: no route names an account ID, and
a super admin resets the own password in the same way. The OTP service of `@prb/notify` makes the
code with the purpose `staff_password_reset` (channel `email`, the template
`otp_staff_password_reset_email`, the settings `OTP_*`); the worker sends it. In development the
e-mail is in Mailpit (`http://127.0.0.1:8025`).

**Who can reset.** An active account with an active 2FA and a role that is not `vle_operator`. A
disabled account, a `vle_operator` account and an account with no 2FA (a new account before its
enrolment) get no code: the e-mail alone must not give a full account. Such a person asks a super
admin. A super admin who lost the authenticator still uses the break-glass command
`reset-super-admin-2fa` (see [Database operations (runbook)](#database-operations-runbook)).

**The answers do not show an account.** A known e-mail, an unknown e-mail, a disabled account, a
`vle_operator` account and an account with no 2FA give the same status, the same body and the same
header names, and do the same work in Redis (each request makes 1 OTP state: a decoy state when no
code goes out). The `429` of the limits is the same for each e-mail. No answer has a code, an
e-mail address or a cookie.

The 3 routes (the `Origin` and the `Content-Type` rules of the admin group apply; a body is
strict, else `400` `bad_request`):

1. `POST /admin/v1/password-reset/otp`, body `{ "email" }` (1 to 320 characters, an e-mail in
   the form of the login): `202`
   `{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}` (the values of the OTP
   settings) for each e-mail that the limit allows. The e-mail is compared in its normal form. The
   OTP limits of R1-05 (the resend cooldown, the recipient limit and the IP limit) still apply,
   but give the same `202` (no code goes out). Each allowed request writes 1 audit event
   `staff.password_reset_requested`.
2. `POST /admin/v1/password-reset/verify`, body `{ "email", "code" }` (6 ASCII digits): `200`
   `{"verified":true,"verificationToken":"<43 characters>"}`. A wrong, ended or used code, and a
   code that an OTP limit refuses, give `422` `otp_invalid`. The verify writes no audit row and
   reads no account.
3. `POST /admin/v1/password-reset/complete`, body `{ "email", "verificationToken", "newPassword" }`:
   `204` with no cookie. The order of the checks: (a) the length rules of the password
   (`422` `password_too_short` or `password_too_long`); (b) the token, not used yet (else `422`
   `verification_invalid`); (c) the account can still reset (a disable, a role change or a 2FA
   reset after the verify gives `422` `verification_invalid`); (d) the rules with the data of the
   account (`422` `password_personal_data`) and `422` `password_same`; (e) the end of all sessions
   and all trusted devices of the account; (f) 1 transaction with the write of the new Argon2id
   hash, 1 audit event `staff.password_reset` and the use of the token (1 time only: a second
   complete gives `422` `verification_invalid`). A password that a rule refuses, or a failure
   before the commit (`500`, the password does not change), keeps the token: the person can try
   again with the same token. The sessions end before the write, so a failure never leaves an old
   session valid after a changed password. The password rules are
   the rules of the password change. The change also sets `password_must_change` to `false`.

**The limits.** The request and the verify each have their own limit set with the rules and the
values of the login limit (R1-46, the `STAFF_LOGIN_*` settings), separate from the login set: each
request (or verify) counts. The 5th from 1 IP address for 1 e-mail in a window sets a delay of 60 s
for that address, and each next one doubles it up to 900 s. The 20th from all IP addresses locks
the e-mail for 60 s. A refused request gives `429` `too_many_requests` with `Retry-After`, writes no
audit row and makes no OTP state. A right code clears the count of its e-mail and IP address in the
verify set. The reset requests do not count for the login limit, and a login lock does not stop a
reset request.

**After the reset.** A reset ends all sessions and all trusted devices of the account, and gives no
session: the next sign-in still asks the password and then the authenticator code. The steps after
the commit:

- all sessions of the account end again, then all its trusted devices (R1-70; a login in the short
  time before the commit); each of the 2 steps has up to 3 tries;
- the login limit of the account (the account counter and each delay of 1 IP address) and the lock
  and the count of the second factor are cleared (owner answer Q6); when a delay or a lock of the
  login, or a lock or a count of the second factor, was there, 1 audit event `staff.login_unlock`
  with `new_value` `{ "by": "password_reset" }`;
- the 2 reset limit sets of the e-mail are cleared;
- the security notice `account_security_notice_email` goes to the staff e-mail.

Each step runs, also when an earlier step fails. When a step fails, the answer is `500` and 1 log line
`staff_password_reset_failed` with `changeCommitted` `true`: the new password is in force. Sign in
with it. A super admin can clear a login lock that stays (`POST /admin/v1/staff/:id/login-unlock`).

### Sessions

- The session cookie is `__Host-prb_staff=<token>; Path=/; HttpOnly; Secure; SameSite=Strict`
  (no `Domain`, no `Max-Age`). The pending cookie of step 1 is `__Host-prb_staff_pending` with
  `Max-Age` of `STAFF_PENDING_SECONDS`. A token is 32 random bytes (43 characters of base64url).
  Only the cookie is a session: the header `Authorization` is not read. The candidate cookie
  `__Host-prb_session` is never a staff session, and a staff token is never a candidate session.
- Only step 2 makes a session. A TOTP code is valid for the steps `s-1` to `s+1` (30 s each), and
  each step 1 time: the step of an accepted code and each earlier step are refused after it.
- A session ends `STAFF_SESSION_IDLE_SECONDS` after its last request and
  `STAFF_SESSION_ABSOLUTE_SECONDS` after the login. A new login ends the session of the session
  cookie of its request. A disabled account loses all its sessions at its next request.
- R1-52: the console shows a warning `CONSOLE_SESSION_WARNING_SECONDS` before the end (see
  [The pages of the console](#the-pages-of-the-console)). It reads the end with
  `GET /admin/v1/session` and `X-Prb-Background: 1`, so the read never moves the idle end (R1-24
  Q4). Only "Stay signed in" moves it, with `POST /admin/v1/session/extend` and 1 audit event
  `staff.session_extended`. A staff password reset ends all sessions of the account.
- The login limit of step 1 (R1-46, ASVS 2.2.1) has the rules of the candidate login with the
  `STAFF_LOGIN_*` settings. Each account (or e-mail with no account) has 2 counters in Redis: the
  pair counter of the account and the IP address of the request, and the account counter from all
  IP addresses. The 5th wrong password from 1 IP address (`STAFF_LOGIN_MAX_FAILURES`) sets a delay
  of 60 s (`STAFF_LOGIN_DELAY_BASE_SECONDS`) for that address only, and each next wrong password
  from it doubles it: 60, 120, 240, 480, then 900 s (`STAFF_LOGIN_LOCK_SECONDS`). The 20th wrong
  password from all addresses (`STAFF_LOGIN_ACCOUNT_MAX_FAILURES`) locks step 1 of the account for
  60 s (`STAFF_LOGIN_ACCOUNT_LOCK_SECONDS`). The window of each counter is
  `STAFF_LOGIN_FAILURE_WINDOW_SECONDS` from the last try. A try counts before the hash. A delayed
  or locked step 1 gets `429` with `Retry-After` after 1 verify of the dummy hash, with the same
  answer for a known and an unknown e-mail and for a right and a wrong password. A right password
  deletes the delay of its IP address and the account count. Each new delay or lock writes 1 log
  line `staff_login_locked` and counts in the metric. The first new delay or lock of an account or
  e-mail and a scope in a window (`STAFF_LOGIN_FAILURE_WINDOW_SECONDS`) also writes 1 audit event
  `staff.login_locked` with `new_value` `{ "scope", "seconds" }` (`account_ip` or `account`), also
  when the try then ends in a `500`; the next ones in that window write no audit event (mark key
  `staff:lim:m:<h>`, as for the candidates). The IP limit (`STAFF_LOGIN_IP_LIMIT`) does
  not change.
- 5 wrong codes lock the second factor of the account for `STAFF_LOGIN_LOCK_SECONDS`, and end the
  pending state (this lock does not change). Step 1 of an account with a locked second factor
  gives `429` only after the right password; a wrong password gives `401`, as for any account.
- A super admin clears the lock of a staff account with
  `POST /admin/v1/staff/:id/login-unlock` (see "Routes of the staff management"). A 2FA reset
  (`POST /admin/v1/staff/:id/totp-reset`) also clears it. 1 lock lasts at most
  `STAFF_LOGIN_LOCK_SECONDS`, but an attacker with a few IP addresses can set the next account lock
  just after the end of each lock, as for the candidates (see "The limit of the account lock" in
  "Candidate accounts"). An unlock then gives only a short time: 20 more tries lock the account
  again. The repair is the trusted device (R1-70, below): a browser that signed in before passes
  the account lock of step 1.
- A trusted device (R1-70) has the rules of "Trusted devices" in "Candidate accounts", with the
  `STAFF_LOGIN_*` settings, the key `STAFF_SESSION_HMAC_KEY` and the cookie
  `__Host-prb_staff_trust=<value>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=<STAFF_LOGIN_TRUST_SECONDS>`.
  Only the answer that makes a session sets it: step 2 (a TOTP code or a recovery code), the
  enrolment verify and the password change. Step 1 never sets it. A valid trust skips only the
  account lock of step 1: step 1 still needs the right password, and step 2 still needs the code.
  It does not skip the delay of 1 IP address, the IP limit (`STAFF_LOGIN_IP_LIMIT`) or the lock of
  the second factor. A trusted step 1 during an account lock writes 1 log line
  `staff_login_lock_trusted` and counts in `prb.login.trusted` with `group` `staff`. The staff
  password change, the 2FA reset and the command `reset-super-admin-2fa` end all trusts of the
  account (see "The revocation of the trusts" in "Candidate accounts").
- Each answer of the admin group has `Cache-Control: no-store`.
- Each session writes exactly 1 audit event for the login (the actor is the account, with the IP
  address, the device and the request ID): `staff.login` for a TOTP code. A login with a recovery
  code or with the enrolment verify is 1 transaction with its change and 1 event: the action of
  the change (`staff.recovery_code_used` or `staff.totp_enrolled`) with a `new_value` that records
  the login. The pending state ends only after the commit: when the change is refused or fails, the
  new session ends, no login event stays, and the same pending state can try again. A failed try and a lock also write 1 audit event each,
  with no data change (design §14 point 1). A request that the lock or the IP limit refuses before
  the hash writes no row. A failed step 1 with no account writes the same event (the same work).
  When the audit write of a failure fails, the answer is `500` with 1 log line `staff_login_error`.

### Audit actions of the staff login

The actor of each event is the account (its role), with the IP address, the device and the
request ID. A failed step 1 or a lock of an e-mail with no account has `actor_id` null,
`actor_role` `anonymous` and `object_id` null; its `new_value` is only `{ "emailMasked" }`, never
the e-mail. No audit value has a password, a secret, a code or a hash: `audit_change` shows
`password_hash`, `totp_secret_enc` and `code_hash` only as
`{"redacted":true,"changed":<true or false>}`.

| Action                           | When                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff.login`                    | A session was made with a TOTP code in step 2                                                                                                                                                                                                                                                                                 |
| `staff.logout`                   | A log out ended a session                                                                                                                                                                                                                                                                                                     |
| `staff.password_rehash`          | A login made a new hash of an old password hash                                                                                                                                                                                                                                                                               |
| `staff.password_change`          | The own password was changed (`PUT /admin/v1/me/password`)                                                                                                                                                                                                                                                                    |
| `staff.totp_enrol_started`       | The enrolment start stored a new encrypted secret                                                                                                                                                                                                                                                                             |
| `staff.totp_enrolled`            | The enrolment verify made a session, the 2FA active and 10 recovery codes in 1 transaction; `new_value` `{ "login": true, "secondFactor": "totp", "enrolled": true }`                                                                                                                                                         |
| `staff.login_failed`             | Step 1 refused (wrong e-mail or password, not active, `vle_operator`); `new_value` `{ "emailMasked" }`, with `"reason": "first_password_expired"` for an expired first password                                                                                                                                               |
| `staff.login_locked`             | A wrong password of step 1 or of the password change that sets a delay or a lock of the login limit (at most 1 for each subject and scope in a window; `new_value` `{ "scope": "account_ip"                                                                                                                                   | "account", "seconds" }`), or the wrong code that locks the second factor (`new_value` `{ "factor": "second_factor" }`) |
| `staff.login_unlock`             | A super admin cleared the login lock (`new_value` `{ "by": "unlock" }`), or a 2FA reset cleared a count or a lock (`{ "by": "totp_reset" }`); `old_value` `{ "lockedSeconds", "failures" }`; with the reason. A staff password reset cleared an active delay or lock (`{ "by": "password_reset" }`, actor `anonymous`, R1-45) |
| `staff.password_change_failed`   | The password change refused a wrong current password (the actor and the object are the account; it counts in the lock of step 1)                                                                                                                                                                                              |
| `staff.second_factor_failed`     | Step 2 or the enrolment verify refused (wrong, used or old code)                                                                                                                                                                                                                                                              |
| `staff.recovery_code_used`       | A recovery code made a session in the second-factor route, in 1 transaction; `new_value` `{ "login": true, "secondFactor": "recovery_code" }`                                                                                                                                                                                 |
| `staff.password_reset_requested` | A request of a reset code that the limit allowed (R1-45). Actor `anonymous`; `object_id` the account or null; `new_value` `{ "result": "sent" \| "limited" \| "not_allowed" \| "no_account" }` (`limited`: an OTP limit of R1-05 sent no code). Never the e-mail                                                              |
| `staff.password_reset`           | The complete of a reset wrote the new password (R1-45). Actor `anonymous`; `object_id` the account; the hash only as the redacted marker                                                                                                                                                                                      |
| `staff.session_extended`         | "Stay signed in": the idle end moved (R1-52). The actor is the account; `new_value` `{ "expiresInSeconds" }`                                                                                                                                                                                                                  |
| `staff.second_factor_renewed`    | A new TOTP code renewed the second factor of the session (R1-105). The actor is the account                                                                                                                                                                                                                                   |

### Redis keys of the staff login

Each key has a keyed hash (HMAC-SHA-256 with `STAFF_SESSION_HMAC_KEY`), never a clear token, ID,
e-mail or IP address. The clock of the service decides each end; the TTL only removes old keys.

| Key                                                                                                                                                                                                            | Holds                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff:sess:<h>`                                                                                                                                                                                               | 1 session: the account ID, the login time and the time of the last request                                                                                                                                  |
| `staff:sess:acct:<h>`                                                                                                                                                                                          | The session keys of 1 account                                                                                                                                                                               |
| `staff:sess:gen:<h>`                                                                                                                                                                                           | The generation of the sessions of 1 account (no TTL)                                                                                                                                                        |
| `staff:pend:<h>`                                                                                                                                                                                               | 1 pending login between step 1 and step 2                                                                                                                                                                   |
| `staff:lim:a:<h>`                                                                                                                                                                                              | The account counter of the login limit of 1 account or e-mail (R1-46)                                                                                                                                       |
| `staff:lim:p:<h>`                                                                                                                                                                                              | The pair counter (the account or e-mail and the IP limit key) of the login limit                                                                                                                            |
| `staff:lim:m:<h>`                                                                                                                                                                                              | The audit mark of 1 account or e-mail and 1 scope: 1 `staff.login_locked` in each window                                                                                                                    |
| `staff:lim:u:<h>`                                                                                                                                                                                              | The claim of 1 login unlock (at most 10 s): 2 unlocks at the same time give 1 `204`                                                                                                                         |
| `staff:trust:<h>`                                                                                                                                                                                              | A trust of 1 device (R1-70), as `login:trust:<h>` of the candidates                                                                                                                                         |
| `staff:trust:a:<h>`                                                                                                                                                                                            | The sorted set of the trust keys of 1 account                                                                                                                                                               |
| `staff:trust:g:<h>`                                                                                                                                                                                            | The trust generation of 1 account; a revocation adds 1                                                                                                                                                      |
| `staff:try:2f:<h>`                                                                                                                                                                                             | The wrong codes of the second factor and the lock of 1 account                                                                                                                                              |
| `staff:ip:<h>`                                                                                                                                                                                                 | The login requests of 1 IP limit key in the window                                                                                                                                                          |
| `staff:totp:step:<h>`                                                                                                                                                                                          | The last accepted TOTP step of 1 account (TTL 600 s); a 2FA reset and an enrolment start remove it                                                                                                          |
| `staff:reset:req:a:<h>`, `staff:reset:req:p:<h>`, `staff:reset:req:m:<h>`, `staff:reset:req:u:<h>`                                                                                                             | The limit set of the reset request (R1-45): the kinds `a:`, `p:`, `m:` and `u:` of `staff:lim:`, for 1 e-mail (a keyed hash of the normal e-mail, never the e-mail)                                         |
| `staff:reset:ver:a:<h>`, `staff:reset:ver:p:<h>`, `staff:reset:ver:m:<h>`, `staff:reset:ver:u:<h>`                                                                                                             | The limit set of the reset verify (R1-45), with the same kinds                                                                                                                                              |
| `otp:state:staff_password_reset:<h>`, `otp:cooldown:<h>`, `otp:rcpt:staff_password_reset:<h>:<n>`, `otp:rcpt-day:staff_password_reset:<h>:<n>`, `otp:ip:req:<h>:<n>`, `otp:ip:verify:<h>:<n>`, `otp:token:<h>` | The OTP keys of the reset (R1-45): the keys of [Limits and Redis keys](#limits-and-redis-keys) with the purpose `staff_password_reset`, on the Redis of `REDIS_URL` of the admin group, with `OTP_HMAC_KEY` |

### Log events of the staff login

The fields are `accountId` (when an account is known), `emailMasked` (`sa***@prb.example.test`),
`ip` and `requestId`. No line has a password, a code, a hash, a secret or a token.

| Event                            | Level | When                                                                                                                                                                                                      |
| -------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff_login_failed`             | info  | Step 1 refused (wrong e-mail or password, not active, `vle_operator`, an expired first password: `reason` `first_password_expired`)                                                                       |
| `staff_login_locked`             | warn  | A wrong password (of step 1 or of the password change) that sets a delay or a lock: `scope`, `seconds`, no `ip`                                                                                           |
| `staff_login_refused`            | info  | Step 1 or the password change during a delay or a lock (`429`), no `ip`                                                                                                                                   |
| `staff_login_unlock`             | info  | A login unlock or a 2FA reset cleared the lock: `accountId` (the super admin), `targetId`; no reason text                                                                                                 |
| `staff_password_change_failed`   | info  | The password change refused a wrong current password                                                                                                                                                      |
| `staff_second_factor_failed`     | info  | Step 2 refused (wrong, used or old code)                                                                                                                                                                  |
| `staff_second_factor_locked`     | warn  | The wrong code that sets the lock                                                                                                                                                                         |
| `staff_login_succeeded`          | info  | A session was made                                                                                                                                                                                        |
| `staff_logout`                   | info  | A log out ended a session                                                                                                                                                                                 |
| `staff_login_lock_trusted`       | info  | Step 1 (or the password change) with a valid trust cookie passed the account lock (R1-70)                                                                                                                 |
| `staff_login_trust_revoked`      | info  | All trusts of the account ended (`by` `password_change`, `password_reset` (R1-45) or `totp_reset`; with `targetId` for a 2FA reset), or the trust of 1 device ended (`by` `trusted_failures` or `logout`) |
| `staff_login_trust_error`        | error | The write of a new trust failed after the session exists: the answer has no trust cookie. With `by` `logout`: the delete at the log out failed; the log out ends                                          |
| `staff_login_error`              | error | An error of PostgreSQL or Redis in a login route (then 500)                                                                                                                                               |
| `staff_password_rehash_failed`   | error | The new hash of an old password hash failed (login goes on)                                                                                                                                               |
| `staff_session_check_failed`     | error | An error of Redis in the guard (then 500)                                                                                                                                                                 |
| `staff_access_check_failed`      | error | An error of PostgreSQL in the guard (then 500)                                                                                                                                                            |
| `staff_admin_error`              | error | An error of PostgreSQL or Redis in a management route (then 500)                                                                                                                                          |
| `staff_password_change_error`    | error | An error of PostgreSQL, Redis or the hash in the password change (then 500, or the end of all sessions when only the new session failed)                                                                  |
| `staff_password_reset_requested` | info  | A request of a reset code that the limit allowed (R1-45): `result` (`sent`, `limited`, `not_allowed` or `no_account`), `accountId` or null, no e-mail                                                     |
| `staff_password_reset_completed` | info  | The complete of a reset changed the password (R1-45)                                                                                                                                                      |
| `staff_password_reset_failed`    | error | An error of PostgreSQL, Redis or the queue in a reset route (then 500); after the commit of a complete, with `changeCommitted` `true`                                                                     |
| `staff_session_extend_failed`    | error | An error in the extend of the session (R1-52, then 500; the end does not move)                                                                                                                            |

### Roles and permissions

Each staff account has exactly 1 role. The guard of the admin group reads the role and the active
grants from PostgreSQL for each request, so a change applies at the next request of an open
session. The browser never names the role, the permission or the scope.

| Role           | Permissions                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `super_admin`  | All permissions in all drives, except `corrigendum.approve`. Only this role has `staff.manage`, `config.publish`, `candidate.contact_change_review`, `candidate.account_lock` and `master.manage`.                                               |
| `prb_admin`    | `dashboard.read`, `results.confirm`, `audit.read`, `duplicate.unlink`, `duplicate.read`, `hold.decide`, `config.read`, `corrigendum.approve` and `candidate.contact_change` in all drives, `master.read` and `message.search`. No grant.         |
| `prb_user`     | Only the grants of a super admin, each in 1 drive, optionally narrowed to 1 board or 1 venue. `duplicate.check` and `message.search` have no drive.                                                                                              |
| `vle_operator` | Only the grants of a super admin (`esahaj.kiosk`), each in 1 drive. It cannot log in to the admin group (step 1, step 2, the enrolment and the guard refuse it; the guard ends its sessions): R1-21 adds the kiosk login in the candidate group. |

The permission catalogue is the constant `PERMISSIONS` of `packages/staff/src/catalogue.ts`. A
grant names 1 drive of `drive_database`, and at most 1 board or 1 venue. Only a grant of
`duplicate.check` or `message.search` has no drive.

| Code                              | Scopes of a grant                                                                | Roles                                  |
| --------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------- |
| `staff.manage`                    | all (no grant)                                                                   | `super_admin`                          |
| `audit.read`                      | all (no grant)                                                                   | `super_admin`, `prb_admin`             |
| `audit.export`                    | all (no grant)                                                                   | `super_admin`                          |
| `dashboard.read`                  | all (no grant)                                                                   | `super_admin`, `prb_admin`             |
| `results.confirm`                 | drive                                                                            | `super_admin`, `prb_admin`             |
| `helpdesk.search`                 | drive                                                                            | `super_admin`, `prb_user`              |
| `verification.work`               | drive, board, venue                                                              | `super_admin`, `prb_user`              |
| `document.check`                  | drive, board, venue                                                              | `super_admin`, `prb_user`              |
| `interview.marks`                 | drive, venue                                                                     | `super_admin`, `prb_user`              |
| `payment.reconcile`               | drive                                                                            | `super_admin`, `prb_user`              |
| `caste_change.review`             | drive                                                                            | `super_admin`, `prb_user`              |
| `duplicate.review`                | drive                                                                            | `super_admin`, `prb_user`              |
| `duplicate.check`                 | all (a grant with no drive)                                                      | `super_admin`, `prb_user`              |
| `duplicate.unlink`                | all (no grant)                                                                   | `super_admin`, `prb_admin`             |
| `duplicate.read`                  | all (no grant; a `prb_user` has it through an active grant of `duplicate.check`) | `super_admin`, `prb_admin`, `prb_user` |
| `hold.decide`                     | all, drive (built-in; no grant)                                                  | `super_admin`, `prb_admin`             |
| `esahaj.kiosk`                    | drive                                                                            | `super_admin`, `vle_operator`          |
| `config.publish`                  | drive (no grant)                                                                 | `super_admin`                          |
| `config.read`                     | drive (no grant)                                                                 | `super_admin`, `prb_admin`             |
| `corrigendum.approve`             | drive (no grant)                                                                 | `prb_admin`                            |
| `candidate.contact_change`        | all (no grant)                                                                   | `super_admin`, `prb_admin`             |
| `candidate.contact_change_review` | all (no grant)                                                                   | `super_admin`                          |
| `candidate.account_lock`          | all (no grant)                                                                   | `super_admin`                          |
| `master.read`                     | all (no grant)                                                                   | `super_admin`, `prb_admin`             |
| `master.manage`                   | all (no grant)                                                                   | `super_admin`                          |
| `message.search`                  | all (a grant with no drive; built-in for `prb_admin`)                            | `super_admin`, `prb_admin`, `prb_user` |

No grant can give `config.publish`, `config.read`, `corrigendum.approve` (R1-29),
`audit.export` (R1-28), `duplicate.read` (R1-26), `master.read` or `master.manage` (R1-107): only the built-in rules of the roles apply.
`duplicate.read` is the read of the duplicate queue (the list and 1 pair): a `prb_user` has it
only while the account has an active grant of `duplicate.check`; a stored grant row with the code
`duplicate.read` gives nothing. A grant to a `prb_user` gives `422` `permission_not_allowed`.

### Routes of the staff management

Each route needs the permission `staff.manage` (`super_admin`); another role gets `403`
`forbidden`. The target ID comes only from the path: not a UUID gives `400`. Each body is strict
(an unknown key such as `password` or `id` gives `400`) and has `reason`: no reason or only white
space gives `422` `reason_required`, more than 1000 code points gives `400`. A refused request
writes no row and no audit row.

- `GET /admin/v1/staff`, `GET /admin/v1/staff/:id`: the accounts with `id`, `email`, `name`,
  `role`, `status`, `totpEnabled`, `passwordMustChange`, `firstPasswordExpiresAt` (R1-106: the ISO
  time of the end of the first password, or `null` when the account has no first password) and the
  active grants (`grantId`, `code`, `driveCode`, `boardCode`, `venueCode`).
  `GET /admin/v1/staff/:id` also has `loginLock` `{ "lockedSeconds", "failures" }` (R1-46): the
  longest rest of the account lock of step 1, of a delay of step 1 for 1 IP address and of the
  lock of the second factor, and the sum of the counts of step 1 and of the second factor in their
  windows. A delay of 1 IP address alone shows in `lockedSeconds` (for example after a right
  password from another address, which deletes the count but not that delay). It also has
  `openContactRequests` (R1-115): the number of the open contact change requests of the account,
  which a disable ends. No hash, no secret
  and no recovery code. An unknown ID gives `404` `staff_not_found` (no audit row). Each read
  writes 1 audit event with no data change: `staff.list_read`, or `staff.read` with the account as
  the object.
- `POST /admin/v1/staff`, body `{ "email", "name", "role", "reason" }`: `201`
  `{ "id", "initialPassword", "firstPasswordExpiresAt" }`. The e-mail (at most 254 characters,
  stored in lower case) is the identity of the account; the name (1 to 200 code points) is stored
  in NFC. The first password (20 random characters) is shown only in this answer; it is a one-time
  password that expires after `STAFF_FIRST_PASSWORD_TTL_SECONDS`, at the ISO time
  `firstPasswordExpiresAt`. The account must change it after its first login, and it enrols the
  authenticator at that login. A bad e-mail or name gives `400`, an unknown role `422`
  `invalid_role`, an e-mail in use `409` `staff_email_taken`.
- `POST /admin/v1/staff/:id/disable` and `/enable`, body `{ "reason" }`: `200` `{ "status" }`. A
  disable ends each session of the account and each open contact change request that it opened
  (R1-115); an enable does not give them back. The same status
  gives `409` `no_change`. The last active super admin cannot be disabled: `409`
  `last_super_admin`.
- `PUT /admin/v1/staff/:id/role`, body `{ "role", "reason" }`: `200` `{ "role" }`. The sessions
  stay, except for a change to `vle_operator`: then each session of the account ends. The same role gives `409` `no_change`; an account with an active grant gives `409`
  `grants_exist` (revoke the grants first); the last active super admin gives `409`
  `last_super_admin`.
- `POST /admin/v1/staff/:id/permissions`, body `{ "code", "driveCode", "boardCode"?, "venueCode"?,
"reason" }`: `201` `{ "grantId" }`. The catalogue refuses with `422`: `unknown_permission`,
  `role_takes_no_grants` (`super_admin`, `prb_admin`), `permission_not_allowed` (the role of the
  account), `scope_not_allowed` (no drive, or a board or venue that the code does not take, or
  both). A drive that is not in `drive_database` gives `422` `unknown_drive`; the same active grant
  gives `409` `grant_exists`.
- `DELETE /admin/v1/staff/:id/permissions/:grantId`, body `{ "reason" }`: `204`. The row stays with
  `revoked_at` set. No active grant of this account with the ID gives `404` `grant_not_found`.
- `POST /admin/v1/staff/:id/totp-reset`, body `{ "reason" }`: `204`. The authenticator secret goes,
  each recovery code becomes unusable, and each session of the account ends. The password does not
  change. The next login enrols the authenticator again. No 2FA gives `409` `no_change`.
- `POST /admin/v1/staff/:id/login-unlock`, body `{ "reason" }` (R1-46): `204`. It clears the
  account counter of step 1, each delay of 1 IP address of the account and the lock of the second
  factor, after 1 audit event `staff.login_unlock` (a failed audit write gives `500` and the lock
  stays). No count, no delay and no lock (`loginLock` with 2 zeros) gives `409` `no_change`; 2 unlocks at
  the same time give 1 `204` and 1 `409` `no_change`. A 2FA reset also clears the lock (with 1
  event `staff.login_unlock` `{ "by": "totp_reset" }` when a count or a lock was there).
- A super admin cannot disable, change the role of, reset the 2FA of, or unlock the login of the
  own account: `409` `self_change_refused`.

The audit actions of these routes are `staff.create` (`new_value` `{ email, name, role }`),
`staff.disable` and `staff.enable` (`{ status }`), `staff.role_change` (`{ role }`),
`staff.permission_grant` (`new_value` the grant), `staff.permission_revoke` (`old_value` the
grant), `staff.totp_reset`, `staff.login_unlock` (`old_value` `{ lockedSeconds, failures }`,
`new_value` `{ by }`), and for the reads `staff.list_read` and `staff.read` (no data change,
no reason). The actor is the super admin, with the IP address, the device, the request ID and the
reason. The command `create-super-admin` writes `staff.bootstrap_super_admin`, and the command
`reset-super-admin-2fa` writes `staff.totp_reset_cli` and, when it clears the login limit,
`staff.login_unlock` with `new_value` `{ "by": "totp_reset_cli" }` (both actor `system`).
An error of PostgreSQL or Redis in these routes gives 1 log line `staff_admin_error` (level error,
the account ID of the actor, the request ID and the error name) and `500`.

### Error codes of the staff accounts

Each error answer of the admin group is exactly `{ "error": "<code>", "requestId": "<uuid>" }`,
with no technical detail. The common codes are `bad_request` (400), `unauthorized` (401: no
session, no pending state or a wrong password), `forbidden` (403: another `Origin`, or no
permission or scope), `unsupported_media_type` (415), `too_many_requests` (429, with
`Retry-After`) and `internal_error` (500). The R1-06 codes `password_too_short`,
`password_too_long`, `password_personal_data`, `password_same` and `current_password_wrong` (422)
are used again for the password change and the complete of the password reset (R1-45). The codes
of R1-07, R1-45 and R1-52:

| Code                       | Status | When                                                                                                               |
| -------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------ |
| `second_factor_invalid`    | 401    | A wrong, used or old code in step 2 or in the enrolment verify                                                     |
| `otp_invalid`              | 422    | The verify of a staff password reset: a wrong, ended or used code, or a code that an OTP limit refuses (R1-45)     |
| `verification_invalid`     | 422    | The complete of a staff password reset: the token is wrong, ended or used, or the account cannot reset now (R1-45) |
| `password_change_required` | 403    | The account must change its first password before this route                                                       |
| `staff_not_found`          | 404    | No account with the ID of the path                                                                                 |
| `grant_not_found`          | 404    | No active grant of the account with the ID of the path                                                             |
| `enrolment_required`       | 409    | Step 2 or the verify of an account with no 2FA, or no enrolment start                                              |
| `enrolment_started`        | 409    | A second enrolment start with the same pending state                                                               |
| `already_enrolled`         | 409    | The enrolment start of an account with an active 2FA                                                               |
| `staff_email_taken`        | 409    | The e-mail of the new account is in use                                                                            |
| `no_change`                | 409    | The status or the role is already the value, or no 2FA to reset                                                    |
| `self_change_refused`      | 409    | A super admin disables, changes or resets the 2FA of the own account                                               |
| `last_super_admin`         | 409    | The change would leave no active super admin                                                                       |
| `grants_exist`             | 409    | A role change of an account with an active grant                                                                   |
| `grant_exists`             | 409    | The same active grant exists                                                                                       |
| `invalid_role`             | 422    | The role is not `super_admin`, `prb_admin`, `prb_user` or `vle_operator`                                           |
| `reason_required`          | 422    | A change of a super admin with no reason or only white space                                                       |
| `unknown_permission`       | 422    | The code is not in the catalogue                                                                                   |
| `scope_not_allowed`        | 422    | The code does not take this scope (no drive, or a board or venue)                                                  |
| `permission_not_allowed`   | 422    | The role of the account does not take this code                                                                    |
| `role_takes_no_grants`     | 422    | A grant to a `super_admin` or a `prb_admin`                                                                        |
| `unknown_drive`            | 422    | The drive is not in `drive_database`                                                                               |

## The admin console

The admin console (`apps/console`, R1-24, design §11.2) is the web app of the staff. It has no
database and no Redis: each page and each form gets its data from the admin group of the API. The
admin group checks the session and the permission of each call. The console only shows the
functions of the role.

### Settings of the console

The console server reads its settings from `apps/console` or from the environment, not from the
root `.env`.

| Variable                          | Values                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_API_URL`                   | Required (console server). The origin of the admin group, for example `http://api-admin:3000`: an `http:` or `https:` origin with no path, no query and no user. The server pages call it with the session cookie; the browser never gets it.                                                                                                                                         |
| `FILES_S3_PUBLIC_ENDPOINT`        | Required for the file route of the helpdesk (R1-25). The origin of the file store in the signed links of the API: `https:`, or `http:` only on a loopback host (or when `NODE_ENV` is not production); no path, no query, no user. The same value as for the API. The route sends a link only to this origin. A bad value gives the `503` page and 1 log line `helpdesk_file_failed`. |
| `CONSOLE_SESSION_WARNING_SECONDS` | 30 to 600 (whole seconds). Default 300. The time before the end of the staff session when the console shows the warning (R1-52).                                                                                                                                                                                                                                                      |
| `TRUST_PROXY_HOPS`                | 0 to 10. Default 0, but no default in production (`next start` runs with `NODE_ENV=production`). The number of trusted proxies in front of the console: the same value as for the API (2 with a CDN or WAF and then a load balancer).                                                                                                                                                 |

The console checks `ADMIN_API_URL`, `TRUST_PROXY_HOPS` and `CONSOLE_SESSION_WARNING_SECONDS` at
their first use, not at the start: the health route `/api/health` needs no setting. A bad
`ADMIN_API_URL` or `TRUST_PROXY_HOPS` gives the `503` page and 1 log line `admin_api_unavailable`
(the log line never shows the value). A bad `CONSOLE_SESSION_WARNING_SECONDS` gives the error page
"The console is not available now" on each signed-in page, with no log line: check the value
against the table above.

### The way to the admin group

- The browser calls the admin group on the origin of the console. The load balancer must send each
  request whose path starts with `/admin/v1/` to the admin group, and each other path to the
  console (design §16.1). So the session cookie `__Host-prb_staff` and the `Origin` rule work with
  1 origin. `CONSOLE_ORIGIN` of the admin group is this origin.
- The console runs behind `TRUST_PROXY_HOPS` proxies (the CDN or WAF and the load balancer: 2),
  each of which adds 1 entry at the end of `X-Forwarded-For`. The console server sends the entry
  `TRUST_PROXY_HOPS` from the end (the entry of the first trusted proxy) to the admin group as the
  client address; the entries before it come from the client and are not read. An entry of the
  trusted part that is not an IP address gives `400`. With 0 the console sends no address.
- The sign-in, the set-up of the authenticator, the password change, the sign-out and the new staff
  account (`/staff/new`) need JavaScript: the forms call `/admin/v1/*` from the browser. The
  dashboard works with no JavaScript.

### The pages of the console

| Page                                             | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/sign-in`                                       | Step 1 of the login: the e-mail and the password, and the link "Forgot your password?" after the form. `?notice=` shows `session-ended`, `signed-out`, `pending-ended` or `password-reset` (R1-45: the password is changed, announced as a status); another value shows no notice.                                                                                                                                                                                                                                                             |
| `/sign-in/forgot`                                | The staff password reset, step 1 (R1-45): the e-mail address and "Send code". The text after the send is the same for each address. Needs no cookie.                                                                                                                                                                                                                                                                                                                                                                                           |
| `/sign-in/forgot/code`                           | The staff password reset, step 2: the code of the e-mail, the new password and its confirmation. The page verifies the code, then completes the reset, then goes to `/sign-in?notice=password-reset`. With no e-mail from step 1 (for example after a reload), it goes back to `/sign-in/forgot`. Needs no cookie.                                                                                                                                                                                                                             |
| `/sign-in/code`                                  | Step 2: the authenticator code or a recovery code. Needs the pending cookie.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/sign-in/set-up`                                | The set-up of the authenticator (QR code and the first code). Needs the pending cookie.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/sign-in/recovery-codes`                        | The 10 recovery codes, 1 time, after the set-up. A reload shows only a notice: the console keeps no code.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `/account/password`                              | The password change. A staff member with a first password can open only this page and `/sign-out`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/dashboard`                                     | The figures of 1 drive (`?drive=<code>`; the first drive of the list when there is no query).                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `/drives`                                        | The drives of the drive configuration, with the published version and the version in progress (`config.read`, R1-29).                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/drives/<code>`                                 | The versions of 1 drive with the state of each, and the form "Compare 2 versions".                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/drives/<code>/compare`                         | The readable changes from 1 version to another (`?from=<n>&to=<n>`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/drives/<code>/versions/<n>`                    | 1 version: the state, the persons of the 2-person publish, the content hash, the result of each stored test candidate (with the fields shown and the documents required) and the action controls. It also shows the source of the version when it comes from a configuration draft, the links to its files for git, and the reason when the reader cannot approve it (R1-108). An approved version also has the form "Withdraw this version" with a reason (`config.publish`, R1-56); a withdrawn version shows who withdrew it, when and why. |
| `/drives/<code>/versions/<n>/publish`            | The confirm page of the publish of an approved version, or of a new list for a version that waits for the re-check approval.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/drives/<code>/versions/<n>/recheck`            | The re-check list of a corrigendum, and the approval or the refusal of a PRB admin. Under each list with 1 entry or more: a link to the download of the full list.                                                                                                                                                                                                                                                                                                                                                                             |
| `/drives/<code>/versions/<n>/recheck/export`     | The CSV file of 1 full re-check list (`?list=not_eligible` or `?list=fee_changes`, R1-55). Not a page: a route that streams the file of the admin group.                                                                                                                                                                                                                                                                                                                                                                                       |
| `/drives/<code>/versions/<n>/files/<name>`       | 1 file of the version for git: `config`, `candidates` or `open-points` (`config.read`, R1-108). Not a page: a route that streams the file of the admin group. A version with no such file gives a `404` page.                                                                                                                                                                                                                                                                                                                                  |
| `/audit-log`                                     | The audit log (`audit.read`, R1-28): the filter form, the events of 1 database (or its database changes), newest first, with "Next page" and "First page".                                                                                                                                                                                                                                                                                                                                                                                     |
| `/audit-log/event`                               | 1 record (`?db=<db>&id=<id>`, `&source=change` for a database change): each field, and the old and new values side by side.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/audit-log/chains`                              | The chain status of each audit table: the last check, the IST time of the last anchor (R1-65; "Not recorded" only when the chain has no `anchored` run row; "Late: no anchor for more than 2 hours" when it is more than 2 hours old) and "Rows before seq N were not checked" after a windowed check (R1-43).                                                                                                                                                                                                                                 |
| `/audit-log/export`                              | The CSV file of the filter of the list (`audit.export`, super admin only). Not a page: a route that streams the file of the admin group.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/duplicates`                                    | The duplicate-check queue (`duplicate.read`, R1-26): the filters `?status=` (`open` by default, `duplicate`, `not_duplicate`), `?drive=<code>` and `?age=` (`7` or `30`: older than 7 or 30 days), the count of the pairs of the filter, oldest first, with "Next page" and "First page" (`?cursor=`).                                                                                                                                                                                                                                         |
| `/duplicates/<id>`                               | 1 pair: the 2 candidates side by side with only the fields of the match rule, the score, the decision and the unlink. The forms "Confirm: same person" and "Refuse: not the same person" (`duplicate.check`, an open pair) and "Unlink the 2 accounts" (`duplicate.unlink`, a linked pair), each with a reason.                                                                                                                                                                                                                                |
| `/holds`                                         | The held applications of 1 drive (`hold.decide`, R1-68): the drive form (`?drive=<code>`), the count of the open holds, oldest first, with "Next page" and "First page" (`?cursor=`).                                                                                                                                                                                                                                                                                                                                                          |
| `/holds/<code>/<id>`                             | 1 hold: the held and the valid application side by side, the decision, and the form "Decide this hold" (release or cancel, with a reason) of an open hold.                                                                                                                                                                                                                                                                                                                                                                                     |
| `/drives/config-drafts`                          | The open and the sent configuration drafts (`super_admin` and `prb_admin`, R1-108), the newest change first. `?notice=discarded` shows the notice of a discard.                                                                                                                                                                                                                                                                                                                                                                                |
| `/drives/config-drafts/new`                      | The form that starts a draft from a recorded version (`?drive=<code>&version=<n>`, super admin only).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/drives/config-drafts/<id>`                     | 1 draft: its source, the warnings, the check (`?check=1`) and the basic data. A super admin has 5 forms (names, dates, edit window, posts, fees), a PRB admin reads the values. After a send: the state of the request with its result and, while it waits, the form that cancels it. When another version took the number of the draft: the form "Bring to version n".                                                                                                                                                                        |
| `/drives/config-drafts/<id>/seat-matrix`         | The seat matrix of the draft: the kinds with the English and Bengali names, and the seats of each post. A super admin types them while the draft is open; each other reader sees the values.                                                                                                                                                                                                                                                                                                                                                   |
| `/drives/config-drafts/<id>/results`             | Each test candidate with a changed result: the old and the new value. A super admin accepts the selected results, or all results that the page shows, with 1 reason.                                                                                                                                                                                                                                                                                                                                                                           |
| `/drives/config-drafts/<id>/send`                | The check of the present draft, the state of the drive database with the command of the operator, and the form that sends the draft (super admin, only when the check passed): a reason, and a code of the authenticator app when the last code is older than 5 minutes.                                                                                                                                                                                                                                                                       |
| `/drives/config-drafts/<id>/other-parts`         | The parts that the console cannot change: the rules, the form, the documents and the declarations. It also shows the seat matrix.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/drives/config-drafts/<id>/discard`             | The form that discards an open draft, with a reason (super admin only).                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/seat-matrix`                                   | The menu item "Seat matrix" (super admin only, R1-108): the open and the sent drafts, each with the link to its seat matrix.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/master-data`                                   | The master data (`master.read`, R1-107): the links to the 5 lists, and the export of the masters file.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/master-data/<list>`                            | 1 list (`states`, `commissionerates`, `districts`, `subdivisions` or `police-stations`): the filter form, the rows by code, with "Next page" and "First page".                                                                                                                                                                                                                                                                                                                                                                                 |
| `/master-data/<list>/new`                        | The form to add a row (`master.manage`, super admin only).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/master-data/<list>/<code>`                     | 1 row and its use. A super admin also has the forms for the names and, for a police station, for the commissionerate.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/master-data/<list>/<code>/active`              | The form that makes a row inactive or active again (`master.manage`, super admin only).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/master-data/export`                            | The masters file (JSON). Not a page: a route that gives the file of the admin group with no change.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/staff`                                         | The staff accounts (`staff.manage`, super admin only, R1-106): the filters `?role=` and `?state=` (`active` or `disabled`), the search by name or e-mail, and for each account the role, the state, the second factor and the first password. A warning shows when fewer than 2 super admins can sign in.                                                                                                                                                                                                                                      |
| `/staff/new`                                     | The form of a new staff account: the name, the e-mail, the role and a reason. After the create, the first password and its end time, 1 time. Needs JavaScript.                                                                                                                                                                                                                                                                                                                                                                                 |
| `/staff/<id>`                                    | 1 staff account: its data, the login lock, its permissions and the links to the changes that are possible now. `?notice=` shows the result of a change, `?refusal=` why the admin group refused it.                                                                                                                                                                                                                                                                                                                                            |
| `/staff/<id>/<action>`                           | The confirmation page of 1 change: `disable`, `enable`, `role`, `totp-reset`, `login-unlock`, `grant` (`?code=<permission>`) or `revoke` (`?grant=<grant ID>`). It shows the account and the effect, and asks for a reason.                                                                                                                                                                                                                                                                                                                    |
| `/staff/<id>/<action>/act`                       | Not a page: the `POST` route of the confirmation form.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/messages`                                      | The search of the sent messages (`message.search`, R1-114) by mobile number, e-mail address or application number. A live code is hidden. Needs JavaScript.                                                                                                                                                                                                                                                                                                                                                                                    |
| `/helpdesk`                                      | The helpdesk search form (`helpdesk.search`, R1-25). Read only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/helpdesk/search`                               | Not a page: the `POST` route of the form. It calls the search of the admin group and shows the results (at most 20, with the mobile number and the e-mail address masked).                                                                                                                                                                                                                                                                                                                                                                     |
| `/helpdesk/candidates/<id>`                      | The profile (each field of the profile view) and the applications of 1 candidate, with the staff links to the files.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/helpdesk/candidates/<id>/files/<drive>/<slot>` | Not a page: a `GET` route that answers `303` to a signed link of the file store (60 s).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/sign-out`                                      | A button that ends the session (`DELETE /admin/v1/session`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/`                                              | The home page with the navigation of the role.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

- `proxy.ts` checks each page request. A page with no session cookie gives `303` to
  `/sign-in?returnTo=<path>`. The 2 pages of the password reset (`/sign-in/forgot` and
  `/sign-in/forgot/code`) need no cookie. A session that ended adds `&notice=session-ended` and clears the
  cookie. `returnTo` is only a path of the console.
- A page of a function that the role does not have gives `403`: the page `/view/no-access` calls
  `forbidden()` of Next.js (`app/forbidden.tsx`). The dashboard also gives `403` when the admin
  group refuses the drive list.
- When the admin group does not answer (no connection, a time-out of 10 s, a bad `ADMIN_API_URL` or
  an unknown status), `proxy.ts` itself answers `503` with the page "The console is not available
  now" and the request ID. No page renders.
- A prefetch request of Next.js (the header `next-router-prefetch`, or `purpose: prefetch`) skips
  `proxy.ts`. The pages ignore the `x-prb-*` headers of such a request: only `proxy.ts` sets them.
  The admin group checks each call of the page again.
- The dashboard shows the time of the last run of the statistics job and a notice when the
  figures are more than 300 s old. The control "Refresh" loads the figures again: with no
  JavaScript it is a link that loads the page again. With JavaScript, the page also loads the
  figures each 60 s while the page is visible. This automatic refresh sends the header
  `X-Prb-Background: 1` (see [Routes of the dashboard](#routes-of-the-dashboard)). Only a refresh that the user starts is
  announced in the live region; the automatic refresh is not announced.
- The session warning (R1-52). Each page with a session reads the end of the session with
  `GET /admin/v1/session` and `X-Prb-Background: 1` (this read and the automatic refresh of the
  dashboard never move the idle end). `CONSOLE_SESSION_WARNING_SECONDS` (default 300 s) before the
  end, the console opens an alert dialog "Your session will end soon" with the time to the end and
  2 buttons: "Stay signed in" and "Sign out". "Stay signed in" (or Escape) sends
  `POST /admin/v1/session/extend`, a real action: the idle end moves and the dialog closes. "Sign
  out" ends the session. No mouse or key event of the page extends the session. Before the absolute
  end (the time limit of the session) the dialog has only "Sign out": no action can extend it, and
  Escape does nothing. When
  the session ends, the console goes to `/sign-in` with the notice `session-ended`. The focus stays
  in the dialog while it is open.
- The duplicate pages (R1-26) work with no JavaScript. A key of the query of `/duplicates` given 2
  times or a bad value shows "The filter is not valid" and makes no call; a key that is not known
  is ignored. The forms of `/duplicates/<id>` post to the route `/duplicates/<id>/act` with a form
  token that is bound to the session, the pair and the action. The route checks the reason (1 to
  1000 code points, not only white space) and sends 1 call to the admin group with only the fields
  of the action; then it answers `303` to the pair page with a notice (`?notice=confirmed`,
  `refused`, `unlinked`, `already-decided`, `not-linked`) or with the form errors. The console
  shows an action only when the role has its permission, and the admin group checks each call
  again: a refusal of the admin group gives the `403` page. An error of the admin group gives a
  plain page "The action cannot be done now" with the request ID (`500`, or `503` when the admin
  group does not answer).
- The staff account pages (R1-106). The first password of a new account shows only 1 time, on
  `/staff/new` after the create. The console never stores it: a reload removes it, and no page can
  show it again. When the answer of the create does not arrive, the account may exist: the page
  tells the person to look in the list before a second try. The search of `/staff` runs in the
  browser and shows only with JavaScript, so its text is not in the URL. Each change needs a reason
  (1 to 1000 code points, not only white space) and has its own confirmation page. The form posts to
  the act route with a form token that is bound to the session, the account, the action and, for
  `revoke`, the grant. The route sends 1 call to the admin group, then answers `303` to the account
  page with `?notice=` or `?refusal=`, or to the confirmation page with the form errors (`?error=`).
  The own account shows no change: another super admin must make it. The pages work with no
  JavaScript, except `/staff/new`, which then shows only a notice.

### Routes of the dashboard

The 2 routes are in the admin group. Each read is 1 audit event with no data change (design §14
point 1). A refused read writes no audit event. The drive comes only from the path: a query gives
`400` `bad_request`. An error of PostgreSQL gives 1 log line `dashboard_read_error` and `500`.

- `GET /admin/v1/dashboard/drives` (access marker: a staff session): `200`
  `{ "drives": [{ "driveCode", "calculatedAt" }] }`. The list has the drives with the state
  `ready`, in the order of the drive code, that `dashboard.read` allows for the caller.
  `calculatedAt` is the time of the last run of the statistics job (ISO 8601), or null when the
  job did not run. No drive in the list and no `dashboard.read` for all drives gives `403`
  `forbidden`. A `super_admin` or a `prb_admin` with no ready drive gets `{ "drives": [] }`.
- `GET /admin/v1/dashboard/drives/:driveCode/statistics` (access marker: the permission
  `dashboard.read` for the drive of the path): `200` `{ "driveCode", "calculatedAt",
"applications", "byStage", "byState", "byCategory", "byGender", "byDistrict", "byPost" }`. Each
  list has `{ "value", "count" }`. An item of the category, the gender, the district and the post
  also has `"name"` when the code has an English name (R1-162): the option label of the published
  configuration of the drive, or the name of the district in the master table. The guard checks the permission first: a caller with no
  permission gets `403` for each code, also for a code that is not a drive. A code that is not a
  ready drive gives `404` `drive_not_found` and writes no audit event.
- The header `X-Prb-Background: 1` marks a background request (the automatic refresh of the
  console). The guard of the admin group does not move the idle end of the session for such a
  request: an open dashboard does not keep a session alive. The header gives no right, and it can
  only make the own session shorter. Each other value is a normal request.

| Action                      | When                                                                       |
| --------------------------- | -------------------------------------------------------------------------- |
| `dashboard.drive_list_read` | A read of the drive list (no data change)                                  |
| `dashboard.statistics_read` | A read of the figures of 1 drive (no data change); the object is the drive |

| Error code        | Status | Cause                                                      |
| ----------------- | ------ | ---------------------------------------------------------- |
| `drive_not_found` | 404    | The code of the path is not a drive with the state `ready` |

### Routes of the audit log

- The pages of the audit log call the 4 routes of the admin group (see
  [Audit log view and export](#audit-log-view-and-export-r1-28)) with the session cookie, the
  address and the device of the browser. The URL of the list has the parameter names of the admin
  group. The form sends `fromIst` and `toIst` (IST, `datetime-local`); the page checks them and
  goes to the URL with `from` and `to` (`+05:30`) and the fragment `#results`. The form works with
  no JavaScript. For "Database changes", Action is the operation, Object type the table name and
  Object ID the row key.
- A bad filter shows the form with an error summary (status `200`). A database that is not a ready
  drive gives `404` "Drive not found". A drive database that does not answer shows a notice.
- "Export CSV" shows only with `audit.export`. It is a link to `/audit-log/export?<filter>`; a
  second activation within 3 s is ignored. The route checks the filter (a bad value, `limit`,
  `cursor` or another key gives a `400` page with no call), then streams the file of the admin
  group with no change. Above 100,000 rows it answers `303` to the list with
  `notice=export-too-large`; an error gives `notice=export-failed`.
- "Back to the list" of the detail uses the `Referer` only when it is the list page of the same
  host, and keeps only the known parameters.

## Master data in the console

R1-107 (design §10): staff see the 5 area lists (the masters of
[Candidate profile](#candidate-profile)) in the console, and a super admin changes them. The pages
start at `/master-data` (see [The pages of the console](#the-pages-of-the-console)). The code is
`packages/profile/src/masters/` (the rules and the SQL, also of the loader) and
`apps/api/src/master-data/` (the routes).

### Rules of the master data

- Only a super admin changes master data. Each change needs a reason (1 to 1000 characters, not
  only white space) and writes to the audit log.
- A parent never changes. To repair a wrong parent, make the row inactive and add a new row with a
  new code.
- A code never changes, and no row is deleted. A row is made inactive.
- The console never makes a state of the tables that the loader refuses. The state `IN-WB` stays
  active. A commissionerate stays active while a police station (active or not) names it. The
  commissionerate of a police station can change.
- An inactive row does not change the rows below it. The detail page tells when a parent is
  inactive.
- Each row has a version (the time of its last change). A change with an old version gives `409`
  `master_changed` and writes nothing.
- A change takes the lock of the masters, as the loader does. It waits at most 5 s, then it gives
  `503` `masters_busy` and writes nothing.

### Routes of the master data

The 7 routes are in the admin group. `:list` is `states`, `commissionerates`, `districts`,
`subdivisions` or `police-stations`. No grant gives the 2 permissions: `master.read` is for
`super_admin` and `prb_admin`, `master.manage` only for `super_admin`.

| Route                                                   | Permission      | Audit action        | Answer                                                                                                                                                                                                                                          |
| ------------------------------------------------------- | --------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/master-data/export`                      | `master.read`   | `master.export`     | `200` the JSON file of the loader with the 5 lists, `masters-<YYYYMMDD>T<HHMMSS>Z.json` (UTC).                                                                                                                                                  |
| `GET /admin/v1/master-data/:list`                       | `master.read`   | `master.list_read`  | `200` `{ items, nextCursor, total }`, by code. Query: `q` (a part of the code or of a name, at most 100 code points), `parent` (only subdivisions and police stations), `active` (`true` or `false`), `limit` (1 to 100, default 50), `cursor`. |
| `GET /admin/v1/master-data/:list/:code`                 | `master.read`   | `master.read`       | `200` `{ row, parentInactive, use, inactiveBlock }`. `use` has the number of profiles, the rows below and the drive versions that name the row; `null` means "does not apply".                                                                  |
| `POST /admin/v1/master-data/:list`                      | `master.manage` | `master.add`        | `201` `{ row }`. Body `{ code, parent, commissionerate, nameEn, nameBn, reason }`: `parent` only for a subdivision or a police station, `commissionerate` only for a police station (optional).                                                 |
| `POST /admin/v1/master-data/:list/:code/names`          | `master.manage` | `master.rename`     | `200` `{ row }`. Body `{ nameEn, nameBn, version, reason }`.                                                                                                                                                                                    |
| `POST /admin/v1/master-data/:list/:code/active`         | `master.manage` | `master.set_active` | `200` `{ row }`. Body `{ active, version, reason }`.                                                                                                                                                                                            |
| `POST /admin/v1/master-data/police-stations/:code/unit` | `master.manage` | `master.set_unit`   | `200` `{ row }`. Body `{ commissionerate, version, reason }`; `null` clears the commissionerate.                                                                                                                                                |

Error codes, with the common codes of the admin group (`400` `bad_request` for a wrong form of a
query or a body):

- `404`: `master_not_found` (no list or no row with this name or code).
- `409`: `master_duplicate` (the code is in the list), `master_changed`, `no_change`,
  `master_in_use` (a police station names the commissionerate), `master_wb_required` (`IN-WB` must
  stay active; also the answer of the export and of a change when the tables have no active `IN-WB`
  row).
- `422`: `master_code_invalid`, `master_name_invalid`, `master_parent_unknown`,
  `master_commissionerate_unknown`, `master_commissionerate_inactive`, `reason_required`,
  `reason_too_long`.
- `503`: `masters_busy`. Try again later.

### Audit and log events of the master data

The object type is `master`; the object ID of a row is `<list>/<code>`. A change has the old and the
new value of the changed fields and the reason; `master.add` has the full new row. The trigger of
the table also writes the change to `audit_change`. A read has no data change. `master.export` has
the number of rows of each list and the SHA-256 of the file. A refused call writes no audit event.
Some pages also read the options of a form. So 1 open of a page can write more than 1 event
`master.list_read`.

The log lines are `master_data_changed` (info: `action`, `list`, `code`, `accountId`, `requestId`),
`master_data_busy` (warn: a change gave `masters_busy`) and `master_data_admin_error` (error: the
answer is `500`; `loaderCode` is there when the loader refuses the state of the tables). No line has
a name or a reason.

### The migration `0034_master_manage`

The central migration `0034_master_manage` gives `prb_admin`, the login of the admin group, column rights on the 5 master tables: the insert,
and the update of the names, of `active` and `updated_at`, and of the commissionerate of a police
station. There is no right to change a code or a parent, and no delete. No table changes. `prb_app`,
the login of the candidate group and the worker, still has no right to write on these tables and no
right on `commissionerate`. The login must be there before the migration: run `cli bootstrap` with
`PRB_ADMIN_PASSWORD` first (runbook 27).

### Runbook of the master data

- On a new system, run `masters load` first. Until the tables have an active `IN-WB` row, the export
  gives `409` `master_wb_required`.
- To change many rows, use the loader (see [The masters loader](#the-masters-loader)). Export first,
  then change the file, then load. A load of an old file puts old names back, and it fails with
  `master_row_missing` when a row is not in the file. It also puts back the old value of `active` and
  the old commissionerates.
- After a district or a subdivision is added in the console, update `masters/v1.json` from the
  export. The drive command `check` reads this file. `packages/repo-tests/src/masters-file.test.ts`
  has the number of rows of each list: change it in the same commit.
- Before you make a district or a subdivision inactive, read its drive versions on the detail page. A
  new row with a new code is not in these versions: record a new version of the drive.

## Duplicate check

The duplicate check (R1-08, design §7) finds pairs of candidate accounts that can be 1 person, and
puts each pair in a central queue. A PRB user with the permission `duplicate.check` (or a super
admin) decides each pair. A match never blocks the candidate: no candidate answer, route or session
changes because of a pair, a decision or a link. The code is in `packages/duplicates`
(`@prb/duplicates`), `apps/api/src/duplicate` and `apps/worker/src/processors/duplicate.processor.ts`.

### The match rule

2 accounts match when the date of birth is equal, and the name,
the father's name and the mother's name each have a level of 80 or more (owner decision of
2026-12-10: the mother's name is the 4th required field). The score of a pair is the mean of the 3 levels. The steps (pure functions of
`packages/duplicates/src/match`, no phonetic or transliteration library):

1. The clean text: NFC; no zero width (non-)joiner and no apostrophe; Latin letters in upper case;
   each other character that is not `A` to `Z` and not a Bengali letter or sign is a space (also
   the Bengali digits, the number and currency signs, and the dandas `।` `॥`); 1 space between
   words.
2. The tokens: split at the space. The father's name and the mother's name lose the honorifics at
   their start (the list `HONORIFICS`: `LATE`, `LT`, `SRI`, `SHRI`, `SREE`, `SHREE`, `MR`, `SMT`,
   `SRIMATI`, `SHRIMATI`, `SREEMATI`, `MRS`, `শ্রী`, `শ্রীমতী`, `শ্রীমতি`, `স্বর্গীয়`, `স্বর্গীয়া`, `মৃত`).
3. The key of a token: its consonant codes (Latin and Bengali letters write the same codes), with
   the marker `A` when the token starts with a vowel. The short forms of Mohammad (the list
   `SHORT_FORMS`) have the key `MHMD`. The list `SURNAME_KEYS` gives 1 key to the Sanskrit and the
   Anglicised form of Chatterjee, Banerjee, Mukherjee and Ganguly (`GANGULY`, `GANGULI`,
   `GANGOPADHYAY`, `গঙ্গোপাধ্যায়`, `গাঙ্গুলী`).
4. The level of 2 names: `100` equal text after step 2; `0` when a side has only initials (`A` and
   `ARUN` are not 1 name); `90` equal joined keys; `80` the tokens match in another order, with an
   initial, or with 1 more token (at least 1 token that is not an initial must have a partner);
   else `0`.
5. A side with no father's name or no mother's name is not compared. Such an account is
   compared when it has both.

Known limits: `SINGH` and `সিংহ` do not match; a Latin name that starts with `Y` and its Bengali
form with `ই` do not match; 2 persons with the same date of birth, the same father and names with
the same consonants (for example `RINA` and `RUNA`) match and go to the queue. A date of birth is
compared with no tolerance.

### What starts a check

1. The save of a new or different father's name or mother's name, or of a new name or date of birth
   (R1-152)
   (`PUT /candidate/v1/profile/personal`) writes 1 row in `duplicate_check_work` in the same
   transaction, also when both names change (the trigger `duplicate_check_enqueue` of migration
   `0010_duplicate_check`). So the save has 1 more `audit_change` row.
2. The worker job `duplicate-check` (queue `duplicate-check`) runs each 5 s (a job scheduler, 1
   attempt: the next run is the retry). It runs `runDuplicateCheckJob` of `@prb/duplicates`: batches
   of 100 work items in the order of their number, at most 50 batches in 1 run. A work item that
   failed in a run is not taken again in the same run, so items that fail each time do not block
   the newer items.
3. The worker step for 1 work item is 1 transaction (`withAudit`, actor `duplicate-check`, action
   `duplicate.check`, `new_value` `{ "entries": n }`): claim the item, find the accounts with the
   same date of birth, a father's name and a mother's name, compare, write the new pairs as `open`
   entries, open some decided pairs again (see below), mark the item processed. An error rolls back the item: it stays pending for the next run.

A pair that is in the table already is not written again. **A pair with the status `not_duplicate`
opens again** (R1-152, owner answer of 2026-12-30) when it matches and the name or the date of birth
of 1 of the 2 accounts changed after the decision. So a candidate cannot change the identity, wait
for the decision, and change it back. The entry keeps its ID; it gets the score, the matched fields
and the time of the new check, and it has no decision. The
column `reopened` is true, and the pair page says that staff decided before and shows the last unlink.
The old decision is in the audit log (the event `duplicate.reopen` has the entry). This
also applies to a pair that was unlinked: a new confirm makes a second link row. A change of only a
name of a parent does not open a decided pair (R1-08), and an open pair and a pair with an active
link stay as they are.

### The tables

| Table                  | Rows                                                                                                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duplicate_check_work` | 1 row for each save of a new father's name, mother's name, name or date of birth: the account, the time, `processed_at` (null while pending), `identity_changed` (the name or the date of birth changed). |
| `duplicate_entry`      | 1 row for each pair (`account_a` < `account_b`): score, the matched fields, status `open`, `duplicate` or `not_duplicate`, and the decision (by, at, reason).                                             |
| `candidate_link`       | 1 row for each confirmed pair: the 2 accounts, the entry, the staff member and the time. An unlink keeps the row and sets its 4 unlink columns (see below).                                               |

`prb_app` cannot remove a `candidate_link` row. It can set only `unlinked_at`, `unlinked_by`,
`unlink_reason_code` and `unlink_reason` (migration `0011_candidate_unlink`); the 4 columns are
all null (an active link) or all set (an unlinked link).

`linkedAccountsOf(db, accountId)` of `@prb/duplicates` gives the linked accounts of 1 account, also
through other links. `linkedAccountsOf` follows only the active links (`unlinked_at` is null). R1-16 uses it for the rule "only the first complete application stays valid";
that rule, the state "held" and the decision of the PRB admin are not built yet (R1-16).

### Routes of the duplicate queue

Each route is in the admin group. The 2 `GET` routes need the permission `duplicate.read` (R1-26:
a super admin, a PRB admin, and a PRB user with an active grant of `duplicate.check`); the
decision needs `duplicate.check` (scope all), so a PRB admin reads the queue but does not decide.
The entry ID comes only from the path: not a UUID gives `400`. The 2 accounts and the actor come
from the server, never from the body. The console pages of the queue are `/duplicates` and
`/duplicates/<id>` (see [The pages of the console](#the-pages-of-the-console)).

| Route                                    | Body or query                                                                                                                  | Answer                                                                                                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/duplicates`               | `status` (`open` by default, `duplicate`, `not_duplicate`), `limit` (1 to 100, default 50), `cursor`, `drive`, `olderThanDays` | `{ items: [{ id, status, detectedAt, score, accounts: [{ registrationNo, name, fatherName, motherName }] }], nextCursor, total, drives }`                                                             |
| `GET /admin/v1/duplicates/:id`           | —                                                                                                                              | The entry with `fields` (`name`, `dateOfBirth`, `fatherName`, `motherName`), the 2 accounts (name, date of birth, `fatherName`, `motherName`, registration time), `reopened`, `decision` and `unlink` |
| `POST /admin/v1/duplicates/:id/decision` | `{ "decision": "duplicate" \| "not_duplicate", "reason": "..." }` (1 to 1000 code points, not only spaces)                     | `200` `{ id, status, decidedAt }`. `duplicate` also writes 1 `candidate_link` row in the same transaction.                                                                                            |

A decided entry takes no second decision. Only the check opens a pair again (see
[What starts a check](#what-starts-a-check)).

The list (R1-26):

- The order is oldest first: `detected_at`, then `id`. The page size is 50 (`limit` 1 to 100).
- `drive`: the code of a ready drive (the list `drives` of the answer, in "C" order); another code
  gives `400`. A pair matches when 1 of its 2 accounts has a submitted application in the drive
  that is not deleted. A draft (R1-23: a summary row with a negative id) does not count. The filter
  reads the candidate summary, which can be some seconds late.
- `olderThanDays`: `1 to 365` (no leading zero). A pair matches when its `detected_at` is not later
  than the clock of the admin group minus the days. The first page makes this cutoff; the cutoff
  stays in the cursor, so the next pages use the same cutoff. A cursor of another filter gives
  `400`.
- `total`: the count of all the pairs of the filter (all pages), read in the same transaction.
- The audit event `duplicate.list_read` has the `new_value`
  `{ filter: { status, drive?, olderThanDays? }, limit, page: "first" | "next", returned, total }`
  (no cursor and no candidate value). `duplicate.read` is the event of 1 pair.

The pair:

- `decision`: `{ decision, reason, decidedAt, decidedBy: { name } }`, or `null` for an open pair.
  For an unlinked pair, `decision` is the confirm that made the link (`reason` is `null` for a link
  made before the migration `0019_candidate_link_reason`).
- `unlink`: `{ reasonCode, reason, unlinkedAt, unlinkedBy: { name } }` for an unlinked pair, also
  when it is open again, else `null`.
- `reopened`: `true` when the check opened the pair again after a decision (R1-152).
- The migration `0019_candidate_link_reason` adds the column `candidate_link.link_reason` (1 to
  1000 code points, or null): the reason of the confirm, set only at the insert of the link. No
  backfill: a link made before it has `null`.

| Error code                  | Status | Cause                                                        |
| --------------------------- | ------ | ------------------------------------------------------------ |
| `duplicate_not_found`       | 404    | No entry with the ID of the path                             |
| `duplicate_already_decided` | 409    | The entry is decided already (also the loser of 2 decisions) |
| `reason_required`           | 422    | A decision with no reason or only white space                |
| `reason_too_long`           | 422    | A reason with more than 1000 code points                     |

### Unlink of a wrong link

R1-50 (R1-08 owner answer Q7): a PRB admin or a super admin removes a wrong link of 2 accounts,
with a reason. The route `POST /admin/v1/duplicates/:id/unlink` is in the admin group and needs the
permission `duplicate.unlink` (scope all, built-in for `prb_admin` and `super_admin`; no grant, so
a `prb_user` cannot get it). `:id` is the ID of the duplicate entry of the link.

Body: `{ "reasonCode": "...", "reason": "..." }`. Both are required, and no other key is allowed.
`reason` is a free text of 1 to 1000 code points, not only white space. The reason codes:

| Code               | Meaning                                                      |
| ------------------ | ------------------------------------------------------------ |
| `different_person` | The 2 accounts belong to 2 different persons                 |
| `wrong_decision`   | The confirm of the duplicate was a mistake of the staff user |
| `data_entry_error` | A wrong value in an account made the 2 accounts look alike   |
| `other`            | Another cause; the free text gives it                        |

The answer is `200` `{ id, status, unlinkedAt, stillLinked }`, with `status` `not_duplicate`. In 1
transaction, the link row gets its 4 unlink columns, and the entry gets the status
`not_duplicate` with the time, the staff member and the free text of the unlink. No row is
removed. Only the 1 link of the entry changes. `stillLinked` is `true` when the 2 accounts are
still in 1 group through other active links (for example links A-C and B-C after the unlink of
A-B); unlink those links too if they are wrong. The duplicate check does not link the pair again.
The pair keeps its entry with the status `not_duplicate`, and it opens again only after a later
change of the name or the date of birth of 1 of the 2 accounts (R1-152).

| Error code             | Status | Cause                                                                                   |
| ---------------------- | ------ | --------------------------------------------------------------------------------------- |
| `reason_code_invalid`  | 422    | `reasonCode` is missing or not in the list                                              |
| `reason_required`      | 422    | No free text, or only white space                                                       |
| `reason_too_long`      | 422    | A free text with more than 1000 code points                                             |
| `duplicate_not_found`  | 404    | No entry with the ID of the path                                                        |
| `duplicate_not_linked` | 409    | The entry is `open` or `not_duplicate`, or its link is unlinked already (also a repeat) |

Runbook:

- To find the entry ID of a link: read the `object_id` of the `duplicate.decide` event in the
  audit log, or a super admin or a PRB admin opens `/duplicates?status=duplicate` in the console
  (R1-26) and the pair page of the link, which has the form of the unlink.
- A wrong unlink cannot be undone in this release: the pair stays `not_duplicate`
  until a candidate changes the name or the date of birth. The trigger
  `candidate_link_unlink_once` refuses each change of a set unlink (`23514`), also with SQL.
- All unlinks run one after the other (a transaction advisory lock with the key `7267, 1`), so
  `stillLinked` is always correct, also for 2 unlinks at the same time.

### Audit actions and log events of the duplicate check

| Action                | When                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `duplicate.check`     | The worker step of 1 work item (actor `duplicate-check`), `new_value` `{ "entries": n }`                                             |
| `duplicate.reopen`    | The check opened a decided pair again (actor `duplicate-check`): 1 event for each entry, `old_value` `{ "status": "not_duplicate" }` |
| `duplicate.decide`    | A decision, with the reason; `old_value` `{ "status": "open" }`                                                                      |
| `duplicate.unlink`    | An unlink, with the reason; `old_value` `{ "status": "duplicate", "linked": true }`, `new_value` with `reasonCode`                   |
| `duplicate.list_read` | A read of the queue list (no data change)                                                                                            |
| `duplicate.read`      | A read of 1 entry (no data change)                                                                                                   |

| Event                    | Level | Where  | Meaning                                                                                |
| ------------------------ | ----- | ------ | -------------------------------------------------------------------------------------- |
| `duplicate_check_run`    | info  | Worker | A run processed or failed items: `processed`, `skipped`, `failed`, `entries`           |
| `duplicate_check_failed` | error | Worker | 1 work item failed: `accountId`, `workId`, `errorName`, `errorCode`. It stays pending. |
| `duplicate_job_failed`   | error | Worker | The job failed (for example the database is not reachable)                             |
| `duplicate_decided`      | info  | API    | A decision: `entryId`, `decision`, `actorId`, `requestId`                              |
| `duplicate_unlinked`     | info  | API    | An unlink: `entryId`, `reasonCode`, `actorId`, `requestId`                             |
| `duplicate_admin_error`  | error | API    | A database error of a duplicate route; the answer is `500`                             |

No log line has a name, a date of birth, a father's name, a mother's name, a mobile number, an
e-mail address or a reason. `duplicate_check_failed` has only the name and the code of the error
(`errorFields` of `@prb/audit`), never its message or the PostgreSQL `detail`.

Runbook: a line `duplicate_check_failed` that repeats each 5 s for the same `workId`: read the
`errorCode`, repair the cause, the next run processes the item.

## Helpdesk search

The helpdesk search (R1-25, design §11.2 item 4) is read only. A staff member with the permission
`helpdesk.search` (roles `super_admin` and `prb_user`, in the drives of the role) finds a candidate,
sees the profile and the applications, and opens the files of R1-15 through a signed link. No route
of this item changes candidate data.

### Routes of the helpdesk

The 3 routes are in the admin group, under `/admin/v1/helpdesk`. A bad query (any query key), a
`HEAD` request, a bad ID or a bad body gives `400`; a body over 1024 bytes gives `413`. A caller
with no drive for the permission gets `403` and no audit event.

- `POST /admin/v1/helpdesk/search` (JSON body, never a query): `{ "kind", "value" }` and, for
  `name_dob`, `"dateOfBirth"` (`YYYY-MM-DD`). `kind` is `application_no`, `registration_no`,
  `mobile`, `email` or `name_dob`. There is no search with fewer inputs and no list of all
  candidates. The answer is at most 20 items and `more` (true when there are more matches, or a
  read stopped at its limit). The mobile number and the e-mail address of an item are masked; the
  detail shows the full values. The Aadhaar number shows only its last 4 digits.
- `GET /admin/v1/helpdesk/candidates/:candidateId`: the profile (the view of `@prb/profile`, with
  no change of keys: a new field shows with no code change) and the applications in the drives of
  the caller.
- `GET /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link`: a signed link for
  1 file, valid for 60 s. Error codes: `candidate_not_found`, `drive_not_found`, `file_not_found`,
  `slot_not_found` (all `404`), `drive_unavailable` and `storage_unavailable` (`503`). With
  `FILES_SCAN=required` also `file_scan_pending`, `file_scan_threat` and `file_not_scanned` (`409`,
  see [The virus scan of a file](#the-virus-scan-of-a-file)).

The console pages are `/helpdesk`, `/helpdesk/search` (POST),
`/helpdesk/candidates/<candidateId>` and `/helpdesk/candidates/<candidateId>/files/<drive>/<slot>`
(`GET`, answers `303` to the link; the console sends the link only to the origin of
`FILES_S3_PUBLIC_ENDPOINT`). The console is English only.

### The virus scan of a file

R1-173. AWS (GuardDuty Malware Protection for S3) scans each new file and writes the result as the
object tag `GuardDutyMalwareScanStatus`. With `FILES_SCAN=required` the admin group reads the tag
at each press of a file link, before it makes the signed link:

| Tag                                                     | Answer                    | The page tells the staff member                     |
| ------------------------------------------------------- | ------------------------- | --------------------------------------------------- |
| `NO_THREATS_FOUND`                                      | the link                  | The file opens                                      |
| No tag                                                  | `409 file_scan_pending`   | The scan is not finished; try again in some minutes |
| `THREATS_FOUND`                                         | `409 file_scan_threat`    | The file is dangerous and is blocked                |
| `UNSUPPORTED`, `ACCESS_DENIED`, `FAILED`, another value | `409 file_not_scanned`    | The scan could not check the file                   |
| The tag cannot be read in 3 s                           | `503 storage_unavailable` | The file cannot be opened now                       |

- `UNSUPPORTED` is also the result of a PDF with a password.
- In a bucket with versioning, the link opens the same version that the tag belongs to.
- The list of the files does not show the result: the detail page makes no request to the store.
- The candidate never waits for the scan: the upload, the preview, the submission, "use the earlier
  document", the print copy and the application PDF do not read the tag.
- The check does not include the official PDF of an advertisement.
- With `FILES_SCAN=off` there is no tag request. In production this writes the warning
  `files_scan_off` at the start.

### Settings of the helpdesk

The admin group needs `AADHAAR_ENC_KEYS` and `AADHAAR_ENC_ACTIVE_KEY_ID` (to decrypt only; see
[Aadhaar keys](#aadhaar-keys)). It reads the `FILES_S3_*` settings and makes the drive connections
at the first file link. It reads `FILES_SCAN` at the start. The console server reads `FILES_S3_PUBLIC_ENDPOINT` (see
[Settings of the console](#settings-of-the-console)).

### Migration `0026_summary_application_no_index`

Central migration `0026` adds the index `candidate_summary_application_no_idx` (partial: the rows
with an application number that are not deleted) for the exact search by application number. It is
a plain `create index`: it locks writes to `candidate_summary` while it builds. Run it when the
summary job has no work, or accept a short stop of the writes. No table change.

### Audit actions and log events of the helpdesk

Each search, each detail read, each file link and each link that the virus scan refuses writes 1
audit event. No event has a search text.

| Action                       | When                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `helpdesk.search`            | A search: the kind, the number of results, `more` and the IDs of the results                                                             |
| `helpdesk.candidate_read`    | A read of the detail of 1 candidate (the object is the candidate)                                                                        |
| `helpdesk.file_link_issued`  | A signed link for 1 file (the object is the candidate)                                                                                   |
| `helpdesk.file_link_refused` | No link, because the file has no clean virus scan: the drive, the slot, the file ID and `scan` (the result). The object is the candidate |

To see who looked at a candidate: open the audit log view with the action `helpdesk.candidate_read`
and the object ID of the candidate.

| Event                          | Level               | Fields                                | Cause                                                                                              |
| ------------------------------ | ------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `helpdesk_error`               | error               | `errorName`, `accountId`, `requestId` | An unknown error in a helpdesk call (answer `500`)                                                 |
| `helpdesk_storage_unavailable` | warn                | `errorName`, `requestId`              | The file store settings or the store are not usable (`503`)                                        |
| `helpdesk_drive_unavailable`   | warn                | `driveCode`, `errorName`, `requestId` | A drive database does not answer (a link gives `503`; the detail shows no files)                   |
| `helpdesk_scan_refused`        | warn                | `scan`, `requestId`                   | A file has no clean virus scan (`409`)                                                             |
| `helpdesk_scan_unreadable`     | warn                | `errorName`, `errorCode`, `requestId` | The scan result cannot be read (`503`). `AccessDenied`: the right `s3:GetObjectTagging` is missing |
| `files_scan_off`               | warn                | none                                  | The admin group of production started with `FILES_SCAN=off`                                        |
| `helpdesk_file_failed`         | none (console line) | `errorName`, `requestId`              | The console file route failed (the `503` page)                                                     |

No log line has a candidate value, a search text, a file key, a signed link or a file content.

### Tests

The console e2e (`pnpm --filter console test:e2e`) needs the API built first:
`pnpm --filter api... build`.

## Staff change of a lost mobile number or e-mail address

R1-105 (design §7, §10; owner decisions of 2026-12-23). A candidate who lost the mobile number, the
e-mail address or both cannot use the self-service change. A PRB admin checks a proof and opens a
request. The candidate confirms it with 1 code to the mobile number and 1 code to the e-mail
address: the new value for a lost value, the present value for the other. Staff never see or enter a
code.

The portal pages of the candidate step are `/contact-request` and `/bn/contact-request`; the log-in
page links to them ("I have a contact change request"). The candidate enters the registration number
and the date of birth, then the 2 codes. The page is the same with and without an account or a
request. The values are only in the memory of the page: not in a URL, a cookie or a browser storage.
While a request is open, `/profile` and `/dashboard` show a banner with the kind of the change, its
first possible time and the button "This was not me", which ends the request after a question. The
e-mails are English only and name these 2 labels, so the Bengali pages show the English
label in brackets after the Bengali label.

The risk: when both values are lost, each code goes to a value that 1 staff member entered. The
limits of this risk are the warnings to the old values, the wait of 24 hours, the cancel by a super
admin, the daily limit of each staff member, the audit log, and the refusal for a hold or a link.

### The states of a request

1 table holds the requests: `contact_request` (central migration `0031_contact_request.sql`). The
state changes only through the 4 functions of the migration, 1 trigger on `candidate_account` and 1
trigger on `staff_account` (central migration `0035_staff_disabled_requests.sql`).
The API login has only `SELECT` on the table. An account has at most 1 open request.

| State       | How a request gets it                                                             |
| ----------- | --------------------------------------------------------------------------------- |
| `waiting`   | A create. It is open until 72 hours after the create.                             |
| `completed` | The candidate gave the 2 right codes.                                             |
| `cancelled` | A super admin cancelled it, with a reason.                                        |
| `refused`   | The candidate logged in and selected "This was not me".                           |
| `expired`   | 72 hours passed. No job runs: a read shows `expired`, and a later create saves it |
| `invalid`   | It ended for the reason of `end_reason`.                                          |

The values of `end_reason` are `replaced` (a new request of staff took its place), `value_changed`
(the number or the address of the account changed), `value_taken` (another account has the new
value), `on_hold`, `linked` (the 2 are found at the completion), `notice_failed` (a warning did
not go into the queue) and `staff_disabled` (the staff account that opened it was disabled). A warning goes to the old mobile number and to the old e-mail address. The
wait starts when the warnings are in the queue: 24 hours when both values are lost, else no wait.
Before that, no code goes out and nothing completes. There is no exception when a drive closes
during the wait: the console tells the PRB admin.

### The disable of a staff account ends its requests

R1-115 (owner answer Q14 of 2026-12-23). When a staff account is disabled, each `waiting` request that
this account opened ends in the same transaction. Before `expires_at` it becomes `invalid` with
`staff_disabled`, else `expired`. A request that ended before does not change, and an enable opens
none again: a PRB admin opens a new one. The candidate gets no message, and the public steps answer
as for no request. These requests count for the daily limit.

The central migration `0035_staff_disabled_requests` does this with the trigger
`contact_request_staff_disabled` on `staff_account`. No login gets a new right. The function
`contact_request_open` now locks the row of the staff account first, so an open and a disable at the
same time run one after the other, and no open request stays. The lock order is the staff row, then
the account row, then the request row. Do not lock a staff row in a transaction that already holds a
request row.

The migration changes no request. After it runs, a super admin opens the list of the open requests
(`/contact-changes/requests`) and cancels each request of a staff account that is already disabled.

### Routes of the contact change requests

Admin group (`/admin/v1`):

| Route                                           | Permission                        | Body and answers                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /contact-requests/find`                   | `candidate.contact_change`        | `{ "kind", "value", "dateOfBirth"? }`; `kind` is `registration_no`, `mobile`, `email` or `name_dob`. `200` `{ "items", "more" }` with masked values.                                                                                                                                                                                                                                                                              |
| `GET /contact-requests/candidates/:candidateId` | `candidate.contact_change`        | `200`: the candidate, masked values, the earlier requests and the drives of the candidate that close in the next 24 hours. `404` `candidate_not_found`.                                                                                                                                                                                                                                                                           |
| `POST /contact-requests`                        | `candidate.contact_change`        | `{ "candidateId", "lost", "newMobile"?, "newEmail"?, "proofKind", "proofReference", "reason", "replaces"? }`; `lost` is `mobile`, `email` or `both`; `proofKind` is `madhyamik_admit`, `aadhaar`, `voter_id`, `pan`, `driving_licence` or `passport`; `proofReference` is only the last 4 characters of the number for each kind except `madhyamik_admit`, else `400`. `201` `{ "id", "state", "completableFrom", "expiresAt" }`. |
| `GET /contact-requests?state=open&cursor=`      | `candidate.contact_change_review` | `200` `{ "items", "nextCursor" }`: 50 requests, newest first, masked values, `bothLost`. With no `state`, all requests.                                                                                                                                                                                                                                                                                                           |
| `GET /contact-requests/:id`                     | `candidate.contact_change_review` | `200`: also the proof, the reason and the name of the staff member who ended it. `404` `request_not_found`.                                                                                                                                                                                                                                                                                                                       |
| `POST /contact-requests/:id/cancel`             | `candidate.contact_change_review` | `{ "reason" }`. `204`. `403` `second_factor_required`, `404` `request_not_found`, `409` `request_not_open`. No message goes out.                                                                                                                                                                                                                                                                                                  |
| `POST /session/second-factor/renew`             | a staff session                   | `{ "code" }` of the authenticator app. `204`. `401` `second_factor_invalid`, `409` `enrolment_required`, `429` `too_many_requests`.                                                                                                                                                                                                                                                                                               |

The create and the cancel need a second factor of the same session that is less than 300 s old
(the login or the renew), else `403` `second_factor_required`. Redis holds the time in
`staff:2f:recent:<h>`, a keyed hash of the session token. A wrong code of the renew counts with the
wrong codes of the login.

The other answers of the create are `400`, `404` `candidate_not_found`, `409` `account_exists` (with
`field`), `account_on_hold`, `account_linked`, `request_open`, `request_not_open` (`replaces` is not
the open request, or the staff account was disabled during the create) and `email_required` (a lost mobile number of an account with no e-mail address:
select `both`), `429` `daily_limit_reached` (with `Retry-After` to 00:00 IST) and `503`
`notice_failed`. The limit is `CONTACT_CHANGE_DAILY_LIMIT` requests of 1 staff member in 1 IST day;
a request that ended as `notice_failed` does not count. The create and the cancel give `401` when
the staff account was disabled after the check of the session.

The list of proofs is only in `packages/contact-requests/src/proofs.ts`: the API and the console read
it. The Board confirms the list before the go-live. To change it, change that file.

The console pages are `/contact-changes` and `/contact-changes/candidates/<id>`
(`candidate.contact_change`), and `/contact-changes/requests` (`?view=all`) and
`/contact-changes/requests/<id>` (`candidate.contact_change_review`). The detail of the helpdesk also
shows the requests of the candidate, with no contact value.

Candidate group (`/candidate/v1`):

| Route                                  | Session | Body and answers                                                                                                                                       |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /contact-request/codes`          | public  | `{ registrationNo, dateOfBirth, botCheck? }`. `202` `{ "status": "accepted", "expiresInSeconds", "resendAfterSeconds": 60 }`. Bot check `otp_request`. |
| `POST /contact-request/complete`       | public  | `{ registrationNo, dateOfBirth, mobileCode, emailCode }`. `204`, no cookie. `422` `otp_invalid` for each refusal.                                      |
| `GET /account/contact-request`         | yes     | `200` `{ "open": false }` or `{ "open": true, "lost", "createdAt", "completableFrom", "expiresAt" }`.                                                  |
| `POST /account/contact-request/refuse` | yes     | `{}`. "This was not me": `204`, the request is `refused`. `409` `request_not_open`.                                                                    |

The answers of the 2 public routes do not show if an account or a request exists. They also give
`400`, `415`, `403` (another `Origin`) and `429`. A completion changes the value or values in 1
transaction, ends each session and each device trust of the account, and sends the notices to the
old and the present values. It does not change the password: the candidate sets a new one with the
password reset.

### Limits of the public steps

| Limit                                            | Value                                                    |
| ------------------------------------------------ | -------------------------------------------------------- |
| Requests of 1 IP address, the 2 public routes    | 30 in 600 s (`429`)                                      |
| Life of a set of 2 codes                         | `OTP_TTL_SECONDS`; 5 tries; a right pair is valid 1 time |
| New set of 1 request                             | after 60 s; at most 10 sets                              |
| Sets for 1 registration number and date of birth | 5 in 1 hour                                              |
| Completions for 1 registration number and date   | 10 in 1 hour                                             |
| Completions of 1 request                         | 20                                                       |

A limit of a set or of an account does not change the answer: `202` with no code, or `422`. The
Redis keys are `cr:ip:<h>:<window>`, `cr:pair:<h>`, `cr:cool:<h>`, `cr:sets:<h>`, `cr:tries:<h>` and
`cr:acct:<codes|complete>:<h>:<window>`, with keyed hashes only.

### Audit actions of the contact change requests

The object is `contact_request` with the request ID, or `candidate` for `candidate_read`.
The values of an event are masked, and have no proof reference. The reason of a create or a cancel
is in the `reason` column: do not write a contact value in it. In `audit_change`, the 4 contact
values and the proof reference of `contact_request` are redacted markers; the row of
`candidate_account` has the old and the new value, as for each contact change.

| Action                           | When                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------- |
| `contact_request.find`           | A search of the finder (the kind and the candidate IDs, no search text)           |
| `contact_request.candidate_read` | A read of the page of 1 candidate                                                 |
| `contact_request.create`         | A new request                                                                     |
| `contact_request.warn`           | The warnings are in the queue: the wait starts                                    |
| `contact_request.invalidate`     | A request ended as `invalid` at the create or at the completion                   |
| `contact_request.list`           | A read of the list                                                                |
| `contact_request.read`           | A read of 1 request                                                               |
| `contact_request.cancel`         | A super admin cancelled                                                           |
| `contact_request.refuse`         | The candidate selected "This was not me"                                          |
| `account.contact_change`         | The completion (actor `anonymous`; `new_value` has `requestId` and `requestedBy`) |

The 2 triggers write no own `audit_event` when they end a request as `value_changed` or
`staff_disabled`: `audit_change` has the change of the row. For `staff_disabled` it has the super
admin and the reason of the event `staff.disable`, with the same `request_id`.

### Log events of the contact change requests

No line has a contact value, a code, a registration number, a date of birth, a proof reference or a
reason. An error line has `errorName` and `errorCode`. In `contact_review_error`,
`contact_request_admin_error` and `contact_finder_error`, `accountId` is the staff member.

| Event                                 | Level | Fields                                                               |
| ------------------------------------- | ----- | -------------------------------------------------------------------- |
| `contact_request_created`             | info  | `contactRequestId`, `candidateId`, `staffId`, `lost`, `requestId`    |
| `contact_request_completed`           | info  | `contactRequestId`, `accountId`, `requestId`                         |
| `contact_request_cancelled`           | info  | `contactRequestId`, `staffId`, `requestId`                           |
| `contact_request_refused`             | warn  | `contactRequestId`, `accountId`, `staffId` (who opened), `requestId` |
| `contact_request_notice_failed`       | error | `contactRequestId`, `requestId` (the create gave `503`)              |
| `contact_request_invalidate_failed`   | error | `contactRequestId`, `requestId` (the row cannot complete)            |
| `contact_request_code_enqueue_failed` | error | `requestId` (the codes did not go out; the candidate asks again)     |
| `contact_request_end_sessions_failed` | error | `accountId`, `requestId` (the second end of the sessions failed)     |
| `contact_request_code_refused`        | info  | `ip`, `requestId` (a completion gave `422` for its codes)            |
| `contact_request_limited`             | info  | `ip`, `requestId` (the limit of the address gave `429`)              |
| `contact_request_failed`              | error | `requestId` (a public route gave `500`)                              |
| `contact_request_account_error`       | error | `requestId` (a session route gave `500`)                             |
| `contact_request_admin_error`         | error | `accountId`, `requestId` (the create gave `500`)                     |
| `contact_review_error`                | error | `accountId`, `requestId` (the list, the read or the cancel: `500`)   |
| `contact_finder_error`                | error | `accountId`, `requestId` (the finder gave `500`)                     |
| `staff_second_factor_renew_error`     | error | `accountId`, `requestId` (the renew gave `500`)                      |
| `staff_recent_factor_failed`          | error | `accountId`, `requestId` (the login succeeds; renew the factor)      |

### Messages of the contact change requests

The SMS and e-mail texts of this flow are in English only (owner decision of 2026-12-23). The SMS
texts are approved texts (see [DLT values](#dlt-values)). The message that
tells how to confirm has the portal address (`PORTAL_ORIGIN` of the admin group), so it goes only by
e-mail: to the present address when only the mobile number is lost, else to the new address. No SMS
has the address (owner answer of 2026-12-23). The text of the
warning SMS and of the final SMS, WBPRB_ACC_ALERT, waits for approval: until it has its DLT template
ID, these 2 SMS do not go out through the relay, and only the e-mails go out. Thus an old mobile
number gets no warning (see [SMS relay](#sms-relay)).

| Template                             | Channel | DLT template ID       | When                                                                                                  |
| ------------------------------------ | ------- | --------------------- | ----------------------------------------------------------------------------------------------------- |
| `otp_contact_request_sms`            | sms     | `1207166005457296983` | The code to the mobile number                                                                         |
| `otp_contact_request_email`          | email   | —                     | The code to the e-mail address                                                                        |
| `contact_request_warning_sms_en`     | sms     | waits for approval    | The create, to the old number                                                                         |
| `contact_request_warning_email`      | email   | —                     | The create, to the old address                                                                        |
| `contact_request_message_email`      | email   | —                     | The create of `mobile` (to the present address) or `email` (to the new address), with `portalAddress` |
| `contact_request_message_wait_email` | email   | —                     | The create of `both`, to the new address, with `portalAddress` and `completableFrom`                  |
| `contact_request_done_sms_en`        | sms     | waits for approval    | The completion, to the old and the present value                                                      |
| `contact_request_done_email`         | email   | —                     | The completion, to the old and the present value                                                      |

### Runbook: cancel a request ("this was not me")

The owner of an old number or address calls the helpdesk and says "this was not me".

1. The helpdesk finds the candidate. The detail shows the requests and their states. It gives the
   case to a super admin at once: a request with 1 lost value can complete without a wait.
2. The super admin checks that the caller is the candidate, then finds the request on
   `/contact-changes` (the page of the candidate) or on `/contact-changes/requests`.
3. **State `waiting`:** open the request, enter the reason and cancel it. Enter the authenticator
   code when the console asks. Nothing on the account changed, and no message goes out.
4. **State `completed`:** nobody can cancel it. Read the request (the staff member, the proof, the
   reason) and the audit log.
5. If you suspect the staff member, disable the account
   (`POST /admin/v1/staff/:id/disable`). The disable ends each open request of that staff member: the
   confirmation page shows how many. Then check the completed requests of that staff member.
6. To give the account back, check the proof of the candidate. A PRB admin or a super admin opens a
   new request with the values of the candidate as the new values. The same rules apply: the
   warnings go to the values that are now on the account, both values wait 24 hours, a hold or a
   link refuses it, and the daily limit counts it. After the completion, the candidate resets the
   password.
7. The person who holds the account now can select "This was not me" for that new request, and it
   ends. Lock the account first: see
   [the runbook of the staff lock](#runbook-an-account-that-another-person-took-over). No function
   changes the values without the codes.

## Staff lock of a candidate account

A super admin can lock a candidate account that another person took over, and unlock it later
(R1-116). It is not the login delay of R1-46 (`account.login_locked`): that delay is in Redis and
ends by itself. A staff lock is in the row of `candidate_account` and ends only when a super admin
unlocks the account, also after a completed contact change request.

While the lock is on:

- Each session and each device trust of the account ends. PostgreSQL is the authority: each route of
  the candidate group with a session reads the lock at each request and gives `401`, also when Redis
  has a fault or a login ran at the same time.
- A login with the right password gives `403` `account_staff_locked`, and the portal shows "Contact
  the WBPRB helpdesk". A wrong password gives `401`. The public routes of the password reset have the
  same answers as for an account that does not exist or a wrong code.
- The candidate cannot change a contact value, select "This was not me", save, submit or edit.
- Staff can open a contact change request, and the candidate can complete it with the 2 codes. The
  warnings and the wait of 24 hours do not change.
- The applications, the files, the audit records and the messages do not change. Staff continue the
  work on the submitted applications.

After the unlock, the sessions and the password from before the unlock do not work. No session works
before the candidate has a new password, also when the clock of a server is ahead. The candidate sets
a new password with the password reset; the old password gives `422` `password_same`. A reset or a change of the password that started before
a lock or an unlock, and that writes after it, is refused (`422`). When the clock of a
candidate server is behind the clock of an admin server, a new login can end at once until the clock
passes the time of the unlock: keep the servers on 1 time source (NTP). No message goes
to the candidate at a lock or an unlock.

The central migration `0036_candidate_staff_lock` adds the columns `staff_locked_at`,
`staff_locked_by`, `staff_lock_reason` and `staff_access_ended_at` to `candidate_account`. Only
`prb_admin` can write them. `prb_app` can read them.

### Routes of the staff lock

Admin group (`/admin/v1`). Each route needs `candidate.account_lock`, which only a super admin has:

| Route                                       | Body and answers                                                                                                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /candidate-locks/:candidateId`         | `200` `{ "candidateId", "registrationNo", "name", "lock", "closingDrives" }`. `lock` is `null` or `{ "lockedAt", "lockedByName", "reason" }`. `closingDrives` has each open drive that closes in the next 72 hours. `404` `candidate_not_found`. |
| `POST /candidate-locks/:candidateId/lock`   | `{ "reason" }` (1 to 1000 characters). `204`. `403` `second_factor_required`, `404` `candidate_not_found`, `409` `already_locked`.                                                                                                               |
| `POST /candidate-locks/:candidateId/unlock` | `{ "reason" }`. `204`. `403` `second_factor_required`, `404` `candidate_not_found`, `409` `not_locked`.                                                                                                                                          |

The 2 `POST` routes need a second factor that is less than 300 s old, as the cancel of a contact
change request. Each gives 1 audit event (`account.staff_lock` or `account.staff_unlock`) with the
reason, `old_value` and `new_value` (`{ "locked": true }` or `{ "locked": false }`). With no audit
event there is no lock.

The console page is `/contact-changes/candidates/<id>/lock`. The page of the candidate shows the state
only to a super admin. Before a lock, the page names the drives that close soon, because a candidate
with a locked account cannot submit.

| Log event                  | Level | Fields                                                                                     |
| -------------------------- | ----- | ------------------------------------------------------------------------------------------ |
| `candidate_staff_locked`   | info  | `candidateId`, `staffId`, `requestId`                                                      |
| `candidate_staff_unlocked` | info  | `candidateId`, `staffId`, `requestId`                                                      |
| `candidate_lock_error`     | error | `errorName`, `errorCode`, `accountId` (the staff member), `requestId` (a route gave `500`) |
| `drive_config_unreadable`  | warn  | `driveCode`, `version`, `errorCode`, `requestId` (the drive is not in the warning)         |

No line has the reason.

### Runbook: an account that another person took over

1. Check the identity of the caller, as for a contact change request.
2. A super admin finds the candidate on `/contact-changes`, opens the page and selects "Lock this
   account". Read the warning about the drives that close soon. Enter the reason (for example the
   ticket number, no contact value) and the authenticator code when the console asks.
3. When a contact value on the account is not of the candidate, open a contact change request with the
   values of the candidate. The candidate completes it with the 2 codes while the account is locked.
4. When the contact values are of the candidate, unlock the account on the same page, with a reason.
5. Tell the candidate to set a new password with the password reset on the portal. The old password
   does not work.

## Held applications

R1-68 (design §7): in each drive, only the first complete application of 1 person stays valid.
The system holds each other complete application of the same person (2 accounts linked by a
confirmed duplicate decision of R1-08) for a decision of a PRB admin. The owner answer OQ10 gives
the state `held`, the queue for each drive and the decision. The other values are assumptions of
the lead agent that the owner did not approve yet:

- A1 "First": the application with the earliest `submitted_at` in the link group of the drive;
  with the same `submitted_at`, the lower `application.id`. "Complete" is
  `isApplicationComplete` of `@prb/application` (`submitted` and `not_required` or `paid`).
- A2 State: a held application has `application.state` `held`. Its `payment_state` does not
  change. The rule counts a held application as a member of the group. The candidate sees
  "In process" and no action (no download) on "My applications".
- A3 Decision: a PRB admin decides an open hold with `release` (the application is `submitted`
  again, and no automatic re-check holds it again) or `cancel` (the application is `cancelled`;
  the candidate sees "Cancelled"). The decision needs a reason (1 to 1000 characters, the rule of
  the duplicate decision). A decided hold never changes.
- A4 Lift: after an unlink (R1-50), the re-check lifts an open hold when the held application is
  now the first of its group (status `lifted`, the application is `submitted`). A later link can
  hold a lifted application again.
- A5 Move: when the valid application of an open hold is no longer the first of the group, the
  hold stays open and names the new first application.

The code is the package `packages/holds` (`@prb/holds`): the pure rule `holdPlanOf`, the store of
the 2 tables, the rule in a drive database (`applyHoldRule`, `holdCheckOfAccount`,
`decideHold`), the worker step `runHoldCheck` and the job `runHoldCheckJob`.

### The tables

- `application_hold` (drive migration `0016_application_hold`): `id`, `application_id` (the held
  application), `valid_application_id`, `trigger` (`submit` or `link`), `held_at`, `status`
  (`open`, `released`, `cancelled`, `lifted`), `decided_at`, `decided_by` (the staff ID) and
  `decision_reason`. At most 1 open hold for each application. `prb_app` can insert and update
  only `valid_application_id`, `status`, `decided_at`, `decided_by` and `decision_reason`; it
  cannot delete. The trigger `application_hold_decided_once` refuses each change of a hold that
  is not `open` (`23514`), also with SQL. The audit triggers of R1-03 cover the table.
- `hold_check_work` (central migration `0025_hold_check_work`): `id`, `account_id`, `created_at`,
  `processed_at`, `attempts`, `next_attempt_at`, `failed_at`. `prb_app` can update only the last 4.
  The trigger `hold_check_enqueue` on `candidate_link` writes 1 work row for each
  of the 2 accounts of a new link and of an unlink, in the transaction of the link or the unlink.

### When the rule runs

1. The final submit (R1-16, trigger `submit`): in the transaction of the submit. An account with
   no linked account takes only its own lock and never waits for another account. The submit takes
   the locks before it takes its time (`submitted_at` and the window check), so linked submits get
   their times in the order of their commits.
2. A link or an unlink (trigger `link`): the worker step `hold-check` reads the work rows,
   computes the link group of the account (`linkedAccountsOf` of `@prb/duplicates`) and runs the
   rule in each ready drive database (1 drive transaction for each drive). It holds, lifts or
   moves. 1 work row is 1 central transaction with the audit action `hold.check` (actor
   `hold-check`). An error of a drive rolls back the central transaction: the work row stays and
   the next run tries again (the rule is idempotent).
3. R1-18 (the paid result of a payment): call `holdCheckOfAccount` in the transaction of the paid
   result, with a new `trigger` value in its own migration.

Locks (transaction advisory locks of the drive database): 1 key `7268` for each account
(`hashtext` of the account ID), then the key `7269, 1` of the rule. The order is always: the
account keys in ascending order, then the rule key. A decision takes only the rule key.

The worker queue `hold-check` has a job scheduler (each 5 s, 1 attempt: the next run is the
retry). 1 job runs batches of at most 100 work rows until a batch finds no work row (at most 50
batches). The job opens the central pool and 1 pool for each ready drive database, and closes
them at the end.

### Routes of the admin group

Each route needs the permission `hold.decide` for the drive (`super_admin` and `prb_admin`,
built-in; no grant) and the `Origin` of the console.

| Route                                              | Answer                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/drives/<code>/holds`                | The open holds of the drive, oldest first (`held_at`, then `id`): `{ items, nextCursor, total }`. Query `limit` (1 to 100, default 50) and `cursor`; another key gives `400`. Item: `{ id, heldAt, trigger, held, valid }`, each party `{ applicationNo, submittedAt, registrationNo, name }`. |
| `GET /admin/v1/drives/<code>/holds/<id>`           | 1 hold: the item keys, plus `status` and `decision` (`null`, or `{ decision, reason, decidedAt, decidedBy: { name } }`; a lifted hold has `{ decision: 'lifted', reason: null, decidedAt, decidedBy: null }`).                                                                                 |
| `POST /admin/v1/drives/<code>/holds/<id>/decision` | Body `{ decision: 'release' \| 'cancel', reason }`. `200` `{ id, decision, state, decidedAt }`.                                                                                                                                                                                                |

Errors, in this order: `401` (no session), `403` (`Origin`, permission), `415`, `400`
`bad_request` (an unknown key, a decision that is not `release` or `cancel`, a value that is not a
string, a text of more than 4000 characters, a hold ID that is not a UUID, a changed cursor), `422`
`reason_required`, `422` `reason_too_long`, `404` `drive_not_found` (not a drive, a drive database
that is not `ready`, or a drive with no migration `0032_admin_drive_login`), `404` `hold_not_found`, `409` `hold_already_decided`. Another error
gives `500` and the log line `hold_admin_error`. The admin group opens the drive pools with
`DRIVE_POOL_MAX` and `CENTRAL_DATABASE_URL` (no new setting).

The console has the function "Held applications" (`/holds`, see "The admin console").

### Audit actions and log events of the held applications

Each event of a drive is in the drive database, in the transaction of the change.

| Action                       | When                                                                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `application.held`           | An application is held (actor `system`): `old_value` `{ state: 'submitted' }`, `new_value` `{ state: 'held', holdId, validApplicationNo, trigger }` |
| `application.hold_changed`   | An open hold names another valid application (`system`): `validApplicationNo` old and new                                                           |
| `application.hold_lifted`    | An open hold is lifted after an unlink (`system`): `{ status: 'lifted', state: 'submitted' }`                                                       |
| `application.hold_decided`   | A decision of a PRB admin, with the reason: `{ status: 'released', state: 'submitted' }` or `{ status: 'cancelled', state: 'cancelled' }`           |
| `application_hold.list_read` | A read of the queue: `{ limit, page, returned, total }` (no data change)                                                                            |
| `application_hold.read`      | A read of 1 hold (no data change)                                                                                                                   |
| `hold.check`                 | Central: the worker step of 1 work row (actor `hold-check`)                                                                                         |

| Event                      | Level | Where  | Meaning                                                                                                          |
| -------------------------- | ----- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| `application_held`         | info  | API    | A submit held an application: `driveCode`, `holdId`, `trigger`, `requestId`                                      |
| `application_held`         | info  | Worker | The step held an application: `driveCode`, `holdId`, `trigger`                                                   |
| `application_hold_lifted`  | info  | Worker | The step lifted a hold: `driveCode`, `holdId`, `trigger`                                                         |
| `application_hold_changed` | info  | Worker | The step moved a hold: `driveCode`, `holdId`, `trigger`                                                          |
| `hold_check_run`           | info  | Worker | A run processed or failed work rows: `processed`, `skipped`, `failed`, `held`, `lifted`, `moved`                 |
| `hold_check_failed`        | error | Worker | 1 work row failed: `driveCode` (null for a central error), `workId`, `errorName`, `errorCode`. It stays pending. |
| `hold_check_set_aside`     | error | Worker | The 10th failed attempt of 1 work row: `workId`, `attempts`, `errorName`, `errorCode`. The row is set aside.     |
| `hold_job_failed`          | error | Worker | The job failed (for example the database is not reachable)                                                       |
| `hold_decided`             | info  | API    | A decision: `driveCode`, `holdId`, `decision`, `actorId`, `requestId`                                            |
| `hold_admin_error`         | error | API    | An error of a hold route; the answer is `500`                                                                    |

No log line has a name, an application number, a registration number, a mobile number, an
account ID or a reason.

Runbook:

- A line `hold_check_failed` for a `workId`: read `driveCode` and `errorCode`, repair the cause
  (for example a drive database that does not answer). The next attempt comes after 5 s, then 10 s,
  20 s and so on (at most 1 hour).
- A line `hold_check_set_aside`: the row has `failed_at` and is not taken again. Find the rows with
  `select id, attempts, failed_at from hold_check_work where failed_at is not null` (as
  `prb_read`). After the repair, set `failed_at`, `next_attempt_at` to null and `attempts` to 0
  as `prb_migrator` (an audited change), and the next run processes the row.
- A wrong decision cannot be undone in this release: the trigger `application_hold_decided_once`
  refuses each change of a decided hold.

## Rule engine

`packages/rules` (`@prb/rules`) checks the rules of a drive configuration and applies them to the
values of an application. The browser (the form) and the server use the same code and get the same
result. The engine has no database, no file access, no network call, no clock and no locale. Its
only runtime dependency is `zod`. Nothing of a drive is fixed in the code: the categories, the age
bands and the fees come from the configuration.

### The 2 functions

- `parseRuleConfig(input)` checks a configuration. It returns `{ ok: true, config }` (a frozen
  copy) or `{ ok: false, errors }`. Each error has only the keys `path`, `code` and `params`. The
  errors are sorted by `path`, then by `code`.
- `evaluateApplication(config, values)` applies a configuration to the candidate values. It
  returns `configVersion`, `valuesUsed`, `visibleFields`, `requiredFields`, `fieldErrors`,
  `eligibility` (`overall` and 1 entry for each rule, with the outcome, the candidate's value and
  the limits), `fee` and `requiredDocuments`. It never throws. A configuration that is not valid
  gives the error `invalid_config`.

### The parts

A configuration uses only these parts. It holds no SQL text, no procedure name and no regular
expression. A part that is not in this list gives the error `unknown_part`.

- **Field types:** `text`, `number`, `date`, `pick_list`, `yes_no`.
- **Condition parts:** `eq`, `ne`, `in`, `not_in`, `gt`, `gte`, `lt`, `lte`, `is_true`,
  `is_set`, `all`, `any`, `not`. A condition is the "show field if" of a field (`showIf`) or the
  `when` of an eligibility rule, an age band or a fee row.
- **Named formats** of a text field: `name_en`, `name_bn`, `mobile_in`, `pin_in`, `email`.
- **Age band table** (`age`): a reference date and bands with a minimum and a maximum age in
  years. The engine calculates the birth-date limits. The 2 limits are included. A band can also
  have a minimum service and a minimum age after the service.
- **Fee rows** (`fee.rows`): the first row whose `when` is true gives the application fee, the
  processing charge and the charge of each payment channel, in paise.
- **Cross-field rules** (`form.crossFieldRules`): compare 2 number fields or 2 date fields.
- **Document required if** (`documents[].requiredIf`).
- **Options limited by another pick-list** (R1-93): a `pick_list` field can have `limitBy`, the
  id of another `pick_list` field (in a drive: `category`). An option of the field can then have
  `allowedFor`, a list of 1 or more option codes of the `limitBy` field, with no repeat. An option
  with no `allowedFor` is open to each value. The form hides an option that the value of the
  `limitBy` field does not allow, and the engine refuses a saved value that is not allowed
  (`option_not_allowed` at `values.<field>`; the value is not used). With no value of the `limitBy`
  field the engine cannot decide, so each option is allowed. Example (EFR: Rabha is ST only, Gorkha
  is open):

  ```json
  {
    "id": "efr_community",
    "type": "pick_list",
    "limitBy": "category",
    "options": [
      { "code": "gorkha", "label": { "en": "Gorkha", "bn": "গোর্খা" } },
      { "code": "rabha", "label": { "en": "Rabha", "bn": "রাভা" }, "allowedFor": ["T"] }
    ]
  }
  ```

  The `check` errors: `unknown_key` (`limitBy` on a field that is not a `pick_list`),
  `invalid_value` at `limitBy` (not an id, the field itself, or a field that is not a
  `pick_list`), `unknown_field` at `limitBy` (no field with the id), `invalid_value` at
  `allowedFor` (not a list, an empty list, a code that is not text, or `allowedFor` on a field with
  no `limitBy`), `duplicate` (a code 2 times), `unknown_option` (a code that is not an option of
  the `limitBy` field). A rule that reads an optional pick-list must test `is_set` first, for
  example `{ "op": "all", "of": [{ "op": "is_set", "field": "efr_community" }, { "op": "in",
"field": "efr_community", "values": ["rabha"] }] }`: else a candidate with no value gets
  `unknown`.

A result has codes and values only, no display text. The UI shows the labels in English or Bengali
and formats the digits.

### Limits

`LIMITS` in `packages/rules/src/limits.ts`: condition depth 16, 20,000 condition nodes, 500
fields, 1,000 options in a pick-list, label 200 code points, help text 2,000 code points,
`maxLength` 2,000, amount 100,000,000 paise, 1,000 keys in the candidate values, input nesting 64
levels. An error echoes a text or a key of 64 UTF-16 units or less.

### Test vectors

The shared test vectors are in `packages/rules/test-vectors/` (1 file for each test case). The
Node tests and the browser test use the same files. To add a vector:

1. Add it to `packages/rules/test/support/vector-source.ts`. Write the expected result by hand. Do
   not make it with the engine.
2. Run `pnpm --filter @prb/rules vectors:write`.
3. Change `VECTOR_COUNT` in `packages/rules/test/support/vectors.ts` to the new number.

### The browser test

`pnpm --filter @prb/rules test:browser` builds the package and runs all vectors in headless
Chromium 2 times: with the time zone `Asia/Kolkata` and the locale `en-IN`, and with the time zone
`America/Los_Angeles` and the locale `bn-IN`. The page has no `process` global during the run. The
report is `packages/rules/reports/e2e-junit.xml`. The CI runs it in the step
"e2e pages (Playwright)" of `test (e2e-pages)`.

1. One time: `pnpm --filter portal exec playwright install chromium`.
2. `pnpm --filter @prb/rules test:browser`.

To use a Chromium that is installed already, set `PLAYWRIGHT_CHROMIUM_PATH` to its executable.
`pnpm test` and `pnpm test:ci` start no browser.

### Open points

The engine uses these proposals. They are not owner decisions yet.

- **Q1. 29 February.** "Reference date minus N years" on 29 February of a year that is not a leap
  year: `bornOnOrBefore` goes back to 28 February, `bornOnOrAfter` goes forward to 1 March. The
  Board can confirm the rule of the advertisements.
- **Q2. No age band.** When no band applies to the candidate, the age rule does not meet, with the
  reason `no_band`. The test candidates of R1-10 must show this configuration gap before publish.
- **Q4. Service length.** Owner decision O4 (2026-12-08): whole years, as legacy. `min_service`
  compares the service years with the limit (a limit has 0 months and 0 days).
  `min_age_after_service` meets when the candidate is born on or before the reference date minus
  (the minimum age + the service years). The months and days of the service are not used. The
  exact-length mode is removed. Owner rule (2026-12-09), "normal band wins": when the band that
  applies has a service rule and the birth date is inside the normal band (the first later band
  without a service rule whose `when` is true), the normal band applies and no service rule is in
  the result. A service band only extends the upper age limit.
- **Q5. A rule that does not apply.** An eligibility rule whose `when` is false is not in the
  result list.

## Drive configuration

A drive configuration is a versioned file in git (design §8.3). The file holds the facts of the
drive and the rules of `@prb/rules`. It holds no SQL text and no procedure name: a key that the
format does not know is refused. Before a version goes live, its test candidates must give the
expected results (design §8.4). Then the command `record` stores the version and its test
candidate file in the central database, with audit rows. A recorded version is not live: 2 super
admins publish it in the console (see [Publish a version](#publish-a-version), R1-29). A drive is
in the drive list of the candidates only when it has a published version.

### The files

| Path                                            | Content                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `drives/<driveCode>/v<version>.json`            | The configuration. Written by hand; Prettier format.                                               |
| `drives/<driveCode>/v<version>.candidates.json` | The made-up test candidates of the version, with the expected result of each. No real person data. |
| `drives/<driveCode>/v<version>.report.json`     | The committed runner report of the version. The browser test compares with it.                     |
| `drives/open-points.json`                       | The questions for the owner (O1 to O20) and the owner decisions.                                   |

The 4 drives of design §11.4 are `kp_si_2023` (exam 31), `kp_cons_2024` (exam 32),
`wbp_si_2024` (exam 33) and `wbp_cons_2024` (exam 34). Their test candidates are the acceptance
tests of `@prb/drives`. The `*.candidates.json` and `*.report.json` files of these 4 drives are
generated (`pnpm --filter @prb/drives candidates:write`) from the tables in
`packages/drives/test/acceptance/tables/`. Do not change them by hand.

### The configuration file

Root keys: `formatVersion` (`1`), `driveCode`, `version`, `names` (`en`, `bn`), `advertisementNo`,
`opensAt`, `closesAt`, `editWindow` (optional: `opensAt`, `closesAt`, `maxEdits`, `fields`,
`categoryChanges`),
`ageReferenceDate`, `esahaj` (`enabled`, `chargePaise`), `rules` (a `@prb/rules` configuration;
the error paths get the prefix `rules.`), `posts` (optional) and `seatMatrix` (optional; needs
`posts`).

- `driveCode`: `^[a-z][a-z0-9_]{0,52}$`, equal to the folder name. `version`: 1 to 999,999, equal
  to `<n>` of the file name `v<n>.json`. `rules.version` is `<driveCode>.v<version>`.
- A date-time is `YYYY-MM-DDTHH:mm:ss+05:30`. `closesAt` is after `opensAt`. The edit window
  opens after `closesAt` of the drive. `maxEdits` is 1 to 10. `ageReferenceDate` is equal to
  `rules.age.referenceDate`, and `rules.age` is required.
- `editWindow.fields` (R1-22): the IDs of the form fields that an edit can change (1 or more, in
  the order of the file). No `fields` (or no `editWindow`): no edit; the application is read-only
  after the submit. The loader refuses an entry that is an upload slot (`upload_slot`), that is
  not a form field (`unknown_field`), an identity field (the birth date field of `rules.age` or
  the gender field, `identity_field`) or a second time in the list (`duplicate`). A field that is
  not in the list and is shown (`showIf`) by a listed field gives `shows_unlisted_field`.
- `editWindow.categoryChanges` (R1-22, optional): a list of `{ from, to }`, `to` a list of 1 or
  more category codes. It needs the category field in `fields` (`needs_category`), and the
  category field in `fields` needs this list (`needs_pairs`: deny by default). Each code is
  an option of the category field (`unknown_option`), `from` is unique, and a `to` is not the
  `from` (`same_category`) and not 2 times in its list (`duplicate`). A category change that is
  not in the list is refused at the save (`category_change_not_allowed`).
- The edit window, the fields, the category changes and `maxEdits` of an application are those of
  the drive version of the application (`config_version`), not of the current version. A new
  version does not change the window of an application that was submitted with an older version.
  "My applications" shows the edit link from the same version, and only while an edit is left (R1-84,
  R1-86).
- `names.en`, `names.bn`: 200 code points or less, no space at the start or the end. Each text is
  Unicode NFC. `advertisementNo`: `^[A-Za-z0-9/._-]{1,64}$`.
- Each fee row has the channel `online`. The channel `esahaj` is present when `esahaj.enabled` is
  true, and is equal to `chargePaise`. No other channel. Amounts are in whole paise.
- Limits: 1,048,576 bytes, UTF-8 without a byte order mark and without a byte `00`, strict JSON,
  nesting 64 levels, no key 2 times in 1 object.
- `posts`: 1 to 50 entries `{ code, names, total }`. `seatMatrix` (design §8.5):
  `horizontalKinds` (0 to 20 entries `{ code, names }`) and `posts` (1 to 50 entries, 1 for each
  root post: `{ post, vertical }`). `vertical` has the categories of 1 of 2 forms, each a cell: the
  single form `UR`, `SC`, `ST`, `OBC`, `EWS` (R1-89; the current drives), or the split form `UR`,
  `SC`, `ST`, `OBC-A`, `OBC-B`, `EWS` (the past drives). A cell is `{ seats, horizontal, byGender }`; `horizontal` (the number of each
  kind, by kind code) and `byGender` (`M`, `F`, `T`, each optional and 0 when missing) are
  optional. A kind that a cell does not write is 0. A code of a post or a kind is
  `^[A-Za-z0-9_]{1,32}$`, unique in its list, and matches only exactly (`si` and `SI` are 2 codes).
  The `names` have the rules of the root `names`. Each number is an integer from 0 to 1,000,000.
  The sums: the `seats` of the cells of a post add up to its `total`; no kind is above the `seats` of its cell,
  and the sum of the kinds of a cell is not above its `seats` (a kind above the `seats` gives the 2
  errors); `M` + `F` + `T` is equal to the `seats` of the cell. A post has `byGender` in each of
  its cells or in none: when 1 or more cells have `byGender`, each other cell gets
  `gender_split_partial`. The sum checks run only on values that have no error. A matrix has 1
  form: an entry with `OBC` and with `OBC-A` or `OBC-B`, and an entry whose form is not the form of
  the first entry that has one, gets `seat_obc_form_mixed` at its `vertical`. The form agrees with
  the option codes of the form field `category`: the single form needs the option `O`, the split
  form needs `A` and `B` (`seat_obc_form_mismatch` at `seatMatrix`; `params.options` has the needed
  codes). The single form refuses the options `A` and `B` (`seat_obc_option_refused` at
  `seatMatrix`; `params.options` has the refused codes of the list; owner answer Q4 of #118); the
  split form allows an extra `O`. A file with a seat matrix and no field `category` is refused. The check is for 1 file: a
  later version can have the other form (owner answer Q2 of #118).
- `rules.profileAreas` (R1-87, optional): 0 to 200 entries
  `{ "field": "hill_area", "districts": [], "subdivisions": ["55", "56", "58", "68"] }`. All 3
  keys are necessary; write an empty list as `[]`. `field` is a `yes_no` field of the form that the
  profile fills from the permanent address: the candidate does not answer it and cannot change it
  (a value of the field in a section body gives `from_profile`). `districts` and `subdivisions`
  are 0 to 200 master codes each (the `code` of a district or a subdivision of the masters, as
  exact text: no trim, no leading zero removed, no name), and 1 of the 2 lists has 1 or more codes.
  A rule, a `showIf` or a `requiredIf` reads the field as each other field. The value:
  1. The permanent state is not West Bengal: `false`.
  2. The permanent district code is in `districts`, or the permanent subdivision code is in
     `subdivisions`: `true`. A master row that is not active still counts.
  3. A list with codes, and the profile has no code for it (no district or no subdivision): no
     value. A rule that reads the field gives `unknown`.
  4. Else `false`.

  The errors: `unknown_field` (not a field of the form), `not_yes_no` (the field is not `yes_no`),
  `reserved_id` (a profile or claim field: `gender`, `category`, `domicile_state`, `ews`,
  `service_group`, `nco`, `msp`, `departmental`, or the birth date field of `rules.age`),
  `duplicate` (a second entry of the field, or a code 2 times in a list), `empty_area` (both lists
  are empty), `too_large` (more than 200 entries or codes), `unknown_key`, `invalid_value`,
  `unknown_code` (a code that is not in the masters; params `value` when the text has 64 UTF-16
  units or less), and `from_profile` at `editWindow.fields[n]` (an area field cannot be in
  `editWindow.fields`). The text of a rule on the field names the districts and the subdivisions
  with their master names (English and Bengali), never with the codes. A submitted application
  keeps the value of its profile snapshot.

- `notFuture: true` on a `date` field (R1-153): the date cannot be after the day of the save or the submit
  in India, and never after the last date to apply (error `future_date`).
- `caption` (`en`, `bn`) and `details` on a document (R1-153). The upload page shows the caption with the
  document. `details` lists the IDs of the `text` and `date` fields of the certificate. All detail fields are
  in 1 section, and that section has no other field; the portal shows them with their document and not
  as a page of the form. `showIf`, `requiredIf` and the eligibility rules work on them as on each
  other field, so a fixed date (the cut-off of an OBC certificate, the first day of an EWS certificate) is a
  rule of the file. The example is `packages/drives/test/fixtures/cert_test/v1.json`.
- `note` (`when`, `text`) on a document (R1-169): a text for some candidates. The upload page shows it
  only when the saved answers meet the condition `when`. The advertisement page shows it to each reader,
  with the condition in front. Example: the caste certificate of a Rajbanshi candidate.
- The fields `class_x_year`, `hs_year` and `graduation_year` (R1-152): when a drive has 1 of them as
  a `number` field, the year comes from the education section of the profile (`madhyamik`,
  `higher_secondary`, `graduation`; `EXAM_YEAR_FIELDS` of `@prb/eligibility`). The candidate does not
  answer it (a value in a section body gives `from_profile`), and no key of the file is necessary.
  This also applies to each published version. The draft view has `examYears`: the year of each such
  field, or `null` when the profile does not have the level. A required year that is missing gives
  `required`. Do not write a year field in `editWindow.fields`: an edit after the submit reads the
  submitted application, not the profile, so the candidate could change the year there.

An error has only the keys `path`, `code` and `params`, and never the value. The errors are sorted
by path, then by code. The codes of the file: `file_too_large`, `invalid_encoding`,
`invalid_file_name`, `invalid_json`, `too_deep`, `duplicate_key`, `unknown_key`, `missing`,
`invalid_value`, `not_nfc`, `unsupported_format_version`, `file_name_mismatch`, `missing_label`,
`too_long`, `invalid_timezone`, `invalid_datetime`, `invalid_date`, `closes_before_opens`,
`edit_before_close`, `reference_date_mismatch`, `rules_version_mismatch`,
`esahaj_channel_mismatch`, `duplicate_code`, `seat_post_unknown`, `seat_post_missing`,
`seat_post_duplicate`, `seat_total_mismatch`, `horizontal_above_vertical`,
`horizontal_sum_above_vertical`, `unknown_horizontal_kind`, `gender_split_mismatch`,
`gender_split_partial`, `seat_obc_form_mixed`, `seat_obc_form_mismatch`, `seat_obc_option_refused`, and the codes of `@prb/rules`. The content hash is the SHA-256 of the
canonical text (RFC 8785) of the file.

### The candidate file and the report

The candidate file `v<n>.candidates.json` has `formatVersion`, `driveCode` and `version` (equal to
the configuration), `gapFields` (0 to 8 `pick_list` or `yes_no` fields for the gap check), the
optional `notConfigured` (legacy rules that the parts cannot express, each with an open point) and
`candidates` (1 to 5,000; the file has 8,388,608 bytes or less). Each candidate has `id`, an
optional `note`, `values` and `expected` (required: `overall`, `ageResult`, `bandId`, `fee`;
optional: `limits`, `rules`, `failedRules`, `unknownRules`, `fieldErrors`, `visibleFields`,
`requiredFields`, `requiredDocuments`). The runner compares only the keys that are present. A
candidate whose engine result can differ from the legacy result has `openPoint` and `legacy` (the
legacy result, or `null` when there is none). A value of a field with a person-data format
(`name_en`, `name_bn`, `mobile_in`, `email`) and the key `aadhaar` give
`personal_data_not_allowed`.

`drive-config check <file>` prints the report (JSON) on stdout. The report has `status`, the
counts, `results` (the result of each candidate), `mismatches`, `openPointResults` (the engine
result, the legacy result and `differsFromLegacy`), `gaps` (a combination of the gap fields with
no age band or no fee row), `notConfigured` and `errors`. A difference from the legacy result does
not fail the check: it is in `openPointResults`, never hidden. A report of a configuration with a
seat matrix has the key `seatMatrix` (`posts`: the sums of each post; `totals`: the sums of all
posts), so a person can compare the totals with the advertisement. The `byGender` of a post is
the sum of the splits of its cells, or `null` when the post has no split. The `vertical` of a
post and of the totals has the keys of the form of the matrix (`OBC`, or `OBC-A` and `OBC-B`).

| Exit code | `check`                                                                                   |
| --------- | ----------------------------------------------------------------------------------------- |
| 0         | `passed`.                                                                                 |
| 1         | `failed`: 1 or more mismatches or gaps.                                                   |
| 2         | `invalid_file`, `invalid_config`, `file not found`, `invalid_file_name` or a usage error. |

A path that is not absolute is resolved against the folder where you started `pnpm` (`INIT_CWD`).
The file must be `<root>/<driveCode>/v<n>.json`. `--root <dir>` sets another drives root (the
default is `drives/`).

`check` reads the district and subdivision codes of `rules.profileAreas` from the masters file
`masters/v1.json` of the repository. It makes no database call. A code that is not in the file
gives `unknown_code` in `errors`. The file must have the same rows as the master tables of
`prb_central`: update it after a change in the console (see
[Master data in the console](#master-data-in-the-console)).

### Make a new version

These steps are for a change of the file. A super admin can change the basic data, the seat matrix and the
expected results in the console, with no file: see
[Configuration drafts in the console](#configuration-drafts-in-the-console).

1. Copy `drives/<code>/v<n>.json` to `v<n+1>.json`. Change `version` and `rules.version`, then the
   rules. Type `posts` and `seatMatrix` from the advertisement. Do not change the file of a
   recorded version.
2. Write `v<n+1>.candidates.json`: the candidates of the change, with the expected result of each
   from the advertisement (not from the engine).
3. Run `pnpm --filter @prb/drive-config cli check drives/<code>/v<n+1>.json` until the exit code is 0. A gap is a combination with no age band or no fee row: change the configuration.
4. Commit the files through a pull request.
5. After the merge, run `record` (runbook 9).
6. Publish the version in the console: 1 super admin prepares it, a second super admin approves
   it, then a super admin publishes it (see [Publish a version](#publish-a-version)). The version
   page of the console shows the seat matrix: the approver compares it with the advertisement.

### The table `drive_config_version`

The central table `drive_config_version` holds 1 row for each recorded version: `drive_code`,
`version`, `content_hash`, `content` (the canonical text), `rules_version`, `recorded_at` and
`recorded_by` (the database login). The primary key is (`drive_code`, `version`). The drive must
have a `drive_database` row. Check constraints keep the hash equal to the SHA-256 of `content`.
The table accepts `INSERT` only: a trigger refuses `UPDATE`, `DELETE` and `TRUNCATE` for each
login, also for the owner. `prb_app` can only read it. `prb_read` has no right. 2 logins
write it: `prb_migrator` with the command `record`, and `prb_recorder` (R1-108). A trigger refuses a
version of `prb_recorder` that has no running request with the same drive code, version and content hash.

`@prb/drive-config/read` gives the read functions for the `prb_app` login:
`readConfigVersion(db, driveCode, version)` (the configuration of a version, after a check of the
hash and a new load; codes `drive_not_found`, `version_not_found`, `content_hash_mismatch`,
`invalid_content`), `latestConfigVersion(db, driveCode)` (the highest version, or `null`),
`listReadyDrives(db)` (the drives in the state `ready` that have a published version, with that
version), `listPublicDrives(db)` (the same drives, also with the live date and whether the
version replaced an earlier one) and `withStatementLimit(db, limitMs, read)` (reads in 1
transaction; the database stops each statement after `limitMs`).

The central table `drive_config_test_set` (R1-29) holds the test candidate file
(`v<n>.candidates.json`) of each recorded version, and the text of `drives/open-points.json`. It
has the same rules as `drive_config_version`: `INSERT` only, `prb_app` can only read it, and only
`record` and the recorder write it (the recorder only together with the version). The approval of a version runs these stored test candidates again. A version
that an earlier release recorded has no test set: run `record` for the same file again. The
command then stores the test set for that version (a backfill) and prints
`drive <code> version <n>: already recorded`.

### Audit rows

Each recorded version writes 3 audit rows in the same transaction: 2 `audit_change` rows of the
trigger `audit_row` (the new row of `drive_config_version` and the new row of
`drive_config_test_set`), and 1 `audit_event` row with `action` `drive_config.recorded`,
`object_type` `drive_config`, `object_id` `<code>/<version>`, `new_value`
`{ driveCode, version, contentHash }`, `actor_id` from `--actor`, `actor_role` `system` (a
command-line run with the migration login) and `reason` from `--reason`. Nothing checks the
`--actor` value; the real login is in `db_user` (`prb_migrator`) of the rows. A repeated run of
the same version writes no row. A run that stores only a missing test set (the backfill) writes
the `audit_change` row of the test set and 1 `audit_event` row with `action`
`drive_config.test_set_recorded` (the same `object_id`, `new_value`, actor and reason).

A version of the recorder (R1-108) writes the same 3 rows. `db_user` is `prb_recorder`, `actor_id` is the
super admin who sent the draft, `reason` is the reason of the send, and `request_id` is the ID of the
request. The recorder checks that this person is an active super admin.

Since R1-108, each new version also writes 1 row of `drive_config_alert` for each active super admin, with its
`audit_change` row (see [The alerts to the super admins](#the-alerts-to-the-super-admins)).

### Publish a version

A recorded version is not live. 2 super admins publish it in the console (R1-29, design §8.3,
§8.4). The central migration `0012_drive_config_publish` adds 4 tables: `drive_config_test_set`
(see above), `drive_config_publish` (the publish state of each version), `drive_config_recheck`
(each re-check list of a corrigendum) and `drive_config_recheck_item` (the entries of a list).
The central migration `0044_recheck_run` adds `drive_config_recheck_mark` (the marks of a list, R1-92).
`prb_app` reads the 4 tables of 0012 and adds rows to the last 3. It changes only some columns of
`drive_config_publish` and `drive_config_recheck`. Only `prb_admin` writes the marks and the counts of a run, and
changes an entry of a list. It cannot write a version or a test set, and it
cannot remove a row.

1. **Prepare.** A super admin (`config.publish`) prepares a recorded version: state `prepared`.
   The drive must be in the state `ready`, the version must be higher than each published
   version, no other version of the drive can be in progress, and the version must have a stored
   test set.
2. **Approve or refuse.** A second super admin opens the version, reads the result of the stored
   test candidates and approves the content that the page shows: state `approved`. The approval
   sends the content hash of that content, and the stored test candidates must pass. The super
   admin who prepared the version cannot approve or refuse it. A person who changed or sent the
   draft of a version cannot approve it. This person also cannot refuse it (R1-108; owner decision
   of 2026-12-25 for the approval). A refusal needs a reason: state
   `refused`. A refused version can be prepared again; this starts a new 2-person approval.
3. **Publish.** A super admin publishes the approved version. The first published version of a
   drive is live at once: state `published`. A version after a published version is a
   corrigendum: see [The corrigendum re-check](#the-corrigendum-re-check).
4. **Withdraw (R1-56).** A super admin (`config.publish`) can withdraw a version in the state
   `approved`, with a reason: state `withdrawn`. Use it when an approved version must not be
   published. Each super admin can withdraw, also the super admin who prepared or approved the
   version. The drive does not have to be `ready`. A withdrawn version is not in progress, so the
   next version of the drive can be prepared. A withdrawn version can be prepared again; this
   clears the withdraw fields and starts a new 2-person approval. The withdraw and its audit event
   are in 1 transaction.

The states of a version: `recorded` (no publish row), `prepared`, `approved`, `refused`,
`awaiting_recheck`, `recheck_refused`, `published`, `superseded` and `withdrawn`. A drive has at
most 1 published version and at most 1 version in progress (`prepared`, `approved` or
`awaiting_recheck`).

The central migration `0023_drive_config_withdraw` adds the state `withdrawn` and 3 columns to
`drive_config_publish`: `withdrawn_by` (a staff account), `withdrawn_at` and `withdrawal_reason`
(1 to 1000 characters). The 3 columns are all set in the state `withdrawn` and all empty in each
other state. `prb_app` can change only these 3 columns of the new ones.

**A drive is in the drive list of the candidates (`GET /candidate/v1/drives`) only when it is in
the state `ready` and has a published version** (`listReadyDrives` of `@prb/drive-config/read`).
The candidates see the published version, not the newest recorded version. A recorded version
that nobody published changes nothing for the candidates.

The compare view (`/drives/<code>/compare`) shows the readable changes from 1 version to another
version of the same drive, in 5 sections. The same version 2 times gives `422` `same_version`.

### The public list of the drives

`GET /candidate/v1/public/drives` (R1-97) gives the public facts of the published drives to a
visitor: the names, the advertisement number, the dates, the lowest and the highest online fee, the
edit window, the upload rules and the date of a new version. It needs no session, reads no cookie
and writes nothing. The rule for a drive is the same as above (`listPublicDrives`). A drive is in the
answer when its applications are open or open soon, or after its last date until its edit window
ends.

- The facts stay in the memory of the API process for `PUBLIC_DRIVES_CACHE_SECONDS`, so a new
  version shows after that time. The state of a drive (`open`, `upcoming`, `closed`) comes from the
  clock at each request.
- When the database does not answer, the old facts serve until they are 600 seconds old. Then the
  answer is `500`. The log line is `public_drives_load_failed`.
- A version that is not readable is left out, with the log line `public_drive_unreadable`.
- 1 IP address can send `PUBLIC_DRIVES_IP_LIMIT` requests in 60 seconds. Then the answer is `429`
  with `Retry-After`. Redis holds only a keyed hash of the address (`public:drives:ip:*`). When Redis
  does not answer, the request goes on, with the log line `public_drives_limit_failed`.
- For the hosting (R1-32): while the requests succeed, a portal process with a copy of 5 seconds sends
  12 requests or less in 60 seconds. Thus about 10 portal processes behind 1 address reach the default
  limit of 120. After a failed request there is no wait, so a process can send more. Over the limit the
  old copy serves; a new process has no copy and says that the list is not available. Set a higher
  limit for more processes.
- The portal server reads this list for the home page with no cookie, waits 2 seconds at most, and
  keeps a copy of the last good answer (`PUBLIC_DRIVES_COPY_SECONDS`). Pages that load at the same
  time share 1 request. A failed request writes the log line `public_drives_failed` with a code.
- `GET /candidate/v1/public/advertisements` (R1-103) gives the facts of each published drive for its
  public page `/drives/<code>` and `/bn/drives/<code>`: the dates, the posts, the fee and the age
  limits of each group, the other rules in words, and the files. It has no answer, no name and no
  count of a candidate. It shares the memory, the limit and the 2 settings of the list above. A
  closed drive stays in the answer, and its page says "Closed". A drive with no published version
  is not in the answer, and its page gives `404`.
- A rule of a drive that has no sentence for the public is not shown. The page then says that it does
  not show every rule. The API writes the log line `public_rule_text_missing` with the drive code and
  the ID of the rule. When the names of the police stations or the subdivisions of an area rule cannot
  be read, the log line is `public_area_names_failed`.
- The portal keeps a copy of this answer in the same way as for the list. A failed request writes the
  log line `public_advertisements_failed`.
- The dashboard shows a part that does not load as not available and still answers `200`. It then
  writes the log line `dashboard_part_failed` with the part and a code, and with no personal value. When
  the public list of the drives fails, the log line is `public_drives_failed`, as for the home page.
- When the profile page cannot read the contact change request, it shows a notice and the profile. The
  log line is `profile_part_failed` with the part `contact_request` and a code.
- A form of the profile, the text after a save and the 2 pages that change the mobile number or the
  email ID say what a change does to the applications of the candidate (R1-147). When the list of the
  applications does not load, they show a general text and the save works. The log line is
  `own_applications_failed` with a code, as for the advertisements.
- The draft view has the key `profileChanged` when the last write of the profile is later than the
  start of the draft (R1-147). The 2 times come from the clock of the API. A change of only
  the Aadhaar number gives the key too. The view of a submitted
  application has the key `edited` when the candidate saved an edit of it.

### The corrigendum re-check

When a drive has a published version, the publish of a newer approved version (a corrigendum)
does not make it live at once (design §8.4, corrigendum points 1 to 3):

1. The API reads the submitted applications of the drive database, 1000 for each page (R1-92). It runs 2
   versions on each application: the version that it was submitted under, and the new version. It
   stores the list: the applications that are not eligible now, and the applications whose fee of
   their channel changes. An application that PRB cancelled is counted and not checked. The new version
   gets the state `awaiting_recheck`. The published version does not change.
2. A PRB admin (`corrigendum.approve`) reads the list and approves it. Then the new version is
   `published` and the version before it is `superseded`. Or the PRB admin refuses the list with a
   reason: state `recheck_refused`. The published version stays, and the version list shows the
   reason. A version in `recheck_refused` can be prepared again.
3. A person who prepared, approved or published the version cannot approve its re-check, also after a
   change of role (owner decision of 2026-12-25, R1-108). The same is true for a person who changed or
   sent the draft of the version. Each PRB admin can refuse the list, because a refusal makes nothing live.
   A new prepare or a new publish does not remove a person from this rule: the column `persons` of
   `drive_config_publish` keeps each person who did one of these 3 steps. A person who only refused the version
   is not in it. Only a trigger of the database writes it. A
   person whom another person replaced before the migration 0038 is not in it.

The re-check does not change an application and sends no message. The answer of the re-check
route and the console page show at most 1000 entries of each list, with the counts of the
complete list. The stored list is complete.

**Download of a full list (R1-55).** A user with `config.read` for the drive can download 1 full
list of the newest re-check list of a version as a CSV file: `not_eligible` (the applications
that are not eligible now) or `fee_changes` (the fee differences). The console page shows a link
under each list with 1 entry or more. The file has all entries of the list, in the order of the
application ID. Each download writes 1 audit event before the first byte of the file. At most 2
downloads run at the same time in 1 process of the admin group: a third gets `429`
`too_many_requests` with `Retry-After: 5`. A download that stops after the first byte writes 1
log line `recheck_export_failed`. The line has only the request ID, the account ID, the drive
code, the version, the list, the count of the lines sent and the error code, never a value of an
application.

**The run (R1-92).** The check of 1,000,000 applications needs minutes, so it is a run in the admin group:

- The publish waits 4 s for the run. When the run needs more time, the answer is `200` with
  `recheckRunning: true`, and the version page shows the progress. 1 drive has 1 run at a time: another publish
  gets `409` `recheck_running`.
- Each page is 1 short read-only transaction with a limit of 30 s, so no submit waits for the run.
- A run that cannot read all applications fails and makes no list. It never shows "0 applications". The
  version page shows the reason, and the published version does not change. Publish again.
- A withdraw of the version ends its run.
- A stop of the API ends the run (`interrupted`). When the process dies, the run counts as dead after 60 s
  with no heartbeat. Then publish again.
- The run reads only the answers of the form, 6 values of the profile snapshot (the date of birth, the
  gender, the category, and the codes of the permanent state, district and subdivision), the 3 exam
  years of the snapshot, the application number and the times. It reads no name, no contact and no address line.

**The counts.** The page shows how many submitted applications the drive has, how many were checked, and how
many PRB cancelled. A warning shows the count of the applications with no clear result: the new version
does not refuse them, but it asks for a value or a document that they do not have.

**Applications that change after the list.** The list keeps 1 byte (a mark) for each application under an older version.
It changes with each submit, each edit and a cancel. The approval reads the marks again:

- No change: the list is approved.
- A change: `409` `recheck_stale`, and nothing changes. The PRB admin can tick "Also check and approve the
  applications that changed after this list". Then the API checks only these applications and puts them into the
  list with the approval. Or a super admin publishes again: this makes a new list, and the old list gets the
  state `stale`. A publish when nothing changed gives `409` `invalid_state`.
- The approval names the list that the PRB admin saw (`recheckId`). When a new list replaced it: `409`
  `recheck_stale`. A list with a decision does not change any more (a rule of the database).
- More than 10,000 changed applications, or more than 6 s: `409` `recheck_too_many_late`. A super admin
  publishes again.
- A candidate can submit in the moment between the last check and the approval, or finish a draft of the older version later. The page shows
  the count "Changes under an older version after this list", also after the approval.
- `503` `recheck_unavailable`: the applications cannot be read, before the start or in the first 4 s. The
  API writes 1 log line `recheck_unavailable` with a code, and for an application that cannot be read its row ID. Try again later.

A list from before R1-92 has no marks and no total. The page shows "Unknown" for the total. The old portal read
no application, so publish again to replace such a list.

### Routes of the configuration publish

The 14 routes are in the admin group, under `/admin/v1/drives` (R1-29; routes 12, 13 and 14: R1-55,
R1-56 and R1-108). For a route with a drive in the path, the guard checks the permission for that drive
before the route runs.

| Route                                                                | Permission            | Body or answer                                                                                       |
| -------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /admin/v1/drives`                                               | a staff session       | The drives that `config.read` allows, in the order of the code. A role with no `config.read`: `403`. |
| `GET /admin/v1/drives/:driveCode/versions`                           | `config.read`         | The versions with their states, highest version first.                                               |
| `GET /admin/v1/drives/:driveCode/versions/:version`                  | `config.read`         | 1 version, the result of its test candidates, its newest re-check list in short, and `labels`.       |
| `GET /admin/v1/drives/:driveCode/compare?from=&to=`                  | `config.read`         | The readable changes from version `from` to version `to`.                                            |
| `POST /admin/v1/drives/:driveCode/versions/:version/prepare`         | `config.publish`      | `{ "reason"? }`                                                                                      |
| `POST /admin/v1/drives/:driveCode/versions/:version/approve`         | `config.publish`      | `{ "contentHash", "reason"? }`                                                                       |
| `POST /admin/v1/drives/:driveCode/versions/:version/refuse`          | `config.publish`      | `{ "reason" }`                                                                                       |
| `POST /admin/v1/drives/:driveCode/versions/:version/publish`         | `config.publish`      | `{ "reason"? }`. The answer of a corrigendum also has `recheck` (the counts of the new list).        |
| `GET /admin/v1/drives/:driveCode/versions/:version/recheck`          | `config.read`         | The newest re-check list of the version.                                                             |
| `POST /admin/v1/drives/:driveCode/versions/:version/recheck/approve` | `corrigendum.approve` | `{ "reason"? }`                                                                                      |
| `POST /admin/v1/drives/:driveCode/versions/:version/recheck/refuse`  | `corrigendum.approve` | `{ "reason" }`                                                                                       |
| `GET /admin/v1/drives/:driveCode/versions/:version/recheck/export`   | `config.read`         | `?list=not_eligible` or `?list=fee_changes`. The CSV file of the full list (see below).              |
| `POST /admin/v1/drives/:driveCode/versions/:version/withdraw`        | `config.publish`      | `{ "reason" }`. Only from `approved`; the answer has `state` `withdrawn`.                            |
| `GET /admin/v1/drives/:driveCode/versions/:version/files/:name`      | `config.read`         | 1 file of the version for git: `config`, `candidates` or `open-points` (see below).                  |

- A version of the 2 version routes has `publishedBy` and `publishedAt` (who asked to publish
  the version, and when) and `liveAt` (when the version became live: the first publish, or the
  approval of its re-check list; `null` while it is not live). It also has `withdrawnBy`
  (`{ "id", "name" }`), `withdrawnAt` and `withdrawalReason` (R1-56; `null` when the version is
  not `withdrawn`).
- The route of 1 version also has 2 keys of R1-108. `decision`
  (`{ "mine": "preparer" | "writer" | null, "anySuperAdminLeft" }`) says why the reader cannot approve
  the version, and if an active super admin is left who can; `null` in each state other than `prepared`.
  `origin` (`{ "sourceDrive", "sourceVersion" }`) is the source of the draft; `null` for a version with no
  draft.
- The file route (R1-108) answers `200` with `Content-Type: application/json; charset=utf-8`,
  `Cache-Control: no-store` and the file name of the folder `drives/`: `v<n>.json`, `v<n>.candidates.json` or
  `open-points.json`. The audit event commits before the first byte. Its `sha256` is of the bytes of the
  file, so for `config` it is not the content hash of the version. A version with no test set has only
  `config`, and a version with no open points has no `open-points`.
- The export route (R1-55) answers `200` with `Content-Type: text/csv; charset=utf-8`,
  `Content-Disposition: attachment; filename="recheck-<code>-v<version>-<not-eligible|fee-changes>.csv"`
  and `Cache-Control: no-store`. The file starts with a BOM and the header line, and each line
  ends with CRLF. The header of `not_eligible` is `application_id,status,age_result,failed_rules`
  (`failed_rules`: the rule IDs, joined with `;`). The header of `fee_changes` is
  `application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise`.
  A text cell that starts with `=`, `+`, `-`, `@` (or their full-width forms), a tab or a
  carriage return gets a leading `'` (the cell rule of the audit export); the 3 paise columns are
  plain integers. The checks come in this order: a query key other than `list` (`400`), the form
  of the drive code and a drive with no row (`404` `drive_not_found`), the version (`400`), the
  value of `list` (`400`), a version that is not recorded (`404` `version_not_found`), a version
  with no re-check list (`404` `recheck_not_found`). An error after the first byte stops the file
  with no JSON added.
- The withdraw route needs a reason, as the 2 refuse routes: no reason or only white space gives
  `422` `reason_required`. The reason is stored as it is sent (no trim). A version that is not in
  the state `approved` gives `409` `invalid_state` with `state`.
- `labels` of 1 version: `{ "fields": { "<id>": { "en", "bn" } }, "documents": { ... } }`, the
  labels of each field and each document of the configuration of that version. The console shows
  them in place of the IDs in the table of the test candidates (an ID with no label shows the ID).
  Empty maps when the stored content cannot be loaded.
- A state change answers `200` `{ "driveCode", "version", "state" }`. A refused request writes no
  row and no audit event.
- A body key or a query key that the route does not know, a repeated query key, a missing
  `from` or `to`, a version that is not 1 to 6 digits with no leading zero, or a `reason` that is
  not a string (also `null`) gives `400`. A drive code that does not have the form of a drive code
  gives `404` `drive_not_found`. A reason of more than 1000 code points gives `422`
  `reason_too_long`. The 2 refuse routes need a reason: no reason or only white space gives `422`
  `reason_required`.
- An error of PostgreSQL gives 1 log line `config_publish_failed` and `500`. An application port
  that breaks its contract gives 1 log line `recheck_port_invalid` and `500`.

| Action                           | When                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `drive_config.drives_read`       | A read of the drive list (no data change)                                                                                         |
| `drive_config.versions_read`     | A read of the versions of 1 drive (no data change)                                                                                |
| `drive_config.version_read`      | A read of 1 version (no data change)                                                                                              |
| `drive_config.compared`          | A compare of 2 versions (no data change); the object is `<code>/<from>..<to>`                                                     |
| `drive_config.recheck_read`      | A read of a re-check list (no data change)                                                                                        |
| `drive_config.prepared`          | A prepare                                                                                                                         |
| `drive_config.approved`          | An approval by the second super admin                                                                                             |
| `drive_config.refused`           | A refusal by the second super admin                                                                                               |
| `drive_config.published`         | A publish: the first version, a corrigendum, or a new list after `recheck_stale`                                                  |
| `drive_config.recheck_started`   | The start of a re-check run (R1-92); `new_value` has `total`                                                                      |
| `drive_config.recheck_failed`    | A re-check run that made no list (R1-92); `new_value` has the code `failure`                                                      |
| `drive_config.recheck_approved`  | The approval of a re-check list by a PRB admin; `new_value.late` has the counts of the applications that came after the list      |
| `drive_config.recheck_refused`   | The refusal of a re-check list by a PRB admin                                                                                     |
| `drive_config.recheck_exported`  | A download of a full re-check list (no data change); `new_value` has `list`, `rows`, `fileName` and `recheckId`                   |
| `drive_config.withdrawn`         | The withdraw of an approved version (R1-56), with the reason                                                                      |
| `drive_config.file_downloaded`   | A download of 1 file of a version (no data change); `new_value` has `name` (`config`, `candidates` or `open-points`) and `sha256` |
| `drive_config.recorded`          | `drive-config record` of a new version, or the record of a sent draft (R1-108)                                                    |
| `drive_config.test_set_recorded` | `drive-config record` of the missing test set of a recorded version                                                               |

The object of a version is `drive_config` `<code>/<version>`.

| Error code                | Status | Cause                                                                                                  |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `version_not_found`       | 404    | The drive has no recorded version with this number                                                     |
| `recheck_not_found`       | 404    | The version has no re-check list                                                                       |
| `file_not_found`          | 404    | The name is not one of the 3 names, or the version has no such file                                    |
| `approver_is_preparer`    | 403    | The super admin who prepared the version approves or refuses it                                        |
| `approver_changed_draft`  | 403    | A person who changed or sent the draft of the version approves or refuses it, or approves its re-check |
| `approver_took_part`      | 403    | A person who prepared, approved or published the version approves its re-check                         |
| `invalid_state`           | 409    | The state of the version does not allow the step. The body also has `state`                            |
| `version_in_progress`     | 409    | Another version of the drive is in progress. The body also has `version`                               |
| `version_not_newer`       | 409    | The version is not higher than each published version of the drive                                     |
| `content_changed`         | 409    | The `contentHash` of the approval is not the hash of the prepared version                              |
| `version_unreadable`      | 409    | The stored content cannot be loaded. 1 log line `drive_config_unreadable`; tell the technical team     |
| `recheck_stale`           | 409    | The applications changed after the re-check list was made. A super admin publishes again               |
| `same_version`            | 422    | The compare of a version with the same version                                                         |
| `test_candidates_missing` | 422    | The version has no stored test set. Run `record` for the same file again (runbook 9)                   |
| `test_candidates_failed`  | 422    | The stored test candidates do not pass with this version                                               |
| `recheck_running`         | 409    | A re-check run of the drive works now                                                                  |
| `recheck_too_many_late`   | 409    | Too many applications changed after the re-check list was made. A super admin publishes again          |
| `recheck_unavailable`     | 503    | The application source cannot be read. Try again later                                                 |
| `too_many_requests`       | 429    | 2 downloads of a re-check list already run in this process. `Retry-After: 5`                           |

The codes `drive_not_found` (`404`) and `drive_not_ready` (`409`: the drive is not in the state
`ready`) are also used. The prepare, the publish and the approval of a re-check list need a ready
drive; the refusal of a re-check list does not.

### Limits

- `--actor` is a record of the staff member. The command does not check the person: the real
  login is the database login (`prb_migrator`) in `db_user` of the audit rows. The staff login and
  the 2-person approval are in the publish of the version (R1-29), not in `record`. For a version of the
  recorder the person is the super admin who sent the draft (R1-108).
- The `audit_event` row has no IP address and no device (a command has no request).
- The state list of the 4 drives has only 2 codes (`36` West Bengal, and `10` for another state)
  until the masters of R1-12.
- `names.bn` and the Bengali labels of the 4 drives are made up. A Bengali reader of the Board
  checks them before go-live.
- The fee is in paise. `formatMoney` of `@prb/ui` takes rupees.

### Open points

The open points for the owner are in [drives/open-points.json](drives/open-points.json) (O1 to
O20). Each has the source, the drives, what the files do now, the options, a recommendation of the
planner and, once the owner answers, a `decision` (`date` and `text`). The owner decided each point
on 2026-12-08: O4 = B (whole years of service, see Q4), O12 follows O4, the others A. O20 (the
eligibility for each vacancy type) is for R1-11 and R1-22.
`pnpm --filter @prb/drive-config cli open-points` prints them as Markdown, with the line
`Decision (<date>): <text>` (or `Decision: open`). Each point shows the
test candidates whose engine result differs from the legacy result (at most 10 ids, then the
number of the others), from the newest version of each drive. Exit code 0. Exit code 2 when a file
of the root is not valid (1 line on stderr for each error).

### Official PDF of an advertisement (R1-131)

The page `/drives/<code>/official-pdf` of the console keeps the official PDF ("Information to
applicants") of a drive. The drive page links to it. A super admin uploads the PDF, and **another**
super admin approves it; the database refuses an approval by the uploader. Then the public
advertisement page shows the link. A PRB admin can only read the page.

- PDF only, at most 10 MB. A PDF that is damaged or encrypted is refused. An encrypted PDF is also one
  that opens with no password but limits the print or the copy: save it again with no protection. The browser sends the
  file directly to the file store with a signed link; the API then checks the size, the checksum and the
  type. 1 person can ask for a limited number of links in 1 hour.
- 1 PDF can wait and 1 can be public for each drive. A new approved PDF replaces the public one. The
  PDF is not a part of the drive configuration: a new PDF needs no corrigendum.
- 1 super admin can remove a PDF (or refuse a waiting one), with a reason. When another person changed
  the PDF after the page was opened, the removal is refused and the page asks the person to look again.
- The table `drive_official_pdf` (central migration `0040_drive_official_pdf`) has 1 row for each upload.
  A row and its file are never deleted. The audit actions are `official_pdf.*`.
- `GET /candidate/v1/public/advertisements/<code>/official-pdf` gives a signed link of 60 s, with no
  log-in. The portal address `/drives/<code>/official-pdf` sends the browser to it.

**Runbook: a wrong PDF is public.** Open the page of the drive in the console, enter a reason and select
"Remove the public PDF". The link goes away in about 2.5 minutes, because the API keeps the public facts
for `PUBLIC_DRIVES_CACHE_SECONDS` and a signed link lives 60 s. If the central database does not answer,
the API serves its last answer for up to 10 minutes; a restart of the API empties it. Then upload the
correct PDF. A person who already has the file keeps it: publish a notice too.

## Configuration drafts in the console

R1-108 (design §8.3, §8.4, §8.5): a super admin makes a draft from a recorded version of a drive, changes
its basic data and its seat matrix in the console, checks it and sends it. The recorder, a process with
its own login, checks the draft again and records the version. Then the version is published as each other
version (see [Publish a version](#publish-a-version)). The pages are under `/drives/config-drafts` (see
[The pages of the console](#the-pages-of-the-console)). A PRB admin reads the drafts and runs the
check.

- A draft has 1 drive code, and it never changes. With the drive code of its source the draft is for the
  next version of the drive. With a new code it is for version 1 of a new drive. A drive code has at
  most 1 draft that is open or sent.
- The console changes the names, the advertisement number, the dates, the edit window, the posts, the
  fee amounts, the seat matrix and the expected results of the test candidates. A technical person must
  change each other part in the file (see [Make a new version](#make-a-new-version)).
- Each save sends the revision that the person read. When another person saved the draft before, the
  console saves nothing and shows the present values and the typed values.
- The check is the check of `drive-config record`: the loader, then the stored test candidates. It
  is made new at each read, and it changes no draft.

The states of a draft are `open`, `sent`, `recorded` and `discarded`:

1. **Accept the changed results.** A change of a date or a fee can change the result of a test candidate.
   The page shows each changed result with its old and its new value. A super admin accepts 1, many or
   all of them with 1 reason. The audit log has each accepted result. A loader error or a gap (a
   combination with no age band or no fee row) cannot be accepted.
2. **Make the drive database (only for a new drive).** An operator runs `create-drive` (runbook 28). The
   page of the send shows the command and the state of the database.
3. **Send.** A super admin sends the draft, with a reason and a second factor that is less than 300 s old.
   The check must pass. The draft is `sent`, and nobody can change it. While the request waits, a super
   admin can cancel it: the draft is `open` again. When the version is already recorded, nobody can cancel
   the request, also when it still waits.
4. **Record.** The recorder checks the draft again. When all is correct, it records the version, and
   the draft is `recorded`. Else the draft is `open` again, nothing is recorded, and the page says what
   to do. The recorder also refuses a draft that lost a test of its source: an e-Sahaj amount, the limits of
   a rule or the parameters of a field error.
5. **Publish.** 1 super admin prepares the version and a second one approves it, as for each version. A person who
   changed or sent the draft cannot approve it, but can prepare or publish it.
6. **Add the files to git.** The technical team does this after the publish, and the publish does not
   wait for it. The version page has the links to the files and the command that formats them. Put
   `v<n>.json` and `v<n>.candidates.json` into `drives/<code>/`. `open-points.json` is for all drives: do not
   replace newer points in git with it.

When the drive gets a newer version in another way, the draft stays as it is. "Bring to version n" gives
it the next version number. The content of the draft does not change, so it does not have the changes of the
newer version, and the page says so. A draft that comes from another drive cannot move: discard it
and start a new one.

### The tables and the rights of the drafts

The central migration `0037_drive_config_draft` adds the first 3 tables, and
`0038_drive_config_record` adds the last 2:

| Table                         | Content                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `drive_config_draft`          | 1 row for each draft: the configuration, the source, the state and the revision                                                             |
| `drive_config_draft_test_set` | The test candidates and the open points of the draft, copied from the source at start. An accept changes the expected results               |
| `drive_config_draft_writer`   | Each person who made, changed or discarded the draft                                                                                        |
| `drive_config_record_request` | 1 row for each send: the draft with its revision, the hashes of its texts, the sender, the reason, the state, the tries and the result code |
| `drive_config_alert`          | 1 row for each alert to 1 super admin (see [The alerts to the super admins](#the-alerts-to-the-super-admins))                               |

- The login `prb_admin` writes the 3 tables; `prb_recorder` reads them and changes only the state of a
  draft. No login can delete a row. A wrong draft gets the state `discarded`.
- `prb_admin` adds a request, and can only cancel one that waits. `prb_recorder` changes the state of a
  request and cannot add one. The state of a request is `queued`, `running`, `recorded`, `refused`,
  `failed` or `cancelled`. An end state never changes.
- Triggers of the database check each change of a state for the 2 logins. A sent draft cannot change, and
  it is `recorded` only when its request is `recorded`.
- `prb_recorder` is not a member of another role. It connects only to `prb_central`. It can add a version with its test set and
  audit events, but it cannot make a database, publish a version or read a name or an e-mail address of the staff.
- The database writes the writer rows with the trigger `drive_config_draft_writer_set`. The trigger
  refuses a change when the last writer is not the person of the audit context (SQLSTATE `42501`).
- **Order of the migrations.** The migrations 0035 and 0036 (R1-115 and R1-116) must be in the
  release before 0037, or in the same release. A database that already has 0037 refuses them later
  with `migration_order`.
- The login `prb_admin` must be there before 0037 (runbook 27), and the login `prb_recorder` before 0038
  (runbook 28): run `cli bootstrap` first.
- 0038 also adds the column `persons` to `drive_config_publish`: each person who ever prepared, approved or
  published the version. The trigger `drive_config_publish_persons` writes it. No login can change the
  column, and a person never goes away. The migration fills it for the present rows.
- Each save writes the full old and new configuration (13 to 28 KB each) to `audit_change`. A start,
  an accept and a move to another version also write the test candidates.

### The limits of the drafts

- At most 20 drafts can be open at the same time (`config_draft_open_limit`). A sent draft counts.
- 1 person can start at most 20 drafts in 24 hours (`config_draft_day_limit`). A discarded draft
  counts.
- 1 person can send at most 20 drafts in 24 hours (`config_draft_send_limit`). A cancelled send counts.
- 1 accept can have at most 1,000 results.
- The body of a save of the seat matrix can have 512 KiB. The configuration can have 1 MiB and the file of
  the test candidates 8 MiB (`config_draft_too_large`).

### Routes of the configuration drafts

The routes are in the admin group. A role that is not in the table gets `403` and no audit event.
The object of each event is `drive_config_draft`, with the ID of the draft.

| Route                                            | Roles                                                           | Body                                                                                     | Audit action                                        |
| ------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `GET /admin/v1/drive-drafts`                     | `super_admin`, `prb_admin`                                      | None                                                                                     | `drive_config_draft.list_read`                      |
| `GET /admin/v1/drive-drafts/:id`                 | `super_admin`, `prb_admin`                                      | None                                                                                     | `drive_config_draft.read`                           |
| `GET /admin/v1/drive-drafts/:id/check`           | `super_admin`, `prb_admin`                                      | None                                                                                     | `drive_config_draft.checked`                        |
| `GET /admin/v1/drive-drafts/:id/seat-matrix`     | `super_admin`, `prb_admin`                                      | None                                                                                     | `drive_config_draft.read` with `part` `seatMatrix`  |
| `GET /admin/v1/drive-drafts/:id/results`         | `super_admin`, `prb_admin`                                      | None                                                                                     | `drive_config_draft.results_read`                   |
| `POST /admin/v1/drive-drafts`                    | `super_admin`                                                   | `{ "sourceDrive", "sourceVersion", "driveCode" }`                                        | `drive_config_draft.started`                        |
| `POST /admin/v1/drive-drafts/:id/basic`          | `super_admin`                                                   | `{ "revision", "part", "<part>" }`: 1 of `names`, `dates`, `editWindow`, `posts`, `fees` | `drive_config_draft.saved`                          |
| `POST /admin/v1/drive-drafts/:id/seat-matrix`    | `super_admin`                                                   | `{ "revision", "kinds", "posts" }`: the whole seat matrix                                | `drive_config_draft.saved` with `part` `seatMatrix` |
| `POST /admin/v1/drive-drafts/:id/results/accept` | `super_admin`                                                   | `{ "revision", "reason", "candidateIds" }`                                               | `drive_config_draft.results_accepted`               |
| `POST /admin/v1/drive-drafts/:id/send`           | `super_admin`, with a second factor that is less than 300 s old | `{ "revision", "reason" }`                                                               | `drive_config_draft.sent`                           |
| `POST /admin/v1/drive-drafts/:id/send/cancel`    | `super_admin`                                                   | `{ "requestId" }`                                                                        | `drive_config_draft.send_cancelled`                 |
| `POST /admin/v1/drive-drafts/:id/next-version`   | `super_admin`                                                   | `{ "revision" }`                                                                         | `drive_config_draft.version_moved`                  |
| `POST /admin/v1/drive-drafts/:id/discard`        | `super_admin`                                                   | `{ "revision", "reason" }`                                                               | `drive_config_draft.discarded`                      |

A wrong value of a save (for example a closing time before the opening time) is stored: the check
shows the error. A wrong form of the body gives `400`.

The answer of 1 draft also has `request` (the newest request with its state and its result code, with no
reason; `versionStored` is `true` when the version is recorded, so nobody can cancel the send), `database` (`none`, `creating`, `ready` or `failed`) and `newerVersion` (the highest version of the
drive that the draft does not contain, or `null`).

| Error code                    | Status | Cause                                                                                                    |
| ----------------------------- | ------ | -------------------------------------------------------------------------------------------------------- |
| `config_draft_not_found`      | 404    | There is no draft with this ID                                                                           |
| `version_not_found`           | 404    | The source version is not recorded                                                                       |
| `config_draft_changed`        | 409    | The draft changed after it was read. Read it again                                                       |
| `config_draft_closed`         | 409    | The draft is not open: it is sent, recorded or discarded                                                 |
| `config_draft_send_closed`    | 409    | The request does not wait any more, its version is recorded, or it is not the newest one                 |
| `config_draft_version_free`   | 409    | The version of the draft is still free: no move is necessary                                             |
| `config_draft_exists`         | 409    | The drive code has an open or a sent draft. The body also has `draftId`                                  |
| `config_draft_open_limit`     | 409    | 20 drafts are open or sent. Discard the drafts that nobody uses                                          |
| `drive_exists`                | 409    | The new drive code has a recorded version, or a draft from another drive cannot move to the next version |
| `version_unreadable`          | 409    | The stored content of the source cannot be loaded; tell the technical team                               |
| `config_draft_code_invalid`   | 422    | The drive code does not have the form of a drive code                                                    |
| `config_draft_invalid`        | 422    | The post rows, the fee rows or the seat matrix do not belong to the stored draft                         |
| `config_draft_too_large`      | 422    | The configuration is larger than 1 MiB, or the test candidates are larger than 8 MiB                     |
| `config_draft_not_passed`     | 422    | The check of the send did not pass                                                                       |
| `config_draft_not_acceptable` | 422    | A loader error, a file error or a gap: nothing can be accepted                                           |
| `config_draft_result_unknown` | 422    | A test candidate of the accept has no changed result now                                                 |
| `test_candidates_missing`     | 422    | The source has no stored test set. Run `record` for the same file again (runbook 9)                      |
| `config_draft_day_limit`      | 429    | The person started 20 drafts in 24 hours. `Retry-After: 3600`                                            |
| `config_draft_send_limit`     | 429    | The person sent 20 drafts in 24 hours. `Retry-After: 3600`                                               |

A discard, an accept and a send also give `reason_required` and `reason_too_long` (`422`). A send with an
old second factor gives `403` `second_factor_required`. A body of the seat matrix that is too long gives `413`
`payload_too_large`. The log lines are `drive_draft_saved`, `drive_draft_results_accepted`,
`drive_draft_sent`, `drive_draft_send_cancelled`, `drive_draft_version_moved` and `drive_draft_discarded`
(info: `accountId`, `draftId`, `requestId`, and the `part` of a save) and `drive_draft_error` (error: the
answer is `500`). No line has a value of the draft or a reason.

### The recorder

`apps/recorder` is 1 process with no port and no Redis. It looks for a request each 5 s and takes 1 at a time.
It trusts no value of the API:

- The draft is still the one that was sent (the 3 hashes), and the sender is an active super admin.
- The drive code is not in `RECORDER_RESERVED_DRIVE_CODES`.
- The draft differs from its source version only in the parts that the console can change.
- The loader, the test candidates and the area codes of the master data give no error. This check runs in
  its own thread with a limit of 60 s and 512 MB.
- The drive database is `ready`, and the version is the next one.

It never makes a drive database. The end of a request writes 1 audit event with the sender as the actor:
`drive_config_draft.recorded` or `drive_config_draft.record_refused` (with the result code). The claim of a
request writes no event, only the `audit_change` row.

After a fault (for example no connection), the same request gets a new try after 1 minute, then after 2
minutes, and so on. A request has at most 5 tries. Then it ends with `too_many_attempts`. A run ends after 8
minutes. When the process stops in a run, the request gets a new try 10 minutes after its claim. After a
fault that comes when the version is already recorded, the request stays `running`, and the run after 10
minutes ends it as `recorded`. A version is never recorded 2 times.

| Log event                    | Level                               | What it means and what to do                                                                                                                        |
| ---------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recorder_request_done`      | info; error for `too_many_attempts` | A request has its end. `code` is `recorded` or the result code. The page of the draft says what to do.                                              |
| `recorder_request_lost`      | warn                                | Another run has the request. No action.                                                                                                             |
| `recorder_fault`             | error                               | A fault, with a connection code or `sqlState`. The recorder tries again. Check the database when the line comes again.                              |
| `recorder_run_timeout`       | error                               | A run took more than 8 minutes. The recorder opens a new connection and tries again. Check the database for a lock or a dead connection.            |
| `recorder_no_reserved_codes` | warn                                | At the start: `RECORDER_RESERVED_DRIVE_CODES` is empty. Check that this is correct.                                                                 |
| `recorder_stopped`           | error                               | The process ends with exit code 1. `not_record_login`: the URL does not have the login `prb_recorder`. `unexpected_error`: tell the technical team. |

A line can have the request ID, the draft ID, the drive code, the version, a code and an SQLSTATE. It never
has a text of the draft or a reason. A bad setting ends the process with exit code 1, and the message names
the setting.

### The alerts to the super admins

The database writes 1 row of `drive_config_alert` for each active super admin when a version is recorded
(also with the command `record`) and when a version becomes `published`. The row is in the transaction of the change, so the API
cannot leave it out, and a fault of the e-mail never stops the change. The job `drive-alert` of the worker
(the queue `drive-alert`, each 60 s) sends 1 e-mail for each row: `staff_config_recorded_email` or
`staff_config_published_email`, with the drive code, the version and the time. A person who is no active super
admin at that moment gets no e-mail.

| Log event                | Level | What it means and what to do                                                                                                                                          |
| ------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `drive_alert_disabled`   | warn  | Worker, at the start: `SMS_ADAPTER` and `EMAIL_ADAPTER` are not set. The alerts wait.                                                                                 |
| `drive_alert_refused`    | error | The e-mail address of the person (`staffId`) is not valid for the sender. This alert is not sent again: correct the address of the staff account and tell the person. |
| `drive_alert_not_added`  | error | A fault of the code, for example of a template. The alert waits. Tell the technical team.                                                                             |
| `drive_alert_job_failed` | error | The queue or the database did not answer. The next run tries again.                                                                                                   |

### Limits of the record process

- The second factor and the person of the request come from the API. A person who controls the admin group
  of the API can choose the names, the dates, the posts, the seats, the fees and the expected results of
  a new version. The recorder refuses a change of the other parts of the configuration.
- A person who controls an API group or the worker can stop an alert: the login `prb_app` can mark an
  alert as sent. The audit log keeps each step.
- The triggers do not stop the owner role of the database.

## Telemetry

The API groups, the OTP service, the worker and the recorder send traces and metrics with OpenTelemetry
(`@prb/telemetry`, R1-40) over OTLP HTTP to a collector. The 2 web apps send no telemetry yet.

| Variable                      | Values                                                                                                                                                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | The base URL of the collector: `http://` or `https://`, a host, an optional port and path, no user name and no password. The service sends to `<endpoint>/v1/traces` and `<endpoint>/v1/metrics`. Not set or empty: no telemetry.              |
| `TELEMETRY_EXPORTER`          | `otlp`, `console` or `none`. Not set or empty: `otlp` with an endpoint, else `none`. `console` writes the spans to the standard error and is for development only (`NODE_ENV` `development` or `test`). `otlp` with no endpoint: no telemetry. |
| `OTEL_METRIC_EXPORT_INTERVAL` | Milliseconds between 2 metric exports, 1000 to 300000. Default 60000.                                                                                                                                                                          |

A bad setting stops the service with exit code 1. The message names the variable and never shows
a value. With no endpoint the service runs and sends nothing. In production it writes 1 warn line
`telemetry_disabled`. The other `OTEL_EXPORTER_OTLP_*` variables are not supported.

A collector that is down does not stop a service. Spans are lost after the buffer is full. At a
stop (`SIGTERM` or `SIGINT`) a service sends its last spans (5 s at most), then exits with code 0.

### Service names

The resource attribute `service.name` is `prb-api-candidate` (the candidate group),
`prb-api-admin` (the admin group), `prb-otp` (the OTP service), `prb-worker` (the worker) or
`prb-recorder` (the recorder, R1-108).

### Traces

- A request starts a new trace. The headers `traceparent`, `tracestate` and `baggage` of a caller
  are not used. An answer has no trace header.
- Each request has 1 `SERVER` span, also `GET /health`. A query of PostgreSQL and a command of
  Redis in the request have a `CLIENT` span.
- A job carries the trace context in its options, not in its data. The worker continues the trace
  of the request that added the job: the `PRODUCER` span of the add is the parent of the `CONSUMER`
  span of each try. A scheduled job starts its own trace. Baggage does not go to a job.
- Each run of the recorder starts its own trace with 1 span `recorder.run`, also a run that finds no
  request (1 each 5 s). The send of a draft and its run have different traces.
- The span attributes come from fixed lists:
  - `SERVER` span: `http.request.method`, `http.route` (only when a route matched),
    `http.response.status_code`, `url.path` (only for a route with no parameter), `error.type`
    (only for a `5xx` status).
  - PostgreSQL span: `db.system.name` `postgresql`, `db.query.text` (the SQL text with `$1`
    parameters, never a value).
  - Redis span: `db.system.name` `redis`, `db.operation.name` (the command name, never a key or an
    argument).
  - Job span: `messaging.system` `bullmq`, `messaging.destination.name`,
    `messaging.operation.name`, `prb.job.name`, `bullmq.job.id`, `bullmq.job.attempts.made`. A
    failed try has the status `ERROR` and 1 event `exception` with the error name, never the
    message.
  - Summary copy span `summary.copy.drive`: `prb.drive`, `prb.summary.processed`,
    `prb.summary.written`.
  - Recorder span `recorder.run`: `prb.recorder.result` (the values of the metric
    `prb.recorder.runs`) and `prb.recorder.code` (only for a request that ended with a result code). The
    status is `ERROR` for `fault` and `failed`.

### Log fields

A log line written in a span has `trace_id`, `span_id` and `trace_flags`. With no telemetry a line
has none of them.

### Metrics

| Metric                         | Type and unit  | Attributes                                                                                                                                                                                                                                    |
| ------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http.server.request.duration` | histogram, `s` | `http.request.method`, `http.route` (the route template, for example `/candidate/v1/masters/districts/:code/police-stations`), `http.response.status_code`, `error.type`                                                                      |
| `prb.worker.job.duration`      | histogram, `s` | `prb.queue`, `prb.job.name` (`other` for a name the worker does not know), `prb.job.result` (`completed` or `failed`)                                                                                                                         |
| `prb.login.failures`           | counter        | `group` (`candidate` or `staff`), `step` (`password` or `second_factor`): 1 for each wrong password or code (R1-46)                                                                                                                           |
| `prb.login.locks`              | counter        | `group`, `scope` (`account_ip` or `account`): 1 for each new delay or lock of the login limit                                                                                                                                                 |
| `prb.login.trusted`            | counter        | `group` (`candidate` or `staff`): 1 for each login or change of password with a valid trust that passed an account lock (R1-70)                                                                                                               |
| `prb.login.refused`            | counter        | `group`: 1 for each login or change of password that a delay or a lock refused (`429`)                                                                                                                                                        |
| `prb.recorder.runs`            | counter        | `prb.recorder.result`: `idle` (no request waits), `fault` (also a try to connect that failed), `lost` (another run has the request), `queued` (the request gets a new try), or the end of a request: `recorded`, `refused`, `failed` (R1-108) |

A path with no route has no `http.route`. No metric attribute holds a mobile number, an e-mail
address, an IP address, a name or an ID.

The recorder has no port. While it works, `prb.recorder.runs` increases for each run: after each request, 5 s
after a run with no request, and 15 s after a fault. A run takes 8 minutes at most. When the counter does not
increase for more than 10 minutes, the recorder does not work.

### The rule for developers

An attribute key is a fixed text. An attribute value is never a value of a request body, a row or
a job. No span and no log line holds an OTP, a password, a TOTP secret or code, a recovery code, an
Aadhaar number, a cookie or a token; the tests of `apps/api/test/telemetry` run the real flows and
search all outputs for these values, and `packages/repo-tests` checks the source.

## Database operations (runbook)

1. **No schema migration on a drive during its application window** (owner decision
   2026-12-06). Each migration run is one transaction and takes locks on the tables. If a lock
   does not come in 5 s, the tool stops with `lock_timeout` and changes nothing. Run it again in a
   quiet period.
2. After a failure, `migrate` stops at the first failed drive. Its output names the drive and the
   SQLSTATE, and the file when the failure is in a file (a failure outside a file, for example a
   dropped drive database, names no file). Each drive before it is complete. The failed drive and each drive after
   it have no change. Repair the cause, then run `migrate` again.
3. Rules for a migration file:
   - The name is `NNNN_<words>.sql`. The tool compares whole file names in byte order: a new file
     name must sort after the name of each applied file (`migration_order`).
   - Never change or remove a file after the merge (`migration_changed`, `migration_missing`).
   - No `BEGIN`, `START TRANSACTION`, `COMMIT`, `END`, `ROLLBACK`, `ABORT`, `SAVEPOINT` or
     `RELEASE` in a file. A function body in `BEGIN ATOMIC` form is refused too: use a `$$` body.
   - No `CREATE INDEX CONCURRENTLY` in release 1.
   - No grant to `prb_app` for data changes. The default privileges give them.
   - `prb_admin` gets each right of `prb_app`. A right for the admin group only is a grant to
     `prb_admin`.
   - A new view also gets `INSERT`, `UPDATE` and `DELETE` for `prb_app` from the default
     privileges. Revoke them in the same file.
   - No flat view in a file. The tool makes `v_application`.
4. Roles are per server. Run `cli bootstrap` with the same 5 passwords on each server that holds a
   drive database: before `create-drive --host` on that server, and again on each password
   change. A new password for `prb_app`, `prb_admin`, `prb_migrator`, `prb_otp_dir` or `prb_recorder`: run `cli bootstrap` with the new values
   on each server, then start the services again with the new URL.
5. The SQL team (R1-33) uses `v_application` through the role `prb_read`. The view has each column of
   `application`, also `extra_fields` with all form answers (R1-170). The role also reads
   `candidate_summary` in `prb_central`, to find the applications of all drives in 1 query. It reads 9
   columns of `application_file` (R1-171): the slot, the state, the type, the size and the times of each
   uploaded file, and no path in the file store. It has no right on the table `application`.
6. A registry row (`drive_database`) can stay in the state `creating` if a process stops between
   the claim and the final state. To see it, select the rows of `drive_database` where `state` is
   `creating`. There is no tool yet to repair or remove such a row. This is an open point for
   R1-10 and R1-32. Do not change the row by hand without the project owner.
7. `cli bootstrap` sends the 5 passwords as bound parameters of `set_config`; the server builds
   the `ALTER ROLE` statement. In that transaction it turns off `log_statement` and
   `log_min_duration_statement`. When `ALTER ROLE` fails with an error or is cancelled (a password
   policy such as `passwordcheck`, a `statement_timeout`, a wait on another `ALTER ROLE`,
   `pg_cancel_backend`), the code raises a new error with the SQLSTATE only, so the server log
   shows the `DO` text and no password. A session that ends during `ALTER ROLE`
   (`pg_terminate_backend`, a server shutdown) cannot be caught: the server log can then show the
   statement with the password. Do not stop the server or end sessions while `bootstrap` runs.
   Server settings still matter: PostgreSQL can write the parameter values of a failed statement
   to the server log when `log_parameter_max_length_on_error` is above 0. On each server where
   `bootstrap` runs, keep `log_parameter_max_length_on_error = 0`, set
   `log_parameter_max_length = 0`, and do not run `auto_explain` with parameter logging
   (`auto_explain.log_parameter_max_length`). The server gets each password in clear text (a
   password extension sees it). A client-side SCRAM verifier, which closes these cases, is an
   open point (R1-32).
8. `cli bootstrap` needs a superuser-like login (it makes roles and databases). A managed
   PostgreSQL service can restrict role attributes. This is an open point: check it before the
   first deployment.
9. **Record a configuration version.** After the merge of a new version, run
   `pnpm --filter @prb/drive-config cli record drives/<code>/v<n>.json --actor <staff id> --reason <text>`
   (after `pnpm build`). Set `MIGRATION_DATABASE_URL` (the `postgres://` URL of `prb_migrator`).
   The command checks the file and runs the test candidates before it connects. For version 1 of a
   new drive it makes the drive database (`drive <code>: created (prb_drive_<code>)`). Then it
   prints `drive <code> version <n>: recorded`, or `drive <code> version <n>: already recorded`
   when the same version with the same content hash is there (no row is written). It locks the
   drive for the whole run, so 2 runs at the same time give 1 row. Exit code 0, or 1 with these
   lines on stderr:
   - `<path>: <code>`: the configuration file has an error. `test_candidates_missing`, or
     `test_candidates_failed (failed: <n>, gaps: <n>)` with 1 line for each mismatch and gap: run
     `check` and repair the files. Nothing is written.
   - `rules.profileAreas[<i>].<list>[<j>]: unknown_code` (R1-87): a code of `districts` or
     `subdivisions` is not a row of the master tables of `prb_central`. `record` reads the master
     tables after the login check and before the drive database. Load the masters before the
     record (see [The masters loader](#the-masters-loader)). Nothing is written.
   - `drive <code>: drive_not_found`: a version above 1 of a drive that has no database. Record
     version 1 first.
   - `drive <code>: drive_not_ready`: the `drive_database` row is in the state `creating` (see
     entry 6), or in the state `failed` and the version is above 1. For a `failed` row, run
     `record` for version 1 again: it makes the drive database again (the retry of
     `create-drive`). Do not change the row by hand without the project owner.
   - `drive <code> version <n>: version_conflict`: the version is recorded with another content
     hash. A recorded version never changes: make a new version `v<n+1>.json` with the change.
   - `drive <code> version <n>: version_gap (expected <m>)`: the versions are recorded in order.
     Record version `<m>` first.
   - `not_migration_login`: the URL is not a login of `prb_owner`. Use `prb_migrator`.
   - `database_unavailable`, or `database_unavailable (<code>)` with a code such as
     `ECONNREFUSED`: the server does not answer. Run it again later.
   - `busy`: another `record` of the drive held the lock for 120 s. Run it again.
   - `drive_exists: <code>` (a `create-drive` of the same drive ran at the same time),
     `record_failed (SQLSTATE <state>)` or `unexpected error`: nothing is recorded. Find the cause
     (the SQLSTATE), then run it again.

   After `record`, the version is not live. **Publish the version in the console** (R1-29, see
   "Publish a version" in "Drive configuration"): 1 super admin prepares it, a second super admin
   approves it, then a super admin publishes it. A drive with no published version is not in the
   drive list of the candidates. For a corrigendum, a PRB admin then approves the re-check list.

10. This release (R1-06) adds the role `prb_otp_dir`. Run `cli bootstrap` with
    `PRB_OTP_DIR_PASSWORD` **before** `cli migrate`: the migration `0007_candidate_account` grants
    rights to that role, and `cli bootstrap` fails without the setting.

11. The Redis of `REDIS_URL` that holds the sessions (R1-06) must run with
    `maxmemory-policy noeviction` (owner review 3 of R1-06). Check it before the first deployment
    of R1-06: `CONFIG GET maxmemory-policy` (or the setting of the managed service). The session
    generation keys `sess:gen:<h>` have no TTL. With an evicting policy (`allkeys-*`), Redis can
    remove a generation key: the generation then starts again at `0`, and a value that it had
    before can come back. Then a login (or a registration step 3) that read the generation before
    a password reset or a change could still make a session (owner review 2 M4). The other session
    keys (`sess:<h>`, `sess:acct:<h>`), the login locks and the OTP state also must not be removed
    before their end. When the memory is full, `noeviction` makes a write fail with an error and
    removes no key.

12. **The first super admin** (R1-07). Run
    `pnpm --filter @prb/staff cli create-super-admin --email <email> --name <name>` 1 time, after
    `migrate`. It uses `MIGRATION_DATABASE_URL` (the login `prb_migrator`) and the `ARGON2_*`
    settings, and writes 1 audit event `staff.bootstrap_super_admin`. When an active super admin
    exists, it refuses with exit code 1 and the line `a super admin exists`. The command has no
    password option: it makes a random first password and shows it 1 time in its output, with
    the time when it expires (`STAFF_FIRST_PASSWORD_TTL_SECONDS`, default 72 h). The person logs
    in with it before that time, enrols the authenticator and changes the password. After that
    time, run the command again: an active super admin whose first password has ended does not
    stop the command. The command disables that account and makes the new one in the same
    transaction (the same e-mail is allowed). Do not keep the output in a ticket, a chat or a log.

    **Break glass: a super admin lost the authenticator and the recovery codes.** When no other
    super admin can reset the 2FA, run
    `pnpm --filter @prb/staff cli reset-super-admin-2fa --email <email>` (the same login
    `prb_migrator` as `create-super-admin`; no other option). The command also needs `REDIS_URL`
    and `STAFF_SESSION_HMAC_KEY` of the admin group (and reads `STAFF_LOGIN_FAILURE_WINDOW_SECONDS`,
    `STAFF_LOGIN_LOCK_SECONDS`, `STAFF_LOGIN_ACCOUNT_LOCK_SECONDS` and `STAFF_LOGIN_TRUST_SECONDS`
    when they are set); it
    reads all settings and the login limit in Redis before any change, so a missing setting or a
    Redis that does not answer gives exit code 1 and no change. For an active super admin with
    that e-mail, it removes the authenticator secret and the recovery codes, and writes 1 audit
    event `staff.totp_reset_cli` (actor `system`), and ends all trusted devices of the account
    (R1-70; no audit row; after the transaction, so a Redis error there gives exit code 1 after the
    change, and a run again ends the trusts at `no_change`). Then, when Redis has a count, a lock or a delay
    of the login limit of the account (R1-46) or tries of its second factor, it writes 1 audit
    event `staff.login_unlock` with `new_value` `{ "by": "totp_reset_cli" }` (actor `system`) and
    clears them: the account counter, each delay of 1 IP address, the audit marks and the
    second-factor lock (the same clear as the unlock in the console; owner review of
    2026-12-16). The password does not change. Each session of the account ends at its next
    request, because the admin group refuses a session of an account with no 2FA. At the next
    login the person enrols the authenticator again. The output is 1 JSON line for each change:
    `{"event":"staff_totp_reset_cli","account":"<id>","email":"<masked e-mail>"}`,
    `{"event":"staff_login_trust_revoked_cli","account":"<id>","email":"<masked e-mail>"}` (when
    the 2FA was removed or was already gone) and
    `{"event":"staff_login_unlock_cli","account":"<id>","email":"<masked e-mail>"}`. An account
    with no 2FA but with a login limit gets the end of the trusts and the clear (and their lines).
    An unknown e-mail, another role, a disabled account, or an account with no 2FA and no login
    limit gives exit code 1, 1 JSON line `{"error":"<code>"}` on the error output
    (`staff_not_found`, `not_super_admin`, `staff_not_active` or `no_change`) and no change in
    PostgreSQL; at `no_change` (an active super admin) the trusts still end, with their output line.
    The other refusals write nothing in Redis.

13. The Redis of `REDIS_URL` of the admin group holds the staff sessions (R1-07). It must run with
    `maxmemory-policy noeviction`, as in point 11. The generation keys `staff:sess:gen:<h>` have
    no TTL: when Redis removes one, a session that a disable, a 2FA reset or a password change
    ended can come back. The other staff keys (sessions, pending logins, tries, locks, the last
    TOTP step) also must not be removed before their end.

14. **Do not change `STAFF_TOTP_KEY` after the first enrolment** (R1-07, open question Q7). The key
    encrypts each stored authenticator secret and makes the hashes of the recovery codes. With a
    new key, no stored secret can be read and no recovery code matches: each staff member must
    then get a 2FA reset (`POST /admin/v1/staff/:id/totp-reset`) and enrol again, and the super
    admins need the command `reset-super-admin-2fa` (point 12). There is no rotation in R1-07: the
    stored text has the version mark `v1.`, so a later item can add a key ID and a re-encrypt job.
    Keep the key in the secret manager with a backup.

15. **The deployment order of R1-07.** (a) `pnpm --filter @prb/db migrate`: the migration of the
    staff tables. (b) Start the admin group (`API_GROUP=admin`) with the 3 new settings
    `CONSOLE_ORIGIN`, `STAFF_SESSION_HMAC_KEY` and `STAFF_TOTP_KEY` from the secret manager. An
    admin group without them does not start. (c) Run `create-super-admin` 1 time (point 12). The
    candidate group needs none of the new settings.
    R1-105: the admin group also needs `PORTAL_ORIGIN`, with the same value as the candidate group.

16. **The Redis of the queues (R1-39).** `REDIS_QUEUE_URL` gives the Redis of the BullMQ queues.
    It must run without cluster mode (or with 1 shard) and with `maxmemory-policy noeviction`: with
    another policy Redis can remove a waiting job. Give the same value to the OTP service, the
    candidate group and the worker. Change the value only when the queues are empty: a job on the
    old Redis is not moved. The Redis of `REDIS_URL` keeps `noeviction` (points 11 and 13).
17. **Telemetry (R1-40).** Give `OTEL_EXPORTER_OTLP_ENDPOINT` to the API groups, the OTP service,
    the worker and the recorder. The endpoint is a collector in the private network. Do not put a user name or
    a password in the URL. Check after a deployment that each of the 5 service names
    (`prb-api-candidate`, `prb-api-admin`, `prb-otp`, `prb-worker`, `prb-recorder`) sends spans. Make
    an alarm in the collector for a `prb.recorder.runs` that does not increase for 10 minutes.
18. **The deployment of R1-29.** (a) `pnpm --filter @prb/db migrate`: the central migration
    `0012_drive_config_publish`. (b) For each version that a release before R1-29 recorded, run
    `record` with the same file again (point 9). The command stores the missing test set and writes
    1 audit event `drive_config.test_set_recorded`. A version with no test set cannot be prepared
    (`422` `test_candidates_missing`). (c) Publish the current version of each drive in the
    console (point 9). After the migration no drive has a published version, so the drive list of
    the candidates is empty until this step.
19. **The index migrations of R1-28.** The migrations central `0013_audit_read_index` and drive
    `0009_audit_read_index` make 2 indexes `(recorded_at, id)` on `audit_event` and `audit_change`
    with a plain `create index`. Inserts into `audit_event` and `audit_change` wait during the
    build, so each action that writes an audit row waits too. Run the migration in a maintenance
    window when the tables are large. The admin group opens 4 more connections to the central
    database, and 2 to each ready drive database that a user reads (the read pools of the audit
    view). R1-28 adds no setting.
20. **The deployment of R1-60.** The drive migration `0010_draft_declarations` adds 1 column with
    a constant default (no table rewrite) and 2 checks (1 scan of `application_draft`). Run
    `pnpm --filter @prb/db migrate` (outside an application window, point 1). Then **deploy the
    API before the portal**: the portal needs the 3 new parts of the draft view (the declarations,
    the applicant name and the documents), and the portal schema has no default for them, so a new
    portal on an old API cannot show the upload step.
21. **The deployment of R1-16.** The drive migration `0011_application_submit` runs after
    `0010_draft_declarations` (R1-60 first). It adds the sequence `application_no_seq`, the submit
    columns of `application` (also `declarations`) and the lock of `application_draft` with its
    trigger. Run `pnpm --filter @prb/db migrate` outside an application window, then deploy the
    API before the portal (the portal reads the submit state and the new refusal
    `upload_declarations_missing`).
22. **The deployment of R1-69.** The drive migration `0012_application_fee_payment` adds 1 check:
    an `ACCESS EXCLUSIVE` lock and 1 scan of `application`, so run `pnpm --filter @prb/db migrate`
    outside an application window. It stops with
    `application_fee_payment_check: <n> submitted row(s) do not agree` when a submitted row does
    not agree, and changes no row. Find the rows with
    `select id, application_no from application where submitted_at is not null and (fee is not
distinct from 0) <> (payment_state is not distinct from 'not_required')`. A PRB admin decides
    the correction, which is an audited update; then run the migration again. Order: the
    migration, the API, then the portal (the portal schema has no default for `paymentState`). Only after these, a PRB admin publishes the zero-fee drive versions through the console (R1-29): an old API writes `pending` for a fee of 0, and the check then refuses the submit (owner answer Q4 of 2026-12-16).
23. **The login limit of R1-46.** No migration. Set `TRUST_PROXY_HOPS` to the exact number of
    trusted proxies before the deployment (see "TRUST_PROXY_HOPS" above). The old Redis keys of the
    lock (of R1-06 and R1-07) are not read after the deployment: they end by their TTL, so a lock
    that is active at the deployment is dropped. **Clear the lock of a staff account:** a super
    admin reads `loginLock` with `GET /admin/v1/staff/:id` and sends
    `POST /admin/v1/staff/:id/login-unlock` with a reason (or a 2FA reset clears it). A candidate
    clears the lock with a password reset, or waits (at most `LOGIN_LOCK_SECONDS`). Watch
    `prb.login.locks` and `prb.login.refused`: many locks of `scope` `account` can be an attack on
    many accounts.
24. **A staff member forgot the password** (R1-45). The person uses the link "Forgot your
    password?" of `/sign-in`: a code goes to the staff e-mail, and the person sets a new password
    (see [Password reset of a staff member](#password-reset-of-a-staff-member)). A super admin does
    the same. The reset ends all sessions and all trusted devices of the account and clears its
    login lock and the lock of the second factor (owner answer Q6); the next sign-in still asks
    the authenticator code. An account with no 2FA (a new account before its enrolment) cannot reset:
    a super admin disables it and makes a new account with a new first password. A super admin who
    lost the authenticator and the recovery codes still needs the break-glass command
    `reset-super-admin-2fa` (point 12): the reset does not change the 2FA. When no code arrives,
    check the worker and the queue (`notification_log`); never send a code by another path.
25. **The deployment of R1-45 and R1-52.** No migration. Before the deployment, give the admin
    group (`API_GROUP=admin`) `OTP_HMAC_KEY` and `NOTIFY_JOB_KEY` from the secret manager, with the
    same values as the OTP service, the candidate group and the worker, and the same
    `REDIS_QUEUE_URL` (point 16). An admin group without the 2 keys does not start. The `OTP_*`
    settings, when set, must have the values of the other services. The console reads
    `CONSOLE_SESSION_WARNING_SECONDS` (optional, default 300).
26. **The deployment of R1-22.** The drive migration `0018_application_edit` changes the keys of
    `application_message` (see "The drive migration `0018_application_edit` (R1-22)"). The old
    documents worker cannot write a message row after the migration. Deploy checklist, in this
    order:
    1. Stop the documents worker (the old release).
    2. Run `pnpm --filter @prb/db migrate` outside an application window (central, then each
       drive database).
    3. Start the documents worker of this release.
    4. Deploy the API, then the portal.

    A drive gets an edit window only when a PRB admin publishes a version with
    `editWindow.fields`.

27. **The deployment of R1-117.** The admin group gets the database login `prb_admin`. Do the steps
    in this order. Until step 4, the running release continues with `prb_app`.
    1. Put a new password for `prb_admin` in the secret manager. If the server has a list of
       permitted logins (`pg_hba.conf`, a connection pooler, a connection limit), add `prb_admin`.
    2. Run `cli bootstrap` with `PRB_ADMIN_PASSWORD` on **each** server that holds `prb_central` or a
       drive database. Give the present passwords for the other logins.
    3. Run `pnpm --filter @prb/db migrate`: central `0032_admin_login` and drive
       `0032_admin_drive_login`. It must end with exit code 0 and `applied` for each drive.
       **Do not do step 4 before the central migration is applied:** the old audit functions do not
       know `prb_admin`, so a write with no actor would not be refused. A drive with no new
       migration stays closed for the admin group (only the audit log view reads it). The hold
       routes then answer `404` `drive_not_found` for this drive, with no log line. Run `migrate`
       again until each drive is `applied`.
    4. Deploy the admin group of this release with the URL of `prb_admin` in `CENTRAL_DATABASE_URL`,
       both at the same time. The new release does not start with `prb_app`. The candidate group and
       the worker keep `prb_app`.

    To go back: start the old release of the admin group with the URL of `prb_app`. The migrations
    can stay. On a new server, do the steps of "Run locally" with real passwords; no more step is
    necessary.

28. **The deployment of R1-108 and the record of a draft.** The recorder gets the database login
    `prb_recorder`. Do the steps in this order.
    1. Put a new password for `prb_recorder` in the secret manager. If the server has a list of
       permitted logins, add `prb_recorder` for the server of `prb_central`.
    2. Run `cli bootstrap` with `PRB_RECORDER_PASSWORD` on **each** server that holds `prb_central` or a
       drive database. Give the present passwords for the other logins.
    3. Run `pnpm --filter @prb/db migrate`: central `0038_drive_config_record`. Without step 2 it fails,
       because the role `prb_recorder` does not exist, and changes nothing.
    4. Deploy the admin group and the worker of this release, then the console.
    5. Start the recorder: 1 container in the private network, with `RECORDER_DATABASE_URL`,
       `RECORDER_RESERVED_DRIVE_CODES` and `LOG_LEVEL`. `RECORDER_RESERVED_DRIVE_CODES` must be there. Empty means
       "no reserved code", and the log then has the line `recorder_no_reserved_codes`. Do not give it
       `MIGRATION_DATABASE_URL`. Use a direct connection or a pool in session mode, because the recorder
       holds a lock of the session. It has no port, so check its log and the metric
       `prb.recorder.runs` (see [Telemetry](#telemetry)), and not a health address.

    **A new drive.** Before the first send, an operator makes the drive database with
    `pnpm --filter @prb/db cli create-drive <code>` and `MIGRATION_DATABASE_URL`. Then a super admin sends the
    draft. Do not give the migration login to a service.
    - The state `failed`: repair the cause, then run the same `create-drive` again.
    - The state `creating`: another `create-drive` runs now, or it stopped halfway. When no command runs, see
      entry 6.

    **A request that waits for more than some minutes.** Check that the recorder runs (the metric
    `prb.recorder.runs` increases), then its log: `recorder_fault` (the
    database does not answer or refuses), `recorder_stopped` (wrong login) or `recorder_run_timeout` (a run took
    8 minutes). A super admin can cancel a request that waits and whose version is not recorded. `too_many_attempts`: 5 tries failed. Find
    the cause in the `recorder_fault` lines of this request, repair it, then a super admin sends the draft
    again.

    **The line `drive_alert_refused`** of the worker: the e-mail address of a super admin is not valid.
    Correct the staff address and tell the person about the version; this alert is not sent again.

    To go back: cancel the requests that wait, then stop the recorder. The migration can stay.

29. **The deployment of R1-84, R1-85 and R1-86.** Do entry 28 first: the central
    migration `0038_drive_config_record` comes before `0039_summary_edit_count`, and it needs the login
    `prb_recorder`. The old summary worker refuses the new outbox payload.
    Do these steps in this order:
    1. Stop the worker that runs the summary jobs (the old release).
    2. Run `pnpm --filter @prb/db migrate` (central, then each drive database). The drive file writes
       1 outbox row for each application, and a change of an application waits until the file ends: do
       it outside an application window.
    3. Start the worker of this release. The first copy runs fill the 2 new columns.
    4. Deploy the API, then the portal. The new portal needs `uploads` in the answer of the edit route.

    Until the copy is complete, "My applications" shows no edit link for the old rows. The edit page
    works at each time.

30. **The deployment of R1-131 (official PDF).**
    1. Permit the origin of the console (`CONSOLE_ORIGIN`) in the CORS of the files bucket: `PUT` and
       `GET`, with the headers `content-type` and `x-amz-checksum-sha256` (R1-32).
    2. The console and the admin group of the API need the settings `FILES_S3_*` that the helpdesk uses.
    3. Run `pnpm --filter @prb/db migrate` (central `0040_drive_official_pdf`), then deploy the API, the
       portal and the console. The old API works with the new table.

31. **The deployment of R1-153 (certificate details, preview, draft PDF).** Do it when no drive has an open
    application window.
    1. **The file store.** The CORS rule of the files bucket must permit `PUT` and `GET` from the origins of
       the portal and the console, with the headers `content-type` and `x-amz-checksum-sha256`. This is the rule
       of R1-131; check that `GET` and the portal origin are in it, because the preview now reads with
       `fetch`.
    2. **The rights.** Give the role of the worker `s3:DeleteObject` on `<files bucket>/draft-documents/*`, and
       no other delete right. Add a lifecycle rule for the prefix `draft-documents/`: delete after 2 days,
       also the old versions.
    3. Set `DRAFT_PDF=off` on the candidate group of the API.
    4. Run `pnpm --filter @prb/db migrate` (the drive migration `0043_application_draft_pdf`: 1 new table;
       the old release works with it).
    5. Deploy the worker, the API, the portal and the console.
    6. Set `DRAFT_PDF=fallback` and start the candidate group again. A page of the old portal that is still open
       gets a refusal at the submit; a reload gives the new page.
    7. Only now record and publish a drive version with the new keys. The old release refuses them as
       unknown.

    **Drafts in progress** keep their answers and their drive version. A new version with details is only
    for drafts that start after it (R1-54 will move old drafts). So publish it before the drive opens. With
    `DRAFT_PDF=fallback`, a draft of each version needs the draft PDF.

    **To go back:** set `DRAFT_PDF=off` first, then the old release. The table can stay. A published drive
    version with the new keys does not load in the old release.

32. **The deployment of R1-92 (the re-check reads the applications).**
    1. Publish no corrigendum during the deployment.
    2. Run `pnpm --filter @prb/db migrate` (central `0044_recheck_run`; no change of a drive database).
    3. Deploy the admin group of the API, then the console.
    4. A list that waits for the approval was made with no application. Publish that version again.

    **To go back:** the old release works with the new tables, but it reads no application. Do not publish a
    corrigendum with it. When a run was `running` or `failed`, the old release shows it as an empty list: do
    not approve it there.

33. **The deployment of R1-170 (the read role).** Run `pnpm --filter @prb/db migrate` (central
    `0045_read_role_summary`, drive `0045_read_view_answers`), outside the application window of each
    drive. It makes `v_application` again in each drive and changes no data. Any order with the release
    is correct: no service reads the view.

34. **The deployment of R1-171 (the file records for the read role).** Run `pnpm --filter @prb/db migrate`
    (drive `0046_read_file_records`), outside the application window of each drive. It gives 1 right and
    changes no data. Any order with the release is correct: no service uses the right.

35. **The deployment of R1-172 (the documents of an earlier application).** No migration. Update the API
    first, then the portal. The switch is off: no page changes. To turn it on, do the 3 checks of "The documents of
    an earlier application (R1-172)", put the code of the drive in `REUSE_DOCUMENTS_DRIVES`, and start the candidate
    group again. To go back, remove the code and start the group again; the copied files stay with their
    applications.

36. **PostgreSQL 18.** The CI, the development stack and the test server use PostgreSQL 18, as production will.
    No migration and no change of the software. The development stack starts with an empty database in the
    new volume `postgres18-data`: run `cli bootstrap`, `migrate` and `cli create-drive dev` again. The old
    volume `postgres-data` stays until you delete it. For a server with data, see
    [its runbook](infra/test-server/README.md#move-the-data-from-postgresql-16-to-18).

37. **The deployment of R1-173 (the virus scan of a file).** No migration. Do these steps in this order:

    1. AWS: turn on the scan with tagging, and give the admin group the 2 rights of
       [section 5.6](docs/deployment/aws-production-deployment.md#56-iam-task-roles). A file from before the
       scan has no result: see
       [section 12.2](docs/deployment/aws-production-deployment.md#122-responses).
    2. Put `FILES_SCAN=required` in the settings of the admin group **before** the new release. Without the
       setting, the new admin group does not start, and no staff function works. A server with no scan of
       AWS, as the test server, needs `FILES_SCAN=off`.
    3. Update in the normal order: the API, then the console. Between the 2 steps, the old console shows
       "not available now" for a file that the scan refuses.
    4. Do the test of the scan in
       [section 5.5](docs/deployment/aws-production-deployment.md#55-s3).

    To go back: the old release does not read the scan result, so staff can open each file. Repair the cause
    and release again. If you must go back, first remove `s3:GetObject` on `files/*` from the role of the
    admin group: then no file of a candidate opens for anyone in the console, and the official PDF also does
    not open there. Give the right back after the repaired release. To take away the permission
    `helpdesk.search` is not sufficient: a super admin always has it.

## Source control

- Development: GitHub repository `GhochangFu/prb-portal` (remote `origin`). GitHub protects `main`
  (project owner decision 2026-12-26): each change needs a pull request with the 24 green checks of
  `ci`, for all accounts. The rules are in `docs/process/delivery.md` §4: work on an item branch, open
  a pull request, and merge only on the word of the project owner.
- Copy: GitLab project `eiipl-learnings/eiipl-india/wbprb/prb-portal` (remote `gitlab`). It is
  updated with `git push gitlab main` only when the project owner asks for it.
