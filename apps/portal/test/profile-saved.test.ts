import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { savedKey } from '../components/profile/messages.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const url = new URL(`../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');

describe('the status text after a save (?saved=)', () => {
  it('TC-R1-12-67 (saved) each saved value gives the key of its status text', () => {
    expect(savedKey('personal')).toBe('profile.saved.personal');
    expect(savedKey('address')).toBe('profile.saved.address');
    expect(savedKey('education')).toBe('profile.saved.education');
    expect(savedKey('languages')).toBe('profile.saved.languages');
    expect(savedKey('aadhaar')).toBe('profile.saved.aadhaar');
    expect(savedKey(undefined)).toBeUndefined();
  });

  it('TC-R1-12-71 (removed) the removal of the Aadhaar number has its own status text', () => {
    expect(savedKey('aadhaarRemoved')).toBe('profile.saved.aadhaarRemoved');
    expect(en['profile.saved.aadhaarRemoved']).toBe('Aadhaar number removed.');
    expect(bn['profile.saved.aadhaarRemoved']).toBeTruthy();
    expect(bn['profile.saved.aadhaarRemoved']).not.toBe(bn['profile.saved.aadhaar']);
  });

  it('TC-R1-12-67 (saved) a value that is not a saved value gives no key', () => {
    for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'other', '']) {
      expect(savedKey(value)).toBeUndefined();
    }
  });
});
