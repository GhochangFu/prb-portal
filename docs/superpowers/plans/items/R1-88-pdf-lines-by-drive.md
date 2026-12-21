# R1-88 The Drive File Chooses the Lines of the Legacy Application PDF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

This file is written in ASD-STE100 Simplified Technical English. Code, commands and names stay as
they are.

**Goal:** A drive file can have an optional top-level key `pdf`. The key gives the lines and the
examination rows that the legacy-layout application PDF (R1-76) prints, their order, and a label
(English and Bengali) for each line. A drive file with no key `pdf` gets exactly the PDF of today:
the same model, the same template version (`application_pdf_legacy` version 2), the same HTML and
the same source digest. The fixed parts of the layout (header, photo, signature, declaration,
watermark, Code 39, checksum) do not change. Source: owner answer EFR-Q15 of 2026-12-21.

**Architecture:** The item has 5 parts.

- **`@prb/drives`.** A new file `src/pdf.ts` checks the key `pdf` (form, limits, labels) and the
  meaning of each line (a form field, not a fixed field, not a duplicate). `DriveFacts` gets the
  optional key `pdf`. A file with no key `pdf` keeps its canonical text, its content hash and its
  facts. No file under `drives/` changes.
- **`@prb/documents`, template.** A new library template `application_pdf_legacy` version `3` with
  the model maker `legacy_lines`. Its HTML is the HTML of version 2 with 7 fixed blocks removed and
  1 list block (`pdf_lines`) added. Versions 1 and 2 do not change. The template engine does not
  change. `findTemplate` gets an option: a template with the model `legacy_lines` is found only
  with `{ lines: true }`.
- **`@prb/documents`, model.** A new file `src/legacy/lines.ts` (the value text of a line) and a new
  function `legacyLinesDocumentModelOf` in `src/legacy/model.ts`. `legacyDocumentModelOf` keeps its
  signature and its result.
- **`@prb/documents`, job.** `runApplicationPdf` selects the template with
  `{ lines: facts.pdf !== undefined }` and the model maker from `template.model`. The job data, the
  log fields, the audit values and the object key do not change.
- **Tests with a real Chromium.** A new spec `apps/portal/e2e/pdf/legacy-lines-render.spec.ts`. It
  also sets the page-fit limits (Task 8).

No migration. No new dependency. No new i18n key (the labels are in the drive file). No change to
`.github/workflows/ci.yml`, to an existing migration or to an existing i18n key. No new endpoint.

**Tech Stack:** TypeScript (ES modules, NodeNext), Node.js 24, Kysely, PostgreSQL 16, Zod, Vitest
with V8 coverage, Testcontainers (PostgreSQL, SeaweedFS), Playwright, `playwright-core` and
`pdfjs-dist` (both are in the lockfile).

**Spec:** `docs/superpowers/specs/2026-12-05-prb-portal-design.md` §12.2 (rules 1, 2, 4, 5, 6),
§12.3, §14, §16, §17.1. Requirement: the lead brief of R1-88 of 2026-12-21. Test cases:
`docs/superpowers/plans/items/R1-88-pdf-lines-by-drive.test-cases.md` (50 cases, TC-R1-88-01 to
TC-R1-88-50). The row of a test case is the source of each test: its Given, When and Then. The
section "Test-case edits (old -> new)" of this plan wins where they differ.

