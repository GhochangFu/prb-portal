# R1-24 Admin console shell and live dashboard: item plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each task follows superpowers:test-driven-development.

**Goal:** A staff member signs in to the admin console with the password and the TOTP code, sees only the functions of the role, and reads the live drive statistics of R1-04 on a dashboard. The admin group gets 2 new read routes with a permission check and an audit event.

**Architecture:**

- `packages/summary` gets 2 read functions for `drive_statistic`, `drive_statistic_run` and `drive_database`. Only this package reads these tables (repository test TC-R1-04-64).
- `apps/api` gets the module `dashboard` in the admin group: `GET /admin/v1/dashboard/drives` and `GET /admin/v1/dashboard/drives/:driveCode/statistics`. Each read is 1 `withAudit` with no data change.
- `StaffGuard` gets 1 small change: a request with the header `X-Prb-Background: 1` does not move the idle end (owner question Q4, option A).
- `apps/console` follows the portal pattern (planner decision P16 of R1-12). The load balancer serves `/admin/v1/*` on the console origin. The console server (`proxy.ts` and the server pages) calls `ADMIN_API_URL` with only the cookie `__Host-prb_staff` and no cache. The browser code calls `/admin/v1/...` on the same origin. The console has no database and no Redis.
- `proxy.ts` of the console checks the session for each page request with `GET /admin/v1/me` and gives the `303` answers. The pages only show data.
- The sign-in, enrolment, password and sign-out screens are client components. They call the R1-07 routes directly. The TOTP secret and the recovery codes go from the admin group to the browser. They never go through the console server.

**Tech Stack:** TypeScript, Node.js 24, NestJS 12, Kysely, Next.js 16.4 (App Router, `proxy.ts` on the Node.js runtime), React 19, `@prb/ui`, Vitest, Testcontainers, Playwright (Chromium), axe. The documents of this Next.js version are in `node_modules/next/dist/docs/`. Read `01-app/03-api-reference/03-file-conventions/proxy.md`, `error.md` and `not-found.md` before the console code: this version differs from older versions.

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §11.2 item 3, §6.4, §10, §14, §16, §16.1. Test cases: `docs/superpowers/plans/items/R1-24-admin-console.test-cases.md` (TC-R1-24-01 to TC-R1-24-80). Process: `docs/process/delivery.md`.

**Branch:** `claude/focused-hypatia-41ihui` (lead decision: not `item/R1-24-admin-console`).

---

## Global Constraints

These lines come from the build plan. They apply to each task.

- No dynamic SQL from user input. All queries use parameters (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16).
- A module never reads the tables of another module (spec §5.1). Only `packages/summary/src` uses `drive_statistic` and `drive_statistic_run`.
- No secret in code, configuration files, tables, logs or test fixtures (spec §16). Test passwords come from `testPassword()` of `@prb/testing`.
- Every data change writes to the audit log (spec §14). R1-24 changes no data. Each dashboard read writes 1 `audit_event` and 0 `audit_change` rows.
- Error responses show no technical detail (spec §16).
- Test data is synthetic.

Constraints of the lead for this item:

