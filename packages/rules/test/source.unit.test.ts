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

const driveChecks: [string, RegExp][] = [
  ['ExamID', /\bExamID\b/],
  ['quoted drive code', /["'`](?:UR|SC|ST|EWS|WB)["'`]/],
  ['quoted OBC code', /["'`]OBC/],
  ['religion', /\breligion/],
  ['criminal', /\bcriminal/],
  ['birth_date', /\bbirth_date/],
  ['category', /\bcategory/],
  ['gender', /\bgender/],
  ['husband', /\bhusband/],
  ['age number', /(?:[<>]=?|[!=]==?)\s*3[0-4]\b|\b3[0-4]\s*(?:[<>]=?|[!=]==?)/],
];

describe('TC-R1-09-26 the source knows no field id and no code of a drive', () => {
  it('has at least 1 source file', () => {
    expect(sources.length).toBeGreaterThanOrEqual(1);
  });

  it.each(driveChecks)('no source file matches %s', (_name, pattern) => {
    for (const { file, text } of sources) {
      expect(pattern.test(text), file).toBe(false);
    }
  });
});

describe('TC-R1-09-26 (checks) the scan finds each kind of problem', () => {
  const samples: [string, string][] = [
    ['ExamID', 'ExamID == 34'],
    ['quoted drive code', "if (id === 'UR')"],
    ['quoted OBC code', 'const c = "OBC-A"'],
    ['religion', '// the religion field'],
    ['criminal', 'if (criminal) {}'],
    ['birth_date', 'values.birth_date'],
    ['category', '// fee by category'],
    ['gender', 'gender === x'],
    ['husband', 'husband_name'],
    ['age number', 'age <= 30'],
  ];

  it.each(samples)('finds %s', (name, text) => {
    const entry = driveChecks.find(([label]) => label === name);
    expect(entry?.[1].test(text)).toBe(true);
  });

  it.each(['birthDateField', 'processingCharge', '[31, 28, 31, 30]'])(
    'does not match %j',
    (text) => {
      for (const [, pattern] of driveChecks) {
        expect(pattern.test(text)).toBe(false);
      }
    },
  );
});

const platformChecks: [string, RegExp][] = [
  ['require', /require\(/],
  ['process', /\bprocess\b/],
  ['Buffer', /\bBuffer\b/],
  ['global', /\bglobal(?:This)?\b/],
  ['__dirname', /__dirname/],
  ['__filename', /__filename/],
  ['eval', /eval\(/],
  ['Function call', /\bFunction\s*\(/],
  ['new Function', /new Function/],
  ['setTimeout', /setTimeout/],
  ['setInterval', /setInterval/],
  ['new RegExp', /new RegExp/],
  ['Date', /\bDate\b/],
  ['Math.random', /Math\.random/],
  ['toLocale', /\.toLocale[A-Za-z]*\s*\(/],
  ['localeCompare', /localeCompare/],
  ['Intl', /\bIntl\b/],
  ['eslint-disable', /eslint-disable/],
  ['nosemgrep', /nosemgrep/],
];

describe('TC-R1-09-62 the source has no Node API, no dynamic code, no clock and no locale', () => {
  it('imports only zod and relative files', () => {
    const importPattern = /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*['"]([^'"]+)['"]/g;
    for (const { file, text } of sources) {
      for (const match of text.matchAll(importPattern)) {
        const specifier = match[1] ?? '';
        expect(specifier === 'zod' || specifier.startsWith('./'), `${file}: ${specifier}`).toBe(
          true,
        );
      }
    }
  });

  it.each(platformChecks)('no source file matches %s', (_name, pattern) => {
    for (const { file, text } of sources) {
      expect(pattern.test(text), file).toBe(false);
    }
  });

  it('has only zod as a runtime dependency', () => {
    expect(Object.keys(readJson('package.json').dependencies as object)).toEqual(['zod']);
  });

  it('builds with no Node types and a small lib', () => {
    const options = readJson('tsconfig.build.json').compilerOptions as {
      types: unknown;
      lib?: string[];
    };
    expect(options.types).toEqual([]);
    for (const lib of options.lib ?? []) {
      expect(['ES2023', 'DOM']).toContain(lib);
    }
  });
});

describe('TC-R1-09-62 (checks) the scan finds each kind of problem', () => {
  const samples: [string, string][] = [
    ['require', "const x = require('fs')"],
    ['process', 'process.env.X'],
    ['eval', 'eval(code)'],
    ['new RegExp', 'new RegExp(text)'],
    ['Date', 'new Date()'],
    ['toLocale', 'n.toLocaleString()'],
    ['Intl', 'new Intl.NumberFormat()'],
    ['eslint-disable', '// eslint-disable-next-line'],
  ];

  it.each(samples)('finds %s', (name, text) => {
    const entry = platformChecks.find(([label]) => label === name);
    expect(entry?.[1].test(text)).toBe(true);
  });
});
