import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// freePort of @prb/testing gives a port that no other socket takes before the container starts. A
// copy of it with listen(0) brings the race back (CI run 51095717515).
const files = globSync(
  ['apps/*/{src,test,e2e}/**/*.{ts,tsx}', 'packages/*/{src,test}/**/*.{ts,tsx}'],
  { cwd: repoRoot, exclude: ['**/node_modules/**', '**/dist/**'] },
).map((file) => ({
  file: file.replaceAll('\\', '/'),
  text: readFileSync(`${repoRoot}${file}`, 'utf8'),
}));

describe('free ports', () => {
  it('TC-R1-01-103 only @prb/testing has a function freePort', () => {
    // A function declaration, or a constant with a function.
    const definition = /^\s*(export )?((async )?function|const|let) freePort\b/m;
    const own = files.filter(({ text }) => definition.test(text));
    expect(own.map(({ file }) => file)).toEqual(['packages/testing/src/free-port.ts']);
  });
});
