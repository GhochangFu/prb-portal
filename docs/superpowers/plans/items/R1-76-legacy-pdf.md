# R1-76 Application PDF in the Legacy Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A drive version that names the template `application_pdf_legacy` gets an application PDF
that is a copy of the legacy KP Constable 2024 form: A4, 2 pages, a tiled watermark, a Code 39
barcode on each page, a keyed checksum, `Page n of 2`, and all legacy fields from the application
row and the R1-61 profile snapshot. A drive version that does not name it gets the PDF of
`application_pdf_standard` version 1 with no change. This item takes over R1-74. It has no
encryption of the PDF (lead decision L3), no transaction box (R1-18), no list of railway stations
(R1-77) and no template editor (R1-30).

**Architecture:** The item has 6 parts.

- **`@prb/documents`, folder `src/legacy/` (new).** Pure functions with no log line:
  `codes.ts` (the legacy codes), `marks.ts` (watermark text, barcode text, checksum message,
  checksum), `code39.ts` (the bar list of a Code 39 text), `model.ts` (`legacyDocumentModelOf`:
  the document model of the legacy form from a `DraftView`).
- **`@prb/documents`, template.** A new library template `application_pdf_legacy` version `1`,
  kind `application_pdf` (`src/library/application-pdf-legacy.ts`). The template engine does not
  change: each value is escaped, the bars and the watermark tiles are lists of the model, and each
  variable look (bar width, strike, font size) is a class name from a fixed set. New names in
  `DOCUMENT_FIELDS.application_pdf`. `DocumentTemplate` gets the optional key `model`.
- **`@prb/documents`, settings and job.** `loadDocumentsConfig` reads the optional setting
  `APPLICATION_PDF_CHECKSUM_KEY`. `runApplicationPdf` selects the model maker from
  `template.model`. 6 new permanent error codes.
- **`@prb/drives`.** `APPLICATION_PDF_TEMPLATE_CODES` gets `application_pdf_legacy`. A new optional
  top-level key `formTitle` (`{ "en": "<1 to 200 code points>" }`). A file without the key keeps
  its canonical text and its hash. No file under `drives/` changes.
- **`apps/worker`.** The processor gives the key to the job. `.env.example` and `README.md` name
  the setting.
- **Tests with a real Chromium.** `apps/portal/e2e/pdf/legacy-render.spec.ts` and new readers in
  `apps/portal/e2e/pdf/pdf-read.ts`.

No migration. No new dependency. No change to `.github/workflows/ci.yml`, to an existing migration
or to an existing i18n key. No new i18n key (the labels of the legacy form are fixed English text
in the template, lead decision L10).

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, `node:crypto` (HMAC-SHA256), Kysely,
PostgreSQL 16, Zod, Vitest with V8 coverage, Testcontainers (PostgreSQL, SeaweedFS), Playwright,
`playwright-core` `1.65.1` and `pdfjs-dist` `6.5.438` (both are in the lockfile now).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §12.2 (rules 1, 2, 4, 5, 6),
§12.3, §14, §16, §17.1. Requirement: the lead brief `R1-76-brief.md` of 2026-12-17 (owner decision
of 2026-12-17). Test cases: `docs/superpowers/plans/items/R1-76-legacy-pdf.test-cases.md` (55
cases, TC-R1-76-01 to TC-R1-76-55). The row of a test case is the source of each test: its Given,
When and Then. The section "Test-case edits (old -> new)" of this plan wins where they differ.

**Branch:** `item/R1-76-legacy-pdf` from `main`, unless the lead agent gives another branch.

**Before each command:** `export PATH=/opt/node24/bin:$PATH`. Docker must work for the integration
tests.

**Commands of this plan:**

```
pnpm --filter @prb/documents test
pnpm --filter @prb/drives test
pnpm --filter worker test
pnpm --filter api test -- pdf-download
pnpm --filter @prb/repo-tests test
pnpm turbo run build --filter=portal
PLAYWRIGHT_CHROMIUM_PATH="$(command -v chromium)" pnpm --filter portal exec playwright test e2e/pdf/legacy-render.spec.ts --project=chromium
PLAYWRIGHT_CHROMIUM_PATH="$(command -v chromium)" pnpm --filter portal exec playwright test e2e/pdf/render.spec.ts --project=chromium
pnpm lint && pnpm typecheck && pnpm format:check
```

The Playwright project `chromium` of `apps/portal/playwright.config.ts` has `testDir: 'e2e'` and
ignores only `profile/**` and `account/**`. Thus it runs each spec of `e2e/pdf/`. The CI group
`e2e` runs it with `pnpm --filter portal test:e2e`. The config starts `next start`, so the portal
build must exist before the command.

---

## Lead decisions (source: the lead message of 2026-12-17)

| No. | Decision (short form)                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | New code `application_pdf_legacy` version 1. `application_pdf_standard` v1 stays byte-identical. The default code stays `application_pdf_standard`. No file under `drives/` changes; the tests use a test drive file.                             |
| L2  | The checksum is computed at each render (no column). HMAC-SHA256, upper-case hex. Key: `APPLICATION_PDF_CHECKSUM_KEY`, optional in the settings. No key and a legacy template: permanent error `checksum_key_missing`. The value is never logged. |
| L3  | No encryption in this item. Open question only. TC-R1-76-54 moves to the follow-up item.                                                                                                                                                          |
| L4  | Code 39 in our code, drawn as HTML bars from a model list with a fixed set of CSS classes. A text with a character that is not `0-9A-Z` is refused (`barcode_text_invalid`).                                                                      |
| L5  | Tiled watermark behind the content on each page. 2 explicit page blocks. An overflow rule for long values, with a test.                                                                                                                           |
| L6  | The drive category codes are the legacy codes. `ews` prints `Yes` or `Not Applicable`. Gender `T` prints `T` (open question). No service group field: `N`. No mapping: `legacy_code_missing`.                                                     |
| L7  | Print the free text `railwayStation` of the snapshot.                                                                                                                                                                                             |
| L8  | Form title and post: the planner decides (see "Planner decisions" P3 and P4).                                                                                                                                                                     |
| L9  | Fee 0: `Rs. 0.00` on each fee line, no transaction box.                                                                                                                                                                                           |
| L10 | English only. Fixed English labels in the template HTML. Bengali values print with the Bengali font.                                                                                                                                              |
| L11 | Each legacy field comes from the profile snapshot or the form values. A real gap prints an empty value and is in the list "Gaps".                                                                                                                 |

## Planner decisions

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **The model maker comes from the template.** `DocumentTemplate` gets `model?: 'standard' \| 'legacy'` (absent: `standard`). The job has no drive code and no template code in an `if`. `STANDARD_APPLICATION_PDF` does not get the key, so its object does not change.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P2  | **The engine does not change.** `DOCUMENT_FIELDS` is a list for each kind, not for each code, so the new names go into `APPLICATION_PDF_FIELDS`. The standard template uses none of them, and a missing value is an error only where a template uses it. A value that can be empty is `OPTIONAL_TEXT`. A part that is present or absent is a class name (`plain`, `struck`) or a list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P3  | **Form title: a new optional drive-file key `formTitle`.** Reason: it is the same small pattern as `templates` of R1-17 (1 key in `ROOT_KEYS`, 1 check function, 1 optional key of `DriveFacts`), and a file without it keeps its hash. Absent: `APPLICATION FORM FOR THE POST OF ` + the `en` drive name in upper case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P4  | **Post: the `en` label of the option of the form field `post_option`** (the standard post field, `STANDARD_FIELDS.post` of `@prb/eligibility`) when the field is visible and has a value. Else the `en` drive name. Reason: `wbp_cons_2024` and `kp_cons_2024` have no key `posts` and no field `post_option`, so the data has no "Constable" or "Lady Constable" for an application. For the test drive the post is `WBP Constable / Lady Constable 2024`. Open question OQ-10.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P5  | **Barcode sizes (as built, E13).** The bars are elements of whole CSS pixels: narrow `3px`, wide `8px`, quiet zone `30px` (10 narrow elements) at each side, in the box `.bc` (`width: 82mm`, height `9mm`, at the right) with `transform: scaleX(0.2375); transform-origin: right center`. The drawn sizes: narrow 0.19 mm, wide 0.50 mm (ratio 2.67), quiet zone 1.88 mm. A text of 25 characters is 80 mm wide or less. The spaces are white (`.bc .s { background: #fff; }`), so the barcode row covers the watermark. No check character. Reason: Chromium puts the edges of a box on whole CSS pixels, so a bar of `0.19mm` (0.72 px) became 0 px or 1 px wide (Task 10).                                                                                                                                                                                                                                                                                      |
| P6  | **Watermark.** 48 tiles (4 columns, 12 rows) for each page, colour `#e3e3e3` (as built, E14; the plan had `#d9d9d9`), `14pt`, weight 700. The layer is the first child of each page block, with `position: absolute; inset: 0; z-index: -1`, and the page block has `position: relative; z-index: 0`. Thus Chromium draws it before the content.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| P7  | **Page blocks.** `@page { size: A4; margin: 0; }`. Each page is a block of `210mm` x `296mm` with `overflow: hidden`. Playwright prints the format `A4` as 8.27 in x 11.69 in (296.93 mm), so a block of `297mm` gives a third page. Page 1 has `break-after: page`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| P8  | **Overflow rule.** Long values wrap (`overflow-wrap: anywhere`). The model sets 1 class for each page from the count of code points of the variable values of the page: `f0` (9.5 pt), `f1` (8.5 pt), `f2` (7 pt). Page 1: load up to 400 `f0`, up to 800 `f1`, else `f2`. Page 2 (as built in Task 7, E15): up to 1300 `f0`, up to 1800 `f1`, up to 3000 `f2`. On page 2 each declaration item counts as whole lines of 100 code points, and for the choice of the class the boards, the organisation and the NCO number count 2 times (narrow columns). A page 2 load of more than 3000 is the permanent error `legacy_layout_overflow`: no text is cut silently. The profile limits keep page 1 at 2000 or less. The columns of the education table are 22.5 %, 21 %, 36 % and 20.5 %. TC-R1-76-48 is the proof (`F4`). The plan had 900 and 1500 with no line rule: a real Chromium showed that the 5 texts of `constable2024_v2` (950 code points) fit at `f0`. |
| P9  | **The config object hides the key.** `checksumKey` is a property that is not enumerable. `JSON.stringify`, `util.inspect` and a spread do not show it. Read it only as `config.documents.checksumKey`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P10 | **A production key that starts with `fake-` is refused** (`NODE_ENV=production`, `ConfigError(['APPLICATION_PDF_CHECKSUM_KEY'])`). Open question OQ-9.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P11 | **The strike of the NOC item.** The item with the ID `e` of a default declaration set (`constable2024`, `constable2024_v2`, `si2024`, `si2024_v2`) is the No Objection Certificate item. It gets the class `struck` only when the form value `govt_employed` is `false`. A set `drive` (own texts) is never struck.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Global Constraints

Copied from the build plan. Each line applies to this item.

- A module never reads the tables of another module (spec §5.1). The item adds no SQL.
- No dynamic SQL from user input (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16). The item adds no
  endpoint. TC-R1-76-39 shows that the download route of R1-17 guards the new PDF.
- No secret in code, configuration files, tables, logs or test fixtures (spec §16). Each value of
  `APPLICATION_PDF_CHECKSUM_KEY` in the repository starts with `fake-`.
- Every data change writes to the audit log (spec §14). The only data change is the insert of
  `application_document`; TC-R1-76-32 shows the audit rows.
- Error responses show no technical detail (spec §16). An error of the new code holds a code and
  a field name, never a value.
- Test data is synthetic.
- Owner rules of the brief: never log a candidate value; no profile value in a log line, a span
  attribute or a span event; no change to `.github/workflows/ci.yml`, an existing migration or an
  existing i18n key.

## Review Focus

