import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { primitiveFixtures } from '../../src/fixtures/primitives.js';
import { Icon, ICON_NAMES, type IconName } from '../../src/primitives/index.js';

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
  it('TC-R1-38-67 (a) each of the 15 icons has the shape of the mockups', () => {
    expect([...ICON_NAMES]).toEqual(NAMES);
    const shapes = mockupShapes();
    expect([...shapes.keys()]).toEqual(NAMES);
    for (const name of ICON_NAMES) {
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
