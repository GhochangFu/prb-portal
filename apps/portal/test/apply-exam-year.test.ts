// @vitest-environment jsdom
// The exam year of the profile in a step of the application form (R1-152): a read-only value in
// "From your profile", or the level to add with a link to the education section. Never a box.
import type { DraftView } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { P1_FORM, PROFILE_KEYS, draftView } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveDraftSection: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ApplyLive } = await import('../components/apply/ApplyLive.js');
const { SectionForm } = await import('../components/apply/SectionForm.js');
const saveDraftSection = vi.mocked(client.saveDraftSection);

const LANGS: readonly Lang[] = ['en', 'bn'];
const CODE = 'wbp_cons_2024';
const text = (lang: Lang, key: string): string => t(lang, key as MessageKey);
const HREF = {
  en: '/profile?edit=education#education',
  bn: '/bn/profile?edit=education#education',
};
type Years = Record<string, number | null>;

/** The draft of the constable drive with the exam years of the profile. */
function yearView(examYears: Years, hsPassed?: boolean): DraftView {
  const shown = (id: string): boolean => id === 'class_x_year' || hsPassed === true;
  const years = Object.entries(examYears).filter(([, year]) => year !== null);
  const base = draftView(CODE);
  return draftView(CODE, {
    values: {
      ...P1_FORM,
      ...Object.fromEntries(years.filter(([id]) => shown(id))),
      ...(hsPassed === undefined ? {} : { hs_passed: hsPassed }),
    } as DraftView['values'],
    fromProfile: [...PROFILE_KEYS, ...years.map(([id]) => id)],
    visibleFields: base.form.fields
      .filter(({ id }) => !['hs_year', 'graduation_year'].includes(id) || hsPassed === true)
      .map(({ id }) => id),
    examYears,
  });
}

function show(view: DraftView, lang: Lang = 'en'): HTMLElement {
  return render(
    createElement(
      ApplyLive,
      null,
      createElement(SectionForm, { lang, view, sectionId: 'education', step: 3, total: 5 }),
    ),
  ).container;
}
function part(root: HTMLElement, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`.rb-readcard #${id}`);
}
function send(root: HTMLElement): void {
  const form = root.querySelector('form');
  if (form === null) throw new Error('no form');
  fireEvent.submit(form);
}
function choose(root: HTMLElement, value: 'true' | 'false'): void {
  const radio = root.querySelector<HTMLInputElement>(`[name="hs_passed"][value="${value}"]`);
  if (radio === null) throw new Error('no radio');
  fireEvent.click(radio);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the exam year in the form', () => {
  it('TC-R1-152-50 a year is a read-only value; a missing year has its level and the link', async () => {
    for (const lang of LANGS) {
      const root = show(
        yearView({ class_x_year: 2011, hs_year: 2013, graduation_year: null }, true),
        lang,
      );
      expect(root.querySelector('[name$="_year"]')).toBeNull();
      expect(part(root, 'class_x_year')?.textContent).toContain(lang === 'bn' ? '২০১১' : '2011');
      expect(part(root, 'class_x_year')?.querySelector('a')).toBeNull();
      const missing = part(root, 'graduation_year');
      expect(missing?.textContent).toContain(text(lang, 'apply.examYear.missing'));
      expect(missing?.textContent).toContain(t(lang, 'profile.education.level.graduation'));
      expect(missing?.querySelector('a')?.getAttribute('href')).toBe(HREF[lang]);
      expect(missing?.querySelector('a')?.textContent).toBe(text(lang, 'apply.examYear.link'));
      cleanup();
    }

    // A required year that is missing stops the step in the browser.
    const root = show(
      yearView({ class_x_year: null, hs_year: null, graduation_year: null }, false),
    );
    send(root);
    await waitFor(() => {
      expect(root.querySelector('.rb-errsum a')?.getAttribute('href')).toBe('#class_x_year');
    });
    expect(part(root, 'class_x_year')?.querySelector('.rb-error')).not.toBeNull();
    expect(saveDraftSection).not.toHaveBeenCalled();
    cleanup();

    // A year that the drive refuses: the error, and the same link.
    const old = show(yearView({ class_x_year: 1960, hs_year: 2013, graduation_year: 2016 }, false));
    send(old);
    await waitFor(() => {
      expect(part(old, 'class_x_year')?.querySelector('.rb-error')).not.toBeNull();
    });
    expect(part(old, 'class_x_year')?.querySelector('a')?.getAttribute('href')).toBe(HREF.en);
    expect(saveDraftSection).not.toHaveBeenCalled();
  });

  it('TC-R1-152-51 the year of a hidden field shows only for Yes, and the request has no year', async () => {
    saveDraftSection.mockResolvedValue({ status: 'failed' });
    const root = show(
      yearView({ class_x_year: 2011, hs_year: 2013, graduation_year: null }, false),
    );
    expect(part(root, 'hs_year')).toBeNull();
    choose(root, 'true');
    await waitFor(() => {
      expect(part(root, 'hs_year')?.textContent).toContain('2013');
    });
    expect(part(root, 'graduation_year')?.textContent).toContain(
      text('en', 'apply.examYear.missing'),
    );
    expect(root.querySelector('[name$="_year"]')).toBeNull();
    send(root);
    await waitFor(() => {
      expect(saveDraftSection).toHaveBeenCalledTimes(1);
    });
    expect(saveDraftSection).toHaveBeenCalledWith(CODE, 'education', {
      version: 1,
      values: { hs_passed: true },
    });
    choose(root, 'false');
    await waitFor(() => {
      expect(part(root, 'hs_year')).toBeNull();
    });
  });
});