**Branch:** `item/R1-88-pdf-lines-by-drive` from `main` (`a7e47d3e` or later).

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
PLAYWRIGHT_CHROMIUM_PATH="$(command -v chromium)" pnpm --filter portal exec playwright test e2e/pdf/legacy-lines-render.spec.ts --project=chromium
PLAYWRIGHT_CHROMIUM_PATH="$(command -v chromium)" pnpm --filter portal exec playwright test e2e/pdf/legacy-render.spec.ts --project=chromium
PLAYWRIGHT_CHROMIUM_PATH="$(command -v chromium)" pnpm --filter portal exec playwright test e2e/pdf/render.spec.ts --project=chromium
pnpm lint && pnpm typecheck && pnpm format:check
```

The Playwright project `chromium` runs each spec of `apps/portal/e2e/pdf/`. The config starts
`next start`, so the portal build must exist before a Playwright command.

**Commits:** each commit message ends with the attribution lines that the lead brief gives for
this session.

---

## Planner decisions

The planner did not run a Chromium (the planner has no shell). Each size of P10 and P11 is a
start value from arithmetic on the CSS of the template. Task 8 measures them with a real Chromium
and gives the rule to follow when a measure fails.

| No. | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | **The form of the block.** An optional top-level key `pdf`: `{ "lines": [ { "field": "<form field ID>", "label": { "en": "...", "bn": "..." }, "hidden": "not_applicable" \| "omit" } ], "examinations": [ "madhyamik", ... ] }`. `lines` is required (1 entry or more). `hidden` is optional (default `not_applicable`). `examinations` is optional (default: `madhyamik`, `higher_secondary`, `graduation`, `post_graduation`, in this order). Reason: it is the pattern of `formTitle` and `templates` (1 key in `ROOT_KEYS`, 1 optional key of `DriveFacts`), so a file without the key keeps its hash. The facts get `pdf` only when the file has the key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| P2  | **No block gives the PDF of today, by the template version.** The source digest of the job holds the template code and the template version (`sourceDigestOf`). Thus a new highest version for each legacy drive makes each existing legacy PDF again, also when its HTML is byte-equal. The engine has no condition, so 1 version cannot print the fixed R1-76 rows for a model with no new key and leave them out for a model with the key. Decision: a drive with no block keeps version `2` and the model of `legacyDocumentModelOf` (no new key, not an empty list). A drive with the block gets version `3`. The second option of the brief (a version 3 whose HTML is byte-equal for the old model) is not possible for these 2 reasons.                                                                                                                                                                                                                                                                                                                                                                                            |
| P3  | **How the job finds version 3.** `DocumentTemplate.model` gets the value `legacy_lines`. `findTemplate(kind, code, library?, options?)`: with no option it skips each template with the model `legacy_lines` (each caller of today gets version 2); with `{ lines: true }` it gives only templates with the model `legacy_lines`. The job passes `{ lines: version.facts.pdf !== undefined }`. The job has no drive code and no template code in an `if` (R1-76 P1). A later change of the fixed layout adds a version 4 (model `legacy`) and a version 5 (model `legacy_lines`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P4  | **The block is legal only with the legacy template.** `templates.applicationPdf` must be `application_pdf_legacy`. Else 1 error at `pdf`: `needs_legacy_template`. Reason: the standard template prints each visible field of the form; a block that does nothing is a trap for the PRB admin.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P5  | **Fixed part and drive part.** Fixed (the same with and without the block): header, form title, checksum, barcodes, `Application Sl. No.`, letter, photo, `Post applied for`, `Name in Full`, `Gender`, `Category`, `Date of Birth`, father, mother, marital status, husband, mobile, email, the 2 address boxes, the header of page 2, `Class X Pass`, the head of the education table, language, community, religion, the 4 fee lines, declaration (with the strike rule of R1-76 P11), place, date, signature, `Edited on`, footers, page numbers, watermark. Drive part (only with the block): the education rows (the drive can remove and move them) and the lines (the drive can add, remove and move them). With the block, the 7 R1-76 blocks of the fields `ews`, `service_group` (with the service table), `msp` (area, discipline, from, to), `nco` (registration no.), `govt_employed` (organisation) and `criminal_case` do not print; a drive that wants them lists the fields as lines. Reason: these rows are constable rules; EFR has other rules.                                                                       |
| P6  | **Fields that a line cannot name.** `gender`, `category` and the birth date field of `rules.age` (`birthDateField`) print in the fixed part and go into the 3 security marks. A line for them gives `fixed_field`. Each other form field is legal, also the fields of the R1-76 rows and the year fields.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P7  | **The place of the lines.** 1 block on page 2, directly after the education table and before `Able to Speak, Read & Write`. Each line is `<p class="ln">{{label}} : <b>{{value}}</b></p>`, in the order of the file. Page 1 has no drive line. Reason: page 1 is the identity page and is almost full with 2 long addresses; page 2 has the room.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P8  | **The label.** The label is its own text in the block (`label.en`), not the label of the form field. Reason: a field label is a question for the candidate (`Are you a Meritorious Sports Person?`); a form line is a short name (`MSP`). The PDF is English only (R1-76 L10): `label.bn` is checked and stored in the facts, and not printed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P9  | **Value texts.** `yes_no`: `Yes` / `No`. `pick_list`: the `en` label of the option of the drive file; a code that is not an option prints as stored (R1-76). `number`: `value.toFixed(decimals)` with the `decimals` of the field (Latin digits, `.`, no grouping). `date`: `dd/mm/yyyy` (a calendar date; no time zone). `text`: as stored, byte-equal. A value of a wrong type: `''`. A visible field with no value: `''` (R1-76 L11: "print an empty value for a real gap"). A field hidden by `showIf` (not in `visibleFields`): `Not Applicable` (rule `not_applicable`) or no line (rule `omit`); a stored value of a hidden field never prints. The special texts of R1-76 do not apply to a line: `ews` false prints `No` (R1-76: `Not Applicable`), `service_years` 3 prints `3` (R1-76: `03`).                                                                                                                                                                                                                                                                                                                                   |
| P10 | **The count of lines.** `DRIVE_LIMITS.pdfLines` = `25`, `DRIVE_LIMITS.pdfLinesPerExamination` = `5`, `DRIVE_LIMITS.pdfLabelLength` = `100`. The largest count of lines of a file is `25 - 5 * (examinations - 1)`: 25, 20, 15 or 10 lines for 1, 2, 3 or 4 examination rows. More gives `too_many_lines` with `{ max }`. Reason: a candidate can have 4 board names of 200 code points; 1 such row is as high as 5 lines. With this rule, a list of the largest count with each line on 1 row fits page 2 for each candidate. A fixed limit that is safe for 4 rows (10) is too small for EFR, which prints 1 row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| P11 | **Page fit with the block.** The R1-15 / R1-76 rule stays: classes `f0`, `f1`, `f2`; no text is cut; never a third page; a page 2 that cannot hold its text gives the permanent error `legacy_layout_overflow`. Page 1 keeps the load rule of R1-76 with no change. Page 2 with the block has its own measure, because the R1-76 load counts code points and a short line uses a full row. Height of page 2 in units of 0.1 em: each education row, each line and each declaration item is a block of `13 * rows + gap` (gap: education 5, line 2, declaration 3); `rows` = `max(1, ceil(n / LINES_ROW[class]))` with `LINES_ROW` = `{ f0: 80, f1: 90, f2: 110 }`; `n` is 3 times the code points of the board (a column of 36 %), the code points of `label + ' : ' + value`, or of `number + ' ' + text`. A long name adds `13 * 2 * (rows(2 * name) - 1)` (it prints 2 times in a half column). The class is the first of `f0`, `f1`, `f2` whose height is not more than `PAGE_2_LINES_LIMITS` = `{ f0: 460, f1: 530, max: 700 }`. No class: `legacy_layout_overflow` (field `page2`). A long text value of a line can give this error. |
| P12 | **The model with the block.** `legacyLinesDocumentModelOf` gives the model of R1-76 without the 15 keys of the R1-76 drive rows (`ews_text`, `service_text`, `service_years`, `service_months`, `service_days`, `msp_text`, `msp_area`, `msp_discipline`, `msp_from`, `msp_to`, `exempted_text`, `nco_registration_no`, `employed_text`, `organisation`, `criminal_text`) and with the key `pdf_lines: { label: string; value: string }[]`. `education_rows` has only the chosen rows. Reason: the model is the record of the data that made the PDF (design §12.2 rule 5); it holds only what the PDF prints. A second function, not a new option of `legacyDocumentModelOf`: the return type of the old function does not change, so no test of R1-76 or R1-22 changes its code.                                                                                                                                                                                                                                                                                                                                                         |

## Global Constraints

Copied from the build plan. Each line applies to this item.

- A module never reads the tables of another module (spec §5.1). The item adds no SQL.
- Rules are data, not code (spec §8.2). The lines are data of the drive file version.
- No dynamic SQL from user input (spec §16).
- Each endpoint checks the login and the permission on the server (spec §16). The item adds no
  endpoint. TC-R1-88-39 shows that the download route of R1-17 guards the new PDF (Task 7).
- No secret in code, configuration files, tables, logs or test fixtures (spec §16). The test keys
  are `K1` and `K2` of R1-76 (they start with `fake-`).
- Every data change writes to the audit log (spec §14). The only data change is the insert of
  `application_document`; TC-R1-88-33 shows the audit rows (Task 6).
- Error responses show no technical detail (spec §16). An error of the new code holds a code and a
  field name or a path, never a value.
- Test data is synthetic. No connection to a legacy database.
- Owner rules of the brief: never log a candidate value; no candidate data in the repository;
  English and Bengali only; no change to `.github/workflows/ci.yml`, an existing migration or an
  existing i18n key; each file `drives/*/v*.json` gives the same results with no change.

## Review Focus

No line of the build plan Review Focus names R1-88. Line 4 ("forms and PDFs show Bengali text
correctly", test `renders Bengali name in PDF`) stays with R1-17 (TC-R1-17-90). That test must pass
with no change to its code (Task 8, step 7). TC-R1-88-47 is the Bengali check of the lines.

## Gates of `docs/process/delivery.md` §3

- **Audit:** TC-R1-88-33 (1 `audit_event` `application.pdf_made`, 1 `audit_change` insert, the
  chain check) and TC-R1-88-38 (no value in an audit row). Task 6.
- **Permission:** TC-R1-88-39 (no login `401`, another candidate `404`). Task 7.
- **Docs:** `README.md`, `packages/documents/README.md`. Task 9.
- **Coverage:** `packages/documents` and `packages/drives` 80 % of lines or more. The 95 %
  threshold of `src/legacy/codes.ts`, `marks.ts` and `code39.ts` stays.
- **TDD:** Tasks 1 and 7 are pin tasks (`test(pin): ...`). They pass at once by design. Tell the
  `test-reviewer` agent.

## File structure

```
packages/drives/src/pdf.ts                         new  checkPdf, checkPdfFields, maxPdfLines
packages/drives/src/limits.ts                      pdfLines, pdfLinesPerExamination, pdfLabelLength, PDF_EXAMINATIONS, PDF_LINES_TEMPLATE_CODES
packages/drives/src/types.ts                       PdfExamination, PdfLineFacts, PdfFacts, DriveFacts.pdf
packages/drives/src/facts.ts                       ROOT_KEYS, the call of checkPdf, facts.pdf
packages/drives/src/loader.ts                      the call of checkPdfFields
packages/drives/src/index.ts                       exports
packages/drives/test/support/pdf-block.ts          new  EFR_FIELDS, PDF_EFR, efrConfig, loadEfr, maxConfig
packages/drives/test/pdf-block-files.unit.test.ts  new  TC-02 (pin)
packages/drives/test/pdf-block-loader.unit.test.ts new  TC-01, -03 to -12
packages/documents/src/template/types.ts           DocumentTemplate.model: 'legacy_lines'
packages/documents/src/template/fields.ts          pdf_lines
packages/documents/src/library/lines-block.ts      new  withoutBlock
packages/documents/src/library/application-pdf-legacy.ts  LEGACY_LINES_APPLICATION_PDF (version 3)
packages/documents/src/library/index.ts            LIBRARY, MODELS, findTemplate option
packages/documents/src/legacy/lines.ts             new  lineValueOf, pdfLinesOf
packages/documents/src/legacy/model.ts             legacyLinesDocumentModelOf, the types, PAGE_2_LINES_LIMITS
packages/documents/src/model.ts                    sourceDigestOf: the type of input.model
packages/documents/src/html.ts                     the type of input.model
packages/documents/src/jobs/pdf-job.ts             the template option, the model selection
packages/documents/src/index.ts                    exports
packages/documents/src/test-support/legacy-seed.ts legacyDrive(edit?), legacyView(candidate, edit?)
packages/documents/src/test-support/efr-seed.ts    new  FT_EFR, H4, PDF_EFR, E1 to E4, efrDriveEdit, efrView, efrSeedOptions, maxDriveEdit
packages/documents/src/test-support/index.ts       exports
packages/documents/test/lines-golden.unit.test.ts  new  TC-13, -14 (pins)
packages/documents/test/lines-template.unit.test.ts new TC-14 (version 3), -31
packages/documents/test/lines-values.unit.test.ts  new  TC-18 to -23, -25, -27 (list part)
packages/documents/test/lines-model.unit.test.ts   new  TC-15, -16, -17, -19, -23 to -30, -32
packages/documents/test/legacy-lines-pdf-job.test.ts new TC-33 to -38, -40
packages/documents/test/support/world.ts           CANDIDATE_VALUES
packages/documents/test/legacy-template.unit.test.ts  1 changed line (LIBRARY length)
packages/documents/test/edited-on.unit.test.ts     1 changed line (LIBRARY length)
apps/api/test/pdf-download.test.ts                 TC-39 (pin)
apps/portal/e2e/pdf/legacy-lines-render.spec.ts    new  TC-41 to -49
apps/portal/e2e/pdf/golden/legacy-f1-en.json, legacy-f2-en.json  new  TC-43
packages/repo-tests/src/documents-source.test.ts   TC-50, TC-38 (source), TC-31 (source)
packages/documents/README.md, README.md, ROADMAP.md
docs/superpowers/plans/items/R1-88-pdf-lines-by-drive.test-cases.md   the edits of this plan
```

## Test world (the names of the test-case file, with the edits of this plan)

- `K1`, `K2`, `H2`, `FT1`, `T2`, `F1` to `F4`, `F4B`, `legacyDriveEdit`, `legacySeedOptions`,
  `seedImages`: as on `main` (`packages/documents/src/test-support/`).
- `DRV_L`: `drives/wbp_cons_2024/v2.json` in memory with `legacyDriveEdit` (no `pdf` block).
- `DRV_EFR`: `DRV_L` with `efrDriveEdit`: `formTitle.en` = `FT_EFR` =
  `APPLICATION FORM FOR THE POST OF RIFLEMAN IN EFR 2027`, the 10 fields `EFR_FIELDS` added at the
  end of `rules.form.fields` (section `service`), and `pdf` = `PDF_EFR`. No file under `drives/`
  changes.
- `EFR_FIELDS` (each with `label.en` and `label.bn`; the `bn` texts are drafts):

  | `id`                       | `type`      | Other keys                                                                                                                                                                   | `label.en` / `label.bn`                                |
  | -------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
  | `efr_community`            | `pick_list` | `required` true; options `gorkha` `Gorkha`, `rabha` `Rabha`, `meche` `Meche`, `kachari` `Kachari (Jharua)`, `koch_rajbansi` `Koch/Rajbanshi`, `garo` `Garo`, `jalda` `Jalda` | `Community (EFR)` / `সম্প্রদায় (ইএফআর)`                  |
  | `ex_agniveer`              | `yes_no`    | `required` true                                                                                                                                                              | `Ex-Agniveer` / `প্রাক্তন অগ্নিবীর`                       |
  | `agniveer_years`           | `number`    | `required` true; `showIf` `{ "op": "is_true", "field": "ex_agniveer" }`; `min` 0, `max` 4, `decimals` 0                                                                      | `Agniveer Service (Years)` / `অগ্নিবীর চাকরি (বছর)`     |
  | `ncc_certificate`          | `pick_list` | `required` false; options `a` `A Certificate`, `b` `B Certificate`, `c` `C Certificate`                                                                                      | `NCC Certificate` / `এনসিসি সার্টিফিকেট`                |
  | `computer_knowledge`       | `yes_no`    | `required` true                                                                                                                                                              | `Computer Knowledge` / `কম্পিউটার জ্ঞান`                 |
  | `driving_licence`          | `yes_no`    | `required` true                                                                                                                                                              | `Driving Licence` / `ড্রাইভিং লাইসেন্স`                  |
  | `driving_licence_no`       | `text`      | `required` true; `showIf` `{ "op": "is_true", "field": "driving_licence" }`; `maxLength` 20                                                                                  | `Driving Licence No.` / `ড্রাইভিং লাইসেন্স নং`           |
  | `driving_licence_valid_to` | `date`      | `required` true; the same `showIf`                                                                                                                                           | `Driving Licence Valid To` / `ড্রাইভিং লাইসেন্সের মেয়াদ` |
  | `height_cm`                | `number`    | `required` true; `min` 100, `max` 250, `decimals` 1                                                                                                                          | `Height (cm)` / `উচ্চতা (সেমি)`                         |
  | `village_bn`               | `text`      | `required` false; `maxLength` 100                                                                                                                                            | `Village (Bengali)` / `গ্রাম (বাংলা)`                   |

  The `bn` label of each option is a draft (for example `রাভা`). **Each Bengali text of a test
  drive goes through `.normalize('NFC')` in the support file.** The letter `য়` (U+09DF) is not NFC
  (Unicode composition exclusion): its NFC form is `য` + U+09BC, and the loader refuses a text that
  is not NFC.

- `PDF_EFR`: `examinations` `["madhyamik"]`; `lines` in this order (field, `label.en`, `label.bn`):
  1 `efr_community` `EFR Community` `ইএফআর সম্প্রদায়`; 2 `ex_agniveer` `Ex-Agniveer`
  `প্রাক্তন অগ্নিবীর`; 3 `agniveer_years` `Agniveer Service (Years)` `অগ্নিবীর চাকরি (বছর)`;
  4 `ncc_certificate` `NCC Certificate` `এনসিসি সার্টিফিকেট`; 5 `computer_knowledge`
  `Computer Knowledge` `কম্পিউটার জ্ঞান`; 6 `driving_licence` `Driving Licence` `ড্রাইভিং লাইসেন্স`;
  7 `driving_licence_no` `Driving Licence No.` `ড্রাইভিং লাইসেন্স নং`, `hidden` `omit`;
  8 `driving_licence_valid_to` `Driving Licence Valid To` `ড্রাইভিং লাইসেন্সের মেয়াদ`; 9 `height_cm`
  `Height (cm)` `উচ্চতা (সেমি)`; 10 `criminal_case` `Criminal Case` `ফৌজদারি মামলা`; 11 `village_bn`
  `Village (Bengali)` `গ্রাম (বাংলা)`.
- `E1`: application no. `EF27000001`; profile: name `BIKASH RABHA`, father `MANIK RABHA`, mother
  `SITA RABHA`, born `2003-04-15`, gender `male`, category `ST`, marital status `unmarried`,
  religion `hinduism`, community `null`, mobile `9876500011`, email `bikash.rabha@example.test`,
  the address of `F1.profile.address`, education 1 row (`madhyamik`, `WBBSE`, 2019, marks 61.25,
  grade `B`), language `bengali` `read_write_speak`. Form values: `service_group` `N`, `nco` false,
  `msp` false, `govt_employed` false, `criminal_case` false, `class_x_year` 2019, `efr_community`
  `rabha`, `ex_agniveer` true, `agniveer_years` 4, `ncc_certificate` `b`, `computer_knowledge`
  true, `driving_licence` true, `driving_licence_no` `WB-TEST-0099`, `driving_licence_valid_to`
  `2031-04-14`, `height_cm` 168.5, `village_bn` `কালচিনি`. Place `Testpur`, submitted at `T2`,
  language `en`, `paymentState` `not_required`.
- `E2`: as `E1`, application no. `EF27000002`, `ex_agniveer` false, no `agniveer_years`, no
  `ncc_certificate`, `computer_knowledge` false, `driving_licence` false, no `driving_licence_no`,
  no `driving_licence_valid_to`, `height_cm` 170, no `village_bn`.
- `E3`: as `E2`, application no. `EF27000003`, with the stored values `agniveer_years` 2,
  `driving_licence_no` `WB-OLD-0001`, `driving_licence_valid_to` `2030-01-01` (hidden fields).
- `E4`: as `E1`, application no. `EF27000004`, category `SC`, `efr_community` `koch_rajbansi`,
  profile community `rajbansi`.
- `L_E1` (11 pairs) and `L_E2` (10 pairs): as the table "Fixed values of the tests" of the
  test-case file.
- `H4`: the checksum of the message `EF27000001|BIKASH RABHA|15042003|9876500011|T|M` with `K1`.
  Make it 1 time, outside the product code, and put the result in `efr-seed.ts` as a literal:

  ```
  printf '%s' 'EF27000001|BIKASH RABHA|15042003|9876500011|T|M' | openssl dgst -sha256 -hmac 'fake-application-pdf-checksum-key-0001' | awk '{print toupper($NF)}'
  ```

  A test never calls `checksumOf` to get an expected value.

- `DRV_MAX(lines, examinations)`: `DRV_EFR` with 20 more `yes_no` fields `t01` to `t20`
  (`required` true, section `service`, no `showIf`, label `Test field 01` / `পরীক্ষা ক্ষেত্র ০১`),
  the given `examinations`, and `lines` = the first `lines` entries of (the 11 fields of `PDF_EFR`,
  then `t01` to `t20`). Each `label.en` is `longText('LINE LABEL', 100)` (exactly 100 code points,
  the last one not a space). Each `label.bn` is 100 code points of `'বাংলা '` repeated (the last
  one not a space, NFC). No entry has `hidden`.
- `EMAX`: the profile of `F4`, the form values of `E1` plus `t01` to `t20` true, application no.
  `EF27000009`. `EMAXB`: the same with the profile of `F4B`.
- `DRV_LONG`: `DRV_EFR` with 2 more `text` fields `remarks_1` and `remarks_2` (`required` false,
  `maxLength` 2000) and 2 more lines `Remarks 1` and `Remarks 2`. `ELONG`: `E1` with
  `remarks_1` = `remarks_2` = `'WB-SECRET-VALUE-' + 'X'.repeat(1984)` (2000 code points each).
- **Drive versions of the job tests.** The table `drive_config_version` is not cleaned between the
  tests of 1 file, and the seed uses `on conflict do nothing`. Thus each content has its own
  version number in `legacy-lines-pdf-job.test.ts`: `2` = `DRV_L` (`legacySeedOptions`); `11` =
  `DRV_EFR`; `12` = `DRV_EFR` with the lines in the reverse order and no line `height_cm`; `13` =
  `DRV_LONG`; `14` = `DRV_EFR` with the edit window of TC-R1-88-40.
- World: `useDocumentsWorld()` of `packages/documents/test/support/world.ts`. `CANDIDATE_VALUES`
  gets `BIKASH`, `RABHA`, `MANIK`, `SITA`, `9876500011`, `bikash.rabha@example.test`,
  `EF270000`, `BT030415NA`, `H4`, `WB-TEST-0099`, `WB-OLD-0001`, `WB-SECRET-VALUE`, `14/04/2031`,
  `2031-04-14`, `কালচিনি`, `168.5`.

---

### Task 1: Golden values of `main` (pins)

These tests are pins. They pass on `main` by design, and they must pass after each later task. The
task has no product code. The commit of this task is a pin commit, not a `test(red)` commit.

**Files:**

- Create: `packages/drives/test/pdf-block-files.unit.test.ts`
- Create: `packages/documents/test/lines-golden.unit.test.ts`
- Create: `packages/documents/test/legacy-lines-pdf-job.test.ts` (only the test of TC-R1-88-34)
- Create: `apps/portal/e2e/pdf/legacy-lines-render.spec.ts` (only the test of TC-R1-88-43)
- Create: `apps/portal/e2e/pdf/golden/legacy-f1-en.json`, `apps/portal/e2e/pdf/golden/legacy-f2-en.json`

**Interfaces (they exist on `main`; use them as they are):**

```ts
loadDriveConfig(bytes: Uint8Array, filePath: string): DriveConfigResult            // @prb/drives
loadDriveConfigText(text: string): DriveConfigResult
reportText(report: RunnerReport): string
legacyDocumentModelOf(view: DraftView, options: LegacyModelOptions): LegacyApplicationDocumentModel
sourceDigestOf(input: { model; images: { photo: string; signature: string }; template: { code: string; version: number }; language: Lang; editNo?: number }): string
applicationHtmlOf(input: { template: DocumentTemplate; language: Lang; model; images: { photo: Uint8Array; signature: Uint8Array } }): string
LEGACY_APPLICATION_PDF, LEGACY_APPLICATION_PDF_V2                                  // src/library/application-pdf-legacy.ts
legacyView(candidate: LegacyCandidate): DraftView; legacySeedOptions(candidate): SeedOptions; seedImages(): SeedImages
runApplicationPdf(deps: PdfJobDeps, data: DocumentJobData, run: { jobId: string; lastAttempt: boolean }): Promise<PdfJobResult>
```

- [ ] **Step 1: Record the values on the branch before each code change.** Write a script in the
      scratch folder (do not commit it). It imports from `packages/documents/dist` and
      `packages/drives/dist` after `pnpm --filter @prb/documents build` and prints:
  - `LM_F1`, `LM_F2`, `LM_F3`, `LM_F4`, `LM_F4B` =
    `JSON.stringify(legacyDocumentModelOf(legacyView(Fn), { formTitle: FT1, checksumKey: K1 }))`;
  - `LM_F1E` = the same for `F1` with `editedAt: new Date('2026-04-02T05:00:00.000Z')`;
  - `LS_F1_V1`, `LS_F1_V2`, `LS_F1E_V2`, `LS_F4B_V2` = SHA-256 hex of `applicationHtmlOf` with
    `LEGACY_APPLICATION_PDF` or `LEGACY_APPLICATION_PDF_V2`, the print copies of `seedImages()`,
    language `en` (`F4B`: `bn`), and the model of `LM_F1`, `LM_F1`, `LM_F1E`, `LM_F4B`;
  - `LT_V1`, `LT_V2` = SHA-256 hex of
    `texts.en.html + '\n' + texts.en.css + '\n' + texts.bn.html + '\n' + texts.bn.css` of version
    1 and of version 2;
  - `LD_F1` = `sourceDigestOf({ model: <the model of F1>, images: { photo: <base64 SHA-256 of seedImages().photo.print>, signature: <base64 SHA-256 of seedImages().signature.print> }, template: { code: 'application_pdf_legacy', version: 2 }, language: 'en' })`;
  - for each of the 8 files `drives/*/v*.json`: `loadDriveConfig(bytes, path).contentHash`.
- [ ] **Step 2: Write the pin of the drive files** in `pdf-block-files.unit.test.ts`:
  - `it('TC-R1-88-02 each committed drive file keeps its content hash, has no pdf facts and gives its committed report', ...)`:
    list the files as `driveFiles()` of `form-title-loader.unit.test.ts`; the list has exactly 8
    files; for each file: `loadDriveConfig` gives `ok` true; `contentHash` is equal to its literal
    of step 1 (a table `HASHES` in the test file) and to `contentHash` of its
    `v<n>.report.json`; `'pdf' in result.facts` is `false`; `result.canonicalText` does not
    contain `"pdf"`; `reportText(reportOf(...))` is byte-equal to the file `v<n>.report.json`
    (use the helpers of `test/acceptance/committed.ts`, as
    `seat-matrix-report.unit.test.ts` line 149 and `v2-candidates.unit.test.ts` line 162 do).
- [ ] **Step 3: Write the unit pins** in `lines-golden.unit.test.ts`:
  - `it('TC-R1-88-13 a drive with no pdf block gives the model of main: a failure here means each existing legacy PDF is made again', ...)`:
    each of the 6 `JSON.stringify(model)` texts is equal to its literal (`toBe`); no model has the
    own key `pdf_lines`; `education_rows` of each has 4 rows with the examinations
    `Madhyamik (Class X)`, `Higher Secondary (10+2)`, `Graduation`, `Post Graduation`;
    `fit_page_1` of `F4` is `f2`.
  - `it('TC-R1-88-14 versions 1 and 2 of application_pdf_legacy keep their text and their HTML', ...)`:
    the 4 HTML hashes and the 2 text hashes are equal to their literals.
- [ ] **Step 4: Write the job pin** in `legacy-lines-pdf-job.test.ts` (copy `setup`, `job`, `run`,
      `spyStore`, `seedLegacy` and `ALLOWED_LOG_FIELDS` of `legacy-pdf-job.test.ts`):
  - `it('TC-R1-88-34 a drive with no pdf block keeps version 2 and the digest of main; the PDF is not made again', ...)`:
    seed `F1` with `legacySeedOptions(F1)`; `setup(w, { checksumKey: K1 })`; the first run gives
    `{ status: 'made' }`; the row has `template_code` `application_pdf_legacy`,
    `template_version` `2` and `source_digest` `LD_F1`; the SHA-256 hex of `renderer.calls[0]` is
    `LS_F1_V2`; 2 more runs give `{ status: 'exists' }`; 1 row, 1 object
    (`w.documentObjectCount()`), 1 `audit_event` `application.pdf_made`; `store.puts` has 1 key.
- [ ] **Step 5: Record the e2e golden files.** In a scratch spec (do not commit it), render `F1`
      and `F2` with `legacyHtmlOf` and `pdfOf` of `legacy-render.spec.ts`. Write for each PDF a
      JSON file
      `{ "pageCount": n, "pages": ["<text of page 1>", "<text of page 2>"], "images": [...pdfImages], "fonts": [<the font names without the 6-letter subset prefix, sorted>] }`
      (the page text is `linesText(page).join('\n')`, without the watermark). The files are JSON
      text, not PDF.
- [ ] **Step 6: Write the e2e pin** in `legacy-lines-render.spec.ts` (copy the helpers
      `legacyHtmlOf`, `pagesOf`, `linesText`, `missingInOrder`, `findAll` of
      `legacy-render.spec.ts`; they are not exported):
  - `test('TC-R1-88-43 the PDF of a drive with no pdf block is the PDF of main', ...)`: for `F1`
    and `F2`: the page count, the text of each page, the image list and the font list are equal to
    the golden file.
- [ ] **Step 7: Run.** `pnpm --filter @prb/drives test`, `pnpm --filter @prb/documents test`, the
      Playwright command of `legacy-lines-render.spec.ts`. Expected: pass.
- [ ] **Step 8: Commit.** `test(pin): TC-R1-88-02, TC-R1-88-13, TC-R1-88-14, TC-R1-88-34, TC-R1-88-43 golden values of main`.

### Task 2: `@prb/drives`: the key `pdf`

**Files:**

- Create: `packages/drives/src/pdf.ts`
- Modify: `packages/drives/src/limits.ts`, `types.ts`, `facts.ts`, `loader.ts`, `index.ts`
- Create: `packages/drives/test/support/pdf-block.ts`,
  `packages/drives/test/pdf-block-loader.unit.test.ts`

**Interfaces:**

```ts
// limits.ts: 3 new keys of DRIVE_LIMITS
/** R1-88: the largest count of PDF lines (a drive with 1 examination row). */
pdfLines: 25,
/** R1-88: each examination row after the first takes the room of this count of lines. */
pdfLinesPerExamination: 5,
/** R1-88: the largest label of a PDF line, in code points. */
pdfLabelLength: 100,

