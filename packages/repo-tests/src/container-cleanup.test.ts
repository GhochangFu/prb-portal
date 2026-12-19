import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// Testcontainers stops a container and removes it immediately. Docker can still report it as
// running and refuse with HTTP 409, and then a test file fails after all its tests passed.
// removeContainer of @prb/testing tries again.
const files = globSync(['apps/*/{src,test,e2e}/**/*.ts', 'packages/*/{src,test}/**/*.ts'], {
  cwd: repoRoot,
  exclude: ['**/node_modules/**', '**/dist/**'],
})
  .map((file) => ({ file, text: readFileSync(`${repoRoot}${file}`, 'utf8') }))
  .filter(({ text }) => /from '(@testcontainers\/[a-z]+|testcontainers)'/.test(text));

describe('container cleanup', () => {
  it('TC-R1-01-99 each file that starts a container removes it with removeContainer', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
    const wrong = files.filter(
      ({ text }) => !text.includes('removeContainer(') || /\.stop\(/.test(text),
    );
    expect(wrong.map(({ file }) => file)).toEqual([]);
  });
});
