// R1-93 (owner answers Q7 b and Q9 b, 2026-12-22): the personal form asks the state of permanent
// residence and its confirmation first; after the save the state is locked. The status text after
// an address save reads the category of the server answer.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressSavedAs, errorKey } from '../components/profile/messages.js';
import { personalBodyOf } from '../components/profile/personalBody.js';
import { saveSection } from '../lib/candidate-api.client.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const url = new URL(`../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const FIELDS = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'UR',
  maritalStatus: 'unmarried',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('R1-93 the state of permanent residence in the portal', () => {
  it('TC-R1-93-88 personalBodyOf sends the 2 state keys only when the form has the state field', () => {
    const none = personalBodyOf(form(FIELDS), 0);
    expect(Object.keys(none)).not.toContain('permanentStateCode');
    expect(Object.keys(none)).not.toContain('confirmPermanentStateCode');
    const withState = personalBodyOf(
      form({ ...FIELDS, permanentStateCode: 'IN-AS', confirmPermanentStateCode: 'IN-AS' }),
      0,
    );
    expect(withState).toMatchObject({
      permanentStateCode: 'IN-AS',
      confirmPermanentStateCode: 'IN-AS',
    });
    const empty = personalBodyOf(
      form({ ...FIELDS, permanentStateCode: '', confirmPermanentStateCode: '' }),
      0,
    );
    expect(empty).toMatchObject({ permanentStateCode: null, confirmPermanentStateCode: null });
  });

  it('TC-R1-93-89 the texts of the state of residence exist in English and Bengali', () => {
    const keys = [
      'profile.field.permanentState',
      'profile.notice.stateWarning',
      'profile.hint.stateLocked',
      'profile.error.permanentStateCode.required',
      'profile.error.permanentStateCode.master_unknown',
      'profile.error.permanentStateCode.master_inactive',
      'profile.error.permanentStateCode.state_locked',
      'profile.error.stateCode.state_locked',
    ];
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect(bn[key], key).toBeTruthy();
    }
    expect(en['profile.notice.stateWarning']).toMatch(/cannot change/);
    expect(errorKey('personal', 'permanentStateCode', 'state_locked')).toBe(
      'profile.error.permanentStateCode.state_locked',
    );
    expect(errorKey('address', 'permanent.stateCode', 'state_locked')).toBe(
      'profile.error.stateCode.state_locked',
    );
  });

  it('TC-R1-93-90 addressSavedAs reads the category of the server answer', () => {
    expect(addressSavedAs('SC', 'UR')).toBe('addressCategoryUr');
    expect(addressSavedAs('EWS', 'UR')).toBe('addressCategoryUr');
    expect(addressSavedAs('UR', 'UR')).toBe('address');
    expect(addressSavedAs(null, 'UR')).toBe('address');
    expect(addressSavedAs('SC', 'SC')).toBe('address');
    expect(addressSavedAs('SC', undefined)).toBe('address');
  });

  it('TC-R1-93-91 saveSection gives the category of the answer and no other value', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            version: 2,
            personal: { name: 'ANANYA MONDAL', category: 'UR', fatherName: 'SUBRATA MONDAL' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    await expect(saveSection('address', {})).resolves.toStrictEqual({
      status: 'saved',
      category: 'UR',
    });
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('not json', { status: 200 })));
    await expect(saveSection('address', {})).resolves.toStrictEqual({ status: 'saved' });
  });
});