- Do not change `apps/portal`, `.github/workflows/ci.yml`, `packages/config` or the app bootstraps. The only bootstrap change is the new module in `apps/api/src/groups.ts`.
- No migration. No new permission: use `dashboard.read`. Do not change `allows`, `checkGrant` or the catalogue of `packages/staff/src/catalogue.ts`.
- The console is English only.
- Each task: red tests with their IDs, a `test(red): ...` commit, the code, a `feat: ...` commit.
- Each commit message ends with these 2 lines:

  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FvWvKEDESqyWKqqRKCHBKh
  ```

## Review Focus

No line of the Review Focus of the build plan names R1-24. This plan has no test step from that list.

The reviewers must look at these points of this item:

1. A caller without `dashboard.read` gets no count and cannot learn which drive codes exist (TC-R1-24-35, TC-R1-24-44).
2. The console never decides a permission alone. `proxy.ts` asks the admin group for each page request, and the admin group checks each call again (TC-R1-24-36).
3. The automatic refresh does not keep a session alive (TC-R1-24-65).
4. No token, TOTP secret, recovery code or password is in a URL, a log line, `localStorage` or a console server answer (TC-R1-24-04, TC-R1-24-17, TC-R1-24-74).

---

## Planner decisions

| ID  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Q7 is resolved as the lead said: the portal pattern. The browser forms call `/admin/v1/*` on the same origin. `proxy.ts` and the server pages call `ADMIN_API_URL`. I found no reason that this fails. It has 1 effect: some test cases name a status of a console page for a form. That status is now the status of the call to the admin group. See "Changes to the test cases".                                                                                                                                                                                                                                                    |
| D2  | The sign-in, enrolment, password change and sign-out need JavaScript, as the profile forms of the portal. The dashboard read works with no JavaScript (TC-R1-24-63). See owner question Q8.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D3  | A notice on `/sign-in` comes from the query `notice`. The closed list: `session-ended`, `signed-out`, `pending-ended`. Each other value shows no notice. No flash cookie: TC-R1-24-68 allows no new cookie.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D4  | `proxy.ts` gives each status that a page cannot give: `303` with `NextResponse.redirect(url, 303)`, and `403` and `503` with `NextResponse.rewrite(url, { status })` to the pages `/view/no-access` and `/view/unavailable`. `404` comes from `notFound()` and `app/dashboard/not-found.tsx`. `500` comes from `app/error.tsx` (as `apps/portal/app/error.tsx`). Task 7 step 1 is a probe of the rewrite status. I read `resolve-routes.js` of Next.js 16.4.6: it sets `res.statusCode` from the proxy answer before the render, and it gives the status of a redirect. I did not run it. If the probe fails, stop and tell the lead. |
| D5  | The console keeps no state of a user. The recovery codes are in React state only. A reload of `/sign-in/recovery-codes` shows "The recovery codes are shown only 1 time" and no codes (lead decision for TC-R1-24-20 (a)).                                                                                                                                                                                                                                                                                                                                                                                                            |
| D6  | `GET /admin/v1/dashboard/drives` gives `403` when no drive is visible **and** `allows(role, grants, 'dashboard.read', { kind: 'all' })` is false. A `super_admin` or a `prb_admin` with no ready drive gets `200 { "drives": [] }` (the state of TC-R1-24-57).                                                                                                                                                                                                                                                                                                                                                                        |
| D7  | The statistics come from 1 SQL statement (1 snapshot in `read committed`). So no answer mixes old and new rows (TC-R1-24-47), and no transaction option is necessary.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D8  | The console server sends the client address to the admin group: the last entry of `X-Forwarded-For` of the page request (1 trusted hop, the load balancer of design §16.1). A last entry that is not an IP address gives `400`. No header: the console sends no `X-Forwarded-For`. It also sends the `User-Agent` of the browser. See owner question Q9.                                                                                                                                                                                                                                                                              |
| D9  | `ADMIN_API_URL` is checked at its first use, not at the start. The health route and the image test of R1-01 need no setting. A bad value gives the `503` page and 1 log line.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D10 | The select "Drive" is a `GET` form on the dashboard page (`SelectField` and the button "Show"). The console does not give `drives` to `ConsoleShell`, so the page has 1 select "Drive". The header `DriveSwitch` of R1-38 has no form and cannot work with no JavaScript.                                                                                                                                                                                                                                                                                                                                                             |
| D11 | 2 small additions to `packages/ui` are necessary: `Figure.today` becomes optional (TC-R1-24-67 allows no "+… today"), and `ConsoleStaff` gets `nameLang` (TC-R1-24-80 needs `lang="bn"` on a Bengali name).                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D12 | `packages/staff/package.json` gets the export `./catalogue`. The console imports `allows` from `@prb/staff/catalogue` only. The root entry of `@prb/staff` imports the store and the password hasher: these must not go into the console bundle. The rules do not change.                                                                                                                                                                                                                                                                                                                                                             |
| D13 | The integration test cases that use the console run in Playwright with no browser (the fixture `request`), in `pnpm --filter console test:e2e`. They need the built console, which the CI builds only in the group `e2e`. The integration test cases of the 2 new routes run in `pnpm --filter api test` with supertest.                                                                                                                                                                                                                                                                                                              |
| D14 | In the e2e run, the browser origin is `http://127.0.0.1:3102` (the value of the test-case file). A launcher starts the one-origin proxy on 3102 and `next start` on 3106. The admin group `M` has 3107. `ADMIN_API_URL` is `http://127.0.0.1:3108`, a forwarder to `M` that can give a fault (TC-R1-24-71). A control server has 3109. The ports 3100, 3101, 3103, 3104 and 3105 are in use.                                                                                                                                                                                                                                          |

**Chromium and the `Secure` `__Host-` cookie.** The portal e2e uses the origin `http://localhost:3100` (`apps/portal/e2e/profile/proxy.ts`, `E2E_ORIGIN`), not `127.0.0.1`. `.env.example` has `CONSOLE_ORIGIN=http://localhost:3102`. So the repository shows that `localhost` works. It does not show `127.0.0.1`. I had no shell and no browser in this session, so I did not run the check. Task 6 has the check as a test. If Chromium or `page.request` does not keep the cookie on `http://127.0.0.1:3102`, change the constant `E2E_ORIGIN` to `http://localhost:3102` (1 line) and tell the lead: the value `CONSOLE_ORIGIN` of `W` then changes.

## Changes to the test cases (for the lead)

The planner writes only this file. The lead must change these lines in the test-case file, or accept them here. Each test of the plan uses the value of this table.

| Test case               | Change                                                                                                                                                                                                                                       | Cause               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Notes, drive list route | `403` only when no drive is visible and the caller has no `dashboard.read` for `all`.                                                                                                                                                        | D6                  |
| TC-R1-24-02             | The scan of `.next/static` uses the build of the e2e run. It looks for `ADMIN_API_URL`, `document.cookie`, `api-internal.test` and `127.0.0.1:3108`. "No dependency" means the list `dependencies`; the test tools are in `devDependencies`. | D13, CI not changed |
| TC-R1-24-03             | The header control "Sign out" is a link with the look of a button (`ConsoleShell` of R1-38).                                                                                                                                                 | R1-38               |
| TC-R1-24-08             | Level `e2e`. With `M` stopped, `POST /admin/v1/session` gives `502` from the proxy (the load balancer in production). The page shows the text. No console log line: the console server is not in this call. TC-R1-24-31 has the log line.    | D1                  |
| TC-R1-24-13             | `POST /admin/v1/session/second-factor` gives `401`. The page goes to `/sign-in?notice=pending-ended`. The pending cookie ends by its `Max-Age`; no answer clears it.                                                                         | D1, D3              |
| TC-R1-24-14             | `/sign-in/recovery-codes` with a session cookie and no pending cookie gives `200` with the text of D5.                                                                                                                                       | D5                  |
| TC-R1-24-18, -19, -22   | Level `e2e`. The status (`409`, `401`, `422`) is the status of the call to the admin group. TC-R1-24-22 (b): the page goes to `/dashboard`.                                                                                                  | D1                  |
| TC-R1-24-20 (a)         | The reload shows "The recovery codes are shown only 1 time" and no codes.                                                                                                                                                                    | Lead                |
| TC-R1-24-25, -26, -27   | The `Location` ends with `&notice=session-ended`.                                                                                                                                                                                            | D3                  |
| TC-R1-24-26 (c)         | `200` up to `T0+28799`; the `303` at `T0+28800`. R1-07 ends a session at 28800 s (TC-R1-07-48).                                                                                                                                              | R1-07               |
| TC-R1-24-28             | The button of the page `/sign-out` sends 1 `DELETE /admin/v1/session`. The URL is `/sign-in?notice=signed-out`.                                                                                                                              | D1, D3              |
| TC-R1-24-29             | (a) the button is not in a `POST` form. (b), (c), (d) are `DELETE /admin/v1/session`: `403`, `403`, `204`. "M gets no `DELETE`" becomes "the session stays".                                                                                 | D1                  |
| TC-R1-24-30             | Both answers are `204`.                                                                                                                                                                                                                      | D1                  |
| TC-R1-24-54             | The select "Drive" is on the dashboard page.                                                                                                                                                                                                 | D10                 |
| TC-R1-24-59             | The text for `T0-301` has `15:24` (the minute of the time, not rounded). See Q10.                                                                                                                                                            | Task 8              |
| TC-R1-24-65             | The automatic refresh at `T0+900` gives `401`.                                                                                                                                                                                               | R1-07               |
| TC-R1-24-69             | The calls go to the admin group. Each gives `403` from the R1-07 guard. "M gets no request" becomes "the audit counts and the Redis keys do not change".                                                                                     | D1                  |
| TC-R1-24-70             | The test is the trusted hop: it sends the request with `X-Forwarded-For` directly to `next start` and to `M`. (c) gives `400`.                                                                                                               | D8                  |
| TC-R1-24-71             | No test hook in the product code. The forwarder answers `GET /admin/v1/dashboard/drives` with `200` and the text `db password=x`; the page throws.                                                                                           | D14                 |

---

## File structure

```
packages/summary/src/read.ts                 new: readDashboardDrives, readDriveStatistics
packages/summary/src/index.ts                export the 2 functions and their types
packages/summary/test/read.test.ts           new
packages/staff/package.json                  export "./catalogue" (D12)
packages/ui/src/console/FigureRow.tsx        today optional (D11)
packages/ui/src/console/ConsoleShell.tsx     ConsoleStaff.nameLang (D11)
apps/api/package.json                        dependency @prb/summary
apps/api/src/groups.ts                       admin: DashboardModule
apps/api/src/dashboard/drive-scope.ts        new: visibleDrives
apps/api/src/dashboard/dashboard.service.ts  new
apps/api/src/dashboard/dashboard.controller.ts new
apps/api/src/dashboard/dashboard.module.ts   new
apps/api/src/staff/staff.guard.ts            the background header (Q4)
apps/api/test/staff-world.ts                 useStaffWorld({ drives })
apps/api/test/dashboard-world.ts             new: W for the API tests, the seed ST
apps/api/test/dashboard-*.test.ts            new
apps/console/package.json                    dependencies, devDependencies, script dev:origin
apps/console/proxy.ts                        the session check and the statuses
apps/console/app/layout.tsx                  the signed-in shell
apps/console/app/page.tsx                    the home page
apps/console/app/error.tsx, global-error.tsx new
apps/console/app/view/no-access/page.tsx, app/view/unavailable/page.tsx   new
apps/console/app/sign-in/page.tsx, sign-in/code/page.tsx, sign-in/set-up/page.tsx,
  sign-in/recovery-codes/page.tsx, account/password/page.tsx, sign-out/page.tsx   new
apps/console/app/dashboard/page.tsx, dashboard/not-found.tsx   new
apps/console/components/sign-in/*.tsx        SignInForm, CodeForm, EnrolmentFlow, PasswordForm, SignOutButton
apps/console/components/dashboard/*.tsx      DashboardFigures, DashboardLive, DriveForm
apps/console/lib/console-env.ts              the only file that reads process.env
apps/console/lib/admin-api.server.ts         the only server file that calls the admin group
apps/console/lib/admin-api.client.ts         the only browser file that calls the admin group
apps/console/lib/messages.ts, forms.ts, return-to.ts, navigation.ts, dashboard-view.ts,
  request-info.ts, staff-context.ts, log.ts  new
apps/console/test/*.test.ts(x)               new unit tests
apps/console/e2e/admin/                      ports.ts, one-origin.ts, console-server.ts, services.ts,
  services.setup.ts, services.teardown.ts, state.ts, control.ts, world.ts, fixtures.ts, pages.ts, *.spec.ts
apps/console/playwright.config.ts            the launcher and the projects admin-setup, admin-teardown, admin
README.md, .env.example, ROADMAP.md          Task 12
```

## Task order

| Task | Name                                                 | Needs   | Can run at the same time as |
| ---- | ---------------------------------------------------- | ------- | --------------------------- |
| 1    | Read functions of `@prb/summary`                     | —       | 3, 4, 5                     |
| 2    | Dashboard routes of the admin group                  | 1       | 8                           |
| 3    | Guard: background request                            | —       | 1, 4, 5                     |
| 4    | Small additions to `@prb/ui` and `@prb/staff`        | —       | 1, 3, 5                     |
| 5    | Console: settings, messages, form checks, `returnTo` | —       | 1, 3, 4                     |
| 6    | Console e2e harness                                  | 2, 3, 5 | —                           |
| 7    | Console server: `proxy.ts`, shell, status pages      | 6, 8    | —                           |
| 8    | Console: navigation and dashboard functions          | 4, 5    | 2                           |
| 9    | Sign-in screens                                      | 7       | 10                          |
| 10   | Dashboard screen                                     | 7       | 9                           |
| 11   | Accessibility, headers and language                  | 9, 10   | —                           |
| 12   | Docs and roadmap                                     | 11      | —                           |

Batch 1: tasks 1, 3, 4, 5 at the same time (4 different packages or file sets; task 3 and task 1 touch no shared file). Batch 2: tasks 2 and 8 at the same time. Then task 6. Then task 7. Batch 3: tasks 9 and 10 at the same time. Then 11, then 12. Tasks 9 and 10 add spec files and components in different folders. Both change `lib/admin-api.client.ts`, `test/admin-api-client.test.ts` and can change `e2e/admin/pages.ts`: the second one to merge must rebase. Only tasks 5 and 6 change `apps/console/package.json`, and task 9 adds `qrcode`.

Before the first task:

- [ ] `git switch claude/focused-hypatia-41ihui` and `git pull --ff-only`. Do not make a branch `item/...`.
- [ ] `pnpm install --frozen-lockfile` and `pnpm turbo run build --filter=api... --filter=console...`.

---

### Task 1: Read functions of `@prb/summary`

**Files:** Create `packages/summary/src/read.ts`, `packages/summary/test/read.test.ts`. Modify `packages/summary/src/index.ts`.

**Interfaces:**

```ts
import type { Kysely, Transaction } from 'kysely';

export interface DashboardDrive {
  driveCode: string;
  calculatedAt: Date | null;
}
export interface StatisticCount {
  value: string | null;
  count: number;
}
export interface DriveStatisticsView {
  driveCode: string;
  calculatedAt: Date | null;
  applications: number;
  byStage: StatisticCount[];
  byState: StatisticCount[];
  byCategory: StatisticCount[];
  byGender: StatisticCount[];
  byDistrict: StatisticCount[];
  byPost: StatisticCount[];
}
type Reader = Kysely<unknown> | Transaction<unknown>;

// The drives with state 'ready', in "C" order of drive_code. It does not read drive_statistic.
export function readDashboardDrives(db: Reader): Promise<DashboardDrive[]>;
// undefined: the code does not match DRIVE_CODE_PATTERN (no SQL), the drive is not in
// drive_database, or its state is not 'ready'.
export function readDriveStatistics(
  db: Reader,
  driveCode: string,
): Promise<DriveStatisticsView | undefined>;
```

- [ ] **Step 1: Write the failing tests** in `packages/summary/test/read.test.ts`. Use `startSummaryWorld()` of `test/support/world.ts`, `world.stateA('kpc26', 'kpsi26', 'wbpc26')`, and inserts as `prb_migrator` for the registry rows `wbps26` (`creating`) and `wbx26` (`failed`) (as `addUnreadyDrives` of `@prb/test-world`). Write the seed `ST` of the test-case file with `insertStatisticRows` and an insert of the run row with the given `calculated_at`, in `withAudit` as `prb_app`.
  - `TC-R1-24-38 (read) lists only the ready drives with the run time`: `readDashboardDrives` gives `kpc26` (null), `kpsi26` (`2026-12-08T09:59:30.000Z`), `wbpc26` (`2026-12-08T09:59:40.000Z`), in this order; no `wbps26`, no `wbx26`.
  - `TC-R1-24-39 (read) gives the sums of each column`: `readDriveStatistics(db, 'kpsi26')` is deep-equal to `KPSI26_BODY` with `calculatedAt` as a `Date`. `applications` is equal to the sum of each list.
  - `TC-R1-24-40 (read) a drive with no row and no run row`: `calculatedAt` null, `applications` 0, each list `[]`.
  - `TC-R1-24-41 (read) a run row with 0 applications`: `calculatedAt` `2026-12-08T09:59:50.000Z`, `applications` 0, each list `[]`.
  - `TC-R1-24-42 (read) a code that is not a ready drive gives undefined`: `zz99`, `wbps26`, `wbx26`, `KPSI26`, `kpsi26'--`, `kpsi26 or 1=1`, `a` + 52 × `b`, `a` + 53 × `b`, `'\u0000'`. Each gives `undefined`. The rows of `drive_statistic` do not change.
  - `TC-R1-24-47 (read) does not wait for the lock of the job`: a second connection holds `lockDriveStatistics` and writes new rows (200) and the run row (`T0`), not committed. The read answers in less than 1 s with `KPSI26_BODY`. After the commit: `applications` 200 and `calculatedAt` `2026-12-08T10:00:00.000Z`.
  - `TC-R1-24-49 (read) the largest count has no overflow`: 2 rows of 2147483647 give `applications` 4294967294 and 2 `byPost` entries of 2147483647.
  - `TC-R1-24-50 (read) keeps the Bengali text`: the row with `দার্জিলিং` and `কনস্টেবল` (NFC), count 4; the values are equal to the stored text; `applications` 169.
- [ ] **Step 2: Run** `pnpm --filter @prb/summary exec vitest run test/read.test.ts`. Expected: FAIL, `readDashboardDrives` is not exported.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-38, -39, -40, -41, -42, -47, -49, -50 (read functions)`.
- [ ] **Step 4: Write the code.** Each value is a parameter of a `sql` template of Kysely.
  - `readDashboardDrives`: `select d.drive_code, r.calculated_at from public.drive_database d left join public.drive_statistic_run r on r.drive_code = d.drive_code where d.state = 'ready' order by d.drive_code collate "C"`.
  - `readDriveStatistics`: return `undefined` when `!DRIVE_CODE_PATTERN.test(driveCode)`. Then 1 statement:

    ```sql
    with g as (
      select grouping(s.stage, s.state, s.category, s.gender, s.district, s.post) as dims,
             s.stage, s.state, s.category, s.gender, s.district, s.post,
             pg_catalog.sum(s.application_count)::text as total
        from public.drive_statistic s
       where s.drive_code = ${driveCode}
       group by grouping sets ((s.stage), (s.state), (s.category), (s.gender), (s.district), (s.post), ())
    )
    select d.state, r.calculated_at,
           (select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(g)), '[]'::jsonb) from g) as groups
      from public.drive_database d
      left join public.drive_statistic_run r on r.drive_code = d.drive_code
     where d.drive_code = ${driveCode}
    ```

    The values of `dims`: 31 stage, 47 state, 55 category, 59 gender, 61 district, 62 post, 63 total. No row or `state <> 'ready'`: `undefined`. `count` is `Number(total)`; a null total is 0. The order of each list: `count` from high to low, then `value` in code point order (`a < b`), `null` last. Do not use `localeCompare`.

  - Export the 2 functions and the 3 types from `src/index.ts`.
- [ ] **Step 5: Run** `pnpm --filter @prb/summary test` and `pnpm --filter @prb/repo-tests exec vitest run src/summary-boundaries.test.ts`. Expected: PASS. `READ_ONLY_FILES` stays empty.
- [ ] **Step 6: Commit** `feat: read functions of the drive statistics for the dashboard`.

---

### Task 2: Dashboard routes of the admin group

**Files:** Create `apps/api/src/dashboard/drive-scope.ts`, `dashboard.service.ts`, `dashboard.controller.ts`, `dashboard.module.ts`, `apps/api/test/dashboard-world.ts`, `dashboard-scope.unit.test.ts`, `dashboard-routes.test.ts`, `dashboard-access.test.ts`, `dashboard-audit.test.ts`. Modify `apps/api/package.json` (`"@prb/summary": "workspace:*"` in `dependencies`), `apps/api/src/groups.ts`, `apps/api/test/staff-world.ts`, `apps/api/test/staff-routes.test.ts`.

**Interfaces that exist (do not change):** `RequirePermission(code, scope)` and `StaffSession()` of `src/staff/access.decorators.ts`; `staffOf(req)` of `src/staff/request.ts`; `auditContextOf(req, action)` and `AuditAction` of `src/audit/request-audit.ts`; `withAudit(db, context, fn, options?)` of `@prb/audit`; `CodedHttpException`, `LOGGER`, `requestIdOf` of `@prb/http`; `allows(role, grants, code, target)` of `@prb/staff`; `STAFF_RUNTIME` and `StaffRuntime.db`.

**New interfaces:**

```ts
// drive-scope.ts
export function visibleDrives<T extends { driveCode: string }>(
  drives: readonly T[], can: (driveCode: string) => boolean): T[];

// dashboard.service.ts
export interface DashboardCall {
  actor: StaffAccount; grants: readonly StaffGrant[];
  auditOf: (action: AuditAction) => AuditContext; requestId: string | null;
}
export interface DrivesBody { drives: { driveCode: string; calculatedAt: string | null }[] }
export interface StatisticsBody { driveCode: string; calculatedAt: string | null; applications: number;
  byStage: StatisticCount[]; byState: StatisticCount[]; byCategory: StatisticCount[];
  byGender: StatisticCount[]; byDistrict: StatisticCount[]; byPost: StatisticCount[] }
@Injectable() export class DashboardService {
  drives(call: DashboardCall): Promise<DrivesBody>;            // 403, or 200
  statistics(call: DashboardCall, driveCode: string): Promise<StatisticsBody>; // 404 drive_not_found
}

// dashboard.controller.ts: @Controller('admin/v1/dashboard')
@StaffSession() @Get('drives') drives(@Req() req): Promise<DrivesBody>
@RequirePermission('dashboard.read', { kind: 'drive', drive: 'driveCode' })
@Get('drives/:driveCode/statistics') statistics(@Param('driveCode') driveCode: string, @Req() req): Promise<StatisticsBody>
```

- [ ] **Step 1: Test world.** In `staff-world.ts`, add the option `useStaffWorld(options: { drives?: string[] } = {})`; the default stays `[D1, D2]`. In `dashboard-world.ts`: `useDashboardWorld()` calls `useStaffWorld({ drives: ['kpc26', 'kpsi26', 'wbpc26'] })`, adds the registry rows `wbps26` (`creating`) and `wbx26` (`failed`) one time, deletes the rows of `drive_statistic` and `drive_statistic_run` before each test (`pg.guardOff`), gives `GRANT SELECT` on `drive_statistic` back to `prb_app` before each test, and exports `seedST(w)`, `KPSI26_BODY`, `DRIVES = '/admin/v1/dashboard/drives'`, `stats(code)`, and the accounts `PA1` (`ANITA ROY`), `PA2`, `PU4`, `SB` with `w.seedAccount`.
- [ ] **Step 2: Write the failing tests.**
  - `dashboard-scope.unit.test.ts`:
    - `TC-R1-24-45 (b) the filter keeps only the drives that the check allows`: with a double that is true only for `kpsi26`, `visibleDrives` of `kpc26`, `kpsi26`, `wbpc26` gives `['kpsi26']`.
    - `TC-R1-24-45 (c) the guard refuses a drive outside the scope`: `vi.mock('@prb/staff')` keeps the module and replaces `allows` with a double that is true only for (`dashboard.read`, drive `kpsi26`), and `findStaffById` and `activeGrantsOf` with a `prb_user` account with 2FA. Make `StaffGuard` with a `Reflector`, a silent logger and a runtime whose `sessions.use` gives a record. An `ExecutionContext` for `DashboardController.prototype.statistics` with `params.driveCode = 'wbpc26'` rejects with `ForbiddenException` (so Nest does not call the service). With `kpsi26` it resolves `true`.
  - `dashboard-routes.test.ts`:
    - `TC-R1-24-45 (a) the 2 routes have exactly their marker`: from `m.app.get(StaffRouteCheck).routes()`: the statistics route has `access` equal to `[{ kind: 'permission', code: 'dashboard.read', scope: { kind: 'drive', drive: 'driveCode' } }]`; the list route has `[{ kind: 'session', whenPasswordMustChange: false }]`; neither is public.
    - `TC-R1-24-38`: as `PA1`, then as `SA1`: `200`, `Cache-Control: no-store`, the body of the test case.
    - `TC-R1-24-39`: `200`, `no-store`, `toStrictEqual(KPSI26_BODY)`; 165 is equal to the sum of each list.
    - `TC-R1-24-40`, `TC-R1-24-41`: the 2 bodies of the test cases.
    - `TC-R1-24-42`: as `SA1`, each of the 9 values of `d` gives `expectError(res, 404, 'drive_not_found')`; no status `500`; `m.logs.text` has no `syntax error` and no `SQLSTATE`; the rows of `drive_statistic` are equal before and after; `w.auditEvents('dashboard.statistics_read')` is empty.
    - `TC-R1-24-47`: the transaction `J` on a second client; (a) answers in less than 1000 ms with `KPSI26_BODY`; (c) after the commit: `calculatedAt` `2026-12-08T10:00:00.000Z`, `applications` 200; in each answer `applications` is the sum of `byState`.
    - `TC-R1-24-48`: `Promise.all` of 2 requests: both `200` with `KPSI26_BODY`; 2 events with 2 different `request_id`; the 2 tables do not change.
    - `TC-R1-24-49`, `TC-R1-24-50`: the values of the test cases, compared in `res.text` (the exact digits `4294967294`, and the Bengali text).
    - `TC-R1-24-51`: (a) `?groupBy=aadhaar`, (b) `?drive=wbpc26`, (c) `?column=application_no` give `expectError(res, 400, 'bad_request')`; (d) `?` gives `200` with `KPSI26_BODY`. No answer has `1234567`.
    - `TC-R1-24-52`: after `revoke select on drive_statistic from prb_app`: `expectError(res, 500, 'internal_error')`; `res.text` has no `drive_statistic` and no `select`; `eventsOf(m, 'dashboard_read_error')` has 1 line with `requestId` and `errorName`; no `dashboard.statistics_read` event.
  - `dashboard-access.test.ts`:
    - `TC-R1-24-23 (b)`: `PA2` after `w.enrol` (it must change the password): the statistics route gives `expectError(res, 403, 'password_change_required')`; `res.text` has no `165`.
    - `TC-R1-24-35`: `PU1` and `PU4`: the list, `kpsi26` and `wbpc26` each give `expectError(res, 403, 'forbidden')`; no body has a count, a drive code or `dashboard.read`; `w.auditEvents()` has no action that starts with `dashboard.`.
    - `TC-R1-24-43`: (a) no cookie, (b) only the pending cookie, (c) the pending token in `__Host-prb_staff`, (d) the session token in `Authorization: Bearer`: both routes give `expectError(res, 401, 'unauthorized')`; no `dashboard.*` event.
    - `TC-R1-24-44`: `PU1`: `kpsi26`, `zz99`, `wbps26` each give `403` `forbidden`, not `404`.
    - `D6 a prb_admin with no ready drive gets an empty list`: set the 3 drives to `failed` as `prb_migrator` for this test (and set them back); `PA1` gets `200 { drives: [] }`; `PU1` gets `403`.
  - `dashboard-audit.test.ts`:
    - `TC-R1-24-46`: exactly 2 new `audit_event` rows and 0 new `audit_change` rows. Row 1: `action` `dashboard.drive_list_read`, `object_type` `drive`, `object_id` null. Row 2: `dashboard.statistics_read`, `drive`, `kpsi26`. Both: `expectActor(row, pa1.account, IPA, res)`. Then `select audit_link('audit_event')` and `checkAuditChain` pass.
  - In `staff-routes.test.ts` (TC-R1-07-56): add `'GET /admin/v1/dashboard/drives'` and `'GET /admin/v1/dashboard/drives/:driveCode/statistics'` to `ADMIN_ROUTES` (sorted) and 2 lines to `protectedCalls()`. Add `...spyAll(m.app.get(DashboardService))` to the spies.
- [ ] **Step 3: Run** `pnpm --filter api exec vitest run test/dashboard-scope.unit.test.ts test/dashboard-routes.test.ts test/dashboard-access.test.ts test/dashboard-audit.test.ts test/staff-routes.test.ts`. Expected: FAIL: the module `../src/dashboard/...` does not exist.
- [ ] **Step 4: Commit** `test(red): TC-R1-24-23, -35, -38 to -52 (dashboard routes)`.
- [ ] **Step 5: Write the code.**
  - `visibleDrives`: `drives.filter((d) => can(d.driveCode))`.
  - `DashboardService.drives`: `withAudit(this.runtime.db, call.auditOf({ action: 'dashboard.drive_list_read', objectType: 'drive' }), async (trx) => { ... })`. In the function: `rows = await readDashboardDrives(trx)`; `visible = visibleDrives(rows, (code) => allows(actor.role, grants, 'dashboard.read', { kind: 'drive', driveCode: code }))`; when `visible.length === 0 && !allows(actor.role, grants, 'dashboard.read', { kind: 'all' })`, throw `ForbiddenException` (the transaction rolls back: no event). Return the drives with `calculatedAt` as `toISOString()` or `null`.
  - `DashboardService.statistics`: when the code does not match `DRIVE_CODE_PATTERN` of `@prb/summary`, throw `new CodedHttpException(404, 'drive_not_found')` before `withAudit` (a code with a NUL character must not go to the audit context). Else `withAudit(db, call.auditOf({ action: 'dashboard.statistics_read', objectType: 'drive', objectId: driveCode }), async (trx) => { const view = await readDriveStatistics(trx, driveCode); if (view === undefined) throw new CodedHttpException(404, 'drive_not_found'); return view; })`.
  - `guarded`: as `DuplicateService.guarded`. An `HttpException` goes to the caller. Each other error: 1 `logger.error({ event: 'dashboard_read_error', ...errorFields(error), accountId, requestId }, 'dashboard read error')` and `InternalServerErrorException`.
  - Controller: each handler starts with `if (Object.keys(req.query).length > 0) throw new BadRequestException();`. Build the call as `callOf` of `duplicate.controller.ts`, with `grants: staffOf(req).grants`.
  - `groups.ts`: `admin: [AdminMetaModule, DuplicateModule, DashboardModule]`.
- [ ] **Step 6: Run** `pnpm --filter api test`. Expected: PASS, line coverage 80 % or more.
- [ ] **Step 7: Commit** `feat: dashboard read routes of the admin group with audit`.

---

### Task 3: Guard: a background request does not move the idle end (owner question Q4, option A)

**Files:** Modify `apps/api/src/staff/staff.guard.ts`. Create `apps/api/test/staff-guard-background.test.ts`.

- [ ] **Step 1: Write the failing tests** (world `useStaffWorld()`, sessions with `w.sessionFor`, route `GET /admin/v1/me`).
  - `TC-R1-24-65 (guard) a background request does not move the idle end`: session at `T0`. For each `s` of 60, 120, … 840 and 899: `w.at(s)`; the request with `headers: { 'X-Prb-Background': '1' }` gives `200`. `w.at(900)`: `expectError(res, 401, 'unauthorized')`, and `staffSessionKeys(w)` is empty.
  - `TC-R1-24-65 (guard) a request with no header moves the idle end`: session at `T0`; `w.at(600)`: a request with no header gives `200`; `w.at(1499)`: `200`.
  - `TC-R1-24-65 (guard) only the value 1 is a background request`: for each header value `0` and `true`: session at `T0`; `w.at(600)`: the request with the header gives `200`; `w.at(1499)`: `200` (the idle end moved).
- [ ] **Step 2: Run** `pnpm --filter api exec vitest run test/staff-guard-background.test.ts`. Expected: FAIL: the first test gets `200` at `w.at(900)`.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-65 (guard)`.
- [ ] **Step 4: Write the code.** In `staff.guard.ts`:

  ```ts
  // A background request (the automatic refresh of the console, R1-24 Q4) does not move the idle
  // end: an open dashboard must not keep a session alive. The header gives no right.
  export const BACKGROUND_HEADER = 'x-prb-background';
  // in session():
  const background = req.headers[BACKGROUND_HEADER] === '1';
  const record = await this.redisStep(req, () =>
    sessions.use(token, { touch: sameSite && !background }),
  );
  ```

  Add 1 sentence to step 6 of the comment at the top of the file. Change nothing else.

- [ ] **Step 5: Run** `pnpm --filter api exec vitest run test/staff-guard.test.ts test/staff-guard-background.test.ts test/staff-session.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: a background request does not move the idle end of a staff session`.

---

### Task 4: Small additions to `@prb/ui` and `@prb/staff`

**Files:** Modify `packages/ui/src/console/FigureRow.tsx`, `packages/ui/src/console/ConsoleShell.tsx`, the test files of these 2 components in `packages/ui` (search for `FigureRow` and `ConsoleShell` in the test files of the package), `packages/staff/package.json`. Create `packages/staff/test/catalogue-entry.test.ts`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-24-67 (ui) a figure with no today value shows no "+… today"`: `renderToStaticMarkup(<FigureRow items={[{ label: 'Applications', count: 165 }]} />)` contains `165`, and does not contain `<small` and `today`. With `today: 3` the markup still contains `+3 today`.
  - `TC-R1-24-80 (ui) a Bengali staff name has lang="bn"`: `ConsoleShell` with `staff={{ name: 'সৌরভ পাল', role: 'Super admin', nameLang: 'bn' }}`: the element `.rb-header-user-name` has `lang="bn"` and the same code points. With no `nameLang` it has no `lang` attribute.
  - `TC-R1-24-32 (entry) @prb/staff/catalogue gives allows with no store`: `import('@prb/staff/catalogue')` has `allows` and `PERMISSIONS`; the text of `packages/staff/dist/catalogue.js` has no `import ` line.
- [ ] **Step 2: Run** `pnpm --filter @prb/ui test` and `pnpm --filter @prb/staff exec vitest run test/catalogue-entry.test.ts`. Expected: FAIL: a type error for `today`, no `lang`, and the entry `./catalogue` is not found.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-67 (ui), TC-R1-24-80 (ui), TC-R1-24-32 (entry)`.
- [ ] **Step 4: Write the code.**
  - `Figure`: `today?: number | undefined`. Render `<small>` only when `today !== undefined`.
  - `ConsoleStaff`: `nameLang?: 'bn' | undefined`. `<div className="rb-header-user-name" lang={staff.nameLang}>`.
  - `packages/staff/package.json` `exports`: add `"./catalogue": { "types": "./dist/catalogue.d.ts", "default": "./dist/catalogue.js" }`. Do not change `src/catalogue.ts`.
- [ ] **Step 5: Run** `pnpm --filter @prb/ui test && pnpm --filter @prb/staff test && pnpm --filter ui-gallery typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: optional today value of a figure, lang of a staff name, catalogue entry of @prb/staff`.

---

### Task 5: Console: settings, messages, form checks, `returnTo`

**Files:** Create `apps/console/lib/console-env.ts`, `messages.ts`, `forms.ts`, `return-to.ts`, `apps/console/test/console-env.test.ts`, `messages.test.ts`, `forms.test.ts`, `return-to.test.ts`, `apps/console/test/server-only.ts` (as `apps/portal/test/server-only.ts`). Modify `apps/console/package.json` (`dependencies`: `"@prb/config": "workspace:*"` and `"@prb/staff": "workspace:*"`; the second one is for `@prb/staff/catalogue` of Task 8), `apps/console/vitest.config.ts` (the alias `server-only` as in `apps/portal/vitest.config.ts`, and `include: ['test/**/*.test.ts', 'test/**/*.test.tsx']`), `.env.example`. Run `pnpm install`.