No line of the build plan Review Focus names R1-76. Line 4 ("forms and PDFs show Bengali text
correctly", test `renders Bengali name in PDF`) stays with R1-17 (TC-R1-17-90). That test must pass
with no change to its code (Task 10, step 6). TC-R1-76-50 is the Bengali check of the new layout.

## Gates of `docs/process/delivery.md` §3

- **Audit:** TC-R1-76-32 (1 `audit_event` `application.pdf_made`, 1 `audit_change` insert, the
  chain check) and TC-R1-76-37 (no value in an audit row). Task 8.
- **Permission:** TC-R1-76-39 (no login `401`, another candidate `404`). Task 9.
- **Docs:** `README.md`, `.env.example`, `packages/documents/README.md`. Tasks 4 and 11.
- **Coverage:** `packages/documents` 80 % of lines or more; `src/legacy/codes.ts`,
  `src/legacy/marks.ts` and `src/legacy/code39.ts` 95 % or more (Task 3, step 5).

## File structure

```
packages/documents/src/legacy/errors.ts            new  LegacyFormError
packages/documents/src/legacy/codes.ts             new  legacyCodeOf, ewsTextOf
packages/documents/src/legacy/marks.ts             new  watermarkOf, barcodeTextOf, checksumMessageOf, checksumOf
packages/documents/src/legacy/code39.ts            new  code39Bars
packages/documents/src/legacy/model.ts             new  legacyDocumentModelOf, LegacyApplicationDocumentModel
packages/documents/src/library/application-pdf-legacy.ts   new  LEGACY_APPLICATION_PDF
packages/documents/src/library/index.ts            LIBRARY, validateLibrary (the key model)
packages/documents/src/template/types.ts           DocumentTemplate.model
packages/documents/src/template/fields.ts          the new field names
packages/documents/src/model.ts                    export declarationText; sourceDigestOf type
packages/documents/src/html.ts                     the type of input.model
packages/documents/src/config.ts                   APPLICATION_PDF_CHECKSUM_KEY
packages/documents/src/jobs/errors.ts              5 codes, the map of LegacyFormError
packages/documents/src/jobs/pdf-job.ts             checksumKey, the model selection
packages/documents/src/index.ts                    exports
packages/documents/src/test-support/legacy-seed.ts new  K1, K2, FT1, T2, F1 to F4b, viewF1() ...
packages/documents/src/test-support/seed.ts        SeedOptions: driveFile, profile, values
packages/documents/src/test-support/index.ts       exports
packages/documents/test/legacy-marks.unit.test.ts  new  TC-01 to -06, -08 to -11
packages/documents/test/legacy-codes.unit.test.ts  new  TC-12 to -14
packages/documents/test/code39.unit.test.ts        new  TC-07
packages/documents/test/support/code39-decoder.ts  new  the test decoder (own table)
packages/documents/test/config.unit.test.ts        TC-15, -16
packages/documents/test/old-template-golden.unit.test.ts  new  TC-18
packages/documents/test/legacy-model.unit.test.ts  new  TC-21 to -26, -29, -30, -31 (model part)
packages/documents/test/legacy-template.unit.test.ts  new  TC-17, -19, -20, -27, -28
packages/documents/test/legacy-pdf-job.test.ts     new  TC-32 to -38
packages/documents/test/support/world.ts           CANDIDATE_VALUES
packages/documents/vitest.config.ts                the 95 % threshold of src/legacy
packages/documents/README.md                       the legacy template
packages/drives/src/limits.ts                      APPLICATION_PDF_TEMPLATE_CODES, formTitleLength
packages/drives/src/facts.ts                       ROOT_KEYS, checkFormTitle
packages/drives/src/types.ts                       DriveFacts.formTitle
packages/drives/test/form-title-loader.unit.test.ts  new  TC-31 (loader part), TC-17 (codes)
apps/worker/src/processors/documents.processor.ts  checksumKey
apps/worker/test/documents-config.test.ts          TC-15 (worker part)
apps/api/test/pdf-download.test.ts                 TC-39
apps/portal/e2e/pdf/pdf-read.ts                    pdfPageItems
apps/portal/e2e/pdf/code39-read.ts                 new  the bars of a page and the test decoder
apps/portal/e2e/pdf/legacy-render.spec.ts          new  TC-40 to -53
apps/portal/e2e/pdf/golden/old-a1-en.json, old-a10-bn.json  new  TC-52
packages/repo-tests/src/documents-source.test.ts   TC-55, TC-16 (scan)
.env.example, README.md, ROADMAP.md
```

## Test world (the names of the test-case file)

- `K1`, `K2`, `FT1`, `T2`, `L1`, `F1`, `F2`, `F3`, `F4`, `F4b`: as the table "Fixed values of the
  tests" of the test-case file, with the edits of this plan.
- The test drive file: `drives/wbp_cons_2024/v2.json` read in memory, with
  `templates = { "applicationPdf": "application_pdf_legacy" }` and `formTitle = { "en": FT1 }`,
  `driveCode` `drive_a`. The file on disk does not change.
- `H1`, `H2`, `H3`: literals. Make each 1 time with `openssl`, outside the product code:

  ```
  printf '%s' '50000001|RAJ KUMAR|06012002|9876500001|G|M' | openssl dgst -sha256 -hmac 'fake-application-pdf-checksum-key-0001' | awk '{print toupper($NF)}'
  printf '%s' 'TV26000001|PRIYA SEN|31071999|9876500002|C|F' | openssl dgst -sha256 -hmac 'fake-application-pdf-checksum-key-0001' | awk '{print toupper($NF)}'
  printf '%s' 'WC24000002|রাহুল মণ্ডল|15061995|9876610010|G|M' | openssl dgst -sha256 -hmac 'fake-application-pdf-checksum-key-0001' | awk '{print toupper($NF)}'
  ```

  Put the 3 results in `packages/documents/src/test-support/legacy-seed.ts` as `H1`, `H2`, `H3`.
  A test never calls `checksumOf` to get an expected value.

---

### Task 1: Golden values of the old template (pins)

These tests are pins. They pass on `main` by design, and they must pass after each later task. The
task has no product code. Tell the `test-reviewer` agent: the commit of this task is a pin commit,
not a `test(red)` commit.

**Files:**

- Create: `packages/documents/test/old-template-golden.unit.test.ts`
- Create: `apps/portal/e2e/pdf/golden/old-a1-en.json`, `apps/portal/e2e/pdf/golden/old-a10-bn.json`

**Interfaces (they exist on `main`; use them as they are):**

```ts
documentModelOf(view: DraftView, language: Lang): ApplicationDocumentModel
sourceDigestOf(input: { model; images: { photo: string; signature: string }; template: { code: string; version: number }; language: Lang }): string
applicationHtmlOf(input: { template: DocumentTemplate; language: Lang; model; images: { photo: Uint8Array; signature: Uint8Array } }): string
findTemplate(kind: TemplateKind, code: string, library?): DocumentTemplate | undefined
viewA1(): DraftView; viewA10(): DraftView; seedImages(): SeedImages   // @prb/documents/test-support
```

- [ ] **Step 1: Record the values on the branch before each code change.** Write a script in the
      scratch folder (do not commit it). It imports from `packages/documents/dist` after
      `pnpm --filter @prb/documents build` and prints:
  - `D_A1` = `sourceDigestOf({ model: documentModelOf(viewA1(), 'en'), images: { photo: <base64 SHA-256 of seedImages().photo.print>, signature: <base64 SHA-256 of seedImages().signature.print> }, template: { code: 'application_pdf_standard', version: 1 }, language: 'en' })`;
  - `D_A10` = the same for `viewA10()` and `'bn'`;
  - `S_A1`, `S_A10` = SHA-256 hex of `applicationHtmlOf` with the standard template, the print
    copies of `seedImages()` and the language `en` or `bn`;
  - `M_A1` = `JSON.stringify(documentModelOf(viewA1(), 'en'))`;
  - `T_OLD` = SHA-256 hex of `texts.en.html + '\n' + texts.en.css + '\n' + texts.bn.html + '\n' + texts.bn.css`.
- [ ] **Step 2: Write the unit pins** in `old-template-golden.unit.test.ts`:
  - `it('TC-R1-76-18 the old template gives the same digest, HTML and model: a failure here means each existing PDF is made again', ...)`:
    each of the 6 values is equal to its literal (`toBe`).
  - `it('TC-R1-76-18 the model of the old template has no legacy key', ...)`:
    `Object.keys(documentModelOf(viewA1(), 'en')).sort()` is exactly `['advertisement_no', 'application_no', 'declarations', 'drive_name', 'father_name', 'label', 'mother_name', 'name', 'place', 'sections', 'submitted_on']`.
- [ ] **Step 3: Record the e2e golden files.** Render `viewA1()` (`en`) and `viewA10()` (`bn`) with
      the helpers of `apps/portal/e2e/pdf/render.spec.ts` in a scratch spec (do not commit it).
      Write for each PDF a JSON file `{ "pageCount": n, "text": "<pdfText>", "images": [...pdfImages], "fonts": [<the font names without the 6-letter subset prefix, sorted>] }`.
      The files are JSON text, not PDF.
- [ ] **Step 4: Run.** `pnpm --filter @prb/documents test`. Expected: pass.
- [ ] **Step 5: Commit.** `test(pin): TC-R1-76-18, TC-R1-76-52 golden values of application_pdf_standard v1`.

### Task 2: The legacy codes and the security strings

**Files:**

- Create: `packages/documents/src/legacy/errors.ts`, `codes.ts`, `marks.ts`
- Create: `packages/documents/test/legacy-marks.unit.test.ts`, `legacy-codes.unit.test.ts`
- Create: `packages/documents/src/test-support/legacy-seed.ts` (only the constants `K1`, `K2`,
  `H1`, `H2`, `H3` in this task); export it from `src/test-support/index.ts`

**Interfaces:**

```ts
// legacy/errors.ts
export type LegacyFormErrorCode =
  | 'date_invalid'
  | 'page_invalid'
  | 'barcode_text_invalid'
  | 'checksum_input_invalid'
  | 'legacy_code_missing'
  | 'legacy_layout_overflow';
/** The message is the code. `field` is a field name, never a value. No `cause`. */
export class LegacyFormError extends Error {
  readonly code: LegacyFormErrorCode;
  readonly field: string;
  constructor(code: LegacyFormErrorCode, field: string);
}

// legacy/codes.ts
export type LegacyCodeKind = 'gender' | 'category' | 'serviceGroup';
/** gender: M, F, T. category: G, C, T, A, B, O, E. serviceGroup: N, E, H, C, V; undefined or null gives N. */
export function legacyCodeOf(kind: LegacyCodeKind, value: unknown): string;
/** 'Yes' for true; 'Not Applicable' for each other value. */
export function ewsTextOf(ews: unknown): 'Yes' | 'Not Applicable';

// legacy/marks.ts
export function watermarkOf(input: {
  name: string;
  category: string;
  dateOfBirth: string;
  serviceGroup: string;
}): string;
export function barcodeTextOf(input: {
  applicationNo: string;
  gender: string;
  category: string;
  dateOfBirth: string;
  page: number;
}): string;
export function checksumMessageOf(input: {
  applicationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  category: string;
  gender: string;
}): string;
export function checksumOf(key: string, message: string): string;
```

**Rules (exact):**

- A date is valid only when it matches `^(\d{4})-(\d{2})-(\d{2})$`. Else
  `LegacyFormError('date_invalid', 'dateOfBirth')`. `YYMMDD` = characters 2-3, 5-6, 8-9.
  `ddMMyyyy` = day, month, year.
- `watermarkOf`: the letters of the name are the code points that match `/\p{L}/u`. First letter +
  category + `YYMMDD` + service group + last letter. A letter `a`-`z` goes to upper case; no other
  change and no normalization. No letter: first `N`, last `A`.
- `barcodeTextOf`: `applicationNo` must match `^[0-9A-Z]+$`; `gender` and `category` must match
  `^[A-Z]$`; else `LegacyFormError('barcode_text_invalid', <'applicationNo' | 'gender' | 'category'>)`.
  `page` 1 gives `A`, 2 gives `B`, else `LegacyFormError('page_invalid', 'page')`. The function
  never changes the case and never removes a character.
- `checksumMessageOf`: `ApplicationNo|Name|DOB(ddMMyyyy)|Mobile|Category|Gender`. From the name,
  remove each of the 19 characters ``; \ / : * ? " < > | & ' % ` ~ ^ _ ( )`` and nothing else (no
  trim). An empty result is `NA`. Mobile `''` is `0000000000`; a mobile that does not match
  `^[0-9]{10}$` is `LegacyFormError('checksum_input_invalid', 'mobile')`. An `applicationNo`,
  `category` or `gender` that is empty or has a `|` is `checksum_input_invalid` with its field name.
- `checksumOf`: `createHmac('sha256', key).update(message, 'utf8').digest('hex').toUpperCase()`.
- `legacyCodeOf`: a value that is not in the list of its kind is
  `LegacyFormError('legacy_code_missing', kind)`. No case change (`m` is refused).

- [ ] **Step 1: Write the failing tests.** `legacy-marks.unit.test.ts`:
  - `it('TC-R1-76-01 the watermark of the brief example', ...)`: exactly `RG020106NR`.
  - `it('TC-R1-76-02 the watermark takes the first and the last letter, also Bengali', ...)`: the
    7 inputs give `PC990731HN`, `RG020106NR`, `RG020106NR`, `AT010509VA`, `SO981020EN`,
    `রG950615Nল`, `রC960304Cম`. For the 2 Bengali results:
    `Buffer.from(result, 'utf8')` has the bytes of the letter of the input name.
  - `it('TC-R1-76-03 the date part has 6 digits and a bad date is refused with no value', ...)`:
    `RG000229NR`, `RG991231NR`, `RG000101NR`, `RG091001NR`; name `''` and name `()` with
    `2002-01-06` give `NG020106NA`; `06/01/2002` and `''` throw `date_invalid`, field
    `dateOfBirth`; `message`, `String(error)` and `stack` have no `2002` and no `06/01`.
  - `it('TC-R1-76-04 the barcode text of the brief example', ...)`: `50000001MG020106A`,
    `50000001MG020106B`; `page: 0` and `page: 3` throw `page_invalid`.
  - `it('TC-R1-76-05 the barcode text of a new application number', ...)`: the 4 texts of the row;
    each matches `^[0-9A-Z]+$`; `ABCDEFG241000000TE000229A` has 25 characters.
  - `it('TC-R1-76-06 a character outside Code 39 is refused, not cleaned', ...)`: the 7
    `applicationNo` values, gender `m` and category `''` throw `barcode_text_invalid` with the
    field name; `message`, `String(error)`, `stack` have no `tv26` and no `TV26`.
  - `it('TC-R1-76-08 the checksum message', ...)`: the 2 exact messages of the row.
  - `it('TC-R1-76-09 the name part of the checksum message', ...)`: the 7 names give `AB`,
    `OBRIEN JR  SON`, `SK. RAHAMAN-ROY`, `রাহুল মণ্ডল` (bytes equal), `র‍্যাব` (bytes equal, with
    U+200D), `NA`, `NA`; each message has exactly 5 `|`.
  - `it('TC-R1-76-10 the date and the mobile of the checksum message', ...)`: `29022000`,
    `31121999`, `01012000`; mobile `''` gives `0000000000`; the 4 bad mobiles throw
    `checksum_input_invalid`, field `mobile`, with no part of the value in the error.
  - `it('TC-R1-76-11 the checksum is HMAC-SHA256 in upper-case hex', ...)`: `H1` 2 times, `H2`,
    `H3`; `K2` gives a value that is not `H1`; each of the 6 changed parts gives a value that is
    not `H1`; each value matches `^[0-9A-F]{64}$`.

  `legacy-codes.unit.test.ts`:
  - `it('TC-R1-76-12 the gender code', ...)`: `M`, `F`, `T` give the same code; `X`, `''`, `m`,
    `null` throw `legacy_code_missing`, field `gender`; the error holds no value.
  - `it('TC-R1-76-13 the category code and the EWS text', ...)`: `G C T A B O E` give the same
    code; `Z` and `''` throw with the field `category`; `ewsTextOf(true)` is `Yes`,
    `ewsTextOf(false)` and `ewsTextOf(undefined)` are `Not Applicable`;
    `watermarkOf` with category `G` is the same for `ews` true and false (the function has no
    `ews` input).
  - `it('TC-R1-76-14 the service group code', ...)`: `N E H C V` give the same code; `undefined`
    and `null` give `N`; `Q` throws with the field `serviceGroup`.

- [ ] **Step 2: Run.** `pnpm --filter @prb/documents test`. Expected failure: the modules
      `../src/legacy/marks.js` and `../src/legacy/codes.js` do not exist.
