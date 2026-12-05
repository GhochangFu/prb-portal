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

## Commands

| Command             | Use                       |
| ------------------- | ------------------------- |
| `pnpm install`      | Install the dependencies. |
| `pnpm format:check` | Check the formatting.     |

The application commands come with roadmap item R1-01.

## Source control

- Development: private GitHub repository `GhochangFu/prb-portal` (remote `origin`). Work goes
  through pull requests. GitHub does not protect `main` (private repository on a free account;
  project owner decision 2026-12-05). The agent rules of `docs/process/delivery.md` §4 are the only
  guard: work on an item branch, open a pull request, never push or force-push to `main`.
- Copy: GitLab project `eiipl-learnings/eiipl-india/wbprb/prb-portal` (remote `gitlab`). It is
  updated with `git push gitlab main` only when the project owner asks for it.
