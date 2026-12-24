# R1-97 Orange and Navy Look, Part 2 (Page Layouts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** The portal gets the page layouts of the approved sample: a home page with the open
advertisements, the 4 steps, the files to keep ready and automatic notices (package A); a dashboard
with the next action, 4 tiles, the applications and the dates (package B); condensed inner pages
(package C); a live password rule at sign-up (package D).

**Architecture:** A new public read route `GET /candidate/v1/public/drives` gives only public facts
of published drives. Pure functions in `@prb/eligibility` make the window, the fee limits, the time
left and the notices from these facts and from 1 clock value. The API and the portal use the same
functions. The portal server reads the route with no cookie, with a limit of 2 s, and keeps the last
good answer in its memory. The page parts are components of `apps/portal`. Their styles are new
rules in `packages/ui/src/styles/portal.css`. No new component in `packages/ui`; 1 new optional prop
of `TextField` (`describedBy`, Task D0). No new token, no change of `recipes.css`, no migration.

**Tech Stack:** NestJS (candidate group), Redis (limit of 1 address), zod, Next.js server
components, 1 client component for the notice search and 1 for the password rule, Vitest,
Playwright, axe.

**Spec:** `R1-97-orange-navy-pages.brief.md` (owner decisions of 2026-12-22 and 2026-12-23),
`docs/design-system/samples/orange-navy/sample.html` (visual reference only),
`docs/design-system/OWNER-DECISIONS.md`, design §6.4, §8.4, §8.6, §11.1, §14, §15, §16,
`docs/process/delivery.md`, `R1-97-orange-navy-pages.test-cases.md` (87 test cases).

## Decisions of 2026-12-23 (they win over the rest of this plan)

Owner answers:

- **Q8 and the banner: as the sample.** The navy banner has the full width of the window, and the open
  advertisement with its tiles is inside it, beside the headline. With 2 or more open drives, the
  drive that closes first is in the banner, and the others are in the section "Open advertisements"
  below it; no drive shows 2 times. With no open drive, or with no drive data, the banner says so in
  that place. Change Tasks A7 and A8, their test cases (TC-R1-97-23 to 27, 39), the shell tests and
  the table "Differences from the sample" first. Text stays inside the 1320 px container.
- **Q9: a public advertisement page is the later item R1-103.** Until then the link says "Log in to
  see the advertisement" for a visitor and "See the advertisement" for a candidate with a session.
- **Q10: correct the preview text in this item** (Task C5). For a drive with an edit window the text
  says that the candidate can change the answers after the submit only from the first to the last
  edit date. It states a limit of the number of changes only if the edit rules of the server have
  that limit. Other drives keep the present text. The submitted page and the declaration
  must not say the opposite. Test both kinds of drive. The Bengali text is a draft for the Board.

Owner answers to the 3 questions of pull request 1 (from the lead session, 2026-12-23):

