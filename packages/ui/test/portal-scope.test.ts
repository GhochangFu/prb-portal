// R1-58: the portal scope `rb-portal` and the density tokens of layout A (revamp §6.1, §6.3,
// §12). The first block is a guard test: it passes on the tree before R1-58 and stays green.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { consoleFixtures } from '../src/fixtures/console.js';
import { ADDR, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { PortalShell } from '../src/shell/index.js';
import { compareTokensCss, generateTokensCss, type TokensJson } from '../src/testing/index.js';
import {
  packageDir,
  parseRules,
  readText,
  repoDir,
  rulesWith,
  splitSelectors,
  stripComments,
  valueOf,
  type CssRule,
} from './support/css.js';

const TOKENS_CSS = join(packageDir, 'src/styles/tokens.css');
const RECIPES_CSS = join(packageDir, 'src/styles/recipes.css');
const TOKENS_JSON = join(repoDir, 'docs/design-system/tokens.json');
const BUNDLE_CSS = join(repoDir, 'docs/design-system/components/bundle.css');

/** The SHA-256 of the 4 files: a change of a shared token or recipe is a decision (last: R1-96). */
const SHA256: Readonly<Record<string, string>> = {
  [TOKENS_CSS]: 'ba6ba8060a32350e4c84e134deca207d8ef1399513c10e6b706a6d1d22a844c3',
  [RECIPES_CSS]: 'b2298f6c7cbfe60a009aa53549a5fcaa4fd851082083b024ce926b7790ac8748',
  [TOKENS_JSON]: '3b6773d1cd880040e6f3379e4ef392d35f19fc987d9a8f728c2412a736d77088',
  [BUNDLE_CSS]: '8500a2d7aea458876945479b032a98987513983b0bf864a827806a4157bf106d',
};

const COMPACT_PREFIXES = [
  '--density-',
  '--page-pad',
  '--bar-',
  '--wave-',
  '--grid-col-',
  '--side-col',
];

describe('the shared tokens (guard)', () => {
  it('TC-R1-58-01 the generated tokens and the recipes do not change', () => {
    const tokens = JSON.parse(readText(TOKENS_JSON)) as TokensJson;
    const tokensCss = readText(TOKENS_CSS);
    expect(compareTokensCss(tokens, tokensCss)).toEqual([]);
    expect(generateTokensCss(tokens)).toBe(tokensCss);

    const rules = parseRules(tokensCss);
    const root = rulesWith(rules, ':root').filter((rule) => rule.media.length === 0);
    expect(valueOf(root, '--container-max')).toBe('1200px');
    expect(valueOf(root, '--control-h')).toBe('48px');
    expect(valueOf(root, '--control-h-sm')).toBe('40px');
    expect(valueOf(root, '--header-h')).toBe('72px');
    expect(valueOf(root, '--form-max')).toBe('760px');

    const properties = rules.flatMap((rule) => rule.declarations.map((d) => d.property));
    expect(properties.length).toBeGreaterThan(0);
    for (const property of properties) {
      for (const prefix of COMPACT_PREFIXES) {
        expect(property.startsWith(prefix), property).toBe(false);
      }
    }

    for (const [file, sha] of Object.entries(SHA256)) {
      expect(createHash('sha256').update(readFileSync(file)).digest('hex'), file).toBe(sha);
    }
  });
});

const STYLE_DIR = join(packageDir, 'src/styles');
const PORTAL_CSS = join(STYLE_DIR, 'portal.css');

/** The scope tokens of layout A (revamp §6.3) and the page width. */
const SCOPE_PREFIXES = [
  '--density-',
  '--page-pad',
  '--bar-h',
  '--wave-h',
  '--target-min',
  '--grid-col-min',
  '--side-col',
  '--container-max',
];

/**
 * The class of the root element of the markup (React 19 can put a `<link rel="preload">` before
 * it). The test runs in node: jsdom has no file URL for the CSS reader.
 */
function rootClassOf(markup: string): string {
  const match = /^(?:<link[^>]*>)*<div class="([^"]*)"/.exec(markup);
  expect(match, markup.slice(0, 120)).not.toBeNull();
  return match?.[1] ?? '';
}

