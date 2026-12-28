// The rules of the legacy personal fields: marital status, husband's name, religion, community
// (R1-61 Task 1).
import { describe, expect, it } from 'vitest';
import {
  COMMUNITIES,
  MARITAL_STATUSES,
  RELIGIONS,
  checkPersonal,
  parsePersonalForm,
} from '../src/rules/index.js';

const PIN = {
  fatherName: 'Subrata Mondal',
  motherName: 'Mita Mondal',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried' as string | null,
  husbandName: null as string | null,
  religion: null as string | null,
  religionOther: null as string | null,
  community: null as string | null,
  obcCommunity: 'kurmi' as string | null,
};
// R1-142: only the category OBC has an OBC community.
function pin(changes: Partial<typeof PIN>): typeof PIN {
  const next = { ...PIN, ...changes };
  return next.category === 'OBC' ? next : { ...next, obcCommunity: null };
}
const MARRIED = { maritalStatus: 'married' };
const X30 = 'A'.repeat(30);
const X31 = 'A'.repeat(31);
const B30 = 'স'.repeat(30);
const N45 = 'A'.repeat(45);
const N46 = 'A'.repeat(46);

function errorsOf(input: typeof PIN) {
  const result = checkPersonal(input);
  return result.ok ? null : result.fields;
}

describe('option lists', () => {
  it('TC-R1-61-01 the religion codes', () => {
    expect([...RELIGIONS]).toEqual([
      'hinduism',
      'islam',
      'christianity',
      'sikhism',
      'jainism',
      'buddhism',
      'jewish',
      'other',
    ]);
    for (const code of RELIGIONS) expect(code).not.toMatch(/\d/);
  });

  it('TC-R1-61-02 the community and marital status codes', () => {
    expect([...COMMUNITIES]).toEqual(['rajbansi', 'garwali', 'gorkha']);
    expect([...MARITAL_STATUSES]).toEqual(['unmarried', 'married']);
  });
});