- **Step 3 of "How to apply":** keep "Answer the questions and upload your documents."
- **Step 4 names the fee when there is one** ("Make that text dynamic. If there is no fee, then keep
  the present text, and if there is a fee, then ask the candidate to pay the fee first."). The
  cases, from the public facts of the open drives (`lastStepKeyOf`, TC-R1-97-100):
  - no open drive, no data, or no open drive with a fee (`fee` is null or `maxPaise` is 0): the
    present text;
  - each open drive has a fee for each category (`minPaise` above 0): "Pay the fee first. Then keep
    the PDF and your application number.";
  - each other mix: "Pay the fee first, if there is one for you. Then keep the PDF and your
    application number."
- **1 other open advertisement:** keep the wide panel.

For R1-102: the notice "A new version of the advertisement is published" also comes after a small
correction of a drive file.

Lead decisions: Q1 a, Q2 a, Q3 a, Q4 a, Q5 a, Q6 a, Q7 a, Q11 a, Q12 a, Q13 a, Q15 a, and L1 to L4 as
proposed. Q14: build the sign-up only and put the reset page in the pull request as an owner
question. The security review of the gate must check L2 (the limit fails open).

Answers of the owner to the 3 questions of pull request 2 (2026-12-23, from the lead session; built in
pull request 3):

- **Q14: (a).** The reset page has the same live rule below its new password box, in the 2 languages.
- **Hint.** `account.password.rules` loses its first sentence "At least 10 characters.", because the
  live rule says it. The 2 other sentences stay. Only the sign-up and the reset page use this text.
- **Fee texts of the dashboard.** The 2 texts stay as built.

Addition of the lead session (2026-12-23, built in pull request 3): when the contact change request
(R1-105) is not readable, the profile page shows the same notice as the dashboard and the profile, not
the error page. The log line is `profile_part_failed`. The tests are the profile cases of TC-R1-105-93.

Pull requests: 1 = package A, 2 = packages B and D, 3 = package C, in this order.

### The banner in detail (lead session of the build, 2026-12-22; from answer Q8)

This part replaces D-6 for the home page, and the related lines of Tasks A7 and A8.

- **Frame.** `PortalShell` does not change. The home page has 1 root `div.rb-home` as the only child
  of `main`. A rule of `portal.css`, `.rb-portal > .rb-page:has(> .rb-home)`, gives this `main` the
  full width and no padding. `.rb-home-hero` is the band. Its inner box `.rb-home-in` and the box of
  the sections below have the width 1320 px or less and the page padding (28 px, 16 px on a phone).
  A browser with no `:has` shows the band inside the container; nothing is lost.
- **Left column of the banner:** the `h1`, the lead line and the actions.
- **Right column of the banner (`.rb-home-board`):**
  - 1 or more open drives: the first drive of the answer (it closes first): an `article` with an
    `h2` name, "Open now", advertisement number, last date with time and the link in the orange slab
    (`.rb-home-slab`), and 3 tiles: time left, fee, edit window (no edit tile when the public data has no edit window).
  - No open drive: 1 flat box (`.rb-home-tile`) with the text `drives.empty`. No tile and no link.
  - No drive data: the same box with `home.open.unavailable`.
- **Section "Open advertisements" (`h2`):** only with 2 or more open drives. It has the second drive
  and each later one, each as an `article` with an `h3` name and the same facts and link. With 0 or
  1 open drive the section is not in the page.
- **Opens soon:** its own section below the banner, as before.
- No drive has 2 panels. A notice of the same drive is not a panel.
- From 1024 px the banner has 2 columns; below, 1 column with the headline first. The slab is beside
  its tiles from 768 px; below, the 3 tiles are below the slab (1 column at 320 px if the text needs
  it).
- **Package B and C.** The bands of the dashboard and of the submitted page stay inside the
  container (D-6): the answer of the owner is for the home page.

Changed test (old -> new): TC-R1-58-08 (`apps/portal/e2e/frame.spec.ts:57`) measures `main` on `/`
-> it measures `main` with the same values on a page with the normal frame, and on `/` it measures
the inner boxes of the banner and of the sections with the same values (1320 px, 28 px and 16 px,
same centre), and the banner has the full width of the window. No limit changes.

## Global Constraints

- The sample data is invented. No date, fee, name or number of the sample goes into the product, a
  test or a text (`2027`, `EFR`, `49`).
- No inline `style` attribute (CSP). No third-party font or file. No new dependency. No change of
  `.github/workflows/ci.yml` or of an existing migration. No new migration.
- No new token, no change of `tokens.json`, `tokens.css`, `recipes.css` or `bundle.css` (SHA-256
  guards TC-R1-58-01 and TC-R1-96-44). New rules go into `portal.css`.
- Each selector of `portal.css` has `.rb-portal` and not `.rb-console`. No `!important`. Type sizes
  in rem. A rule that uses `--shadow-raised`, `--shadow-button`, `--shadow-inset`,
  `--shadow-pressed`, `--radius-control`, `--radius-card`, `--primary-hi`, `--primary-lo`,
  `--bright*` or `--field` starts each selector with `:where(html:not([data-theme='contrast']))`.
  Each band, panel and tile has a complete flat base rule with a border first, then the look rule.
- A rule whose selector has `rb-drive-`, `rb-account` or `rb-dash` does not name a class of
  `components/profile` or `components/apply/preview` (TC-R1-62 guard,
  `packages/ui/test/portal-scope.test.ts:377-439`).
- No old i18n key changes its text, its order or its presence. New texts are new keys, in English
  and Bengali. A Bengali value has no Latin letter outside the allow list of
  `packages/ui/test/i18n.test.ts`: units and formats (`JPEG`, `PDF`, `KB`, `px`) come from a
  formatter or a placeholder, and the page puts them in `<span lang="en">`.
- In the portal only `lib/candidate-api.server.ts`, `lib/candidate-api.client.ts`,
  `lib/account-api.server.ts` and `lib/account-api.client.ts` contain `fetch(`.
- Files below `apps/api/src/drives` and `packages/eligibility/src` have no `new Date(`,
  `Date.now(`, drive code, table name, SQL or kysely import (TC-R1-13-31). The time comes from
  `runtime.now()`: the caller gives `now: Date` to each function of `packages/eligibility`, and a
  function there gives a calculated time as a number of milliseconds, never as a text.
- Do not make a contrast, reflow, target-size or axe test weaker. Do not delete or skip a test. A
  changed assertion of an old test is in the `test(red)` commit of its task and in the list
  "old -> new" of that task.
- Do not commit `drives/efr_rifleman_2027/` or another test drive folder. Do not change a file in
  `drives/`.
- Do not add a link to a help, how-to-apply, FAQ, feedback, policy or sitemap page.
- 1 writer for `packages/ui/i18n/*.json`, `apps/portal/i18n/account.*.json`,
  `packages/ui/test/support/i18n-later.ts`, the 11 `i18n-r1-*.test.ts` files, `portal.css` and
  `ROADMAP.md`. See "Shared files and parallel work".
- Synthetic data only. Never push to `main`. Never merge the pull request.

## Review Focus

The release 1 build plan has no Review Focus line that names R1-97. These are the risks of this
item. Each one has a test step:

1. The public route gives a value that is not public, or a version that is not published
   (Task A4: TC-R1-97-05, 06).
2. The page says "open" for a closed drive because of a cache (Task A4: TC-R1-97-12; Task A5:
   TC-R1-97-93; Task A10: TC-R1-97-31).
3. The limit for 1 address stops the home page for all visitors, or a false `X-Forwarded-For`
   gives a new limit (Task A3: TC-R1-97-09, 10; Task A5: TC-R1-97-97; Tasks A5 and A10:
   TC-R1-97-40).
4. A candidate value goes into a public answer, a log line, the memory copy of the portal or the
   props of a client component (Task A10: TC-R1-97-38; Task B4: TC-R1-97-57; Task D2: TC-R1-97-85).
5. A condensed layout loses a field, a text, a validation or a legacy instruction (Task C0:
   TC-R1-97-59).
6. A changed assertion hides a regression (the "old -> new" list of each task; Tasks A10, B4, C8).

## Design

### D-1. Contract of the public read route

| Point        | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Path         | `GET /candidate/v1/public/drives`. Candidate group only. `@Public()` on the `GET` handler only. `POST`, `PUT`, `PATCH`, `DELETE` have handlers that throw `NotFoundException` (pattern of `drive-list.controller.ts:28-49`): 403 `forbidden` for a wrong origin, 401 with no session, 404 with a session                                                                                                                                                                                                                                                                                              |
| Input        | No query, no path parameter, no body. The session cookie is not read. A cookie of any form changes nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 200 body     | `{ "now": string, "drives": PublicDrive[] }`. `now` is the service clock as UTC ISO text with milliseconds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Headers      | `Cache-Control: no-store` (the present `noStore` of each API answer). No `Set-Cookie`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Server cache | In the process, for the drive facts only: `PUBLIC_DRIVES_CACHE_SECONDS`, default 60, range 0 to 300, 0 = no cache. Its age uses the service clock. 1 shared load for parallel requests. A failed load is not kept. If a load fails and the old facts are not older than 600 s, the old facts are used. They are also used when a load takes more than 1 s. A load fails after 5 s, and when no published version is readable. The database stops a statement of a load after 3 s, and 2 reads at most run at the same time: the pool is also the pool of the log-in. The limit fails open after 0.5 s |
| Rate limit   | 1 address: `PUBLIC_DRIVES_IP_LIMIT` requests (default 120, range 1 to 100000) in a fixed window of 60 s. Address = `clientIpOf(req)` (`TRUST_PROXY_HOPS`), key = `ipLimitKey` (IPv4, or /64 of IPv6). Redis key `public:drives:ip:<HMAC-SHA-256 with sessionHmacKey>`. The limit is taken before the cache                                                                                                                                                                                                                                                                                            |
| Errors       | 429 `too_many_requests` with `retryAfterSeconds` (`CodedHttpException`), no drive data. 400 when `req.ip` is not an address (present `clientIpOf`). 500 with the present body and no detail when the facts cannot be read and no old facts exist. Never an empty list for a failure                                                                                                                                                                                                                                                                                                                   |
| Writes       | None. No audit row, no session change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

`PublicDrive`, with all its keys (the fixed key list of TC-R1-97-05):

```ts
interface PublicDrive {
  driveCode: string;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string; // as in the file, +05:30
  closesAt: string;
  opensAtInstant: string; // UTC
  closesAtInstant: string;
  window: 'open' | 'upcoming' | 'closed';
  fee: { minPaise: number; maxPaise: number } | null;
  editWindow: {
    opensAt: string;
    closesAt: string;
    opensAtInstant: string;
    closesAtInstant: string;
    state: 'not_open' | 'open';
  } | null;
  uploads: {
    photo: {
      contentTypes: string[];
      minBytes: number;
      maxBytes: number;
      widthPx: number;
      heightPx: number;
    };
    signature: {
      contentTypes: string[];
      minBytes: number;
      maxBytes: number;
      widthPx: number;
      heightPx: number;
    };
    // The different rules of rules.documents, each 1 time; empty: the drive asks for no document
    documents: { contentTypes: string[]; minBytes: number; maxBytes: number }[];
  };
  newVersionAt: string | null; // UTC; see D-4
}
```

- **Which drives.** Only a drive of `listPublicDrives` (database state `ready`, publish state
  `published`). It is in the answer when `windowOf` gives `open` or `upcoming`, or when it is
  `closed` and `editWindowStateOf` gives `not_open` or `open` (conflict DC1).
- **Order.** `open`, then `upcoming`, then `closed`; in each group by `closesAtInstant`, then
  `driveCode`.
- **`editWindow`.** `null` when `editWindowStateOf` gives `none` or `closed`. `publicFactsOf` has
  `fields` and makes `null` from an empty list; the public facts have no `fields`. Thus the D4
  drives have `null`.
- **`fee`.** Online total of a row = `applicationFee + processingCharge + channels.online`.
  `minPaise` and `maxPaise` are the lowest and the highest total of the rows that have the channel
  `online`. No row with `online`: `null`. No category is evaluated.
- **Never in the body:** `version`, `contentHash`, `rulesVersion`, `recordedAt`, a staff ID, a
  state of the publish table, a reason text, `eligibility`, `canStart`, `categoryLabel`,
  `missingSections`, `rules`, posts, seats, the e-Sahaj charge, a count, a database name. The
  builder makes each key by name. It never spreads `facts`.

### D-2. Other decisions

| ID   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-3  | **Time left (P7).** End = `closesAtInstant` + 1 s. Rounded down: days from 24 h, then hours, then minutes, then "less than 1 minute". At the end or later: `null`. `daysLeft` of `packages/ui` does not change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D-4  | **Notices.** `open` (drive is open; date `opensAtInstant`; link `/drives`), `near` (drive is open and `now` >= end - 7 days; date = end - 7 days; link `/drives`; the text has the exact last date and time), `edit` (edit state `open`; date = edit `opensAtInstant`; link `/applications`), `version` (`newVersionAt` is not `null` and the window is `open` or `upcoming`; date `newVersionAt`; link `/drives`; 1 neutral text). A notice whose date is after `now` is not made (each type). Order: date, newest first; then `driveCode`; then type in this order. `newVersionAt` = `live_at` of the published version, only when the drive has a row with the state `superseded`                                                                                                                                                                          |
| D-5  | **Search.** It shows from 4 notices (`MANY`), only after hydration. It compares the NFC, lower-case, trimmed text with `String.includes`. No regular expression. The live region is in the page from the first render. It gets its text 400 ms after the last key                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| D-6  | **Page frame.** `PortalShell` does not change. The home banner has the full width (see "The banner in detail"). The next-action band and the submitted band are rounded bands inside `main.rb-page`. Each band on navy or orange has its own rule for `--focus-ring-inverse`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D-7  | **Portal read of the route.** `loadPublicDrives()` sends no cookie and no forwarded header, with a limit of 2000 ms (`WAIT`). It keeps the last good answer in the memory of the process, with a monotonic time. `now` of a copy = `now` of the answer + the time since the answer. The copy is used first when it is younger than `PUBLIC_DRIVES_COPY_SECONDS` (default 5, range 0 to 60, 0 = never first), and after a failure (time-out, 429, 5xx, other form) when it is not older than 120 s. Else the result is `unavailable`. Parallel loads in 1 portal process share 1 request, also with no copy and when the copy ends; a failed shared request is not kept. Thus 1 portal process sends 12 good requests or less in 60 s with the default setting. The portal makes `window`, the edit state, the time left and the notices again from this `now` |
| D-8  | **End-to-end settings.** `PUBLIC_DRIVES_CACHE_SECONDS=0` in `apps/portal/e2e/profile/services.ts` and `PUBLIC_DRIVES_COPY_SECONDS=0` in `apps/portal/playwright.config.ts`: a test sets the clock and sees the result at the next load. `PUBLIC_DRIVES_COPY_SECONDS=0` stops only the use of the copy as the first source: after a failure the copy is still used, so TC-R1-97-40 runs on this portal. The cache and the copy have integration and unit tests. `PUBLIC_DRIVES_IP_LIMIT=1000` in `services.ts`                                                                                                                                                                                                                                                                                                                                                 |
| D-9  | **Home page and the session.** `/` and `/bn` get `Cache-Control: no-store` in the 2 `proxy.ts` files (byte copy). The header user of the home page comes from `homeSessionUser(token)`: `loadSessionUser` with a limit of 2000 ms, 1 call for each request (`cache` of React). After the limit, the page has the view of a visitor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D-10 | **Icons.** No new icon. Photograph `user`, signature `pen`, certificates `file`, time `clock`, date `calendar`. Each icon is decoration (`aria-hidden`); the text carries the meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D-11 | **Dashboard data.** `profile`, `applications`, `drives` and the public route start together, each with a limit of 4000 ms. Then 1 draft read for the draft of the next action. When the next action is an edit: the edit read of its application, because the summary has no count of the edits; the next application only when no edit is left (TC-R1-97-53). A failed session part writes the log line `dashboard_part_failed`; a failed public route writes `public_drives_failed`. The public route gives the clock (`now`) and the edit window dates. No new session route. A 401 of a session request gives the log-in redirect                                                                                                                                                                                                                         |
| D-12 | **Dashboard tiles.** The 4 tiles are the present `ul.rb-dash` with `a.rb-dash-card`, in the order last date, profile, applications, admit cards. The pinned rules `.rb-dash` and `.rb-dash-card` stay. A tile has a label, a value and 1 small line                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D-13 | **Content of package C.** The present content, the present headings and the present focus targets stay. Only the layout, the spacing and the look change. See "Differences from the sample"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D-14 | **Password rule.** `passwordLengthMet(value)` is true exactly when `normalizePassword(value)` does not throw `password_too_short`. The number in the text is `PASSWORD_MIN`. The rule line is in the page from the first render, in the description of the password field, through the new prop `describedBy` of `TextField` (no script writes `aria-describedby`). The live region changes only when the state changes, 500 ms after the last key                                                                                                                                                                                                                                                                                                                                                                                                            |

### Texts

New keys of package A in `packages/ui/i18n/en.json` and `bn.json`. English values marked "sample"
are the words of the sample page `#home`, if they hold no invented data. The builder writes the
Bengali drafts and lists them in the pull request.

| Key                                                                                                                                                                | English                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `home.hero.title`, `home.hero.lead`                                                                                                                                | sample headline; sample lead line                                                                                                                                                |
| `home.hero.dashboard`                                                                                                                                              | "Go to your dashboard"                                                                                                                                                           |
| `home.open.heading`, `home.open.pill`                                                                                                                              | "Open advertisements"; "Open now"                                                                                                                                                |
| `home.open.lastDate`, `home.open.timeLeft`, `home.open.fee`, `home.open.edit`                                                                                      | "Last date"; "Time left"; "Application fee"; "Edit window"                                                                                                                       |
| `home.open.see`, `home.open.seeLogIn`                                                                                                                              | "See the advertisement"; "Log in to see the advertisement"                                                                                                                       |
| `home.open.unavailable`                                                                                                                                            | "The list of advertisements is not available now. Try again in a few minutes."                                                                                                   |
| `home.soon.heading`                                                                                                                                                | "Opens soon"                                                                                                                                                                     |
| `home.fee.none`, `home.fee.range`                                                                                                                                  | "No fee"; "{min} to {max}, by category"                                                                                                                                          |
| `home.edit.range`, `home.soon.opens`                                                                                                                               | "{from} to {to}"; "Opens on {date}"                                                                                                                                              |
| `timeLeft.day`, `timeLeft.days`, `timeLeft.hour`, `timeLeft.hours`, `timeLeft.minute`, `timeLeft.minutes`, `timeLeft.underMinute`                                  | "1 day"; "{n} days"; "1 hour"; "{n} hours"; "1 minute"; "{n} minutes"; "less than 1 minute"                                                                                      |
| `home.steps.heading`, `home.steps.1.title` to `home.steps.4.title`, `home.steps.1.body` to `home.steps.4.body`, `home.steps.4.bodyFee`, `home.steps.4.bodyFeeSome` | sample: sign up, fill your profile, fill the application, submit and download                                                                                                    |
| `home.ready.heading`, `home.ready.photo`, `home.ready.signature`, `home.ready.documents`                                                                           | "Keep these ready"; "Photograph"; "Signature"; "Certificates"                                                                                                                    |
| `home.ready.image`, `home.ready.file`                                                                                                                              | "{format}, {min} to {max}, {width} x {height} {unit}"; "{format}, {min} to {max}"                                                                                                |
| `home.ready.noRule`                                                                                                                                                | "The advertisement gives the file sizes."                                                                                                                                        |
| `home.notices.heading`, `home.notices.none`, `home.notices.unavailable`                                                                                            | "Notices"; "There is no notice now."; "The notices are not available now."                                                                                                       |
| `home.notice.open`, `home.notice.near`, `home.notice.edit`, `home.notice.version`                                                                                  | "Applications are open: {name}"; "The last date is near: {name}. Apply by {date}."; "The edit window is open: {name}"; "A new version of the advertisement is published: {name}" |
| `home.search.label`, `home.search.clear`, `home.search.none`, `home.search.count1`, `home.search.count`                                                            | "Search in the notices"; "Clear the search"; "No notice has \"{query}\"."; "1 notice"; "{n} notices"                                                                             |

Packages B, C and D give their keys in their tasks.

## Commands

- Unit and integration: `pnpm --filter @prb/eligibility test`, `pnpm --filter @prb/drive-config
test`, `pnpm --filter @prb/api test -- <file>`, `pnpm --filter portal test -- <file>`,
  `pnpm --filter @prb/ui test`, `pnpm --filter @prb/repo-tests test`. (The builder reads the exact
  package names in each `package.json`.)
- Portal end-to-end: `pnpm --filter portal test:e2e -- --project=profile <file>`,
  `--project=account <file>`, `--project=chromium <file>`.
- Static: `pnpm lint && pnpm typecheck && pnpm format:check`.
- Run these commands in the cloud session. Do not run a build or a test suite on the PC of the
  owner.

Each task: write the tests, run them, see the given failure, commit `test(red): <IDs>`; write the
code; run all tests of the changed packages and the named end-to-end files; commit the code.

## Tasks

IDs from TC-R1-97-90 are tests of this plan.

### Package A: home page and public route (pull request 1)

### Task A0: Key list, guards and "before" screenshots (1 writer)

**Files:** `packages/ui/test/support/i18n-later.ts`, the 11 files
`packages/ui/test/i18n-r1-{16,22,23,58,59,60,62,65,68,78,96}.test.ts`,
`packages/ui/test/i18n-r1-97.test.ts` (new), `apps/portal/test/screens-static.test.ts`,
`apps/portal/e2e/profile/screens/r1-97-shots.spec.ts` (new), `docs/ux/screens/r1-97/README.md`
(new), `docs/ux/screens/r1-97/before/*.png`.

**Interfaces:** `export const R1_97_KEYS: readonly string[]` and
`export const R1_97_ACCOUNT_KEYS: readonly string[]` in `i18n-later.ts`, empty at this task.

- [ ] Red: `TC-R1-97-41 no old text changes, and each new key is in en and bn` in
      `i18n-r1-97.test.ts`: the SHA-256 of the entries of `en.json` and `bn.json` without
      `R1_97_KEYS` is the value of the tree `a38c0352`; the same for `account.en.json` and
      `account.bn.json` without `R1_97_ACCOUNT_KEYS`; each key of the 2 lists has a value in the 2
      languages, equal placeholders and a Bengali letter in the `bn` value; no value has `2027`,
      `EFR`, `49`, `Results`, `ফলাফল` or `click here`.
- [ ] Changed tests (old -> new): each of the 11 files leaves out `R1_97_KEYS` also (the same
      pattern as `R1_96_KEYS`, `i18n-r1-96.test.ts:9-27`); `i18n-r1-78.test.ts:18-33,54-72` leaves
      out `R1_97_ACCOUNT_KEYS` also. `screens-static.test.ts:36,47`: the list of folders with no
      literal text, no console call and no `style=` gets `components/home`. No hash changes.
- [ ] Run `pnpm --filter @prb/ui test`. Expected: PASS (guard, the lists are empty). Commit
      `test(red): TC-R1-97-41 (guard, records a38c0352)`.
- [ ] Write `r1-97-shots.spec.ts` (pattern of `orange-navy-shots.spec.ts:50`; PNG files only with
      `R1_97_SCREENS=before|after`): each changed page in Light and Dark at 1366 and 375 px; the
      home page also in Bengali and with 0, 1 and 2 open drives (clocks `C0`, `C1`, `C2`). Run it
      with `before`. Commit `docs: R1-97 screenshots before`.

### Task A1: Public drive facts and pure functions (`@prb/eligibility`)

**Files:** `packages/eligibility/src/public/types.ts`, `fee.ts`, `drive.ts`, `time-left.ts`,
`notices.ts`, `response.ts` (all new), `packages/eligibility/src/index.ts`,
`packages/eligibility/test/public-*.test.ts` (new).

**Interfaces:**

```ts
export type PublicWindow = 'open' | 'upcoming' | 'closed';
/** PublicDrive of D-1 without `window`; editWindow without `state`, null when the file has no edit field. */
export interface PublicDriveFacts {
  /* ... */
}
export interface PublicDrive {
  /* D-1 */
}
export interface PublicDrivesResponse {
  now: string;
  drives: PublicDrive[];
}
export function publicFeeOf(
  rules: Pick<RuleConfig, 'fee'>,
): { minPaise: number; maxPaise: number } | null;
export function publicFactsOf(
  facts: DriveFacts,
  rules: Pick<RuleConfig, 'fee'>,
  newVersionAt: string | null,
): PublicDriveFacts;
/** null: the drive is not in the answer at this time. */
export function publicDriveAt(facts: PublicDriveFacts, now: Date): PublicDrive | null;
export function publicDrivesAt(facts: readonly PublicDriveFacts[], now: Date): PublicDrive[]; // ordered
export type TimeLeft =
  { unit: 'days' | 'hours' | 'minutes'; count: number } | { unit: 'under_minute' };
export function timeLeftOf(closesAtInstant: string, now: Date): TimeLeft | null;
export type NoticeType = 'open' | 'near' | 'edit' | 'version';
/** atMs: the date of the notice in epoch milliseconds. The portal makes the ISO text and the date text. */
export interface PublicNotice {
  id: string;
  type: NoticeType;
  driveCode: string;
  names: { en: string; bn: string };
  atMs: number;
  closesAt: string;
}
export const NEAR_DAYS = 7;
export function noticesOf(drives: readonly PublicDrive[], now: Date): PublicNotice[]; // ordered; none with atMs after now
export function parsePublicDrivesResponse(value: unknown): PublicDrivesResponse | null; // zod: a new key is dropped, enums strict
```

`publicFactsOf` sets `editWindow` to `null` when the file has no edit window or `fields` is empty (the
rule `none` of `editWindowStateOf`, `packages/drives/src/edit-window.ts:28-41`). `publicDriveAt` uses
`windowOf` (`packages/eligibility/src/window.ts:8-17`) 2 times: for the application dates, and for the
2 edit instants (`upcoming` = `not_open`, `open` = `open`, `closed` = no edit window). It cannot call
`editWindowStateOf`, because the public facts have no `fields`; TC-R1-97-90 compares the 2 results.
The parser follows the 2 present parsers (`packages/eligibility/src/response.ts:1-4`): during a
deployment an older portal must accept an answer that has a new key.

- [ ] Red:
  - `TC-R1-97-14 the public fee has the lowest and the highest online total`: `kp_cons_2024`
    2000 and 17000; `wbp_si_2024` 2000 and 27000; `t_free` 0 and 0; `t_one` 17000 and 17000; a file
    with no `online` channel gives `null`; the function gets no category value.
  - `TC-R1-97-16 the time left is rounded down`: each time and result of the test case, the result
    `null` at `END`, never 0 or negative, equal results with `process.env.TZ` `UTC` and
    `Asia/Kolkata`.
  - `TC-R1-97-18 the notices "applications are open", newest first`: at `C3` with D4: `wbp_si_2024`
    9 March, `wbp_cons_2024` 7 March, `kp_cons_2024` 1 March; an upcoming drive gives none.
  - `TC-R1-97-19 the notice "the last date is near"`: none at `2024-03-22T18:29:59.999Z`; 1 at
    `2024-03-22T18:30:00.000Z` and at `LAST` with `atMs` = `Date.parse('2024-03-22T18:30:00.000Z')`
    (23 March 2024, `00:00` India time); none for
    `kp_cons_2024` at `END`.
  - `TC-R1-97-20 the notice "the edit window is open"`: at `CE` only 1 notice, `t_edit`, `atMs` =
    8 April 2024, `00:00` India time; no notice for a D4 drive; 0 notices at `2024-04-14T18:30:00.000Z`.
  - `TC-R1-97-22 (order) the order of the notices is fixed`: 3 notices with the same `atMs`: by
    `driveCode`, then by type; 2 calls give equal lists; 0 drives give `[]`.
  - `TC-R1-97-90 publicDriveAt and the parser`: window and edit state at each instant of
    TC-R1-97-03, 04 and 15, with the edit state equal to `editWindowStateOf` of the full facts; empty
    `fields` give `editWindow: null`; a drive closed with edit state `none` or `closed` gives
    `null`; the parser drops 1 more key (it is not in the result) and gives `null` for 1 missing key,
    a wrong `window` or a wrong edit `state`.
  - `TC-R1-97-98 no notice has a date after now`: an open drive with `newVersionAt` 1 ms after `now`:
    no `version` notice, and its `open` notice stays; with `newVersionAt` = `now`: 1 `version`
    notice.
- [ ] Run `pnpm --filter @prb/eligibility test`. Expected: FAIL, the module `./public/fee.js` does
      not exist. Commit `test(red): TC-R1-97-14, 16, 18, 19, 20, 22, 90, 98`.
- [ ] Code: the 6 files and the exports. No `new Date(`: use `now.getTime()`, `Date.parse` and numbers.
- [ ] Run the package tests and `pnpm --filter @prb/repo-tests test -- drive-list-source`.
      Expected: PASS. Commit `feat(eligibility): public drive facts, time left and notices (R1-97)`.

### Task A2: The published drives with their live date (`@prb/drive-config/read`)

**Files:** `packages/drive-config/src/read.ts`, `read-entry.ts`, `index.ts`,
`packages/drive-config/test/list-public.test.ts` (new),
`packages/repo-tests/src/drives-boundaries.test.ts`.

**Interfaces:**

```ts
export interface PublicReadyDrive {
  driveCode: string;
  version: number;
  liveAt: Date;
  replacesEarlier: boolean;
}
/** As listReadyDrives, with live_at and "the drive has a superseded row". Ordered by drive code. */
export async function listPublicDrives(db: QueryExecutorProvider): Promise<PublicReadyDrive[]>;
```

`listReadyDrives` does not change (many tests use `toStrictEqual` on its result).

- [ ] Red: `TC-R1-97-91 listPublicDrives gives only ready drives with a published version`: a
      published version 1: `replacesEarlier` false; after `publishForTest` of version 2 with `now`:
      version 2, `liveAt` = that time, `replacesEarlier` true; a first published version 2:
      false; states `recorded`, `prepared`, `approved`, `awaiting_recheck`, `refused`,
      `withdrawn` and a database state `creating` or `failed` give no row for that version; the
      query is a fixed text with no parameter.
- [ ] Changed test (old -> new): `drives-boundaries.test.ts:96-106` and its second list near
      line 130: 3 names -> 5 names, with `withStatementLimit` of the item gate (`latestConfigVersion`, `listPublicDrives`, `listReadyDrives`,
      `readConfigVersion`). Reason: conflict DC3.
- [ ] Run. Expected: FAIL, `listPublicDrives` is not a function. Commit `test(red): TC-R1-97-91`.
- [ ] Code. Commit `feat(drive-config): list of the published drives with the live date (R1-97)`.

### Task A3: Limit of 1 address and the 2 settings

**Files:** `apps/api/src/common/ip-window-limit.ts` (new), `apps/api/src/config.ts`,
`apps/api/src/account/account.runtime.ts`, `apps/api/test/public-drives-limit.test.ts` (new),
`apps/api/test/public-drives-world.ts` (new), the config test of `apps/api`, `README.md`,
`.env.example`.

**Interfaces:**

```ts
export interface IpWindowLimit {
  take(ip: string): Promise<AttemptTake>;
}
export function createIpWindowLimit(deps: {
  redis: Redis;
  hmacKey: string;
  prefix: string;
  command: string;
  limit: number;
  windowSeconds: number;
  now: () => Date;
}): IpWindowLimit;
// AccountRuntime: publicDrivesLimit: IpWindowLimit; config.publicDrivesIpLimit; config.publicDrivesCacheSeconds
```

The script is the fixed-window script of `apps/api/src/staff/session/ip-limit.store.ts:19-37`.
The staff store does not change in this item.

- [ ] Red (real Redis):
  - `TC-R1-97-09 the limit of 1 address`: with `PUBLIC_DRIVES_IP_LIMIT=5` and the address
    `203.0.113.10`: 5 x 200; the 6th 429 `too_many_requests` and a body with no `drives`;
    `203.0.113.11` 200; after 60 s of the service clock 200; no Redis key contains `203.0.113`.
  - `TC-R1-97-10 a false X-Forwarded-For gives no new limit`: with the trusted number of proxies
    of the test app, a different false first value each time: the request above the limit gives
    429; the value `' or 1=1 --` gives no 500, and no log line has it.
  - `TC-R1-97-92 the 2 settings`: defaults 120 and 60; `0`, `100001`, `1.5` and `x` for the limit
    and `-1`, `301` and `x` for the cache are refused with the name of the setting.
- [ ] Run. Expected: FAIL (404 for the route, and the settings are unknown). Commit
      `test(red): TC-R1-97-09, 10, 92` together with the red tests of Task A4 (1 commit, because
      the route of A4 carries the limit).
- [ ] Code of this task: the store and the settings. README: 2 rows in the settings table of the
      API. `.env.example`: 2 comment lines with the defaults, after `BOT_CHECK_WINDOW_SECONDS`
      (line 117): `# PUBLIC_DRIVES_IP_LIMIT=120` and `# PUBLIC_DRIVES_CACHE_SECONDS=60`. The code
      commit is the one of Task A4.

### Task A4: The public route

**Files:** `apps/api/src/drives/public-drives.service.ts`, `public-drives.controller.ts`,
`public-drives.module.ts` (all new), `apps/api/src/groups.ts`,
`apps/api/test/public-drives.test.ts`, `public-drives-cache.test.ts` (new),
`apps/api/test/account-routes.test.ts`, `README.md` (route list).

**Interfaces:**

```ts
@Controller('candidate/v1/public/drives')
export class PublicDrivesController { @Public() @Get() list(@Req() req: Request): Promise<PublicDrivesResponse> }
@Injectable()
export class PublicDrivesService {
  list(req: Request): Promise<PublicDrivesResponse>; // 429, 400, 500
  clearCache(): void; // for tests; no route calls it
}
```

`list`: `clientIpOf(req)`; `runtime.publicDrivesLimit.take(ip)`; the facts from the cache or from
1 load (`listPublicDrives`, then `readConfigVersion` for each, then `publicFactsOf`);
`publicDrivesAt(facts, runtime.now())`. A Redis error of the limit lets the request go on
and writes 1 line `public_drives_limit_failed` with a code only (lead decision L2). Log lines:
`public_drive_unreadable` (drive code, version, code) 1 time for each load, and
`public_drives_load_failed` with `errorFields`. No line has an address, a file content or a
connection text.

- [ ] Red (`useDriveListWorld`, `seedVersion`, `setClock` of `apps/api/test/drive-list-world.ts`):
  - `TC-R1-97-01 the public list at C3`: no cookie, no `Origin`: 200; codes `kp_cons_2024`,
    `wbp_cons_2024`, `wbp_si_2024`; each `open`; names, advertisement numbers, `opensAt`,
    `closesAt`, fee limits and upload rules of the table of the test-case file; no `kp_si_2023`.
  - `TC-R1-97-02 open or open soon`: the lists at `C0`, `C0U`, `C1U`, `C2`, `C1`.
  - `TC-R1-97-03 the first second`: upcoming at `2024-02-29T18:30:00.999Z`, open 1 ms later.
  - `TC-R1-97-04 the last minute in 3 time zones`: open at `2024-03-29T18:29:00.000Z` and `LAST`;
    not in the body at `END`; equal bodies with `TZ` `UTC`, `Asia/Kolkata`, `America/New_York`.
  - `TC-R1-97-05 only the keys of the contract`: with D4, `t_edit` and 1 candidate with a profile,
    a draft and a submitted application: the set of keys at each level is the list of D-1; the
    body text has none of the words of the test case and no value of the candidate.
  - `TC-R1-97-06 no version that is not published`: `t_hid`; version 2 `HIDDEN V2` of
    `wbp_cons_2024` in each of the 6 states; a published drive with database state `creating` or
    `failed`; `clearCache()` before each read: no `HIDDEN`, version 1 facts, no such drive.
  - `TC-R1-97-07 no session is read`: no cookie, a valid cookie, an expired cookie, the value
    `x`: equal 200 bodies (without `now`), no `Set-Cookie`, the session expiry in Redis does not
    change, `Cache-Control: no-store`.
  - `TC-R1-97-08 only GET, and no write`: `POST`, `PUT`, `PATCH`, `DELETE`: 403 `forbidden`, 401
    `unauthorized`, 404 `not_found` for the 3 callers; the row count of each table of each
    database is equal before and after, the audit tables included; the admin group has no path
    with `public/drives`.
  - `TC-R1-97-11 the cache: 1 load for parallel requests`: spy on `readConfigVersion`; 50 requests
    together and 1 at `TTL` - 1 s: 1 load; 1 at `TTL` + 1 s: a second load; with a load error the
    50 requests all end.
  - `TC-R1-97-12 the window comes from the clock, not from the cache`: the 3 reads of the test
    case; after `TTL` the new `closesAt` of `wbp_cons_2024` shows with no restart.
  - `TC-R1-97-13 failures`: (a) 200 without the drive with the wrong hash, 1 warning line for each
    load; (b) 500 with the present body, no empty list; (c) old facts not older than 600 s with
    the correct window, then 500; after the repair a correct answer in 5 s or less; no line with a
    file content, a connection text or an address.
  - `TC-R1-97-15 the edit window`: D4 always `editWindow: null`; `t_edit` at `C3` `open` with
    state `not_open`; at `2024-04-07T18:29:59.999Z` window `closed`, state `not_open`; from
    `2024-04-07T18:30:00.000Z` to `2024-04-14T18:29:59.999Z` window `closed`, state `open`; at
    `2024-04-14T18:30:00.000Z` not in the body.
  - `TC-R1-97-21 the new-version date`: only version 1: `newVersionAt` `null`; version 2
    recorded: `null`; version 2 published with `now` 2024-03-10 `10:00` India time:
    `2024-03-10T04:30:00.000Z` and `noticesOf` gives 1 `version` notice; a first published
    version 2: `null`.
- [ ] Changed test (old -> new): `account-routes.test.ts:41-58` `PUBLIC_ROUTES` gets
      `'GET /candidate/v1/public/drives'`; line 228 `toHaveLength(80)` -> `85`. The test counts each
      method as 1 route. `ALL_ROUTES` takes the `GET` from `PUBLIC_ROUTES`, so it gets only the 4
      other methods of the path by name (`POST`, `PUT`, `PATCH`, `DELETE`).
- [ ] Run `pnpm --filter @prb/api test -- public-drives account-routes`. Expected: FAIL, 404 for
      `GET /candidate/v1/public/drives`. Commit (with Task A3).
- [ ] Code: service, controller, module, `GROUP_MODULES.candidate`. No `new Date(` in
      `apps/api/src/drives`.
- [ ] Run all tests of `apps/api`, `pnpm --filter @prb/repo-tests test`. Expected: PASS, and
      TC-R1-13-01 to 30 unchanged. Commit `feat(api): public read route of the published drives
(R1-97)`.

### Task A5: Portal read of the route, the copy and `no-store`

**Files:** `apps/portal/lib/candidate-api.server.ts`, `apps/portal/lib/public-drives.server.ts`
(new), `apps/portal/lib/account-api.server.ts`, `apps/portal/lib/portal-env.ts`,
`apps/portal/proxy.ts`, `apps/ui-gallery/proxy.ts`, `apps/portal/playwright.config.ts`,
`apps/portal/e2e/profile/services.ts`, `apps/portal/test/public-drives.test.ts` (new),
`apps/portal/test/proxy-no-store.test.ts`, `README.md`, `.env.example`.

**Interfaces:**

```ts
// candidate-api.server.ts
export const PUBLIC_DRIVES_TIMEOUT_MS = 2000;
/** GET /candidate/v1/public/drives with no cookie. Throws on a status that is not 200, a time-out or another form. */
export async function fetchPublicDrives(): Promise<PublicDrivesResponse>;
// public-drives.server.ts
export type PublicDrivesView =
  | { status: 'ok'; nowMs: number; drives: PublicDrive[]; notices: PublicNotice[] }
  | { status: 'unavailable' };
/** cache() of React for 1 page request; 1 shared fetch for parallel page requests. Never throws. */
export const loadPublicDrives: () => Promise<PublicDrivesView>;
// account-api.server.ts
export const homeSessionUser: (token: string | undefined) => Promise<PortalUser | undefined>; // 2000 ms
// portal-env.ts
export function publicDrivesCopySeconds(): number; // default 5, 0 to 60
```

`cache()` of React joins only the calls of 1 page request. Thus `public-drives.server.ts` also keeps
the promise of the request that is in progress in a module variable, and removes it when the request
ends (good or failed). Each caller makes its own view from the answer and its own time. The shared
request has no cookie and no value of a visitor. The portal makes a `Date` from its calculated
`nowMs` in this file and gives it to the functions of `@prb/eligibility`.

- [ ] Red (`public-drives.test.ts`, a false `fetch` and false timers):
  - `TC-R1-97-39 (loader) a failed drive request gives "unavailable" in 2 s or less`: never
    answers, 500, 429, a body of another form, a network error: `unavailable` after 2000 ms or
    less; 1 log line with a code only; the result is never `{ drives: [] }`.
  - `TC-R1-97-40 (loader) the copy serves the page when the route gives 429`: 1 good answer, then
    429: `ok` with the drives of the copy and `nowMs` = `now` of the copy + the time since then;
    a copy older than 120 s: `unavailable`.
  - `TC-R1-97-93 the copy never says open for a closed drive`: a copy made 30 s before the end of
    `kp_cons_2024`; a read 31 s later: `kp_cons_2024` is not in `drives` and has no notice. The
    request has no `cookie` and no `x-forwarded-for` header.
  - `TC-R1-97-97 parallel visitors share 1 request`: 200 parallel loads (each outside the React
    `cache()` of the others) with no copy: 1 `fetch`, and all 200 give `ok`; the same with a copy
    that is older than `PUBLIC_DRIVES_COPY_SECONDS`, and with the setting 0; a shared request that
    fails with no copy: all give `unavailable` in 2000 ms or less, and the next load sends a new
    `fetch` and gives `ok`.
  - `TC-R1-97-94 homeSessionUser`: no cookie: no call; 500 and 401: `undefined`; an account
    request of 5 s: `undefined` after 2000 ms; 1 call for 2 uses in 1 request.
  - `TC-R1-97-38 (proxy) the home page has no-store`: `cacheOf('/')` and `cacheOf('/bn')` are
    `no-store`; `/drives` and `/applications` stay `null`; the gallery file is a byte copy.
- [ ] Run `pnpm --filter portal test -- public-drives proxy-no-store`. Expected: FAIL, the module
      `public-drives.server` does not exist. Commit
      `test(red): TC-R1-97-38, 39, 40, 93, 94, 97`.
- [ ] Code. In `proxy.ts`: `NO_STORE_PATHS` also has `'/'` and `'/bn'` (not `'/bn/'`). Change the
      head comment of `candidate-api.server.ts`: the public read has no cookie, and its copy has
      only public facts. README: 1 row for `PUBLIC_DRIVES_COPY_SECONDS` in the table of the portal
      server. `.env.example`: 1 comment line with the default after `OTP_MAX_TRIES` (line 93),
      `# PUBLIC_DRIVES_COPY_SECONDS=5`, with the note to put it in `apps/portal/.env.local`.
- [ ] Run the portal unit tests. Expected: PASS. Commit `feat(portal): read of the public drives
with a copy, no-store for the home page (R1-97)`.

### Task A6: Texts of package A (1 writer)

**Files:** `packages/ui/i18n/en.json`, `bn.json`, `packages/ui/test/support/i18n-later.ts`,
`apps/portal/components/home/texts.ts` (new), `apps/portal/test/home-texts.test.ts` (new).

**Interfaces:**

```ts
export function timeLeftText(lang: Lang, left: TimeLeft): string;
export function feeText(lang: Lang, fee: { minPaise: number; maxPaise: number }): string;
export function noticeText(lang: Lang, notice: PublicNotice): string;
```

- [ ] Red:
  - `TC-R1-97-17 the text of the time left`: `19 days`, `1 day`, `23 hours`, `1 hour`,
    `59 minutes`, `1 minute`, `less than 1 minute`; Bengali has `১৯` and no Latin letter;
    `daysLeft` of `@prb/ui` gives its present results.
  - `TC-R1-97-41 (keys of A)`: `R1_97_KEYS` has each key of the table "Texts"; the guard of Task
    A0 passes.
  - `TC-R1-97-29 (text) the fee text`: 0 and 0 -> "No fee"; 17000 and 17000 -> `₹170`; 2000 and
    17000 -> `₹20 to ₹170, by category`; Bengali digits in `bn`; the key `drives.noFee` is not
    used.
- [ ] Run. Expected: FAIL, the key `timeLeft.days` is not a message key. Commit
      `test(red): TC-R1-97-17, 29, 41`.
- [ ] Code: add the keys at the end of the 2 files, in the order of the table; fill `R1_97_KEYS`;
      write `texts.ts` with `t`, `formatPaise`, `formatNumber`, `formatDate`, `formatDateTime`.
- [ ] Run `pnpm --filter @prb/ui test` (the 11 key-list tests) and the portal test. Expected:
      PASS. Commit `feat(ui): texts of the home page (R1-97)`.

### Task A7: Styles of the home page (1 writer)

**Files:** `packages/ui/src/styles/portal.css`, `packages/ui/test/r1-97-home-css.test.ts` (new),
`packages/ui/test/contrast.test.ts`.

Classes (all below `.rb-portal`): `rb-home-hero`, `rb-home-hero-actions`, `rb-home-slab`,
`rb-home-pill`, `rb-home-tiles`, `rb-home-tile`, `rb-home-soon`, `rb-home-steps`, `rb-home-step`,
`rb-home-cols`, `rb-home-notices`, `rb-home-notice`, `rb-home-search`, `rb-home-ready`,
`rb-home-ready-icon`. Breakpoints: 768, 1024 and 1200 px (not 700 and 1060 px of the sample).
Type in rem. Grounds: hero `--brand-deep`, slab `--primary`, tile `--brand-deep-raised`, step
number `--primary-soft`.

- [ ] Red:
  - `TC-R1-97-95 the rules of the home page obey the guards`: each new selector has `.rb-portal`;
    no `px` type size; each rule with a guarded token starts with
    `:where(html:not([data-theme='contrast']))`; each of hero, slab, tile, step, notice and ready
    box has a base rule with `border` and no `box-shadow` and no `gradient(`; the hero, the slab
    and the tiles have a `:focus-visible` rule with `--focus-ring-inverse`; the steps are 1 column
    in the base rule, 2 from 768 px, 4 from 1200 px; the clear control is `min-height:
max(2.75rem, var(--target-min))`.
  - `TC-R1-97-96 contrast pairs of the home page` (rows in `contrast.test.ts`, Light and Dark
    4.5:1, High contrast 7:1): `on-brand-deep` and `on-brand-deep-muted` on `brand-deep` and on
    `brand-deep-raised`; `on-primary` on `primary`; `on-bright` on `bright`; `primary-ink` on
    `primary-soft`; 3:1 for `brand-deep-line` on `brand-deep` and `focus-ring-inverse` on
    `primary`. If a pair fails, stop and report: do not change the limit, use another token.
- [ ] Run `pnpm --filter @prb/ui test`. Expected: FAIL, no rule `.rb-home-hero`. Commit
      `test(red): TC-R1-97-95, 96`.
- [ ] Code: 1 block `/* R1-97: home page */` at the end of `portal.css`, before the look block of
      R1-96 where the order needs it.
- [ ] Run. Expected: PASS, with `portal-scope.test.ts`, `styles.test.ts` and `header-line.test.ts`
      green. Commit `feat(ui): styles of the home page (R1-97)`.

### Task A8: The home page

**Files:** `apps/portal/app/home-content.tsx`, `app/page.tsx`, `app/bn/page.tsx`, `app/layout.tsx`,
`apps/portal/components/home/HomeScreen.tsx`, `Hero.tsx`, `OpenDrives.tsx`, `HowToApply.tsx`,
`KeepReady.tsx`, `Notices.tsx`, `view.ts` (all new), `apps/portal/test/home-screen.test.ts` (new),
`apps/portal/e2e/profile/home/home-world.ts`, `home.spec.ts` (new).

**Interfaces:**

```ts
export async function homePage(lang: Lang): Promise<ReactElement>; // loads loadPublicDrives() and homeSessionUser() together
export function HomeScreen(props: {
  lang: Lang;
  signedIn: boolean;
  data: PublicDrivesView;
}): ReactElement;
// view.ts
export function readySetsOf(
  open: readonly PublicDrive[],
): { drives: PublicDrive[]; uploads: PublicDrive['uploads'] }[];
export interface NoticeRow {
  id: string;
  text: string;
  dateText: string;
  datetime: string;
  href: string;
}
/** datetime = new Date(notice.atMs).toISOString(); dateText = formatDate of the same Date. */
export function noticeRowsOf(lang: Lang, notices: readonly PublicNotice[]): NoticeRow[];
// Notices.tsx (server component)
export function Notices(props: { lang: Lang; rows: NoticeRow[] | null }): ReactElement; // null = unavailable
```

Structure of `main`: `h1` (`home.hero.title`) and the lead in the hero; the hero actions (Sign up
`/sign-up` and Log in `/log-in`, or 1 link `/dashboard`); `h2` Open advertisements with 1 `article`
for each open drive (`h3` name, `.rb-id` advertisement number with `lang="en"`, pill, exact last
date and time in a `time` element with `datetime`, time left, fee, edit window, 1 link to
`/drives`); `h2` Opens soon (only with upcoming drives); `h2` How to apply (`ol`, 4 `li`); `h2`
Notices (all rows as `ul > li` with a `time` element and 1 link, or the empty or unavailable text; the
search comes in Task A9); `h2` Keep these ready. `layout.tsx` uses `homeSessionUser` for the paths `/`
and `/bn`, and `loadSessionUser` for the other pages. The Sign up link is the 1 primary control of
the page; the links of the panels are secondary.

`home-world.ts` (before each home test): `seedD4`, then remove the Redis keys `public:drives:ip:*`
(`openConnections().redis` of `apps/portal/e2e/profile/world.ts:264`). The limit window ends by the
service clock, and these tests keep that clock fixed. A test that only calls the API sends its own
address in `X-Forwarded-For` (`TRUST_PROXY_HOPS` is 2 in `services.ts`), so that it does not use the
limit of the portal server (127.0.0.1). `drives-world.ts` does not change: other tests publish
version 2 of `wbp_cons_2024` and then version 1 again, so a `superseded` row stays and
`newVersionAt` is the real time of the run (2026 or later). The clocks of the home tests are in 2024
and 2025, so the rule of TC-R1-97-98 makes no `version` notice from it.

- [ ] Red, unit (`home-screen.test.ts`, render to static markup):
  - `TC-R1-97-28 the edit window of the panel`: `t_edit` open: `8 April 2024` and
    `14 April 2024`; D4: no edit tile (the files have edit dates and no editable field, so the page says nothing); `t_edit` in its edit window: no panel and
    no "Open now" for it; `en` and `bn`.
  - `TC-R1-97-29 the fee of the panel`: `t_free`, `t_one`, `kp_cons_2024` in `en` and `bn`.
  - `TC-R1-97-30 keep these ready`: D4 only: 1 set with JPEG, 10 to 50 KB, 138 x 177 px; JPEG,
    10 to 30 KB, 350 x 90 px; PDF, 100 to 300 KB, and no drive name; `t_up` only: its values; D4
    and `t_up`: 2 sets with the drive names; none, and only upcoming: the 3 names, no digit,
    `home.ready.noRule`. Units are in `span[lang="en"]`.
  - `TC-R1-97-39 the page with no drive data`: status `unavailable`: the hero, the 4 steps and the
    3 names of "Keep these ready" show; `home.open.unavailable` and `home.notices.unavailable`
    show; `drives.empty` and `home.notices.none` do not show.
  - `TC-R1-97-22 (render) a drive name is text`: the name `<b>x</b> & "y"` in a notice and in a
    panel: the markup has no `b` element from it; 2 renders are equal; each notice has a `time` with a
    valid `datetime` and 1 link.
  - `TC-R1-97-37 (unit) visitor and candidate`: `signedIn` false: Sign up and Log in, no
    `/dashboard`; true: 1 link `/dashboard`, no Sign up, no Log in; the rest of the markup is
    equal.
- [ ] Red, end-to-end (`home.spec.ts`, project `profile`, `seedD4` and `setClock`; count only D4
      codes):
  - `TC-R1-97-23 banner and the 4 steps` (`C1`, `/` and `/bn`): title `home.title`; 1 `h1`; the
    2 links; `ol` with exactly 4 items; `/bn` links keep `/bn`; no link of `main` to a help,
    how-to-apply, FAQ or policy path.
  - `TC-R1-97-24 1 open drive` (`C1`): in the banner: "Open now", `WBP SI / LSI 2024`,
    `7 April 2024, 11:59 pm`, `1 day`, `₹20 to ₹270, by category`, no edit dates, 1 link
    `/drives`.
  - `TC-R1-97-25 no open drive` (`C0`, `/` and `/bn`): `drives.empty`; no "Open now", time, fee or
    edit window; the other sections show; `home.notices.none`; no empty list element.
  - `TC-R1-97-26 2 and 3 open drives` (`C2`, `C3`; 375 and 1366 px): 2 panels with 4 days and
    6 days; 3 panels with 19, 26 and 28 days; each link name has the drive name; no cut panel.
  - `TC-R1-97-27 drives that open soon` (`C0U`, `C1U`): the texts and the order of the test case;
    `1 March 2024, 12:00 am` for `kp_cons_2024`; no "Open now" and no time left for an upcoming
    drive.
  - `TC-R1-97-37 the 4 session states`: (a) to (d) of the test case; equal panels and notices.
- [ ] Run. Expected: FAIL, `HomeScreen` does not exist. Commit
      `test(red): TC-R1-97-22 to 30, 37, 39`.
- [ ] Code. No literal text, no `style=`, no console call in `components/home`. A drive name is a
      text node only.
- [ ] Run the portal unit tests and `home.spec.ts`. Expected: PASS. Commit `feat(portal): home
page with the open advertisements (R1-97)`.

### Task A9: Search in the notices

**Files:** `apps/portal/components/home/NoticeSearch.tsx` (client, new), `Notices.tsx` (from Task A8),
`apps/portal/test/home-notices.test.ts` (new), `apps/portal/e2e/profile/home/home-search.spec.ts`
(new).

**Interfaces:**

```ts
export const MANY = 4;
export function NoticeSearch(props: { lang: Lang; rows: NoticeRow[] }): ReactElement;
export function matches(row: NoticeRow, query: string): boolean; // NFC, lower case, trim, includes
```

The server renders all rows (Task A8). `Notices` adds `NoticeSearch` from `MANY` rows. It gets only
`NoticeRow[]` (public values). It shows after hydration (`useHydrated`). It has a visible `label`, 1
text box, 1 clear button (only while the box has text), `Escape` clears, and 1 `role="status"` paragraph that is in the page from
the first render. A no-match text and a count come 400 ms after the last key.

- [ ] Red:
  - `TC-R1-97-34 the search shows from 4 notices`: 0, 1, 3: no label, no box, no clear control;
    4 and 50: the search.
  - `TC-R1-97-35 the search is plain text`: `য়` as 1 code point and as `য` + `়` find the same
    row, in the 2 directions; `<b>`, `.*`, `(` and 500 letters give no error and no HTML; the box
    has a visible label; the status region is in the first render and gets 1 text after 400 ms.
  - `TC-R1-97-33 search, no match, clear` (e2e, `C2`, after `publishV2('wbp_cons_2024')` and then
    `seedD4`, so that a `superseded` row exists): exactly 4 notices; ` wbp si` shows the 2 notices of
    `wbp_si_2024` in order; `zzz`: 0 notices and a text with `zzz`; "Clear the search": 4 notices,
    an empty box, the focus in the box; `Escape` clears; no network request, no URL change.
  - `TC-R1-97-36 no JavaScript` (e2e, `C2`, `/` and `/bn`): all parts and the 4 notices show,
    their links work, the search does not show. (This test passes before the code of this task: it
    is a guard.)
- [ ] Run. Expected: FAIL, `NoticeSearch` does not exist. Commit `test(red): TC-R1-97-33 to 36`.
- [ ] Code. Commit `feat(portal): search in the notices (R1-97)`.

### Task A10: Last minute, privacy, limit, look and old tests

**Files:** `apps/portal/e2e/profile/home/home-clock.spec.ts`, `home-privacy.spec.ts`,
`home-look.spec.ts` (new), `apps/portal/e2e/home.spec.ts` and the other present home tests only if
an assertion must change, `docs/ux/screens/r1-97/after/*.png`.

- [ ] Red and green (the code exists; a failure here is a defect that gets its repair commit):
  - `TC-R1-97-31 the last minute`: at `2024-03-29T18:29:30.000Z` `kp_cons_2024` is open with
    "less than 1 minute" and `29 March 2024, 11:59 pm`; after `END` and a load: no panel and no
    notice of it, `wbp_cons_2024` is first; a browser clock of 1 January 2030 gives the same page.
  - `TC-R1-97-32 a drive that closes while the page is open`: the open page has the exact last
    date and time beside each time left; `/drives` does not show `kp_cons_2024` and its start is
    refused as now; after "back" the page does not say "Open now" for it (the answer is
    `no-store`). The open page itself does not change (question Q4).
  - `TC-R1-97-38 no candidate value in a public page`: the 4 views in turn; the HTML of the
    visitor and of candidate 2 has no value of candidate 1; `Cache-Control: no-store` on `/` and
    `/bn`; the request to the public route has no cookie; no log line of the portal or the API has
    a name, a mobile number, an e-mail or a registration number.
  - `TC-R1-97-40 the limit of 1 address does not stop the home page`: open `/` 1 time (the
    portal then has a copy); send requests to the route with no `X-Forwarded-For` header (the address
    127.0.0.1, as the portal server) until 1 gives 429, 1001 or fewer; a direct request to `API_PORT`
    also gives 429; open `/` 3 times as new visitors in 120 s or less: each 200 with `wbp_si_2024`.
    The present end-to-end portal can run this test: the setting 0 of D-8 keeps the copy for a
    failure (D-7). After the test, also after a failure of it, remove the Redis keys
    `public:drives:ip:*` (the helper of `home-world.ts`): else the next pages of the portal get 429.
  - `TC-R1-97-42 LOOK(home)`: `/` and `/bn` at `C0`, `C1`, `C2`, `C1U`, visitor and candidate, and
    the page with no API (project `chromium`): each check of `LOOK`, forced colours and reduced
    motion; 1 banner, 1 `main#main`, 1 footer, the skip link first, the 1320 px container; each
    `time` has a valid `datetime`.
- [ ] Run the present home tests: TC-R1-01-35, TC-R1-38-25 to 31, 38-75 to 38-88, TC-R1-58-08, 24,
      44, 45, TC-R1-96-30, 31, 40. Expected: PASS with no changed assertion. If one must change,
      stop and list it old -> new with the line of the brief.
- [ ] `R1_97_SCREENS=after`: the home page shots. Compare each with the sample by eye and note
      each difference.
- [ ] Commit `test: TC-R1-97-31, 32, 38, 40, 42` and each repair as `test(red)` then `fix`.

### Package B: dashboard (pull request 2)

### Task B1: Dashboard data and the next action

**Files:** `apps/portal/lib/candidate-api.server.ts` (optional `timeoutMs` of `loadProfile`,
`loadApplications`, `loadDrives`, `loadDraft`), `apps/portal/components/dashboard/data.ts`,
`next-action.ts` (new), `apps/portal/test/dashboard-data.test.ts` (new).

**Interfaces:**

```ts
export const DASHBOARD_TIMEOUT_MS = 4000;
export type Part<T> = { status: 'ok'; value: T } | { status: 'failed' };
export interface DashboardData {
  profile: Part<{
    complete: number;
    total: 5;
    firstMissing: ProfileSection | null;
    pending: boolean;
  }>;
  applications: Part<ApplicationsResponse['applications']>;
  drives: Part<DriveListItem[]>;
  clock: Part<{ nowMs: number; drives: PublicDrive[] }>;
  draft: Part<{
    driveCode: string;
    done: number;
    total: number;
    nextLabel: string;
    nextHref: string;
  }> | null;
}
/** 'unauthorized' when 1 session request gives 401. Never throws. */
export async function loadDashboard(
  token: string | undefined,
  lang: Lang,
): Promise<DashboardData | 'unauthorized'>;
export type NextAction =
  | { kind: 'draft'; driveCode: string }
  | { kind: 'profile'; section: ProfileSection }
  | { kind: 'edit'; href: string }
  | { kind: 'start'; driveCode: string }
  | { kind: 'adverts' }
  | { kind: 'none' };
export function nextActionOf(data: Omit<DashboardData, 'draft'>): NextAction;
```

`draft` uses `stepperStepsOf` and `stepPositionOf` of `apps/portal/components/apply/steps.ts`
(lines 77 and 122). `data.ts` gives only counts, names of drives, dates and states to the screen,
never a value of `ProfileView` or `DraftView`.

- [ ] Red:
  - `TC-R1-97-45 the progress comes from the drive file`: draft views with 1, 3 and 5 sections:
    `total` = sections + 2; `done` and the next step equal the result of `stepperStepsOf`; all
    steps before the preview complete: the next step is the preview; no fixed 6.
  - `TC-R1-97-46 the draft that closes first`: 2 drafts at `C3`: `kp_cons_2024`; at `END`:
    `wbp_si_2024`; exactly 1 draft request.
  - `TC-R1-97-54 (data) 1 failed request`: each of the 4 requests and the draft request in turn
    with 500, another form and a time-out: that part is `failed`, the others are `ok`; with a
    failed `applications` part the next action is never `start` or `adverts`; all failed: no throw.
  - `TC-R1-97-55 a 401 and the parallel start`: 1 request 401: `unauthorized`; with 1 s for each
    answer the result comes in less than 2.5 s.
- [ ] Run. Expected: FAIL, `data.ts` does not exist. Commit `test(red): TC-R1-97-45, 46, 54, 55`.
- [ ] Code. Commit `feat(portal): data of the dashboard (R1-97)`.

### Task B2: Texts and styles of the dashboard (1 writer)

**Files:** `packages/ui/i18n/en.json`, `bn.json`, `i18n-later.ts`, `portal.css`,
`packages/ui/test/r1-97-dash-css.test.ts` (new).

Keys: `dashboard.next.heading`, `.continue`, `.progress` ("{done} of {total} steps"), `.nextStep`,
`.profile`, `.profileAction`, `.edit`, `.start`, `.adverts`, `.unavailable`;
`dashboard.tile.lastDate`, `.profile`, `.profileCount` ("{done} of {total}"), `.applications`,
`.applicationsCount`, `.admit`, `.noDate`, `.unavailable`; `dashboard.apps.heading`, `.seeAll`,
`.unavailable`; `dashboard.dates.heading`, `.lastDate`, `.editWindow`, `.none`. Present texts are
used again: `drives.empty`, `applications.empty.title`, `admitCards.empty`, `applications.started`,
the state texts of `state-text.ts`, `drives.opensOn`.

Classes: `rb-dash-next` (navy band), `rb-dash-progress`, `rb-dash-card-label`,
`rb-dash-card-value`, `rb-dash-card-note`, `rb-dash-cols`, `rb-dash-dates`. No selector with
`rb-dash` names `rb-kv`, `rb-panel` or another class of the profile or preview screens.

- [ ] Red: `TC-R1-97-58 (keys and rules of B)`: the keys are in `R1_97_KEYS` and pass the guard of
      Task A0; the new rules obey the guards of TC-R1-97-95; `.rb-dash` and `.rb-dash-card` keep
      their pinned declarations (`portal-scope.test.ts:447-502`); the progress is a `progress`
      element or text, with no width from a `style` attribute.
- [ ] Run. Expected: FAIL. Commit `test(red): TC-R1-97-58 (keys, rules)`.
- [ ] Code. Commit `feat(ui): texts and styles of the dashboard (R1-97)`.

### Task B3: The dashboard screen

**Files:** `apps/portal/components/dashboard/DashboardScreen.tsx`, `NextAction.tsx`, `Tiles.tsx`,
`ApplicationList.tsx`, `Dates.tsx` (new), `apps/portal/test/dashboard-screen.test.ts`,
`apps/portal/e2e/profile/screens/dashboard-r1-97.spec.ts` (new).

**Interfaces:** `dashboardPage(lang)` keeps its name and its redirect.
`DashboardScreen(props: { lang: Lang; data: DashboardData; action: NextAction })`.

Order in `main`: `h1` (`nav.dashboard`); the next-action band with 1 primary link; `ul.rb-dash`
with the 4 tiles; the applications (`h2`, a `DataTable` with `stackOnPhone` or the present cards,
link "See all"); the important dates (`h2`, `dl`).

- [ ] Red, unit:
  - `TC-R1-97-50 the list of applications`: the 9 rows of the test case in `en` and `bn`: the
    state text of `state-text.ts`; "In process" for a held or unknown row; newest change first;
    "Started" for a draft; "See all" to `/applications`; no payment link.
  - `TC-R1-97-51 the important dates`: rising order; `t_edit`: last date and 8 to 14 April 2024;
    D4: no edit window; no past last date as a coming date; no admit-card or examination date;
    nothing to show: `dashboard.dates.none`.
  - `TC-R1-97-54 (screen) a failed part says "not available now"`: no "0", "None" or
    `applications.empty.title` for a failed part; with all parts failed the 4 tile links work.
- [ ] Red, end-to-end:
  - `TC-R1-97-43 no session`: `/dashboard` and `/bn/dashboard` redirect with `returnTo`; no
    candidate data in the answer; the dashboard shows after log-in.
  - `TC-R1-97-44 the next action first`: the block after the `h1` names the drive, the next step
    and "n of N steps"; 1 primary link to that step; no other primary button.
  - `TC-R1-97-47 an incomplete profile`: "1 of 5" with a link to the first missing section; then
    "3 of 5"; with 5 of 5 the next action is the advertisements; a pending section is not shown as
    fully complete.
  - `TC-R1-97-48 no application, no open drive`: the 3 clocks of the test case.
  - `TC-R1-97-49 the 4 tiles`: order, values and links of the test case; the admit card tile has
    `admitCards.empty` and no promise of an SMS.
  - `TC-R1-97-52 the last minute`: "less than 1 minute", then at `END` no "continue" link and no
    "open" word.
  - `TC-R1-97-53 the edit link`: the present link to `?section=edit` with 1 edit left; none with 0
    edits left or after the window.
- [ ] Changed tests (old -> new), `apps/portal/test/dashboard-screen.test.ts`: TC-R1-62-23 "h1,
      lead, `ul.rb-dash.rb-compact`, exactly 4 links in the order adverts, applications, admit,
      profile, no fetch in the screen" -> "h1, no lead `dashboard.lead`, `ul.rb-dash` with exactly
      4 links in the order `/drives`, `/profile`, `/applications`, `/admit-cards`; the screen file
      has no `fetch(`". TC-R1-62-19 "props exactly `{lang:'en'}`" -> "props `lang`, `data`,
      `action`". Titles, `noindex` and the redirect stay.
- [ ] Run. Expected: FAIL. Commit `test(red): TC-R1-97-43, 44, 47 to 53, 54`.
- [ ] Code. Commit `feat(portal): dashboard with the next action, tiles and dates (R1-97)`.

### Task B4: Old dashboard tests, privacy and look

**Files:** `apps/portal/e2e/profile/screens/dashboard.spec.ts`, `frame-defects.spec.ts`,
`screens-a11y.spec.ts`, `screens-shots.spec.ts`, `screens-world.ts`,
`apps/portal/e2e/profile/drives/list.spec.ts`, `dashboard-look.spec.ts` (new).

- [ ] `TC-R1-97-56 the old dashboard tests`: change only these assertions and list each in the pull
      request: TC-R1-62-17 ("4 links, 0 article, 0 `.rb-notice`, the lead text" -> "4 tile links,
      the next-action band, no lead text"); TC-R1-62-18 (`dashboard.spec.ts:72-86`: the exact
      Bengali link texts and `href` values in the order drives, applications, admit cards, profile
      -> the Bengali tile labels in `.rb-dash-card-label` and the `/bn` paths in the order drives,
      profile, applications, admit cards); TC-R1-62-20 (exact link names -> the tile names);
      TC-R1-62-34 (a) (`screens-a11y.spec.ts:282`: the `Tab` stops are the 4 link texts of `DESTS`
      -> the next-action link, the 4 tiles in the new order, then the links of the lists);
      TC-R1-62-11 (1 link "Advertisements" in `main` -> the same count with the new names: the
      next-action link must not have the exact name "Advertisements"); TC-R1-62-22 (4 links of 44 px
      in 1 column at 390 px -> the same for the 4 tiles); TC-R1-62-25 (first content selector gets
      `.rb-dash-next`); TC-R1-62-27 stays for the new candidate at 1280 x 1400 px and 390 x 1800 px.
      The constant `DESTS` (`screens-world.ts:29-34`), which TC-R1-62-17, 18, 20 and 34 use, gets
      the new order and the keys of the tile labels. These stay: 1 `h1`, titles, `noindex`,
      `no-store`, no data of another candidate, targets, the menu items.
- [ ] `TC-R1-97-57 no personal value on the dashboard`: candidates 1 and 2 of the test case: the
      HTML of `main` with its script data has no father's name, date of birth, mobile number,
      e-mail, address, Aadhaar digit or draft answer; no log line has one; `no-store`.
- [ ] `TC-R1-97-58 LOOK(dashboard)`: new candidate, `APPS`, 1 failed part, a drive name of 100
      letters; tiles in 1 or 2 columns on a phone and 4 at 1366 px; a stacked table keeps its
      header relations.
- [ ] Run. `test(red)` commit with the changed assertions before the repair of each defect.
      Commit `test: TC-R1-97-56, 57, 58`.

### Package D: password step (pull request 2, can run beside package B)

### Task D0: Texts, style and the field description (1 writer, before D1)

**Files:** `apps/portal/i18n/account.en.json`, `account.bn.json`, `i18n-later.ts`
(`R1_97_ACCOUNT_KEYS`), `portal.css`, `packages/ui/src/form/TextField.tsx`,
`packages/ui/test/components/TextField.test.tsx`.

**Interfaces:** `TextFieldProps` gets `describedBy?: string | undefined`: the ID of 1 more element that
describes the box. The order in `aria-describedby` is hint, `describedBy`, error, success. The prop
makes no element and does not change the classes.

Keys: `account.password.rule.length` ("At least {min} characters"), `account.password.rule.met`
("Met"), `account.password.rule.notMet` ("Not met yet"), `account.password.rule.announce`
("The password has {min} characters or more."). Classes: `rb-pwrule`, `rb-pwrule-met` (success
colour, tick icon and the word).

- [ ] Red: `TC-R1-97-86 (keys of D)`: the keys are in `R1_97_ACCOUNT_KEYS`; the guard of Task A0
      and `account-messages.test.ts:250,261` pass.
- [ ] Red: `TC-R1-97-99 TextField describes the box with 1 more element`: with a hint, an error and
      `describedBy="rule"`: `aria-describedby` is `<id>-hint rule <id>-error`, in the server markup
      also; with no hint and no error it is `rule`; the same with `showPassword`; without the prop
      the markup is equal to the markup before (the present tests of `TextField` do not change).
- [ ] Run. Expected: FAIL. Commit `test(red): TC-R1-97-86 (keys), 99`. Then the code commit.

### Task D1: The live rule

**Files:** `apps/portal/lib/account-rules.ts`, `apps/portal/components/account/PasswordRule.tsx`
(client, new), `SignUpFlow.tsx`, `apps/portal/test/password-rule.test.ts` (new). `ResetFlow.tsx`
does not change in pull request 2 (brief D: the sign-up only). Pull request 3 adds the rule there (Q14:
(a)).

**Interfaces:**

```ts
export function passwordLengthMet(value: string): boolean; // account-rules.ts, uses normalizePassword
export function PasswordRule(props: { lang: Lang; inputId: string; ruleId: string }): ReactElement;
```

`PasswordRule` listens to the `input` event of the field `inputId` (the `TextField` has no
`onChange`). It keeps only a boolean, never the value. The static hint `account.password.rules`
stays in the page and in `aria-describedby`. `SignUpFlow` gives `describedBy={ruleId}` to the
password `TextField` (Task D0), so the rule line is in the description from the first render and
stays there when an error shows. `PasswordRule` never writes an attribute of the box.
With no JavaScript the rule line shows as plain text.

- [ ] Red:
  - `TC-R1-97-79 the rule equals the server rule`: each value of TC-R1-44-10 and an empty value:
    met exactly when `normalizePassword` does not throw `password_too_short`; `Abcdefgh\u09DF`
    met; `Abcdefghie\u0301` met; 9 x `😀` not met; 10 spaces as the server; 129 letters met; the
    number is `PASSWORD_MIN`, `১০` in Bengali.
  - `TC-R1-97-80 1 message for each new state`: the region is in the first render and empty; no
    text from 1 to 9 letters; 1 change at 10; none from 11 to 15; fast changes around 10 give at
    most 1 message for each new state; the message has no password.
  - `TC-R1-97-78 the rule turns green` (e2e, `en` and `bn`): 0 and 9 not met; 10 met with the
    success colour, a tick and the word; after a delete not met; no request.
  - `TC-R1-97-81 paste, fill, show, clear` (e2e): correct after each; Show and Hide change
    nothing; the value stays in the box.
- [ ] Run. Expected: FAIL, `passwordLengthMet` is not exported. Commit
      `test(red): TC-R1-97-78 to 81`.
- [ ] Code. Commit `feat(portal): live password rule at sign-up (R1-97)`.

### Task D2: Submit, server rule, privacy and look

**Files:** `apps/portal/e2e/account/sign-up-rule.spec.ts` (new), `apps/api/test/` (the present
registration test file gets 1 test).

- [ ] `TC-R1-97-82 the errors come at the submit only`: the 4 present error texts; no request for
      a bad value; `riya-das-pass`: rule met, submit refused; no error and no
      `aria-invalid="true"` only from typing.
- [ ] `TC-R1-97-83 the server rule does not change` (integration): 9 letters 422
      `password_too_short`; 10 letters 201; `packages/accounts/src/rules/password.ts` has no diff
      to `a38c0352`.
- [ ] `TC-R1-97-84 2 fast clicks`: 1 account and `/sign-up/done`; after a 422 the 2 boxes are
      empty and the rule is not met.
- [ ] `TC-R1-97-85 the password is in no text, URL, storage, console or log`; no new request; with
      no JavaScript the static rule text shows.
- [ ] `TC-R1-97-86 LOOK(sign-up step 3)`: rule not met, met, with an error; the 2 other hints show
      and never become green; the rule line is in the description of the password box in the 3 states;
      the reset page has the same rule (Q14: (a), pull request 3).
- [ ] Run with the present tests TC-R1-44-10, TC-R1-44-31 and the account `a11y` and `layout-card`
      files. Expected: PASS with no changed assertion. Commit `test: TC-R1-97-82 to 86`.

### Package C: condensed inner pages (pull request 3)

Each task of C: red tests, then markup and `portal.css` rules, then the present tests of that
page. Texts stay. A new text needs a line in "Design conflicts" first.

### Task C0: Content lists and heights before the change

**Files:** `apps/portal/test/r1-97-content.test.ts`, `apps/portal/test/baseline/r1-97-content/*.json`
(new), `apps/portal/e2e/profile/baseline/r1-97-heights.json`, `r1-97-heights.spec.ts` (new).

- [ ] `TC-R1-97-59 the content list of each page of C does not change`: for each page of C, with
      the present fixtures, in `en` and `bn`: the texts, the fields (name, type, required, limits,
      options), the links and the buttons, in order, as fixed values in the JSON files. Record
      them on `a38c0352`. The test also checks that `drives/` and the rule files have no diff.
      Expected now: PASS (guard). Commit `test(red): TC-R1-97-59 (guard, records a38c0352)`.
- [ ] Record the page heights at 1366 px with the fixed data of TC-R1-97-77 (`R1_97_RECORD=1`).
      Commit.

### Task C1: Profile

**Files:** `apps/portal/components/profile/ProfileScreen.tsx` and its section components,
`portal.css`, the tests `profile-layout-read`, `profile-layout-forms`,
`apps/portal/e2e/profile/layout-a/*.spec.ts`.

Layout: the summary strip stays; the page head gets the count pill; the section list keeps 240 px
or less and gets the orange fill for the current section; values in 3 columns from 1200 px, 2 from
768 px, 1 below (question Q12); `dt` above `dd`; the form grid has the label above the field.

- [ ] Red: `TC-R1-97-60` (count in the head, current section, tick with a text, more than 1 column
      at 1366 px, not higher than `r1-97-heights.json`, all present parts, 1 column at 375 px);
      `TC-R1-97-61` (locked state, `EWS`, OBC as 1 category, the `PUT` is refused as now);
      `TC-R1-97-62` (error text, `aria-invalid`, focus, saved status, conflict message, label
      above the field, a long error does not cover another field).
- [ ] Changed test (old -> new) if Q12 is (a): TC-R1-78-05
      (`layout-a/read-view.spec.ts:155`) "2 columns from 768 px" -> "2 columns from 768 px and 3
      from 1200 px"; `r1-59-sizes.json` profile `compactCount` only if the count of compact
      blocks changes: examine the diff by hand.
- [ ] Commit `test(red): TC-R1-97-60, 61, 62`, then `feat(portal): condensed profile (R1-97)`.

### Task C2: Advertisements

**Files:** `apps/portal/components/drives/DriveCard.tsx`, `DrivesScreen.tsx`, `portal.css`,
`apps/portal/test/drive-card.test.ts`, `drives-screen.test.ts`,
`apps/portal/e2e/profile/screens/drives-layout.spec.ts`, `packages/ui/test/portal-scope.test.ts`.

Layout (question Q13): 1 card for each row; head (name, `.rb-id`, badge); a strip of facts (last
date with time, fee for the category, category); the rules with the result word at the right; the
foot with Start. No "Age limit for you" cell and no "Information to applicants" button: no data.

- [ ] Red: `TC-R1-97-63` (3 `article` in order, each part of the test case, fees `₹170`, `₹170`,
      `₹270`, no "Information to applicants"); `TC-R1-97-64` (each state of the test case in `en`
      and `bn`; no Start for upcoming, not eligible or incomplete; no empty cell and no "null";
      `drives.empty`).
- [ ] Changed tests (old -> new) if Q13 is (a): `portal-scope.test.ts:447-502` `.rb-drive-grid`
      "2 columns from 768 px" -> "1 column"; TC-R1-62-01 "2 equal columns at 1280" -> "1 column,
      card width of the container"; TC-R1-62-02 stays; TC-R1-62-47 "last child of `.rb-card-body`
      is `.rb-checks`" stays or names the new last block; `r1-59-sizes.json` drives `cardPadding`.
      The texts and the order of TC-R1-62-03, 06, 07 stay.
- [ ] Commit `test(red): TC-R1-97-63, 64`, then `feat(portal): condensed advertisements (R1-97)`.

### Task C3: Application steps and the start page

**Files:** `apps/portal/components/apply/ApplyFrame.tsx`, `StartPanel.tsx`, `portal.css`,
`apps/portal/test/apply-layout.test.ts`, `apply-form-layout.test.ts`,
`apps/portal/e2e/profile/drives/layout-frame.spec.ts`, `layout-step.spec.ts`, `layout-start.spec.ts`.

Layout: the breadcrumb, the strip with Advt. no., the state words of the stepper, "Step n of N",
the Help card and "All steps" on a phone stay. `HorizontalStepper` of `packages/ui` does not
change. New: the step head band, the read card "From your profile", the primary button at the
right of the foot.

- [ ] Red: `TC-R1-97-65` (sections + 2 items for 1, 3 and 5 sections; exactly 1
      `aria-current="step"`; a state word for each; completed steps are links; the preview is
      locked; the correct N); `TC-R1-97-66` (error summary, focus, saved time, next step, read
      values, eligibility words, phone "Step n of N" and "All steps"); `TC-R1-97-67` (save at
      `END` is refused with the present message, nothing is written, read-only after the load);
      `TC-R1-97-68` (the 4 start states; 2 fast clicks make 1 draft).
- [ ] Present tests TC-R1-59-11, 15, 16, 19, 29, 30, 42 must pass with no changed assertion. If
      one fails, stop and report.
      Exception (screen check): TC-R1-59-29 (unit) compared the rule with `ruleRowText`; now it
      compares it with `ruleText(ruleRowText)`, the same words with no-break spaces in a date.
- [ ] Commit `test(red): TC-R1-97-65 to 68`, then `feat(portal): condensed application steps
(R1-97)`.

### Task C4: Documents

**Files:** `apps/portal/components/apply/upload/UploadStep.tsx`, `PictureCard.tsx`,
`DocumentTable.tsx`, `DocumentRow.tsx`, `portal.css`,
`apps/portal/test/baseline/r1-59-upload-body.html`, `upload-*.test.ts`,
`apps/portal/e2e/profile/drives/legacy-*.spec.ts`, `layout-upload.spec.ts`.

Layout: the table of the documents stays a table (revamp 8.6). The picture cards get the condensed
2-column form from 1024 px. A count "n of N uploaded" is new only if the owner accepts 1 new text
(question Q15); without the answer, no count.

- [ ] Red: `TC-R1-97-69` (each name, limit, "needed because" text and state word; the dashed box
      with 3:1; each legacy part of the test case); `TC-R1-97-70` (the 4 file sizes, replace,
      leave during an upload; the progress has a name and a value; "Save and continue" is the 1
      primary button, "Choose file" is secondary).
- [ ] Changed baseline (old -> new): `r1-59-upload-body.html` only for the changed class names and
      wrappers. Show the full diff in the pull request. No text and no attribute of a field
      changes.
- [ ] Commit `test(red): TC-R1-97-69, 70`, then `feat(portal): condensed documents step (R1-97)`.

### Task C5: Preview

**Files:** `apps/portal/components/apply/preview/PreviewStep.tsx`, `PreviewGroups.tsx`,
`portal.css`, `apps/portal/test/preview-step.test.ts`,
`apps/portal/e2e/profile/drives/preview.spec.ts`, `submit-flow.spec.ts`.

Layout: 2 columns from 1024 px ("Your answers" and "Checklist and declaration"), 1 column below.
All answers, Edit links, the checklist, the full declaration, the agree box, the place and the
lock text stay. No box is ticked at the start.

The lock text (owner answer Q10, built 2026-12-23; the Bengali text is a draft for the Board):

- The draft view of the API has a new part `editWindow`: the first and the last moment, `maxEdits`
  and the fields that this candidate can change (`packages/application/src/view.ts`,
  `editWindowOf`). It is `null` for a drive with no edit window, for a drive with no editable field,
  after the last moment, and for a submitted application. A listed field that does not show is not in
  it. The category is in it only when `categoryChanges` has a pair that starts at the category of the
  candidate, because the server refuses each other change.
- `null`: the present text `preview.lockNote`. Else `preview.lockEdit.one` or
  `preview.lockEdit.many`, and `preview.lockEdit.fields`.
- The limit of the number of edits is a rule of the server: `checkState` in
  `apps/api/src/application/application-edit.service.ts` refuses with 409 `edit_limit_reached` when
  `editsLeftOf(maxEdits, edit_count)` is 0. So the text states it.
- `submit.locked` ("You submitted this application. You cannot change it.") shows after a save or an
  upload when another window submitted. For a drive with an edit it was wrong too: the new key
  `submit.lockedEdit` shows there.
- The texts of the submitted page, the agree box and the declarations do not say the opposite. One
  note for a later drive file: item (f) of the declaration sets `si2024` and `si2024_v2` says that
  the candidate does not ask for a change of the language option. Do not list the language field in
  `editWindow.fields` of a drive with this set. No drive file of today does.

- [ ] Red: `TC-R1-97-71` (1366 and 375 px; the 3 present errors and the focus; the hash of
      TC-R1-16-04); `TC-R1-97-72` (2 fast clicks on Submit: 1 application, 1 number, 1 audit row).
- [ ] Commit `test(red): TC-R1-97-71, 72`, then `feat(portal): condensed preview (R1-97)`.

### Task C6: Submitted page

**Files:** `apps/portal/components/apply/preview/SubmittedPanel.tsx`, `SubmittedScreen.tsx`,
`portal.css`, `apps/portal/test/submitted-screen.test.ts`, `pdf-link.test.ts`.

Layout: the panel becomes a navy band with a tick. The present headings and the focus target stay
(the `h2` "Application submitted"). No picture of the PDF, no SMS text, no examination date. A rule
of the band does not name `rb-kv` or `rb-panel` together with `rb-dash`, `rb-drive-` or
`rb-account`.

- [ ] Red: `TC-R1-97-73` (no fee, fee due, PDF ready, not ready, error; number in `.rb-id`; name;
      time; completion text or the inactive Pay with its reason; focus on the heading; read-only
      answers).
- [ ] Commit `test(red): TC-R1-97-73`, then `feat(portal): submitted band (R1-97)`.

### Task C7: My applications

**Files:** `apps/portal/components/applications/ApplicationItemCard.tsx`, `portal.css`,
`apps/portal/test/applications-screen.test.ts`,
`apps/portal/e2e/profile/applications/list.spec.ts`.

Layout: 1 `article` with an `h2` for each application stays. The card is condensed. No stage track
(question Q11): the data has only "Submitted" and the edit link.

- [ ] Red: `TC-R1-97-74` (`APPS`, a held row, a cancelled row, no row; 1366 and 375 px; present
      order, state words, number, date label, actions; the empty state and its link).
- [ ] Commit `test(red): TC-R1-97-74`, then `feat(portal): condensed My applications (R1-97)`.

### Task C8: Access, old tests and look of package C

**Files:** `apps/portal/e2e/profile/screens/c-access.spec.ts`, `c-look.spec.ts` (new), the
baselines `r1-59-sizes.json` and `r1-59-upload-body.html`.

- [ ] `TC-R1-97-75 access`: no session: the present redirect with `returnTo` for each page of C;
      candidate 2 never sees a value of candidate 1; the `no-store` headers stay.
- [ ] `TC-R1-97-76 the old tests of C`: run the present unit and end-to-end tests of the 7 pages,
      the console tests and the gallery tests. Contrast, reflow, target-size, axe, save, submit
      and log tests pass with no weaker assertion. Write the full list old -> new of each changed
      layout assertion and baseline, with the line of the brief.
- [ ] `TC-R1-97-77 LOOK` for each page of C with full, empty and error states, a name of 100
      letters and a drive name of 100 letters; at 1366 px no page is higher than
      `r1-97-heights.json`; the i18n guard passes for the keys of C (none is planned).
- [ ] Commit `test: TC-R1-97-75, 76, 77`.

### Task G: Full suites, screenshots, gate (for each pull request)

- [ ] Run all unit, integration and end-to-end suites and the static checks in the cloud session.
      Line coverage of each changed package is 80 % or more.
- [ ] `R1_97_SCREENS=after`: the shots of the changed pages. Look at each picture. Repair each
      confirmed difference with a test first.
- [ ] Merge `origin/main` after #124 is in it (brief, "The base of the branch"). Run
      `.claude/workflows/item-gate.js` with the correct `base` until `passed: true`.
- [ ] Open the draft pull request with: the screenshots; the list old -> new; the Bengali drafts;
      "Differences from the sample"; the owner questions with the recommendation first.

## Shared files and parallel work

| File or group                                                             | A0  | A1  | A2  | A3-A4 | A5  | A6  | A7  | A8-A10 | B1  | B2  | B3-B4 | D0  | D1-D2 | C0  | C1-C7 | C8  |
| ------------------------------------------------------------------------- | --- | --- | --- | ----- | --- | --- | --- | ------ | --- | --- | ----- | --- | ----- | --- | ----- | --- |
| `packages/ui/i18n/en.json`, `bn.json`                                     |     |     |     |       |     | x   |     |        |     | x   |       |     |       |     | (x)   |     |
| `apps/portal/i18n/account.*.json`                                         |     |     |     |       |     |     |     |        |     |     |       | x   |       |     |       |     |
| `packages/ui/test/support/i18n-later.ts`                                  | x   |     |     |       |     | x   |     |        |     | x   |       | x   |       |     | (x)   |     |
| The 11 `i18n-r1-*.test.ts` files                                          | x   |     |     |       |     |     |     |        |     |     |       |     |       |     |       |     |
| `packages/ui/src/styles/portal.css`                                       |     |     |     |       |     |     | x   |        |     | x   |       | x   |       |     | x     |     |
| `packages/ui/test/contrast.test.ts`, `portal-scope.test.ts`               |     |     |     |       |     |     | x   |        |     | x   |       |     |       |     | x     |     |
| `packages/ui/src/form/TextField.tsx` and its test                         |     |     |     |       |     |     |     |        |     |     |       | x   |       |     |       |     |
| `apps/portal/lib/candidate-api.server.ts`                                 |     |     |     |       | x   |     |     |        | x   |     |       |     |       |     |       |     |
| `apps/portal/lib/account-api.server.ts`, `app/layout.tsx`                 |     |     |     |       | x   |     |     | x      |     |     |       |     |       |     |       |     |
| `apps/portal/proxy.ts`, `apps/ui-gallery/proxy.ts`                        |     |     |     |       | x   |     |     |        |     |     |       |     |       |     |       |     |
| `apps/portal/lib/account-rules.ts`, `components/account/*`                |     |     |     |       |     |     |     |        |     |     |       |     | x     |     |       |     |
| `apps/portal/components/home/*`                                           |     |     |     |       |     | x   |     | x      |     |     |       |     |       |     |       |     |
| `apps/portal/components/dashboard/*`                                      |     |     |     |       |     |     |     |        | x   |     | x     |     |       |     |       |     |
| `apps/portal/components/{profile,drives,apply,applications}/*`            |     |     |     |       |     |     |     |        |     |     |       |     |       |     | x     |     |
| `apps/portal/test/screens-static.test.ts`                                 | x   |     |     |       |     |     |     |        |     |     |       |     |       |     |       |     |
| `apps/portal/e2e/profile/services.ts`, `playwright.config.ts`             |     |     |     |       | x   |     |     |        |     |     |       |     |       |     |       |     |
| `packages/eligibility/src/*`                                              |     | x   |     |       |     |     |     |        |     |     |       |     |       |     |       |     |
| `packages/drive-config/src/*`, `repo-tests/src/drives-boundaries.test.ts` |     |     | x   |       |     |     |     |        |     |     |       |     |       |     |       |     |
| `apps/api/src/*`, `apps/api/test/*`                                       |     |     |     | x     |     |     |     |        |     |     |       |     | (x)   |     |       |     |
| `README.md`, `.env.example` (A3-A4, then A5)                              |     |     |     | x     | x   |     |     |        |     |     |       |     |       |     |       |     |
| `r1-59-sizes.json`, `r1-59-upload-body.html`                              |     |     |     |       |     |     |     |        |     |     |       |     |       |     | x     | x   |
| `ROADMAP.md` (the lead only)                                              |     |     |     |       |     |     |     |        |     |     |       |     |       |     |       |     |

(x) = only if the task adds a text, or 1 test in the registration test file.

| Group of tasks   | Can run at the same time                                                                                         | Must be in sequence                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Package A        | A1, A2 and A7 (no shared file), each in its own worktree. A6 can run beside A1 to A5 if it gives only keys first | A0 first. A3-A4 after A1 and A2. A5 after A3-A4 (`README.md`, `.env.example`, the settings). A8 after A5, A6, A7. A9, then A10 |
| Package B        | B1 beside D1-D2                                                                                                  | A complete first. B2 after D0 (1 writer). B3 after B1 and B2. B4 last                                                          |
| Package D        | D1-D2 beside B1 and B3                                                                                           | D0 (writer) before D1. D0 and B2 are 1 after the other                                                                         |
| Package C        | Nothing: C1 to C7 all write `portal.css` and share baselines                                                     | C0, then C1 to C7 in order, then C8. C starts after B2 and D0 (writer is free)                                                 |
| Packages B and C | Not at the same time: the 2 write `portal.css`, `en.json` (if C adds a text) and the screens end-to-end files    | B, then C                                                                                                                      |

## Pull requests

Packages A to D do not fit in 1 pull request. Reasons: 86 test cases and about 30 new or changed
test files; a new public route that needs the security review alone; 7 changed inner pages with
many pinned layout tests; `test (apps)` runs near its 60-minute limit. Split:

1. **Pull request 1: package A** (Tasks A0 to A10, G). The home page does not wait for B, C, D.
2. **Pull request 2: packages B and D** (B1 to B4, D0 to D2, G). It needs pull request 1 in `main`
   (the public route, the time functions, the key list).
3. **Pull request 3: package C** (C0 to C8, G). It needs pull request 2 in `main` (1 writer for
   `portal.css`).

The item can stop after each pull request. The roadmap row stays `building` until the last one, or
the lead splits the row.

## Test case map

| Task | Test cases (owner)                     | Also a part of       |
| ---- | -------------------------------------- | -------------------- |
| A0   | 41                                     |                      |
| A1   | 14, 16, 18, 19, 20, 90, 98             | 22 (order)           |
| A2   | 91                                     |                      |
| A3   | 09, 10, 92                             |                      |
| A4   | 01 to 08, 11, 12, 13, 15, 21           |                      |
| A5   | 93, 94, 97                             | 38 (proxy), 39, 40   |
| A6   | 17                                     | 29 (text), 41 (keys) |
| A7   | 95, 96                                 |                      |
| A8   | 22 to 30, 37, 39                       |                      |
| A9   | 33, 34, 35, 36                         |                      |
| A10  | 31, 32, 38, 40, 42                     |                      |
| B1   | 45, 46, 55                             | 54 (data)            |
| B2   |                                        | 58 (keys, rules)     |
| B3   | 43, 44, 47, 48, 49, 50, 51, 52, 53, 54 |                      |
| B4   | 56, 57, 58                             |                      |
| D0   | 99                                     | 86 (keys)            |
| D1   | 78, 79, 80, 81                         |                      |
| D2   | 82, 83, 84, 85, 86                     |                      |
| C0   | 59                                     |                      |
| C1   | 60, 61, 62                             |                      |
| C2   | 63, 64                                 |                      |
| C3   | 65, 66, 67, 68                         |                      |
| C4   | 69, 70                                 |                      |
| C5   | 71, 72                                 |                      |
| C6   | 73                                     |                      |
| C7   | 74                                     |                      |
| C8   | 75, 76, 77                             |                      |

Total: 87 of the test-case file (01 to 86, and 100 of the owner answer on step 4, in Task A8), each with
1 owner task, and 10 of this plan (90 to 99). No test case is without a task.

Gates: the item changes no data, so there is no audit row (TC-R1-97-08 shows that the route writes
none). Permission: TC-R1-97-01 to 08 (public route and its other methods), TC-R1-97-43, 57 and 75.

## Differences from the sample

The sample loses against a rule, a decision or the data in these points. Report each in the pull
request.

| Page            | Sample                                                                             | Product                                                                                                                                         | Reason                                                                        |
| --------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| All             | Full-width bands, 1200 px, breakpoints 700 and 1060 px, px type                    | Only the home banner has the full width; content in 1320 px; 768, 1024, 1200 px; rem                                                            | Answer Q8 for the home page; shell tests, A+ and 320 px                       |
| All             | Its own header, footer and menu                                                    | The shell of R1-96                                                                                                                              | GIGW footer; not in scope                                                     |
| Home            | 1 open panel; last date with no time; 1 fee                                        | The drive that closes first is in the banner, the others are in a section below it; date and time; lowest to highest fee                        | Answer Q8; fee by category                                                    |
| Home            | The banner always has an open advertisement                                        | With no open drive, or with no drive data, the banner says so in the same place                                                                 | Brief A; answer Q8                                                            |
| Home            | Notices about a PDF and about a photo guide; an organisation line                  | Not built                                                                                                                                       | No data                                                                       |
| Home            | Search with `aria-label` only; clear button 32 x 30 px                             | Visible label; 44 px on a phone; a live region that stays in the page                                                                           | Accessibility.md                                                              |
| Home            | Camera and smartphone icons                                                        | `user`, `pen`, `file`                                                                                                                           | No such icon; no new icon                                                     |
| Dashboard       | "Saved" column; "We send an SMS"; step 5 of 6                                      | "Started"; `admitCards.empty`; steps from the drive file                                                                                        | Present texts; no data                                                        |
| Dashboard       | A line below the heading: "You have 1 application in progress."                    | No line; the tile "My applications" has the numbers                                                                                             | Task B3 removes the lead line                                                 |
| Dashboard       | 4 tiles in 2 columns on a phone                                                    | 1 column below 768 px                                                                                                                           | D-12: the pinned rule of `.rb-dash` (R1-62) stays; long Bengali texts         |
| Profile         | Only a pill; 3 columns                                                             | Summary strip stays; 3 columns only from 1200 px                                                                                                | ux 5.2, D1                                                                    |
| Advertisements  | "Age limit for you", "Information to applicants", other result words               | Not built; present words                                                                                                                        | No data; ux answer 16                                                         |
| Application     | No breadcrumb, no Advt. no., no Help card, 6 fixed step boxes, hidden step names   | All stay; `HorizontalStepper` with sections + 2 steps                                                                                           | Revamp 6.2; accessibility                                                     |
| Documents       | No photo warning, declarations, rules, "Not needed" rows; "Choose file" is primary | All stay; a table; "Choose file" is secondary                                                                                                   | Revamp 8.1 to 8.7, D3; 1 primary button                                       |
| Preview         | All boxes ticked; a text about 1 edit; a part of the answers                       | No box ticked; the lock text of the drive (the period, the number of edits and the fields of its edit window, or the present text); all answers | D3; owner answer Q10                                                          |
| Submitted       | `h1` "Application submitted"; a picture of the PDF; an SMS text                    | Present headings; no picture; no SMS text                                                                                                       | Pinned focus and titles; no data                                              |
| Submitted       | "What happens next" with the dates of the edit window                              | The preview has the dates; the submitted page does not                                                                                          | The draft view has no `editWindow` for a submitted application; present texts |
| My applications | A track of 4 stages                                                                | No track                                                                                                                                        | No data (question Q11)                                                        |
| Sign-up         | 2 columns with a navy panel, no Confirm field, "Make my account"                   | The present 480 px card and texts, plus the live rule                                                                                           | Revamp 6.5; brief D                                                           |
| Colours         | Missing-document edge 1.6:1; empty progress 1.8:1                                  | `primary-text` edge of R1-96; a `progress` element or text                                                                                      | WCAG 1.4.11                                                                   |

Task C4 also made a small component that this plan does not name: `packages/ui/src/form/KeepUnits.tsx`
keeps a number and its unit on 1 line ("300 KB", "138 × 177 pixels") in the upload texts.

## Design conflicts

| ID   | Source                                               | Decision or text                                                             | Problem                                                                                                                       | Proposal                                                                                                                                                              |
| ---- | ---------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DC1  | Brief A "Data"                                       | The route returns drives that are "open, or open soon"                       | The notice "the edit window is open" and the dashboard dates need a drive that is closed for applications                     | Also return a closed drive until its edit window ends, with `window: 'closed'` (P6, question Q1)                                                                      |
| DC2  | Brief A "Data"                                       | "Protect it as the other public routes (rate limit)"                         | The present public `GET` routes (`meta`, `health`) have no limit; there is no general limit                                   | A new fixed-window store for 1 address (Task A3)                                                                                                                      |
| DC3  | TC-R1-10-46 (read)                                   | The read entry exports only 3 functions                                      | The live date is in `drive_config_publish`, and only `packages/drive-config/src` can read it                                  | The read functions `listPublicDrives` and `withStatementLimit`; the test gets 5 names                                                                                 |
| DC4  | R1-13 planner decision P8; TC-R1-13-24               | The drive list has no cache                                                  | The brief asks for a short server cache                                                                                       | A separate service with its own cache; the session route does not change                                                                                              |
| DC5  | Head comment of `candidate-api.server.ts`; design §7 | "nothing is kept in a cache" (shared computers)                              | The portal keeps a copy of the public answer                                                                                  | The copy has only public facts and no cookie; the comment changes                                                                                                     |
| DC6  | Brief "Speed" and "Dates"                            | No client script except the search; a drive can close while the page is open | The text of an open page cannot change with no script                                                                         | Exact last date and time beside the time left; `no-store` (question Q4)                                                                                               |
| DC7  | Brief "Speed": "must not wait for a slow request"    |                                                                              | The root layout waits up to 10 s for the account when a session cookie exists                                                 | `homeSessionUser` with 2 s for `/` and `/bn` only (D-9). Other pages keep 10 s: a later row                                                                           |
| DC8  | Brief "Accessibility": no Latin text on `/bn`        |                                                                              | The upload rules have `JPEG`, `PDF`, `KB`, `px`                                                                               | These parts are in `span[lang="en"]`, from a formatter or a placeholder                                                                                               |
| DC9  | TC-R1-62-23, TC-R1-62-19                             | "The screen reads no candidate data"; props `{lang}` only                    | The brief gives the dashboard data                                                                                            | Replace the 2 assertions (Task B3). The screen file still has no `fetch(`                                                                                             |
| DC10 | Brief C; `en.json:512`                               | Do not change a text                                                         | "After you submit, you cannot change this application" is not true for a drive with an edit window                            | Corrected in Task C5 (owner answer Q10)                                                                                                                               |
| DC11 | TC-R1-97-40                                          | An end-to-end test above `LIMIT`                                             | The copy is never the first source in the end-to-end servers (D-8), and the fixed service clock does not end the limit window | No second portal: the copy still serves after a 429 (D-7). The test removes the Redis keys `public:drives:ip:*` at its end, and `home-world.ts` before each home test |
| DC12 | Revamp 6.5 and R1-62 note; TC-R1-62-01               | Advertisements in 2 columns                                                  | The approved sample has 1 full-width card                                                                                     | Question Q13                                                                                                                                                          |
| DC13 | Design §16 "limits in Redis"                         |                                                                              | A Redis failure would stop the public list                                                                                    | The limit fails open with 1 log line (lead decision L2); the security review checks it                                                                                |
| DC14 | "Texts stay" (package C); TC-R1-62-08                | `drives.intro` below "No advertisement is open now."                         | With no drive, the text "These advertisements are open now or open soon" is not true (screen check)                           | The empty state shows only `drives.empty`. The key and the text of the full list do not change                                                                        |

## Decisions of the lead (proposed by the planner)

- **L1.** Numbers: `TTL` 60 s, old facts for 600 s after a failed load, limit 120 requests in 60 s
  for 1 address, `WAIT` 2 s, copy first for 5 s and after a failure for 120 s, 1 shared request for
  parallel loads of 1 portal process, dashboard limit 4 s.
- **L2.** The limit fails open when Redis fails.
- **L3.** The page parts are portal components, not `packages/ui` components. Thus the gallery
  fixture count 51 and the design-system README do not change.
- **L4.** The staff IP limit store keeps its own script. A later row can make it use
  `createIpWindowLimit`.
- **L5.** `LOOK` for step 3 of the sign-up (TC-R1-97-86) has 3 exceptions for parts of earlier items,
  which this item does not change: the title of the step (a line that is lower than the box of its
  font, the text is not cut); the links in a text and in the error summary (1 line of text high, 17
  to 22 px, as WCAG 2.2 SC 2.5.8 permits for a link in a text, not 24 px or 44 px); and the ring of
  the step marks in High contrast. The rule line and the password box have no exception. `LOOK` for
  the password step of the reset page has the first 2 exceptions also, and the help link in the hint
  at the end of the page is 1 line of the smaller hint text high (15 to 16 px).
- **L6.** TC-R1-97-56 has no new test: its evidence is the present tests TC-R1-62-11, 17, 18, 20, 22,
  25 and 34 with their changed assertions. Their names have both IDs.
- **L7.** TC-R1-97-76 has no new test: its evidence is the present tests of the pages of package C.
  Those with a changed layout assertion or baseline have both IDs in their names: TC-R1-78-05,
  TC-R1-62-01, 02, 05, 06, 08, 10 and 47, TC-R1-59-13, 20, 29 and 41. The list old -> new is in the
  text of pull request 3.

## Owner questions

Each question has its options. The recommendation is first.

1. **Q1. Drives in the public list.** (a) Recommended: open, open soon, and closed until the edit
   window ends (needed for the edit notice and the dashboard dates). (b) Only open and open soon:
   then no notice "the edit window is open".
2. **Q2. "Opens soon" period.** (a) Recommended: each published drive with a future opening date,
   as the candidate list does now. (b) Only drives that open in 30 days or less.
3. **Q3. Fee on the home page.** (a) Recommended: the lowest and the highest online fee with "by
   category" (`₹20 to ₹170, by category`); "No fee" only when each fee is 0. (b) A text with no
   amount: "The fee depends on your category."
4. **Q4. A page that is open at the closing minute.** (a) Recommended: no script; the exact last
   date and time is beside the time left, and each load is correct. (b) A small script that
   removes "Open now" at the closing time (a second client script on the home page).
5. **Q5. Notice for a new version of an advertisement.** (a) Recommended: 1 neutral text with the
   date; it does not say what changed. (b) No such notice until staff notices (R1-102).
6. **Q6. Notice search.** (a) Recommended: from 4 notices. (b) From 3, as the sample. (c) Always.
7. **Q7. "The last date is near".** (a) Recommended: 7 days. (b) 3 days.
8. **Q8. Bands.** (a) Recommended: rounded bands inside the 1320 px page container; the shell does
   not change. (b) Full-width bands as the sample: a shell change and new shell tests.
9. **Q9. Link of an advertisement for a visitor.** The advertisement page needs a log-in.
   (a) Recommended: the text "Log in to see the advertisement" for a visitor and "See the
   advertisement" for a candidate. (b) "See the advertisement" for the 2. (c) A public
   advertisement page in a later item.
10. **Q10. Preview text "After you submit, you cannot change this application."**
    (a) Recommended: no change now; a new roadmap row gives a correct text for a drive with an
    edit window. (b) Change it in this item with a new text that the owner approves.
11. **Q11. My applications, stages.** (a) Recommended: no stage track, because only "Submitted"
    and the edit link have data. (b) A list with only the stages that have data.
12. **Q12. Profile values.** (a) Recommended: 3 columns from 1200 px, 2 from 768 px; the summary
    strip stays. (b) Keep 2 columns.
13. **Q13. Advertisements.** (a) Recommended: 1 full-width card for each drive, as the sample
    (changes the 2-column decision of R1-62). (b) Keep 2 columns with the condensed card.
14. **Q14. Reset page.** (a) Recommended: the same live rule on the reset page, with no
    personal-data hint. (b) Sign-up only. This item builds (b), the scope of the brief, until the
    owner answers (a).
15. **Q15. Documents count.** (a) Recommended: no count line (no new text in package C). (b) A
    new text "{done} of {total} uploaded" that counts only the needed files.

## Not checked by the planner

- No test, build, server or browser was run. The plan comes from the source text and the 4 study
  results.
- The sample was not read. The words "sample" in the table "Texts" need the sample text from the
  builder.
- The exact package names for `pnpm --filter`, and the name of the config test of `apps/api`.
- The form of the options of `CodedHttpException` beyond `retryAfterSeconds`
  (`packages/http/src/error.filter.ts:206-218`), and the session-expiry key for TC-R1-97-07.
- How the present upload pages put `JPEG` and `KB` on a Bengali page (`PictureCard.tsx`).
- The bodies of the profile, apply, upload, preview and applications tests and components. The
  layout lines of package C are directions, and the old -> new lists of C are not complete.
- Whether a portal call to the API goes through the proxies of the deployment, and the value of
  `TRUST_PROXY_HOPS` there.
- The contrast ratios of the pairs of TC-R1-97-96.
- Whether an unused-key test exists for `home.lead` and `dashboard.lead`. The keys stay in the
  files.
