// TC-R1-38-05: the rb-* styles of the package: the recipes of the design system and the additions
// of the mockups, with the PR #25 fix, all type in rem and the Bengali type.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classNames,
  packageDir,
  parseRules,
  readText,
  repoDir,
  rulesWith,
  stripComments,
  valueOf,
  type CssRule,
} from './support/css.js';

const styleDir = join(packageDir, 'src/styles');
const IMPORTS = ['tokens.css', 'recipes.css', 'additions.css', 'portal.css'];

/** index.css with each imported file in the place of its @import, in the order of index.css. */
function readStyles(): string {
  const index = readText(join(styleDir, 'index.css'));
  const imports = [...index.matchAll(/@import\s+'\.\/([a-z]+\.css)';/g)].map((match) => match[1]);
  expect(imports).toEqual(IMPORTS);
  return index.replace(/@import\s+'\.\/([a-z]+\.css)';/g, (_line, name: string) =>
    readText(join(styleDir, name)),
  );
}

const bundleCss = readText(join(repoDir, 'docs/design-system/components/bundle.css'));
const stylesCss = readStyles();
const rules = parseRules(stylesCss);
const additionsCss = readText(join(styleDir, 'additions.css'));
const recipesCss = readText(join(styleDir, 'recipes.css'));

function declaration(selector: string, property: string): string | undefined {
  return valueOf(rulesWith(rules, selector), property);
}

/** The rule whose selector list names all the given selectors. */
function ruleNaming(selectors: string[]): CssRule | undefined {
  return rules.find((rule) => selectors.every((wanted) => rule.selector.includes(wanted)));
}

