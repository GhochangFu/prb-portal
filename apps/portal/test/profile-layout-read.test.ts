// @vitest-environment jsdom
// The read view of the profile in layout A (R1-78, revamp §6.5): the summary strip, the section
// card, the section list and the cards in 1 grid, the contact links in the foot of the contact
// card, and the saved text as 1 small status in the head of the card of its anchor. No label or
// help text of main is lost. The views are synthetic (invented values).
import type { AddressView, ProfileView } from '@prb/profile';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { act, cleanup, render } from '@testing-library/react';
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
vi.mock('../lib/candidate-api.client', () => ({
  saveSection: vi.fn(),
  loadMasters: vi.fn(() => new Promise(() => undefined)),
}));

const { ProfileScreen } = await import('../components/profile/ProfileScreen.js');
const { ProfileSummary } = await import('../components/profile/ProfileSummary.js');
const { SectionRead } = await import('../components/profile/SectionRead.js');
const { at } = await import('../components/account/messages.js');
// The module of the saved anchor is new in R1-78: a red run fails in the test, not in the import.
const savedAnchorModule = '../components/profile/savedAnchor.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LANGS: readonly Lang[] = ['en', 'bn'];
const REG = 'WBPRB26R0000001';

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

const FULL: ProfileView = {
  version: 7,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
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
  },
  contact: { mobile: '9876500001', email: 'ananya@example.test' },
  aadhaar: { last4: '2346' },
  address: { permanent: ADDR1, communicationSameAsPermanent: true, communication: null },
  permanentState: null,
  education: [
    {
      level: 'madhyamik',
      board: 'WBBSE',
      year: 2019,
      rollNumber: '0412 1190 0087',
      marks: 78.25,
      grade: null,
    },
    {
      level: 'higher_secondary',
      board: 'WBCHSE',
      year: 2021,
      rollNumber: null,
      marks: null,
      grade: 'A+',
    },
  ],
  languages: [
    { language: 'bengali', ability: 'read_write_speak' },
    { language: 'nepali', ability: 'none' },
  ],
  completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
  pendingSections: [],
};

const FULL_B: ProfileView = {
  ...FULL,
  personal: {
    ...FULL.personal,
    category: 'SC',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: 'other',
    religionOther: 'Sarna',
    community: 'rajbansi',
    obcCommunity: null,
  },
};

const OLD: ProfileView = {
  ...FULL,
  personal: { ...FULL.personal, maritalStatus: null, husbandName: null },
  permanentState: null,
  education: FULL.education.map((item) => ({ ...item, marks: null, grade: null })),
  pendingSections: ['personal'],
};

const EMPTY: ProfileView = {
  version: 0,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
    maritalStatus: null,
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: null,
  },
  contact: { mobile: '9876500001', email: 'ananya@example.test' },
  aadhaar: null,
  address: null,
  permanentState: null,
  education: [],
  languages: [],
  completeSections: ['contact'],
  pendingSections: [],
};

const VIEWS: readonly [string, ProfileView][] = [
  ['FULL', FULL],
  ['FULL_B', FULL_B],
  ['OLD', OLD],
  ['EMPTY', EMPTY],
];

const SAVED_KEYS = [
  ['profile.saved.personal', 'personal'],
  ['profile.saved.aadhaar', 'personal'],
  ['profile.saved.aadhaarRemoved', 'personal'],
  ['profile.saved.address', 'address'],
  ['profile.saved.education', 'education'],
  ['profile.saved.languages', 'languages'],
] as const satisfies readonly (readonly [MessageKey, string])[];

