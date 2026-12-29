// @vitest-environment jsdom
// A drive that has an application of the candidate (R1-143): the advertisement list and the page of
// 1 advertisement show the state of the application and its link, and never "Start application".
import type { DriveListItem } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { t, type Lang } from '@prb/ui';
import { cleanup, render, within } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EFR_AD, adAt } from './advertisement-fixtures.js';

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieJar.token !== undefined
          ? { name, value: cookieJar.token }
          : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('../lib/public-drives.server.js', () => ({
  loadAdvertisement: vi.fn(),
  loadAdvertisements: vi.fn(),
}));
vi.mock('../lib/account-api.server.js', () => ({ homeSessionUser: vi.fn() }));
vi.mock(import('../lib/candidate-api.server.js'), async (original) => ({
  ...(await original()),
  loadDrives: vi.fn(),
  loadApplications: vi.fn(),
}));

const { DrivesScreen, drivesPage } = await import('../components/drives/DrivesScreen.js');
const { AdvertScreen } = await import('../components/advert/AdvertScreen.js');
const { advertPage } = await import('../components/advert/page.js');
const api = await import('../lib/candidate-api.server.js');
const loadDrives = vi.mocked(api.loadDrives);
const loadApplications = vi.mocked(api.loadApplications);
const publicApi = await import('../lib/public-drives.server.js');
const loadAdvertisement = vi.mocked(publicApi.loadAdvertisement);
const loadAdvertisements = vi.mocked(publicApi.loadAdvertisements);
const homeSessionUser = vi.mocked((await import('../lib/account-api.server.js')).homeSessionUser);

const CLOCK = '2027-03-10T06:30:00.000Z';
const LANGS: readonly Lang[] = ['en', 'bn'];

function drive(code: string, changes: Partial<DriveListItem> = {}): DriveListItem {
  return {
    driveCode: code,
    version: 1,
    names: { en: `Drive ${code}`, bn: `ড্রাইভ ${code}` },
    advertisementNo: `ADV/${code}`,
    opensAt: '2024-03-01T06:00:01+05:30',
    closesAt: '2024-03-29T23:59:59+05:30',
    window: 'open',
    eligibility: {
      overall: 'unknown',
      missingSections: [],
      rules: [
        {
          ruleId: 'age',
          outcome: 'meets',
          reason: null,
          text: { en: 'Age: 18 to 30 years', bn: 'বয়স' },
          value: { en: 'You are 28 years', bn: 'আপনার বয়স ২৮ বছর' },
        },
      ],
    },
    fee: { onlinePaise: 0 },
    canStart: true,
    categoryLabel: { en: 'ST', bn: 'এসটি' },
    ...changes,
  };
}

function application(
  code: string,
  changes: Partial<ApplicationListItem> = {},
): ApplicationListItem {
  return {
    driveCode: code,
    names: { en: `Drive ${code}`, bn: `ড্রাইভ ${code}` },
    applicationNo: 'ER000002',
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: '2024-03-10T06:30:00.000Z',
    nextAction: { kind: 'download', href: `/candidate/v1/drives/${code}/application/pdf` },
    ...changes,
  };
}

const DRAFT = {
  applicationNo: null,
  state: 'draft',
  paymentState: null,
  nextAction: { kind: 'continue', href: '/drives/d1/apply' },
} as const;

/** The first card of the list. */
function firstCard(
  lang: Lang,
  item: ApplicationListItem | undefined,
  changes: Partial<DriveListItem> = {},
): HTMLElement {
  const view = render(
    createElement(DrivesScreen, {
      lang,
      drives: [drive('d1', changes)],
      applications: item === undefined ? [] : [item],
    }),
  );
  return view.getByRole('article');
}

const linksOf = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('a'), (a) => `${a.getAttribute('href') ?? ''} ${a.textContent}`);

/** Each card has the link to the advertisement (R1-150). */
const SEE_D1 = '/drives/d1 See the advertisement: Drive d1';

