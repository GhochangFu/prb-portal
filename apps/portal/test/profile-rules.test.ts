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
  // R1-144: the script of the guide "How to apply". It is a command, not a part of the portal: the
  // test TC-R1-144-24 (portal) makes sure that no page uses it.
  'guide',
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

// The texts of a copy of the state rule: the code of West Bengal and the 2 code patterns.
const STATE_COPIES = [
  "'IN-WB'",
  '"IN-WB"',
  '`IN-WB`',
  "'WB'",
  '"WB"',
  '`WB`',
  'IN-[A-Z0-9]',
  '[A-Z0-9]{1,16}',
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
    // The state rule of the address form comes from the rules.
    for (const file of [
      'components/profile/MasterSelects.tsx',
      'components/profile/AddressForm.tsx',
    ]) {
      const text = readFileSync(join(appDir, file), 'utf8');
      expect(text, file).toMatch(/from\s*'@prb\/profile\/rules'/);
    }

    const files = sources(appDir);
    expect(files.length).toBeGreaterThan(0);
    for (const path of files) {
      const name = relative(appDir, path);
      const text = readFileSync(path, 'utf8');
      for (const copy of COPIES) expect(text.includes(copy), `${name}: ${copy}`).toBe(false);
      // No copy of the state rule or of a code pattern, and no field of a master that the
      // portal does not show.
      for (const copy of STATE_COPIES) expect(text.includes(copy), `${name}: ${copy}`).toBe(false);
      expect(text.toLowerCase().includes('subdivision'), `${name}: subdivision`).toBe(false);
      expect(text.toLowerCase().includes('commissionerate'), `${name}: commissionerate`).toBe(
        false,
      );
      // Only types come from the server entry of @prb/profile: its code must not go to the
      // browser.
      for (const match of text.matchAll(
        /(import|export)(\s+type)?\b[^;]*?from\s*'@prb\/profile'/g,
      )) {
        expect(match[2], `${name}: ${match[0]}`).toBeDefined();
      }
    }
  });

  it('TC-R1-61-86 (portal sources) the 3 forms with the legacy fields call the rules', () => {
    const imported = (file: string): string[] => {
      const text = readFileSync(join(appDir, file), 'utf8');
      const imports = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@prb\/profile\/rules'/g)];
      return imports.flatMap((match) => (match[1] ?? '').split(',').map((n) => n.trim()));
    };
    expect(imported('components/profile/PersonalForm.tsx')).toEqual(
      expect.arrayContaining(['checkPersonal', 'RELIGIONS', 'MARITAL_STATUSES']),
    );
    expect(imported('components/profile/AddressForm.tsx')).toContain('checkAddress');
    expect(imported('components/profile/EducationForm.tsx')).toContain('checkEducation');
    // The body of the personal form comes from 1 pure function (P17).
    const personal = readFileSync(join(appDir, 'components/profile/PersonalForm.tsx'), 'utf8');
    expect(personal).toMatch(/personalBodyOf\(/);
    const education = readFileSync(join(appDir, 'components/profile/EducationForm.tsx'), 'utf8');
    expect(education).toMatch(/marksOf\(/);
  });
});
