// R1-22, owner answer Q13 (b) of 2026-12-18: version 2 of each application PDF template has a line
// "Edited on <date>" on a PDF made after an edit (edit_no > 0). A PDF of the submit (edit_no 0) has
// no such line, and its HTML is the HTML of version 1. Version 1 of each template stays in the
// library with the same bytes (the pins of old-template-golden.unit.test.ts and the pin below).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf } from '../src/legacy/model.js';
import {
  LEGACY_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF_V2,
  LEGACY_APPLICATION_PDF_V8,
} from '../src/library/application-pdf-legacy.js';
import {
  STANDARD_APPLICATION_PDF,
  STANDARD_APPLICATION_PDF_V2,
} from '../src/library/application-pdf-standard.js';
import { findTemplate, LIBRARY, validateLibrary } from '../src/library/index.js';
import { documentModelOf, type ApplicationDocumentModel } from '../src/model.js';
import type { LegacyApplicationDocumentModel } from '../src/legacy/model.js';
import type { DocumentTemplate } from '../src/template/types.js';
import { F1, FT1, K1, legacyView } from '../src/test-support/legacy-seed.js';
import { seedImages, viewA1, viewA10 } from '../src/test-support/seed.js';

/** The time of the edit: 9 April 2024 20:00 UTC is 10 April 2024 01:30 in Asia/Kolkata. */
const EDITED_AT = new Date('2024-04-09T20:00:00.000Z');

/** The SHA-256 of the texts of application_pdf_legacy version 1 (recorded from main, R1-76). */
const T_LEGACY_V1 = '80c0fb2f2d8b7122294163a47d2dc7bcb3e90548a656b2f783a47ff145dd0385';

// The golden values of version 2 (recorded from the code of the feat commit of TC-R1-22-92). A
// change of 1 of them changes the PDF of each edit made after it.
const T_STANDARD_V2 = '0992eb52f91b5b0600ddd7803ee03d36ae7e56af13611dce03d40fa0e53ed6a4';
const T_LEGACY_V2 = 'cd40ce81a8273398bbdced219cd26c0194e9e59b3d7748ce628de4c24babef95';
/** The SHA-256 of the HTML of version 2 with EDITED_AT: standard en (A1), bn (A10), legacy (F1). */
const H_STANDARD_EN = '15f8b0dfb3ecd8709b1154283883d9cb0f4ffc6f571cd3b55907df3a551f7fe9';
const H_STANDARD_BN = '1e73a2e51a5e565cd8caaee1492b78d11d685e55cff85633c8de54712a209a63';
const H_LEGACY_EN = '7340e86a08c0a03834015d065a24c4933820740c3ba9d9881a7c7b88a3de9ed8';

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function textsDigest(template: DocumentTemplate): string {
  const { en, bn } = template.texts;
  return sha256Hex(en.html + '\n' + en.css + '\n' + bn.html + '\n' + bn.css);
}

