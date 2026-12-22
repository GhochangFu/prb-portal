// @vitest-environment jsdom
// R1-93 (owner decision 2026-12-21, point 2): the strip of the apply pages and the read-only
// answers (after the last date, and the edit page) also say Category EWS for a profile category
// EWS, with no line "Economically weaker section".
import type { DraftView } from '@prb/application/form';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReadOnlyAnswers } from '../components/apply/ReadOnlyAnswers.js';
import { stripOfView } from '../components/apply/steps.js';
import { P1_FORM, draftView, profileOf } from './apply-fixtures.js';

function ewsView(): DraftView {
  const base = profileOf();
  return draftView('wbp_cons_2024', {
    values: { ...P1_FORM, category: 'G', ews: true },
    profile: { ...base, personal: { ...base.personal, category: 'EWS' } },
  });
}

describe('R1-93 the EWS category on the other apply pages', () => {
  afterEach(() => {
    cleanup();
  });

  it('TC-R1-93-37 the strip of the apply pages says EWS', () => {
    expect(stripOfView(ewsView(), 'en').category).toBe('EWS');
    expect(stripOfView(ewsView(), 'bn').category).toBe('ইডব্লিউএস');
    expect(stripOfView(draftView(), 'en').category).toBe('General');
  });

  it('TC-R1-93-38 the read-only answers say Category EWS and have no EWS line', () => {
    const page = render(
      createElement(ReadOnlyAnswers, { lang: 'en', view: ewsView(), sections: ['personal'] }),
    );
    const text = page.container.textContent;
    expect(text).toContain('EWS');
    expect(text).not.toContain('General');
    expect(text).not.toContain('Economically weaker section');
  });
});
