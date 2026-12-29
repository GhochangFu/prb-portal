// @vitest-environment jsdom
// The portal shell (Task 4). `render` is renderToStaticMarkup; jsdom only parses the markup.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ADDR, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { shellFixtures } from '../src/fixtures/shell.js';
import {
  PORTAL_ROUTES,
  PortalFooter,
  PortalHeader,
  PortalShell,
  UtilityBar,
} from '../src/shell/index.js';
import type { SiteSettings } from '../src/text/index.js';

const ADDR_BN = 'আরক্ষা ভবন (পাঁচতলা), ৬ষ্ঠ ক্রস রোড, ব্লক ডিজে, সেক্টর ২, সল্টলেক সিটি, কলকাতা ৭০০০৯১';

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: ADDR_BN,
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

const USER = { name: S.candidate.name, registrationNo: S.registrationNumber };
const DISPLAY = { theme: 'light', textSize: 100 } as const;

function dom(node: ReactElement): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(node);
  return host;
}

function one(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelectorAll<HTMLElement>(selector);
  expect(found, selector).toHaveLength(1);
  return found[0] as HTMLElement;
}

function texts(elements: Iterable<Element>): string[] {
  return [...elements].map((e) => e.textContent);
}

function byId(root: HTMLElement, id: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('[id]')].find((e) => e.id === id);
}

const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';