**Interfaces:**

```ts
// console-env.ts (import 'server-only'; the only file of app, components and lib that reads process.env)
export interface ConsoleEnv {
  adminApiUrl: string;
}
export function loadConsoleEnv(env: NodeJS.ProcessEnv): ConsoleEnv; // throws ConfigError(['ADMIN_API_URL'])
export function consoleEnv(): ConsoleEnv; // loadConsoleEnv(process.env), kept after the first success

// messages.ts
export const TEXT: {
  readonly credentials: string;
  readonly code: string;
  readonly unavailableSignIn: string;
  readonly pendingEnded: string;
  readonly enrolmentStarted: string;
  readonly sessionEnded: string;
  readonly signedOut: string;
  readonly unavailable: string;
  readonly tooManyLater: string;
  readonly codesOnce: string; /* and each other text of the notes table of the test-case file */
};
export function tooManyTriesMessage(retryAfterSeconds: number | undefined): string;
export function signInMessage(
  status: number,
  code: string | undefined,
  retryAfterSeconds?: number,
): string;
export function passwordMessage(code: string): string;
export type NoticeKey = 'session-ended' | 'signed-out' | 'pending-ended';
export function noticeText(value: string | undefined): string | undefined;

// forms.ts
export interface FieldError {
  field: string;
  message: string;
}
export function validateSignIn(input: {
  email: string;
  password: string;
}): { ok: true; body: { email: string; password: string } } | { ok: false; errors: FieldError[] };
export function normalizeCode(
  text: string,
): { ok: true; code: string } | { ok: false; message: string };
export function validatePasswordChange(input: {
  current: string;
  next: string;
  repeat: string;
}):
  | { ok: true; body: { currentPassword: string; newPassword: string } }
  | { ok: false; errors: FieldError[] };

// return-to.ts
export const RETURN_TO_MAX = 2048;
export function readReturnTo(value: string | null | undefined): string;
```

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-24-01`: `loadConsoleEnv` with `ADMIN_API_URL` (a) not set, (b) `''`, (c) `ftp://api.prb.example.test`, (d) `http://api:3101/admin`, (e) `http://user:pw@api:3101` each throw a `ConfigError` with `variables` `['ADMIN_API_URL']`, and the message does not contain the value. (f) `http://api:3101` and (g) `https://api.prb.example.test` give `adminApiUrl` equal to the value. `.env.example` has a line that matches `/^#? ?ADMIN_API_URL=http:\/\/localhost:\d+$/m`. (Task 12 adds the README check with the same ID.)
  - `TC-R1-24-06`: (a) `''`, `''`: 2 errors in this order: "Enter your e-mail address" (field `email`), "Enter your password" (field `password`). (b) `'   '`, `'x'`: 1 error "Enter your e-mail address". (c) `pa1@prb.example.test` and `' Q3 '`: ok; `body.email` has no outer spaces; `body.password` is `' Q3 '`. (d) a password of 256 code points: ok and unchanged.
  - `TC-R1-24-07`: 1 and 60 give "Too many tries. Try again after 1 minute."; 61 gives "Too many tries. Try again after 2 minutes."; 900 gives "… after 15 minutes."; `undefined` gives "Too many tries. Try again later."; no message contains `account` or `IP`.
  - `TC-R1-24-11`: `''` gives "Enter the 6-digit code". `'12345'`, `'1234567'`, `'12a456'`, `'١٢٣٤٥٦'`, `'১২৩৪৫৬'` give "Enter the 6-digit code from your authenticator app". `' 123 456 '` gives `{ ok: true, code: '123456' }`.
  - `TC-R1-24-21`: `passwordMessage` for `password_too_short`, `password_too_long`, `password_same`, `password_personal_data`, `current_password_wrong`, `x_y` gives the 6 texts of the test case. `validatePasswordChange` with `next !== repeat` gives 1 error "The 2 new passwords are not the same." (field `repeat`).
  - `TC-R1-24-72`: `signInMessage` for (`401`, `second_factor_invalid`), (`409`, `enrolment_started`), (`429`, `too_many_requests`, 61), (`401`, undefined), and for `enrolment_required`, `already_enrolled`, `password_change_required` gives a text of the notes table. (`500`, undefined) and (`400`, `zz_zz`) give "The console is not available now. Try again later." For each code, the message does not contain the code text.
  - `TC-R1-24-73`: `/dashboard?drive=wbpc26` stays. `https://evil.example/`, `//evil.example`, `/\evil.example`, `javascript:alert(1)`, `''`, `/sign-out`, and a path of 2049 characters give `/`. Also `/sign-in`, `/sign-in/code?x=1` and `/view/no-access` give `/`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/console-env.test.ts test/messages.test.ts test/forms.test.ts test/return-to.test.ts`. Expected: FAIL: the modules do not exist.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-01, -06, -07, -11, -21, -72, -73`.