function portalRule(rules: CssRule[], media: string[]): CssRule {
  const found = rules.filter(
    (rule) => rule.selector === '.rb-portal' && rule.media.join(' ') === media.join(' '),
  );
  expect(found, `.rb-portal ${media.join(' ')}`).toHaveLength(1);
  return found[0] as CssRule;
}

describe('the portal scope', () => {
  it('TC-R1-58-02 each compact value is in the portal scope', () => {
    const portalCss = readText(PORTAL_CSS);
    const files = readdirSync(STYLE_DIR).filter((name) => name.endsWith('.css'));
    expect(files).toContain('portal.css');
    for (const name of files) {
      const css = readText(join(STYLE_DIR, name));
      for (const rule of parseRules(css)) {
        const scoped = rule.declarations.filter((d) =>
          SCOPE_PREFIXES.some((prefix) => d.property.startsWith(prefix)),
        );
        if (scoped.length === 0) continue;
        if (name === 'tokens.css' && rule.selector === ':root' && rule.media.length === 0) {
          expect(scoped.map((d) => `${d.property}: ${d.value}`)).toEqual([
            '--container-max: 1200px',
          ]);
          continue;
        }
        for (const selector of rule.selectors) {
          expect(selector.includes('.rb-portal'), `${name}: ${selector}`).toBe(true);
        }
      }
      if (name !== 'portal.css') expect(stripComments(css), name).not.toContain('1320px');
    }
    expect(portalCss).toContain('1320px');

    const portalRules = parseRules(portalCss);
    expect(portalRules.length).toBeGreaterThan(0);
    for (const rule of portalRules) {
      for (const selector of rule.selectors) {
        expect(selector.includes('.rb-portal'), selector).toBe(true);
        expect(selector.includes('.rb-console'), selector).toBe(false);
        expect([':root', 'html', '.rb-root']).not.toContain(selector);
      }
    }
    expect(stripComments(portalCss)).not.toContain('!important');

    for (const app of ['console', 'portal']) {
      const layout = readText(join(repoDir, `apps/${app}/app/layout.tsx`));
      const cssImports = [...layout.matchAll(/import\s+'([^']+\.css)';/g)].map((m) => m[1]);
      expect(cssImports, app).toEqual(['@prb/ui/styles.css', '@prb/ui/fonts.css']);
    }

    const portalClass = rootClassOf(
      renderToStaticMarkup(
        createElement(PortalShell, {
          lang: 'en',
          path: '/',
          display: { theme: 'light', textSize: 100 },
          settings: {
            address: ADDR,
            addressBn: ADDR,
            helpline: TEST_SETTINGS.helpline,
            hours: '',
            email: TEST_SETTINGS.email,
          },
          lastUpdated: '2026-12-07',
          user: { name: S.candidate.name, registrationNo: S.registrationNumber },
          currentNav: 'dashboard',
          children: createElement('h1', null, 'Dashboard'),
        }),
      ),
    );
    expect(portalClass).toBe('rb-root rb-portal');

    const consoleShell = consoleFixtures['console-shell'];
    if (consoleShell === undefined) throw new Error('no console-shell fixture');
    for (const params of [{}, { signedOut: '1' }]) {
      const markup = renderToStaticMarkup(consoleShell.render({ lang: 'en', params }));
      expect(rootClassOf(markup)).toBe('rb-root rb-console');
      expect(markup).not.toContain('rb-portal');
    }
  });

  it('TC-R1-58-03 the compact sizes are rem values', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    const desktop = portalRule(rules, []);
    const phone = portalRule(rules, ['(width < 768px)']);
    const NAMES = [
      '--density-control-h',
      '--density-gap-row',
      '--density-gap-col',
      '--density-card-pad',
      '--density-label',
      '--density-body',
      '--density-help',
    ];
    const desktopValues = NAMES.map((name) => valueOf([desktop], name));
    const phoneValues = NAMES.map((name) => valueOf([phone], name));
    expect(desktopValues).toEqual([
      '2rem',
      '0.625rem',
      '0.875rem',
      '0.875rem',
      '0.78125rem',
      '0.875rem',
      '0.71875rem',
    ]);
    expect(valueOf([desktop], '--density-label-weight')).toBe('600');
    expect(phoneValues).toEqual([
      'max(2.75rem, 44px)',
      '0.75rem',
      '0.75rem',
      '0.75rem',
      '0.875rem',
      '1rem',
      '0.8125rem',
    ]);

    /** The px value at a root font size of 16 px. */
    const px = (value: string | undefined): number => {
      if (value !== undefined && /^[\d.]+rem$/.test(value)) return parseFloat(value) * 16;
      const max = value === undefined ? null : /^max\(([\d.]+)rem, (\d+)px\)$/.exec(value);
      if (max === null) throw new Error(`not a rem value: ${String(value)}`);
      return Math.max(parseFloat(max[1] ?? '') * 16, Number(max[2]));
    };
    expect(desktopValues.map(px)).toEqual([32, 10, 14, 14, 12.5, 14, 11.5]);
    expect(phoneValues.map(px)).toEqual([44, 12, 12, 12, 14, 16, 13]);
  });
});