describe('UtilityBar', () => {
  it('TC-R1-38-17 renders the utility bar in English', () => {
    const host = dom(<UtilityBar lang="en" path="/" theme="light" textSize={100} />);

    expect(host.querySelector(FOCUSABLE)?.outerHTML).toBe(
      '<a href="#main">Skip to main content</a>',
    );

    const toggle = one(host, 'button.rb-display-toggle');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toBe('Text size and contrast');
    const id = toggle.getAttribute('aria-controls') ?? '';
    expect(id).not.toBe('');
    const form = byId(host, id);
    expect(form?.tagName).toBe('FORM');
    // Without JavaScript (and before hydration) the toggle is hidden and the form has no
    // data-open, so the phone CSS shows the form open (plan Q6: the controls work without
    // JavaScript).
    expect(toggle.hasAttribute('hidden')).toBe(true);
    expect(form?.hasAttribute('data-open')).toBe(false);

    const size = one(host, '[role="group"][aria-label="Text size"]');
    expect(size.querySelector('span')?.textContent).toBe('Text size');
    const sizeButtons = [...size.querySelectorAll('button')];
    expect(texts(sizeButtons)).toEqual(['A-', 'A', 'A+']);
    // WCAG 2.5.3 (label in name): the name starts with the visible text.
    expect(sizeButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'A- Smaller text',
      'A Normal text size',
      'A+ Larger text',
    ]);
    expect(sizeButtons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(sizeButtons.map((b) => [b.name, b.value])).toEqual([
      ['size', '90'],
      ['size', '100'],
      ['size', '120'],
    ]);

    const theme = one(host, '[role="group"][aria-label="Colour theme"]');
    const themeButtons = [...theme.querySelectorAll('button')];
    expect(texts(themeButtons)).toEqual(['Standard', 'Dark', 'High contrast']);
    expect(themeButtons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(themeButtons.map((b) => [b.name, b.value])).toEqual([
      ['theme', 'light'],
      ['theme', 'dark'],
      ['theme', 'contrast'],
    ]);

    // The 6 display buttons submit the form to POST /display (decision D4).
    for (const button of [...sizeButtons, ...themeButtons]) {
      expect(button.getAttribute('type')).toBe('submit');
      expect(form?.contains(button)).toBe(true);
    }
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.getAttribute('action')).toBe('/display');
    const returnTo = one(host, 'input[name="returnTo"]');
    expect(returnTo.getAttribute('type')).toBe('hidden');
    expect(returnTo.getAttribute('value')).toBe('/');
    expect(form?.contains(returnTo)).toBe(true);

    const language = one(host, '[role="group"][aria-label="Language"]');
    expect(language.querySelectorAll('button')).toHaveLength(0);
    const links = [...language.querySelectorAll('a')];
    expect(links).toHaveLength(2);
    const [english, bengali] = links;
    expect(english?.textContent).toBe('English');
    expect(english?.getAttribute('lang')).toBe('en');
    expect(english?.getAttribute('hreflang')).toBe('en');
    expect(english?.getAttribute('aria-current')).toBe('true');
    expect(english?.getAttribute('href')).toBe('/');
    expect(bengali?.textContent).toBe('বাংলা');
    expect(bengali?.getAttribute('lang')).toBe('bn');
    expect(bengali?.getAttribute('hreflang')).toBe('bn');
    expect(bengali?.getAttribute('href')).toBe('/bn');
    expect(bengali?.getAttribute('class')).toBe('rb-lang-bn');
    expect(bengali?.hasAttribute('aria-current')).toBe(false);

    expect(host.querySelector('[hreflang="hi"]')).toBeNull();
    expect(host.innerHTML).not.toContain('हिन्दी');
    expect(host.innerHTML).not.toContain(' style="');
  });

  it('TC-R1-38-17 shows the current theme and text size as pressed', () => {
    const host = dom(<UtilityBar lang="en" path="/" theme="contrast" textSize={90} />);
    const pressed = [...host.querySelectorAll('[aria-pressed="true"]')];
    expect(texts(pressed)).toEqual(['A-', 'High contrast']);
  });

  it('TC-R1-38-17 without the language group and with another action (console options)', () => {
    const host = dom(
      <UtilityBar
        lang="en"
        path="/staff?x=1"
        theme="dark"
        textSize={120}
        languages={false}
        displayAction="/console/display"
      />,
    );
    expect(host.querySelector('[aria-label="Language"]')).toBeNull();
    expect(host.querySelector('[hreflang]')).toBeNull();
    expect(one(host, 'form').getAttribute('action')).toBe('/console/display');
    expect(one(host, 'input[name="returnTo"]').getAttribute('value')).toBe('/staff?x=1');
  });

  it('TC-R1-38-18 renders the utility bar in Bengali', () => {
    const host = dom(<UtilityBar lang="bn" path="/bn/profile" theme="light" textSize={100} />);
    expect(one(host, 'a[href="#main"]').textContent).toBe('মূল বিষয়বস্তুতে যান');
    expect(one(host, 'button.rb-display-toggle').textContent).toBe('লেখার আকার ও কনট্রাস্ট');
    const size = one(host, '[role="group"][aria-label="লেখার আকার"]');
    expect(size.querySelector('span')?.textContent).toBe('লেখার আকার');
    expect([...size.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'A- লেখা ছোট করুন',
      'A স্বাভাবিক আকার',
      'A+ লেখা বড় করুন',
    ]);
    const theme = one(host, '[role="group"][aria-label="রঙের থিম"]');
    expect(texts(theme.querySelectorAll('button'))).toEqual(['সাধারণ', 'গাঢ়', 'উচ্চ কনট্রাস্ট']);
    const language = one(host, '[role="group"][aria-label="ভাষা"]');
    const english = one(language, 'a[lang="en"]');
    const bengali = one(language, 'a[lang="bn"]');
    expect(bengali.textContent).toBe('বাংলা');
    expect(bengali.getAttribute('aria-current')).toBe('true');
    expect(english.textContent).toBe('English');
    expect(english.getAttribute('hreflang')).toBe('en');
    expect(english.getAttribute('href')).toBe('/profile');
    expect(english.hasAttribute('aria-current')).toBe(false);
    expect(one(host, 'input[name="returnTo"]').getAttribute('value')).toBe('/bn/profile');
  });
});