- [ ] **Step 4: Write the code.**
  - `loadConsoleEnv`: as `candidateApiUrl()` of `apps/portal/lib/portal-env.ts`: `new URL(value)`; the protocol is `http:` or `https:`; `url.origin === value`. Else `throw new ConfigError(['ADMIN_API_URL'])` (`@prb/config`).
  - `tooManyTriesMessage`: `m = Math.ceil(s / 60)`; `m === 1` gives "1 minute".
  - `signInMessage`: `401` with no code or `unauthorized`: `TEXT.credentials`. `second_factor_invalid`: `TEXT.code`. `enrolment_started`: `TEXT.enrolmentStarted`. `too_many_requests`: `tooManyTriesMessage`. `enrolment_required`, `already_enrolled`, `password_change_required`: `TEXT.pendingEnded` (the flow starts again). Each other value: `TEXT.unavailable`.
  - `normalizeCode`: remove each ASCII space; the result must match `/^[0-9]{6}$/`.
  - `readReturnTo`: `safePath(value)` of `@prb/ui`; then `/` when the length is more than `RETURN_TO_MAX`, or the path part is `/sign-out`, or it starts with `/sign-in` or `/view/`.
  - `.env.example`: add `# ADMIN_API_URL=http://localhost:<port of the admin group>` (a number) beside `CONSOLE_ORIGIN`, with 1 comment line.
- [ ] **Step 5: Run** `pnpm --filter console test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: console settings, messages, form checks and returnTo`.

---

### Task 6: Console e2e harness

**Files:** Create in `apps/console/e2e/admin/`: `ports.ts`, `one-origin.ts`, `console-server.ts`, `services.ts`, `services.setup.ts`, `services.teardown.ts`, `state.ts`, `control.ts`, `world.ts`, `fixtures.ts`, `pages.ts`, `harness.spec.ts`. Create `apps/console/test/boundaries.test.ts`. Modify `apps/console/playwright.config.ts`, `apps/console/package.json`.

Copy the idea of `apps/portal/e2e/profile/` (`proxy.ts`, `services.ts`, `services.setup.ts`, `services.teardown.ts`, `state.ts`, `world.ts`, `fixtures.ts`). Do not import from `apps/portal`.

- [ ] **Step 1: `package.json`.** `devDependencies`: `@prb/audit`, `@prb/summary`, `@prb/test-world`, `@prb/testing`, `api` (each `workspace:*`), and `@types/pg`, `ioredis`, `kysely`, `pg`, `testcontainers` with the versions of `apps/portal/package.json`. `scripts`: `"dev:origin": "node e2e/admin/console-server.ts --dev"`. Run `pnpm install`.
- [ ] **Step 2: Write the failing tests.**
  - `test/boundaries.test.ts` (Vitest):
    - `TC-R1-24-02 (package) the console has no database and no Redis`: the keys of `dependencies` of `apps/console/package.json` do not include `pg`, `kysely`, `ioredis`, `@prb/db`. No file under `app/`, `components/`, `lib/` or `proxy.ts` contains `DATABASE_URL`, `REDIS_URL`, `STAFF_`, `from 'pg'`, `from 'kysely'`, `from 'ioredis'`, `from '@prb/db'`, or `from '@prb/staff'` (the root entry). `process.env` is only in `lib/console-env.ts` and `app/display/route.ts`. No file contains `NEXT_PUBLIC_`.
  - `e2e/admin/harness.spec.ts` (Playwright, project `admin`):
    - `TC-R1-24-02 (build) the static files have no setting and no cookie code`: each file under `.next/static` does not contain `ADMIN_API_URL`, `api-internal.test`, `127.0.0.1:3108` or `document.cookie`.
    - `harness: Chromium keeps the Secure __Host- cookie on the test origin`: `world.logIn(page, 'PA1')` (the 2 `POST` calls of R1-07 through `page.request` with the header `Origin`); `context.cookies()` has `__Host-prb_staff` with `secure` true, `httpOnly` true, `sameSite` `Strict`; then `page.goto('/api/health')` and `page.evaluate(() => fetch('/admin/v1/me').then((r) => r.status))` gives `200` (the browser sends the cookie).
    - `harness: the control server moves the clock of M`: `control.clock(T0)`; a session made at `T0`; `control.clock(T0 + 900 s)`; `GET /admin/v1/me` gives `401`.
- [ ] **Step 3: Run** `pnpm --filter console exec vitest run test/boundaries.test.ts` (Expected: PASS now; this test guards the later tasks, so it has no red run) and `pnpm --filter console exec playwright test --project=admin e2e/admin/harness.spec.ts`. Expected: FAIL: the project `admin` does not exist.
- [ ] **Step 4: Commit** `test(red): TC-R1-24-02, harness checks`.
- [ ] **Step 5: Write the harness.**
  - `ports.ts`: `ORIGIN_PORT = 3102`, `NEXT_PORT = 3106`, `API_PORT = 3107`, `TAP_PORT = 3108`, `CONTROL_PORT = 3109`, `E2E_ORIGIN = 'http://127.0.0.1:3102'`, `T0 = Date.parse('2026-12-08T10:00:00.000Z')`, `UA = 'prb-test/1.0'`.
  - `one-origin.ts`: `startOneOrigin(port, { api, console })`: a path that starts with `/admin/v1/` goes to `api`, each other path to `console`. It adds the remote address at the end of `X-Forwarded-For` and copies each other header, the method, the body and the answer (the raw headers keep each `Set-Cookie` line). An upstream error gives `502` with an empty body.
  - `console-server.ts` (the `webServer` of Playwright; run with `node`): starts `startOneOrigin(3102, …)`, then `pnpm exec next start --hostname 127.0.0.1 --port 3106` with `ADMIN_API_URL=http://127.0.0.1:3108`, and writes each output line of `next start` to the console log file (`consoleLogFile()` of `state.ts`, in the temporary directory of the system). It stops both on `SIGTERM`. With the argument `--dev` it starts `next dev` on 3106, and the proxy sends `/admin/v1/` to the origin of `ADMIN_API_URL` of the environment; it writes no log file.
  - `playwright.config.ts`: `webServer.command` is `node e2e/admin/console-server.ts`; the `url` stays `http://127.0.0.1:3102/api/health`. Projects: `chromium` gets `testIgnore: 'admin/**'`; add `admin-setup` (`services.setup.ts`, `teardown: 'admin-teardown'`), `admin-teardown`, and `admin` (`testDir: 'e2e/admin'`, `dependencies: ['admin-setup']`, `fullyParallel: false`, `workers: 1`, `use: { ...browser, baseURL: E2E_ORIGIN, userAgent: UA }`). The existing specs `home`, `shell` and `fonts` must pass with no change and no Docker.
  - `services.ts` (its own process): `startAuditWorld()` and `startOwnRedis()`; `audit.stateA('kpc26', 'kpsi26', 'wbpc26')`; the registry rows `wbps26` (`creating`) and `wbx26` (`failed`); the admin group `M` from `api/app` (`createApp(loadApiConfig({ ...staffTestEnv(), NODE_ENV: 'test', API_GROUP: 'admin', PORT: '3107', TRUST_PROXY_HOPS: '1', CONSOLE_ORIGIN: E2E_ORIGIN, CENTRAL_DATABASE_URL, REDIS_URL, LOG_LEVEL: 'info' }), { logStream: <file api.log>, staff: { now } })`) on `127.0.0.1:3107`; the forwarder on 3108 (it pipes to 3107; with a fault set, it answers the next matching request with the given status and text); the control server on `127.0.0.1:3109`. `now` is `new Date(fixedMs ?? Date.now())`.
  - Control operations (`POST /control`, JSON): `{ op: 'clock', fixedMs: number | null }`, `{ op: 'm-stop' }`, `{ op: 'm-start', env?: Record<string, string> }`, `{ op: 'redis-stop' }`, `{ op: 'redis-start' }`, `{ op: 'fault', method, path, status, body }`, `{ op: 'fault-clear' }`. `control.ts` is the client. The state file has the URLs, `STAFF_TOTP_KEY` and the 2 log file paths. No value goes to a file of the repository.
  - `world.ts`: `reset()` (no staff row, no statistics row, `GRANT SELECT` on `drive_statistic`, Redis `FLUSHALL`, the real clock, no fault, `M` and Redis running with the default settings, new log marks); `seed(name)` for `SA1`, `PA1` (`ANITA ROY`), `PA2` (first password, `password_must_change` true, no 2FA), `PU1`, `PU4`, `SB` (`সৌরভ পাল`), `VO1`, with the store functions of `@prb/staff` in `withAudit` (as `seedStaffAccount` of `apps/api/test/staff-world.ts`); `code(name)` with `totpCode` and the clock of `M`; `logIn(requester, name)`; `seedST()`, `setStatistics(drive, rows, run)`; `auditEvents(action?)`, `auditCounts()`; `revokeStatisticsRead()` and `grantStatisticsRead()`; `mLog()` and `consoleLog()` (the lines after the mark of the test); `mRequests()` (the request lines of `api.log` after the mark); `redisKeys()`.
  - `fixtures.ts`: the fixture `world` with `auto: true` calls `reset()` before each test.
  - `pages.ts`: empty helpers file for Tasks 9 and 10.
