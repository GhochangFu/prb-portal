// R1-88 (plan Task 1, pins): a drive with no `pdf` block keeps the model, the HTML and the text of
// application_pdf_legacy versions 1 and 2 of main. The values were recorded from the code of main
// before the first code change of R1-88 (the models in golden/legacy-models-main.json). A failure
// here means that each existing legacy PDF is made again.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf } from '../src/legacy/model.js';
import {
  LEGACY_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF_V2,
} from '../src/library/application-pdf-legacy.js';
import type { DocumentTemplate } from '../src/template/types.js';
import {
  F1,
  F2,
  F3,
  F4,
  F4B,
  FT1,
  K1,
  legacyView,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';

/** The SHA-256 (hex) of the HTML of version 1 / 2 on main (print copies of the seed images). */
const LS_F1_V1 = 'ea199d7b20ada5163a8d874060b669e8428c028d34ec5e81dff48c344ce10ba8';
const LS_F1_V2 = 'ea199d7b20ada5163a8d874060b669e8428c028d34ec5e81dff48c344ce10ba8';
const LS_F1E_V2 = 'c06a7139526c7d88a79132805bbbabcd11b2eb3c1d8ffbfee3dd9c18131655d0';
const LS_F4B_V2 = 'bea3c7d413c138a1c1d34103caa93c6963182324d3c5b1a98df18ce721c8af6d';
/** The SHA-256 (hex) of the texts (en html, en css, bn html, bn css) of version 1 / 2 on main. */
const LT_V1 = '80c0fb2f2d8b7122294163a47d2dc7bcb3e90548a656b2f783a47ff145dd0385';
const LT_V2 = 'cd40ce81a8273398bbdced219cd26c0194e9e59b3d7748ce628de4c24babef95';

const EDITED_AT = new Date('2026-04-02T05:00:00.000Z');

/** LM_F1 to LM_F1E: the models of main. JSON.parse keeps the order of the keys. */
const GOLDEN = JSON.parse(
  readFileSync(new URL('./golden/legacy-models-main.json', import.meta.url), 'utf8'),
) as Record<'LM_F1' | 'LM_F2' | 'LM_F3' | 'LM_F4' | 'LM_F4B' | 'LM_F1E', unknown>;

function modelOf(candidate: LegacyCandidate, editedAt?: Date) {
  return legacyDocumentModelOf(legacyView(candidate), {
    formTitle: FT1,
    checksumKey: K1,
    ...(editedAt === undefined ? {} : { editedAt }),
  });
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function htmlHash(
  template: DocumentTemplate,
  language: 'en' | 'bn',
  model: ReturnType<typeof modelOf>,
) {
  const images = seedImages();
  return sha256Hex(
    applicationHtmlOf({
      template,
      language,
      model,
      images: { photo: images.photo.print, signature: images.signature.print },
    }),
  );
}

function textHash(template: DocumentTemplate): string {
  const { en, bn } = template.texts;
  return sha256Hex(en.html + '\n' + en.css + '\n' + bn.html + '\n' + bn.css);
}

describe('R1-88 the legacy PDF of a drive with no pdf block (pins)', () => {
  it('TC-R1-88-13 a drive with no pdf block gives the model of main: a failure here means each existing legacy PDF is made again', () => {
    const cases: [keyof typeof GOLDEN, ReturnType<typeof modelOf>][] = [
      ['LM_F1', modelOf(F1)],
      ['LM_F2', modelOf(F2)],
      ['LM_F3', modelOf(F3)],
      ['LM_F4', modelOf(F4)],
      ['LM_F4B', modelOf(F4B)],
      ['LM_F1E', modelOf(F1, EDITED_AT)],
    ];
    for (const [name, model] of cases) {
      expect(JSON.stringify(model), name).toBe(JSON.stringify(GOLDEN[name]));
      expect(Object.hasOwn(model, 'pdf_lines'), name).toBe(false);
      expect(
        model.education_rows.map((row) => row.examination),
        name,
      ).toEqual([
        'Madhyamik (Class X)',
        'Higher Secondary (10+2)',
        'Graduation',
        'Post Graduation',
      ]);
    }
    expect(modelOf(F4).fit_page_1).toBe('f2');
  });

  it('TC-R1-88-14 versions 1 and 2 of application_pdf_legacy keep their text and their HTML', () => {
    expect(htmlHash(LEGACY_APPLICATION_PDF, 'en', modelOf(F1))).toBe(LS_F1_V1);
    expect(htmlHash(LEGACY_APPLICATION_PDF_V2, 'en', modelOf(F1))).toBe(LS_F1_V2);
    expect(htmlHash(LEGACY_APPLICATION_PDF_V2, 'en', modelOf(F1, EDITED_AT))).toBe(LS_F1E_V2);
    // R1-94: F4B is EWS (G with ews true), so its model has the category text EWS. The pin of the
    // template takes the category text of main, to show that version 2 does not change.
    expect(
      htmlHash(LEGACY_APPLICATION_PDF_V2, 'bn', { ...modelOf(F4B), category_text: 'General' }),
    ).toBe(LS_F4B_V2);
    expect(textHash(LEGACY_APPLICATION_PDF)).toBe(LT_V1);
    expect(textHash(LEGACY_APPLICATION_PDF_V2)).toBe(LT_V2);
  });
});
