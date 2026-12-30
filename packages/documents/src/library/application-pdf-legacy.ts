// The template of the application PDF in the legacy layout (R1-76), versions 1 and 2: a copy of the
// legacy KP Constable 2024 form. A4, 2 page blocks, a tiled watermark behind the content, a
// Code 39 barcode on each page, the checksum and `Page n of 2`. The labels are fixed English text
// (lead decision L10), so the HTML is the same for en and bn; the CSS puts the font of the
// language first. The bars, the watermark tiles and the look classes come from the model
// (legacyDocumentModelOf); the template has no style value of a candidate. The fonts come from
// the @font-face rules of the HTML maker (no url() and no @import here). Version 1 does not
// change. Version 2 (R1-22, owner answer Q13 (b) of 2026-12-18) is version 1 plus the line
// "Edited on <date>" in the foot of each page, in the fixed English text of the layout (L10): with
// no value `edited` (the PDF of the submit) its HTML is the HTML of version 1.
import { DOCUMENT_COLUMNS, DOCUMENT_HEADS, PAGE_FIT_POINTS } from '@prb/drives';
import type { DocumentTemplate, TemplateText } from '../template/types.js';
import { withEditedBlock } from './edited-block.js';
import { withBlockReplaced, withLinesBlock, withoutBlock } from './lines-block.js';

const HTML = `<section class="page p1 {{fit_page_1}}">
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
    <p>Category : <b>{{category_text}}</b> <span class="gap">EWS : <b>{{ews_text}}</b></span></p>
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
        <tr><th>Year</th><th>Month</th><th>Days</th></tr>
        <tr><td><b>{{service_years}}</b></td><td><b>{{service_months}}</b></td><td><b>{{service_days}}</b></td></tr>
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
      <p>DISTRICT : <b>{{district}}</b> <span class="gap">PIN : <b>{{pin}}</b></span></p>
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
    <p>Registration &amp; NCO No. issued by the labour department, Govt. of W.B. : <b>{{nco_registration_no}}</b></p>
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
  <p class="row">Have you ever been subjected to a criminal investigation as an accused involving moral turpitude? : <b>{{criminal_text}}</b></p>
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
`;

// 1 rule on each line. The tests read the rules of the page size, the watermark and the bars.
// The bars (planner decision P5): Chromium puts the edges of a box on whole CSS pixels, so a bar
// of 0.19 mm (0.72 px) became 0 px or 1 px wide and 2 bars could touch (R1-76, Task 10). Thus
// each element has a width of whole pixels (narrow 3 px, wide 8 px, ratio 2.67; quiet zone
// 30 px = 10 narrow elements), and the box is scaled to 0.2375 in x: narrow 0.19 mm, wide
// 0.50 mm, quiet zone 1.88 mm, 80 mm for a text of 25 characters. The education table: each
// head and each row of a candidate with short values stays on 1 line at 9.5 pt.
function cssOf(fontStack: string): string {
  return `@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; }
body { font-family: ${fontStack}; color: #000; line-height: 1.3; }
.page { box-sizing: border-box; width: 210mm; height: 296mm; padding: 12mm 15mm 16mm; position: relative; z-index: 0; overflow: hidden; overflow-wrap: anywhere; }
.p1 { break-after: page; }
.f0 { font-size: 9.5pt; }
.f1 { font-size: 8.5pt; }
.f2 { font-size: 7pt; }
.wm { position: absolute; inset: 0; z-index: -1; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(12, 1fr); align-items: center; justify-items: center; color: #e3e3e3; font-size: 14pt; font-weight: 700; overflow: hidden; }
p { margin: 0; }
b { font-weight: 700; }
table { border-collapse: collapse; }
.head { text-align: center; }
h1 { font-size: 15pt; margin: 0; }
.title { font-size: 10.5pt; font-weight: 700; margin-top: 1mm; }
.marks { display: flex; flex-direction: column; align-items: flex-end; margin: 1.5mm 0 0 auto; text-align: right; }
.sum { font-size: 6pt; white-space: nowrap; }
.bc { display: flex; justify-content: flex-end; width: 82mm; height: 9mm; margin: 1mm 0; transform: scaleX(0.2375); transform-origin: right center; }
.bc i { display: block; flex: none; height: 100%; }
.bc .b { background: #000; }
.bc .s { background: #fff; }
.bc .n { width: 3px; }
.bc .w { width: 8px; }
.bc .q { width: 30px; }
.letter { display: flex; justify-content: space-between; gap: 6mm; margin: 1mm 0 2mm; }
.to { flex: 1; }
.sir { margin-top: 2mm; }
.photo { flex: none; width: 35mm; height: 45mm; border: 0.2mm solid #000; }
.photo img { display: block; width: 35mm; height: 45mm; }
.row { margin: 0.45em 0; }
.cols { display: grid; gap: 0 4mm; margin: 0.45em 0; }
.c2 { grid-template-columns: 1fr 1fr; }
.c3 { grid-template-columns: 1fr 1.5fr 1fr; }
.gap { margin-left: 4mm; }
.box { display: inline-block; min-width: 40mm; min-height: 1.3em; border: 0.2mm solid #000; padding: 0 1mm; vertical-align: middle; }
.svc table { margin-top: 0.5mm; }
.addr { margin: 0.6em 0 0; }
.at { font-weight: 700; margin-bottom: 0.5mm; }
.abox { border: 0.2mm solid #000; padding: 1mm 2mm; }
.head2 { display: grid; grid-template-columns: 1fr auto; column-gap: 4mm; align-items: center; margin-bottom: 2mm; }
.head2 .bc, .head2 .sum { justify-self: end; }
.edu { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0.3em 0 0.6em; }
.edu th, .edu td, .svc th, .svc td { border: 0.2mm solid #000; padding: 0.5mm 1mm; text-align: left; font-weight: 400; }
.edu th:nth-child(1) { width: 22.5%; }
.edu th:nth-child(2) { width: 21%; }
.edu th:nth-child(3) { width: 36%; }
.dh { font-weight: 700; margin-top: 0.6em; }
.decl { margin: 0.3em 0; text-align: justify; }
.struck { text-decoration: line-through; }
.end { margin-top: 0.9em; }
.yf { text-align: right; }
.sig { justify-self: end; text-align: center; }
.sigbox { width: 70mm; height: 18mm; border: 0.2mm solid #000; margin: 1mm auto; }
.sigbox img { display: block; max-width: 100%; max-height: 100%; margin: 0 auto; }
.foot { position: absolute; left: 15mm; right: 15mm; bottom: 8mm; display: flex; justify-content: space-between; align-items: baseline; }
.pn { font-size: 8pt; }
`;
}

