// R1-16 (TC-R1-16-64, delivery.md §3 coverage): the files of the final submit and of the
// application number have a line coverage limit of 95 % of their own, beside the limit of their
// package, in the vitest configuration of the package.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// The vitest configuration of a package and the files (relative to the package) with 95 %.
const LIMITS = [
  [
    'apps/api/vitest.config.ts',
    ['src/application/application-submit.service.ts', 'src/application/application.store.ts'],
  ],
  ['packages/application/vitest.config.ts', ['src/number.ts']],
] as const;

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

describe('the coverage limits of the final submit', () => {
  it('TC-R1-16-64 the submit service, the application store and the number have 95 % lines', () => {
    for (const [config, files] of LIMITS) {
      const text = readFileSync(`${repoRoot}${config}`, 'utf8');
      // The limit of the package stays.
      expect(text, config).toMatch(/thresholds:\s*\{[\s\S]*?\blines:\s*(?:80|95)\b/);
      for (const file of files) {
        const limit = new RegExp(`['"]${escaped(file)}['"]:\\s*\\{\\s*lines:\\s*95\\s*,?\\s*\\}`);
        expect(text, `${config}: ${file}`).toMatch(limit);
      }
    }
  });

  // R1-22 (TC-R1-22-89): the edit service, the edit plan, the fee of an edit and the edit window.
  const EDIT_LIMITS = [
    ['apps/api/vitest.config.ts', ['src/application/application-edit.service.ts']],
    ['packages/application/vitest.config.ts', ['src/edit.ts', 'src/payment.ts']],
    ['packages/drives/vitest.config.ts', ['src/edit-window.ts']],
  ] as const;

  describe('the coverage limits of the edit', () => {
    it('TC-R1-22-89 the edit service, edit.ts, payment.ts and edit-window.ts have 95 % lines', () => {
      for (const [config, files] of EDIT_LIMITS) {
        const text = readFileSync(`${repoRoot}${config}`, 'utf8');
        expect(text, config).toMatch(/thresholds:\s*\{[\s\S]*?\blines:\s*(?:80|95)\b/);
        for (const file of files) {
          const limit = new RegExp(`['"]${escaped(file)}['"]:\\s*\\{\\s*lines:\\s*95\\s*,?\\s*\\}`);
          expect(text, `${config}: ${file}`).toMatch(limit);
        }
      }
    });
  });
});

// R1-22 (TC-R1-22-89): the edit service, the edit plan, the fee of an edit and the edit window.
const EDIT_LIMITS = [
  ['apps/api/vitest.config.ts', ['src/application/application-edit.service.ts']],
  ['packages/application/vitest.config.ts', ['src/edit.ts', 'src/payment.ts']],
  ['packages/drives/vitest.config.ts', ['src/edit-window.ts']],
] as const;

describe('the coverage limits of the edit', () => {
  it('TC-R1-22-89 the edit service, edit.ts, payment.ts and edit-window.ts have 95 % lines', () => {
    for (const [config, files] of EDIT_LIMITS) {
      const text = readFileSync(`${repoRoot}${config}`, 'utf8');
      expect(text, config).toMatch(/thresholds:\s*\{[\s\S]*?\blines:\s*(?:80|95)\b/);
      for (const file of files) {
        const limit = new RegExp(`['"]${escaped(file)}['"]:\\s*\\{\\s*lines:\\s*95\\s*,?\\s*\\}`);
        expect(text, `${config}: ${file}`).toMatch(limit);
      }
    }
  });
});