describe('checkPersonal legacy fields', () => {
  it('TC-R1-61-06 normal case with all new values', () => {
    const result = checkPersonal(
      pin({ ...MARRIED, husbandName: ' rahul  das ', religion: 'hinduism' }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        fatherName: 'SUBRATA MONDAL',
        motherName: 'MITA MONDAL',
        gender: 'female',
        category: 'OBC',
        maritalStatus: 'married',
        husbandName: 'RAHUL DAS',
        religion: 'hinduism',
        religionOther: null,
        community: null,
        obcCommunity: 'kurmi',
      });
    }
  });

  it.each([[''], [null]])('TC-R1-61-07 marital status %j is required', (value) => {
    expect(errorsOf(pin({ maritalStatus: value }))).toEqual([
      { path: 'maritalStatus', code: 'required' },
    ]);
  });

  it.each(['Married', 'MARRIED', 'divorced', 'widowed', '1', ' married'])(
    'TC-R1-61-08 marital status %j is not allowed',
    (value) => {
      expect(errorsOf(pin({ maritalStatus: value }))).toEqual([
        { path: 'maritalStatus', code: 'value_not_allowed' },
      ]);
    },
  );

  it.each(['unmarried', 'married'])('TC-R1-61-08 marital status %j is allowed', (value) => {
    expect(checkPersonal(pin({ maritalStatus: value })).ok).toBe(true);
  });

  it('TC-R1-61-09 husband name only when married, optional', () => {
    expect(errorsOf(pin({ husbandName: 'Rahul Das' }))).toEqual([
      { path: 'husbandName', code: 'not_allowed' },
    ]);
    const optional = checkPersonal(pin({ ...MARRIED, husbandName: null }));
    expect(optional.ok).toBe(true);
    if (optional.ok) expect(optional.value.husbandName).toBeNull();
    expect(errorsOf(pin({ ...MARRIED, husbandName: '   ' }))).toEqual([
      { path: 'husbandName', code: 'required' },
    ]);
  });

  describe('TC-R1-61-10 husband name: length, Bengali, variants', () => {
    const husband = (name: string) => checkPersonal(pin({ ...MARRIED, husbandName: name }));
    it('accepts 45 code points and refuses 46', () => {
      expect(husband(N45).ok).toBe(true);
      expect(errorsOf(pin({ ...MARRIED, husbandName: N46 }))).toEqual([
        { path: 'husbandName', code: 'too_long' },
      ]);
      expect(husband('অ'.repeat(45)).ok).toBe(true);
    });
    it('makes the NFD form of a Bengali name NFC', () => {
      const nfd = 'রাহুল দাস'.normalize('NFD');
      const result = husband(nfd);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.husbandName).toBe(nfd.normalize('NFC'));
    });
    it('refuses a mixed script and an invalid name', () => {
      expect(errorsOf(pin({ ...MARRIED, husbandName: 'রাহুল Das' }))).toEqual([
        { path: 'husbandName', code: 'name_mixed_script' },
      ]);
      expect(errorsOf(pin({ ...MARRIED, husbandName: 'Rahul@Das' }))).toEqual([
        { path: 'husbandName', code: 'name_invalid' },
      ]);
    });
    it('keeps each spelling as given', () => {
      const a = husband('Sk. Rahaman');
      const b = husband('Shaikh Rahman');
      expect(a.ok && a.value.husbandName).toBe('SK. RAHAMAN');
      expect(b.ok && b.value.husbandName).toBe('SHAIKH RAHMAN');
    });
  });

  it.each([null, ...RELIGIONS])('TC-R1-61-11 religion %j is allowed', (value) => {
    expect(
      checkPersonal(pin({ religion: value, religionOther: value === 'other' ? 'Sarna' : null })).ok,
    ).toBe(true);
  });

  it.each(['Hinduism', 'HINDUISM', '2', 'hinduism ', ''])(
    'TC-R1-61-11 religion %j is not allowed',
    (value) => {
      expect(errorsOf(pin({ religion: value }))).toEqual([
        { path: 'religion', code: 'value_not_allowed' },
      ]);
    },
  );

  describe('TC-R1-61-12 religion other needs a text of at most 30', () => {
    const other = (text: string | null) =>
      checkPersonal(pin({ religion: 'other', religionOther: text }));
    it.each([['Sarna'], [X30], [B30]])('accepts %j', (text) => {
      expect(other(text).ok).toBe(true);
    });
    it('refuses 31 code points', () => {
      expect(errorsOf(pin({ religion: 'other', religionOther: X31 }))).toEqual([
        { path: 'religionOther', code: 'too_long' },
      ]);
    });
    it.each([[null], ['   ']])('requires a text, got %j', (text) => {
      expect(errorsOf(pin({ religion: 'other', religionOther: text }))).toEqual([
        { path: 'religionOther', code: 'required' },
      ]);
    });
    it('refuses a bidirectional control', () => {
      expect(errorsOf(pin({ religion: 'other', religionOther: 'Sar\u202Ena' }))).toEqual([
        { path: 'religionOther', code: 'invalid_character' },
      ]);
    });
    it('trims and joins the spaces', () => {
      const result = other('  Sarna   Dharma ');
      expect(result.ok && result.value.religionOther).toBe('Sarna Dharma');
    });
  });

  it('TC-R1-61-13 religion text must be empty without other', () => {
    const notAllowed = [{ path: 'religionOther', code: 'not_allowed' }];
    expect(errorsOf(pin({ religion: 'hinduism', religionOther: 'Sarna' }))).toEqual(notAllowed);
    expect(errorsOf(pin({ religion: null, religionOther: 'Sarna' }))).toEqual(notAllowed);
    expect(checkPersonal(pin({ religion: 'hinduism', religionOther: null })).ok).toBe(true);
  });

  const categories = ['UR', 'SC', 'ST', 'OBC', 'EWS'];
  const combinations = [null, 'garwali', 'gorkha'].flatMap((community) =>
    categories.map((category) => [community, category] as const),
  );
  it.each(combinations)('TC-R1-61-14 community %j with category %j', (community, category) => {
    const result = checkPersonal(pin({ community, category }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.community).toBe(community);
  });

  it('TC-R1-61-14 rajbansi with SC', () => {
    const result = checkPersonal(pin({ community: 'rajbansi', category: 'SC' }));
    expect(result.ok && result.value.community).toBe('rajbansi');
  });

  it.each(['UR', 'ST', 'OBC', 'EWS'])('TC-R1-61-15 rajbansi with %s', (category) => {
    expect(errorsOf(pin({ community: 'rajbansi', category }))).toEqual([
      { path: 'community', code: 'community_category' },
    ]);
  });

  it('TC-R1-61-16 rajbansi with a category that is not valid', () => {
    expect(errorsOf(pin({ community: 'rajbansi', category: '' }))).toEqual([
      { path: 'category', code: 'required' },
    ]);
    expect(errorsOf(pin({ community: 'rajbansi', category: 'sc' }))).toEqual([
      { path: 'category', code: 'value_not_allowed' },
    ]);
  });

  it.each(['Rajbansi', 'RAJBANSI', 'rajbanshi', '1', ''])(
    'TC-R1-61-17 community %j is not allowed',
    (community) => {
      expect(errorsOf(pin({ community }))).toEqual([
        { path: 'community', code: 'value_not_allowed' },
      ]);
    },
  );

  it('TC-R1-61-18 order of the errors', () => {
    const fields = errorsOf(
      pin({
        fatherName: '',
        motherName: '',
        gender: 'x',
        category: 'x',
        maritalStatus: 'x',
        husbandName: 'Rahul@Das',
        religion: 'x',
        religionOther: 'y',
        community: 'x',
        obcCommunity: null,
      }),
    );
    expect(fields?.map((field) => field.path)).toEqual([
      'fatherName',
      'motherName',
      'gender',
      'category',
      'maritalStatus',
      'husbandName',
      'religion',
      'religionOther',
      'community',
    ]);
  });

  describe('TC-R1-61-19 body form of the personal section', () => {
    const body = { version: 1, ...PIN };
    const withoutNew = {
      version: 1,
      fatherName: 'A',
      motherName: 'B',
      gender: 'female',
      category: 'OBC',
    };
    it('refuses a body with no new key', () => {
      expect(parsePersonalForm(withoutNew)).toEqual({ ok: false });
    });
    it('refuses a wrong JSON type', () => {
      expect(parsePersonalForm({ ...body, maritalStatus: 1 })).toEqual({ ok: false });
      expect(parsePersonalForm({ ...body, husbandName: true })).toEqual({ ok: false });
    });
    it('refuses an extra key', () => {
      expect(parsePersonalForm({ ...body, caste: 'x' })).toEqual({ ok: false });
    });
    it('accepts the full body with null for the optional keys', () => {
      expect(parsePersonalForm(body).ok).toBe(true);
    });
  });
});
