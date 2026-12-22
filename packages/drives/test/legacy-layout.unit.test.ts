// R1-90 (owner answer OQ-10 (b) of #119): the drive check refuses a `pdf` block whose longest
// possible values cannot fit page 2 of the legacy application PDF (`legacy_layout_overflow`).
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import {
  LEGACY_WORST,
  LINES_ROW,
  PAGE_2_LINES_LIMITS,
  legacyPage2WorstHeight,
  longestLineValue,
  page2HeightOf,
} from '../src/index.js';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult, PdfFacts } from '../src/types.js';
import { getAt, setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { efrConfig, errorsOf, loadEfr, maxConfig } from './support/pdf-block.js';

const ALL_EXAMINATIONS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'];
const OVERFLOW = [{ path: 'pdf', code: 'legacy_layout_overflow', params: {} }];

type Field = RuleConfig['form']['fields'][number];

/** A load at upload or at publish: with the page 2 check (owner answer Q4 (b) of #122). */
function load(config: JsonObject): DriveConfigResult {
  return loadDriveConfigText(JSON.stringify(config), { layoutCheck: true });
}

function loaded(result: DriveConfigResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

/** `count` text fields `long_<i>` with `maxLength`, added to the form, each with a line. */
function longLines(count: number, maxLength = 200, label = 'Long') {
  return (config: JsonObject) => {
    const fields = getAt(config, 'rules.form.fields') as JsonObject[];
    const lines = getAt(config, 'pdf.lines') as JsonObject[];
    for (let index = 1; index <= count; index += 1) {
      const id = `long_${String(index)}`;
      fields.push({
        id,
        section: 'service',
        type: 'text',
        label: { en: `Long ${String(index)}`, bn: 'দীর্ঘ' },
        required: false,
        maxLength,
      });
      lines.push({ field: id, label: { en: label, bn: 'দীর্ঘ' } });
    }
  };
}

/** The worst height of a loaded file. */
function worstOf(config: JsonObject): number {
  const { rules, facts } = loaded(load(config));
  if (facts.pdf === undefined) throw new Error('no pdf');
  return legacyPage2WorstHeight(rules, facts.pdf, facts.declaration);
}

/** The formula P11 of R1-88, copied with its literals (TC-R1-90-02). */
function expectedHeight(
  boards: number[],
  lines: [number, number][],
  declarations: [number, number][],
  name: number,
  row: number,
): number {
  const rows = (count: number) => Math.max(1, Math.ceil(count / row));
  const lineRows = (count: number) => (count <= row ? 1 : Math.ceil(count / row) + 1);
  return (
    boards.reduce((sum, board) => sum + 13 * rows(3 * board) + 5, 0) +
    lines.reduce((sum, [label, value]) => sum + 13 * lineRows(label + 3 + value) + 2, 0) +
    declarations.reduce((sum, [number, text]) => sum + 13 * rows(number + 1 + text) + 3, 0) +
    13 * 2 * (rows(2 * name) - 1)
  );
}

describe('R1-90 the worst page 2 of a pdf block', () => {
  it('TC-R1-90-01 (drives) the measure of R1-88 is in @prb/drives', () => {
    expect(LINES_ROW).toEqual({ f0: 52, f1: 58, f2: 71 });
    expect(PAGE_2_LINES_LIMITS).toEqual({ f0: 640, f1: 720, max: 850 });
    expect(Object.isFrozen(LINES_ROW)).toBe(true);
    expect(Object.isFrozen(PAGE_2_LINES_LIMITS)).toBe(true);
  });

  it('TC-R1-90-02 page2HeightOf is the formula P11 at each class', () => {
    const boards = [5, 200, 0];
    const lines: [number, number][] = [
      [50, 3],
      [17, 100],
      [1, 200],
      [10, 58],
    ];
    const declarations: [number, number][] = [
      [3, 56],
      [4, 492],
      [5, 137],
    ];
    for (const name of [12, 36, 100]) {
      for (const fit of ['f0', 'f1', 'f2'] as const) {
        expect(
          page2HeightOf(
            {
              boards,
              lines: lines.map(([label, value]) => ({ label, value })),
              declarations: declarations.map(([number, text]) => ({ number, text })),
              name,
            },
            fit,
          ),
          `${String(name)} ${fit}`,
        ).toBe(expectedHeight(boards, lines, declarations, name, LINES_ROW[fit]));
      }
    }
  });

  it('TC-R1-90-03 the longest value text of each field type', () => {
    const base = { section: 'service', label: { en: 'X', bn: 'ক' }, required: true };
    const yesNo = { ...base, id: 'a', type: 'yes_no' } as Field;
    const pick = {
      ...base,
      id: 'b',
      type: 'pick_list',
      options: [
        { code: 'x', label: { en: 'Short', bn: 'অনেক বড় বাংলা লেবেল' } },
        { code: 'y', label: { en: 'A longer label', bn: 'ক' } },
      ],
    } as Field;
    const negative = {
      ...base,
      id: 'c',
      type: 'number',
      min: -12.5,
      max: 25,
      decimals: 2,
    } as Field;
    const large = { ...base, id: 'd', type: 'number', min: 0, max: 250000, decimals: 1 } as Field;
    const date = { ...base, id: 'e', type: 'date' } as Field;
    const text = { ...base, id: 'f', type: 'text', maxLength: 37 } as Field;
    expect(longestLineValue(yesNo, 'omit')).toBe(3);
    expect(longestLineValue(pick, 'omit')).toBe(14);
    expect(longestLineValue(negative, 'omit')).toBe(6);
    expect(longestLineValue(large, 'omit')).toBe(8);
    expect(longestLineValue(date, 'omit')).toBe(10);
    expect(longestLineValue(text, 'omit')).toBe(37);
    // `Not Applicable` has 14 code points.
    expect(longestLineValue(yesNo, 'not_applicable')).toBe(14);
    expect(longestLineValue(date, 'not_applicable')).toBe(14);
    expect(longestLineValue(text, 'not_applicable')).toBe(37);
  });

  it('TC-R1-90-04 the EFR test drive and the longest lists of R1-88 load', () => {
    expect(errorsOf(loadEfr())).toEqual([]);
    for (const [lines, count] of [
      [25, 1],
      [18, 2],
      [11, 3],
      [4, 4],
    ] as const) {
      const config = maxConfig(lines, ALL_EXAMINATIONS.slice(0, count));
      expect(errorsOf(load(config)), `${String(lines)} / ${String(count)}`).toEqual([]);
      expect(worstOf(config)).toBeLessThanOrEqual(PAGE_2_LINES_LIMITS.max);
    }
  });

  it('TC-R1-90-05 too many long text lines give legacy_layout_overflow and no facts', () => {
    const result = load(efrConfig(longLines(12)));
    expect(result.ok).toBe(false);
    expect(errorsOf(result)).toEqual(OVERFLOW);
  });

  it('TC-R1-90-06 a block at the limit loads; 1 more row gives the error', () => {
    // DRV_EFR plus `short` lines of 1 row (15 each at f2), `three` lines of 3 rows (41 each,
    // maxLength 100) and `four` lines of 4 rows (54 each, maxLength 200), at the limit.
    const gap = PAGE_2_LINES_LIMITS.max - worstOf(efrConfig());
    let found: { short: number; three: number; four: number } | undefined;
    for (let three = 0; three < 15 && found === undefined; three += 1) {
      for (let four = 0; four < 15 && found === undefined; four += 1) {
        const rest = gap - 41 * three - 54 * four;
        if (rest >= 0 && rest % 15 === 0) found = { short: rest / 15, three, four };
      }
    }
    if (found === undefined) throw new Error('no block at the limit');
    const { short, three, four } = found;
    // `over`: the first line of 1 row gets maxLength 100 (3 rows), or else the first line of 3 rows
    // gets maxLength 200 (4 rows).
    const block = (over: boolean) =>
      efrConfig((config) => {
        const fields = getAt(config, 'rules.form.fields') as JsonObject[];
        const lines = getAt(config, 'pdf.lines') as JsonObject[];
        let grow = over;
        const add = (count: number, maxLength: number, prefix: string, bigger: number) => {
          for (let index = 1; index <= count; index += 1) {
            const id = `${prefix}_${String(index)}`;
            fields.push({
              id,
              section: 'service',
              type: 'text',
              label: { en: id, bn: 'ক' },
              required: false,
              maxLength: grow ? bigger : maxLength,
            });
            grow = false;
            lines.push({ field: id, label: { en: 'Long', bn: 'ক' } });
          }
        };
        add(short, 10, 'short', 100);
        add(three, 100, 'three', 200);
        add(four, 200, 'four', 200);
      });
    expect(short + three).toBeGreaterThan(0);
    expect(worstOf(block(false))).toBe(PAGE_2_LINES_LIMITS.max);
    expect(errorsOf(load(block(true)))).toEqual(OVERFLOW);
  });

  it('TC-R1-90-07 the declaration: the default set of the form, or the own items of the file', () => {
    const block = (config: JsonObject) => {
      config.pdf = {
        examinations: ALL_EXAMINATIONS,
        lines: ['ex_agniveer', 'computer_knowledge', 'driving_licence', 'criminal_case'].map(
          (field) => ({ field, label: { en: 'L'.repeat(50), bn: 'ক' } }),
        ),
      };
    };
    // The test form has criminal_case: constable2024_v2.
    expect(errorsOf(load(efrConfig(block)))).toEqual([]);
    // With paper_language: si2024_v2 (6 items, 1 more row in item b).
    const si = efrConfig((config) => {
      block(config);
      (getAt(config, 'rules.form.fields') as JsonObject[]).push({
        id: 'paper_language',
        section: 'service',
        type: 'pick_list',
        label: { en: 'Paper language', bn: 'ভাষা' },
        required: true,
        options: [{ code: 'en', label: { en: 'English', bn: 'ইংরেজি' } }],
      });
    });
    expect(errorsOf(load(si))).toEqual(OVERFLOW);
    // Own items of 600 code points each.
    const own = efrConfig((config) => {
      block(config);
      config.declaration = {
        items: ['a', 'b', 'c'].map((id) => ({
          id,
          en: 'I declare '.repeat(60).trim(),
          bn: 'আমি ঘোষণা করছি',
        })),
      };
    });
    expect(errorsOf(load(own))).toEqual(OVERFLOW);
  });

  it('TC-R1-90-08 a line of the field ews does not count', () => {
    const block = (count: number, withEws: boolean) =>
      efrConfig((config) => {
        longLines(count)(config);
        if (withEws) {
          (getAt(config, 'pdf.lines') as JsonObject[]).unshift({
            field: 'ews',
            label: { en: 'E'.repeat(50), bn: 'ক' },
          });
        }
      });
    // The most long lines (maxLength 200) that fit: 1 more long line is over the limit.
    let most = 12;
    while (most > 0 && !load(block(most, false)).ok) most -= 1;
    expect(most).toBeGreaterThan(0);
    expect(errorsOf(load(block(most + 1, false)))).toEqual(OVERFLOW);
    const atLimit = (withEws: boolean) => block(most, withEws);
    const worst = worstOf(atLimit(false));
    expect(worst).toBeLessThanOrEqual(PAGE_2_LINES_LIMITS.max);
    expect(errorsOf(load(atLimit(false)))).toEqual([]);
    expect(errorsOf(load(atLimit(true)))).toEqual([]);
    expect(worstOf(atLimit(true))).toBe(worst);
    expect(
      worstOf(
        efrConfig((config) => {
          (getAt(config, 'pdf.lines') as JsonObject[]).push({
            field: 'ews',
            label: { en: 'E'.repeat(50), bn: 'ক' },
          });
        }),
      ),
    ).toBe(worstOf(efrConfig()));
  });

  it('TC-R1-90-09 the check runs only on a file with no other error', () => {
    const config = efrConfig((config) => {
      longLines(12)(config);
      setAt(config, 'pdf.lines[0].field', 'no_such_field');
    });
    const errors = errorsOf(load(config));
    expect(errors).toEqual([
      { path: 'pdf.lines[0].field', code: 'unknown_field', params: { field: 'no_such_field' } },
    ]);
  });

  it('TC-R1-90-10 the error has no label, no field ID and no value', () => {
    const result = load(efrConfig(longLines(12, 200, 'WB-SECRET-LABEL')));
    expect(errorsOf(result)).toEqual(OVERFLOW);
    const text = JSON.stringify(result);
    for (const part of ['WB-SECRET-LABEL', 'long_', '200']) {
      expect(text.includes(part), part).toBe(false);
    }
  });

  it('LEGACY_WORST and the worst height use the longest name and board', () => {
    expect(LEGACY_WORST).toEqual({ name: 100, board: 200 });
    const pdf: PdfFacts = { examinations: ['madhyamik'], lines: [] };
    const { rules } = loaded(loadEfr());
    // 1 board of 200 (9 rows at f2), the name of 100 (2 extra rows, 2 times), constable2024_v2.
    expect(legacyPage2WorstHeight(rules, pdf, null)).toBe(
      expectedHeight(
        [200],
        [],
        [
          [3, 56],
          [4, 492],
          [5, 137],
          [4, 87],
          [3, 185],
        ],
        100,
        71,
      ),
    );
  });

  it('TC-R1-90-14 a stored version that does not fit page 2 still loads (no layoutCheck)', () => {
    // Owner answer Q4 (b) of #122: the check runs only at upload and at publish. A version that is
    // already recorded or published always loads again, for example in the PDF job.
    const config = efrConfig(longLines(12));
    expect(errorsOf(load(config))).toEqual(OVERFLOW);
    const text = JSON.stringify(config);
    for (const result of [
      loadDriveConfigText(text),
      loadDriveConfigText(text, {}),
      loadDriveConfigText(text, { layoutCheck: false }),
      loadDriveConfig(new TextEncoder().encode(text), 'drives/wbp_cons_2024/v2.json'),
    ]) {
      expect(errorsOf(result)).toEqual([]);
      // The 11 lines of DRV_EFR and the 12 long lines.
      expect(loaded(result).facts.pdf?.lines).toHaveLength(23);
    }
  });
});
