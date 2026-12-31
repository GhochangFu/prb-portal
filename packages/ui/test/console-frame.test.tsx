// @vitest-environment jsdom
// R1-161: the groups of the menu, the selected item, the coloured bar, the page strip and the cookie
// of the menu size. `render` is renderToStaticMarkup; jsdom only parses the markup.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CONSOLE_FUNCTIONS,
  type ConsoleFunctionKey,
  consoleFunctionOf,
  consoleGroups,
  ConsoleShell,
  type MenuSize,
  PageStrip,
  parseMenuSize,
  resolveMenuSizePost,
} from '../src/console/index.js';
import { S } from '../src/fixtures/sample.js';

function dom(node: ReactElement): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(node);
  return host;
}

const texts = (list: Iterable<Element>): string[] => [...list].map((e) => e.textContent);

function shell(
  path: string,
  items: readonly ConsoleFunctionKey[],
  menuSize?: MenuSize,
): HTMLElement {
  return dom(
    <ConsoleShell
      path={path}
      display={{ theme: 'light', textSize: 100 }}
      staff={S.staff}
      items={items}
      current={consoleFunctionOf(path)?.key}
      menuSize={menuSize}
    >
      <PageStrip title="The title" meta="Meta" lead="Lead" />
    </ConsoleShell>,
  );
}

const ALL = CONSOLE_FUNCTIONS.map((f) => f.key);

describe('the groups of the menu', () => {
  it('TC-R1-161-08 a group with no function has no title and no link in the bar', () => {
    expect(consoleGroups([])).toEqual([]);
    expect(consoleGroups(['audit', 'holds']).map((g) => g.label)).toEqual([
      'Applications',
      'Administration',
    ]);
    const host = shell('/holds', ['holds', 'audit']);
    expect(texts(host.querySelectorAll('nav[aria-label="Console"] .rb-console-nav-title'))).toEqual(
      ['Applications', 'Administration'],
    );
    const bar = [...host.querySelectorAll('nav[aria-label="Menu groups"] a')];
    // The link of a group opens its first function that the staff member has.
    expect(bar.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Applications', '/holds'],
      ['Administration', '/audit-log'],
    ]);
    expect(bar.map((a) => a.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(shell('/', []).querySelector('nav[aria-label="Menu groups"]')).toBeNull();
  });

  it('TC-R1-161-08 each function has 1 group, and the groups keep the order of the functions', () => {
    expect(consoleGroups(ALL).flatMap((g) => g.functions.map((f) => f.key))).toEqual(ALL);
  });

  it.each([
    ['/drives', 'drives'],
    ['/drives/kp_si_2023/versions/3?tab=1', 'drives'],
    ['/contact-changes', 'contact-changes'],
    ['/contact-changes/candidates/1', 'contact-changes'],
    ['/contact-changes/requests', 'contact-requests'],
    ['/contact-changes/requests/7#top', 'contact-requests'],
    ['/staff-list', undefined],
    ['/', undefined],
    ['/account/password', undefined],
  ])('TC-R1-161-12 the page %s selects %s', (path, key) => {
    expect(consoleFunctionOf(path)?.key).toBe(key);
  });

  it('TC-R1-161-12 the page itself is "page", a page below it is "true"', () => {
    const current = (path: string): (string | null)[] =>
      [...shell(path, ALL).querySelectorAll('nav[aria-label="Console"] [aria-current]')].flatMap(
        (a) => [a.textContent, a.getAttribute('aria-current')],
      );
    expect(current('/staff')).toEqual(['Staff accounts', 'page']);
    expect(current('/staff?role=prb_user')).toEqual(['Staff accounts', 'page']);
    expect(current('/staff/7')).toEqual(['Staff accounts', 'true']);
  });
});

describe('the page strip', () => {
  it('TC-R1-161-13 has the breadcrumb, 1 h1, the meta line and the lead', () => {
    const list = shell('/staff', ALL).querySelector('.rb-console-strip');
    const trail = list?.querySelector('nav[aria-label="Breadcrumb"]');
    expect(texts(trail?.querySelectorAll('li') ?? [])).toEqual([
      'Administration',
      'Staff accounts',
    ]);
    expect(trail?.querySelector('a')).toBeNull();
    expect(texts(list?.querySelectorAll('h1') ?? [])).toEqual(['The title']);
    expect(list?.querySelector('.rb-console-strip-meta')?.textContent).toBe('Meta');
    expect(list?.querySelector('.rb-console-strip-lead')?.textContent).toBe('Lead');
    // On a page below the function, its name is a link back.
    const below = shell('/staff/7', ALL).querySelector('nav[aria-label="Breadcrumb"] a');
    expect([below?.textContent, below?.getAttribute('href')]).toEqual(['Staff accounts', '/staff']);
    // No function, no breadcrumb.
    expect(shell('/', ALL).querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
  });

  it('TC-R1-161-13 has at most 1 primary action, a badge, and the language of a Bengali title', () => {
    const primary = { label: 'New', href: '/new', variant: 'primary' } as const;
    const host = dom(
      <PageStrip title="অনিতা" titleLang="bn" badge="Read only" icon="lock" actions={[primary]} />,
    );
    expect(host.querySelector('h1')?.lang).toBe('bn');
    expect(host.querySelector('.rb-badge')?.textContent).toBe('Read only');
    expect(host.querySelector('.rb-console-strip-actions a')?.getAttribute('href')).toBe('/new');
    expect(() =>
      renderToStaticMarkup(
        <PageStrip title="Staff" actions={[primary, { ...primary, href: '/b' }]} />,
      ),
    ).toThrow('PageStrip: at most one primary action');
  });
});

describe('the size of the menu', () => {
  it('TC-R1-161-14 only the 2 words of the list are a size', () => {
    expect(parseMenuSize('full')).toBe('full');
    expect(parseMenuSize('small')).toBe('small');
    for (const bad of [
      undefined,
      null,
      '',
      'Full',
      ' small',
      'small, full',
      '"><script>',
      'small'.repeat(5000),
    ]) {
      expect(parseMenuSize(bad), String(bad).slice(0, 20)).toBeUndefined();
    }
  });

  it('TC-R1-161-14 the POST sets the cookie for 1 year and goes back to this site only', () => {
    expect(
      resolveMenuSizePost({ size: 'small', returnTo: '/drives?tab=2' }, { secure: true }),
    ).toEqual({
      location: '/drives?tab=2',
      setCookies: [
        'prb_console_menu=small; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=31536000',
      ],
    });
    expect(
      resolveMenuSizePost({ size: 'wide', returnTo: '//evil.example/x' }, { secure: false }),
    ).toEqual({ location: '/', setCookies: [] });
  });

  it('TC-R1-161-15 the server renders the size, and with no JavaScript the buttons are a form', () => {
    const root = (size?: MenuSize) =>
      shell('/staff?q=a', ALL, size).querySelector(':scope > .rb-console');
    expect(root()?.hasAttribute('data-menu')).toBe(false);
    expect(root('small')?.getAttribute('data-menu')).toBe('small');
    const form = root()?.querySelector('form[action="/menu-size"]');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.querySelector('input[name="returnTo"]')?.getAttribute('value')).toBe('/staff?q=a');
    expect(
      [...(form?.querySelectorAll('button[name="size"]') ?? [])].map((b) => [
        b.textContent,
        b.getAttribute('value'),
      ]),
    ).toEqual([
      ['Make the menu small', 'small'],
      ['Show the full menu', 'full'],
    ]);
  });
});
