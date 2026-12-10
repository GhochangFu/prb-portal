// The match rule of the duplicate check (design §7): the date of birth must be equal, and the
// name and the father's name are compared with tolerance for spelling in English and in Bengali.
// The source of each test is its row in the test-case file of R1-08.
import { describe, expect, it } from 'vitest';
import { cleanText, MAX_SCORE, matchIdentity, type IdentityInput } from '../src/index.js';
import { pair, person, variant, VARIANTS } from './support/variants.js';

const ALL_TRUE = { name: true, dateOfBirth: true, fatherName: true, motherName: true };

function matchOf(id: string): ReturnType<typeof matchIdentity> {
  const [a, b] = pair(variant(id));
  return matchIdentity(a, b);
}

// The 2-element subsets of a list.
function pairsOf<T>(items: readonly T[]): [T, T][] {
  const result: [T, T][] = [];
  items.forEach((x, i) => {
    for (const y of items.slice(i + 1)) result.push([x, y]);
  });
  return result;
}

describe('matchIdentity', () => {
  it('TC-R1-08-06 the rule is symmetric, gives the same result each time, and V01 has the highest score', () => {
    expect(matchOf('V01')).toStrictEqual({ match: true, score: MAX_SCORE, fields: ALL_TRUE });
    expect(VARIANTS).toHaveLength(38);
    for (const v of VARIANTS) {
      const [a, b] = pair(v);
      const first = matchIdentity(a, b);
      expect(matchIdentity(b, a), v.id).toStrictEqual(first);
      expect(matchIdentity(a, b), v.id).toStrictEqual(first);
      if ('score' in first) expect(first.score, v.id).toBeLessThanOrEqual(MAX_SCORE);
      expect(first.match, v.id).toBe(v.match);
    }
  });

  it('TC-R1-08-07 case, spaces and the order of the parts', () => {
    for (const id of ['V02', 'V03', 'V04']) {
      expect(matchOf(id), id).toMatchObject({ match: true, fields: { name: true } });
    }
  });

  it('TC-R1-08-08 matches common spelling variants', () => {
    expect(
      matchIdentity(
        person('Sk. Rahaman', '1999-01-31', 'ABDUL KARIM'),
        person('Shaikh Rahman', '1999-01-31', 'ABDUL KARIM'),
      ),
    ).toMatchObject({ match: true, fields: ALL_TRUE });
    expect(
      matchIdentity(
        person('SK. RAHAMAN', '1999-01-31', 'ABDUL KARIM'),
        person('SHAIKH RAHMAN', '1999-01-31', 'ABDUL KARIM'),
      ),
    ).toMatchObject({ match: true, fields: ALL_TRUE });
  });

  it('TC-R1-08-09 the forms of Mohammad', () => {
    const forms = ['MOHAMMAD ALI', 'MOHAMMED ALI', 'MUHAMMAD ALI', 'MOHD ALI', 'MD. ALI', 'MD ALI'];
    const pairs = pairsOf(forms);
    expect(pairs).toHaveLength(15);
    for (const [x, y] of pairs) {
      const result = matchIdentity(
        person(x, '2000-01-01', 'ABDUL KARIM'),
        person(y, '2000-01-01', 'ABDUL KARIM'),
      );
      expect(result.match, `${x} / ${y}`).toBe(true);
    }
    for (const id of ['V06', 'V07', 'V08', 'V09']) expect(matchOf(id).match, id).toBe(true);
    expect(matchOf('V44').match).toBe(false);
  });

  it('TC-R1-08-10 the forms of Sheikh', () => {
    const forms = ['SK RAHIM', 'SK. RAHIM', 'SHEIKH RAHIM', 'SHAIKH RAHIM', 'SHEKH RAHIM'];
    const pairs = pairsOf(forms);
    expect(pairs).toHaveLength(10);
    for (const [x, y] of pairs) {
      const result = matchIdentity(
        person(x, '2000-01-01', 'ABDUL KARIM'),
        person(y, '2000-01-01', 'ABDUL KARIM'),
      );
      expect(result.match, `${x} / ${y}`).toBe(true);
    }
    for (const id of ['V10', 'V11']) expect(matchOf(id).match, id).toBe(true);
    expect(matchOf('V45').match).toBe(false);
  });

  it('TC-R1-08-11 the 2 forms of a Bengali surname', () => {
    for (const id of ['V12', 'V13', 'V14']) expect(matchOf(id).match, id).toBe(true);
    const result = matchIdentity(
      person('ANANYA CHATTERJEE', '2000-01-01', 'ABDUL KARIM'),
      person('ANANYA BANERJEE', '2000-01-01', 'ABDUL KARIM'),
    );
    expect(result.match).toBe(false);
  });

  it('TC-R1-08-12 vowel variants, a double consonant, an initial and a missing middle name', () => {
    for (const id of ['V15', 'V16', 'V17', 'V18', 'V19']) {
      expect(matchOf(id).match, id).toBe(true);
    }
  });

  it('TC-R1-08-13 the father name has the same tolerance', () => {
    for (const id of ['V20', 'V21']) {
      expect(matchOf(id), id).toMatchObject({ match: true, fields: { fatherName: true } });
    }
    const result = matchIdentity(
      person('SUBRATA MONDAL', '2000-01-01', 'SUBRATA MONDAL'),
      person('SUBRATA MONDAL', '2000-01-01', 'SUBRATA MANDAL'),
    );
    expect(result).toMatchObject({ match: true, fields: { fatherName: true } });
  });

  it('TC-R1-08-14 Bengali script: identical text, 2 Unicode forms, a zero width joiner', () => {
    for (const id of ['V22', 'V23', 'V24']) {
      const [a, b] = pair(variant(id));
      const copyA = structuredClone(a);
      const copyB = structuredClone(b);
      expect(matchIdentity(a, b).match, id).toBe(true);
      expect(a, id).toStrictEqual(copyA);
      expect(b, id).toStrictEqual(copyB);
    }
  });

  it('TC-R1-08-15 Bengali vowel signs and the short form of Mohammad', () => {
    for (const id of ['V25', 'V26', 'V27', 'V28']) expect(matchOf(id).match, id).toBe(true);
    const result = matchIdentity(
      person('অনন্যা মণ্ডল', '2000-01-01', 'সুব্রত মণ্ডল'),
      person('অনন্যা মণ্ডল', '2000-01-01', 'সূব্রত মন্ডল'),
    );
    expect(result.match).toBe(true);
  });

  it('TC-R1-08-16 Bengali script against romanised text', () => {
    expect(matchOf('V29').match).toBe(true);
    const result = matchIdentity(
      person('রহিম শেখ', '2000-01-01', 'ABDUL KARIM'),
      person('KARIM SHEIKH', '2000-01-01', 'ABDUL KARIM'),
    );
    expect(result.match).toBe(false);
  });

  it('TC-R1-08-17 different names do not match', () => {
    for (const id of ['V40', 'V41', 'V42', 'V43', 'V44', 'V45', 'V46', 'V47', 'V48']) {
      expect(matchOf(id), id).toMatchObject({ match: false, fields: { name: false } });
    }
    expect(matchOf('V43')).toMatchObject({
      match: false,
      fields: { name: false, dateOfBirth: true, fatherName: true },
    });
  });

  it('TC-R1-08-18 only an equal date of birth matches', () => {
    const at = (x: string, y: string): ReturnType<typeof matchIdentity> =>
      matchIdentity(
        person('ANANYA MONDAL', x, 'SUBRATA MONDAL'),
        person('ANANYA MONDAL', y, 'SUBRATA MONDAL'),
      );
    expect(at('2003-08-14', '2003-08-14').match, '(a)').toBe(true);
    const others: [string, string, string][] = [
      ['(b)', '2003-08-14', '2003-08-15'],
      ['(c)', '2003-08-14', '2003-08-13'],
      ['(d)', '2003-08-14', '2004-08-14'],
      ['(e)', '2003-05-04', '2003-04-05'],
      ['(f)', '2004-02-29', '2004-03-01'],
    ];
    for (const [label, x, y] of others) {
      expect(at(x, y), label).toMatchObject({ match: false, fields: { dateOfBirth: false } });
    }
  });

  it('TC-R1-08-19 a different father name, and no father name', () => {
    const fathers = (x: string | null, y: string | null): ReturnType<typeof matchIdentity> =>
      matchIdentity(
        person('ANANYA MONDAL', '2003-08-14', x),
        person('ANANYA MONDAL', '2003-08-14', y),
      );
    expect(fathers('SUBRATA MONDAL', 'TAPAS GHOSH'), '(a)').toMatchObject({
      match: false,
      fields: { fatherName: false },
    });
    const notCompared = { match: false, notCompared: true };
    expect(fathers('SUBRATA MONDAL', null), '(b)').toStrictEqual(notCompared);
    expect(fathers(null, null), '(c)').toStrictEqual(notCompared);
    expect(fathers('SUBRATA MONDAL', ''), '(d)').toStrictEqual(notCompared);
    expect(fathers('SUBRATA MONDAL', '   '), '(e)').toStrictEqual(notCompared);
    expect(fathers(null, 'SUBRATA MONDAL'), '(b) other side').toStrictEqual(notCompared);
  });

  it('TC-R1-08-20 the longest names and names with SQL text', () => {
    const l100 = 'ABCDEFGHIJ'.repeat(10);
    const b100 = 'কা'.repeat(50);
    const cases: [string, string, string][] = [
      ['(a)', l100, l100],
      ['(b)', b100, b100],
      ['(c)', `${l100}K`, `${l100}K`],
      ['(d)', 'A', 'A'],
      ['(e)', "D'SOUZA-ROY", "D'SOUZA ROY"],
      [
        '(f)',
        "ROBERT'); DROP TABLE candidate_account;--",
        "ROBERT'); DROP TABLE candidate_account;--",
      ],
    ];
    expect(Array.from(l100)).toHaveLength(100);
    expect(Array.from(b100)).toHaveLength(100);
    for (const [label, x, y] of cases) {
      const a: IdentityInput = person(x, '2000-01-01', 'ABDUL KARIM');
      const b: IdentityInput = person(y, '2000-01-01', 'ABDUL KARIM');
      const start = performance.now();
      const result = matchIdentity(a, b);
      const took = performance.now() - start;
      expect(result.match, label).toBe(true);
      expect(took, label).toBeLessThan(50);
    }
  });
});

