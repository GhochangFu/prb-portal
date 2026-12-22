# Lead brief: R1-97 Orange and navy look, part 2 (page layouts)

Date: 2026-12-23. Work on the branch `item/R1-97-orange-navy-pages`. It has this brief and the
roadmap rows R1-97 and R1-102. It is cut from `a38c0352`, the head of the pull request #124 (R1-96),
which is not merged yet: its 19 checks still run. See "The base of the branch" below.

## Goal

R1-96 gave the portal its new colours, controls and page frame. The pages still have their old
content: the home page has only a title and 1 line of text, and the dashboard has only 4 links. This
item builds the page layouts of the approved sample. The owner asked on 2026-12-23 for the home page
as the first part.

## The approved sample

`docs/design-system/samples/orange-navy/sample.html` (version 3, confirmed on 2026-12-22): pages
`#home`, `#dashboard`, `#profile`, `#drives`, `#apply`, `#uploads`, `#preview`, `#submitted`,
`#applications`, `#password`. Rules for its use:

- It is the visual reference, not product code. Build with the tokens, the `rb-*` classes and the
  components of `packages/ui`, as R1-96 left them.
- Its data is invented. Never copy a date, a fee, a name or a number from it into the product.
- Where the sample and an accessibility rule or an owner decision do not agree, the rule or the
  decision wins. Report each difference.

## Owner decisions

1. The 7 decisions and the 8 answers of 2026-12-22 in `docs/design-system/OWNER-DECISIONS.md`:
   colour set 1, distinct raised controls, condensed pages, logo and Board name stay, no other
   product named.
2. **Notices (2026-12-23): automatic now, staff later.** The home page makes its notices from the
   published drives. A page in the admin console where the Board staff write notices is the later
   item R1-102. Do not build a table, a console page or an API for staff notices here.
3. The home page is the first part (2026-12-23).
4. Earlier decisions that touch these pages stay valid, for example: no fee for the current police
   drives (the portal shows the fee of the drive file), OBC as 1 category for new drives, `EWS` as the
   category text, the locked state of permanent residence, no "Results" item in the menu.

## Work packages, in this order

Each package is complete and tested before the next one starts, so that the item can stop after a
package if the owner asks for it.

### A. Home page (`/` and `/bn`)

- **Banner:** the headline, 1 line of text, Sign up and Log in for a visitor. A candidate with a
  session sees a link to the dashboard in place of these 2 buttons.
- **Open advertisement:** name, last date, time left, application fee and edit window of each drive
  that is open now. Handle 0, 1, 2 and more open drives, and a drive that opens soon. With no open
  drive, the page says so and stays complete.
- **How to apply:** the 4 steps of the sample.
- **Keep these ready:** photograph, signature and certificates. The formats, sizes and pixel values
  come from the upload rules of the open drive, never from a fixed text.
- **Notices:** made from the published drives, newest first: applications are open, the last date is
  near, the edit window is open, and a new version of an advertisement if the data gives a safe public
  text for it. Each notice has a date and a link. Only facts that the drive data has; no invented text.
- **Search in the notices:** as in the sample, with the text for no match and "Clear the search". It
  works on the loaded list with no request to the server. Do not show it when it has no use (the
  planner proposes the limit).

**Data.** `GET candidate/v1/drives` needs a session, so the home page needs a new public read route
for a visitor. It returns only public facts of drives that are published and open, or open soon: code,
name in 2 languages, advertisement number, dates, fee, edit window, public upload rules. It never
returns a draft version, a test drive that is not published, an internal ID, a count of applications
or a value of a candidate. Protect it as the other public routes (rate limit, no session, no cookie),
with a short server cache so that a busy day does not load the database. The planner writes the exact
contract, and the security review of the gate checks it.

### B. Dashboard

- The next action first: the draft that the candidate must finish, with its next step and progress.
- The tiles: last date, profile sections, applications, admit cards.
- The list of applications with status, and the important dates.
- A new candidate with no application, an incomplete profile and no open drive each has a clear state
  with 1 next action.
- Use the present routes (`profile`, `applications`, `drives`). If a value needs a new route, the
  planner says why. An error of 1 request must not make the full page fail.

### C. Condensed inner pages

Profile, advertisements, application steps, documents, preview, submitted page and My applications in
the condensed layouts of the sample. Do not change a field, a text of a rule, a validation or the order
of the steps. The number of steps comes from the drive file: the sample shows 6 only as an example.

### D. Sign-up, password step

The live password rule: "At least 10 characters" turns green while the candidate types. The rule comes
from the same constant that the server uses. The server check does not change. A screen reader hears
the change 1 time, not at each key.

## Not in scope

