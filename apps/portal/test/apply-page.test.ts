// @vitest-environment jsdom
// The application page /drives/<code>/apply (R1-14): the page only reads (L11), the start panel,
// the states with no form, and the frame with the sections and the summary. The 2 API files are
// mocks.
import { t } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView, driveItem } from './apply-fixtures.js';
import { guideJson } from './guide-fixtures.js';

const cookieJar = vi.hoisted((): { token: string | undefined } => ({ token: 'a'.repeat(43) }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieJar.token !== undefined
          ? { name, value: cookieJar.token }
          : undefined,
    }),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => router,
}));
vi.mock('../lib/candidate-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDraft: vi.fn(),
  loadDrives: vi.fn(),
  loadProfile: vi.fn(),
  loadAccount: vi.fn(),
}));
vi.mock('../lib/guides.server.js', () => ({ loadGuide: vi.fn() }));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startDraft: vi.fn(),
  saveDraftSection: vi.fn(),
}));

const server = await import('../lib/candidate-api.server.js');
const client = await import('../lib/candidate-api.client.js');
const { applyPage } = await import('../components/apply/ApplyScreen.js');
const { FieldControl } = await import('../components/apply/FieldControl.js');
const { applyLogInHref, sectionHref, startHref } = await import('../lib/drive-paths.js');

const loadDraft = vi.mocked(server.loadDraft);
const loadDrives = vi.mocked(server.loadDrives);
const loadGuide = vi.mocked((await import('../lib/guides.server.js')).loadGuide);
const CODE = 'wbp_cons_2024';

function show(element: ReactElement) {
  return render(element);
}

beforeEach(() => {
  loadGuide.mockResolvedValue(null);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('no fetch in this test'))),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  cookieJar.token = 'a'.repeat(43);
});

describe('the paths of the application page', () => {
  it('TC-R1-14-61 (page) the log-in path has the exact returnTo of the page', () => {
    expect(applyLogInHref(CODE, 'en')).toBe('/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply');
    expect(applyLogInHref(CODE, 'bn')).toBe(
      '/bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply',
    );
    expect(sectionHref(CODE, 'service', 'en')).toBe('/drives/wbp_cons_2024/apply?section=service');
    expect(sectionHref(CODE, 'service', 'bn')).toBe(
      '/bn/drives/wbp_cons_2024/apply?section=service',
    );
    expect(startHref(CODE, 'en')).toBe('/drives/wbp_cons_2024/apply');
  });

  it('TC-R1-14-61 (page) no session goes to the log-in page with the return path', async () => {
    loadDraft.mockResolvedValue({ status: 'unauthorized' });
    await expect(applyPage('en', CODE, undefined)).rejects.toThrow(
      'redirect /log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply',
    );
    await expect(applyPage('bn', CODE, undefined)).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply',
    );
    expect(loadDrives).not.toHaveBeenCalled();
  });
});

describe('the application page only reads', () => {
  it('TC-R1-14-63 (page) the page makes no POST: with no draft it calls only loadDraft and loadDrives', async () => {
    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [driveItem()] } });
    const view = show(await applyPage('en', CODE, undefined));
    expect(loadDraft).toHaveBeenCalledTimes(1);
    expect(loadDraft).toHaveBeenCalledWith('a'.repeat(43), CODE);
    expect(loadDrives).toHaveBeenCalledTimes(1);
    expect(client.startDraft).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    // The start panel: the drive, the fee, the rules and the button (not a link).
    expect(view.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([
      'WBP Constable / Lady Constable 2024',
    ]);
    expect(view.getByText('CONLADYCON24')).toBeTruthy();
    expect(view.container.textContent).toContain('₹170');
    expect(view.container.querySelector('.rb-badge-success')?.textContent).toBe('Meets the rule');
    const button = view.getByRole('button', { name: 'Start application' });
    expect(button.tagName).toBe('BUTTON');
    expect(view.queryByRole('link', { name: 'Start application' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
  });

  it('TC-R1-14-63 (page) with a draft the page calls only loadDraft', async () => {
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    show(await applyPage('en', CODE, undefined));
    expect(loadDraft).toHaveBeenCalledTimes(1);
    expect(loadDrives).not.toHaveBeenCalled();
    expect(client.startDraft).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the link of the guide on the start page', () => {
  it('TC-R1-144-10 the start page has the link only for a drive with a guide', async () => {
    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [driveItem()] } });
    const links = async () =>
      show(await applyPage('en', CODE, undefined)).container.querySelectorAll(
        `a[href="/drives/${CODE}/how-to-apply"]`,
      ).length;
    expect(await links()).toBe(0);
    cleanup();
    loadGuide.mockResolvedValue(guideJson());
    expect(await links()).toBe(1);
    expect(loadGuide).toHaveBeenLastCalledWith(CODE);
  });
});