/** R1-88: the examination rows that `pdf.examinations` can name, in the default order. */
export const PDF_EXAMINATIONS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'] as const;
/** R1-88: the template codes that print the lines of `pdf`. */
export const PDF_LINES_TEMPLATE_CODES = ['application_pdf_legacy'] as const;

// types.ts
export type PdfExamination = 'madhyamik' | 'higher_secondary' | 'graduation' | 'post_graduation';
/** R1-88: 1 line of the legacy application PDF. */
export interface PdfLineFacts {
  field: string;
  label: { en: string; bn: string };
  /** The rule for a field that `showIf` hides. */
  hidden: 'not_applicable' | 'omit';
}
export interface PdfFacts {
  lines: PdfLineFacts[];
  examinations: PdfExamination[];
}
// DriveFacts
/** R1-88: the lines of the legacy application PDF. Absent: the file has no `pdf`. */
pdf?: PdfFacts;

// pdf.ts
/** 25 - 5 * (examinations - 1). */
export function maxPdfLines(examinations: number): number;
/** The key `pdf`: `null` when it is absent, `undefined` when it has an error. */
export function checkPdf(root: JsonObject, errors: ErrorList): PdfFacts | null | undefined;
/** The meaning of each line against the form fields of the rules. */
export function checkPdfFields(rules: RuleConfig | null, pdf: PdfFacts | null, errors: ErrorList): void;
```

Use the helpers that exist: `isObject`, `checkKeys`, `required`, `codePoints` of `facts.ts`;
`childPath`, `echo` of `errors.ts`; `EDIT_PROFILE_FIELDS` of `edit-window.ts`. `pdf.ts` imports no
file of Node.js (the bundle test of the package).

The rules of `checkPdf` (1 error for 1 fault; the path is in the table):

| Fault                                                                                                                                          | Path                            | Code                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------- |
| `pdf` is not an object                                                                                                                         | `pdf`                           | `invalid_value`             |
| a key that is not `lines` or `examinations` (`checkKeys`)                                                                                      | `pdf.<key>` (long key: `pdf`)   | `unknown_key`               |
| no `lines`                                                                                                                                     | `pdf.lines`                     | `missing`                   |
| `lines` is not a list, or has 0 entries, or more than `DRIVE_LIMITS.pdfLines` entries (the entries are not checked)                            | `pdf.lines`                     | `invalid_value`             |
| an entry is not an object                                                                                                                      | `pdf.lines[i]`                  | `invalid_value`             |
| a key of an entry that is not `field`, `label`, `hidden`                                                                                       | `pdf.lines[i].<key>`            | `unknown_key`               |
| no `field` / `field` is not a text or is `''`                                                                                                  | `pdf.lines[i].field`            | `missing` / `invalid_value` |
| no `label` / `label` is not an object                                                                                                          | `pdf.lines[i].label`            | `missing` / `invalid_value` |
| a key of `label` that is not `en` or `bn`                                                                                                      | `pdf.lines[i].label.<key>`      | `unknown_key`               |
| no `en` or no `bn` / not a text                                                                                                                | `pdf.lines[i].label.en` (`.bn`) | `missing` / `invalid_value` |
| the trimmed text is `''`                                                                                                                       | the same                        | `missing_label`             |
| a space at the start or the end, or a character of `/[\u0000-\u001f\u007f]/`                                                                   | the same                        | `invalid_value`             |
| `value.length > 200` or `codePoints(value) > 100`                                                                                              | the same                        | `too_long` `{ max: 100 }`   |
| `hidden` is not `not_applicable` or `omit`                                                                                                     | `pdf.lines[i].hidden`           | `invalid_value`             |
| `examinations` is not a list, or has 0 entries, or more than 4 entries                                                                         | `pdf.examinations`              | `invalid_value`             |
| an entry of `examinations` is not in `PDF_EXAMINATIONS`                                                                                        | `pdf.examinations[i]`           | `invalid_value`             |
| an entry of `examinations` that an earlier entry has                                                                                           | `pdf.examinations[i]`           | `duplicate`                 |
| `lines` and `examinations` have no error, and `lines.length > maxPdfLines(examinations.length)`                                                | `pdf.lines`                     | `too_many_lines` `{ max }`  |
| `pdf` has no error, `checkTemplates` gave no error, and `templates?.applicationPdf` is not in `PDF_LINES_TEMPLATE_CODES` (also no `templates`) | `pdf`                           | `needs_legacy_template`     |

`checkFacts` calls `checkPdf` after `checkFormTitle`, makes the template check of the last row
(it has the result of `checkTemplates`), and sets `facts.pdf` only when the result is an object.
`ROOT_KEYS` gets `'pdf'`. The text that is not NFC gets `not_nfc` from `checkNfc` of the loader
(no new code). A JSON key that is 2 times in an object gets `duplicate_key` from the JSON parser.

The rules of `checkPdfFields` (the loader calls it in `checkRules`, after `checkEditFields`, with
`checked.facts?.pdf ?? null`). For each line, in order, the first rule that applies:

1. the field is not a form field of `rules.form.fields`: `pdf.lines[i].field` `unknown_field` with
   `{ field }` (`echo`: no param for a text of more than 64 units);
2. the field is `EDIT_PROFILE_FIELDS.gender`, `EDIT_PROFILE_FIELDS.category` or
   `rules.age?.birthDateField`: `fixed_field`;
3. an earlier valid line has the field: `duplicate`.

- [ ] **Step 1: Write the test support** `test/support/pdf-block.ts`: `EFR_FIELDS`, `PDF_EFR`
      (the values of "Test world"), `efrConfig(change?: (config: JsonObject) => void): JsonObject`
      (`committed('wbp_cons_2024', 'v2.json')` with `templates`, `formTitle`, the fields and `pdf`,
      then `change`), `loadEfr(change?)` = `loadDriveConfigText(JSON.stringify(efrConfig(change)))`,
      `maxConfig(lines: number, examinations: string[])` (`DRV_MAX`). A helper
      `errorsOf(result)` gives `{ path, code, params }` of each error.
- [ ] **Step 2: Write the failing tests** in `pdf-block-loader.unit.test.ts`. Use `setAt` and
      `removeAt` of `test/support/edit.ts`. Each "exactly 1 error" is `toEqual([{ ... }])` on the
      full error list.
  - `it('TC-R1-88-01 a drive file with a pdf block loads and gives the facts in the order of the file', ...)`:
    `ok` true; `facts.pdf.lines` has 11 entries; each `field`, `label.en`, `label.bn` is equal to
    `PDF_EFR`; `hidden` is `omit` at index 6 and `not_applicable` at each other index;
    `facts.pdf.examinations` is `['madhyamik']`; `Object.isFrozen` is true for `facts.pdf`,
    `facts.pdf.lines`, `facts.pdf.lines[0]` and `facts.pdf.lines[0].label`; a push to
    `facts.pdf.lines` throws `TypeError`.
  - `it('TC-R1-88-03 a line for an unknown field fails the check with the field ID only', ...)`:
    `lines[0].field` in turn `efr_comunity`, `photo`, `document.caste_certificate`,
    `address.permanent.line`: exactly 1 error `pdf.lines[0].field` `unknown_field` with params
    `{ field: <the ID> }`; `''`: exactly 1 error `invalid_value`; `'a'.repeat(65)`: exactly 1
    error `unknown_field` with params `{}`.
  - `it('TC-R1-88-04 a field that is 2 times in the lines is a duplicate', ...)`: a 12th line for
    `ex_agniveer` (label `Agniveer`): exactly 1 error `pdf.lines[11].field` `duplicate`; lines for
    `ex_agniveer` at index 1, 2 and 5: exactly 2 errors, at `pdf.lines[2].field` and
    `pdf.lines[5].field`.
  - `it('TC-R1-88-05 gender, category and the birth date are fixed; each other form field can be a line', ...)`:
    a 12th line for `gender`, `category`, `birth_date` in turn: exactly 1 error
    `pdf.lines[11].field` `fixed_field`; 9 more lines for `ews`, `service_group`, `service_years`,
    `msp`, `nco`, `govt_employed`, `govt_organisation`, `class_x_year`, `hs_year` (20 lines, 1
    examination): `ok` true.
  - `it('TC-R1-88-06 the label of a line: both languages, 1 to 100 code points, NFC', ...)`:
    `D100` = `'D'.repeat(100)`; `B100` = `'ক'.repeat(100)`; `B99E` = `'ক'.repeat(99) + '😀'`.
    `lines[0].label` in turn: absent: `pdf.lines[0].label` `missing`; `"EFR"`:
    `pdf.lines[0].label` `invalid_value`; `{ en: 'EFR' }`: `pdf.lines[0].label.bn` `missing`;
    `en` `''` and `'   '`: `pdf.lines[0].label.en` `missing_label`; `en` `' EFR Community'`:
    `invalid_value`; `en` `D100`, `bn` `B100`, `bn` `B99E`: `ok` true; `en` `D100 + 'X'` and `bn`
    `B100 + 'ক'`: `too_long` with params `{ max: 100 }`; `bn` `'ক\u09c7\u09be'` (the NFD form of
    `কো`): `pdf.lines[0].label.bn` `not_nfc`; `en` `'EFR\u0000'`: `invalid_value`; a key `hi`:
    `pdf.lines[0].label.hi` `unknown_key`. Each failing case: exactly 1 error.
  - `it('TC-R1-88-07 the count of lines: 1 to 25, and less with more examination rows', ...)`:
    `maxConfig`: `lines` `[]`: exactly 1 error `pdf.lines` `invalid_value`; 1 line: `ok`; 25 lines
    with 1 examination: `ok`; 26 lines with 1 examination: exactly 1 error `pdf.lines`
    `invalid_value`; no key `lines`: `pdf.lines` `missing`; 4 examinations with 10 lines: `ok`;
    with 11 lines: exactly 1 error `pdf.lines` `too_many_lines` with params `{ max: 10 }`; 2
    examinations with 20 lines: `ok`; with 21 lines: `too_many_lines` `{ max: 20 }`; 3
    examinations with 15 lines: `ok`; with 16: `too_many_lines` `{ max: 15 }`.
    `maxPdfLines(1)` to `maxPdfLines(4)` are `25, 20, 15, 10`.
  - `it('TC-R1-88-08 the rule of a hidden field is not_applicable or omit', ...)`: `lines[2].hidden`
    absent and `not_applicable`: `facts.pdf.lines[2].hidden` is `not_applicable`, the 2 facts are
    `toEqual`, the 2 canonical texts are different; `omit`: `omit`; `blank`, `''`, `true`, `OMIT`:
    exactly 1 error `pdf.lines[2].hidden` `invalid_value`.
  - `it('TC-R1-88-09 the examination rows: 1 to 4 known names in the order of the file', ...)`:
    the cases with 4 examinations use `efrConfig` with the last line (`village_bn`) removed (10
    lines). Absent: `['madhyamik', 'higher_secondary', 'graduation', 'post_graduation']`;
    `['madhyamik']`: kept; `['post_graduation', 'madhyamik', 'graduation', 'higher_secondary']`:
    kept in this order; `[]` and the 5 entries: exactly 1 error `pdf.examinations`
    `invalid_value`; `['class_xii']`, `['Madhyamik']`, `[1]`: `pdf.examinations[0]`
    `invalid_value`; `['madhyamik', 'madhyamik']`: `pdf.examinations[1]` `duplicate`;
    `'madhyamik'`: `pdf.examinations` `invalid_value`.
  - `it('TC-R1-88-10 a wrong type, an unknown key or a repeated key of the block is refused and never throws', ...)`:
    `pdf` `[]`, `'x'`, `null`: `pdf` `invalid_value`; `pdf.lines` `{}`: `pdf.lines`
    `invalid_value`; `pdf.lines[0]` `'efr_community'`: `pdf.lines[0]` `invalid_value`;
    `pdf.lines[0].field` `5`: `pdf.lines[0].field` `invalid_value`; `pdf.order` `1`: `pdf.order`
    `unknown_key`; `pdf.lines[0].page` `2`: `pdf.lines[0].page` `unknown_key`; a key of 65
    characters in `pdf`: exactly 1 error `pdf` `unknown_key`; a JSON text with the key `lines` 2
    times in `pdf` (build the text by hand): `pdf.lines` `duplicate_key`. No call throws.
  - `it('TC-R1-88-11 the block needs the legacy template', ...)`: no key `templates`, and
    `templates.applicationPdf` `application_pdf_standard`: exactly 1 error `pdf`
    `needs_legacy_template`; `application_pdf_legacy`: `ok`; `application_pdf_unknown`: exactly 1
    error `templates.applicationPdf` `unknown_template`.
  - `it('TC-R1-88-12 the block is a part of the content hash of the version', ...)`: the file as
    written and the file with the keys of each line object in another order
    (`{ hidden, label, field }`): the same `canonicalText` and `contentHash`; the label
    `Ex Agniveer` at line 2: another hash; lines 5 and 6 in the other order: another hash.
- [ ] **Step 3: Run.** `pnpm --filter @prb/drives test`. Expected failure: each case fails with
      the error `pdf` `unknown_key` of `checkKeys` (and `maxPdfLines` is not exported).
- [ ] **Step 4: Commit.** `test(red): TC-R1-88-01, TC-R1-88-03 to TC-R1-88-12`.
- [ ] **Step 5: Write the code** of `limits.ts`, `types.ts`, `pdf.ts`, `facts.ts`, `loader.ts`.
      Export from `index.ts`: `PDF_EXAMINATIONS`, `PDF_LINES_TEMPLATE_CODES`, `maxPdfLines`, and
      the types `PdfFacts`, `PdfLineFacts`, `PdfExamination`.
- [ ] **Step 6: Run.** `pnpm --filter @prb/drives test`, `pnpm --filter @prb/drives run test:browser`
      (the bundle test), `pnpm typecheck`. Expected: pass. TC-R1-88-02 (Task 1) passes with no
      change. If the JSON parser of the package refuses the text `'EFR\u0000'` before the check,
      keep the code of the parser as the expected code of that case and write it in
      "Test-case edits" of the pull request.
- [ ] **Step 7: Commit.** `feat(drives): the optional key pdf gives the lines of the legacy application PDF (R1-88)`.

### Task 3: The template `application_pdf_legacy` version 3 and `findTemplate`

**Files:**

- Create: `packages/documents/src/library/lines-block.ts`
- Modify: `packages/documents/src/library/application-pdf-legacy.ts`,
  `packages/documents/src/library/index.ts`, `packages/documents/src/template/types.ts`,
  `packages/documents/src/template/fields.ts`
- Create: `packages/documents/test/lines-template.unit.test.ts`
- Modify (1 line each): `packages/documents/test/legacy-template.unit.test.ts` line 71,
  `packages/documents/test/edited-on.unit.test.ts` line 73

**Interfaces:**

```ts
// template/types.ts
model?: 'standard' | 'legacy' | 'legacy_lines';

