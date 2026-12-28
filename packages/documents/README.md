# @prb/documents

Document templates and the application PDF (R1-17). This README is written in ASD-STE100
Simplified Technical English.

## Template format (lead decision L3)

A template has a `kind` (`application_pdf`), an HTML text and a CSS text for each language (`en`,
`bn`). The HTML can hold 4 forms of placeholder:

| Form                           | Output                                                                   |
| ------------------------------ | ------------------------------------------------------------------------ |
| `{{name}}`, `{{group.key}}`    | The text value, always HTML-escaped (`&` `<` `>` `"` `'`).               |
| `{{image name}}`               | `<img src="data:image/jpeg;base64,..." alt="">` of an image field.       |
| `{{#each list}} ... {{/each}}` | The inner text 1 time for each item of a list, in the order of the data. |
| `{{this.name}}` (in a block)   | A field of the item (also `{{name}}` in a block).                        |

A block can hold 1 block of a list field of its item (`sections` holds `rows`). A deeper block, or
a block of a list that is open now, is not valid. White space in a placeholder is allowed
(`{{ name }}`).

A placeholder in a tag must be a text value in a quoted attribute value (`title="{{name}}"`). It
cannot be in an unquoted value, in a `style` value, in an `on...` value, in a URL attribute, in a
`<style>` text or in the CSS text.

## Field list of `application_pdf`

| Field                                                      | Type  | Required |
| ---------------------------------------------------------- | ----- | -------- |
| `application_no`, `drive_name`, `advertisement_no`, `name` | text  | yes      |
| `father_name`, `mother_name`                               | text  | no       |
| `submitted_on`, `place`                                    | text  | yes      |
| `photo`, `signature`                                       | image | yes      |
| `sections` (`title`, `rows` (`label`, `value`))            | list  | yes      |
| `declarations` (`text`)                                    | list  | yes      |
| `label` (11 keys: the texts of the labels)                 | group | yes      |

The list has no identity number, no password and no secret.

## Refused items (`checkTemplate`)

- `template_empty`: the HTML is empty or only white space.
- `template_too_large`: the HTML plus the CSS is more than 262,144 UTF-8 bytes.
- `script_not_allowed`: the tags `script`, `iframe`, `frame`, `frameset`, `object`, `embed`,
  `applet`, `form`, `base`; `meta` with `http-equiv`; an attribute `on...`; a `javascript:` value
  (also with character references or white space); in CSS `expression(`, `behavior:`,
  `-moz-binding` and `</style`.
- `outside_link_not_allowed`: the tag `link`; the attributes `src`, `srcset`, `action`,
  `formaction`, `poster`, `background`, `ping`, `data`, `xlink:href`, `lowsrc`, `dynsrc`; an
  `href` that does not start with `#`; in CSS `@import`, a `url(` that is not a `data:` URL, and an
  `image-set(` with a text that is not a `data:` URL.
- `bad_placeholder`, `raw_output_not_allowed` (`{{{...}}}`), `unknown_field`, `not_a_list`,
  `not_an_image`, `block_not_closed`, `block_not_open`, `nested_block_not_allowed`.

Each problem has the path `html:<line>:<column>` or `css:<line>:<column>` of its start.

## Errors of `renderTemplate`

`TemplateError` with a `code` and a `field` (a field name, never a value): `invalid_template` (the
template has a problem), `missing_value` (a required field that the template uses), `unknown_field`
(a data key that is not in the field list), `bad_value` (a value of the wrong type), `bad_image`
(an image that is not a JPEG). The renderer never logs.

## Example

```ts
import { renderTemplate } from '@prb/documents';

renderTemplate(
  { kind: 'application_pdf', html: '<p>{{application_no}}</p><p>{{name}}</p>', css: '' },
  { application_no: 'WC24000001', name: 'A & B' },
);
// '<p>WC24000001</p><p>A &amp; B</p>'
```

## Library

`LIBRARY` is a frozen list in code: `application_pdf_standard` versions `1` and `2` and
`application_pdf_legacy` versions `1` (R1-76) to `6` (R1-141); `3`, `5` and `6` have the model
`legacy_lines` (R1-88). A drive
file names a code (`templates.applicationPdf`); the default is `application_pdf_standard`.
`findTemplate(kind, code)` gives the highest version of a code among the templates without the
model `legacy_lines`; `findTemplate(kind, code, LIBRARY, { lines: true })` gives the highest version
among those with it. A template changes only through a pull request (design conflict DC1); R1-30
adds the editor. The key `model` of a template selects the maker of the document model: `standard`
(absent), `legacy` or `legacy_lines`. The job selects `{ lines: true }` when the drive version has
the key `pdf`; it has no code of a drive or of a template in an `if`.

