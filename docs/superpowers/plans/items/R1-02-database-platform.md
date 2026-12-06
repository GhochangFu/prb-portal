# R1-02 Database Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** Build the package `@prb/db` and its command line tool. They make the 4 database roles,
migrate the central database, create a drive database from the standard schema, migrate all drive
databases, give one connection pool for each drive, and keep the flat view `v_application` of each
drive database.

**Architecture:** `@prb/db` is a library in `packages/db`. It has 2 sides:

- The migration side (`bootstrapRoles`, `migrateCentral`, `createDriveDatabase`, `migrateAllDrives`,
  `refreshFlatViews`, `addDriveColumn`) and the command line tool. Only this side uses
  `MIGRATION_DATABASE_URL` (login `prb_migrator`). It runs each schema change with `SET LOCAL ROLE
prb_owner`, so `prb_owner` owns each object.
- The application side (`DriveConnections`). It uses the user and the password of
  `CENTRAL_DATABASE_URL` (login `prb_app`) and the host, the port and the database name of the
  registry table `drive_database`.

The migrations are SQL files in `packages/db/migrations/central/` and
`packages/db/migrations/drive/`. Each database has a history table `schema_migration`. All pending
files of one database run in one transaction.

**Tech Stack:** TypeScript ~6.0 (ES modules, NodeNext), Node.js 24, Kysely (new dependency), `pg`
8, `pg-connection-string`, Zod 4, Vitest 5 with V8 coverage, Testcontainers 12 (PostgreSQL 16),
Turborepo.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §6.1, §6.3, §16 (and §14, §15,
§17 where a test case names them). Test cases:
`docs/superpowers/plans/items/R1-02-database-platform.test-cases.md` (75 cases), with its section
"Owner decisions (2026-12-06)".

**Before you start:** read section "Design conflicts and plan changes" at the end. Conflict 1 (the
ESLint rule and the SQL text of a migration file) needs an answer from the lead agent before Task 3.

---

## Test case → task

| Test case                                   | Task | Test file                                         |
| ------------------------------------------- | ---- | ------------------------------------------------- |
| TC-R1-02-01, TC-R1-02-02                    | 2    | `packages/db/test/roles.test.ts`                  |
| TC-R1-02-03                                 | 1    | `packages/db/test/config.test.ts`                 |
| TC-R1-02-04                                 | 10   | `packages/repo-tests/src/db-boundaries.test.ts`   |
| TC-R1-02-05                                 | 3    | `packages/repo-tests/src/db-files.test.ts`        |
| TC-R1-02-06 to TC-R1-02-14, TC-R1-02-75     | 3    | `packages/db/test/migrate-central.test.ts`        |
| TC-R1-02-15, TC-R1-02-16, TC-R1-02-17       | 4    | `packages/db/test/create-drive.test.ts`           |
| TC-R1-02-18, TC-R1-02-19                    | 1    | `packages/db/test/names.test.ts`                  |
| TC-R1-02-20 to TC-R1-02-24                  | 4    | `packages/db/test/create-drive.test.ts`           |
| TC-R1-02-25                                 | 5    | `packages/db/test/other-server.test.ts`           |
| TC-R1-02-26, TC-R1-02-27                    | 4    | `packages/db/test/create-drive.test.ts`           |
| TC-R1-02-28, TC-R1-02-30 to -32, -34 to -37 | 5    | `packages/db/test/drive-connections.test.ts`      |
| TC-R1-02-29                                 | 5    | `packages/db/test/drive-connections.unit.test.ts` |
| TC-R1-02-33                                 | 5    | `packages/db/test/other-server.test.ts`           |
| TC-R1-02-38, TC-R1-02-40, TC-R1-02-41       | 6    | `packages/db/test/migrate-drives.test.ts`         |
| TC-R1-02-39                                 | 9    | `packages/db/test/cli.test.ts`                    |
| TC-R1-02-42                                 | 9    | `packages/db/test/cli.test.ts`                    |
| TC-R1-02-43                                 | 6    | `packages/db/test/other-server.test.ts`           |
| TC-R1-02-44, TC-R1-02-45                    | 6    | `packages/db/test/migrate-drives.test.ts`         |
| TC-R1-02-46                                 | 8    | `packages/db/test/drive-column.test.ts`           |
| TC-R1-02-47, TC-R1-02-48, TC-R1-02-49       | 6    | `packages/db/test/migrate-drives.test.ts`         |
| TC-R1-02-50                                 | 10   | `apps/api/test/no-migration.test.ts`              |
| TC-R1-02-51 to TC-R1-02-56                  | 4    | `packages/db/test/privileges.test.ts`             |
| TC-R1-02-57                                 | 6    | `packages/db/test/migrate-drives.test.ts`         |
| TC-R1-02-58                                 | 4    | `packages/db/test/privileges.test.ts`             |
| TC-R1-02-59                                 | 7    | `packages/db/test/flat-views.test.ts`             |
| TC-R1-02-60                                 | 3    | `packages/repo-tests/src/db-files.test.ts`        |
| TC-R1-02-61 to TC-R1-02-66                  | 7    | `packages/db/test/flat-views.test.ts`             |
| TC-R1-02-67, TC-R1-02-68                    | 8    | `packages/db/test/drive-column.test.ts`           |
| TC-R1-02-69 to TC-R1-02-74                  | 7    | `packages/db/test/flat-views.test.ts`             |
| TC-R1-02-90                                 | 6    | `packages/db/test/migrate-drives.test.ts`         |

Count for each task: Task 1: 3. Task 2: 2. Task 3: 11. Task 4: 17. Task 5: 11. Task 6: 11.
Task 7: 13. Task 8: 3. Task 9: 2. Task 10: 2. Total: 76 (Task 3 has 12 with TC-R1-02-75). Task 11 and Task 12 have no new test
case. Task 11 keeps TC-R1-01-10, TC-R1-01-38, TC-R1-01-39 and TC-R1-01-45 green.

Each test case has one test (`it` or `it.each`). The name of the test starts with its ID.

## Task order and parallel work

```
Task 1 → Task 2 → Task 3 → Task 4 → Task 5 → Task 6 ─┬→ Task 7 → Task 8 ─┬→ Task 11 → Task 12
                     │                               └→ Task 9 ───────────┘
                     └→ Task 10 (after Task 2; independent of Tasks 3 to 9)
```

- **Task 10** changes only `apps/api/test/` and one new file in `packages/repo-tests/src/`. It can
  run in parallel with Tasks 3 to 9.
- **Task 9** (command line tool) and **Tasks 7 → 8** (flat views, drive column) have no shared
  source file. They can run in parallel after Task 6.
- Tasks 1 to 6 are a chain. Task 8 uses the functions of Task 7.
- Task 1 adds all new dependencies and all workspace links. No later task changes
  `pnpm-lock.yaml`. Thus parallel tasks do not conflict in the lock file.

---

## Global Constraints

From the build plan. Each task must obey them.

- TypeScript, ES modules (`"type": "module"`, NodeNext, relative imports with `.js`). ESLint
  `strictTypeChecked`. No `any`, no `eslint-disable`.
- PostgreSQL. A drive database is a separate database, not a schema (§6.1).
- No dynamic SQL from user input. All values are parameters (§16). The root ESLint rule refuses a
  call `raw(...)`, `query(...)` or `unsafe(...)` whose first argument is not one string literal.
  Rules for this item:
  - A value goes into SQL only as a parameter (a Kysely query builder call, or a `${value}` in a
    Kysely `sql` template).
  - A name (database, column, view column) goes into SQL only through `sql.id(...)`, and only after
    its pattern check in `packages/db/src/names.ts`.
  - A text literal in a DDL statement (PostgreSQL does not accept parameters there) goes through
    `sql.lit(...)`, and only after the same pattern check.
  - No source file builds SQL text with `+` or with a template literal.
- No secret in code, configuration files, tables, logs or test fixtures (§16). Only `.env.example`
  with fake values is in git. An error message never holds a password or a database URL.
- Kysely is the query builder: one instance for each drive database (build plan).
- Tests: Vitest. The integration tests use real PostgreSQL 16 (Testcontainers). No test is skipped.
  Line coverage of `@prb/db` is 80 % or more (`thresholds: { lines: 80 }`).
- TDD (`docs/process/delivery.md` §2 step 4): the `test(red)` commit comes before the code commit
  of the same task.
- Dependencies: `minimumReleaseAge: 10080`. A new version must be older than 7 days.
- Test data is synthetic. No connection to a legacy database.
- Audit (§14): see conflict 2. Permission on each endpoint (§16): this item has no endpoint; see
  conflict 3.

## Review Focus

The build plan names this item in line 2. Task 6 Step 1 holds it as TC-R1-02-90:

> **A migration fails on one drive database out of many.** Expected: the runner stops, names the
> drive, and leaves no drive half-migrated. Each drive migration is one transaction. The runner can
> run again safely. Owner: R1-02 (test `stops and reports the failed drive, rerun completes`).

Other points for the reviewers of this item:

- The 4 owner decisions of 2026-12-06 (test-case file). Decision 1: only the tool uses
  `MIGRATION_DATABASE_URL`. Decision 3: one login `prb_app`. Decision 4: one transaction, no
  exception.
- Review Focus line 4 (Bengali text): only the storage part and the view part (TC-R1-02-24,
  TC-R1-02-63).
- Legacy problems 1, 7 and 10 of `docs/discovery/00-summary.md` §5 (table in the test-case file).

## Values of this plan (exact)

| Name                                 | Value                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Roles                                | `prb_owner` (NOLOGIN), `prb_migrator` (LOGIN, CREATEDB, member of `prb_owner`), `prb_app` (LOGIN), `prb_read` (NOLOGIN)                                                                                                                                                                                                                                                        |
| Central database                     | `prb_central`, owner `prb_owner`, encoding `UTF8`                                                                                                                                                                                                                                                                                                                              |
| Drive code pattern                   | `^[a-z][a-z0-9_]{0,52}$`                                                                                                                                                                                                                                                                                                                                                       |
| Drive database name                  | `prb_drive_<code>` (63 bytes at most)                                                                                                                                                                                                                                                                                                                                          |
| Migration file                       | `<name>.sql`, name pattern `^[0-9]{4}_[a-z0-9_]+$`; the history holds the name without `.sql`                                                                                                                                                                                                                                                                                  |
| Checksum                             | SHA-256 of the file bytes, 64 lower-case hexadecimal characters                                                                                                                                                                                                                                                                                                                |
| View column (JSONB key) pattern      | `^[a-z][a-z0-9_]{0,62}$` (63 characters at most)                                                                                                                                                                                                                                                                                                                               |
| Drive column pattern                 | `^x_[a-z][a-z0-9_]{0,60}$` (63 characters at most)                                                                                                                                                                                                                                                                                                                             |
| Drive column types                   | `integer`, `numeric`, `text`, `date`, `boolean`                                                                                                                                                                                                                                                                                                                                |
| Registry states                      | `creating`, `ready`, `failed`                                                                                                                                                                                                                                                                                                                                                  |
| Lock timeout of a schema change      | `5s` (`SET LOCAL lock_timeout`)                                                                                                                                                                                                                                                                                                                                                |
| Wait for the migration advisory lock | `60s`                                                                                                                                                                                                                                                                                                                                                                          |
| Advisory lock key                    | `pg_advisory_xact_lock(7262, 1)`                                                                                                                                                                                                                                                                                                                                               |
| Connection timeout                   | 5000 ms (`connectionTimeoutMillis`)                                                                                                                                                                                                                                                                                                                                            |
| `DRIVE_POOL_MAX`                     | integer 1 to 50, default 5                                                                                                                                                                                                                                                                                                                                                     |
| Error codes                          | `not_migration_login`, `migration_changed`, `migration_missing`, `migration_order`, `migration_failed`, `invalid_drive_code`, `drive_exists`, `drive_migration_failed`, `drive_not_found`, `drive_not_ready`, `drive_unavailable`, `lock_timeout`, `invalid_view_column`, `view_column_conflict`, `invalid_drive_column`, `drive_column_exists`, `migration_not_transactional` |

## File Structure

```
packages/db/
  package.json  tsconfig.json  tsconfig.build.json  vitest.config.ts  turbo.json
  migrations/central/0001_platform.sql
  migrations/drive/0001_standard_schema.sql
  src/index.ts               public exports
  src/errors.ts              error classes and codes
  src/names.ts               patterns, driveDatabaseName
  src/config.ts              loadMigrationConfig, loadDriveConnectionsConfig
  src/connection.ts          parseConnectionUrl, openDatabase, error mapping
  src/roles.ts               bootstrapRoles
  src/migration-files.ts     loadMigrationFiles
  src/migration-sql.ts       executeMigrationSql (the only file with the ESLint exception)
  src/migration-runner.ts    runMigrations, assertMigrationLogin
  src/migrate-central.ts     migrateCentral
  src/registry.ts            queries on drive_database
  src/create-drive.ts        createDriveDatabase
  src/migrate-drives.ts      migrateAllDrives
  src/flat-views.ts          rebuildFlatView, readFlatViewKeys, refreshFlatViews
  src/drive-column.ts        addDriveColumn
  src/drive-connections.ts   DriveConnections, createDriveConnections
  src/schema.ts              Kysely table types
  src/run-cli.ts             runCli
  src/cli.ts                 entry file of the tool
  test/support/world.ts  folders.ts  schema-description.ts  second-server.ts  sql.ts
  test/*.test.ts
packages/repo-tests/src/db-files.test.ts  db-boundaries.test.ts
apps/api/test/no-migration.test.ts
```

Changed files: `eslint.config.mjs`, `infra/dev/docker-compose.yml`, `.env.example`, `README.md`,
`.github/workflows/ci.yml`, `packages/repo-tests/src/dev-stack.test.ts`,
`packages/repo-tests/package.json`, `apps/api/package.json`, `pnpm-lock.yaml`. Removed file:
`infra/dev/postgres/01-databases.sql`.

## Interfaces from R1-01 (copied from the code on the branch)

```ts
// packages/config/src/index.ts
export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  apiGroup: ApiGroup; // 'candidate' | 'admin'
  port: number;
  centralDatabaseUrl: string;
  redisUrl: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug';
}
export class ConfigError extends Error {
  readonly variables: string[];
  constructor(variables: string[]);
}
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig;

// packages/testing/src/containers.ts
export interface StartedService {
  url: string;
  stop(): Promise<void>;
}
export async function startPostgres(): Promise<StartedService>;
export async function startRedis(): Promise<StartedService>;

// apps/api/src/app.factory.ts
export async function createApp(
  config: AppConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication>;

// apps/api/test/helpers.ts
export function testConfig(
  group: ApiGroup,
  urls: { postgresUrl: string; redisUrl: string },
): AppConfig;
export class LogCapture extends Writable {
  readonly lines: string[];
  get text(): string;
}
```

This item does not change `AppConfig` or `loadConfig`. TC-R1-01-01 compares the result of
`loadConfig` with an exact object, so a new field would break it.

## Public interface of `@prb/db` (all tasks)

```ts
// errors.ts
export type DbErrorCode = /* the 16 codes of the table above */;
export class DbPlatformError extends Error { readonly code: DbErrorCode }
export class MigrationError extends DbPlatformError {
  // code: 'not_migration_login' | 'migration_changed' | 'migration_missing' | 'migration_order'
  //     | 'migration_failed' | 'migration_not_transactional' | 'lock_timeout'
  readonly migration?: string; // the file name without .sql
  readonly sqlState?: string; // for example '22012'
  readonly detail?: string; // the message text of PostgreSQL only
}
export class InvalidDriveCodeError extends DbPlatformError {} // 'invalid_drive_code'
export class DriveExistsError extends DbPlatformError {} // 'drive_exists'
export class DriveCreationError extends DbPlatformError {
  // 'drive_migration_failed'
  readonly migration?: string;
  readonly sqlState?: string;
}
export class DriveNotFoundError extends DbPlatformError {} // 'drive_not_found'
export class DriveNotReadyError extends DbPlatformError {} // 'drive_not_ready'
export class DriveUnavailableError extends DbPlatformError {} // 'drive_unavailable'
export class FlatViewError extends DbPlatformError {} // 'invalid_view_column' | 'view_column_conflict'
export class DriveColumnError extends DbPlatformError {} // 'invalid_drive_column' | 'drive_column_exists'

// names.ts
export function driveDatabaseName(code: string): string;

// config.ts
export interface MigrationConfig { migrationDatabaseUrl: string }
export function loadMigrationConfig(env: NodeJS.ProcessEnv): MigrationConfig;
export interface DriveConnectionsConfig { centralDatabaseUrl: string; drivePoolMax: number }
export function loadDriveConnectionsConfig(env: NodeJS.ProcessEnv): DriveConnectionsConfig;

// roles.ts
export interface RolePasswords { PRB_MIGRATOR_PASSWORD: string; PRB_APP_PASSWORD: string }
export function bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void>;

// migrate-central.ts, create-drive.ts, migrate-drives.ts, flat-views.ts, drive-column.ts
export interface MigrationOptions { url: string; migrationsDir?: string }
export function migrateCentral(options: MigrationOptions): Promise<{ applied: string[] }>;

export interface NewDrive { code: string; host?: string; port?: number }
export interface CreatedDrive {
  code: string;
  databaseName: string;
  state: 'ready';
  schemaVersion: string;
}
export function createDriveDatabase(drive: NewDrive, options: MigrationOptions): Promise<CreatedDrive>;

export interface DriveMigrationResult { code: string; applied: string[] }
export type DriveFailureReason =
  | 'migration_failed' | 'migration_changed' | 'migration_missing' | 'migration_order'
  | 'drive_unavailable' | 'lock_timeout';
export type MigrateAllDrivesResult =
  | { status: 'ok'; drives: DriveMigrationResult[]; skipped: string[] }
  | {
      status: 'failed';
      drives: DriveMigrationResult[]; // the drives that are complete in this run
      failedDrive: string;
      reason: DriveFailureReason;
      migration?: string;
      sqlState?: string;
      detail?: string;
      migrated: string[]; // codes of `drives`
      notStarted: string[];
      skipped: string[]; // rows with state 'creating' or 'failed'
    };
export function migrateAllDrives(options: MigrationOptions): Promise<MigrateAllDrivesResult>;

export function refreshFlatViews(code: string, keys: readonly string[], options: { url: string }): Promise<void>;
export type DriveColumnType = 'integer' | 'numeric' | 'text' | 'date' | 'boolean';
export function addDriveColumn(code: string, name: string, type: string, options: { url: string }): Promise<void>;

// drive-connections.ts
export interface DriveRegistryRow {
  driveCode: string; host: string; port: number; databaseName: string;
  state: 'creating' | 'ready' | 'failed';
}
export interface DriveConnectionsDeps {
  lookup(code: string): Promise<DriveRegistryRow | undefined>;
  create(row: DriveRegistryRow): Promise<Kysely<DriveDatabase>>;
  close?(): Promise<void>;
}
export class DriveConnections {
  constructor(deps: DriveConnectionsDeps);
  get(code: string): Promise<Kysely<DriveDatabase>>;
  destroyAll(): Promise<void>;
}
export function createDriveConnections(config: DriveConnectionsConfig): DriveConnections;

// run-cli.ts
export interface CliIo { out(line: string): void; err(line: string): void }
export function runCli(argv: readonly string[], env: NodeJS.ProcessEnv, io: CliIo): Promise<number>;
```

