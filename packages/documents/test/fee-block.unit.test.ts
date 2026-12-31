// R1-151 point 5: the application PDF in the legacy layout has the 4 fee lines only for an
// application that has a fee. 2 new template versions do this; no old version changes.
import { createHash } from 'node:crypto';
import type { DraftView } from '@prb/application';
import type { PdfFacts } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf, legacyLinesDocumentModelOf } from '../src/legacy/model.js';
import { findTemplate, LIBRARY } from '../src/library/index.js';
import type { DocumentTemplate } from '../src/template/types.js';
import { E1, FT_EFR, PDF_EFR, efrView } from '../src/test-support/efr-seed.js';
import { F1, FT1, K1, legacyView } from '../src/test-support/legacy-seed.js';
import { seedImages } from '../src/test-support/seed.js';

const CODE = 'application_pdf_legacy';
const LABELS = ['Application Fees', 'Bank Charge', 'Processing Charge', 'Total Fees paid'];
const EDITED_AT = new Date('2026-04-02T05:00:00.000Z');

/** The SHA-256 of the texts (en html, en css, bn html, bn css) of each version on main (R1-150). */
const MAIN: Readonly<Record<string, string>> = {
  'application_pdf_standard 1': '37e6c0fbadbffab2cb38efb1ebafbc08f712db4b5bf638d2b7980a21f0a8e699',
  'application_pdf_standard 2': '0992eb52f91b5b0600ddd7803ee03d36ae7e56af13611dce03d40fa0e53ed6a4',
  'application_pdf_legacy 1': '80c0fb2f2d8b7122294163a47d2dc7bcb3e90548a656b2f783a47ff145dd0385',
  'application_pdf_legacy 2': 'cd40ce81a8273398bbdced219cd26c0194e9e59b3d7748ce628de4c24babef95',
  'application_pdf_legacy 3': 'c3c014d49b673d84d76794fea2d396229883775178821aae767b50816a396926',
  'application_pdf_legacy 4': '5de2892ce77fcce87c3285315da34f684d73a582413788909f44916fed106bc8',
  'application_pdf_legacy 5': 'c3c014d49b673d84d76794fea2d396229883775178821aae767b50816a396926',
  'application_pdf_legacy 6': '0a7522dd5ea411702e6e6ab5e148e4ef79d3b1ee0795585bf26d763904d22017',
  'application_pdf_legacy 7': '2705dd2efeba826723ddebf90002a6f275f1c26f939d81962efd364bb1e7a37e',
};

type Changes = Partial<Pick<DraftView, 'paymentState' | 'fee'>>;
type Language = 'en' | 'bn';

function versionOf(version: number): DocumentTemplate {
  const template = LIBRARY.find((item) => item.code === CODE && item.version === version);
  if (template === undefined) throw new Error(`no version ${String(version)}`);
  return template;
}

function latest(lines: boolean): DocumentTemplate {
  const template = findTemplate('application_pdf', CODE, LIBRARY, { lines });
  if (template === undefined) throw new Error('no template');
  return template;
}