// Version 2: the line of an edit in the foot of each page, between the checksum and the page
// number (the foot is at a fixed place, so the line does not change the fit of a page).
const HTML_V2 = [1, 2].reduce(
  (html, page) =>
    withEditedBlock(
      html,
      `\n    <p class="pn">Page ${String(page)} of 2</p>`,
      '{{#each edited}}\n    <p class="pn">Edited on {{text}}</p>{{/each}}',
    ),
  HTML,
);

// Version 3 (R1-88, planner decisions P5 and P7): the 7 blocks of the drive rows of R1-76, each
// with its exact text. The lines of the drive file take their place: 1 block on page 2, after the
// education table and before the languages.
const DRIVE_BLOCKS: readonly string[] = [
  ' <span class="gap">EWS : <b>{{ews_text}}</b></span>',
  `  <div class="cols c2">
    <p>Ex-ServiceMen/ HG in KP/ CV in KP : <b>{{service_text}}</b></p>
    <div class="svc">
      <p>Service Experience Details</p>
      <table>
        <tr><th>Year</th><th>Month</th><th>Days</th></tr>
        <tr><td><b>{{service_years}}</b></td><td><b>{{service_months}}</b></td><td><b>{{service_days}}</b></td></tr>
      </table>
    </div>
  </div>
`,
  `  <div class="cols c3">
    <p>MSP : <b>{{msp_text}}</b></p>
    <p>Area : <b>{{msp_area}}</b></p>
    <p>Discipline : <b>{{msp_discipline}}</b></p>
  </div>
`,
  `  <div class="cols c2">
    <p>Date From : <b>{{msp_from}}</b></p>
    <p>Date To : <b>{{msp_to}}</b></p>
  </div>
`,
  `  <div class="cols c2">
    <p>Do you belong to exempted category? : <b>{{exempted_text}}</b></p>
    <p>Registration &amp; NCO No. issued by the labour department, Govt. of W.B. : <b>{{nco_registration_no}}</b></p>
  </div>
`,
  `  <div class="cols c2">
    <p>Employed in any Government Organisation : <b>{{employed_text}}</b></p>
    <p>Organization Name : <b>{{organisation}}</b></p>
  </div>
`,
  `  <p class="row">Have you ever been subjected to a criminal investigation as an accused involving moral turpitude? : <b>{{criminal_text}}</b></p>
`,
];

