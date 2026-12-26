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

1. **Test cases.** The lead agent starts the `test-designer` agent (`.claude/agents/test-designer.md`).
   It works from the design, not from the plan, and writes the test cases of the item to
   `docs/superpowers/plans/items/<id>-<slug>.test-cases.md`. Each test case has an ID
   `TC-<id>-<nn>`. This step comes before the plan, so the test cases do not follow the plan.
2. **Plan (Fable).** The lead agent starts the `item-planner` agent (`.claude/agents/item-planner.md`,
   model `fable`). The planner reads the design, this document, the roadmap row and the code on
   `main`. It writes the item plan with the `superpowers:writing-plans` format to
   `docs/superpowers/plans/items/<id>-<slug>.md`. The lead agent checks the plan against the
   design. Each test case of step 1 goes into a test step of the task that owns it, with its ID.
   The lead agent checks that no test case is missing. A plan that changes a decision of the design
   goes to the project owner first.
3. **Branch.** `git switch -c item/<id>-<slug> main`.
4. **Build with test-driven development (TDD).** The lead agent runs the plan with
   `superpowers:subagent-driven-development`. Each implementer follows
   `superpowers:test-driven-development`. For each task:
   1. **Red.** Write the tests of the task. The name of each test starts with its test case ID, for
      example `it('TC-R1-05-03 rejects the 6th OTP try', ...)`. Run them and see them fail for the
      expected reason. Commit them: `test(red): TC-R1-05-03, TC-R1-05-04`.
   2. **Green.** Write the minimum code that makes the tests pass. Run all tests of the package.
      Commit: `feat: ...` or `fix: ...`.
   3. **Refactor.** Clean the code with all tests green. Commit if there is a change.

   No product code comes before its failing test. A bug found later gets a failing test first, then
   the repair. When the plan has independent tasks, the lead agent uses a workflow to run them in
   parallel.

5. **Item gate.** The lead agent runs the item-gate workflow (`.claude/workflows/item-gate.js`).
   It runs the reviewers of §3 in parallel and checks each finding. The lead agent repairs each
   confirmed finding and runs the gate again, until the result has `passed: true`: each reviewer
   returned a result (`failedReviewers` is empty) and no confirmed finding is "important".
6. **Pull request.** The lead agent pushes the branch to GitHub and opens a pull request. GitHub
   fills it from `.github/pull_request_template.md`. The CI workflow must pass.
7. **Approval and merge.** The project owner (or the person that the owner names) reviews the
   pull request. The project owner merges it, or tells the lead agent to merge that pull request.
   The lead agent merges only on that instruction, and only after the CI passes.
8. **Roadmap.** The roadmap row changes to `done`, with the pull request link.

## 3. Definition of done (the gates)

An item is `done` only when all of these are true:

| Gate            | Check                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests           | Each test case of the item test-case file has a test whose name has its ID. Unit, integration (real PostgreSQL and Redis in test containers) and end-to-end tests pass. No test is skipped. The `test-reviewer` agent runs them. |
| TDD             | For each task, the `test(red)` commit with the failing tests comes before the code commit. The `test-reviewer` agent checks the order in `git log`.                                                                              |
| Coverage        | Line coverage of the changed packages is 80 % or more. The rule engine and the payment code need 95 % or more.                                                                                                                   |
| Static checks   | `pnpm lint`, `pnpm typecheck` and `pnpm format:check` pass.                                                                                                                                                                      |
| Code review     | The `code-reviewer` agent, which did not write the code, checks correctness, data integrity, module boundaries and maintainability. Each "important" finding is repaired.                                                        |
| Security review | The `security-review` skill and the security reviewer agent check the change against design §16 and the legacy problems of `docs/discovery/00-summary.md` §5. Each "important" finding is repaired.                              |
| Spec check      | A reviewer compares the change with the design sections that the item names. A difference is repaired or approved by the project owner.                                                                                          |
| Audit           | Each data change of the item writes to the audit log, and a test shows it.                                                                                                                                                       |
| CI              | The GitHub Actions CI passes: lint, types, tests, secret scan, dependency scan, SAST, image build.                                                                                                                               |
| Docs            | The item updates the README or the runbook if it adds a command, a setting or an operation.                                                                                                                                      |

## 4. Rules for the agents

- Never put a secret in the repository, a log, a test file or a message. Use `.env` files that git
  ignores, and the secret manager in the cloud.
- Never connect to a legacy production database. Test data is synthetic.
- Never push to a legacy repository. Push only to the GitHub repository `GhochangFu/prb-portal`.
- Push to the GitLab copy (remote `gitlab`) only when the project owner says so.
- Never push to `main` or change the protection of `main`. Merge a pull request only when the
  project owner says so for that pull request (§2 step 7).
- GitHub protects `main` (project owner decision 2026-12-26; before, it had no protection). For all
  accounts, also the owner's: each change needs a pull request, and the 24 checks of `ci` must be
  green. A force push to `main` and the deletion of `main` are refused. Always work on an item branch.
- The protection does not check who approves: it asks for 0 approvals, because the agents open pull
  requests with the account of the owner, and GitHub does not let an author approve. So the word of
  the project owner for each merge stays a rule for persons and agents.
- The protection has the names of the 24 checks. An item that adds, renames, splits or removes a job
  of `ci` says this in its pull request, and the owner approves the change of the list. A name that
  is in the list but not in `ci` blocks each merge.
- On a free account, GitHub protects a branch only in a public repository. Before the repository
  becomes private, the account needs GitHub Pro, or `main` loses the protection.
- A change to a decision of the design needs the project owner first.
