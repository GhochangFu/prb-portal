// R1-97 (Task B2): the rules of the dashboard in portal.css. Each part has a flat base rule with a
// border (High contrast), and the raised look is only in Light and Dark. The pinned rules of
// .rb-dash and .rb-dash-card (R1-62) do not change.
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

const dash = parseRules(readText(join(packageDir, 'src/styles/portal.css'))).filter((rule) =>
  rule.selector.includes('.rb-dash'),
);

/** The rules with this selector and exactly these media conditions. */
function rulesOf(selector: string, ...media: string[]): CssRule[] {
  return dash.filter(
    (rule) => rule.selectors.includes(selector) && rule.media.join() === media.join(),
  );
}

function valuesOf(rule: CssRule | undefined): string {
  return (rule?.declarations ?? []).map((d) => `${d.property}: ${d.value}`).join('; ');
}

describe('the styles of the dashboard', () => {
  it('TC-R1-97-58 (rules of B) the rules of the dashboard obey the guards', () => {
    expect(rulesOf('.rb-portal .rb-dash-next').length).toBeGreaterThan(0);
    for (const rule of dash) {
      const values = valuesOf(rule);
      const look = GUARDED.some((token) => values.includes(token)) || values.includes('gradient(');
      for (const selector of rule.selectors) {
        expect(selector).toContain('.rb-portal');
        expect(selector).not.toContain('.rb-console');
        for (const name of ['rb-kv', 'rb-panel', 'rb-profile', 'rb-review', 'rb-preview']) {
          expect(selector, name).not.toContain(name);
        }
        if (look) expect(selector.startsWith(LOOK), `${selector} { ${values} }`).toBe(true);
      }
      for (const { property, value } of rule.declarations) {
        if (['font', 'font-size', '--dash-small'].includes(property)) {
          expect(value, rule.selector).toMatch(/rem|^var\(--dash-small\)$/);
          expect(value, rule.selector).not.toMatch(/px/);
        }
      }
    }
  });

  it('TC-R1-97-58 (rules of B) each band, card and tile has a flat base rule with a border', () => {
    for (const part of ['rb-dash-next', 'rb-dash-card', 'rb-dash-card-icon', 'rb-dash-sec']) {
      const base = rulesOf(`.rb-portal .${part}`);
      const properties = base.flatMap((rule) => rule.declarations.map((d) => d.property));
      expect(
        properties.some((property) => property.startsWith('border')),
        `${part} has a border`,
      ).toBe(true);
      expect(properties, part).not.toContain('box-shadow');
      expect(base.map((rule) => valuesOf(rule)).join(), part).not.toContain('gradient(');
    }
  });

  it('TC-R1-97-58 (rules of B) the pinned rules of the tiles do not change', () => {
    const list = '.rb-portal .rb-dash';
    const columns = 'grid-template-columns';
    expect(rulesOf(list).map((rule) => valuesOf(rule))).toEqual([
      'display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--density-gap-row) var(--density-gap-col); list-style: none; margin: 0; padding: 0',
    ]);
    expect(valueOf(rulesOf(list, '(width >= 768px)'), columns)).toBe('repeat(2, minmax(0, 1fr))');
    expect(valueOf(rulesOf(list, '(width >= 1200px)'), columns)).toBe('repeat(4, minmax(0, 1fr))');
    expect(valuesOf(rulesOf('.rb-portal .rb-dash-card')[0])).toBe(
      'display: flex; align-items: center; min-height: max(3rem, var(--target-min)); padding: var(--density-card-pad); background: var(--surface); border: var(--border-card) solid var(--line); border-radius: var(--radius-lg); font-weight: 600',
    );
  });

  it('TC-R1-97-58 (rules of B) the band is navy with the inverse focus ring', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-dash-next'), 'background')).toBe('var(--brand-deep)');
    expect(valueOf(rulesOf('.rb-portal .rb-dash-next'), 'color')).toBe('var(--on-brand-deep)');
    const ring = rulesOf('.rb-portal .rb-dash-next :focus-visible');
    expect(valueOf(ring, 'outline-color')).toBe('var(--focus-ring-inverse)');
  });

  it('TC-R1-97-58 (rules of B) the progress is a progress element with a text, 1 rule for each engine', () => {
    const bar = '.rb-portal .rb-dash-progress progress';
    // The edge has 3:1 on the band (TC-R1-97-96), so an empty part is also visible.
    expect(valueOf(rulesOf(bar), 'border')).toBe(
      'var(--border-card) solid var(--on-brand-deep-muted)',
    );
    // 2 vendor names in 1 selector list make the full rule invalid.
    for (const rule of dash) {
      const vendor = rule.selectors.filter((selector) => selector.includes('::-'));
      if (vendor.length > 0) expect(rule.selectors, rule.selector).toHaveLength(1);
    }
    // Forced colours remove each background: there the browser draws the bar.
    expect(valueOf(rulesOf(bar, '(forced-colors: active)'), 'appearance')).toBe('auto');
  });

  it('TC-R1-97-58 (rules of B) the applications are a table from 768 px, and blocks on a phone', () => {
    const phone = '(width < 768px)';
    const cells = '.rb-portal .rb-dash-apps :is(tbody, tr, td)';
    expect(valueOf(rulesOf(cells, phone), 'display')).toBe('block');
    // The head stays for a screen reader (the roles are in the markup).
    const head = rulesOf('.rb-portal .rb-dash-apps thead', phone);
    expect(valueOf(head, 'position')).toBe('absolute');
    expect(valueOf(head, 'display')).toBeUndefined();
    // Its cells are as small as the head: else they are over the first row and pass the edge.
    const headCells = rulesOf('.rb-portal .rb-dash-apps thead :is(tr, th)', phone);
    expect(valuesOf(headCells[0])).toBe(
      'display: block; width: 1px; height: 1px; padding: 0; overflow: hidden; white-space: nowrap',
    );
    const cols = rulesOf('.rb-portal .rb-dash-cols');
    expect(valueOf(cols, 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(
      valueOf(rulesOf('.rb-portal .rb-dash-cols', '(width >= 1200px)'), 'grid-template-columns'),
    ).toBe('minmax(0, 1fr) 18.75rem');
  });

  it('TC-R1-97-58 (rules of B) a row with a link is as high as the other rows on a phone', () => {
    // The target of 44 px stays; the negative margins take the added space away.
    const link = rulesOf('.rb-portal .rb-dash-apps a', '(width < 768px)');
    expect(valueOf(link, 'padding-block')).toBe('0.75rem 0.5rem');
    expect(valueOf(link, 'margin-block')).toBe('-0.75rem -0.5rem');
    expect(valueOf(rulesOf('.rb-portal .rb-dash-sec a'), 'min-height')).toBe('var(--target-min)');
  });

  it('TC-R1-97-58 (rules of B) the band has an edge in Dark, and its title wraps as a text', () => {
    // The navy of Dark is almost the colour of the page: --brand-deep as the edge is not visible.
    expect(valueOf(rulesOf(`${LOOK} .rb-portal .rb-dash-next`), 'border-color')).toBe(
      'var(--brand-deep-hover)',
    );
    // Balanced lines put the force and the post of a drive name on 2 lines.
    expect(valueOf(rulesOf('.rb-portal .rb-dash-next h2'), 'text-wrap')).toBe('wrap');
  });

  it('TC-R1-97-58 (rules of B) a date does not break, and a state has 1 line in the table', () => {
    expect(valueOf(rulesOf('.rb-portal .rb-dash-page time'), 'white-space')).toBe('nowrap');
    const badge = '.rb-portal .rb-dash-apps .rb-badge';
    expect(rulesOf(badge)).toEqual([]);
    expect(valueOf(rulesOf(badge, '(width < 768px)'), 'white-space')).toBe('normal');
  });

  it('TC-R1-97-58 (rules of B) only the widths 768, 1024 and 1200 px change the layout', () => {
    for (const condition of new Set(dash.flatMap((rule) => rule.media))) {
      if (condition.includes('width')) expect(condition).toMatch(/\b(768|1024|1200)px\)$/);
    }
  });
});
