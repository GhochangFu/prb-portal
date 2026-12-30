// @vitest-environment jsdom
// The public advertisement page (R1-103) as the server renders it.
import { type Lang, t } from '@prb/ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdvertisementView } from '../lib/public-drives.server.js';
import {
  CERT_AD,
  D4_ADS,
  EDIT_WINDOW,
  EFR_AD,
  adAt,
  adFacts,
  testAd,
} from './advertisement-fixtures.js';
import { C0U, C2, CE } from './home-fixtures.js';
import { C1 } from './public-drives-fixtures.js';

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
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('../lib/public-drives.server.js', () => ({ loadAdvertisement: vi.fn() }));
vi.mock('../lib/account-api.server.js', () => ({ homeSessionUser: vi.fn() }));

const { AdvertScreen } = await import('../components/advert/AdvertScreen.js');
const { advertMetadata, advertPage } = await import('../components/advert/page.js');
const loadAdvertisement = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadAdvertisement,
);
const homeSessionUser = vi.mocked((await import('../lib/account-api.server.js')).homeSessionUser);

const NBSP = '\u00a0';
const LANGS: readonly Lang[] = ['en', 'bn'];

type Ad = Parameters<typeof AdvertScreen>[0]['advertisement'];

function show(lang: Lang, advertisement: Ad, clock: string, signedIn = false): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(
    createElement(AdvertScreen, { lang, signedIn, advertisement, now: new Date(clock) }),
  );
  return root;
}

function all(root: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

/** The text with normal spaces. */
function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replaceAll(NBSP, ' ');
}

/** The card with this heading, or undefined. */
function card(root: HTMLElement, heading: string): HTMLElement | undefined {
  return all(root, 'section').find((section) => textOf(section.querySelector('h2')) === heading);
}

/** `name: value` of each line of a card or of the tiles. */
function rowsOf(root: HTMLElement | undefined): string[] {
  if (root === undefined) return [];
  return all(root, 'dl > div').map((row) => {
    const values = Array.from(row.querySelectorAll('dd'), textOf);
    return `${textOf(row.querySelector('dt'))}: ${values.join(' / ')}`;
  });
}

const tilesOf = (root: HTMLElement): string[] => rowsOf(all(root, '.rb-home-hero')[0]);

/** The actions of the banner: `href text`. */
const actionsOf = (root: HTMLElement): string[] =>
  all(root, '.rb-home-hero-actions a').map((a) => `${a.getAttribute('href') ?? ''} ${textOf(a)}`);

/** No empty list, card or table line in the page. */
function expectNoEmptyPart(root: HTMLElement): void {
  for (const part of all(root, 'ul, ol, dl, dl > div, dt, dd, li, section, h1, h2, p')) {
    expect(textOf(part).trim(), part.outerHTML).not.toBe('');
  }
}

afterEach(() => {
  cookieJar.token = undefined;
});

