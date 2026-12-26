# WBPRB Portal Release 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build release 1 of the new WBPRB recruitment portal (the application part) as a series of small roadmap items. Each item has its own plan, tests, reviews and GitHub pull request.

**Architecture:** This is a modular monolith in a pnpm + Turborepo monorepo:

- a NestJS API, deployed as a candidate group and an admin group;
- separate payment, OTP and notification, and worker services;
- 2 Next.js apps.

PostgreSQL has one central database and one database for each drive, plus Redis and object storage. This document holds 3 parts:

- the delivery model;
- the full roadmap;
- the detailed tasks for the first 2 items (R1-00 and R1-01).

Each later item gets its own plan from the Fable planner agent when the item starts.

**Tech Stack:** TypeScript, Node.js 24 LTS, pnpm, Turborepo, NestJS, Next.js, PostgreSQL 16, Redis 7, BullMQ, Kysely, Zod, Vitest, Testcontainers, Playwright, pino, Docker, GitHub Actions, GitHub Container Registry. GitLab keeps a copy of the source.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` (revision 2). Read it with `docs/process/delivery.md` and `ROADMAP.md`.

## Global Constraints

- Stack: TypeScript. NestJS for the backend, Next.js (React) for the frontend (spec §3).
- Database: PostgreSQL. A separate database for each drive, not a schema (spec §6.1).
- Architecture: one NestJS code base. It runs as deployment group `candidate` or `admin`, selected by `API_GROUP` (spec §5.1).
- A module never reads the tables of another module (spec §5.1).
- Rules are data, not code. A rule contains no SQL text and no procedure name (spec §8.2).
- No dynamic SQL from user input. All queries use parameters (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16).
- Passwords use Argon2id. OTPs use a cryptographic random source. An OTP is never sent to the browser (spec §16).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16). `.env*` is in `.gitignore`. Only `.env.example` with fake values is committed.
- Every data change writes to the audit log (spec §14). It is a hard requirement.
- Error responses show no technical detail (spec §16).
- Library choices for spec §20 (my calls):
  - Kysely as the query builder: one instance for each drive database, and columns added for each drive;
  - Zod for validation;
  - Vitest for tests;
  - Testcontainers for integration tests;
  - Playwright for browser tests;
  - pino for logs.
- Library versions: use the current stable major at R1-01. The lockfile pins them. Node.js 24 LTS (`.nvmrc` = `24`). `packageManager` = `pnpm@11.29.0`. `pnpm-workspace.yaml` sets `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade` and `blockExoticSubdeps: true`. CI pins each action to a commit SHA.
- Test data is synthetic. No connection to any legacy database. No push to any legacy repository.
- Repository text (code comments, commit messages, docs) follows the repository style. User-facing reports are in ASD-STE100.

## Review Focus

Most of the code comes in later items. Each line below names the item that must pin it with a test. The item planner copies the line into that item plan as a test step.

1. **A gateway response comes late or 2 times.** Expected: the system makes exactly one payment record and one "paid" change. A second callback after "paid" is logged and makes no change. Owner: R1-18 (test `marks paid once for duplicate callbacks`).
2. **A migration fails on one drive database out of many.** Expected: the runner stops, names the drive, and leaves no drive half-migrated. Each drive migration is one transaction. The runner can run again safely. Owner: R1-02 (test `stops and reports the failed drive, rerun completes`).
3. **Someone changes data with direct SQL, not through the API.** Expected: the audit trigger records the change with the database user, and the hash chain check still passes. A row deleted from the audit table breaks the chain check. Owner: R1-03 (tests `direct update is audited`, `deleted audit row fails chain check`).
4. **Names in Bengali, and names in English with different spellings or spaces.** Expected:
   - the duplicate check finds "Sk. Rahaman" and "Shaikh Rahman" with the same date of birth and father's name;
   - forms and PDFs show Bengali text correctly.

   Owners: R1-08 (test `matches common spelling variants`) and R1-17 (test `renders Bengali name in PDF`).

5. **OTP abuse: many requests for one mobile number or from one IP address, and guesses.** Expected: the limits refuse the request after the configured count, a used or expired OTP is refused, and the response does not show whether an account exists. Owner: R1-05 (tests `rate limit per mobile and per IP`, `no account enumeration`).

---

## The delivery model (applies to every item)

The full rule is in `docs/process/delivery.md`. In short:

1. **Test cases.** The `test-designer` agent writes `docs/superpowers/plans/items/<id>-<slug>.test-cases.md` from the design, before the plan. Each test case has an ID `TC-<id>-<nn>`.
2. **Plan with Fable.** The `item-planner` agent (model `fable`, `.claude/agents/item-planner.md`) writes `docs/superpowers/plans/items/<id>-<slug>.md` in this plan format. The lead agent checks the plan against the spec. Each test case goes into a test step of the task that owns it, with its ID.
3. **Build with TDD** on `item/<id>-<slug>` with superpowers:subagent-driven-development and superpowers:test-driven-development. For each task: the failing tests (named with their test case IDs) in a `test(red)` commit, then the code that makes them pass, then refactor. Independent tasks run in parallel through a workflow.
4. **Item gate.** The workflow `.claude/workflows/item-gate.js` runs these reviewer agents in parallel, then verifies each finding:
   - `code-reviewer`: correctness, data integrity, module boundaries, maintainability;
   - `security-reviewer`: design §16, the legacy problems, OWASP ASVS level 2;
   - `test-reviewer`: runs the tests and coverage, checks each test case and the TDD commit order;
   - `spec-reviewer`: the design sections of the item.

   Each confirmed "important" finding is repaired, and the gate runs again.

5. **Pull request** on GitHub with the template `.github/pull_request_template.md`. The CI workflow must pass. The project owner reviews and merges, or tells the lead agent to merge that pull request.
6. **Roadmap.** The item row changes to `done` with the pull request link.

## File Structure (after R1-01)

```
prb-portal/                      new repository, local path D:\UDProjects\PRBProject\prb-portal
  ROADMAP.md                     moved from docs/ROADMAP.md, links adjusted
  README.md                      purpose, prerequisites, dev commands
  package.json  pnpm-workspace.yaml  turbo.json  tsconfig.base.json
  eslint.config.mjs  .prettierrc.json  .editorconfig  .nvmrc  .gitignore  .gitattributes
  .env.example                   fake values only
  .github/workflows/ci.yml
  .github/pull_request_template.md  .github/dependabot.yml
  .claude/agents/item-planner.md         model: fable
  .claude/agents/test-designer.md
  .claude/agents/code-reviewer.md
  .claude/agents/security-reviewer.md
  .claude/agents/test-reviewer.md
  .claude/agents/spec-reviewer.md
  .claude/workflows/item-gate.js
  docs/                          spec, flow document, discovery, process, plans
  infra/dev/docker-compose.yml   postgres 16, redis 7, minio, mailpit
  packages/db/                   @prb/db; after compose up: cli bootstrap, migrate, create-drive dev
  packages/config/               loadConfig(): typed, validated settings
  packages/testing/              startPostgres(), startRedis() for integration tests
  apps/api/                      NestJS, candidate and admin groups, /health
  apps/worker/                   BullMQ worker
  apps/portal/                   Next.js candidate portal
  apps/console/                  Next.js admin console
  apps/*/Dockerfile              multi-stage, non-root
```

The discovery documents in `docs/discovery/` are copied with the secrets already masked. `legacy/`, `.env`, `.archify/` and `legacy/db_objects/` are never copied into the new repository.

---

## Item R1-00

GitHub repository, repository rules, pull request template, CI skeleton, GitLab copy, agent and workflow files.

**Decided by the project owner:** the code is managed in the private GitHub repository
`GhochangFu/prb-portal`, like the earlier projects. GitLab project 472
(`eiipl-learnings/eiipl-india/wbprb/prb-portal`) keeps a copy. The agents push to GitLab only when the
project owner says so.

### Task 1: Local repository with the design documents

**Files:**

- Create: `prb-portal/.gitignore`, `.gitattributes`, `.editorconfig`, `.nvmrc`, `.prettierrc.json`, `package.json`, `README.md`
- Create: `prb-portal/ROADMAP.md` (from `docs/ROADMAP.md`, relative links changed from `superpowers/...` to `docs/superpowers/...` and from `process/...` to `docs/process/...`)
- Copy: `docs/superpowers/`, `docs/flow/`, `docs/discovery/`, `docs/process/` into `prb-portal/docs/`

**Interfaces:**

- Produces: root scripts `format`, `format:check`; the `.gitignore` rules that later tasks rely on.

- [ ] **Step 1: Write `.gitignore`.** It must contain `node_modules/`, `.turbo/`, `dist/`, `.next/`, `coverage/`, `.env`, `.env.*`, `!.env.example`, `*.pem`, `*.key`, `.archify/`.
- [ ] **Step 2: Copy the docs and write `ROADMAP.md`** with the adjusted links.
- [ ] **Step 3: Check for secrets in the copied docs.**
      Run: `grep -rniE "(password|pwd|secret|apikey|api_key|token)\s*[=:]\s*[^*[:space:]]" docs/ || echo CLEAN`
      Expected: `CLEAN`, or only lines that show `***`.
- [ ] **Step 4: Write `package.json`.**
  - `"private": true`
  - `"packageManager": "pnpm@11.29.0"`
  - `"engines": {"node": ">=24"}`
  - scripts `format` (`prettier --write .`) and `format:check` (`prettier --check .`)
  - dev dependency `prettier`

  `.prettierrc.json` = `{"singleQuote": true, "printWidth": 100}`. Add a `.prettierignore` for `docs/flow/diagrams/` and `docs/discovery/`.

- [ ] **Step 5: Run** `pnpm install && pnpm format:check`. Expected: exit 0.
- [ ] **Step 6: Commit.** `git init -b main && git add -A && git commit -m "chore: repository with design, roadmap and delivery process"`. Then run `git ls-files | grep -iE "\.env$|legacy/"`. Expected: no output.

### Task 2: Agent definitions and the item-gate workflow

**Files:**

- Create: `.claude/agents/item-planner.md`, `.claude/agents/security-reviewer.md`, `.claude/agents/spec-reviewer.md`
- Added by the follow-up of R1-00 (owner request): `.claude/agents/code-reviewer.md`, `.claude/agents/test-designer.md`, `.claude/agents/test-reviewer.md`. The item gate uses `code-reviewer`, `security-reviewer`, `test-reviewer` and `spec-reviewer`.
- Create: `.claude/workflows/item-gate.js`

**Interfaces:**

- Produces:
  - agent `item-planner` (frontmatter `model: fable`; tools Read, Grep, Glob, Write; writes only under `docs/superpowers/plans/items/`);
  - agent `security-reviewer`;
  - agent `spec-reviewer`;
  - workflow `item-gate` with input `args = { itemId: string, base: string, specSections: string[] }`, which returns `{ passed: boolean, failedReviewers: string[], confirmed: Finding[], dismissed: Finding[], counts }` (`passed` = each reviewer returned a result and no confirmed finding is `important`), where `Finding = { title, file, line, severity: 'important'|'nit', category: 'correctness'|'security'|'tests'|'spec', evidence }`.

- [ ] **Step 1: Write `item-planner.md`.** The body tells the agent to:
  - read the spec sections of the roadmap row, `docs/process/delivery.md`, the Global Constraints and the Review Focus of this plan, and the current code;
  - write the item plan in the superpowers:writing-plans format;
  - copy each Review Focus line that names the item as a test step;
  - list each spec decision that the plan cannot meet, and not change it;
  - write no product code.
- [ ] **Step 2: Write `security-reviewer.md`.** The body is a checklist: every point of spec §16, the legacy problems of `docs/discovery/00-summary.md` §5 and of `docs/discovery/06-payment-service.md`, OWASP ASVS level 2 for authentication, sessions, access control, input handling and files. It reports findings in the `Finding` shape.
- [ ] **Step 3: Write `spec-reviewer.md`.** It compares the diff with the spec sections that it gets and reports each difference as a `Finding` with category `spec`.
- [ ] **Step 4: Write `item-gate.js`.** Load the `workflow-authoring` skill first. Then write a 2-phase script:
  - **Review:** 4 agents in parallel on `git diff <base>...HEAD`: correctness, `security-reviewer`, test quality, `spec-reviewer`, all with the `Finding` schema.
  - **Verify:** one verifier agent for each finding, which checks it against the code.

  Keep the run under 10 agents for a normal item by merging the findings of each reviewer into one verify call when there are more than 5.

- [ ] **Step 5: Test the workflow** on this branch with `args = { itemId: 'R1-00', base: '<first commit>', specSections: ['§17'] }`. Expected: it completes, returns the 2 arrays, `failedReviewers` is `[]`, and `passed` is `true` only when `counts.important` is 0.
- [ ] **Step 6: Commit.** `git commit -m "chore: planner and reviewer agents, item-gate workflow"`

### Task 3: Pull request template and CI skeleton

**Files:**

- Create: `.github/pull_request_template.md`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `.semgrepignore`

**Interfaces:**

- Produces: the CI workflow `ci` with the jobs `format`, `secret-scan` and `sast`. R1-01 adds `lint`, `typecheck`, `test`, `dependency-scan` and `build`. The job names become the required status checks of `main` when protection is available (see Task 4).

- [ ] **Step 1: Write the pull request template.**
  - Sections: Roadmap item, Plan link, Spec sections, What changed, How it was tested.
  - Checklist with the gates of `docs/process/delivery.md` §3.
  - "Item gate result" with the counts of confirmed and repaired findings.
- [ ] **Step 2: Write `ci.yml`.**
  - Triggers: `pull_request`, and `push` to `main`. `permissions: contents: read`. One run for each ref (`concurrency`).
  - `format`: `pnpm/action-setup`, `actions/setup-node` with `.nvmrc` and the pnpm cache, then `pnpm install --frozen-lockfile && pnpm format:check`.
  - `secret-scan`: gitleaks `v8.18.4` on the full history, with `--redact`.
  - `sast`: Semgrep with `p/default`, `--metrics=off --error`. `.semgrepignore` excludes `docs/flow/` and `docs/discovery/`.
  - `dependabot.yml`: weekly updates for npm and GitHub Actions.
- [ ] **Step 3: Commit.** `git commit -m "ci: GitHub Actions skeleton with secret scan and SAST"`

### Task 4: GitHub repository, protection of `main`, GitLab copy

- [ ] **Step 1: Create the repository.** `gh repo create GhochangFu/prb-portal --private --source . --remote origin --push`.
- [ ] **Step 2: Add the GitLab copy.** `git remote add gitlab https://gitlab.euphoriainfotech.com/eiipl-learnings/eiipl-india/wbprb/prb-portal.git`. Push to it with `git push gitlab main` only when the project owner says so.
- [ ] **Step 3: Repository settings** (the project owner asked for them):
  - Delete the head branch after a merge. Allow squash merge.
  - Protection of `main`:
    - a pull request is required, with 0 required approvals, because the agents open pull requests with the account of the owner and GitHub does not let an author approve;
    - the status checks `format`, `secret-scan` and `sast` are required, and the branch must be up to date;
    - no force push, no deletion.

  **Replaced on 2026-12-26 (project owner): `main` is protected**, with the 24 checks of `ci`; the branch does not have to be up to date. See `docs/process/delivery.md` §4. The older decision:

  **Decision 2026-12-05 (project owner): no protection now.** GitHub refuses branch protection and rulesets on a private repository of a free account (HTTP 403). The repository stays private. The agent rules of `docs/process/delivery.md` §4 are the only guard of `main`. When the account gets GitHub Pro, apply the protection above with `gh api -X PUT repos/GhochangFu/prb-portal/branches/main/protection`.

- [ ] **Step 4: Check.** `gh run list --limit 1` shows the `ci` run of `main` with all jobs passed.
- [ ] **Step 5: Roadmap.** R1-00 → `done`, with the pull request link. R1-00 was merged through pull request #4, and its follow-up through the next pull request.

---

## Item R1-01

Monorepo foundation, application skeletons, development stack, full CI pipeline.

Before Task 5: run the `test-designer` agent for R1-01 (it numbers its cases from `TC-R1-01-01`; `TC-R1-01-90` to `96` are kept for Task 7 Step 6) (`docs/superpowers/plans/items/R1-01-monorepo.test-cases.md`). Each test of Tasks 6 to 10 starts its name with its test case ID and is committed red before its code (`docs/process/delivery.md` §2 step 4). Task 7 also tests the item-gate result logic (Step 6).

### Task 5: Workspace tooling

**Files:**

- Create: `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `turbo.json`, `tsconfig.base.json`, `eslint.config.mjs`, `vitest.workspace.ts`
- Modify: `package.json`

**Interfaces:**

- Produces:
  - root scripts `build`, `lint`, `typecheck`, `test`, `test:ci` (all through `turbo run`);
  - every package defines `build`, `lint`, `typecheck` and `test`;
  - `tsconfig.base.json` with `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `module`/`moduleResolution` `NodeNext`, `target` `ES2023`.

- [ ] **Step 1: Write the config files.**
  - ESLint flat config with `typescript-eslint` `strictTypeChecked`.
  - The rule `no-restricted-syntax` forbids template literals inside a call to `sql.raw` or `.raw(`.
  - Prettier compatibility config.
- [ ] **Step 2: Run** `pnpm install && pnpm lint && pnpm typecheck`. Expected: exit 0, with "no packages" warnings only.
- [ ] **Step 3: Commit.** `git commit -m "build: pnpm workspace, turbo, strict TypeScript, ESLint"`

### Task 6: `packages/config`

**Files:**

- Create: `packages/config/src/index.ts`, `packages/config/src/index.test.ts`, `package.json` (name `@prb/config`), `tsconfig.json`

**Interfaces:**

- Produces:
  - `loadConfig(env: NodeJS.ProcessEnv): AppConfig`;
  - `AppConfig = { nodeEnv: 'development'|'test'|'production'; apiGroup: 'candidate'|'admin'; port: number; centralDatabaseUrl: string; redisUrl: string; logLevel: 'fatal'|'error'|'warn'|'info'|'debug' }`;
  - `class ConfigError extends Error { readonly variables: string[] }`.

- [ ] **Step 1: Write the failing tests.**

```ts
const base = {
  NODE_ENV: 'test',
  API_GROUP: 'candidate',
  PORT: '3000',
  CENTRAL_DATABASE_URL: 'postgres://u:p@localhost:5432/prb_central',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'info',
};

it('parses a valid environment', () => {
  expect(loadConfig(base)).toEqual({
    nodeEnv: 'test',
    apiGroup: 'candidate',
    port: 3000,
    centralDatabaseUrl: base.CENTRAL_DATABASE_URL,
    redisUrl: base.REDIS_URL,
    logLevel: 'info',
  });
});
it('rejects an unknown API group', () => {
  expect(() => loadConfig({ ...base, API_GROUP: 'public' })).toThrow(ConfigError);
});
it('names the bad variables and never shows a value', () => {
  try {
    loadConfig({ ...base, CENTRAL_DATABASE_URL: 'not-a-url-p@ss', PORT: 'x' });
  } catch (e) {
    expect((e as ConfigError).variables.sort()).toEqual(['CENTRAL_DATABASE_URL', 'PORT']);
    expect(String((e as Error).message)).not.toContain('p@ss');
  }
});
```

- [ ] **Step 2: Run** `pnpm --filter @prb/config test`. Expected: FAIL, `loadConfig` is not defined. Then commit the red tests: `git commit -m "test(red): <TC IDs>"`. Each test name starts with its test case ID from `docs/superpowers/plans/items/R1-01-monorepo.test-cases.md` (`docs/process/delivery.md` §2 step 4).
- [ ] **Step 3: Implement `loadConfig`** with a Zod schema. Build the `ConfigError` message from the issue paths only.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(config): validated settings without values in errors"`

### Task 7: `packages/testing`

**Files:**

- Create: `packages/testing/src/containers.ts`, `packages/testing/src/containers.test.ts`, `package.json` (name `@prb/testing`), `packages/testing/src/item-gate.test.ts`

**Interfaces:**

- Produces:
  - `startPostgres(): Promise<{ url: string; stop(): Promise<void> }>`;
  - `startRedis(): Promise<{ url: string; stop(): Promise<void> }>`.

  If `TEST_POSTGRES_URL` or `TEST_REDIS_URL` is set (CI services), the function returns that URL and `stop` does nothing. If not, it starts a Testcontainers container (`postgres:16-alpine`, `redis:7-alpine`).

- [ ] **Step 1: Write the failing tests.**
  - `postgres answers select 1`: `startPostgres()`, then connect with `pg` and expect `(await client.query('select 1 as n')).rows[0].n === 1`.
  - `redis answers ping`: `startRedis()`, then expect `PONG`.
- [ ] **Step 2: Run** the tests. Expected: FAIL. Docker must run locally: start Docker Desktop first. Then commit the red tests: `git commit -m "test(red): <TC IDs>"`. Each test name starts with its test case ID from `docs/superpowers/plans/items/R1-01-monorepo.test-cases.md` (`docs/process/delivery.md` §2 step 4).
- [ ] **Step 3: Implement** both functions with `@testcontainers/postgresql` and `@testcontainers/redis`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "test: shared PostgreSQL and Redis helpers for integration tests"`
- [ ] **Step 6: Test the item-gate result logic** in `packages/testing/src/item-gate.test.ts`. The test reads `.claude/workflows/item-gate.js`, changes `export const meta` to `const meta`, and runs the body as an `AsyncFunction` with the parameters `args`, `agent`, `parallel`, `log` and `phase`, with fake agents. So the test runs the real file, and there is no copy of the logic. Tests:
  - `TC-R1-01-90`: one reviewer returns `null` → `passed: false`, and `failedReviewers` has its category.
  - `TC-R1-01-91`: all reviewers return no findings → `passed: true`, `counts.found` 0.
  - `TC-R1-01-92`: one finding that the verifier confirms as `important` → `passed: false`, `counts.important` 1.
  - `TC-R1-01-93`: the verifier returns no verdict → the finding is in `confirmed` with the verdict "not verified".
  - `TC-R1-01-94`: 6 findings → one verifier call for each category, not one for each finding.
  - `TC-R1-01-95`: 5 findings → 5 verifier calls, one for each finding (the boundary of `findings.length <= 5`).
  - `TC-R1-01-96`: `agent` throws for an `agentType` → the second call has no `agentType`, its prompt names `.claude/agents/<type>.md`, and its result is used.

  Commit red first (`test(red): TC-R1-01-90..96`). If the tests pass at once (the logic exists), record that in the commit message and check that each test fails when its rule is removed from the script.

### Task 8: `apps/api` skeleton with the 2 deployment groups

**Files:**

- Create in `apps/api/src/`: `main.ts`, `app.factory.ts`, `app.module.ts`, `groups.ts`, `health/health.controller.ts`, `meta/meta.controller.ts`, `common/error.filter.ts`, `common/logger.ts`
- Test: `apps/api/test/app.e2e.test.ts`

**Interfaces:**

- Consumes: `loadConfig`, `AppConfig` (Task 6); `startPostgres`, `startRedis` (Task 7).
- Produces:
  - `createApp(config: AppConfig): Promise<INestApplication>`;
  - `AppModule.forGroup(group: 'candidate'|'admin'): DynamicModule`;
  - `GROUP_MODULES: Record<'candidate'|'admin', Type[]>` in `groups.ts`. Later items register their modules here;
  - routes:
    - `GET /health` → 200 `{ status: 'ok', group, checks: { postgres: 'up', redis: 'up' } }`, or 503 with `'down'` for the failed check;
    - `GET /candidate/v1/meta` (candidate group only) and `GET /admin/v1/meta` (admin group only) → `{ group }`;
  - error body `{ error: string, requestId: string }`;
  - every response has the header `x-request-id`.

- [ ] **Step 1: Write the failing tests** in `app.e2e.test.ts`, with real PostgreSQL and Redis from Task 7:
  - `health reports up`: 200, `checks.postgres === 'up'`, `checks.redis === 'up'`.
  - `health reports down when redis is stopped`: 503, `checks.redis === 'down'`.
  - `candidate group hides admin routes`: candidate app, `GET /admin/v1/meta` → 404, `GET /candidate/v1/meta` → `{ group: 'candidate' }`.
  - `admin group hides candidate routes`: the reverse.
  - `unknown error shows no detail`: a test-only controller throws `new Error('db password p@ss')`. The response is 500 and its body is exactly `{ error: 'internal_error', requestId: <uuid> }`.
  - `security headers`: no `x-powered-by`; `x-content-type-options: nosniff` is present.
  - `rejects unknown body fields`: a test DTO with `whitelist` and `forbidNonWhitelisted` returns 400 for an extra field.
- [ ] **Step 2: Run** `pnpm --filter api test`. Expected: FAIL. Then commit the red tests: `git commit -m "test(red): <TC IDs>"`. Each test name starts with its test case ID from `docs/superpowers/plans/items/R1-01-monorepo.test-cases.md` (`docs/process/delivery.md` §2 step 4).
- [ ] **Step 3: Implement.**
  - helmet;
  - `disable('x-powered-by')`;
  - global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`;
  - the error filter: log the error with the request ID, return the safe body;
  - the pino logger with `redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.otp', '*.aadhaar']`;
  - the health checks with `pg` and `ioredis`, each with a 2-second timeout.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): NestJS skeleton, candidate and admin groups, health, safe errors"`

### Task 9: `apps/worker` skeleton

**Files:**

- Create: `apps/worker/src/main.ts`, `apps/worker/src/queues.ts`, `apps/worker/src/processors/system.processor.ts`
- Test: `apps/worker/test/system.test.ts`

**Interfaces:**

- Consumes: `loadConfig`; `startRedis`.
- Produces:
  - `QUEUES = { system: 'system' } as const`;
  - `startWorker(config: AppConfig): Promise<{ close(): Promise<void> }>`;
  - job `system.ping` with result `{ pong: true }`.

- [ ] **Step 1: Write the failing test** `processes a ping job`: add `system.ping` with a BullMQ `Queue`, wait with `QueueEvents.waitUntilFinished`, expect `{ pong: true }`.
- [ ] **Step 2: Run** it. Expected: FAIL. Then commit the red tests: `git commit -m "test(red): <TC IDs>"`. Each test name starts with its test case ID from `docs/superpowers/plans/items/R1-01-monorepo.test-cases.md` (`docs/process/delivery.md` §2 step 4).
- [ ] **Step 3: Implement** `startWorker` with a BullMQ `Worker` on `QUEUES.system`.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(worker): BullMQ worker skeleton"`

### Task 10: `apps/portal` and `apps/console` skeletons

**Files:**

- Create: `apps/portal/` and `apps/console/` (Next.js App Router, TypeScript). Each has `app/page.tsx`, `app/api/health/route.ts` and `test/health.test.ts`.

**Interfaces:**

- Produces: `GET /api/health` → `{ status: 'ok', app: 'portal' | 'console' }`.
  - Portal title: "WBPRB Recruitment Portal".
  - Console title: "WBPRB Admin Console".
  - Both set the headers `Content-Security-Policy` (default-src 'self'), `X-Frame-Options: DENY` and `Referrer-Policy: same-origin` in `next.config`.

- [ ] **Step 1: Write the failing test** `health route returns ok`. Import the route `GET` handler and call it. Expect status 200 and the JSON above.
- [ ] **Step 2: Run** `pnpm --filter portal test`. Expected: FAIL. Then commit the red tests: `git commit -m "test(red): <TC IDs>"`. Each test name starts with its test case ID from `docs/superpowers/plans/items/R1-01-monorepo.test-cases.md` (`docs/process/delivery.md` §2 step 4).
- [ ] **Step 3: Implement** both apps.
- [ ] **Step 4: Run** `pnpm test && pnpm build`. Expected: all PASS, and both apps build.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): candidate portal and admin console skeletons"`

### Task 11: Development stack

**Files:**

- Create: `infra/dev/docker-compose.yml`, `infra/dev/postgres/01-databases.sql`, `.env.example`
- Modify: `README.md` (section "Run locally")

**Interfaces:**

- Produces: the services `postgres` (16, port 5432, databases `prb_central` and `prb_drive_dev`), `redis` (7, 6379), `minio` (9000, console 9001, bucket `prb-dev` made by an init container) and `mailpit` (SMTP 1025, UI 8025). `.env.example` has the variable names of Task 6 with local fake values.

- [ ] **Step 1: Write the files.**
- [ ] **Step 2: Run:**
  1. `docker compose -f infra/dev/docker-compose.yml up -d`;
  2. `cp .env.example .env`;
  3. `pnpm --filter api dev`;
  4. `curl -s localhost:3000/health`.

  Expected: `{"status":"ok","group":"candidate",...}`.

- [ ] **Step 3: Commit.** `git commit -m "chore: local development stack"`

### Task 12: Dockerfiles and the full CI pipeline

**Files:**

- Create: `apps/api/Dockerfile`, `apps/worker/Dockerfile`, `apps/portal/Dockerfile`, `apps/console/Dockerfile`, `.dockerignore`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**

- Produces:
  - image names `ghcr.io/ghochangfu/prb-portal-<app>:<short sha>`;
  - each image runs as a non-root user;
  - the API image starts in group `candidate` or `admin` from `API_GROUP`.

- [ ] **Step 1: Write the Dockerfiles.**
  - Multi-stage: `node:24-bookworm-slim` with `pnpm deploy --filter <app> --prod`.
  - `USER node`.
  - Next.js with `output: 'standalone'`.
- [ ] **Step 2: Extend `ci.yml`.**
  - **`lint`** and **`typecheck`** jobs.
  - **`test`:** job services `postgres:16-alpine` (`POSTGRES_PASSWORD: test`, port 5432) and `redis:7-alpine` (port 6379).
    - `TEST_POSTGRES_URL=postgres://postgres:test@localhost:5432/postgres` and `TEST_REDIS_URL=redis://localhost:6379`.
    - `pnpm test:ci` writes JUnit and coverage reports. Upload them as artifacts, and write the coverage summary to the job summary.
  - **`dependency-scan`:** `pnpm audit --prod --audit-level high`, and OSV-Scanner (image `ghcr.io/google/osv-scanner`) with `--lockfile pnpm-lock.yaml`.
  - **`build`:** a matrix job for the 4 apps with `docker/build-push-action`.
    - On pull requests: build only, no push.
    - On `main`: push to GitHub Container Registry, with `permissions: packages: write` for this job only.
  - Only if `main` has protection (Task 4: not now): add `lint`, `typecheck`, `test`, `dependency-scan` and `build` to its required status checks. Without protection, skip this step.
- [ ] **Step 3: Check.** Push the branch and open the pull request. Expected: all jobs pass. The test job shows the counts of the Tasks 6 to 10 tests.
- [ ] **Step 4: Commit.** `git commit -m "ci: tests with services, dependency scans, image builds"`

### Task 13: Item gate and pull request for R1-01

- [ ] **Step 1: Run the item gate.** `item-gate` with `{ itemId: 'R1-01', base: 'main', specSections: ['§5', '§16', '§17'] }`. Repair each confirmed "important" finding. Run it again until none stays.
- [ ] **Step 2: Fill in the pull request template.** Add the gate result. Set R1-01 to `review` in `ROADMAP.md`.
- [ ] **Step 3: After the owner approves and merges:** R1-01 → `done` with the pull request link. Start the planner for R1-02, R1-05 and R1-09. These 3 items do not share files, so they can be built in parallel.

---

## Later items

Each item row in `ROADMAP.md` (R1-02 to R1-36) gets its plan from the `item-planner` agent when the item starts. The planner must use:

- the Global Constraints and the Review Focus of this document;
- the spec sections that the row names;
- the interfaces that R1-01 produces: `loadConfig`, `GROUP_MODULES`, `startPostgres`/`startRedis`, `QUEUES`, the error body and the `x-request-id` header.

Blocked items wait for their open item in spec §19:

- R1-19 waits for the gateway (open item 1).
- R1-32 to R1-34 wait for the cloud (open item 2).
- R1-21 needs the e-Sahaj interface details before its adapter task.
