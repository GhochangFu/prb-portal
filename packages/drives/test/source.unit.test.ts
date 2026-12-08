import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(packageDir, 'src');

function listSources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...listSources(full));
    } else if (entry.name.endsWith('.ts')) {
      found.push(full);
    }
  }
  return found;
}

const sources = listSources(srcDir).map((file) => ({ file, text: readFileSync(file, 'utf8') }));

function readJson(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(packageDir, name), 'utf8')) as Record<string, unknown>;
}

const platformChecks: [string, RegExp][] = [
  ['require', /require\(/],
  ['process', /\bprocess\b/],
  ['Buffer', /\bBuffer\b/],
  ['__dirname', /__dirname/],
  ['__filename', /__filename/],
  ['eval', /eval\(/],
  ['new Function', /new Function/],
  ['Function call', /\bFunction\s*\(/],
  ['new RegExp', /new RegExp/],
  ['Math.random', /Math\.random/],
  ['toLocale', /\.toLocale[A-Za-z]*\s*\(/],
  ['localeCompare', /localeCompare/],
  ['Intl', /\bIntl\b/],
  ['Date.now', /Date\.now/],
  ['new Date()', /new Date\(\s*\)/],
  ['eslint-disable', /eslint-disable/],
  ['nosemgrep', /nosemgrep/],
];

describe('TC-R1-10-07 the source of @prb/drives', () => {
  it('has at least 1 source file', () => {
    expect(sources.length).toBeGreaterThanOrEqual(1);
  });

  it('TC-R1-10-07 (module) each source file imports only @prb/rules and relative files', () => {
    const importPattern =
      /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g;
    for (const { file, text } of sources) {
      for (const match of text.matchAll(importPattern)) {
        const specifier = match[1] ?? match[2] ?? '';
        expect(
          specifier === '@prb/rules' || specifier.startsWith('./'),
          `${file}: ${specifier}`,
        ).toBe(true);
      }
    }
  });

  it('TC-R1-10-07 (module) package.json has only @prb/rules as a runtime dependency', () => {
    expect(Object.keys(readJson('package.json').dependencies as object)).toEqual(['@prb/rules']);
  });

  it.each(platformChecks)('TC-R1-10-07 (module) no source file matches %s', (_name, pattern) => {
    for (const { file, text } of sources) {
      expect(pattern.test(text), file).toBe(false);
    }
  });

  it('TC-R1-10-07 (module) tsconfig.build.json has types [] and only the libs ES2023 and DOM', () => {
    const options = readJson('tsconfig.build.json').compilerOptions as {
      types: unknown;
      lib: unknown;
    };
    expect(options.types).toEqual([]);
    expect(options.lib).toEqual(['ES2023', 'DOM']);
  });
});

describe('TC-R1-10-07 (checks) the scan finds each kind of problem', () => {
  const samples: [string, string][] = [
    ['require', "const x = require('fs')"],
    ['process', 'process.env.X'],
    ['Buffer', 'Buffer.from(x)'],
    ['__dirname', 'join(__dirname, x)'],
    ['eval', 'eval(code)'],
    ['new Function', "new Function('x')"],
    ['new RegExp', 'new RegExp(text)'],
    ['Math.random', 'Math.random()'],
    ['localeCompare', 'a.localeCompare(b)'],
    ['Intl', 'new Intl.NumberFormat()'],
    ['Date.now', 'Date.now()'],
    ['new Date()', 'new Date()'],
    ['eslint-disable', '// eslint-disable-next-line'],
  ];

  it.each(samples)('finds %s', (name, text) => {
    const entry = platformChecks.find(([label]) => label === name);
    expect(entry?.[1].test(text)).toBe(true);
  });

  it.each(['Date.UTC(2024, 0, 1)', 'new Date(ms).toISOString()', 'processingCharge'])(
    'does not match %j',
    (text) => {
      for (const [, pattern] of platformChecks) {
        expect(pattern.test(text)).toBe(false);
      }
    },
  );
});
