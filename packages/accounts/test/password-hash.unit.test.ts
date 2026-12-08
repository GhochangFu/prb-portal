// The password hash: Argon2id of node:crypto (owner decision, design §16). No hash library.
import { argon2, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { testPassword } from '@prb/testing';
import { describe, expect, it, vi } from 'vitest';
import { hashPassword, needsRehash, verifyPassword } from '../src/index.js';
import type { Argon2Params } from '../src/index.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    argon2: vi.fn(real.argon2),
    timingSafeEqual: vi.fn(real.timingSafeEqual),
  };
});

const DEFAULTS: Argon2Params = { memoryKib: 19456, timeCost: 2, parallelism: 1 };
const HASH_PATTERN = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;
const HASH_LIBRARIES = ['argon2', '@node-rs/argon2', 'bcrypt', 'bcryptjs'];

// The lines of the importer packages/accounts in pnpm-lock.yaml.
function lockImporterLines(): string[] {
  const lines = readFileSync(new URL('../../../pnpm-lock.yaml', import.meta.url), 'utf8').split(
    '\n',
  );
  const start = lines.indexOf('  packages/accounts:');
  expect(start).toBeGreaterThan(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  return end < 0 ? rest : rest.slice(0, end);
}

describe('the password hash', () => {
  it('TC-R1-06-42 the hash is Argon2id of node:crypto with a new salt', async () => {
    const real = await vi.importActual<typeof import('node:crypto')>('node:crypto');
    expect(typeof real.argon2).toBe('function');

    const p1 = testPassword('candidate');
    const p2 = testPassword('candidate');
    const first = await hashPassword(p1, DEFAULTS);
    const second = await hashPassword(p1, DEFAULTS);
    expect(first).toMatch(HASH_PATTERN);
    expect(second).toMatch(HASH_PATTERN);
    expect(first).not.toBe(second);
    expect(first).not.toContain(p1);

    // The hash uses argon2 of node:crypto with the parameters.
    expect(vi.mocked(argon2)).toHaveBeenCalledWith(
      'argon2id',
      expect.objectContaining({
        message: p1,
        parallelism: 1,
        tagLength: 32,
        memory: 19456,
        passes: 2,
      }),
      expect.any(Function),
    );

    vi.mocked(timingSafeEqual).mockClear();
    expect(await verifyPassword(first, p1)).toBe(true);
    expect(vi.mocked(timingSafeEqual)).toHaveBeenCalledTimes(1);
    expect(await verifyPassword(first, p2)).toBe(false);
    expect(await verifyPassword(second, p1)).toBe(true);

    // No hash library is a dependency.
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as Record<string, Record<string, string> | undefined>;
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
    for (const name of HASH_LIBRARIES) expect(names).not.toContain(name);
    const importer = lockImporterLines();
    expect(importer.length).toBeGreaterThan(0);
    for (const line of importer) {
      const key = /^\s+'?([^':]+)'?:/.exec(line)?.[1];
      if (key !== undefined) expect(HASH_LIBRARIES).not.toContain(key);
    }

    // needsRehash
    const lowTime = await hashPassword(p1, { ...DEFAULTS, timeCost: 1 });
    expect(lowTime).toContain('$m=19456,t=1,p=1$');
    expect(needsRehash(lowTime, DEFAULTS)).toBe(true);
    expect(needsRehash(first, DEFAULTS)).toBe(false);
    expect(needsRehash(first, { ...DEFAULTS, memoryKib: 19457 })).toBe(true);
    expect(needsRehash(first, { ...DEFAULTS, parallelism: 2 })).toBe(true);
    expect(needsRehash(first, { ...DEFAULTS, memoryKib: 8192, timeCost: 1 })).toBe(false);
    expect(needsRehash('plain', DEFAULTS)).toBe(true);
    expect(await verifyPassword(lowTime, p1)).toBe(true);

    // A stored text that is not a full Argon2id text gives false and does not throw.
    const [, , , , salt = '', hash = ''] = first.split('$');
    const bad = [
      '$argon2id$v=19$m=19456,t=2,p=1$',
      '$argon2i$v=19$m=19456,t=2,p=1$AAAA$AAAA',
      'plain',
      '',
      // A salt of 4 bytes, m=1, a hash of 42 characters (pre-flight S7).
      `$argon2id$v=19$m=19456,t=2,p=1$AAAAAA$${hash}`,
      `$argon2id$v=19$m=1,t=2,p=1$${salt}$${hash}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${salt}$${hash.slice(0, 42)}`,
      // Other bounds: t=0, p=0, p=17, t=11, m over 1 GiB, version 16, a padded hash.
      `$argon2id$v=19$m=19456,t=0,p=1$${salt}$${hash}`,
      `$argon2id$v=19$m=19456,t=2,p=0$${salt}$${hash}`,
      `$argon2id$v=19$m=19456,t=2,p=17$${salt}$${hash}`,
      `$argon2id$v=19$m=19456,t=11,p=1$${salt}$${hash}`,
      `$argon2id$v=19$m=1048577,t=2,p=1$${salt}$${hash}`,
      `$argon2id$v=16$m=19456,t=2,p=1$${salt}$${hash}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${salt}$${hash}=`,
      `${first}\n`,
    ];
    vi.mocked(argon2).mockClear();
    for (const stored of bad) {
      await expect(verifyPassword(stored, p1)).resolves.toBe(false);
    }
    expect(vi.mocked(argon2)).not.toHaveBeenCalled();

    // node:crypto throws at once for a bad parameter: the promise rejects with a code only.
    const failure = await hashPassword(p1, { ...DEFAULTS, memoryKib: 1 }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('password_hash_failed');
    expect(String(failure)).not.toContain(p1);

    // The parameters of a new hash have the bounds of a stored text (m 8p to 1048576, t 1 to 10,
    // p 1 to 16): a hash that verifyPassword cannot read is never made. No argon2 call.
    vi.mocked(argon2).mockClear();
    for (const params of [
      { ...DEFAULTS, memoryKib: 1_048_577 },
      { ...DEFAULTS, memoryKib: 15, parallelism: 2 },
      { ...DEFAULTS, timeCost: 0 },
      { ...DEFAULTS, timeCost: 11 },
      { ...DEFAULTS, parallelism: 0 },
      { ...DEFAULTS, parallelism: 17 },
      { ...DEFAULTS, timeCost: 1.5 },
    ]) {
      const refused = await hashPassword(p1, params).catch((error: unknown) => error);
      expect(refused, JSON.stringify(params)).toBeInstanceOf(Error);
      expect((refused as Error).message).toBe('password_hash_failed');
      expect(String(refused)).not.toContain(p1);
    }
    expect(vi.mocked(argon2)).not.toHaveBeenCalled();
    // The bounds themselves are allowed.
    const edge = await hashPassword(p1, { memoryKib: 16, timeCost: 1, parallelism: 2 });
    expect(await verifyPassword(edge, p1)).toBe(true);
  });

  it('TC-R1-06-42 (argon2 error) an argon2 failure is wrapped as password_hash_failed', async () => {
    const p1 = testPassword('candidate');
    // The parameters are in the limits: the error comes from argon2 of node:crypto itself, (a) in
    // the callback and (b) thrown at once.
    const inner = new Error('argon2 failed');
    const fails: ((...args: Parameters<typeof argon2>) => void)[] = [
      (_algorithm, _parameters, callback) => {
        callback(inner, Buffer.alloc(0));
      },
      () => {
        throw inner;
      },
    ];
    for (const fail of fails) {
      vi.mocked(argon2).mockClear();
      vi.mocked(argon2).mockImplementationOnce(fail);
      const failure = await hashPassword(p1, DEFAULTS).catch((error: unknown) => error);
      expect(vi.mocked(argon2)).toHaveBeenCalledTimes(1);
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe('password_hash_failed');
      expect((failure as Error).cause).toBe(inner);
      expect(String(failure)).not.toContain(p1);
    }
    // The mock is used up: the next hash is real.
    expect(await verifyPassword(await hashPassword(p1, DEFAULTS), p1)).toBe(true);
  });
});
