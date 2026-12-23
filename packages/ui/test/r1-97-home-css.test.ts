// R1-97 (Task A7): the rules of the home page in portal.css. Each part has a flat base rule with a
// border (High contrast), and the raised look is only in Light and Dark.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf, type CssRule } from './support/css.js';

const LOOK = ":where(html:not([data-theme='contrast']))";

/** The tokens that only Light and Dark use (plan "Global Constraints"). */
const GUARDED = [
  '--shadow-',
  '--radius-control',
  '--radius-card',
  '--primary-hi',
  '--primary-lo',
  '--bright',
  '--field)',
];

const home = parseRules(readText(join(packageDir, 'src/styles/portal.css'))).filter((rule) =>
  rule.selector.includes('.rb-home'),
);

/** The rules with this selector and exactly these media conditions. */
function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return home.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

function valuesOf(rule: CssRule): string {
  return rule.declarations.map((d) => `${d.property}: ${d.value}`).join('; ');
}

describe('the styles of the home page', () => {
  it('TC-R1-97-95 the rules of the home page obey the guards', () => {
    expect(rulesOf('.rb-portal .rb-home-hero').length).toBeGreaterThan(0);
    for (const rule of home) {
      const values = valuesOf(rule);
      const look = GUARDED.some((token) => values.includes(token)) || values.includes('gradient(');
      for (const selector of rule.selectors) {
        expect(selector).toContain('.rb-portal');
        expect(selector).not.toContain('.rb-console');
        if (look) expect(selector.startsWith(LOOK), `${selector} { ${values} }`).toBe(true);
      }
      for (const { property, value } of rule.declarations) {
        // The sizes --density-* are in rem (TC-R1-58-02); --home-small is a size of this block.
        if (['font', 'font-size', '--home-small'].includes(property)) {
          expect(value, rule.selector).toMatch(/rem|^var\(--(density-body|home-small)\)$/);
          expect(value, rule.selector).not.toMatch(/px/);
        }
      }
    }
  });

  it('TC-R1-97-95 each band, panel and tile has a flat base rule with a border', () => {
    for (const part of [
      'rb-home-hero',
      'rb-home-slab',
      'rb-home-tile',
      'rb-home-step',
      'rb-home-step-no',
      'rb-home-soon',
      'rb-home-notices',
      'rb-home-notice',
      'rb-home-ready',
    ]) {
      const base = rulesOf(`.rb-portal .${part}`);
      const properties = base.flatMap((rule) => rule.declarations.map((d) => d.property));
      expect(
        properties.some((property) => property.startsWith('border')),
        `${part} has a border`,
      ).toBe(true);
      expect(properties, part).not.toContain('box-shadow');
      expect(base.map(valuesOf).join(), part).not.toContain('gradient(');
    }
  });

  it('TC-R1-97-95 the focus ring is the inverse ring on the banner, the slab and the tiles', () => {
    const ring = home.filter((rule) => rule.selector.includes(':focus-visible'));
    expect(ring.length).toBeGreaterThan(0);
    for (const part of ['rb-home-hero', 'rb-home-slab', 'rb-home-tile']) {
      const own = ring.filter((rule) => rule.selector.includes(part));
      expect(valueOf(own, 'outline-color'), part).toBe('var(--focus-ring-inverse)');
    }
  });

  it('TC-R1-97-95 the slab is orange only in Light and Dark', () => {
    // The cyan ring of High contrast has 1.0:1 on its yellow --primary.
    expect(valueOf(rulesOf('.rb-portal .rb-home-slab'), 'background')).toBe('var(--brand-deep)');
    expect(valueOf(rulesOf(`${LOOK} .rb-portal .rb-home-slab`), 'background')).toBe(
      'var(--primary)',
    );
  });

  it('TC-R1-97-95 the 4 steps are 1, 2 and 4 columns', () => {
    const steps = '.rb-portal .rb-home-steps';
    const columns = 'grid-template-columns';
    expect(valueOf(rulesOf(steps), columns)).toBe('minmax(0, 1fr)');
    expect(valueOf(rulesOf(steps, '(width >= 768px)'), columns)).toBe('repeat(2, minmax(0, 1fr))');
    expect(valueOf(rulesOf(steps, '(width >= 1200px)'), columns)).toBe('repeat(4, minmax(0, 1fr))');
  });

  it('TC-R1-97-95 the banner has the full width, and 2 columns from 1024 px', () => {
    const page = '.rb-portal > .rb-page:has(> .rb-home)';
    // Alone in its rule: a browser with no :has drops only this rule.
    expect(rulesOf(page).map((rule) => rule.selectors)).toEqual([[page]]);
    expect(valueOf(rulesOf(page), 'max-width')).toBe('none');
    expect(valueOf(rulesOf(page), 'padding')).toBe('0');
    const inner = rulesOf('.rb-portal .rb-home-in');
    expect(valueOf(inner, 'max-width')).toBe('var(--container-max)');
    expect(valueOf(inner, 'padding')).toMatch(/ var\(--page-pad\)$/);
    const banner = '.rb-portal .rb-home-hero > .rb-home-in';
    expect(valueOf(rulesOf(banner), 'grid-template-columns')).toBe('minmax(0, 1fr)');
    // To 1199 px the board is wider, so that the link of the advertisement has 1 line.
    expect(valueOf(rulesOf(banner, '(width >= 1024px)'), 'grid-template-columns')).toBe(
      'minmax(0, 1fr) minmax(0, 1.3fr)',
    );
    expect(valueOf(rulesOf(banner, '(width >= 1200px)'), 'grid-template-columns')).toBe(
      'minmax(0, 1fr) minmax(0, 1.1fr)',
    );
  });

  it('TC-R1-97-95 the clear control has the height of the box: 38 px, and 44 px on a phone', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-home-search .rb-home-clear'), 'min-height')).toBe(
      'max(var(--control-h), var(--target-min))',
    );
  });

  it('TC-R1-97-95 the date and the link of a notice have 1 baseline from 768 px', () => {
    const wide = '(width >= 768px)';
    expect(valueOf(rulesOf('.rb-portal .rb-home-notice', wide), 'align-items')).toBe('baseline');
    // The base rule of the link has its own align-self, which wins over the row.
    expect(valueOf(rulesOf('.rb-portal .rb-home-notice a', wide), 'align-self')).toBe('baseline');
  });

  it('TC-R1-97-95 a link of the slab with 2 lines has space above and below the text', () => {
    const link = '.rb-portal .rb-home-slab .rb-btn';
    expect(valueOf(rulesOf(link), 'padding-block')).toBe('0.375rem');
    expect(valueOf(rulesOf(link), 'line-height')).toBe('1.3');
  });

  it('TC-R1-97-95 only the widths 768, 1024 and 1200 px change the layout', () => {
    const media = new Set(home.flatMap((rule) => rule.media));
    for (const condition of media) {
      if (condition.includes('width')) expect(condition).toMatch(/\b(768|1024|1200)px\)$/);
    }
  });
});