- [ ] **Step 6: Run** `pnpm turbo run build --filter=console && pnpm --filter console test:e2e`. Expected: PASS (the old specs and `harness.spec.ts`). If the cookie check fails, set `E2E_ORIGIN` to `http://localhost:3102`, run again, and tell the lead.
- [ ] **Step 7: Commit** `feat: e2e harness of the console with the admin group`.

---

### Task 7: Console server: `proxy.ts`, shell, status pages

**Files:** Create `apps/console/lib/admin-api.server.ts`, `request-info.ts`, `staff-context.ts`, `log.ts`, `app/error.tsx`, `app/global-error.tsx`, `app/view/no-access/page.tsx`, `app/view/unavailable/page.tsx`, `test/admin-api-server.test.ts`, `test/request-info.test.ts`, `test/proxy.test.ts`, `e2e/admin/session-pages.spec.ts`. Modify `proxy.ts`, `app/layout.tsx`, `app/page.tsx`, `test/security.test.ts` (only `await proxy(...)`).

**Interfaces:**

```ts
// request-info.ts
export const STAFF_COOKIE = '__Host-prb_staff';
export const PENDING_COOKIE = '__Host-prb_staff_pending';
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export function clientIpOf(
  forwardedFor: string | null,
): { ok: true; ip: string | undefined } | { ok: false };
export interface Forward {
  ip: string | undefined;
  userAgent: string | undefined;
  requestId: string;
}

// admin-api.server.ts (import 'server-only'; the only server file that calls the admin group)
export const ADMIN_API_TIMEOUT_MS = 10_000;
export interface MeView {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordMustChange: boolean;
  permissions: {
    code: string;
    driveCode: string | null;
    boardCode: string | null;
    venueCode: string | null;
  }[];
}
export type Loaded<T> =
  | { status: 'ok'; value: T }
  | { status: 'unauthorized' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'unavailable' };
export function getMe(token: string, forward: Forward): Promise<Loaded<MeView>>;
export function getDashboardDrives(token: string, forward: Forward): Promise<Loaded<DrivesBody>>;
export function getDriveStatistics(
  token: string,
  driveCode: string,
  forward: Forward,
): Promise<Loaded<StatisticsBody>>;

// staff-context.ts: the header x-prb-staff (base64url of the JSON of MeView), set only by proxy.ts
export const STAFF_HEADER = 'x-prb-staff';
export const REQUEST_ID_HEADER = 'x-prb-request-id';
export function encodeStaff(me: MeView): string;
export function decodeStaff(value: string | null): MeView | undefined;

// proxy.ts
export async function proxy(request: NextRequest): Promise<NextResponse>;
```

`DrivesBody` and `StatisticsBody` in the console are local types in `admin-api.server.ts` with the fields of Task 2. The console does not import from `apps/api`.

**The rules of `proxy.ts`** (in this order, for each request that the matcher gives):

1. Make the request ID (`crypto.randomUUID()`), the nonce and the CSP as today. Remove the request headers `x-prb-staff` and `x-prb-request-id` that the browser sent, then set `x-prb-request-id`. Each answer of the proxy gets `Content-Security-Policy`, `X-Request-Id` and `Cache-Control: no-store`.
2. `clientIpOf(X-Forwarded-For)` is not ok: `400` with an empty body.
3. A method that is not `GET` or `HEAD`, or a path `/api/health` or `/display`: `NextResponse.next()`.
4. A path that starts with `/view/`: rewrite to a path with no page (the `404` page). A browser cannot open the status pages.
5. `/sign-in`: `next()`.
6. `/sign-in/code` and `/sign-in/set-up`: no pending cookie that matches `TOKEN_PATTERN`: `303` to `/sign-in`. Else `next()`. `/sign-in/recovery-codes`: no pending cookie and no session cookie of the correct form: `303` to `/sign-in`. Else `next()`. These paths send no request to the admin group.
7. Each other path is a session page. The target is `/sign-in?returnTo=<encodeURIComponent(readReturnTo(pathname + search))>`.
   - No session cookie: `303` to the target.
   - A cookie that does not match `TOKEN_PATTERN`: `303` to the target with `&notice=session-ended`, and `Set-Cookie: __Host-prb_staff=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`. No request to the admin group.
   - `getMe`: `unauthorized` gives the same `303` with the notice and the cleared cookie. `unavailable`, `forbidden` or `not_found` gives `NextResponse.rewrite(new URL('/view/unavailable', request.url), { status: 503, request: { headers } })`; the cookie is not cleared.
   - `ok`: when `passwordMustChange` and the path is not `/account/password` and not `/sign-out`: `303` to `/account/password`. When the path is `/dashboard` and `consoleNavigation(me, BUILT_FUNCTIONS)` (Task 8) has no `dashboard`: rewrite to `/view/no-access` with status `403`. Else `next()` with the request header `x-prb-staff`.

`adminFetch` sends only: `cookie: __Host-prb_staff=<token>`, the `user-agent` of the browser, `x-forwarded-for: <ip>` when there is one, `cache: 'no-store'`, `signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS)`. `401` gives `unauthorized`; `403` `forbidden`; `404` `not_found`; `200` gives `ok` with `await res.json()` (a body that is not JSON throws: the error page); each other status, a timeout, a network error and a `ConfigError` give `unavailable` and 1 log line `log({ event: 'admin_api_unavailable', requestId, path, status })` or `…errorName`. `log.ts` writes 1 JSON line to standard output. A log line never has a cookie, a header value or the value of `ADMIN_API_URL`.

- [ ] **Step 1: Probe of D4** in `e2e/admin/session-pages.spec.ts`: `probe: a rewrite of proxy.ts keeps its status`: with a session of `PU1`, `request.get('/dashboard')` gives `403` and the body contains "You do not have access to this page". For the probe, write only a fixed `403` rewrite for `/dashboard` and the page `/view/no-access`. Run `pnpm turbo run build --filter=console && pnpm --filter console exec playwright test --project=admin -g "probe"`. If the status is `200`, stop and tell the lead (the other choice is `forbidden()` with `experimental.authInterrupts`, which gives no `503`). If it is `403`, remove the probe code, keep the test, and continue.
- [ ] **Step 2: Write the failing tests.**
  - `test/request-info.test.ts`:
    - `TC-R1-24-70 (unit) the client address is the last entry of X-Forwarded-For`: `null` gives `{ ok: true, ip: undefined }`; `203.0.113.7` and `198.51.100.9, 203.0.113.7` give `203.0.113.7`; `2001:db8::1` is ok; `1.2.3.4'; drop table audit_event--`, `''` and `203.0.113.7,` give `{ ok: false }`.
  - `test/admin-api-server.test.ts` (`vi.stubGlobal('fetch', …)`, `ADMIN_API_URL=http://api-internal.test:3101`):
    - `TC-R1-24-04 (server) a call to the admin group sends only the session cookie`: the request has exactly the headers `cookie`, `user-agent`, `x-forwarded-for`; the `cookie` value is `__Host-prb_staff=<token>` only; `cache` is `no-store`.
    - `TC-R1-24-31 (server) a 500, a timeout and a refused connection give unavailable and 1 log line with no detail`: the result is `{ status: 'unavailable' }`; the log line has `requestId`; it has no `api-internal.test`, no token and no message text of the error.
    - `TC-R1-24-71 (server) a body that is not JSON throws`: `getDashboardDrives` rejects.
  - `test/proxy.test.ts` (mock `../lib/admin-api.server.js`):
    - `TC-R1-24-03 (proxy) / with no cookie gives 303 to /sign-in`: status `303`, `Location` path and query `/sign-in?returnTo=%2F`; `getMe` not called.
    - `TC-R1-24-14 (proxy)`: `GET /sign-in/code`, `/sign-in/set-up`, `/sign-in/recovery-codes` with no cookie each give `303` to `/sign-in`; `getMe` not called. With a pending cookie: no redirect.
    - `TC-R1-24-24 (proxy)`: `/dashboard?drive=kpsi26` gives `303` with `Location` `/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26`; `/account/password` gives `…returnTo=%2Faccount%2Fpassword`; `getMe` not called.
    - `TC-R1-24-25 (proxy)`: (a) the cookie `abc`: `303` to `/sign-in?returnTo=%2Fdashboard&notice=session-ended`, `Set-Cookie` matches `/^__Host-prb_staff=; .*Max-Age=0/`, `getMe` not called. (b) a token of the correct form and `getMe` gives `unauthorized`: the same answer.
    - `TC-R1-24-23 (a) (proxy)`: `me.passwordMustChange` true: `/dashboard` gives `303` to `/account/password`; `/account/password` gives no redirect.
    - `TC-R1-24-31 (proxy)`: `getMe` gives `unavailable`: status `503`, a rewrite to `/view/unavailable` (`getRewrittenUrl` of `next/experimental/testing/server`), no `Set-Cookie`.
    - `TC-R1-24-34 (proxy)`: `me` of `PU1`: `/dashboard?drive=kpsi26` gives status `403` and a rewrite to `/view/no-access`; `/` gives no rewrite.
    - `TC-R1-24-36 (proxy) the role comes from the admin group for each request`: 2 calls of `proxy` for `/dashboard` with the `me` of a `prb_admin`, then of a `prb_user`: `getMe` is called 2 times; the second answer is `403`.
    - `TC-R1-24-70 (proxy)`: `X-Forwarded-For: 1.2.3.4'; drop table audit_event--` gives `400`; `getMe` not called. `198.51.100.9, 203.0.113.7` gives `forward.ip` `203.0.113.7` in the call of `getMe`.
    - `TC-R1-24-68 (proxy)`: each answer (a `next`, a `303`, a `403`, a `503`) has `Cache-Control: no-store`, a CSP with a nonce and `connect-src 'self'`, and no `'unsafe-inline'` in `script-src`. A browser header `x-prb-staff` never reaches the page: the request headers that the proxy gives have its own value or none.
  - `e2e/admin/session-pages.spec.ts` (fixture `request`, no browser, `maxRedirects: 0`):
    - `TC-R1-24-24`: no cookie: the 3 `GET` give `303` with the `Location` values above; no body contains `165`; `world.auditCounts()` does not change.
    - `TC-R1-24-25`: (a) and (b): the `303` and the cleared cookie. (Task 9 adds the check of the notice text with the same ID.)
    - `TC-R1-24-31`: `PA1` signed in; `control({ op: 'redis-stop' })`; `GET /dashboard?drive=kpsi26` gives `503`; the body contains "The console is not available now. Try again later." and a UUID after "Request ID"; it has no `ECONNREFUSED`, no `127.0.0.1:3108`, no `  at`; no `Set-Cookie` with `__Host-prb_staff`; `world.consoleLog()` has 1 line `admin_api_unavailable` with the same request ID.
    - `TC-R1-24-36`: `PA1` signed in; `SA1` sends `PUT /admin/v1/staff/:id/role` (`prb_user`, a reason); then `GET /dashboard?drive=kpsi26` as `PA1` gives `403` with no count, and `GET /` has no link "Dashboard" in the `nav`.
- [ ] **Step 3: Run** `pnpm --filter console exec vitest run test/request-info.test.ts test/admin-api-server.test.ts test/proxy.test.ts`. Expected: FAIL: the modules do not exist, and `proxy` gives no `303`.
- [ ] **Step 4: Commit** `test(red): TC-R1-24-03, -04, -14, -23, -24, -25, -31, -34, -36, -68, -70, -71 (console server)`.
- [ ] **Step 5: Write the code.**
  - `proxy.ts` with the rules above. Keep `config.matcher` as it is.
  - `app/layout.tsx`: read `decodeStaff(headers.get(STAFF_HEADER))`. With a staff member: `<ConsoleShell path display staff={{ name, role: roleLabel(role), nameLang: langOf(name) }} items={consoleNavigation(me, BUILT_FUNCTIONS)} current={…}>`; `current` is the key whose `href` is the path part of `path`. With none: the signed-out form of today. Put `data-request-id={requestId}` on `body`.
  - `app/page.tsx`: the `PageHeader` of today; when a staff member has an empty navigation, the `Notice` (tone `info`) "Your account has no function in the console now. Ask a super admin."
  - `app/view/no-access/page.tsx`: `PageHeader` title "You do not have access to this page" and a link to `/`. `app/view/unavailable/page.tsx`: `PageHeader` title "The console is not available now", the text "The console is not available now. Try again later." and "Request ID: <id>" from the header.
  - `app/error.tsx` and `app/global-error.tsx` (client components, as in `apps/portal/app/`): the same text, and the request ID from `document.body.dataset.requestId`. They never show `error.message` or `error.digest`.
  - `test/security.test.ts`: change `proxy(...)` to `await proxy(...)`. Change no assertion.