/** The `--hf-waves-big` value of the first rule with this selector. */
function wavesOf(rules: CssRule[], selector: string): string | undefined {
  return valueOf(
    rulesWith(rules, selector).filter((rule) => rule.media.length === 0),
    '--hf-waves-big',
  );
}

const NOT_120 = "html:not([data-text-size='120'])";
const IS_120 = "html[data-text-size='120']";

describe('the portal header (CSS)', () => {
  it('TC-R1-58-16 (CSS) the portal wave band is 16 px and the 2 full-bar blocks are equal', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    expect(valueOf([portalRule(rules, [])], '--wave-h')).toBe('16px');

    const waves = wavesOf(rules, '.rb-portal .rb-wave');
    expect(waves).toBeDefined();
    expect(waves).toBe(wavesOf(parseRules(readText(RECIPES_CSS)), '.rb-header'));
    expect([...(waves ?? '').matchAll(/fill='([^']+)'/g)].map((m) => m[1])).toEqual([
      '%23E0A458',
      '%239DB7C4',
      '%233F6C8C',
      '%231F2D3A',
    ]);
    const plain = rules.filter((rule) => rule.media.length === 0);
    expect(
      valueOf(rulesWith(plain, "[data-theme='contrast'] .rb-portal .rb-wave"), 'display'),
    ).toBe('none');
    expect(
      valueOf(rulesWith(plain, "[data-theme='contrast'] .rb-portal .rb-banner"), 'border-bottom'),
    ).toBe('var(--border-card) solid var(--line)');
    for (const rule of rules) expect(rule.selectors).not.toContain('.rb-banner');

    const block = (media: string) =>
      rules
        .filter((rule) => rule.media.join(' ') === media && rule.selector.startsWith('html'))
        .map((rule) => ({ selector: rule.selector, declarations: rule.declarations }));
    // Plan Task 3 fallback: the full bar starts at 1280 px (1536 px with A+), not at 1200 px. In em,
    // so that a larger browser font moves the limit (review of #73, defect 1).
    const a = block('(width >= 80em)');
    const b = block('(width >= 96em)');
    expect(a.length).toBeGreaterThan(5);
    for (const rule of a) {
      for (const selector of splitSelectors(rule.selector)) {
        expect(selector.startsWith(NOT_120), selector).toBe(true);
      }
    }
    expect(
      a.map((rule) => ({ ...rule, selector: rule.selector.replaceAll(NOT_120, IS_120) })),
    ).toEqual(b);
  });
});

describe('the portal header menu mode (CSS)', () => {
  it('TC-R1-58-21 (CSS) the panel is hidden only when it is closed', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    expect(
      valueOf(rulesWith(rules, ".rb-portal .rb-bar-panel[data-open='false']"), 'display'),
    ).toBe('none');
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-bar-panel'), 'display')).toBe('grid');
    for (const rule of parseRules(readText(PORTAL_CSS))) {
      for (const selector of rule.selectors) {
        if (!selector.includes(':not([data-open])')) continue;
        expect(valueOf([rule], 'display'), selector).not.toBe('none');
      }
    }
  });
});

