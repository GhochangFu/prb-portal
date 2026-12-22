// R1-58 Task 14: the documents record owner decisions D1 and D2 of 2026-12-12 (revamp design §5),
// the ux README points to layout A, and the WCAG sentence of the revamp design §6.3 is correct.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoDir } from './support/css.js';

function read(path: string): string {
  return readFileSync(join(repoDir, path), 'utf8');
}

/** The text from the first line that starts with `start` to the next line that starts with `end`. */
function between(text: string, start: string, end: string): string {
  const from = text.indexOf(`\n${start}`);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(`\n${end}`, from + 1);
  return to < 0 ? text.slice(from) : text.slice(from, to);
}

const DESIGN = 'docs/superpowers/specs/2026-12-12-candidate-ui-revamp-design.md';

/**
 * The copied files of the design system do not change (SHA-256 on 2026-12-14). `Accessibility.md`
 * gets a note for the portal sizes (owner answer OQ2 of 2026-12-14), tested below.
 */
const COPIED: Readonly<Record<string, string>> = {
  'docs/design-system/Application-form.md':
    '25a9507c7ade08237647ecf8fc3c0bc2953284eb29b894d8274cc41b354d0909',
  'docs/design-system/README.md':
    '4da043341a3e435487a86f40330d542337c5f03ac9e65717bef77eabadbcd4c4',
  'docs/design-system/components/bundle.css':
    '8323d93bfbb88bb2a38dc26513cfbbe3ea8b50a302808bed7bb360375f8f0537',
};

describe('documents of R1-58', () => {
  it('TC-R1-58-49 OWNER-DECISIONS.md records D1 and D2', () => {
    const text = read('docs/design-system/OWNER-DECISIONS.md');
    const heading = '## Owner decisions of 2026-12-12: candidate UI revamp';
    expect(text).toContain(`\n${heading}\n`);
    const section = between(text, heading, '## ');
    for (const part of [
      DESIGN,
      'D1',
      'One column, at `form-max`',
      'Application-form.md',
      'README.md',
      'components/FormSection/README.md',
      'D2',
      '56 px',
      '16 px',
      '46 px',
      'decision 7',
      'High contrast',
      'marigold',
    ]) {
      expect(section, part).toContain(part);
    }
    // Only D1 and D2 are owner decisions here; the 32 px input note follows from design §6.3.
    expect(section).not.toMatch(/\bD[3-9]\b/);
    const starts = [
      '1. **E-mail at registration is required.**',
      '2. **The languages are English and Bengali.**',
      '3. **There is no "Withdraw application".**',
      '4. **The fonts are hosted with the apps.**',
      '5. **The admin console uses the same tokens.**',
      '6. **Dark `primary` is `#8fbcd8`.**',
      '7. **The portal header has the Harbor Fog wave band.**',
      '8. **The focus ring stays',
    ];
    const lines = text.split('\n');
    for (const start of starts) {
      expect(
        lines.filter((line) => line.startsWith(start)),
        start,
      ).toHaveLength(1);
    }
    for (const [file, sha] of Object.entries(COPIED)) {
      expect(
        createHash('sha256')
          .update(readFileSync(join(repoDir, file)))
          .digest('hex'),
        file,
      ).toBe(sha);
    }
  });

  it('TC-R1-58-49 (OQ2) the portal sizes of owner answer OQ2 of 2026-12-14 are recorded', () => {
    const decisions = read('docs/design-system/OWNER-DECISIONS.md');
    const heading = '## Owner answer of 2026-12-14: portal sizes (PR #73, OQ2)';
    expect(decisions).toContain(`\n${heading}\n`);
    const section = between(decisions, heading, '## ');
    for (const part of ['§6.3', '32 px', '28 px', '24 px', '44 px', 'Accessibility.md']) {
      expect(section, part).toContain(part);
    }
    const accessibility = read('docs/design-system/Accessibility.md');
    expect(accessibility).toContain('48px for form controls');
    const note = between(accessibility, '> **Portal (owner answer OQ2 of 2026-12-14)', '\n');
    for (const part of ['32 px', '28 px', '24 px', '44 px', 'OWNER-DECISIONS.md']) {
      expect(note, part).toContain(part);
    }
    const ux = between(read('docs/ux/README.md'), '## 10. ', '## 11. ');
    expect(ux).toMatch(/Portal \(revamp §6\.3, owner answer OQ2 of 2026-12-14\)/);
    for (const part of ['32 px', '28 px', '24 px', '44 px']) expect(ux, part).toContain(part);
    expect(read('docs/ux/README.md')).not.toMatch(/Portal, signed (in|out):\*\* utility bar/);
  });

  it('TC-R1-58-50 ux README §5.2 points to the new design', () => {
    const text = read('docs/ux/README.md');
    const section = between(text, '### 5.2 ', '### 5.3 ');
    expect(section).toContain('Layout A');
    expect(section).toContain('replaces the 3-column');
    expect(section).toContain('2026-12-12-candidate-ui-revamp-design.md#6');
    for (const heading of [
      '### 5.2 Layout of the application form and the profile',
      '## 10. Accessibility: WCAG 2.1 AA',
      '## 14. GIGW check (items of the user interface)',
    ]) {
      expect(text, heading).toContain(`\n${heading}\n`);
    }
  });

  it('TC-R1-58-51 the WCAG target-size sentence is correct', () => {
    const text = read(DESIGN);
    expect(text).not.toContain('WCAG 2.5.8 is AAA');
    const section = between(text, '### 6.3', '### 6.4');
    for (const part of [
      '2.5.8',
      'level AA in WCAG 2.2',
      '2.5.5',
      'level AAA',
      'WCAG 2.1 AA',
      'project rule',
      '24 × 24 px',
      '44 × 44 px',
    ]) {
      expect(section, part).toContain(part);
    }
  });
});
