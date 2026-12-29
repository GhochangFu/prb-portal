// R1-94 (owner answer Q2 of #121): the legacy application PDF shows `Category : EWS` for an EWS
// candidate and has no EWS line. The test data is invented.
import type { PdfFacts } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf, legacyLinesDocumentModelOf } from '../src/legacy/model.js';
import {
  LEGACY_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF_V2,
  LEGACY_APPLICATION_PDF_V4,
  LEGACY_APPLICATION_PDF_V8,
  LEGACY_LINES_APPLICATION_PDF,
  LEGACY_LINES_APPLICATION_PDF_V5,
  LEGACY_LINES_APPLICATION_PDF_V9,
} from '../src/library/application-pdf-legacy.js';
import { findTemplate } from '../src/library/index.js';
import { E1, FT_EFR, PDF_EFR, efrView } from '../src/test-support/efr-seed.js';
import { F1, FT1, K1, legacyView, type LegacyCandidate } from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';

type DriveEdit = (config: Record<string, unknown>) => void;

/** F1 with the given profile category (the drive values come from the profile at the submit). */
function withCategory(category: string): LegacyCandidate {
  return { ...F1, profile: { ...F1.profile, personal: { ...F1.profile.personal, category } } };
}

function modelOf(candidate: LegacyCandidate, edit?: DriveEdit) {
  return legacyDocumentModelOf(legacyView(candidate, edit), { formTitle: FT1, checksumKey: K1 });
}

/** The test drive with 1 more category option `E` (the own EWS option of a drive). */
const OWN_E: DriveEdit = (config) => {
  const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
  const field = rules.form.fields.find((item) => item.id === 'category');
  if (field === undefined) throw new Error('no category field');
  (field.options as Record<string, unknown>[]).push({
    code: 'E',
    label: { en: 'Economically Weaker Section', bn: 'অর্থনৈতিকভাবে দুর্বল শ্রেণি' },
  });
};

/** E1 (ST on DRV_EFR) with the profile category EWS. */
function efrEws(): LegacyCandidate {
  return {
    ...E1,
    profile: { ...E1.profile, personal: { ...E1.profile.personal, category: 'EWS' } },
  };
}

function linesModelOf(candidate: LegacyCandidate, pdf: PdfFacts = PDF_EFR as unknown as PdfFacts) {
  return legacyLinesDocumentModelOf(efrView(candidate), {
    formTitle: FT_EFR,
    checksumKey: K1,
    pdf,
  });
}

