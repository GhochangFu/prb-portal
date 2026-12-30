// The rules of marks or grade in the education list (R1-61 Task 1).
import { describe, expect, it } from 'vitest';
import { checkEducation, parseEducationForm } from '../src/rules/index.js';

const YEAR = 2026;
const G10 = 'ABCDEFGHIJ';
const G11 = 'ABCDEFGHIJK';

function I(marks: number | null, grade: string | null) {
  return {
    level: 'madhyamik',
    board: 'WBBSE',
    year: 2019,
    rollNumber: null as string | null,
    marks,
    grade,
  };
}
function errorsOf(items: ReturnType<typeof I>[]) {
  const result = checkEducation(items, YEAR);
  return result.ok ? null : result.fields;
}

describe('checkEducation marks and grade', () => {
  it('TC-R1-61-20 normal case', () => {
    const marks = checkEducation([I(78.25, null)], YEAR);
    expect(marks.ok && marks.value[0]).toMatchObject({ marks: 78.25, grade: null });
    const grade = checkEducation([I(null, 'A+')], YEAR);
    expect(grade.ok && grade.value[0]).toMatchObject({ marks: null, grade: 'A+' });
    const levels = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation', 'other'];
    const all = checkEducation(
      levels.map((level) => ({ ...I(60, null), level })),
      YEAR,
    );
    expect(all.ok).toBe(true);
    for (const result of [marks, grade, all]) {
      if (!result.ok) continue;
      for (const item of result.value) {
        expect(Object.keys(item)).toEqual([
          'level',
          'board',
          'year',
          'rollNumber',
          'marks',
          'grade',
        ]);
      }
    }
  });

  it.each([0, 0.01, 33, 99.99, 100, 1e2])('TC-R1-61-21 marks %j is ok', (marks) => {
    expect(checkEducation([I(marks, null)], YEAR).ok).toBe(true);
  });

  it.each([-0.01, -1, 100.01, 101])('TC-R1-61-21 marks %j is out of range', (marks) => {
    expect(errorsOf([I(marks, null)])).toEqual([
      { path: 'items.0.marks', code: 'marks_out_of_range' },
    ]);
  });

  it.each([78.255, 33.333, 1e-7])('TC-R1-61-21 marks %j has too many decimals', (marks) => {
    expect(errorsOf([I(marks, null)])).toEqual([
      { path: 'items.0.marks', code: 'too_many_decimals' },
    ]);
  });

  it.each([['A+'], ['O'], [G10], ['ক+']])('TC-R1-61-22 grade %j is ok', (grade) => {
    const result = checkEducation([I(null, grade)], YEAR);
    expect(result.ok && result.value[0]?.grade).toBe(grade.normalize('NFC'));
  });

  it('TC-R1-61-22 grade is trimmed', () => {
    const result = checkEducation([I(null, '  A+  ')], YEAR);
    expect(result.ok && result.value[0]?.grade).toBe('A+');
  });

  it('TC-R1-61-22 grade is too long, empty or has a control character', () => {
    expect(errorsOf([I(null, G11)])).toEqual([{ path: 'items.0.grade', code: 'too_long' }]);
    expect(errorsOf([I(null, '   ')])).toEqual([{ path: 'items.0.grade', code: 'required' }]);
    expect(errorsOf([I(null, 'A\u0000')])).toEqual([
      { path: 'items.0.grade', code: 'invalid_character' },
    ]);
  });

  it('TC-R1-153-84 marks and grade are both optional at each level (replaces TC-R1-61-23)', () => {
    const levels = ['madhyamik', 'higher_secondary', 'graduation', 'other'];
    const items = levels.map((level) => ({ ...I(null, null), level }));
    const result = checkEducation(items, YEAR);
    expect(result.ok && result.value.map((item) => [item.marks, item.grade])).toEqual(
      levels.map(() => [null, null]),
    );
    // The rules of a value that is given stay.
    expect(errorsOf([I(100.01, null)])).toEqual([
      { path: 'items.0.marks', code: 'marks_out_of_range' },
    ]);
    expect(errorsOf([I(78.255, null)])).toEqual([
      { path: 'items.0.marks', code: 'too_many_decimals' },
    ]);
    expect(errorsOf([I(null, 'ABCDEFGHIJK')])).toHaveLength(1);
  });

  it('TC-R1-61-24 marks and grade together', () => {
    const result = checkEducation([I(78.25, 'A+')], YEAR);
    expect(result.ok && result.value[0]).toMatchObject({ marks: 78.25, grade: 'A+' });
  });

  describe('TC-R1-61-25 body form of the education list', () => {
    const item = I(78.25, null);
    const noMarks: Record<string, unknown> = { ...item };
    delete noMarks.marks;
    it('refuses an item with no marks key, a text marks or a number grade', () => {
      expect(parseEducationForm({ version: 1, items: [noMarks] })).toEqual({ ok: false });
      expect(parseEducationForm({ version: 1, items: [{ ...item, marks: '78.25' }] })).toEqual({
        ok: false,
      });
      expect(parseEducationForm({ version: 1, items: [{ ...item, grade: 5 }] })).toEqual({
        ok: false,
      });
    });
    it('accepts null marks and null grade', () => {
      expect(parseEducationForm({ version: 1, items: [I(null, null)] }).ok).toBe(true);
    });
  });
});
