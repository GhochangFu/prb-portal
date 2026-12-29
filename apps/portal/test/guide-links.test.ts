// @vitest-environment jsdom
// The links to the advertisement and to the guide "How to apply" after the log-in (R1-150): the list
// of the advertisements, the Help box of the application form, My applications and the help page.
import { rmSync } from 'node:fs';
import type { DriveListItem, ProfileSection } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { languageHref, t, type Lang } from '@prb/ui';
import { cleanup, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuideStep } from '../lib/guide-format.js';
import { D4_ADS, adAt } from './advertisement-fixtures.js';
import { draftView, driveItem } from './apply-fixtures.js';
import { GUIDE_CODE, guideJson, guidesCopy, writeGuide } from './guide-fixtures.js';

const cookieJar = vi.hoisted(() => ({ reads: 0 }));
vi.mock('next/headers', () => ({
  cookies: () => {
    cookieJar.reads += 1;
    return Promise.resolve({ get: (name: string) => ({ name, value: 'a'.repeat(43) }) });
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('../lib/public-drives.server.js', () => ({ loadAdvertisements: vi.fn() }));
vi.mock(import('../lib/candidate-api.server.js'), async (original) => ({
  ...(await original()),
  loadApplications: vi.fn(),
  loadApplicationEdit: vi.fn(),
  loadDraft: vi.fn(),
  loadDrives: vi.fn(),
}));
vi.mock(import('../lib/guides.server.js'), async (original) => {
  const real = await original();
  return {
    ...real,
    drivesWithGuide: vi.fn(real.drivesWithGuide),
    loadGuide: vi.fn(real.loadGuide),
  };
});

const api = await import('../lib/candidate-api.server.js');
const guides = await import('../lib/guides.server.js');
const loadAdvertisements = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadAdvertisements,
);
const { DrivesScreen, drivesPage } = await import('../components/drives/DrivesScreen.js');
const { ApplicationsScreen, applicationsPage } =
  await import('../components/applications/ApplicationsScreen.js');
const { applyPage } = await import('../components/apply/ApplyScreen.js');
const { helpPage } = await import('../components/text-page/pages.js');

const LANGS: readonly Lang[] = ['en', 'bn'];
const CODE = GUIDE_CODE;
const NAMES = { en: 'Test drive', bn: 'পরীক্ষামূলক ড্রাইভ' };
const base = (lang: Lang, code = CODE): string => `${lang === 'bn' ? '/bn' : ''}/drives/${code}`;

const drive = (changes: Partial<DriveListItem> = {}): DriveListItem =>
  driveItem(undefined, { driveCode: CODE, names: NAMES, ...changes });

function application(changes: Partial<ApplicationListItem> = {}): ApplicationListItem {
  return {
    driveCode: CODE,
    names: NAMES,
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    changedAt: '2024-03-10T06:30:00.000Z',
    nextAction: { kind: 'continue', href: `/drives/${CODE}/apply` },
    ...changes,
  };
}
const SENT = application({
  applicationNo: 'ER000002',
  state: 'submitted',
  paymentState: 'not_required',
  nextAction: { kind: 'download', href: `/candidate/v1/drives/${CODE}/application/pdf` },
});

const eligibility = (
  overall: DriveListItem['eligibility']['overall'],
  missingSections: ProfileSection[] = [],
): DriveListItem['eligibility'] => ({ overall, missingSections, rules: [] });

/** Each state of a card: the drive, the application, and the text and variant of its main button. */
const STATES: Readonly<
  Record<
    string,
    {
      drive: DriveListItem;
      own?: ApplicationListItem;
      main: 'drives.start' | 'applications.action.continue' | 'applications.action.view' | null;
    }
  >
> = {
  'can apply': { drive: drive(), main: 'drives.start' },
  'not eligible': {
    drive: drive({ eligibility: eligibility('not_eligible'), canStart: false }),
    main: null,
  },
  'profile not complete': {
    drive: drive({ eligibility: eligibility('profile_incomplete', ['address']), canStart: false }),
    main: null,
  },
  'opens soon': { drive: drive({ window: 'upcoming', canStart: false }), main: null },
  draft: { drive: drive(), own: application(), main: 'applications.action.continue' },
  'draft with no action': {
    drive: drive(),
    own: application({ nextAction: { kind: 'none' } }),
    main: null,
  },
  submitted: { drive: drive(), own: SENT, main: 'applications.action.view' },
};

/** The first card of a page. */
function cardOf(element: ReactElement): HTMLElement {
  const card = render(element).container.querySelector('article');
  if (card === null) throw new Error('no card');
  return card;
}

const list = (lang: Lang, state: (typeof STATES)[string], withGuide: readonly string[]) =>
  createElement(DrivesScreen, {
    lang,
    drives: [state.drive],
    applications: state.own === undefined ? [] : [state.own],
    guides: new Set(withGuide),
  });

const linkTo = (root: ParentNode, href: string): HTMLAnchorElement | null =>
  root.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);

function dom(element: ReactElement): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(element);
  return root;
}

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = guidesCopy();
  vi.stubEnv('GUIDES_DIR', dir);
  lines = [];
  cookieJar.reads = 0;
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    lines.push(String(line));
    return true;
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('the list of the advertisements after the log-in', () => {
  for (const [name, state] of Object.entries(STATES)) {
    it(`TC-R1-150-01 ${name}: the link to the advertisement, and the main button as before`, () => {
      for (const lang of LANGS) {
        const card = cardOf(list(lang, state, []));
        const advert = linkTo(card, base(lang));
        expect(advert?.textContent, lang).toBe(`${t(lang, 'home.open.see')}: ${NAMES[lang]}`);
        expect(advert?.className, lang).toContain('rb-btn-tertiary');
        expect(linkTo(card, `${base(lang)}/how-to-apply`), lang).toBeNull();
        const main = Array.from(
          card.querySelectorAll('.rb-card-foot .rb-btn:not(.rb-btn-tertiary)'),
          (button) => `${button.className} ${button.textContent}`,
        );
        const variant = name === 'submitted' ? 'secondary' : 'primary';
        expect(main, lang).toEqual(
          state.main === null
            ? []
            : [`rb-btn rb-btn-${variant} ${t(lang, state.main)} ${NAMES[lang]}`],
        );
        // The status and the number stay.
        expect(card.querySelectorAll('.rb-drive-badge .rb-badge'), lang).toHaveLength(1);
        expect(card.textContent.includes('ER000002'), lang).toBe(name === 'submitted');
        cleanup();
      }
    });

    it(`TC-R1-150-02 ${name}: the link to the guide only for a drive with a guide`, () => {
      for (const lang of LANGS) {
        const card = cardOf(list(lang, state, [CODE]));
        const guide = linkTo(card, `${base(lang)}/how-to-apply`);
        expect(guide?.textContent, lang).toBe(`${t(lang, 'guide.link')}: ${NAMES[lang]}`);
        expect(guide?.querySelector('.rb-sr')?.textContent, lang).toBe(`: ${NAMES[lang]}`);
        expect(guide?.className, lang).toContain('rb-btn-tertiary');
        expect(linkTo(card, base(lang)), lang).not.toBeNull();
        expect(card.querySelectorAll('.rb-card-foot .rb-btn-primary').length, lang).toBe(
          state.main === null || name === 'submitted' ? 0 : 1,
        );
        cleanup();
        // The guide of another drive.
        expect(
          linkTo(cardOf(list(lang, state, ['t_other'])), `${base(lang)}/how-to-apply`),
        ).toBeNull();
        cleanup();
      }
    });
  }

  it('TC-R1-150-03 a drive with a guide has the link; no guide and a damaged guide only hide it', async () => {
    vi.mocked(api.loadApplications).mockResolvedValue({
      status: 'ok',
      value: { applications: [] },
    });
    vi.mocked(api.loadDrives).mockResolvedValue({
      status: 'ok',
      value: { drives: [drive(), drive({ driveCode: 't_none' })] },
    });
    const root = dom(await drivesPage('en'));
    expect(guides.drivesWithGuide).toHaveBeenCalledExactlyOnceWith([CODE, 't_none']);
    expect(linkTo(root, `${base('en')}/how-to-apply`)).not.toBeNull();
    expect(linkTo(root, `${base('en', 't_none')}/how-to-apply`)).toBeNull();
    expect(linkTo(root, base('en', 't_none'))).not.toBeNull();
    expect(lines).toEqual([]);

    writeGuide(dir, '{"damaged');
    const damaged = dom(await drivesPage('en'));
    expect(damaged.querySelectorAll('article')).toHaveLength(2);
    expect(linkTo(damaged, `${base('en')}/how-to-apply`)).toBeNull();
    expect(linkTo(damaged, base('en'))).not.toBeNull();
    expect(lines).toHaveLength(1);
  });

  it('TC-R1-150-03 the helper gives only the drives with a correct guide', async () => {
    expect(await guides.drivesWithGuide([CODE, 't_none', '../x'])).toEqual(new Set([CODE]));
    expect(await guides.drivesWithGuide([])).toEqual(new Set());
    vi.stubEnv('GUIDES_DIR', undefined);
    expect(await guides.drivesWithGuide([CODE])).toEqual(new Set());
  });
});

describe('the Help box of the application form', () => {
  const [first] = guideJson().steps as [GuideStep, ...GuideStep[]];
  /** The test guide with other step IDs. The pictures of a step are not a part of these tests. */
  function guideWith(ids: readonly string[]): ReturnType<typeof guideJson> {
    return { ...guideJson(), steps: ids.map((id) => ({ ...first, id })) };
  }
  const GUIDE = guideWith(['form-personal', 'form-service', 'photo', 'documents', 'submitted']);

  async function help(lang: Lang, section?: string): Promise<HTMLAnchorElement[]> {
    const root = dom(await applyPage(lang, CODE, section));
    return Array.from(root.querySelectorAll<HTMLAnchorElement>('.rb-sidelinks a'));
  }

  beforeEach(() => {
    vi.mocked(api.loadDraft).mockResolvedValue({
      status: 'ok',
      value: draftView(undefined, { driveCode: CODE }),
    });
  });

  it('TC-R1-150-05 "How to apply" opens the step of the section in a new tab', async () => {
    vi.mocked(guides.loadGuide).mockResolvedValue(GUIDE);
    for (const lang of LANGS) {
      for (const [section, anchor] of [
        ['personal', '#step-form-personal'],
        ['service', '#step-form-service'],
        // The guide has no step for this section: the top of the guide.
        ['education', ''],
        ['uploads', '#step-photo'],
      ] as const) {
        const links = await help(lang, section);
        const how = links[1];
        expect(how?.getAttribute('href'), section).toBe(`${base(lang)}/how-to-apply${anchor}`);
        expect(how?.target, section).toBe('_blank');
        expect(how?.rel, section).toBe('noopener');
        expect(how?.textContent, section).toBe(`${t(lang, 'nav.how')} (${t(lang, 'side.newTab')})`);
        expect(links.filter((_, index) => index !== 1).map((a) => a.getAttribute('href'))).toEqual(
          ['/help#information', '/help#faq', '/help#query'].map((path) => languageHref(path, lang)),
        );
      }
    }
  });

  it('TC-R1-150-06 with no guide: the general help, in the same tab', async () => {
    vi.mocked(guides.loadGuide).mockResolvedValue(null);
    for (const lang of LANGS) {
      const [, how] = await help(lang, 'personal');
      expect(how?.getAttribute('href')).toBe(languageHref('/help#how', lang));
      expect(how?.hasAttribute('target')).toBe(false);
      expect(how?.textContent).toBe(t(lang, 'nav.how'));
    }
  });

  it('TC-R1-150-07 the page reads the guide 1 time; the submitted page and the edit page have it', async () => {
    vi.mocked(guides.loadGuide).mockResolvedValue(GUIDE);
    await help('en');
    expect(guides.loadGuide).toHaveBeenCalledExactlyOnceWith(CODE);
    const sent = draftView(undefined, {
      driveCode: CODE,
      state: 'submitted',
      applicationNo: 'ER000002',
      submittedAt: '2024-03-10T06:30:00.000Z',
    });
    vi.mocked(api.loadDraft).mockResolvedValue({ status: 'ok', value: sent });
    expect((await help('en'))[1]?.getAttribute('href')).toBe(
      `${base('en')}/how-to-apply#step-submitted`,
    );
    vi.mocked(api.loadApplicationEdit).mockResolvedValue({
      status: 'ok',
      value: {
        applicationNo: 'ER000002',
        version: 1,
        window: 'closed',
        held: false,
        cancelled: false,
        editsUsed: 0,
        editsLeft: 1,
        uploads: [],
        view: sent,
      },
    });
    // No step of the guide is for the edit.
    expect((await help('en', 'edit'))[1]?.getAttribute('href')).toBe(`${base('en')}/how-to-apply`);
  });
});

describe('My applications', () => {
  it('TC-R1-150-08 only a draft with a guide has the link to the guide', () => {
    for (const lang of LANGS) {
      const show = (item: ApplicationListItem, withGuide: readonly string[]): Element | null =>
        linkTo(
          cardOf(
            createElement(ApplicationsScreen, {
              lang,
              applications: [item],
              guides: new Set(withGuide),
            }),
          ),
          `${base(lang)}/how-to-apply`,
        );
      for (const draft of [application(), application({ nextAction: { kind: 'none' } })]) {
        const link = show(draft, [CODE]);
        expect(link?.textContent).toBe(`${t(lang, 'guide.link')}: ${NAMES[lang]}`);
        expect(link?.className).toContain('rb-btn-tertiary');
        cleanup();
        expect(show(draft, [])).toBeNull();
        cleanup();
      }
      expect(show(SENT, [CODE])).toBeNull();
      cleanup();
    }
  });

  it('TC-R1-150-08 the page asks only for the guides of the drafts', async () => {
    vi.mocked(api.loadApplications).mockResolvedValue({
      status: 'ok',
      value: { applications: [application(), { ...SENT, driveCode: 't_sent' }] },
    });
    const root = dom(await applicationsPage('en'));
    expect(guides.drivesWithGuide).toHaveBeenCalledExactlyOnceWith([CODE]);
    expect(linkTo(root, `${base('en')}/how-to-apply`)).not.toBeNull();
  });
});

describe('the part "How to apply" of the help page', () => {
  /** kp_cons_2024 is open, wbp_cons_2024 and wbp_si_2024 open soon, kp_si_2023 is closed. */
  const CLOCK = '2024-03-03T06:30:00.000Z';
  const has = (...codes: string[]): void => {
    vi.mocked(guides.drivesWithGuide).mockImplementation((asked) =>
      Promise.resolve(new Set(asked.filter((code) => codes.includes(code)))),
    );
  };
  const partOf = (root: HTMLElement): Element | null | undefined =>
    root.querySelector('#how')?.closest('section');
  const linksOf = (root: HTMLElement): string[] =>
    Array.from(
      root.querySelectorAll('a[href*="/how-to-apply"]'),
      (a) => a.getAttribute('href') ?? '',
    );

  beforeEach(() => {
    loadAdvertisements.mockResolvedValue({
      status: 'ok',
      advertisements: D4_ADS.map((facts) => adAt(facts, CLOCK)),
    });
  });

  it('TC-R1-150-10 1 link for each open or coming drive that has a guide, and the general steps', async () => {
    has('wbp_cons_2024', 'kp_cons_2024', 'kp_si_2023');
    for (const lang of LANGS) {
      const root = dom(await helpPage(lang));
      const part = partOf(root);
      expect(linksOf(root)).toEqual([
        `${base(lang, 'kp_cons_2024')}/how-to-apply`,
        `${base(lang, 'wbp_cons_2024')}/how-to-apply`,
      ]);
      const links = Array.from(part?.querySelectorAll('a[href*="/how-to-apply"]') ?? []);
      expect(links).toHaveLength(2);
      const name = D4_ADS.find(({ driveCode }) => driveCode === 'kp_cons_2024')?.names[lang] ?? '';
      expect(links[0]?.textContent).toBe(t(lang, 'guide.for', { name }));
      expect(part?.querySelectorAll('ol.rb-text-steps > li')).toHaveLength(7);
      // The Bengali page shows the English text of the help, and this list in Bengali.
      expect(links[0]?.closest('[lang]')?.getAttribute('lang') ?? lang).toBe(lang);
    }
    // The page knows the closed drive, but does not show it.
    expect(vi.mocked(guides.drivesWithGuide).mock.calls[0]?.[0]).toEqual([
      'kp_cons_2024',
      'wbp_cons_2024',
      'wbp_si_2024',
    ]);
  });

  it('TC-R1-150-11 no guide, and no answer of the public list: no list, and no session read', async () => {
    has();
    const none = renderToStaticMarkup(await helpPage('en'));
    expect(none).not.toContain('/how-to-apply');
    expect(none).not.toContain(t('en', 'guide.link'));
    expect(none).toContain('id="how"');
    has('kp_cons_2024');
    loadAdvertisements.mockResolvedValue({ status: 'unavailable' });
    expect(renderToStaticMarkup(await helpPage('en'))).toBe(none);
    expect(cookieJar.reads).toBe(0);
    expect(api.loadApplications).not.toHaveBeenCalled();
  });
});
