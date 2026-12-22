# R1-94 The legacy application PDF shows `Category: EWS`: test cases

Roadmap item: R1-94 (lead brief of 2026-12-22; owner answer Q2 of pull request #121). Depends on
R1-76 and R1-88 (`done`). Related: R1-93 (pull request #121, the screens show `Category: EWS`).

Sources of this file:

- the lead brief of R1-94 (here "brief");
- owner decisions of 2026-12-21 and 2026-12-22: the profile has the 5 categories UR, EWS, SC, ST,
  OBC; EWS is a category; the screens show `Category: EWS` (R1-93); the application PDF also shows
  `Category: EWS` and no separate EWS line (answer Q2 of #121); a drive with its own option E shows
  the portal text `EWS`;
- owner decision R1-76: the legacy layout stays exact in all other parts;
- `packages/eligibility/src/mapping.ts` (`CATEGORY_CODES`: profile EWS gives the drive code E, else
  G with the yes/no field `ews` true);
- the code of `packages/documents` (`src/legacy/model.ts`, `src/legacy/lines.ts`,
  `src/library/application-pdf-legacy.ts`, `src/library/index.ts`).

The lead agent wrote this file before the plan. This file is written in ASD-STE100 Simplified
Technical English. All test data is invented.

## Rule under test

A candidate is EWS on the legacy PDF when the stored category value is `E` (the own option of a
drive), or when it is `G` and the stored yes/no value `ews` is `true` (the mapping of profile EWS).
Then the category line shows `EWS`. Each other candidate gets the English label of the category
option, as before. No PDF has an EWS line. The security marks (watermark, barcode, checksum) keep
the drive code of the category (`G` or `E`), because they are not text for a reader.

## Test cases

| ID          | Source                                | Level       | Given                                                                                                                          | When                                                                             | Then                                                                                                                                                                                                           |
| ----------- | ------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-94-01 | Owner Q2 of #121                      | unit        | Candidate `F1` on the legacy drive with category `G` and `ews` `true`.                                                         | Make the legacy model (no `pdf` block).                                          | `category_text` is `EWS`.                                                                                                                                                                                      |
| TC-R1-94-02 | Brief (own option E)                  | unit        | A drive whose category field has an option `E` with the label `Economically Weaker Section`; the candidate has the value `E`.  | Make the legacy model.                                                           | `category_text` is `EWS` (the portal text, not the option label).                                                                                                                                              |
| TC-R1-94-03 | Brief (other categories)              | unit        | The profile categories UR (`G` with `ews` `false`), SC (`C`), ST (`T`), OBC (`O`).                                             | Make the legacy model.                                                           | `category_text` is the English option label of the value (no change from R1-76).                                                                                                                               |
| TC-R1-94-04 | R1-76 (security marks)                | unit        | The view of TC-R1-94-01.                                                                                                       | Make the legacy model.                                                           | The watermark text, the 2 barcodes and the checksum are those of the category code `G`.                                                                                                                        |
| TC-R1-94-05 | Owner Q2 of #121; R1-76               | unit        | The library.                                                                                                                   | Read `application_pdf_legacy` version 4.                                         | Model `legacy`. Its HTML is the HTML of version 2 without the block ` <span class="gap">EWS : <b>{{ews_text}}</b></span>`, for `en` and for `bn`. It has `Category : <b>{{category_text}}</b>` and no `EWS :`. |
| TC-R1-94-06 | Design §12.2 rule 4                   | unit        | The library.                                                                                                                   | Read versions 1, 2 and 3; call `findTemplate`.                                   | Versions 1, 2 and 3 do not change (their pins). `findTemplate` gives version 4 without `lines`, and version 5 with `lines: true` (TC-R1-94-12).                                                                |
| TC-R1-94-07 | Owner Q2 of #121; Bengali             | unit        | The model of TC-R1-94-01.                                                                                                      | Render the HTML of version 4 in `en` and in `bn`.                                | Each HTML has `Category : <b>EWS</b>` and no text `EWS :`.                                                                                                                                                     |
| TC-R1-94-08 | Owner Q2 of #121; R1-88               | unit        | The EFR drive with a `pdf` block; candidate with category `G` and `ews` `true`.                                                | Make the lines model.                                                            | `category_text` is `EWS`.                                                                                                                                                                                      |
| TC-R1-94-09 | Brief (drive `pdf` lists `ews`)       | unit        | A `pdf` block whose lines include the field `ews` between 2 other lines; an EWS candidate, and a candidate with `ews` `false`. | Make the lines model.                                                            | For each candidate, `pdf_lines` has no line of the field `ews`; the other lines keep their order.                                                                                                              |
| TC-R1-94-11 | Owner Q2 of #121; Bengali             | e2e         | `F4` (EWS, `en`) and `F4B` (EWS, Bengali name, `bn`) on the test drive.                                                        | Render the PDF of version 4 with Chromium.                                       | Page 1 has a line with `Category : EWS` and no line with `EWS :`. TC-R1-76-40 has no `EWS : Not Applicable` any more.                                                                                          |
| TC-R1-94-10 | Design §12.2 rules 5, 6               | integration | The legacy job world `E` with the candidate of TC-R1-94-01 (a drive with no `pdf` block).                                      | Run the PDF job.                                                                 | The document row has the template version 4. The HTML given to the renderer has `Category : <b>EWS</b>` and no `EWS :`.                                                                                        |
| TC-R1-94-12 | Design §12.2 rules 4 to 6 (item gate) | unit        | The library.                                                                                                                   | Read `application_pdf_legacy` version 5; call `findTemplate` with `lines: true`. | Version 5 has the texts of version 3 and the model `legacy_lines`; version 3 stays; `findTemplate` gives version 5.                                                                                            |
