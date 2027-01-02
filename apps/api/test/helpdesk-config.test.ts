// The admin group reads the Aadhaar key ring to decrypt the number for the helpdesk (R1-25). The
// 2 settings are required there; a bad setting gives 1 ConfigError that names the setting, never
// a value.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { AadhaarKeyRing } from '@prb/profile';
import { accountTestEnv, adminTestEnv, notifyTestEnv, staffTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

const BASE = {
  NODE_ENV: 'test',
  API_GROUP: 'admin',
  PORT: '3000',
  CENTRAL_DATABASE_URL: 'postgres://prb_admin@localhost:5432/prb_central',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'info',
};

function failure(load: () => unknown): ConfigError {
  let error: unknown;
  try {
    load();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  return error as ConfigError;
}

function filesUnder(dir: URL): string[] {
  const names = readdirSync(dir, { withFileTypes: true });
  return names.flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(new URL(`${entry.name}/`, dir))
      : [new URL(entry.name, dir).pathname],
  );
}

describe('TC-R1-25-66 the admin group needs the Aadhaar key ring', () => {
  it('TC-R1-25-66 (a) the admin group gives helpdesk.aadhaarKeys and shows no key text', () => {
    const env = { ...BASE, ...adminTestEnv() };
    const config = loadApiConfig(env);
    expect(config.helpdesk?.aadhaarKeys).toBeInstanceOf(AadhaarKeyRing);
    expect(config.helpdesk?.aadhaarKeys.activeKeyId).toBe('k1');
    const keyText = env.AADHAAR_ENC_KEYS.split(':')[1] ?? '';
    expect(keyText.length).toBeGreaterThan(30);
    expect(JSON.stringify(config)).not.toContain(keyText);
  });

  it('TC-R1-173-08 production needs FILES_SCAN in the admin group, and only there', () => {
    const { FILES_SCAN, ...rest } = adminTestEnv();
    expect(FILES_SCAN).toBe('off');
    const production = { ...BASE, NODE_ENV: 'production', TRUST_PROXY_HOPS: '1' };
    for (const env of [rest, { ...rest, FILES_SCAN: '' }, { ...rest, FILES_SCAN: 'yes' }]) {
      const error = failure(() => loadApiConfig({ ...production, ...env }));
      expect(error.variables).toEqual(['FILES_SCAN']);
      expect(error.message).not.toContain('yes');
    }
    for (const value of ['off', 'required']) {
      const config = loadApiConfig({ ...production, ...rest, FILES_SCAN: value });
      expect(config.helpdesk?.filesScan).toBe(value);
    }
    expect(loadApiConfig({ ...BASE, ...rest }).helpdesk?.filesScan).toBe('off');
    // The candidate group does not read the setting.
    const candidate = {
      ...production,
      API_GROUP: 'candidate',
      CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
      ...accountTestEnv(),
      ...notifyTestEnv(),
    };
    for (const env of [candidate, { ...candidate, FILES_SCAN: 'yes' }]) {
      let names: readonly string[] = [];
      try {
        loadApiConfig(env);
      } catch (error) {
        names = (error as ConfigError).variables;
      }
      expect(names).not.toContain('FILES_SCAN');
    }
  });

  it('TC-R1-25-66 (b) no AADHAAR_ENC_KEYS gives a ConfigError that names it only', () => {
    const rest = Object.fromEntries(
      Object.entries(adminTestEnv()).filter(([name]) => name !== 'AADHAAR_ENC_KEYS'),
    );
    const error = failure(() => loadApiConfig({ ...BASE, ...rest }));
    expect(error.variables).toEqual(['AADHAAR_ENC_KEYS']);
    expect(error.message).not.toMatch(/k1:/);
  });

  it('TC-R1-25-66 (c) a key of 31 bytes gives a ConfigError that names AADHAAR_ENC_KEYS', () => {
    const short = randomBytes(31).toString('base64');
    const error = failure(() =>
      loadApiConfig({
        ...BASE,
        ...staffTestEnv(),
        AADHAAR_ENC_KEYS: `k1:${short}`,
        AADHAAR_ENC_ACTIVE_KEY_ID: 'k1',
      }),
    );
    expect(error.variables).toContain('AADHAAR_ENC_KEYS');
    expect(error.message).not.toContain(short);
  });

  it('TC-R1-25-66 (c) .env.example has no line that starts with AADHAAR_', () => {
    const text = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    expect(text.split('\n').filter((line) => line.startsWith('AADHAAR_'))).toEqual([]);
  });

  it('TC-R1-25-66 (c) no file of the helpdesk module has the text encryptAadhaar', () => {
    for (const file of filesUnder(new URL('../src/helpdesk/', import.meta.url))) {
      expect(readFileSync(file, 'utf8'), file).not.toContain('encryptAadhaar');
    }
  });
});
