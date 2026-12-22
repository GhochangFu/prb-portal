import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// freePort of @prb/testing gives a port that no other socket takes before the container starts. A
// copy of it with listen(0) brings the race back (CI run 51095717515).
const files = globSync(['apps/*/{src,test,e2e}/**/*.ts', 'packages/*/{src,test}/**/*.ts'], {
  cwd: repoRoot,
  exclude: ['**/node_modules/**', '**/dist/**'],
}).map((file) => ({
  file: file.replaceAll('\\', '/'),
  text: readFileSync(`${repoRoot}${file}`, 'utf8'),
}));

describe('free ports', () => {
  it('TC-R1-01-103 only @prb/testing has a function freePort', () => {
    const own = files.filter(({ text }) => /^(export )?(async )?function freePort\b/m.test(text));
    expect(own.map(({ file }) => file)).toEqual(['packages/testing/src/free-port.ts']);
  });
});
