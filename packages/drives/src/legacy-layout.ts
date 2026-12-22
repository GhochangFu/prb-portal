// R1-90 (owner answer OQ-10 (b) of #119): the measure of page 2 of the legacy application PDF with
// the lines of a `pdf` block (R1-88 planner decision P11), and the drive check that refuses a block
// whose longest possible values cannot fit page 2 (`legacy_layout_overflow`). The measure is here,
// in 1 place: @prb/documents uses it for the model of each PDF, and the loader uses it for the
// worst candidate. It counts code points only; it reads no candidate value and never logs.
import type { RuleConfig } from '@prb/rules';
import type { ErrorList } from './errors.js';
import type { DeclarationFacts, PdfFacts } from './types.js';

/** The font size class of page 2 (R1-76 planner decision P8). */
export type LegacyFit = 'f0' | 'f1' | 'f2';

/**
 * R1-88 P11 (lead decision of 2026-12-21): the code points of a full row of page 2 at each class,
 * for the widest letters. Measured with the Chromium of CI (Playwright chromium-headless-shell
 * v1255): 1 row of a line holds 54 / 60 / 73 bold `W` and 52 / 58 / 71 bold `ঞ` at f0 / f1 / f2
 * (the smaller count is used). Thus `rows` is an upper bound for each text.
 */
export const LINES_ROW = Object.freeze({ f0: 52, f1: 58, f2: 71 } as const);

/**
 * R1-88 P11: the largest height of the education rows, the lines and the declaration of page 2,
 * in 0.1 em. Measured with the Chromium of CI (R1-88 plan Task 8): the free room above the footer
 * falls to 3 mm at about 642 (f0), 724 (f1) and 852 (f2); each limit is a little below that value.
 */
export const PAGE_2_LINES_LIMITS = Object.freeze({ f0: 640, f1: 720, max: 850 } as const);

/** The counts of code points of the parts of page 2 that change its height (R1-88 P11). */
export interface Page2Counts {
  /** The board of each education row. */
  boards: readonly number[];
  /** The English label and the value text of each line. */
  lines: readonly { label: number; value: number }[];
  /** The number (`(i)`) and the text of each declaration item. */
  declarations: readonly { number: number; text: number }[];
  /** The name of the candidate. */
  name: number;
}

/** The rows of a text of `count` code points at the class: 1 or more. */
function rowsOf(count: number, fit: LegacyFit): number {
  return Math.max(1, Math.ceil(count / LINES_ROW[fit]));
}

/**
 * R1-88 P11: the rows of a line of `count` code points at the class. A line that does not fit 1 row
 * gets 1 more row: a value with no space goes to a new row after its label (measured).
 */
function lineRowsOf(count: number, fit: LegacyFit): number {
  return count <= LINES_ROW[fit] ? 1 : Math.ceil(count / LINES_ROW[fit]) + 1;
}

/**
 * R1-88 P11: the height of page 2 with the lines at the class, in 0.1 em: each education row
 * `13 * rows(3 * board) + 5` (a column of 36 %), each line `13 * lineRows(label + 3 + value) + 2`
 * (`label : value`), each declaration item `13 * rows(number + 1 + text) + 3`, and the extra rows
 * of a long name `13 * 2 * (rows(2 * name) - 1)` (it prints 2 times in a half column).
 */
export function page2HeightOf(counts: Page2Counts, fit: LegacyFit): number {
  const education = counts.boards.reduce((sum, board) => sum + 13 * rowsOf(3 * board, fit) + 5, 0);
  const lines = counts.lines.reduce(
    (sum, line) => sum + 13 * lineRowsOf(line.label + 3 + line.value, fit) + 2,
    0,
  );
  const declarations = counts.declarations.reduce(
    (sum, item) => sum + 13 * rowsOf(item.number + 1 + item.text, fit) + 3,
    0,
  );
  return education + lines + declarations + 13 * 2 * (rowsOf(2 * counts.name, fit) - 1);
}

const ROMAN = [
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'xi',
  'xii',
  'xiii',
  'xiv',
  'xv',
  'xvi',
  'xvii',
  'xviii',
  'xix',
  'xx',
] as const;

/** The number of the declaration item at the index (from 0) on the legacy form: `(i)`, `(ii)`. */
export function legacyItemNumber(index: number): string {
  return `(${ROMAN[index] ?? String(index + 1)})`;
}

/**
 * R1-90 P1: the longest candidate values of page 2, in code points: the name (`normalizeName` of
 * @prb/accounts) and the board of an examination (`LIMITS.board` of @prb/profile). Guard tests
 * fail when a source limit changes.
 */
export const LEGACY_WORST = Object.freeze({ name: 100, board: 200 } as const);

/** The text that a line of a hidden field with the rule `not_applicable` prints (R1-88 P9). */
const NOT_APPLICABLE_POINTS = Array.from('Not Applicable').length;

