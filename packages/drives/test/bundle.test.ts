import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const SRC = fileURLToPath(new URL('../src/', import.meta.url));

/** The specifiers of the `import` and `export ... from` statements of a module text. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  const pattern = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g;
  for (const match of text.matchAll(pattern)) {
    const specifier = match[1] ?? match[2];
    if (specifier !== undefined) {
      found.push(specifier);
    }
  }
  return found;
}

describe('TC-R1-10-37 the built package', () => {
  it('TC-R1-10-37 (bundle) the built package has only browser-safe imports', () => {
    const seen = new Set<string>();
    const stack = ['index.js'];
    for (let name = stack.pop(); name !== undefined; name = stack.pop()) {
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const text = readFileSync(`${DIST}${name}`, 'utf8');
      for (const banned of ['require(', 'process.', 'Buffer', '__dirname']) {
        expect(text, `${name} has ${banned}`).not.toContain(banned);
      }
      expect(text, `${name} has a node: module`).not.toMatch(/['"`]node:/);
      for (const specifier of specifiers(text)) {
        if (specifier.startsWith('./')) {
          stack.push(posix.normalize(posix.join(posix.dirname(name), specifier)));
        } else {
          expect(specifier, `${name}: ${specifier}`).toBe('@prb/rules');
        }
      }
    }
    // Each module of the build passes the same checks, also a module that index.js does not reach.
    const modules = readdirSync(SRC)
      .filter((file) => file.endsWith('.ts'))
      .map((file) => file.replace(/\.ts$/, '.js'));
    expect(modules).toContain('index.js');
    for (const name of modules) {
      expect(existsSync(`${DIST}${name}`), name).toBe(true);
      const text = readFileSync(`${DIST}${name}`, 'utf8');
      for (const banned of ['require(', 'process.', 'Buffer', '__dirname']) {
        expect(text, `${name} has ${banned}`).not.toContain(banned);
      }
      expect(text, `${name} has a node: module`).not.toMatch(/['"`]node:/);
      for (const specifier of specifiers(text)) {
        expect(
          specifier === '@prb/rules' || specifier.startsWith('./'),
          `${name}: ${specifier}`,
        ).toBe(true);
      }
    }
  });
});