const HTML_V3 = withLinesBlock(
  DRIVE_BLOCKS.reduce(withoutBlock, HTML_V2),
  '  <p class="row">Able to Speak, Read &amp; Write : <b>{{languages_text}}</b></p>',
  '  {{#each pdf_lines}}\n  <p class="ln">{{label}} : <b>{{value}}</b></p>\n  {{/each}}\n',
);

/** The CSS of version 3: the CSS of versions 1 and 2 plus the rule of a line of the drive file. */
function linesCssOf(fontStack: string): string {
  return `${cssOf(fontStack)}.ln { margin: 0.2em 0; }
`;
}

function text(fontStack: string, html: string = HTML): TemplateText {
  return Object.freeze({ html, css: cssOf(fontStack) });
}

export const LEGACY_APPLICATION_PDF: DocumentTemplate = Object.freeze({
  code: 'application_pdf_legacy',
  version: 1,
  kind: 'application_pdf',
  model: 'legacy',
  texts: Object.freeze({
    en: text("'Public Sans', 'Noto Sans Bengali', sans-serif"),
    bn: text("'Noto Sans Bengali', 'Public Sans', sans-serif"),
  }),
});

/** Version 2 (R1-22 Q13 (b)): version 1 with the line "Edited on <date>" after an edit. */
export const LEGACY_APPLICATION_PDF_V2: DocumentTemplate = Object.freeze({
  code: 'application_pdf_legacy',
  version: 2,
  kind: 'application_pdf',
  model: 'legacy',
  texts: Object.freeze({
    en: text("'Public Sans', 'Noto Sans Bengali', sans-serif", HTML_V2),
    bn: text("'Noto Sans Bengali', 'Public Sans', sans-serif", HTML_V2),
  }),
});

/**
 * Version 3 (R1-88, owner answer EFR-Q15 of 2026-12-21): version 2 without the 7 drive blocks of
 * R1-76, with the list `pdf_lines` (the lines of the `pdf` block of the drive file). Only a drive
 * version with a `pdf` block gets it (findTemplate with `lines`); each other drive keeps version 2.
 */
export const LEGACY_LINES_APPLICATION_PDF: DocumentTemplate = Object.freeze({
  code: 'application_pdf_legacy',
  version: 3,
  kind: 'application_pdf',
  model: 'legacy_lines',
  texts: Object.freeze({
    en: Object.freeze({
      html: HTML_V3,
      css: linesCssOf("'Public Sans', 'Noto Sans Bengali', sans-serif"),
    }),
    bn: Object.freeze({
      html: HTML_V3,
      css: linesCssOf("'Noto Sans Bengali', 'Public Sans', sans-serif"),
    }),
  }),
});

// Version 4 (R1-94, owner answer Q2 of #121): version 2 without the block of the EWS answer. The
// category line carries EWS (`Category : EWS`), so no PDF has a separate EWS line. The model is
// the model of versions 1 and 2 (`legacy`); it keeps `ews_text` for those versions.
const EWS_BLOCK = DRIVE_BLOCKS[0] ?? '';
const HTML_V4 = withoutBlock(HTML_V2, EWS_BLOCK);

/** Version 4 (R1-94): version 2 without the EWS block. Each drive with no `pdf` block gets it. */
export const LEGACY_APPLICATION_PDF_V4: DocumentTemplate = Object.freeze({
  code: 'application_pdf_legacy',
  version: 4,
  kind: 'application_pdf',
  model: 'legacy',
  texts: Object.freeze({
    en: text("'Public Sans', 'Noto Sans Bengali', sans-serif", HTML_V4),
    bn: text("'Noto Sans Bengali', 'Public Sans', sans-serif", HTML_V4),
  }),
});

/**
 * Version 5 (R1-94): the texts of version 3 with the model of R1-94 (the category line shows EWS;
 * a line of the field `ews` does not print). A new version, so that a recorded version 3 keeps
 * the output that it had (design §12.2 rules 4 to 6). Each new PDF of a drive with a `pdf` block
 * gets it.
 */
export const LEGACY_LINES_APPLICATION_PDF_V5: DocumentTemplate = Object.freeze({
  ...LEGACY_LINES_APPLICATION_PDF,
  version: 5,
});

// Version 6 (R1-141, owner decision of 2026-12-28): the profile does not ask the community. A drive
// that needs it asks it in its own form, and a line of its `pdf` block prints it.
const HTML_V6 = withoutBlock(HTML_V3, '    <p>Your Community : <b>{{community}}</b></p>\n');