describe('PortalHeader', () => {
  it('TC-R1-38-20 (a) renders the signed-out header with the brand and the main navigation', () => {
    const host = dom(<PortalHeader lang="en" path="/" display={DISPLAY} currentNav="home" />);
    const brand = one(host, 'a.rb-brand');
    expect(brand.getAttribute('href')).toBe('/');
    expect(brand.innerHTML).toContain(
      '<span class="rb-logo-plate"><img class="rb-logo" src="/logo/wbprb-logo.png" alt="" width="51" height="48"></span>',
    );
    expect(one(brand, '.rb-brand-name').textContent).toBe('West Bengal Police Recruitment Board');
    const sub = one(brand, '.rb-brand-sub');
    expect(sub.className).toBe('rb-brand-name-bn rb-brand-sub');
    expect(sub.textContent).toBe('পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ');
    expect(sub.getAttribute('lang')).toBe('bn');

    const buttons = [...host.querySelectorAll('a.rb-btn')];
    expect(buttons.map((a) => a.className)).toEqual([
      'rb-btn rb-btn-secondary rb-btn-sm',
      'rb-btn rb-btn-secondary rb-btn-sm',
    ]);
    expect(texts(buttons)).toEqual(['Sign up', 'Log in']);
    expect(buttons.map((a) => a.getAttribute('href'))).toEqual(['/sign-up', '/log-in']);

    const nav = one(host, 'nav');
    expect(nav.getAttribute('aria-label')).toBe('Main');
    expect(nav.className).toBe('rb-bar-nav');
    const panel = one(host, '.rb-bar-panel');
    expect(panel.contains(nav)).toBe(true);
    // Server markup: no data-open and a hidden Menu button, so a phone with no JavaScript shows
    // the links.
    expect(panel.hasAttribute('data-open')).toBe(false);
    expect(one(host, 'button.rb-menu-btn').hasAttribute('hidden')).toBe(true);
    const links = [...nav.querySelectorAll('a')];
    expect(texts(links)).toEqual(['Home', 'Advertisements', 'How to apply', 'FAQs']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/drives',
      '/help#how',
      '/help#faq',
    ]);
    expect(texts(nav.querySelectorAll('[aria-current="page"]'))).toEqual(['Home']);
    expect(host.textContent).not.toContain('Results');

    const menu = one(host, 'button.rb-menu-btn');
    expect(menu.className).toBe('rb-btn rb-btn-secondary rb-btn-sm rb-menu-btn');
    expect(menu.getAttribute('type')).toBe('button');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(menu.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.id).not.toBe('');

    // The banner holds the skip link and then the bar with the brand.
    const banner = one(host, 'header.rb-banner');
    expect(banner.firstElementChild?.className).toBe('rb-skip');
    expect(one(banner, '.rb-bar > .rb-bar-in').contains(brand)).toBe(true);
  });

  it('TC-R1-38-20 (b) a registration step has no navigation and no account links', () => {
    const host = dom(<PortalHeader lang="en" path="/log-in" display={DISPLAY} flow />);
    expect(host.querySelector('nav')).toBeNull();
    // The only buttons: the 6 display buttons and the display toggle (plan P6).
    expect(
      [...host.querySelectorAll('button')].map(
        (b) => b.getAttribute('aria-label') ?? b.textContent,
      ),
    ).toEqual([
      'Text size and contrast',
      'A- Smaller text',
      'A Normal text size',
      'A+ Larger text',
      'Standard',
      'Dark',
      'High contrast',
    ]);
    expect(host.textContent).not.toContain('Menu');
    expect(host.textContent).not.toContain('Log in');
    expect(host.textContent).not.toContain('Sign up');
    expect(one(host, 'a.rb-brand').getAttribute('href')).toBe('/');
  });

  it('TC-R1-38-20 the skip link comes first in the banner, with no utility bar', () => {
    const host = dom(<PortalHeader lang="en" path="/" display={DISPLAY} />);
    const banner = one(host, 'header.rb-banner');
    expect(banner.firstElementChild?.outerHTML).toBe(
      '<a class="rb-skip" href="#main">Skip to main content</a>',
    );
    expect(host.querySelector(FOCUSABLE)).toBe(banner.firstElementChild);
    expect(banner.querySelector('.rb-utility')).toBeNull();
  });

  it('TC-R1-38-21 (a) renders the signed-in header in English', () => {
    const host = dom(
      <PortalHeader
        lang="en"
        path="/dashboard"
        display={DISPLAY}
        user={USER}
        currentNav="dashboard"
      />,
    );
    const user = one(host, '.rb-bar-user');
    expect(one(user, '.rb-header-user-name').textContent).toBe('Ananya Mondal');
    const regNo = one(user, '.rb-header-user-id');
    expect(regNo.textContent).toBe('Reg. no. WBPRB25R0412887');
    expect(regNo.innerHTML).toContain('<span class="rb-id">WBPRB25R0412887</span>');
    const logOut = one(host, '.rb-bar-account a.rb-btn');
    expect(logOut.textContent).toBe('Log out');
    expect(logOut.className).toBe('rb-btn rb-btn-secondary rb-btn-sm');
    expect(logOut.getAttribute('href')).toBe('/log-out');
    expect(host.textContent).not.toContain('Log in');

    const nav = one(host, 'nav');
    const links = [...nav.querySelectorAll('a')];
    expect(texts(links)).toEqual([
      'Dashboard',
      'Advertisements',
      'How to apply',
      'My applications',
      'Admit cards',
      'Profile',
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/dashboard',
      '/drives',
      '/help#how',
      '/applications',
      '/admit-cards',
      '/profile',
    ]);
    expect(texts(nav.querySelectorAll('[aria-current="page"]'))).toEqual(['Dashboard']);
    expect(host.textContent).not.toContain('Results');
  });

  it('TC-R1-38-21 (b) renders the signed-in header in Bengali', () => {
    const host = dom(
      <PortalHeader
        lang="bn"
        path="/bn/profile"
        display={DISPLAY}
        user={{ name: S.candidate.nameBn, registrationNo: S.registrationNumber }}
        currentNav="profile"
      />,
    );
    expect(one(host, '.rb-bar-user .rb-header-user-name').textContent).toBe('অনন্যা মণ্ডল');
    const regNo = one(host, '.rb-bar-user .rb-header-user-id');
    expect(regNo.textContent).toBe('নিবন্ধন নং WBPRB25R0412887');
    expect(one(regNo, '.rb-id').textContent).toBe('WBPRB25R0412887');
    const logOut = one(host, '.rb-bar-account a.rb-btn');
    expect(logOut.textContent).toBe('লগ আউট');
    expect(logOut.getAttribute('href')).toBe('/bn/log-out');

    const nav = one(host, 'nav');
    expect(nav.getAttribute('aria-label')).toBe('প্রধান');
    const links = [...nav.querySelectorAll('a')];
    expect(texts(links)).toEqual([
      'ড্যাশবোর্ড',
      'বিজ্ঞপ্তি',
      'কীভাবে আবেদন করবেন',
      'আমার আবেদন',
      'অ্যাডমিট কার্ড',
      'প্রোফাইল',
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/bn/dashboard',
      '/bn/drives',
      '/bn/help#how',
      '/bn/applications',
      '/bn/admit-cards',
      '/bn/profile',
    ]);
    expect(texts(nav.querySelectorAll('[aria-current="page"]'))).toEqual(['প্রোফাইল']);
    expect(host.textContent).not.toContain('ফলাফল');

    const brand = one(host, 'a.rb-brand');
    expect(brand.getAttribute('href')).toBe('/bn');
    expect(one(brand, '.rb-brand-name').textContent).toBe('পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ');
    const sub = one(brand, '.rb-brand-sub');
    expect(sub.textContent).toBe('West Bengal Police Recruitment Board');
    expect(sub.getAttribute('lang')).toBe('en');
    expect(one(host, 'button.rb-menu-btn').textContent).toBe('মেনু');
  });
});

