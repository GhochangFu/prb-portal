// The rules of the education list: 0 to 10 items, 1 item for each level except other.
import type { EducationLevel, FieldCode, FieldError, RuleResult } from './codes.js';
import { EDUCATION_LEVELS, LIMITS } from './codes.js';
import { checkChoice, checkText } from './text.js';

export interface EducationItem {
  level: EducationLevel;
  board: string;
  year: number;
  rollNumber: string | null;
  marks: number | null;
  grade: string | null;
}

// The order of the levels, lowest first: other is below each named level.
const LEVEL_ORDER: readonly string[] = [
  'other',
  'madhyamik',
  'higher_secondary',
  'graduation',
  'post_graduation',
] satisfies readonly EducationLevel[];

// The highest level of an education list (the column education_level of a submitted application,
// design §6.3), or null for an empty list.
export function highestEducationLevel(items: readonly { level: string }[]): string | null {
  let best: string | null = null;
  for (const { level } of items) {
    if (best === null || LEVEL_ORDER.indexOf(level) > LEVEL_ORDER.indexOf(best)) best = level;
  }
  return best;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

// The year in India (IST, UTC + 5 h 30 min) at the time now.
export function istYearOf(now: Date): number {
  return new Date(now.getTime() + IST_OFFSET_MS).getUTCFullYear();
}

// The code of a marks value that is not valid, or null. The range runs first, then the decimals.
// A value that is not finite is out of range.
function marksErrorOf(marks: number): FieldCode | null {
  if (!Number.isFinite(marks) || marks < LIMITS.marksMin || marks > LIMITS.marksMax) {
    return 'marks_out_of_range';
  }
  return Number(marks.toFixed(LIMITS.marksDecimals)) === marks ? null : 'too_many_decimals';
}

// istYear is the year of the service clock in IST (istYearOf): a year after it is refused.
export function checkEducation(
  items: readonly {
    level: string;
    board: string;
    year: number;
    rollNumber: string | null;
    marks: number | null;
    grade: string | null;
  }[],
  istYear: number,
): RuleResult<EducationItem[]> {
  if (items.length > LIMITS.items)
    return { ok: false, fields: [{ path: 'items', code: 'too_many' }] };
  const fields: FieldError[] = [];
  const values: EducationItem[] = [];
  const levels = new Set<EducationLevel>();
  items.forEach((item, index) => {
    const path = `items.${index}`;
    const count = fields.length;
    const level = checkChoice(item.level, EDUCATION_LEVELS);
    if (!level.ok) {
      fields.push({ path: `${path}.level`, code: level.code });
    } else if (level.value !== 'other' && levels.has(level.value)) {
      fields.push({ path: `${path}.level`, code: 'duplicate' });
    } else {
      levels.add(level.value);
    }
    const board = checkText(item.board, LIMITS.board);
    if (!board.ok) fields.push({ path: `${path}.board`, code: board.code });
    if (item.year < LIMITS.yearMin || item.year > istYear) {
      fields.push({ path: `${path}.year`, code: 'year_out_of_range' });
    }
    let rollNumber: string | null = null;
    if (item.rollNumber !== null) {
      const roll = checkText(item.rollNumber, LIMITS.rollNumber);
      if (roll.ok) rollNumber = roll.value;
      else fields.push({ path: `${path}.rollNumber`, code: roll.code });
    }
    const marksCode = item.marks === null ? null : marksErrorOf(item.marks);
    if (marksCode !== null) fields.push({ path: `${path}.marks`, code: marksCode });
    else if (item.marks === null && item.grade === null) {
      fields.push({ path: `${path}.marks`, code: 'required' });
    }
    let grade: string | null = null;
    if (item.grade !== null) {
      const text = checkText(item.grade, LIMITS.grade);
      if (text.ok) grade = text.value;
      else fields.push({ path: `${path}.grade`, code: text.code });
    }
    if (fields.length === count && level.ok && board.ok) {
      values.push({
        level: level.value,
        board: board.value,
        year: item.year,
        rollNumber,
        marks: item.marks,
        grade,
      });
    }
  });
  return fields.length > 0 ? { ok: false, fields } : { ok: true, value: values };
}