/**
 * Version 6 (R1-141): version 5 without the row of the profile community. Each new PDF of a drive
 * with a `pdf` block gets it. A drive with no `pdf` block keeps version 4 and its legacy row.
 */
export const LEGACY_LINES_APPLICATION_PDF_V6: DocumentTemplate = Object.freeze({
  ...LEGACY_LINES_APPLICATION_PDF,
  version: 6,
  texts: Object.freeze({
    en: Object.freeze({ html: HTML_V6, css: LEGACY_LINES_APPLICATION_PDF.texts.en.css }),
    bn: Object.freeze({ html: HTML_V6, css: LEGACY_LINES_APPLICATION_PDF.texts.bn.css }),
  }),
});

// Version 7 (R1-142, owner decision of 2026-12-28): the category and the community of the drive have
// 1 row, side by side; the gender and the date of birth have the row above it.
const CATEGORY_ROW_V6 = `  <div class="cols c3">
    <p>Gender : <b>{{gender_text}}</b></p>
    <p>Category : <b>{{category_text}}</b></p>
    <p>Date of Birth : <b>{{date_of_birth}}</b></p>
  </div>
`;
const CATEGORY_ROW_V7 = `  <div class="cols c2">
    <p>Gender : <b>{{gender_text}}</b></p>
    <p>Date of Birth : <b>{{date_of_birth}}</b></p>
  </div>
  <div class="cols c2">
    <p>Category : <b>{{category_text}}</b></p>
    {{#each community_rows}}<p>Community : <b>{{text}}</b></p>{{/each}}
  </div>
`;
const HTML_V7 = withBlockReplaced(HTML_V6, CATEGORY_ROW_V6, CATEGORY_ROW_V7);

/** Version 7 (R1-142): version 6 with the community beside the category. */
export const LEGACY_LINES_APPLICATION_PDF_V7: DocumentTemplate = Object.freeze({
  ...LEGACY_LINES_APPLICATION_PDF,
  version: 7,
  texts: Object.freeze({
    en: Object.freeze({ html: HTML_V7, css: LEGACY_LINES_APPLICATION_PDF.texts.en.css }),
    bn: Object.freeze({ html: HTML_V7, css: LEGACY_LINES_APPLICATION_PDF.texts.bn.css }),
  }),
});

// Versions 8 and 9 (R1-151, owner decision of 2026-12-29): the 4 fee lines print only for an
// application that has a fee. The model gives the list `fee_block` 1 item then, and no item for
// the payment state `not_required`. The block tags touch the rows, so no empty line stays, and the
// HTML of an application with a fee is the HTML of the version before.
const FEE_ROWS = `  <div class="cols c2">
    <p>Application Fees : <b>{{fee_application}}</b></p>
    <p>Bank Charge : <b>{{fee_bank}}</b></p>
  </div>
  <div class="cols c2">
    <p>Processing Charge : <b>{{fee_processing}}</b></p>
    <p>Total Fees paid : <b>{{fee_total}}</b></p>
  </div>
`;
const FEE_BLOCK = `{{#each fee_block}}  <div class="cols c2">
    <p>Application Fees : <b>{{application}}</b></p>
    <p>Bank Charge : <b>{{bank}}</b></p>
  </div>
  <div class="cols c2">
    <p>Processing Charge : <b>{{processing}}</b></p>
    <p>Total Fees paid : <b>{{total}}</b></p>
  </div>
{{/each}}`;
const HTML_V8 = withBlockReplaced(HTML_V4, FEE_ROWS, FEE_BLOCK);
const HTML_V9 = withBlockReplaced(HTML_V7, FEE_ROWS, FEE_BLOCK);

/** Version 8 (R1-151): version 4 with the fee lines only for an application that has a fee. Each
 * new PDF of a drive with no `pdf` block gets it. */
export const LEGACY_APPLICATION_PDF_V8: DocumentTemplate = Object.freeze({
  ...LEGACY_APPLICATION_PDF_V4,
  version: 8,
  texts: Object.freeze({
    en: Object.freeze({ html: HTML_V8, css: LEGACY_APPLICATION_PDF_V4.texts.en.css }),
    bn: Object.freeze({ html: HTML_V8, css: LEGACY_APPLICATION_PDF_V4.texts.bn.css }),
  }),
});

/** Version 9 (R1-151): version 7 with the fee lines only for an application that has a fee. Each
 * new PDF of a drive with a `pdf` block gets it. */