The test-case file writes `migrateAllDrives()` and `createDriveDatabase({ code })` in short form.
The functions of this plan get the URL and the folder in the `options` object (plan change 6).

**Kysely.** Kysely was not installed when this plan was written, so the planner did not check its
type definitions. After Task 1 Step 3, each implementer reads
`node_modules/kysely/dist/esm/index.d.ts` (and the files it names) before the first use of
`Kysely`, `PostgresDialect`, `sql`, `sql.id`, `sql.lit`, `sql.raw`, `Transaction` and `Driver`.
If a name or a behavior is different from this plan, stop and tell the lead agent. Do not guess.

---

## Task 1: Package `@prb/db`, names, settings, errors

**Depends on:** nothing. **Parallel:** no.

**Files:**

- Create: `packages/db/package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`,
  `turbo.json`
- Create: `packages/db/src/index.ts`, `src/errors.ts`, `src/names.ts`, `src/config.ts`
- Test: `packages/db/test/names.test.ts`, `packages/db/test/config.test.ts`
- Modify: `apps/api/package.json`, `packages/repo-tests/package.json` (dev dependency
  `"@prb/db": "workspace:*"`), `pnpm-lock.yaml`

**Interfaces:**

- Consumes: `ConfigError` from `@prb/config`.
- Produces: `driveDatabaseName`, `loadMigrationConfig`, `loadDriveConnectionsConfig`, the error
  classes; in `names.ts` also `DRIVE_CODE_PATTERN`, `VIEW_COLUMN_PATTERN`, `DRIVE_COLUMN_PATTERN`,
  `MIGRATION_NAME_PATTERN` (the values of the table "Values of this plan").

- [ ] **Step 1: Write the package files (no product code).**
  - `package.json`: copy `packages/config/package.json`. Change: `"name": "@prb/db"`,
    `"files": ["dist", "migrations"]`. Scripts `build`, `lint`, `typecheck`, `test`, `test:ci` are
    the same as in `@prb/config`. Add no `cli` or `migrate` script yet (Task 9).
  - `tsconfig.build.json`: the same as `packages/config/tsconfig.build.json`.
  - `tsconfig.json`: the same as `packages/config/tsconfig.json`, with
    `"include": ["src", "test", "vitest.config.ts"]`.
  - `vitest.config.ts`:

    ```ts
    import { defineConfig } from 'vitest/config';

    export default defineConfig({
      test: {
        include: ['test/**/*.test.ts'],
        // Each test file starts its own PostgreSQL container: the tests make roles and databases
        // with fixed names, so they cannot share the CI service (plan change 4).
        env: { TEST_POSTGRES_URL: '' },
        testTimeout: 60_000,
        hookTimeout: 180_000,
        coverage: {
          provider: 'v8',
          include: ['src/**/*.ts'],
          // cli.ts runs as a child process in its test; V8 coverage does not measure it.
          exclude: ['src/cli.ts'],
          reporter: ['text', 'json-summary', 'lcov'],
          thresholds: { lines: 80 },
        },
      },
    });
    ```

  - `turbo.json` (the tests of Task 9 run `dist/cli.js`, so the tests need the build of this
    package first):

    ```json
    {
      "$schema": "https://turborepo.com/schema.json",
      "extends": ["//"],
      "tasks": {
        "test": {
          "dependsOn": ["^build", "build"],
          "env": ["TEST_POSTGRES_URL", "TEST_REDIS_URL"],
          "outputs": ["coverage/**"]
        },
        "test:ci": {
          "dependsOn": ["^build", "build"],
          "env": ["TEST_POSTGRES_URL", "TEST_REDIS_URL"],
          "outputs": ["coverage/**", "reports/**"]
        }
      }
    }
    ```

  - `src/index.ts`: `export {};` only.

- [ ] **Step 2: Add the dependencies.** Run from the repository root:

  ```sh
  pnpm --filter @prb/db add kysely pg pg-connection-string zod@^4.6.7 @prb/config@workspace:*
  pnpm --filter @prb/db add -D @types/pg @prb/testing@workspace:* @testcontainers/postgresql@^12.2.2
  pnpm --filter api add -D @prb/db@workspace:*
  pnpm --filter @prb/repo-tests add -D @prb/db@workspace:*
  ```

  Use the `pg` and `@types/pg` ranges of `apps/api/package.json` (`^8.23.1`). If pnpm refuses a
  version because it is not 7 days old, pin the newest version that is older than 7 days. Do not
  change `minimumReleaseAge`. Record the Kysely version in the commit message.

- [ ] **Step 3: Check.** Run `pnpm install && pnpm --filter @prb/db build && pnpm --filter @prb/db typecheck`.
      Expected: exit 0. Read the Kysely type definitions (see "Kysely" above). Commit:
      `chore(db): package @prb/db with Kysely`.

- [ ] **Step 4: Write the failing tests.**

  `packages/db/test/names.test.ts`:

  ```ts
  import { describe, expect, it } from 'vitest';
  import { driveDatabaseName, InvalidDriveCodeError } from '../src/index.js';

  describe('driveDatabaseName', () => {
    it('TC-R1-02-18 gives prb_drive_<code> for the first and the last allowed code', () => {
      expect(driveDatabaseName('a')).toBe('prb_drive_a');
      expect(driveDatabaseName('wbp_constable_2026')).toBe('prb_drive_wbp_constable_2026');
      const longest = driveDatabaseName(`a${'b'.repeat(52)}`);
      expect(longest).toBe(`prb_drive_a${'b'.repeat(52)}`);
      expect(longest).toHaveLength(63);
    });

    it.each([
      `a${'b'.repeat(53)}`,
      '',
      'WBP_Constable',
      '1drive',
      'wbp-constable',
      'wbp constable',
      'wbp_constable_2026 ',
      'x; drop database prb_central',
      'x" owner prb_app --',
      'কনস্টেবল_২০২৬',
    ])('TC-R1-02-19 refuses the drive code %j', (code) => {
      let error: unknown;
      try {
        driveDatabaseName(code);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(InvalidDriveCodeError);
      expect((error as InvalidDriveCodeError).code).toBe('invalid_drive_code');
    });
  });
  ```

  `packages/db/test/config.test.ts`:

  ```ts
  import { ConfigError } from '@prb/config';
  import { describe, expect, it } from 'vitest';
  import { loadMigrationConfig } from '../src/index.js';

  const good = 'postgres://prb_migrator:mig-Test-Pw1@localhost:5432/prb_central';
  const base = { NODE_ENV: 'test', LOG_LEVEL: 'info' };

  describe('loadMigrationConfig', () => {
    it('TC-R1-02-03 reads MIGRATION_DATABASE_URL and names it, without a value, when it is bad', () => {
      expect(loadMigrationConfig({ ...base, MIGRATION_DATABASE_URL: good })).toEqual({
        migrationDatabaseUrl: good,
      });
      const bad: NodeJS.ProcessEnv[] = [
        { ...base },
        { ...base, MIGRATION_DATABASE_URL: '' },
        { ...base, MIGRATION_DATABASE_URL: 'mysql://u:mig-Test-Pw1@localhost/prb' },
        { ...base, MIGRATION_DATABASE_URL: 'not-a-url' },
      ];
      for (const env of bad) {
        let error: unknown;
        try {
          loadMigrationConfig(env);
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(ConfigError);
        const e = error as ConfigError;
        expect(e.variables).toEqual(['MIGRATION_DATABASE_URL']);
        for (const text of [e.message, String(e), JSON.stringify(e)]) {
          expect(text).not.toContain('mig-Test-Pw1');
        }
      }
    });
  });
  ```

- [ ] **Step 5: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `driveDatabaseName`,
      `InvalidDriveCodeError` and `loadMigrationConfig` are not exported from `../src/index.js`.
      Commit: `git commit -m "test(red): TC-R1-02-03, TC-R1-02-18, TC-R1-02-19"`.

- [ ] **Step 6: Write the code.**
  - `errors.ts`: the classes of "Public interface". The constructor of each class makes the message
    from the code, the drive code and the migration name only, for example
    `migration_failed: 9002_test_fail (SQLSTATE 22012)`. It never puts a URL, a password or a
    PostgreSQL connection text in the message. No class keeps a `cause`. All fields are `readonly`
    and enumerable, so `JSON.stringify(e)` shows `code`, `migration` and `sqlState`.
  - `names.ts`: the 4 patterns as `RegExp` constants.
    `export function driveDatabaseName(code: string): string`: if `DRIVE_CODE_PATTERN` does not
    match, throw `new InvalidDriveCodeError()`. The message does not repeat the code (the code is
    input from a user). Return `` `prb_drive_${code}` ``.
  - `config.ts`: a Zod schema as in `packages/config/src/index.ts`.
    `loadMigrationConfig(env)`: `MIGRATION_DATABASE_URL` must parse with `URL.canParse`, have the
    protocol `postgres:` or `postgresql:` and a host name that is not empty. If not: `throw new
ConfigError(['MIGRATION_DATABASE_URL'])`. Use only the issue paths, never an issue message.
    `loadDriveConnectionsConfig(env)`: `CENTRAL_DATABASE_URL` with the same check;
    `DRIVE_POOL_MAX` optional, pattern `^[1-9][0-9]?$`, value 1 to 50, default `5`. A bad value
    throws `ConfigError` with the variable names. (TC-R1-02-34 in Task 5 tests this function.)
  - `index.ts`: export the functions, the classes and the types.

- [ ] **Step 7: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS, 12 tests (TC-R1-02-19 has 10 rows).

- [ ] **Step 8: Commit.** `git commit -m "feat(db): drive database names, migration settings, error codes"`

---

## Task 2: `bootstrapRoles` and the test support

**Depends on:** Task 1. **Parallel:** no.

**Files:**

