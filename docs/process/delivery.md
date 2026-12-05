# Delivery process: from a roadmap item to a merged change

This document is the rule for each item in [ROADMAP.md](../../ROADMAP.md). It is written in
ASD-STE100 Simplified Technical English. The design is in
[2026-12-05-prb-portal-design.md](../superpowers/specs/2026-12-05-prb-portal-design.md).

## 1. Item states

| State      | Meaning                                                                         | Who changes it             |
| ---------- | ------------------------------------------------------------------------------- | -------------------------- |
| `todo`     | Not started.                                                                    | —                          |
| `blocked`  | Waits for an open item or another item. The row names the cause.                | Lead agent                 |
| `planning` | The planner agent writes the item plan.                                         | Lead agent                 |
| `planned`  | The item plan is in `docs/superpowers/plans/items/`. The lead agent checked it. | Lead agent                 |
| `building` | Work on the branch `item/<id>-<slug>`.                                          | Lead agent                 |
| `review`   | The pull request is open. The gates of §3 run.                                  | Lead agent                 |
| `done`     | Merged into `main`. The row has the pull request link.                          | Lead agent after the merge |

Only one item for each set of files is `building` at a time. Items with no shared files can be
`building` at the same time.

## 2. The steps for each item

1. **Plan (Fable).** The lead agent starts the `item-planner` agent (`.claude/agents/item-planner.md`,
   model `fable`). The planner reads the design, this document, the roadmap row and the code on
   `main`. It writes the item plan with the `superpowers:writing-plans` format to
   `docs/superpowers/plans/items/<id>-<slug>.md`. The lead agent checks the plan against the
   design. A plan that changes a decision of the design goes to the project owner first.
2. **Branch.** `git switch -c item/<id>-<slug> main`.
3. **Build.** The lead agent runs the plan with `superpowers:subagent-driven-development`. Each task
   follows test-driven development: a failing test, the code, a passing test, a commit. When the
   plan has independent tasks, the lead agent uses a workflow to run them in parallel.
4. **Item gate.** The lead agent runs the item-gate workflow (`.claude/workflows/item-gate.js`).
   It runs the reviewers of §3 in parallel and checks each finding. The lead agent repairs each
   confirmed finding and runs the gate again, until the result has `passed: true`: each reviewer
   returned a result (`failedReviewers` is empty) and no confirmed finding is "important".
5. **Pull request.** The lead agent pushes the branch to GitHub and opens a pull request. GitHub
   fills it from `.github/pull_request_template.md`. The CI workflow must pass.
6. **Approval and merge.** The project owner (or the person that the owner names) reviews the
   pull request. The project owner merges it. The lead agent never merges.
7. **Roadmap.** The roadmap row changes to `done`, with the pull request link.

## 3. Definition of done (the gates)

An item is `done` only when all of these are true:

| Gate            | Check                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests           | Each task of the plan has its tests. Unit tests and integration tests (real PostgreSQL and Redis in test containers) pass. No test is skipped.                                                      |
| Coverage        | Line coverage of the changed packages is 80 % or more. The rule engine and the payment code need 95 % or more.                                                                                      |
| Static checks   | `pnpm lint`, `pnpm typecheck` and `pnpm format:check` pass.                                                                                                                                         |
| Code review     | A reviewer agent that did not write the code checks correctness and the design. Each "important" finding is repaired.                                                                               |
| Security review | The `security-review` skill and the security reviewer agent check the change against design §16 and the legacy problems of `docs/discovery/00-summary.md` §5. Each "important" finding is repaired. |
| Spec check      | A reviewer compares the change with the design sections that the item names. A difference is repaired or approved by the project owner.                                                             |
| Audit           | Each data change of the item writes to the audit log, and a test shows it.                                                                                                                          |
| CI              | The GitHub Actions CI passes: lint, types, tests, secret scan, dependency scan, SAST, image build.                                                                                                  |
| Docs            | The item updates the README or the runbook if it adds a command, a setting or an operation.                                                                                                         |

## 4. Rules for the agents

- Never put a secret in the repository, a log, a test file or a message. Use `.env` files that git
  ignores, and the secret manager in the cloud.
- Never connect to a legacy production database. Test data is synthetic.
- Never push to a legacy repository. Push only to the GitHub repository `GhochangFu/prb-portal`.
- Push to the GitLab copy (remote `gitlab`) only when the project owner says so.
- Never merge, push to `main`, or change the protection of `main`.
- GitHub does not protect `main` (private repository on a free account; project owner decision
  2026-12-05). This rule is the only guard. Always work on an item branch and open a pull request.
  Never use `git push --force` to `main`.
- A change to a decision of the design needs the project owner first.
