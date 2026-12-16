// The source files of the page My applications (R1-23): no log call (never log a candidate value),
// only the API client files call C, no client code, React writes each text as text, no drive code,
// and only the 2 subpaths of @prb/summary (its index imports Kysely).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = fileURLToPath(new URL('..', import.meta.url));

// The texts are made from parts, so that this file does not find itself.
const FORBIDDEN = [
  ['console', ''].join('.'),
  ['fetch', '('].join(''),
  ["'use", "client'"].join(' '),
  ['dangerously', 'SetInnerHTML'].join(''),
  ['kp', 'si', '2023'].join('_'),
  ['kp', 'cons', '2024'].join('_'),
  ['wbp', 'si', '2024'].join('_'),
  ['wbp', 'cons', '2024'].join('_'),
];

const NOT_REQUIRED = ['not', 'required'].join('_');

const SUMMARY_SUBPATHS = ['@prb/summary/next-action', '@prb/summary/applications-response'];

function pageFiles(): string[] {
  const components = join(appDir, 'components/applications');
  return [
    'app/applications/page.tsx',
    'app/bn/applications/page.tsx',
    'lib/application-paths.ts',
    ...readdirSync(components).map((name) => `components/applications/${name}`),
  ];
}

// Each module name of an import or export ... from, and of a dynamic import.
function importsOf(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(
    /\bfrom\s+['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g,
  )) {
    names.push(match[1] ?? match[2] ?? '');
  }
  return names;
}

function expectSummarySubpathsOnly(file: string, text: string): void {
  for (const name of importsOf(text)) {
    if (name.startsWith('@prb/summary')) {
      expect(SUMMARY_SUBPATHS, `${file}: ${name}`).toContain(name);
    }
  }
}

describe('the source files of the page My applications', () => {
  it('TC-R1-23-39 (sources) the files of the page have no console call, no fetch, no client code and no drive code', () => {
    const files = pageFiles();
    expect(files).toContain('components/applications/ApplicationsScreen.tsx');
    expect(files).toContain('components/applications/ApplicationItemCard.tsx');
    expect(files).toContain('components/applications/state-text.ts');
    for (const file of files) {
      const text = readFileSync(join(appDir, file), 'utf8');
      for (const word of FORBIDDEN) expect(text, `${file}: ${word}`).not.toContain(word);
      if (file !== 'components/applications/state-text.ts') {
        expect(text, `${file}: ${NOT_REQUIRED}`).not.toContain(NOT_REQUIRED);
      }
      expectSummarySubpathsOnly(file, text);
    }
    const server = 'lib/candidate-api.server.ts';
    const serverText = readFileSync(join(appDir, server), 'utf8');
    expect(importsOf(serverText)).toContain('@prb/summary/applications-response');
    expectSummarySubpathsOnly(server, serverText);
  });
});