let written: string[] = [];
beforeEach(() => {
  written = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    written.push(String(line));
    return true;
  });
});

afterEach(() => {
  cleanup();
  cookieJar.token = undefined;
  vi.restoreAllMocks();
  loadDrives.mockReset();
  loadApplications.mockReset();
  loadAdvertisement.mockReset();
  loadAdvertisements.mockReset();
  homeSessionUser.mockReset();
});

describe('the advertisement list with an application', () => {
  it.each(LANGS)(
    'TC-R1-143-01 (%s) a submitted application: state, number and link, no start and no rule',
    (lang) => {
      const card = firstCard(lang, application('d1'));
      const badge = card.querySelector('.rb-drive-badge .rb-badge');
      expect(badge?.textContent).toBe(t(lang, 'applications.state.complete'));
      expect(badge?.className).toContain('rb-badge-success');
      expect(card.textContent).toContain(`${t(lang, 'submitted.number')} ER000002`);
      const path = lang === 'bn' ? '/bn/drives/d1/apply' : '/drives/d1/apply';
      expect(linksOf(card)).toEqual([
        `${lang === 'bn' ? '/bn' : ''}/drives/d1 ${t(lang, 'home.open.see')}: ${drive('d1').names[lang]}`,
        `${path}?section=submitted ${t(lang, 'applications.action.view')} ${drive('d1').names[lang]}`,
      ]);
      expect(card.textContent).not.toContain(t(lang, 'drives.start'));
      expect(card.textContent).not.toContain(t(lang, 'drives.badge.unknown'));
      expect(card.querySelector('.rb-checks')).toBeNull();
      // The category and the fee come from the profile of today, not from the application.
      expect(card.querySelectorAll('.rb-drive-fact')).toHaveLength(0);
      expect(card.querySelector('.rb-deadline')).not.toBeNull();
    },
  );

  it('TC-R1-143-02 a draft: its state, the rules and "Continue the application"', () => {
    const card = firstCard('en', application('d1', DRAFT));
    expect(card.querySelector('.rb-drive-badge')?.textContent).toBe('Draft – not submitted');
    expect(card.querySelector('.rb-checks')).not.toBeNull();
    expect(linksOf(card)).toEqual([SEE_D1, '/drives/d1/apply Continue the application Drive d1']);
    expect(card.textContent).not.toContain('Application number');
  });

  it('TC-R1-143-03 a held, a cancelled and an unknown state link to My applications', () => {
    for (const [state, text] of [
      ['held', 'In process'],
      ['cancelled', 'Cancelled'],
      ['new_state', 'In process'],
    ] as const) {
      const card = firstCard('en', application('d1', { state, nextAction: { kind: 'none' } }));
      expect(card.querySelector('.rb-drive-badge')?.textContent).toBe(text);
      expect(linksOf(card)).toEqual([SEE_D1, '/applications View the application Drive d1']);
      cleanup();
    }
  });

  it('TC-R1-143-04 a drive with no application of its own does not change', () => {
    const card = firstCard('en', application('d2'));
    expect(card.querySelector('.rb-drive-badge')?.textContent).toBe(
      'Checked in the application form',
    );
    expect(linksOf(card)).toEqual([SEE_D1, '/drives/d1/apply Start application Drive d1']);
  });

  it('TC-R1-143-05 the notice of an incomplete profile does not come from a submitted drive', () => {
    const eligibility = {
      overall: 'profile_incomplete',
      missingSections: ['address'],
      rules: [],
    } as const satisfies { overall: string; missingSections: readonly string[]; rules: [] };
    const changes = {
      eligibility: { ...eligibility, missingSections: [...eligibility.missingSections] },
      canStart: false,
    };
    const sent = firstCard('en', application('d1'), changes);
    expect(within(document.body).queryByText(/Your profile is not complete/)).toBeNull();
    expect(sent.textContent).toContain('Submitted – complete');
    cleanup();
    firstCard('en', undefined, changes);
    expect(within(document.body).queryByText(/Your profile is not complete/)).not.toBeNull();
  });
});

