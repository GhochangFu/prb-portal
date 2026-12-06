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

| Path                  | Content                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/api`            | NestJS API. One code base, 2 deployment groups: `API_GROUP=candidate` or `admin`.                     |
| `apps/worker`         | BullMQ worker for the queue jobs.                                                                     |
| `apps/portal`         | Next.js candidate portal.                                                                             |
| `apps/console`        | Next.js admin console.                                                                                |
| `packages/config`     | `loadConfig()`: typed and validated settings.                                                         |
| `packages/db`         | `@prb/db`: roles, migrations, drive databases, drive connections, flat views, and the migration tool. |
| `packages/testing`    | `startPostgres()`, `startRedis()` for integration tests.                                              |
| `packages/repo-tests` | Checks of the repository files, the images and the dev stack.                                         |
| `infra/dev`           | Local development stack (Docker Compose).                                                             |

## Commands

| Command                                         | Use                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm install`                                  | Install the dependencies.                                                                                  |
| `pnpm build`                                    | Build all packages and apps.                                                                               |
| `pnpm lint`                                     | ESLint.                                                                                                    |
| `pnpm typecheck`                                | TypeScript checks.                                                                                         |
| `pnpm test`                                     | Unit and integration tests (Docker, or the `TEST_*_URL` below).                                            |
| `pnpm format:check`                             | Check the formatting.                                                                                      |
| `pnpm --filter @prb/db cli bootstrap`           | Make the 4 roles and `prb_central`. Needs a superuser URL.                                                 |
| `pnpm --filter @prb/db migrate`                 | Migrate the central database, then each drive database. Exit code 1 names the failed database (runbook 2). |
| `pnpm --filter @prb/db cli create-drive <code>` | Make a drive database. `--host` and `--port` for another server.                                           |
| `pnpm --filter portal test:e2e`                 | Browser test of the portal (after `pnpm build`). Also `console`.                                           |
| `pnpm --filter @prb/repo-tests test:images`     | Checks of the 4 images (after `docker build`, see `IMAGES`).                                               |
| `pnpm --filter @prb/repo-tests test:dev-stack`  | Starts the dev stack and checks it, then stops it.                                                         |

The 3 `@prb/db` commands need `pnpm build` first. When `migrate` fails on the central database,
the output names no drive. Run `cli bootstrap` on each server that holds a drive
database, before `create-drive --host` on that server (runbook 4).

The integration tests use real PostgreSQL 16 and Redis 7. Without settings, they start containers
with Testcontainers (Docker must run). To use servers that already run, set `TEST_POSTGRES_URL`
and `TEST_REDIS_URL` (the CI does this).

## Run locally

1. Start the development stack: PostgreSQL 16 (port 5432), Redis 7 (6379), S3 storage (SeaweedFS, 9000, buckets `prb-dev` and `prb-audit-dev`) and Mailpit
   (SMTP 1025, web 8025). Each port is on `127.0.0.1` only.

   ```sh
   docker compose -f infra/dev/docker-compose.yml up -d --wait
   ```

2. Copy the settings. `.env.example` has fake values only. Git ignores `.env`.

   ```sh
   cp .env.example .env
   ```

3. Make the roles and the databases. This makes the roles `prb_owner`, `prb_migrator`, `prb_app`
   and `prb_read`, and the databases `prb_central` and `prb_drive_dev`. A developer with an old
   volume runs `docker compose -f infra/dev/docker-compose.yml down --volumes` first.

   ```sh
   pnpm install && pnpm build
   pnpm --filter @prb/db cli bootstrap
   pnpm --filter @prb/db migrate
   pnpm --filter @prb/db cli create-drive dev
   ```

4. Start the API (group `candidate`; set `API_GROUP=admin` for the admin group) and check it.

   ```sh
   pnpm --filter api dev
   curl -s localhost:3000/health
   ```

   Expected: `{"status":"ok","group":"candidate","checks":{"postgres":"up","redis":"up"}}`.

5. Stop the stack: `docker compose -f infra/dev/docker-compose.yml down`.

## Settings

