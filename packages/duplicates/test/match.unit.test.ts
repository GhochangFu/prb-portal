// The match rule of the duplicate check (design §7): the date of birth must be equal, and the
// name and the father's name are compared with tolerance for spelling in English and in Bengali.
// The source of each test is its row in the test-case file of R1-08.
import { describe, expect, it } from 'vitest';
import { MAX_SCORE, matchIdentity, type IdentityInput } from '../src/index.js';
import { pair, person, variant, VARIANTS } from './support/variants.js';

const ALL_TRUE = { name: true, dateOfBirth: true, fatherName: true };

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
        { name: 'Sk. Rahaman', dateOfBirth: '1999-01-31', fatherName: 'ABDUL KARIM' },
        { name: 'Shaikh Rahman', dateOfBirth: '1999-01-31', fatherName: 'ABDUL KARIM' },
      ),
    ).toMatchObject({ match: true, fields: ALL_TRUE });
    expect(
      matchIdentity(
        { name: 'SK. RAHAMAN', dateOfBirth: '1999-01-31', fatherName: 'ABDUL KARIM' },
        { name: 'SHAIKH RAHMAN', dateOfBirth: '1999-01-31', fatherName: 'ABDUL KARIM' },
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
