// The standard template of the application PDF (design §12.2 rule 1), versions 1 and 2. The HTML
// is the same for en and bn; the CSS puts the font of the language first. The fonts come from the
// @font-face rules of the HTML maker (no url() and no @import here). Version 1 does not change
// (its pins are in old-template-golden.unit.test.ts). Version 2 (R1-22, owner answer Q13 (b) of
// 2026-12-18) is version 1 plus the line "Edited on <date>" in the head: with no value `edited`
// (the PDF of the submit) its HTML is the HTML of version 1.
import type { DocumentTemplate, TemplateText } from '../template/types.js';
import { withEditedBlock } from './edited-block.js';
import { withLinesBlock } from './lines-block.js';

const HTML = `<header class="head">
  <h1>{{label.title}}</h1>
  <p class="drive">{{drive_name}}</p>
  <p class="adv">{{label.advertisement_no}}: {{advertisement_no}}</p>
</header>
<section class="top">
  <table class="kv">
    <tr>
      <th scope="row">{{label.application_no}}</th>
      <td class="no">{{application_no}}</td>
    </tr>
    <tr>
      <th scope="row">{{label.name}}</th>
      <td>{{name}}</td>
    </tr>
    <tr>
      <th scope="row">{{label.father_name}}</th>
      <td>{{father_name}}</td>
    </tr>
    <tr>
      <th scope="row">{{label.mother_name}}</th>
      <td>{{mother_name}}</td>
    </tr>
    <tr>
      <th scope="row">{{label.submitted_on}}</th>
      <td>{{submitted_on}}</td>
    </tr>
  </table>
  <div class="images">
    <figure>
      {{image photo}}
      <figcaption>{{label.photo}}</figcaption>
    </figure>
    <figure>
      {{image signature}}
      <figcaption>{{label.signature}}</figcaption>
    </figure>
  </div>
</section>
{{#each sections}}
<section class="answers">
  <h2>{{title}}</h2>
  <table class="kv">
    {{#each rows}}
    <tr>
      <th scope="row">{{label}}</th>
      <td>{{value}}</td>
    </tr>
    {{/each}}
  </table>
</section>
{{/each}}
<section class="declaration">
  <h2>{{label.declaration}}</h2>
  <ol>
    {{#each declarations}}
    <li>{{text}}</li>
    {{/each}}
  </ol>
  <p class="place">{{label.place}}: {{place}}</p>
</section>
`;

function cssOf(fontStack: string): string {
  return `@page { size: A4; margin: 15mm; }
body { margin: 0; font-family: ${fontStack}; font-size: 10.5pt; line-height: 1.4; color: #000; }
h1 { font-size: 16pt; margin: 0 0 2mm; }
h2 { font-size: 12pt; margin: 5mm 0 2mm; }
.head { text-align: center; margin-bottom: 4mm; }
.head p { margin: 1mm 0; }
.top { display: flex; gap: 6mm; align-items: flex-start; }
.top .kv { flex: 1; }
table.kv { width: 100%; border-collapse: collapse; }
table.kv th, table.kv td { border: 0.3mm solid #000; padding: 1.5mm 2mm; text-align: left; vertical-align: top; }
table.kv th { width: 40%; font-weight: 700; }
.images { display: flex; flex-direction: column; gap: 3mm; }
.images figure { margin: 0; text-align: center; }
.images img { max-height: 45mm; max-width: 45mm; border: 0.3mm solid #000; }
.no { font-weight: 700; }
.answers, .declaration { break-inside: auto; }
tr { break-inside: avoid; }
`;
}

// Version 2: the line of an edit at the end of the head, after the advertisement number. The text
// of the line is a text of @prb/ui (`pdf.form.editedOn`), so it is in the language of the PDF.
const HTML_V2 = withEditedBlock(
  HTML,
  '\n</header>',
  '{{#each edited}}\n  <p class="edited">{{text}}</p>{{/each}}',
);

function text(fontStack: string, html: string = HTML): TemplateText {
  return Object.freeze({ html, css: cssOf(fontStack) });
}

export const STANDARD_APPLICATION_PDF: DocumentTemplate = Object.freeze({
  code: 'application_pdf_standard',
  version: 1,
  kind: 'application_pdf',
  texts: Object.freeze({
    en: text("'Public Sans', 'Noto Sans Bengali', sans-serif"),
    bn: text("'Noto Sans Bengali', 'Public Sans', sans-serif"),
  }),
});

/** Version 2 (R1-22 Q13 (b)): version 1 with the line "Edited on <date>" after an edit. */
export const STANDARD_APPLICATION_PDF_V2: DocumentTemplate = Object.freeze({
  code: 'application_pdf_standard',
  version: 2,
  kind: 'application_pdf',
  texts: Object.freeze({
    en: text("'Public Sans', 'Noto Sans Bengali', sans-serif", HTML_V2),
    bn: text("'Noto Sans Bengali', 'Public Sans', sans-serif", HTML_V2),
  }),
});

// Version 3 (R1-153): version 2 with the table of the uploaded documents after the answers.
const DOCUMENTS_BLOCK = `{{#each documents}}
<section class="answers">
  <h2>{{title}}</h2>
  <table class="kv docs">
    <tr>
      <th scope="col">{{head_number}}</th>
      <th scope="col">{{head_name}}</th>
      <th scope="col">{{head_document_no}}</th>
      <th scope="col">{{head_issue_date}}</th>
      <th scope="col">{{head_authority}}</th>
    </tr>
    {{#each rows}}
    <tr>
      <td>{{number}}</td>
      <td>{{name}}</td>
      <td>{{document_no}}</td>
      <td>{{issue_date}}</td>
      <td>{{authority}}</td>
    </tr>
    {{/each}}
  </table>
</section>
{{/each}}
`;
const HTML_V3 = withLinesBlock(HTML_V2, '<section class="declaration">', DOCUMENTS_BLOCK);
const DOCUMENTS_CSS = `.docs { table-layout: fixed; }
table.docs th { width: auto; }
table.docs th:nth-child(1) { width: 8%; }
table.docs th:nth-child(4) { width: 15%; }
table.docs td { overflow-wrap: anywhere; }
`;

function documentsText(version2: TemplateText): TemplateText {
  return Object.freeze({ html: HTML_V3, css: version2.css + DOCUMENTS_CSS });
}

/** Version 3 (R1-153): each new PDF of a drive version with details of its documents gets it. */
export const STANDARD_APPLICATION_PDF_V3: DocumentTemplate = Object.freeze({
  ...STANDARD_APPLICATION_PDF_V2,
  version: 3,
  documents: true,
  texts: Object.freeze({
    en: documentsText(STANDARD_APPLICATION_PDF_V2.texts.en),
    bn: documentsText(STANDARD_APPLICATION_PDF_V2.texts.bn),
  }),
});
