# R1-103 Public advertisement page: item plan

Date: 2026-12-25. Branch `item/R1-103-public-advertisement` from `main` (47d0afb). There is no lead brief;
the task of the owner is the authority. Test cases: `R1-103-public-advertisement.test-cases.md`.

## Goal

`/drives/<code>` and `/bn/drives/<code>` show 1 published advertisement with no log-in: dates, fee, posts, who
can apply, age limits, rules and files. The home page links to it.

## Decisions

- **P1. All data comes from the published drive version.** The page shows no text that the version does not
  have. The drive file has no field for the advertisement PDF: owner question 1.
- **P2. A new route** `GET /candidate/v1/public/advertisements` gives all published drives, closed ones too. It
  has no parameter, so no input goes to the database. It uses the cache, the load and the address limit of
  `/public/drives` (R1-97). The answer of `/public/drives` does not change.
- **P3. Each public key is written by name** (as R1-97 D-1). No rule ID, seat matrix or staff value.
- **P4. A rule whose text cannot be made is left out**, and the page says that the application form shows all
  rules. The API writes 1 warning with the drive code and the rule ID.
- **P5. The first row that fits applies** (fee and age). The page says so. One exception (owner rule O4, `evaluateAge`): inside the age limits of a later band with no service rule, that band applies and no service is needed. The age card has a second note for it. A row that can never apply is left out.
- **P6. The page of a closed drive stays** with the mark "Closed": owner question 2.
- **P7. An unknown code gives 404**, and the page is the same for a draft and for a code that does not exist.
- **P8. The portal keeps 1 copy** of the answer for `PUBLIC_DRIVES_COPY_SECONDS`, as for the home page. The
  request to the API has no cookie.
- **P9. The page is a server component** with no script of its own. The session changes only the actions.
- **P10. No change** in `packages/drive-config`, `packages/drives`, `drives/`, `apps/console` or
  `apps/api/src/drive-draft` (R1-108 part 2 is in work there).

## Tasks (each: red commit, then green commit)

1. `packages/eligibility`: `src/public/advertisement.ts`, the parser, `conditionText`. TC-01 to 10.
2. `apps/api/src/drives`: the controller and the service. TC-11 to 18, and the list of the public routes.
3. `packages/ui`: the texts and the CSS block. TC-28.
4. `apps/portal`: the loader, the page, the home links, the menu. TC-19 to 27.
5. `apps/portal/e2e`: TC-29 to 34, and the pictures.
6. README.md, ROADMAP.md, item gate, pull request.

## Not in scope

An upload of the advertisement PDF, a public list at `/drives` (it needs a log-in now), the seat matrix, and
staff notices (R1-102).

## Owner questions

1. The official advertisement PDF: the drive file has no place for it.
2. The page of a closed drive: keep it, or 404.
3. The menu item "Advertisements" for a visitor still goes to the log-in page.
4. Seats by category on the page, or only the total of each post.
5. The Bengali texts are drafts until the reader of the Board approves them.

The pull request has the options and a recommendation for each.