- [ ] **Step 3: Commit.** `test(red): TC-R1-76-01 to TC-R1-76-06, TC-R1-76-08 to TC-R1-76-14`.
- [ ] **Step 4: Write the code** with the signatures and the rules above. No import of a logger.
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`. Expected: pass.
- [ ] **Step 6: Commit.** `feat(documents): legacy codes, watermark, barcode text and checksum (R1-76)`.

### Task 3: The Code 39 bar list

**Files:**

- Create: `packages/documents/src/legacy/code39.ts`
- Create: `packages/documents/test/support/code39-decoder.ts`, `packages/documents/test/code39.unit.test.ts`
- Modify: `packages/documents/vitest.config.ts`

**Interfaces:**

```ts
/** The fixed class names of a bar list. */
export type Code39Class = 'b n' | 'b w' | 's n' | 's w' | 's q';
/**
 * The elements of `*text*`: 's q' (quiet zone), then for each character 5 bars and 4 spaces
 * ('b n', 'b w', 's n', 's w'), 1 's n' between 2 characters, then 's q'.
 * Throws LegacyFormError('barcode_text_invalid', 'barcode') when text does not match ^[0-9A-Z]+$.
 */
export function code39Bars(text: string): { cls: Code39Class }[];
```

The product table has 37 entries: `0`-`9`, `A`-`Z` and `*`. Each entry is 9 letters (`n` narrow,
`w` wide) in the order bar, space, bar, space, bar, space, bar, space, bar, with exactly 3 `w`:

```
0 nnnwwnwnn  1 wnnwnnnnw  2 nnwwnnnnw  3 wnwwnnnnn  4 nnnwwnnnw  5 wnnwwnnnn  6 nnwwwnnnn
7 nnnwnnwnw  8 wnnwnnwnn  9 nnwwnnwnn  A wnnnnwnnw  B nnwnnwnnw  C wnwnnwnnn  D nnnnwwnnw
E wnnnwwnnn  F nnwnwwnnn  G nnnnnwwnw  H wnnnnwwnn  I nnwnnwwnn  J nnnnwwwnn  K wnnnnnnww
L nnwnnnnww  M wnwnnnnwn  N nnnnwnnww  O wnnnwnnwn  P nnwnwnnwn  Q nnnnnnwww  R wnnnnnwwn
S nnwnnnwwn  T nnnnwnwwn  U wwnnnnnnw  V nwwnnnnnw  W wwwnnnnnn  X nwnnwnnnw  Y wwnnwnnnn
Z nwwnwnnnn  * nwnnwnwnn
```

Check each entry against a public Code 39 reference (ISO/IEC 16388) before the commit.

- [ ] **Step 1: Write the test decoder** `test/support/code39-decoder.ts`:
      `decodeCode39(classes: readonly string[]): { text: string; quietStart: number; quietEnd: number }`.
      It has its own table of the 43 characters and `*`, typed from the reference and not copied
      from the product file. `quietStart` and `quietEnd` are counts of narrow elements (`s q` is
      10). It throws on a pattern that is not in its table.
- [ ] **Step 2: Write the failing tests** in `code39.unit.test.ts`:
  - `it('TC-R1-76-07 the bar list decodes to the text with the start and stop character', ...)`:
    `decodeCode39(code39Bars('TV26000001FC990731A').map((bar) => bar.cls)).text` is
    `*TV26000001FC990731A*`; for `50000001MG020106A` it is `*50000001MG020106A*`; `quietStart`
    and `quietEnd` are 10 or more; each `cls` is one of the 5 fixed values; the count of the
    elements of `TV26000001FC990731A` is `2 + 21 * 9 + 20` (211).
  - `it('TC-R1-76-07 each pattern has 3 wide elements and no 2 patterns are equal', ...)`: over
    `code39Bars` of each single character `0`-`9`, `A`-`Z`.
  - `it('TC-R1-76-07 the ratio of the wide to the narrow element is 2.5 to 3.0', ...)`: read
    `LEGACY_APPLICATION_PDF.texts.en.css` (Task 7 makes it; write this test now and keep it in
    the file `legacy-template.unit.test.ts` of Task 7 if the import does not exist yet): the
    widths of `.bc .n` and `.bc .w` are `3px` and `8px`, and with `scaleX(0.2375)` they are drawn
    0.19 mm and 0.50 mm (as built, E13).
  - `it('TC-R1-76-06 the bar list refuses a text outside 0-9 and A-Z', ...)`: `''`, `a`, `A-B`,
    `A*B`, `২` throw `barcode_text_invalid`; the error has no part of the text.
- [ ] **Step 3: Run.** Expected failure: `../src/legacy/code39.js` does not exist.
- [ ] **Step 4: Commit.** `test(red): TC-R1-76-07 Code 39 bar list`.
- [ ] **Step 5: Write `code39.ts`.** Then add to `coverage.thresholds` of
      `packages/documents/vitest.config.ts` the glob entry `'src/legacy/{codes,marks,code39}.ts': { lines: 95 }`.
      Read `packages/repo-tests/src/coverage-thresholds.test.ts` first and keep its rules.
- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`. Expected: pass, with the 3 files at
      95 % of lines or more.
- [ ] **Step 7: Commit.** `feat(documents): Code 39 bar list for the legacy barcode (R1-76)`.

### Task 4: The setting `APPLICATION_PDF_CHECKSUM_KEY`

**Files:**

- Modify: `packages/documents/src/config.ts`, `packages/documents/test/config.unit.test.ts`
- Modify: `apps/worker/src/processors/documents.processor.ts`, `apps/worker/test/documents-config.test.ts`
- Modify: `.env.example`, `README.md` (the table of `PDF_CHROMIUM_PATH`, near line 2319)

**Interfaces:**

```ts
export interface DocumentsConfig {
  chromiumPath: string | undefined;
  renderTimeoutMs: number;
  /** APPLICATION_PDF_CHECKSUM_KEY: 32 to 256 characters. undefined: not set. Not enumerable. */
  readonly checksumKey: string | undefined;
}
export function loadDocumentsConfig(env: NodeJS.ProcessEnv): DocumentsConfig; // signature unchanged
```

**Rules:** Not set or `''`: `checksumKey` is `undefined` (lead decision L2). A length of less than
32 or more than 256: `ConfigError(['APPLICATION_PDF_CHECKSUM_KEY'])`. `NODE_ENV === 'production'`
and a key that starts with `fake-`: the same error (P10). The object gets the key with
`Object.defineProperty(config, 'checksumKey', { value, enumerable: false, writable: false })` (P9).

- [ ] **Step 1: Write the failing tests** in `config.unit.test.ts`:
  - `it('TC-R1-76-15 the checksum key is optional and has a length of 32 to 256', ...)`: not set
    and `''` load with `checksumKey === undefined`; 32 characters (`'fake-' + 'a'.repeat(27)`) and
    256 characters load and `config.checksumKey` is the value; 31 characters
    (`fake-secretvalue-mustnotshow-01`, E17) and 257 characters throw `ConfigError` with `variables`
    exactly `['APPLICATION_PDF_CHECKSUM_KEY']`; a bad key with `PDF_RENDER_TIMEOUT_MS: 'abc'`
    gives both names; `message`, `String(error)`, `stack` and `JSON.stringify(error)` have no
    `fake-secretvalue` and no `mustnotshow`.
  - `it('TC-R1-76-15 the config object does not show the key', ...)`: with `K1`:
    `JSON.stringify(config)`, `util.inspect(config)` and `JSON.stringify({ ...config })` have no
    `fake-application-pdf`; `Object.keys(config)` is `['chromiumPath', 'renderTimeoutMs']`.
  - `it('TC-R1-76-16 a production worker refuses a key that starts with fake-', ...)`:
    `loadDocumentsConfig({ NODE_ENV: 'production', APPLICATION_PDF_CHECKSUM_KEY: K1 })` throws
    `ConfigError(['APPLICATION_PDF_CHECKSUM_KEY'])`; with `NODE_ENV: 'test'` it loads.

  In `apps/worker/test/documents-config.test.ts`:
  - `it('TC-R1-76-15 the worker gives the checksum key of the settings to the PDF job', ...)`:
    `loadWorkerConfig(env({ APPLICATION_PDF_CHECKSUM_KEY: K1 })).documents.checksumKey` is `K1`;
    the processor calls `runApplicationPdf` with `deps.checksumKey === K1` (use the mock pattern
    of the existing processor tests of `apps/worker/test`); `JSON.stringify` of the worker config
    has no `fake-application-pdf`.

- [ ] **Step 2: Run.** `pnpm --filter @prb/documents test` and `pnpm --filter worker test`.
      Expected failure: `checksumKey` is `undefined` for a valid key; a short key does not throw.
- [ ] **Step 3: Commit.** `test(red): TC-R1-76-15, TC-R1-76-16 the checksum key setting`.
- [ ] **Step 4: Write the code.** In `config.ts` add to the schema
      `APPLICATION_PDF_CHECKSUM_KEY: z.preprocess(empty, z.string().min(32).max(256).optional())`
      and the production rule. In `documents.processor.ts` (line 57) change the first argument of
      `runApplicationPdf` to `{ centralDatabaseUrl, store, renderer, logger, checksumKey: config.documents.checksumKey }`.
      `PdfJobDeps.checksumKey` is added in Task 8; for this task add only the optional key
      `checksumKey?: string | undefined` to `PdfJobDeps` (the job does not read it yet).
- [ ] **Step 5: Docs.** `.env.example`, after `# PDF_RENDER_TIMEOUT_MS=30000`:

  ```
  # APPLICATION_PDF_CHECKSUM_KEY: the key of the checksum on a legacy-layout application PDF
  # (R1-76). 32 to 256 characters. Not set: a drive with the template application_pdf_legacy gets
  # no PDF (error checksum_key_missing). The real key is in the secret manager.
  # APPLICATION_PDF_CHECKSUM_KEY=fake-dev-application-pdf-checksum-key
  ```

  `README.md`: 1 new row in the table of the PDF settings (`APPLICATION_PDF_CHECKSUM_KEY`,
  default "not set", values "32 to 256 characters; a secret; in production from the secret
  manager; a value that starts with `fake-` stops a production worker; a change of the key gives
  each new PDF a new checksum and does not change a stored PDF"). No key value in the README.
  Read `packages/repo-tests/src/env-example.test.ts` and keep its rules.

- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter worker test`,
      `pnpm --filter @prb/repo-tests test`. Expected: pass.
- [ ] **Step 7: Commit.** `feat(documents): setting APPLICATION_PDF_CHECKSUM_KEY (R1-76)`.

### Task 5: `@prb/drives`: the template code and the key `formTitle`

**Files:**

- Modify: `packages/drives/src/limits.ts`, `packages/drives/src/facts.ts`, `packages/drives/src/types.ts`
- Create: `packages/drives/test/form-title-loader.unit.test.ts`

**Interfaces:**

```ts
// limits.ts
DRIVE_LIMITS.formTitleLength = 200
export const APPLICATION_PDF_TEMPLATE_CODES = ['application_pdf_standard', 'application_pdf_legacy'] as const;
export const DEFAULT_APPLICATION_PDF_TEMPLATE = 'application_pdf_standard'; // unchanged
// types.ts, in DriveFacts
/** R1-76: the title of the legacy application form. Absent: the file has no `formTitle`. */
formTitle?: { en: string };
// facts.ts
/** `null` when the key is absent, `undefined` when it has an error. */
function checkFormTitle(root: JsonObject, errors: ErrorList): { en: string } | null | undefined;
```

**Rules:** `'formTitle'` goes into `ROOT_KEYS` after `'templates'`. The value must be an object
(else `invalid_value` at `formTitle`). The only key is `en` (`checkKeys`; another key gives
`unknown_key` at `formTitle.<key>`). `en` is required (`missing` at `formTitle.en`). `en` must be
a string that is not empty and is equal to its trim (else `invalid_value` at `formTitle.en`).
More than 200 code points (`codePoints`) or more than 400 UTF-16 units: `too_long` at
`formTitle.en` with `{ max: 200 }`. `checkFacts` sets `facts.formTitle` only when the result is
an object, as it does for `templates`.

- [ ] **Step 1: Write the failing tests** in `form-title-loader.unit.test.ts` (copy the helpers
      `loadWith`, `errorsOf`, `fixtureText` of `templates-loader.unit.test.ts`):
  - `it('TC-R1-76-31 a file with no key formTitle loads and keeps its hash', ...)`: the fixture
    hash is the text of `minimal.sha256`; `drives/wbp_cons_2024/v1.json` has the hash
    `4378fcb9bb43e52a2fade97fc0b680aadb20920c32aff46f762bc423fb92e889`; for each file
    `drives/*/v*.json` the content hash is equal to the `contentHash` of its report file
    (`v<n>.report.json`); `'formTitle' in facts` is `false`.
  - `it('TC-R1-76-31 formTitle.en is the title of the legacy form', ...)`: `{ en: FT1 }` loads,
    `facts.formTitle` is `{ en: FT1 }`, and the canonical text has `"formTitle":{"en":"..."}`.
  - `it('TC-R1-76-31 the limits and the wrong forms of formTitle', ...)`: 200 code points load;
    201 give `[{ path: 'formTitle.en', code: 'too_long' }]`; `''` gives `invalid_value` at
    `formTitle.en`; `' X '` gives `invalid_value`; `{ en: FT1, bn: 'x' }` gives `unknown_key` at
    `formTitle.bn`; `{}` gives `missing` at `formTitle.en`; `'x'`, `[]`, `null` give
    `invalid_value` at `formTitle`.
  - `it('TC-R1-76-17 templates.applicationPdf can name application_pdf_legacy', ...)`:
    `APPLICATION_PDF_TEMPLATE_CODES` is exactly `['application_pdf_standard', 'application_pdf_legacy']`;
    `DEFAULT_APPLICATION_PDF_TEMPLATE` is `application_pdf_standard`; a file with
    `templates: { applicationPdf: 'application_pdf_legacy' }` loads.
- [ ] **Step 2: Run.** `pnpm --filter @prb/drives test`. Expected failure: `formTitle` gives
      `unknown_key`; `application_pdf_legacy` gives `unknown_template`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-76-31 (loader), TC-R1-76-17 (template codes)`.
- [ ] **Step 4: Write the code.** Then run `pnpm --filter @prb/drives test:browser` if a local
      browser exists, and `pnpm --filter @prb/repo-tests test` (`drives-unchanged.test.ts`,
      `drives-browser.test.ts`). If the README has a list of the drive-file keys, add `formTitle`
      next to `templates`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/drives test`. Expected: pass.
- [ ] **Step 6: Commit.** `feat(drives): template code application_pdf_legacy and the key formTitle (R1-76)`.

### Task 6: The document model of the legacy form

**Files:**

- Create: `packages/documents/src/legacy/model.ts`
- Modify: `packages/documents/src/model.ts` (add `export` to the function `declarationText`; no
  other change), `packages/documents/src/test-support/legacy-seed.ts`,
  `packages/documents/src/test-support/index.ts`, `packages/documents/src/index.ts`
- Create: `packages/documents/test/legacy-model.unit.test.ts`

**Interfaces:**

```ts
// legacy/model.ts
export interface LegacyModelOptions {
  /** `facts.formTitle?.en` of the drive version. */
  formTitle: string | undefined;
  /** APPLICATION_PDF_CHECKSUM_KEY. */
  checksumKey: string;
}
export const WATERMARK_TILES = 48;
export interface LegacyApplicationDocumentModel {
  label: Record<string, string>; // { title: labelsOf('en').title }
  application_no: string;
  name: string;
  father_name: string;
  mother_name: string;
  place: string;
  form_title: string;
  post: string;
  checksum: string;
  gender_text: string;
  category_text: string;
  ews_text: string;
  date_of_birth: string;
  marital_status: string;
  husband_name: string;
  service_text: string;
  service_years: string;
  service_months: string;
  service_days: string;
  msp_text: string;
  msp_area: string;
  msp_discipline: string;
  msp_from: string;
  msp_to: string;
  mobile: string;
  email: string;
  class_x_pass: string;
  exempted_text: string;
  nco_registration_no: string;
  languages_text: string;
  community: string;
  religion: string;
  employed_text: string;
  organisation: string;
  criminal_text: string;
  fee_application: string;
  fee_bank: string;
  fee_processing: string;
  fee_total: string;
  submitted_at: string;
  fit_page_1: 'f0' | 'f1' | 'f2';
  fit_page_2: 'f0' | 'f1' | 'f2';
  watermark_tiles: { text: string }[]; // WATERMARK_TILES items, all the watermark text
  barcode_page_1: { cls: string }[];
  barcode_page_2: { cls: string }[];
  addresses: {
    title: string;
    line: string;
    post_office: string;
    police_station: string;
    district: string;
    pin: string;
    state: string;
    railway_station: string;
  }[]; // 2 items
  education_rows: { examination: string; year: string; board: string; marks: string }[]; // 4 items
  legacy_declarations: { number: string; text: string; mark: 'plain' | 'struck' }[];
}
/** Throws Error('view_not_submitted') and LegacyFormError. It never logs. Always English. */
export function legacyDocumentModelOf(
  view: DraftView,
  options: LegacyModelOptions,
): LegacyApplicationDocumentModel;
/** `72.00 / A`, `72.50 / `, ` / B+`, `/`. */
export function marksTextOf(marks: number | null, grade: string | null): string;
/** `dd Mon yyyy HH:mm:ss` in Asia/Kolkata (UTC + 5 h 30 min), Latin digits, English month. */
export function legacyDateTimeOf(instant: string | Date): string;