// template/fields.ts, in APPLICATION_PDF_FIELDS, after `edited`
// R1-88: the lines that the drive file chooses (the model of legacyLinesDocumentModelOf). Only
// version 3 of application_pdf_legacy uses the list.
pdf_lines: list({ label: TEXT, value: OPTIONAL_TEXT }),

// library/lines-block.ts
/** The HTML without `block`. Throws Error('lines_block_anchor') when the block is not exactly 1
 *  time in the HTML (a check at the load of the library). */
export function withoutBlock(html: string, block: string): string;

// library/application-pdf-legacy.ts
/** Version 3 (R1-88): version 2 without the 7 R1-76 drive blocks, with the list `pdf_lines`. */
export const LEGACY_LINES_APPLICATION_PDF: DocumentTemplate;   // code 'application_pdf_legacy', version 3, kind 'application_pdf', model 'legacy_lines'

// library/index.ts
const MODELS: readonly unknown[] = [undefined, 'standard', 'legacy', 'legacy_lines'];
export const LIBRARY = Object.freeze([STANDARD_APPLICATION_PDF, LEGACY_APPLICATION_PDF, STANDARD_APPLICATION_PDF_V2, LEGACY_APPLICATION_PDF_V2, LEGACY_LINES_APPLICATION_PDF]);
/**
 * The template of the code with the highest version, or undefined. A template with the model
 * 'legacy_lines' (R1-88) is found only with `lines: true`; then no other template is found.
 */
