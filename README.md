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

| Path                  | Content                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| `apps/api`            | NestJS API. One code base, 2 deployment groups: `API_GROUP=candidate` or `admin`. |
| `apps/worker`         | BullMQ worker for the queue jobs.                                                 |
| `apps/portal`         | Next.js candidate portal.                                                         |
| `apps/console`        | Next.js admin console.                                                            |
| `packages/config`     | `loadConfig()`: typed and validated settings.                                     |
| `packages/testing`    | `startPostgres()`, `startRedis()` for integration tests.                          |
| `packages/repo-tests` | Checks of the repository files, the images and the dev stack.                     |
| `infra/dev`           | Local development stack (Docker Compose).                                         |

## Commands

| Command                                        | Use                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| `pnpm install`                                 | Install the dependencies.                                        |
| `pnpm build`                                   | Build all packages and apps.                                     |
| `pnpm lint`                                    | ESLint.                                                          |
| `pnpm typecheck`                               | TypeScript checks.                                               |
| `pnpm test`                                    | Unit and integration tests (Docker, or the `TEST_*_URL` below).  |
| `pnpm format:check`                            | Check the formatting.                                            |
| `pnpm --filter portal test:e2e`                | Browser test of the portal (after `pnpm build`). Also `console`. |
| `pnpm --filter @prb/repo-tests test:images`    | Checks of the 4 images (after `docker build`, see `IMAGES`).     |
| `pnpm --filter @prb/repo-tests test:dev-stack` | Starts the dev stack and checks it, then stops it.               |

The integration tests use real PostgreSQL 16 and Redis 7. Without settings, they start containers
with Testcontainers (Docker must run). To use servers that already run, set `TEST_POSTGRES_URL`
and `TEST_REDIS_URL` (the CI does this).

## Run locally

1. Start the development stack: PostgreSQL 16 (port 5432, databases `prb_central` and
   `prb_drive_dev`), Redis 7 (6379), S3 storage (SeaweedFS, 9000, bucket `prb-dev`) and Mailpit
   (SMTP 1025, web 8025). Each port is on `127.0.0.1` only.

   ```sh
   docker compose -f infra/dev/docker-compose.yml up -d --wait
   ```

2. Copy the settings. `.env.example` has fake values only. Git ignores `.env`.

   ```sh
   cp .env.example .env
   ```

3. Start the API (group `candidate`; set `API_GROUP=admin` for the admin group) and check it.

   ```sh
   pnpm install && pnpm build
   pnpm --filter api dev
   curl -s localhost:3000/health
   ```

   Expected: `{"status":"ok","group":"candidate","checks":{"postgres":"up","redis":"up"}}`.

4. Stop the stack: `docker compose -f infra/dev/docker-compose.yml down`.

## Settings

| Variable               | Values                                      |
| ---------------------- | ------------------------------------------- |
| `NODE_ENV`             | `development`, `test` or `production`       |
| `API_GROUP`            | `candidate` or `admin`                      |
| `PORT`                 | 1 to 65535                                  |
| `CENTRAL_DATABASE_URL` | `postgres://` or `postgresql://` URL        |
| `REDIS_URL`            | `redis://` or `rediss://` (TLS) URL         |
| `LOG_LEVEL`            | `fatal`, `error`, `warn`, `info` or `debug` |

A bad or missing setting stops the service with exit code 1. The message names the variables and
never shows a value.

## Source control

- Development: private GitHub repository `GhochangFu/prb-portal` (remote `origin`). Work goes
  through pull requests. GitHub does not protect `main` (private repository on a free account;
  project owner decision 2026-12-05). The agent rules of `docs/process/delivery.md` §4 are the only
  guard: work on an item branch, open a pull request, never push or force-push to `main`.
- Copy: GitLab project `eiipl-learnings/eiipl-india/wbprb/prb-portal` (remote `gitlab`). It is
  updated with `git push gitlab main` only when the project owner asks for it.
