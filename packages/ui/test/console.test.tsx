// @vitest-environment jsdom
// The console shell and the figure row (Task 8). `render` is renderToStaticMarkup; jsdom only
// parses the markup.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CONSOLE_FUNCTIONS,
  ConsoleShell,
  ConsoleSideNav,
  DriveSwitch,
  FigureRow,
} from '../src/console/index.js';
import { consoleFixtures } from '../src/fixtures/console.js';
import { CONSOLE9, S } from '../src/fixtures/sample.js';

const DISPLAY = { theme: 'light', textSize: 100 } as const;

// The labels of the side navigation: the 9 functions of CONSOLE9 (design §11.2) and, after the
// duplicate check, the held applications of R1-68 (design §7, owner answer OQ10) and the 2
// functions of the contact changes of R1-105, and the messages of R1-114; after the templates, the master data of R1-107.
const LABELS = [
  ...CONSOLE9.slice(0, 6),
  'Held applications',
  'Contact changes',
  'Contact change requests',
  'Messages',
  ...CONSOLE9.slice(6, 7),
  'Master data',
  ...CONSOLE9.slice(7),
];

const STATS = [
  { label: 'Registrations', count: 184233, today: 2140 },
  { label: 'Applications started', count: 121904, today: 1812 },
  { label: 'Submitted', count: 96518, today: 1203 },
  { label: 'Fee confirmed', count: 91207, today: 0 },
] as const;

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

/** The root element of a shell. React 19 puts a `<link rel="preload" as="image">` before it. */
function rootOf(host: HTMLElement): HTMLElement {
  return one(host, ':scope > div');
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function signedIn(items: readonly string[] = CONSOLE_FUNCTIONS.map((f) => f.key)): ReactElement {
  return (
    <ConsoleShell
      path="/dashboard"
      display={DISPLAY}
      staff={S.staff}
      drives={S.drives}
      currentDrive="d-wbp-con-26"
      items={items}
      current="dashboard"
    >
      <h1>Dashboard</h1>
    </ConsoleShell>
  );
}

function signedOut(): ReactElement {
  return (
    <ConsoleShell path="/" display={DISPLAY}>
      <h1>Sign in</h1>
    </ConsoleShell>
  );
}

describe('CONSOLE_FUNCTIONS', () => {
  it('TC-R1-38-68 has the 9 functions of CONSOLE9, Held applications, the contact changes and Master data in order, with their paths', () => {
    expect(CONSOLE_FUNCTIONS.map((f) => f.label)).toEqual(LABELS);
    expect(CONSOLE_FUNCTIONS.map((f) => f.key)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'helpdesk',
      'payments',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'templates',
      'masters',
      'staff',
      'audit',
    ]);
    expect(CONSOLE_FUNCTIONS.map((f) => f.href)).toEqual([
      '/dashboard',
      '/drives',
      '/seat-matrix',
      '/helpdesk',
      '/payments',
      '/duplicates',
      '/holds',
      '/contact-changes',
      '/contact-changes/requests',
      '/messages',
      '/templates',
      '/master-data',
      '/staff',
      '/audit-log',
    ]);
  });
});