describe('styles.css', () => {
  it('TC-R1-38-05 (1) has each rb-* class of bundle.css', () => {
    const inStyles = classNames(stylesCss, 'rb-');
    const missing = [...classNames(bundleCss, 'rb-')].filter((name) => !inStyles.has(name));
    expect(missing).toEqual([]);
  });

  it('TC-R1-38-05 (2) has the link rules of PR #25 and no plain .rb-root a rule', () => {
    expect(rulesWith(rules, '.rb-root :where(a:not(.rb-btn))')).not.toHaveLength(0);
    expect(rulesWith(rules, '.rb-root :where(a:not(.rb-btn)):hover')).not.toHaveLength(0);
    const plainLinks = rules
      .flatMap((rule) => rule.selectors)
      .filter((selector) => /^\.rb-root a(:hover)?$/.test(selector));
    expect(plainLinks).toEqual([]);
  });

  it('TC-R1-38-05 (3) sets all type in rem, with no px value', () => {
    const pxType = rules.flatMap((rule) =>
      rule.declarations
        .filter((d) => ['font-size', 'line-height', 'font'].includes(d.property))
        .filter((d) => /\dpx\b/.test(d.value))
        .map((d) => `${rule.selector} { ${d.property}: ${d.value} }`),
    );
    expect(pxType).toEqual([]);
  });

  it('TC-R1-38-05 (4) has no ux- or cx- class and no mockup ribbon', () => {
    expect([...classNames(stylesCss, 'ux-')]).toEqual([]);
    expect([...classNames(stylesCss, 'cx-')]).toEqual([]);
    expect(stylesCss).not.toContain('.ux-mock');
    expect(stylesCss).not.toContain('Hallmark');
  });

  it('TC-R1-38-05 (5) has the Bengali type rules of mockup.css', () => {
    expect(declaration("html[lang='bn'] .rb-root", 'font-size')).toBe('1.0625rem');
    expect(declaration("html[lang='bn'] .rb-root", 'line-height')).toBe('1.75rem');

    expect(declaration("html[lang='bn'] .rb-section-head h2", 'font-size')).toBe('1.5rem');
    expect(declaration("html[lang='bn'] .rb-section-head h2", 'line-height')).toBe('2.25rem');

    const small = ruleNaming(["html[lang='bn'] .rb-root :is(", '.rb-hint', '.rb-footer']);
    expect(small, 'the small roles rule names .rb-footer').toBeDefined();
    expect(valueOf(small ? [small] : [], 'font-size')).toBe('0.9375rem');
    expect(valueOf(small ? [small] : [], 'line-height')).toBe('1.5rem');

    const labels = ruleNaming(["html[lang='bn'] .rb-root :is(", '.rb-label', '.rb-legend']);
    expect(valueOf(labels ? [labels] : [], 'font-weight')).toBe('700');
  });

  it('TC-R1-58-02 portal.css is the last import of index.css', () => {
    const index = stripComments(readText(join(styleDir, 'index.css')));
    const lines = index
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    expect(lines.at(-1)).toBe("@import './portal.css';");
  });

  it('TC-R1-38-05 has no !important outside the reduced-motion rule of recipes.css', () => {
    expect(stripComments(additionsCss)).not.toContain('!important');
    const important = parseRules(recipesCss).filter((rule) =>
      rule.declarations.some((d) => d.value.includes('!important')),
    );
    expect(important).not.toHaveLength(0);
    for (const rule of important) {
      expect(rule.media).toEqual(['(prefers-reduced-motion: reduce)']);
    }
    expect(declaration('.rb-profile-id .rb-verified', 'margin-top')).toBe('var(--space-2)');
  });

  it('TC-R1-38-05 hides the console side navigation under 60rem with (width < 60rem)', () => {
    const consoleRules = rules.filter((rule) => rule.selector.includes('.rb-console'));
    expect(consoleRules).not.toHaveLength(0);
    const consoleMedia = new Set(consoleRules.flatMap((rule) => rule.media));
    expect([...consoleMedia]).toEqual(['(width < 60rem)']);

    const narrow = rules.filter((rule) => rule.media.includes('(width < 60rem)'));
    // Only a closed menu is hidden. With no data-open (no JavaScript), the side nav shows.
    expect(valueOf(rulesWith(narrow, '.rb-console-side'), 'display')).toBeUndefined();
    expect(valueOf(rulesWith(narrow, ".rb-console-side[data-open='false']"), 'display')).toBe(
      'none',
    );
    expect(valueOf(rulesWith(narrow, ".rb-console-side[data-open='true']"), 'display')).toBe(
      'block',
    );
    expect(valueOf(rulesWith(narrow, '.rb-console-side:not([data-open])'), 'display')).toBe(
      'block',
    );
  });

  it('TC-R1-38-05 hides a phone menu only when it is closed, so it works with no JavaScript', () => {
    const phone = rules.filter((rule) => rule.media.includes('(max-width: 720px)'));
    for (const menu of ['.rb-display', '.rb-nav']) {
      expect(valueOf(rulesWith(phone, menu), 'display')).toBeUndefined();
      expect(valueOf(rulesWith(phone, `${menu}[data-open='false']`), 'display')).toBe('none');
      expect(rulesWith(phone, `${menu}:not([data-open])`)).not.toHaveLength(0);
    }
    expect(valueOf(rulesWith(phone, '.rb-display:not([data-open])'), 'display')).toBe('flex');
    expect(valueOf(rulesWith(phone, '.rb-nav:not([data-open])'), 'display')).toBe('block');
    // A toggle that the server hides stays hidden, also where the CSS shows the toggles.
    expect(declaration('button.rb-display-toggle[hidden]', 'display')).toBe('none');
    expect(declaration('button.rb-menu-btn[hidden]', 'display')).toBe('none');
  });

  it('TC-R1-38-05 opens the menus with [data-open] and has the new rules of the plan', () => {
    expect(stylesCss).not.toContain('.is-open');
    expect(rulesWith(rules, ".rb-nav[data-open='true']")).not.toHaveLength(0);
    expect(rulesWith(rules, ".rb-display[data-open='true']")).not.toHaveLength(0);

    expect(declaration('body', 'margin')).toBe('0');
    expect(declaration('body', 'background')).toBe('var(--canvas)');
    // Text outside .rb-root (a Next.js error page, the route announcer) is also in Public Sans,
    // and in Noto Sans Bengali on a Bengali page (TC-R1-38-88).
    expect(declaration('body', 'font-family')).toBe('var(--font-sans)');
    expect(declaration("html[lang='bn'] body", 'font-family')).toBe('var(--font-bn)');
    expect(declaration("html[data-text-size='90']", 'font-size')).toBe('90%');
    expect(declaration("html[data-text-size='120']", 'font-size')).toBe('120%');
    expect(declaration('.rb-modal-close', 'margin')).toBe('0');
    expect(declaration('dialog.rb-modal', 'padding')).toBe('0');
    expect(declaration('dialog.rb-modal', 'max-width')).toMatch(/100vw/);
    expect(declaration('dialog.rb-modal::backdrop', 'background')).toBe('var(--overlay)');

    expect(declaration('progress.rb-upload-progress', 'width')).toBe('100%');
    expect(declaration('progress.rb-upload-progress', 'height')).toMatch(/^[\d.]+rem$/);
    expect(declaration('progress.rb-upload-progress', 'accent-color')).toBe('var(--primary-text)');

    expect(declaration('.rb-brand .rb-brand-sub', 'display')).toBe('block');
    expect(declaration('.rb-lang-bn', 'font-family')).toBe('var(--font-bn)');
    expect(declaration('.rb-section > .rb-rule', 'height')).toBe('0');
    const stack = rules.filter((rule) => rule.media.includes('(max-width: 35rem)'));
    expect(valueOf(rulesWith(stack, '.rb-table-stack'), 'display')).toBe('block');

    expect(rulesWith(rules, '.rb-banner')).toEqual([]);
    expect(rulesWith(rules, '.rb-badge-neutral')).toEqual([]);
    expect(rulesWith(rules, '.rb-notice-info')).toEqual([]);
  });

  it('TC-R1-14-64 (gate) a choice label is a target of 48 x 48 px or more, its content centred', () => {
    const choice = rulesWith(rules, '.rb-choice').filter((rule) => rule.media.length === 0);
    expect(valueOf(choice, 'min-height')).toBe('var(--control-h)');
    expect(valueOf(choice, 'min-width')).toBe('var(--control-h)');
    expect(valueOf(choice, 'align-items')).toBe('center');
    expect(declaration(':root', '--control-h')).toBe('48px');
  });

  // Owner answer Q2, 2026-12-08: under 60rem the step list is visually hidden, not display:none,
  // so a screen reader still reads it. With the focus inside (a done step link), it shows.
  const phone = (rule: CssRule): boolean => rule.media.some((media) => media.includes('60rem'));

  it('TC-R1-38-40 (Q2) under 60rem rb-sr-narrow hides the box only, and no rule removes the steps', () => {
    const hide = rulesWith(rules, '.rb-sr-narrow:not(:focus-within)').filter(phone);
    expect(hide.length).toBeGreaterThan(0);
    expect(valueOf(hide, 'position')).toBe('absolute');
    expect(valueOf(hide, 'width')).toBe('1px');
    expect(valueOf(hide, 'height')).toBe('1px');
    expect(valueOf(hide, 'overflow')).toBe('hidden');
    expect(valueOf(hide, 'clip-path')).toBe('inset(50%)');
    expect(valueOf(hide, 'display')).toBeUndefined();
    expect(valueOf(hide, 'visibility')).toBeUndefined();
    for (const selector of ['.rb-vsteps-wrap', '.rb-vsteps', '.rb-sr-narrow']) {
      const removed = rulesWith(rules, selector).filter(
        (rule) =>
          valueOf([rule], 'display') === 'none' || valueOf([rule], 'visibility') === 'hidden',
      );
      expect(removed, selector).toEqual([]);
    }
  });
});
