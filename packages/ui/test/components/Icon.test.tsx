import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { primitiveFixtures } from '../../src/fixtures/primitives.js';
import { Icon, ICON_NAMES, type IconName } from '../../src/primitives/index.js';

// The icons of the menu and the frame of the console (R1-161).
const CONSOLE_ICONS = [
  'dashboard',
  'sliders',
  'grid',
  'database',
  'copy',
  'pause',
  'inbox',
  'users',
  'log',
  'shrink',
  'grow',
  'signOut',
  'display',
  'moon',
  'sun',
];
const NAMES = [
  'check',
  'alert',
  'info',
  'upload',
  'download',
  'close',
  'calendar',
  'clock',
  'file',
  'user',
  'printer',
  'pen',
  'menu',
  'search',
  'lock',
];

/** The field icons of R1-96 (owner decision 7 of 2026-12-22). They are not in the mockups. */
const FIELD_ICONS = [
  'phone',
  'mail',
  'key',
  'card',
  'pin',
  'house',
  'shield',
  'hash',
  'eye',
  'eyeOff',
];

/** The shapes of `ICONS` of the mockup generator, the source of the design. */
function mockupShapes(): Map<string, string> {
  const source = readFileSync(
    new URL('../../../../docs/ux/mockups/build.mjs', import.meta.url),
    'utf8',
  );
  const start = source.indexOf('const ICONS = {');
  const end = source.indexOf('\n};', start);
  const block = source.slice(start, end);
  const shapes = new Map<string, string>();
  for (const match of block.matchAll(/(\w+):\s*'([^']*)'/g)) {
    shapes.set(match[1] ?? '', match[2] ?? '');
  }
  return shapes;
}

/** React writes `<path></path>` for the `<path/>` of the mockups. */
function expand(shape: string): string {
  return shape.replace(/<(\w+)([^>]*?)\/>/g, '<$1$2></$1>');
}

describe('Icon', () => {
  it('TC-R1-96-45 the 10 field icons are decorative shapes with the same line as the others', () => {
    const seen = new Set<string>();
    for (const name of FIELD_ICONS as IconName[]) {
      const html = renderToStaticMarkup(<Icon name={name} />);
      expect(html, name).toMatch(
        /^<svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true">.+<\/svg>$/,
      );
      expect(html, name).not.toMatch(/style|stroke|fill|href|width="1"/);
      seen.add(html);
    }
    expect(seen.size).toBe(FIELD_ICONS.length);
  });

  it('TC-R1-38-67 (a) each of the 15 icons of the mockups has the shape of the mockups', () => {
    expect([...ICON_NAMES]).toEqual([...NAMES, ...FIELD_ICONS, ...CONSOLE_ICONS]);
    const shapes = mockupShapes();
    expect([...shapes.keys()]).toEqual(NAMES);
    for (const name of NAMES as IconName[]) {
      const html = renderToStaticMarkup(<Icon name={name} />);
      expect({ name, html }).toEqual({
        name,
        html: `<svg class="rb-icon" viewBox="0 0 24 24" aria-hidden="true">${expand(shapes.get(name) ?? '')}</svg>`,
      });
      expect(html).not.toContain('style');
      const svgTag = html.slice(0, html.indexOf('>') + 1);
      expect(svgTag).not.toContain('width');
      expect(html).not.toContain('href');
    }
  });

  it('TC-R1-161-04 each icon of the console has its own shape and no colour or link of its own', () => {
    const seen = new Set<string>();
    for (const name of CONSOLE_ICONS as IconName[]) {
      const html = renderToStaticMarkup(<Icon name={name} />);
      seen.add(html);
      expect(html, name).not.toMatch(/style|stroke=|fill=|href/);
    }
    expect(seen.size).toBe(CONSOLE_ICONS.length);
  });

  it('TC-R1-38-67 (b) an unknown name throws', () => {
    expect(() => renderToStaticMarkup(<Icon name={'nope' as IconName} />)).toThrow(
      new Error('Unknown icon: nope'),
    );
  });

  it('TC-R1-38-67 (fixture) the icon fixture shows each icon before its name', () => {
    const html = renderToStaticMarkup(primitiveFixtures.icon?.render({ lang: 'en', params: {} }));
    for (const name of ICON_NAMES) {
      expect(html).toMatch(new RegExp(`<li><svg class="rb-icon"[^>]*>.*?</svg> ${name}</li>`));
    }
  });
});