describe('the advertisement page', () => {
  it('TC-R1-103-21 an open drive for a visitor', () => {
    const root = show('en', adAt(adFacts('wbp_si_2024'), C1), C1);
    expect(all(root, 'h1').map(textOf)).toEqual(['WBP SI / LSI 2024']);
    expect(textOf(all(root, '.rb-home-pill')[0])).toBe('Open now');
    expect(textOf(root)).toContain('Advertisement no. SUBINSP2024');
    expect(tilesOf(root)).toEqual([
      'Last date: 7 April 2024, 11:59 pm',
      'Time left: 1 day',
      'Application fee: ₹20 to ₹270, by category',
      'Date for the age limits: 1 January 2024',
    ]);
    expect(actionsOf(root)).toEqual([
      '/log-in?returnTo=%2Fdrives%2Fwbp_si_2024%2Fapply Log in to apply',
      '/sign-up Sign up',
    ]);
    expect(all(root, 'nav a').map((a) => a.getAttribute('href'))).toEqual(['/']);
    expect(rowsOf(card(root, 'Important dates'))).toEqual([
      'Applications open: 9 March 2024, 6:00 am',
      'Last date to apply and pay: 7 April 2024, 11:59 pm',
      'Date for the age limits: 1 January 2024',
    ]);
    expect(all(root, 'time').map((time) => time.getAttribute('datetime'))).toContain(
      '2024-04-07T18:29:59.000Z',
    );
    expect(rowsOf(card(root, 'Who can apply'))).toEqual([
      'Gender: Male, Female, Transgender',
      'Category: General, EWS, OBC-A, OBC-B, OBC, SC, ST',
    ]);
    const fee = card(root, 'Application fee');
    expect(rowsOf(fee)).toEqual([
      'Category is SC or ST: ₹20',
      'Category is General or EWS or OBC-A or OBC-B or OBC: ₹270',
    ]);
    expect(textOf(fee)).toContain('If more than one line fits you, the first one applies.');
    const age = card(root, 'Age limits');
    expect(textOf(age)).toContain('Your age is counted on 1 January 2024.');
    expect(rowsOf(age)).toHaveLength(10);
    expect(rowsOf(age)[4]).toBe(
      'Category is General or EWS and Gender is Male or Female: 20 to 30 years',
    );
    expect(all(card(root, 'Other rules') as HTMLElement, 'li').map(textOf)[0]).toBe(
      'If State of domicile is not West Bengal, then Category is General',
    );
    const files = card(root, 'Photo, signature and documents');
    expect(rowsOf(files)).toEqual([
      'Photograph: JPEG, 10 KB to 50 KB, 138 x 177 px',
      'Signature: JPEG, 10 KB to 30 KB, 350 x 90 px',
    ]);
    expect(textOf(files)).toContain('You do not upload any other document');
    expect(textOf(root)).toContain('This page is a summary.');
    expect(textOf(root)).not.toContain('does not show every rule');
    expect(root.innerHTML).not.toMatch(/<(form|input|script|button)/);
    expectNoEmptyPart(root);
  });

  it('TC-R1-103-22 an open drive for a candidate: only the actions change', () => {
    for (const lang of LANGS) {
      const base = lang === 'bn' ? '/bn' : '';
      const advertisement = adAt(adFacts('wbp_si_2024'), C1);
      const visitor = show(lang, advertisement, C1);
      const candidate = show(lang, advertisement, C1, true);
      expect(actionsOf(candidate)).toEqual([
        `${base}/drives/wbp_si_2024/apply ${t(lang, 'drives.start')}`,
      ]);
      for (const root of [visitor, candidate]) {
        expect(all(root, '.rb-btn-primary')).toHaveLength(1);
        for (const element of all(root, '.rb-home-hero-actions')) element.remove();
      }
      expect(candidate.innerHTML).toBe(visitor.innerHTML);
    }
  });

  it('TC-R1-103-23 a drive that opens soon, a closed drive and the edit window', () => {
    const soon = show('en', adAt(adFacts('wbp_si_2024'), C0U), C0U, true);
    expect(textOf(all(soon, '.rb-home-pill')[0])).toBe('Opens soon');
    expect(textOf(soon)).toContain('You can apply from 9 March 2024, 6:00 am.');
    expect(actionsOf(soon)).toEqual([]);
    expect(tilesOf(soon).join()).not.toContain('Time left');

    const closed = show('en', adAt(adFacts('kp_si_2023'), C1), C1);
    expect(textOf(all(closed, '.rb-home-pill')[0])).toBe('Closed');
    expect(textOf(closed)).toMatch(/Applications for this drive closed on \d+ \w+ 2023/);
    expect(actionsOf(closed)).toEqual([]);
    expect(tilesOf(closed).join()).not.toContain('Time left');
    expect(rowsOf(card(closed, 'Age limits'))).toHaveLength(3);

    const facts = testAd({ editWindow: EDIT_WINDOW });
    for (const [clock, state] of [
      [C2, 'Not open yet'],
      [CE, 'Open now'],
      ['2024-04-14T18:30:00.000Z', 'Closed'],
    ] as const) {
      const root = show('en', adAt(facts, clock), clock);
      expect(rowsOf(card(root, 'Important dates')), clock).toContain(
        `Edit window: 8 April 2024 to 14 April 2024 / ${state}`,
      );
    }
  });

  it('TC-R1-103-24 the parts that a drive does not have, and the other forms', () => {
    const none = show(
      'en',
      adAt(
        testAd({ fee: null, fees: [], ages: [], ageOn: null, rules: [], choices: [], posts: [] }),
        C2,
      ),
      C2,
    );
    for (const heading of ['Application fee', 'Age limits', 'Other rules', 'Who can apply']) {
      expect(card(none, heading), heading).toBeUndefined();
    }
    expect(card(none, 'Posts and vacancies')).toBeUndefined();
    expect(tilesOf(none)).toHaveLength(2);
    expectNoEmptyPart(none);

    const row = { who: null, minServiceYears: null, minAgeAfterService: null };
    const who = { en: 'Category is SC', bn: 'শ্রেণি হল তফসিলি জাতি' };
    const file = { contentTypes: ['application/pdf'], minBytes: 10_240, maxBytes: 102_400 };
    const one = show(
      'en',
      adAt(
        testAd({
          names: { en: '<b>x</b> & "y"', bn: 'খ' },
          fee: { minPaise: 0, maxPaise: 0 },
          fees: [{ who: null, paise: 0 }],
          ages: [
            { ...row, who, minYears: 18, maxYears: 40, minServiceYears: 3, minAgeAfterService: 17 },
            { ...row, minYears: 18, maxYears: 27 },
          ],
          moreRules: true,
          rules: [],
          documents: [
            { label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' }, when: who, file },
            { label: { en: '<i>Mark sheet</i>', bn: 'মার্কশিট' }, when: null, file },
          ],
          posts: [
            { names: { en: 'Constable', bn: 'কনস্টেবল' }, total: 11_749 },
            { names: { en: 'Lady Constable', bn: 'লেডি কনস্টেবল' }, total: 1 },
          ],
          newVersionAt: '2024-03-20T05:00:00.000Z',
        }),
        C2,
      ),
      C2,
    );
    expect(all(one, 'b, i')).toEqual([]);
    expect(textOf(all(one, 'h1')[0])).toBe('<b>x</b> & "y"');
    // R1-151 (owner answer of 2026-12-30): a drive with no fee has no fee tile and no fee card.
    expect(textOf(one)).not.toMatch(/\bfee\b/i);
    expect(card(one, 'Application fee')).toBeUndefined();
    expect(rowsOf(card(one, 'Age limits'))).toEqual([
      'Category is SC: 18 to 40 years / Minimum service in years: 3 / Minimum age after the years of service are taken off: 17',
      'All other candidates: 18 to 27 years',
    ]);
    // A drive with no fee has no payment.
    expect(rowsOf(card(one, 'Important dates'))).toEqual([
      'Applications open: 7 March 2024, 12:00 am',
      'Last date to apply: 5 April 2024, 11:59 pm',
      'Date for the age limits: 1 January 2024',
      'New version published: 20 March 2024',
    ]);
    expect(textOf(card(one, 'Other rules'))).toContain('This page does not show every rule.');
    expect(rowsOf(card(one, 'Posts and vacancies'))).toEqual([
      'Constable: 11,749',
      'Lady Constable: 1',
    ]);
    const files = card(one, 'Photo, signature and documents');
    expect(rowsOf(files).slice(2)).toEqual([
      'Caste certificate: PDF, 10 KB to 100 KB / Category is SC',
      '<i>Mark sheet</i>: PDF, 10 KB to 100 KB',
    ]);
    expect(textOf(files)).not.toContain('any other document');
    expectNoEmptyPart(one);

    const offline = show('en', adAt(testAd({ fees: [{ who: null, paise: null }] }), C2), C2);
    expect(rowsOf(card(offline, 'Application fee'))).toEqual(['All candidates: Not paid online']);
  });

  it('TC-R1-103-24 (service) a later line with no minimum service can apply', () => {
    // Rule O4 of the rule engine (evaluateAge): the normal band wins inside its age limits.
    const row = { who: null, minServiceYears: null, minAgeAfterService: null };
    const service = { ...row, minYears: 18, maxYears: 40, minServiceYears: 3 };
    const normal = { ...row, minYears: 18, maxYears: 30 };
    for (const lang of LANGS) {
      const note = t(lang, 'advert.normalRow');
      expect(note).not.toBe('');
      const ageCard = (ages: Ad['ages']): string =>
        textOf(card(show(lang, adAt(testAd({ ages }), C2), C2), t(lang, 'advert.age')));
      expect(ageCard([service, normal])).toContain(note);
      expect(
        ageCard([{ ...service, minServiceYears: null, minAgeAfterService: 18 }, normal]),
      ).toContain(note);
      // No service line, or no later line with no service rule: the note is not true.
      expect(ageCard([normal, normal])).not.toContain(note);
      expect(ageCard([normal, service])).not.toContain(note);
      expect(ageCard([service])).not.toContain(note);
    }
    // The drives of the repository with such lines.
    const kp = show('en', adAt(adFacts('kp_cons_2024'), C1), C1);
    expect(textOf(card(kp, 'Age limits'))).toContain(t('en', 'advert.normalRow'));
    const si = show('en', adAt(adFacts('wbp_si_2024'), C1), C1);
    expect(textOf(card(si, 'Age limits'))).not.toContain(t('en', 'advert.normalRow'));
  });

  it('TC-R1-103-25 the Bengali page has no Latin text', () => {
    const edit = testAd({
      editWindow: EDIT_WINDOW,
      posts: [{ names: { en: 'P', bn: 'কনস্টেবল' }, total: 1200 }],
      newVersionAt: '2024-03-20T05:00:00.000Z',
    });
    for (const facts of [...D4_ADS, EFR_AD, edit]) {
      for (const clock of [C0U, C2, C1]) {
        const root = show('bn', adAt(facts, clock), clock);
        expect(textOf(root.querySelector('.rb-id')?.closest('[lang="en"]'))).toBe(
          facts.advertisementNo,
        );
        for (const element of all(root, '[lang="en"]')) element.remove();
        expect(textOf(root), facts.driveCode).not.toMatch(/[A-Za-z0-9]/);
        for (const link of all(root, 'a')) {
          expect(link.getAttribute('href')).toMatch(/^\/bn(\/|$)/);
        }
      }
    }
  });

  it('TC-R1-103-27 the title, the error states and the session', async () => {
    const ok = (code: string): AdvertisementView => ({
      status: 'ok',
      nowMs: Date.parse(C1),
      advertisement: adAt(adFacts(code), C1),
    });
    const props = { params: Promise.resolve({ code: 'wbp_si_2024' }) };
    loadAdvertisement.mockResolvedValue(ok('wbp_si_2024'));
    expect(await advertMetadata(props, 'en')).toEqual({
      title: 'WBP SI / LSI 2024 – Advertisements – WBPRB',
    });
    const names = adFacts('wbp_si_2024').names;
    expect(await advertMetadata(props, 'bn')).toEqual({
      title: `${names.bn} – বিজ্ঞপ্তি – WBPRB`,
    });
    homeSessionUser.mockResolvedValue(undefined);
    expect(renderToStaticMarkup(await advertPage(props, 'en'))).toContain('Log in to apply');
    expect(homeSessionUser).toHaveBeenLastCalledWith(undefined);
    cookieJar.token = 'token-1';
    homeSessionUser.mockResolvedValue({ name: 'A', registrationNo: 'R' });
    expect(renderToStaticMarkup(await advertPage(props, 'en'))).not.toContain('Log in to apply');
    expect(homeSessionUser).toHaveBeenLastCalledWith('token-1');
    expect(loadAdvertisement).toHaveBeenLastCalledWith('wbp_si_2024');

    loadAdvertisement.mockResolvedValue({ status: 'not_found' });
    await expect(advertPage(props, 'en')).rejects.toThrow('NOT_FOUND');
    expect(await advertMetadata(props, 'en')).toEqual({});

    loadAdvertisement.mockResolvedValue({ status: 'unavailable' });
    for (const lang of LANGS) {
      const html = renderToStaticMarkup(await advertPage(props, lang));
      expect(html).toContain(t(lang, 'advert.unavailable'));
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(await advertMetadata(props, lang)).toEqual({
        title: `${t(lang, 'drives.title')} – WBPRB`,
      });
    }
  });
});

describe('R1-153 the documents on the page of the advertisement', () => {
  const CERT = CERT_AD.documents;
  const clock = '2024-03-20T10:00:00+05:30';
  const rowsOf = (root: HTMLElement): HTMLElement[] =>
    all(root, '#ad-files ~ dl > div, section[aria-labelledby="ad-files"] dl > div');

  it('TC-R1-153-81 each document has a row, with its condition and its caption', () => {
    for (const lang of LANGS) {
      const root = show(lang, adAt(testAd({ documents: CERT }), clock), clock);
      const rows = rowsOf(root).map((row) => textOf(row));
      // The photo, the signature and each document of the drive file.
      expect(rows).toHaveLength(CERT.length + 2);
      CERT.forEach((document, index) => {
        const row = rows[index + 2] ?? '';
        expect(row).toContain(document.label[lang]);
        if (document.when !== null) expect(row).toContain(document.when[lang]);
        if (document.caption !== undefined) expect(row).toContain(document.caption[lang]);
      });
      // The facts of the EWS certificate are there 1 time: only the caption has them.
      const captions = CERT.filter((document) => document.caption !== undefined);
      expect(captions).toHaveLength(1);
      expect(textOf(root).split(captions[0]?.caption?.[lang] ?? '-')).toHaveLength(2);
      expect(textOf(root)).not.toContain(t(lang, 'ews.certificate'));
    }
  });

  it('TC-R1-153-81 a document with no caption has no more line than before', () => {
    const documents = CERT.map(({ label, when, file }) => ({ label, when, file }));
    const root = show('en', adAt(testAd({ documents }), clock), clock);
    documents.forEach((document, index) => {
      const lines = rowsOf(root)[index + 2]?.querySelectorAll('dd').length;
      expect(lines, document.label.en).toBe(document.when === null ? 1 : 2);
    });
  });
});
