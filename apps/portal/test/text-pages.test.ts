// @vitest-environment jsdom
// R1-104: the help page, About us, the policies and the sitemap as the server renders them.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type BoardSettings,
  type GatedPage,
  type Lang,
  languageHref,
  loadSiteSettings,
  PORTAL_ROUTES,
  PortalFooter,
  PortalHeader,
  t,
} from '@prb/ui';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpLine } from '../components/account/FormParts.js';
import { helpLinksOf } from '../components/apply/steps.js';
import { SitemapPage } from '../components/text-page/SitemapPage.js';
import { TextPage } from '../components/text-page/TextPage.js';
import {
  committedTexts,
  loadTexts,
  type PageText,
  type PageTexts,
  publicPages,
  shownText,
  type TextName,
} from '../lib/page-texts.js';
import { type TextSettings, textSettings } from '../lib/portal-env.js';
import { SITE_PAGES } from '../lib/site-map.js';
import { DRAFT, F_ALL, F_BOTH, F_EN, GATED, pathOf } from './page-texts-fixtures.js';

const LANGS: readonly Lang[] = ['en', 'bn'];
const ANCHORS = ['information', 'query', 'feedback', 'how', 'faq'];
const SETTINGS = loadSiteSettings();
// The test runs in apps/portal (jsdom gives import.meta.url no file path).
const portalDir = process.cwd();

function dom(element: ReactElement): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(element);
  return root;
}

function page(
  name: TextName,
  lang: Lang,
  options: {
    texts?: PageTexts;
    drafts?: boolean;
    settings?: BoardSettings;
    times?: TextSettings;
  } = {},
): HTMLElement {
  const {
    texts = committedTexts(),
    drafts = false,
    settings = SETTINGS,
    times = textSettings(),
  } = options;
  const shown = shownText(texts, name, lang, drafts);
  if (shown === undefined) throw new Error(`${name} ${lang} does not show`);
  return dom(createElement(TextPage, { name, lang, shown, settings, times }));
}

function footer(lang: Lang, pages: readonly GatedPage[], settings = SETTINGS): HTMLElement {
  return dom(
    createElement(PortalFooter, {
      lang,
      settings,
      lastUpdated: '2026-12-24',
      publicPages: pages,
    }),
  );
}

function sitemap(lang: Lang, pages: readonly GatedPage[]): HTMLElement {
  return dom(createElement(SitemapPage, { lang, pages }));
}

function hrefs(root: HTMLElement): string[] {
  return [...root.querySelectorAll('a')].map((link) => link.getAttribute('href') ?? '');
}

function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function byId(root: HTMLElement, id: string): Element {
  const found = root.querySelectorAll(`[id="${id}"]`);
  expect(found, `#${id}`).toHaveLength(1);
  const [element] = found;
  if (element === undefined) throw new Error(`no #${id}`);
  return element;
}