/** The HTML of the 2 layouts: `lines` is the layout with the lines of the drive file. */
function htmlOf(template: DocumentTemplate, language: Language, changes: Changes, editedAt?: Date) {
  const edited = editedAt === undefined ? {} : { editedAt };
  const model =
    template.model === 'legacy_lines'
      ? legacyLinesDocumentModelOf(
          { ...efrView(E1), ...changes },
          {
            formTitle: FT_EFR,
            checksumKey: K1,
            pdf: PDF_EFR as unknown as PdfFacts,
            ...edited,
          },
        )
      : legacyDocumentModelOf(
          { ...legacyView(F1), ...changes },
          { formTitle: FT1, checksumKey: K1, ...edited },
        );
  const images = seedImages();
  return applicationHtmlOf({
    template,
    language,
    model,
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

/** The 2 rows of the 4 fee lines in the HTML of version 4 and 7. */
const FEE_ROWS =
  / {2}<div class="cols c2">\n {4}<p>Application Fees : <b>[^<]*<\/b><\/p>\n {4}<p>Bank Charge : <b>[^<]*<\/b><\/p>\n {2}<\/div>\n {2}<div class="cols c2">\n {4}<p>Processing Charge : <b>[^<]*<\/b><\/p>\n {4}<p>Total Fees paid : <b>[^<]*<\/b><\/p>\n {2}<\/div>\n/;

/** The new version and the version that it replaces, for the 2 layouts. */
const PAIRS = [
  { lines: false, old: 4 },
  { lines: true, old: 7 },
] as const;

describe('R1-151 the fee lines of the application PDF', () => {
  it('TC-R1-151-39 no old version changes: a failure here means that a recorded version has another output', () => {
    for (const [name, digest] of Object.entries(MAIN)) {
      const template = LIBRARY.find((item) => `${item.code} ${String(item.version)}` === name);
      if (template === undefined) throw new Error(name);
      const { en, bn } = template.texts;
      const text = [en.html, en.css, bn.html, bn.css].join('\n');
      expect(createHash('sha256').update(text, 'utf8').digest('hex'), name).toBe(digest);
    }
    for (const { old } of PAIRS) {
      const html = htmlOf(versionOf(old), 'en', { paymentState: 'not_required' });
      for (const label of LABELS) expect(html).toContain(`${label} : <b>Rs. 0.00</b>`);
    }
  });

  it('TC-R1-151-40 the library gives a new version for each layout; the standard template stays', () => {
    const [plain, lines] = [latest(false), latest(true)];
    expect([plain.version, plain.model]).toEqual([8, 'legacy']);
    expect([lines.version, lines.model]).toEqual([9, 'legacy_lines']);
    // R1-153: 2 more, only for a drive version with details of its documents.
    expect(LIBRARY).toHaveLength(13);
    const standard = findTemplate('application_pdf', 'application_pdf_standard');
    expect(standard?.version).toBe(2);
    for (const label of LABELS) expect(standard?.texts.en.html).not.toContain(label);
  });

  it('TC-R1-151-41 not_required: no fee line, no gap, and all other HTML as before', () => {
    for (const { lines, old } of PAIRS) {
      for (const language of ['en', 'bn'] as const) {
        for (const fee of [null, { onlinePaise: 0 }, { onlinePaise: 17_000 }]) {
          for (const editedAt of [undefined, EDITED_AT]) {
            const changes: Changes = { paymentState: 'not_required', fee };
            const now = htmlOf(latest(lines), language, changes, editedAt);
            const before = htmlOf(versionOf(old), language, changes, editedAt);
            expect(before).toMatch(FEE_ROWS);
            expect(now).toBe(before.replace(FEE_ROWS, ''));
            for (const label of LABELS) expect(now).not.toContain(label);
            expect(now).not.toContain('Rs.');
          }
        }
      }
    }
  });

  it('TC-R1-151-42 paid and pending: the 4 fee lines, as before', () => {
    for (const { lines, old } of PAIRS) {
      for (const language of ['en', 'bn'] as const) {
        for (const paymentState of ['paid', 'pending'] as const) {
          for (const [fee, amount] of [
            [{ onlinePaise: 17_000 }, 'Rs. 170.00'],
            [null, ''],
          ] as const) {
            const html = htmlOf(latest(lines), language, { paymentState, fee });
            expect(html).toBe(htmlOf(versionOf(old), language, { paymentState, fee }));
            expect(html).toContain(`Application Fees : <b>${amount}</b>`);
            expect(html).toContain('Bank Charge : <b></b>');
            expect(html).toContain('Processing Charge : <b></b>');
            expect(html).toContain(`Total Fees paid : <b>${amount}</b>`);
          }
        }
      }
    }
  });
});