- [ ] **Step 6: Run** `pnpm --filter console test && pnpm turbo run build --filter=console && pnpm --filter console exec playwright test --project=admin e2e/admin/session-pages.spec.ts`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: session check, shell by role and status pages of the console`.

---

### Task 8: Console: navigation and dashboard functions

**Files:** Create `apps/console/lib/navigation.ts`, `dashboard-view.ts`, `test/navigation.test.ts`, `test/dashboard-view.test.ts`, `test/shell.test.tsx`.

**Interfaces:**

```ts
// navigation.ts (no 'server-only': the sign-in forms use it in the browser)
import { allows } from '@prb/staff/catalogue';
export const BUILT_FUNCTIONS: readonly ConsoleFunctionKey[] = ['dashboard'];
export interface MeLike {
  role: string;
  permissions: readonly {
    code: string;
    driveCode: string | null;
    boardCode: string | null;
    venueCode: string | null;
    revokedAt?: string | null;
  }[];
}
export function consoleNavigation(
  me: MeLike,
  built: readonly ConsoleFunctionKey[],
): ConsoleFunctionKey[];
export function roleLabel(role: string): string; // throws for a role that is not in the list
export function langOf(text: string): 'bn' | undefined; // 'bn' when the text has a character U+0980 to U+09FF
export function firstPath(me: MeLike & { passwordMustChange: boolean }, returnTo: string): string;

// dashboard-view.ts
export const STALE_SECONDS = 300;
export function formatIstTime(iso: string): string; // 'HH:MM'
export function calculatedText(iso: string): string; // 'Calculated at 15:29 IST on 8 December 2026'
export function updatedText(iso: string): string; // 'Figures updated at 15:29 IST.'
export function staleText(calculatedAt: string, now: Date): string | undefined;
export function valueLabel(dimension: 'state' | 'other', value: string | null): string;
export interface StatsLike {
  applications: number;
  byState: readonly { value: string | null; count: number }[];
}
export function figuresOf(stats: StatsLike): { label: string; count: number }[];
```

The map of `consoleNavigation` is the table "Navigation" of the test-case file. `drives`, `seats` and `templates` need the role `super_admin`. Each other key needs `allows(role, grants, code, target)` true for 1 target of: `{ kind: 'all' }`, and `{ kind: 'drive', driveCode }` for each drive of the permissions. A permission becomes a `GrantView` with `revokedAt: p.revokedAt == null ? null : new Date(p.revokedAt)`. The result has the order of `CONSOLE_FUNCTIONS` and only the keys of `built`.

- [ ] **Step 1: Write the failing tests.**
  - `TC-R1-24-32`: with `built` = the 9 keys: `SA1` gives the 9 keys in the order of `CONSOLE_FUNCTIONS`; `PA1` `['dashboard', 'audit']`; `PU1` `['helpdesk']`; `PU4` `['helpdesk', 'duplicates']`; `PU2` `[]`; the revoked grant `[]`; the role `boss` `[]`. With `vi.mock('@prb/staff/catalogue')` and a spy that calls the real function: `allows` is called.
  - `TC-R1-24-33`: with `BUILT_FUNCTIONS`: `SA1` and `PA1` give `['dashboard']`; `PU1` and `PU4` give `[]`. (Task 10 adds the check that each built key has a page.)
  - `TC-R1-24-37` (`test/shell.test.tsx`): `roleLabel` gives "Super admin", "PRB admin", "PRB user", "VLE operator"; `x` throws. `renderToStaticMarkup(<ConsoleShell path="/dashboard" display={…} staff={…} items={['dashboard']} current="dashboard">)`: the link "Dashboard" has `aria-current="page"`; the markup has exactly 1 `aria-current`.
  - `TC-R1-24-59 (function)`: with `now` = `T0`: `staleText` of `T0-300` is `undefined`; of `T0-301` it is "These figures were calculated at 15:24 IST. The calculation has not run since then." (`T0-301` s is 09:54:59 UTC, 15:24:59 IST; the function shows the minute of the time. See Q10.)
  - `TC-R1-24-60`: the 3 texts of the test case from `calculatedText`.
  - `TC-R1-24-66`: `valueLabel('state', …)` gives "Draft", "Submitted", `under_review`, "Not given"; `formatNumber` of `@prb/ui` gives `0`, `999`, `1,000`, `1,00,000`, `12,34,567`.
  - `TC-R1-24-67 (function)`: `figuresOf(KPSI26_BODY)` is `[{ label: 'Applications', count: 165 }, { label: 'Submitted', count: 155 }, { label: 'Draft', count: 10 }]`; no label is "Registrations", "Fee confirmed" or "Payments".
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/navigation.test.ts test/dashboard-view.test.ts test/shell.test.tsx`. Expected: FAIL: the modules do not exist.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-32, -33, -37, -59, -60, -66, -67 (functions)`.
- [ ] **Step 4: Write the code.** Use `Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23', … })` with `formatToParts`. `firstPath`: `/account/password` when `passwordMustChange`; else `returnTo` when it is not `/`; else the `href` of the first key of `consoleNavigation(me, BUILT_FUNCTIONS)`; else `/`.
- [ ] **Step 5: Run** `pnpm --filter console test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: console navigation by permission and dashboard text functions`.

---

### Task 9: Sign-in screens

**Files:** Create `apps/console/lib/admin-api.client.ts`, `components/sign-in/SignInForm.tsx`, `CodeForm.tsx`, `EnrolmentFlow.tsx`, `PasswordForm.tsx`, `SignOutButton.tsx`, `app/sign-in/page.tsx`, `app/sign-in/code/page.tsx`, `app/sign-in/set-up/page.tsx`, `app/sign-in/recovery-codes/page.tsx`, `app/account/password/page.tsx`, `app/sign-out/page.tsx`, `test/admin-api-client.test.ts`, `e2e/admin/sign-in.spec.ts`, `second-factor.spec.ts`, `first-sign-in.spec.ts`, `sign-out.spec.ts`, `sign-in-security.spec.ts`. Modify `package.json` (`dependencies`: `"qrcode": "1.5.4"`; `devDependencies`: `@types/qrcode`), `e2e/admin/pages.ts` (`signInInBrowser(page, world, name)`: the steps "Sign in X in the browser" of the test-case file).

**Interfaces** (`admin-api.client.ts`, `'use client'`; the only browser file that calls the admin group; each call has `credentials: 'same-origin'`, `cache: 'no-store'` and, with a body, `content-type: application/json`):

```ts
export type Call<T = undefined> =
  | { status: 'ok'; value: T }
  | {
      status: 'error';
      http: number;
      code: string | undefined;
      retryAfterSeconds: number | undefined;
    }
  | { status: 'failed' }; // a network error
export function signIn(body: {
  email: string;
  password: string;
}): Promise<Call<{ next: 'totp' | 'enrol' }>>; // POST /admin/v1/session
export function secondFactor(body: { code: string } | { recoveryCode: string }): Promise<Call>; // POST /admin/v1/session/second-factor
export function startEnrolment(): Promise<Call<{ secret: string; otpauthUri: string }>>; // POST /admin/v1/session/enrol
export function verifyEnrolment(code: string): Promise<Call<{ recoveryCodes: string[] }>>; // POST /admin/v1/session/enrol/verify
export function changePassword(body: {
  currentPassword: string;
  newPassword: string;
}): Promise<Call>; // PUT /admin/v1/me/password
export function signOut(): Promise<Call>; // DELETE /admin/v1/session
export function loadMe(): Promise<Call<MeView>>; // GET /admin/v1/me
```

**Screen rules:**

- Each form uses `TextField`, `ErrorSummary`, `Button` and `Notice` of `@prb/ui`. `OtpInput` is not used: it is made for an OTP that the system sends (it needs `sentTo` and has a resend control). After an error: the `ErrorSummary` gets the focus, `document.title` starts with "Error: ", each password and code field is empty, the e-mail field keeps its value. The submit button has `busy` while a call runs; a second activation sends no second call.
- `/sign-in`: "E-mail address" (`type="email"`, `autoComplete="username"`), "Password" (`type="password"`, `autoComplete="current-password"`), the button "Sign in". A `Notice` from `noticeText(searchParams.notice)`. `validateSignIn` first; with errors no call. `ok` with `next: 'totp'`: `window.location.assign('/sign-in/code?returnTo=…')`; `next: 'enrol'`: `/sign-in/set-up?returnTo=…`. `error`: `signInMessage(http, code, retryAfterSeconds)`; a `400` shows `TEXT.credentials`; a status of 500 or more shows `TEXT.unavailableSignIn`. `failed`: `TEXT.unavailableSignIn`.
- `/sign-in/code`: 1 field "Code" (`inputMode="numeric"`, `autoComplete="one-time-code"`), the button "Continue", the button "Use a recovery code" (then the label is "Recovery code", and the call sends `{ recoveryCode: <the trimmed text> }`). `ok`: `loadMe()`, then `window.location.assign(firstPath(me, returnTo))`. `401` `second_factor_invalid`: `TEXT.code`, the field is empty and has `aria-invalid="true"`. `401` with each other code: `loadMe()`; `ok` continues as a success (another page of the same browser completed the step); else `window.location.assign('/sign-in?notice=pending-ended')`.
- `/sign-in/set-up`: `EnrolmentFlow` calls `startEnrolment()` 1 time at the mount (a `ref` stops a second call). It shows the secret as 8 groups of 4 characters, and `<img alt="QR code for your authenticator app" src={await QRCode.toDataURL(otpauthUri)}>` (the package `qrcode` runs in the browser; no request). `409` `enrolment_started`: the text of the notes and a link to `/sign-in`; no secret. The code field and "Continue" call `verifyEnrolment`. `401`: `TEXT.code`; the secret and the QR code stay. `ok`: keep the 10 codes in state, show them with the button "I have saved the codes", and call `window.history.pushState(null, '', '/sign-in/recovery-codes')`. The button: `loadMe()`, then `window.location.assign(firstPath(me, returnTo))`.
- `/sign-in/recovery-codes` (the server page, after a reload or the back button): the `Notice` "The recovery codes are shown only 1 time" and a link "Continue" to `/`. No codes.
- `/account/password`: "Current password" (`current-password`), "New password" and "Repeat the new password" (`new-password`), the button "Change password". `validatePasswordChange` first. `ok`: `loadMe()` and `firstPath`. `422`: `passwordMessage(code)`. `401`: `window.location.reload()`.
- `/sign-out`: `PageHeader` "Sign out" and the button "Sign out". `signOut()` `ok`: `window.location.assign('/sign-in?notice=signed-out')`.

