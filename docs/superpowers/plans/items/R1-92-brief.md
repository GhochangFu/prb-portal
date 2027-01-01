# Brief R1-92: the re-check reads the submitted applications

This file is written in ASD-STE100 Simplified Technical English.

Build roadmap item R1-92. Start from the newest `origin/main` and work on the branch
`item/R1-92-recheck-applications` (this file is on it). The branch `item/R1-169-document-note` adds the
optional key `note` to a document of the drive file. It can merge while you work: take the new `main`
before you finish.

## The problem (seen on the test server on 2027-01-01)

Two drives with 14 and 10 submitted applications each got a version 2. The re-check list showed
"Applications checked: 0", and the version could be approved. Cause:
`apps/api/src/drive-publish/application-source.ts` has `NO_APPLICATIONS`, and `drive-publish.service.ts`
uses it when no other source is injected. No real source exists.

## Read first

- `ROADMAP.md`, row R1-92 and the rows that it names.
- `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §8.4, and §8.6 on fees.
- `docs/superpowers/plans/items/R1-29-config-publish.md`: the port, the marker, planner decision P1.
- `docs/superpowers/plans/items/R1-87-profile-address-rules.md`: TC-R1-87-65. This item takes its
  integration form.
- `packages/drive-config/src/publish/recheck-run.ts` and `types.ts` (`ApplicationSource`, `RecheckMarker`),
  `packages/drive-config/src/test-support/applications.ts`, `apps/api/test/drive-publish-recheck.test.ts`.
- The README parts on database logins, rights and migrations.

Check each claim of this brief in the code. The code wins.

## The work

1. **A real application source.** It reads the submitted applications of the drive database page by page
   (keyset, not offset). An application that an older version checked must also be checked against the new
   version, or the page must say how many were not checked and why. Look at "Applications of another
   configuration version (not checked)": after 3 versions, most applications can have an older version.
   Decide what §8.4 requires and write it in the plan.
2. **The marker.** It must change when an application is submitted, edited or withdrawn between the list
   and its approval (409 `recheck_stale`). In an open drive, applications arrive all the time. The approval
   must stay possible in practice, and no application may be missed. This is the most difficult part: give
   the options and a recommendation.
3. **Least rights.** The staff API has its own database login. Give it only what the re-check needs, read
   only, with a migration if one is necessary, and no more columns than necessary. No candidate value goes
   into a log, an error or the audit log.
4. **Size.** A constable drive had more than 1,000,000 applications. The run must use bounded memory. It
   must not hold a long transaction or block a submit. It must fit the time limits of the request, or run as
   a job. Measure it with invented data and write the numbers in the pull request.
5. **Failures.** A failure to read the applications must stop the publish with a clear message. It must
   never look like "0 applications". A missing source in production is also an error, not an empty list.
6. **The page.** Show how many applications exist and how many were checked.

**Not in this item:** to apply the result to the applications, and the SMS or e-mail to the candidates (§8.4
step 4). If they have no roadmap row, propose one. §8.4 step 2 also names drafts: say in the plan what
happens to a draft after a new version today. If it is a gap, make it a question.

## EGM plan review (approved by the owner for this item)

Write the plan and the test cases first, in `docs/superpowers/plans/items/R1-92-recheck-applications.md` and
`R1-92-recheck-applications.test-cases.md`. Before any code, give them to 3 fresh read-only subagents that
know nothing of your work:

- a design critic,
- a checker of the code facts,
- a reader who says if an engineer can build from the plan.

Do not use a comprehension reader. Judge each finding yourself, correct the plan, then build. Put a table in
the pull request: finding, reader, level, real or not, your change, and the token cost if you can see it. This
review does not replace the code review and the security review of the item.

## How to work

Write the tests first. Run lint, types and the tests of the parts that you change. Then do a code review and
a security review of your own diff, and repair the real findings. Use the form of the recent item plans.
Write the documents and the pull request in simple English. Update the state of R1-92 in the roadmap.
Delete this brief file in your last commit.

The repository is public. Never commit a secret, candidate data, a file of a real drive, a server address or the
name of a staff member. Use only invented data.

## Done

A pull request to `main` with all checks green, the EGM table, the measured numbers, what you did not test, and
the open questions for the owner as a numbered list with options and a recommendation for each. Do not merge,
and do not push to `main`. Do not stop for a question that does not block you: use your recommendation and mark it.

Time frame: the first real drive opens on 10 January 2027. This item must be ready before a new version of
a live drive with real applications.

Commits end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. The text of the pull request ends
with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
