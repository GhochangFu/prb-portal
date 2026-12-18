// The static rules of the source files of the profile (R1-78, revamp §3, owner rule "Never log a
// candidate value", CSP): no new text as a literal string in a TSX file, no console call and no
// inline style.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = 'components/profile';

/** Each .ts and .tsx file of components/profile. */
const FILES: readonly string[] = readdirSync(join(ROOT, DIR))
  .filter((name) => name.endsWith('.ts') || name.endsWith('.tsx'))
  .map((name) => `${DIR}/${name}`);

function source(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

describe('the source files of the profile', () => {
  it('TC-R1-78-51 (static) no new text is a literal string in a profile TSX file', () => {
    expect(FILES).toContain('components/profile/ProfileScreen.tsx');
    for (const file of FILES.filter((name) => name.endsWith('.tsx'))) {
      for (const [index, line] of source(file).split('\n').entries()) {
        expect(line, `${file}:${String(index + 1)}`).not.toMatch(
          />[^<>{}=()]*[A-Za-z]{3,}[^<>{}=()]*<\//,
        );
      }
    }
  });

  it('TC-R1-78-50 (static) the profile files have no console call', () => {
    for (const file of FILES) expect(source(file), file).not.toMatch(/\bconsole\./);
  });

  it('TC-R1-78-55 (static) the profile files have no inline style', () => {
    for (const file of FILES) expect(source(file), file).not.toMatch(/\bstyle=/);
  });
});
