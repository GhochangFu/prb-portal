// The Aadhaar key ring (owner decision 2): the settings AADHAAR_ENC_KEYS and
// AADHAAR_ENC_ACTIVE_KEY_ID. A bad setting gives the ConfigError of @prb/config with the name of
// the setting and the rule, never a key.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadAadhaarKeyRing } from '../src/index.js';

const KEYS = 'AADHAAR_ENC_KEYS';
const ACTIVE = 'AADHAAR_ENC_ACTIVE_KEY_ID';

// Made at run time: no key is in the repository.
function newKey(bytes = 32): string {
  return randomBytes(bytes).toString('base64');
}

// Each part of 8 characters of each text.
function partsOf(texts: readonly string[]): string[] {
  const parts: string[] = [];
  for (const text of texts) {
    for (let start = 0; start + 8 <= text.length; start += 1)
      parts.push(text.slice(start, start + 8));
  }
  return parts;
}

function expectNoPart(text: string, secrets: readonly string[]): void {
  const found = partsOf(secrets).filter((part) => text.includes(part));
  expect(found).toEqual([]);
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('no error');
}

describe('the Aadhaar key ring', () => {
  it('TC-R1-12-02 refuses each bad key setting and names the setting and the rule', () => {
    const KEY1 = newKey();
    const KEY2 = newKey();
    const KEY31 = newKey(31);
    const KEY33 = newKey(33);
    const KEY32 = newKey();
    const good = { [KEYS]: `k1:${KEY1},k2:${KEY2}`, [ACTIVE]: 'k2' };
    const id16 = 'abcdefgh12345678';
    const id17 = `${id16}9`;

    // (f) exactly 32 bytes and (j) a key ID of 16 characters load.
    const f = loadAadhaarKeyRing({ ...good, [KEYS]: `k1:${KEY32},k2:${KEY2}` });
    expect(f.toJSON()).toEqual({ activeKeyId: 'k2', keyIds: ['k1', 'k2'] });
    const j = loadAadhaarKeyRing({ [KEYS]: `k1:${KEY1},${id16}:${KEY2}`, [ACTIVE]: id16 });
    expect(j.activeKeyId).toBe(id16);
    expect(j.keyIds).toEqual(['k1', id16]);
    expect(j.has(id16) && j.has('k1') && !j.has('k2')).toBe(true);

    const noKeys = { [ACTIVE]: 'k2' };
    const noActive = { [KEYS]: good[KEYS] };
    const cases: { name: string; env: Record<string, string>; setting: string; rule: string }[] = [
      { name: '(a)', env: noKeys, setting: KEYS, rule: 'required' },
      { name: '(b)', env: noActive, setting: ACTIVE, rule: 'required' },
      { name: '(c)', env: { ...good, [ACTIVE]: 'k3' }, setting: ACTIVE, rule: 'active_id_unknown' },
      {
        name: '(d)',
        env: { ...good, [KEYS]: `k1:${KEY31},k2:${KEY2}` },
        setting: KEYS,
        rule: 'key_length',
      },
      {
        name: '(e)',
        env: { ...good, [KEYS]: `k1:${KEY1},k2:${KEY33}` },
        setting: KEYS,
        rule: 'key_length',
      },
      {
        name: '(g)',
        env: { [KEYS]: `k1:${KEY1},k1:${KEY2}`, [ACTIVE]: 'k1' },
        setting: KEYS,
        rule: 'key_id_duplicate',
      },
      {
        name: '(h)',
        env: { ...good, [KEYS]: `K1:${KEY1},k2:${KEY2}` },
        setting: KEYS,
        rule: 'key_id_form',
      },
      {
        name: '(i)',
        env: { ...good, [KEYS]: `${id17}:${KEY1},k2:${KEY2}` },
        setting: KEYS,
        rule: 'key_id_form',
      },
      {
        name: '(k)',
        env: { ...good, [KEYS]: `k1:${KEY1.replaceAll(/[+/]/g, '*')}*,k2:${KEY2}` },
        setting: KEYS,
        rule: 'not_base64',
      },
      {
        name: '(k) not canonical: no padding',
        env: { ...good, [KEYS]: `k1:${KEY1.replaceAll('=', '')},k2:${KEY2}` },
        setting: KEYS,
        rule: 'not_base64',
      },
      { name: '(l)', env: { ...good, [KEYS]: '' }, setting: KEYS, rule: 'empty' },
      {
        name: 'an item without a key ID',
        env: { ...good, [KEYS]: `${KEY1},k2:${KEY2}` },
        setting: KEYS,
        rule: 'item_form',
      },
    ];
    for (const { name, env, setting, rule } of cases) {
      const error = thrown(() => loadAadhaarKeyRing(env));
      expect(error, name).toBeInstanceOf(ConfigError);
      if (!(error instanceof ConfigError)) continue;
      expect(error.variables, name).toEqual([setting]);
      expect(error.message, name).toContain(setting);
      expect(error.message, name).toContain(rule);
      expect(error.cause, name).toBeUndefined();
      const text =
        String(error) + error.message + inspect(error, { depth: 5 }) + JSON.stringify(error);
      expectNoPart(text, [KEY1, KEY2, KEY31, KEY33, KEY32]);
    }
  });

  it('TC-R1-12-02 a ring does not show its keys', () => {
    const raw1 = randomBytes(32);
    const raw2 = randomBytes(32);
    const ring = loadAadhaarKeyRing({
      [KEYS]: `k1:${raw1.toString('base64')},k2:${raw2.toString('base64')}`,
      [ACTIVE]: 'k2',
    });
    const text = JSON.stringify(ring) + inspect(ring, { depth: 5, showHidden: true });
    expect(text).toContain('k2');
    expectNoPart(text, [
      raw1.toString('base64'),
      raw2.toString('base64'),
      raw1.toString('hex'),
      raw2.toString('hex'),
    ]);
    expect(JSON.parse(JSON.stringify(ring))).toEqual({ activeKeyId: 'k2', keyIds: ['k1', 'k2'] });
  });
});
