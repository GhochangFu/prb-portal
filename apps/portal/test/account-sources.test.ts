// The source files of the account screens keep no OTP, password or token in a storage, a log
// line or a URL (brief of the lead agent; legacy problem 5).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appDir = fileURLToPath(new URL('..', import.meta.url));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}

const LIB_FILES = new Set([
  'pow.ts',
  'bot-check.client.ts',
  'otp-state.ts',
  'return-to.ts',
  'contact-request-view.ts',
]);
const APP_DIRS = new Set([
  'sign-up',
  'log-in',
  'log-out',
  'reset-password',
  'account',
  'contact-request',
]);

// The files of the account screens, as paths from apps/portal with '/'.
function accountSources(): string[] {
  const names = (paths: string[]) =>
    paths.map((path) => relative(appDir, path).split('\\').join('/'));
  const lib = names(walk(join(appDir, 'lib'))).filter((name) => {
    const base = name.slice('lib/'.length);
    return (base.startsWith('account-') && base.endsWith('.ts')) || LIB_FILES.has(base);
  });
  const components = names(walk(join(appDir, 'components/account')));
  const app = names(walk(join(appDir, 'app'))).filter((name) =>
    name
      .split('/')
      .slice(1, -1)
      .some((part) => APP_DIRS.has(part)),
  );
  return [...lib, ...components, ...app].sort();
}

// The texts are made from parts, so that a search of the repository does not find this file.
const FORBIDDEN = [
  ['local', 'Storage'],
  ['session', 'Storage'],
  ['document', '.cookie'],
  ['indexed', 'DB'],
  ['console', '.log'],
  ['console', '.info'],
  ['console', '.debug'],
].map((parts) => parts.join(''));

const URL_MAKERS = [
  ['URL', 'Search', 'Params'],
  ['router', '.push('],
  ['location', '.assign('],
  ['href', '='],
].map((parts) => parts.join(''));
const TEMPLATE_PATH = new RegExp(['`', '/'].join(''));
const SECRET_WORDS = new RegExp(
  `\\b(${[
    ['co', 'de'],
    ['pass', 'word'],
    ['verification', 'Token'],
    ['old', 'Token'],
    ['new', 'Token'],
    ['registration', 'Id'],
  ]
    .map((parts) => parts.join(''))
    .join('|')})\\b`,
);

describe('the sources of the account screens', () => {
  it('TC-R1-44-15 the account sources use no storage, no console and no secret in a URL', () => {
    const files = accountSources();
    expect(files.length).toBeGreaterThan(0);
    for (const name of [
      'lib/account-api.client.ts',
      'lib/account-api.server.ts',
      'lib/account-api.types.ts',
      'lib/pow.ts',
      'lib/bot-check.client.ts',
      'components/account/messages.ts',
      'components/account/ContactRequestFlow.tsx',
      'components/account/ContactRequestBanner.tsx',
      'lib/contact-request-view.ts',
      'app/contact-request/page.tsx',
      'app/bn/contact-request/page.tsx',
    ]) {
      expect(files).toContain(name);
    }

    for (const name of files) {
      const text = readFileSync(join(appDir, name), 'utf8');
      for (const word of FORBIDDEN) expect(text, `${name}: ${word}`).not.toContain(word);
      text.split('\n').forEach((line, index) => {
        const where = `${name}:${String(index + 1)}`;
        const makesUrl =
          URL_MAKERS.some((maker) => line.includes(maker)) || TEMPLATE_PATH.test(line);
        if (makesUrl) expect(line, where).not.toMatch(SECRET_WORDS);
      });
    }
  });
});
