// The result of the virus scan (R1-173): the tag of AWS GuardDuty as 1 word, and the setting
// FILES_SCAN. Only the exact value NO_THREATS_FOUND is clean.
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import {
  createFileStore,
  loadFilesConfig,
  loadFilesScan,
  SCAN_TAG_KEY,
  scanResultOf,
} from '../src/index.js';
import { F1, sha } from '../src/test-support/index.js';

const tag = (Value?: string) => ({ Key: SCAN_TAG_KEY, ...(Value === undefined ? {} : { Value }) });

describe('scanResultOf', () => {
  it('TC-R1-173-01 each value of AWS gives its word', () => {
    expect(SCAN_TAG_KEY).toBe('GuardDutyMalwareScanStatus');
    const words = [
      ['NO_THREATS_FOUND', 'clean'],
      ['THREATS_FOUND', 'threat'],
      ['UNSUPPORTED', 'unsupported'],
      ['ACCESS_DENIED', 'access_denied'],
      ['FAILED', 'failed'],
    ] as const;
    for (const [value, word] of words) {
      expect(scanResultOf([{ Key: 'team', Value: 'x' }, tag(value)]), value).toBe(word);
    }
  });

  it('TC-R1-173-02 no tag with the key is pending', () => {
    for (const tags of [
      undefined,
      [],
      [{ Key: 'team', Value: 'NO_THREATS_FOUND' }],
      [{ Key: 'guarddutymalwarescanstatus', Value: 'NO_THREATS_FOUND' }],
      [{ Key: `${SCAN_TAG_KEY} `, Value: 'NO_THREATS_FOUND' }],
      [{ Value: 'NO_THREATS_FOUND' }],
    ]) {
      expect(scanResultOf(tags), JSON.stringify(tags)).toBe('pending');
    }
  });

  it('TC-R1-173-03 another value, or 2 tags with the key, is unknown and never clean', () => {
    for (const tags of [
      [tag('no_threats_found')],
      [tag('NO_THREATS_FOUND ')],
      [tag('')],
      [tag()],
      [tag('A_NEW_VALUE')],
      [tag('constructor')],
      [tag('NO_THREATS_FOUND'), tag('NO_THREATS_FOUND')],
      [tag('NO_THREATS_FOUND'), tag('THREATS_FOUND')],
    ]) {
      expect(scanResultOf(tags), JSON.stringify(tags)).toBe('unknown');
    }
  });
});

describe('loadFilesScan', () => {
  const ENVIRONMENTS = ['development', 'test', 'production', 'staging', undefined];

  it('TC-R1-173-07 off and required are the 2 values in each environment', () => {
    for (const NODE_ENV of ENVIRONMENTS) {
      for (const value of ['off', 'required'] as const) {
        expect(loadFilesScan({ NODE_ENV, FILES_SCAN: value })).toBe(value);
      }
    }
  });

  it('TC-R1-173-07 a missing or empty value is off only in development and test', () => {
    for (const NODE_ENV of ENVIRONMENTS) {
      for (const env of [{ NODE_ENV }, { NODE_ENV, FILES_SCAN: '' }] as NodeJS.ProcessEnv[]) {
        if (NODE_ENV === 'development' || NODE_ENV === 'test') {
          expect(loadFilesScan(env)).toBe('off');
        } else {
          expect(() => loadFilesScan(env), String(NODE_ENV)).toThrow(
            new ConfigError(['FILES_SCAN']),
          );
        }
      }
    }
  });

  it('TC-R1-173-07 a wrong value names the setting and not the value', () => {
    for (const value of ['OFF', 'on', 'true', ' required', 'Required']) {
      let caught: unknown;
      try {
        loadFilesScan({ NODE_ENV: 'test', FILES_SCAN: value });
      } catch (error) {
        caught = error;
      }
      expect(caught, value).toBeInstanceOf(ConfigError);
      expect((caught as ConfigError).message).toContain('FILES_SCAN');
      expect((caught as ConfigError).message).not.toContain(value);
    }
  });
});

describe('the links and the scan', () => {
  const store = () =>
    createFileStore(
      loadFilesConfig({
        NODE_ENV: 'test',
        FILES_S3_BUCKET: 'prb-files',
        FILES_S3_PUBLIC_ENDPOINT: 'https://files.prb.example.test',
        FILES_S3_REGION: 'ap-south-1',
        FILES_S3_ACCESS_KEY_ID: 'fake-id',
        FILES_S3_SECRET_ACCESS_KEY: 'fake-secret',
      }),
      { now: () => new Date('2027-01-02T10:00:00.000Z') },
    );

  it('TC-R1-173-06 (unit) the version ID is in the link only when it is given', async () => {
    const s = store();
    const plain = await s.presignGet('files/t_drive/abc', { contentType: 'image/jpeg' });
    expect(new URL(plain.url).searchParams.has('versionId')).toBe(false);
    const bound = await s.presignGet('files/t_drive/abc', {
      contentType: 'image/jpeg',
      versionId: 'v-1',
    });
    expect(new URL(bound.url).searchParams.get('versionId')).toBe('v-1');
    s.close();
  });

  it('TC-R1-173-25 (unit) the upload link has no tag and does not sign one', async () => {
    const s = store();
    const { url, headers } = await s.presignPut({
      key: 'files/t_drive/abc',
      contentType: 'image/jpeg',
      sizeBytes: F1.length,
      sha256: sha(F1),
    });
    expect(url.toLowerCase()).not.toContain('tagging');
    expect(JSON.stringify(headers).toLowerCase()).not.toContain('tagging');
    s.close();
  });
});
