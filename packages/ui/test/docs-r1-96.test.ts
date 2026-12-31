// R1-96: the documents record the 7 owner decisions of 2026-12-22 and describe the new look
// (TC-R1-96-44), and the item adds no inline style, no font, no third-party host and no
// dependency (TC-R1-96-42; the static rules TC-R1-38-82 and -85 test the package itself).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRules, repoDir, type CssRule } from './support/css.js';

const read = (path: string): string => readFileSync(join(repoDir, path), 'utf8');

function sectionOf(text: string, heading: string): string {
  const from = text.indexOf(`\n${heading}\n`);
  expect(from, heading).toBeGreaterThanOrEqual(0);
  const to = text.indexOf('\n## ', from + 1);
  return to < 0 ? text.slice(from) : text.slice(from, to);
}

describe('documents and limits of R1-96', () => {
  it('TC-R1-96-44 OWNER-DECISIONS.md records the 7 decisions of 2026-12-22', () => {
    const text = read('docs/design-system/OWNER-DECISIONS.md');
    const section = sectionOf(
      text,
      '## Owner decisions of 2026-12-22: the orange and navy look (R1-96)',
    );
    const numbers = [...section.matchAll(/^- \*\*O(\d)\. /gm)].map((match) => match[1]);
    expect(numbers).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    for (const part of [
      '#b5440c',
      '#13203b',
      '#1d4fd7',
      '#9dbcff',
      'decisions 6, 7 and 8',
      'D2',
      'OQ2',
      '38 px',
      '44 px',
      '28 px',
      '48 px',
      'High contrast',
      'docs/design-system/samples/orange-navy',
      'Show password',
    ])
      expect(section, part).toContain(part);
    // The owner answers to the 8 questions of the pull request.
    const answers = [...section.matchAll(/^- \*\*Q(\d) \((a|b)\)\. /gm)].map(
      (match) => `${match[1] ?? ''}${match[2] ?? ''}`,
    );
    expect(answers).toEqual(['1a', '2a', '3a', '4a', '5a', '6b', '7a', '8a']);
    for (const part of ['1229 px', '#d9672c', '94 px', '#c2560f', 'R1-99', 'R1-100'])
      expect(section, part).toContain(part);
    // The earlier decisions stay in the file.
    for (const heading of [
      '## Owner decisions of 2026-12-10: the Harbor Fog palette (PR #55)',
      '## Owner decisions of 2026-12-12: candidate UI revamp',
      '## Owner answer of 2026-12-14: portal sizes (PR #73, OQ2)',
    ])
      expect(text).toContain(`\n${heading}\n`);
    // Each earlier line is still there, in the same order (the start of the SHA-256 of each line).
    const before = JSON.parse(
      read('packages/ui/test/support/owner-decisions-before-r1-96.json'),
    ) as string[];
    expect(before).toHaveLength(87);
    let at = 0;
    for (const line of text.split('\n')) {
      const digest = createHash('sha256').update(line).digest('hex').slice(0, 12);
      if (digest === before[at]) at += 1;
    }
    expect(before.length - at, `earlier line ${String(at + 1)} is not in the file`).toBe(0);
  });

  it('TC-R1-96-44 the design system and the README files describe the new look', () => {
    for (const path of [
      'docs/design-system/README.md',
      'docs/design-system/components/PortalShell/README.md',
      'docs/design-system/tokens.json',
      'docs/ux/README.md',
      'packages/ui/README.md',
    ]) {
      const text = read(path);
      expect(text, path).not.toMatch(/harbor|wave band|#3f6c8c|#8fbcd8|#b35c00/i);
    }
    expect(read('docs/design-system/README.md')).toContain('#b5440c');
    expect(read('docs/design-system/components/PortalShell/README.md')).toContain('38 px');
    const note = read('docs/design-system/Accessibility.md');
    expect(note).toContain('> **Portal (owner decision of 2026-12-22, R1-96):**');
    const ux = read('docs/ux/README.md');
    expect(ux).toContain('desktop inputs and buttons 38 px');
    expect(ux).toContain('orange menu bar');
    const ui = read('packages/ui/README.md');
    for (const part of ['51 fixtures', 'showPassword', 'success', 'icon', '56 px', '38 px'])
      expect(ui, part).toContain(part);
  });

  it('TC-R1-96-44 the changed rules are equal in bundle.css and recipes.css', () => {
    const same = (text: string): string =>
      text
        .replace(/"/g, "'")
        .replace(/\s+/g, '')
        .replace(/(?<!\d)0\./g, '.')
        .toLowerCase();
    const list = (path: string): string[] =>
      parseRules(read(path)).map((rule: CssRule) =>
        [
          rule.media.map(same).join('&'),
          rule.selectors.map(same).join(','),
          rule.declarations.map((d) => same(`${d.property}:${d.value}`)).join(';'),
        ].join(' | '),
      );
    const bundle = list('docs/design-system/components/bundle.css');
    const recipes = list('packages/ui/src/styles/recipes.css');
    expect(recipes.length).toBeGreaterThan(300);
    expect(recipes.filter((rule) => !bundle.includes(rule))).toEqual([]);
    expect(bundle.filter((rule) => !recipes.includes(rule))).toEqual([]);
  });

  it('TC-R1-96-44 the README of each changed component describes the new control', () => {
    const readme = (name: string): string =>
      read(`docs/design-system/components/${name}/README.md`);
    const old: Record<string, RegExp> = {
      TextField: /Hover darkens the border to `ink`|`border-control` `line-strong` border/,
      SelectField: /a drawn chevron/,
      Button: /`border-control` `primary` border/,
      ChoiceGroup: /or a `primary` dot/,
      OtpInput: /`border-control` `line-strong`/,
      FileUpload: /dashed `line-strong` box on `surface`/,
      ApplicationStepper: /Done: `primary` fill/,
      RecruitmentStages: /Done: `primary` dot/,
      Declaration: /`primary` border/,
      StatusBadge: /`primary-soft`, `primary` and/,
    };
    const present: Record<string, string[]> = {
      TextField: ['`field`', '`shadow-inset`', '`radius-control`', 'lock', 'Show password'],
      SelectField: ['`shadow-raised`', 'arrow block', '`primary-soft`'],
      Button: ['`primary-hi`', '`primary-lo`', '`shadow-button`', '`shadow-pressed`', 'dashed'],
      ChoiceGroup: ['`shadow-raised`', '`primary-text`', 'dashed'],
      OtpInput: ['`shadow-inset`', '38 px', '44 px'],
      DateOfBirth: ['calendar', 'lock'],
      FileUpload: ['dashed `primary-text`', '`primary-soft`', '`danger-soft`'],
      ApplicationStepper: ['`success-soft`', '`primary-hi`'],
      RecruitmentStages: ['`success-soft`', '`primary-hi`'],
    };
    for (const [name, pattern] of Object.entries(old))
      expect(readme(name), name).not.toMatch(pattern);
    for (const [name, parts] of Object.entries(present))
      for (const part of parts) expect(readme(name), `${name} ${part}`).toContain(part);
  });

  it('TC-R1-96-42 the 8 fonts are the same files', () => {
    const folder = join(repoDir, 'packages/ui/assets/fonts');
    const mockups = join(repoDir, 'docs/ux/mockups/assets/fonts');
    const files = readdirSync(folder).filter(
      // R1-161: the 4 fonts of the console are not in the mockups.
      (name) => name.endsWith('.woff2') && !name.startsWith('ibm-plex-'),
    );
    expect(files).toHaveLength(8);
    const sha = (path: string): string =>
      createHash('sha256').update(readFileSync(path)).digest('hex');
    for (const name of files) expect(sha(join(folder, name)), name).toBe(sha(join(mockups, name)));
  });

  it('TC-R1-96-42 the package has the same dependencies', () => {
    const manifest = JSON.parse(read('packages/ui/package.json')) as Record<string, object>;
    expect(Object.keys(manifest.dependencies ?? {}).sort()).toEqual([]);
    expect(Object.keys(manifest.peerDependencies ?? {}).sort()).toEqual(['react', 'react-dom']);
  });
});