// The labels and help texts of the read view of main (TC-R1-78-08).
const READ_KEYS: readonly MessageKey[] = [
  'profile.title',
  'profile.intro',
  'profile.sectionsNav',
  'profile.mobileVerified',
  'profile.emailVerified',
  'profile.section.personal',
  'profile.section.contact',
  'profile.section.address',
  'profile.section.education',
  'shell.language',
  'profile.field.name',
  'profile.hint.name',
  'profile.field.dateOfBirth',
  'profile.field.fatherName',
  'profile.field.motherName',
  'profile.field.gender',
  'frame.category',
  'profile.field.maritalStatus',
  'profile.field.religion',
  'profile.field.aadhaar',
  'profile.field.mobile',
  'profile.help.mobile',
  'profile.field.email',
  'profile.help.email',
  'profile.field.permanentAddress',
  'profile.field.communicationAddress',
  'review.change',
];

function screenOf(
  profile: ProfileView,
  lang: Lang = 'en',
  extra: Record<string, unknown> = {},
): HTMLElement {
  return render(createElement(ProfileScreen, { lang, profile, registrationNumber: REG, ...extra }))
    .container;
}

function summaryOf(lang: Lang, completeCount: number, canApply: boolean): HTMLElement {
  const { container } = render(
    createElement(ProfileSummary, {
      lang,
      name: 'ANANYA MONDAL',
      registrationNumber: REG,
      completeCount,
      canApply,
    }),
  );
  const root = container.firstElementChild;
  if (!(root instanceof HTMLElement)) throw new Error('no summary');
  return root;
}

function rowOf(root: HTMLElement, section: string, label: string): Element | undefined {
  const rows = [...root.querySelectorAll(`#${section} .rb-review-row`)];
  return rows.find((item) => item.querySelector('dt')?.textContent === label);
}

// The value of the read-view row with the label, in the section with the id.
function rowValue(root: HTMLElement, section: string, label: string): string | undefined {
  return rowOf(root, section, label)?.querySelector('dd')?.textContent ?? undefined;
}

function one(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelectorAll(selector);
  expect(found, selector).toHaveLength(1);
  const element = found[0];
  if (!(element instanceof HTMLElement)) throw new Error(`no ${selector}`);
  return element;
}

function texts(elements: Iterable<Element>): string[] {
  return [...elements].map((element) => element.textContent);
}