- Create: `packages/db/src/connection.ts`, `packages/db/src/roles.ts`
- Create: `packages/db/test/support/world.ts`, `packages/db/test/support/sql.ts`
- Test: `packages/db/test/roles.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**

- Consumes: `startPostgres()` from `@prb/testing`.
- Produces:
  - `bootstrapRoles(adminUrl: string, passwords: RolePasswords): Promise<void>`;
  - `connection.ts`:
    `interface ConnectionTarget { host: string; port: number; database: string; user: string; password: string; ssl?: pg.ConnectionConfig['ssl'] }`,
    `parseConnectionUrl(url: string): ConnectionTarget` (with `parse` of `pg-connection-string`),
    `openDatabase<T>(target: ConnectionTarget, poolMax: number): Kysely<T>` (a `pg.Pool` with
    `max: poolMax`, `connectionTimeoutMillis: 5000`, and an `'error'` listener that does nothing,
    because an idle client of a stopped server must not stop the process);
  - test support (`test/support/world.ts`):

    ```ts
    export const MIGRATOR_PASSWORD = 'mig-Test-Pw1';
    export const APP_PASSWORD = 'app-Test-Pw2';
    export interface World {
      adminUrl: string; // superuser, database postgres
      host: string;
      port: number;
      migratorUrl: string; // prb_migrator on prb_central
      appUrl: string; // prb_app on prb_central
      urlFor(user: string, password: string, database: string): string;
      admin(database: string): Promise<pg.Client>; // superuser client, the caller ends it
      as(user: string, password: string, database: string): Promise<pg.Client>;
      reset(): Promise<void>; // drop each database prb_*; keep the roles
      stateR(): Promise<void>; // reset() + bootstrapRoles with the 2 test passwords
      stop(): Promise<void>;
    }
    export async function startWorld(): Promise<World>;
    ```

    `startWorld` calls `startPostgres()`. It throws if `process.env.TEST_POSTGRES_URL` is not
    empty. `urlFor` builds the URL with `new URL(...)` and the setters `username`, `password`,
    `pathname` (no string with a password in the source). `reset()` reads the names
    `like 'prb\_%'` from `pg_database` and drops each with a Kysely `sql` template:
    `` sql`drop database ${sql.id(name)} with (force)` `` (helper in `test/support/sql.ts`). The
    test files are linted too, so they obey the SQL rules of "Global Constraints".

- [ ] **Step 1: Write the test support** (`world.ts`, `sql.ts`). It imports `bootstrapRoles` from
      `../../src/index.js`, which does not exist yet.

- [ ] **Step 2: Write the failing tests** in `packages/db/test/roles.test.ts`. One `World` for the
      file (`beforeAll(startWorld)`, `afterAll(stop)`). The tests run in this order.

  ```ts
  it('TC-R1-02-01 makes the 4 roles and the central database on a new server', async () => {
    // Given: a new server. Check first that no project role exists.
    const admin = await world.admin('postgres');
    const before = await admin.query("select rolname from pg_roles where rolname like 'prb\\_%'");
    expect(before.rows).toEqual([]);

    await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
      PRB_APP_PASSWORD: 'app-Test-Pw2',
    });

    const roles = await admin.query(
      `select rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
         from pg_roles where rolname in ('prb_owner','prb_migrator','prb_app','prb_read') order by rolname`,
    );
    expect(roles.rows).toEqual([
      {
        rolname: 'prb_app',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'prb_migrator',
        rolcanlogin: true,
        rolsuper: false,
        rolcreatedb: true,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'prb_owner',
        rolcanlogin: false,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
      {
        rolname: 'prb_read',
        rolcanlogin: false,
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolreplication: false,
        rolbypassrls: false,
      },
    ]);
    const member = await admin.query(
      "select pg_has_role('prb_migrator', 'prb_owner', 'MEMBER') as m",
    );
    expect(member.rows[0].m).toBe(true);
    const db = await admin.query(
      "select pg_get_userbyid(datdba) as owner from pg_database where datname = 'prb_central'",
    );
    expect(db.rows).toEqual([{ owner: 'prb_owner' }]);
    const app = await world.as('prb_app', 'app-Test-Pw2', 'prb_central');
    expect((await app.query('select current_user as u')).rows[0].u).toBe('prb_app');
  });

  it('TC-R1-02-02 runs again, changes the password, and shows no password', async () => {
    // Record stdout, stderr and console of both calls.
    const output: string[] = [];
    // vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write'),
    // vi.spyOn(console, 'log' | 'info' | 'warn' | 'error'): push each argument to `output`.
    const first = await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
      PRB_APP_PASSWORD: 'app-Test-Pw2',
    });
    const second = await bootstrapRoles(world.adminUrl, {
      PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
      PRB_APP_PASSWORD: 'app-Test-Pw3',
    });
    output.push(JSON.stringify(first ?? null), JSON.stringify(second ?? null));

    // exactly 1 row for each of the 4 roles, with the attributes of TC-R1-02-01 (same toEqual)
    // prb_app with 'app-Test-Pw3' connects; with 'app-Test-Pw2' the connect rejects with
    // an error whose `code` is '28P01'
    for (const secret of ['mig-Test-Pw1', 'app-Test-Pw2', 'app-Test-Pw3']) {
      expect(output.join('\n')).not.toContain(secret);
    }
  });
  ```

  Write the 2 comment blocks as real assertions. The test container must check passwords for TCP
  connections (the `postgres` image uses `scram-sha-256` for host connections: keep the default).

- [ ] **Step 3: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `bootstrapRoles` is not
      exported. Commit: `git commit -m "test(red): TC-R1-02-01, TC-R1-02-02"`.

- [ ] **Step 4: Write `connection.ts` and `roles.ts`.** `bootstrapRoles` connects with `adminUrl`
      through `openDatabase(parseConnectionUrl(adminUrl), 1)` and destroys the instance in
      `finally`. It writes nothing to stdout, stderr or a logger, and returns `undefined`. Each
      statement is a Kysely `sql` template with fixed text. Sequence:
  1. If a password is an empty string, throw `new ConfigError([<the variable name>])`.
  2. One `DO` block for each role, for example:

     ```sql
     do $$ begin
       if not exists (select from pg_roles where rolname = 'prb_owner') then
         create role prb_owner nologin;
       end if;
     end $$;
     ```

  3. Set the attributes each time (a second run repairs a changed role):

     ```sql
     alter role prb_owner    nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
     alter role prb_read     nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
     alter role prb_migrator login   nosuperuser createdb   nocreaterole noreplication nobypassrls;
     alter role prb_app      login   nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
     grant prb_owner to prb_migrator;
     ```

  4. The passwords. PostgreSQL accepts no parameter in `ALTER ROLE`. Do not build the statement
     in TypeScript. In one transaction (`db.transaction().execute`):

     ```sql
     set local log_statement = 'none';
     set local log_min_duration_statement = -1;
     select set_config('prb.migrator_password', $1, true);   -- $1 is a parameter
     select set_config('prb.app_password', $2, true);        -- $2 is a parameter
     do $$ begin
       execute format('alter role prb_migrator password %L', current_setting('prb.migrator_password'));
       execute format('alter role prb_app password %L', current_setting('prb.app_password'));
     end $$;
     ```

     In the Kysely template, the 2 passwords are `${...}` values, so they are parameters. The 2
     settings are local to the transaction.

  5. The central database (outside a transaction): if `pg_database` has no row `prb_central`, run
     `create database prb_central owner prb_owner encoding 'UTF8' template template0`. If this
     fails with SQLSTATE `42P04` (a parallel call made it), continue.
  6. `revoke all on database prb_central from public;`
     `grant connect on database prb_central to prb_app;`
  7. Catch each error of steps 2 to 6 and throw a new `Error` whose message is
     `bootstrap_failed (SQLSTATE <code or 'none'>)`. Do not copy the message of the driver.

  Export `bootstrapRoles` and `RolePasswords` from `index.ts`. Do not export `connection.ts`.

- [ ] **Step 5: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint`. Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "feat(db): bootstrapRoles makes the 4 least-privilege roles and prb_central"`

---

## Task 3: Migration runner and `migrateCentral`

**Depends on:** Task 2. **Parallel:** Task 10 can run at the same time.

**Blocked by:** the answer to conflict 1 (see the end). The steps below use proposal A.

**Files:**

- Create: `packages/db/migrations/central/0001_platform.sql`
- Create: `packages/db/src/migration-files.ts`, `src/migration-sql.ts`, `src/migration-runner.ts`,
  `src/migrate-central.ts`, `src/schema.ts`
- Create: `packages/db/test/support/folders.ts`
- Test: `packages/db/test/migrate-central.test.ts`, `packages/repo-tests/src/db-files.test.ts`
- Modify: `eslint.config.mjs`, `packages/db/src/index.ts`, `packages/db/test/support/world.ts`

**Interfaces:**

- Consumes: `openDatabase`, `parseConnectionUrl` (Task 2); `MigrationError` (Task 1).
- Produces:
  - `migrateCentral(options: MigrationOptions): Promise<{ applied: string[] }>`;
  - `migration-files.ts`:
    `interface MigrationFile { readonly name: string; readonly checksum: string; readonly sql: string }`,
    `loadMigrationFiles(dir: string): Promise<MigrationFile[]>` (sorted by `name` with `<`, not
    with `localeCompare`), `CENTRAL_MIGRATIONS_DIR`, `DRIVE_MIGRATIONS_DIR`
    (`fileURLToPath(new URL('../migrations/central/', import.meta.url))`; the same relative path
    works from `src/` and from `dist/`);
  - `migration-sql.ts`:
    `executeMigrationSql(trx: Transaction<unknown>, file: MigrationFile): Promise<void>`;
  - `migration-runner.ts`:

    ```ts
    export async function assertMigrationLogin(db: Kysely<unknown>): Promise<void>;
    export interface RunHooks {
      // Runs in the transaction, after the lock and before the first file.
      before?(trx: Transaction<unknown>): Promise<void>;
      // Runs in the transaction, after the last file.
      after?(trx: Transaction<unknown>): Promise<void>;
    }
    export async function runMigrations(
      db: Kysely<unknown>,
      files: readonly MigrationFile[],
      hooks?: RunHooks,
    ): Promise<{ applied: string[] }>;
    // Also used by Tasks 7 and 8: lock + role + lock timeout, then fn, in one transaction.
    export async function inSchemaChange<T>(
      db: Kysely<unknown>,
      fn: (trx: Transaction<unknown>) => Promise<T>,
    ): Promise<T>;
    ```

  - test support: `World.stateC(): Promise<void>` (`stateR()` + `migrateCentral({ url: migratorUrl })`);
    `folders.ts`:
    `testFolder(kind: 'central' | 'drive', extra: Record<string, string>, edit?: { name: string; change(sql: string): string }): Promise<string>`.
    It copies the real folder to a new directory under `os.tmpdir()`, writes each
    `extra[name]` to `<name>.sql`, applies `edit`, and returns the path.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/migrate-central.test.ts`. One
      `World` for the file. Each test starts with `await world.stateR()` or `await world.stateC()`.
      A helper `history(client)` returns `select name, checksum, applied_by, applied_at from
schema_migration order by name`. A helper `tables(client)` returns the table names of schema
      `public`.
  - `TC-R1-02-06 applies the central files and records the login`: state `R`. Assert first that
    `tables` is `[]`. `const r = await migrateCentral({ url: world.migratorUrl })`.
    `expect(r).toEqual({ applied: <names of migrations/central/*.sql without .sql, sorted> })`
    (the test reads the folder). For each file: 1 history row with `checksum` equal to
    `createHash('sha256').update(<file bytes>).digest('hex')`, `checksum` matches `/^[0-9a-f]{64}$/`,
    `applied_by` is `'prb_migrator'`. `tables` contains `'drive_database'`. The query
    `select c.relname, pg_get_userbyid(c.relowner) as owner from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','v','S')`
    gives 1 row or more, and each `owner` is `'prb_owner'`.
  - `TC-R1-02-07 a second run applies nothing and changes no history row`: state `C`. Record
    `history`. `expect(await migrateCentral({ url })).toEqual({ applied: [] })`. `history` is
    `toEqual` the record (also `applied_at`).
  - `TC-R1-02-08 applies a new file`: state `C`. `dir = testFolder('central', { '9001_test_probe':
'create table t_probe (id int)' })`. Result `toEqual({ applied: ['9001_test_probe'] })`. Table
    `t_probe` exists with owner `prb_owner`. `history` has 1 more row, and its name is
    `'9001_test_probe'`.
  - `TC-R1-02-09 refuses a changed applied file`: state `C`. `dir = testFolder('central',
{ '9001_test_probe': ... }, { name: '0001_platform', change: (s) => s.replace('-- ', '--  ') })`
    (1 more space in the first comment; assert in the test that the text changed). The call rejects
    with `MigrationError`, `code: 'migration_changed'`, `migration: '0001_platform'`. `t_probe`
    does not exist. `history` is equal to the record.
  - `TC-R1-02-10 refuses a history row without a file`: state `C`. As superuser:
    `set role prb_owner`, then insert `('0099_removed', <'a' 64 times>)` into `schema_migration`.
    The call rejects with `code: 'migration_missing'`, `migration: '0099_removed'`. The row count
    of `history` does not change.
  - `TC-R1-02-11 refuses a new file that sorts before an applied file`: state `C`. Apply
    `testFolder('central', { '9001_test_probe': ... })`. Then call with
    `testFolder('central', { '9001_test_probe': ..., '9000_test_late': 'create table t_late (id int)' })`.
    It rejects with `code: 'migration_order'`, `migration: '9000_test_late'`. No new history row.
    `t_late` does not exist. (The second folder must hold `9001_test_probe` too, or the error would
    be `migration_missing`.)
  - `TC-R1-02-12 rolls back all files of the run when one fails, and shows no secret`: state `C`.
    `dir` with `9001_test_probe` and `9002_test_fail` (`select 1/0`). Catch `e`:
    `MigrationError`, `code: 'migration_failed'`, `migration: '9002_test_fail'`,
    `sqlState: '22012'`. `t_probe` does not exist. No history row for the 2 names. Each of
    `e.message`, `String(e)`, `JSON.stringify(e)` does not contain `'mig-Test-Pw1'` and does not
    contain `'postgres://'`. Then a folder without `9002_test_fail`: result
    `toEqual({ applied: ['9001_test_probe'] })`.
  - `TC-R1-02-13 2 runners at the same time apply each file 1 time`: state `C`. `dir` with
    `9001_test_probe` and `9003_test_probe2` (`create table t_probe2 (id int)`).
    `const [a, b] = await Promise.all([migrateCentral({ url, migrationsDir: dir }), migrateCentral({ url, migrationsDir: dir })])`.
    `[...a.applied, ...b.applied].sort()` is `toEqual(['9001_test_probe', '9003_test_probe2'])`.
    `history` has exactly 1 row for each of the 2 names.
  - `TC-R1-02-14 refuses the application login`: state `R`.
    `migrateCentral({ url: world.appUrl })` rejects with `MigrationError`,
    `code: 'not_migration_login'`. `tables` is `[]`.
  - `TC-R1-02-75 refuses a migration file that controls the transaction`: state `C`. `it.each`
    over 4 test folders, each with the real files plus one extra file `9003_test_tx` that contains
    one of: `commit;`, `-- note\nBEGIN;`, `rollback;`,
    `create index concurrently i_probe on schema_migration (name);`. `migrateCentral` rejects with
    `MigrationError`, `code: 'migration_not_transactional'`, `migration: '9003_test_tx'`. No new
    history row. `select to_regclass('i_probe')` is `null`.

- [ ] **Step 2: Write the failing tests** in `packages/repo-tests/src/db-files.test.ts`.
  - `TC-R1-02-05 no password and no URL with a password in the db sources and migrations`: list
    all files under `packages/db/migrations/` and all files under `packages/db/src/` whose name
    does not end with `.test.ts`. `expect(migrationFiles.length).toBeGreaterThan(0)` and
    `expect(sourceFiles.length).toBeGreaterThan(0)`. For each file: the text does not match
    `/password\s+'/i` and does not match `/:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/`.
    (`format('alter role ... password %L', ...)` of Task 2 does not match: `%L` follows, not `'`.)
  - `TC-R1-02-60 the db package passes the SQL lint rule with no disable comment`:
    1. No file under `packages/db/src`, `packages/db/test` and `packages/db/migrations` contains
       the text `eslint-disable`.
    2. `const eslint = new ESLint({ cwd: repoRoot })`.
       `const results = await eslint.lintFiles(['packages/db/src', 'packages/db/test'])`.
       `expect(results.length).toBeGreaterThan(5)`. The sum of `errorCount` is `0`.
    3. For each file under `packages/db/src` and `packages/db/test`:
       `await eslint.calculateConfigForFile(path)` has the rule `no-restricted-syntax` with
       severity `2` (or `'error'`), except exactly 1 file: `packages/db/src/migration-sql.ts`.
       `expect(exempt).toEqual(['packages/db/src/migration-sql.ts'])`.
    4. The text of `packages/db/src/migration-sql.ts` has exactly 1 match of `/\.raw\(/` and no
       match of `/\.query\(|\.unsafe\(/`, and has 30 lines at most.

    Give this test `{ timeout: 180_000 }` (the lint uses type information).

- [ ] **Step 3: Run** `pnpm --filter @prb/db test` and
      `pnpm turbo run test --filter=@prb/repo-tests`. Expected: FAIL. `migrateCentral` is not
      exported; `packages/db/migrations` does not exist; `migration-sql.ts` does not exist.
      Commit: `git commit -m "test(red): TC-R1-02-05 to TC-R1-02-14, TC-R1-02-60, TC-R1-02-75"`.

- [ ] **Step 4: Write `migrations/central/0001_platform.sql`.**

  ```sql
  -- Central database: platform tables (design 6.1). Item R1-02.
  -- The drive list. It holds where each drive database is. It holds no user name and no
  -- password (design 16): the logins come from the settings.
  create table drive_database (
    drive_code     text        not null,
    host           text        not null,
    port           integer     not null,
    database_name  text        not null,
    state          text        not null,
    schema_version text,
    created_at     timestamptz not null default now(),
    constraint drive_database_pkey primary key (drive_code),
    constraint drive_database_code_check check (drive_code ~ '^[a-z][a-z0-9_]{0,52}$'),
    constraint drive_database_name_check check (database_name = 'prb_drive_' || drive_code),
    constraint drive_database_host_check check (host ~ '^[A-Za-z0-9._:-]{1,253}$'),
    constraint drive_database_port_check check (port between 1 and 65535),
    constraint drive_database_state_check check (state in ('creating', 'ready', 'failed'))
  );

  -- The application login reads the drive list. Only the migration login changes it.
  grant select on drive_database to prb_app;

  -- Each table and sequence that a later migration makes: data changes only for prb_app.
  alter default privileges for role prb_owner in schema public
    grant select, insert, update, delete on tables to prb_app;
  alter default privileges for role prb_owner in schema public
    grant usage, select on sequences to prb_app;
  ```

  The file must start with a comment line (`-- `): TC-R1-02-09 changes it. Git stores the file
  with LF (`.gitattributes`: `* text=auto eol=lf`), so the checksum is the same on each machine.
  Never change this file after the merge.

- [ ] **Step 5: Write the code.**
  - `migration-files.ts`: read the directory. Use only files whose name matches
    `^[0-9]{4}_[a-z0-9_]+\.sql$`. Any other file in the folder: throw
    `new MigrationError('migration_failed', ...)` with the file name as `migration` (a wrong name
    must not be skipped without a message). `checksum` = SHA-256 of the bytes (`node:crypto`).
  - `migration-sql.ts` (the only file with the ESLint exception; keep it below 30 lines):

    ```ts
    // The only place that runs SQL text that is not a string literal (design §16). The text is a
    // migration file of this repository, never input from a user. The runner checked its SHA-256.
    import { sql, type Transaction } from 'kysely';
    import type { MigrationFile } from './migration-files.js';

    export async function executeMigrationSql(
      trx: Transaction<unknown>,
      file: MigrationFile,
    ): Promise<void> {
      await sql.raw(file.sql).execute(trx);
    }
    ```

    A file has more than 1 statement. `pg` uses the simple query protocol when the parameter list
    is empty (`pg/lib/query.js`, `requiresPreparation`), and that protocol accepts more than 1
    statement. TC-R1-02-06 shows it, because `0001_platform.sql` has 4 statements.

  - `eslint.config.mjs`: add this block after the block that sets `no-restricted-syntax`:

    ```js
    {
      // The migration runner runs the SQL text of a migration file of this repository (not input
      // from a user). This is the only file without the rule. TC-R1-02-60 checks that.
      files: ['packages/db/src/migration-sql.ts'],
      rules: { 'no-restricted-syntax': 'off' },
    },
    ```

  - `migration-runner.ts`:
    - `assertMigrationLogin(db)`: run
      `select pg_has_role(session_user, 'prb_owner', 'MEMBER') as ok`. If `ok` is not `true`, throw
      `new MigrationError('not_migration_login')`. If the connection fails with SQLSTATE `28P01`,
      `28000` or `42501`, throw the same error. Call it before any other statement.
    - `inSchemaChange(db, fn)`: `db.transaction().execute(async (trx) => { ... })` with, in this
      order: `set local lock_timeout = '60s'`; `select pg_advisory_xact_lock(7262, 1)`;
      `set local role prb_owner`; `set local lock_timeout = '5s'`; `return fn(trx)`.
      Map an error with SQLSTATE `55P03` to `new MigrationError('lock_timeout', ...)`.
    - `runMigrations(db, files, hooks)`: inside `inSchemaChange`:
      1. Make the history table and remove each grant on it:

         ```sql
         create table if not exists schema_migration (
           name       text        not null,
           checksum   text        not null,
           applied_by text        not null default session_user,
           applied_at timestamptz not null default now(),
           constraint schema_migration_pkey primary key (name),
           constraint schema_migration_checksum_check check (checksum ~ '^[0-9a-f]{64}$')
         );
         revoke all on schema_migration from public, prb_app, prb_read;
         ```

      2. Read the history rows, ordered by `name`.
      3. For each history row, in order: no file with that name → throw `migration_missing` with
         `migration` = the row name. A file with another checksum → throw `migration_changed` with
         `migration` = the row name.
      4. A file whose SQL text (without `--` and `/* */` comments, any case) has a statement
         `begin`, `start transaction`, `commit`, `end`, `rollback`, `savepoint` or the word
         `concurrently`: throw `migration_not_transactional` with `migration` = the file name,
         before the transaction runs any file (owner decision 4; TC-R1-02-75).
         4b. `pending` = the files with no history row. If a pending name is `<` the largest history
         name: throw `migration_order` with `migration` = the first such name.
      5. If `pending` is empty: return `{ applied: [] }`. Do not call the hooks.
      6. `await hooks?.before?.(trx)`. For each pending file, in order:
         `executeMigrationSql(trx, file)`, then
         `insert into schema_migration (name, checksum) values (${file.name}, ${file.checksum})`.
         An error of a file: throw `new MigrationError('migration_failed', { migration: file.name,
sqlState, detail })` (or `lock_timeout` for `55P03`). `detail` is the `message` field of the
         PostgreSQL error only. Then `await hooks?.after?.(trx)`.
      7. Return `{ applied: pending.map((f) => f.name) }`.

      A thrown error rolls back the transaction: the history table of a first run, each file and
      each history row (owner decision 4; TC-R1-02-12).

  - `migrate-central.ts`: `loadMigrationFiles(options.migrationsDir ?? CENTRAL_MIGRATIONS_DIR)`
    first (no connection for a bad folder), then `openDatabase(parseConnectionUrl(options.url), 1)`,
    `assertMigrationLogin`, `runMigrations`, and `db.destroy()` in `finally`.
  - `schema.ts`: `interface CentralDatabase { drive_database: DriveDatabaseTable; schema_migration: SchemaMigrationTable }`
    with the columns of Step 4 and of the history table.
  - `world.ts`: add `stateC()`. `index.ts`: export `migrateCentral`, `MigrationOptions`.