const POLICIES_EN = [
  'Website policy',
  'Privacy policy',
  'Terms of use',
  'Hyperlink policy',
  'Copyright policy',
  'Accessibility statement',
];
const POLICY_SLUGS = [
  'website',
  'privacy',
  'terms',
  'hyperlink',
  'copyright',
  'accessibility',
] as const;
const HELP_HREFS = ['/help', '/help#query', '/help#faq', '/help#feedback', '/about', '/sitemap'];
// R1-104: the footer has a link only to a page that is public.
const ALL_PAGES = ['about', ...POLICY_SLUGS] as const;

function columns(host: HTMLElement): HTMLElement[] {
  const footer = one(host, 'footer.rb-footer');
  return [...footer.querySelectorAll<HTMLElement>('.rb-footer-in > div')];
}

describe('PortalFooter', () => {
  it('TC-R1-38-22 (a) renders the footer in English', () => {
    const host = dom(
      <PortalFooter
        lang="en"
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        publicPages={ALL_PAGES}
      />,
    );
    const [about, help, policies] = columns(host);
    expect(columns(host)).toHaveLength(3);

    expect(about?.querySelector('h2')?.textContent).toBe('West Bengal Police Recruitment Board');
    expect(texts(about?.querySelectorAll('p') ?? [])).toEqual([ADDR, 'Helpline: TEST-HELPLINE-1']);

    expect(help?.querySelector('h2')?.textContent).toBe('Help and contact');
    const helpLinks = [...(help?.querySelectorAll('li > a') ?? [])];
    expect(texts(helpLinks)).toEqual([
      'Help and contact',
      'Raise a query',
      'FAQs',
      'Feedback',
      'About us',
      'Sitemap',
    ]);
    expect(helpLinks.map((a) => a.getAttribute('href'))).toEqual(HELP_HREFS);

    expect(policies?.querySelector('h2')?.textContent).toBe('Policies');
    const policyLinks = [...(policies?.querySelectorAll('li > a') ?? [])];
    expect(texts(policyLinks)).toEqual(POLICIES_EN);
    expect(policyLinks.map((a) => a.getAttribute('href'))).toEqual(
      POLICY_SLUGS.map((slug) => `/policies/${slug}`),
    );

    const base = one(host, '.rb-footer-base');
    expect(texts(base.children)).toEqual([
      'Content owned by West Bengal Police Recruitment Board',
      'Last updated 7 December 2026',
    ]);
    expect(host.textContent).not.toContain('Click here');
  });

  it('TC-R1-38-22 (b) renders the footer in Bengali', () => {
    const host = dom(
      <PortalFooter
        lang="bn"
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        publicPages={ALL_PAGES}
      />,
    );
    const [about, help, policies] = columns(host);
    expect(about?.querySelector('h2')?.textContent).toBe('পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ');
    expect(texts(about?.querySelectorAll('p') ?? [])).toEqual([
      ADDR_BN,
      'হেল্পলাইন: TEST-HELPLINE-1',
    ]);
    expect(help?.querySelector('h2')?.textContent).toBe('সাহায্য ও যোগাযোগ');
    const helpLinks = [...(help?.querySelectorAll('li > a') ?? [])];
    expect(texts(helpLinks)).toEqual([
      'সাহায্য ও যোগাযোগ',
      'প্রশ্ন পাঠান',
      'সাধারণ প্রশ্ন',
      'মতামত',
      'আমাদের সম্পর্কে',
      'সাইটম্যাপ',
    ]);
    expect(helpLinks.map((a) => a.getAttribute('href'))).toEqual(
      HELP_HREFS.map((href) => `/bn${href}`),
    );
    expect(policies?.querySelector('h2')?.textContent).toBe('নীতি');
    const policyLinks = [...(policies?.querySelectorAll('li > a') ?? [])];
    expect(texts(policyLinks)).toEqual([
      'ওয়েবসাইট নীতি',
      'গোপনীয়তা নীতি',
      'ব্যবহারের শর্তাবলি',
      'হাইপারলিঙ্ক নীতি',
      'কপিরাইট নীতি',
      'অ্যাক্সেসিবিলিটি বিবৃতি',
    ]);
    expect(policyLinks.map((a) => a.getAttribute('href'))).toEqual(
      POLICY_SLUGS.map((slug) => `/bn/policies/${slug}`),
    );
    expect(texts(one(host, '.rb-footer-base').children)).toEqual([
      'বিষয়বস্তুর মালিক পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ',
      'শেষ হালনাগাদ ৭ ডিসেম্বর ২০২৬',
    ]);
  });

  it('TC-R1-38-23 (a) an empty helpline gives no helpline line and no placeholder', () => {
    for (const lang of ['en', 'bn'] as const) {
      const host = dom(
        <PortalFooter
          lang={lang}
          settings={{ ...SETTINGS, helpline: '' }}
          lastUpdated="2026-12-07"
        />,
      );
      const text = host.textContent;
      expect(text).not.toContain('Helpline');
      expect(text).not.toContain('হেল্পলাইন');
      for (const placeholder of ['number from the Board', 'নম্বর পর্ষদ দেবে', 'XXXX', '0000']) {
        expect(text).not.toContain(placeholder);
      }
      expect(columns(host)[0]?.querySelectorAll('p')).toHaveLength(1);
    }
  });

  it('TC-R1-38-23 (c) a helpline of 200 characters is in the footer in full', () => {
    const long = `TEST-HELPLINE-${'9'.repeat(186)}`;
    expect(long).toHaveLength(200);
    const host = dom(
      <PortalFooter
        lang="en"
        settings={{ ...SETTINGS, helpline: long }}
        lastUpdated="2026-12-07"
      />,
    );
    expect(texts(columns(host)[0]?.querySelectorAll('p') ?? [])).toContain(`Helpline: ${long}`);
  });

  it('TC-R1-38-23 (c) the portal-footer fixture has the long helpline with helpline=long', () => {
    const fixture = shellFixtures['portal-footer'];
    const host = dom(fixture?.render({ lang: 'en', params: { helpline: 'long' } }) ?? <p />);
    const helpline = texts(columns(host)[0]?.querySelectorAll('p') ?? []).find((p) =>
      p.startsWith('Helpline: '),
    );
    expect(helpline?.slice('Helpline: '.length)).toHaveLength(200);
  });

  it('TC-R1-58-22 (a) the compact footer keeps all GIGW items', () => {
    const host = dom(
      <PortalFooter
        lang="en"
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        publicPages={ALL_PAGES}
      />,
    );
    const footer = one(host, 'footer');
    const rows = [...footer.querySelectorAll<HTMLElement>('.rb-footer-row')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.parentElement).toBe(footer);

    const text = footer.textContent;
    for (const part of [
      'West Bengal Police Recruitment Board',
      ADDR,
      'Helpline: TEST-HELPLINE-1',
      'Content owned by West Bengal Police Recruitment Board',
      'Last updated 7 December 2026',
    ]) {
      expect(text).toContain(part);
    }
    const links = [...footer.querySelectorAll('a')];
    expect(texts(links)).toEqual([
      'Help and contact',
      'Raise a query',
      'FAQs',
      'Feedback',
      'About us',
      'Sitemap',
      ...POLICIES_EN,
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      ...HELP_HREFS,
      ...POLICY_SLUGS.map((slug) => `/policies/${slug}`),
    ]);
  });

  it('TC-R1-58-22 (b) the compact footer keeps all GIGW items in Bengali', () => {
    const host = dom(
      <PortalFooter
        lang="bn"
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        publicPages={ALL_PAGES}
      />,
    );
    const footer = one(host, 'footer');
    const rows = [...footer.querySelectorAll<HTMLElement>('.rb-footer-row')];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.parentElement).toBe(footer);

    const text = footer.textContent;
    for (const part of [
      'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ',
      ADDR_BN,
      'হেল্পলাইন: TEST-HELPLINE-1',
      'বিষয়বস্তুর মালিক পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ',
      'শেষ হালনাগাদ ৭ ডিসেম্বর ২০২৬',
    ]) {
      expect(text).toContain(part);
    }
    const links = [...footer.querySelectorAll('a')];
    expect(texts(links)).toEqual([
      'সাহায্য ও যোগাযোগ',
      'প্রশ্ন পাঠান',
      'সাধারণ প্রশ্ন',
      'মতামত',
      'আমাদের সম্পর্কে',
      'সাইটম্যাপ',
      'ওয়েবসাইট নীতি',
      'গোপনীয়তা নীতি',
      'ব্যবহারের শর্তাবলি',
      'হাইপারলিঙ্ক নীতি',
      'কপিরাইট নীতি',
      'অ্যাক্সেসিবিলিটি বিবৃতি',
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      ...HELP_HREFS.map((href) => `/bn${href}`),
      ...POLICY_SLUGS.map((slug) => `/bn/policies/${slug}`),
    ]);
  });
});