| Variable                                    | Values                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `NODE_ENV`                                  | `development`, `test` or `production`                                     |
| `API_GROUP`                                 | `candidate` or `admin`                                                    |
| `PORT`                                      | 1 to 65535                                                                |
| `CENTRAL_DATABASE_URL`                      | `postgres://` or `postgresql://` URL                                      |
| `REDIS_URL`                                 | `redis://` or `rediss://` (TLS) URL                                       |
| `LOG_LEVEL`                                 | `fatal`, `error`, `warn`, `info` or `debug`                               |
| `DRIVE_POOL_MAX`                            | 1 to 50, default 5. Connections of one API process to one drive database. |
| `MIGRATION_DATABASE_URL`                    | `postgres://` URL of `prb_migrator`. Only the tool of `@prb/db`.          |
| `BOOTSTRAP_DATABASE_URL`                    | Superuser URL. Only `cli bootstrap`.                                      |
| `PRB_MIGRATOR_PASSWORD`, `PRB_APP_PASSWORD` | Passwords for the 2 roles. Only `cli bootstrap`.                          |

`CENTRAL_DATABASE_URL` is the login `prb_app`. Its user and password are also the login of each
drive database.

A bad or missing setting stops the service with exit code 1. The message names the variables and
never shows a value.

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

Each write to a data table as `prb_app` must run inside `withAudit(db, context, fn)`. The function
sets the actor context for the transaction, runs `fn`, and writes one `audit_event` row in the same
transaction. When `prb_app` changes a data table without this context, the trigger refuses the
change. Do not set the `prb.*` settings by hand.

The migration `0002_audit_log.sql` changed during the item. A dev database that was made on this
branch before the merge must be made again (`docker compose ... down --volumes`, then the
commands of "Run locally").

### The jobs

The worker runs the queue `audit`. Each job has 5 attempts. After a failure, BullMQ waits 1 minute
before the second attempt, then 2, 4 and 8 minutes. Times use the zone `Asia/Kolkata`.

| Job                 | When                                           | What it does                                                                                                                |
| ------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `audit-link`        | Every `AUDIT_LINK_INTERVAL_SECONDS`            | Gives each new row its place in the hash chain (`seq`, `prev_hash`, `hash`, `linked_at`).                                   |
| `audit-daily-copy`  | Every day at 01:00 (`0 1 * * *`, Asia/Kolkata) | Copies each closed day to the write-once bucket. Writes one `audit_copy` row for each table and each closed day.            |
| `audit-chain-check` | Every day at 02:00 (`0 2 * * *`, Asia/Kolkata) | Checks the chain and the copies. Writes one `audit_chain_check` row for each database and table entry (also `unavailable`). |

The jobs are idempotent: a second run of the same job does no harm. Two workers make each job one
time, because the job names are fixed.

When the worker stops, it waits for the audit job that runs. If the container stops the process
first, BullMQ runs the job again. This is safe.

The daily copy writes 2 objects for each table and each day, with Object Lock mode `COMPLIANCE`:
`audit/<database>/<table>/YYYY/MM/DD.ndjson` and `YYYY/MM/DD.manifest.json`. One table's copy of
one day must be 512 MiB or less (`MAX_COPY_OBJECT_BYTES`). The chain check reports `copy_mismatch`
for a bigger object.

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
| `TRUST_PROXY_HOPS`                                     | 0 to 10. Default 0. Setting of the API.                                                                                              |

A bad setting stops the worker. The message names the variables and never shows a value.

`TRUST_PROXY_HOPS` must be the exact number of proxies in front of the API. A number that is too
high lets a client choose the IP address that the audit log keeps. A number that is too low keeps
the IP address of a proxy.

### Retention

The retention period of the audit log is open item 3 of the design (section 19). The Board and the
government rules decide it. `AUDIT_RETENTION_DAYS` has no default for this reason. A copy with mode
`COMPLIANCE` cannot be deleted before its date, by any user, also not by the root user of the
store. A value that is too high cannot be undone for the copies that exist. Set the value with
care.

### Log events

The worker writes JSON log lines. A line never holds a URL, a key or a value of a row.