- [ ] **Step 6: Run** `pnpm --filter @prb/db test && pnpm lint && pnpm turbo run test --filter=@prb/repo-tests`.
      Expected: PASS. TC-R1-01-41 (`eslint-rules.test.ts`) must still pass: the new block names one
      file of `packages/db` only.

- [ ] **Step 7: Commit.** `git commit -m "feat(db): migration runner with history, checksums and one transaction; central migrations"`

---

## Task 4: `createDriveDatabase`, the standard schema and the permissions

**Depends on:** Task 3. **Parallel:** no.

**Files:**

- Create: `packages/db/migrations/drive/0001_standard_schema.sql`
- Create: `packages/db/src/registry.ts`, `src/create-drive.ts`, `src/flat-views.ts`
- Create: `packages/db/test/support/schema-description.ts`
- Test: `packages/db/test/create-drive.test.ts`, `packages/db/test/privileges.test.ts`
- Modify: `packages/db/src/schema.ts`, `src/index.ts`, `test/support/world.ts`

**Interfaces:**

- Consumes: `runMigrations`, `assertMigrationLogin`, `loadMigrationFiles`, `DRIVE_MIGRATIONS_DIR`,
  `openDatabase`, `parseConnectionUrl`, `driveDatabaseName`.
- Produces:
  - `createDriveDatabase(drive: NewDrive, options: MigrationOptions): Promise<CreatedDrive>`.
    In this task, the database is always on the server of `options.url`. Task 5 adds `host` and
    `port` with TC-R1-02-25;
  - `flat-views.ts`:
    `rebuildFlatView(trx: Transaction<unknown>, keys: readonly string[]): Promise<void>` and
    `driveHooks(): RunHooks`;
  - `registry.ts`: `claimDrive`, `setDriveState`, `setSchemaVersion`, `listDrives`, `findDrive`
    (Kysely queries on `drive_database`; values are parameters);
  - `schema.ts`: `interface DriveDatabase { application: ApplicationTable; drive_column: DriveColumnTable; schema_migration: SchemaMigrationTable }`;
  - test support: `World.drives(...codes: string[]): Promise<void>` (state `C`, then
    `createDriveDatabase` for each code, in the given order);
    `describeSchema(client: pg.Client): Promise<string>`: one sorted JSON text of schema `public`:
    tables; columns (name, `format_type`, nullable, default, generated); constraints
    (`conname`, `pg_get_constraintdef`); indexes (`pg_get_indexdef`); views with
    `pg_get_viewdef`; and `name` and `checksum` of each `schema_migration` row.

- [ ] **Step 1: Write the failing tests** in `packages/db/test/create-drive.test.ts`. One `World`
      for the file. `opts = { url: world.migratorUrl }`.
  - `TC-R1-02-15 creates a drive database from the standard schema`: state `C`.
    `expect(await createDriveDatabase({ code: 'wbp_constable_2026' }, opts)).toEqual({ code: 'wbp_constable_2026', databaseName: 'prb_drive_wbp_constable_2026', state: 'ready', schemaVersion: <last name in migrations/drive> })`.
    `pg_database`: owner `prb_owner`, `pg_encoding_to_char(encoding)` = `'UTF8'`.
    `drive_database`: exactly 1 row; `drive_code`, `host` = `world.host`, `port` = `world.port`,
    `state` `'ready'`, the same `schema_version`. The drive database: 1 history row for each file
    of `migrations/drive`, each with `applied_by` `'prb_migrator'`. The columns of `v_application`
    (from `information_schema.columns`, in `ordinal_position` order) are `toEqual` the columns of
    `application` without `'extra_fields'`.
    `select has_database_privilege('prb_app', 'prb_drive_wbp_constable_2026', 'CONNECT')` is `true`.
  - `TC-R1-02-16 the application table has the typed columns and extra_fields`: `drives('drive_a')`.
    Read `column_name, data_type, udt_name, is_nullable, column_default, numeric_precision,
numeric_scale` and assert each of: `application_no` (text, NO), `name` (text, NO), `dob` (date),
    `gender`, `caste`, `domicile_state`, `post`, `education_level`, `payment_state` (text),
    `is_ex_serviceman`, `is_civic_volunteer`, `is_home_guard`, `is_msp`, `is_sports` (boolean),
    `post_preferences` (`ARRAY`, `udt_name` `_text`), `fee` (numeric, 10, 2), `extra_fields`
    (jsonb, NO, default `'{}'::jsonb`). As `prb_app`:
    `insert into application (application_no, name) values ('A-0001', 'Rahim Sk') returning extra_fields`
    gives `{}`. The same `application_no` again rejects with `code` `'23505'`.
    `insert ... values ('A-0002', 'X', '[1]'::jsonb)` rejects with `code` `'23514'`.
  - `TC-R1-02-17 2 drive databases have the same schema`: `drives('drive_a', 'drive_b')`.
    `expect(await describeSchema(a)).toBe(await describeSchema(b))`, and the text contains
    `'application'` and `'v_application'`.
  - `TC-R1-02-20 refuses a drive code with SQL in it and changes nothing`: state `C`. Record
    `select datname from pg_database order by 1`. Each of
    `createDriveDatabase({ code: 'x; drop database prb_central' }, opts)` and
    `createDriveDatabase({ code: 'x" owner prb_app --' }, opts)` rejects with
    `InvalidDriveCodeError`, `code: 'invalid_drive_code'`. `pg_database` is equal to the record.
    `drive_database` has 0 rows.
  - `TC-R1-02-21 refuses a drive that exists and keeps its data`: `drives('drive_a')`; as `prb_app`
    insert `A-0001`; record the history of `drive_a`. The call rejects with `DriveExistsError`,
    `code: 'drive_exists'`. `application` still has `A-0001`. The history is equal. `drive_database`
    has exactly 1 row for `drive_a`.
  - `TC-R1-02-22 2 requests at the same time make 1 drive`: state `C`.
    `Promise.allSettled` of 2 calls with `code: 'drive_x'`. Exactly 1 is `fulfilled` with
    `value.state === 'ready'`. The other is `rejected` with `reason.code === 'drive_exists'`.
    `pg_database` has exactly 1 row `prb_drive_drive_x`. `drive_database` has exactly 1 row for
    `drive_x`, with `state` `'ready'`.
  - `TC-R1-02-23 a failed creation leaves an empty database, and a retry completes it`:
    `drives('drive_a')`. `dir = testFolder('drive', { '9101_test_fail': 'select 1/0' })`.
    `createDriveDatabase({ code: 'drive_f' }, { ...opts, migrationsDir: dir })` rejects with
    `DriveCreationError`, `code: 'drive_migration_failed'`, `migration: '9101_test_fail'`. The row
    of `drive_f` has `state` `'failed'`. In `prb_drive_drive_f`: schema `public` has no table (so
    no `schema_migration` table and no row). Then `createDriveDatabase({ code: 'drive_f' }, opts)`
    resolves with `state: 'ready'`. `pg_database` has exactly 1 row `prb_drive_drive_f`.
    `describeSchema(drive_f)` is equal to `describeSchema(drive_a)`.
  - `TC-R1-02-24 keeps Bengali text and spelling variants without change`: `drives('drive_a')`.
    As `prb_app`, insert 4 rows with parameters: names `'রহিম শেখ'`, `'শেখ রহমান'`,
    `'Sk.  Rahaman '`, `'Shaikh Rahman'`; the first row has `extra_fields`
    `{"father_name": "করিম শেখ"}`. `pg_encoding_to_char(encoding)` of `prb_drive_drive_a` is
    `'UTF8'`. For each row: the read `name` is `toBe` the inserted `name`, and
    `[...read].map((c) => c.codePointAt(0))` is `toEqual` the same list of the inserted value. The
    read `extra_fields.father_name` is `'করিম শেখ'`.
    `select count(*)::int as n from application where name = $1` with `'রহিম শেখ'` gives `1`.
  - `TC-R1-02-26 refuses the application login`: state `C`; record `pg_database`.
    `createDriveDatabase({ code: 'drive_p' }, { url: world.appUrl })` rejects with
    `code: 'not_migration_login'`. `pg_database` is equal. No `drive_database` row for `drive_p`.
  - `TC-R1-02-27 the drive list has no column for a user or a password`: state `C`. The column
    names of `drive_database`, sorted, are `toEqual(['created_at', 'database_name', 'drive_code',
'host', 'port', 'schema_version', 'state'])`. As `prb_migrator`:
    `insert into drive_database (drive_code, host, port, database_name, state) values ('y', 'h', 5432, $1, 'ready')`
    with `'Server=x;User Id=sa;Password=p'` rejects with `code` `'23514'`; with
    `'postgres://u:p@h/prb_drive_y'` it rejects with `code` `'23514'`.

- [ ] **Step 2: Write the failing tests** in `packages/db/test/privileges.test.ts`. One `World`;
      `beforeAll`: `drives('drive_a')`. A helper `sqlState(promise)` returns the `code` of the
      rejection, and fails the test if the promise resolves.
  - `TC-R1-02-51 prb_app and prb_read are members of no other project role`:
    `pg_has_role('prb_app', r, 'MEMBER')` is `false` for `r` in `prb_owner`, `prb_migrator`,
    `prb_read`. `pg_has_role('prb_read', r, 'MEMBER')` is `false` for `prb_owner`, `prb_migrator`,
    `prb_app`. The `pg_roles` row of `prb_app` is `toEqual` the object of TC-R1-02-01.
  - `TC-R1-02-52 prb_app cannot become the owner or the migration login`: session as `prb_app` on
    `prb_drive_drive_a`. `set role prb_owner` → `'42501'`. `set role prb_migrator` → `'42501'`.
  - `TC-R1-02-53 prb_owner owns each object`: in `prb_central` and in `prb_drive_drive_a`:
    the database owner is `prb_owner`; each schema that is not `pg_%` and not `information_schema`
    has the owner `prb_owner` or `pg_database_owner`; each `pg_class` row of schema `public` with
    `relkind in ('r','v','S')` has the owner `prb_owner` (and there is 1 row or more); each
    `pg_proc` row of schema `public` has the owner `prb_owner`. No owner is `prb_app`, `prb_read`
    or `prb_migrator`.
  - `TC-R1-02-54 prb_app can insert, select, update and delete an application`: `rowCount` is `1`
    for the insert of `A-0001`, the select, the update of `payment_state` to `'paid'`, and the
    delete.
  - `TC-R1-02-55 prb_app cannot change the schema`: as `prb_app`. In `prb_drive_drive_a`, each in
    its own transaction: `create table t (x int)`, `create schema s`,
    `alter table application add column y int`, `create index i on application (name)`,
    `drop table application`, `truncate application`, `drop view v_application`,
    `create database x`, `create role x`. In `prb_central`:
    `alter table drive_database add column y int`, `drop table drive_database`. Each gives
    `'42501'`. (`create database` cannot run in a transaction block: run it with no `begin`.)
    Then `grant select on application to public` resolves (PostgreSQL gives a warning only), and
    `select has_table_privilege('public', 'application', 'SELECT')` is `false`.
  - `TC-R1-02-56 prb_app cannot read or change the migration history`: record the history of both
    databases as superuser. As `prb_app`, on each database:
    `insert into schema_migration (name, checksum) values ('x', 'x')`,
    `update schema_migration set checksum = 'x'`, `delete from schema_migration`,
    `truncate schema_migration`. Each gives `'42501'`. The history is equal to the record.
  - `TC-R1-02-58 a login without grants cannot connect`: as superuser:
    `create role prb_probe login password 'probe-Test-Pw4'`. A connection as `prb_probe` to
    `prb_drive_drive_a` rejects with `code` `'42501'`. The same for `prb_central`.

- [ ] **Step 3: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `createDriveDatabase` is not
      exported, and `World.drives` fails. Commit:
      `git commit -m "test(red): TC-R1-02-15 to -17, -20 to -24, -26, -27, -51 to -56, -58"`.

- [ ] **Step 4: Write `migrations/drive/0001_standard_schema.sql`.**

  ```sql
  -- Drive database: the standard schema (design 6.1, 6.3). Item R1-02.
  -- R1-14 and later items add the other form columns with new migration files.

  -- The record of each column that one drive added (addDriveColumn). Read only for prb_app.
  create table drive_column (
    column_name text        not null,
    data_type   text        not null,
    added_by    text        not null default session_user,
    added_at    timestamptz not null default now(),
    constraint drive_column_pkey primary key (column_name),
    constraint drive_column_name_check check (column_name ~ '^x_[a-z][a-z0-9_]{0,60}$'),
    constraint drive_column_type_check
      check (data_type in ('integer', 'numeric', 'text', 'date', 'boolean'))
  );
  grant select on drive_column to prb_app;

  -- Each table and sequence that comes after this line: data changes only for prb_app.
  alter default privileges for role prb_owner in schema public
    grant select, insert, update, delete on tables to prb_app;
  alter default privileges for role prb_owner in schema public
    grant usage, select on sequences to prb_app;

  -- Typed columns: each field of a filter, a join, the merit list, the selection, an admit card
  -- or a report. extra_fields: fields of this drive for display or print only.
  create table application (
    id                 bigint        generated always as identity,
    application_no     text          not null,
    name               text          not null,
    dob                date,
    gender             text,
    caste              text,
    is_ex_serviceman   boolean       not null default false,
    is_civic_volunteer boolean       not null default false,
    is_home_guard      boolean       not null default false,
    is_msp             boolean       not null default false,
    is_sports          boolean       not null default false,
    domicile_state     text,
    post               text,
    post_preferences   text[],
    education_level    text,
    fee                numeric(10,2),
    payment_state      text,
    extra_fields       jsonb         not null default '{}'::jsonb,
    constraint application_pkey primary key (id),
    constraint application_application_no_key unique (application_no),
    constraint application_extra_fields_check check (jsonb_typeof(extra_fields) = 'object')
  );
  ```

  The flat view is not in a migration file. The runner makes it (Step 5), so that it can drop the
  view before the files and make it again after them (TC-R1-02-74 in Task 7).

