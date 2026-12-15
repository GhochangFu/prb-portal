// The static rules of the source files of the application page (R1-59): no layout code for a field
// ID of a drive (TC-R1-59-25) and no console call (TC-R1-59-50, owner rule "Never log a candidate
// value"). R1-60: the same rules for the upload step and the sample pictures of @prb/ui
// (TC-R1-60-35, TC-R1-60-67).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const APPLY_DIR = fileURLToPath(new URL('../components/apply', import.meta.url));
const UPLOAD_DIR = fileURLToPath(new URL('../components/apply/upload', import.meta.url));
const SAMPLES_DIR = fileURLToPath(
  new URL('../../../packages/ui/src/content/samples', import.meta.url),
);

/** Each .ts and .tsx file under the folder. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const FILES = sourceFiles(APPLY_DIR);

describe('the source files of the application page', () => {
  it('TC-R1-59-25 (static) the layout has no code for a field ID of a drive', () => {
    expect(FILES.length).toBeGreaterThan(10);
    for (const file of FILES) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /\b(service_group|msp|nco|class_x_year|hs_passed|birth_date)\b/,
      );
    }
  });

  it('TC-R1-59-50 (static) no source file of the application page has a console call', () => {
    for (const file of FILES) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\bconsole\./);
    }
  });

  it('TC-R1-60-67 (static) no new source file has a console call', () => {
    const files = [...FILES, ...sourceFiles(SAMPLES_DIR)];
    expect(sourceFiles(SAMPLES_DIR).length).toBeGreaterThanOrEqual(4);
    expect(files.some((file) => file.endsWith('PictureCard.tsx'))).toBe(true);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\bconsole\./);
    }
  });

  it('TC-R1-60-56 (static) a server file of the upload step calls no function of a client file', () => {
    // React refuses a call of a function of a 'use client' module from a server component (the
    // read-only view after the close is a server component): such an import is a component or a
    // type only.
    const client = (path: string): boolean =>
      /^\s*['"]use client['"]/.test(readFileSync(path, 'utf8'));
    const files = sourceFiles(UPLOAD_DIR);
    for (const file of files.filter((path) => !client(path))) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+'(\.\/[^']+)'/g)) {
        if (match[1] !== undefined) continue;
        const target = files.find((path) =>
          path.replace(/\.tsx?$/, '').endsWith(match[3]?.slice(1) ?? ''),
        );
        if (target === undefined || !client(target)) continue;
        const names = (match[2] ?? '')
          .split(',')
          .map((name) => name.trim())
          .filter((name) => name !== '' && !name.startsWith('type '));
        for (const name of names) {
          expect(name, `${file} imports ${name} from ${target}`).toMatch(/^[A-Z]/);
        }
      }
    }
  });

  it('TC-R1-60-35 (static) no source file of the upload step has a field ID of a drive', () => {
    const files = sourceFiles(UPLOAD_DIR);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /\b(service_group|msp|nco|class_x_year|hs_passed|birth_date|category|domicile_state|ews|caste_cert|madhyamik_admit|exsm_cert|msp_cert)\b/,
      );
    }
  });
});