- [ ] **Step 1: Write the failing tests.**
  - `test/admin-api-client.test.ts` (`fetch` stub):
    - `TC-R1-24-12 (client) a recovery code goes as recoveryCode`: the body is `{"recoveryCode":"abcdefghjkmn"}` and has no `code`.
    - `TC-R1-24-06 (client) the password goes as typed`: the body of `signIn` has the password with its spaces and all 256 code points.
    - `TC-R1-24-07 (client)`: a `429` with `{ error: 'too_many_requests', retryAfterSeconds: 61 }` gives `retryAfterSeconds` 61; a `502` with an empty body gives `{ status: 'error', http: 502, code: undefined, … }` and no throw; a rejected `fetch` gives `failed`.
    - `TC-R1-24-04 (client) no call has a token in its URL`: each function calls its fixed path with no query.
  - `e2e/admin/sign-in.spec.ts`: `TC-R1-24-03`, `TC-R1-24-04`, `TC-R1-24-05`, `TC-R1-24-08`, `TC-R1-24-09`, `TC-R1-24-34`, `TC-R1-24-77` with the assertions of the test-case file and of the table "Changes to the test cases". For TC-R1-24-04: `context.cookies()` has `__Host-prb_staff` (`httpOnly`, `secure`, `sameSite: 'Strict'`, `path: '/'`, `domain: '127.0.0.1'`) and no pending cookie; `document.cookie`, `localStorage` and `sessionStorage` have no value that matches `/[A-Za-z0-9_-]{43}/`; no page HTML and no request URL of the flow contains the 2 token values. For TC-R1-24-05: the status of `POST /admin/v1/session` is `401` for (a) and (b); the same texts; the e-mail value stays; the password is `''`; the context has no staff cookie. For TC-R1-24-08: `control({ op: 'm-stop' })`; the text `TEXT.unavailableSignIn`; the page text has no `ECONNREFUSED`, `3107`, `3108`. For TC-R1-24-34: after the sign-in of `PU1` the URL is `/` with the text of the notes and 0 links in the `nav`; `/dashboard?drive=kpsi26` gives `403` and the heading; `expectNoAxeViolations` on both.
  - `e2e/admin/second-factor.spec.ts`: `TC-R1-24-10`, `TC-R1-24-12`, `TC-R1-24-13` (`control({ op: 'm-start', env: { STAFF_PENDING_SECONDS: '60' } })`, the clock at `T0`, step 1, then the clock at `T0+61`), `TC-R1-24-15` ((a) a double click sends exactly 1 `POST /admin/v1/session/second-factor`, and the page shows `/dashboard`; (b) 2 pages submit the same code: 1 page or both pages show `/dashboard`, a page that does not shows `TEXT.code`; the context has exactly 1 `__Host-prb_staff` cookie).
  - `e2e/admin/first-sign-in.spec.ts`: `TC-R1-24-16`, `TC-R1-24-17` (each request URL starts with `E2E_ORIGIN`; no URL and no `history` entry has the secret or a code; the answers of `/sign-in/set-up` and `/sign-in/recovery-codes` have `no-store`; the QR `src` starts with `data:image/`), `TC-R1-24-18` (the reload: the status `409` of the enrol call, the text, the link, no secret; `staff_account.totp_secret_enc` is the same), `TC-R1-24-19`, `TC-R1-24-20` ((a) the reload shows "The recovery codes are shown only 1 time" and the body has none of the 10 codes; (b) after "I have saved the codes" and the back button, the body has none of the 10 codes), `TC-R1-24-22` ((a) `422` and the text, the 3 fields are empty; (b) `/dashboard`, 1 `PUT`; (c) the text and 0 `PUT`), `TC-R1-24-23 (a)` (`GET /dashboard` gives `303` to `/account/password`; `world.mRequests()` has no statistics request), `TC-R1-24-74` (the flow of TC-R1-24-16, then sign out: `world.consoleLog()` and `world.mLog()` contain none of: `F2`, the new password, a typed code, the secret, the 10 codes, the 2 tokens).
  - `e2e/admin/sign-out.spec.ts`: `TC-R1-24-28` (1 `DELETE /admin/v1/session`; the URL is `/sign-in?notice=signed-out`; "You have signed out."; no staff cookie; the back button does not show `165`; the old token gives `401` on `GET /admin/v1/me`), `TC-R1-24-29` ((a) `GET /sign-out` gives `200`, and `GET /admin/v1/me` still gives `200`; (b) `DELETE` with `Origin: https://evil.example` gives `403`; (c) no `Origin` and `Sec-Fetch-Site: cross-site` gives `403`; the session stays; (d) the console `Origin` gives `204`, then `/me` gives `401`), `TC-R1-24-30` (2 `DELETE` at the same time: both `204`; the session key is not in Redis; exactly 1 `staff.logout` event. If there are 2 events, do not change R1-07: tell the lead), `TC-R1-24-25` (the page `/sign-in?returnTo=%2Fdashboard&notice=session-ended` shows "Your session has ended. Sign in again.").
  - `e2e/admin/sign-in-security.spec.ts`: `TC-R1-24-69` (for `POST /admin/v1/session`, `POST /admin/v1/session/second-factor`, `POST /admin/v1/session/enrol/verify`, `PUT /admin/v1/me/password` with valid values: (a) `Origin: https://evil.example` and (b) no `Origin` with `Sec-Fetch-Site: cross-site` each give `403`; `world.auditCounts()` and `world.redisKeys()` are equal before and after).
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/admin-api-client.test.ts` and `pnpm turbo run build --filter=console && pnpm --filter console exec playwright test --project=admin e2e/admin/sign-in.spec.ts e2e/admin/second-factor.spec.ts e2e/admin/first-sign-in.spec.ts e2e/admin/sign-out.spec.ts e2e/admin/sign-in-security.spec.ts`. Expected: FAIL: the module does not exist, and `/sign-in` gives `404`. TC-R1-24-29 (b) to (d), TC-R1-24-30 and TC-R1-24-69 check R1-07 routes through the proxy; they can pass at once. Say this in the commit body.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-03 to -05, -08 to -10, -12, -13, -15 to -20, -22, -23, -25, -28 to -30, -34, -69, -74, -77`.
- [ ] **Step 4: Write the code** with the screen rules above. Each page file is a server component that reads `searchParams` with `readReturnTo` and renders 1 client component. Set `metadata.title` of each page: "Sign in – WBPRB Admin Console", "Enter the code – WBPRB Admin Console", "Set up the authenticator app – WBPRB Admin Console", "Recovery codes – WBPRB Admin Console", "Change the password – WBPRB Admin Console", "Sign out – WBPRB Admin Console".
- [ ] **Step 5: Run** `pnpm --filter console test && pnpm turbo run build --filter=console && pnpm --filter console test:e2e`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: sign-in, second factor, enrolment, password change and sign-out screens of the console`.

---

### Task 10: Dashboard screen

**Files:** Create `apps/console/app/dashboard/page.tsx`, `app/dashboard/not-found.tsx`, `components/dashboard/DashboardFigures.tsx`, `DashboardLive.tsx`, `DriveForm.tsx`, `test/dashboard-figures.test.tsx`, `e2e/admin/dashboard.spec.ts`, `dashboard-refresh.spec.ts`, `dashboard-session.spec.ts`, `dashboard-errors.spec.ts`. Modify `lib/admin-api.client.ts`, `test/admin-api-client.test.ts`, `test/navigation.test.ts`.

**Interfaces:**

```tsx
// admin-api.client.ts
export function loadStatistics(
  driveCode: string,
  options: { background: boolean },
): Promise<Call<StatisticsBody>>;
// GET /admin/v1/dashboard/drives/<encodeURIComponent(driveCode)>/statistics

// DashboardFigures.tsx (no client directive; the server page and DashboardLive render it)
export type DashboardState =
  { kind: 'no-drives' } | { kind: 'error' } | { kind: 'figures'; stats: StatisticsBody };
export function DashboardFigures(props: { state: DashboardState; now: string }): ReactElement;
// DashboardLive.tsx ('use client')
export function DashboardLive(props: {
  driveCode: string;
  initial: DashboardState;
  now: string;
}): ReactElement;
// DriveForm.tsx ('use client')
export function DriveForm(props: { drives: readonly string[]; current: string }): ReactElement;
```

**Page rules** (`app/dashboard/page.tsx`, `metadata.title` "Dashboard – WBPRB Admin Console"):

1. Read the token from `cookies()`, and `Forward` from the headers (`x-prb-request-id`, `user-agent`, `clientIpOf(x-forwarded-for)`).
2. `getDashboardDrives`: `unauthorized` gives `redirect('/sign-in?returnTo=%2Fdashboard&notice=session-ended')`. `forbidden` renders the content of `/view/no-access`. `unavailable` renders `PageHeader` "Dashboard" and the error `Notice` with a link "Refresh". `ok` with no drive: `DashboardFigures` with `no-drives`.
3. The drive is `searchParams.drive`, or the first drive. A given value that is not in the list (also an array value): `notFound()`. `not-found.tsx` shows the heading "Drive not found" and a link to `/dashboard`. It never shows the value.
4. `getDriveStatistics(token, drive, forward)`: `ok` gives `figures`; `not_found` gives `notFound()`; `unauthorized` as step 2; each other result gives `error`.
5. Render: `PageHeader` title "Dashboard"; `DriveForm`; `<h2>Drive {code}</h2>`; `<DashboardLive key={code} driveCode={code} initial={state} now={new Date().toISOString()} />`.

**`DashboardFigures` rules:** `no-drives`: the text "No drive is ready yet." only. `error`: `Notice` tone `danger` "The figures cannot be shown now. Try again in a minute." `figures` with `calculatedAt === null`: `EmptyState` title "No figures yet", body "The figures show here after the first calculation. The calculation runs each minute."; no figure row, no table. Else: `staleText` in a `Notice` tone `warning` (when it is not `undefined`); `FigureRow` with `figuresOf(stats)` (no `today`); `<p>{calculatedText(calculatedAt)}</p>`; 6 `DataTable` with the captions "Applications by stage", "Applications by state", "Applications by category", "Applications by gender", "Applications by district", "Applications by post", and the columns `value` (label "Stage", "State", "Category", "Gender", "District", "Post") and `count` (label "Applications", `numeric`). A cell value: `valueLabel`; a value with `langOf(value) === 'bn'` is in `<span lang="bn">`. `count` is `formatNumber(count)`. An empty list gives 1 row: "No applications" and `0`.

**`DashboardLive` rules:** state `{ view, now, loading, message }` from the props. It renders `<p aria-live="polite">{message}</p>` (always in the page), the control "Refresh", and `DashboardFigures`. Before hydration, "Refresh" is `<Button variant="secondary" href={'/dashboard?drive=' + code}>`. After hydration it is `<Button variant="secondary" type="button" busy={loading} onClick={…}>`. `refresh(background)`: return when `loading`; `loadStatistics(code, { background })`; `ok`: the new view, the new `now`, and `message = updatedText(new Date().toISOString())`; `error` with `http` 401: `window.location.reload()` (the proxy then gives the `303`); each other result: for the button the `error` view, for a background call no change. The automatic refresh: `setInterval` of 60 000 ms; a tick calls `refresh(true)` only when `document.visibilityState === 'visible'`; a `visibilitychange` to `visible` calls `refresh(true)` at once when the last call was 60 s ago or more. `loadStatistics` with `background: true` sends the header `X-Prb-Background: 1`; with `false` it sends no such header.

**`DriveForm` rules:** `<form method="get" action="/dashboard">` with `SelectField` (`id="drive"`, `name="drive"`, label "Drive", the options are the drive codes, `defaultValue={current}`) and `<Button type="submit" variant="secondary">Show</Button>`. With JavaScript, `onValueChange` calls `router.push('/dashboard?drive=' + encodeURIComponent(code))`; the select keeps the focus.

- [ ] **Step 1: Write the failing tests.**
  - `test/dashboard-figures.test.tsx` (`renderToStaticMarkup`):
    - `TC-R1-24-56`: the answer of TC-R1-24-41: the figure "Applications" shows `0`; each of the 6 tables has 1 body row with "No applications"; "Calculated at" shows; "No figures yet" does not show.
    - `TC-R1-24-57`: `{ kind: 'no-drives' }`: "No drive is ready yet."; no `<select`, no `<dl`, no `<table`.
    - `TC-R1-24-59`: `now` = `T0`: with `calculatedAt` `T0-300` no warning; with `T0-301` the warning text, and the figures still show.
    - `TC-R1-24-67`: with `KPSI26_BODY`: no "Registrations", "Fee confirmed", "Payments", `today`; each run of digits in the markup (grouping removed) is a count of `KPSI26_BODY` or a part of the date and time text.
    - `TC-R1-24-80 (view)`: the row of TC-R1-24-50: the cells `দার্জিলিং` and `কনস্টেবল` are in `<span lang="bn">`.
  - `test/navigation.test.ts`: `TC-R1-24-33 (page) each built function has a page`: for each key of `BUILT_FUNCTIONS`, the file `app<href>/page.tsx` exists.
  - `test/admin-api-client.test.ts`: `TC-R1-24-64 (client)`: `loadStatistics('kpsi26', { background: true })` sends `X-Prb-Background: 1` to `/admin/v1/dashboard/drives/kpsi26/statistics`; with `false` the header is not there. `TC-R1-24-51 (client)`: the URL has no query; a code `a/b` is sent as `a%2Fb`.
  - `e2e/admin/dashboard.spec.ts`: `TC-R1-24-53`, `TC-R1-24-54` (the options are exactly `kpc26`, `kpsi26`, `wbpc26`; after the choice the URL is `/dashboard?drive=wbpc26`, "Applications" shows `12,34,567`, and the select has the focus), `TC-R1-24-55` (with `expectNoAxeViolations`; the `main` has no text `0`), `TC-R1-24-61` (the 3 URLs give `404` with the heading "Drive not found"; the body has no `<script>alert(1)</script>`; no `500`), `TC-R1-24-63` (JavaScript off, the session cookie added to the context; "Refresh" is a link to `/dashboard?drive=kpsi26`; after it the page shows 170; the button "Show" submits a `GET` form).
  - `e2e/admin/dashboard-refresh.spec.ts`: `TC-R1-24-62` (a double click: exactly 1 statistics request; `aria-disabled="true"` while it runs; then 170, the new time text, the live region text "Figures updated at HH:MM IST."; the focus is on "Refresh"; no navigation request), `TC-R1-24-64` (`page.clock.install()`; (a) 0 requests after 59 s, exactly 1 after 60 s, with `x-prb-background: 1`; (b) hidden for 120 s: 0 requests; (c) visible: 1 request at once), `TC-R1-24-58` (the error `Notice` and "Refresh"; the `nav` link and the select work; the body has no `select `, `  at`, `internal_error`; after the grant and "Refresh": the figures and no error notice).
  - `e2e/admin/dashboard-session.spec.ts` (fixture `request` unless a browser is named): `TC-R1-24-26` (the clock of `M` through the control server; (a) `T0+899`: `200` with `165`; (b) `T0+899+901`: `303` to `/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dwbpc26&notice=session-ended`, the cookie cleared; (c) a new sign-in at `T0`; a `GET` each 600 s up to `T0+28200`, then at `T0+28799`: each `200`; at `T0+28800`: the `303`), `TC-R1-24-27` (browser; `SA1` disables `PA1`; "Refresh" gives the URL `/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended`, the text, no `165`, no `pageerror`), `TC-R1-24-65` (a `GET` of the statistics route with `X-Prb-Background: 1` each 60 s from `T0+60` to `T0+840`, and at `T0+899`: each `200`; at `T0+901` `GET /dashboard` gives the `303`. A second run: a `GET` of the statistics route with no header at `T0+600`; at `T0+1499` `GET /dashboard` gives `200`), `TC-R1-24-70` (requests directly to `http://127.0.0.1:3106` with the session cookie of `PA1` and `User-Agent: prb-test/1.0`: (a) `X-Forwarded-For: 203.0.113.7` and (b) `198.51.100.9, 203.0.113.7`: `GET /dashboard?drive=kpsi26` gives `200`; the new events `dashboard.drive_list_read` and `dashboard.statistics_read` have `ip` `203.0.113.7` and `device` `prb-test/1.0`; a sign-in directly on `M` (port 3107) with the same header gives a `staff.login` event with the same `ip`. (c) gives `400`; the table `audit_event` still exists; `world.mLog()` has no `syntax error`).
  - `e2e/admin/dashboard-errors.spec.ts`: `TC-R1-24-71` (`control({ op: 'fault', method: 'GET', path: '/admin/v1/dashboard/drives', status: 200, body: 'db password=x' })`; `request.get('/dashboard?drive=kpsi26')` gives `500`; the raw body has no `db password=x`, `node_modules`, `  at`, `.tsx`, `127.0.0.1:3108`; in a browser the page shows the shell (`header`, `footer`), "The console is not available now. Try again later." and a request ID).
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/dashboard-figures.test.tsx test/admin-api-client.test.ts test/navigation.test.ts` and `pnpm turbo run build --filter=console && pnpm --filter console exec playwright test --project=admin e2e/admin/dashboard.spec.ts e2e/admin/dashboard-refresh.spec.ts e2e/admin/dashboard-session.spec.ts e2e/admin/dashboard-errors.spec.ts`. Expected: FAIL: the components do not exist, and `/dashboard` gives `404`.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-26, -27, -33, -53 to -59, -61 to -65, -67, -70, -71, -80 (dashboard)`.
- [ ] **Step 4: Write the code** with the rules above.
- [ ] **Step 5: Run** `pnpm --filter console test && pnpm turbo run build --filter=console && pnpm --filter console test:e2e`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: live dashboard of the drive statistics in the console`.

---

### Task 11: Accessibility, headers and language

**Files:** Create `apps/console/e2e/admin/a11y.spec.ts`, `keyboard.spec.ts`, `headers.spec.ts`. Repair what the tests find in the files of Tasks 7, 9 and 10. A repair in `packages/ui` needs the lead first.

- [ ] **Step 1: Write the tests.**
  - `TC-R1-24-75`: for each theme of `THEMES` and each width of 1280 and 320 (`displayCookies`): `expectNoAxeViolations` on `/sign-in` (empty, and with the error of TC-R1-24-05), `/sign-in/code`, `/sign-in/set-up`, the recovery codes view, `/account/password`, `/dashboard?drive=kpsi26`, `/dashboard?drive=kpc26`, the error state of TC-R1-24-58, the `403` page of TC-R1-24-34.
  - `TC-R1-24-76`: with `Tab`, `Shift+Tab`, `Enter` and typed text only: sign in `PA1`, choose `wbpc26` (focus the select, type `w`; when the URL does not change, `Tab` to "Show" and `Enter`), select "Refresh", select "Sign out" (the header link, then the page button). On `/sign-in` the `Tab` order is: "Skip to main content", the display controls, "E-mail address", "Password", "Sign in". On `/sign-in/code` the focus starts on the `h1` or the code field. Each focused control has `outline-width` 3 px and an `outline-style` that is not `none`. After an error the focus is on the `ErrorSummary`.
  - `TC-R1-24-78`: 1 `h1` "Dashboard"; the heading levels have no gap; 1 `header`, 1 `nav` with the name "Console", 1 `main`, 1 `footer`; each `table` has a `caption` and each `th` of the head has `scope="col"`; the select has the label "Drive"; the figures are a `dl`; the title is "Dashboard – WBPRB Admin Console"; an element with `aria-live="polite"` exists before a refresh.
  - `TC-R1-24-79`: viewport 320 px, text size 120 %: `findReflowProblems(320)` of `@prb/ui/testing` gives `[]` on `/sign-in`, `/sign-in/set-up` of `PA2`, `/dashboard?drive=kpsi26`; `document.documentElement.scrollWidth <= 320`.
  - `TC-R1-24-80`: `SB` signed in, the row of TC-R1-24-50: `html` has `lang="en"`; the header name is in an element with `lang="bn"` and the same code points as the stored name; the 2 cells have `lang="bn"`; the page has no language switch (no link or button "বাংলা" or "English") and no character U+0900 to U+097F; `expectNoAxeViolations`.
  - `TC-R1-24-68` (`headers.spec.ts`, fixture `request`): `PA1` signed in; `GET` of `/sign-in`, `/sign-in/code` (with a pending cookie of a second account), `/account/password`, `/dashboard?drive=kpsi26`, `/`: each answer has `Cache-Control` with `no-store`, `X-Frame-Options: DENY`, a CSP with a nonce and `connect-src 'self'` and no `'unsafe-inline'` in `script-src`; the names of the cookies of each `Set-Cookie` are in `__Host-prb_staff`, `__Host-prb_staff_pending`, `prb_theme`, `prb_text_size`.
- [ ] **Step 2: Run** `pnpm turbo run build --filter=console && pnpm --filter console exec playwright test --project=admin e2e/admin/a11y.spec.ts e2e/admin/keyboard.spec.ts e2e/admin/headers.spec.ts`. These tests check screens that exist. Record each failure. If all pass at the first run, show for 1 test that it can fail: remove the `caption` of 1 table locally, see TC-R1-24-78 fail, and restore it. Say this in the commit body.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-68, -75, -76, -78, -79, -80`.
- [ ] **Step 4: Repair** each failure in the console files.
- [ ] **Step 5: Run** `pnpm --filter console test && pnpm --filter console test:e2e && pnpm lint && pnpm typecheck && pnpm format:check`. Expected: PASS.
- [ ] **Step 6: Commit** `fix: accessibility and header findings of the console screens` (only if step 4 changed a file).

