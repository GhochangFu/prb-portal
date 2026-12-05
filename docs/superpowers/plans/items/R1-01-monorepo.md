# R1-01 Monorepo: item plan

This file is written in ASD-STE100 Simplified Technical English.

R1-01 has its tasks in the build plan:
[2026-12-05-release-1-build-plan.md, Item R1-01](../2026-12-05-release-1-build-plan.md#item-r1-01),
Tasks 5 to 13. This file does not repeat them. It gives:

1. the task that owns each test case of
   [R1-01-monorepo.test-cases.md](R1-01-monorepo.test-cases.md);
2. the design conflicts and the plan changes that the build found.

## 1. Test cases for each task

| Task                                   | Test cases                            | Test files                                                                                |
| -------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Task 5: workspace tooling              | TC-R1-01-41                           | `packages/repo-tests/src/eslint-rules.test.ts`                                            |
| Task 6: `packages/config`              | TC-R1-01-01 to TC-R1-01-09            | `packages/config/src/index.test.ts`                                                       |
| Task 7: `packages/testing`             | TC-R1-01-11 to TC-R1-01-13            | `packages/testing/src/containers.test.ts`                                                 |
| Task 7 Step 6: item-gate result logic  | TC-R1-01-90 to TC-R1-01-96            | `packages/testing/src/item-gate.test.ts`                                                  |
| Item gate repairs (section 3)          | TC-R1-01-42 to TC-R1-01-48            | the test file of the code that each one repairs                                           |
| Task 8: `apps/api`                     | TC-R1-01-14 to TC-R1-01-29            | `apps/api/test/*.test.ts`                                                                 |
| Task 9: `apps/worker`                  | TC-R1-01-30 to TC-R1-01-32            | `apps/worker/test/system.test.ts`                                                         |
| Task 10: `apps/portal`, `apps/console` | TC-R1-01-33 to TC-R1-01-35            | `apps/<app>/test/*.test.ts`, `apps/<app>/e2e/home.spec.ts`                                |
| Task 11: development stack             | TC-R1-01-10, TC-R1-01-38, TC-R1-01-39 | `packages/repo-tests/src/env-example.test.ts`, `dev-stack.test.ts`, `dev-compose.test.ts` |
| Task 12: Dockerfiles and CI            | TC-R1-01-36, TC-R1-01-37, TC-R1-01-40 | `packages/repo-tests/src/images.test.ts`, `ci-workflow.test.ts`                           |

Each test case has one test. The name of the test starts with its ID.

Where the tests run:

- `pnpm test` (Turborepo): the unit and integration tests of each package. The integration tests
  use real PostgreSQL 16 and Redis 7 from `@prb/testing`.
- `pnpm --filter portal test:e2e` and `pnpm --filter console test:e2e`: TC-R1-01-35 (Playwright).
- `pnpm --filter @prb/repo-tests test:images`: TC-R1-01-36 and TC-R1-01-37. The CI job `build`
  runs it for each image that it builds.
- `pnpm --filter @prb/repo-tests test:dev-stack`: TC-R1-01-38. The CI job `dev-stack` runs it.

## 2. Design conflicts and plan changes

No change touches a decision of the design. These are changes to the build plan:

1. **TypeScript 6.0, not 7.** TypeScript 7 is the current major, but `typescript-eslint` 8 supports
   only TypeScript `>=4.8.4 <6.1.0`. The plan requires `strictTypeChecked`, so the build uses
   TypeScript `~6.0.3`.
2. **ES modules everywhere.** NestJS 12 is published only as ES modules. Each package has
   `"type": "module"` and uses `NodeNext`. The API tests use SWC (`unplugin-swc`) because Vitest must
   emit the decorator metadata that NestJS needs.
3. **No `vitest.workspace.ts`.** Vitest 4 removed the workspace file. Each package has its own
   `vitest.config.ts`, and Turborepo runs the tests of each package.
4. **SeaweedFS in place of MinIO in the dev stack.** MinIO does not publish its container images on
   Docker Hub or Quay any more (a pull of `minio/minio` fails). The dev stack uses the SeaweedFS S3
   gateway (`chrislusf/seaweedfs`, Apache 2.0) on port 9000, with the bucket `prb-dev`. Design §17
   uses the object storage of the cloud, and the code will access files through an interface, so
   only the local stack changes. TC-R1-01-38 says "S3 storage" for this reason.
5. **A guard that refuses each route without a public marker** (TC-R1-01-20). The plan has no such
   guard. Design §16 says that each endpoint checks the login on the server. The API has a global
   guard: a route without the `@Public()` marker gets 401 until the identity items (R1-06, R1-07)
   add the real check.
6. **Log redaction of nested fields** (TC-R1-01-28). The plan path `*.password` covers only one
   level. The logger uses a censor function that removes the sensitive keys at each level.
7. **Content-Security-Policy with a nonce** (TC-R1-01-34, TC-R1-01-35). `default-src 'self'` alone
   blocks the inline scripts of Next.js, so the pages do not work. Each web app sets the policy in
   `proxy.ts` with a new nonce for each request (Next.js applies the nonce to its scripts).
   `next.config.ts` sets `X-Frame-Options`, `Referrer-Policy` and `poweredByHeader: false`.
   TC-R1-01-34 checks the policy that `proxy.ts` makes.
8. **Error codes.** The test cases add `not_found`, `bad_request` and `unauthorized` to the
   `internal_error` code of the plan, and `status: 'error'` to the 503 health body. The build uses
   them.
9. **Request ID.** The API makes a new UUID v4 for each request. It does not use a request ID from
   the caller (TC-R1-01-27, legacy problem 1).
10. **Item-gate tests pass at once.** The logic of TC-R1-01-90 to TC-R1-01-96 exists since R1-00. As
    the plan says, each test was checked against a copy of the script with its rule removed: each
    test failed.
11. **Required status checks.** `main` has no protection (build plan Task 4), so Task 12 adds no
    required status checks.
12. **Image build with the Docker CLI, not `docker/build-push-action`.** The session could not get
    read access to that action to pin its commit. The job `build` uses `docker build` and, on a
    push to `main` only, `docker login` and `docker push` with `GITHUB_TOKEN`. This also removes a
    third-party action from the pipeline. TC-R1-01-40 checks the `if` condition of the push step.
13. **Image tests before the push.** The job `build` runs TC-R1-01-36 and TC-R1-01-37 on the image
    that it built, then pushes it (on `main` only). The job `dev-stack` runs TC-R1-01-38. The job
    `test` also runs the Playwright tests (TC-R1-01-35).
14. **Dependency fixes.** `pnpm-workspace.yaml` overrides `glob` (`^14.0.6`) and `minimatch`
    (`^11.0.9`) under `testcontainers > archiver`. `cross-spawn` 7.0.6 (from ESLint; the flaws
    affect Windows only) needs 7.1.1, which the 7-day rule refuses until 2026-12-05 23:10 UTC.
    `osv-scanner.toml` ignores its 3 advisories until 2026-12-12, with the reason. After the
    7 days, add the override `cross-spawn: ^7.1.1` and remove the ignore entries. `minimatch`
    11.0.9 (from ESLint) has an advisory from 2026-12-04 (a `__proto__` key in the options; ESLint
    gives fixed options). Its fix 11.0.10 is refused until 2026-12-07 19:40 UTC, so
    `osv-scanner.toml` ignores it until 2026-12-14. Then raise it to `^11.0.10`.
15. **Optional build secret `extra_ca`.** The Dockerfiles accept the CA bundle of a TLS proxy as a
    build secret, for builds behind a proxy. The secret does not go into an image.
16. **`AppModule.forGroup(config, extraModules)`.** The plan interface is `forGroup(group)`. The
    module also needs the database and Redis URLs for the health check, so it takes the whole
    `AppConfig`, and an optional list of extra modules (for tests). The group still selects the
    modules through `GROUP_MODULES[config.apiGroup]`.

## 3. Item gate

The first gate run found 16 findings: 13 confirmed (2 important, 11 nits), 3 dismissed. The 2
important findings got failing tests first (TC-R1-01-42, TC-R1-01-44) and a repair. These nits
were repaired too: secret fields of an `Error` in the log (TC-R1-01-43), the exact checks of
TC-R1-01-18, TC-R1-01-24, TC-R1-01-29 and TC-R1-01-41, and `persist-credentials: false` on each
checkout of the CI. These nits stay open for later items:

- The worker has no logger yet: a failed job leaves only `failedReason` in Redis (R1-04 or the
  first item with real jobs).
- `loadConfig` has one schema, so the worker needs `API_GROUP` and `PORT` that it does not use.
- An HTTP status without its own code (for example 409) gets the code `bad_request`. The item that
  first uses such a status adds its code.
- `proxy.ts` and `next.config.ts` are the same in the portal and the console. A shared package can
  come when the 2 policies must change together.

The second gate run found 12 findings: 8 confirmed (2 important, 6 nits), 4 dismissed. The 2
important findings got failing tests first (TC-R1-01-45: the PostgreSQL health check of the dev
stack uses TCP; TC-R1-01-46: the summary table of the CI) and a repair. `packages/repo-tests` now
measures coverage with the 80 % limit. These nits were repaired too: the log redaction hides keys
that contain `aadhaar`, `otp`, `apiKey` or `privateKey` (TC-R1-01-28); the 2 web apps send
`Strict-Transport-Security` (TC-R1-01-34); TC-R1-01-19 checks the exact 404 body; the api image
test is a separate file, so the CI matrix jobs of the other images report no skipped test. The
worker settings nit stays open (see above). The TDD-order nit on TC-R1-01-40 is recorded here: the
assertion for the push step changed in the same commit as the CI file (plan change 12).

The third gate run found 9 findings: 7 confirmed (1 important, 6 nits), 2 dismissed. The
important finding got a failing test first (TC-R1-01-47): the error filter gave a 4xx status to
any error with a `status` field, and did not log it. Now only an `HttpException` sets the status;
Nest already maps the errors of the body parser. These nits were repaired too:

- The SQL lint rule now refuses any SQL text in `raw()`, `query()` and `unsafe()` that is not one
  string literal (TC-R1-01-41 is wider). The root `eslint.config.mjs` and `tsconfig.base.json` are
  now `globalDependencies` of Turborepo, so a change to them runs the lint again.
- The worker entry file has a test (TC-R1-01-48). It passed at once, because it tests code that
  was there before.
- The exports that no code used are removed.
- TC-R1-01-29 does not probe the port after the process stopped, because that check could not
  fail. The exit code 1 shows that no server started.

These nits stay open: the probe check of TC-R1-01-36 means something only when the build had the
probe `.env` file (the CI job `build` makes it); the TDD-order nit on TC-R1-01-40 (see above).

The fourth gate run found 10 findings: 5 confirmed (2 important, 3 nits), 5 dismissed. The
important findings:

- `.dockerignore` excluded `.env`, `*.pem` and `*.key` only at the root of the build context.
  Next.js copies `apps/<app>/.env` and `.env.production` into its standalone output, so these files
  went into the portal and console images. A test build showed it. TC-R1-01-49 failed first. Now
  the patterns start with `**/`, and the CI build also puts probe files in `apps/$APP/`, so
  TC-R1-01-36 now fails on an image that holds an app `.env` (checked on the image from before the
  repair).
- TC-R1-01-48 was not red before the code of the worker entry file: the entry file came in Task 9
  without a test. The history cannot change without a rewrite, so a mutation check replaces the red
  step. TC-R1-01-48 must fail on each of 3 mutants of `apps/worker/src/main.ts`: no
  `process.exit(1)` on a bad setting, no `SIGTERM` handler, and exit code 2 on stop. The first
  mutant passed the test, so the test now also refuses a stack trace on stderr. Now all 3 mutants
  fail and the real file passes. This is a deviation from the TDD order of delivery.md §2. The PR
  reports it to the owner.

These nits were repaired: a `Date` in a log line is written as an ISO string (TC-R1-01-50), and the
last 2 unused exports are removed. This nit stays open: `/health` has no rate limit, and it runs a
PostgreSQL query and a Redis ping for each anonymous call. The item that adds the rate limits
(design §16) or the load balancer settings (R1-32) must cover it.

The fifth gate run found 7 findings: 3 confirmed (1 important, 2 nits), 4 dismissed. The important
finding is the TDD order of the worker entry file again (see the fourth run). The reviewer says
that it stays open until the owner approves the deviation, because delivery.md §2 has no exception.
The owner accepted this deviation on 2026-12-05, with the mutation check in place of the red step (see the fourth run). It is not an open finding. The nit "the redaction part `otp` also hides `slotPeriod`
and `rootPath`" was repaired: TC-R1-01-28 failed first, and now `otp` must be a word of the key, or
its start or end. This nit stays open: the API and the worker have the same "load the settings or
exit with code 1" block in `main.ts`. A helper in `@prb/config` can replace both when a third
process needs it.

The sixth gate run found 9 findings: 4 confirmed (1 important, 3 nits), 5 dismissed. The important
finding: the reviewers cannot verify the approval of the TDD deviation from the repository, because
an agent wrote the note above. The owner confirms the approval in the review of the PR. The nit
"the log redaction misses `x-api-key`, database URLs and credentials" was repaired: TC-R1-01-28
failed first, and now the match ignores `-` and `_` and also hides keys with `credential`,
`databaseUrl` or `connectionString`. The `/health` rate limit nit and the TC-R1-01-40 order nit
stay open (see above).
