# Lead brief: R1-104 Help and policy pages

Date: 2026-12-23, changed 2026-12-24. R1-97 is in main. Start after R1-116 (PR #142) is merged. Cut the
branch `item/R1-104-help-policy-pages` from `main` after that merge.

## Goal

The header, the footer and the forms link to `/help`, `/policies/<slug>` and `/sitemap`
(`packages/ui/src/shell/routes.ts`). None of these pages exists, so a candidate gets "Page not found".
This item builds them in English and Bengali, in the orange and navy look. It blocks the EFR go-live.

## Owner decisions of 2026-12-23

1. One item builds all the pages.
2. "Raise a query" and "Feedback" show the contact details of the Board. No online form in this item.
3. **A policy page that the Board did not approve is not public, and no link to it shows.**
4. The Board gets 1 document with all drafts: `deliverables/WBPRB-help-and-policy-drafts-v3.docx` on the
   PC of the owner. Its texts are the start texts; the approved version replaces them. The same texts are
   in `R1-104-help-policy-pages.texts.md` next to this brief; a part `[GAP: …]` waits for the owner or the Board.
5. (2026-12-24) **No refund page and no text about refund or payment**: the portal takes no payment. Remove
   the refund link from the footer, the sitemap and the route list. When a drive has a fee, R1-18 adds the page.
6. (2026-12-24) New page "About us" (`/about`), with a link in the footer. It has the same approval state
   as a policy.
7. (2026-12-24) Contact details: the owner told the lead to take them from the official website prb.wb.gov.in and
   the present application site. They are in the texts file. The owner confirmed on 2026-12-24 that the helpdesk
   numbers and the e-mail address can show on the new portal: put them in `site-settings.json`.
8. (2026-12-24) The Board keeps the data of an application and the records of changes for **10 years**. Write it
   also in the design document, open item 3 (§19) and the 2 lines that name this open item. No delete job in this item.

## Pages

| Path                                                                                         | Content                                                                                 |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `/help`                                                                                      | Sections with the present anchors `#how`, `#faq`, `#query`, `#feedback`, `#information` |
| `/about`, `/policies/website`, `privacy`, `terms`, `hyperlink`, `copyright`, `accessibility` | 1 policy each                                                                           |
| `/sitemap`                                                                                   | Made from the route list: only pages that a visitor can open                            |

Each page also exists below `/bn`.

## Rules

- **Approval state.** Each policy text has a state in the repository: `draft` or `approved`, the approval
  date and the version. In production a `draft` gives 404, and the footer, the sitemap and each form leave its
  link out. A development setting can show drafts with a clear "Draft" mark; it must refuse to start in
  production. The help page is public, but a section with a missing contact value leaves that line out.
- **No placeholder in public.** A test fails when an approved text has a gap such as `[number]`.
- **Contact details** come only from `packages/ui/site-settings.json`. Do not copy the old numbers from the
  draft document: the Board must confirm them first.
- **Facts from 1 source.** OTP time, tries, session times and password length come from the same settings
  or constants as the product, or a test compares the text with them. A drive fact (fee, dates, documents)
  is never written in a help text.
- **Texts** are files of the repository, not HTML from a database. No raw HTML from a text file.
- "Last updated" in the footer uses the date of the text of that page.
- Static pages with no session, no client script and no call to the API, except the present header.
- WCAG 2.1 AA and GIGW: 1 `h1`, a list of the sections on the long pages, 3 themes, 3 text sizes, 320 to 1366 px.
- Bengali texts are drafts until the Bengali reader of the Board approves them. The state applies to each language.
  If only English is approved, `/bn` shows the English text with `lang="en"` and a line that says so.
- Check each link of the header, the footer, the forms and the home page in 1 test: no link to a missing page.

## Not in scope

Online forms for queries and feedback, an editor in the console, the public advertisement page (R1-103), staff
notices (R1-102), and a staff tool to change a lost mobile number (see below).

## Open points

- The Board must give the 10 answers in the draft document.
- Lost mobile number: solved by R1-105. The Board must confirm the list of accepted proofs.

## First step

This branch was cut before R1-116 was merged. Take `main` in with a merge commit before the first task.

## Process

`docs/process/delivery.md`: test-designer (TC-R1-104-nn), item-planner, TDD, item gate, all CI checks (R1-123 changes their number), draft pull
request with screenshots (Light, Dark, 1366 and 375 px, English and Bengali). Never push to `main`, never
force-push, never merge.