### Version 2: the line "Edited on" (R1-22, owner answer Q13 (b) of 2026-12-18)

Version 2 of each code is its version 1 plus 1 line on a PDF made after an edit of the
application (`edit_no` more than 0). The date is the time of the edit (`application_edit.edited_at`
of the edit number that the job read) in Asia/Kolkata:

- `application_pdf_standard`: in the head, the text `pdf.form.editedOn` of `@prb/ui`
  (`Edited on 10 April 2024`; Bengali `সংশোধনের তারিখ: ১০ এপ্রিল ২০২৪`).
- `application_pdf_legacy`: in the foot of each page, fixed English `Edited on 10 Apr 2024 01:30:00`
  (the format of the submit time of the layout).

The PDF of the submit (`edit_no` 0) has no line, and its HTML is the HTML of version 1. Because
`findTemplate` gives the highest version, each drive gets version 2 for each new PDF (the row has
`template_version` 2). The rows and the objects of version 1 stay. Version 1 stays in `LIBRARY`
with the same bytes (the pins of `test/old-template-golden.unit.test.ts` and
`test/edited-on.unit.test.ts`). When the `application_edit` row of the edit is not there, the job
stops with the permanent error `edit_record_missing`.

## The legacy layout (`application_pdf_legacy`)

R1-76. A copy of the legacy KP Constable 2024 form: A4, 2 pages, fixed English labels (Bengali
values print in Noto Sans Bengali). Plan:
[R1-76](../../docs/superpowers/plans/items/R1-76-legacy-pdf.md).

### How a drive selects it

A new published drive version with `"templates": { "applicationPdf": "application_pdf_legacy" }`.
The optional top-level key `formTitle` (`{ "en": "<1 to 200 code points>" }`) gives the title of
the form. Without `formTitle` the title is `APPLICATION FORM FOR THE POST OF ` and the `en` drive
name in upper case. A drive version that does not name the code gets `application_pdf_standard`
(version `2` since R1-22 Q13 (b); its HTML for an application with no edit is the HTML of version
`1`). A published version does not change: a drive gets the legacy layout
only with a new version.

The fields of the layout are in `DOCUMENT_FIELDS.application_pdf` (`src/template/fields.ts`). The
model (`legacyDocumentModelOf`, `src/legacy/model.ts`) reads the application row, the form values
and the R1-61 profile snapshot. A field with no source in the new system prints an empty value (the
list "Gaps" of the plan).

### The 3 security marks

All 3 are on each page. Their functions (`src/legacy/marks.ts`) are pure and write no log line.

| Mark      | Text                                                                                                 | Where                                                      |
| --------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Watermark | First letter of the name + category code + date of birth `YYMMDD` + service group code + last letter | 48 tiles (4 x 12), colour `#e3e3e3`, behind the content    |
| Barcode   | Application number + gender code + category code + date of birth `YYMMDD` + `A` (page 1) or `B` (2)  | Code 39, no check character, at the right under the header |
| Checksum  | HMAC-SHA256 of `ApplicationNo\|Name\|DOB(ddMMyyyy)\|Mobile\|Category\|Gender`, upper-case hex        | Top right of page 1, header of page 2, bottom left of each |

- The codes are the drive codes (`src/legacy/codes.ts`): gender `M`, `F`, `T`; category `G`, `C`,
  `T`, `A`, `B`, `O`, `E`; service group `N`, `E`, `H`, `C`, `V` (`N` for a drive with no field
  `service_group`). An EWS candidate has the drive category code (for example `G`) in the marks;
  the category line shows `EWS` (R1-94).
- The checksum message removes the 19 characters ``;\/:*?"<>|&'%`~^_()`` from the name (an empty
  name is `NA`). An empty mobile is `0000000000`.
- The barcode is HTML bars of whole CSS pixels (narrow 3 px, wide 8 px, quiet zone 30 px) in a box
  `.bc` with `transform: scaleX(0.2375)`. The drawn sizes: narrow 0.19 mm, wide 0.50 mm (ratio
  2.67), quiet zone 1.88 mm at each side, height 9 mm. The spaces are white bars, so the barcode row
  covers the watermark.
- The checksum is computed again at each render. It is not stored in a table, and it is not in a
  log line, an error or an audit value.

### The setting `APPLICATION_PDF_CHECKSUM_KEY`