function htmlOf(
  template: typeof LEGACY_APPLICATION_PDF,
  language: 'en' | 'bn',
  model: ReturnType<typeof modelOf>,
): string {
  const images = seedImages();
  return applicationHtmlOf({
    template,
    language,
    model,
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

describe('R1-94 the category line of the legacy PDF', () => {
  it('TC-R1-94-01 category G with ews true prints Category EWS', () => {
    const view = legacyView(withCategory('EWS'));
    expect(view.values.category).toBe('G');
    expect(view.values.ews).toBe(true);
    expect(modelOf(withCategory('EWS')).category_text).toBe('EWS');
  });

  it('TC-R1-94-02 the own option E of a drive prints the portal text EWS, not its label', () => {
    expect(legacyView(withCategory('EWS'), OWN_E).values.category).toBe('E');
    expect(modelOf(withCategory('EWS'), OWN_E).category_text).toBe('EWS');
  });

  it('TC-R1-94-03 each other category keeps the English option label', () => {
    const cases: [LegacyCandidate, DriveEdit | undefined, string][] = [
      [withCategory('UR'), undefined, 'General'],
      [withCategory('SC'), undefined, 'SC'],
      [withCategory('ST'), undefined, 'ST'],
      [withCategory('OBC'), undefined, 'OBC'],
    ];
    for (const [candidate, edit, label] of cases) {
      expect(modelOf(candidate, edit).category_text, label).toBe(label);
    }
  });

  it('TC-R1-94-04 the security marks keep the drive code of the category', () => {
    const ews = modelOf(withCategory('EWS'));
    const general = modelOf(withCategory('UR'));
    expect(ews.category_text).toBe('EWS');
    expect(general.category_text).toBe('General');
    expect(ews.watermark_tiles).toEqual(general.watermark_tiles);
    expect(ews.barcode_page_1).toEqual(general.barcode_page_1);
    expect(ews.barcode_page_2).toEqual(general.barcode_page_2);
    expect(ews.checksum).toBe(general.checksum);
  });

  it('TC-R1-94-05 version 4 is version 2 without the EWS block, in en and bn', () => {
    const block = ' <span class="gap">EWS : <b>{{ews_text}}</b></span>';
    expect(LEGACY_APPLICATION_PDF_V4).toMatchObject({
      code: 'application_pdf_legacy',
      version: 4,
      kind: 'application_pdf',
      model: 'legacy',
    });
    for (const language of ['en', 'bn'] as const) {
      const v2 = LEGACY_APPLICATION_PDF_V2.texts[language];
      const v4 = LEGACY_APPLICATION_PDF_V4.texts[language];
      expect(v2.html).toContain(block);
      expect(v4.html).toBe(v2.html.replace(block, ''));
      expect(v4.css).toBe(v2.css);
      expect(v4.html).toContain('Category : <b>{{category_text}}</b>');
      expect(v4.html).not.toContain('EWS :');
    }
  });

  it('TC-R1-94-06 versions 1 to 3 stay; findTemplate gives 8, and 9 with lines (R1-151)', () => {
    expect(LEGACY_APPLICATION_PDF.version).toBe(1);
    expect(LEGACY_APPLICATION_PDF_V2.version).toBe(2);
    expect(LEGACY_LINES_APPLICATION_PDF.version).toBe(3);
    for (const template of [LEGACY_APPLICATION_PDF, LEGACY_APPLICATION_PDF_V2]) {
      expect(template.texts.en.html).toContain('EWS : <b>{{ews_text}}</b>');
    }
    expect(findTemplate('application_pdf', 'application_pdf_legacy')).toBe(
      LEGACY_APPLICATION_PDF_V8,
    );
    expect(
      findTemplate('application_pdf', 'application_pdf_legacy', undefined, { lines: true }),
    ).toBe(LEGACY_LINES_APPLICATION_PDF_V9);
  });

  it('TC-R1-94-12 version 5 has the texts of version 3 and the model legacy_lines', () => {
    // The R1-94 model changes the output of a drive with a pdf block (category EWS, no ews line):
    // a new version, so that a recorded version 3 keeps its meaning (design §12.2 rules 4 to 6).
    expect(LEGACY_LINES_APPLICATION_PDF_V5).toMatchObject({
      code: 'application_pdf_legacy',
      version: 5,
      kind: 'application_pdf',
      model: 'legacy_lines',
    });
    expect(LEGACY_LINES_APPLICATION_PDF_V5.texts).toEqual(LEGACY_LINES_APPLICATION_PDF.texts);
    expect(LEGACY_LINES_APPLICATION_PDF.version).toBe(3);
  });

  it('TC-R1-94-07 the HTML of version 4 has Category : EWS and no EWS line, in en and bn', () => {
    const model = modelOf(withCategory('EWS'));
    for (const language of ['en', 'bn'] as const) {
      const html = htmlOf(LEGACY_APPLICATION_PDF_V4, language, model);
      expect(html, language).toContain('Category : <b>EWS</b>');
      expect(html, language).not.toContain('EWS :');
    }
  });

  it('TC-R1-94-08 the lines model of a pdf block prints Category EWS', () => {
    expect(linesModelOf(efrEws()).category_text).toBe('EWS');
    expect(linesModelOf(E1).category_text).toBe('ST');
  });

  it('TC-R1-94-09 a line of the field ews prints for no candidate; the other lines keep their order', () => {
    const base = PDF_EFR as unknown as PdfFacts;
    const lines = [...base.lines];
    lines.splice(2, 0, {
      field: 'ews',
      label: { en: 'EWS', bn: 'ইডব্লিউএস' },
      hidden: 'not_applicable',
    });
    const pdf: PdfFacts = { examinations: base.examinations, lines };
    for (const [ews, candidate] of [
      [true, efrEws()],
      [false, E1],
    ] as const) {
      const expected = linesModelOf(candidate).pdf_lines;
      const model = linesModelOf(candidate, pdf);
      expect(model.pdf_lines, String(ews)).toEqual(expected);
      expect(
        model.pdf_lines.some((line) => line.label === 'EWS'),
        String(ews),
      ).toBe(false);
    }
  });
});
