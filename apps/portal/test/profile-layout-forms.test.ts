// @vitest-environment jsdom
// The edit forms of the profile in layout A (R1-78, revamp §6.5): the form card (a head with the
// h2, the error summary and the notice at the top of the body, a foot with Save, Cancel and the
// required note), the field grid with the spans of the test-case table, no field, hint or option
// of main lost, the anchors of Cancel and Save, the errors in the grid cell of their field, and no
// console call. The router and the calls to C are replaced; the forms run in React. The values
// are synthetic (invented).
import type { AddressView, ProfileView } from '@prb/profile';
import { formatNumber, t, type Lang, type MessageKey } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { cloneElement, createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SectionSave } from '../components/profile/useSectionSave';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => ({ saveSection: vi.fn(), loadMasters: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client', () => ({
  saveSection: api.saveSection,
  loadMasters: api.loadMasters,
}));

const { SectionForm } = await import('../components/profile/SectionForm.js');
const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { AddressForm } = await import('../components/profile/AddressForm.js');
const { EducationForm } = await import('../components/profile/EducationForm.js');
const { LanguagesForm } = await import('../components/profile/LanguagesForm.js');
const { AadhaarForm } = await import('../components/profile/AadhaarForm.js');
const { CATEGORY_KEYS, GENDER_KEYS, LEVEL_KEYS, MARITAL_STATUS_KEYS, RELIGION_KEYS } =
  await import('../components/profile/messages.js');

const LANGS: readonly Lang[] = ['en', 'bn'];

const MASTERS: Readonly<
  Record<string, readonly { code: string; nameEn: string; nameBn: string }[]>