describe('the read view of the profile in layout A', () => {
  it('TC-R1-78-03 the summary strip', () => {
    // (a) 5 of 5, en.
    const a = summaryOf('en', 5, true);
    expect(a.tagName).toBe('DIV');
    expect(a.classList.contains('rb-profile-card')).toBe(true);
    expect(a.classList.contains('rb-compact')).toBe(true);
    const order = [
      'AM',
      'ANANYA MONDAL',
      'Registration no. ',
      REG,
      'Mobile number verified',
      'Email ID verified',
      'You can apply to open advertisements.',
    ];
    const all = a.textContent;
    let last = -1;
    for (const text of order) {
      const index = all.indexOf(text, last + 1);
      expect(index, text).toBeGreaterThan(last);
      last = index;
    }
    expect(one(a, '.rb-avatar').getAttribute('aria-hidden')).toBe('true');
    expect(one(a, '.rb-id').textContent).toBe(REG);
    const progress = one(a, 'progress');
    expect(progress.getAttribute('max')).toBe('5');
    expect(progress.getAttribute('value')).toBe('5');
    expect(progress.getAttribute('aria-label')).toBe('5 of 5 sections complete');
    for (const name of ['rb-profile-name', 'rb-profile-id', 'rb-profile-meter']) {
      expect(a.querySelectorAll(`.${name}`), name).toHaveLength(1);
    }
    expect(a.querySelectorAll('h1, h2')).toHaveLength(0);
    cleanup();

    // (b) 3 of 5, can apply.
    const b = summaryOf('en', 3, true);
    expect(one(b, 'progress').getAttribute('aria-label')).toBe('3 of 5 sections complete');
    expect(one(b, 'progress').getAttribute('value')).toBe('3');
    expect(b.textContent).toContain(t('en', 'profile.canApply'));
    expect(b.querySelectorAll('h1, h2')).toHaveLength(0);
    cleanup();

    // (c) 1 of 5, cannot apply, bn.
    const c = summaryOf('bn', 1, false);
    expect(one(c, 'progress').getAttribute('aria-label')).toBe(
      t('bn', 'profile.sectionsComplete', { n: '১' }),
    );
    expect(c.textContent).not.toContain(t('bn', 'profile.canApply'));
    expect(one(c, '.rb-id').textContent).toBe(REG);
    expect(c.querySelectorAll('h1, h2')).toHaveLength(0);
  });

  it('TC-R1-78-04 the section card: head, Edit link, rows', () => {
    const EDIT_NAMES = {
      personal: 'profile.edit.personal',
      address: 'profile.edit.address',
      education: 'profile.edit.education',
      languages: 'profile.edit.languages',
    } as const;
    const rows = [
      { label: 'Label one', value: 'Value one' },
      { label: 'Label two', value: 'Value two' },
    ];
    for (const lang of LANGS) {
      for (const id of ['personal', 'address', 'education', 'languages'] as const) {
        const { container } = render(
          createElement(SectionRead, { lang, id, title: `Title ${id}`, rows, edit: id }),
        );
        const root = container.firstElementChild;
        if (!(root instanceof HTMLElement)) throw new Error('no card');
        expect(root.tagName, id).toBe('SECTION');
        expect(root.classList.contains('rb-profile-sec'), id).toBe(true);
        expect(root.classList.contains('rb-compact'), id).toBe(true);
        expect(root.id).toBe(id);
        const head = one(root, '.rb-profile-sec-head');
        const h2 = one(head, 'h2');
        expect(root.getAttribute('aria-labelledby')).toBe(h2.id);
        expect(h2.id).not.toBe('');
        const links = head.querySelectorAll('a');
        expect(links, id).toHaveLength(1);
        const link = links[0];
        if (link === undefined) throw new Error('no link');
        expect(h2.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(link.getAttribute('href')).toBe(`?edit=${id}#${id}`);
        expect(link.querySelectorAll('svg')).toHaveLength(1);
        expect(one(link, 'span[aria-hidden="true"]').textContent).toBe(t(lang, 'profile.edit'));
        expect(one(link, '.rb-sr').textContent).toBe(t(lang, EDIT_NAMES[id]));
        const values = one(root, 'dl.rb-profile-values');
        const reviewRows = values.querySelectorAll('.rb-review-row');
        expect(reviewRows).toHaveLength(2);
        for (const row of reviewRows) {
          expect(row.querySelectorAll('dt')).toHaveLength(1);
          expect(row.querySelectorAll('dd')).toHaveLength(1);
        }
        expect(root.querySelectorAll('[role="status"]')).toHaveLength(0);
        expect(root.querySelectorAll('.rb-profile-sec-foot')).toHaveLength(0);
        cleanup();
      }
      if (lang === 'en') {
        expect(t('en', 'profile.edit.personal')).toBe('Edit personal details');
        expect(t('en', 'profile.edit.address')).toBe('Edit address');
        expect(t('en', 'profile.edit.education')).toBe('Edit education');
        expect(t('en', 'profile.edit.languages')).toBe('Edit language');
      }

      // contact: no Edit link; the status and the foot.
      const contactProps = {
        lang,
        id: 'contact' as const,
        title: 'Contact',
        rows,
        status: 'Saved text',
        foot: createElement('a', { href: '/x' }, 'Foot link'),
      };
      const { container } = render(createElement(SectionRead, contactProps));
      const root = container.firstElementChild;
      if (!(root instanceof HTMLElement)) throw new Error('no card');
      expect(root.classList.contains('rb-compact')).toBe(true);
      const head = one(root, '.rb-profile-sec-head');
      expect(head.querySelectorAll('a')).toHaveLength(0);
      const status = one(root, '[role="status"]');
      expect(head.contains(status)).toBe(true);
      expect(status.classList.contains('rb-profile-saved')).toBe(true);
      expect(status.textContent).toBe('Saved text');
      const foot = one(root, '.rb-profile-sec-foot');
      const dl = one(root, 'dl');
      expect(dl.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      cleanup();
    }
  });

  it('TC-R1-97-60, TC-R1-121-09 (unit) the page head has the count, and 1 section of the list is the current one', () => {
    const count = (lang: Lang, n: number) =>
      t(lang, 'profile.sectionsComplete', { n: lang === 'bn' ? '০১২৩৪৫'.charAt(n) : String(n) });
    for (const lang of LANGS) {
      for (const [view, n] of [
        [FULL, 5],
        [OLD, 4], // R1-153: the education is complete without marks and grade
        [EMPTY, 1],
      ] as const) {
        const root = screenOf(view, lang);
        const head = one(root, '.rb-inner-head');
        expect(root.querySelector('.rb-profile-card')?.previousElementSibling).toBe(head);
        expect(one(head, 'h1').textContent).toBe(t(lang, 'profile.title'));
        const pill = one(head, '.rb-badge');
        expect(pill.textContent, `${lang} ${String(n)}`).toBe(count(lang, n));
        // The tick and the green colour are only for a complete profile.
        expect(pill.querySelectorAll('svg')).toHaveLength(n === 5 ? 1 : 0);
        expect(pill.classList.contains('rb-badge-success')).toBe(n === 5);
        // TC-R1-121-09: the count shows 1 time. The progress bar of the strip has it as its name.
        expect(root.textContent.split(count(lang, n)), `${lang} ${String(n)}`).toHaveLength(2);
        const bar = one(root, '.rb-profile-meter progress');
        expect(bar.textContent).toBe('');
        expect(bar.getAttribute('aria-label')).toBe(count(lang, n));
        expect(bar.getAttribute('value')).toBe(String(n));

        const ticks = [...root.querySelectorAll('nav.rb-secnav a')].filter(
          (link) => link.querySelector('svg') !== null,
        );
        expect(ticks).toHaveLength(n);
        for (const link of ticks) {
          expect(one(link, '.rb-sr').textContent).toBe(` (${t(lang, 'profile.complete')})`);
        }
        cleanup();
      }
      for (const [extra, current] of [
        [{}, 'personal'],
        [{ edit: 'address' }, 'address'],
        [{ edit: 'aadhaar' }, 'personal'],
        [{ savedKey: 'profile.saved.education' }, 'education'],
      ] as const) {
        const root = screenOf(FULL, lang, extra);
        const link = one(root, 'nav.rb-secnav a[aria-current]');
        expect(link.getAttribute('aria-current')).toBe('true');
        expect(link.getAttribute('href')).toBe(`#${current}`);
        cleanup();
      }
    }
  });

  it('TC-R1-97-60 (unit) the current section follows the section of the address of the page', () => {
    const root = screenOf(FULL);
    const current = (): string | null =>
      one(root, 'nav.rb-secnav a[aria-current]').getAttribute('href');
    try {
      for (const id of ['education', 'contact'] as const) {
        act(() => {
          window.location.hash = id;
          window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        expect(current()).toBe(`#${id}`);
      }
      // A part that is not a section: the first section, as after the load.
      act(() => {
        window.location.hash = 'main';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(current()).toBe('#personal');
    } finally {
      window.history.replaceState(null, '', window.location.pathname);
    }
  });

  it('TC-R1-78-08 no label or help text of main is lost in the read view', () => {
    for (const [name, view] of VIEWS) {
      for (const lang of LANGS) {
        const root = screenOf(view, lang);
        const nav = one(root, 'nav.rb-secnav');
        expect(nav.getAttribute('aria-label'), `${name} ${lang}`).toBe(
          t(lang, 'profile.sectionsNav'),
        );
        for (const key of READ_KEYS) {
          if (key === 'profile.sectionsNav') continue;
          expect(root.textContent, `${name} ${lang} ${key}`).toContain(t(lang, key));
        }
        for (const key of [
          'account.contact.changeMobile',
          'account.contact.changeEmail',
        ] as const) {
          expect(root.textContent, `${name} ${lang} ${key}`).toContain(at(lang, key));
        }
        const layout = one(root, '.rb-profile-layout');
        expect([...layout.children]).toEqual([nav, one(root, '.rb-profile-main')]);
        const sections = [...root.querySelectorAll('section')];
        expect(sections.map((section) => section.id)).toEqual([
          'personal',
          'contact',
          'address',
          'education',
          'languages',
        ]);
        for (const section of sections) {
          expect(section.classList.contains('rb-compact'), section.id).toBe(true);
        }
        expect(root.querySelectorAll('.rb-notice-success')).toHaveLength(0);
        cleanup();
      }
    }

    // (a) FULL, en.
    const a = screenOf(FULL);
    const personalRows: [string, string][] = [
      ["Candidate's name", 'ANANYA MONDAL As in your Madhyamik admit card or certificate'],
      ['Date of birth', '14 August 2003'],
      ["Father's name", 'SUBRATA MONDAL'],
      ["Mother's name", 'MITA MONDAL'],
      ['Gender', 'Female'],
      ['Category', 'Other Backward Classes (OBC)'],
      ['Marital status', 'Married'],
      ["Husband's name in full", 'RAHUL DAS'],
      ['Religion', 'Hinduism'],
    ];
    for (const [label, value] of personalRows) {
      expect(rowValue(a, 'personal', label), label).toBe(value);
    }
    expect(rowValue(a, 'personal', 'Aadhaar number (optional)')).toContain('XXXX XXXX 2346');
    const aadhaarRow = rowOf(a, 'personal', 'Aadhaar number (optional)');
    expect(texts(aadhaarRow?.querySelectorAll('a') ?? [])).toEqual([
      'Change Aadhaar number (optional)',
      'Remove Aadhaar number (optional)',
    ]);
    expect(rowValue(a, 'contact', 'Mobile number')).toBe('+91 98765 00001 For SMS alerts');
    expect(rowValue(a, 'contact', 'Email ID')).toBe('ananya@example.test For e-mail alerts');
    const foot = one(a, '#contact .rb-profile-sec-foot');
    const footLinks = [...foot.querySelectorAll('a')];
    expect(texts(footLinks)).toEqual(['Change mobile number', 'Change email ID']);
    expect(footLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/account/change-mobile',
      '/account/change-email',
    ]);
    for (const link of a.querySelectorAll('#contact a')) {
      expect(link.textContent.startsWith('Edit')).toBe(false);
    }
    expect(rowValue(a, 'address', 'Address for communication')).toBe(
      'Same as the permanent address',
    );
    const education = one(a, '#education').textContent;
    for (const text of [
      'Roll number',
      'Percentage of marks 78.25%',
      'Grade Not given',
      'Percentage of marks Not given',
      'Grade A+',
    ]) {
      expect(education, text).toContain(text);
    }
    expect(a.querySelectorAll('#education .rb-review-row')).toHaveLength(2);
    expect(a.querySelectorAll('#languages .rb-review-row')).toHaveLength(2);
    cleanup();

    // (b) FULL_B.
    const b = screenOf(FULL_B);
    expect(rowOf(b, 'personal', "Husband's name in full")).toBeUndefined();
    expect(rowValue(b, 'personal', 'Religion')).toBe('Others (Sarna)');
    // R1-141: the profile does not show the community, also not a stored one.
    expect(rowOf(b, 'personal', 'Community')).toBeUndefined();
    cleanup();
    const bBn = screenOf(FULL_B, 'bn');
    expect(texts(bBn.querySelectorAll('#personal [lang="en"]'))).not.toContain('Rajbansi');
    cleanup();

    // (c) OLD.
    const c = screenOf(OLD);
    expect(rowValue(c, 'personal', 'Marital status')).toBe('Not given');
    const notices = c.querySelectorAll('.rb-notice-warning');
    expect(notices).toHaveLength(1);
    for (const notice of notices) {
      const link = one(notice, 'a');
      expect(link.classList.contains('rb-profile-notice-link')).toBe(true);
    }
    cleanup();

    // (d) EMPTY.
    const d = screenOf(EMPTY);
    for (const label of [
      "Father's name",
      "Mother's name",
      'Gender',
      'Category',
      'Marital status',
      'Religion',
    ]) {
      expect(rowValue(d, 'personal', label), label).toBe('Not given');
    }
    for (const id of ['education', 'languages']) {
      const rows = d.querySelectorAll(`#${id} .rb-review-row`);
      expect(rows, id).toHaveLength(1);
      expect(rows[0]?.querySelector('dd')?.textContent, id).toBe('Not given');
    }
  });

  it('TC-R1-78-12 (unit) the saved text is 1 status in the head of the card of its anchor', async () => {
    for (const [key, anchor] of SAVED_KEYS) {
      const root = screenOf(FULL, 'en', { savedKey: key });
      const status = one(root, '[role="status"]');
      expect(status.textContent, key).toBe(t('en', key));
      expect(one(root, `#${anchor} .rb-profile-sec-head`).contains(status), key).toBe(true);
      cleanup();
    }
    const none = screenOf(FULL);
    expect(none.querySelectorAll('[role="status"]')).toHaveLength(0);
    cleanup();

    const form = screenOf(FULL, 'en', { savedKey: 'profile.saved.address', edit: 'address' });
    const status = one(form, '[role="status"]');
    const wrapper = one(form, 'div#address');
    expect(status.parentElement).toBe(wrapper);
    const formElement = one(wrapper, 'form');
    expect(
      status.compareDocumentPosition(formElement) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const { savedAnchorOf } = (await import(savedAnchorModule)) as {
      savedAnchorOf: (key: MessageKey | undefined) => string | undefined;
    };
    expect(savedAnchorOf(undefined)).toBeUndefined();
    expect(savedAnchorOf('profile.title')).toBeUndefined();
    for (const [key, anchor] of SAVED_KEYS) {
      expect(savedAnchorOf(key), key).toBe(anchor);
    }
  });

  it('TC-R1-78-25 (read) the anchor targets of the read view', () => {
    for (const lang of LANGS) {
      const root = screenOf(FULL, lang);
      for (const id of ['personal', 'address', 'education', 'languages']) {
        const edit = [...root.querySelectorAll(`#${id} a`)].find(
          (link) =>
            link.querySelector('span[aria-hidden="true"]')?.textContent === t(lang, 'profile.edit'),
        );
        expect(edit?.getAttribute('href'), `${lang} ${id}`).toBe(`?edit=${id}#${id}`);
      }
      const aadhaar = rowOf(root, 'personal', t(lang, 'profile.field.aadhaar'));
      const hrefs = [...(aadhaar?.querySelectorAll('a') ?? [])].map((link) =>
        link.getAttribute('href'),
      );
      expect(hrefs, lang).toEqual(['?edit=aadhaar#personal', '?edit=aadhaar&remove=1#personal']);
      cleanup();
      const old = screenOf(OLD, lang);
      expect(
        [...old.querySelectorAll('.rb-notice-warning a')].map((link) => link.getAttribute('href')),
        lang,
      ).toEqual(['?edit=personal#personal']);
      cleanup();
    }
  });

  it('TC-R1-78-50 (read) the read view makes no console call', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    for (const [, view] of VIEWS) {
      for (const lang of LANGS) {
        screenOf(view, lang);
        cleanup();
      }
    }
    summaryOf('en', 5, true);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