Optional, 32 to 256 characters. Only the worker reads it (`loadDocumentsConfig`). It is a secret:
in production it comes from the secret manager. Each value in the repository starts with `fake-`,
and with `NODE_ENV=production` a value that starts with `fake-` stops the worker
(`ConfigError(['APPLICATION_PDF_CHECKSUM_KEY'])`). The property `checksumKey` of the config is not
enumerable: `JSON.stringify`, `util.inspect` and a spread do not show it.

A change of the key gives a new PDF row at the next run of the job for an application (the source
digest changes). A stored PDF does not change.

### The overflow rule

Long values wrap. The model sets 1 font class for each page from the load of the page (the count of
code points of its variable values): `f0` (9.5 pt), `f1` (8.5 pt) or `f2` (7 pt).

| Page | `f0` up to | `f1` up to | `f2` up to | More                                     |
| ---- | ---------- | ---------- | ---------- | ---------------------------------------- |
| 1    | 400        | 800        | no limit   | -                                        |
| 2    | 1300       | 1800       | 3000       | permanent error `legacy_layout_overflow` |

On page 2 each declaration item counts as whole lines of 100 code points. For the choice of the
class, the boards of the education table, the organisation and the NCO number count 2 times (their
columns are narrow). The limits of the profile fields keep the page 1 load at 2000 or less. No text
is cut silently.

### Errors of the job

Each error is permanent: the job stops at the first attempt and makes no PDF. The log line
`application_pdf_failed` has the code, the drive code and the application ID, never a value.