describe('the states of the application page with no form', () => {
  it('TC-R1-14-62 (page) (a) a candidate who cannot apply: the rule, no button and no form', async () => {
    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    const item = driveItem(CODE, {
      canStart: false,
      eligibility: {
        overall: 'not_eligible',
        missingSections: [],
        rules: [
          {
            ruleId: 'domicile_ur',
            outcome: 'does_not_meet',
            reason: null,
            text: { en: 'State of domicile: West Bengal', bn: 'স্থায়ী বসবাস' },
            value: null,
          },
        ],
      },
    });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [item] } });
    const view = show(await applyPage('en', CODE, undefined));
    expect(view.getByText('You cannot apply to this advertisement.')).toBeTruthy();
    expect(
      view.getByText('If a detail in your profile is wrong, correct it and open this page again.'),
    ).toBeTruthy();
    expect(view.getByRole('link', { name: 'Edit profile' }).getAttribute('href')).toBe('/profile');
    const row = view.container.querySelector('tbody tr');
    expect(row?.querySelector('th')?.textContent).toMatch(/^State of domicile: West Bengal/);
    expect(row?.querySelector('.rb-badge-danger')?.textContent).toBe('Does not meet the rule');
    expect(view.queryByRole('button', { name: 'Start application' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
    expect(view.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(view.container.textContent).not.toContain('domicile_ur');
  });

  it('TC-R1-14-62 (page) (a) a profile that is not complete: the sections and the link, no button', async () => {
    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    const item = driveItem(CODE, {
      canStart: false,
      eligibility: { overall: 'profile_incomplete', missingSections: ['address'], rules: [] },
    });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [item] } });
    const view = show(await applyPage('en', CODE, undefined));
    expect(view.container.textContent).toContain(
      'Your profile is not complete. Complete these sections to see if you can apply: Address.',
    );
    expect(view.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe(
      '/profile',
    );
    expect(view.queryByRole('button', { name: 'Start application' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
  });

  it('TC-R1-14-62 (page) (gate) a draft with a profile that is not complete: the sections and the link, no form', async () => {
    loadDraft.mockResolvedValue({ status: 'profile_incomplete', missingSections: ['address'] });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [driveItem()] } });
    const view = show(await applyPage('en', CODE, undefined));
    expect(view.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([
      'WBP Constable / Lady Constable 2024',
    ]);
    expect(view.container.textContent).toContain(
      'Your profile is not complete. Complete these sections to see if you can apply: Address.',
    );
    expect(view.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe(
      '/profile',
    );
    expect(view.queryByRole('button', { name: 'Start application' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
    expect(client.startDraft).not.toHaveBeenCalled();
  });

  it('R1-14 review: a drive database that is down gives the try-again text on load, start and save', async () => {
    const TEXT =
      'The applications of this drive are not available just now. Try again in a few minutes.';
    loadDraft.mockResolvedValue({ status: 'unavailable' });
    const loaded = show(await applyPage('en', CODE, undefined));
    expect(loaded.container.textContent).toContain(TEXT);
    expect(loaded.container.querySelector('form')).toBeNull();
    const bn = show(await applyPage('bn', CODE, undefined));
    expect(bn.container.textContent).toContain(
      'এই নিয়োগের আবেদন এখন পাওয়া যাচ্ছে না। কয়েক মিনিট পরে আবার চেষ্টা করুন।',
    );
    cleanup();

    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    vi.mocked(client.saveDraftSection).mockResolvedValue({ status: 'unavailable' });
    const view = show(await applyPage('en', CODE, undefined));
    const form = view.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(view.container.textContent).toContain(TEXT);
    });
    expect(view.container.textContent).not.toContain('We could not save this step.');
    cleanup();

    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [driveItem()] } });
    vi.mocked(client.startDraft).mockResolvedValue({ status: 'unavailable' });
    const start = show(await applyPage('en', CODE, undefined));
    fireEvent.click(start.getByRole('button', { name: 'Start application' }));
    await waitFor(() => {
      expect(start.container.textContent).toContain(TEXT);
    });
  });

  it('R1-14 review: a save refused with draft_too_large gives the too-long text in each language', async () => {
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    vi.mocked(client.saveDraftSection).mockResolvedValue({ status: 'too_large' });
    for (const [lang, text] of [
      ['en', 'Your answers are too long to save. Make some answers shorter and try again.'],
      ['bn', 'আপনার উত্তরগুলি সংরক্ষণের জন্য খুব বড়। কিছু উত্তর ছোট করে আবার চেষ্টা করুন।'],
    ] as const) {
      const view = show(await applyPage(lang, CODE, undefined));
      const form = view.container.querySelector('form');
      if (form === null) throw new Error('no form');
      fireEvent.submit(form);
      await waitFor(() => {
        expect(view.container.textContent).toContain(text);
      });
      expect(view.container.textContent).not.toContain('We could not save this step.');
      cleanup();
    }
  });

  it('TC-R1-14-62 (page) (gate) a save refused with profile_incomplete: the sections and the link to the profile', async () => {
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    vi.mocked(client.saveDraftSection).mockResolvedValue({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    const view = show(await applyPage('en', CODE, undefined));
    const form = view.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.submit(form);
    await waitFor(() => {
      expect(view.container.textContent).toContain(
        'Your profile is not complete. Complete these sections to see if you can apply: Address.',
      );
    });
    expect(client.saveDraftSection).toHaveBeenCalledTimes(1);
    expect(view.getByRole('link', { name: 'Complete your profile' }).getAttribute('href')).toBe(
      '/profile',
    );
    expect(view.container.textContent).not.toContain('We could not save this step.');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('TC-R1-14-62 (page) (b) a drive that is not open yet: the not-open notice, no closing date', async () => {
    loadDraft.mockResolvedValue({
      status: 'ok',
      value: draftView(CODE, { window: 'upcoming', version: 2 }),
    });
    const view = show(await applyPage('en', CODE, undefined));
    expect(view.getByText('This drive is not open for applications.')).toBeTruthy();
    expect(view.container.textContent).not.toContain('closed on');
    expect(view.container.querySelector('form')).toBeNull();
  });

  it('TC-R1-14-62 (page) (b) a closed drive: the notice and the saved values as text, no save', async () => {
    loadDraft.mockResolvedValue({
      status: 'ok',
      value: draftView(CODE, {
        window: 'closed',
        version: 3,
        savedAt: '2024-03-10T06:30:00.000Z',
        values: {
          birth_date: '1995-06-15',
          gender: 'M',
          category: 'G',
          domicile_state: '36',
          ews: false,
          service_group: 'H',
          service_years: 3,
          service_months: 0,
          service_days: 0,
          nco: false,
          msp: false,
        },
        sections: [
          { id: 'personal', state: 'complete' },
          { id: 'service', state: 'complete' },
          { id: 'education', state: 'not_started' },
        ],
      }),
    });
    const view = show(await applyPage('en', CODE, undefined));
    expect(
      view.getByText('Applications for this drive closed on 5 April 2024, 11:59 pm.'),
    ).toBeTruthy();
    const text = view.container.textContent;
    for (const value of ['15 June 1995', 'Male', 'General', 'West Bengal', 'Home Guard']) {
      expect(text).toContain(value);
    }
    expect(view.queryByRole('button', { name: 'Save and continue' })).toBeNull();
    expect(view.container.querySelector('form')).toBeNull();
    expect(view.container.querySelector('input')).toBeNull();
    expect(view.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('TC-R1-14-62 (page) (c) an unknown drive and a code that is not a drive code give not found', async () => {
    loadDraft.mockResolvedValue({ status: 'drive_not_found' });
    await expect(applyPage('en', 'zz_unknown_2024', undefined)).rejects.toThrow('not found');
    loadDraft.mockClear();
    for (const code of ['Bad', '1abc', 'a-b', `a${'b'.repeat(60)}`, '']) {
      await expect(applyPage('en', code, undefined)).rejects.toThrow('not found');
    }
    expect(loadDraft).not.toHaveBeenCalled();
  });

  it('TC-R1-14-62 (page) (d) a drive that is not open: the notice, no form', async () => {
    loadDraft.mockResolvedValue({ status: 'draft_not_found' });
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [] } });
    let view = show(await applyPage('en', 'kp_si_2023', undefined));
    expect(view.getByText('This drive is not open for applications.')).toBeTruthy();
    expect(view.container.querySelector('form')).toBeNull();
    expect(view.queryByRole('button', { name: 'Start application' })).toBeNull();
    expect(view.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    cleanup();
    loadDrives.mockResolvedValue({
      status: 'ok',
      value: { drives: [driveItem(CODE, { window: 'upcoming', canStart: false })] },
    });
    view = show(await applyPage('en', CODE, undefined));
    expect(view.getByText('This drive is not open for applications.')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Start application' })).toBeNull();
  });
});

describe('the frame of the application page', () => {
  it('TC-R1-14-55 (page) the drive name is the only h1, the sections in order, the summary panel', async () => {
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    const view = show(await applyPage('en', CODE, undefined));
    expect(view.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([
      'WBP Constable / Lady Constable 2024',
    ]);
    const steps = view.getByRole('navigation', { name: 'Application steps' });
    const items = within(steps).getAllByRole('listitem');
    // The sections, then the upload step (R1-15), then the preview step (R1-59, always locked).
    expect(items.map((item) => item.querySelector('.rb-hstep-name')?.textContent)).toEqual([
      'Personal details',
      'Service',
      'Education',
      'Photo, signature and documents',
      'Preview and submit',
    ]);
    expect(items[0]?.getAttribute('aria-current')).toBe('step');
    // A completed step and a step in progress (not current) are links (OQ1, owner answer of
    // 2026-12-15): no step is completed or in progress.
    expect(
      within(steps)
        .queryAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([]);
    const summary = view.container.querySelector('dl.rb-strip');
    for (const value of ['CONLADYCON24', 'General', '₹170', '5 April 2024, 11:59 pm']) {
      expect(summary?.textContent).toContain(value);
    }
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe(
      'WBP Constable / Lady Constable 2024',
    );
  });

  it('TC-R1-14-55 (page) the page opens the first section that is not complete, or the section of the query', async () => {
    const sections = [
      { id: 'personal', state: 'complete' as const },
      { id: 'service', state: 'complete' as const },
      { id: 'education', state: 'not_started' as const },
    ];
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView(CODE, { sections }) });
    let view = show(await applyPage('en', CODE, undefined));
    let current = view.container.querySelector('[aria-current="step"] .rb-hstep-name');
    expect(current?.textContent).toBe('Education');
    cleanup();
    view = show(await applyPage('en', CODE, 'service'));
    current = view.container.querySelector('[aria-current="step"] .rb-hstep-name');
    expect(current?.textContent).toBe('Service');
    cleanup();
    view = show(await applyPage('en', CODE, 'no_such_section'));
    current = view.container.querySelector('[aria-current="step"] .rb-hstep-name');
    expect(current?.textContent).toBe('Education');
    cleanup();
    loadDraft.mockResolvedValue({
      status: 'ok',
      value: draftView(CODE, {
        sections: sections.map((section) => ({ ...section, state: 'complete' as const })),
      }),
    });
    // Each section complete: the upload step (R1-15).
    view = show(await applyPage('en', CODE, undefined));
    current = view.container.querySelector('[aria-current="step"] .rb-hstep-name');
    expect(current?.textContent).toBe('Photo, signature and documents');
    // A section that is complete shows "Completed".
    expect(view.container.textContent).toContain('Completed');
  });

  it('TC-R1-14-55 (page) (review) a completed step and a step in progress are links', async () => {
    const sections = [
      { id: 'personal', state: 'complete' as const },
      { id: 'service', state: 'incomplete' as const },
      { id: 'education', state: 'not_started' as const },
    ];
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView(CODE, { sections }) });
    const view = show(await applyPage('en', CODE, 'education'));
    const steps = view.getByRole('navigation', { name: 'Application steps' });
    expect(
      within(steps)
        .queryAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([`/drives/${CODE}/apply?section=personal`, `/drives/${CODE}/apply?section=service`]);
  });

  it('TC-R1-14-55 (page) the Bengali page has the Bengali names and the Bengali summary', async () => {
    loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
    const view = show(await applyPage('bn', CODE, undefined));
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe(
      'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
    );
    const steps = view.getByRole('navigation', { name: t('bn', 'frame.stepsLabel') });
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.querySelector('.rb-hstep-name')?.textContent),
    ).toEqual([
      'ব্যক্তিগত তথ্য',
      'পরিষেবা',
      'শিক্ষা',
      'ছবি, স্বাক্ষর ও নথি',
      t('bn', 'apply.step.preview'),
    ]);
    expect(view.container.querySelector('dl.rb-strip')?.textContent).toContain('সাধারণ');
    expect(view.container.querySelector('dl.rb-strip')?.textContent).toContain('₹১৭০');
  });
});

describe('the controls of the application form', () => {
  it('TC-R1-14-64 (page) (gate) a date field has the help text of the configuration and no bday token', () => {
    const field = {
      id: 'msp_from',
      section: 'service',
      type: 'date' as const,
      required: true,
      label: { en: 'Military service from', bn: 'সামরিক পরিষেবা শুরু' },
      help: { en: 'The first day of the service.', bn: 'পরিষেবার প্রথম দিন।' },
    };
    const view = show(
      createElement(FieldControl, { lang: 'en', field, view: draftView(), error: undefined }),
    );
    const fieldset = view.getByRole('group', { name: /Military service from/ });
    expect(fieldset.getAttribute('aria-describedby')).toBe('msp_from-hint');
    expect(view.container.querySelector('#msp_from-hint')?.textContent).toBe(
      'The first day of the service.',
    );
    const inputs = Array.from(view.container.querySelectorAll('input'));
    expect(inputs.map((input) => input.getAttribute('autocomplete'))).toEqual([
      'off',
      'off',
      'off',
    ]);
  });

  it('TC-R1-14-64 (page) (gate) a number with decimals gets the decimal keypad; a whole number the numeric one', () => {
    const number = (id: string, decimals: number) => ({
      id,
      section: 'education',
      type: 'number' as const,
      required: true,
      min: 0,
      max: 100,
      decimals,
      label: { en: id, bn: id },
    });
    const mode = (decimals: number): string | null | undefined => {
      const view = show(
        createElement(FieldControl, {
          lang: 'en',
          field: number(`f${String(decimals)}`, decimals),
          view: draftView(),
          error: undefined,
        }),
      );
      return view.container.querySelector('input')?.getAttribute('inputmode');
    };
    expect(mode(2)).toBe('decimal');
    expect(mode(0)).toBe('numeric');
  });

  it('TC-R1-14-64 (page) (gate) a value of the profile is read-only, not required and has no mark', async () => {
    const view = show(await applyPageFor());
    // Layout A (R1-59): the profile value is a read-only field, not an input.
    expect(view.container.querySelector('input[id="gender"]')).toBeNull();
    const box = view.container.querySelector('[id="gender"]');
    const field = box?.querySelector('.rb-rofield');
    expect(field?.querySelector('.rb-label')?.textContent).toBe('Gender');
    expect(field?.querySelector('.rb-rofield-value')?.textContent).toBe('Male');
    expect(box?.querySelector('[name]')).toBeNull();
    expect(box?.querySelector('.rb-req')).toBeNull();
    expect(box?.querySelector('.rb-optional')).toBeNull();
  });
});

// The page of a draft of P1 on its first section.
async function applyPageFor(): Promise<ReactElement> {
  loadDraft.mockResolvedValue({ status: 'ok', value: draftView() });
  return applyPage('en', CODE, undefined);
}
