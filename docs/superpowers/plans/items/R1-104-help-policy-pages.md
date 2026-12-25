# R1-104 Help and policy pages: item plan

**Goal:** the help page, About us, the 6 policy pages and the sitemap of the candidate portal, in
English and below `/bn`. A text that the Board did not approve is not public.

**Authority:** `R1-104-help-policy-pages.brief.md`. **Texts:** `R1-104-help-policy-pages.texts.md`.
**Test cases:** `R1-104-help-policy-pages.test-cases.md` (44 cases). **Design:** §14, §16, §18, §19.

**Architecture:** the texts are JSON files in `apps/portal/content/texts/`. `lib/page-texts.ts` checks
them, and decides for each page and language which text shows. The pages are server components with no
client script. The root layout gives the footer the list of the public pages and the date of the text.

The lead session wrote this plan and not the `item-planner` agent, because it had already read all the code
that the item touches.

## Global constraints

- No text about refund or payment, no name of another product, no invented text for a gap.
- Contact details only in `packages/ui/site-settings.json`. A text file uses `{helpline}`, `{hours}`,
  `{email}`, `{officePhone}`, `{officeHours}`, `{address}` or `{website}`.
- A text file has no HTML and no link. React writes each text, so a tag shows as characters.
- No new dependency. No change of `proxy.ts` (Next.js sends `no-store` for a page made for each request).
- Files of R1-121 (#149) and R1-108 (#146) do not change.

## Decisions of the plan

| No. | Decision                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | The setting is `PORTAL_SHOW_DRAFTS`, `0` or `1`, default `0`. An error in the start hook of Next.js does not end the process (it answers 500), so `instrumentation.ts` writes the reason and ends the process with exit code 1. |
| P2  | Bengali can be approved only when English is approved.                                                                                                                                                                          |
| P3  | The English help text is `approved` by the owner decision "the help page is public". Bengali help is a draft.                                                                                                                   |
| P4  | New settings: `hoursBn`, `officePhone`, `officeHours`, `officeHoursBn`, `website`.                                                                                                                                              |
| P5  | The sitemap, the 404 page and a draft keep the general date of the layout. An approved text has 1 date: the approval date.                                                                                                      |
| P6  | `#information` is the section "Contact us" (question for the owner).                                                                                                                                                            |
| P7  | A page with 4 or more sections has the list of the sections.                                                                                                                                                                    |
| P8  | The accepted proof for a lost number is a gap of the public help text. The text leaves that part out and `openGaps` of the file names it.                                                                                       |
| P9  | No Bengali policy text is in this item: the start texts say that it is written after the English approval. The state of each Bengali text is `draft`, with no sections.                                                         |
| P10 | TC-R1-104-44 uses a `next dev` server with `PORTAL_SHOW_DRAFTS=1` and the committed drafts, not a static fixture page: the real shell, styles and headers are then in the check.                                                |

## Task 1: routes, footer and settings (`packages/ui`)

Files: `src/shell/routes.ts`, `src/shell/PortalFooter.tsx`, `src/shell/PortalShell.tsx`, `src/text/site-settings.ts`,
`site-settings.json`, `i18n/*.json`, `src/fixtures/shell.tsx`, `test/r1-104.test.tsx`.

```ts
export const POLICY_SLUGS = [
  'website',
  'privacy',
  'terms',
  'hyperlink',
  'copyright',
  'accessibility',
] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];
export type GatedPage = 'about' | PolicySlug; // a page with an approval state
// PortalFooterProps and PortalShellProps: publicPages?: readonly GatedPage[] (default none)
```

- [x] Red: TC-R1-104-12 (the footer part), 14, 24; the present TC-R1-38-22, 38-23 and 58-22 change (old -> new in the pull request)
- [x] Green, then the package tests

## Task 2: the texts and their state (`apps/portal`)

Files: `content/texts/{help,about,website,privacy,terms,hyperlink,copyright,accessibility}.json`,
`lib/page-texts.ts`, `lib/contact-text.ts`, `lib/portal-env.ts`, `test/page-texts.test.ts`, `test/page-facts.test.ts`,
the design document, `.env.example`.

```ts
loadTexts(raw: unknown): PageTexts; // throws: names the text, the language and the field
shownText(texts, name, lang, drafts): ShownText | undefined; // { text, lang, draft, englishOnly }
publicPages(texts, drafts): GatedPage[];
lastUpdatedOf(path, texts, drafts, general): string;
gapsOf(texts): string[];
fillSections(sections, settings, lang): Section[]; // leaves out a line with an empty value
showDrafts(): boolean;
```

- [x] Red: TC-R1-104-03, 04, 07, 10, 16, 19, 20, 22, 23, 28, 29, 32 to 36, 42
- [x] Green

## Task 3: the pages

Files: `components/text-page/*`, `lib/site-map.ts`, `app/{help,about,sitemap}/page.tsx`,
`app/policies/[slug]/page.tsx`, the same below `app/bn`, `app/layout.tsx`, `portal.css`, `test/text-pages.test.ts`.

- [x] Red: TC-R1-104-08, 09, 12, 13, 17, 21, 25 to 27, 30, 31, 38, 40, 41
- [x] Green

## Task 4: the start check and the browser tests

Files: `instrumentation.ts`, `lib/start-check.ts`, `e2e/help-policy.spec.ts`, `e2e/help-policy-drafts.spec.ts`.

- [x] Red: TC-R1-104-01, 02, 05, 06, 11, 15, 18, 37, 39, 43, 44
- [x] Green, screenshots in `docs/ux/screens/r1-104/`, README files, roadmap, item gate

## Design conflicts

None. The owner decision of 2026-12-24 closes open item 3 (§19).

## Task 5: the owner answers of 2026-12-25

Files: `content/texts/{help,privacy}.json`, `lib/portal-env.ts` (`textSettings`), `lib/text-values.ts` (before:
`lib/contact-text.ts`), `lib/account-format.ts` (`formatDuration`), `lib/start-check.ts`, `components/text-page/*`,
`packages/ui/i18n/{en,bn}.json` (`profile.hint.name`, `text.code`, `text.codes`), `.env.example`, the README files.

- [x] Red: TC-R1-104-45 to 47, and 42 (Q3, Q4, Q5)
- [x] Green
- [x] Red: TC-R1-104-48 to 51 (Q7)
- [x] Green, new pictures of the help page, item gate

Q1 and Q6 need no change. Q2 (the Bengali texts) is a later item. Q8: the owner accepts that the commit of 10
browser test cases is after the page code in Task 3.