function htmlOf(
  template: DocumentTemplate,
  language: 'en' | 'bn',
  model: ApplicationDocumentModel | LegacyApplicationDocumentModel,
): string {
  const images = seedImages();
  return applicationHtmlOf({
    template,
    language,
    model,
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

/** The body of the HTML without the data URLs of the images. */
function bodyText(html: string): string {
  return html.slice(html.indexOf('<body>')).replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g, '');
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe('R1-22 Q13 (b): the line "Edited on" in version 2 of the application PDF templates', () => {
  it('TC-R1-22-92 (a) the library has version 2 of each code; findTemplate gives version 2; version 1 stays', () => {
    // R1-88: version 3 of application_pdf_legacy (the lines of the drive file).
    // R1-94: version 4 of application_pdf_legacy (version 2 without the EWS line).
    // R1-141: version 6 (the lines, without the row of the profile community).
    // R1-151: versions 8 and 9 (the fee lines only with a fee); version 8 is found first.
    // R1-153: 2 more, only for a drive version with details of its documents.
    expect(LIBRARY).toHaveLength(13);
    expect(LIBRARY).toContain(STANDARD_APPLICATION_PDF);
    expect(LIBRARY).toContain(LEGACY_APPLICATION_PDF);
    expect(STANDARD_APPLICATION_PDF.version).toBe(1);
    expect(LEGACY_APPLICATION_PDF.version).toBe(1);
    expect(findTemplate('application_pdf', 'application_pdf_standard')).toBe(
      STANDARD_APPLICATION_PDF_V2,
    );
    expect(findTemplate('application_pdf', 'application_pdf_legacy')).toBe(
      LEGACY_APPLICATION_PDF_V8,
    );
    expect(STANDARD_APPLICATION_PDF_V2).toMatchObject({
      code: 'application_pdf_standard',
      version: 2,
      kind: 'application_pdf',
    });
    expect(Object.hasOwn(STANDARD_APPLICATION_PDF_V2, 'model')).toBe(false);
    expect(LEGACY_APPLICATION_PDF_V2).toMatchObject({
      code: 'application_pdf_legacy',
      version: 2,
      kind: 'application_pdf',
      model: 'legacy',
    });
    expect(() => {
      validateLibrary(LIBRARY);
    }).not.toThrow();
    expect(() => {
      (STANDARD_APPLICATION_PDF_V2 as { version: number }).version = 3;
    }).toThrow(TypeError);
    expect(() => {
      (LEGACY_APPLICATION_PDF_V2.texts.en as { html: string }).html = '<p>x</p>';
    }).toThrow(TypeError);
  });

  it('TC-R1-22-92 (b) standard version 2 after an edit: "Edited on 10 April 2024" (en) and the Bengali line (bn), in Asia/Kolkata', () => {
    const en = documentModelOf(viewA1(), 'en', { editedAt: EDITED_AT });
    expect(en.edited).toEqual([{ text: 'Edited on 10 April 2024' }]);
    const enBody = bodyText(htmlOf(STANDARD_APPLICATION_PDF_V2, 'en', en));
    expect(enBody).toContain('<p class="edited">Edited on 10 April 2024</p>');
    expect(count(enBody, 'Edited on')).toBe(1);
    // The line is in the head, after the advertisement number.
    expect(enBody.indexOf('Edited on')).toBeGreaterThan(enBody.indexOf('class="adv"'));
    expect(enBody.indexOf('Edited on')).toBeLessThan(enBody.indexOf('</header>'));

    const bn = documentModelOf(viewA10(), 'bn', { editedAt: EDITED_AT });
    expect(bn.edited).toEqual([{ text: 'সংশোধনের তারিখ: ১০ এপ্রিল ২০২৪' }]);
    const bnBody = bodyText(htmlOf(STANDARD_APPLICATION_PDF_V2, 'bn', bn));
    expect(bnBody).toContain('<p class="edited">সংশোধনের তারিখ: ১০ এপ্রিল ২০২৪</p>');
    expect(bnBody).not.toContain('Edited on');
  });

  it('TC-R1-22-92 (c) a PDF of the submit (edit_no 0) has no line: the model and the HTML of version 2 are those of version 1', () => {
    for (const [view, language] of [
      [viewA1(), 'en'],
      [viewA10(), 'bn'],
    ] as const) {
      const model = documentModelOf(view, language);
      expect(Object.hasOwn(model, 'edited'), language).toBe(false);
      expect(documentModelOf(view, language, {})).toEqual(model);
      const v2 = htmlOf(STANDARD_APPLICATION_PDF_V2, language, model);
      expect(v2, language).toBe(htmlOf(STANDARD_APPLICATION_PDF, language, model));
      expect(v2).not.toContain('Edited on');
      expect(v2).not.toContain('class="edited"');
      expect(v2).not.toContain('সংশোধনের তারিখ');
    }
    const legacy = legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1 });
    expect(Object.hasOwn(legacy, 'edited')).toBe(false);
    const v2 = htmlOf(LEGACY_APPLICATION_PDF_V2, 'en', legacy);
    expect(v2).toBe(htmlOf(LEGACY_APPLICATION_PDF, 'en', legacy));
    expect(v2).not.toContain('Edited on');
  });

  it('TC-R1-22-92 (d) legacy version 2 after an edit: "Edited on 10 Apr 2024 01:30:00" in the foot of each page', () => {
    const model = legacyDocumentModelOf(legacyView(F1), {
      formTitle: FT1,
      checksumKey: K1,
      editedAt: EDITED_AT,
    });
    expect(model.edited).toEqual([{ text: '10 Apr 2024 01:30:00' }]);
    const body = bodyText(htmlOf(LEGACY_APPLICATION_PDF_V2, 'en', model));
    expect(count(body, '<p class="pn">Edited on 10 Apr 2024 01:30:00</p>')).toBe(2);
    const feet = body.split('<footer class="foot">').slice(1);
    expect(feet).toHaveLength(2);
    for (const foot of feet) {
      expect(foot.slice(0, foot.indexOf('</footer>'))).toContain('Edited on 10 Apr 2024 01:30:00');
    }
    // The bn text of the legacy template is the English layout (R1-76 OQ-6).
    expect(LEGACY_APPLICATION_PDF_V2.texts.bn.html).toBe(LEGACY_APPLICATION_PDF_V2.texts.en.html);
  });

  it('TC-R1-22-92 (e) version 2 differs from version 1 only by the block of the line; version 1 keeps its bytes', () => {
    expect(textsDigest(LEGACY_APPLICATION_PDF)).toBe(T_LEGACY_V1);
    for (const [v1, v2] of [
      [STANDARD_APPLICATION_PDF, STANDARD_APPLICATION_PDF_V2],
      [LEGACY_APPLICATION_PDF, LEGACY_APPLICATION_PDF_V2],
    ] as const) {
      for (const language of ['en', 'bn'] as const) {
        expect(v2.texts[language].css).toBe(v1.texts[language].css);
        const html = v2.texts[language].html;
        const blocks = html.match(/\{\{#each edited\}\}[\s\S]*?\{\{\/each\}\}/g) ?? [];
        expect(blocks.length).toBeGreaterThan(0);
        expect(blocks.reduce((rest, block) => rest.replace(block, ''), html)).toBe(
          v1.texts[language].html,
        );
      }
    }
  });

  it('TC-R1-22-92 (golden) the texts of version 2 and its HTML after an edit keep their SHA-256', () => {
    expect(textsDigest(STANDARD_APPLICATION_PDF_V2)).toBe(T_STANDARD_V2);
    expect(textsDigest(LEGACY_APPLICATION_PDF_V2)).toBe(T_LEGACY_V2);
    const editedAt = EDITED_AT;
    expect(
      sha256Hex(
        htmlOf(STANDARD_APPLICATION_PDF_V2, 'en', documentModelOf(viewA1(), 'en', { editedAt })),
      ),
    ).toBe(H_STANDARD_EN);
    expect(
      sha256Hex(
        htmlOf(STANDARD_APPLICATION_PDF_V2, 'bn', documentModelOf(viewA10(), 'bn', { editedAt })),
      ),
    ).toBe(H_STANDARD_BN);
    expect(
      sha256Hex(
        htmlOf(
          LEGACY_APPLICATION_PDF_V2,
          'en',
          legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1, editedAt }),
        ),
      ),
    ).toBe(H_LEGACY_EN);
  });
});
