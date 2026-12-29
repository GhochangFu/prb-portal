import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const tokensFile = fileURLToPath(
  new URL('../../../docs/design-system/tokens.json', import.meta.url),
);
const SKIP = new Set(['node_modules', '.next', 'public', 'coverage', '.turbo', 'reports']);

function files(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('test-results')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...files(path, extensions));
    else if (extensions.some((ext) => entry.name.endsWith(ext))) found.push(path);
  }
  return found;
}

interface TokenGroup {
  tokens?: readonly { name: string }[];
}

function tokenNames(): string[] {
  const json = JSON.parse(readFileSync(tokensFile, 'utf8')) as Record<string, unknown>;
  const names: string[] = [];
  for (const group of Object.values(json)) {
    if (typeof group !== 'object' || group === null) continue;
    for (const token of (group as TokenGroup).tokens ?? []) names.push(token.name);
  }
  return names;
}

// The texts are made from parts, so that this file does not find itself.
const FETCH = ['fetch', '('].join('');
const FIXTURES = ['@prb/ui', 'fixtures'].join('/');
// The API client files of the portal (R1-12, and the account screens of R1-44): only they can
// call the candidate group and the OTP service.
const API_CLIENTS = new Set([
  'lib/candidate-api.server.ts',
  'lib/candidate-api.client.ts',
  'lib/account-api.server.ts',
  'lib/account-api.client.ts',
  // R1-144: a command, not a part of the portal. It asks a portal for the version of a drive.
  'guide/cli.ts',
]);

describe('the portal uses @prb/ui', () => {
  it('TC-R1-38-89 (portal) depends on @prb/ui, imports its styles and has no copy of its tokens or rules; only the API client files have fetch', () => {
    const pkg = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@prb/ui']).toBe('workspace:*');

    const layout = readFileSync(join(appDir, 'app/layout.tsx'), 'utf8');
    expect(layout).toMatch(/import\s+'@prb\/ui\/styles\.css'/);

    const names = tokenNames();
    expect(names).toContain('primary');
    for (const file of files(appDir, ['.css'])) {
      const css = readFileSync(file, 'utf8');
      for (const name of names) {
        expect(css, relative(appDir, file)).not.toContain(`--${name}:`);
      }
      expect(css, relative(appDir, file)).not.toMatch(/\.rb-/);
    }

    const sources = files(appDir, ['.ts', '.tsx', '.mjs', '.js']);
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      expect(text, relative(appDir, file)).not.toContain(FIXTURES);
      const name = relative(appDir, file).split('\\').join('/');
      if (!API_CLIENTS.has(name)) expect(text, name).not.toContain(FETCH);
    }
  });
});
