import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadDocumentsConfig } from '../src/config.js';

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
        join(ROOT, 'packages/db/migrations/drive/0013_application_document.sql'),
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
});
