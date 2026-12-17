// The digest of the checklist values that the preview showed (R1-16 owner decision OQ6): the
// portal sends it with the submit, the server makes it again from the profile and the draft; a
// difference gives 409 profile_changed (TC-R1-16-36).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CHECKLIST_DIGEST_PATTERN,
  checklistCanonicalOf,
  checklistDigestOf,
  sha256Hex,
} from '../src/form.js';
import type { ChecklistItem } from '../src/view-types.js';
import { draftProfileOf } from './support/drives.js';

function nodeSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The 7 boxes of wbp_cons_2024 (D4). */
const ITEMS: ChecklistItem[] = [
  { id: 'name', kind: 'name', fieldId: null },
  { id: 'birth_date', kind: 'field', fieldId: 'birth_date' },
  { id: 'gender', kind: 'field', fieldId: 'gender' },
  { id: 'category', kind: 'field', fieldId: 'category' },
  { id: 'domicile_state', kind: 'field', fieldId: 'domicile_state' },
  { id: 'photo', kind: 'photo', fieldId: null },
  { id: 'signature', kind: 'signature', fieldId: null },
];

const VALUES = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  service_years: 3,
  ews: false,
};

const PROFILE = draftProfileOf();

const D4 = {
  checklist: ITEMS,
  values: VALUES,
  applicant: { name: 'ANANYA MONDAL' },
  profile: PROFILE,
};

describe('the digest of the checklist', () => {
  it('TC-R1-16-36 (unit) sha256Hex is SHA-256 of the UTF-8 text', () => {
    const texts = [
      '',
      'abc',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(63),
      'a'.repeat(64),
      'a'.repeat(65),
      'a'.repeat(1000),
      'কলকাতা',
      '\u{1F600}ড়‍',
      JSON.stringify(D4),
    ];
    for (const text of texts) expect(sha256Hex(text), text.slice(0, 10)).toBe(nodeSha256(text));
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('TC-R1-16-36 (unit) the canonical form: the box IDs and their values in order', () => {
    expect(checklistCanonicalOf(D4)).toBe(
      '[["name","ANANYA MONDAL"],["birth_date","1995-06-15"],["gender","M"],["category","G"],["domicile_state","36"],["photo",null],["signature",null]]',
    );
    expect(checklistDigestOf(D4)).toBe(nodeSha256(checklistCanonicalOf(D4)));
    expect(checklistDigestOf(D4)).toMatch(CHECKLIST_DIGEST_PATTERN);
    // A post box has the value of its field; a field with no value is null; a number and a
    // boolean stay JSON values.
    const post: ChecklistItem[] = [
      { id: 'post', kind: 'post', fieldId: 'post_option' },
      { id: 'service_years', kind: 'field', fieldId: 'service_years' },
      { id: 'ews', kind: 'field', fieldId: 'ews' },
      { id: 'hs_year', kind: 'field', fieldId: 'hs_year' },
    ];
    expect(
      checklistCanonicalOf({
        checklist: post,
        values: { ...VALUES, post_option: 'UB' },
        applicant: { name: 'X' },
        profile: PROFILE,
      }),
    ).toBe('[["post","UB"],["service_years",3],["ews",false],["hs_year",null]]');
    // A value that is not an own key (a key of Object.prototype) is null.
    expect(
      checklistCanonicalOf({
        checklist: [{ id: 'f', kind: 'field', fieldId: 'toString' }],
        values: {},
        applicant: { name: 'X' },
        profile: PROFILE,
      }),
    ).toBe('[["f",null]]');
  });

  it('TC-R1-16-36 (unit) a change of a shown value changes the digest; other values do not', () => {
    const digest = checklistDigestOf(D4);
    expect(checklistDigestOf({ ...D4, applicant: { name: 'ANANYA MONDAL DAS' } })).not.toBe(digest);
    expect(checklistDigestOf({ ...D4, values: { ...VALUES, category: 'OBC' } })).not.toBe(digest);
    expect(checklistDigestOf({ ...D4, checklist: ITEMS.slice(1) })).not.toBe(digest);
    expect(checklistDigestOf({ ...D4, checklist: [...ITEMS].reverse() })).not.toBe(digest);
    // A value that no box shows, and the other names of the applicant: the same digest.
    expect(checklistDigestOf({ ...D4, values: { ...VALUES, service_years: 9 } })).toBe(digest);
    expect(
      checklistDigestOf({
        ...D4,
        applicant: { name: 'ANANYA MONDAL', fatherName: 'SUBHAS MONDAL' },
      } as typeof D4),
    ).toBe(digest);
    // The digest holds no value as text.
    expect(digest).not.toContain('ANANYA');
  });
});