describe('the requests of the advertisement list', () => {
  beforeEach(() => {
    cookieJar.token = 'a'.repeat(43);
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [drive('d1')] } });
  });

  it('TC-R1-143-06 the page joins the 2 answers', async () => {
    loadApplications.mockResolvedValue({
      status: 'ok',
      value: { applications: [application('d1')] },
    });
    const html = renderToStaticMarkup(await drivesPage('en'));
    expect(html).toContain('View the application');
    expect(html).not.toContain('Start application');
  });

  it('TC-R1-143-07 when the applications fail, the list still opens and 1 line is logged', async () => {
    loadApplications.mockRejectedValue(new Error('candidate_api_timeout'));
    const html = renderToStaticMarkup(await drivesPage('en'));
    expect(html).toContain('Start application');
    expect(written.filter((line) => line.includes('own_applications_failed'))).toHaveLength(1);
    expect(written.join('')).toContain('candidate_api_timeout');
  });

  it('TC-R1-143-08 a session that ended gets the public list (R1-132)', async () => {
    loadApplications.mockResolvedValue({ status: 'unauthorized' });
    loadAdvertisements.mockResolvedValue({ status: 'unavailable' });
    const html = renderToStaticMarkup(await drivesPage('en'));
    expect(html).toContain('The list of advertisements is not available now.');
    expect(html).not.toContain('Start application');
  });
});

describe('the page of 1 advertisement with an application', () => {
  const code = EFR_AD.driveCode;
  const open: ReturnType<typeof adAt> = { ...adAt(EFR_AD, CLOCK), window: 'open' };

  function banner(item: ApplicationListItem | undefined, ad = open): HTMLElement {
    const root = document.createElement('div');
    root.innerHTML = renderToStaticMarkup(
      createElement(AdvertScreen, {
        lang: 'en',
        advertisement: ad,
        signedIn: true,
        now: new Date(CLOCK),
        ...(item === undefined ? {} : { application: item }),
      }),
    );
    return root.querySelector('.rb-home-hero') as HTMLElement;
  }

  it('TC-R1-143-09 a submitted application: state, number and link in place of the start link', () => {
    for (const ad of [open, { ...open, window: 'closed' as const }]) {
      const hero = banner(application(code), ad);
      expect(hero.textContent).toContain('Submitted – complete');
      expect(hero.textContent).toContain('Application number ER000002');
      expect(linksOf(hero)).toContain(
        `/drives/${code}/apply?section=submitted View the application`,
      );
      expect(hero.textContent).not.toContain('Start application');
    }
  });

  it('TC-R1-143-10 a draft continues; with no application the start link stays', () => {
    const draft = banner(
      application(code, {
        ...DRAFT,
        nextAction: { kind: 'continue', href: `/drives/${code}/apply` },
      }),
    );
    expect(draft.textContent).toContain('Draft – not submitted');
    expect(linksOf(draft)).toContain(`/drives/${code}/apply Continue the application`);
    expect(linksOf(banner(undefined))).toContain(`/drives/${code}/apply Start application`);
  });

  it('TC-R1-143-11 a visitor with no session starts no request for applications', async () => {
    loadAdvertisement.mockResolvedValue({
      status: 'ok',
      advertisement: open,
      nowMs: Date.parse(CLOCK),
    });
    homeSessionUser.mockResolvedValue(undefined);
    const props = { params: Promise.resolve({ code }) };
    expect(renderToStaticMarkup(await advertPage(props, 'en'))).toContain('Log in');
    expect(loadApplications).not.toHaveBeenCalled();

    cookieJar.token = 'a'.repeat(43);
    homeSessionUser.mockResolvedValue({} as never);
    loadApplications.mockResolvedValue({
      status: 'ok',
      value: { applications: [application(code)] },
    });
    expect(renderToStaticMarkup(await advertPage(props, 'en'))).toContain('View the application');
  });
});
