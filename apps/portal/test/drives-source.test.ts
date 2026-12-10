// The source files of the drive list page of the portal (R1-13): rules are data (design §8.2),
// the age comes only from @prb/rules (O4), only the API client files call C, and React writes each
// text as text.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = fileURLToPath(new URL('..', import.meta.url));

// The texts are made from parts, so that this file does not find itself.
const FORBIDDEN = [
  ['kp', 'si', '2023'].join('_'),
  ['kp', 'cons', '2024'].join('_'),
  ['wbp', 'si', '2024'].join('_'),
  ['wbp', 'cons', '2024'].join('_'),
  ['Exam', 'ID'].join(''),
  ['exam', 'Id'].join(''),
  ['service', 'months'].join('_'),
  ['service', 'days'].join('_'),
  ['get', 'FullYear'].join(''),
  ['fetch', '('].join(''),
  ['dangerously', 'SetInnerHTML'].join(''),
  ["'use", "client'"].join(' '),
];

function driveFiles(): string[] {
  const components = join(appDir, 'components/drives');
  return [
    'app/drives/page.tsx',
    'app/bn/drives/page.tsx',
    'lib/drive-paths.ts',
    ...readdirSync(components).map((name) => `components/drives/${name}`),
  ];
}

describe('the source files of the drive list page', () => {
  it('TC-R1-13-31 (portal sources) the portal files of the drive list have no drive code and no arithmetic of their own', () => {
    const files = driveFiles();
    expect(files).toContain('components/drives/DrivesScreen.tsx');
    expect(files).toContain('components/drives/DriveCard.tsx');
    expect(files).toContain('components/drives/rows.ts');
    for (const file of files) {
      const text = readFileSync(join(appDir, file), 'utf8');
      for (const word of FORBIDDEN) expect(text, `${file}: ${word}`).not.toContain(word);
    }
  });
});
