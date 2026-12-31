// @vitest-environment jsdom
// "Start application" on the pages of the advertisements (R1-160): 1 press starts the application and
// opens the form. A start that does not work opens the start page, which shows the cause.
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftStartResult } from '../lib/candidate-api.client.js';

vi.mock('../lib/candidate-api.client.js', () => ({ startDraft: vi.fn() }));
vi.mock('../lib/open-page.js', () => ({ openPage: vi.fn() }));
const startDraft = vi.mocked((await import('../lib/candidate-api.client.js')).startDraft);
const openPage = vi.mocked((await import('../lib/open-page.js')).openPage);
const { StartLink } = await import('../components/apply/StartLink.js');

const link = (lang: 'en' | 'bn' = 'en') =>
  createElement(StartLink, { lang, driveCode: 'd1', children: 'Start application' });
const START = '/drives/d1/apply';

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe('the link "Start application"', () => {
  it('TC-R1-160-05 1 press starts the application and opens the step', async () => {
    startDraft.mockResolvedValue({ status: 'started', step: 'personal' });
    const view = render(link('bn'));
    fireEvent.click(view.getByRole('link'));
    await waitFor(() => {
      expect(openPage).toHaveBeenCalledExactlyOnceWith(`/bn${START}?section=personal`);
    });
    expect(startDraft).toHaveBeenCalledExactlyOnceWith('d1');
  });

  it('TC-R1-160-06 a second press sends no second request, also after the answer', async () => {
    startDraft.mockResolvedValue({ status: 'started', step: 'personal' });
    const view = render(link());
    const start = view.getByRole('link');
    fireEvent.click(start);
    fireEvent.click(start);
    await waitFor(() => {
      expect(openPage).toHaveBeenCalledOnce();
    });
    expect(start.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(start);
    expect(startDraft).toHaveBeenCalledOnce();
  });

  it('TC-R1-160-07 a start that does not work opens the start page, or the log-in page', async () => {
    const cases: [DraftStartResult, string][] = [
      [{ status: 'refused', code: 'not_eligible' }, START],
      [{ status: 'refused', code: 'profile_incomplete' }, START],
      [{ status: 'refused', code: 'drive_not_open' }, START],
      [{ status: 'unavailable' }, START],
      [{ status: 'failed' }, START],
      [{ status: 'started', step: null }, START],
      [{ status: 'unauthorized' }, `/log-in?returnTo=${encodeURIComponent(START)}`],
    ];
    for (const [result, page] of cases) {
      startDraft.mockResolvedValue(result);
      const view = render(link());
      fireEvent.click(view.getByRole('link'));
      await waitFor(() => {
        expect(openPage).toHaveBeenCalledExactlyOnceWith(page);
      });
      cleanup();
      openPage.mockClear();
    }
  });

  it('TC-R1-160-08 a new tab, and a page with no JavaScript, open the start page: no request', () => {
    const view = render(link());
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey'] as const) {
      expect(fireEvent.click(view.getByRole('link'), { [key]: true }), key).toBe(true);
    }
    expect(startDraft).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(link())).toContain(`href="${START}"`);
  });

  it('TC-R1-160-09 the link works again when the browser shows the page from its memory', async () => {
    startDraft.mockResolvedValue({ status: 'started', step: 'personal' });
    const view = render(link());
    fireEvent.click(view.getByRole('link'));
    await waitFor(() => {
      expect(openPage).toHaveBeenCalledOnce();
    });
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await waitFor(() => {
      expect(view.getByRole('link').getAttribute('aria-busy')).toBeNull();
    });
    fireEvent.click(view.getByRole('link'));
    expect(startDraft).toHaveBeenCalledTimes(2);
  });
});