describe('ConsoleShell', () => {
  it('TC-R1-38-68 renders the signed-in console shell', () => {
    const html = renderToStaticMarkup(signedIn());
    const host = dom(signedIn());

    expect(html).not.toContain(' style="');
    const root = rootOf(host);
    expect(root.className).toBe('rb-root rb-console');

    // The brand with "Admin console" and the 2 names of the Board.
    const brand = one(host, 'a.rb-brand');
    expect(brand.getAttribute('href')).toBe('/');
    expect(one(brand, '.rb-console-appname').textContent).toBe('Admin console');
    expect(one(brand, '.rb-brand-name').textContent).toBe('West Bengal Police Recruitment Board');
    const sub = one(brand, '.rb-brand-sub');
    expect(sub.getAttribute('lang')).toBe('bn');
    expect(sub.textContent).toMatch(/[ঀ-৿]/);
    expect(one(brand, 'img.rb-logo').getAttribute('alt')).toBe('');

    // The drive switch: a native select with a visible label.
    const drive = one(host, '.rb-console-drive');
    const select = one(drive, 'select');
    expect(select.className).toBe('rb-select rb-console-select');
    expect(select.id).not.toBe('');
    const label = one(drive, 'label');
    expect(label.className).toBe('rb-label rb-small');
    expect(label.textContent).toBe('Drive');
    expect(label.getAttribute('for')).toBe(select.id);
    const options = [...select.querySelectorAll('option')];
    expect(options.map((o) => o.value)).toEqual(['d-wbp-con-26', 'd-kp-si-26']);
    expect(texts(options)).toEqual([
      'WBP Constable 2026 (sample)',
      'KP Sub-Inspector 2026 (sample)',
    ]);
    expect((select as HTMLSelectElement).value).toBe('d-wbp-con-26');
    expect(options.filter((o) => o.selected).map((o) => o.textContent)).toEqual([
      'WBP Constable 2026 (sample)',
    ]);

    // The staff block.
    const user = one(host, '.rb-header-user');
    expect(one(user, '.rb-header-user-name').textContent).toBe('Sourav Pal');
    expect(one(user, '.rb-header-user-id').textContent).toBe('PRB admin');
    const signOut = one(user, 'a');
    expect(signOut.textContent).toBe('Sign out');
    expect(signOut.getAttribute('href')).toBe('/sign-out');

    // The Menu button controls the side navigation.
    const menu = one(host, 'button.rb-menu-btn');
    expect(menu.textContent).toBe('Menu');
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    // The side navigation: 11 links in the order of LABELS, only Dashboard is current.
    const nav = one(host, 'nav');
    expect(nav.className).toBe('rb-console-side');
    expect(nav.getAttribute('aria-label')).toBe('Console');
    // Server markup: no data-open and a hidden Menu button (no JavaScript: the side nav shows).
    expect(nav.hasAttribute('data-open')).toBe(false);
    expect(menu.hasAttribute('hidden')).toBe(true);
    expect(menu.getAttribute('aria-controls')).toBe(nav.id);
    expect(nav.parentElement?.className).toBe('rb-console-layout');
    const links = [...nav.querySelectorAll('ul > li > a')];
    expect(texts(links)).toEqual(LABELS);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(CONSOLE_FUNCTIONS.map((f) => f.href));
    expect(texts(host.querySelectorAll('[aria-current]'))).toEqual(['Dashboard']);
    expect(one(host, '[aria-current]').getAttribute('aria-current')).toBe('page');
    const note = one(nav, 'p');
    expect(note.textContent).toBe('You see only the functions of your role.');
    expect(note.className).toBe('rb-small rb-muted rb-console-side-note');

    // One main, the target of the skip link.
    const main = one(host, 'main');
    expect(main.id).toBe('main');
    expect(main.className).toBe('rb-console-main');
    expect(main.getAttribute('tabindex')).toBe('-1');
    expect(main.parentElement?.className).toBe('rb-console-layout');
    expect(one(main, 'h1').textContent).toBe('Dashboard');

    // The footer.
    const footer = one(host, 'footer.rb-footer');
    expect(texts(footer.querySelectorAll('.rb-footer-base > span'))).toEqual([
      'West Bengal Police Recruitment Board: admin console',
      'Every action is written to the audit log',
    ]);

    // The utility bar: the skip link and the display settings, no language switch.
    const utility = one(host, 'header .rb-utility');
    expect(one(utility, 'a[href="#main"]').textContent).toBe('Skip to main content');
    expect(one(utility, '[role="group"][aria-label="Text size"]')).toBeTruthy();
    expect(one(utility, '[role="group"][aria-label="Colour theme"]')).toBeTruthy();
    expect(host.querySelectorAll('[aria-label="Language"]')).toHaveLength(0);
    expect(host.textContent).not.toContain('বাংলা');
    expect(host.querySelectorAll('[hreflang]')).toHaveLength(0);
    expect(one(utility, 'input[name="returnTo"]').getAttribute('value')).toBe('/dashboard');
  });

  it('TC-R1-38-68 renders the side navigation and the drive switch alone', () => {
    const nav = dom(<ConsoleSideNav id="side" open items={['helpdesk', 'audit']} />);
    const side = one(nav, 'nav');
    expect(side.id).toBe('side');
    expect(side.getAttribute('data-open')).toBe('true');
    expect(texts(side.querySelectorAll('a'))).toEqual(['Helpdesk search', 'Audit log']);
    expect(side.querySelectorAll('[aria-current]')).toHaveLength(0);

    const drive = dom(<DriveSwitch drives={S.drives} />);
    const select = one(drive, 'select') as HTMLSelectElement;
    expect(select.value).toBe('d-wbp-con-26');
    expect(one(drive, 'label').getAttribute('for')).toBe(select.id);
  });

  it('TC-R1-38-69 (a) shows only the functions that it gets', () => {
    const host = dom(signedIn(['dashboard', 'helpdesk']));
    const nav = one(host, 'nav[aria-label="Console"]');
    expect(texts(nav.querySelectorAll('a'))).toEqual(['Dashboard', 'Helpdesk search']);
    expect(nav.querySelectorAll('a').length).toBe(2);
    for (const absent of ['Staff accounts', 'Audit log', 'Drive configuration']) {
      expect(count(host.textContent, absent), absent).toBe(0);
    }
  });

  it('TC-R1-38-69 (b) with no function has no list and no Menu button', () => {
    const host = dom(signedIn([]));
    const nav = one(host, 'nav[aria-label="Console"]');
    expect(nav.querySelectorAll('ul')).toHaveLength(0);
    expect(nav.querySelectorAll('a')).toHaveLength(0);
    expect(host.querySelectorAll('button.rb-menu-btn')).toHaveLength(0);
    expect(texts(host.querySelectorAll('button'))).not.toContain('Menu');
  });

  it('TC-R1-38-69 (c) throws for a key outside the closed list', () => {
    expect(() => renderToStaticMarkup(signedIn(['dashboard', 'sql']))).toThrow(
      new Error('Unknown console function: sql'),
    );
  });

  it('TC-R1-38-70 (unit) without staff shows no function and no drive', () => {
    const html = renderToStaticMarkup(signedOut());
    const host = dom(signedOut());

    expect(html).not.toContain(' style="');
    expect(rootOf(host).className).toBe('rb-root rb-console');
    expect(one(host, '.rb-console-appname').textContent).toBe('Admin console');
    expect(host.querySelectorAll('nav')).toHaveLength(0);
    expect(host.querySelectorAll('select')).toHaveLength(0);
    expect(host.querySelectorAll('.rb-console-drive')).toHaveLength(0);
    expect(host.querySelectorAll('button.rb-menu-btn')).toHaveLength(0);
    for (const label of LABELS) {
      expect(count(host.textContent, label), label).toBe(0);
    }
    for (const fn of CONSOLE_FUNCTIONS) {
      expect(host.querySelectorAll(`a[href="${fn.href}"]`), fn.href).toHaveLength(0);
    }
    for (const absent of ['Sign out', 'Sourav Pal', 'PRB admin', 'WBP Constable 2026']) {
      expect(host.textContent, absent).not.toContain(absent);
    }
    expect(host.querySelectorAll('[aria-label="Language"]')).toHaveLength(0);
    expect(one(host, 'a[href="#main"]').textContent).toBe('Skip to main content');
    expect(one(host, '[aria-label="Text size"]')).toBeTruthy();
    expect(one(host, '[aria-label="Colour theme"]')).toBeTruthy();

    const main = one(host, 'main');
    expect(main.id).toBe('main');
    expect(main.className).toBe('rb-page rb-narrow');
    expect(main.getAttribute('tabindex')).toBe('-1');
    expect(texts(host.querySelectorAll('footer .rb-footer-base > span'))).toEqual([
      'West Bengal Police Recruitment Board: admin console',
      'For staff of the Board only',
    ]);
  });

  it('TC-R1-38-70 (unit) the console-shell fixture has a signed-out form', () => {
    const entry = consoleFixtures['console-shell'];
    expect(entry?.fullPage).toBe(true);
    const full = dom(
      entry?.render({ lang: 'en', params: { theme: 'dark', size: '120' } }) ?? <p />,
    );
    expect(texts(full.querySelectorAll('nav[aria-label="Console"] a'))).toEqual(LABELS);
    expect(one(full, 'select option[selected]').textContent).toBe('WBP Constable 2026 (sample)');
    expect(one(full, 'button[aria-pressed="true"][value="dark"]')).toBeTruthy();
    expect(one(full, 'button[aria-pressed="true"][value="120"]')).toBeTruthy();
    expect(one(full, 'main h1').textContent).toBe('Dashboard');

    const out = dom(entry?.render({ lang: 'en', params: { signedOut: '1' } }) ?? <p />);
    expect(out.querySelectorAll('nav')).toHaveLength(0);
    expect(out.querySelectorAll('select')).toHaveLength(0);
    expect(out.textContent).toContain('For staff of the Board only');
  });
});