describe('PortalShell', () => {
  it('TC-R1-38-42 renders the header, the navigation, one main and the footer in order', () => {
    const host = dom(
      <PortalShell
        lang="en"
        path="/"
        display={{ theme: 'light', textSize: 100 }}
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        currentNav="home"
      >
        <h1>Home</h1>
      </PortalShell>,
    );
    // React 19 puts a `<link rel="preload">` for the logo before the markup (a host moves it into
    // `head`). Apart from it, the shell is one root element.
    const elements = [...host.children].filter((e) => e.tagName !== 'LINK');
    expect(elements).toHaveLength(1);
    const root = elements[0] as HTMLElement;
    expect(root.className).toBe('rb-root rb-portal');
    expect([...root.children].map((e) => e.tagName)).toEqual(['HEADER', 'MAIN', 'FOOTER']);

    const header = one(root, 'header');
    expect(header.firstElementChild?.matches('a.rb-skip')).toBe(true);
    expect(header.querySelector('.rb-utility')).toBeNull();
    expect(header.querySelector('.rb-bar .rb-brand')).not.toBeNull();
    expect(one(root, 'nav').getAttribute('aria-label')).toBe('Main');

    const main = one(host, 'main');
    expect(main.id).toBe('main');
    expect(main.className).toBe('rb-page');
    expect(main.getAttribute('tabindex')).toBe('-1');
    expect(main.innerHTML).toBe('<h1>Home</h1>');
    expect(one(host, 'a[href="#main"]').textContent).toBe('Skip to main content');
    expect(host.innerHTML).not.toContain(' style="');
  });

  it('TC-R1-38-42 passes the display settings, the path and the user to the parts', () => {
    const host = dom(
      <PortalShell
        lang="bn"
        path="/bn/dashboard"
        display={{ theme: 'dark', textSize: 120 }}
        settings={SETTINGS}
        lastUpdated="2026-12-07"
        user={USER}
        currentNav="dashboard"
      >
        <h1>ড্যাশবোর্ড</h1>
      </PortalShell>,
    );
    expect(texts(host.querySelectorAll('[aria-pressed="true"]'))).toEqual(['A+', 'গাঢ়']);
    expect(one(host, 'input[name="returnTo"]').getAttribute('value')).toBe('/bn/dashboard');
    expect(one(host, 'a[hreflang="en"]').getAttribute('href')).toBe('/dashboard');
    expect(one(host, '.rb-header-user-name').textContent).toBe(S.candidate.name);
    expect(texts(host.querySelectorAll('nav [aria-current="page"]'))).toEqual(['ড্যাশবোর্ড']);
    expect(host.textContent).toContain(ADDR_BN);
  });

  it('TC-R1-38-42 the routes of the portal', () => {
    expect(PORTAL_ROUTES.home).toBe('/');
    expect(PORTAL_ROUTES.policy('accessibility')).toBe('/policies/accessibility');
  });
});

