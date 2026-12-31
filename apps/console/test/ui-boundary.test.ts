import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(appRoot, '..', '..');
const SKIP = new Set(['node_modules', '.next', 'public', 'coverage', '.turbo', 'reports']);

/** The files of apps/console with one of the extensions, without the folders of SKIP. */
function files(extensions: readonly string[], folder = appRoot): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : files(extensions, path);
    return extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
  });
}

interface Tokens {
  [group: string]: unknown;
}

/** The names of the custom properties that tokens.json defines (for example `--primary`). */
function tokenNames(): string[] {
  const json = JSON.parse(
    readFileSync(join(repoRoot, 'docs/design-system/tokens.json'), 'utf8'),
  ) as Tokens;
  const names = ['--font-sans', '--font-bn', '--font-mono'];
  for (const group of ['color', 'spacing', 'radius', 'size', 'zIndex', 'shadow']) {
    const tokens = (json[group] as { tokens: { name: string }[] }).tokens;
    names.push(...tokens.map((token) => `--${token.name}`));
  }
  return names;
}

// The only files that call the admin group (R1-24): the console server and the browser code.
const ADMIN_API_FILES = ['lib/admin-api.server.ts', 'lib/admin-api.client.ts'];

describe('UI boundary of the console', () => {
  it('TC-R1-38-89 (console) uses @prb/ui for the tokens and the rb- styles, and fetches nothing', () => {
    const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies['@prb/ui']).toBe('workspace:*');
    expect(readFileSync(join(appRoot, 'app/layout.tsx'), 'utf8')).toMatch(
      /^import '@prb\/ui\/styles\.css';$/m,
    );

    // R1-161: the look of the console, after the shared styles.
    expect(readFileSync(join(appRoot, 'app/layout.tsx'), 'utf8')).toMatch(
      /^import '@prb\/ui\/console\.css';$/m,
    );

    const names = tokenNames();
    expect(names).toContain('--primary');
    for (const file of files(['.css'])) {
      const css = readFileSync(file, 'utf8');
      for (const name of names) expect(css, relative(appRoot, file)).not.toContain(`${name}:`);
      expect(css, relative(appRoot, file)).not.toMatch(/\.rb-/);
    }

    // The sources of the app (the tests are not sources: they name the forbidden texts).
    const sources = files(['.ts', '.tsx', '.js', '.mjs']).filter(
      (file) => !/^(test|e2e)\//.test(relative(appRoot, file)) && !file.endsWith('.d.ts'),
    );
    expect(sources.map((file) => relative(appRoot, file))).toContain('app/layout.tsx');
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      const name = relative(appRoot, file);
      expect(text, name).not.toContain('@prb/ui/fixtures');
      // R1-24: only the 2 files of the calls to the admin group fetch (planner decision D1).
      // R1-161: the shell sends the menu size to its own route, and nothing else.
      if (name === 'components/ConsoleFrame.tsx') {
        expect(text.match(/fetch\([^,]*/g)).toEqual(["fetch('/menu-size'"]);
      } else if (!ADMIN_API_FILES.includes(name)) expect(text, name).not.toContain('fetch(');
      expect(text, name).not.toContain('XMLHttpRequest');
      expect(text, name).not.toMatch(/ExamID|examId/);
    }
  });
});