- [ ] **Step 5: Write the code.**
  - `flat-views.ts`:
    - `rebuildFlatView(trx, keys)`:
      1. `drop view if exists v_application`.
      2. Read the columns of `application` from `information_schema.columns`
         (`table_schema = 'public'`), in `ordinal_position` order. Remove `extra_fields`.
      3. Run `create view v_application as select <columns>, <key columns> from application`.
         Build the list with `sql.join`. A table column is `sql.id(column)`. A key column is
         `` sql`(extra_fields ->> ${sql.lit(key)}) as ${sql.id(key)}` ``. Each key must match
         `VIEW_COLUMN_PATTERN` here too (throw `FlatViewError('invalid_view_column')` if not),
         because `sql.lit` puts the text into the statement.
      4. `revoke all on v_application from prb_app` (the default privileges gave data changes).
         `grant select on v_application to prb_app, prb_read`.
    - `driveHooks()`: in this task `{ after: (trx) => rebuildFlatView(trx, []) }`. Task 7 changes
      it so that it keeps the keys.

    `runMigrations` calls the hooks only when a file is pending. A new drive database always has
    pending files, so it always gets the view.

  - `registry.ts` (all on the central database, as the migration login, values as parameters):
    - `claimDrive(db, row)`:
      `insert into drive_database (drive_code, host, port, database_name, state) values (..., 'creating') on conflict (drive_code) do update set state = 'creating', host = excluded.host, port = excluded.port where drive_database.state = 'failed' returning drive_code`.
      Return `true` if 1 row comes back. The unique key makes 2 requests at the same time safe
      (TC-R1-02-22): exactly 1 gets the row.
    - `setDriveState(db, code, state, schemaVersion?)`, `setSchemaVersion(db, code, name)`,
      `listDrives(db)` (ordered by `drive_code`), `findDrive(db, code)`.
  - `create-drive.ts`, `createDriveDatabase(drive, options)`:
    1. `const databaseName = driveDatabaseName(drive.code)` (throws `invalid_drive_code` before any
       connection).
    2. `loadMigrationFiles(options.migrationsDir ?? DRIVE_MIGRATIONS_DIR)`.
    3. Open the central database with `options.url` (pool of 1). `assertMigrationLogin`.
    4. `claimDrive`. If it returns `false`: throw `new DriveExistsError()`.
    5. From here, any error sets the row to `failed` (`setDriveState`) before the throw.
    6. On the central connection: if `pg_database` has no row `databaseName`, run
       `` sql`create database ${sql.id(databaseName)} owner prb_owner encoding 'UTF8' template template0` ``.
       If the row exists (a retry after a failure), open it and check that schema `public` has no
       table. If it has a table: throw `new DriveExistsError()`.
    7. `` sql`revoke all on database ${sql.id(databaseName)} from public` `` and
       `` sql`grant connect on database ${sql.id(databaseName)} to prb_app` ``.
    8. Open the drive database: the target of `options.url` with `database: databaseName`.
       `runMigrations(driveDb, files, driveHooks())`. A `MigrationError` here: throw
       `new DriveCreationError({ migration, sqlState })` (code `drive_migration_failed`).
    9. `setDriveState(central, code, 'ready', <name of the last file>)`. Return
       `{ code, databaseName, state: 'ready', schemaVersion }`.
    10. Destroy both Kysely instances in `finally`.
  - `schema.ts`: add `ApplicationTable` (the columns of Step 4; `id` is `Generated<string>`;
    `extra_fields` is `ColumnType<Record<string, unknown>, Record<string, unknown> | undefined, Record<string, unknown>>`
    or the form that the Kysely types need), `DriveColumnTable`, `DriveDatabase`.
  - `world.ts`: add `drives(...)`. `index.ts`: export `createDriveDatabase`, `NewDrive`,
    `CreatedDrive`, `DriveDatabase`.

- [ ] **Step 6: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS.

- [ ] **Step 7: Commit.** `git commit -m "feat(db): drive database creation from the standard schema, with least-privilege grants"`

---

## Task 5: `DriveConnections` and a drive on another server

**Depends on:** Task 4. **Parallel:** no (Task 6 needs the `host` option of this task).

**Files:**

- Create: `packages/db/src/drive-connections.ts`
- Create: `packages/db/test/support/second-server.ts`
- Test: `packages/db/test/drive-connections.unit.test.ts`,
  `packages/db/test/drive-connections.test.ts`, `packages/db/test/other-server.test.ts`
- Modify: `packages/db/src/create-drive.ts`, `src/connection.ts`, `src/index.ts`

**Interfaces:**

- Consumes: `loadDriveConnectionsConfig` (Task 1), `openDatabase`, `parseConnectionUrl`,
  `driveDatabaseName`, `findDrive`.
- Produces: `DriveConnections`, `createDriveConnections`, `DriveRegistryRow`,
  `DriveConnectionsDeps`; `createDriveDatabase` accepts `drive.host` and `drive.port`;
  `connection.ts`: `isUnavailable(error: unknown): boolean`;
  test support:

  ```ts
  export interface SecondServer {
    adminUrl: string;
    host: string;
    port: number; // a fixed host port, so it is the same after stop() and start()
    stop(): Promise<void>; // docker stop: the container stays
    start(): Promise<void>; // docker start, then wait until `select 1` works
    remove(): Promise<void>;
  }
  export async function startSecondServer(): Promise<SecondServer>;
  ```

  `startSecondServer` finds a free port (`net.createServer().listen(0)`), then starts
  `new PostgreSqlContainer('postgres:16-alpine').withExposedPorts({ container: 5432, host: port })`.
  `stop` and `start` run `docker stop -t 0 <id>` and `docker start <id>` with `execFile`
  (`container.getId()`). Check these Testcontainers names in
  `node_modules/testcontainers/build/test-container.d.ts` first.

- [ ] **Step 1: Write the failing tests.**

  `drive-connections.unit.test.ts`:

  ```ts
  it('TC-R1-02-29 makes one instance for a drive when 2 requests come at the same time', async () => {
    let calls = 0;
    const instance = {} as Kysely<DriveDatabase>;
    const connections = new DriveConnections({
      lookup: (code) =>
        Promise.resolve(
          code === 'drive_a'
            ? {
                driveCode: 'drive_a',
                host: 'h',
                port: 5432,
                databaseName: 'prb_drive_drive_a',
                state: 'ready',
              }
            : undefined,
        ),
      create: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 50));
        return instance;
      },
    });
    const [a, b] = await Promise.all([connections.get('drive_a'), connections.get('drive_a')]);
    const c = await connections.get('drive_a');
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(calls).toBe(1);
  });
  ```

  `drive-connections.test.ts`. One `World`. A helper
  `connect(env?: Record<string, string>) = createDriveConnections(loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl, ...env }))`.
  Each test calls `destroyAll()` in `finally`. A helper `activity(datname)` reads
  `select count(*)::int as n from pg_stat_activity where datname = $1 and usename = 'prb_app'` as
  superuser.
  - `TC-R1-02-28 each drive gets its own database`: `drives('drive_a', 'drive_b')`.
    `(await c.get('drive_a')).insertInto('application').values({ application_no: 'A-0001', name: 'A' })`,
    the same for `B-0001` on `drive_b`. `selectFrom('application').select('application_no')`
    through `drive_a` gives exactly `['A-0001']`, through `drive_b` exactly `['B-0001']`.
  - `TC-R1-02-30 refuses an unknown drive and a drive code with SQL in it`: `drives('drive_a')`.
    `get('no_such_drive')` rejects with `DriveNotFoundError`, `code: 'drive_not_found'`.
    `get('x; drop table application')` rejects with `code: 'invalid_drive_code'`.
    `pg_stat_activity` has 0 rows with `datname = 'prb_drive_no_such_drive'`. `drive_a` still has
    the table `application`.
  - `TC-R1-02-31 refuses a drive that is not ready`: state `C`. As superuser with
    `set role prb_owner`, insert the rows `drive_c1` (`creating`) and `drive_f1` (`failed`) with
    the host and the port of the world. Each `get` rejects with `code: 'drive_not_ready'`.
    `pg_stat_activity` has 0 rows for `prb_drive_drive_c1` and `prb_drive_drive_f1`.
  - `TC-R1-02-32 the drive connection uses the login of the setting`: `drives('drive_a')`.
    ``sql<{ current_user: string; session_user: string }>`select current_user, session_user`.execute(await c.get('drive_a'))``
    gives the row `{ current_user: 'prb_app', session_user: 'prb_app' }`.
  - `TC-R1-02-34 a drive pool has DRIVE_POOL_MAX connections at most`: `drives('drive_a')`.
    `c = connect({ DRIVE_POOL_MAX: '2' })`. Start 5 times
    ``sql`select pg_sleep(0.3)`.execute(db)`` at the same time. Until `Promise.all` resolves, read
    `activity('prb_drive_drive_a')` every 50 ms and keep the largest value. All 5 resolve. The
    largest value is `>= 1` and `<= 2`. Also in this test:
    `loadDriveConnectionsConfig({ CENTRAL_DATABASE_URL: world.appUrl }).drivePoolMax` is `5`, and
    `DRIVE_POOL_MAX` `'0'`, `'51'` and `'x'` each throw `ConfigError` with `variables`
    `['DRIVE_POOL_MAX']`.
  - `TC-R1-02-35 destroyAll closes each connection`: `drives('drive_a', 'drive_b')`. Run 1 query on
    each. `await c.destroyAll()`. Wait 2 s. `activity` is `0` for both databases.
  - `TC-R1-02-36 a new drive is usable with no restart`: state `C`. `c = connect()` first. Then
    `createDriveDatabase({ code: 'drive_new' }, opts)`. Then
    `(await c.get('drive_new')).selectFrom('application').select((eb) => eb.fn.countAll<string>().as('n'))`
    gives `n` = `'0'` (or `0`).
  - `TC-R1-02-37 values with SQL text in them stay values`: `drives('drive_a')`. Insert through
    `get('drive_a')`: `application_no: 'A-0009'`, `name: "Rahim'); drop table application; --"`,
    `extra_fields: { note: "'; delete from application; --" }`. Read the row: `name` and
    `extra_fields` are `toEqual` the inserted values. The table `application` exists and has 1 row
    `A-0009`.

  `other-server.test.ts`. One `World` (`S1`) and one `SecondServer` (`S2`) for the file.
  `beforeEach`: `world.stateC()`, `S2.start()` if it is stopped, drop each `prb_%` database of
  `S2`, `bootstrapRoles(S2.adminUrl, <the 2 test passwords>)`.
  - `TC-R1-02-25 a large drive can be on its own server`:
    `createDriveDatabase({ code: 'drive_big', host: S2.host, port: S2.port }, opts)`. Then
    `(await c.get('drive_big')).insertInto('application').values({ application_no: 'BIG-0001', name: 'B' })`.
    `pg_database` of `S2` has `prb_drive_drive_big`; `pg_database` of `S1` does not. The
    `drive_database` row has `host` = `S2.host` and `port` = `S2.port`. A superuser query on
    `prb_drive_drive_big` of `S2` finds `BIG-0001`.
  - `TC-R1-02-33 a drive on a stopped server fails fast and does not stop another drive`:
    `drive_a` on `S1`, `drive_big` on `S2`. Run 1 query through each. `await S2.stop()`.
    `const started = Date.now()`. `Promise.allSettled` of `select count(*)` through
    `get('drive_big')` and through `get('drive_a')` (the `get` call is inside each promise). The
    first is `rejected`; `reason` is a `DriveUnavailableError` with `code: 'drive_unavailable'`;
    `Date.now() - started < 6000`; `reason.message`, `String(reason)` and `JSON.stringify(reason)`
    do not contain `'app-Test-Pw2'`. The second is `fulfilled` with the count `0`.

- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `DriveConnections` and
      `createDriveConnections` are not exported; `createDriveDatabase` ignores `host`. Commit:
      `git commit -m "test(red): TC-R1-02-25, TC-R1-02-28 to TC-R1-02-37"`.

- [ ] **Step 3: Write the code.**
  - `connection.ts`, `isUnavailable(error)`: `true` for the Node.js codes `ECONNREFUSED`,
    `ECONNRESET`, `ETIMEDOUT`, `EHOSTUNREACH`, `ENOTFOUND`, `EPIPE`; for a SQLSTATE that starts
    with `08`; for `57P01`, `57P02`, `57P03`; and for the `pg` messages that start with
    `Connection terminated` or `timeout exceeded when trying to connect`.
  - `create-drive.ts`: `host = drive.host ?? <host of options.url>`,
    `port = drive.port ?? <port of options.url>`. The registry row gets these values. Steps 6 to 8
    of Task 4 run on that server: the user, the password and the TLS settings of `options.url`,
    with the database `prb_central` of that server for step 6 and 7 (`bootstrapRoles` makes
    `prb_central` on each server) and `databaseName` for step 8. Build each target as an object
    (`{ ...parseConnectionUrl(options.url), host, port, database }`), never as URL text. A
    connection error (`isUnavailable`) → row `failed`, throw `new DriveUnavailableError()`.
  - `drive-connections.ts`:
    - `class DriveConnections`: a `Map<string, Promise<Kysely<DriveDatabase>>>`.
      `get(code)`: `driveDatabaseName(code)` first (throws `invalid_drive_code`). If the map has
      the code, return its promise. If not: put a promise in the map **before** the first `await`,
      so that 2 calls at the same time share it. The promise does `deps.lookup(code)`; no row →
      `DriveNotFoundError`; `state !== 'ready'` → `DriveNotReadyError`; then `deps.create(row)`.
      If the promise rejects, remove it from the map (an unknown drive can exist later:
      TC-R1-02-36).
      `destroyAll()`: take all promises, clear the map, `destroy()` each instance that resolved,
      then `deps.close?.()`.
    - `createDriveConnections(config)`: the real `deps`. `lookup` uses a central Kysely instance
      (`openDatabase(parseConnectionUrl(config.centralDatabaseUrl), 2)`) and `findDrive`. `create`
      builds `{ ...parseConnectionUrl(config.centralDatabaseUrl), host: row.host, port: row.port, database: row.databaseName }`
      and a Kysely instance with pool size `config.drivePoolMax` and a guarded dialect. `close`
      destroys the central instance.
    - The guarded dialect: a `Dialect` that gives the adapter, the introspector and the query
      compiler of `PostgresDialect`, and a `Driver` that wraps `PostgresDriver`. The wrapper
      catches the errors of `acquireConnection`, `beginTransaction`, `commitTransaction`,
      `rollbackTransaction` and of `executeQuery` and `streamQuery` of the connection. If
      `isUnavailable(e)`: throw `new DriveUnavailableError()` (the message has the code only). Any
      other error goes on without change. Read the `Driver` and `DatabaseConnection` interfaces in
      the installed Kysely types and wrap each method that they have.
  - `index.ts`: export `DriveConnections`, `createDriveConnections`, the 2 `Deps` types.

- [ ] **Step 4: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "feat(db): one connection pool for each drive database, drives on another server"`

---

## Task 6: `migrateAllDrives`

**Depends on:** Task 5. **Parallel:** no.

**Files:**

- Create: `packages/db/src/migrate-drives.ts`
- Test: `packages/db/test/migrate-drives.test.ts`; add TC-R1-02-43 to
  `packages/db/test/other-server.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**

- Consumes: `runMigrations`, `assertMigrationLogin`, `driveHooks`, `listDrives`,
  `setSchemaVersion`, `loadMigrationFiles`, `DRIVE_MIGRATIONS_DIR`, `isUnavailable`.
- Produces: `migrateAllDrives(options: MigrationOptions): Promise<MigrateAllDrivesResult>`.