export function findTemplate(
  kind: TemplateKind,
  code: string,
  library: readonly DocumentTemplate[] = LIBRARY,
  options: { lines?: boolean } = {},
): DocumentTemplate | undefined;
```

The HTML of version 3 is `HTML_V2` after these edits, in this order (the edits 1 to 7 with
`withoutBlock`; the edit 8 with `withEditedBlock(html, anchor, block)` of `edited-block.ts`, which
puts `block` before `anchor`). Each removed block is the exact text of the constant `HTML`. The
blocks 2 to 7 are full lines, each with its line break at the end (28 lines in total):

1. the text ` <span class="gap">EWS : <b>{{ews_text}}</b></span>` (a part of the line of
   `Category`; the line stays);
2. the block `<div class="cols c2">` that holds `Ex-ServiceMen/ HG in KP/ CV in KP` and the table
   `.svc` (10 lines);
3. the block `<div class="cols c3">` of `MSP`, `Area`, `Discipline` (5 lines);
4. the block `<div class="cols c2">` of `Date From`, `Date To` (4 lines);
5. the block `<div class="cols c2">` of `Do you belong to exempted category?` (4 lines);
6. the block `<div class="cols c2">` of `Employed in any Government Organisation` (4 lines);
7. the line `<p class="row">Have you ever been subjected to a criminal investigation ...</p>`
   (1 line);
8. add before the anchor
   `  <p class="row">Able to Speak, Read &amp; Write : <b>{{languages_text}}</b></p>` the block
   `  {{#each pdf_lines}}\n  <p class="ln">{{label}} : <b>{{value}}</b></p>\n  {{/each}}\n`
   (3 lines).

The CSS of version 3 is `cssOf(fontStack)` plus the line `.ln { margin: 0.2em 0; }`. The `en` and
`bn` texts have the same HTML; the font stacks are those of version 2.

- [ ] **Step 1: Write the failing tests** in `lines-template.unit.test.ts`:
  - `it('TC-R1-88-31 the library has version 3 of the legacy template for the lines; findTemplate gives it only with lines', ...)`:
    `LIBRARY` has 5 templates; `validateLibrary(LIBRARY)` throws nothing; `checkTemplate` of the
    `en` and `bn` texts of versions 1, 2 and 3 of `application_pdf_legacy` is `[]`;
    `findTemplate('application_pdf', 'application_pdf_legacy')` is `LEGACY_APPLICATION_PDF_V2`;
    `findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, { lines: true })` is
    `LEGACY_LINES_APPLICATION_PDF` with `version` `3` and `model` `'legacy_lines'`;
    `findTemplate('application_pdf', 'application_pdf_standard')` has version `2`;
    `findTemplate('application_pdf', 'application_pdf_standard', LIBRARY, { lines: true })` is
    `undefined`; `findTemplate(..., { lines: false })` is the result with no option; a change of
    `LEGACY_LINES_APPLICATION_PDF.version` or of its `texts.en.html` throws `TypeError`; the
    codes of `LIBRARY` are exactly `application_pdf_standard` and `application_pdf_legacy` (no
    code has `efr`); the names of `DOCUMENT_FIELDS.application_pdf` (with the names in a list or
    a group, as `namesOf` of `legacy-template.unit.test.ts`) include `pdf_lines`, and no name
    includes `aadhaar`, `password`, `token`, `key` or `secret`.
  - `it('TC-R1-88-14 version 3 is version 2 without the 7 drive blocks and with the block of the lines', ...)`:
    `v3.en.html` has 0 of each of `ews_text`, `service_text`, `service_years`, `msp_text`,
    `msp_area`, `msp_discipline`, `msp_from`, `msp_to`, `exempted_text`, `nco_registration_no`,
    `employed_text`, `organisation`, `criminal_text`, `class="svc"`; it has exactly 1
    `{{#each pdf_lines}}`, and its index is after the text `</table>` of the education table
    (`class="edu"`) and before `Able to Speak`. The line check: `a` = the lines of `v2.en.html`;
    `b` = the lines of `v3.en.html` without the 3 lines of the block of edit 8; in `a`, the line
    of `Category` is changed to `    <p>Category : <b>{{category_text}}</b></p>`; then each line
    of `b` is a line of `a`, in the same order (a subsequence check), and `a` has exactly 28
    lines more than `b`. `v3.bn.html` is `v3.en.html`; `v3.en.css` is
    `v2.en.css + '.ln { margin: 0.2em 0; }\n'`; the hashes `LT_V1` and `LT_V2` of Task 1 do not
    change.
- [ ] **Step 2: Change the 2 existing asserts.** `expect(LIBRARY).toHaveLength(4)` becomes
      `toHaveLength(5)` in `legacy-template.unit.test.ts` (TC-R1-76-17) and in
      `edited-on.unit.test.ts` (TC-R1-22-92 (a)), each with the comment
      `// R1-88: version 3 of application_pdf_legacy (the lines of the drive file).` Change no
      other line of these files. The lead agent lists the 2 lines in the pull request ("changed
      existing tests").
- [ ] **Step 3: Run.** `pnpm --filter @prb/documents test`. Expected failure:
      `LEGACY_LINES_APPLICATION_PDF` is not exported; the library has 4 templates.
- [ ] **Step 4: Commit.** `test(red): TC-R1-88-14 (version 3), TC-R1-88-31`.
- [ ] **Step 5: Write the code.**
- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`, `pnpm typecheck`. Expected: pass. The
      pins of Task 1 pass with no change.
- [ ] **Step 7: Commit.** `feat(documents): version 3 of application_pdf_legacy prints the lines of the drive file (R1-88)`.

### Task 4: The value text of a line

**Files:**

- Modify: `packages/documents/src/test-support/legacy-seed.ts`,
  `packages/documents/src/test-support/index.ts`
- Create: `packages/documents/src/test-support/efr-seed.ts`
- Create: `packages/documents/src/legacy/lines.ts`
- Create: `packages/documents/test/lines-values.unit.test.ts`

**Interfaces:**

```ts
// test-support/legacy-seed.ts: 1 new optional parameter each; with no argument the result is the result of main
export function legacyDrive(edit?: (config: Record<string, unknown>) => void); // `edit` runs after legacyDriveEdit
export function legacyView(
  candidate: LegacyCandidate,
  edit?: (config: Record<string, unknown>) => void,
): DraftView;

// test-support/efr-seed.ts
export const FT_EFR: string;
export const H4: string;
export const EFR_FIELDS: Record<string, unknown>[];
export const PDF_EFR: Record<string, unknown>;
export const E1: LegacyCandidate;
export const E2: LegacyCandidate;
export const E3: LegacyCandidate;
export const E4: LegacyCandidate;
export const EMAX: LegacyCandidate;
export const EMAXB: LegacyCandidate;
export const ELONG: LegacyCandidate;
/** legacyDriveEdit is not a part: legacyDrive and the seed run it first. Sets formTitle, the fields and `pdf`. */
export function efrDriveEdit(config: Record<string, unknown>): void;
export function maxDriveEdit(
  lines: number,
  examinations: readonly string[],
): (config: Record<string, unknown>) => void;
export function longDriveEdit(config: Record<string, unknown>): void;
/** The facts and rules of DRV_EFR; `edit` runs after efrDriveEdit. */
export function efrDrive(edit?: (config: Record<string, unknown>) => void): {
  facts: DriveFacts;
  rules: RuleConfig;
};
/** The submitted view of the candidate on DRV_EFR (with `edit`). */
export function efrView(
  candidate: LegacyCandidate,
  edit?: (config: Record<string, unknown>) => void,
): DraftView;
/** As legacySeedOptions, for DRV_EFR. Default configVersion 11. `edit` runs after legacyDriveEdit and efrDriveEdit. */
export function efrSeedOptions(
  candidate: LegacyCandidate,
  extra?: { configVersion?: number; edit?: (config: Record<string, unknown>) => void },
): SeedOptions;
/** A copy of the candidate with other form values (`undefined` removes a value). */
export function withValues(
  candidate: LegacyCandidate,
  values: Record<string, unknown>,
): LegacyCandidate;

// legacy/lines.ts (no log line; no import of @prb/telemetry)
type FormField = FormModel['fields'][number]; // FormModel of @prb/application
/** The text of a stored value of a form field (R1-88 P9). '' for no value or a value of a wrong type. */
export function lineValueOf(field: FormField, value: unknown): string;
/** The text of a field that `showIf` hides, with the rule `not_applicable`. */
export const NOT_APPLICABLE = 'Not Applicable';
/** The pairs of the lines of the block, in the order of the block. A hidden field: NOT_APPLICABLE, or no pair with the rule `omit`. */
export function pdfLinesOf(view: DraftView, pdf: PdfFacts): { label: string; value: string }[];
```

`lineValueOf`: `yes_no`: `true` gives `Yes`, `false` gives `No`, else `''`. `pick_list`: a text,
a number or a yes/no value: the `en` label of the option with that code, else `String(value)`;
`''` gives `''`; another type gives `''`. `number`: a finite number gives
`value.toFixed(field.decimals)`, else `''`. `date`: a text `YYYY-MM-DD` gives `dd/mm/yyyy` by the
parts of the text (no `Date` object); another text prints as stored; not a text gives `''`.
`text`: a text prints as stored; not a text gives `''`.

`pdfLinesOf`: for each line: the field is not in `view.visibleFields`: `omit` gives no pair, else
`{ label: line.label.en, value: NOT_APPLICABLE }` (the stored value is not read). The field is
visible: `{ label: line.label.en, value: lineValueOf(field, view.values[line.field]) }` (a field
that is not in `view.form.fields`: `''`).

- [ ] **Step 1: Write the test support** (`legacy-seed.ts`, `efr-seed.ts`, `index.ts`) with the
      values of "Test world". Run `pnpm --filter @prb/documents test`: each test of `main` and
      the pins of Task 1 pass (the new parameters are optional).
- [ ] **Step 2: Write the failing tests** in `lines-values.unit.test.ts`. A helper
      `linesOf(candidate, edit?)` = `pdfLinesOf(efrView(candidate, edit), efrDrive(edit).facts.pdf)`;
      a helper `valueOf(candidate, label, edit?)` gives the value of the pair with the label.
  - `it('TC-R1-88-18 a yes/no value prints Yes or No; no value and a wrong type print empty', ...)`:
    on a copy of `DRV_EFR` where `computer_knowledge` has `required` false:
    `computer_knowledge` true, false, removed, `'true'`: `Yes`, `No`, `''`, `''`.
  - `it('TC-R1-88-19 a pick-list value prints the en label of the option of the drive file', ...)`:
    `efr_community` `rabha`, `kachari`, `koch_rajbansi`, `jalda`, `''`, `old_code`: `Rabha`,
    `Kachari (Jharua)`, `Koch/Rajbanshi`, `Jalda`, `''`, `old_code`.
  - `it('TC-R1-88-20 a number prints with the decimals of the field', ...)`: `agniveer_years` 0,
    1, 4: `0`, `1`, `4`; `height_cm` 100, 168.5, 170, 249.9, 250: `100.0`, `168.5`, `170.0`,
    `249.9`, `250.0`; `height_cm` `'170'` (a text): `''`.
  - `it('TC-R1-88-21 a date prints dd/mm/yyyy with no time zone change', ...)`:
    `driving_licence_valid_to` `2031-04-14`, `2000-02-29`, `2026-12-31`, `2027-01-01`, `''`:
    `14/04/2031`, `29/02/2000`, `31/12/2026`, `01/01/2027`, `''`. Run the 4 dates also with
    `process.env.TZ` set to `America/Los_Angeles` in the test (set it back in `finally`).
  - `it('TC-R1-88-22 a text prints as stored, also Bengali text', ...)`: `driving_licence_no`
    `WB-TEST-0099`; `village_bn` in turn `কালচিনি`, `'জ\u09dfগাঁ'` (with U+09DF), `'শ\u09cd\u200dরী রাম'`
    (with U+200D), `Kalchini`, a text of 100 code points: each value is `toBe` the stored value
    (no normalization, no trim, no cut).
  - `it('TC-R1-88-23 a field that showIf hides prints Not Applicable or no line; its stored value never prints', ...)`:
    `linesOf(E2)` is exactly `L_E2` (10 pairs; `Agniveer Service (Years)` and
    `Driving Licence Valid To` have `Not Applicable`; no pair has the label
    `Driving Licence No.`); `linesOf(E3)` is `toEqual(linesOf(E2))`;
    `JSON.stringify(linesOf(E3))` has no `WB-OLD-0001`, no `01/01/2030`, no `2030-01-01`.
  - `it('TC-R1-88-25 the lines are in the order of the block', ...)`: `linesOf(E1)` is exactly
    `L_E1`; with the 11 lines in the reverse order the result is `L_E1` in the reverse order.
  - `it('TC-R1-88-27 the label of a line is the en text of the block, not the label of the form field', ...)`:
    the first pair of `linesOf(E1)` has the label `EFR Community` (the field label is
    `Community (EFR)`); `JSON.stringify(linesOf(E1))` has no `label.bn` text of `PDF_EFR`;
    `efrDrive().facts.pdf.lines[0].label.bn` is `'ইএফআর সম্প্রদায়'.normalize('NFC')`.
- [ ] **Step 3: Run.** `pnpm --filter @prb/documents test`. Expected failure: the module
      `src/legacy/lines.ts` is not there.
- [ ] **Step 4: Commit.** `test(red): TC-R1-88-18 to TC-R1-88-23, TC-R1-88-25, TC-R1-88-27 (the value texts)`.
- [ ] **Step 5: Write the code** of `lines.ts`.
- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`. Expected: pass.
- [ ] **Step 7: Commit.** `feat(documents): the value text of a line of the legacy form (R1-88)`.

### Task 5: The model with the lines and its page fit

**Files:**

- Modify: `packages/documents/src/legacy/model.ts`, `packages/documents/src/model.ts`,
  `packages/documents/src/html.ts`, `packages/documents/src/index.ts`
- Create: `packages/documents/test/lines-model.unit.test.ts`

**Interfaces:**

```ts
// legacy/model.ts
/** The 15 keys of the R1-76 drive rows. The model of a drive with a `pdf` block has none of them. */
export type LegacyDriveRowKey =
  | 'ews_text'
  | 'service_text'
  | 'service_years'
  | 'service_months'
  | 'service_days'
  | 'msp_text'
  | 'msp_area'
  | 'msp_discipline'
  | 'msp_from'
  | 'msp_to'
  | 'exempted_text'
  | 'nco_registration_no'
  | 'employed_text'
  | 'organisation'
  | 'criminal_text';

export type LegacyLinesApplicationDocumentModel = Omit<
  LegacyApplicationDocumentModel,
  LegacyDriveRowKey
> & {
  /** The lines of the drive file, in its order. */
  pdf_lines: { label: string; value: string }[];
};

export interface LegacyLinesModelOptions extends LegacyModelOptions {
  /** `facts.pdf` of the drive version. */
  pdf: PdfFacts; // of @prb/drives
}

/** R1-88 P11: the code points of a full row of page 2 at each class. */
export const LINES_ROW = { f0: 80, f1: 90, f2: 110 } as const;
/** R1-88 P11: the largest height of the education rows, the lines and the declaration of page 2, in 0.1 em. Set with a real Chromium (Task 8). */
export const PAGE_2_LINES_LIMITS = { f0: 460, f1: 530, max: 700 } as const;

/**
 * The model of the legacy form of a drive with a `pdf` block (R1-88). The view must be a submitted
 * view: else Error('view_not_submitted'). Throws LegacyFormError as legacyDocumentModelOf. It
 * never logs. Always English.
 */
export function legacyLinesDocumentModelOf(
  view: DraftView,
  options: LegacyLinesModelOptions,
): LegacyLinesApplicationDocumentModel;

// model.ts (sourceDigestOf) and html.ts (applicationHtmlOf): the type of `model` becomes
// ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel

// index.ts
export { legacyDocumentModelOf, legacyLinesDocumentModelOf } from './legacy/model.js';
export type {
  LegacyLinesApplicationDocumentModel,
  LegacyLinesModelOptions,
} from './legacy/model.js';
```

`legacyDocumentModelOf(view, options)` keeps its signature and gives the same object as on `main`
(the pins of Task 1). Move the parts that both functions use into private functions of `model.ts`
(the marks, the post, the addresses, the fees, the languages, the religion, the declarations with
the strike rule, the page 1 load). The new function:

- `education_rows`: 1 row for each entry of `options.pdf.examinations`, in that order, with the
  row rule of R1-76 (the profile row of the level; else the year of the year field, board `''`,
  marks `/`);
- `class_x_pass`: the rule of R1-76;
- `pdf_lines`: `pdfLinesOf(view, options.pdf)`;
- `fit_page_1`: the rule of R1-76 with no change;
- `fit_page_2`: the rule P11. `rows(n, c)` = `Math.max(1, Math.ceil(n / LINES_ROW[c]))`. Height
  of the class `c`: the sum over the education rows of `13 * rows(3 * cp(board), c) + 5`, plus the
  sum over the lines of `13 * rows(cp(label) + 3 + cp(value), c) + 2`, plus the sum over the
  declaration items of `13 * rows(cp(number) + 1 + cp(text), c) + 3`, plus
  `13 * 2 * (rows(2 * cp(name), c) - 1)` (`cp` = the count of code points). The class is `f0` when
  the height of `f0` is not more than `PAGE_2_LINES_LIMITS.f0`; else `f1` when the height of `f1`
  is not more than `.f1`; else `f2` when the height of `f2` is not more than `.max`; else
  `throw new LegacyFormError('legacy_layout_overflow', 'page2')`. The R1-76 limit of 3000 does not
  apply to this function;
- the 3 marks read `gender`, `category` and `service_group` as R1-76, also when no line lists
  them; the strike rule reads `govt_employed` as R1-76;
- `edited`: as R1-76 (`options.editedAt`).

- [ ] **Step 1: Write the failing tests** in `lines-model.unit.test.ts`. Helpers:
      `modelOf(candidate, edit?)` =
      `legacyLinesDocumentModelOf(efrView(candidate, edit), { formTitle: efrDrive(edit).facts.formTitle?.en, checksumKey: K1, pdf: efrDrive(edit).facts.pdf })`;
      `htmlOf(candidate, language = 'en', edit?)` = `applicationHtmlOf` with
      `findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, { lines: true })` and the
      print copies of `seedImages()`; `bodyOf` and `count` of `legacy-template.unit.test.ts`;
      `decoded` of `legacy-model.unit.test.ts`. A helper `heightOf(model, c)` is a copy of the
      formula P11 in the test file, with the literals 13, 5, 2, 3 and 80, 90, 110. A helper
      `fitOf(model)` gives the class of the formula with the limits of `PAGE_2_LINES_LIMITS`. A
      helper `pdfFor(short: number, longRows: number, c)` gives a hand-made `PdfFacts` with
      `examinations` `['madhyamik']`, `short` lines of the field `computer_knowledge` (label `A`)
      and, when `longRows` is more than 0, 1 line of the field `remarks_1` (label `R`); the test
      sets the value of `remarks_1` to `'WB-SECRET-VALUE-' + 'X'`s so that the line has exactly
      `longRows` rows at the class `c`. `linesAt(target, c)` finds `short` and `longRows` with
      `heightOf(...) === target` (a short line adds 15, a row of the long line adds 13; try
      `longRows` from 0 to 15). Use `efrView(candidate, longDriveEdit)` for these cases; the model
      function does not check the count of the lines.
  - `it('TC-R1-88-15 an EFR-like drive gives the lines of the block in order, with the fixed values', ...)`:
    `modelOf(E1).pdf_lines` is exactly `L_E1`; `form_title` is `FT_EFR`; `name` `BIKASH RABHA`;
    `gender_text` `Male`; `category_text` `ST`; `date_of_birth` `15/04/2003`; the model has none
    of the 15 keys of `LegacyDriveRowKey` (`Object.hasOwn` false for each); its other keys are
    exactly the keys of `LM_F1` without the 15, plus `pdf_lines`.
  - `it('TC-R1-88-16 the education table has only the chosen examination rows, in the order of the block', ...)`:
    `E1`: `education_rows` is exactly
    `[{ examination: 'Madhyamik (Class X)', year: '2019', board: 'WBBSE', marks: '61.25 / B' }]`
    and `class_x_pass` is `Yes`; with `examinations` `['higher_secondary', 'madhyamik']`: 2 rows,
    first `{ examination: 'Higher Secondary (10+2)', year: '', board: '', marks: '/' }`, then the
    Madhyamik row; `E2` with `education: []` in the profile: 1 row
    `{ examination: 'Madhyamik (Class X)', year: '2019', board: '', marks: '/' }`, `class_x_pass`
    `Yes`.
  - `it('TC-R1-88-17 the fixed parts of the legacy layout print; the R1-76 drive rows do not', ...)`:
    the body of `htmlOf(E1)` has, in this order (`indexOf` from the last place):
    `WEST BENGAL POLICE RECRUITMENT BOARD`, `FT_EFR`, `Application Sl. No.`, `<p>To</p>`,
    `The Chairman`, `Post applied for :`, `Name in Full :`, `Gender :`, `Category :`,
    `Date of Birth :`, `Father's Name :`, `Mother's Name :`, `Marital Status :`,
    `Husband Name :`, `Mobile :`, `Email :`, `Complete Mailing Address`, `Permanent Address`,
    `Page 1 of 2`, `Educational Qualification : Class X Pass :`, `Name of Examination`,
    `Year of Passing (YYYY)`, `Name of the Board / Council / University`, `Marks % / Grade`,
    the 11 texts `<p class="ln">{label} : <b>{escaped value}</b></p>` of `L_E1`,
    `Able to Speak, Read &amp; Write :`, `Your Community :`, `Religion :`, `Application Fees :`,
    `Bank Charge :`, `Processing Charge :`, `Total Fees paid :`, `Declaration :`, `Place :`,
    `Date :`, `Full signature of the candidate (only in Long Hand)`, `Page 2 of 2`. (The labels
    are fixed text of the template: only a value is escaped.) The body has 0 of `EWS :`,
    `Ex-ServiceMen/ HG in KP/ CV in KP`, `Service Experience Details`, `MSP :`, `Date From :`,
    `Do you belong to exempted category?`, `Employed in any Government Organisation`,
    `Have you ever been subjected to a criminal investigation`, `Higher Secondary (10+2)`,
    `Graduation`.
  - `it('TC-R1-88-19 the line of the EFR community and the fixed row of the profile community do not change each other', ...)`:
    `modelOf(E4)`: the pair `EFR Community` has `Koch/Rajbanshi`; `community` is
    `t('en', 'profile.community.rajbansi')`; the HTML has both.
  - `it('TC-R1-88-23 the model of a candidate with stale values of hidden fields has no such value', ...)`:
    `modelOf(E2).pdf_lines` is exactly `L_E2`; `JSON.stringify(modelOf(E3))` has no `WB-OLD-0001`,
    no `01/01/2030`, no `2030-01-01`; `modelOf(E3).pdf_lines` is `toEqual(modelOf(E2).pdf_lines)`.
  - `it('TC-R1-88-24 a visible field with no value prints the label, the colon and an empty value', ...)`:
    `modelOf(E2)`: `NCC Certificate` and `Village (Bengali)` have `''`; the body of `htmlOf(E2)`
    has `<p class="ln">NCC Certificate : <b></b></p>` and
    `<p class="ln">Village (Bengali) : <b></b></p>`, and 0 of `Not given`, `null`, `undefined`;
    `Not Applicable` is exactly 2 times in the body.
  - `it('TC-R1-88-25 the HTML has the lines in the order of the block', ...)`: with the lines in
    the reverse order, `pdf_lines` is `L_E1` reversed, and in the body the index of each label is
    less than the index of the next label.
  - `it('TC-R1-88-26 the watermark, the barcodes and the checksum are the same with and without a pdf block', ...)`:
    `F1`: `a` = `legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1 })`; `b`
    = `legacyLinesDocumentModelOf` of `legacyView(F1, edit)` where `edit` sets `pdf` to 4 lines
    (`ews`, `service_group`, `msp`, `criminal_case`) and `examinations` `['madhyamik']`:
    `watermark_tiles` (48 items `PC990731HN`), `barcode_page_1`, `barcode_page_2` and `checksum`
    are `toEqual` in `a` and `b`; the barcodes decode to `*TV26000001FC990731A*` and
    `*TV26000001FC990731B*`; `checksum` is `H2`. `E1`: the model with the block and
    `legacyDocumentModelOf(efrView(E1), ...)` (the same drive, the block not used): watermark
    `BT030415NA`, barcodes `*EF27000001MT030415A*` and `*EF27000001MT030415B*`, checksum `H4` in
    both.
  - `it('TC-R1-88-27 the en and the bn HTML have the same English lines; no label.bn text prints', ...)`:
    the bodies of `htmlOf(E1, 'en')` and `htmlOf(E1, 'bn')` are equal; both have
    `EFR Community : <b>Rabha</b>` and 0 of `Community (EFR)`; no body has a `label.bn` text of
    `PDF_EFR`.
  - `it('TC-R1-88-28 a label and a value with HTML or template characters are text', ...)`: line 1
    label `<b>EFR</b> & "Community"`, line 2 label `{{name}}`, line 3 label
    `{{#each watermark_tiles}}x{{/each}}`, `driving_licence_no` `<script>x</script>` (a copy of
    the drive where the field has `maxLength` 30): the body has
    `&lt;b&gt;EFR&lt;/b&gt; &amp; &quot;Community&quot; : <b>`, exactly 1 `{{name}} : <b>`,
    exactly 1 `{{#each watermark_tiles}}x{{/each}} : <b>`, and `&lt;script&gt;x&lt;/script&gt;`;
    0 `<script`; 0 `<b>EFR`; 0 `BIKASH RABHA : <b>`; `checkTemplate` of the `en` text of version
    3 is `[]`.
  - `it('TC-R1-88-29 the class of page 2 follows the height of the education rows, the lines and the declaration', ...)`:
    with `linesAt`: height of `f0` exactly `PAGE_2_LINES_LIMITS.f0`: `fit_page_2` `f0`; `.f0 + 1`:
    `f1`; height of `f1` exactly `.f1`: `f1`; `.f1 + 1`: `f2`; height of `f2` exactly `.max`:
    `f2` (no error). `modelOf(E1).fit_page_2` is `fitOf(modelOf(E1))`. `fit_page_1` of `E1` is
    the same with 1 line and with the 11 lines, and the class of page 2 with 1 line is not larger
    than with 25 lines (`maxDriveEdit(25, ['madhyamik'])`, candidate `E1` with `t01` to `t20`
    true). `F1` on `DRV_L` with `legacyDocumentModelOf`: `fit_page_1` and `fit_page_2` of
    `LM_F1`.
  - `it('TC-R1-88-30 a page 2 that cannot hold the lines is refused with no value in the error', ...)`:
    height of `f2` exactly `PAGE_2_LINES_LIMITS.max + 1`:
    `expectLegacyError(() => ..., 'legacy_layout_overflow', 'page2', ['WB-SECRET-VALUE', 'BIKASH'])`
    (the helper of `test/support/legacy-error.ts`); `isPermanentDocumentError(documentJobErrorOf(error))`
    is true; `message`, `String(error)`, `stack` and `JSON.stringify(error)` have no
    `WB-SECRET-VALUE`, no `BIKASH`, no `Remarks`.
  - `it('TC-R1-88-32 the model of an edit has the line Edited on and the new value', ...)`:
    `withValues(E1, { computer_knowledge: false })` with
    `editedAt: new Date('2026-04-02T05:00:00.000Z')`: `edited` is
    `[{ text: '02 Apr 2026 10:30:00' }]`; `Computer Knowledge` has `No`; the other 10 pairs are as
    `L_E1`; the HTML has `Edited on 02 Apr 2026 10:30:00` 2 times. `E1` with no `editedAt`:
    `Object.hasOwn(model, 'edited')` is false; `Computer Knowledge` has `Yes`; the HTML has 0
    `Edited on`.
  - `it('a view that is not submitted is refused', ...)`: a draft view gives
    `Error('view_not_submitted')` (the pattern of `legacy-model.unit.test.ts` line 555).
- [ ] **Step 2: Run.** `pnpm --filter @prb/documents test`. Expected failure:
      `legacyLinesDocumentModelOf` is not exported.
- [ ] **Step 3: Commit.** `test(red): TC-R1-88-15 to TC-R1-88-17, TC-R1-88-19, TC-R1-88-23 to TC-R1-88-30, TC-R1-88-32 (the model)`.
- [ ] **Step 4: Write the code** of `model.ts`, the 2 types of `model.ts` and `html.ts`, and the
      exports of `index.ts`.
- [ ] **Step 5: Run.** `pnpm --filter @prb/documents test`, `pnpm typecheck`. Expected: pass. The
      pins TC-R1-88-13 and TC-R1-88-14 and each test of `legacy-model.unit.test.ts`,
      `legacy-template.unit.test.ts`, `edited-on.unit.test.ts` pass with no change to their code
      (except the 2 lines of Task 3).
- [ ] **Step 6: Commit.** `feat(documents): the legacy model with the lines of the drive file and its page fit (R1-88)`.

### Task 6: The PDF job with a `pdf` block

**Files:**

- Modify: `packages/documents/src/jobs/pdf-job.ts`
- Modify: `packages/documents/test/support/world.ts` (`CANDIDATE_VALUES`)
- Modify: `packages/documents/test/legacy-lines-pdf-job.test.ts`

**Interfaces:**

```ts
// jobs/pdf-job.ts, in runOnDrive
const template = findTemplate(
  'application_pdf',
  version.facts.templates?.applicationPdf ?? DEFAULT_APPLICATION_PDF_TEMPLATE,
  deps.library ?? LIBRARY,
  // R1-88: a drive version with a `pdf` block gets the template of the lines.
  { lines: version.facts.pdf !== undefined },
);

// modelOf: the return type and PdfSource.model get LegacyLinesApplicationDocumentModel
//   template.model === 'legacy' or 'legacy_lines': no deps.checksumKey -> DocumentJobError('checksum_key_missing')
//   'legacy':       legacyDocumentModelOf(view, { formTitle: facts.formTitle?.en, checksumKey, editedAt })        (no change)
//   'legacy_lines': facts.pdf === undefined -> throw new DocumentJobError('template_invalid');
//                   else legacyLinesDocumentModelOf(view, { formTitle: facts.formTitle?.en, checksumKey, editedAt, pdf: facts.pdf })
//   else            documentModelOf(view, language, { editedAt })                                                  (no change)
```

The job data (`{ driveCode, applicationId }`), the log fields, the audit `newValue`, the error
codes and the object key do not change. The job has no new log line. The file `pdf-job.ts` keeps
no drive code and no template code (the source check of TC-R1-76-17).

- [ ] **Step 1: Extend the test world.** Add the values of "Test world" to `CANDIDATE_VALUES` of
      `world.ts` (import `H4` from `efr-seed.ts`). A helper `seedEfr(w, candidate, extra?, account?)`
      in the test file = `w.seed` with `efrSeedOptions(candidate, extra)` (the pattern of
      `seedLegacy`).
- [ ] **Step 2: Write the failing tests** in `legacy-lines-pdf-job.test.ts`
      (`setup(w, { checksumKey: K1 })` for each):
  - `it('TC-R1-88-33 a drive with a pdf block gets the legacy PDF with its lines, with the audit rows', ...)`:
    `seedEfr(w, E1)`; `{ status: 'made' }`; 1 row with `template_code` `application_pdf_legacy`,
    `template_version` `3`, `language` `en`, `size_bytes` and `sha256` of the object,
    `object_key` matching `^documents/drive_a/[a-z2-7]{26}$`; the HTML of `renderer.calls[0]` has
    the 11 texts `<p class="ln">{label} : <b>{escaped value}</b></p>` of `L_E1` in order, exactly
    1 `Madhyamik (Class X)`, 0 `Higher Secondary (10+2)`, `BT030415NA`, `H4`, and no `K1`; 1
    `audit_event` `application.pdf_made` with `new_value` exactly
    `{ applicationId, templateCode: 'application_pdf_legacy', templateVersion: 3, language: 'en', sizeBytes }`;
    1 `audit_change` insert of `application_document` with the same `txid`; `checkAuditChain`
    passes (the call of TC-R1-76-32).
  - `it('TC-R1-88-35 the lines come from the drive version of the application, never from the job data', ...)`:
    `E1` on version 11; run: the HTML has the 11 lines in the order of `PDF_EFR`, with
    `Height (cm) : <b>168.5</b>`. `E2` (own account mobile and e-mail) on version 12 (reverse
    order, no line `height_cm`); run: the HTML has 0 `Height (cm)`, and `Village (Bengali)` is
    before `EFR Community`. A second run for `E1` gives `{ status: 'exists' }`; the 2 rows have
    different `source_digest` values. The job data of each run is exactly
    `{ driveCode, applicationId }`.
  - `it('TC-R1-88-36 2 runs at the same time make 1 PDF with the lines', ...)`: 20 new applications
    (`E1` with the application numbers `EF27000101` to `EF27000120`, each with its own account
    mobile and e-mail), each with `Promise.all` of 2 runs: 1 `made` and 1 `exists`, 1 row, 1
    object, 1 `audit_event`, no error; 2 later runs of 1 application give `exists`.
  - `it('TC-R1-88-37 a page 2 that cannot hold the lines fails at once with a permanent code and no value', ...)`:
    `seedEfr(w, ELONG, { configVersion: 13, edit: longDriveEdit })`; `run(jobId, false)`;
    `errorOf(...)` has the code `legacy_layout_overflow`; `isPermanentDocumentError(error)` is
    true; no row, no object, no `audit_event`; exactly 1 line `application_pdf_failed` whose keys
    are all in `FAILED_FIELDS` (`event`, `driveCode`, `applicationId`, `jobId`, `templateCode`,
    `templateVersion`, `language`, `errorCode`, `errorName`), with `templateVersion` `3`; no log
    text and no `error.message` has `WB-SECRET-VALUE`, `BIKASH` or `Remarks`.
  - `it('TC-R1-88-38 no log line, audit row or job data holds a line value, a label or a security mark', ...)`:
    `E1`, `E2`, `E3` (own accounts): made, then exists; 1 call of `runDocumentsSweep` with a spy
    `add` (the setup of TC-R1-76-37); `w.expectNoCandidateValue()`; each `audit_change` row of
    `application_document` has no value of `CANDIDATE_VALUES`; each log line has only keys of
    `ALLOWED_LOG_FIELDS`; no log line has a key `pdfLines`, `label` or `value`; each call of the
    spy `add` got exactly `{ driveCode, applicationId }`.
  - `it('TC-R1-88-40 the PDF of an edit has the lines of the new values and the line Edited on', ...)`:
    `seedEfr(w, E1, { configVersion: 14, edit })` where `edit` sets
    `editWindow.fields` to
    `['computer_knowledge', 'driving_licence', 'driving_licence_no', 'driving_licence_valid_to']`;
    run (made). Then, by SQL as the owner (the pattern of `editByOwner` of
    `edited-on-pdf.test.ts`): `extra_fields.driving_licence` = `false`, `edit_count` = 1, and 1
    `application_edit` row with `edited_at` `2026-04-02T05:00:00.000Z` (the stored values
    `driving_licence_no` and `driving_licence_valid_to` stay). Run with
    `{ driveCode, applicationId, editNo: 1 }`: `{ status: 'made' }`; 2 rows, both with
    `template_version` `3`; the first object is still there; the HTML of the second call has
    `Driving Licence : <b>No</b>`, `Driving Licence Valid To : <b>Not Applicable</b>`, 0
    `Driving Licence No.`, 0 `WB-TEST-0099`, and `Edited on 02 Apr 2026 10:30:00`; 2 `audit_event`
    rows `application.pdf_made`.
- [ ] **Step 3: Run.** `pnpm --filter @prb/documents test`. Expected failure: the job gives
      version 2 and the model of R1-76 for `DRV_EFR` (the row has `template_version` 2; the HTML
      has no `class="ln"`). TC-R1-88-34 passes (a pin).
- [ ] **Step 4: Commit.** `test(red): TC-R1-88-33, TC-R1-88-35 to TC-R1-88-38, TC-R1-88-40`.
- [ ] **Step 5: Write the code** of `pdf-job.ts`.
- [ ] **Step 6: Run.** `pnpm --filter @prb/documents test`, `pnpm --filter worker test`,
      `pnpm typecheck`. Expected: pass. Each test of `pdf-job.test.ts`, `legacy-pdf-job.test.ts`,
      `edited-on-pdf.test.ts`, `edit-jobs.test.ts` and `sweep-job.test.ts` passes with no change.
- [ ] **Step 7: Commit.** `feat(documents): the PDF job prints the lines of the drive version (R1-88)`.

### Task 7: The download route serves the PDF with the lines only to its owner

The route `GET /candidate/v1/drives/:driveCode/application/pdf` of R1-17 has no change. This task
adds 1 test. It has no product code; if the test fails, stop and tell the lead agent.

**Files:**

- Modify: `apps/api/test/pdf-download.test.ts`

- [ ] **Step 1: Write the test** (copy the helper `legacyCandidate` of the file as
      `efrCandidate`, with `efrSeedOptions(E1)`):
      `it('TC-R1-88-39 the PDF of a drive with a pdf block goes only to its owner', ...)`: seed `E1`
      (account `P30`) and make its PDF with `runApplicationPdf` (`checksumKey: K1`, the fake
      renderer); seed a second candidate `P31` with a submitted application and no PDF. No
      cookie: `401` with the body `{ error: 'unauthorized', requestId }`. `P31` with
      `?applicationNo=EF27000001`: `404` `pdf_not_ready`; the body has no `EF27000001`, no
      `BIKASH` and no `WB-TEST-0099`. `P30`: `302`; the bytes of the link have the `sha256` of
      the row whose `template_version` is `3`; `Content-Disposition` is
      `attachment; filename="EF27000001.pdf"`; exactly 1 `audit_event`
      `application.pdf_downloaded`, for `P30`.
- [ ] **Step 2: Run.** `pnpm --filter api test -- pdf-download`. Expected: pass.
- [ ] **Step 3: Commit.** `test(pin): TC-R1-88-39 the download guard with the PDF of a pdf block`.

### Task 8: The PDF with a real Chromium, and the limits of the page fit

**Files:**

- Modify: `apps/portal/e2e/pdf/legacy-lines-render.spec.ts`
- Modify (only when a measure of step 4 shows the need): `PAGE_2_LINES_LIMITS` in
  `packages/documents/src/legacy/model.ts`; the CSS line `.ln` of version 3

**Interfaces (they exist; use them as they are):** `createChromiumRenderer`, `applicationHtmlOf`,
`findTemplate`, `legacyDocumentModelOf`, `legacyLinesDocumentModelOf` of `@prb/documents`; the
fixtures of `@prb/documents/test-support`; `pdfPageItems`, `pdfPages`, `pdfText`, `pdfTextRuns`,
`pdfFonts`, `pdfGlyphIds`, `pdfImages`, `pdfRaw`, `textLinesOf`, `isWatermark` of `./pdf-read`;
`barcodesOf` of `./code39-read`.

A helper `linesHtmlOf(candidate, edit?, language = 'en')` makes the HTML with
`findTemplate('application_pdf', 'application_pdf_legacy', undefined, { lines: true })` and
`legacyLinesDocumentModelOf(efrView(candidate, edit), { formTitle, checksumKey: K1, pdf })`. A
helper `freeBelow(page)` gives the distance in mm from the bottom of the lowest text line that is
not a footer line and not a watermark piece to the top of the footer line `Page 2 of 2`.

- [ ] **Step 1: Write the failing tests** (they need no new product code after Task 5, so they are
      red only where a limit or the CSS is wrong; a test that passes at once is a pin of this
      task: say so to the `test-reviewer` agent):
  - `test('TC-R1-88-41 an EFR-like drive prints only Madhyamik and the EFR lines in the given order', ...)`:
    `E1`: exactly 2 pages; the lines of page 2 have, in this order (`missingInOrder`, `wrap`
    true): `Educational Qualification : Class X Pass : Yes`, the 4 column heads,
    `Madhyamik (Class X) 2019 WBBSE 61.25 / B`, the 11 texts `{label} : {value}` of `L_E1`,
    `Able to Speak, Read & Write :`; each of the 11 lines starts a new text line; page 2 has no
    `Higher Secondary (10+2)`, `Graduation`, `Post Graduation`; page 1 has no `EWS :`,
    `Ex-ServiceMen`, `MSP :`; for each line the label items have the normal font and the value
    items the bold font (the font check of TC-R1-76-40).
  - `test('TC-R1-88-42 a hidden field prints Not Applicable or no line; an empty value prints nothing after the colon', ...)`:
    `E2` and `E3`: page 2 has the 10 lines of `L_E2` in order; the text line of
    `NCC Certificate :` and of `Village (Bengali) :` ends after the colon; no page has
    `Driving Licence No.`; the PDF of `E3` has no `WB-OLD-0001` and no `01/01/2030`; no page has
    `undefined`, `null` or `Not given`.
  - `test('TC-R1-88-44 the barcode, the watermark, the checksum, the images and the page numbers do not change with a pdf block', ...)`:
    `F1` on `DRV_L` (version 2) and `F1` with the block of TC-R1-88-26 (version 3): on each page
    of both PDFs the barcode decodes to `*TV26000001FC990731A*` (page 1) and
    `*TV26000001FC990731B*` (page 2), and its `x`, `y` and `width` differ by 1 pt or less between
    the 2 PDFs; the watermark text `PC990731HN` is 6 times or more on each page with each fill
    part from 0.75 to 0.95; `H2` is 2 times on each page, at places that differ by 1 pt or less
    between the 2 PDFs; page 1 has 1 image 138 x 177 px, page 2 has 1 image 350 x 90 px;
    `Page 1 of 2` and `Page 2 of 2` are at the bottom right. `E1`: the same checks with
    `*EF27000001MT030415A*`, `*EF27000001MT030415B*`, `BT030415NA`, `H4`.
  - `test('TC-R1-88-45 the longest allowed lists keep 2 pages and cut no text', ...)`: 4 PDFs:
    `EMAX` and `EMAXB` on `DRV_MAX(10, the 4 examinations)`, and on `DRV_MAX(25, ['madhyamik'])`.
    Each: exactly 2 pages; the model has `fit_page_2` `f2` and gives no error; page 2 has each
    label complete (100 code points; `wrap` true) and in order, the chosen education rows, the 5
    declaration items, the signature image and `Page 2 of 2`; `freeBelow(page 2)` is 3 mm or
    more; each text item that is not a watermark item is inside a margin of 8 mm; each Bengali
    run of `EMAXB` is drawn with a font whose name has `NotoSansBengali`, and no glyph ID is
    `0000`.
  - `test('TC-R1-88-46 a page 2 at each limit of the fit rule keeps its text above the footer', ...)`:
    `E1` on `DRV_LONG` with hand-made `pdf` facts (the helpers `linesAt` of Task 5, copied): the
    height of `f2` exactly `PAGE_2_LINES_LIMITS.max`, 1 time with only short lines (and 1 long
    line of 0 to 15 rows to reach the number) and 1 time with as few short lines as the 2 long
    text lines `remarks_1` and `remarks_2` permit; the height of `f0` exactly `.f0`; the height
    of `f1` exactly `.f1`. Each PDF: exactly 2 pages; `freeBelow(page 2)` is 3 mm or more; the
    full long value is in the text of page 2 (count of `X`).
  - `test('TC-R1-88-47 Bengali values of a line print with the Bengali font', ...)`: `E1`: the text
    of page 2 has `Village (Bengali) : কালচিনি`; `E1` with `village_bn` `'জ\u09dfগাঁ'`: the text
    has the value byte-equal; `E4`: `EFR Community : Koch/Rajbanshi`; each Bengali run has a font
    with `NotoSansBengali`, each font is embedded, no glyph ID is `0000`; no PDF has a `label.bn`
    text.
  - `test('TC-R1-88-48 HTML and template characters of a label or a value are text in the PDF', ...)`:
    the drive of TC-R1-88-28: the text has `<b>EFR</b> & "Community" :`, `{{name}} :` and
    `<script>x</script>`; the items of `<b>EFR</b>` have the normal font; exactly 2 pages.
  - `test('TC-R1-88-49 the PDF with the lines has no key, no script and no link', ...)`: `E1`: the
    checks of TC-R1-76-51 on the raw bytes (`pdfRaw`): no `K1` text, no `/JavaScript`, `/JS`,
    `/Launch`, `/URI`, `/SubmitForm`, `/EmbeddedFile`, `/RichMedia`, `/OpenAction`, no `http://`,
    no `https://`, no `documents/`, `print/`, `files/`; the title has no `BIKASH`; `Producer` and
    `Creator` have no host name (`hostname()`) and no path.
- [ ] **Step 2: Run.** `pnpm turbo run build --filter=portal`, then the Playwright command of
      `legacy-lines-render.spec.ts`. Write down each failing test and each `freeBelow` value.
- [ ] **Step 3: Commit.** `test(red): TC-R1-88-41, TC-R1-88-42, TC-R1-88-44 to TC-R1-88-49`.
- [ ] **Step 4: Set the limits with the measures.** Change only `PAGE_2_LINES_LIMITS` (and, if a
      line overlaps a neighbour, the margin of `.ln`):
  1. TC-R1-88-46 fails at a limit (`freeBelow` less than 3 mm, or a third page): lower that limit
     in steps of 20 until the test passes. Never raise a limit in this item.
  2. Then TC-R1-88-45: if a model throws `legacy_layout_overflow` or `freeBelow` is less than
     3 mm, **stop**. Do not change `DRIVE_LIMITS.pdfLines` or `pdfLinesPerExamination` without
     the lead agent: give the lead agent the 4 heights (`heightOf` at `f2`), the limits after
     step 1 and the `freeBelow` values. The lead agent takes the new count to the owner (open
     question OQ-1). After the answer: change the 2 constants, the cases of TC-R1-88-07 and
     `DRV_MAX` of TC-R1-88-45 in a `test(red)` commit, then the code.
  3. Write the measured values in the comment of `PAGE_2_LINES_LIMITS` and in the pull request.
- [ ] **Step 5: Run** the Playwright command again, and `pnpm --filter @prb/documents test` (the
      unit tests read the limits from the constants, so they follow a new limit). Expected: pass.
- [ ] **Step 6: Commit** (only when step 4 changed a file).
      `fix(documents): the page 2 limits of the lines, measured with Chromium (R1-88)`.
- [ ] **Step 7: Run the old specs.** The Playwright commands of `legacy-render.spec.ts` and
      `render.spec.ts`. Expected: each test passes with no change to its code (TC-R1-76-40 to -53,
      `renders Bengali name in PDF` of R1-17). TC-R1-88-43 (Task 1) passes.

### Task 9: Gates, docs and ROADMAP

**Files:**

- Modify: `packages/repo-tests/src/documents-source.test.ts`
- Modify: `packages/documents/README.md`, `README.md`, `ROADMAP.md`
- Modify: `docs/superpowers/plans/items/R1-88-pdf-lines-by-drive.test-cases.md` (the edits of the
  section "Test-case edits" of this plan)

- [ ] **Step 1: Write the gate tests** in `documents-source.test.ts` (the helpers `trackedFiles`,
      `text`, `SKIP_CALLS`, `i18nKeys` of the file):
  - `it('TC-R1-88-50 the item adds no PDF file, no skipped test and each test case has a test', ...)`:
    no file of `git ls-files` outside `docs/` ends with `.pdf`; the files
    `packages/documents/test/lines-*.unit.test.ts`,
    `packages/documents/test/legacy-lines-pdf-job.test.ts`,
    `packages/drives/test/pdf-block-*.unit.test.ts`,
    `apps/portal/e2e/pdf/legacy-lines-render.spec.ts`, `apps/api/test/pdf-download.test.ts` and
    this file have none of `SKIP_CALLS`; for each number 01 to 50, a test name of these files
    starts with `TC-R1-88-<nn>`; `packages/ui/i18n/en.json` and `bn.json` have the same key set;
    each mobile of `efr-seed.ts` matches `98765000\d\d` and each e-mail ends with
    `@example.test`.
  - `it('TC-R1-88-38 the code of the lines has no log line and no span', ...)`: the files
    `packages/documents/src/legacy/*.ts`, `packages/documents/src/library/lines-block.ts` and
    `packages/drives/src/pdf.ts` have no `logger`, no `console.`, no `@prb/telemetry` and no
    `@opentelemetry`; in `pdf-job.ts` no argument of a `deps.logger.` call has `pdf`, `lines`,
    `label` or `value`.
  - `it('TC-R1-88-31 the code has no drive code and no EFR field ID', ...)`: the files
    `packages/documents/src/chromium-renderer.ts`, `html.ts`, `jobs/pdf-job.ts`,
    `legacy/model.ts`, `legacy/lines.ts`, `library/application-pdf-legacy.ts` and
    `packages/drives/src/pdf.ts` have no match of `/\befr/i`, `wbp_`, `kp_`, `agniveer`, `ncc_`
    or `driving_`.
- [ ] **Step 2: Run.** `pnpm --filter @prb/repo-tests test`. Expected: pass when the Tasks 1 to 8
      are complete; before that, a missing test case ID is the expected failure. Commit:
      `test(red): TC-R1-88-50, TC-R1-88-38 (source), TC-R1-88-31 (source)` (make this commit
      before the docs commit).
- [ ] **Step 3: Docs.** `packages/documents/README.md`: in "Library", say that `LIBRARY` has
      `application_pdf_legacy` version `3` (model `legacy_lines`), and that `findTemplate` gives
      the highest version of a code among the templates without the model `legacy_lines`, or
      among those with it for `{ lines: true }`. A new section "The lines of the drive file
      (`pdf`, version 3)": the form of the block with 1 example; the fixed part and the drive part
      (P5); the fields that a line cannot name (P6); the value texts and the 2 rules for a hidden
      field (P9); the limits (P10) and each error code of Task 2 with its meaning; the page fit
      (P11) and what an operator does for `legacy_layout_overflow` (a new drive version with
      fewer lines or a shorter `maxLength`); "a drive with no key `pdf` keeps version 2 and its
      PDFs are not made again"; "the lines change only with a new published drive version; the
      PDF of an application uses the version of its row". `README.md`: the same facts in short
      in the section of the application PDF (near line 2516), and the key `pdf` in the list of
      the drive-file keys if the README has such a list.
- [ ] **Step 4: ROADMAP.** Change only the state of the row R1-88 from `` `in progress` `` to
      `` `done` `` (rule of the lead brief). The pull request link comes from the lead agent. Run
      `pnpm exec prettier --write ROADMAP.md`. Change no other row.
- [ ] **Step 5: Test-case file.** Apply each edit of "Test-case edits (old -> new)" to the
      test-case file, so that the file and the tests agree.
- [ ] **Step 6: Run all gates.** `pnpm lint && pnpm typecheck && pnpm format:check`,
      `pnpm --filter @prb/documents test`, `pnpm --filter @prb/drives test` (line coverage 80 %
      or more for both), `pnpm --filter worker test`, `pnpm --filter api test -- pdf-download`,
      `pnpm --filter @prb/repo-tests test`, and the 3 Playwright commands. Then compare with the
      merge base:
      `git diff --stat $(git merge-base HEAD main) -- .github/workflows/ci.yml packages/db/migrations packages/ui/i18n drives`
      must show no file. `git diff --stat $(git merge-base HEAD main) -- '*migrations*'` must show
      no file. The lead agent puts both results in the pull request.
- [ ] **Step 7: Commit.** `docs: the lines of the drive file in the legacy application PDF, ROADMAP row R1-88`.

---

## Where each test case is

| Test cases                           | Task                                                                |
| ------------------------------------ | ------------------------------------------------------------------- |
| TC-R1-88-01, -03 to -12              | 2                                                                   |
| TC-R1-88-02                          | 1 (pin); 2 (must still pass)                                        |
| TC-R1-88-13                          | 1 (pin)                                                             |
| TC-R1-88-14                          | 1 (versions 1 and 2, pin); 3 (version 3)                            |
| TC-R1-88-15, -16, -17, -24, -26, -28 | 5                                                                   |
| TC-R1-88-18, -20, -21, -22           | 4                                                                   |
| TC-R1-88-19, -23, -25, -27           | 4 (the list of lines); 5 (the model and the HTML)                   |
| TC-R1-88-29, -30                     | 5 (the limits are measured in 8)                                    |
| TC-R1-88-31                          | 3 (library); 9 (source)                                             |
| TC-R1-88-32                          | 5                                                                   |
| TC-R1-88-33, -35, -36, -37, -40      | 6                                                                   |
| TC-R1-88-34                          | 1 (pin)                                                             |
| TC-R1-88-38                          | 6 (logs, audit rows, job data); 9 (source)                          |
| TC-R1-88-39                          | 7 (pin)                                                             |
| TC-R1-88-41, -42, -44 to -49         | 8                                                                   |
| TC-R1-88-43                          | 1 (pin; golden files); 8 step 7 (the old specs pass with no change) |
| TC-R1-88-50                          | 9                                                                   |

## Test-case edits (old -> new)

| No. | Test case                                | Old                                                                                                                 | New                                                                                                                                                                                                                                                                                                                           | Reason                                                                                                                                                                                |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | AS-2, TC-R1-88-07                        | `lines`: 1 to 30 entries (`pdfLines` = 30). 30 entries load, 31 give `invalid_value`.                               | `pdfLines` = 25, `pdfLinesPerExamination` = 5. The largest count is 25, 20, 15, 10 for 1, 2, 3, 4 examination rows. More than 25: `pdf.lines` `invalid_value`. More than the count for the examinations: `pdf.lines` `too_many_lines` `{ max }` (a new code). Boundary cases: 25/26 (1 row), 20/21 (2), 15/16 (3), 10/11 (4). | P10: 4 board names of 200 code points and 30 lines do not fit page 2 (arithmetic on the CSS). 1 examination row has the height of 5 lines.                                            |
| E2  | TC-R1-88-45, `PDF_MAX`, `DRV_MAX`        | 30 lines, all 4 examinations, candidate with the values of `F4`; "Page 1 is as TC-R1-76-48".                        | 2 longest lists: 10 lines with 4 examinations, and 25 lines with 1 examination; candidates `EMAX` and `EMAXB` (the profile of `F4` / `F4B`). `DRV_MAX` has 20 test fields `t01` to `t20`. Page 1: 2 pages, no cut text, margin 8 mm (the page has no service rows). Added: 3 mm or more free above the footer.                | E1.                                                                                                                                                                                   |
| E3  | TC-R1-88-09                              | Each case uses `DRV_EFR` (11 lines).                                                                                | The cases with 4 examinations (absent, and the list of 4 in another order) use `DRV_EFR` without its last line (10 lines).                                                                                                                                                                                                    | E1: 11 lines with 4 examinations give `too_many_lines`.                                                                                                                               |
| E4  | TC-R1-88-06                              | The text that is not NFC: "`য়` as `য` + U+09BC".                                                                    | The text that is not NFC: `'ক\u09c7\u09be'` (the NFD form of `কো`).                                                                                                                                                                                                                                                           | U+09DF is a Unicode composition exclusion: `য` + U+09BC is its NFC form, and the letter U+09DF itself is not NFC. Each Bengali text of a test drive goes through `.normalize('NFC')`. |
| E5  | AS-9, TC-R1-88-15                        | With the block the model gets `pdf_lines`.                                                                          | With the block the model gets `pdf_lines` and has none of the 15 keys of the R1-76 drive rows (P12). The test checks both.                                                                                                                                                                                                    | The model is the record of the data that made the PDF; it holds only what the PDF prints.                                                                                             |
| E6  | AS-10, TC-R1-88-14                       | "Version 3 (if any): its HTML for a model with no block is byte-equal to the HTML of version 2 for each candidate." | Version 3 is used only for a drive with the block. Its text is the text of version 2 without the 7 drive blocks and with the block of the lines (a line check). A drive with no block keeps version 2 (TC-R1-88-34).                                                                                                          | P2: the digest holds the template version, and the engine has no condition.                                                                                                           |
| E7  | TC-R1-88-31, -33                         | "`findTemplate` gives the version that the plan sets"; "the template code and version of the plan".                 | `findTemplate(kind, code)` gives version 2; with `{ lines: true }` it gives version 3 (model `legacy_lines`). The row and the audit value of TC-R1-88-33 have `templateVersion` 3.                                                                                                                                            | P3.                                                                                                                                                                                   |
| E8  | AS-11, TC-R1-88-29, -30, -46             | The page 2 load in code points, limits `PAGE_2_LIMITS.f0`, `.f1`, `.max`; 1 `text` line brings the load to a limit. | The height of page 2 in 0.1 em (P11), limits `PAGE_2_LINES_LIMITS.f0`, `.f1`, `.max`. A test reaches a limit with a count of short lines (15 each) and the rows of 1 long text line (13 each) on `DRV_LONG`, with hand-made `pdf` facts. TC-R1-88-46 also checks the limits `f0` and `f1`.                                    | A short line uses a full row: a count of code points does not see it. `PAGE_2_LIMITS` of R1-76 stays for a drive with no block.                                                       |
| E9  | TC-R1-88-37, `DRV_LONG`                  | 1 `text` line with a long value.                                                                                    | 2 `text` lines (`remarks_1`, `remarks_2`) with 2000 code points each.                                                                                                                                                                                                                                                         | A text field has 2000 code points at most (`@prb/rules`); 1 such line does not fill page 2.                                                                                           |
| E10 | TC-R1-88-43                              | "TC-R1-76-40 to -53 and the R1-22 legacy tests pass with no change to their test code."                             | The same, with 1 exception: `expect(LIBRARY).toHaveLength(4)` becomes `5` in `legacy-template.unit.test.ts` (TC-R1-76-17) and `edited-on.unit.test.ts` (TC-R1-22-92 (a)).                                                                                                                                                     | The library has 1 more template. The lead agent lists the 2 lines in the pull request.                                                                                                |
| E11 | TC-R1-88-02                              | "Run the drive check runner for each file into a temporary folder"; pins of the canonical text and the hash.        | The test makes the report text with `reportText` and the helpers of `test/acceptance/committed.ts` and compares it with the committed file. The pin of each file is its content hash (the hash of the canonical text).                                                                                                        | This is how the tests of `main` compare a report; no file is written.                                                                                                                 |
| E12 | TC-R1-88-40                              | "The candidate saves an edit".                                                                                      | The edit is made by SQL as the database owner, with 1 `application_edit` row (the pattern of `edited-on-pdf.test.ts`).                                                                                                                                                                                                        | `@prb/documents` has no API. The edit route is a part of R1-22.                                                                                                                       |
| E13 | TC-R1-88-26                              | "`E1` on `DRV_EFR` with no block".                                                                                  | `E1` on `DRV_EFR`, 1 time with `legacyLinesDocumentModelOf` and 1 time with `legacyDocumentModelOf` (the same drive; the block not used).                                                                                                                                                                                     | The 2 functions are the 2 paths of the job.                                                                                                                                           |
| E14 | "Fixed values", world `CANDIDATE_VALUES` | `EF27000001` to `EF27000004`, `EF27000001MT030415`.                                                                 | `EF270000` (the start of each application number of the tests), and `WB-SECRET-VALUE`.                                                                                                                                                                                                                                        | 1 value covers the 20 numbers of TC-R1-88-36 and the barcode text.                                                                                                                    |
| E15 | TC-R1-88-29                              | "`F1` ... the classes of `LM_F1`" and a fixed class for `E1`.                                                       | The class of `E1` is the class that the formula P11 gives with the limits of the code (the test copies the formula, not the limits).                                                                                                                                                                                          | Task 8 can lower a limit after the measure.                                                                                                                                           |

## TDD notes for the pull request

- Tasks 1 and 7 are pin commits (`test(pin): ...`); they pass at once by design.
- Task 8: a test that passes at once after Task 5 is a pin of the layout. A change of a limit in
  step 4 comes after its failing test (`fix: ...` after `test(red)`).
- Changed existing tests: 2 lines (edit E10).
- Bengali drafts (test data only, no product text): the `label.bn` texts of `EFR_FIELDS`,
  `PDF_EFR` and `DRV_MAX`.
- No migration.

## Open questions for the owner

| No.   | Question                                                                                  | Options                                                                                                                                                                                                                                                                                                   | Recommendation and what this plan does                                                                                                                    |
| ----- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OQ-1  | The maximum number of lines.                                                              | (a) 25 lines with 1 examination row, 5 lines less for each more row (20, 15, 10). (b) A fixed 10: simple, safe for each candidate, too small for EFR. (c) A fixed 25 or 30 for each drive: a candidate with 4 very long board names gets no PDF (`legacy_layout_overflow`) and needs a new drive version. | (a). The plan does (a). The numbers are start values from arithmetic; Task 8 measures them with Chromium and stops for the owner if the measure is lower. |
| OQ-2  | The text for a field hidden by `showIf`, and for an empty value.                          | Hidden: (a) `Not Applicable`, or no line, set for each line (`hidden`); (b) always `Not Applicable`; (c) always no line. Empty: (a) nothing after the colon (as R1-76); (b) `Not given` (as the standard PDF).                                                                                            | Hidden (a), empty (a). The plan does these.                                                                                                               |
| OQ-3  | The label of a line: the label of the form field, or its own text?                        | (a) Its own text in the block, `en` and `bn` required. (b) The field label, with an optional own text.                                                                                                                                                                                                    | (a): a field label is a question for the candidate; a form line is a short name. The plan does (a).                                                       |
| OQ-4  | The Bengali label is stored but not printed (the layout is English only, R1-76 OQ-6). OK? | (a) Keep `bn` required now, for a later Bengali layout. (b) Make `bn` optional.                                                                                                                                                                                                                           | (a): the brief asks for English and Bengali, and a later layout then needs no new drive version. The plan does (a).                                       |
| OQ-5  | Which lines stay fixed?                                                                   | (a) With the block, the 7 R1-76 rows (EWS, service, MSP, MSP dates, exempted category, government employment, criminal case) do not print; the drive lists the fields that it wants. `gender`, `category` and the date of birth stay fixed. (b) The R1-76 rows stay, and the block only adds lines.       | (a): EFR has no EWS, no MSP and no exempted category. The plan does (a).                                                                                  |
| OQ-6  | A line for an R1-76 field prints the generic text.                                        | `ews` false prints `No` (R1-76: `Not Applicable`); `service_years` 3 prints `3` (R1-76: `03`, in a table). (a) Accept. (b) Keep the R1-76 texts for these field IDs.                                                                                                                                      | (a): 1 rule for each field type; no field ID in the code. The plan does (a).                                                                              |
| OQ-7  | Is the block legal with the standard template?                                            | (a) No: `needs_legacy_template`. (b) Yes, and not used.                                                                                                                                                                                                                                                   | (a). The plan does (a).                                                                                                                                   |
| OQ-8  | The place of the lines on the form.                                                       | (a) 1 block on page 2 after the education table. (b) The first lines on page 1 in the place of the service rows, the others on page 2.                                                                                                                                                                    | (a): 1 rule, and page 1 is almost full with 2 long addresses. The plan does (a).                                                                          |
| OQ-9  | The format of a number.                                                                   | (a) The `decimals` of the field (`170` with 1 decimal prints `170.0`). (b) The value as typed (`170`).                                                                                                                                                                                                    | (a): each PDF of a drive has the same form. The plan does (a).                                                                                            |
| OQ-10 | A long text value of a line can fill page 2 (`legacy_layout_overflow`, no PDF).           | (a) Accept: the PRB admin keeps `maxLength` small for a text field that is a line; the README says so. (b) A later item: the drive check refuses a block whose longest possible values do not fit.                                                                                                        | (a) now, (b) as a later item if the owner wants it. The plan does (a).                                                                                    |

## Design conflicts

None. The item keeps design §12.2 rule 1 (a drive selects a library template), rule 2 (a fixed
field list, escaped values, no script, no outside link), rule 4 (versions 1 and 2 of the template
do not change; the lines change only with a new drive version), rule 5 (the row records the
template code and version and the digest of the model) and §12.3. No migration is necessary.

## Build changes

The build (Tasks 7 to 9) changed the plan in these points. The test-case file has each edit
(E16 to E25, old -> new).

- **Rows of a line (P11).** `LINES_ROW` is 52, 58, 71 code points for `f0`, `f1`, `f2` (the widest
  bold letters, `ঞ` and `W`, measured with the Chromium of Playwright), not 80, 90, 110. A line
  that does not fit 1 row has 1 more row (a value without a space moves to a new row after its
  label).
- **Limits.** `PAGE_2_LINES_LIMITS` is 640, 720, 850 (not 460, 530, 700). Measured: at each limit
  3 mm or more stay free above the footer (f0 3.75 mm, f1 4.37 mm, max 3.44 mm, worst case).
- **Labels.** `DRIVE_LIMITS.pdfLabelLength` is 50 code points (not 100).
- **Count.** `pdfLinesPerExamination` is 7: 25, 18, 11, 4 lines for 1 to 4 examination rows (not
  25, 20, 15, 10). The longest lists of TC-R1-88-45 have 35.72 mm or more free above the footer.
- **Text lines.** New check `text_too_long` (TC-R1-88-51): a `text` field that is a line has
  `maxLength` 200 or less.
- **Open question OQ-10 stays.** Many long `text` values (up to 200 code points each) can still
  give `legacy_layout_overflow`: no PDF, never a cut text.
- **Exports.** `PAGE_2_LINES_LIMITS` is exported from `@prb/documents` (for the e2e test).