/** The text of a date value on the PDF: `dd/mm/yyyy`. */
const DATE_POINTS = 10;

/** The text of `true` on the PDF: `Yes` (`No` is shorter). */
const YES_POINTS = 3;

/** R1-94: the field of the EWS answer. Its line does not print (the category line carries EWS). */
export const LEGACY_EWS_FIELD = 'ews';

/** The default declaration sets of 2024 (`declarationOf` of @prb/application). */
export type DefaultDeclarationSet = 'constable2024' | 'si2024' | 'constable2024_v2' | 'si2024_v2';

/**
 * R1-90 P3: the code points of the longest English text of each item of each default set, in the
 * order of the items (the choice item `d` of a `_v2` set: the longest of `yes`, `no`, `none`). A
 * guard test computes them from packages/ui/i18n/en.json.
 */
export const DEFAULT_DECLARATION_POINTS: Readonly<
  Record<DefaultDeclarationSet, readonly number[]>
> = Object.freeze({
  constable2024: Object.freeze([56, 492, 137, 87, 185]),
  si2024: Object.freeze([56, 493, 137, 80, 188, 142]),
  constable2024_v2: Object.freeze([56, 492, 137, 87, 185]),
  si2024_v2: Object.freeze([56, 493, 137, 87, 188, 142]),
});

/**
 * R1-90 P3: the default set of a form, as `declarationOf` of @prb/application: si2024 with the
 * field `paper_language`, else constable2024; the `_v2` set with the field `criminal_case`.
 */
export function defaultDeclarationSetOf(rules: RuleConfig): DefaultDeclarationSet {
  const has = (id: string) => rules.form.fields.some((field) => field.id === id);
  const base = has('paper_language') ? 'si2024' : 'constable2024';
  return has('criminal_case') ? `${base}_v2` : base;
}

type FormField = RuleConfig['form']['fields'][number];

function points(text: string): number {
  return Array.from(text).length;
}

/**
 * R1-90 P2: the code points of the longest value text of a line of the field: `yes_no` 3,
 * `pick_list` the longest English option label, `number` the longer of `min` and `max` with
 * `decimals`, `date` 10, `text` its `maxLength`. With the rule `not_applicable`, at least 14.
 */
export function longestLineValue(field: FormField, hidden: 'not_applicable' | 'omit'): number {
  let longest: number;
  switch (field.type) {
    case 'yes_no':
      longest = YES_POINTS;
      break;
    case 'pick_list':
      longest = field.options.reduce((max, option) => Math.max(max, points(option.label.en)), 0);
      break;
    case 'number':
      longest = Math.max(
        points(field.min.toFixed(field.decimals)),
        points(field.max.toFixed(field.decimals)),
      );
      break;
    case 'date':
      longest = DATE_POINTS;
      break;
    case 'text':
      longest = field.maxLength;
      break;
  }
  return hidden === 'not_applicable' ? Math.max(longest, NOT_APPLICABLE_POINTS) : longest;
}

/**
 * R1-90: the height of page 2 at `f2` for the worst candidate of the block: the longest name, the
 * longest board in each examination row, the longest value of each line (the line of the field
 * `ews` and a line of a field that is not in the form do not count) and the longest text of each
 * declaration item (the own items of the drive file, else the default set of the form).
 */
export function legacyPage2WorstHeight(
  rules: RuleConfig,
  pdf: PdfFacts,
  declaration: DeclarationFacts | null,
): number {
  const fields = new Map(rules.form.fields.map((field) => [field.id, field]));
  const lines = pdf.lines.flatMap((line) => {
    const field = fields.get(line.field);
    if (field === undefined || line.field === LEGACY_EWS_FIELD) return [];
    return [{ label: points(line.label.en), value: longestLineValue(field, line.hidden) }];
  });
  const texts =
    declaration === null
      ? DEFAULT_DECLARATION_POINTS[defaultDeclarationSetOf(rules)]
      : declaration.items.map((item) => points(item.en)).filter((count) => count > 0);
  return page2HeightOf(
    {
      boards: pdf.examinations.map(() => LEGACY_WORST.board),
      lines,
      declarations: texts.map((text, index) => ({
        number: points(legacyItemNumber(index)),
        text,
      })),
      name: LEGACY_WORST.name,
    },
    'f2',
  );
}

/**
 * R1-90: 1 error `{ path: 'pdf', code: 'legacy_layout_overflow' }` when the worst page 2 of the
 * block is higher than `PAGE_2_LINES_LIMITS.max`. No label, field ID or value goes into the error.
 */
export function checkLegacyLayout(
  rules: RuleConfig | null,
  pdf: PdfFacts | null,
  declaration: DeclarationFacts | null,
  errors: ErrorList,
): void {
  if (rules === null || pdf === null) {
    return;
  }
  if (legacyPage2WorstHeight(rules, pdf, declaration) > PAGE_2_LINES_LIMITS.max) {
    errors.add('pdf', 'legacy_layout_overflow');
  }
}