> = {
  states: [
    { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ' },
    { code: 'IN-AS', nameEn: 'Assam', nameBn: 'অসম' },
  ],
  districts: [{ code: 'TD1', nameEn: 'Test District', nameBn: 'পরীক্ষা জেলা' }],
  'districts/TD1/police-stations': [
    { code: 'TP111', nameEn: 'Test Station', nameBn: 'পরীক্ষা থানা' },
  ],
};

const master = (code: string, nameEn: string, nameBn: string) => ({
  code,
  nameEn,
  nameBn,
  active: true,
});

const ADDR: AddressView = {
  state: master('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ'),
  line: '12/3 Station Road, Ushagram',
  district: master('TD1', 'Test District', 'পরীক্ষা জেলা'),
  districtName: null,
  subdivision: master('TS11', 'Test Subdivision', 'পরীক্ষা মহকুমা'),
  policeStation: master('TP111', 'Test Station', 'পরীক্ষা থানা'),
  policeStationName: null,
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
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
  address: { permanent: ADDR, communicationSameAsPermanent: true, communication: null },
  // R1-93: the locked state of permanent residence is the state of the address.
  permanentState: ADDR.state,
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

const OLD: ProfileView = {
  ...FULL,
  personal: { ...FULL.personal, maritalStatus: null, husbandName: null },
  education: FULL.education.map((item) => ({ ...item, marks: null, grade: null })),
  pendingSections: ['personal', 'education'],
};

const VIEWS: readonly [string, ProfileView][] = [
  ['FULL', FULL],
  ['OLD', OLD],
];

function settle(): Promise<void> {
  return act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** The 3 lists load one after the other (state, district, police station). */
async function settleAll(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await settle();
}

function el<T extends Element>(root: ParentNode, selector: string, type: new () => T): T {
  const found = root.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`no ${selector}`);
  return found;
}

function control(root: ParentNode, id: string): HTMLInputElement | HTMLSelectElement {
  const found = root.querySelector(`#${id}`);
  if (found instanceof HTMLInputElement || found instanceof HTMLSelectElement) return found;
  throw new Error(`no control #${id}`);
}

/** The closest element whose parent has the class rb-fieldgrid. */
function cellOf(element: Element): HTMLElement | null {
  let node: Element | null = element;
  while (node !== null) {
    if (node.parentElement?.classList.contains('rb-fieldgrid') === true) {
      return node instanceof HTMLElement ? node : null;
    }
    node = node.parentElement;
  }
  return null;
}

/** 1, 2 or 3 from the class rb-span-<n> of the cell; 0 when there is no cell. */
function spanOf(element: Element): number {
  const cell = cellOf(element);
  if (cell === null) return 0;
  const match = /\brb-span-(\d)\b/.exec(cell.className);
  return match === null ? 0 : Number(match[1]);
}

function submit(root: ParentNode): void {
  fireEvent.submit(el(root, 'form', HTMLFormElement));
}

function names(root: ParentNode): Set<string> {
  return new Set(
    [...root.querySelectorAll('input[name], select[name]')].map(
      (field) => field.getAttribute('name') ?? '',
    ),
  );
}

function personalOf(view: ProfileView, lang: Lang): ReactElement {
  return createElement(PersonalForm, {
    lang,
    version: view.version,
    personal: view.personal,
    // R1-93: a locked state (the address form of these tests has none: it keeps its confirmation).
    permanentState: view.permanentState,
  });
}
function addressOf(view: ProfileView, lang: Lang): ReactElement {
  return createElement(AddressForm, { lang, version: view.version, address: view.address });
}
function educationOf(view: ProfileView, lang: Lang): ReactElement {
  return createElement(EducationForm, { lang, version: view.version, items: view.education });
}
function languagesOf(view: ProfileView, lang: Lang): ReactElement {
  return createElement(LanguagesForm, { lang, version: view.version, items: view.languages });
}
function aadhaarOf(view: ProfileView, lang: Lang, remove = false): ReactElement {
  return createElement(AadhaarForm, { lang, version: view.version, remove });
}

function fakeSave(extra: Record<string, unknown> = {}) {
  return {
    errors: [],
    notice: undefined,
    busy: false,
    errorOf: () => undefined,
    submit: vi.fn(),
    anchor: 'address',
    clearErrors: vi.fn(),
    ...extra,
  };
}

function cardOf(extra: Record<string, unknown> = {}, lang: Lang = 'en', primaryLabel?: string) {
  return render(
    createElement(SectionForm, {
      lang,
      title: 'Address',
      save: fakeSave(extra) as unknown as SectionSave,
      primaryLabel,
      changeNotice: createElement('p', { id: 'notice' }, 'The applications'),
      children: createElement('p', { id: 'child' }, 'The fields'),
    }),
  ).container;
}

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  api.saveSection.mockReset();
  api.loadMasters.mockReset();
  api.loadMasters.mockImplementation((path: string) => Promise.resolve(MASTERS[path] ?? []));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// The texts of main in each form (TC-R1-78-21). The option texts come from the maps of the
// messages of the forms.
const PERSONAL_KEYS: readonly MessageKey[] = [
  'profile.accountDetails',
  'profile.field.name',
  'profile.hint.name',
  'profile.field.dateOfBirth',
  'profile.field.fatherName',
  'profile.field.motherName',
  'profile.field.gender',
  'frame.category',
  'profile.field.maritalStatus',
  'profile.field.husbandName',
  'profile.field.religion',
  'profile.field.religionOther',
  'profile.select.gender',
  'profile.select.category',
  'profile.select.maritalStatus',
  'profile.select.religion',
  ...Object.values(GENDER_KEYS),
  ...Object.values(CATEGORY_KEYS),
  ...Object.values(MARITAL_STATUS_KEYS),
  ...Object.values(RELIGION_KEYS),
];
const ADDRESS_KEYS: readonly MessageKey[] = [
  'profile.field.permanentAddress',
  'profile.field.communicationAddress',
  'profile.field.line',
  'profile.field.state',
  'profile.field.confirmState',
  'profile.field.district',
  'profile.field.policeStation',
  'profile.field.postOffice',
  'profile.field.pinCode',
  'profile.field.railwayStation',
  'profile.select.state',
  'profile.select.district',
  'profile.select.policeStation',
  'profile.communicationSame',
  'profile.yes',
  'profile.no',
];
const EDUCATION_KEYS: readonly MessageKey[] = [
  'profile.field.level',
  'profile.field.board',
  'field.year',
  'profile.field.rollNumber',
  'profile.field.marks',
  'profile.field.grade',
  'profile.select.level',
  ...Object.values(LEVEL_KEYS),
  'upload.remove',
  'profile.education.add',
];
const LANGUAGES_KEYS: readonly MessageKey[] = [
  'profile.language.bengali',
  'profile.language.nepali',
  'profile.ability.read_write_speak',
  'profile.ability.none',
];
const AADHAAR_KEYS: readonly MessageKey[] = ['profile.aadhaar.label', 'profile.aadhaar.hint'];
const REMOVE_KEYS: readonly MessageKey[] = [
  'profile.aadhaar.removeQuestion',
  'profile.aadhaar.removeConfirm',
];
const EVERY_FORM: readonly MessageKey[] = ['profile.cancel', 'field.requiredNote'];

function expectTexts(root: HTMLElement, lang: Lang, keys: readonly MessageKey[], at: string): void {
  const text = root.textContent;
  for (const key of keys) expect(text, `${at} ${key}`).toContain(t(lang, key));
}

function expectNoOldLayout(root: HTMLElement, at: string): void {
  // R1-152: the 3 boxes of a date have their own widths, as in each form.
  const old = [...root.querySelectorAll('.rb-w-xs, .rb-w-sm, .rb-w-md')].filter(
    (element) => !element.matches('[name^="dateOfBirth-"], :has([name^="dateOfBirth-"])'),
  );
  expect(old, at).toHaveLength(0);
  expect(root.querySelectorAll('.rb-panel, .rb-grid-2, .rb-review'), at).toHaveLength(0);
}

describe('the edit forms of the profile in layout A', () => {
  it('TC-R1-78-20 the form card: head, foot, required note before the fields, busy', async () => {
    for (const lang of LANGS) {
      const root = cardOf({}, lang);
      const forms = root.querySelectorAll('form');
      expect(forms).toHaveLength(1);
      const form = el(root, 'form', HTMLFormElement);
      expect(form.getAttribute('method')).toBe('post');
      expect(form.noValidate).toBe(true);
      const sections = form.querySelectorAll('section.rb-profile-sec.rb-compact');
      expect(sections).toHaveLength(1);
      const section = el(form, 'section.rb-profile-sec', HTMLElement);
      const h2 = el(section, '.rb-profile-sec-head h2', HTMLHeadingElement);
      expect(h2.textContent).toBe('Address');
      expect(h2.id).not.toBe('');
      expect(section.getAttribute('aria-labelledby')).toBe(h2.id);
      const foot = el(section, '.rb-profile-sec-foot', HTMLElement);
      const parts = [...foot.querySelectorAll('button[type="submit"], a, .rb-profile-note')];
      // Lead review of #109 (WCAG 3.3.2): the required note is not in the foot; it is at the top
      // of the body, before the fields.
      expect(parts).toHaveLength(2);
      const [button, cancel] = parts;
      const notes = section.querySelectorAll('.rb-profile-note');
      expect(notes).toHaveLength(1);
      const note = el(section, '.rb-profile-sec-body > p.rb-profile-note', HTMLElement);
      const child = el(section, '#child', HTMLElement);
      expect(
        note.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING,
        `${lang} note before the fields`,
      ).toBeTruthy();
      expect(button?.tagName).toBe('BUTTON');
      expect(button?.classList.contains('rb-btn')).toBe(true);
      expect(button?.classList.contains('rb-btn-primary')).toBe(true);
      expect(button?.textContent).toBe(t(lang, 'profile.save'));
      expect(cancel?.tagName).toBe('A');
      expect(cancel?.textContent).toBe(t(lang, 'profile.cancel'));
      expect(cancel?.getAttribute('href')).toBe(
        lang === 'bn' ? '/bn/profile#address' : '/profile#address',
      );
      expect(note.textContent).toBe(t(lang, 'field.requiredNote'));
      cleanup();
    }

    const removing = cardOf({}, 'en', 'Remove Aadhaar number');
    expect(el(removing, 'button[type="submit"]', HTMLButtonElement).textContent).toBe(
      'Remove Aadhaar number',
    );
    cleanup();

    const busy = cardOf({ busy: true });
    expect(el(busy, 'form', HTMLFormElement).getAttribute('aria-busy')).toBe('true');
    const busyButton = el(busy, 'button[type="submit"]', HTMLButtonElement);
    expect(busyButton.getAttribute('aria-busy')).toBe('true');
    expect(busyButton.querySelectorAll('.rb-spinner')).toHaveLength(1);
    cleanup();

    const conflict = cardOf({ notice: 'conflict' });
    const alerts = conflict.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    const alert = alerts[0];
    if (alert === undefined) throw new Error('no alert');
    expect(alert.textContent).toContain(t('en', 'profile.conflict'));
    expect(alert.closest('.rb-profile-sec-body')).not.toBeNull();
    const child = el(conflict, '#child', HTMLElement);
    expect(alert.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();

    const errors = [
      { field: 'a', message: 'Enter A' },
      { field: 'b', message: 'Enter B' },
    ];
    const withErrors = cardOf({ errors });
    await settle();
    const body = el(withErrors, '.rb-profile-sec-body', HTMLElement);
    expect(body.firstElementChild?.classList.contains('rb-errsum')).toBe(true);
    cleanup();

    // The required stars of the 5 forms.
    const container = document.createElement('div');
    document.body.append(container);
    for (const form of [
      personalOf(FULL, 'en'),
      addressOf(FULL, 'en'),
      educationOf(FULL, 'en'),
      languagesOf(FULL, 'en'),
      aadhaarOf(FULL, 'en'),
    ]) {
      render(form, { container: container.appendChild(document.createElement('div')) });
    }
    await settleAll();
    for (const id of ['fatherName', 'maritalStatus', 'confirmPermanentStateCode']) {
      expect(container.querySelectorAll(`label[for="${id}"] .rb-req`), id).toHaveLength(1);
    }
    for (const id of [
      'husbandName',
      'religion',
      'items-0-rollNumber',
      'items-0-marks',
      'items-0-grade',
    ]) {
      expect(container.querySelectorAll(`label[for="${id}"] .rb-req`), id).toHaveLength(0);
    }
    // R1-141: 1 of marks and grade is needed, so neither of them says "(optional)"; the roll
    // number is optional and says it.
    const optional = (id: string): number =>
      container.querySelectorAll(`label[for="${id}"] .rb-optional`).length;
    expect(optional('items-0-rollNumber')).toBe(1);
    for (const id of ['items-0-marks', 'items-0-grade']) {
      expect(optional(id), id).toBe(0);
      const note = container.querySelector('#items-0-oneof');
      expect(note?.textContent).toBe('Enter the percentage of marks or the grade');
      expect(control(container, id).getAttribute('aria-describedby')?.split(' ')).toContain(
        'items-0-oneof',
      );
    }
  });

  it('TC-R1-78-21 no field, hint or option of main is lost in the forms', async () => {
    for (const lang of LANGS) {
      for (const [view, profile] of VIEWS) {
        const at = `${lang} ${view}`;

        // Personal, with Married and Others chosen.
        const personal = render(personalOf(profile, lang)).container;
        fireEvent.change(control(personal, 'maritalStatus'), { target: { value: 'married' } });
        fireEvent.change(control(personal, 'religion'), { target: { value: 'other' } });
        expect([...names(personal)].sort(), at).toStrictEqual(
          [
            // R1-152: the name and the date of birth until the first submitted application.
            'name',
            'dateOfBirth-day',
            'dateOfBirth-month',
            'dateOfBirth-year',
            'fatherName',
            'motherName',
            'gender',
            'category',
            // R1-142: the list of the OBC communities, for the category OBC of these views.
            'obcCommunity',
            'maritalStatus',
            'husbandName',
            'religion',
            'religionOther',
          ].sort(),
        );
        expectTexts(personal, lang, [...PERSONAL_KEYS, 'profile.save', ...EVERY_FORM], at);
        if (lang === 'en') {
          const optionTexts = (id: string): string[] =>
            [...(control(personal, id) as HTMLSelectElement).options].map((o) => o.text);
          expect(optionTexts('religion')).toStrictEqual([
            'Select religion',
            'Hinduism',
            'Islam',
            'Christianity',
            'Sikhism',
            'Jainism',
            'Buddhism',
            'Jewish',
            'Others',
          ]);
          expect(optionTexts('maritalStatus')).toStrictEqual([
            'Select marital status',
            'Unmarried',
            'Married',
          ]);
        }
        expect((control(personal, 'husbandName') as HTMLInputElement).maxLength).toBe(45);
        expect((control(personal, 'religionOther') as HTMLInputElement).maxLength).toBe(30);
        for (const id of ['fatherName', 'motherName'])
          expect(spanOf(control(personal, id)), id).toBe(2);
        for (const id of [
          'gender',
          'category',
          'maritalStatus',
          'husbandName',
          'religion',
          'religionOther',
        ]) {
          expect(spanOf(control(personal, id)), `${at} ${id}`).toBe(1);
        }
        // R1-152: the name and the date of birth are values after the first submitted application.
        const submitted = [{ name: 'Test Drive 2026', applicationNo: 'ER26000005' }];
        const locked = render(
          cloneElement(personalOf(profile, lang), {
            applications: { submitted, inProgress: [] },
          } as never),
        ).container;
        const groups = locked.querySelectorAll('[role="group"].rb-rofield');
        // R1-93: the locked state of permanent residence is a 3rd read-only value (FULL only).
        expect(groups, at).toHaveLength(profile.permanentState === null ? 2 : 3);
        const [nameGroup, birthGroup, stateGroup] = [...groups];
        if (profile.permanentState !== null) {
          expect(stateGroup?.textContent).toContain(t(lang, 'profile.field.permanentState'));
          expect(stateGroup?.textContent).toContain(t(lang, 'profile.hint.stateLocked'));
        }
        expect(nameGroup?.textContent).toContain(t(lang, 'profile.field.name'));
        expect(nameGroup?.textContent).toContain('ANANYA MONDAL');
        expect(nameGroup?.textContent).toContain(t(lang, 'profile.hint.name'));
        expect(birthGroup?.textContent).toContain(t(lang, 'profile.field.dateOfBirth'));
        if (lang === 'en') expect(birthGroup?.textContent).toContain('14 August 2003');
        for (const group of groups) expect(group.querySelectorAll('input'), at).toHaveLength(0);
        const h3 = personal.querySelectorAll('h3');
        expect(h3, at).toHaveLength(1);
        expect(h3[0]?.textContent).toBe(t(lang, 'profile.accountDetails'));
        expectNoOldLayout(personal, at);
        cleanup();

        // Address: West Bengal and the answer No.
        const address = render(addressOf(profile, lang)).container;
        await settleAll();
        fireEvent.click(
          el(address, 'input[name="communicationSame"][value="no"]', HTMLInputElement),
        );
        await settleAll();
        const fields = ['line', 'stateCode', 'districtCode', 'policeStationCode'];
        const tail = ['postOffice', 'pinCode', 'railwayStation'];
        expect([...names(address)].sort(), at).toStrictEqual(
          [
            ...[...fields, ...tail].map((field) => `permanent.${field}`),
            'confirmPermanentStateCode',
            'communicationSame',
            ...[...fields, ...tail].map((field) => `communication.${field}`),
          ].sort(),
        );
        expectTexts(address, lang, [...ADDRESS_KEYS, 'profile.save', ...EVERY_FORM], at);
        expect(control(address, 'permanent-pinCode').getAttribute('inputmode')).toBe('numeric');
        expect(spanOf(control(address, 'permanent-line')), at).toBe(3);
        for (const id of ['permanent-postOffice', 'permanent-railwayStation']) {
          expect(spanOf(control(address, id)), `${at} ${id}`).toBe(2);
        }
        for (const id of [
          'permanent-stateCode',
          'confirmPermanentStateCode',
          'permanent-districtCode',
          'permanent-policeStationCode',
          'permanent-pinCode',
        ]) {
          expect(spanOf(control(address, id)), `${at} ${id}`).toBe(1);
        }
        expect(spanOf(control(address, 'communication-line')), at).toBe(3);
        expectNoOldLayout(address, at);
        // Another state: the 2 names in place of the 2 codes.
        fireEvent.change(control(address, 'permanent-stateCode'), { target: { value: 'IN-AS' } });
        await settleAll();
        const after = names(address);
        expect(after.has('permanent.districtName'), at).toBe(true);
        expect(after.has('permanent.policeStationName'), at).toBe(true);
        expect(after.has('permanent.districtCode'), at).toBe(false);
        expect(after.has('permanent.policeStationCode'), at).toBe(false);
        for (const id of ['permanent-districtName', 'permanent-policeStationName']) {
          expect(spanOf(control(address, id)), `${at} ${id}`).toBe(2);
        }
        cleanup();

        // Education with 2 items.
        const education = render(educationOf(profile, lang)).container;
        const itemNames = ['level', 'board', 'year', 'rollNumber', 'marks', 'grade'];
        expect([...names(education)].sort(), at).toStrictEqual(
          [0, 1].flatMap((n) => itemNames.map((field) => `items.${String(n)}.${field}`)).sort(),
        );
        expectTexts(education, lang, [...EDUCATION_KEYS, 'profile.save', ...EVERY_FORM], at);
        for (const n of [1, 2]) {
          expect(education.textContent).toContain(
            t(lang, 'profile.education.item', { n: formatNumber(n, lang) }),
          );
        }
        expect((control(education, 'items-0-grade') as HTMLInputElement).maxLength).toBe(10);
        expect(control(education, 'items-0-year').getAttribute('inputmode')).toBe('numeric');
        expect(control(education, 'items-0-marks').getAttribute('inputmode')).toBe('decimal');
        expect(spanOf(control(education, 'items-0-board')), at).toBe(2);
        for (const field of ['level', 'year', 'rollNumber', 'marks', 'grade']) {
          expect(spanOf(control(education, `items-0-${field}`)), `${at} ${field}`).toBe(1);
          expect(spanOf(control(education, `items-1-${field}`)), `${at} ${field}`).toBe(1);
        }
        expectNoOldLayout(education, at);
        cleanup();

        // Languages.
        const languages = render(languagesOf(profile, lang)).container;
        expect([...names(languages)].sort(), at).toStrictEqual([
          'ability-bengali',
          'ability-nepali',
        ]);
        expectTexts(languages, lang, [...LANGUAGES_KEYS, 'profile.save', ...EVERY_FORM], at);
        for (const group of languages.querySelectorAll('fieldset')) {
          expect(spanOf(group), at).toBe(1);
        }
        expectNoOldLayout(languages, at);
        cleanup();

        // Aadhaar.
        const aadhaar = render(aadhaarOf(profile, lang)).container;
        expect([...names(aadhaar)], at).toStrictEqual(['aadhaar']);
        expectTexts(aadhaar, lang, [...AADHAAR_KEYS, 'profile.save', ...EVERY_FORM], at);
        const field = control(aadhaar, 'aadhaar');
        expect(field.getAttribute('inputmode')).toBe('numeric');
        expect(field.getAttribute('autocomplete')).toBe('off');
        expect(field.value).toBe('');
        expect(field.getAttribute('aria-describedby')).toBe('aadhaar-hint');
        expect(spanOf(field), at).toBe(1);
        expectNoOldLayout(aadhaar, at);
        cleanup();

        // The removal of the Aadhaar number.
        const removal = render(aadhaarOf(profile, lang, true)).container;
        expect(names(removal).size, at).toBe(0);
        expectTexts(removal, lang, [...REMOVE_KEYS, ...EVERY_FORM], at);
        expectNoOldLayout(removal, at);
        cleanup();
      }
    }
  });

  it('TC-R1-78-25 (form) the anchor targets of the forms', async () => {
    const cases: readonly {
      make: (lang: Lang) => ReactElement;
      anchor: string;
      saved: string;
      fill?: (root: HTMLElement) => void;
    }[] = [
      { make: (lang) => personalOf(FULL, lang), anchor: 'personal', saved: 'personal' },
      {
        make: (lang) => addressOf(FULL, lang),
        anchor: 'address',
        saved: 'address',
        fill: (root) => {
          fireEvent.change(control(root, 'confirmPermanentStateCode'), {
            target: { value: 'IN-WB' },
          });
        },
      },
      { make: (lang) => educationOf(FULL, lang), anchor: 'education', saved: 'education' },
      { make: (lang) => languagesOf(FULL, lang), anchor: 'languages', saved: 'languages' },
      {
        make: (lang) => aadhaarOf(FULL, lang),
        anchor: 'personal',
        saved: 'aadhaar',
        fill: (root) => {
          fireEvent.change(control(root, 'aadhaar'), { target: { value: '234123412346' } });
        },
      },
      { make: (lang) => aadhaarOf(FULL, lang, true), anchor: 'personal', saved: 'aadhaarRemoved' },
    ];
    for (const lang of LANGS) {
      const base = lang === 'bn' ? '/bn/profile' : '/profile';
      for (const item of cases) {
        const at = `${lang} ${item.saved}`;
        router.push.mockReset();
        router.refresh.mockReset();
        api.saveSection.mockReset();
        api.saveSection.mockResolvedValue({ status: 'saved' });
        const root = render(item.make(lang)).container;
        await settleAll();
        const cancel = [...root.querySelectorAll('a')].find(
          (link) => link.textContent === t(lang, 'profile.cancel'),
        );
        expect(cancel?.getAttribute('href'), at).toBe(`${base}#${item.anchor}`);
        item.fill?.(root);
        submit(root);
        await settleAll();
        expect(api.saveSection, at).toHaveBeenCalledTimes(1);
        expect(router.push, at).toHaveBeenCalledTimes(1);
        expect(router.push, at).toHaveBeenCalledWith(`${base}?saved=${item.saved}#${item.anchor}`);
        expect(router.refresh, at).toHaveBeenCalledTimes(1);
        cleanup();
      }
    }
  });

  it('TC-R1-78-27 the errors of each form show in the grid cell of their field', async () => {
    const linked = (root: HTMLElement, id: string, describer: Element): void => {
      const field = control(root, id);
      const error = el(root, `#${id}-error`, HTMLElement);
      expect(cellOf(field)?.contains(error), id).toBe(true);
      expect(describer.getAttribute('aria-describedby')?.split(' '), id).toContain(`${id}-error`);
      expect(field.getAttribute('aria-invalid'), id).toBe('true');
    };

    // (a) The address: 2 errors of the browser check.
    const address = render(addressOf(FULL, 'en')).container;
    await settleAll();
    fireEvent.change(control(address, 'permanent-pinCode'), { target: { value: '71330' } });
    fireEvent.change(control(address, 'confirmPermanentStateCode'), { target: { value: 'IN-WB' } });
    fireEvent.change(control(address, 'permanent-policeStationCode'), { target: { value: '' } });
    submit(address);
    await settleAll();
    expect(api.saveSection).not.toHaveBeenCalled();
    for (const id of ['permanent-pinCode', 'permanent-policeStationCode']) {
      linked(address, id, control(address, id));
    }
    const links = [...address.querySelectorAll('.rb-errsum a')];
    expect(links.map((link) => link.getAttribute('href'))).toStrictEqual([
      '#permanent-policeStationCode',
      '#permanent-pinCode',
    ]);
    cleanup();

    // (b) The education: an error of the API.
    api.saveSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [{ path: 'items.1.marks', code: 'required' }],
    });
    const education = render(educationOf(FULL, 'en')).container;
    submit(education);
    await settleAll();
    expect(el(education, '#items-1-marks-error', HTMLElement).textContent).toBe(
      'Enter the percentage of marks or the grade',
    );
    linked(education, 'items-1-marks', control(education, 'items-1-marks'));
    expect(education.querySelectorAll('.rb-errsum a')).toHaveLength(1);
    expect(education.querySelector('#items-0-marks-error')).toBeNull();
    cleanup();

    // (c) The languages: the error of a radio group.
    api.saveSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [{ path: 'items.0.ability', code: 'required' }],
    });
    const languages = render(languagesOf(FULL, 'en')).container;
    submit(languages);
    await settleAll();
    const error = el(languages, '#ability-bengali-error', HTMLElement);
    expect(error.textContent).toBe(t('en', 'profile.error.ability.required'));
    const group = control(languages, 'ability-bengali').closest('fieldset');
    if (group === null) throw new Error('no fieldset');
    expect(group.querySelector('legend')?.textContent).toContain('Bengali');
    expect(cellOf(group)?.contains(error)).toBe(true);
    expect(group.getAttribute('aria-describedby')?.split(' ')).toContain('ability-bengali-error');
    expect(control(languages, 'ability-bengali').getAttribute('aria-invalid')).toBe('true');
  });

  it('TC-R1-78-50 (forms) the forms make no console call', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    const cases: readonly {
      make: (lang: Lang) => ReactElement;
      wrong: (root: HTMLElement) => void;
      right: (root: HTMLElement) => void;
    }[] = [
      {
        make: (lang) => personalOf(FULL, lang),
        wrong: (root) => {
          fireEvent.change(control(root, 'fatherName'), { target: { value: '' } });
        },
        right: (root) => {
          fireEvent.change(control(root, 'fatherName'), { target: { value: 'SUBRATA MONDAL' } });
        },
      },
      {
        make: (lang) => addressOf(FULL, lang),
        wrong: (root) => {
          fireEvent.change(control(root, 'permanent-pinCode'), { target: { value: '1' } });
        },
        right: (root) => {
          fireEvent.change(control(root, 'permanent-pinCode'), { target: { value: '713303' } });
          fireEvent.change(control(root, 'confirmPermanentStateCode'), {
            target: { value: 'IN-WB' },
          });
        },
      },
      {
        make: (lang) => educationOf(FULL, lang),
        wrong: (root) => {
          fireEvent.change(control(root, 'items-0-marks'), { target: { value: '100.01' } });
        },
        right: (root) => {
          fireEvent.change(control(root, 'items-0-marks'), { target: { value: '78.25' } });
        },
      },
      {
        make: (lang) => languagesOf(FULL, lang),
        wrong: () => {
          api.saveSection.mockResolvedValueOnce({
            status: 'invalid',
            fields: [{ path: 'items.0.ability', code: 'required' }],
          });
        },
        right: () => undefined,
      },
      {
        make: (lang) => aadhaarOf(FULL, lang),
        wrong: (root) => {
          fireEvent.change(control(root, 'aadhaar'), { target: { value: '123' } });
        },
        right: (root) => {
          fireEvent.change(control(root, 'aadhaar'), { target: { value: '234123412346' } });
        },
      },
    ];
    for (const lang of LANGS) {
      for (const item of cases) {
        api.saveSection.mockReset();
        api.saveSection.mockResolvedValue({ status: 'saved' });
        const root = render(item.make(lang)).container;
        await settleAll();
        item.wrong(root);
        submit(root);
        await settleAll();
        expect(root.querySelectorAll('.rb-errsum').length).toBe(1);
        item.right(root);
        submit(root);
        await settleAll();
        cleanup();
      }
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