- [ ] **Step 1: Write the failing tests** in `migrate-drives.test.ts`. One `World`.
      `opts(dir) = { url: world.migratorUrl, migrationsDir: dir }`.
      `PROBE = { '9201_test_add_probe': 'alter table application add column probe text' }`.
      Helpers: `hasColumn(code, column)`, `driveHistory(code)`, `schemaVersion(code)`.
  - **`TC-R1-02-90 stops and reports the failed drive, rerun completes`** (build plan Review Focus
    line 2: "A migration fails on one drive database out of many. Expected: the runner stops,
    names the drive, and leaves no drive half-migrated. Each drive migration is one transaction.
    The runner can run again safely."). `drives('drive_a', 'drive_b', 'drive_c')`.
    `dir = testFolder('drive', { ...PROBE, '9202_test_add_probe_index': 'create index application_probe_idx on application (probe)' })`.
    In `drive_b` only, as superuser with `set role prb_owner`:
    `create table x_block (v int); create index application_probe_idx on x_block (v);`.
    Record the history and the `schema_version` of each drive.

    ```ts
    const first = await migrateAllDrives(opts(dir));
    expect(first).toMatchObject({
      status: 'failed',
      failedDrive: 'drive_b',
      migration: '9202_test_add_probe_index',
      reason: 'migration_failed',
      sqlState: '42P07',
      migrated: ['drive_a'],
      notStarted: ['drive_c'],
    });
    ```

    `drive_a`: column `probe`, the index `application_probe_idx` (`pg_indexes`), and exactly the 2
    new history rows. `drive_b`: no column `probe`; history equal to the record. `drive_c`: no
    column `probe`; history equal. `schemaVersion('drive_b')` and `schemaVersion('drive_c')` are
    equal to the record. Then `drop table x_block` in `drive_b`.

    ```ts
    const second = await migrateAllDrives(opts(dir));
    expect(second).toMatchObject({
      status: 'ok',
      drives: [
        { code: 'drive_a', applied: [] },
        { code: 'drive_b', applied: ['9201_test_add_probe', '9202_test_add_probe_index'] },
        { code: 'drive_c', applied: ['9201_test_add_probe', '9202_test_add_probe_index'] },
      ],
    });
    ```

    `describeSchema` of the 3 drives: all equal.

  - `TC-R1-02-38 applies a new file to each drive, in the order of the drive code`: 3 drives, `dir`
    with `PROBE`. Result `toEqual({ status: 'ok', drives: [{ code: 'drive_a', applied: ['9201_test_add_probe'] }, { code: 'drive_b', applied: ['9201_test_add_probe'] }, { code: 'drive_c', applied: ['9201_test_add_probe'] }], skipped: [] })`.
    Each drive has the column `probe` and exactly 1 history row `9201_test_add_probe`. Each
    `schema_version` is `'9201_test_add_probe'`.
  - `TC-R1-02-40 a second run applies nothing`: after the steps of TC-R1-02-38, record the history
    of the 3 drives. The second result has `status: 'ok'` and `applied: []` for each of the 3
    drives. The history is equal to the record.
  - `TC-R1-02-41 skips a drive that is not ready`: `drives('drive_a', 'drive_c')`, plus the rows
    `drive_c1` (`creating`) and `drive_f1` (`failed`) as in TC-R1-02-31. Result:
    `status: 'ok'`, `drives.map((d) => d.code)` `toEqual(['drive_a', 'drive_c'])`,
    `skipped` `toEqual(['drive_c1', 'drive_f1'])`.
  - `TC-R1-02-44 2 runners at the same time apply each file 1 time`: 3 drives, `PROBE`.
    `const [x, y] = await Promise.all([migrateAllDrives(opts(dir)), migrateAllDrives(opts(dir))])`.
    `x.status` and `y.status` are `'ok'`. For each drive: the 2 `applied` lists together are
    `toEqual(['9201_test_add_probe'])`. Each drive has exactly 1 history row with that name.
  - `TC-R1-02-45 gives up after the lock timeout and does not block the application`:
    `drives('drive_a')`; insert `A-0001`. A `prb_app` client: `begin`, then
    `update application set payment_state = payment_state where application_no = 'A-0001'` (no
    commit). `const started = Date.now()`. Result `toMatchObject({ status: 'failed', failedDrive: 'drive_a', reason: 'lock_timeout' })`.
    `Date.now() - started < 15000`. `hasColumn('drive_a', 'probe')` is `false`. The view
    `v_application` still exists. `commit` on the `prb_app` client resolves. The second call has
    `status: 'ok'`, and `drive_a` has the column `probe`.
  - `TC-R1-02-47 refuses a changed drive file before any change`: 3 drives.
    `dir = testFolder('drive', PROBE, { name: '0001_standard_schema', change: (s) => s.replace('-- ', '--  ') })`.
    Result `toMatchObject({ status: 'failed', failedDrive: 'drive_a', reason: 'migration_changed', migration: '0001_standard_schema', migrated: [], notStarted: ['drive_b', 'drive_c'] })`.
    No drive has the column `probe`.
  - `TC-R1-02-48 a new drive has the same schema as a migrated drive`: after the steps of
    TC-R1-02-38: `createDriveDatabase({ code: 'drive_d' }, opts(dir))`.
    `describeSchema(drive_d)` is equal to `describeSchema(drive_a)`.
  - `TC-R1-02-49 refuses the application login before it connects to a drive`:
    `drives('drive_a', 'drive_b')`. `migrateAllDrives({ url: world.appUrl, migrationsDir: dir })`
    rejects with `code: 'not_migration_login'`. No drive has the column `probe`.
  - `TC-R1-02-57 prb_app gets data changes only on a table that a later file adds`:
    `drives('drive_a')`.
    `dir = testFolder('drive', { '9204_test_new_table': 'create table t_new (id int generated always as identity, v text)' })`.
    After `migrateAllDrives`: as `prb_app`, `insert into t_new (v) values ('x') returning id`
    gives `1`, and a select gives the row. `has_table_privilege('prb_app', 't_new', p)` is `true`
    for `SELECT`, `INSERT`, `UPDATE`, `DELETE` and `false` for `TRUNCATE`, `REFERENCES`,
    `TRIGGER`. `has_table_privilege('prb_read', 't_new', p)` is `false` for all 7.

  In `other-server.test.ts`:
  - `TC-R1-02-43 stops at a drive whose server does not answer, and a rerun completes`: `drive_a`
    on `S1`, `drive_big` on `S2`, `drive_c` on `S1`. `dir` with `PROBE`. `await S2.stop()`.
    First result `toMatchObject({ status: 'failed', failedDrive: 'drive_big', reason: 'drive_unavailable', migrated: ['drive_a'], notStarted: ['drive_c'] })`.
    `drive_c` has no column `probe`. `await S2.start()`. Second result: `status: 'ok'`;
    `drive_a` has `applied: []`; `drive_big` and `drive_c` have
    `applied: ['9201_test_add_probe']`.

- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `migrateAllDrives` is not
      exported. Commit:
      `git commit -m "test(red): TC-R1-02-38, -40, -41, -43, -44, -45, -47, -48, -49, -57, -90"`.

- [ ] **Step 3: Write `migrate-drives.ts`.**
  1. `loadMigrationFiles(options.migrationsDir ?? DRIVE_MIGRATIONS_DIR)`.
  2. Open the central database with `options.url`. `assertMigrationLogin` (a throw here comes
     before any drive connection: TC-R1-02-49).
  3. `listDrives` (ordered by `drive_code`). `ready` rows are the work list. The codes of the other
     rows are `skipped`.
  4. For each `ready` row, in order, and one at a time (no parallel work):
     - open the drive database: `{ ...parseConnectionUrl(options.url), host: row.host, port: row.port, database: row.databaseName }`,
       pool of 1;
     - `assertMigrationLogin`, then `runMigrations(driveDb, files, driveHooks())`;
     - on success: `setSchemaVersion(central, code, <name of the last file>)` (also when
       `applied` is empty: this repairs a version that an earlier stopped run did not write), and
       add `{ code, applied }` to `drives`;
     - on an error: stop the loop. `reason` is the `code` of a `MigrationError`, or
       `'drive_unavailable'` when `isUnavailable(e)`. Return
       `{ status: 'failed', drives, failedDrive: code, reason, migration, sqlState, detail, migrated: drives.map((d) => d.code), notStarted: <the ready codes after this one>, skipped }`.
       Leave out `migration`, `sqlState` and `detail` when they have no value
       (`exactOptionalPropertyTypes`). An error that is not one of these 2 kinds is thrown;
     - destroy the drive instance in `finally`.
  5. Return `{ status: 'ok', drives, skipped }`. Destroy the central instance in `finally`.

  Each drive gets one transaction for all its pending files (`runMigrations`). Thus a drive is
  complete or not changed.

- [ ] **Step 4: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "feat(db): migrations to all drive databases, stop at the first failed drive, safe rerun"`

---

## Task 7: Flat views

**Depends on:** Task 6. **Parallel:** Task 9 can run at the same time.

**Files:**

- Modify: `packages/db/src/flat-views.ts`, `src/index.ts`
- Test: `packages/db/test/flat-views.test.ts`

**Interfaces:**

- Consumes: `inSchemaChange`, `assertMigrationLogin`, `findDrive`, `rebuildFlatView`,
  `VIEW_COLUMN_PATTERN`.
- Produces:
  - `refreshFlatViews(code: string, keys: readonly string[], options: { url: string }): Promise<void>`;
  - `readFlatViewKeys(trx: Transaction<unknown>): Promise<string[]>`;
  - `openDriveForSchemaChange(code: string, url: string): Promise<{ drive: Kysely<unknown>; close(): Promise<void> }>`
    (Task 8 uses it);
  - `driveHooks()` keeps the keys.

- [ ] **Step 1: Write the failing tests** in `flat-views.test.ts`. One `World`.
      `v = { url: world.migratorUrl }`. Helpers: `viewColumns(code)` (name and `data_type`, in
      `ordinal_position` order); `tableColumns(code)`; `sqlUser(code)`: as superuser,
      `create role sql_user_1 login password 'sql-Test-Pw5' in role prb_read` (if it does not
      exist) and `grant connect on database prb_drive_<code> to sql_user_1` (fixed text for
      `drive_a`), then a client as `sql_user_1`; `view61()`: `drives('drive_a')`, insert `A-0001`
      (`name` `'Rahim Sk'`, `extra_fields` `{"father_occupation": "Farmer", "prev_attempts": 2}`),
      `refreshFlatViews('drive_a', ['father_occupation', 'prev_attempts'], v)`.
  - `TC-R1-02-61 shows JSONB keys as normal columns`: `view61()`.
    `select application_no, name, father_occupation, prev_attempts from v_application where father_occupation = 'Farmer'`
    gives exactly `[{ application_no: 'A-0001', name: 'Rahim Sk', father_occupation: 'Farmer', prev_attempts: '2' }]`.
    `viewColumns` names are `toEqual([...tableColumns without 'extra_fields', 'father_occupation', 'prev_attempts'])`,
    and the 2 last have `data_type` `'text'`.
  - `TC-R1-02-62 a key that a row does not have gives NULL`: `view61()`; insert `A-0002` (`{}`),
    `A-0003` (`{"father_occupation": null}`), `A-0004` (`{"father_occupation": {"a": 1}}`).
    `select application_no, father_occupation from v_application where application_no in ('A-0002','A-0003','A-0004') order by application_no`
    gives `null`, `null`, `'{"a": 1}'`.
  - `TC-R1-02-63 the view keeps Bengali text and spaces`: `drives('drive_a')`,
    `refreshFlatViews('drive_a', ['father_name'], v)`. Insert `B-0001` (`name` `'রহিম শেখ'`,
    `{"father_name": "করিম শেখ"}`) and `B-0002` (`name` `'Sk.  Rahaman '`,
    `{"father_name": "Sk.  Karim"}`). `select name, father_name from v_application` for the 2 rows:
    each value is `toBe` the inserted value, and its list of code points is `toEqual`.
  - `TC-R1-02-64 accepts a key of 63 characters`: `key = 'k' + 'a'.repeat(62)`. Insert a row with
    `extra_fields` `{ [key]: 'long' }`. `refreshFlatViews('drive_a', [key], v)`. `viewColumns`
    has a column with exactly that name. A select of that column through a Kysely `sql` template
    with `sql.id(key)` gives `'long'`.
  - `TC-R1-02-65 refuses a bad or a taken column name and changes nothing`: `view61()`; record
    `viewColumns`. For each of `['Father Occupation']`, `['father-occupation']`, `['পিতার_নাম']`,
    `['x"; drop table application; --']`, `['']`, `['k' + 'a'.repeat(63)]`, `['a', 'a']`: the call
    rejects with `FlatViewError`, `code: 'invalid_view_column'`. For `['name']` and
    `['application_no']`: `code: 'view_column_conflict'`. After each call: `viewColumns` is equal
    to the record, and the table `application` exists.
  - `TC-R1-02-66 a refresh changes one drive only`: `drives('drive_a', 'drive_b')`; record
    `viewColumns('drive_b')`. `refreshFlatViews('drive_a', ['father_occupation'], v)`.
    `viewColumns('drive_a')` has `father_occupation`. `viewColumns('drive_b')` is equal to the
    record.
  - `TC-R1-02-69 a stored generated column with the name of a key is not a conflict`: `view61()`
    data without the refresh (`drives('drive_a')` and the row `A-0001`).
    `dir = testFolder('drive', { '9205_test_gen_father_occupation': "alter table application add column father_occupation text generated always as (extra_fields ->> 'father_occupation') stored; create index application_father_occupation_idx on application (father_occupation);" })`.
    `migrateAllDrives` with `dir`: `status: 'ok'`.
    `refreshFlatViews('drive_a', ['father_occupation'], v)` resolves. `viewColumns` has exactly 1
    column with the name `father_occupation`. `select father_occupation from v_application where application_no = 'A-0001'`
    gives `'Farmer'`.
  - `TC-R1-02-70 a member of prb_read can only select from the view`: `view61()`; `sqlUser`.
    `select * from v_application` gives 1 row. Each of
    `insert into v_application (application_no, name) values ('Z-1', 'z')`,
    `update v_application set name = 'z'`, `delete from v_application`,
    `select * from application` rejects with `code` `'42501'`.
  - `TC-R1-02-71 a repeated refresh gives the same view and keeps the grant`: `view61()`;
    `sqlUser`; record `viewColumns`. Call `refreshFlatViews` with the same 2 keys 2 more times.
    `viewColumns` is equal. `select * from v_application` as `sql_user_1` resolves.
  - `TC-R1-02-72 a refresh removes a key that the list does not have`: `view61()`; `sqlUser`.
    `refreshFlatViews('drive_a', ['father_occupation'], v)`. `viewColumns` names contain
    `father_occupation` and do not contain `prev_attempts`. The select as `sql_user_1` resolves.
  - `TC-R1-02-73 2 refreshes at the same time leave one complete view`: `drives('drive_a')`;
    `sqlUser`.
    `await Promise.all([refreshFlatViews('drive_a', ['a', 'b'], v), refreshFlatViews('drive_a', ['c'], v)])`
    resolves. The view columns that are not table columns are `toEqual(['a', 'b'])` or
    `toEqual(['c'])`. The select as `sql_user_1` resolves.
  - `TC-R1-02-74 a migration can change a column that the view uses, and the view comes back`:
    `view61()`; `sqlUser`; record the names of `viewColumns`.
    `dir = testFolder('drive', { '9203_test_alter_post': 'alter table application alter column post type varchar(100)' })`.
    `migrateAllDrives` with `dir`: `status: 'ok'`. The column `post` of `application` has
    `format_type` `'character varying(100)'`. The names of `viewColumns` are equal to the record
    (with `father_occupation` and `prev_attempts`). The select as `sql_user_1` resolves.
  - `TC-R1-02-59 the migration login needs no superuser`: `world.stateR()`. Assert
    `select rolsuper from pg_roles where rolname = 'prb_migrator'` is `false`. With
    `world.migratorUrl` only: `migrateCentral`, `createDriveDatabase({ code: 'drive_m' })`,
    `refreshFlatViews('drive_m', ['father_occupation'])`, `migrateAllDrives` (`status: 'ok'`).
    Each resolves. The `drive_database` row of `drive_m` has `state` `'ready'`. The test uses the
    superuser only for `stateR()` and for the read of the 2 check queries.

- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `refreshFlatViews` is not
      exported. Commit: `git commit -m "test(red): TC-R1-02-59, TC-R1-02-61 to -66, TC-R1-02-69 to -74"`.

- [ ] **Step 3: Write the code** in `flat-views.ts`.
  - `readFlatViewKeys(trx)`: the columns of `v_application` that are not columns of `application`,
    in `ordinal_position` order (both from `information_schema.columns`). If the view does not
    exist: `[]`.
  - `driveHooks()`: one closure for each call:
    `before`: `keys = await readFlatViewKeys(trx)`, then `drop view if exists v_application`.
    `after`: read the columns of `application`; remove from `keys` each key that is now a column
    of `application`; `rebuildFlatView(trx, keys)`.
  - `openDriveForSchemaChange(code, url)`: `driveDatabaseName(code)`; open the central database
    with `url`; `assertMigrationLogin`; `findDrive`: no row → `DriveNotFoundError`; not `ready` →
    `DriveNotReadyError`; open the drive database with the credentials of `url` (pool of 1);
    `close()` destroys both instances.
  - `refreshFlatViews(code, keys, options)`:
    1. Each key must match `VIEW_COLUMN_PATTERN`, and the list must have no key 2 times. If not:
       throw `new FlatViewError('invalid_view_column')`. This check comes before any connection.
    2. `openDriveForSchemaChange`, then `inSchemaChange(drive, async (trx) => { ... })`:
       read `column_name, is_generated` of `application`. A key with the name of a column whose
       `is_generated` is `'ALWAYS'`: remove the key (the table column has the value). A key with
       the name of any other column: throw `new FlatViewError('view_column_conflict')`. Then
       `rebuildFlatView(trx, keys)`.
    3. `close()` in `finally`.

    `inSchemaChange` takes the advisory lock, so 2 calls at the same time run one after the other
    (TC-R1-02-73). A throw rolls back the `drop view`.

- [ ] **Step 4: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS. The tests of Task 4 and Task 6 still pass.

- [ ] **Step 5: Commit.** `git commit -m "feat(db): flat view v_application with JSONB keys as columns, kept through migrations"`

---

## Task 8: `addDriveColumn`

**Depends on:** Task 7. **Parallel:** Task 9 can run at the same time.

**Files:**

- Create: `packages/db/src/drive-column.ts`
- Test: `packages/db/test/drive-column.test.ts`
- Modify: `packages/db/src/index.ts`

**Interfaces:**

- Consumes: `openDriveForSchemaChange`, `inSchemaChange`, `readFlatViewKeys`, `rebuildFlatView`,
  `DRIVE_COLUMN_PATTERN`.
- Produces: `addDriveColumn(code: string, name: string, type: string, options: { url: string }): Promise<void>`.

- [ ] **Step 1: Write the failing tests** in `drive-column.test.ts`. One `World`.
      `m = { url: world.migratorUrl }`. A helper `state67()`: `drives('drive_a', 'drive_b')`,
      insert `A-0001` in `drive_a`, `addDriveColumn('drive_a', 'x_height_cm', 'integer', m)`, then
      as `prb_app` `update application set x_height_cm = 170 where application_no = 'A-0001'`.
  - `TC-R1-02-67 adds a typed column to one drive only`: `state67()` (the update has `rowCount`
    `1`). `application` of `drive_a` has `x_height_cm` with `data_type` `'integer'`. `application`
    of `drive_b` has no such column. `select x_height_cm from v_application where application_no = 'A-0001'`
    on `drive_a` gives `170`. `select column_name, data_type, added_by from drive_column` on
    `drive_a` gives `[{ column_name: 'x_height_cm', data_type: 'integer', added_by: 'prb_migrator' }]`.
  - `TC-R1-02-68 refuses a bad name, a bad type, a column that exists and the application login`:
    `state67()`; record the columns of `application` of `drive_a`. Each of
    `('height_cm', 'integer')`, `('x_Height', 'integer')`, `('x_height cm', 'integer')`,
    `('x_' + 'a'.repeat(62), 'integer')`, `('x_weight_kg', 'text; drop table application')`,
    `('x_weight_kg', 'json')` rejects with `DriveColumnError`, `code: 'invalid_drive_column'`.
    `('x_height_cm', 'integer')` rejects with `code: 'drive_column_exists'`.
    `addDriveColumn('drive_a', 'x_weight_kg', 'integer', { url: world.appUrl })` rejects with
    `code: 'not_migration_login'`. The columns of `application` are equal to the record.
  - `TC-R1-02-46 a migration to all drives keeps the column of one drive`: `state67()`.
    `dir = testFolder('drive', { '9201_test_add_probe': 'alter table application add column probe text' })`.
    `migrateAllDrives` with `dir`: `status: 'ok'`. `drive_a` has `x_height_cm` and `probe`, and
    `A-0001` has `x_height_cm` = `170`. `drive_b` has `probe` and no `x_height_cm`.

- [ ] **Step 2: Run** `pnpm --filter @prb/db test`. Expected: FAIL. `addDriveColumn` is not
      exported. Commit: `git commit -m "test(red): TC-R1-02-46, TC-R1-02-67, TC-R1-02-68"`.

- [ ] **Step 3: Write `drive-column.ts`.**
  1. `name` must match `DRIVE_COLUMN_PATTERN`. `type` must be a key of this constant (a fixed
     table; the type text of the caller never goes into SQL):

     ```ts
     const COLUMN_TYPES = {
       integer: sql`integer`,
       numeric: sql`numeric`,
       text: sql`text`,
       date: sql`date`,
       boolean: sql`boolean`,
     } as const;
     ```

     Use `Object.hasOwn(COLUMN_TYPES, type)`. If a check fails: throw
     `new DriveColumnError('invalid_drive_column')`, before any connection.

  2. `openDriveForSchemaChange(code, options.url)`, then `inSchemaChange`:
     - if `application` has a column `name` (`information_schema.columns`, the name as a
       parameter): throw `new DriveColumnError('drive_column_exists')`;
     - `keys = await readFlatViewKeys(trx)`; `drop view if exists v_application`;
     - `` sql`alter table application add column ${sql.id(name)} ${COLUMN_TYPES[type]}` ``;
     - `insert into drive_column (column_name, data_type) values (${name}, ${type})` (parameters);
     - `rebuildFlatView(trx, keys)`.
  3. `close()` in `finally`.

- [ ] **Step 4: Run** `pnpm --filter @prb/db test && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "feat(db): typed column for one drive database"`

---

## Task 9: Command line tool

**Depends on:** Task 6. **Parallel:** Tasks 7 and 8 can run at the same time.

**Files:**

- Create: `packages/db/src/run-cli.ts`, `packages/db/src/cli.ts`
- Test: `packages/db/test/cli.test.ts`
- Modify: `packages/db/package.json` (scripts), `packages/db/src/index.ts`

**Interfaces:**

- Consumes: `loadMigrationConfig`, `bootstrapRoles`, `migrateCentral`, `migrateAllDrives`,
  `createDriveDatabase`.
- Produces:
  - `runCli(argv: readonly string[], env: NodeJS.ProcessEnv, io: CliIo): Promise<number>`
    (the exit code);
  - scripts in `packages/db/package.json`:
    `"cli": "node --env-file-if-exists=../../.env dist/cli.js"`,
    `"migrate": "node --env-file-if-exists=../../.env dist/cli.js migrate"`;
  - commands:

    | Command                                                           | Settings                                                              | Action                                    |
    | ----------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------- |
    | `bootstrap`                                                       | `BOOTSTRAP_DATABASE_URL`, `PRB_MIGRATOR_PASSWORD`, `PRB_APP_PASSWORD` | `bootstrapRoles`                          |
    | `migrate [--central-migrations <dir>] [--drive-migrations <dir>]` | `MIGRATION_DATABASE_URL`                                              | `migrateCentral`, then `migrateAllDrives` |
    | `create-drive <code> [--host <host>] [--port <port>]`             | `MIGRATION_DATABASE_URL`                                              | `createDriveDatabase`                     |

    Exit code `0`: success. Exit code `1`: a bad setting, a bad argument, or a failure.

- [ ] **Step 1: Write the failing tests** in `cli.test.ts`. One `World`. `beforeAll`: if
      `packages/db/dist/cli.js` does not exist, throw
      `new Error('Build first: pnpm --filter @prb/db build (pnpm turbo run test --filter=@prb/db does it)')`.
      A helper `run(args, env)` runs `pnpm --filter @prb/db migrate ...args` with `execFile`
      (`cwd` = the repository root; `env` = `{ PATH, HOME, ...env }`, not the whole `process.env`)
      and returns `{ code, stdout, stderr }`. It never rejects on exit code 1.
  - `TC-R1-02-39 migrate with no drive ends with exit code 0`: state `C`. Assert `drive_database`
    has 0 rows. `const r = await run([], { MIGRATION_DATABASE_URL: world.migratorUrl })`.
    `r.code` is `0`. Then
    `expect(await migrateAllDrives({ url: world.migratorUrl })).toEqual({ status: 'ok', drives: [], skipped: [] })`.
    Also in-process, for coverage of the same behavior:
    `await runCli(['migrate'], { MIGRATION_DATABASE_URL: world.migratorUrl }, io)` is `0`.
  - `TC-R1-02-42 migrate names the failed drive and the file, and shows no secret`: the state of
    TC-R1-02-90 before the first run (3 drives, the folder with `9201_test_add_probe` and
    `9202_test_add_probe_index`, the table `x_block` with the index in `drive_b`).
    `const r = await run(['--drive-migrations', dir], { MIGRATION_DATABASE_URL: world.migratorUrl })`.
    `r.code` is `1`. `r.stdout + r.stderr` contains `'drive_b'` and `'9202_test_add_probe_index'`.
    It does not contain `'mig-Test-Pw1'` and does not contain `'postgres://'`. Also in-process:
    `runCli(['migrate', '--drive-migrations', dir], env, io)` is `1` with the same 4 checks on the
    recorded `io` lines; `runCli(['migrate'], {}, io)` is `1`, and the `io` lines name
    `MIGRATION_DATABASE_URL`; `runCli(['no-such-command'], env, io)` is `1`;
    `runCli(['create-drive', 'x; drop database prb_central'], env, io)` is `1`, and the lines
    contain `'invalid_drive_code'`.

- [ ] **Step 2: Run** `pnpm turbo run test --filter=@prb/db`. Expected: FAIL. `runCli` is not
      exported, `dist/cli.js` does not exist, and pnpm finds no script `migrate`. Commit:
      `git commit -m "test(red): TC-R1-02-39, TC-R1-02-42"`.

- [ ] **Step 3: Write the code.**
  - `run-cli.ts`:
    - Parse `argv` with `parseArgs` of `node:util` (`allowPositionals: true`, `strict: true`).
      Remove a first-level `'--'` element first (pnpm can pass it).
    - `migrate`: `loadMigrationConfig(env)`. `migrateCentral`; `io.out` a line
      `central: applied <n>` and the names. `migrateAllDrives`; for each drive `io.out` a line
      `drive <code>: applied <n>`; for each skipped code `drive <code>: skipped (not ready)`. If
      `status` is `'failed'`: `io.err` a line
      `drive <failedDrive>: failed at <migration> (<reason>, SQLSTATE <sqlState>): <detail>` (leave
      out the parts with no value), a line `not started: <codes>`, and return `1`.
    - `create-drive`: 1 positional (the code); `--port` must match `^[1-9][0-9]{0,4}$`.
    - `bootstrap`: the 3 settings must be present and not empty (a `ConfigError` with the names
      if not). `BOOTSTRAP_DATABASE_URL` gets the same URL check as `MIGRATION_DATABASE_URL`.
    - Errors: `ConfigError` → `io.err(e.message)`. `DbPlatformError` → `io.err(e.message)` (it has
      the code, the migration name and the SQLSTATE). Any other error → `io.err` of
      `unexpected error: ` and the message. Before each `io.out` and `io.err`, run the text through
      `redact(text, secrets)`: `secrets` are the passwords of `MIGRATION_DATABASE_URL` and
      `BOOTSTRAP_DATABASE_URL` (parsed with `URL`) and the 2 `PRB_*_PASSWORD` values; replace each
      with `***`; replace each match of `/postgres(ql)?:\/\/\S+/g` with `postgres://***`. Return
      `1`.
  - `cli.ts` (thin entry, like `apps/worker/src/main.ts`):

    ```ts
    import { runCli } from './run-cli.js';

    process.exitCode = await runCli(process.argv.slice(2), process.env, {
      out: (line) => process.stdout.write(`${line}\n`),
      err: (line) => process.stderr.write(`${line}\n`),
    });
    ```

  - `package.json`: the 2 scripts. `index.ts`: export `runCli`, `CliIo`.

- [ ] **Step 4: Run** `pnpm turbo run test --filter=@prb/db && pnpm --filter @prb/db lint && pnpm --filter @prb/db typecheck`.
      Expected: PASS. Read the coverage table: `@prb/db` lines are 80 % or more.

- [ ] **Step 5: Commit.** `git commit -m "feat(db): command line tool: bootstrap, migrate, create-drive"`

---

## Task 10: The API has no migration code

**Depends on:** Task 2. **Parallel:** yes, with Tasks 3 to 9.

**Files:**

- Test: `apps/api/test/no-migration.test.ts`, `packages/repo-tests/src/db-boundaries.test.ts`
- No product file changes. (`@prb/db` is a dev dependency of `api` and `@prb/repo-tests` since
  Task 1.)

**Interfaces:**

- Consumes: `bootstrapRoles` (`@prb/db`), `createApp`, `testConfig`, `LogCapture`, `loadConfig`,
  the Vitest value `inject('redisUrl')` of `apps/api/test/global-setup.ts`.

- [ ] **Step 1: Write the tests.**

  `apps/api/test/no-migration.test.ts` (its own PostgreSQL container, as `health.test.ts` does,
  because it makes roles):

  ```ts
  it('TC-R1-02-50 the API runs no migration when it starts', async () => {
    const pg = await new PostgreSqlContainer('postgres:16-alpine').start();
    try {
      await bootstrapRoles(pg.getConnectionUri(), {
        PRB_MIGRATOR_PASSWORD: 'mig-Test-Pw1',
        PRB_APP_PASSWORD: 'app-Test-Pw2',
      });
      const appUrl = new URL(pg.getConnectionUri());
      appUrl.username = 'prb_app';
      appUrl.password = 'app-Test-Pw2';
      appUrl.pathname = '/prb_central';

      const app = await createApp(
        testConfig('admin', { postgresUrl: appUrl.href, redisUrl: inject('redisUrl') }),
        { logStream: new LogCapture() },
      );
      await app.init();
      const res = await request(app.getHttpServer() as Parameters<typeof request>[0]).get(
        '/health',
      );
      expect(res.status).toBe(200);
      expect((res.body as { group: string }).group).toBe('admin');
      await app.close();

      // As superuser on prb_central: schema public has no table, no view and no sequence.
      // select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
      //  where n.nspname = 'public' and c.relkind in ('r','v','S')   → n is 0
    } finally {
      await pg.stop();
    }
  });
  ```

  `packages/repo-tests/src/db-boundaries.test.ts`:

  ```ts
  it('TC-R1-02-04 the API and the worker do not get the migration login', () => {
    const base = {
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: 'postgres://u:p@localhost:5432/prb_central',
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'info',
    };
    const config = loadConfig({
      ...base,
      MIGRATION_DATABASE_URL: 'postgres://prb_migrator:mig-Test-Pw1@localhost:5432/prb_central',
    });
    for (const value of Object.values(config)) expect(String(value)).not.toContain('mig-Test-Pw1');
    expect(JSON.stringify(config)).not.toContain('mig-Test-Pw1');

    const files = [...sourceFiles('apps/api/src'), ...sourceFiles('apps/worker/src')];
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const word of [
        'MIGRATION_DATABASE_URL',
        'loadMigrationConfig',
        'migrateCentral',
        'migrateAllDrives',
      ]) {
        expect(text, `${file}: ${word}`).not.toContain(word);
      }
    }
  });
  ```

  `sourceFiles(dir)` lists each `.ts` file under `repoRoot + dir` (`readdirSync` with
  `recursive: true`).

- [ ] **Step 2: Run** `pnpm turbo run test --filter=api --filter=@prb/repo-tests`. Expected: the
      2 tests PASS at once, because the correct state is "no code". This is the R1-01 lesson
      (plan change 10 of `R1-01-monorepo.md`). Thus do a mutation check for each test, and do not
      commit the mutants:
  - TC-R1-02-50: in `apps/api/src/app.factory.ts`, add a call
    `await migrateCentral({ url: config.centralDatabaseUrl })` (import from `@prb/db`) before
    `NestFactory.create`. Run the test. Expected: FAIL. Remove the change.
  - TC-R1-02-04, part 1: in `packages/config/src/index.ts`, add
    `migrationDatabaseUrl: env.MIGRATION_DATABASE_URL` to the returned object. Expected: FAIL.
    Remove the change. Part 2: add the comment `// MIGRATION_DATABASE_URL` to
    `apps/worker/src/queues.ts`. Expected: FAIL. Remove the change.

  Run `git status`. Expected: only the 2 new test files.

- [ ] **Step 3: Commit.**
      `git commit -m "test(red): TC-R1-02-04, TC-R1-02-50 (pass at once: no code is the correct state; checked with 3 mutants)"`.
      There is no code commit for this task.

---

## Task 11: Development stack, CI and documents

**Depends on:** Tasks 8 and 9. **Parallel:** no.

**Files:**

- Modify: `infra/dev/docker-compose.yml`, `.env.example`, `README.md`,
  `.github/workflows/ci.yml`, `packages/repo-tests/src/dev-stack.test.ts`
- Delete: `infra/dev/postgres/01-databases.sql`

**Interfaces:**

- Consumes: the commands of Task 9.
- Produces: a dev stack whose roles and databases come from `@prb/db`.

- [ ] **Step 1: Change the test first** (`packages/repo-tests/src/dev-stack.test.ts`,
      TC-R1-01-38). After `compose('up', ...)` and before the `pg.Client` block, add:

  ```ts
  const run = (...args: string[]) => {
    execFileSync('pnpm', ['--filter', '@prb/db', ...args], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
  };
  run('cli', 'bootstrap');
  run('migrate');
  run('cli', 'create-drive', 'dev');
  run('migrate'); // a second run changes nothing and ends with exit code 0
  ```

  After the `pg_database` check, add: `select current_user` is `'prb_app'`, and
  `select state from drive_database where drive_code = 'dev'` gives `'ready'`. Keep each other
  assertion. In the test `TC-R1-01-10` (`env-example.test.ts`) change nothing.

- [ ] **Step 2: Run** `pnpm turbo run build --filter=api... --filter=@prb/db... --filter=@prb/repo-tests... && pnpm --filter @prb/repo-tests test:dev-stack`.
      Expected: FAIL. `.env.example` has no `BOOTSTRAP_DATABASE_URL`, so `cli bootstrap` ends with
      exit code 1. Commit: `git commit -m "test(red): TC-R1-01-38 with roles and databases from @prb/db"`.

- [ ] **Step 3: Change the files.**
  - `.env.example` (fake values only; TC-R1-01-10 checks the file):

    ```sh
    # Settings for local development. Fake values only. Copy to .env (git ignores .env).
    NODE_ENV=development
    API_GROUP=candidate
    PORT=3000
    LOG_LEVEL=info
    # The API and the worker: login prb_app (data changes only).
    CENTRAL_DATABASE_URL=postgres://prb_app:prb_app_dev_only@127.0.0.1:5432/prb_central
    REDIS_URL=redis://127.0.0.1:6379
    DRIVE_POOL_MAX=5
    # Only the tool of @prb/db uses the next 4 settings. A deployed API or worker never gets them.
    MIGRATION_DATABASE_URL=postgres://prb_migrator:prb_migrator_dev_only@127.0.0.1:5432/prb_central
    BOOTSTRAP_DATABASE_URL=postgres://prb:prb_dev_only@127.0.0.1:5432/postgres
    PRB_MIGRATOR_PASSWORD=prb_migrator_dev_only
    PRB_APP_PASSWORD=prb_app_dev_only
    ```

  - `infra/dev/docker-compose.yml`, service `postgres`: remove the volume line
    `./postgres/01-databases.sql:...`. Change the health check to
    `pg_isready -h 127.0.0.1 -U prb -d postgres` (TC-R1-01-45 needs `pg_isready` and
    `-h 127.0.0.1`). Add a comment: the roles and the databases come from
    `pnpm --filter @prb/db cli bootstrap`, `migrate` and `cli create-drive dev`. Keep each other
    line (TC-R1-01-39).
  - Delete `infra/dev/postgres/01-databases.sql`.
  - `.github/workflows/ci.yml`, job `dev-stack`: change the build step to
    `pnpm turbo run build --filter=api... --filter=@prb/db... --filter=@prb/repo-tests...`. No
    other CI change is necessary: `pnpm test:ci` runs the `@prb/db` tests, and they start their
    own PostgreSQL containers with Testcontainers (Docker is on the runner; the job comment
    already says that some tests do this). TC-R1-01-40 must still pass.
  - `README.md`:
    - "Layout": add the row `packages/db` | "`@prb/db`: roles, migrations, drive databases, drive
      connections, flat views, and the migration tool."
    - "Commands": add `pnpm --filter @prb/db cli bootstrap` (make the 4 roles and `prb_central`;
      needs a superuser URL), `pnpm --filter @prb/db migrate` (migrate the central database, then
      each drive database; exit code 1 names the failed drive and file),
      `pnpm --filter @prb/db cli create-drive <code>` (make a drive database; `--host` and
      `--port` for another server). Say that the 3 commands need `pnpm build` first.
    - "Run locally": step 1 no longer names the databases. Add a step after "Copy the settings":

      ```sh
      pnpm install && pnpm build
      pnpm --filter @prb/db cli bootstrap
      pnpm --filter @prb/db migrate
      pnpm --filter @prb/db cli create-drive dev
      ```

      It makes the roles `prb_owner`, `prb_migrator`, `prb_app` and `prb_read`, and the databases
      `prb_central` and `prb_drive_dev`. A developer with an old volume runs
      `docker compose -f infra/dev/docker-compose.yml down --volumes` first.

    - "Settings": add the rows `DRIVE_POOL_MAX` (1 to 50, default 5; connections of one API
      process to one drive database), `MIGRATION_DATABASE_URL` (`postgres://` URL of
      `prb_migrator`; only the tool), `BOOTSTRAP_DATABASE_URL` (superuser URL; only
      `cli bootstrap`), `PRB_MIGRATOR_PASSWORD`, `PRB_APP_PASSWORD` (only `cli bootstrap`). Say
      that `CENTRAL_DATABASE_URL` is the login `prb_app`, and that its user and password are also
      the login of each drive database.
    - A new section "Database operations (runbook)":
      1. **No schema migration on a drive during its application window** (owner decision
         2026-12-06). Each migration runs in one transaction and takes locks on the tables. If a
         lock does not come in 5 s, the tool stops with `lock_timeout` and changes nothing. Run it
         again in a quiet period.
      2. After a failure, `migrate` stops at the first failed drive. Its output names the drive,
         the file and the SQLSTATE. Each drive before it is complete. The failed drive and each
         drive after it have no change. Repair the cause, then run `migrate` again.
      3. Rules for a migration file: the name `NNNN_<words>.sql`; a larger number than each
         applied file; never change or remove a file after the merge (`migration_changed`,
         `migration_missing`); no `BEGIN`, `COMMIT` or `ROLLBACK` in a file; no
         `CREATE INDEX CONCURRENTLY` in release 1; no grant to `prb_app` for data changes (the
         default privileges give them); no flat view in a file (the tool makes `v_application`).
      4. A new password for `prb_app` or `prb_migrator`: run `cli bootstrap` with the new values,
         then start the services again with the new URL.
      5. The SQL team (R1-33) uses `v_application` through the role `prb_read`.

- [ ] **Step 4: Run** the command of Step 2 again. Expected: PASS (TC-R1-01-38). Then run
      `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. Expected: all PASS
      (TC-R1-01-10, TC-R1-01-39, TC-R1-01-40, TC-R1-01-41, TC-R1-01-45 included).

- [ ] **Step 5: Commit.** `git commit -m "feat: dev stack roles and databases from @prb/db; README settings, commands and runbook"`

---

## Task 12: Item gate and pull request

**Depends on:** all tasks.

- [ ] **Step 1: Check the gates of `docs/process/delivery.md` §3 by hand.**
  - `grep -rhoE "TC-R1-02-[0-9]{2}" packages apps --include=*.test.ts | sort -u | wc -l`.
    Expected: `75`.
  - `grep -rnE "\.(skip|only|todo)\(" packages/db/test apps/api/test packages/repo-tests/src`.
    Expected: no output.
  - `git log --oneline main..HEAD`: for each of Tasks 1 to 9 and 11, the `test(red)` commit is
    before the `feat` commit.
  - `pnpm test`: the coverage table of `@prb/db` shows lines 80 % or more.
- [ ] **Step 2: Run the item gate.** `item-gate` with
      `{ itemId: 'R1-02', base: 'main', specSections: ['§6.1', '§6.3', '§16'] }`. Give the
      reviewers the section "Owner decisions (2026-12-06)" of the test-case file and the section
      "Design conflicts and plan changes" of this plan. Repair each confirmed "important" finding
      with a failing test first. Run the gate again until `passed` is `true`.
- [ ] **Step 3: Pull request.** Fill in the template. Audit gate: "not applicable: the audit log
      comes with R1-03" (conflict 2), with the temporary records. Permission gate: no HTTP endpoint;
      the permission tests are TC-R1-02-14, -26, -49, -68, -50, -51 to -58 and -70. Set R1-02 to
      `review` in `ROADMAP.md`, with the plan link.
- [ ] **Step 4: After the owner merges:** R1-02 → `done` with the pull request link.

---

## Design conflicts and plan changes

No step of this plan changes a decision of the design or of the owner. The lead agent must answer
the points marked **needs an answer**.

### Design conflicts

1. **§16 "No dynamic SQL from user input" (as the root ESLint rule enforces it, TC-R1-01-41) and
   migrations as SQL files (§6.1 "Schema changes apply to all drive databases through
   migrations"). Needs an answer before Task 3.**
   - Decision: the SQL text of `raw()`, `query()` and `unsafe()` must be one string literal.
   - Problem: the runner must run the text of a migration file. That text is not a string literal
     in the code. It is not input from a user: it is a file of the repository, and the runner
     checks its SHA-256. No public function of `pg` or Kysely runs such a text and passes the
     rule. TC-R1-02-60 forbids an `eslint-disable` comment.
   - Proposal A (in this plan): one block in `eslint.config.mjs` switches the rule off for exactly
     one file, `packages/db/src/migration-sql.ts`, which has one function of one statement.
     TC-R1-02-60 checks that this is the only file without the rule, that it has one `.raw(` call,
     and that the package has no `eslint-disable`. The exception is in one place that a reviewer
     can see.
   - Proposal B: no change to the ESLint config. The runner builds a Kysely `CompiledQuery` object
     by hand and calls `executeQuery`. The rule does not see it. The planner does not recommend B,
     because it goes around the rule without a visible record.
   - The design decision does not change in A or B: no SQL text comes from user input.
2. **§14 "Every data change writes to the audit log" (hard requirement).**
   - Problem: the audit log comes with R1-03, and R1-03 depends on this item. This item changes
     data in `drive_database` (the rows of `createDriveDatabase` and `migrateAllDrives`),
     `schema_migration` and `drive_column`, and it cannot write an audit row.
   - Proposal (the test-case file says the same): the pull request says "not applicable: the audit
     log comes with R1-03". Temporary records: `schema_migration.applied_by` and
     `drive_column.added_by` hold `session_user`. R1-03 must put its triggers on `drive_database`,
     `application`, `drive_column` and each later table, and must take away `UPDATE` and `DELETE`
     on its audit tables from `prb_app` (the default privileges of this item give `prb_app` data
     changes on each new table). The owner must accept this order.
3. **§16 "Each endpoint checks the login and the permission on the server."** This item has no
   endpoint. The permission tests are the database logins (list in Task 12 Step 3). The action
   "create a drive" gets its endpoint and its permission test in R1-10.
4. **§6.1 application index and reporting database.** Not in this plan. The reporting database is
   owner decision 2. The application index comes with R1-04 (test-case notes). `ROADMAP.md` has no
   item for the reporting database yet: the lead agent adds it near R1-33.

### Plan changes (not design decisions)

These change proposals of the test-case file or lines of the build plan. The lead agent updates
the test-case file where a line says so.

1. **One transaction for all pending files of one database.** Owner decision 4 says "Each
   migration runs in one transaction". TC-R1-02-12 and TC-R1-02-90 need more: when the second file
   fails, the first file of the same run is rolled back too. Thus the runner puts all pending
   files of one database in one transaction. This agrees with decision 4 and with Review Focus
   line 2 ("leaves no drive half-migrated").
2. **`@prb/db` is a library only. No NestJS module in this item.** No endpoint uses a drive
   connection yet. The first item that reads a drive database (R1-10 or R1-14) adds the provider
   that calls `createDriveConnections(loadDriveConnectionsConfig(process.env))` and `destroyAll()`
   at shutdown. `AppConfig` does not change, because TC-R1-01-01 compares it exactly;
   `DRIVE_POOL_MAX` is read by `loadDriveConnectionsConfig` of `@prb/db`. **Needs an answer** if
   the lead agent wants the provider in this item.
3. **New names that the test-case file does not have:** the setting `BOOTSTRAP_DATABASE_URL`; the
   commands `cli bootstrap` and `cli create-drive <code>`; the flags `--central-migrations`,
   `--drive-migrations`, `--host`, `--port`; the functions `loadDriveConnectionsConfig`,
   `createDriveConnections` and `runCli`; the result fields `sqlState` and `detail`; the file
   extension `.sql`.
4. **The `@prb/db` tests do not use the CI PostgreSQL service.** The roles and `prb_central` have
   fixed names for a whole server, and TC-R1-02-01 needs a server with no project role. The API
   tests use the CI service at the same time. Thus `packages/db/vitest.config.ts` sets
   `TEST_POSTGRES_URL` to an empty text, and `startPostgres()` starts one container for each test
   file. TC-R1-02-50 starts its own container too. `S1` is still "a server from
   `startPostgres()`". The CI needs no new step; the test job gets about 9 more containers.
5. **`S2` stops and starts with `docker stop` and `docker start`** on a container with a fixed host
   port, so that its address is the same after the start (TC-R1-02-33, TC-R1-02-43).
6. **Function parameters.** The test-case file writes `migrateAllDrives()`,
   `createDriveDatabase({ code })`, `refreshFlatViews(code, keys)` and
   `addDriveColumn(code, name, type)`. In this plan each gets a last parameter `options` with
   `url` (and `migrationsDir` where a test folder applies). The test-case file can keep its short
   form or name the parameter.
7. **TC-R1-02-11:** the test folder holds `9001_test_probe` and `9000_test_late`. With only
   `9000_test_late`, the correct error would be `migration_missing` for `9001_test_probe`. The
   test-case line should say "the folder of the Given state plus the extra file".
8. **TC-R1-02-39** expects `{ status: 'ok', drives: [] }`. The result of this plan also has
   `skipped: []`. The test-case line should add it, or the reviewer reads the line as "at least
   these fields".
9. **Additions to the standard schema:** the column `application.id` (primary key; the audit
   triggers of R1-03 need a stable key) and the table `drive_column` (who added which drive
   column; asserted in TC-R1-02-67). The lead agent can remove `drive_column`; then TC-R1-02-67
   loses that assertion.
10. **Tests that pass at once:** TC-R1-02-04 and TC-R1-02-50 test that code does not exist. Task
    10 uses a mutation check in place of the red step, as R1-01 did (plan change 10 there). This
    is a deviation from the TDD order that the owner accepted once for R1-01. **Needs an answer:**
    the owner accepts it for these 2 test cases.
11. **Build plan file structure:** `infra/dev/postgres/01-databases.sql` is removed. The dev stack
    needs 3 commands after `docker compose up` (Task 11). TC-R1-01-38 changes: it runs these
    commands and has 2 more assertions.
12. **`prb_read` gets no `CONNECT` on a database in this item.** TC-R1-02-70 gives `CONNECT` to the
    personal login in its setup. R1-33 decides how the personal logins get it.
13. **The maintenance connection for `CREATE DATABASE`** goes to the database `prb_central` of the
    target server. Thus `bootstrapRoles` must run on each server that holds a drive database, and
    it makes an empty `prb_central` there (TC-R1-02-25 has this state).

### Open points for the lead agent (no step of this plan depends on them)

- **A row that stays `creating`.** If the process stops in the middle of `createDriveDatabase`,
  the row stays `creating`, and a new call gives `drive_exists`. No test case covers this. Proposal:
  a new test case and a flag `create-drive --retry` in R1-10, which owns the drive creation job.
- **A `COMMIT` in a migration file** would end the transaction of the runner. The runbook forbids
  it, but no code checks it. Proposal: a new test case (TC-R1-02-91 is free) for "the runner
  refuses a file with `BEGIN`, `COMMIT`, `ROLLBACK` or `CONCURRENTLY`".
- **Managed PostgreSQL (R1-32).** `bootstrapRoles` is tested with a real superuser. The admin login
  of Azure or AWS is not a superuser. R1-32 must test `bootstrapRoles` there (for example
  `CREATE DATABASE ... OWNER prb_owner` needs the admin to be a member of `prb_owner`).
- **Password in the server log.** `bootstrapRoles` sends the 2 passwords as parameters and
  switches off the statement log for its transaction. A server with parameter logging of another
  kind can still record them. R1-32 can change this to a SCRAM verifier that the client computes.
- **Kysely facts not checked.** Kysely was not installed at plan time. The plan relies on
  `sql.id`, `sql.lit`, `sql.raw`, `sql.join`, `PostgresDialect`, `PostgresDriver` and the `Driver`
  interface. Each implementer checks them in the installed type definitions first.

### Answers of the lead agent (2026-12-06)

1. **Design conflict 1:** proposal A. Migration files are SQL of the repository with a checked
   SHA-256, not user input, so §16 still holds. The one exempt file is visible in
   `eslint.config.mjs`, TC-R1-02-60 pins it, and the pull request names it.
2. **Design conflict 2 (audit):** the order is the order of `ROADMAP.md` (R1-03 depends on R1-02).
   The pull request says "not applicable: the audit log comes with R1-03".
3. **Plan change 2:** no NestJS provider in this item.
4. **Plan change 10:** this is not a deviation from the TDD order. No product code comes before
   TC-R1-02-04 and TC-R1-02-50: they check that code is absent. Task 10 still does the mutation
   check, and the plan records it, as R1-01 plan change 10 did for its gate tests.
5. **Plan changes 7 and 8:** the test-case file is updated (TC-R1-02-11, TC-R1-02-39).
6. **Open point "a `COMMIT` in a migration file":** the new test case TC-R1-02-75 (not 91, because
   90 to 99 are kept for the build plan) in Task 3. The runner refuses such a file.
7. **Reporting database:** `ROADMAP.md` gets a new row R1-37 (owner decision 2) in this branch.
8. **Other open points** (a row that stays `creating`, managed PostgreSQL, passwords in the server
   log): they go to R1-10 and R1-32, and the pull request lists them.

### Owner decision after the second item gate (2026-12-06)

The second item gate found a deviation from the TDD order of delivery.md §2. The commit `eb0bbaa`
(feat) added 3 protections before their tests: the name check of the view columns
(`VIEW_COLUMN_PATTERN`), the table `drive_column` and `revoke all on v_application from prb_app`.
Their tests came in later commits: `1f8798b` (TC-R1-02-65), `0e377a7` (TC-R1-02-67) and `52d1b03`
(TC-R1-02-71, TC-R1-02-74). All these tests pass. The test of the revoke fails when the revoke is
removed (mutation check). Only a rewrite of the history can repair the order, and the rules forbid
it. **The owner accepted this deviation on 2026-12-06.** It is not an open finding. The pull request
names it.

### Owner decision after the fourth item gate (2026-12-06)

The fourth item gate found 2 more deviations from the TDD order in the history:

- `2b0d2d3` (fix) changed the command line tool: it prints the usage text only for an error of the
  argument parser. Its test came later in `b205fff`. A mutation check shows that this test fails
  without the change.
- `1b887a4` (fix) removed an indent and added a final newline in
  `packages/db/migrations/drive/0001_standard_schema.sql`. It has no red test. It changes no
  behaviour.

**The owner accepted these 2 deviations on 2026-12-06.** The owner also accepted each other
history-only deviation from the TDD order in a commit made before 2026-12-06 that a later gate
finds. Such a finding is not an open finding. The plan and the pull request list each one. New work
stays test-first.

### Item gate runs (2026-12-06)

The item gate ran 8 times. Run 8 passed: no confirmed important finding. Each important finding of
runs 1 to 7 was repaired test-first (a `test(red)` commit, then a `fix` commit), except the
history-only TDD deviations that the owner accepted (see above).

| Run | Important findings and repair                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A retry of a drive whose schema committed stayed `failed`. Now the retry completes it.                                                                                                            |
| 2   | A central failure of the `ready` write was reported as `drive_unavailable`. A key that becomes a typed column lost its value in `v_application`. Both repaired. TDD order of `eb0bbaa`: accepted. |
| 3   | A second `create-drive` call took over an orphan drive database. Now a new claim on a database that was there before is undone.                                                                   |
| 4   | The central registry writes failed with 40001 under a repeatable read default. Now they are read committed. TDD order of `2b0d2d3`: accepted.                                                     |
| 5   | A transient error after a new claim still let the next call take over an orphan. The grants ran before the emptiness check. Both repaired.                                                        |
| 6   | A connection lost inside a transaction was not `drive_unavailable`. Repaired.                                                                                                                     |
| 7   | A retry moved the drive to another server. Now a retry keeps the stored server (plan change below).                                                                                               |

Plan changes from the gate:

- **A retry keeps the server of the row.** Task 4 said that a retry overwrites the host and the
  port. Now a retry uses the stored host and port, and a retry that names another server gets
  `drive_exists` (TC-R1-02-23).
- **The result type of `migrateAllDrives` is `MigratedDrive`**, not `DriveMigrationResult`. The
  shape is the same: `{ code: string; applied: string[] }`.