| Code                     | Cause                                                                                                                                             | What the operator does                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checksum_key_missing`   | The drive uses the legacy template and the worker has no `APPLICATION_PDF_CHECKSUM_KEY`.                                                          | Put the key from the secret manager into the worker environment and start the worker again. The sweep adds the job again.                                     |
| `legacy_code_missing`    | A gender, category or service group value has no legacy code.                                                                                     | Tell the developers (a change of `src/legacy/codes.ts`) or publish a drive version with the legacy codes.                                                     |
| `barcode_text_invalid`   | The application number or a code has a character outside `0-9` and `A-Z`.                                                                         | Tell the developers. The text is never cleaned.                                                                                                               |
| `checksum_input_invalid` | A part of the checksum message is empty or has `\|`, or the mobile is not 10 digits.                                                              | Tell the developers. Do the check of the application with the drive code and the application ID.                                                              |
| `legacy_layout_overflow` | The page 2 load is more than 3000 (in most cases long declaration texts of the drive), or with a `pdf` block, the page 2 height is more than 850. | Publish a drive version with shorter declaration texts, fewer lines or a smaller `maxLength` of a text line, or with the template `application_pdf_standard`. |
| `legacy_value_invalid`   | A date of birth, a submit time or a page number that is not valid.                                                                                | Tell the developers.                                                                                                                                          |
| `edit_record_missing`    | The application has an edit count and no `application_edit` row of that edit number.                                                              | Tell the developers (the edit service writes the row in the transaction of the edit).                                                                         |

### The lines of the drive file (`pdf`, version 3)

R1-88 (owner answer EFR-Q15 of 2026-12-21). Plan:
[R1-88](../../docs/superpowers/plans/items/R1-88-pdf-lines-by-drive.md). The optional top-level key
`pdf` of a drive file gives the lines and the examination rows that the legacy layout prints, their
order and a label for each line:

```json
"pdf": {
  "examinations": ["madhyamik"],
  "lines": [
    { "field": "efr_community", "label": { "en": "EFR Community", "bn": "ইএফআর সম্প্রদায়" } },
    { "field": "driving_licence_no", "label": { "en": "Driving Licence No.", "bn": "ড্রাইভিং লাইসেন্স নং" }, "hidden": "omit" }
  ]
}
```

- **No key `pdf`:** the drive gets version `4` (R1-94: version 2 without the EWS line) and the
  model of `legacyDocumentModelOf`. A stored PDF of version 1 or 2 is not made again (the source
  digest holds the template version).
- **With the key:** version `6` (R1-141: version `5` without the row "Your Community" of the profile; a drive
  that needs the community asks it in its form and prints it with a line of `pdf`) and the model of
  `legacyLinesDocumentModelOf`. Before: version `3`, then `5` (R1-94, the same texts). The lines change only
  with a new published drive version; the PDF of an application uses the drive version of its row.
- **Fixed part** (the same with and without the key): header, form title, checksum, barcodes,
  application number, letter, photo, post, name, gender, category, date of birth, parents, marital
  status, husband, mobile, email, the 2 addresses, the header of page 2, `Class X Pass`, the head of
  the education table, language, community, religion, the 4 fee lines, declaration, place, date,
  signature, `Edited on`, footers, page numbers, watermark.
- **Drive part:** the education rows of `examinations` (1 to 4 of `madhyamik`, `higher_secondary`,
  `graduation`, `post_graduation`, no repeat; default: all 4 in this order) and the lines, in the
  order of the file, on page 2 after the education table. With the key, the 7 R1-76 blocks of the
  fields `ews`, `service_group` (with the service table), `msp`, `nco`, `govt_employed` and
  `criminal_case` do not print; a drive that wants them lists them as lines.
- **Category EWS (R1-94):** the category line shows `EWS` for the stored category `E`, or `G` with
  the stored `ews` true; else the `en` option label. No PDF prints an EWS line: a line of the field
  `ews` in the block does not print.
- **A line** is `{label.en} : {value}`; the label is the text of the block, not the field label.
  `label.en` is required. `label.bn` is optional (owner answer OQ-4 (b) of #119): when it is
  given, it has the same checks as `en` and is stored, but not printed (the layout is English).
- **Value texts:** yes/no `Yes` / `No`; pick list: the `en` label of the option (a code that is not
  an option prints as stored); number: with the `decimals` of the field (`170` with 1 decimal prints
  `170.0`); date: `dd/mm/yyyy`; text: as stored. An empty value prints nothing after the colon. A
  field hidden by `showIf` prints `Not Applicable` (`hidden` `not_applicable`, the default) or no
  line (`hidden` `omit`); its stored value never prints.

The drive check (`@prb/drives`) refuses the block with these codes (1 error for 1 fault):

| Code                    | Path                    | Meaning                                                                           |
| ----------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| `invalid_value`         | `pdf`, `pdf.lines`, ... | Wrong type, 0 or more than 25 lines, a bad examination name, a bad `hidden` rule. |
| `missing`               | `pdf.lines`, `label`    | A required key is absent.                                                         |
| `missing_label`         | `...label.en` / `.bn`   | An empty label.                                                                   |
| `too_long`              | `...label.en` / `.bn`   | A label of more than 50 code points (`{ max: 50 }`).                              |
| `not_nfc`               | `...label.bn`           | A label that is not NFC.                                                          |
| `duplicate`             | `pdf.lines[i].field`    | A field of an earlier line, or an examination 2 times.                            |
| `too_many_lines`        | `pdf.lines`             | More lines than `25 - 7 * (examinations - 1)`: 25, 18, 11 or 4 (`{ max }`).       |
| `unknown_field`         | `pdf.lines[i].field`    | Not a form field of the drive (`{ field }`).                                      |
| `fixed_field`           | `pdf.lines[i].field`    | `gender`, `category` or the birth date field: they print in the fixed part.       |
| `text_too_long`         | `pdf.lines[i].field`    | A `text` field with a `maxLength` of more than 200 code points (`{ max: 200 }`).  |
| `needs_legacy_template` | `pdf`                   | `templates.applicationPdf` is not `application_pdf_legacy`.                       |
| `unknown_key`           | `pdf...`                | A key that the block does not know.                                               |

**The page fit with the lines.** Page 1 keeps the rule of R1-76. Page 2 has its own measure, in
units of 0.1 em: each education row, line and declaration item is `13 * rows + gap` (gap 5, 2, 3).
`rows` counts the code points of the text against `LINES_ROW` = 52, 58, 71 code points for `f0`,
`f1`, `f2` (the count of the widest letters, bold `ঞ` and `W`, in 1 row, measured with Chromium);
a line that does not fit 1 row gets 1 more row. The class is the first of `f0`, `f1`, `f2` whose
height is not more than `PAGE_2_LINES_LIMITS` = 640, 720, 850 (measured: at each limit 3 mm or more
stay free above the footer). More: the permanent error `legacy_layout_overflow`, never a cut text
and never a third page. With labels of 50 code points and the count rule, a list of 1-row lines fits
for each candidate. R1-90: the measure is in `@prb/drives` (`page2HeightOf`), and the drive file
check refuses a block whose worst page 2 (name 100, board 200 code points, the longest value of
each line, the longest declaration texts) is more than 850, with
`{ path: 'pdf', code: 'legacy_layout_overflow' }`. The check runs only at the upload and at the
publish; the read of a stored version (also in the PDF job) does not run it (owner answer Q4 (b) of
#122). So each candidate of a drive version published after R1-90 gets a PDF; the error of the job
stays as a last guard (a value over its limit, or a version stored before R1-90).

### Not in this item

- The PDF has no encryption and no print-only protection (follow-up item, open question OQ-4).
- No transaction box: a fee 0 prints `Rs. 0.00` on each fee line (R1-18 adds the box).
- The nearest railway station prints the free text of the profile (R1-77 adds a master list).
