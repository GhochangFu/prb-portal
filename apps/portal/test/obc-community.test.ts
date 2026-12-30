// @vitest-environment jsdom
// R1-142 (owner decision of 2026-12-28): the OBC community in the profile form, the warning for
// submitted applications, and the community beside the category in the application form. The test
// data is invented.
import type { DraftView, FormModel } from '@prb/application/form';
import { OBC_COMMUNITIES } from '@prb/profile/rules';
import { t } from '@prb/ui';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftView, P1_FORM } from './apply-fixtures.js';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { personalBodyOf } = await import('../components/profile/personalBody.js');
const { profileLineText, readFieldsOf, sectionGroupsOf } =
  await import('../components/apply/display.js');

afterEach(cleanup);

const WB = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };
const PERSONAL = {
  name: 'RIYA MONDAL',
  dateOfBirth: '2001-05-14',
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'UR',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  obcCommunity: null as string | null,
};
const SUBMITTED = [{ name: 'Test Drive 2027', applicationNo: 'WC27000001' }];

function form(
  personal: Partial<typeof PERSONAL> = {},
  submitted: { name: string; applicationNo: string }[] | null = [],
) {
  return render(
    createElement(PersonalForm, {
      lang: 'en',
      version: 3,
      personal: { ...PERSONAL, ...personal },
      permanentState: WB,
      applications: submitted === null ? null : { submitted, inProgress: [] },
    }),
  ).container;
}

function select(container: HTMLElement, id: string): HTMLSelectElement {
  const found = container.querySelector<HTMLSelectElement>(`select#${id}`);
  if (found === null) throw new Error(`no select ${id}`);
  return found;
}

type Field = FormModel['fields'][number];

/** A drive form with the community of the drive at the end of the personal section. */
function withCommunity(obcCommunity: string | null): DraftView {
  const base = draftView('wbp_cons_2024');
  const form = structuredClone(base.form);
  const section = form.fields.find((field) => field.id === 'category')?.section ?? 'personal';
  const community: Field = {
    id: 'drive_community',
    section,
    type: 'pick_list',
    required: true,
    label: { en: 'Community', bn: 'সম্প্রদায়' },
    limitBy: 'category',
    options: [{ code: 'gorkha', label: { en: 'Gorkha', bn: 'গোর্খা' } }],
  };
  form.fields.push(community);
  return {
    ...base,
    form,
    values: { ...P1_FORM, category: 'O' },
    fromProfile: [...new Set([...base.fromProfile, 'category'])],
    profile: {
      ...base.profile,
      personal: { ...base.profile.personal, category: 'OBC', obcCommunity },
    },
  };
}

describe('R1-142 the OBC community in the profile form', () => {
  it('TC-R1-142-10 the list shows only for OBC, is required and has the 66 communities', () => {
    const container = form();
    expect(container.querySelector('#obcCommunity')).toBeNull();
    fireEvent.change(select(container, 'category'), { target: { value: 'OBC' } });
    const list = select(container, 'obcCommunity');
    expect(list.required).toBe(true);
    expect([...list.options].slice(1).map((option) => option.text)).toStrictEqual(
      OBC_COMMUNITIES.map((item) => item.name),
    );
    expect(container.textContent).toContain(t('en', 'profile.hint.obcCommunity'));
    fireEvent.change(select(container, 'category'), { target: { value: 'SC' } });
    expect(container.querySelector('#obcCommunity')).toBeNull();
  });

  it('TC-R1-142-11 the stored community shows; the body has it only for OBC', () => {
    const ews = form({ category: 'EWS' });
    // TC-R1-153-80: the category EWS names the format of its certificate; another one does not.
    expect(ews.textContent).toContain(t('en', 'ews.certificate'));
    fireEvent.change(select(ews, 'category'), { target: { value: 'SC' } });
    expect(ews.textContent).not.toContain('Annexure');
    cleanup();
    const container = form({ category: 'OBC', obcCommunity: 'kurmi' });
    expect(select(container, 'obcCommunity').value).toBe('kurmi');
    const data = new FormData();
    data.set('category', 'OBC');
    data.set('obcCommunity', 'kurmi');
    expect(personalBodyOf(data, 3).obcCommunity).toBe('kurmi');
    data.set('category', 'SC');
    expect(personalBodyOf(data, 3).obcCommunity).toBeNull();
  });

  it('TC-R1-142-12 a change of the category warns about the submitted applications', () => {
    const text = t('en', 'profile.warning.submitted');
    const container = form({}, SUBMITTED);
    expect(container.textContent).not.toContain(text);
    fireEvent.change(select(container, 'category'), { target: { value: 'SC' } });
    expect(container.textContent).toContain(text);
    expect(container.textContent).toContain('Test Drive 2027');
    expect(container.textContent).toContain('WC27000001');
    fireEvent.change(select(container, 'category'), { target: { value: 'UR' } });
    expect(container.textContent).not.toContain(text);
  });

  it('TC-R1-142-13 no submitted application: no warning; a list that did not load: the text only', () => {
    const text = t('en', 'profile.warning.submitted');
    const none = form();
    fireEvent.change(select(none, 'category'), { target: { value: 'SC' } });
    expect(none.textContent).not.toContain(text);
    cleanup();
    const unknown = form({}, null);
    fireEvent.change(select(unknown, 'category'), { target: { value: 'SC' } });
    expect(unknown.textContent).toContain(text);
  });
});

describe('R1-142 the community beside the category in the application form', () => {
  it('TC-R1-142-14 the category line has the OBC community in brackets', () => {
    const view = withCommunity('kurmi');
    const category = view.form.fields.find((field) => field.id === 'category');
    if (category === undefined) throw new Error('no category');
    expect(profileLineText(category, view, 'en')).toMatch(/ \(Kurmi\)$/);
    expect(profileLineText(category, withCommunity(null), 'en')).not.toContain('(');
    // The candidate changed the category of the application in the edit window: no OBC community.
    const edited: DraftView = { ...view, values: { ...view.values, category: 'G' } };
    expect(profileLineText(category, edited, 'en')).not.toContain('Kurmi');
  });

  it('TC-R1-142-15 the category and the community start the questions, side by side', () => {
    const view = withCommunity('kurmi');
    const section = view.form.fields.find((field) => field.id === 'category')?.section;
    const fields = view.form.fields.filter((field) => field.section === section);
    const groups = sectionGroupsOf(fields, view);
    expect(groups.answers.slice(0, 2).map((field) => field.id)).toStrictEqual([
      'category',
      'drive_community',
    ]);
    expect(groups.profile.map((field) => field.id)).not.toContain('category');
  });

  it('TC-R1-142-17 the read views start with the category and the community', () => {
    const ids = readFieldsOf(withCommunity('kurmi')).map((field) => field.id);
    expect(ids.slice(0, 2)).toStrictEqual(['category', 'drive_community']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('TC-R1-142-16 a drive with no community keeps the category in the profile card', () => {
    const view = withCommunity(null);
    const fields = view.form.fields.filter((field) => field.id !== 'drive_community');
    const groups = sectionGroupsOf(fields, { ...view, form: { ...view.form, fields } });
    expect(groups.profile.map((field) => field.id)).toContain('category');
    expect(groups.answers.map((field) => field.id)).not.toContain('category');
  });
});
