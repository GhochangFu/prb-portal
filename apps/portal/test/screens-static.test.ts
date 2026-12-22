// The static rules of the source files that R1-62 makes or changes (revamp §3, owner rule "Never
// log a candidate value", CSP): no new text as a literal string in a TSX file (TC-R1-62-37), no
// console call and no inline style (TC-R1-62-38).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The .tsx files of a folder of the portal (none if the folder does not exist yet). */
function tsxOf(dir: string): string[] {
  const path = join(ROOT, dir);
  if (!existsSync(path)) return [];
  return readdirSync(path)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => `${dir}/${name}`);
}

/** The source files that R1-62 makes or changes. A file that does not exist yet is left out. */
const FILES: readonly string[] = [
  ...tsxOf('components/drives'),
  'components/account/AccountFrame.tsx',
  ...tsxOf('components/dashboard'),
  ...tsxOf('components/home'),
  'lib/dashboard-paths.ts',
  'app/dashboard/page.tsx',
  'app/bn/dashboard/page.tsx',
  'app/not-found.tsx',
].filter((file) => existsSync(join(ROOT, file)));

function source(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

describe('the source files of the R1-62 screens', () => {
  it('TC-R1-62-37 (static) no new text is a literal string in a TSX file', () => {
    expect(FILES).toContain('components/drives/DriveCard.tsx');
    for (const file of FILES) {
      for (const [index, line] of source(file).split('\n').entries()) {
        expect(line, `${file}:${String(index + 1)}`).not.toMatch(
          />[^<>{}=()]*[A-Za-z]{3,}[^<>{}=()]*<\//,
        );
      }
    }
  });

  it('TC-R1-62-38 (static) the changed screen files have no console call and no inline style', () => {
    for (const file of FILES) {
      const text = source(file);
      expect(text, file).not.toMatch(/\bconsole\./);
      expect(text, file).not.toMatch(/\bstyle=/);
    }
  });
});