describe('the portal page frame (CSS)', () => {
  it('TC-R1-58-24 (CSS) the portal root is a column that fills the screen', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    const root = rulesWith(rules, '.rb-portal');
    expect(valueOf(root, 'display')).toBe('flex');
    expect(valueOf(root, 'flex-direction')).toBe('column');
    const minHeights = root.flatMap((rule) =>
      rule.declarations.filter((d) => d.property === 'min-height').map((d) => d.value),
    );
    expect(minHeights).toContain('100dvh');
    const page = rulesWith(rules, '.rb-portal > .rb-page');
    expect(valueOf(page, 'flex')).toBe('1 0 auto');
    expect(valueOf(page, 'width')).toBe('100%');
  });

  it('TC-R1-58-08 (CSS) the page padding is a token', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    expect(valueOf([portalRule(rules, [])], '--page-pad')).toBe('1.75rem');
    expect(valueOf([portalRule(rules, ['(width < 768px)'])], '--page-pad')).toBe('1rem');
    const page = rulesWith(
      rules.filter((rule) => rule.media.length === 0),
      '.rb-portal > .rb-page',
    );
    expect(valueOf(page, 'padding')).toBe('var(--page-pad-y) var(--page-pad)');
  });
});

describe('the read-only field (CSS)', () => {
  it('TC-R1-58-41 (CSS) the read-only box has a dashed border', () => {
    const box = rulesWith(parseRules(readText(PORTAL_CSS)), '.rb-portal .rb-rofield-value').filter(
      (rule) => rule.media.length === 0,
    );
    expect(valueOf(box, 'border')).toBe('var(--border-card) dashed var(--line-strong)');
  });
});

describe('the form rules of R1-59 (CSS)', () => {
  it('TC-R1-59-46 the form rules add no compact value outside the portal scope', () => {
    const css = readText(PORTAL_CSS);
    const rules = parseRules(css);
    const density = rules.filter((rule) =>
      rule.declarations.some((d) => d.property.startsWith('--density-')),
    );
    expect(density.map((rule) => rule.selector).sort()).toEqual([
      '.rb-portal',
      '.rb-portal',
      "html[lang='bn'] .rb-portal",
      "html[lang='bn'] .rb-portal",
    ]);
    const container = rules.filter((rule) =>
      rule.declarations.some((d) => d.property === '--container-max'),
    );
    expect(container).toHaveLength(1);
    for (const rule of rules) {
      for (const selector of rule.selectors) {
        expect(selector.includes('.rb-portal'), selector).toBe(true);
      }
    }
    expect(stripComments(css)).not.toContain('!important');

    // Each media block that applies from 1200 px (also the block of the side column with a phone).
    const wide = rules.filter((rule) => rule.media.some((m) => m.includes('(width >= 1200px)')));
    const wideTable = wide.filter((rule) => rule.selector.includes('.rb-sidetable'));
    expect(wideTable.length).toBeGreaterThan(0);
    for (const rule of wideTable) {
      for (const selector of rule.selectors) {
        expect(selector.includes('.rb-sidecol'), selector).toBe(true);
      }
    }
    const phone = rules.filter((rule) => rule.media.join(' ') === '(width < 768px)');
    const row = rulesWith(phone, '.rb-portal .rb-sidetable tbody tr');
    expect(valueOf(row, 'display')).toBe('flex');
    expect(valueOf(row, 'flex-direction')).toBe('column');
    expect(rulesWith(rules, '.rb-portal .rb-la-card > h2').length).toBeGreaterThan(0);
  });

  it('TC-R1-59-46 (gate) the start-card heading is English + 1 px in Bengali (OQ4 (a))', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-la-card > h2'), 'font-size')).toBe('1.0625rem');
    expect(
      valueOf(rulesWith(rules, "html[lang='bn'] .rb-portal .rb-la-card > h2"), 'font-size'),
    ).toBe('1.125rem');
  });

  it('TC-R1-59-48 (css) a result badge of the side table can wrap on a phone', () => {
    // At 320 px with 120 % text the badge "Checked in the application form" on 1 line is wider
    // than the side card: on a phone it wraps, in each language.
    const rules = parseRules(readText(PORTAL_CSS));
    const phone = rules.filter((rule) => rule.media.join(' ') === '(width < 768px)');
    for (const selector of [
      '.rb-portal .rb-sidetable .rb-badge',
      "html[lang='bn'] .rb-portal .rb-sidetable .rb-badge",
    ]) {
      expect(valueOf(rulesWith(phone, selector), 'white-space'), selector).toBe('normal');
    }
  });
});

