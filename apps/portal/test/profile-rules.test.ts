import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set([
  'node_modules',
  '.next',
  '.turbo',
  'public',
  'coverage',
  'reports',
  'e2e',
  'test',
]);

// The source files of the portal, without the tests.
function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('test-results')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sources(path));
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) found.push(path);
  }
  return found;
}

// The texts of a copy of a rule: a PIN code or Aadhaar pattern, the Bengali block of the name
// rule, a row of the Verhoeff table, and the NFC step of the name and text rules.
const COPIES = [
  '[0-9]{5}',
  '[1-9][0-9]',
  '[2-9]',
  '{12}',
  '\\d{',
  'U+0980',
  'ঀ',
  '1576283094',
  "normalize('NFC')",
];

const FORMS: [file: string, check: string][] = [
  ['components/profile/PersonalForm.tsx', 'checkPersonal'],
  ['components/profile/AddressForm.tsx', 'checkAddress'],
  ['components/profile/EducationForm.tsx', 'checkEducation'],
  ['components/profile/LanguagesForm.tsx', 'checkLanguages'],
  ['components/profile/AadhaarForm.tsx', 'checkAadhaar'],
];

describe('the rules of the portal forms', () => {
  it('TC-R1-12-64 (portal sources) the forms use the rules of @prb/profile and have no copy', () => {
    for (const [file, check] of FORMS) {
      const text = readFileSync(join(appDir, file), 'utf8');
      const imports = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@prb\/profile\/rules'/g)];
      const names = imports.flatMap((match) => (match[1] ?? '').split(',').map((n) => n.trim()));
      expect(names, file).toContain(check);
    }

    const files = sources(appDir);
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const name = relative(appDir, path);
      const text = readFileSync(path, 'utf8');
      for (const copy of COPIES) expect(text.includes(copy), `${name}: ${copy}`).toBe(false);
      // Only types come from the server entry of @prb/profile: its code must not go to the
      // browser.
      for (const match of text.matchAll(
        /(import|export)(\s+type)?\b[^;]*?from\s*'@prb\/profile'/g,
      )) {
        expect(match[2], `${name}: ${match[0]}`).toBeDefined();
      }
    }
  });
});