/** The files of a folder and its folders, from the portal folder. */
function filesOf(dir: string): string[] {
  return readdirSync(join(portalDir, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesOf(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
  );
}

const SOURCES = [
  ...filesOf('components/text-page'),
  ...['app', 'app/bn'].flatMap((dir) =>
    ['help', 'about', 'policies', 'sitemap'].flatMap((name) => filesOf(`${dir}/${name}`)),
  ),
  'lib/page-texts.ts',
  'lib/text-values.ts',
  'lib/site-map.ts',
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the languages of a text', () => {
  it('TC-R1-104-08 a Bengali page with only the English text says so in Bengali', () => {
    const root = page('privacy', 'bn', { texts: F_EN });
    const english = root.querySelector('.rb-text-body[lang="en"]');
    expect(textOf(english)).toContain('English text a');
    const line = t('bn', 'text.onlyEnglish');
    expect(textOf(root).split(line)).toHaveLength(2);
    expect(textOf(english)).not.toContain(line);
    expect(textOf(root).indexOf(line)).toBeLessThan(textOf(root).indexOf('English intro'));
    expect(textOf(root.querySelector('h1'))).toBe(t('bn', 'footer.policyPrivacy'));
    expect(textOf(root)).not.toContain('DRAFT-SENTENCE');
    expect(textOf(root)).not.toContain(t('bn', 'text.draftTitle'));
  });

  it('TC-R1-104-09 each language shows its own approved text', () => {
    const bengali = page('privacy', 'bn', { texts: F_BOTH });
    expect(textOf(bengali)).toContain('বাংলা text a');
    expect(textOf(bengali)).not.toContain(t('bn', 'text.onlyEnglish'));
    expect(bengali.querySelector('[lang]')).toBeNull();
    const english = page('privacy', 'en', { texts: F_BOTH });
    expect(textOf(english)).toContain('English text a');
    expect(textOf(english)).not.toContain('বাংলা');
    expect(english.querySelector('[lang]')).toBeNull();
  });
});

describe('the footer and the sitemap', () => {
  it('TC-R1-104-12 (portal) the footer links only to the approved pages', () => {
    for (const lang of LANGS) {
      const gated = GATED.map((name) => languageHref(pathOf(name), lang));
      const shown = (texts: PageTexts): string[] =>
        hrefs(footer(lang, publicPages(texts, false))).filter((href) => gated.includes(href));
      expect(shown(committedTexts())).toEqual([]);
      expect(shown(F_EN)).toEqual([languageHref('/policies/privacy', lang)]);
      expect(shown(F_ALL)).toEqual(gated);
    }
  });

  it('TC-R1-104-13 the sitemap has only the pages that a visitor can open', () => {
    const always = [
      '/',
      '/sign-up',
      '/log-in',
      '/reset-password',
      '/contact-request',
      '/help',
      '/sitemap',
    ];
    for (const lang of LANGS) {
      for (const [texts, gated] of [
        [committedTexts(), []],
        [F_EN, ['/policies/privacy']],
        [F_ALL, GATED.map(pathOf)],
      ] as const) {
        const root = sitemap(lang, publicPages(texts, false));
        const links = hrefs(root);
        expect([...links].sort()).toEqual(
          [...always, ...gated].map((path) => languageHref(path, lang)).sort(),
        );
        expect(new Set(links).size).toBe(links.length);
        for (const link of root.querySelectorAll('a')) expect(textOf(link)).not.toBe('');
        expect(root.querySelectorAll('h1')).toHaveLength(1);
        for (const list of root.querySelectorAll('ul')) expect(list.children.length).not.toBe(0);
      }
    }
    expect(textOf(sitemap('bn', []))).not.toMatch(/[A-Za-z]{3}/);
  });

  it('TC-R1-104-13 each page of the portal is in the sitemap or in the list of the other pages', () => {
    const paths = filesOf('app')
      .filter((file) => file.endsWith('/page.tsx') && !file.startsWith('app/bn/'))
      .map((file) => file.slice('app'.length, -'/page.tsx'.length) || '/');
    expect([...paths].sort()).toEqual([...SITE_PAGES.listed, ...SITE_PAGES.notListed].sort());
  });

  it('TC-R1-104-17 with the development setting a draft shows with the mark', () => {
    for (const lang of LANGS) {
      const mark = lang === 'en' ? 'Draft' : 'খসড়া';
      expect(t(lang, 'text.draftTitle')).toBe(mark);
      for (const name of GATED) {
        const root = page(name, lang, { drafts: true });
        expect(textOf(root.querySelector('.rb-notice-title')), name).toBe(mark);
        const body = root.querySelector('.rb-text-body');
        expect(textOf(body), name).not.toBe('');
        const notice = root.querySelector('.rb-notice') as Element;
        expect(
          notice.compareDocumentPosition(body as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
          name,
        ).not.toBe(0);
      }
      const pages = publicPages(committedTexts(), true);
      const gated = GATED.map((name) => languageHref(pathOf(name), lang));
      expect(hrefs(footer(lang, pages))).toEqual(expect.arrayContaining(gated));
      expect(hrefs(sitemap(lang, pages))).toEqual(expect.arrayContaining(gated));
      const approved = page('privacy', lang, { texts: F_EN, drafts: true });
      if (lang === 'en') expect(textOf(approved)).not.toContain(mark);
    }
    // A gap shows only below the mark, and it is an element of its own.
    const terms = page('copyright', 'en', { drafts: true });
    expect(textOf(terms.querySelector('mark'))).toMatch(/^\[GAP: /);
  });
});

describe('the help page', () => {
  it('TC-R1-104-21 the open point of the lost number is left out', () => {
    for (const lang of LANGS) {
      for (const drafts of [false, true]) {
        const text = textOf(page('help', lang, { drafts }));
        expect(text).toContain('I do not have my old mobile number');
        expect(text).toContain('Call the helpline. The staff check who you are.');
        expect(text).toMatch(/The staff check who you are\.[^?]*codes?[^?]*days/);
        expect(text).not.toMatch(/GAP|\[|\]/);
      }
    }
  });

  it('TC-R1-104-25 the contact details', () => {
    for (const lang of LANGS) {
      const root = page('help', lang);
      const contact = byId(root, 'information').closest('section') as HTMLElement;
      expect(textOf(contact.querySelector('h2'))).toBe('Contact us');
      expect(contact.querySelectorAll('h3')).toHaveLength(2);
      const lists = [...contact.querySelectorAll('ul')].map(textOf);
      expect(lists).toHaveLength(2);
      for (const value of [SETTINGS.helpline, SETTINGS.hours]) expect(lists[0]).toContain(value);
      for (const value of [
        SETTINGS.officePhone,
        SETTINGS.email,
        SETTINGS.officeHours,
        SETTINGS.address,
      ]) {
        expect(lists[1]).toContain(value);
      }
      const phones = [SETTINGS.helpline, SETTINGS.officePhone].flatMap((value) =>
        value.split(' / ').map((phone) => `tel:+91${phone.replaceAll(' ', '').replace(/^0/, '')}`),
      );
      expect(phones).toHaveLength(4);
      for (const phone of phones) expect(phone).toMatch(/^tel:\+91[1-9][0-9]{9}$/);
      expect(hrefs(contact)).toEqual([...phones, `mailto:${SETTINGS.email}`]);
      const feedback = byId(root, 'feedback').closest('section') as HTMLElement;
      expect(hrefs(feedback)).toEqual([`mailto:${SETTINGS.email}`]);
      expect(textOf(feedback)).toContain('"Portal feedback"');
      expect(textOf(root)).toContain('Never send your password or an OTP');
    }
  });

  it('TC-R1-104-26 a line with an empty contact value is left out', () => {
    const names = ['helpline', 'hours', 'officePhone', 'officeHours', 'email'] as const;
    const labels = {
      helpline: 'Helpdesk',
      hours: 'Hours',
      officePhone: 'Telephone',
      officeHours: 'Office hours',
      email: 'E-mail',
    };
    for (const empty of [...names.map((name) => [name]), names]) {
      const settings: BoardSettings = {
        ...SETTINGS,
        ...Object.fromEntries(empty.map((name) => [name, ''])),
      };
      for (const lang of LANGS) {
        const root = page('help', lang, { settings });
        const contact = byId(root, 'information').closest('section') as HTMLElement;
        const shown = [...contact.querySelectorAll('li strong')].map(textOf);
        for (const name of names) {
          expect(shown.includes(`${labels[name]}:`), `${empty.join()} ${name}`).toBe(
            !empty.some((each) => each === name),
          );
        }
        expect(textOf(contact)).toContain(SETTINGS.address);
        for (const id of ANCHORS) byId(root, id);
        for (const part of [root, footer(lang, [], settings)]) {
          expect(part.innerHTML).not.toMatch(/undefined|\{|\}|href="(tel:|mailto:)?"/);
          for (const item of part.querySelectorAll('li, a, p')) expect(textOf(item)).not.toBe('');
          for (const list of part.querySelectorAll('ul')) {
            expect(list.children.length).not.toBe(0);
          }
        }
        // No heading without a line below it.
        for (const heading of contact.querySelectorAll('h3')) {
          expect(heading.nextElementSibling?.tagName).toBe('UL');
        }
        if (empty.some((name) => name === 'email')) {
          for (const id of ['query', 'feedback']) {
            expect(textOf(byId(root, id).closest('section'))).not.toMatch(/e-mail/i);
          }
          expect(root.innerHTML).not.toContain('mailto:');
        }
        if (empty.some((name) => name === 'helpline')) {
          expect(textOf(root)).not.toContain(SETTINGS.helpline.split(' / ')[0]);
        }
      }
    }
  });

  it('TC-R1-104-50 the pages show the times and the limits of the settings', () => {
    const times: TextSettings = {
      otpTtlSeconds: 900,
      otpResendCooldownSeconds: 90,
      otpRecipientLimit: 1,
      otpRecipientWindowSeconds: 7200,
      otpRecipientDayLimit: 12,
      sessionIdleSeconds: 3600,
      sessionAbsoluteSeconds: 43200,
      loginTrustSeconds: 7776000,
    };
    const help = textOf(page('help', 'en', { times }));
    expect(help).toContain(
      'Wait 1 minute 30 seconds, then ask for a new code. A code is valid for 15 minutes. ' +
        'You can get at most 1 code in 2 hours, and at most 12 codes in a day.',
    );
    expect(help).toContain('after 1 hour with no activity, and at the latest 12 hours after');
    const privacy = textOf(page('privacy', 'en', { times, drafts: true }));
    expect(privacy).toContain('after 1 hour with no activity, and at the latest after 12 hours.');
    expect(privacy).toContain('It stays for 90 days.');
    // The language of the text gives the words: the English text on a Bengali page has English words.
    expect(textOf(page('help', 'bn', { times }))).toContain('valid for 15 minutes');
    const names = ['codeLife', 'codeWait', 'codeLimit', 'codeWindow', 'idleTime', 'sessionTime'];
    const all = [...names, 'deviceTime', 'codeDayLimit'].map((name) => `{${name}}`).join(' | ');
    const bn = { ...DRAFT, state: 'approved' as const, version: '1', approvedOn: '2027-02-20' };
    const texts = loadTexts({
      ...F_ALL,
      privacy: { en: F_ALL.privacy.en, bn: { ...bn, intro: [all] } },
    });
    expect(textOf(page('privacy', 'bn', { texts, times }))).toContain(
      '১৫ মিনিট | ১ মিনিট ৩০ সেকেন্ড | ১টি কোড | ২ ঘণ্টা | ১ ঘণ্টা | ১২ ঘণ্টা | ৯০ দিন | ১২টি কোড',
    );
  });

  it('TC-R1-104-50 no text file has a fixed value of a setting', () => {
    // The time of the PDF is not a setting: it is an estimate, as on the page `pdf.note`.
    const all = JSON.stringify(committedTexts()).replace('about 1 minute to make it', '');
    expect(all).not.toMatch(
      /[0-9০-৯]+ ?(seconds?|minutes?|hours?|days?|codes in|সেকেন্ড|মিনিট|ঘণ্টা|দিন)/,
    );
  });

  it('TC-R1-104-27 the help page has no form', () => {
    for (const lang of LANGS) {
      expect(page('help', lang).querySelector('form, input, textarea, button')).toBeNull();
    }
  });

  it('TC-R1-104-41 each help link of the forms and of the menu has its section', () => {
    for (const lang of LANGS) {
      const root = page('help', lang);
      const { information, howToApply, faq, query } = helpLinksOf(lang);
      const links = [
        information,
        howToApply,
        faq,
        query,
        ...[PORTAL_ROUTES.how, PORTAL_ROUTES.faq, PORTAL_ROUTES.query, PORTAL_ROUTES.feedback].map(
          (path) => languageHref(path, lang),
        ),
      ];
      expect(links).toHaveLength(8);
      // The help line of the account forms and the header with its menu.
      const line = dom(createElement(HelpLine, { lang, text: 'x', helpline: SETTINGS.helpline }));
      expect(hrefs(line)).toEqual([languageHref('/help', lang)]);
      const header = dom(
        createElement(PortalHeader, {
          lang,
          path: languageHref('/profile', lang),
          display: { theme: 'light', textSize: 100 },
        }),
      );
      const menu = hrefs(header).filter((href) => href.includes('/help'));
      expect(menu).toEqual(
        [PORTAL_ROUTES.how, PORTAL_ROUTES.faq].map((p) => languageHref(p, lang)),
      );
      const gated = GATED.map((name) => languageHref(pathOf(name), lang));
      for (const href of [...hrefs(line), ...hrefs(header), ...links]) {
        expect(gated).not.toContain(href);
      }
      for (const link of links) {
        const [path, id] = link.split('#');
        expect(path).toBe(languageHref('/help', lang));
        byId(root, String(id));
      }
    }
  });
});

describe('the text is data', () => {
  const HARD = [
    '<b>x</b>',
    ...['<', '</'].map((start) => `${start}script>`),
    '<img src=x onerror=alert(1)>',
    'A & "B"',
  ].join(' alert(1) ');

  function withText(value: string): PageTexts {
    const text: PageText = {
      ...DRAFT,
      intro: [value],
      sections: [
        {
          id: 'a',
          heading: value,
          blocks: [
            value,
            { heading: value },
            { list: [value, { label: value, text: value }] },
            { steps: [value] },
            { questions: [{ question: value, answer: value }] },
          ],
        },
      ],
    };
    return loadTexts({ ...F_ALL, privacy: { en: text, bn: DRAFT } });
  }

  it('TC-R1-104-30 HTML in a text shows as characters', () => {
    const root = page('privacy', 'en', { texts: withText(HARD), drafts: true });
    expect(textOf(root).split(HARD)).toHaveLength(11);
    expect(root.querySelector('b, script, img')).toBeNull();
  });

  it('TC-R1-104-31 a text has no link of its own, and no file writes raw HTML', () => {
    for (const value of [
      'javascript:alert(1)',
      '//evil.example.test',
      '/help',
      'https://prb.wb.gov.in',
      '[x](javascript:alert(1))',
    ]) {
      const root = page('privacy', 'en', { texts: withText(value), drafts: true });
      expect(textOf(root)).toContain(value);
      expect(root.querySelector('a')).toBeNull();
    }
    for (const file of SOURCES) {
      const source = readFileSync(join(portalDir, file), 'utf8');
      expect(source, file).not.toMatch(/dangerouslySetInnerHTML|innerHTML|style=/);
    }
  });
});

describe('the structure of the pages', () => {
  it('TC-R1-104-38 the headings and the list of the sections', () => {
    for (const lang of LANGS) {
      for (const name of ['help', ...GATED] as const) {
        const root = page(name, lang, { texts: F_ALL });
        expect(root.querySelectorAll('h1')).toHaveLength(1);
        const levels = [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((heading) =>
          Number(heading.tagName.slice(1)),
        );
        expect(levels[0]).toBe(1);
        for (const [index, level] of levels.entries()) {
          expect(level).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1);
        }
        const nav = root.querySelector('nav');
        const label = nav?.getAttribute('aria-labelledby') ?? '';
        expect(textOf(byId(root, label))).toBe(t(lang, 'text.sections'));
        const links = [...(nav?.querySelectorAll('a') ?? [])];
        const headings = [...root.querySelectorAll('section > h2')];
        expect(links.map(textOf)).toEqual(headings.map(textOf));
        for (const link of links) byId(root, (link.getAttribute('href') ?? '').slice(1));
      }
    }
    const short = page('copyright', 'en', { drafts: true });
    expect(committedTexts().copyright.en.sections.length).toBeLessThan(4);
    expect(short.querySelector('nav')).toBeNull();
    expect(page('privacy', 'en', { drafts: true }).querySelector('nav')).not.toBeNull();
  });

  it('TC-R1-104-40 the pages have no client script and call no API', () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    for (const lang of LANGS) {
      page('help', lang);
      sitemap(lang, []);
      for (const name of GATED) page(name, lang, { texts: F_ALL });
    }
    expect(spy).not.toHaveBeenCalled();
    expect(SOURCES.length).toBeGreaterThan(10);
    for (const file of SOURCES) {
      const source = readFileSync(join(portalDir, file), 'utf8');
      expect(source, file).not.toMatch(/['"]use client['"]/);
      expect(source, file).not.toMatch(/-api\.|next\/headers|\.client['"]|cookies\(/);
    }
  });
});
