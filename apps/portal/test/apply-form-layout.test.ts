// @vitest-environment jsdom
// The form of a step in layout A (R1-59): the 2 groups of the step card, the span of each field
// from its type (not from its field ID), the new field types of the drive files v2, and no
// candidate value in a log. saveDraftSection and next/navigation are mocks.
import type { DraftView, FormModel } from '@prb/application/form';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, driveFile, driveItem } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => router,
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startDraft: vi.fn(),
  saveDraftSection: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { SectionForm } = await import('../components/apply/SectionForm.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { StartPanel } = await import('../components/apply/StartPanel.js');
const { spanOf } = await import('../components/apply/span.js');

const CODE = 'wbp_cons_2024';
const saveDraftSection = vi.mocked(client.saveDraftSection);

type Field = FormModel['fields'][number];
const L = (en: string): { en: string; bn: string } => ({ en, bn: `বাংলা ${en}` });

function showForm(view: DraftView, sectionId: string, step = 1, total = 5) {
  return render(
    createElement(
      ApplyLive,
      null,
      createElement(SectionForm, { lang: 'en', view, sectionId, step, total }),
    ),
  );
}

/** For each item of each field grid: [field ID, class]. */
function spans(container: HTMLElement): [string, string][] {
  return [...container.querySelectorAll('.rb-fieldgrid > *')].map((item) => {
    const profile = item.querySelector('.rb-rofield');
    const control = item.querySelector('input, select');
    const id =
      profile !== null
        ? (profile.parentElement?.id ?? '')
        : (control?.getAttribute('name') ?? control?.id ?? '').replace(/-day$/, '');
    return [id, item.className];
  });
}

function checkClasses(container: HTMLElement): void {
  for (const item of container.querySelectorAll('.rb-fieldgrid > *')) {
    expect(item.classList).toHaveLength(1);
    expect(item.className).toMatch(/^rb-span-[123]$/);
  }
  expect(container.querySelector('[style]')).toBeNull();
}

/** A view of the drive with all fields of the section visible. */
function allVisible(view: DraftView): DraftView {
  return { ...view, visibleFields: view.form.fields.map((field) => field.id) };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('no fetch in this test'))),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the step card of a section', () => {
  it('TC-R1-59-23 grouping in the composition', async () => {
    const form: FormModel = {
      sections: [
        { id: 's1', title: L('Step one') },
        { id: 's2', title: L('Step two') },
      ],
      fields: [
        { id: 'a', section: 's1', type: 'text', maxLength: 30, required: true, label: L('Aa') },
        { id: 'b', section: 's1', type: 'yes_no', required: true, label: L('Bb') },
        { id: 'c', section: 's1', type: 'date', required: true, label: L('Cc') },
        {
          id: 'd',
          section: 's1',
          type: 'text',
          maxLength: 30,
          required: false,
          label: L('Dd'),
          showIf: { op: 'is_true', field: 'b' },
        },
        { id: 'e', section: 's2', type: 'text', maxLength: 30, required: false, label: L('Ee') },
      ] as Field[],
      crossFieldRules: [],
    };
    const view = draftView(CODE, {
      form,
      values: { a: 'XYZ', c: '1990-01-31' },
      fromProfile: ['a', 'c'],
      visibleFields: ['a', 'b', 'c', 'e'],
      sections: [
        { id: 's1', state: 'not_started' },
        { id: 's2', state: 'not_started' },
      ],
    });
    const { container } = showForm(view, 's1', 1, 4);
    expect([...container.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'From your profile',
      'For this advertisement',
    ]);
    const grids = [...container.querySelectorAll('.rb-fieldgrid')];
    expect(grids).toHaveLength(2);
    expect(spans(grids[0] as HTMLElement).map(([id]) => id)).toEqual(['a', 'c']);
    expect(grids[0]?.querySelectorAll('.rb-rofield')).toHaveLength(2);
    expect(spans(grids[1] as HTMLElement).map(([id]) => id)).toEqual(['b']);
    expect(container.querySelector('#d, [name="d"], #e, [name="e"]')).toBeNull();
    for (const id of ['a', 'c']) {
      expect(container.querySelector(`#${id}`)?.querySelector('[name]')).toBeNull();
    }
    expect(container.querySelectorAll('input[name="b"]')).toHaveLength(2);
    const body = container.querySelector('.rb-stepcard-body');
    expect(body).not.toBeNull();
    expect(body?.querySelector('.rb-errsum')).toBeNull();

    const formElement = container.querySelector('form');
    if (formElement === null) throw new Error('no form');
    fireEvent.submit(formElement);
    await waitFor(() => {
      expect(body?.querySelector('.rb-errsum')).not.toBeNull();
    });
    const summary = body?.querySelector('.rb-errsum');
    const heading = body?.querySelector('.rb-grouphead');
    expect(
      summary !== null &&
        summary !== undefined &&
        heading !== null &&
        heading !== undefined &&
        (summary.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
  });

  it('TC-R1-59-24 span of each v1 field from its type', () => {
    const base = allVisible(draftView(CODE, { fromProfile: [] }));
    // (a)
    let page = showForm(base, 'service', 2);
    const a = spans(page.container);
    expect(a).toEqual([
      ['service_group', 'rb-span-2'],
      ['service_years', 'rb-span-1'],
      ['service_months', 'rb-span-1'],
      ['service_days', 'rb-span-1'],
      ['nco', 'rb-span-1'],
      ['msp', 'rb-span-1'],
      ['msp_from', 'rb-span-1'],
      ['msp_to', 'rb-span-1'],
    ]);
    checkClasses(page.container);
    // TC-R1-59-27: a radio list of span 2 lays out its choices in rows, not 1 per line.
    const group = page.container
      .querySelector('input[name="service_group"]')
      ?.closest('.rb-choices');
    expect(group?.classList.contains('rb-choices-inline')).toBe(true);
    cleanup();

    // (b)
    page = showForm(
      allVisible(draftView(CODE, { fromProfile: [], values: { gender: 'T' } })),
      'personal',
      1,
    );
    expect(spans(page.container)).toEqual([
      ['birth_date', 'rb-span-1'],
      ['gender', 'rb-span-1'],
      ['tg_declaration', 'rb-span-1'],
      ['category', 'rb-span-2'],
      ['domicile_state', 'rb-span-1'],
      ['ews', 'rb-span-1'],
    ]);
    checkClasses(page.container);
    cleanup();

    // (c) a span key of the configuration is not read. The check of @prb/rules refuses a form
    // with this key, so the test gives the fields to spanOf directly.
    for (const field of base.form.fields.filter((item) => item.section === 'service')) {
      const extra = field.id === 'service_years' ? 3 : field.id === 'service_group' ? 1 : undefined;
      const withSpan = (extra === undefined ? field : { ...field, span: extra }) as Field;
      const expected = a.find(([id]) => id === field.id)?.[1];
      expect(`rb-span-${String(spanOf(withSpan, base))}`, field.id).toBe(expected);
    }

    // The normal view of P1: the 5 profile values; a profile value has the span of a select.
    page = showForm(draftView(CODE), 'personal', 1);
    const profile = spans(page.container);
    expect(profile.find(([id]) => id === 'category')).toEqual(['category', 'rb-span-1']);
    checkClasses(page.container);
  });

  it('TC-R1-59-25 new field types of v2 render with no new layout code', () => {
    const options = (n: number) =>
      Array.from({ length: n }, (_, index) => ({
        code: `o${String(index)}`,
        label: L(`Option ${String(index)}`),
      }));
    const form = structuredClone(driveFile(CODE).rules.form);
    form.sections.push({ id: 'other', title: L('Other details') });
    const added = [
      { id: 'gov_employed', type: 'yes_no' },
      { id: 'gov_org', type: 'text', maxLength: 200 },
      { id: 'nco_reg', type: 'text', maxLength: 30 },
      { id: 't60', type: 'text', maxLength: 60 },
      { id: 't61', type: 'text', maxLength: 61 },
      { id: 'msp_area', type: 'pick_list', options: options(12) },
      { id: 'p4', type: 'pick_list', options: options(4) },
      { id: 'p6', type: 'pick_list', options: options(6) },
      { id: 'p7', type: 'pick_list', options: options(7) },
    ].map((field) => ({
      ...field,
      section: 'other',
      required: true,
      label: L(`Label ${field.id}`),
    })) as Field[];
    form.fields.push(...added);
    const view = allVisible(draftView(CODE, { form, fromProfile: [] }));
    const { container } = showForm(view, 'other', 4, 6);
    expect(spans(container)).toEqual([
      ['gov_employed', 'rb-span-1'],
      ['gov_org', 'rb-span-2'],
      ['nco_reg', 'rb-span-1'],
      ['t60', 'rb-span-1'],
      ['t61', 'rb-span-2'],
      ['msp_area', 'rb-span-1'],
      ['p4', 'rb-span-1'],
      ['p6', 'rb-span-2'],
      ['p7', 'rb-span-1'],
    ]);
    checkClasses(container);
    expect(container.querySelector('select[name="msp_area"]')).not.toBeNull();
    expect(container.querySelector('select[name="p7"]')).not.toBeNull();
    expect(container.querySelectorAll('input[type="radio"][name="p4"]')).toHaveLength(4);
    expect(container.querySelectorAll('input[type="radio"][name="p6"]')).toHaveLength(6);
    // TC-R1-59-27: radios of span 2 (more than 4) are inline; radios of span 1 stay 1 per line.
    const choices = (name: string) =>
      container.querySelector(`input[name="${name}"]`)?.closest('.rb-choices');
    expect(choices('p6')?.classList.contains('rb-choices-inline')).toBe(true);
    expect(choices('p4')?.classList.contains('rb-choices-inline')).toBe(false);
    for (const [id, max] of [
      ['gov_org', '200'],
      ['nco_reg', '30'],
      ['t60', '60'],
      ['t61', '61'],
    ] as const) {
      const input = container.querySelector(`input[name="${id}"]`);
      expect(input?.getAttribute('maxlength'), id).toBe(max);
      const label = container.querySelector(`label[for="${input?.id ?? ''}"]`);
      expect(label?.textContent, id).toContain(`Label ${id}`);
    }
  });

  it('TC-R1-59-50 (render) no candidate value in a log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const view = draftView(CODE);
    render(createElement(ApplyScreen, { lang: 'en', view, sectionParam: undefined }));
    cleanup();
    render(createElement(StartPanel, { lang: 'en', item: driveItem() }));
    cleanup();

    // Errors: the section "Service" with no answer.
    const errors = showForm(view, 'service', 2);
    const errorForm = errors.container.querySelector('form');
    if (errorForm === null) throw new Error('no form');
    fireEvent.submit(errorForm);
    await waitFor(() => {
      expect(errors.container.querySelector('.rb-errsum')).not.toBeNull();
    });
    cleanup();

    // No error: the section "Personal details" of P1 has only profile values.
    saveDraftSection.mockResolvedValue({ status: 'saved', view: { ...view, version: 2 } });
    const saved = showForm(view, 'personal', 1);
    const savedForm = saved.container.querySelector('form');
    if (savedForm === null) throw new Error('no form');
    fireEvent.submit(savedForm);
    await waitFor(() => {
      expect(saveDraftSection).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(router.push).toHaveBeenCalled();
    });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
