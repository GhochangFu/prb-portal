// @vitest-environment jsdom
// The preview of the legacy fields (R1-61 Task 11): the texts of the profile boxes, the group
// "From your profile" and the wording of declaration (d). No mock: pure functions and components.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChecklistItem, DraftView, FormModel } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ADDRESS_OTHER, ADDRESS_WB, draftView, profileOf } from './apply-fixtures.js';

const { checklistTextOf } = await import('../components/apply/preview/checklistText.js');
const { declarationTextOf } = await import('../components/apply/preview/declarationText.js');
const { checklistNodeOf } = await import('../components/apply/preview/checklistText.js');
const { ProfileGroup } = await import('../components/apply/preview/ProfileGroup.js');

afterEach(cleanup);

const BENGALI = /[ঀ-৿]/;

/** The form of the drive file wbp_cons_2024/v2.json. */
function formOfV2(): FormModel {
  const file = join(process.cwd(), '../../drives/wbp_cons_2024/v2.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { rules: { form: FormModel } }).rules.form;
}

const PROFILE_IDS = [
  'father_name',
  'mother_name',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'community',
];

/** The 17 boxes of TC-R1-61-124 (b). */
function checklistB(): ChecklistItem[] {
  const ids = [
    'name',
    'father_name',
    'mother_name',
    'gender',
    'category',
    'birth_date',
    'service_group',
    'perm_district',
    'perm_police_station',
    'perm_post_office',
    'perm_pin_code',
    'msp',
    'community',
    'nco',
    'nco_registration_no',
    'photo',
    'signature',
  ];
  return ids.map((id): ChecklistItem => {
    if (id === 'name') return { id, kind: 'name', fieldId: null };
    if (id === 'photo' || id === 'signature') return { id, kind: id, fieldId: null };
    if (PROFILE_IDS.includes(id)) return { id, kind: 'profile', fieldId: null };
    if (id === 'nco') return { id, kind: 'exempted', fieldId: id };
    if (id === 'msp') return { id, kind: 'sportsPerson', fieldId: id };
    return { id, kind: 'field', fieldId: id };
  });
}

function viewV2(profileChanges: Parameters<typeof profileOf>[0] = {}): DraftView {
  return draftView('wbp_cons_2024', {
    configVersion: 2,
    form: formOfV2(),
    values: {
      birth_date: '1995-06-15',
      gender: 'F',
      category: 'G',
      service_group: 'H',
      msp: true,
      nco: true,
      nco_registration_no: 'NCO-77',
    },
    profile: profileOf({
      personal: { ...profileOf().personal, community: 'garwali' },
      ...profileChanges,
    }),
    checklist: checklistB(),
    applicant: { name: 'ANANYA MONDAL', fatherName: 'SUBRATA MONDAL', motherName: 'MITA MONDAL' },
  });
}

function texts(lang: Lang, view: DraftView): Record<string, string> {
  return Object.fromEntries(
    view.checklist.map((item) => [item.id, checklistTextOf(lang, view, item)]),
  );
}

describe('TC-R1-61-125 the text of each box', () => {
  it('TC-R1-61-125 the text and the value of each box (en, ADDR1)', () => {
    const text = texts('en', viewV2());
    expect(text.name).toBe('My name is ANANYA MONDAL');
    expect(text.father_name).toBe("My father's name is SUBRATA MONDAL");
    expect(text.mother_name).toBe("My mother's name is MITA MONDAL");
    expect(text.perm_pin_code).toBe(`My permanent PIN code is ${ADDRESS_WB.pinCode}`);
    expect(text.perm_post_office).toBe(`My permanent post office is ${ADDRESS_WB.postOffice}`);
    expect(text.perm_district).toBe('My permanent district is Nadia');
    expect(text.perm_police_station).toBe('My permanent police station is Kotwali');
    expect(text.community).toBe('My community is Garwali');
    expect(text.nco).toBe('I belong to the exempted category: Yes');
    // The msp box has its own text, not "My {label} is {value}" (P22, ruling of 2026-12-17).
    expect(text.msp).toBe('I am a Meritorious Sports Person: Yes');
    expect(text.service_group).toMatch(/^My service group is (?!H$)\S/);
    expect(Object.values(text).join('|')).not.toMatch(/\btrue\b|\bfalse\b/);
  });

  it('TC-R1-61-125 the exempted box shows No for the answer false', () => {
    const view = viewV2();
    view.values = { ...view.values, nco: false };
    const item = view.checklist.find((entry) => entry.id === 'nco') as ChecklistItem;
    expect(checklistTextOf('en', view, item)).toBe('I belong to the exempted category: No');
  });

  it('TC-R1-61-125 the msp box shows No for the answer false', () => {
    const view = viewV2();
    view.values = { ...view.values, msp: false };
    const item = view.checklist.find((entry) => entry.id === 'msp') as ChecklistItem;
    expect(checklistTextOf('en', view, item)).toBe('I am a Meritorious Sports Person: No');
  });

  it('TC-R1-61-125 the msp box in bn', () => {
    const view = viewV2();
    const item = view.checklist.find((entry) => entry.id === 'msp') as ChecklistItem;
    expect(checklistTextOf('bn', view, item)).toBe(
      `আমি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন): ${t('bn', 'apply.yes')}`,
    );
  });

  it('TC-R1-61-125 district and police station of another state are the free-text names', () => {
    const base = profileOf();
    const text = texts(
      'en',
      viewV2({
        address: {
          permanent: ADDRESS_OTHER,
          communicationSameAsPermanent: true,
          communication: null,
        },
        personal: { ...base.personal, community: 'garwali' },
      }),
    );
    expect(text.perm_district).toBe('My permanent district is Patna');
    expect(text.perm_police_station).toBe('My permanent police station is Kankarbagh');
  });

  it('TC-R1-61-125 in bn each box text has Bengali letters', () => {
    const text = texts('bn', viewV2());
    for (const [id, value] of Object.entries(text)) {
      if (id === 'name') continue;
      expect(value, id).toMatch(BENGALI);
    }
    expect(text.perm_district).toContain('নদিয়া');
    expect(text.community).toContain(t('bn', 'profile.community.garwali'));
  });
});

describe('R1-61 P12 the group From your profile', () => {
  function rows(lang: Lang, view: DraftView): Map<string, string> {
    const { container } = render(createElement(ProfileGroup, { profile: view.profile, lang }));
    const out = new Map<string, string>();
    container.querySelectorAll('dt').forEach((dt) => {
      out.set(dt.textContent, dt.nextElementSibling?.textContent ?? '');
    });
    return out;
  }

  it('R1-61 P12 the group has the heading and a row for each value of the snapshot', () => {
    const view = viewV2();
    const { container } = render(
      createElement(ProfileGroup, { profile: view.profile, lang: 'en' }),
    );
    expect(container.querySelector('h3')?.textContent).toBe('From your profile');
    const text = container.textContent;
    for (const value of [
      'ANANYA MONDAL',
      'SUBRATA MONDAL',
      'MITA MONDAL',
      'RAJESH MONDAL',
      'Others (Sarna)',
      '+91 98765 00001',
      'ananya@example.org',
      '12 Station Road',
      'Nadia',
      'Kotwali',
      '741101',
      'Krishnanagar City',
      'Patna',
      'Kankarbagh',
      '800001',
      'WBBSE',
      'WBCHSE',
      '2011',
      'R123',
      '61.5',
      'Bengali',
    ]) {
      expect(text, value).toContain(value);
    }
    cleanup();
    const map = rows('en', view);
    expect(map.get('Marital status')).toBe('Married');
    expect(map.get("Husband's name in full")).toBe('RAJESH MONDAL');
    expect(map.get('Religion')).toBe('Others (Sarna)');
    expect(map.get('Community')).toBe('Garwali');
    expect(map.get('Gender')).toBe('Female');
    expect(map.get("Father's name")).toBe('SUBRATA MONDAL');
    expect(text.toLowerCase()).not.toContain('aadhaar');
  });

  it('R1-61 P12 the group shows the grade when the marks are empty, and Not given with no address', () => {
    const view = viewV2({ address: null });
    const { container } = render(
      createElement(ProfileGroup, { profile: view.profile, lang: 'en' }),
    );
    const text = container.textContent;
    expect(text).toContain('A');
    expect(text).toContain(t('en', 'profile.notGiven'));
  });

  it('R1-61 P12 an empty community shows Not given', () => {
    const profile = profileOf();
    const map = rows('en', { ...viewV2(), profile });
    expect(map.get('Community')).toBe('Not given');
  });

  it('R1-61 P12 in bn the labels are Bengali', () => {
    const view = viewV2();
    const { container } = render(
      createElement(ProfileGroup, { profile: view.profile, lang: 'bn' }),
    );
    expect(container.querySelector('h3')?.textContent).toBe(t('bn', 'preview.group.profile'));
    const labels = [...container.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(labels.length).toBeGreaterThan(10);
    for (const label of labels) expect(label).toMatch(BENGALI);
  });
});

describe('R1-61 P13 the wording of declaration (d)', () => {
  function textOfD(set: 'constable2024_v2' | 'constable2024', values: Record<string, unknown>) {
    const v2 = set === 'constable2024_v2';
    const declaration = {
      source: 'default' as const,
      set,
      items: ['a', 'b', 'c', 'd', 'e'].map((id) => ({
        id,
        text: null,
        choiceField: v2 && id === 'd' ? 'criminal_case' : null,
      })),
    };
    const item = declaration.items.find((entry) => entry.id === 'd');
    if (item === undefined) throw new Error('no item d');
    return declarationTextOf('en', declaration, item, values as DraftView['values']);
  }

  it('R1-61 P13 the answer false shows the d.no text and true shows d.yes', () => {
    const no = textOfD('constable2024_v2', { criminal_case: false });
    const yes = textOfD('constable2024_v2', { criminal_case: true });
    expect(no).toBe(t('en', 'declaration.constable2024_v2.d.no'));
    expect(yes).toBe(t('en', 'declaration.constable2024_v2.d.yes'));
    expect(no).not.toContain('have / have not');
    expect(yes).not.toContain('have / have not');
  });

  it('R1-61 P13 no answer shows the d.none text', () => {
    expect(textOfD('constable2024_v2', {})).toBe(t('en', 'declaration.constable2024_v2.d.none'));
  });

  it('R1-61 P13 a v1 set shows the old text and the other items do not change', () => {
    expect(textOfD('constable2024', { criminal_case: false })).toBe(
      t('en', 'declaration.constable2024.d'),
    );
  });

  it('R1-61 merge each other item of a v2 set shows its own text', () => {
    for (const set of ['constable2024_v2', 'si2024_v2'] as const) {
      const ids = set === 'si2024_v2' ? ['a', 'b', 'c', 'e', 'f'] : ['a', 'b', 'c', 'e'];
      const declaration = {
        source: 'default' as const,
        set,
        items: ids.map((id) => ({ id, text: null, choiceField: null })),
      };
      for (const lang of ['en', 'bn'] as const) {
        for (const item of declaration.items) {
          expect(declarationTextOf(lang, declaration, item, {})).toBe(
            t(lang, `declaration.${set}.${item.id}` as Parameters<typeof t>[1]),
          );
        }
      }
    }
  });
});

describe('R1-61 final review lang of the English option names on the bn preview', () => {
  it('R1-61 final review the group marks the religion and community names with lang en in bn', () => {
    const view = viewV2();
    const { container } = render(
      createElement(ProfileGroup, { profile: view.profile, lang: 'bn' }),
    );
    const english = [...container.querySelectorAll('[lang="en"]')].map((el) => el.textContent);
    expect(english).toContain('Garwali');
    expect(english).toContain('Others');
    expect(english).not.toContain('Others (Sarna)');
    cleanup();
    const en = render(createElement(ProfileGroup, { profile: view.profile, lang: 'en' }));
    expect(en.container.querySelector('[lang]')).toBeNull();
  });

  it('R1-61 final review the community box text marks the name with lang en in bn only', () => {
    const view = viewV2();
    const item = view.checklist.find((entry) => entry.id === 'community') as ChecklistItem;
    const bn = render(createElement('div', null, checklistNodeOf('bn', view, item)));
    expect(bn.container.textContent).toBe(checklistTextOf('bn', view, item));
    expect([...bn.container.querySelectorAll('[lang="en"]')].map((el) => el.textContent)).toEqual([
      'Garwali',
    ]);
    cleanup();
    const en = render(createElement('div', null, checklistNodeOf('en', view, item)));
    expect(en.container.textContent).toBe(checklistTextOf('en', view, item));
    expect(en.container.querySelector('[lang]')).toBeNull();
  });
});