/** The class names of the markup of the profile screen and of the preview (R1-61 owns them). */
function profileAndPreviewClasses(): Set<string> {
  const names = new Set<string>();
  for (const dir of ['apps/portal/components/profile', 'apps/portal/components/apply/preview']) {
    const full = join(repoDir, dir);
    for (const file of readdirSync(full).filter((name) => name.endsWith('.tsx'))) {
      for (const match of readText(join(full, file)).matchAll(/className="([^"]*)"/g)) {
        for (const name of (match[1] ?? '').split(/\s+/)) if (name !== '') names.add(name);
      }
    }
  }
  return names;
}

/** The classes that the drive card, the account card and the dashboard share with other screens. */
const SHARED_CLASSES = ['rb-btn', 'rb-card', 'rb-card-body', 'rb-card-foot', 'rb-badge'];

/** The rules of R1-62: a selector names the drive card, the account card or the dashboard. */
function screenRules(rules: CssRule[]): CssRule[] {
  return rules.filter((rule) => /rb-drive-|rb-account|rb-dash/.test(rule.selector));
}

describe('the screen rules of R1-62 (CSS)', () => {
  it('TC-R1-62-29 (css) the screen rules stay in the portal scope and name no profile or preview class', () => {
    const css = readText(PORTAL_CSS);
    const rules = parseRules(css);
    for (const rule of rules) {
      for (const selector of rule.selectors) {
        expect(selector.includes('.rb-portal'), selector).toBe(true);
      }
    }
    expect(stripComments(css)).not.toContain('!important');
    const density = rules.filter((rule) =>
      rule.declarations.some((d) => d.property.startsWith('--density-')),
    );
    expect(density.map((rule) => rule.selector).sort()).toEqual([
      '.rb-portal',
      '.rb-portal',
      "html[lang='bn'] .rb-portal",
      "html[lang='bn'] .rb-portal",
    ]);
    expect(
      rules.filter((rule) => rule.declarations.some((d) => d.property === '--container-max')),
    ).toHaveLength(1);

    const screen = screenRules(rules);
    for (const part of ['rb-drive-', 'rb-account', 'rb-dash']) {
      expect(screen.filter((rule) => rule.selector.includes(part)).length, part).toBeGreaterThan(0);
    }
    const profileClasses = profileAndPreviewClasses();
    expect(profileClasses.size).toBeGreaterThan(0);
    for (const rule of screen) {
      for (const selector of rule.selectors) {
        for (const part of ['rb-profile', 'rb-review', 'rb-preview', 'rb-section']) {
          expect(selector.includes(part), `${selector} ${part}`).toBe(false);
        }
        for (const match of selector.matchAll(/\.([a-z][a-z0-9-]*)/g)) {
          const name = match[1] ?? '';
          if (SHARED_CLASSES.includes(name)) continue;
          expect(profileClasses.has(name), `${selector} .${name}`).toBe(false);
        }
      }
      for (const declaration of rule.declarations) {
        if (declaration.property !== 'font-size') continue;
        expect(declaration.value, rule.selector).not.toMatch(/px/);
      }
    }
  });

  it('TC-R1-62-02 (css) the drive grid has 2 columns from 768 px', () => {
    const rules = parseRules(readText(PORTAL_CSS));
    const at = (media: string[]): CssRule[] =>
      rules.filter((rule) => rule.media.join(' ') === media.join(' '));
    const grid = rulesWith(at([]), '.rb-portal .rb-drive-grid');
    expect(valueOf(grid, 'display')).toBe('grid');
    expect(valueOf(grid, 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(
      valueOf(
        rulesWith(at(['(width >= 768px)']), '.rb-portal .rb-drive-grid'),
        'grid-template-columns',
      ),
    ).toBe('repeat(2, minmax(0, 1fr))');
    expect(
      valueOf(
        rulesWith(at(['(width < 768px)']), '.rb-portal .rb-drive-card .rb-card-foot .rb-btn'),
        'width',
      ),
    ).toBe('100%');
  });

  it('TC-R1-62-04 (css) the drive card uses the density tokens', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    expect(
      valueOf(
        rulesWith(rules, '.rb-portal .rb-drive-card :is(.rb-card-body, .rb-card-foot)'),
        'padding',
      ),
    ).toBe('var(--density-card-pad)');
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-drive-card h2'), 'font-size')).toBe(
      '1.0625rem',
    );
    expect(
      valueOf(rulesWith(rules, "html[lang='bn'] .rb-portal .rb-drive-card h2"), 'font-size'),
    ).toBe('1.125rem');
  });

  it('TC-R1-62-12 (css) the account column is 30rem and centred', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    const column = rulesWith(rules, '.rb-portal .rb-account');
    expect(valueOf(column, 'max-width')).toBe('30rem');
    expect(valueOf(column, 'margin')).toBe('0 auto');
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-account-card'), 'padding')).toBe(
      'var(--density-card-pad)',
    );
  });

  it('TC-R1-62-22 (css) the dashboard links are 1 column on a phone and keep the target size', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-dash'), 'grid-template-columns')).toBe(
      'minmax(0, 1fr)',
    );
    expect(valueOf(rulesWith(rules, '.rb-portal .rb-dash-card'), 'min-height')).toBe(
      'max(3rem, var(--target-min))',
    );
  });

  it('TC-R1-62-35 (css) a link on its own line of an account card keeps the target size', () => {
    const rules = parseRules(readText(PORTAL_CSS)).filter((rule) => rule.media.length === 0);
    const link = rulesWith(rules, '.rb-portal .rb-account-link');
    expect(valueOf(link, 'display')).toBe('inline-flex');
    expect(valueOf(link, 'align-items')).toBe('center');
    expect(valueOf(link, 'min-height')).toBe('var(--target-min)');
  });
});