export const LEGACY_LINES_APPLICATION_PDF_V9: DocumentTemplate = Object.freeze({
  ...LEGACY_LINES_APPLICATION_PDF_V7,
  version: 9,
  texts: Object.freeze({
    en: Object.freeze({ html: HTML_V9, css: LEGACY_LINES_APPLICATION_PDF_V7.texts.en.css }),
    bn: Object.freeze({ html: HTML_V9, css: LEGACY_LINES_APPLICATION_PDF_V7.texts.bn.css }),
  }),
});

// Version 10 (R1-153, owner decision of 2026-12-30): version 9 with the table of the uploaded
// documents. The space for it: the 2 addresses are side by side, and the lines of the drive file are
// in 2 columns. The education table is on page 1, below the addresses. The table of the documents is
// 1 area on page 2, directly before the declaration, and never on 2 pages.
// The widths and the heights here are the ones of the measure `legacy-pages.ts` of @prb/drives.
const DOCUMENTS_HEADS = DOCUMENT_HEADS.map((head) => `<th>${head}</th>`).join('');
const DOCUMENTS_BLOCK = `  {{#each documents_table}}
  <p class="dt">{{title}}</p>
  <table class="docs">
    <tr>${DOCUMENTS_HEADS}</tr>
    {{#each rows}}
    <tr><td>{{number}}</td><td>{{name}}</td><td><b>{{document_no}}</b></td><td><b>{{issue_date}}</b></td><td><b>{{authority}}</b></td></tr>
    {{/each}}
  </table>
  {{/each}}
`;
const LINES_V9 =
  '  {{#each pdf_lines}}\n  <p class="ln">{{label}} : <b>{{value}}</b></p>\n  {{/each}}\n';
const EDUCATION_FROM = '  <p class="row">Educational Qualification';
const EDUCATION_BLOCK = HTML_V9.slice(
  HTML_V9.indexOf(EDUCATION_FROM),
  HTML_V9.indexOf('</table>\n', HTML_V9.indexOf(EDUCATION_FROM)) + '</table>\n'.length,
);
const DECLARATION_HEAD = '  <p class="dh">Declaration :</p>\n';
const HTML_V10 = [
  [EDUCATION_BLOCK, ''],
  ['  {{#each addresses}}\n', '  <div class="addrs">\n  {{#each addresses}}\n'],
  // The list of the addresses ends just before the foot of page 1.
  [
    '  {{/each}}\n  <footer class="foot">',
    `  {{/each}}\n  </div>\n${EDUCATION_BLOCK}  <footer class="foot">`,
  ],
  [LINES_V9, `  <div class="lns">\n${LINES_V9}  </div>\n`],
  [DECLARATION_HEAD, DOCUMENTS_BLOCK + DECLARATION_HEAD],
].reduce((html, [block = '', next = '']) => withBlockReplaced(html, block, next), HTML_V9);

// No kerning: with it, some pairs of letters are wider than their 2 widths, and the measure of the
// pages is too small.
const DOCUMENTS_CSS = `.page { font-kerning: none; }
.f3 { font-size: ${String(PAGE_FIT_POINTS.f3)}pt; }
.f4 { font-size: ${String(PAGE_FIT_POINTS.f4)}pt; word-break: break-all; }
.addrs { display: grid; grid-template-columns: 1fr 1fr; gap: 0 4mm; }
.lns { display: grid; grid-template-columns: 1fr 1fr; gap: 0 4mm; margin: 0.3em 0; }
.dt { font-weight: 700; margin: 0.6em 0 0.3em; }
.docs { width: 100%; table-layout: fixed; margin: 0 0 0.6em; }
.docs th, .docs td { border: 0.2mm solid #000; padding: 0.5mm 1mm; text-align: left; font-weight: 400; vertical-align: top; }
${DOCUMENT_COLUMNS.map((width, index) => `.docs th:nth-child(${String(index + 1)}) { width: ${String(width)}%; }`).join('\n')}
`;

/** Version 10 (R1-153): each new PDF of a drive version with a `pdf` block and with details of its
 * documents gets it. */
export const LEGACY_LINES_APPLICATION_PDF_V10: DocumentTemplate = Object.freeze({
  ...LEGACY_LINES_APPLICATION_PDF_V9,
  version: 10,
  documents: true,
  texts: Object.freeze({
    en: Object.freeze({
      html: HTML_V10,
      css: LEGACY_LINES_APPLICATION_PDF_V9.texts.en.css + DOCUMENTS_CSS,
    }),
    bn: Object.freeze({
      html: HTML_V10,
      css: LEGACY_LINES_APPLICATION_PDF_V9.texts.bn.css + DOCUMENTS_CSS,
    }),
  }),
});
