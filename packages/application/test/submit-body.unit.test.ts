import { describe, expect, it } from 'vitest';
import { parseSubmitBody } from '../src/submit-body.js';

const CHECKLIST = [
  'name',
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'photo',
  'signature',
];
/** A digest of the checklist values (64 lower-case hex digits). */
const DIGEST = '0123456789abcdef'.repeat(4);
/** B0 of the test-case file. */
const B0 = {
  version: 4,
  checklist: CHECKLIST,
  declaration: true,
  place: 'Kolkata',
  checklistDigest: DIGEST,
};

/** B0 without the key. */
function without(key: keyof typeof B0): Record<string, unknown> {
  return Object.fromEntries(Object.entries(B0).filter(([name]) => name !== key));
}

describe('parseSubmitBody', () => {
  it('TC-R1-16-21 the body of a submit', () => {
    expect(parseSubmitBody(B0)).toStrictEqual({
      version: 4,
      checklist: CHECKLIST,
      declaration: true,
      place: 'Kolkata',
      language: 'en',
      checklistDigest: DIGEST,
    });
    for (const extra of [
      { name: 'X' },
      { values: { service_years: 9 } },
      { applicationNo: 'WC999999' },
      { candidateId: 'c1' },
      { profileVersion: 7 },
    ]) {
      expect(parseSubmitBody({ ...B0, ...extra }), Object.keys(extra)[0]).toBeNull();
    }
    expect(parseSubmitBody(without('version'))).toBeNull();
    for (const version of [0, 1.5, '4', 2_147_483_648, -1]) {
      expect(parseSubmitBody({ ...B0, version }), String(version)).toBeNull();
    }
    expect(parseSubmitBody({ ...B0, version: 2_147_483_647 })?.version).toBe(2_147_483_647);
    expect(parseSubmitBody(null)).toBeNull();
    expect(parseSubmitBody([B0])).toBeNull();
    expect(parseSubmitBody('B0')).toBeNull();
    expect(parseSubmitBody({ version: 1, checklistDigest: DIGEST })).toStrictEqual({
      version: 1,
      checklist: [],
      declaration: false,
      place: undefined,
      language: 'en',
      checklistDigest: DIGEST,
    });
    const getter = { ...B0 };
    Object.defineProperty(getter, 'place', { get: () => 'Kolkata', enumerable: true });
    expect(parseSubmitBody(getter)).toBeNull();
  });

  it('TC-R1-16-36 the digest of the checklist values is required', () => {
    expect(parseSubmitBody(without('checklistDigest'))).toBeNull();
    expect(parseSubmitBody({ version: 1 })).toBeNull();
    for (const checklistDigest of [
      '',
      DIGEST.toUpperCase(),
      DIGEST.slice(1),
      `${DIGEST}0`,
      `${DIGEST.slice(1)}g`,
      7,
      null,
      [DIGEST],
    ]) {
      expect(parseSubmitBody({ ...B0, checklistDigest }), String(checklistDigest)).toBeNull();
    }
    expect(parseSubmitBody({ ...B0, checklistDigest: 'f'.repeat(64) })?.checklistDigest).toBe(
      'f'.repeat(64),
    );
  });

  it('TC-R1-16-26 the checklist of the body', () => {
    expect(parseSubmitBody({ ...B0, checklist: ['gender', 'gender'] })?.checklist).toEqual([
      'gender',
    ]);
    expect(parseSubmitBody({ ...B0, checklist: ['photo', 'name', 'photo'] })?.checklist).toEqual([
      'photo',
      'name',
    ]);
    expect(parseSubmitBody({ ...B0, checklist: [] })?.checklist).toEqual([]);
    expect(parseSubmitBody(without('checklist'))?.checklist).toEqual([]);
    expect(parseSubmitBody({ ...B0, checklist: ['xyz'] })?.checklist).toEqual(['xyz']);
    for (const checklist of [
      'gender',
      [7],
      ['Gender'],
      ['1a'],
      [''],
      ['a'.repeat(65)],
      Array.from({ length: 65 }, (_, index) => `f${String(index)}`),
      { 0: 'gender' },
      null,
    ]) {
      expect(parseSubmitBody({ ...B0, checklist }), JSON.stringify(checklist)).toBeNull();
    }
    const sixtyFour = Array.from({ length: 64 }, (_, index) => `f${String(index)}`);
    expect(parseSubmitBody({ ...B0, checklist: sixtyFour })?.checklist).toEqual(sixtyFour);
    expect(parseSubmitBody({ ...B0, checklist: ['a'.repeat(64)] })?.checklist).toHaveLength(1);
  });

  it('TC-R1-16-27 the declaration of the body', () => {
    expect(parseSubmitBody({ ...B0, declaration: false })?.declaration).toBe(false);
    expect(parseSubmitBody(without('declaration'))?.declaration).toBe(false);
    expect(parseSubmitBody({ ...B0, declaration: 'true' })).toBeNull();
    expect(parseSubmitBody({ ...B0, declaration: 1 })).toBeNull();
    expect(parseSubmitBody({ ...B0, declaration: null })).toBeNull();
  });

  it('TC-R1-16-28 the place and the language of the body', () => {
    expect(parseSubmitBody({ ...B0, place: 7 })).toBeNull();
    expect(parseSubmitBody({ ...B0, place: null })).toBeNull();
    // The body check keeps the text; parsePlace checks it.
    expect(parseSubmitBody({ ...B0, place: '   ' })?.place).toBe('   ');
    expect(parseSubmitBody(without('place'))?.place).toBeUndefined();
    expect(parseSubmitBody({ ...B0, language: 'hi' })).toBeNull();
    expect(parseSubmitBody({ ...B0, language: 'bn' })?.language).toBe('bn');
    expect(parseSubmitBody({ ...B0, language: 'en' })?.language).toBe('en');
  });
});
