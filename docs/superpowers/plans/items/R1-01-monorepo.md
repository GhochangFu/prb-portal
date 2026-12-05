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
    `osv-scanner.toml` ignores its 2 advisories until 2026-12-12, with the reason. After the
    7 days, add the override `cross-spawn: ^7.1.1` and remove the ignore entries.
15. **Optional build secret `extra_ca`.** The Dockerfiles accept the CA bundle of a TLS proxy as a
    build secret, for builds behind a proxy. The secret does not go into an image.
