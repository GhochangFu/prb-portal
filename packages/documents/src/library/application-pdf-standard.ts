// The standard template of the application PDF (design §12.2 rule 1), version 1. The HTML is the
// same for en and bn; the CSS puts the font of the language first. The fonts come from the
// @font-face rules of the HTML maker (no url() and no @import here).
import type { DocumentTemplate, TemplateText } from '../template/types.js';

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

function text(fontStack: string): TemplateText {
  return Object.freeze({ html: HTML, css: cssOf(fontStack) });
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