| Event                        | Level | Fields                                              | What it means and what to do                                                                                                                                                                                                 |
| ---------------------------- | ----- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_link_run`             | info  | `linked`, `skipped`, `unavailable`                  | The link job ended. No action.                                                                                                                                                                                               |
| `audit_daily_copy_run`       | info  | `copied`, `alreadyCopied`, `skipped`, `unavailable` | The copy job ended. No action.                                                                                                                                                                                               |
| `audit_chain_check_run`      | info  | `ok`, `broken`, `unavailable`                       | The check job ended. When `broken` is more than 0, look for `audit_chain_broken` or `audit_unlinked_too_old`.                                                                                                                |
| `audit_database_unavailable` | error | `database`, `drive`                                 | A drive database did not answer. The job goes on with the other databases. Check the drive database and the network. The next run does the missing work.                                                                     |
| `audit_store_check_failed`   | error | `reason`                                            | The store check failed, and the copy job stopped before any copy. `reason` is `bucket_not_write_once` or `store_error`. See "Errors".                                                                                        |
| `audit_job_failed`           | error | `job`, `attempt`, `errorName`, `errorCode`          | An attempt of a job failed. There is no message, because a message can hold a URL. BullMQ tries again. When all 5 attempts fail, find the cause with `errorName` and `errorCode` (for example `ECONNREFUSED` or a SQLSTATE). |
| `audit_chain_broken`         | error | `database`, `table`, `seq`, `reason`                | The chain or a copy does not match. Stop all changes to the records of that table. Tell the project owner. See "Reasons of a broken chain".                                                                                  |
| `audit_unlinked_too_old`     | error | `database`, `table`, `id`                           | A row has no link for longer than `AUDIT_UNLINKED_MAX_AGE_MINUTES`. The link job does not run or does not work. Check the worker and the lines `audit_job_failed` and `audit_database_unavailable`.                          |

For `audit_chain_broken`, the field `reason` is one of:

- `hash_mismatch`: a row does not match its hash. A record was changed.
- `prev_hash_mismatch`: a row does not point to the row before it.
- `missing_row`: a row is missing in the chain, or a copy has a row that the table has not.
- `copy_mismatch`: a write-once copy does not match the table, or a copy object is bigger than 512 MiB.
- `trigger_missing`: a data table has no correct audit trigger. The field `triggerTable` names it.

### Errors

The audit jobs throw `AuditJobError` with one of these codes.

- `bucket_not_write_once`: the bucket has no Object Lock. The copy job writes nothing. Use a bucket
  with Object Lock. Then the next run works.
- `copy_object_differs`: an object of the copy already exists in the store, and its bytes are not
  the bytes that the job made. The copy job stops for that table until someone checks it. A person
  must compare the object with the table and find out why they differ. Do not delete the object
  (it cannot be deleted before its date). Tell the project owner.

### Dev stack

The dev stack makes the bucket `prb-audit-dev` with Object Lock. The dev store has no login: it
accepts any keys. The keys of `.env.example` are fake. `pgaudit` (the SQL logs of design section
14.2) comes with R1-33.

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
   - A new view also gets `INSERT`, `UPDATE` and `DELETE` for `prb_app` from the default
     privileges. Revoke them in the same file.
   - No flat view in a file. The tool makes `v_application`.
4. Roles are per server. Run `cli bootstrap` with the same 2 passwords on each server that holds a
   drive database: before `create-drive --host` on that server, and again on each password
   change. A new password for `prb_app` or `prb_migrator`: run `cli bootstrap` with the new values
   on each server, then start the services again with the new URL.
5. The SQL team (R1-33) uses `v_application` through the role `prb_read`.
6. A registry row (`drive_database`) can stay in the state `creating` if a process stops between
   the claim and the final state. To see it, select the rows of `drive_database` where `state` is
   `creating`. There is no tool yet to repair or remove such a row. This is an open point for
   R1-10 and R1-32. Do not change the row by hand without the project owner.
7. `cli bootstrap` sends the 2 passwords as bound parameters of `set_config`; the server builds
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

## Source control

- Development: private GitHub repository `GhochangFu/prb-portal` (remote `origin`). Work goes
  through pull requests. GitHub does not protect `main` (private repository on a free account;
  project owner decision 2026-12-05). The agent rules of `docs/process/delivery.md` §4 are the only
  guard: work on an item branch, open a pull request, never push or force-push to `main`.
- Copy: GitLab project `eiipl-learnings/eiipl-india/wbprb/prb-portal` (remote `gitlab`). It is
  updated with `git push gitlab main` only when the project owner asks for it.
