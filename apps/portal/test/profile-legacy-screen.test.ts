// @vitest-environment jsdom
// The profile page with the legacy fields (R1-61 Task 10): the D5 notices, the ticks and the count
// of the sections, and the read view of the new values. The page runs in React with a view of the
// test-case notes (OLD and FULL).
import type { AddressView, ProfileView } from '@prb/profile';
import { t } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('../lib/candidate-api.server', () => ({
  SESSION_COOKIE: 'session',
  loadAccount: vi.fn(),
  loadProfile: vi.fn(),
}));

const { ProfileScreen } = await import('../components/profile/ProfileScreen.js');
const { PendingNotices } = await import('../components/profile/PendingNotices.js');

afterEach(cleanup);

const master = (code: string, nameEn: string, nameBn: string) => ({
  code,
  nameEn,
  nameBn,
  active: true,
});

const ADDR1: AddressView = {
  state: master('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ'),
  line: '12 Station Road',
  district: master('D01', 'Nadia', 'নদিয়া'),
  districtName: null,
  subdivision: master('S01', 'Krishnanagar', 'কৃষ্ণনগর'),
  policeStation: master('P01', 'Kotwali', 'কোতোয়ালি'),
  policeStationName: null,
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City',
};

const OLD: ProfileView = {
  version: 5,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender: 'female',
    category: 'OBC',
    maritalStatus: null,
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: 'kurmi',
  },
  contact: { mobile: '9876500001', email: 'ananya@example.org' },
  aadhaar: null,
  address: { permanent: ADDR1, communicationSameAsPermanent: true, communication: null },
  permanentState: null,
  education: [
    {
      level: 'madhyamik',
      board: 'WBBSE',
      year: 2019,
      rollNumber: null,
      marks: null,
      grade: null,
    },
    {
      level: 'higher_secondary',
      board: 'WBCHSE',
      year: 2021,
      rollNumber: null,
      marks: null,
      grade: null,
    },
  ],
  languages: [{ language: 'bengali', ability: 'read_write_speak' }],
  completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
  pendingSections: ['personal', 'education'],
};

// The 2 education items of OLD with the changes.
function itemsOf(
  ...changes: Partial<ProfileView['education'][number]>[]
): ProfileView['education'] {
  return OLD.education.map((item, index) => ({ ...item, ...changes[index] }));
}

const FULL: ProfileView = {
  ...OLD,
  personal: {
    ...OLD.personal,
    category: 'SC',
    maritalStatus: 'married',
    husbandName: 'RAHUL DAS',
    religion: 'other',
    religionOther: 'Sarna',
    community: 'rajbansi',
    obcCommunity: null,
  },
  permanentState: null,
  education: itemsOf({ marks: 78.25 }, { grade: 'A+' }),
  pendingSections: [],
};

function screenOf(profile: ProfileView, lang: 'en' | 'bn' = 'en'): HTMLElement {
  return render(
    createElement(ProfileScreen, { lang, profile, registrationNumber: 'PRB-26-000001' }),
  ).container;
}

// The value of the read-view row with the label, in the section with the id.
function rowValue(root: HTMLElement, section: string, label: string): string | undefined {
  const rows = [...root.querySelectorAll(`#${section} .rb-review-row`)];
  const row = rows.find((item) => item.querySelector('dt')?.textContent === label);
  return row?.querySelector('dd')?.textContent ?? undefined;
}

function labels(root: HTMLElement, section: string): string[] {
  return [...root.querySelectorAll(`#${section} .rb-review-row dt`)].map((dt) => dt.textContent);
}

describe('the D5 notices of the profile page', () => {
  it('TC-R1-61-88 an old profile: no tick on the pending sections, the count and 2 notices', () => {
    const root = screenOf(OLD);
    const nav = root.querySelector('nav.rb-secnav');
    if (!(nav instanceof HTMLElement)) throw new Error('no section list');
    const items = [...nav.querySelectorAll('li')];
    const ticked = (name: string): boolean => {
      const item = items.find((li) => li.textContent.startsWith(name));
      if (item === undefined) throw new Error(`no item ${name}`);
      return item.querySelector('svg') !== null || item.textContent.includes('(Complete)');
    };
    expect(ticked('Personal details')).toBe(false);
    expect(ticked('Education')).toBe(false);
    expect(ticked('Contact details')).toBe(true);
    expect(ticked('Address')).toBe(true);

    expect(root.textContent).toContain('3 of 5 sections complete');
    expect(root.querySelector('progress')?.getAttribute('value')).toBe('3');
    expect(root.textContent).toContain('You can apply to open advertisements.');

    const notices = [...root.querySelectorAll('.rb-notice-warning')];
    expect(notices).toHaveLength(2);
    expect(notices[0]?.textContent).toContain(
      'Add your marital status. You can start and fill applications now, but you cannot submit an application until you add it.',
    );
    expect(notices[1]?.textContent).toContain(
      'Add the percentage of marks or the grade for each qualification. You cannot submit an application until you add them.',
    );
    expect(notices[0]?.querySelector('a')?.getAttribute('href')).toBe('?edit=personal#personal');
    expect(notices[1]?.querySelector('a')?.getAttribute('href')).toBe('?edit=education#education');
    expect(notices[0]?.querySelector('a')?.textContent).toBe('Edit personal details');
    expect(notices[1]?.querySelector('a')?.textContent).toBe('Edit education');
  });

  it('TC-R1-61-88 a full profile: 5 ticks, 5 of 5 and no notice', () => {
    const root = screenOf(FULL);
    expect(root.textContent).toContain('5 of 5 sections complete');
    expect(root.querySelectorAll('.rb-notice-warning')).toHaveLength(0);
    expect(root.textContent).toContain('You can apply to open advertisements.');
  });

  it('R1-61 P19 canApply needs the 5 sections of completeSections only', () => {
    const root = screenOf({
      ...OLD,
      completeSections: ['personal', 'contact', 'address', 'education'],
      languages: [],
    });
    expect(root.textContent).toContain('2 of 5 sections complete');
    expect(root.textContent).not.toContain('You can apply to open advertisements.');
  });

  it('R1-61 P7 PendingNotices in Bengali; no pending section gives nothing', () => {
    const bn = render(
      createElement(PendingNotices, { pendingSections: ['education'], lang: 'bn' }),
    ).container;
    expect(bn.textContent).toContain(t('bn', 'profile.pending.education'));
    expect(bn.querySelector('a')?.textContent).toBe(
      t('bn', 'profile.pending.link', { section: t('bn', 'profile.section.education') }),
    );
    cleanup();
    const none = render(createElement(PendingNotices, { pendingSections: [], lang: 'en' }));
    expect(none.container.innerHTML).toBe('');
  });
});

