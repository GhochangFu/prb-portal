// R1-153 part 3: the model and the HTML of a draft PDF. The draft has the values of the final PDF
// and none of its proofs: no number, no time, no barcode, no checksum, no candidate watermark.
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf, legacyLinesDocumentModelOf } from '../src/legacy/model.js';
import { findTemplate } from '../src/library/index.js';
import { documentModelOf } from '../src/model.js';
import { E1, FT_EFR, efrDrive, efrView } from '../src/test-support/efr-seed.js';
import { F1, FT1, K1, legacyView } from '../src/test-support/legacy-seed.js';
import { seedImages, viewA1, viewA10 } from '../src/test-support/seed.js';

const MARKS = [
  'application_no',
  'submitted_on',
  'submitted_at',
  'checksum',
  'watermark_tiles',
  'barcode_page_1',
  'barcode_page_2',
];

function without(model: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(model).filter(([key]) => !MARKS.includes(key)));
}

const images = () => {
  const { photo, signature } = seedImages();
  return { photo: photo.print, signature: signature.print };
};

describe('R1-153 the draft PDF', () => {
  it('TC-R1-153-62 the standard template: the same values, no number and no time', () => {
    for (const [view, language] of [
      [viewA1(), 'en'],
      [viewA10(), 'bn'],
    ] as const) {
      const final = documentModelOf(view, language);
      const draft = documentModelOf(view, language, { draft: true });
      expect(without(draft)).toEqual(without(final));
      expect(draft.application_no).toBe('DRAFT');
      expect(draft.submitted_on).toBe('DRAFT');
    }
  });

  it.each([
    [
      'legacy',
      () => legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: K1 }),
      () => legacyDocumentModelOf(legacyView(F1), { formTitle: FT1, checksumKey: '', draft: true }),
    ],
    [
      'legacy_lines',
      () => linesModel(efrView(E1), { checksumKey: K1 }),
      () => linesModel(efrView(E1), { checksumKey: '', draft: true }),
    ],
  ])('TC-R1-153-62 the %s template: the same values, no proof of the final form', (_, a, b) => {
    const final = a();
    const draft = b();
    expect(without(draft)).toEqual(without(final));
    expect(draft).toMatchObject({
      application_no: 'DRAFT',
      submitted_at: 'DRAFT',
      checksum: 'DRAFT',
      barcode_page_1: [],
      barcode_page_2: [],
    });
    expect(new Set(draft.watermark_tiles.map((tile) => tile.text))).toEqual(new Set(['DRAFT']));
    expect(draft.watermark_tiles).toHaveLength(final.watermark_tiles.length);
  });

  it('TC-R1-153-63 the mark is in the draft only, and the final HTML keeps its bytes', () => {
    const template = findTemplate('application_pdf', 'application_pdf_standard');
    if (template === undefined) throw new Error('no template');
    const model = documentModelOf(viewA1(), 'en');
    const input = { template, language: 'en' as const, model, images: images() };
    const final = applicationHtmlOf(input);
    const draft = applicationHtmlOf({ ...input, draft: true });
    expect(final).not.toContain('DRAFT');
    expect(draft).toContain('<div class="draft-mark"');
    // The draft is the final HTML with 1 style and 1 layer more.
    const plain = draft
      .replace(/<style data-draft>[^<]*<\/style>/, '')
      .replace(/<div class="draft-mark"[\s\S]*?<\/div>(?=<\/body>)/, '');
    expect(plain).toBe(final);
  });
});

function linesModel(view: DraftView, options: { checksumKey: string; draft?: boolean }) {
  const { facts } = efrDrive();
  if (facts.pdf === undefined) throw new Error('no pdf block');
  return legacyLinesDocumentModelOf(view, { formTitle: FT_EFR, pdf: facts.pdf, ...options });
}