describe('FigureRow', () => {
  it('TC-R1-38-72 renders the figures with Indian grouping', () => {
    const html = renderToStaticMarkup(<FigureRow items={STATS} />);
    const host = dom(<FigureRow items={STATS} />);

    expect(html).not.toContain(' style="');
    const dl = one(host, 'dl');
    // `.rb-console-stats dd` sets `font-variant-numeric: tabular-nums` (additions.css).
    expect(dl.className).toBe('rb-console-stats');
    const rows = [...dl.children];
    expect(rows.map((r) => r.tagName.toLowerCase())).toEqual(['div', 'div', 'div', 'div']);
    expect(rows.map((r) => r.querySelector('dt')?.textContent)).toEqual([
      'Registrations',
      'Applications started',
      'Submitted',
      'Fee confirmed',
    ]);
    const values = rows.map((r) => r.querySelector('dd')?.firstChild?.textContent);
    expect(values).toEqual(['1,84,233', '1,21,904', '96,518', '91,207']);
    const today = rows.map((r) => r.querySelector('dd > small')?.textContent);
    expect(today).toEqual(['+2,140 today', '+1,812 today', '+1,203 today', '+0 today']);
  });

  it('TC-R1-38-72 throws RangeError for a count or a today value below 0 or not whole', () => {
    expect(() =>
      renderToStaticMarkup(<FigureRow items={[{ label: 'Registrations', count: -1, today: 0 }]} />),
    ).toThrow(RangeError);
    expect(() =>
      renderToStaticMarkup(
        <FigureRow items={[{ label: 'Registrations', count: 1, today: 1.5 }]} />,
      ),
    ).toThrow(RangeError);
  });

  it('TC-R1-38-72 the figure-row fixture has the 4 figures', () => {
    const host = dom(consoleFixtures['figure-row']?.render({ lang: 'en', params: {} }) ?? <p />);
    expect(texts(host.querySelectorAll('dt'))).toEqual(STATS.map((s) => s.label));
  });
});

