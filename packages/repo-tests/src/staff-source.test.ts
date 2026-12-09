// R1-07: no fixed password, TOTP secret, recovery code or TOTP code in the staff source and the
// staff tests (design 16, legacy problem 5). Each test key, password and secret is made at run
// time; the only exception is the RFC 6238 test secret in the TOTP unit test.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeLinesOf } from './code-lines.js';
import { repoRoot } from './paths.js';

// Each .ts file under a folder of the repository. The walk does not go into node_modules, dist or
// coverage: the tests of other packages write and remove these folders at the same time.
const SKIPPED = new Set(['node_modules', 'dist', 'coverage']);

function tsFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) walk(path);
      } else if (entry.name.endsWith('.ts')) {
        files.push(path);
      }
    }
  };
  walk(join(repoRoot, dir));
  return files.sort();
}

// The files of the test folder of the api whose names start with the prefix.
function testFiles(dir: string, prefix: string): string[] {
  const root = join(repoRoot, dir);
  return readdirSync(root, { encoding: 'utf8' })
    .filter((name) => name.startsWith(prefix) && name.endsWith('.ts'))
    .map((name) => join(root, name));
}

// A quoted text of 32 characters of base32 (a TOTP secret).
const FIXED_SECRET = /['"`][A-Z2-7]{32}['"`]/;
// A quoted recovery code XXXX-XXXX-XXXX of Crockford base32.
const FIXED_RECOVERY_CODE =
  /['"`][0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}['"`]/;
// A password of 8 or more characters in a quoted text (not a template with a value).
const FIXED_PASSWORD = /password\s*[:=]\s*['"`][^'"`$]{8,}['"`]/i;
// A quoted text of exactly 6 digits (a TOTP code).
const FIXED_CODE = /['"`][0-9]{6}['"`]/;
// The alphabet of RFC 4648 base32 in its order: the table of the encoders, not a secret.
const BASE32_ALPHABET = `'${String.fromCharCode(...Array.from({ length: 26 }, (_, i) => 65 + i))}234567'`;
// The RFC 6238 test secret, made here so that this file does not contain it.
const RFC_SECRET = Array.from({ length: 20 }, (_, i) => String((i + 1) % 10)).join('');
const RFC_FILE = 'packages/staff/test/totp.unit.test.ts';

// The code lines of the files that match the pattern, as '<file>:<line>'.
function findings(files: readonly string[], pattern: RegExp): string[] {
  const found: string[] = [];
  for (const file of files) {
    for (const { line, text } of codeLinesOf(readFileSync(file, 'utf8'))) {
      if (pattern.test(text.replaceAll(BASE32_ALPHABET, "''"))) {
        found.push(`${relative(repoRoot, file)}:${String(line)}`);
      }
    }
  }
  return found;
}

describe('the staff source', () => {
  it('TC-R1-07-05 no fixed password, TOTP secret or recovery code is in the source or the tests', () => {
    const files = [
      ...tsFiles('apps/api/src/staff'),
      ...testFiles('apps/api/test', 'staff-'),
      ...testFiles('apps/api/test/e2e', 'staff-'),
      ...tsFiles('packages/staff'),
    ];
    expect(files.length).toBeGreaterThanOrEqual(40);
    expect(findings(files, FIXED_SECRET)).toEqual([]);
    expect(findings(files, FIXED_RECOVERY_CODE)).toEqual([]);
    expect(findings(files, FIXED_PASSWORD)).toEqual([]);
    // The RFC 6238 test secret: only in the TOTP unit test (and in the documents) of the staff
    // code. Other items can have the same 20 digits as a plain number (for example R1-10).
    const staffPaths = ['apps/api/src', 'apps/api/test', 'packages/staff', 'packages/testing'];
    const withSecret = execFileSync(
      'git',
      ['grep', '-l', '-F', '-e', RFC_SECRET, '--', ...staffPaths],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      },
    )
      .split('\n')
      .filter((file) => file !== '' && !file.endsWith('.md'));
    expect(withSecret).toEqual([RFC_FILE]);
  });

  it('TC-R1-07-31 (source) the staff code has no constant TOTP code', () => {
    const files = [...tsFiles('apps/api/src/staff'), ...tsFiles('packages/staff/src')];
    expect(files.length).toBeGreaterThanOrEqual(20);
    expect(findings(files, FIXED_CODE)).toEqual([]);
  });
});
