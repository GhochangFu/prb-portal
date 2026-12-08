// R1-06, owner decision 2026-12-08: an own bot check. No third party and no outside script. Only
// the bot-check package reads its key.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

// Each file under a folder of the repository, relative to the repository root.
function filesOf(dir: string): string[] {
  return readdirSync(join(repoRoot, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name).slice(repoRoot.length).split('\\').join('/'),
    );
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

const SCANNED = ['apps/api', 'apps/otp', 'packages/bot-check'];
const OUTSIDE_SERVICE = /recaptcha|hcaptcha|turnstile|captcha\.|https:\/\//i;
const CAPTCHA_PACKAGE = /captcha|altcha/i;
const KEY_NAME = 'BOT_CHECK_HMAC_KEY';
const KEY_READER = 'packages/bot-check/src/config.ts';
// The test settings of @prb/testing name the key too. The path is exact. No app can use this file
// in production: no app has @prb/testing in its dependencies (checked below).
const KEY_TEST_ENV = 'packages/testing/src/account-env.ts';

describe('the bot-check source', () => {
  it('TC-R1-06-41 (b) no outside CAPTCHA service, and only the bot-check package reads BOT_CHECK_HMAC_KEY', () => {
    const files = SCANNED.flatMap((dir) => filesOf(`${dir}/src`));
    expect(
      files.filter((file) => file.startsWith('packages/bot-check/src/')).length,
    ).toBeGreaterThan(0);
    const outside = files.filter((file) => OUTSIDE_SERVICE.test(text(file)));
    expect(outside).toEqual([]);

    for (const dir of SCANNED) {
      const pkg = JSON.parse(text(`${dir}/package.json`)) as Record<
        string,
        Record<string, string> | undefined
      >;
      for (const field of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ]) {
        const names = Object.keys(pkg[field] ?? {});
        expect(
          names.filter((name) => CAPTCHA_PACKAGE.test(name)),
          `${dir} ${field}`,
        ).toEqual([]);
      }
    }

    // This test file names the key too: the scan skips the test files.
    const sources: string[] = [];
    for (const group of ['apps', 'packages']) {
      for (const name of readdirSync(join(repoRoot, group))) {
        if (!existsSync(join(repoRoot, group, name, 'src'))) continue;
        sources.push(
          ...filesOf(`${group}/${name}/src`).filter((file) => !file.endsWith('.test.ts')),
        );
      }
    }
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.filter((file) => text(file).includes(KEY_NAME)).sort()).toEqual(
      [KEY_READER, KEY_TEST_ENV].sort(),
    );
    for (const name of readdirSync(join(repoRoot, 'apps'))) {
      if (!existsSync(join(repoRoot, 'apps', name, 'package.json'))) continue;
      const pkg = JSON.parse(text(`apps/${name}/package.json`)) as Record<
        string,
        Record<string, string> | undefined
      >;
      for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        expect(Object.keys(pkg[field] ?? {}), `apps/${name} ${field}`).not.toContain(
          '@prb/testing',
        );
      }
    }
  });

  it('TC-R1-06-41 (b) (checks) the patterns find each kind of problem', () => {
    for (const sample of [
      "import 'https://www.google.com/recaptcha/api.js';",
      'const h = HCaptcha;',
      'challenges.cloudflare.com/turnstile/v0',
      'window.captcha.render()',
      'fetch("HTTPS://example.test")',
    ]) {
      expect(OUTSIDE_SERVICE.test(sample), sample).toBe(true);
    }
    expect(OUTSIDE_SERVICE.test('const botCheck = solveChallenge(challenge);')).toBe(false);
    for (const name of ['altcha', 'react-google-recaptcha', '@hcaptcha/react-hcaptcha']) {
      expect(CAPTCHA_PACKAGE.test(name), name).toBe(true);
    }
    expect(CAPTCHA_PACKAGE.test('@prb/bot-check')).toBe(false);
  });
});
