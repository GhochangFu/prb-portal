// R1-90: the drive check of the legacy PDF (`legacyPage2WorstHeight` of @prb/drives) uses the
// measure of the model, the default declaration texts and the candidate limits. These guards fail
// when one of the sources changes and the drive check no longer covers each candidate.
import { normalizeName } from '@prb/accounts';
import { DEFAULT_DECLARATION_SETS, declarationOf } from '@prb/application';
import * as drives from '@prb/drives';
import {
  DEFAULT_DECLARATION_POINTS,
  LEGACY_WORST,
  defaultDeclarationSetOf,
  legacyPage2WorstHeight,
  page2HeightOf,
  type DriveFacts,
} from '@prb/drives';
import { t, type MessageKey } from '@prb/ui/text';
import { describe, expect, it } from 'vitest';
import { LINES_ROW, PAGE_2_LINES_LIMITS, legacyLinesDocumentModelOf } from '../src/legacy/model.js';
import {
  EMAX,
  EMAXB,
  FT_EFR,
  efrDrive,
  efrView,
  maxDriveEdit,
} from '../src/test-support/efr-seed.js';
import { K1 } from '../src/test-support/legacy-seed.js';

const ALL_EXAMINATIONS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'];

function points(text: string): number {
  return Array.from(text).length;
}

/** The rules of the EFR test drive with or without the fields of the default set choice. */
function rulesWith(paperLanguage: boolean, criminalCase: boolean) {
  const { rules } = efrDrive();
  const fields = rules.form.fields.filter(
    (field) =>
      (field.id !== 'criminal_case' || criminalCase) &&
      (field.id !== 'paper_language' || paperLanguage),
  );
  if (paperLanguage && !fields.some((field) => field.id === 'paper_language')) {
    fields.push({
      id: 'paper_language',
      section: 'service',
      type: 'pick_list',
      label: { en: 'Paper language', bn: 'ভাষা' },
      required: true,
      options: [{ code: 'en', label: { en: 'English', bn: 'ইংরেজি' } }],
    });
  }
  return { ...rules, form: { ...rules.form, fields } };
}

describe('R1-90 the guards of the worst page 2', () => {
  it('TC-R1-90-01 @prb/documents uses the measure of @prb/drives', () => {
    expect(LINES_ROW).toBe(drives.LINES_ROW);
    expect(PAGE_2_LINES_LIMITS).toBe(drives.PAGE_2_LINES_LIMITS);
  });

  it('TC-R1-90-11 the default declaration counts are the longest portal texts; the set is the set of declarationOf', () => {
    for (const [set, ids] of Object.entries(DEFAULT_DECLARATION_SETS)) {
      const counts = ids.map((id) => {
        const key = `declaration.${set}.${id}`;
        const texts =
          set.endsWith('_v2') && id === 'd'
            ? ['yes', 'no', 'none'].map((answer) => t('en', `${key}.${answer}` as MessageKey))
            : [t('en', key as MessageKey)];
        return Math.max(...texts.map(points));
      });
      expect(
        DEFAULT_DECLARATION_POINTS[set as keyof typeof DEFAULT_DECLARATION_POINTS],
        set,
      ).toEqual(counts);
    }
    const facts = { declaration: null } as Pick<DriveFacts, 'declaration'>;
    for (const paperLanguage of [false, true]) {
      for (const criminalCase of [false, true]) {
        const rules = rulesWith(paperLanguage, criminalCase);
        expect(
          defaultDeclarationSetOf(rules),
          `${String(paperLanguage)} ${String(criminalCase)}`,
        ).toBe(declarationOf(facts, rules).set);
      }
    }
  });

  it('TC-R1-90-12 (name) the longest name of the drive check is the account limit', () => {
    expect(normalizeName('N'.repeat(LEGACY_WORST.name))).toBe('N'.repeat(LEGACY_WORST.name));
    expect(() => normalizeName('N'.repeat(LEGACY_WORST.name + 1))).toThrow();
  });

  it('TC-R1-90-13 the longest candidates on the longest lists stay under the worst height', () => {
    for (const [lines, count] of [
      [25, 1],
      [18, 2],
      [11, 3],
      [4, 4],
    ] as const) {
      const edit = maxDriveEdit(lines, ALL_EXAMINATIONS.slice(0, count));
      const { facts, rules } = efrDrive(edit);
      if (facts.pdf === undefined) throw new Error('no pdf');
      const worst = legacyPage2WorstHeight(rules, facts.pdf, facts.declaration);
      expect(worst).toBeLessThanOrEqual(PAGE_2_LINES_LIMITS.max);
      for (const candidate of [EMAX, EMAXB]) {
        const model = legacyLinesDocumentModelOf(efrView(candidate, edit), {
          formTitle: FT_EFR,
          checksumKey: K1,
          pdf: facts.pdf,
        });
        const height = page2HeightOf(
          {
            boards: model.education_rows.map((row) => points(row.board)),
            lines: model.pdf_lines.map((line) => ({
              label: points(line.label),
              value: points(line.value),
            })),
            declarations: model.legacy_declarations.map((item) => ({
              number: points(item.number),
              text: points(item.text),
            })),
            name: points(model.name),
          },
          'f2',
        );
        expect(height, `${String(lines)} / ${String(count)}`).toBeLessThanOrEqual(worst);
      }
    }
  });
});
