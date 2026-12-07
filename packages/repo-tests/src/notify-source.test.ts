// R1-05: no fixed OTP, no master code and no weak random source (design 16, legacy problem 5).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// Each .ts file (not .test.ts) under a folder of the repository.
function sourceFiles(dir: string): string[] {
  const root = join(repoRoot, dir);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => join(root, name));
}

const WEAK_RANDOM = ['Math.random', 'pseudoRandomBytes', 'getRandomValues'];
const FIXED_CODES = ['000000', '666666', '111111', '123456', '999999'];
const SETTING_WORDS = [
  'FIXED',
  'MASTER',
  'BYPASS',
  'STATIC',
  'DEBUG_OTP',
  'TEST_OTP',
  'DEFAULT_OTP',
];
const CRYPTO_NAMES = [
  'randomInt',
  'randomBytes',
  'randomUUID',
  'createHmac',
  'createHash',
  'createCipheriv',
  'createDecipheriv',
  'timingSafeEqual',
];

// A quoted literal that is exactly one of the codes.
const QUOTED_CODE = /(['"`])(000000|666666|111111|123456|999999)\1/;
// One of the codes as a full number token: no letter, digit or _ before or after it.
const CODE_TOKEN = /(?<![A-Za-z0-9_])(000000|666666|111111|123456|999999)(?![A-Za-z0-9_])/;
// A setting name: a word in capital letters with _.
const SETTING_NAME = /(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![A-Za-z0-9_])/g;
// An import of node:crypto (or crypto): the text between import and from.
const CRYPTO_IMPORT = /import\s+([^;]*?)\s*from\s*['"](?:node:)?crypto['"]/g;

// The values of a line of an env file or of a compose file (after = or :).
function lineValues(line: string): string[] {
  return line
    .split(/[=:]/)
    .slice(1)
    .map((part) => part.trim().replace(/^['"]/, '').replace(/['"]$/, ''));
}

// The names that an import clause takes from node:crypto, or null for a default or a namespace
// import.
function importedNames(clause: string): string[] | null {
  const named = /^(?:type\s+)?\{([^}]*)\}$/.exec(clause.trim());
  if (named === null) return null;
  return (named[1] ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => (part.startsWith('type ') ? part.slice(5).trim() : part))
    .map((part) => part.split(' as ')[0]?.trim() ?? part);
}

describe('the OTP source', () => {
  it('TC-R1-05-05 the source has no fixed OTP and no weak random source', () => {
    const notifyFiles = sourceFiles('packages/notify/src');
    expect(notifyFiles.length).toBeGreaterThanOrEqual(1);
    const codeFiles = [
      ...notifyFiles,
      // Owner decision O1: the OTP routes are in apps/otp.
      ...sourceFiles('apps/otp/src'),
      ...sourceFiles('apps/api/src'),
      ...sourceFiles('apps/worker/src'),
    ];
    const settingFiles = [
      join(repoRoot, '.env.example'),
      join(repoRoot, 'infra/dev/docker-compose.yml'),
    ];

    for (const file of [...codeFiles, ...settingFiles]) {
      const text = readFileSync(file, 'utf8');
      for (const word of WEAK_RANDOM) expect(text, `${file}: ${word}`).not.toContain(word);
      for (const name of text.match(SETTING_NAME) ?? []) {
        for (const word of SETTING_WORDS) expect(name, `${file}: ${name}`).not.toContain(word);
      }
    }

    for (const file of codeFiles) {
      const text = readFileSync(file, 'utf8');
      expect(QUOTED_CODE.exec(text)?.[0], file).toBeUndefined();
      expect(CODE_TOKEN.exec(text)?.[0], file).toBeUndefined();
    }

    for (const file of settingFiles) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        for (const value of lineValues(line)) {
          expect(FIXED_CODES, `${file}: ${line}`).not.toContain(value);
        }
      }
    }

    for (const file of notifyFiles) {
      const text = readFileSync(file, 'utf8');
      for (const [, clause] of text.matchAll(CRYPTO_IMPORT)) {
        const names = importedNames(clause ?? '');
        expect(names, `${file}: import ${clause ?? ''}`).not.toBeNull();
        for (const name of names ?? []) expect(CRYPTO_NAMES, `${file}: ${name}`).toContain(name);
      }
      expect(text, file).not.toContain("require('node:crypto')");
      expect(text, file).not.toContain("import('node:crypto')");
    }
  });

  it('TC-R1-05-05 (checks) the checks find a fixed code, a weak source and a bad import', () => {
    // The rules of the scan must find each kind of problem.
    expect(QUOTED_CODE.test("const code = '000000';")).toBe(true);
    expect(CODE_TOKEN.test('if (code === 666666) return;')).toBe(true);
    expect(CODE_TOKEN.test('randomInt(0, 1000000)')).toBe(false);
    expect(CODE_TOKEN.test('a_123456')).toBe(false);
    expect('OTP_MASTER_CODE=1'.match(SETTING_NAME)).toEqual(['OTP_MASTER_CODE']);
    expect(lineValues('      OTP_CODE: "123456"')).toContain('123456');
    expect(lineValues('OTP_CODE=999999')).toContain('999999');
    expect(importedNames('* as crypto')).toBeNull();
    expect(importedNames('crypto')).toBeNull();
    expect(importedNames('{ randomInt, type BinaryLike, createHmac as hmac }')).toEqual([
      'randomInt',
      'BinaryLike',
      'createHmac',
    ]);
    const clauses = [
      ..."import { webcrypto } from 'node:crypto';\nimport x from 'crypto';".matchAll(
        CRYPTO_IMPORT,
      ),
    ].map((match) => match[1]);
    expect(clauses).toEqual(['{ webcrypto }', 'x']);
  });
});
