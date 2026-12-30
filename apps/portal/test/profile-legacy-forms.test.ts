// @vitest-environment jsdom
// The legacy fields of the profile edit forms (R1-61 Task 10): the body of the personal form, the
// marks text, the conditional fields, the state confirmation and the marks and grade of the
// education form. The router and the calls to C are replaced; the forms run in React.
import { t } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => ({ saveSection: vi.fn(), loadMasters: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client', () => ({
  saveSection: api.saveSection,
  loadMasters: api.loadMasters,
}));

const { personalBodyOf } = await import('../components/profile/personalBody.js');
const { marksOf } = await import('../components/profile/marks.js');
const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { AddressForm } = await import('../components/profile/AddressForm.js');
const { EducationForm } = await import('../components/profile/EducationForm.js');

const STATES = [
  { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ' },
  { code: 'IN-JH', nameEn: 'Jharkhand', nameBn: 'ঝাড়খণ্ড' },
];

const PERSONAL = {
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
};

function formData(values: Readonly<Record<string, string>>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const BASE = {
  fatherName: 'Subrata Mondal',
  motherName: 'Mita Mondal',
  gender: 'female',
  category: 'SC',
};

function settle(): Promise<void> {
  return act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function select(root: HTMLElement, id: string): HTMLSelectElement {
  const found = root.querySelector(`#${id}`);
  if (!(found instanceof HTMLSelectElement)) throw new Error(`no select #${id}`);
  return found;
}

function input(root: HTMLElement, id: string): HTMLInputElement {
  const found = root.querySelector(`#${id}`);
  if (!(found instanceof HTMLInputElement)) throw new Error(`no input #${id}`);
  return found;
}

function fieldIds(root: HTMLElement): string[] {
  return [...root.querySelectorAll('input[id], select[id]')].map((field) => field.id);
}

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  api.saveSection.mockReset();
  api.loadMasters.mockReset();
  api.loadMasters.mockResolvedValue(STATES);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('personalBodyOf', () => {
  it('TC-R1-61-86 the hidden values are not sent', () => {
    const unmarried = personalBodyOf(
      formData({ ...BASE, maritalStatus: 'unmarried', husbandName: 'Rahul Das' }),
      5,
    );
    expect(unmarried.husbandName).toBeNull();
    expect(unmarried.maritalStatus).toBe('unmarried');

    const hinduism = personalBodyOf(
      formData({
        ...BASE,
        maritalStatus: 'unmarried',
        religion: 'hinduism',
        religionOther: 'Sarna',
      }),
      5,
    );
    expect(hinduism.religion).toBe('hinduism');
    expect(hinduism.religionOther).toBeNull();

    const married = personalBodyOf(
      formData({
        ...BASE,
        maritalStatus: 'married',
        husbandName: 'Rahul Das',
        religion: 'other',
        religionOther: 'Sarna',
      }),
      5,
    );
    expect(married).toStrictEqual({
      version: 5,
      fatherName: 'Subrata Mondal',
      motherName: 'Mita Mondal',
      gender: 'female',
      category: 'SC',
      maritalStatus: 'married',
      husbandName: 'Rahul Das',
      religion: 'other',
      religionOther: 'Sarna',
      community: null,
      obcCommunity: null,
    });
  });

  it('R1-141 the body has always the community null: the form does not ask it', () => {
    // A community that was saved before R1-141 is cleared by the next save: the candidate cannot
    // see it, so it must not cause the refusal community_category.
    expect(personalBodyOf(formData({ ...BASE, community: 'rajbansi' }), 5).community).toBeNull();
  });

  it('R1-61 P17 an empty text of an optional field is null', () => {
    const body = personalBodyOf(
      formData({
        ...BASE,
        maritalStatus: '',
        husbandName: '',
        religion: '',
        religionOther: '',
      }),
      2,
    );
    expect(body).toStrictEqual({
      version: 2,
      ...BASE,
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    });
    // A married status with an empty name: null (the name is optional).
    expect(
      personalBodyOf(formData({ ...BASE, maritalStatus: 'married', husbandName: '' }), 2)
        .husbandName,
    ).toBeNull();
    // An other religion with an empty text: null (the rule then gives required).
    expect(
      personalBodyOf(formData({ ...BASE, religion: 'other', religionOther: '' }), 2).religionOther,
    ).toBeNull();
  });
});

describe('marksOf', () => {
  it('R1-61 P18 the marks text', () => {
    expect(marksOf('')).toBeNull();
    expect(marksOf('78.25')).toBe(78.25);
    expect(marksOf('100.01')).toBe(100.01);
    expect(marksOf('60')).toBe(60);
    expect(marksOf('abc')).toBe('invalid');
    expect(marksOf('1e2')).toBe('invalid');
    expect(marksOf('-1')).toBe('invalid');
    expect(marksOf('1000')).toBe('invalid');
    expect(marksOf('.5')).toBe('invalid');
  });
});

// R1-93: the locked state of permanent residence (the form then has no state select).
const WB = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };

describe('the personal form', () => {
  it('R1-61 P17 the order of the fields; the husband and the other religion show only when chosen', () => {
    const { container } = render(
      createElement(PersonalForm, {
        lang: 'en',
        version: 5,
        personal: PERSONAL,
        permanentState: WB,
      }),
    );
    // R1-152: the name and the date of birth are fields until the first submitted application.
    expect(fieldIds(container)).toStrictEqual([
      'name',
      'dateOfBirth-day',
      'dateOfBirth-month',
      'dateOfBirth-year',
      'fatherName',
      'motherName',
      'gender',
      'category',
      'obcCommunity',
      'maritalStatus',
      'religion',
    ]);
    const marital = select(container, 'maritalStatus');
    expect(marital.required).toBe(true);
    expect([...marital.options].map((option) => option.value)).toStrictEqual([
      '',
      'unmarried',
      'married',
    ]);
    const religion = select(container, 'religion');
    expect(religion.required).toBe(false);
    expect([...religion.options].map((option) => option.text)).toStrictEqual([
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
    // R1-141: the drive asks the community in its form, the profile does not.
    expect(container.querySelector('#community')).toBeNull();

    fireEvent.change(marital, { target: { value: 'married' } });
    fireEvent.change(religion, { target: { value: 'other' } });
    expect(fieldIds(container)).toStrictEqual([
      'name',
      'dateOfBirth-day',
      'dateOfBirth-month',
      'dateOfBirth-year',
      'fatherName',
      'motherName',
      'gender',
      'category',
      'obcCommunity',
      'maritalStatus',
      'husbandName',
      'religion',
      'religionOther',
    ]);
    const husband = input(container, 'husbandName');
    expect(husband.maxLength).toBe(45);
    expect(husband.required).toBe(false);
    const other = input(container, 'religionOther');
    expect(other.maxLength).toBe(30);
    expect(other.required).toBe(true);
    expect(container.querySelector('label[for="husbandName"]')?.textContent).toContain(
      "Husband's name in full",
    );

    fireEvent.change(marital, { target: { value: 'unmarried' } });
    fireEvent.change(religion, { target: { value: 'islam' } });
    expect(container.querySelector('#husbandName')).toBeNull();
    expect(container.querySelector('#religionOther')).toBeNull();
  });

  it('R1-61 P17 the stored values show; the religion options of bn have lang en', () => {
    const { container } = render(
      createElement(PersonalForm, {
        lang: 'bn',
        version: 5,
        personal: {
          ...PERSONAL,
          category: 'SC',
          maritalStatus: 'married',
          husbandName: 'RAHUL DAS',
          religion: 'other',
          religionOther: 'Sarna',
          community: 'rajbansi',
          obcCommunity: null,
        },
        // R1-152: the name is a value (not a field) after the first submitted application.
        applications: {
          submitted: [{ name: 'Test Drive 2026', applicationNo: 'ER26000005' }],
          inProgress: [],
        },
      }),
    );
    expect(select(container, 'maritalStatus').value).toBe('married');
    expect(input(container, 'husbandName').value).toBe('RAHUL DAS');
    expect(select(container, 'religion').value).toBe('other');
    expect(input(container, 'religionOther').value).toBe('Sarna');
    const options = [...select(container, 'religion').options].slice(1);
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) expect(option.getAttribute('lang')).toBe('en');
    for (const option of [...select(container, 'maritalStatus').options]) {
      expect(option.hasAttribute('lang')).toBe(false);
    }
    // The name hint under the name of the account.
    expect(container.textContent).toContain(t('bn', 'profile.hint.name'));
    // A space separates the name from its hint (R1-61 final review).
    expect(container.textContent).toContain(` ${t('bn', 'profile.hint.name')}`);
  });

  it('R1-141 a stored Rajbansi does not stop a save with OBC', async () => {
    api.saveSection.mockResolvedValueOnce({ status: 'saved' });
    const { container } = render(
      createElement(PersonalForm, {
        lang: 'en',
        version: 5,
        personal: {
          ...PERSONAL,
          category: 'OBC',
          maritalStatus: 'unmarried',
          community: 'rajbansi',
          obcCommunity: 'kurmi',
        },
        permanentState: WB,
      }),
    );
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await settle();
    expect(api.saveSection).toHaveBeenCalledWith(
      'personal',
      expect.objectContaining({ category: 'OBC', community: null }),
    );
  });

  it('TC-R1-61-86 the body of the request has no hidden value', async () => {
    api.saveSection.mockResolvedValueOnce({ status: 'saved' });
    const { container } = render(
      createElement(PersonalForm, {
        lang: 'en',
        version: 5,
        personal: { ...PERSONAL, maritalStatus: 'married', husbandName: 'RAHUL DAS' },
        permanentState: WB,
      }),
    );
    // The name was in the form; the candidate then selects Unmarried.
    fireEvent.change(select(container, 'maritalStatus'), { target: { value: 'unmarried' } });
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await settle();
    expect(api.saveSection).toHaveBeenCalledWith('personal', {
      version: 5,
      name: PERSONAL.name,
      dateOfBirth: PERSONAL.dateOfBirth,
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'OBC',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: 'kurmi',
    });
  });
});

describe('the address form', () => {
  it('R1-61 P6 the state confirmation: after the state, same list, opens empty, cleared by a change', async () => {
    const { container } = render(
      createElement(AddressForm, { lang: 'en', version: 5, address: null }),
    );
    await settle();
    const ids = fieldIds(container);
    expect(ids.indexOf('confirmPermanentStateCode')).toBe(ids.indexOf('permanent-stateCode') + 1);
    const state = select(container, 'permanent-stateCode');
    const confirm = select(container, 'confirmPermanentStateCode');
    expect(confirm.required).toBe(true);
    expect(
      container.querySelector('label[for="confirmPermanentStateCode"]')?.textContent,
    ).toContain('Confirm state of permanent residence');
    expect([...confirm.options].map((option) => option.value)).toStrictEqual(
      [...state.options].map((option) => option.value),
    );
    expect(confirm.value).toBe('');

    fireEvent.change(confirm, { target: { value: 'IN-JH' } });
    expect(select(container, 'confirmPermanentStateCode').value).toBe('IN-JH');
    fireEvent.change(state, { target: { value: 'IN-JH' } });
    await settle();
    expect(select(container, 'confirmPermanentStateCode').value).toBe('');
  });

  it('R1-61 P6 a missing confirmation shows its error, linked to the select, and no request', async () => {
    const { container } = render(
      createElement(AddressForm, { lang: 'en', version: 5, address: null }),
    );
    await settle();
    fireEvent.change(select(container, 'permanent-stateCode'), { target: { value: 'IN-JH' } });
    await settle();
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await settle();
    expect(api.saveSection).not.toHaveBeenCalled();
    const confirm = select(container, 'confirmPermanentStateCode');
    expect(confirm.getAttribute('aria-describedby')).toBe('confirmPermanentStateCode-error');
    expect(container.querySelector('#confirmPermanentStateCode-error')?.textContent).toBe(
      t('en', 'profile.error.confirmPermanentStateCode.required'),
    );
  });
});

describe('the education form', () => {
  const ITEMS = [
    {
      level: 'madhyamik' as const,
      board: 'WBBSE',
      year: 2019,
      rollNumber: null,
      marks: null,
      grade: null,
    },
  ];

  it('R1-61 P18 marks and grade come after the roll number', () => {
    const { container } = render(
      createElement(EducationForm, { lang: 'en', version: 5, items: ITEMS }),
    );
    expect(fieldIds(container)).toStrictEqual([
      'items-0-level',
      'items-0-board',
      'items-0-year',
      'items-0-rollNumber',
      'items-0-marks',
      'items-0-grade',
    ]);
    expect(input(container, 'items-0-marks').inputMode).toBe('decimal');
    expect(input(container, 'items-0-grade').maxLength).toBe(10);
    expect(container.querySelector('label[for="items-0-marks"]')?.textContent).toContain(
      'Percentage of marks',
    );
  });

  it('R1-61 P18 a marks text that is not a number shows the range text and sends no request', async () => {
    const { container } = render(
      createElement(EducationForm, { lang: 'en', version: 5, items: ITEMS }),
    );
    fireEvent.change(input(container, 'items-0-marks'), { target: { value: '1e2' } });
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await settle();
    expect(api.saveSection).not.toHaveBeenCalled();
    expect(container.querySelector('#items-0-marks-error')?.textContent).toBe(
      t('en', 'profile.error.marks.marks_out_of_range'),
    );
    expect(container.querySelectorAll('.rb-errsum a')).toHaveLength(1);
  });

  it('R1-61 P18 the body has the marks as a number and the grade as text', async () => {
    api.saveSection.mockResolvedValueOnce({ status: 'saved' });
    const { container } = render(
      createElement(EducationForm, { lang: 'en', version: 5, items: ITEMS }),
    );
    fireEvent.change(input(container, 'items-0-marks'), { target: { value: '78.25' } });
    fireEvent.change(input(container, 'items-0-grade'), { target: { value: 'A+' } });
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await settle();
    expect(api.saveSection).toHaveBeenCalledWith('education', {
      version: 5,
      items: [
        {
          level: 'madhyamik',
          board: 'WBBSE',
          year: 2019,
          rollNumber: null,
          marks: 78.25,
          grade: 'A+',
        },
      ],
    });
  });
});