// The owner answers of 2026-12-10 (the mother's name, the 4th surname pair) and the review fixes.
describe('matchIdentity with the mother name', () => {
  // The name ANANYA MONDAL, the date 2003-08-14 and the father SUBRATA MONDAL on both sides.
  const mothers = (x: string | null, y: string | null): ReturnType<typeof matchIdentity> =>
    matchIdentity(
      person('ANANYA MONDAL', '2003-08-14', 'SUBRATA MONDAL', x),
      person('ANANYA MONDAL', '2003-08-14', 'SUBRATA MONDAL', y),
    );

  it('TC-R1-08-76 (rule) a different mother name gives no match', () => {
    expect(mothers('MITA MONDAL', 'RINA GHOSH')).toStrictEqual({
      match: false,
      score: 67,
      fields: { name: true, dateOfBirth: true, fatherName: true, motherName: false },
    });
    expect(mothers('MITA MONDAL', 'MITA MONDAL')).toStrictEqual({
      match: true,
      score: MAX_SCORE,
      fields: ALL_TRUE,
    });
  });

  it('TC-R1-08-77 (rule) a side with no mother name is not compared', () => {
    const notCompared = { match: false, notCompared: true };
    expect(mothers('MITA MONDAL', null), 'null').toStrictEqual(notCompared);
    expect(mothers(null, 'MITA MONDAL'), 'null, other side').toStrictEqual(notCompared);
    expect(mothers(null, null), 'null, null').toStrictEqual(notCompared);
    expect(mothers('MITA MONDAL', ''), 'empty').toStrictEqual(notCompared);
    expect(mothers('MITA MONDAL', '   '), 'spaces').toStrictEqual(notCompared);
    expect(mothers('MITA MONDAL', '...'), 'no token').toStrictEqual(notCompared);
  });

  it('TC-R1-08-79 the mother name is compared across scripts', () => {
    expect(mothers('মিতা মণ্ডল', 'MITA MONDAL')).toMatchObject({
      match: true,
      fields: { motherName: true },
    });
    expect(mothers('মিতা মণ্ডল', 'RINA GHOSH')).toMatchObject({
      match: false,
      fields: { motherName: false },
    });
  });

  it('TC-R1-08-80 Ganguly and Gangopadhyay are 1 surname', () => {
    const forms = [
      'ANANYA GANGULY',
      'ANANYA GANGULI',
      'ANANYA GANGOPADHYAY',
      'অনন্যা গঙ্গোপাধ্যায়',
      'অনন্যা গাঙ্গুলী',
    ];
    const pairs = pairsOf(forms);
    expect(pairs).toHaveLength(10);
    for (const [x, y] of pairs) {
      const result = matchIdentity(
        person(x, '2000-01-01', 'ABDUL KARIM'),
        person(y, '2000-01-01', 'ABDUL KARIM'),
      );
      expect(result.match, `${x} / ${y}`).toBe(true);
    }
    for (const other of ['ANANYA BANERJEE', 'ANANYA CHATTERJEE']) {
      const result = matchIdentity(
        person('ANANYA GANGULY', '2000-01-01', 'ABDUL KARIM'),
        person(other, '2000-01-01', 'ABDUL KARIM'),
      );
      expect(result.match, other).toBe(false);
    }
  });

  it('TC-R1-08-81 a mother name loses the honorifics at its start', () => {
    const cases: [string, string, string][] = [
      ['(a)', 'SMT MITA', 'MITA'],
      ['(b)', 'SRIMATI MITA', 'MITA'],
      ['(c)', 'MRS MITA', 'MITA'],
      ['(d)', 'LATE MITA', 'MITA'],
      ['(e)', 'শ্রীমতী মিতা', 'মিতা'],
      ['(f)', 'স্বর্গীয়া মিতা', 'মিতা'],
      ['(g)', 'মৃত মিতা', 'মিতা'],
    ];
    for (const [label, x, y] of cases) {
      expect(mothers(x, y), label).toMatchObject({ match: true, fields: { motherName: true } });
    }
    const names = matchIdentity(
      person('SMT MITA', '2003-08-14', 'SUBRATA MONDAL'),
      person('MITA', '2003-08-14', 'SUBRATA MONDAL'),
    );
    expect(names).toMatchObject({ match: false, fields: { name: false } });
  });

  it('TC-R1-08-82 a side of only initials does not match a full name', () => {
    const names = (x: string, y: string): ReturnType<typeof matchIdentity> =>
      matchIdentity(person(x, '2000-01-01', 'ABDUL KARIM'), person(y, '2000-01-01', 'ABDUL KARIM'));
    expect(names('A', 'ARUN'), '(a)').toMatchObject({ match: false, fields: { name: false } });
    expect(names('A K', 'ARUN KUMAR'), '(b)').toMatchObject({
      match: false,
      fields: { name: false },
    });
    expect(names('A B', 'AB'), '(c)').toMatchObject({ match: false, fields: { name: false } });
    expect(names('A. K. MONDAL', 'ARUN KUMAR MONDAL').match, '(d)').toBe(true);
    expect(names('A', 'A').match, '(e)').toBe(true);
  });

  it('TC-R1-08-83 Bengali digits and dandas are separators, not letters', () => {
    expect(cleanText('অনন্যা১২৩মণ্ডল'), '(a)').toBe('অনন্যা মণ্ডল');
    expect(cleanText('অনন্যা।মণ্ডল'), '(b)').toBe('অনন্যা মণ্ডল');
    expect(cleanText('অনন্যা॥মণ্ডল'), '(c)').toBe('অনন্যা মণ্ডল');
    expect(cleanText('অনন্যা মণ্ডল ৳'), '(d)').toBe('অনন্যা মণ্ডল');
    expect(
      matchIdentity(
        person('অনন্যা মণ্ডল ১', '2000-01-01', 'ABDUL KARIM'),
        person('অনন্যা মণ্ডল', '2000-01-01', 'ABDUL KARIM'),
      ),
    ).toStrictEqual({ match: true, score: MAX_SCORE, fields: ALL_TRUE });
  });
});
