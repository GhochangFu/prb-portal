import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addressSavedAs, errorKey, savedKey } from '../components/profile/messages.js';
import { savedAnchorOf } from '../components/profile/savedAnchor.js';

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

  it('TC-R1-93-35 an address save that set the category UR has its own status text', () => {
    expect(savedKey('addressCategoryUr')).toBe('profile.saved.addressCategoryUr');
    expect(savedAnchorOf('profile.saved.addressCategoryUr')).toBe('address');
    expect(en['profile.saved.addressCategoryUr']).toBe(
      'Address saved. Your permanent address is outside West Bengal, so your category is now Unreserved (UR).',
    );
    expect(bn['profile.saved.addressCategoryUr']).toBeTruthy();
    expect(en['profile.error.category.other_state_ur_only']).toBe(
      'Your permanent address is outside West Bengal. Your category must be Unreserved (UR).',
    );
    expect(bn['profile.error.category.other_state_ur_only']).toBeTruthy();
    expect(en['profile.hint.categoryOtherState']).toBeTruthy();
    expect(bn['profile.hint.categoryOtherState']).toBeTruthy();
    expect(errorKey('personal', 'category', 'other_state_ur_only')).toBe(
      'profile.error.category.other_state_ur_only',
    );
  });

  it('TC-R1-93-36 addressSavedAs: another state with a category that is not UR gives addressCategoryUr', () => {
    expect(addressSavedAs('IN-AS', 'SC')).toBe('addressCategoryUr');
    expect(addressSavedAs('IN-AS', 'EWS')).toBe('addressCategoryUr');
    expect(addressSavedAs('IN-AS', 'UR')).toBe('address');
    expect(addressSavedAs('IN-AS', null)).toBe('address');
    expect(addressSavedAs('IN-WB', 'SC')).toBe('address');
  });

  it('TC-R1-12-67 (saved) a value that is not a saved value gives no key', () => {
    for (const value of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'other', '']) {
      expect(savedKey(value)).toBeUndefined();
    }
  });
});