// test-support/legacy-seed.ts
export const FT1: string;
export const T2: Date;
export interface LegacyCandidate {
  applicationNo: string;
  profile: DraftProfile;
  values: Record<string, unknown>;
  place: string;
  submittedAt: Date;
  language: 'en' | 'bn';
  paymentState: 'not_required' | 'pending' | 'paid';
}
export const F1: LegacyCandidate;
export const F2: LegacyCandidate;
export const F3: LegacyCandidate;
export const F4: LegacyCandidate;
export const F4B: LegacyCandidate;
/** drives/wbp_cons_2024/v2.json in memory with templates.applicationPdf and formTitle FT1. */
export function legacyDriveEdit(config: Record<string, unknown>): void;
/** buildDraftView of the candidate on the test drive file (the pattern of viewOf of seed.ts). */
export function legacyView(candidate: LegacyCandidate): DraftView;
```

**Value rules (exact).** `value(id)` is `view.values[id]` when `view.visibleFields` has `id`, else
`undefined`. `option(id)` is the `en` label of the option of the field `id` whose code is
`value(id)`; `''` for no value; the value as text when the field has no such option.
`yesNo(id)` is `Yes` for `true`, `No` for `false`, `''` for each other value.
`date(text)` is `dd/mm/yyyy` of a `YYYY-MM-DD` text, `''` for no value.

| Model key                                         | Source                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `application_no`, `name`, `place`                 | `view.applicationNo`, `view.applicant.name`, `view.place`                                                                                                                                                                                                                  |
| `father_name`, `mother_name`                      | `view.applicant.fatherName ?? ''`, `view.applicant.motherName ?? ''`                                                                                                                                                                                                       |
| `form_title`                                      | `options.formTitle`, else `'APPLICATION FORM FOR THE POST OF ' + view.names.en.toUpperCase()`                                                                                                                                                                              |
| `post`                                            | `option('post_option')`, else `view.names.en` (P4)                                                                                                                                                                                                                         |
| codes                                             | `gender = legacyCodeOf('gender', value('gender'))`, `category = legacyCodeOf('category', value('category'))`, `serviceGroup = legacyCodeOf('serviceGroup', value('service_group'))`                                                                                        |
| `watermark_tiles`                                 | 48 items of `watermarkOf({ name, category, dateOfBirth: view.profile.personal.dateOfBirth, serviceGroup })`                                                                                                                                                                |
| `barcode_page_1`, `barcode_page_2`                | `code39Bars(barcodeTextOf({ applicationNo, gender, category, dateOfBirth, page }))` for page 1 and 2                                                                                                                                                                       |
| `checksum`                                        | `checksumOf(options.checksumKey, checksumMessageOf({ applicationNo, name, dateOfBirth, mobile: view.profile.contact.mobile, category, gender }))`                                                                                                                          |
| `gender_text`, `category_text`                    | `option('gender')`, `option('category')`                                                                                                                                                                                                                                   |
| `ews_text`                                        | `ewsTextOf(value('ews'))`                                                                                                                                                                                                                                                  |
| `date_of_birth`                                   | `date(view.profile.personal.dateOfBirth)`                                                                                                                                                                                                                                  |
| `marital_status`                                  | `unmarried` gives `Un-Married`, `married` gives `Married`, `null` gives `''`, another code prints as stored                                                                                                                                                                |
| `husband_name`                                    | `view.profile.personal.husbandName ?? ''`                                                                                                                                                                                                                                  |
| `service_text`                                    | `option('service_group')`                                                                                                                                                                                                                                                  |
| `service_years`, `service_months`, `service_days` | the number values `service_years`, `service_months`, `service_days` as 2 digits (`padStart(2, '0')`); `00` for no value                                                                                                                                                    |
| `msp_text`, `msp_area`, `msp_discipline`          | `yesNo('msp')`, `option('msp_area')`, `option('msp_discipline')`                                                                                                                                                                                                           |
| `msp_from`, `msp_to`                              | `date(value('msp_from'))`, `date(value('msp_to'))`                                                                                                                                                                                                                         |
| `mobile`, `email`                                 | `view.profile.contact.mobile`, `view.profile.contact.email`                                                                                                                                                                                                                |
| `addresses[0]` (title `Complete Mailing Address`) | `address.communication` when it is not null and `communicationSameAsPermanent` is not `true`; else `address.permanent`                                                                                                                                                     |
| `addresses[1]` (title `Permanent Address`)        | `address.permanent`. Parts: `line`, `postOffice`, `policeStation?.nameEn ?? policeStationName ?? ''`, `district?.nameEn ?? districtName ?? ''`, `pinCode`, `state.nameEn`, `railwayStation`. A null `view.profile.address` gives 2 items with the title and empty parts.   |
| `class_x_pass`                                    | `Yes` when the profile has a row of the level `madhyamik` or `value('class_x_year')` is a number; else `''`                                                                                                                                                                |
| `education_rows`                                  | 4 rows in this order: `Madhyamik (Class X)` (`madhyamik`, year field `class_x_year`), `Higher Secondary (10+2)` (`higher_secondary`, `hs_year`), `Graduation` (`graduation`, `graduation_year`), `Post Graduation` (`post_graduation`, no field)                           |
| a row of `education_rows`                         | The first profile row of the level: `year` as 4 digits, `board`, `marksTextOf(marks, grade)`. No profile row: `year` from the form field or `''`, `board` `''`, `marks` `/`.                                                                                               |
| `marksTextOf`                                     | marks with `toFixed(2)` or `''`, then `/`, then the grade or `''`. Both empty: exactly `/`.                                                                                                                                                                                |
| `exempted_text`, `nco_registration_no`            | `yesNo('nco')`, the text value `nco_registration_no` or `''`                                                                                                                                                                                                               |
| `languages_text`                                  | the `en` texts `profile.language.<code>` of the profile languages with the ability `read_write_speak`, joined with `, `                                                                                                                                                    |
| `community`, `religion`                           | the `en` text `profile.community.<code>`; the `en` text `profile.religion.<code>`; for `other` the text `religionOther` when it is not empty. `null` or a code that is not in the list of 3 or 8 codes gives `''`. Use a fixed map of code to `MessageKey` (no built key). |
| `employed_text`, `organisation`, `criminal_text`  | `yesNo('govt_employed')`, the text value `govt_organisation` or `''`, `yesNo('criminal_case')`                                                                                                                                                                             |
| fees                                              | `view.paymentState === 'not_required'`: each of the 4 is `Rs. 0.00`. Else, `view.fee` not null: `fee_application` and `fee_total` are `'Rs. ' + (onlinePaise / 100).toFixed(2)`, the other 2 are `''`. Else each is `''`.                                                  |
| `submitted_at`                                    | `legacyDateTimeOf(view.submittedAt)`                                                                                                                                                                                                                                       |
| `legacy_declarations`                             | for each item of `view.declaration.items` with a text (`declarationText('en', view.declaration, item, view.values)` of `model.ts`): `number` `(i)`, `(ii)`, ... (a fixed list of 20 lower-case Roman numbers), `text`, `mark` by P11                                       |
| `fit_page_1`                                      | load = code points of `name`, `father_name`, `mother_name`, `husband_name`, `email`, `post` and each part of the 2 addresses; P8                                                                                                                                           |
| `fit_page_2`                                      | load = code points of each `board`, `organisation`, `nco_registration_no`, `place`, `name` and each declaration text; P8; more than 3000 throws `LegacyFormError('legacy_layout_overflow', 'page2')`                                                                       |

The view must be a submitted view (the same check as `documentModelOf`); else
`Error('view_not_submitted')`.

- [ ] **Step 1: Write the fixtures** in `legacy-seed.ts`: `F1` to `F4B` with the values of the
      test-case file (rows "Candidate `F1`" to "Candidate `F4`" and "Addresses of `F1`"). The
      profile values use the profile codes (`gender: 'female'`, `category: 'SC'`); the form
      values use the drive codes (`service_group: 'H'`, `msp_area: 'national'`, ...). `legacyView`
      uses `profileFormValues` and `buildDraftView` as `viewOf` of `seed.ts` does, with the drive
      file of `legacyDriveEdit`, `window: 'closed'` and `submitted: { applicationNo, submittedAt, place, paymentState }`.
- [ ] **Step 2: Write the failing tests** in `legacy-model.unit.test.ts`. Each test makes
      `legacyDocumentModelOf(legacyView(F), { formTitle: FT1, checksumKey: K1 })`.
  - `it('TC-R1-76-21 the values of page 1', ...)`: the exact values of the row, with these edits:
    `post` is `WBP Constable / Lady Constable 2024`; the watermark is
    `model.watermark_tiles` with 48 items, each `PC990731HN`; the barcode is
    `decodeCode39(model.barcode_page_1.map((bar) => bar.cls)).text` = `*TV26000001FC990731A*`;
    `checksum` is `H2`.
  - `it('TC-R1-76-22 the values of page 2', ...)`: the exact values of the row; the 4
    `education_rows`; `languages_text` `Bengali`; `community` `Rajbansi`; `religion` `Hinduism`;
    `submitted_at` `10 Mar 2026 12:00:00`; barcode page 2 decodes to `*TV26000001FC990731B*`;
    `legacy_declarations` has 5 items with the numbers `(i)` to `(v)` and the `en` texts of
    `declaration.constable2024_v2.a`, `.b`, `.c`, `.d.no`, `.e`.
  - `it('TC-R1-76-23 a missing optional value is an empty text', ...)`: `F2`, each value of the
    row; `JSON.stringify(model)` has no `Not given`, no `null` and no `undefined`.
  - `it('TC-R1-76-24 the marks text', ...)`: the 9 pairs of the row with `marksTextOf`; the year
    `2015` prints as `2015`.
  - `it('TC-R1-76-25 the service texts have 2 digits', ...)`: the 5 cases of the row.
  - `it('TC-R1-76-26 the dates of the legacy form', ...)`: the 4 submit times with
    `legacyDateTimeOf`; `date_of_birth` `31/07/1999`; `msp_from` `01/02/2021`; `msp_to`
    `30/11/2023`; the model of `{ ...F1, language: 'bn' }` is deep-equal to the model of `F1`.
  - `it('TC-R1-76-29 the 2 address boxes and the railway station', ...)`: the values of the row
    (the 3 cases).
  - `it('TC-R1-76-30 the marital status and the husband name', ...)`: `F1`, `F3` (watermark
    `MC990731HS`) and `F1` with the 4 keys of R1-61 as `null`.
  - `it('TC-R1-76-31 the form title of the model', ...)`: `formTitle: FT1` gives `FT1`;
    `formTitle: undefined` gives `APPLICATION FORM FOR THE POST OF WBP CONSTABLE / LADY CONSTABLE 2024`.
  - `it('TC-R1-76-27 the fee texts', ...)`: `not_required` gives 4 times `Rs. 0.00`; a view copy
    with `paymentState: 'pending', fee: null` gives 4 times `''`; with
    `paymentState: 'pending', fee: { onlinePaise: 17000 }` gives `Rs. 170.00`, `''`, `''`,
    `Rs. 170.00`.
  - `it('TC-R1-76-28 only a clear No strikes the NOC item', ...)`: `F2`: the mark of item 5 is
    `struck`, of items 1 to 4 `plain`; `F1`: each mark is `plain`; `F1` without the value
    `govt_employed`: each mark is `plain`.
  - `it('TC-R1-76-48 the fit classes and the overflow error', ...)`: `F1` gives `f0`, `f0`; `F4`
    gives `f2` for page 1; a view copy with a drive declaration of 3100 code points throws
    `legacy_layout_overflow` with the field `page2` and no part of the text.
  - `it('TC-R1-76-36 a value with no legacy code is refused with the field name only', ...)`: a
    view copy with `values.gender = 'X'` throws `legacy_code_missing`, field `gender`; with
    `applicationNo: 'TV26_000001'` throws `barcode_text_invalid`; with the mobile `98765` throws
    `checksum_input_invalid`; no error has `X`, `TV26` or `98765` in `message`, `String(error)`
    or `stack`.
- [ ] **Step 3: Run.** `pnpm --filter @prb/documents test`. Expected failure:
      `../src/legacy/model.js` does not exist.
- [ ] **Step 4: Commit.** `test(red): TC-R1-76-21 to TC-R1-76-26, TC-R1-76-29 to TC-R1-76-31 (model)`.
- [ ] **Step 5: Write `legacy/model.ts`.** Export `legacyDocumentModelOf`,
      `LegacyApplicationDocumentModel` and `LegacyFormError` from `src/index.ts`. The field IDs
      are text constants at the top of the file with a comment that names
      `STANDARD_FIELDS` of `@prb/eligibility` (`@prb/documents` has no dependency on it).
- [ ] **Step 6: Run.** Expected: pass. Task 1 pins pass.
- [ ] **Step 7: Commit.** `feat(documents): document model of the legacy application form (R1-76)`.

### Task 7: The template `application_pdf_legacy` and its fields

**Files:**

- Create: `packages/documents/src/library/application-pdf-legacy.ts`
- Modify: `packages/documents/src/template/fields.ts`, `src/template/types.ts`,
  `src/library/index.ts`, `src/html.ts`, `src/model.ts` (the type of `sourceDigestOf` only)
- Create: `packages/documents/test/legacy-template.unit.test.ts`

**Interfaces:**

```ts
// template/types.ts, in DocumentTemplate
/** The maker of the document model. Absent: 'standard'. */
model?: 'standard' | 'legacy';
// library/application-pdf-legacy.ts
export const LEGACY_APPLICATION_PDF: DocumentTemplate; // code 'application_pdf_legacy', version 1, kind 'application_pdf', model 'legacy'
// library/index.ts
export const LIBRARY = Object.freeze([STANDARD_APPLICATION_PDF, LEGACY_APPLICATION_PDF]);
// html.ts and model.ts: the type of `model`
model: ApplicationDocumentModel | LegacyApplicationDocumentModel
```

`validateLibrary` also refuses a `model` that is not `undefined`, `'standard'` or `'legacy'`
(`invalid_template`). The bodies of `applicationHtmlOf` and `sourceDigestOf` do not change.

**New names of `APPLICATION_PDF_FIELDS`** (the existing names do not change):

- `TEXT`: `form_title`, `post`, `checksum`, `gender_text`, `category_text`, `ews_text`,
  `date_of_birth`, `service_years`, `service_months`, `service_days`, `submitted_at`,
  `fit_page_1`, `fit_page_2`.
- `OPTIONAL_TEXT`: `marital_status`, `husband_name`, `service_text`, `msp_text`, `msp_area`,
  `msp_discipline`, `msp_from`, `msp_to`, `mobile`, `email`, `class_x_pass`, `exempted_text`,
  `nco_registration_no`, `languages_text`, `community`, `religion`, `employed_text`,
  `organisation`, `criminal_text`, `fee_application`, `fee_bank`, `fee_processing`, `fee_total`.
- Lists: `watermark_tiles: list({ text: TEXT })`; `barcode_page_1` and `barcode_page_2`:
  `list({ cls: TEXT })`; `addresses: list({ title: TEXT, line: OPTIONAL_TEXT, post_office: OPTIONAL_TEXT, police_station: OPTIONAL_TEXT, district: OPTIONAL_TEXT, pin: OPTIONAL_TEXT, state: OPTIONAL_TEXT, railway_station: OPTIONAL_TEXT })`;
  `education_rows: list({ examination: TEXT, year: OPTIONAL_TEXT, board: OPTIONAL_TEXT, marks: TEXT })`;
  `legacy_declarations: list({ number: TEXT, text: TEXT, mark: TEXT })`.

**The HTML of the template** (the same text for `en` and `bn`; the labels are fixed English text;
each label and its value are in 1 inline flow, so the PDF has the space characters):

```html
<section class="page p1 {{fit_page_1}}">
  <div class="wm" aria-hidden="true">{{#each watermark_tiles}}<span>{{text}}</span>{{/each}}</div>
  <header class="head">
    <h1>WEST BENGAL POLICE RECRUITMENT BOARD</h1>
    <p class="title">{{form_title}}</p>
  </header>
  <div class="marks">
    <p class="sum">{{checksum}}</p>
    <div class="bc">{{#each barcode_page_1}}<i class="{{cls}}"></i>{{/each}}</div>
    <p class="slno">Application Sl. No. <b>{{application_no}}</b></p>
  </div>
  <div class="letter">
    <div class="to">
      <p>To</p>
      <p>The Chairman</p>
      <p>West Bengal Police Recruitment Board</p>
      <p>POLICE RECORDS BHAVAN, ARAKSHA BHAVAN, BLOCK -DJ , SECTOR -II,</p>
      <p>SALTLAKE, KOLKATA-700091</p>
      <p class="sir">Sir,</p>
      <p>I hereby apply for the post of {{post}}. Necessary particulars are furnished below:-</p>
    </div>
    <div class="photo">{{image photo}}</div>
  </div>
  <p class="row">Post applied for : <b>{{post}}</b></p>
  <p class="row">Name in Full : <b>{{name}}</b></p>
  <div class="cols c3">
    <p>Gender : <b>{{gender_text}}</b></p>
    <p>
      Category : <b>{{category_text}}</b> <span class="gap">EWS : <b>{{ews_text}}</b></span>
    </p>
    <p>Date of Birth : <b>{{date_of_birth}}</b></p>
  </div>
  <div class="cols c2">
    <p>Father's Name : <b>{{father_name}}</b></p>
    <p>Mother's Name : <b>{{mother_name}}</b></p>
  </div>
  <div class="cols c2">
    <p>Marital Status : <b>{{marital_status}}</b></p>
    <p>Husband Name : <b>{{husband_name}}</b></p>
  </div>
  <div class="cols c2">
    <p>Ex-ServiceMen/ HG in KP/ CV in KP : <b>{{service_text}}</b></p>
    <div class="svc">
      <p>Service Experience Details</p>
      <table>
        <tr>
          <th>Year</th>
          <th>Month</th>
          <th>Days</th>
        </tr>
        <tr>
          <td><b>{{service_years}}</b></td>
          <td><b>{{service_months}}</b></td>
          <td><b>{{service_days}}</b></td>
        </tr>
      </table>
    </div>
  </div>
  <div class="cols c3">
    <p>MSP : <b>{{msp_text}}</b></p>
    <p>Area : <b>{{msp_area}}</b></p>
    <p>Discipline : <b>{{msp_discipline}}</b></p>
  </div>
  <div class="cols c2">
    <p>Date From : <b>{{msp_from}}</b></p>
    <p>Date To : <b>{{msp_to}}</b></p>
  </div>
  <div class="cols c2">
    <p>Mobile : <b class="box">{{mobile}}</b></p>
    <p>Email : <b class="box">{{email}}</b></p>
  </div>
  {{#each addresses}}
  <div class="addr">
    <p class="at">{{title}}</p>
    <div class="abox">
      <p><b>{{line}}</b></p>
      <p>PO : <b>{{post_office}}</b></p>
      <p>POLICE STATION : <b>{{police_station}}</b></p>
      <p>
        DISTRICT : <b>{{district}}</b> <span class="gap">PIN : <b>{{pin}}</b></span>
      </p>
      <p>STATE : <b>{{state}}</b></p>
      <p>NEAREST RAILWAY STATION : <b>{{railway_station}}</b></p>
    </div>
  </div>
  {{/each}}
  <footer class="foot">
    <p class="sum">{{checksum}}</p>
    <p class="pn">Page 1 of 2</p>
  </footer>
</section>
<section class="page p2 {{fit_page_2}}">
  <div class="wm" aria-hidden="true">{{#each watermark_tiles}}<span>{{text}}</span>{{/each}}</div>
  <header class="head2">
    <p class="slno">Application Sl. No. <b>{{application_no}}</b></p>
    <div class="bc">{{#each barcode_page_2}}<i class="{{cls}}"></i>{{/each}}</div>
    <p class="nm">Name : <b>{{name}}</b></p>
    <p class="sum">{{checksum}}</p>
  </header>
  <p class="row">Educational Qualification : Class X Pass : <b>{{class_x_pass}}</b></p>
  <table class="edu">
    <tr>
      <th>Name of Examination</th>
      <th>Year of Passing (YYYY)</th>
      <th>Name of the Board / Council / University</th>
      <th>Marks % / Grade</th>
    </tr>
    {{#each education_rows}}
    <tr>
      <td>{{examination}}</td>
      <td><b>{{year}}</b></td>
      <td><b>{{board}}</b></td>
      <td><b>{{marks}}</b></td>
    </tr>
    {{/each}}
  </table>
  <div class="cols c2">
    <p>Do you belong to exempted category? : <b>{{exempted_text}}</b></p>
    <p>
      Registration &amp; NCO No. issued by the labour department, Govt. of W.B. :
      <b>{{nco_registration_no}}</b>
    </p>
  </div>
  <p class="row">Able to Speak, Read &amp; Write : <b>{{languages_text}}</b></p>
  <div class="cols c2">
    <p>Your Community : <b>{{community}}</b></p>
    <p>Religion : <b>{{religion}}</b></p>
  </div>
  <div class="cols c2">
    <p>Employed in any Government Organisation : <b>{{employed_text}}</b></p>
    <p>Organization Name : <b>{{organisation}}</b></p>
  </div>
  <p class="row">
    Have you ever been subjected to a criminal investigation as an accused involving moral
    turpitude? : <b>{{criminal_text}}</b>
  </p>
  <div class="cols c2">
    <p>Application Fees : <b>{{fee_application}}</b></p>
    <p>Bank Charge : <b>{{fee_bank}}</b></p>
  </div>
  <div class="cols c2">
    <p>Processing Charge : <b>{{fee_processing}}</b></p>
    <p>Total Fees paid : <b>{{fee_total}}</b></p>
  </div>
  <p class="dh">Declaration :</p>
  {{#each legacy_declarations}}
  <p class="decl {{mark}}">{{number}} {{text}}</p>
  {{/each}}
  <div class="cols c2 end">
    <p>Place : <b>{{place}}</b></p>
    <p class="yf">Yours faithfully,</p>
  </div>
  <div class="cols c2">
    <p>Date : <b>{{submitted_at}}</b></p>
    <div class="sig">
      <div class="sigbox">{{image signature}}</div>
      <p><b>{{name}}</b></p>
      <p>Full signature of the candidate (only in Long Hand)</p>
    </div>
  </div>
  <footer class="foot">
    <p class="sum">{{checksum}}</p>
    <p class="pn">Page 2 of 2</p>
  </footer>
</section>
```

**The CSS of the template** (`cssOf(fontStack)`; `en`: `'Public Sans', 'Noto Sans Bengali', sans-serif`;
`bn`: `'Noto Sans Bengali', 'Public Sans', sans-serif`). The exact rules that the tests read:

```css
@page {
  size: A4;
  margin: 0;
}
html,
body {
  margin: 0;
  padding: 0;
}
body {
  font-family: <fontStack>;
  color: #000;
  line-height: 1.3;
}
.page {
  box-sizing: border-box;
  width: 210mm;
  height: 296mm;
  padding: 12mm 15mm 16mm;
  position: relative;
  z-index: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.p1 {
  break-after: page;
}
.f0 {
  font-size: 9.5pt;
}
.f1 {
  font-size: 8.5pt;
}
.f2 {
  font-size: 7pt;
}
.wm {
  position: absolute;
  inset: 0;
  z-index: -1;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(12, 1fr);
  align-items: center;
  justify-items: center;
  color: #e3e3e3;
  font-size: 14pt;
  font-weight: 700;
  overflow: hidden;
}
p {
  margin: 0;
}
b {
  font-weight: 700;
}
.head {
  text-align: center;
}
h1 {
  font-size: 15pt;
  margin: 0;
}
.title {
  font-size: 10.5pt;
  font-weight: 700;
}
.marks {
  width: 82mm;
  margin-left: auto;
  text-align: right;
}
.sum {
  font-size: 6pt;
  white-space: nowrap;
}
.bc {
  display: flex;
  justify-content: flex-end;
  width: 82mm;
  height: 9mm;
  transform: scaleX(0.2375);
  transform-origin: right center;
}
.bc i {
  display: block;
  flex: none;
  height: 100%;
}
.bc .b {
  background: #000;
}
.bc .s {
  background: #fff;
}
.bc .n {
  width: 3px;
}
.bc .w {
  width: 8px;
}
.bc .q {
  width: 30px;
}
.letter {
  display: flex;
  justify-content: space-between;
  gap: 6mm;
}
.photo {
  flex: none;
  width: 35mm;
  height: 45mm;
  border: 0.2mm solid #000;
}
.photo img {
  display: block;
  width: 35mm;
  height: 45mm;
}
.cols {
  display: grid;
  gap: 0 4mm;
}
.c2 {
  grid-template-columns: 1fr 1fr;
}
.c3 {
  grid-template-columns: 1fr 1fr 1fr;
}
.gap {
  margin-left: 4mm;
}
.box {
  display: inline-block;
  min-width: 40mm;
  min-height: 1.3em;
  border: 0.2mm solid #000;
  padding: 0 1mm;
  vertical-align: middle;
}
.abox {
  border: 0.2mm solid #000;
  padding: 1mm 2mm;
}
.edu {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
.edu th,
.edu td,
.svc th,
.svc td {
  border: 0.2mm solid #000;
  padding: 0.5mm 1mm;
  text-align: left;
  font-weight: 400;
}
.edu th:nth-child(1) {
  width: 22.5%;
}
.edu th:nth-child(2) {
  width: 21%;
}
.edu th:nth-child(3) {
  width: 36%;
}
.struck {
  text-decoration: line-through;
}
.sigbox {
  width: 70mm;
  height: 18mm;
  border: 0.2mm solid #000;
}
.sigbox img {
  display: block;
  max-width: 100%;
  max-height: 100%;
}
.foot {
  position: absolute;
  left: 15mm;
  right: 15mm;
  bottom: 8mm;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.pn {
  font-size: 8pt;
}
```

The implementer adds the spaces between the rows (margins of 1 mm to 2 mm) so that the form looks
like the legacy form. The built CSS (`application-pdf-legacy.ts`) is the source; the listing above
has the edits E13 to E15 (bars, watermark colour, education columns) and not each margin. The rules above that a test reads do not change without a note in the pull
request. The CSS has no `url(`, no `@import` and no `{{`.

- [ ] **Step 1: Write the failing tests** in `legacy-template.unit.test.ts`:
  - `it('TC-R1-76-17 the library has the standard and the legacy template', ...)`: the library has
    exactly 2 templates, both of the kind `application_pdf`; `validateLibrary(LIBRARY)` does not
    throw; `checkTemplate` of the `en` and the `bn` text of each is `[]`;
    `findTemplate('application_pdf', 'application_pdf_standard')` has the version `1` and no
    key `model`; `findTemplate('application_pdf', 'application_pdf_legacy')` has the version `1`
    and `model: 'legacy'`; a push into `LIBRARY` and a write to `LEGACY_APPLICATION_PDF.version`
    throw; `APPLICATION_PDF_TEMPLATE_CODES` of `@prb/drives` is equal to the codes of the
    library; the text of `src/chromium-renderer.ts`, `src/html.ts` and `src/jobs/pdf-job.ts` has
    no `wbp_`, no `kp_` and no `application_pdf_legacy`.
  - `it('TC-R1-76-17 the en and bn texts of the legacy template are the English layout', ...)`:
    `texts.en.html === texts.bn.html`; the CSS texts differ only in the `font-family` line.
  - `it('TC-R1-76-19 the field list has the legacy fields and no secret field', ...)`: the list
    has `watermark_tiles`, `barcode_page_1`, `barcode_page_2`, `checksum` and each name above; no
    name of the list (also inside a list) matches `/aadhaar|password|token|key|secret/`;
    `checkTemplate` of the standard texts is `[]`; a template with `{{checksum_key}}` gives
    `unknown_field`; `renderTemplate` of the standard template with
    `documentModelOf(viewA1(), 'en')` and the 2 images throws nothing.
  - `it('TC-R1-76-20 each value of the legacy HTML is escaped', ...)`: the view of the row; the
    HTML has `D&#39;SOUZA &lt;B&gt; &amp; &quot;C&quot;` exactly 3 times; the place, the railway
    station and the organisation are escaped; `html.match(/<script/g)`, `/<B>/` and `/<i>Testpur/`
    are null; each watermark tile is `DC990731HC`; the checksum is equal to the literal made with
    `openssl` for the message `TV26000001|DSOUZA B  C|31071999|9876500002|C|F` and `K1`.
  - `it('TC-R1-76-27 a fee-0 form has 4 fee lines and no transaction box', ...)`: the HTML of `F1`
    has `Application Fees : <b>Rs. 0.00</b>`, `Bank Charge : <b>Rs. 0.00</b>`,
    `Processing Charge : <b>Rs. 0.00</b>`, `Total Fees paid : <b>Rs. 0.00</b>`; no
    `Transaction ID`, no `Transaction Date`, no `Rupees`. The `pending` view with no fee has
    `Application Fees : <b></b>` and no transaction text.
  - `it('TC-R1-76-28 item (v) is struck only for a candidate who is not employed', ...)`: `F2`:
    the HTML has `<p class="decl struck">(v) ` + the text of `declaration.constable2024_v2.e`;
    the 4 other items have `class="decl plain"`; `F1`: 5 times `class="decl plain"`, 0 times
    `struck` in the body; the numbers `(i)` to `(v)` are in order.
  - `it('TC-R1-76-29 the address boxes of the HTML', ...)`: the HTML of `F1` has
    `NEAREST RAILWAY STATION : <b>Sample Junction</b>` before
    `NEAREST RAILWAY STATION : <b>Testpur Halt</b>`, `PO : <b>Samplegunj</b>`,
    `PIN : <b>711001</b>`; with the railway station `''` it has
    `NEAREST RAILWAY STATION : <b></b>`.
  - `it('TC-R1-76-07 the barcode of the HTML decodes and has the fixed widths', ...)`: the classes
    of the `<i>` elements of each `.bc` of the HTML of `F1` decode to `*TV26000001FC990731A*` and
    `*TV26000001FC990731B*`; the CSS has `.bc .n { width: 3px; }`, `.bc .w { width: 8px; }`,
    `.bc .q { width: 30px; }`, `.bc .s { background: #fff; }` and `scaleX(0.2375)` (drawn 0.19 mm
    and 0.50 mm, ratio 2.67; E13).
  - `it('TC-R1-76-32 the legacy HTML has no key and the 2 images as data URLs', ...)`: no `K1`;
    2 `data:image/jpeg;base64,` (the photo first); the title element is
    `<title>Application form</title>`.
- [ ] **Step 2: Run.** Expected failure: `../src/library/application-pdf-legacy.js` does not
      exist.
- [ ] **Step 3: Commit.** `test(red): TC-R1-76-17, TC-R1-76-19, TC-R1-76-20, TC-R1-76-27, TC-R1-76-28 (template)`.
- [ ] **Step 4: Write the code.** Freeze the template object and its `texts`, as the standard
      file does.
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`. Expected: pass. The Task 1 pins pass:
      the standard template, its model and its HTML have no change.
- [ ] **Step 6: Commit.** `feat(documents): template application_pdf_legacy version 1 (R1-76)`.

### Task 8: The PDF job with the legacy template

**Files:**

- Modify: `packages/documents/src/jobs/pdf-job.ts`, `packages/documents/src/jobs/errors.ts`
- Modify: `packages/documents/src/test-support/seed.ts`, `packages/documents/test/support/world.ts`
- Create: `packages/documents/test/legacy-pdf-job.test.ts`

**Interfaces:**

```ts
// jobs/errors.ts: 6 new codes of DocumentJobErrorCode, all in PERMANENT_DOCUMENT_ERRORS
'checksum_key_missing' | 'legacy_code_missing' | 'barcode_text_invalid'
  | 'checksum_input_invalid' | 'legacy_layout_overflow' | 'legacy_value_invalid'
// documentJobErrorOf: a LegacyFormError gives DocumentJobError(error.code);
// 'date_invalid' and 'page_invalid' give 'legacy_value_invalid'. The field name is not copied.

// jobs/pdf-job.ts
export interface PdfJobDeps {
  // ... the keys of main
  /** APPLICATION_PDF_CHECKSUM_KEY. Only a template with the model 'legacy' needs it. */
  checksumKey?: string | undefined;
}
// in runOnDrive, in place of `const model = documentModelOf(view, language);`
const model = modelOf(deps, template, view, language, version.facts);
function modelOf(deps, template, view, language, facts): ApplicationDocumentModel | LegacyApplicationDocumentModel
//   template.model === 'legacy': no deps.checksumKey -> throw new DocumentJobError('checksum_key_missing');
//     else legacyDocumentModelOf(view, { formTitle: facts.formTitle?.en, checksumKey: deps.checksumKey })
//   else documentModelOf(view, language)

// test-support/seed.ts: 3 new optional keys of SeedOptions (the defaults are the values of main)
/** The drive file. Default SEED_DRIVE_FILE. */
driveFile?: URL;
/** The profile snapshot (without profileVersion). Default: the fixed snapshot of main. */
profile?: DraftProfile;
/** The form values over the profile values. Default: the 6 fixed values of main. */
values?: Record<string, unknown>;
```

The log fields, the audit `newValue`, the job data and the object key do not change. The checksum,
the watermark text and the barcode text go only into the model and the HTML. `typecheck` shows
each exhaustive `switch` on `DocumentJobErrorCode` in `apps/worker`; add the new codes there.

- [ ] **Step 1: Extend the test world.** In `world.ts` add to `CANDIDATE_VALUES`: `PRIYA`,
      `GOUTAM`, `MITA`, `9876500002`, `priya.sen@example.test`, `TV26000001`, `PC990731HN`,
      `TV26000001FC990731`, `H2` (the literal), `Testpur`, `Test Para Road`, `Sample Lane`,
      `NCO-TEST-0042`, `Test Municipality`, `fake-application-pdf-checksum-key`. In `seed.ts` add
      the 3 options. Add to `legacy-seed.ts`:
      `legacySeedOptions(candidate: LegacyCandidate): SeedInput` = `{ driveFile: LEGACY_DRIVE_FILE, edit: legacyDriveEdit, profile, values, candidate: { name, fatherName, motherName, gender, mobile, email, applicationNo, place, language }, paymentState, submittedAt, configVersion: 2 }`.
- [ ] **Step 2: Write the failing tests** in `legacy-pdf-job.test.ts` (copy `setup`, `job`, `run`,
      `errorOf`, `dataUrls`, `lines` and `ALLOWED_LOG_FIELDS` of `pdf-job.test.ts`;
      `setup(w, { checksumKey: K1 })`):
  - `it('TC-R1-76-32 a drive that names application_pdf_legacy gets the legacy PDF, with the audit rows', ...)`:
    `{ status: 'made' }`; 1 row with `template_code` `application_pdf_legacy`, `template_version`
    `1`, `language` `en`, `size_bytes` and `sha256` of the object, `object_key` matching
    `^documents/drive_a/[a-z2-7]{26}$`; the HTML of `renderer.calls[0]` has `PC990731HN`, `H2`,
    `Testpur Halt`, the 2 print copies as data URLs (the photo first), bar lists that decode to
    `*TV26000001FC990731A*` and `*TV26000001FC990731B*`, and no `K1`; 1 `audit_event`
    `application.pdf_made` with `new_value` exactly
    `{ applicationId, templateCode: 'application_pdf_legacy', templateVersion: 1, language: 'en', sizeBytes }`;
    1 `audit_change` insert of `application_document` with the same `txid`; `checkAuditChain`
    passes (the call of TC-R1-17-28).
  - `it('TC-R1-76-33 a drive with no key templates keeps application_pdf_standard version 1', ...)`:
    seed `A1` with the default options; the row has `application_pdf_standard`, `1`;
    `source_digest` is `D_A1`; the SHA-256 of `renderer.calls[0]` is `S_A1`; the HTML has no
    `class="wm"`, no `class="bc"` and no text that matches `[0-9A-F]{64}`.
  - `it('TC-R1-76-34 a PDF of the old template is not made again', ...)`: run 1 time (made), then
    2 times: `exists`; 1 row, 1 object, 1 `audit_event`; `store.puts` has 1 key; 3 calls of
    `runDocumentsSweep` (the setup of `sweep-job.test.ts`) add no job; no row has
    `application_pdf_legacy`.
  - `it('TC-R1-76-35 a snapshot stored before R1-61 gives a legacy PDF with empty values', ...)`:
    `F1` with a profile that has no `maritalStatus`, `husbandName`, `religion`, `religionOther`,
    `community`, and education rows with no `marks` and no `grade` (delete the keys from the
    stored JSON with `world.sql`); `made`; the HTML has `Marital Status : <b></b>`,
    `Husband Name : <b></b>`, `Your Community : <b></b>`, `Religion : <b></b>` and 4 marks cells
    `<b>/</b>`.
  - `it('TC-R1-76-36 a value with no legacy code fails at once with a permanent code and no value', ...)`:
    (a) `extra_fields.service_group` = `Q` gives `legacy_code_missing`; (b) `application_no`
    `TV26_000001` gives `barcode_text_invalid`; (c) the snapshot mobile `98765` gives
    `checksum_input_invalid`; (d) `F1` with `setup(w)` (no key) gives `checksum_key_missing`.
    For each: `lastAttempt` false; `isPermanentDocumentError(error)` is true; no row, no object,
    no audit row; 1 line `application_pdf_failed` whose keys are all in
    `event, driveCode, applicationId, jobId, templateCode, templateVersion, language, errorCode, errorName`;
    no log text and no `error.message` has `Q"`, `TV26_000001`, `98765` or `PRIYA`.
  - `it('TC-R1-76-37 no log line, audit row or job data holds a candidate value, a security mark or the key', ...)`:
    `F1`, `F2`, `F3`: made, then exists; 1 sweep with a spy `add`; `world.expectNoCandidateValue()`;
    each `audit_change` row of `application_document` (read `row_data` or the column of the
    audit table that holds the row values) has no value of `CANDIDATE_VALUES`; each log line has
    only keys of `ALLOWED_LOG_FIELDS`; each call of the spy `add` got exactly
    `{ driveCode, applicationId }`.
  - `it('TC-R1-76-38 2 runs at the same time make 1 legacy PDF', ...)`: 20 new applications
    (application numbers `TV26000101` to `TV26000120`), each with `Promise.all` of 2 runs: 1
    `made` and 1 `exists`, 1 row, 1 object, 1 `audit_event`, no error; 2 later runs of 1
    application give `exists` (the same digest for the same inputs and the same key).
  - `it('TC-R1-76-38 another key gives another digest', ...)`: after a made PDF with `K1`, a run
    with `K2` gives `made` and a second row with another `source_digest` (the checksum is in the
    model). This is the behaviour of lead decision L2; the README of Task 11 says it.
- [ ] **Step 3: Run.** `pnpm --filter @prb/documents test`. Expected failure: the job makes the
      standard model for the legacy template, so the render throws `template_invalid`
      (`missing_value`).
- [ ] **Step 4: Commit.** `test(red): TC-R1-76-32 to TC-R1-76-38`.
- [ ] **Step 5: Write the code** of `errors.ts` and `pdf-job.ts`.
- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter worker test`,
      `pnpm typecheck`. Expected: pass. Each test of `pdf-job.test.ts` passes with no change.
- [ ] **Step 7: Commit.** `feat(documents): the PDF job makes the legacy form for a legacy template (R1-76)`.

### Task 9: The download route serves the legacy PDF only to its owner

The route `GET /candidate/v1/drives/:driveCode/application/pdf` of R1-17 has no change. This task
adds 1 test. It has no product code; if the test fails, stop and tell the lead agent.

**Files:**

- Modify: `apps/api/test/pdf-download.test.ts`

- [ ] **Step 1: Write the test.**
      `it('TC-R1-76-39 the legacy PDF goes only to its owner', ...)`: seed `F1` with
      `legacySeedOptions(F1)` (account `P20`) and make its PDF with `runApplicationPdf`
      (`checksumKey: K1`, the fake renderer), with the helpers of the file; seed a second
      candidate `P21` with a submitted application and no PDF. No cookie: `401` with the body
      `{ error: 'unauthorized', requestId }`. `P21` with `?applicationNo=TV26000001`: `404`
      `pdf_not_ready`; the body has no `TV26000001` and no `PRIYA`. `P20`: `302`; the bytes of
      the link have the `sha256` of the row whose `template_code` is `application_pdf_legacy`;
      `Content-Disposition` is `attachment; filename="TV26000001.pdf"`; exactly 1 `audit_event`
      `application.pdf_downloaded`, for `P20`.
- [ ] **Step 2: Run.** `pnpm --filter api test -- pdf-download`. Expected: pass.
- [ ] **Step 3: Commit.** `test(pin): TC-R1-76-39 the download guard with the legacy PDF`.

### Task 10: The PDF with a real Chromium

**Files:**

- Modify: `apps/portal/e2e/pdf/pdf-read.ts`
- Create: `apps/portal/e2e/pdf/code39-read.ts`, `apps/portal/e2e/pdf/legacy-render.spec.ts`
- Modify (only when a test shows the need): the CSS of
  `packages/documents/src/library/application-pdf-legacy.ts`, the limits of P8 in
  `packages/documents/src/legacy/model.ts`

**Interfaces (new exports of `pdf-read.ts`; the existing exports do not change):**

```ts
export interface PdfTextItem {
  text: string;
  font: string;
  x: number;
  y: number;
  size: number;
  fill: [number, number, number];
  order: number;
}
export interface PdfRectItem {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: [number, number, number];
  order: number;
}
export interface PdfImageItem {
  widthPx: number;
  heightPx: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
/** The drawn items of each page. `order` is the index of the operator in the content stream. y is from the bottom, in points. */
export function pdfPageItems(
  bytes: Uint8Array,
): { texts: PdfTextItem[]; rects: PdfRectItem[]; images: PdfImageItem[] }[];
/** The text lines of 1 page from top to bottom, without the items that `drop` selects; runs of spaces are 1 space. */
export function pageTextLines(
  items: readonly PdfTextItem[],
  drop?: (item: PdfTextItem) => boolean,
): string[];
// code39-read.ts
/** The bars of a page: the black rectangles of a height of 15 pt or more and a width of less than 2 pt, in groups by their y. */
export function barcodesOf(
  rects: readonly PdfRectItem[],
): { x: number; y: number; width: number; text: string }[];
```

The reader gets the fill colour from the operators `rg`, `g`, `k`, `sc` and `scn` (and the `q`/`Q`
stack), the rectangles from `re` followed by `f`, `f*`, `B` or `b`, and an image from `Do` of an
image XObject with the current matrix. `size` is the font size of `Tf` times the scale of the text
matrix and the current matrix. `barcodesOf` has its own Code 39 table (not an import of the
product). A watermark item is a text item whose 3 fill parts are from 0.75 to 0.95.

- [ ] **Step 1: Write the failing spec** `legacy-render.spec.ts`. It makes the HTML with
      `applicationHtmlOf({ template: findTemplate('application_pdf', 'application_pdf_legacy'), language, model: legacyDocumentModelOf(view, { formTitle: FT1, checksumKey: K1 }), images: { photo: seedImages().photo.print, signature: seedImages().signature.print } })`
      and renders it with `createChromiumRenderer({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined })`.
      The text checks drop the watermark items.
  - `test('TC-R1-76-40 page 1 has the labels and the values of the legacy form', ...)`: the texts
    of the row in the order from top to bottom, with the post
    `WBP Constable / Lady Constable 2024`; each Latin value item has a font name with
    `PublicSans` and `Bold`, each label item a `PublicSans` name without `Bold` (if the 2 subset
    names do not show the weight, compare that the font of the values is not the font of the
    labels).
  - `test('TC-R1-76-41 page 2 has the labels and the values of the legacy form', ...)`: the texts
    of the row in order.
  - `test('TC-R1-76-42 the PDF has 2 A4 pages with Page 1 of 2 and Page 2 of 2', ...)`: `F1`, `F2`,
    `F3`: exactly 2 pages of 595 x 842 pt ± 1; `Page 1 of 2` 1 time on page 1 and `Page 2 of 2`
    1 time on page 2, each with x > 297 and y < 57; page 1 has no `Educational Qualification`;
    page 2 has no `Permanent Address`.
  - `test('TC-R1-76-43 the watermark is a grey grid under the content of each page', ...)`: each
    page has 48 lines `PC990731HN` in watermark items (6 or more is the limit of the test); each
    fill part is from 0.75 to 0.95; each quarter of the page has an item; the smallest `order`
    of a watermark item is less than the smallest `order` of another text item.
  - `test('TC-R1-76-44 each page has 1 Code 39 barcode with its page letter', ...)`:
    `barcodesOf` gives exactly 1 barcode on each page: `*TV26000001FC990731A*` with x > 297, below
    the line of the form title and above the line `Post applied for`; `*TV26000001FC990731B*`
    above the line `Educational Qualification`. Added (E18): on each page, the white and the black
    rectangles of the barcode row cover the x range from 5 pt before to 5 pt after the bars, with
    no gap (the barcode row is opaque).
  - `test('TC-R1-76-45 the checksum is at the top right, in the header of page 2 and at the bottom left', ...)`:
    `H2` is exactly 2 times on each page, each on 1 line; page 1: 1 with x > 297 and
    y > 842 x 0.75, and 1 with x < 297 and y < 57; page 2: 1 with y > 842 x 0.75 and 1 with
    x < 297 and y < 57; `size` of each is 6 pt ± 0.2 and is less than the size of a value item.
    Added (E19): each `H2` item is inside the side margins of 15 mm (x >= 42.5 - 1 and
    x + width <= 595.3 - 42.5 + 1).
  - `test('TC-R1-76-46 item (v) has a line through it only for a candidate who is not employed', ...)`:
    `F2`: for each text line of item (v), a rectangle of a height of 1.5 pt or less has its y
    between the baseline and the baseline plus the font size, and its x range covers the line
    ± 2 pt; no such rectangle crosses items (i) to (iv); the text of item (v) is in the page
    text. `F1`: no such rectangle crosses a declaration line. (Chromium draws a
    `line-through` as a thin filled rectangle or a stroked line: the reader also reads `m`, `l`,
    `S` as a rectangle with the line width when the first run shows a stroked line.)
  - `test('TC-R1-76-47 a missing optional value prints as an empty value', ...)`: `F2`, the checks
    of the row.
  - `test('TC-R1-76-48 the longest values keep 2 pages and cut no text', ...)`: `F4` and `F4B`:
    exactly 2 pages; the page 1 text without spaces has the full name, each address part and the
    100-code-point railway station of the permanent address, and its last line before the footer
    starts with `NEAREST RAILWAY STATION :`; page 2 has the 4 board names, the organisation, 5
    declaration items and `Page 2 of 2`; each text item that is not a watermark item has
    22 <= x <= 573 and 20 <= y <= 822 (a margin of 8 mm); the barcode of page 1 decodes to
    `*ABCDEFG241000000TG000229A*` (E16), its x range is inside 297 to 573, and it does not overlap the
    image of the photo or a checksum line; `F4B`: each Bengali run has a font with
    `NotoSansBengali`, and no glyph is `0000`.
  - `test('TC-R1-76-49 the photo and the signature are on their pages at their sizes', ...)`:
    page 1 has exactly 1 image, 138 x 177 px, with x > 297, drawn 99 x 128 pt ± 6; page 2 has
    exactly 1 image, 350 x 90 px, above the line of the name under it, wider than high.
  - `test('TC-R1-76-50 Bengali values print in the English layout', ...)`: `viewA10()` with the
    mobile of its profile set to `9876610010`, and `F1` with the name `শেখ রহমান` and the father
    `Sk. Rahaman`: the labels are English; the text has the 5 values byte-equal; the watermark of
    the first PDF is `রG950615Nল` and its Bengali letters have a `NotoSansBengali` font; each
    Bengali run has a `NotoSansBengali` font; no glyph `0000`; each font is embedded; the
    checksum of the first PDF is `H3`; each PDF has 2 pages.
  - `test('TC-R1-76-51 the PDF has no key, no script and no link', ...)`: `pdfRaw` has no `K1`, no
    `fake-application-pdf`, none of the 8 action names of TC-R1-17-24, no `http://`, no
    `https://`, no `documents/`, no `print/`, no `files/`, no `X-Amz-`; the `Title` is
    `Application form`; `Producer` and `Creator` have no host name and no `/tmp`, `/app`, `/home`.
  - `test('TC-R1-76-52 a PDF of the old template is unchanged', ...)`: render `viewA1()` (`en`)
    and `viewA10()` (`bn`) with `application_pdf_standard`; the page count, `pdfText`, `pdfImages`
    and the font names (without the subset prefix, sorted) are equal to the golden files of
    Task 1.
  - `test('TC-R1-76-53 HTML characters of a value are text in the legacy PDF', ...)`: the view of
    TC-R1-76-20: the text has `D'SOUZA <B> & "C"` 3 times, `<i>Testpur</i>` and
    `<script>x</script>`; the font of the name items is the font of the other values; exactly 2
    images; exactly 2 pages.
- [ ] **Step 2: Run.** `pnpm turbo run build --filter=portal`, then the `legacy-render.spec.ts`
      command of "Commands of this plan". Expected failure: `pdfPageItems` is not an export of
      `./pdf-read`.
- [ ] **Step 3: Commit.** `test(red): TC-R1-76-40 to TC-R1-76-53`.
- [ ] **Step 4: Write the readers** in `pdf-read.ts` and `code39-read.ts`.
- [ ] **Step 5: Run again and tune.** Change only the CSS of the legacy template and, for
      TC-R1-76-48, the 5 limits of P8 until each test passes. Rules for the tuning: the page block
      stays `296mm` or less; `.bc .w` divided by `.bc .n` stays from 2.5 to 3.0; the watermark
      colour stays from `#bfbfbf` to `#f2f2f2`; the checksum stays 6 pt to 8 pt. If the top
      checksum does not start at x > 297 at 6 pt, set `letter-spacing: -0.1pt` for `.sum`. Write
      each changed value in the pull request text. After a change of the template or the model,
      run `pnpm --filter @prb/documents test` again.
- [ ] **Step 6: Run the R1-17 spec.** The `render.spec.ts` command of "Commands of this plan".
      Expected: TC-R1-17-12, -21 to -26 and TC-R1-17-90 (`renders Bengali name in PDF`) pass with
      no change to that file.
- [ ] **Step 7: Commit.** `feat(portal-e2e): PDF readers and the legacy layout checks (R1-76)`.

### Task 11: Gates, docs and ROADMAP

**Files:**

- Modify: `packages/repo-tests/src/documents-source.test.ts`
- Modify: `packages/documents/README.md`, `README.md`, `ROADMAP.md`
- Modify: `docs/superpowers/plans/items/R1-76-legacy-pdf.test-cases.md` (the edits of the section
  "Test-case edits" of this plan)

- [ ] **Step 1: Write the gate tests** in `documents-source.test.ts`:
  - `it('TC-R1-76-55 the item adds no PDF file, no skipped test and each test case has a test', ...)`:
    no file of `git ls-files` outside `docs/` ends with `.pdf`; the files
    `packages/documents/test/**`, `packages/drives/test/form-title-loader.unit.test.ts`,
    `apps/portal/e2e/pdf/**`, `apps/api/test/pdf-download.test.ts` (as built, also
    `apps/worker/test/documents-config.test.ts` and `documents-source.test.ts`) have no `.skip(`, `.only(`,
    `it.todo(`, `test.fixme(` and no `test.skip(`; for each number 01 to 55 except 54, a test
    name of these files starts with `TC-R1-76-<nn>`; `packages/ui/i18n/en.json` and `bn.json`
    have the same key set.
  - `it('TC-R1-76-16 each value of APPLICATION_PDF_CHECKSUM_KEY in the repository starts with fake-', ...)`:
    for each file of `git ls-files` (not this plan and not the test-case file), each match of
    `APPLICATION_PDF_CHECKSUM_KEY\s*[=:]\s*['"]?([^\s'"]+)` has a value that starts with `fake-`
    (as built: each `=` value, each quoted `:` value, and a bare `:` value only in a YAML file,
    because a `:` line of a comment or of a TypeScript object with a variable is not a value; an
    empty value is "not set"; `.env.example` must have 1 `fake-` value);
    each literal `fake-application-pdf-checksum-key-000[12]` is only in files under
    `packages/documents/src/test-support/`, a test folder or `docs/`; `README.md` has
    `APPLICATION_PDF_CHECKSUM_KEY` and the words `secret manager` in the same section, and no
    value.
  - `it('TC-R1-76-37 the legacy code has no log line and no span', ...)`: the files
    `packages/documents/src/legacy/*.ts` and `src/library/application-pdf-legacy.ts` have no
    `logger`, no `console.`, no `@prb/telemetry` and no `@opentelemetry`; `pdf-job.ts` has no
    `checksum` in an argument of `deps.logger.` (the lines of the logger calls have only
    `fields`, `line`, `event`, `reason` and (as built) `errorCode`).
- [ ] **Step 2: Run.** `pnpm --filter @prb/repo-tests test`. Expected: pass when the Tasks 1 to 10
      are complete. A missing test case ID is the expected failure before that. Commit:
      `test(red): TC-R1-76-55, TC-R1-76-16 (scan), TC-R1-76-37 (source)` (make this commit before
      the docs commit).
- [ ] **Step 3: Docs.** `packages/documents/README.md`: a section "The legacy layout
      (`application_pdf_legacy`)": how a drive file selects it (`templates.applicationPdf`,
      `formTitle`), the 3 security marks and their inputs, the setting
      `APPLICATION_PDF_CHECKSUM_KEY`, the 6 error codes and what an operator does for each, the
      overflow rule (P8), "a change of the key gives a new PDF row at the next run of the job for
      an application; a stored PDF does not change", and "the PDF has no encryption (follow-up
      item)". `README.md`: the same facts in short in the section of the application PDF.
- [ ] **Step 4: ROADMAP.** In the table of "M3 Candidate application" of `ROADMAP.md`:
  - change the state of R1-74 from `` `todo` `` to `merged into R1-76`;
  - add after the row of R1-75:

    ```
    | R1-76 | Application PDF in the legacy layout (watermark, barcode, checksum, all legacy fields); replaces R1-74 | §12.2, §12.3 | R1-17, R1-61 | `review` | [item plan](docs/superpowers/plans/items/R1-76-legacy-pdf.md) | |
    | R1-77 | Nearest railway station: a master list of stations for the field of the mailing address and the permanent address of the profile (the profile has a free-text field now) | §7 | R1-12, R1-76 | `todo` | | |
    ```

  - run `pnpm exec prettier --write ROADMAP.md` so that the table keeps its format.
- [ ] **Step 5: Test-case file.** Apply each edit of "Test-case edits (old -> new)" to the
      test-case file, so that the file and the tests agree.
- [ ] **Step 6: Run all gates.** `pnpm lint && pnpm typecheck && pnpm format:check`,
      `pnpm --filter @prb/documents test` (line coverage 80 % or more; the 3 security files 95 %
      or more), `pnpm --filter @prb/drives test`, `pnpm --filter worker test`,
      `pnpm --filter api test -- pdf-download`, `pnpm --filter @prb/repo-tests test`, and the 2
      Playwright commands. Then compare with the merge base:
      `git diff --stat $(git merge-base HEAD main) -- .github/workflows/ci.yml packages/db/migrations packages/ui/i18n drives`
      must show no file (the lead agent puts this result in the pull request; see edit E10).
- [ ] **Step 7: Commit.** `docs: the legacy application PDF, ROADMAP rows R1-76 and R1-77`.

---

## Where each test case is

| Test cases                     | Task                                    |
| ------------------------------ | --------------------------------------- |
| TC-R1-76-01 to -06, -08 to -14 | 2                                       |
| TC-R1-76-07                    | 3 (bar list), 7 (HTML and widths)       |
| TC-R1-76-15                    | 4                                       |
| TC-R1-76-16                    | 4 (production rule), 11 (scan)          |
| TC-R1-76-17                    | 5 (codes of `@prb/drives`), 7 (library) |
| TC-R1-76-18                    | 1                                       |
| TC-R1-76-19, -20               | 7                                       |
| TC-R1-76-21 to -26, -30        | 6                                       |
| TC-R1-76-27, -28, -29          | 6 (model), 7 (HTML)                     |
| TC-R1-76-31                    | 5 (loader), 6 (model)                   |
| TC-R1-76-32 to -38             | 8 (-36 also 6; -37 also 11; -32 also 7) |
| TC-R1-76-39                    | 9                                       |
| TC-R1-76-40 to -53             | 10 (-52 golden files: 1; -48 also 6)    |
| TC-R1-76-54                    | none: moved to the follow-up item (E9)  |
| TC-R1-76-55                    | 11                                      |

## Test-case edits (old -> new)

| No. | Test case                           | Old                                                                                                          | New                                                                                                                                                                                                                                                                                                                                    | Reason                                                                                                                                                                                                                                      |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | TC-R1-76-15                         | A key that is not set or `''` gives `ConfigError`.                                                           | Not set and `''` load with `checksumKey` `undefined`. 31 and 257 characters give `ConfigError`. The job gives the permanent error `checksum_key_missing` when a legacy template has no key (TC-R1-76-36 part d).                                                                                                                       | Lead decision L2: the setting is optional, so the environments and the tests of today do not break.                                                                                                                                         |
| E2  | TC-R1-76-21, -40                    | The post is `Lady Constable`.                                                                                | The post is `WBP Constable / Lady Constable 2024` (the `en` drive name).                                                                                                                                                                                                                                                               | The drive file `wbp_cons_2024` has no key `posts` and no field `post_option`. No data gives the post of an application (P4, OQ-10).                                                                                                         |
| E3  | TC-R1-76-21, -22                    | The model has the watermark text and the barcode texts as values.                                            | The model has `watermark_tiles` (48 equal items) and the bar lists; the test decodes a bar list with the test decoder.                                                                                                                                                                                                                 | The template engine takes only the names of the field list, and the template draws bars, not the text.                                                                                                                                      |
| E4  | TC-R1-76-26                         | "Make the model with the language `bn`".                                                                     | `legacyDocumentModelOf` has no language input. The test compares the models of a `bn` and an `en` candidate, and TC-R1-76-17 shows that the `bn` HTML is the `en` HTML.                                                                                                                                                                | Lead decision L10: English only.                                                                                                                                                                                                            |
| E5  | TC-R1-76-36 (a)                     | The application `gender` is `X`.                                                                             | The stored form value `service_group` is `Q` (integration). The gender `X` is a unit case of the model (Task 6) and of TC-R1-76-12.                                                                                                                                                                                                    | The job makes the gender value of the view from the profile snapshot (`profileFormValues`), not from the column of the row, so `X` in the column does not reach the model. The planner did not run this path.                               |
| E6  | TC-R1-76-37                         | The test reads the spans of a telemetry memory and the Redis job data.                                       | `@prb/documents` makes no span and has no dependency on `@prb/telemetry`: a source test shows that the legacy code and the job add none (Task 11). The job data check uses the spy `add` of the sweep.                                                                                                                                 | There is no span to read in the package. The item adds no queue code.                                                                                                                                                                       |
| E7  | TC-R1-76-48                         | "No text piece is outside the printable area (15 mm margin)".                                                | Each text item that is not a watermark item is inside a margin of 8 mm. The watermark covers the full page.                                                                                                                                                                                                                            | The footer (checksum, `Page n of 2`) is 8 mm from the bottom, and the brief wants the watermark over the full page.                                                                                                                         |
| E8  | TC-R1-76-48                         | No limit for the text of page 2.                                                                             | A page 2 load of more than 3000 code points gives the permanent error `legacy_layout_overflow` (unit case in Task 6).                                                                                                                                                                                                                  | A drive file can have 20 declaration items of 2000 characters. That text cannot be on 1 page. The item refuses; it does not cut text silently (P8, OQ-11).                                                                                  |
| E9  | TC-R1-76-54                         | The encryption check.                                                                                        | Removed from this item. It moves to the follow-up item of OQ-4.                                                                                                                                                                                                                                                                        | Lead decision L3.                                                                                                                                                                                                                           |
| E10 | TC-R1-76-55                         | A unit test compares `ci.yml`, the migrations and the i18n texts with the merge base.                        | The automatic test checks: no PDF file, no skipped test, each test case ID, the same i18n key set. The comparison with the merge base is a command of Task 11 step 6, and the lead agent puts its result in the pull request.                                                                                                          | A CI checkout can be shallow, with no merge base.                                                                                                                                                                                           |
| E11 | TC-R1-76-18, -39                    | "recorded ... in the `test(red)` commit" (and a test with no product code).                                  | Tasks 1 and 9 are pin commits (`test(pin): ...`). They pass at once by design.                                                                                                                                                                                                                                                         | A pin of behaviour that must not change cannot be red.                                                                                                                                                                                      |
| E12 | TC-R1-76-27                         | `pending`: the 4 fee values are `''`.                                                                        | The same for a view with no fee. Added: `pending` with a fee of the view prints the fee on `Application Fees` and `Total Fees paid`.                                                                                                                                                                                                   | Lead decision L9.                                                                                                                                                                                                                           |
| E13 | TC-R1-76-07, -44                    | Bars of `0.19mm` (narrow) and `0.5mm` (wide), ratio 2.63, quiet zone `1.9mm`; the spaces have no fill (P5).  | The bars are whole CSS pixels (narrow `3px`, wide `8px`, quiet zone `30px`) in `.bc` with `transform: scaleX(0.2375)`. Drawn: narrow 0.19 mm, wide 0.50 mm (ratio 2.67), quiet zone 1.88 mm. The spaces are white (`.bc .s { background: #fff; }`). TC-R1-76-07 reads the `px` widths and the scale, and the ratio is 2.67.            | Chromium puts the edges of a box on whole CSS pixels: a bar of 0.72 px became 0 px or 1 px wide and 2 bars could touch (Task 10). White spaces: lead review of the PDF (the watermark showed between the bars).                             |
| E14 | TC-R1-76-43                         | Watermark colour `#d9d9d9` (P6).                                                                             | Watermark colour `#e3e3e3`. The test case does not change: each fill part (0.89) is from 0.75 to 0.95.                                                                                                                                                                                                                                 | Lead review of the PDF: a lighter watermark does not hide the values.                                                                                                                                                                       |
| E15 | TC-R1-76-48                         | Page 2 limits: up to 900 `f0`, up to 1500 `f1`, more than 3000 an error; each code point counts 1 time (P8). | Page 2 limits: up to 1300 `f0`, up to 1800 `f1`, more than 3000 the error `legacy_layout_overflow`. Each declaration item counts as whole lines of 100 code points. For the choice of the class the boards, the organisation and the NCO number count 2 times. Page 1 keeps 400 and 800. Education columns 22.5 %, 21 %, 36 %, 20.5 %. | Set with a real Chromium in Task 7: the 5 texts of `constable2024_v2` (950 code points) fit at 9.5 pt, and at each limit the page keeps its text above the footer. A short declaration item uses a full line; a narrow column wraps sooner. |
| E16 | TC-R1-76-48 (and the F4 model case) | The barcode of `F4` decodes to `*ABCDEFG241000000TE000229A*`.                                                | The barcode of `F4` decodes to `*ABCDEFG241000000TG000229A*`. TC-R1-76-05 (the function with the category `E`) keeps `ABCDEFG241000000TE000229A`.                                                                                                                                                                                      | `F4` is an EWS candidate on the test drive (`wbp_cons_2024`), which has no category option `E`: EWS gives the drive category `G` (OQ-8). New gap 13.                                                                                        |
| E17 | TC-R1-76-15                         | The 31-character key is `fake-secretvalue-mustnotshow-1`.                                                    | The 31-character key is `fake-secretvalue-mustnotshow-01`.                                                                                                                                                                                                                                                                             | The old literal has 30 characters.                                                                                                                                                                                                          |
| E18 | TC-R1-76-44                         | Exactly 1 barcode on each page, its text and its position.                                                   | Added: the barcode row is opaque. On each page, white spaces and black bars cover the x range from 5 pt before to 5 pt after the bars, with no gap.                                                                                                                                                                                    | Lead review of the PDF: a scanner must read no grey watermark text between the bars.                                                                                                                                                        |
| E19 | TC-R1-76-45                         | The positions of `H2` (top right, header of page 2, bottom left).                                            | Added: each `H2` stays inside the side margins of 15 mm (42.5 pt) of the page.                                                                                                                                                                                                                                                         | Lead review of the PDF: the checksum of page 1 went past the right margin.                                                                                                                                                                  |

## Gaps: legacy fields with no full source in the new system

The lead agent copies this list to the pull request.

1. **Post of the application.** No "Constable" or "Lady Constable" for an application of a drive
   with no field `post_option`. The form prints the drive name (P4).
2. **Bank Charge, Processing Charge, Transaction ID, channel, Transaction Date, amount in words.**
   No payment data (R1-18). Fee 0 prints `Rs. 0.00`; the box is left out.
3. **Post Graduation year.** No form field. The row has values only when the profile has a
   `post_graduation` row.
4. **Board and marks of a level that the profile does not have.** The year comes from the form
   value (`class_x_year`, `hs_year`, `graduation_year`); the board is empty; the marks are `/`.
5. **"Class X Pass".** No own answer. It is `Yes` when the profile has a `madhyamik` row or the
   form has `class_x_year`.
6. **"Able to Speak, Read & Write".** The profile has only `bengali` and `nepali`. The form prints
   the languages with the ability `read_write_speak`.
7. **Marital status.** The profile has only `unmarried` and `married`.
8. **Marital status, husband name, religion, community, marks and grade of a snapshot stored
   before R1-61.** Empty values.
9. **Ex-serviceman text of a drive with no field `service_group`.** Empty text; the code is `N`.
10. **Gender `T`.** No legacy code. The form uses `T` (OQ-3).
11. **Railway station.** Free text now; the master list is R1-77.
12. **Protection of the PDF** (print only). Not in this item (OQ-4).
13. **EWS on a drive with no category option `E`.** An EWS candidate of such a drive (for example
    `wbp_cons_2024`) has the drive category `G`, so the watermark, the barcode and the checksum
    print `G`, not `E` (OQ-8). `E` prints only when the drive category is `E`.

## Open questions for the owner

| No.   | Question                                                                                                    | What this plan does                                                                                                                                                                                                                           |
| ----- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OQ-1  | Store the checksum, or compute it again?                                                                    | Computes it at each render. No column. A change of the key gives a new PDF row at the next run of the job for an application; a stored PDF keeps its old checksum. A tool for staff to verify a checksum is not in this item.                 |
| OQ-2  | A barcode text with a character outside Code 39: refuse or clean?                                           | Refuses (`barcode_text_invalid`, no PDF).                                                                                                                                                                                                     |
| OQ-3  | The legacy code of the gender `T`.                                                                          | Prints `T`.                                                                                                                                                                                                                                   |
| OQ-4  | The protection (legacy: AES-128, print only).                                                               | Not in this item. Recommendation for a follow-up item: the `qpdf` command of Debian in the worker image (Apache-2.0), AES-256, print permitted, change and copy refused, a random owner password for each PDF.                                |
| OQ-5  | The source of the form title, and the default template.                                                     | A new optional drive-file key `formTitle.en`; absent: `APPLICATION FORM FOR THE POST OF <DRIVE NAME>`. The default template stays `application_pdf_standard`. A drive gets the legacy layout only with a new published version that names it. |
| OQ-6  | A Bengali version of the layout.                                                                            | English only. Bengali values print in Noto Sans Bengali.                                                                                                                                                                                      |
| OQ-7  | The fee lines and the transaction box of a `pending` or `paid` application.                                 | The fee of the view on 2 lines, the other 2 lines empty, no box. R1-18 adds the box.                                                                                                                                                          |
| OQ-8  | The category code of an EWS candidate in the 3 marks.                                                       | The drive category code (`G` for a general candidate with `ews` true). `E` only when the drive category is `E`. A drive with no category option `E` prints `G` (gap 13).                                                                      |
| OQ-9  | A production key that starts with `fake-`.                                                                  | The production worker does not start.                                                                                                                                                                                                         |
| OQ-10 | The post text ("Constable" for a man, "Lady Constable" for a woman in the legacy form).                     | The option label of `post_option`, else the drive name. A rule by gender needs an owner decision and a drive-file key.                                                                                                                        |
| OQ-11 | A page 2 text that is too long for 1 page (a long drive declaration).                                       | The job fails with `legacy_layout_overflow`. Alternative: a third page (the form is then not "2 pages").                                                                                                                                      |
| OQ-12 | The log line of a legacy error has the code but not the field name (the log fields of R1-17 do not change). | No new log field. If the owner permits a field `errorField` (a field name, never a value), a later change adds it.                                                                                                                            |

## Design conflicts

None. The item keeps design §12.2 rule 2 (a fixed field list, escaped values, no script, no
outside link), rule 4 (version 1 of the standard template does not change), rule 5 (the row
records the template code, the version and the digest of the source) and §12.3 (the worker reads
the print copies before the render).

## Owner decisions

| No. | Date       | Decision                                                                                                                                                                                                                                          |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 2026-12-18 | The owner accepts the 1 TDD gap of PR #107 (owner: "Yes, accept the TDD gap in #107"). The gap: in commits b910316 and 54e43da, the test and the code came in the same commit, with no `test(red)` commit first. The item gate finding is closed. |
