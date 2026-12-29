// @vitest-environment jsdom
// R1-58: the portal header as 1 bar (revamp §6.1). `render` is renderToStaticMarkup; jsdom only
// parses the markup.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ADDR, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { PortalShell, type PortalUser } from '../src/shell/index.js';
import { t, type Lang, type SiteSettings } from '../src/text/index.js';
import type { PortalNavKey } from '../src/shell/routes.js';

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: ADDR,
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';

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

function shell(options: {
  lang: Lang;
  path: string;
  user?: PortalUser;
  currentNav?: PortalNavKey;
  currentNavMatch?: 'page' | 'true' | undefined;
  flow?: boolean;
}): HTMLElement {
  return dom(
    <PortalShell
      lang={options.lang}
      path={options.path}
      display={{ theme: 'light', textSize: 100 }}
      settings={SETTINGS}
      lastUpdated="2026-12-07"
      user={options.user}
      currentNav={options.currentNav}
      currentNavMatch={options.currentNavMatch}
      flow={options.flow}
    >
      <h1>Page</h1>
    </PortalShell>,
  );
}

/** True when each element comes after the one before it in document order. */
function inOrder(elements: Element[]): boolean {
  return elements.every(
    (element, index) =>
      index === 0 ||
      (elements[index - 1]?.compareDocumentPosition(element) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe('PortalHeader (R1-58)', () => {
  it('TC-R1-58-11 signed-in header content in English', () => {
    const host = shell({
      lang: 'en',
      path: '/dashboard',
      user: { name: S.candidate.name, registrationNo: S.registrationNumber },
      currentNav: 'dashboard',
    });
    expect(host.querySelector(FOCUSABLE)?.outerHTML).toBe(
      '<a class="rb-skip" href="#main">Skip to main content</a>',
    );
    const header = one(host, 'header');

    const brand = one(header, 'a.rb-brand[href="/"]');
    expect(one(brand, '.rb-brand-name').textContent).toBe('West Bengal Police Recruitment Board');
    const sub = one(brand, '.rb-brand-sub');
    expect(sub.textContent).toBe('পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ');
    expect(sub.getAttribute('lang')).toBe('bn');

    const nav = one(header, 'nav[aria-label="Main"]');
    expect(texts(nav.querySelectorAll('a'))).toEqual([
      'Dashboard',
      'Advertisements',
      'How to apply',
      'My applications',
      'Admit cards',
      'Profile',
    ]);
    expect(texts(nav.querySelectorAll('[aria-current="page"]'))).toEqual(['Dashboard']);

    const size = one(header, '[role="group"][aria-label="Text size"]');
    const sizeButtons = [...size.querySelectorAll('button')];
    expect(texts(sizeButtons)).toEqual(['A-', 'A', 'A+']);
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

    const theme = one(header, '[role="group"][aria-label="Colour theme"]');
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
    for (const button of themeButtons) {
      expect(button.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(1);
    }

    const form = one(header, 'form.rb-display[method="post"][action="/display"]');
    for (const button of [...sizeButtons, ...themeButtons]) {
      expect(button.getAttribute('type')).toBe('submit');
      expect(form.contains(button)).toBe(true);
    }
    const returnTo = one(form, 'input[type="hidden"][name="returnTo"]');
    expect(returnTo.getAttribute('value')).toBe('/dashboard');

    const language = one(header, '[role="group"][aria-label="Language"]');
    expect(language.querySelectorAll('button')).toHaveLength(0);
    const links = [...language.querySelectorAll('a')];
    expect(links).toHaveLength(2);
    const [english, bengali] = links;
    expect(english?.textContent).toBe('English');
    expect(english?.getAttribute('lang')).toBe('en');
    expect(english?.getAttribute('hreflang')).toBe('en');
    expect(english?.getAttribute('aria-current')).toBe('true');
    expect(english?.getAttribute('href')).toBe('/dashboard');
    expect(bengali?.textContent).toBe('বাংলা');
    expect(bengali?.getAttribute('lang')).toBe('bn');
    expect(bengali?.getAttribute('hreflang')).toBe('bn');
    expect(bengali?.classList.contains('rb-lang-bn')).toBe(true);
    expect(bengali?.getAttribute('href')).toBe('/bn/dashboard');
    expect(bengali?.hasAttribute('aria-current')).toBe(false);

    const name = one(header, '.rb-header-user-name');
    expect(name.textContent).toBe('Ananya Mondal');
    const regNo = one(header, '.rb-header-user-id');
    expect(regNo.textContent).toBe('Reg. no. WBPRB25R0412887');
    expect(regNo.innerHTML).toContain('<span class="rb-id">WBPRB25R0412887</span>');

    const logOut = [...header.querySelectorAll('a')].find((a) => a.textContent === 'Log out');
    expect(logOut?.getAttribute('href')).toBe('/log-out');
    expect(logOut?.className).toBe('rb-btn rb-btn-secondary rb-btn-sm');

    expect(inOrder([brand, nav, size, theme, language, name, regNo, logOut as Element])).toBe(true);

    expect(header.querySelector('.rb-utility')).toBeNull();
    expect(host.querySelector('.rb-display-toggle')).toBeNull();
    expect(host.innerHTML).not.toContain(' style="');
    // 1 copy of each control: no second copy for the menu.
    for (const selector of [
      'form.rb-display',
      '[role="group"][aria-label="Text size"]',
      '[role="group"][aria-label="Colour theme"]',
      '[role="group"][aria-label="Language"]',
      'nav',
    ]) {
      one(host, selector);
    }
    for (const value of ['90', '100', '120']) one(host, `button[name="size"][value="${value}"]`);
    for (const value of ['light', 'dark', 'contrast']) {
      one(host, `button[name="theme"][value="${value}"]`);
    }
  });

  it('TC-R1-58-12 signed-in header content in Bengali', () => {
    const host = shell({
      lang: 'bn',
      path: '/bn/profile',
      user: { name: S.candidate.nameBn, registrationNo: S.registrationNumber },
      currentNav: 'profile',
    });
    expect(host.querySelector(FOCUSABLE)?.textContent).toBe('মূল বিষয়বস্তুতে যান');
    const header = one(host, 'header');
    expect(texts(one(header, 'nav').querySelectorAll('a'))).toEqual([
      'ড্যাশবোর্ড',
      'বিজ্ঞপ্তি',
      'কীভাবে আবেদন করবেন',
      'আমার আবেদন',
      'অ্যাডমিট কার্ড',
      'প্রোফাইল',
    ]);
    expect(one(header, '.rb-header-user-name').textContent).toBe('অনন্যা মণ্ডল');
    const regNo = one(header, '.rb-header-user-id');
    expect(regNo.textContent).toBe('নিবন্ধন নং WBPRB25R0412887');
    expect(one(regNo, '.rb-id').textContent).not.toMatch(/[০-৯]/);
    const logOut = [...header.querySelectorAll('a')].find((a) => a.textContent === 'লগ আউট');
    expect(logOut?.getAttribute('href')).toBe('/bn/log-out');
    const sub = one(header, '.rb-brand-sub');
    expect(sub.textContent).toBe('West Bengal Police Recruitment Board');
    expect(sub.getAttribute('lang')).toBe('en');
    const sizes = [...header.querySelectorAll('button[name="size"]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(sizes).toEqual(['A- লেখা ছোট করুন', 'A স্বাভাবিক আকার', 'A+ লেখা বড় করুন']);
  });

  it('TC-R1-58-13 signed-out header and no candidate value without a login', () => {
    // (a) Signed out.
    const host = shell({ lang: 'en', path: '/', currentNav: 'home' });
    const header = one(host, 'header');
    expect(texts(one(header, 'nav').querySelectorAll('a'))).toEqual([
      'Home',
      'Advertisements',
      'How to apply',
      'FAQs',
    ]);
    for (const group of ['Text size', 'Colour theme', 'Language']) {
      one(header, `[role="group"][aria-label="${group}"]`);
    }
    const buttons = [...header.querySelectorAll('a.rb-btn')];
    expect(texts(buttons)).toEqual(['Sign up', 'Log in']);
    expect(buttons.map((a) => a.getAttribute('href'))).toEqual(['/sign-up', '/log-in']);
    expect(host.textContent).not.toContain('Log out');

    // (c) No candidate value without a login.
    expect(host.textContent).not.toContain('Reg. no.');
    expect(host.textContent).not.toMatch(/WBPRB\d{2}R\d{7}/);
    expect(host.querySelector('.rb-header-user-name')).toBeNull();

    // (b) A flow page: no nav and no menu button; 1 display toggle.
    const flow = shell({ lang: 'en', path: '/log-in', flow: true });
    expect(flow.querySelector('nav')).toBeNull();
    expect(flow.querySelector('.rb-menu-btn')).toBeNull();
    for (const text of ['Menu', 'Log in', 'Sign up']) {
      expect(flow.textContent).not.toContain(text);
    }
    one(flow, 'a.rb-brand[href="/"]');
    for (const group of ['Text size', 'Colour theme', 'Language']) {
      one(flow, `[role="group"][aria-label="${group}"]`);
    }
    const toggle = one(flow, 'button.rb-bar-toggle');
    expect(toggle.textContent).toBe('Text size and contrast');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('hidden')).toBe(true);
    const panel = one(flow, '.rb-bar-panel');
    expect(panel.id).not.toBe('');
    expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
  });

  it('TC-R1-150-09 the 2 menus have the same "How to apply", and the menu after the log-in no "Home"', () => {
    for (const lang of ['en', 'bn'] as const) {
      const path = lang === 'bn' ? '/bn/help' : '/help';
      const user = { name: S.candidate.name, registrationNo: S.registrationNumber };
      const [signedIn = [], visitor = []] = [{ user }, {}].map((extra) =>
        [...shell({ lang, path, ...extra }).querySelectorAll('nav a')].map(
          (a) => `${a.getAttribute('href') ?? ''} ${a.textContent}`,
        ),
      );
      const how = `${path}#how ${t(lang, 'nav.how')}`;
      expect(visitor).toContain(how);
      expect(signedIn.indexOf(how)).toBe(2);
      expect(signedIn).toHaveLength(6);
      expect(signedIn.join()).not.toContain(t(lang, 'nav.home'));
    }
  });

  it('TC-R1-96-52 a page below a menu item has aria-current="true", its own page has "page"', () => {
    const marked = (currentNavMatch?: 'page' | 'true'): (string | null)[][] => {
      const host = shell({
        lang: 'en',
        path: '/drives/x/apply',
        user: { name: S.candidate.name, registrationNo: S.registrationNumber },
        currentNav: 'adverts',
        currentNavMatch,
      });
      return [...host.querySelectorAll('nav [aria-current]')].map((link) => [
        link.textContent,
        link.getAttribute('aria-current'),
      ]);
    };
    expect(marked('true')).toEqual([['Advertisements', 'true']]);
    expect(marked('page')).toEqual([['Advertisements', 'page']]);
    expect(marked()).toEqual([['Advertisements', 'page']]);
  });
});
