import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadDocumentsConfig } from '../src/config.js';
import { K1 } from '../src/test-support/legacy-seed.js';

const CHECKSUM_KEY = 'APPLICATION_PDF_CHECKSUM_KEY';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function configError(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadDocumentsConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('no error');
}

describe('loadDocumentsConfig', () => {
  it('TC-R1-17-61 the settings of the renderer', () => {
    expect(loadDocumentsConfig({})).toEqual({ chromiumPath: undefined, renderTimeoutMs: 30000 });
    expect(loadDocumentsConfig({ PDF_RENDER_TIMEOUT_MS: '' }).renderTimeoutMs).toBe(30000);
    expect(loadDocumentsConfig({ PDF_RENDER_TIMEOUT_MS: '1000' }).renderTimeoutMs).toBe(1000);
    expect(loadDocumentsConfig({ PDF_RENDER_TIMEOUT_MS: '120000' }).renderTimeoutMs).toBe(120000);
    for (const value of ['999', '120001', 'abc', '1.5', '-1000', ' 1000']) {
      const error = configError({ PDF_RENDER_TIMEOUT_MS: value });
      expect(error.variables).toEqual(['PDF_RENDER_TIMEOUT_MS']);
      expect(error.message).not.toContain(value.trim());
    }

    expect(loadDocumentsConfig({ PDF_CHROMIUM_PATH: '' }).chromiumPath).toBeUndefined();
    expect(loadDocumentsConfig({ PDF_CHROMIUM_PATH: '/usr/bin/chromium' }).chromiumPath).toBe(
      '/usr/bin/chromium',
    );
    expect(
      loadDocumentsConfig({ PDF_CHROMIUM_PATH: `/${'a'.repeat(254)}` }).chromiumPath,
    ).toHaveLength(255);
    for (const value of ['chromium', `/${'a'.repeat(255)}`]) {
      const error = configError({ PDF_CHROMIUM_PATH: value });
      expect(error.variables).toEqual(['PDF_CHROMIUM_PATH']);
      expect(error.message).not.toContain(value);
    }
    expect(
      configError({ PDF_CHROMIUM_PATH: 'x', PDF_RENDER_TIMEOUT_MS: 'x' }).variables.sort(),
    ).toEqual(['PDF_CHROMIUM_PATH', 'PDF_RENDER_TIMEOUT_MS']);
  });

  it('TC-R1-17-61 no secret, URL or host name in the library and the migration', () => {
    const library = join(ROOT, 'packages/documents/src/library');
    const texts = [
      ...readdirSync(library).map((name) => readFileSync(join(library, name), 'utf8')),
      readFileSync(
        join(ROOT, 'packages/db/migrations/drive/0015_application_document.sql'),
        'utf8',
      ),
    ];
    for (const text of texts) {
      expect(text).not.toMatch(/http/i);
      expect(text).not.toMatch(/password/i);
      expect(text).not.toMatch(/secret/i);
      expect(text).not.toMatch(/[a-z0-9-]+\.(com|in|org|net)\b/);
    }
  });

  it('TC-R1-76-15 the checksum key is optional and has a length of 32 to 256', () => {
    // A key that starts with fake- loads only in development and test (R1-35).
    expect(loadDocumentsConfig({}).checksumKey).toBeUndefined();
    expect(loadDocumentsConfig({ APPLICATION_PDF_CHECKSUM_KEY: '' }).checksumKey).toBeUndefined();
    const key32 = `fake-${'a'.repeat(27)}`;
    const key256 = `fake-${'b'.repeat(251)}`;
    expect(key32).toHaveLength(32);
    expect(key256).toHaveLength(256);
    expect(
      loadDocumentsConfig({ NODE_ENV: 'test', APPLICATION_PDF_CHECKSUM_KEY: key32 }).checksumKey,
    ).toBe(key32);
    expect(
      loadDocumentsConfig({ NODE_ENV: 'test', APPLICATION_PDF_CHECKSUM_KEY: key256 }).checksumKey,
    ).toBe(key256);

    const key31 = 'fake-secretvalue-mustnotshow-01';
    const key257 = `fake-secretvalue-mustnotshow-${'c'.repeat(228)}`;
    expect(key31).toHaveLength(31);
    expect(key257).toHaveLength(257);
    const errors = [key31, key257].map((value) =>
      configError({ APPLICATION_PDF_CHECKSUM_KEY: value }),
    );
    errors.push(configError({ APPLICATION_PDF_CHECKSUM_KEY: key31, PDF_RENDER_TIMEOUT_MS: 'abc' }));
    expect(errors[0]?.variables).toEqual(['APPLICATION_PDF_CHECKSUM_KEY']);
    expect(errors[1]?.variables).toEqual(['APPLICATION_PDF_CHECKSUM_KEY']);
    expect(errors[2]?.variables.sort()).toEqual([
      'APPLICATION_PDF_CHECKSUM_KEY',
      'PDF_RENDER_TIMEOUT_MS',
    ]);
    for (const error of errors) {
      for (const text of [error.message, String(error), error.stack ?? '', JSON.stringify(error)]) {
        expect(text).not.toContain('fake-secretvalue');
        expect(text).not.toContain('mustnotshow');
      }
    }
  });

  it('TC-R1-76-15 the config object does not show the key', () => {
    const config = loadDocumentsConfig({ NODE_ENV: 'test', APPLICATION_PDF_CHECKSUM_KEY: K1 });
    expect(config.checksumKey).toBe(K1);
    for (const text of [JSON.stringify(config), inspect(config), JSON.stringify({ ...config })]) {
      expect(text).not.toContain('fake-application-pdf');
    }
    expect(Object.keys(config)).toEqual(['chromiumPath', 'renderTimeoutMs']);
  });

  it('TC-R1-35-16 (documents) an example key is refused outside development and test', () => {
    const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    // The line is a comment in the file: the setting is optional.
    const mark = `# ${CHECKSUM_KEY}=`;
    const line = example.split('\n').find((text) => text.startsWith(mark)) ?? '';
    const value = line.slice(mark.length).trimEnd();
    const ownKey = randomBytes(32).toString('hex');
    expect(value.length).toBeGreaterThanOrEqual(32);
    for (const env of [{ NODE_ENV: 'production' }, {}, { NODE_ENV: '' }, { NODE_ENV: 'staging' }]) {
      const error = configError({ ...env, [CHECKSUM_KEY]: value });
      expect(error.variables).toEqual([CHECKSUM_KEY]);
      expect(error.message).not.toContain(value);
      const own = loadDocumentsConfig({ ...env, [CHECKSUM_KEY]: ownKey });
      expect(own.checksumKey).toBe(ownKey);
    }
    for (const NODE_ENV of ['development', 'test']) {
      const config = loadDocumentsConfig({ NODE_ENV, [CHECKSUM_KEY]: value });
      expect(config.checksumKey).toBe(value);
    }
  });

  it('TC-R1-76-16 a production worker refuses a key that starts with fake-', () => {
    const error = configError({ NODE_ENV: 'production', APPLICATION_PDF_CHECKSUM_KEY: K1 });
    expect(error.variables).toEqual(['APPLICATION_PDF_CHECKSUM_KEY']);
    expect(error.message).not.toContain('fake-application-pdf');
    expect(
      loadDocumentsConfig({ NODE_ENV: 'test', APPLICATION_PDF_CHECKSUM_KEY: K1 }).checksumKey,
    ).toBe(K1);
  });
});
