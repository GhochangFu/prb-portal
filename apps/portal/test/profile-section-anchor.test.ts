// @vitest-environment jsdom
// The profile page keeps the place of the candidate: "Edit" opens the form at its section, and
// Cancel goes back to the same section (owner UX walk-through of 2026-12-12: the page always
// opened at the top).
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const { SectionRead } = await import('../components/profile/SectionRead.js');
const { SectionForm } = await import('../components/profile/SectionForm.js');
type SectionSave = import('../components/profile/useSectionSave.js').SectionSave;

afterEach(cleanup);

function saveFor(anchor: string): SectionSave {
  return {
    errors: [],
    notice: undefined,
    busy: false,
    anchor,
    errorOf: () => undefined,
    submit: () => undefined,
    clearErrors: () => undefined,
  };
}

describe('the section anchors of the profile page', () => {
  it('the Edit link of a section opens its form at the section', () => {
    const { container } = render(
      createElement(SectionRead, {
        lang: 'en',
        id: 'education',
        title: 'Education',
        rows: [],
        edit: 'education',
      }),
    );
    expect(container.querySelector('a')?.getAttribute('href')).toBe('?edit=education#education');
  });

  it('Cancel of an edit form goes back to the same section (English and Bengali)', () => {
    const en = render(
      createElement(SectionForm, {
        lang: 'en',
        title: 'Address',
        save: saveFor('address'),
        changeNotice: null,
        children: null,
      }),
    );
    const enHrefs = [...en.container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(enHrefs).toContain('/profile#address');
    cleanup();
    const bn = render(
      createElement(SectionForm, {
        lang: 'bn',
        title: 'ঠিকানা',
        save: saveFor('address'),
        changeNotice: null,
        children: null,
      }),
    );
    const bnHrefs = [...bn.container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(bnHrefs).toContain('/bn/profile#address');
  });
});
