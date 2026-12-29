// @vitest-environment jsdom
// The list of the advertisements for a visitor (R1-132): the menu item "Advertisements" opens it with
// no log-in. Each card has the link to the page of the advertisement, which is always the newest version.
import { type Lang, t } from '@prb/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { D4_ADS, adAt } from './advertisement-fixtures.js';

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        cookieJar.token === undefined ? undefined : { name, value: cookieJar.token },
    }),
}));
vi.mock('../lib/public-drives.server.js', () => ({ loadAdvertisements: vi.fn() }));
vi.mock(import('../lib/candidate-api.server.js'), async (original) => ({
  ...(await original()),
  loadDrives: vi.fn(),
  loadApplications: vi.fn(),
}));

const { drivesPage } = await import('../components/drives/DrivesScreen.js');
const loadAdvertisements = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadAdvertisements,
);
const api = await import('../lib/candidate-api.server.js');
const loadDrives = vi.mocked(api.loadDrives);
const loadApplications = vi.mocked(api.loadApplications);

const LANGS: readonly Lang[] = ['en', 'bn'];

/** The page of a visitor at the clock. */
async function pageAt(clock: string, lang: Lang = 'en'): Promise<HTMLElement> {
  loadAdvertisements.mockResolvedValue({
    status: 'ok',
    advertisements: D4_ADS.map((facts) => adAt(facts, clock)),
  });
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(await drivesPage(lang));
  return root;
}

const cardsOf = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('article'), (card) => {
    const state = card.querySelector('.rb-drive-badge')?.textContent ?? '';
    return `${state}: ${card.querySelector('a')?.getAttribute('href') ?? ''}`;
  });

afterEach(() => {
  cookieJar.token = undefined;
  vi.resetAllMocks();
});

describe('the list of the advertisements for a visitor', () => {
  it('TC-R1-132-02 open, then coming, then closed; each with the link of its page', async () => {
    const soon = await pageAt('2024-03-03T06:30:00.000Z');
    expect(cardsOf(soon)).toEqual([
      'Open now: /drives/kp_cons_2024',
      'Opens soon: /drives/wbp_cons_2024',
      'Opens soon: /drives/wbp_si_2024',
      'Closed: /drives/kp_si_2023',
    ]);
    // The advertisement that closed last is the first closed one.
    expect(cardsOf(await pageAt('2024-04-06T06:30:00.000Z'))).toEqual([
      'Open now: /drives/wbp_si_2024',
      'Closed: /drives/wbp_cons_2024',
      'Closed: /drives/kp_cons_2024',
      'Closed: /drives/kp_si_2023',
    ]);
    expect(loadDrives).not.toHaveBeenCalled();
    expect(loadApplications).not.toHaveBeenCalled();
  });

  it('TC-R1-132-03 the card has the name, the number, the date and the fee in each language', async () => {
    for (const lang of LANGS) {
      const root = await pageAt('2024-03-03T06:30:00.000Z', lang);
      const [open, coming] = Array.from(root.querySelectorAll('article'));
      const text = open?.textContent ?? '';
      expect(root.querySelectorAll('h1')).toHaveLength(1);
      expect(text).toContain('KPCONSLADYCONS24');
      expect(text).toContain(t(lang, 'home.open.lastDate'));
      expect(text).toContain(t(lang, 'home.open.fee'));
      expect(text).toContain(t(lang, 'home.open.see'));
      expect(coming?.querySelector('.rb-deadline')?.textContent).not.toContain(
        t(lang, 'home.open.lastDate'),
      );
      expect(open?.querySelector('a')?.getAttribute('href')).toBe(
        `${lang === 'bn' ? '/bn' : ''}/drives/kp_cons_2024`,
      );
      // Nothing of a candidate: no rule, no result, no start link.
      expect(root.querySelector('.rb-checks')).toBeNull();
      expect(root.textContent).not.toContain(t(lang, 'drives.start'));
      expect(root.textContent).not.toContain(t(lang, 'drives.badge.unknown'));
    }
  });

  it('TC-R1-132-04 no data and no advertisement', async () => {
    loadAdvertisements.mockResolvedValue({ status: 'unavailable' });
    expect(renderToStaticMarkup(await drivesPage('en'))).toContain(
      t('en', 'home.open.unavailable'),
    );
    loadAdvertisements.mockResolvedValue({ status: 'ok', advertisements: [] });
    expect(renderToStaticMarkup(await drivesPage('en'))).toContain(t('en', 'drives.empty'));
  });

  it('TC-R1-132-05 a session keeps the list of the candidate', async () => {
    cookieJar.token = 'a'.repeat(43);
    loadDrives.mockResolvedValue({ status: 'ok', value: { drives: [] } });
    loadApplications.mockResolvedValue({ status: 'ok', value: { applications: [] } });
    await drivesPage('en');
    expect(loadAdvertisements).not.toHaveBeenCalled();
  });
});