describe('the read view of the legacy values', () => {
  it('TC-R1-61-89 FULL shows the 3 new rows, the marks and the grade', () => {
    const root = screenOf(FULL);
    expect(rowValue(root, 'personal', 'Marital status')).toBe('Married');
    expect(rowValue(root, 'personal', "Husband's name in full")).toBe('RAHUL DAS');
    expect(rowValue(root, 'personal', 'Religion')).toBe('Others (Sarna)');
    // R1-141: the profile does not show the community.
    expect(labels(root, 'personal')).not.toContain('Community');
    const order = labels(root, 'personal');
    expect(order.indexOf('Marital status')).toBe(order.indexOf('Category') + 1);
    expect(order.slice(order.indexOf('Marital status'), order.indexOf('Religion') + 1)).toEqual([
      'Marital status',
      "Husband's name in full",
      'Religion',
    ]);
    const education = root.querySelector('#education')?.textContent ?? '';
    expect(education).toContain('78.25%');
    expect(education).toContain('A+');
    // The name hint under the name.
    expect(rowValue(root, 'personal', "Candidate's name")).toContain(t('en', 'profile.hint.name'));
    // The help texts of the contact section.
    const contact = root.querySelector('#contact')?.textContent ?? '';
    expect(contact).toContain(t('en', 'profile.help.mobile'));
    expect(contact).toContain(t('en', 'profile.help.email'));
  });

  it('TC-R1-61-89 OLD shows Not given and no husband row', () => {
    const root = screenOf(OLD);
    expect(rowValue(root, 'personal', 'Marital status')).toBe('Not given');
    expect(rowValue(root, 'personal', 'Religion')).toBe('Not given');
    expect(labels(root, 'personal')).not.toContain('Community');
    expect(labels(root, 'personal')).not.toContain("Husband's name in full");
    const education = root.querySelector('#education')?.textContent ?? '';
    expect(education).toContain(`${t('en', 'profile.field.marks')} Not given`);
    expect(education).toContain(`${t('en', 'profile.field.grade')} Not given`);
    // Unmarried: no husband row.
    const unmarried = screenOf({
      ...OLD,
      personal: { ...OLD.personal, maritalStatus: 'unmarried' },
    });
    expect(labels(unmarried, 'personal').filter((l) => l === "Husband's name in full")).toEqual([]);
  });

  it('R1-61 P17 the religion name of the Bengali page has lang en', () => {
    const root = screenOf(FULL, 'bn');
    const religion = rowValue(root, 'personal', t('bn', 'profile.field.religion'));
    expect(religion).toBe('Others (Sarna)');
    const english = [...root.querySelectorAll('#personal [lang="en"]')].map((el) => el.textContent);
    expect(english).toContain('Others');
    expect(english).not.toContain('Others (Sarna)');
    expect(english).not.toContain('Rajbansi');
    expect(rowValue(root, 'personal', t('bn', 'profile.field.maritalStatus'))).toBe('বিবাহিত');
  });

  it('R1-61 final review a space separates the value from its hint or help text', () => {
    const root = screenOf(FULL);
    expect(rowValue(root, 'personal', "Candidate's name")).toBe(
      `ANANYA MONDAL ${t('en', 'profile.hint.name')}`,
    );
    expect(rowValue(root, 'contact', t('en', 'profile.field.mobile'))).toContain(
      ` ${t('en', 'profile.help.mobile')}`,
    );
    expect(rowValue(root, 'contact', t('en', 'profile.field.email'))).toContain(
      ` ${t('en', 'profile.help.email')}`,
    );
    const education = root.querySelector('#education')?.textContent ?? '';
    expect(education).toContain(`2019 ${t('en', 'profile.field.marks')}`);
    expect(education).toContain(` ${t('en', 'profile.field.grade')}`);
  });
});
