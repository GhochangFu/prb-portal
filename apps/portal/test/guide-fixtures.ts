// The small test guide of R1-144, and a copy of it in a new folder for the tests that change it.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Guide } from '../lib/guide-format.js';

export const GUIDES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/guides');
export const GUIDE_CODE = 't_guide';

/** A new copy of the guide: a test can change each value. */
export function guideJson(): Guide {
  return JSON.parse(readFileSync(join(GUIDES, GUIDE_CODE, 'guide.json'), 'utf8')) as Guide;
}

/** A new `GUIDES_DIR` with the test guide. */
export function guidesCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'prb-guides-'));
  cpSync(GUIDES, dir, { recursive: true });
  return dir;
}

export function writeGuide(dir: string, value: unknown, code = GUIDE_CODE): void {
  writeFileSync(
    join(dir, code, 'guide.json'),
    typeof value === 'string' ? value : JSON.stringify(value),
  );
}