/** The rules of R1-78: a selector names a profile class of layout A or the section list. */
function profileRules(rules: CssRule[]): CssRule[] {
  return rules.filter((rule) => /rb-profile-|\.rb-profile-layout|\.rb-secnav/.test(rule.selector));
}

describe('the profile rules of R1-78 (CSS)', () => {
  const rules = parseRules(readText(PORTAL_CSS));
  const at = (media: string[]): CssRule[] =>
    rules.filter((rule) => rule.media.join(' ') === media.join(' '));

  it('TC-R1-78-55 (css) the profile rules stay in the portal scope', () => {
    const css = readText(PORTAL_CSS);
    const profile = profileRules(rules);
    expect(profile.length).toBeGreaterThanOrEqual(20);
    for (const rule of rules) {
      for (const selector of rule.selectors) {
        expect(selector.includes('.rb-portal'), selector).toBe(true);
        expect(selector.includes('.rb-console'), selector).toBe(false);
      }
    }
    expect(stripComments(css)).not.toContain('!important');
    const density = rules.filter((rule) =>
      rule.declarations.some((d) => d.property.startsWith('--density-')),
    );
    expect(density.map((rule) => rule.selector).sort()).toEqual([
      '.rb-portal',
      '.rb-portal',
      "html[lang='bn'] .rb-portal",
      "html[lang='bn'] .rb-portal",
    ]);
    expect(
      rules.filter((rule) => rule.declarations.some((d) => d.property === '--container-max')),
    ).toHaveLength(1);
    for (const rule of profile) {
      for (const declaration of rule.declarations) {
        if (declaration.property === 'font-size') {
          expect(declaration.value, rule.selector).not.toMatch(/px/);
        }
        expect(declaration.value, `${rule.selector} ${declaration.property}`).not.toMatch(
          /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/,
        );
        expect(declaration.property.startsWith('--density-'), rule.selector).toBe(false);
      }
    }
  });

  it('TC-R1-78-01 (css) the section list is at the left from 1024 px', () => {
    const layout = rulesWith(at([]), '.rb-portal .rb-profile-layout');
    expect(valueOf(layout, 'display')).toBe('grid');
    expect(valueOf(layout, 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(
      valueOf(
        rulesWith(at(['(width >= 1024px)']), '.rb-portal .rb-profile-layout'),
        'grid-template-columns',
      ),
    ).toBe('minmax(0, 13rem) minmax(0, 1fr)');
  });

  it('TC-R1-78-02 (css) the section list shows at each width and keeps the target size', () => {
    expect(valueOf(rulesWith(at([]), '.rb-portal .rb-profile-layout .rb-secnav'), 'display')).toBe(
      'block',
    );
    expect(
      valueOf(rulesWith(at([]), '.rb-portal .rb-profile-layout .rb-secnav a'), 'min-height'),
    ).toBe('max(2rem, var(--target-min))');
  });

  it('TC-R1-78-05 (css) the values are in 2 columns from 768 px', () => {
    expect(
      valueOf(rulesWith(at([]), '.rb-portal .rb-profile-values'), 'grid-template-columns'),
    ).toBe('minmax(0, 1fr)');
    expect(
      valueOf(
        rulesWith(at(['(width >= 768px)']), '.rb-portal .rb-profile-values'),
        'grid-template-columns',
      ),
    ).toBe('repeat(2, minmax(0, 1fr))');
    expect(
      valueOf(rulesWith(at([]), '.rb-portal .rb-profile-values .rb-review-row'), 'display'),
    ).toBe('block');
    expect(valueOf(rulesWith(at([]), '.rb-portal .rb-profile-values dd'), 'overflow-wrap')).toBe(
      'anywhere',
    );
  });

  it('TC-R1-78-06 (css) the cards use the density tokens', () => {
    const plain = at([]);
    expect(valueOf(rulesWith(plain, '.rb-portal .rb-profile-card'), 'padding')).toBe(
      'var(--density-card-pad)',
    );
    expect(
      valueOf(
        rulesWith(
          plain,
          '.rb-portal :is(.rb-profile-sec-head, .rb-profile-sec-body, .rb-profile-sec-foot, .rb-profile-values)',
        ),
        'padding',
      ),
    ).toBe('var(--density-card-pad)');
    const dt = rulesWith(plain, '.rb-portal .rb-profile-values dt');
    expect(valueOf(dt, 'font-size')).toBe('var(--density-label)');
    expect(valueOf(dt, 'font-weight')).toBe('var(--density-label-weight)');
    expect(valueOf(rulesWith(plain, '.rb-portal .rb-profile-values .rb-dd-sub'), 'font-size')).toBe(
      'var(--density-help)',
    );
    expect(valueOf(rulesWith(plain, '.rb-portal .rb-profile-sec-head h2'), 'font-size')).toBe(
      '1.0625rem',
    );
    expect(
      valueOf(rulesWith(plain, "html[lang='bn'] .rb-portal .rb-profile-sec-head h2"), 'font-size'),
    ).toBe('1.125rem');
  });

  it('TC-R1-78-12 (css) the saved text has the help size', () => {
    const saved = rulesWith(at([]), '.rb-portal .rb-profile-saved');
    expect(valueOf(saved, 'font-size')).toBe('var(--density-help)');
    expect(valueOf(saved, 'color')).toBe('var(--ink-muted)');
  });

  it('TC-R1-78-20 (css) the foot of the form card', () => {
    expect(valueOf(rulesWith(at([]), '.rb-portal .rb-profile-note'), 'font-size')).toBe(
      'var(--density-help)',
    );
    expect(
      valueOf(
        rulesWith(at(['(width < 768px)']), '.rb-portal .rb-profile-sec-foot'),
        'flex-direction',
      ),
    ).toBe('column');
  });

  it('TC-R1-78-45 (css) the link of a notice keeps the target size', () => {
    const link = rulesWith(at([]), '.rb-portal .rb-profile-notice-link');
    expect(valueOf(link, 'display')).toBe('inline-flex');
    expect(valueOf(link, 'min-height')).toBe('var(--target-min)');
  });
});
