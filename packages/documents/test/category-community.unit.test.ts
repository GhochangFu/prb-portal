// R1-142 (owner decision of 2026-12-28): the application PDF shows the OBC community in the
// category line and the community of the drive beside it, as "Community". The test data is invented.
import type { PdfFacts } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { legacyLinesDocumentModelOf } from '../src/legacy/model.js';
import {
  LEGACY_LINES_APPLICATION_PDF_V6,
  LEGACY_LINES_APPLICATION_PDF_V7,
  LEGACY_LINES_APPLICATION_PDF_V9,
} from '../src/library/application-pdf-legacy.js';
import { LIBRARY, findTemplate } from '../src/library/index.js';
import { checkTemplate } from '../src/template/check.js';
import { E1, FT_EFR, PDF_EFR, efrView } from '../src/test-support/efr-seed.js';
import { K1, type LegacyCandidate } from '../src/test-support/legacy-seed.js';

const PDF = PDF_EFR as unknown as PdfFacts;

/** The test drive with the community limited by the category, as in the EFR drive file. */
function limited(config: Record<string, unknown>): void {
  const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
  const field = rules.form.fields.find((item) => item.id === 'efr_community');
  if (field === undefined) throw new Error('no community field');
  field.limitBy = 'category';
}

function modelOf(candidate: LegacyCandidate) {
  return legacyLinesDocumentModelOf(efrView(candidate, limited), {
    formTitle: FT_EFR,
    checksumKey: K1,
    pdf: PDF,
  });
}

function obc(obcCommunity: string | null): LegacyCandidate {
  return {
    ...E1,
    profile: {
      ...E1.profile,
      personal: { ...E1.profile.personal, category: 'OBC', obcCommunity },
    },
  };
}

describe('R1-142 the category and the community of the PDF', () => {
  it('TC-R1-142-20 the category line has the OBC community in brackets', () => {
    expect(modelOf(obc('kurmi')).category_text).toBe('OBC (Kurmi)');
    expect(modelOf(obc(null)).category_text).toBe('OBC');
    expect(modelOf(E1).category_text).not.toContain('(');
  });

  it('TC-R1-142-21 the community of the drive is beside the category and not in the lines', () => {
    const view = efrView(E1, limited);
    const field = view.form.fields.find(
      (item) => item.type === 'pick_list' && item.limitBy === 'category',
    );
    expect(field).toBeDefined();
    const model = modelOf(E1);
    expect(model.community_rows).toHaveLength(1);
    expect(model.community_rows[0]?.text).not.toBe('');
    const line = PDF.lines.find((item) => item.field === field?.id);
    expect(model.pdf_lines.map((item) => item.label)).not.toContain(line?.label.en);
  });

  it('TC-R1-142-22 versions 7 and 9 have the community in the category row; 9 is the lines template (R1-151)', () => {
    expect(
      findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, { lines: true }),
    ).toBe(LEGACY_LINES_APPLICATION_PDF_V9);
    for (const language of ['en', 'bn'] as const) {
      for (const template of [LEGACY_LINES_APPLICATION_PDF_V7, LEGACY_LINES_APPLICATION_PDF_V9]) {
        const { html, css } = template.texts[language];
        expect(css).toBe(LEGACY_LINES_APPLICATION_PDF_V6.texts[language].css);
        expect(html).toContain(
          '<p>Category : <b>{{category_text}}</b></p>\n    {{#each community_rows}}<p>Community : <b>{{text}}</b></p>{{/each}}',
        );
        expect(html).not.toContain('EFR Community');
        expect(checkTemplate({ kind: 'application_pdf', html, css })).toEqual([]);
      }
    }
  });
});