describe('R1-24 additions', () => {
  it('TC-R1-24-67 (ui) a figure with no today value shows no "+… today"', () => {
    const html = renderToStaticMarkup(
      <FigureRow items={[{ label: 'Applications', count: 165 }]} />,
    );
    expect(html).toContain('165');
    expect(html).not.toContain('<small');
    expect(html).not.toContain('today');

    const withToday = renderToStaticMarkup(
      <FigureRow items={[{ label: 'Applications', count: 165, today: 3 }]} />,
    );
    expect(withToday).toContain('+3 today');
  });

  it('TC-R1-24-80 (ui) a Bengali staff name has lang="bn"', () => {
    const name = 'সৌরভ পাল';
    const shell = (nameLang?: 'bn'): ReactElement => (
      <ConsoleShell
        path="/dashboard"
        display={DISPLAY}
        staff={{ name, role: 'Super admin', nameLang }}
      >
        <h1>Dashboard</h1>
      </ConsoleShell>
    );

    const bn = one(dom(shell('bn')), '.rb-header-user-name');
    expect(bn.getAttribute('lang')).toBe('bn');
    // Same code units, so the same code points: no normalisation of the stored name.
    expect(bn.textContent).toBe(name);

    const plain = one(dom(shell()), '.rb-header-user-name');
    expect(plain.hasAttribute('lang')).toBe(false);
  });
});