- Help and contact, How to apply, FAQs, Feedback, the policy pages and the sitemap. These pages do not
  exist yet, and the owner decides about them separately. Do not add new links to them. The home page
  explains the 4 steps itself.
- Staff notices (R1-102), icons and spacing in the console (R1-99), the `icon` key of the drive file
  (R1-100), the card category `EWS` (R1-95), live photo capture, results.
- The admin console, the application PDF, the admit card, e-mail and SMS texts.
- Photographs. The sample has none, and the Board supplied none.

## Points to take care of

- **Texts:** each new text in English and Bengali, in the i18n files. The Bengali texts are drafts for
  the reader of the Board: list them in the pull request.
- **Dates and time left:** calculated on the server in India time. Check the last day, the last minute
  and a drive that closes while the page is open. The page never says "open" for a closed drive.
- **Privacy:** no candidate value in a log line, a public route or a cached public page. Never log a
  file key with a candidate value, a signed link or a file content.
- **Accessibility:** WCAG 2.1 AA and GIGW, 1 `h1`, correct heading order, 3 themes, 3 text sizes, 320,
  375, 768, 1024 and 1366 px, English and Bengali, no scroll to the side, at least 44 px targets on a
  phone. The High contrast theme shows no gradient and no shadow.
- **Speed:** the home page is the busiest page on the first day of a drive. It must work with no
  client script except the search, and it must not wait for a slow request.
- **Tests that pin the old pages:** change an assertion only where this brief replaces it. List each one,
  old -> new. Do not make a contrast, reflow, target-size or axe test weaker.
- Do not commit `drives/efr_rifleman_2027/` or another test drive folder. Tests use the fixtures of the
  repository.
- No new dependency, no third-party font or file, no inline `style` attribute (CSP), no change of
  `ci.yml` or of an existing migration. A new migration needs a reason in the plan.

## The base of the branch

- Until #124 is merged, the diff of this item is `a38c0352..HEAD`. Use `a38c0352` as `base` of the gate.
- The lead session merges #124 as 1 squash commit. After that, fetch and merge `origin/main` into this
  branch (no rebase). Main then has the same content as `a38c0352`, so in a conflict in a file of R1-96 keep the
  side of this branch, and check the result: `git diff origin/main...HEAD` and `git diff origin/main HEAD`
  must show only the changes of R1-97.
- Do not open the pull request before #124 is in main and the merge above is pushed. If #124 changes
  before its merge, take the new head in first.

## Dynamic workflows

The owner asked on 2026-12-23: "Use dynamic workflows to finish R1-97". Use the `Workflow` tool for the
phases below, 1 workflow for each phase, and read each result before the next one starts. Load the
`workflow-authoring` skill first. Keep each workflow below 10 agents.

1. **Study** (read only, parallel): the R1-96 components and tokens; the drive data, its public facts and the
   present routes; the tests that pin the old pages; the sample against the present pages.
2. **Test cases, then plan**: the `test-designer` agent, then the `item-planner` agent, then 1 critic that looks
   for a missing state, a missing test case and a conflict with an owner decision.
3. **Build**: package A first, alone, because it adds the public route and the shared page parts. Then B, C
   and D. Run them in parallel only where the plan shows that they share no file, each agent in its own
   worktree; else 1 after the other. i18n files, shared styles and `ROADMAP.md` have 1 writer. The TDD order
   (`test(red)` before the code) stays visible in `git log` for each package.
4. **Screen check** (parallel, 1 agent for each group of pages): real screenshots in the themes, sizes and
   languages of this brief, compared with the sample. Repair each confirmed difference with a test first.
5. **Gate**: the present workflow `.claude/workflows/item-gate.js`, until `passed: true`.

A result of an agent is a claim: run the tests and look at the pictures yourself before you report.

## Process

- Follow `docs/process/delivery.md`: test-designer (TC-R1-97-nn), item-planner, TDD with a `test(red)`
  commit before each code commit, also for a changed assertion, then the full item gate
  (`.claude/workflows/item-gate.js`).
- If the planner finds that A to D are too large for 1 pull request, open the pull request with
  package A alone and report it. The home page must not wait for the other packages.
- Never push to `main`, never force-push, never merge the pull request. Merge `main` into the branch when
  it moves. A pull request has 19 checks.
- `test (apps)` runs near its 60-minute limit, and the worker test TC-R1-03-107 fails at random. If only
  that test fails, 1 new run of the job is acceptable: say so in the pull request. Report any other
  failure with its cause.
- Open a draft pull request with screenshots, before and after, of each changed page: Light and Dark,
  1366 and 375 px, and the home page in Bengali and with 0, 1 and 2 open drives. Only invented data.
- Put the open questions in the body, 1 per point, with options and the recommendation first.