---

### Task 12: Docs and roadmap

**Files:** Modify `README.md`, `ROADMAP.md`, `apps/console/test/console-env.test.ts`.

- [ ] **Step 1: Write the failing test.** In `console-env.test.ts`: `TC-R1-24-01 (docs) the README names ADMIN_API_URL`: `README.md` contains `ADMIN_API_URL`, `/admin/v1/dashboard/drives`, `X-Prb-Background` and `pnpm --filter console dev:origin`.
- [ ] **Step 2: Run** `pnpm --filter console exec vitest run test/console-env.test.ts`. Expected: FAIL: the README has no `ADMIN_API_URL`.
- [ ] **Step 3: Commit** `test(red): TC-R1-24-01 (docs)`.
- [ ] **Step 4: Write the docs.**
  - The settings: `ADMIN_API_URL`: required (console server); an `http:` or `https:` origin with no path, no query and no user; the browser never gets it; checked at the first use.
  - A section "The admin console": the pages; the rule that the load balancer serves `/admin/v1/*` on the console origin (design §16.1); the console runs behind exactly 1 proxy that adds the client address to `X-Forwarded-For` (D8); the sign-in needs JavaScript (D2).
  - The development set-up, in the form of the portal text (README, step 4 of the first section): `echo "ADMIN_API_URL=http://localhost:<port of the admin group>" > apps/console/.env.local`, then `pnpm --filter console dev:origin`, then open `http://localhost:3102`. `CONSOLE_ORIGIN` of the admin group must be `http://localhost:3102`.
  - The 2 dashboard routes: the access marker, the answers, `404` `drive_not_found`, `400` for a query, the 2 audit actions, and the header `X-Prb-Background: 1` (it does not move the idle end; it gives no right).
- [ ] **Step 5: `ROADMAP.md`.** Change only the row R1-24: the state `review`, and the plan link `[item plan](docs/superpowers/plans/items/R1-24-admin-console.md)`. The lead adds the pull request link.
- [ ] **Step 6: Run** `pnpm --filter console test && pnpm --filter @prb/repo-tests test && pnpm format:check`. Expected: PASS.
- [ ] **Step 7: Commit** `docs: admin console settings, dashboard routes and roadmap row R1-24`.

---

## Where each test case is

| Test cases                                                                     | Task                               |
| ------------------------------------------------------------------------------ | ---------------------------------- |
| 01                                                                             | 5 (and 12 for the README)          |
| 02                                                                             | 6                                  |
| 03, 05, 08, 09, 10, 12, 13, 15, 16, 17, 18, 19, 20, 22, 28, 29, 30, 69, 74, 77 | 9 (03 also in 7)                   |
| 04                                                                             | 9 (and 7 for the server call)      |
| 06, 07, 11, 21, 72, 73                                                         | 5                                  |
| 14, 24, 31, 36                                                                 | 7                                  |
| 23                                                                             | 2 (b), 7 and 9 (a)                 |
| 25                                                                             | 7 (and 9 for the text)             |
| 26, 27, 53, 54, 55, 56, 57, 58, 61, 62, 63, 64, 71                             | 10                                 |
| 32, 33, 37, 60, 66                                                             | 8 (33 also in 10)                  |
| 34                                                                             | 9 (and 7 for the proxy rule)       |
| 35, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52                 | 2 (38 to 42, 47, 49, 50 also in 1) |
| 59, 67                                                                         | 8 (function) and 10 (view)         |
| 65                                                                             | 3 (guard) and 10 (console)         |
| 68                                                                             | 11 (and 7 for the proxy)           |
| 70                                                                             | 7 (unit) and 10 (audit rows)       |
| 75, 76, 78, 79                                                                 | 11                                 |
| 80                                                                             | 11 (and 4, 10)                     |

All 80 test cases have a task. No test case is in "Design conflicts".

## Open owner questions (for the pull request body)

| ID  | Question                                                                                                                                                                                                                                                                           | Options                                                                                                                                                                             | Recommendation and what the plan builds                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Q1  | Design §11.2 item 3 asks for registrations, applications by step, payments. `drive_statistic` has only applications by stage, state, category, gender, district and post. Which item adds the registration count and the payment counts? Is "Submitted" the right word for a step? | A: R1-24 shows only the applications; a new item adds the registration count (central accounts); R1-18 or R1-20 adds the payment counts. B: R1-24 waits.                            | A. The plan builds A and shows no invented number (TC-R1-24-67).                                       |
| Q2  | Each read writes 1 `audit_event`. The automatic refresh writes about 480 events in an 8-hour day for each open console.                                                                                                                                                            | A: audit each read. B: no audit for a read with `X-Prb-Background`.                                                                                                                 | A (design §14 point 1 has no exception). The plan builds A.                                            |
| Q3  | Must a `prb_user` get `dashboard.read` for 1 drive? The catalogue allows the scope `drive`, but only for `super_admin` and `prb_admin`.                                                                                                                                            | A: no; keep the catalogue. B: yes; a later item changes the catalogue, and TC-R1-24-45 uses a real grant.                                                                           | A for R1-24 (design §10: the PRB admin sees the dashboards). The route already checks the drive scope. |
| Q4  | An open dashboard must not keep a session alive.                                                                                                                                                                                                                                   | A: a request with `X-Prb-Background: 1` does not move the idle end (a small change in the R1-07 guard). B: no automatic refresh. C: no rule; the session lives to the absolute end. | A. The plan builds A (Task 3). The header gives no right and can only make the own session shorter.    |
| Q5  | Must the console warn before the session ends ("Stay signed in")? The idle end is 900 s; `Accessibility.md` names 20 minutes for the candidate portal.                                                                                                                             | A: no warning in R1-24; a later item. B: a warning now.                                                                                                                             | A. The plan has no warning and no test for it.                                                         |
| Q6  | The select "Drive" shows the drive code. No table has a drive name.                                                                                                                                                                                                                | A: the code now; the name later from the drive configuration. B: a name table now (a migration).                                                                                    | A.                                                                                                     |
| Q7  | The way to the admin group.                                                                                                                                                                                                                                                        | A: the portal pattern (the load balancer serves `/admin/v1/*` on the console origin). B: a forward in the console server.                                                           | A (lead decision). The plan builds A.                                                                  |
| Q8  | With A of Q7, the sign-in, the enrolment, the password change and the sign-out need JavaScript. The dashboard read works with no JavaScript.                                                                                                                                       | A: accept (as the profile forms of the portal). B: a later item adds server forms.                                                                                                  | A.                                                                                                     |
| Q9  | The console sends the last `X-Forwarded-For` entry to the admin group as the client address. This is correct with exactly 1 trusted proxy in front of the console.                                                                                                                 | A: the fixed rule of 1 hop. B: a setting as `TRUST_PROXY_HOPS`.                                                                                                                     | A now; B when the hosting has more hops (open item 15).                                                |
| Q10 | The old-figures text shows the minute of the time (`15:24` for `T0-301`). TC-R1-24-59 says `15:25`.                                                                                                                                                                                | A: the minute of the time. B: round up.                                                                                                                                             | A. The lead changes the test case, or the owner selects B.                                             |
| Q11 | The notice on `/sign-in` comes from the query `notice`. A link from another site can show "Your session has ended" on the sign-in page. The text is from a closed list.                                                                                                            | A: accept. B: a short-lived cookie (1 more cookie; TC-R1-24-68 changes).                                                                                                            | A.                                                                                                     |

## Design conflicts

1. **§11.2 item 3**, decision: "Dashboard: registrations, applications by step, payments, by category and by post, live."
   **Problem:** the plan cannot show the registrations and the payments. Design §6.4 gives the dashboards only the drive statistics, and the R1-04 tables have no registration count and no payment state. The lead allows no migration in R1-24.
   **Proposal:** R1-24 shows the applications by stage, state, category, gender, district and post. A new roadmap item adds the registration count from the central accounts. R1-18 or R1-20 adds the payment counts to the statistics job. The pull request names this limit (owner question Q1).

No other conflict. No migration is necessary.