describe('shell fixtures', () => {
  it('TC-R1-38-42 (fixtures) each shell fixture renders without a style attribute', () => {
    expect(Object.keys(shellFixtures).sort()).toEqual(
      [
        'links',
        'menu-button',
        'portal-footer',
        'portal-header',
        'portal-shell',
        'utility-bar',
      ].sort(),
    );
    for (const lang of ['en', 'bn'] as const) {
      for (const [name, entry] of Object.entries(shellFixtures)) {
        const html = renderToStaticMarkup(entry.render({ lang, params: {} }));
        expect(html, name).not.toContain(' style="');
        expect(html.length, name).toBeGreaterThan(0);
      }
    }
    expect(shellFixtures['portal-shell']?.fullPage).toBe(true);
    expect(shellFixtures['portal-header']?.fullPage).toBe(true);
    expect(shellFixtures.links?.fullPage).toBe(true);
  });

  it('TC-R1-38-42 (fixtures) portal-shell with signedIn=1 shows the user of S', () => {
    const entry = shellFixtures['portal-shell'];
    const signedIn = dom(entry?.render({ lang: 'en', params: { signedIn: '1' } }) ?? <p />);
    expect(one(signedIn, '.rb-header-user-name').textContent).toBe('Ananya Mondal');
    expect(one(signedIn, '.rb-id').textContent).toBe('WBPRB25R0412887');
    const bn = dom(entry?.render({ lang: 'bn', params: { signedIn: '1' } }) ?? <p />);
    expect(one(bn, '.rb-header-user-name').textContent).toBe('অনন্যা মণ্ডল');
    const signedOut = dom(entry?.render({ lang: 'en', params: {} }) ?? <p />);
    expect(signedOut.querySelector('.rb-header-user-name')).toBeNull();
    expect(signedOut.querySelectorAll('main')).toHaveLength(1);
  });

  it('TC-R1-38-42 (fixtures) the links fixture has the 3 button links and a plain link in main', () => {
    const host = dom(shellFixtures.links?.render({ lang: 'en', params: {} }) ?? <p />);
    const main = one(host, 'main');
    expect(one(main, 'a.rb-btn.rb-btn-primary').textContent).toBe('Apply now');
    expect(one(main, 'a.rb-btn.rb-btn-secondary').textContent).toBe('View application');
    expect(one(main, 'a.rb-btn.rb-btn-tertiary').textContent).toBe(
      'Read advertisement (PDF, 240 KB)',
    );
    expect(main.querySelectorAll('a:not(.rb-btn)')).toHaveLength(1);
    expect(one(host, 'footer').textContent).toContain('Raise a query');
  });

  it('TC-R1-38-42 (fixtures) the menu button fixture controls an element of the page', () => {
    const host = dom(shellFixtures['menu-button']?.render({ lang: 'en', params: {} }) ?? <p />);
    const button = one(host, 'button.rb-menu-btn');
    expect(byId(host, button.getAttribute('aria-controls') ?? '')).toBeDefined();
  });
});
