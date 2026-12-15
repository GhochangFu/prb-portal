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
/** B0 of the test-case file. */
const B0 = { version: 4, checklist: CHECKLIST, declaration: true, place: 'Kolkata' };

describe('parseSubmitBody', () => {
  it('TC-R1-16-21 the body of a submit', () => {
    expect(parseSubmitBody(B0)).toStrictEqual({
      version: 4,
      checklist: CHECKLIST,
      declaration: true,
      place: 'Kolkata',
      language: 'en',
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
    const { version: _version, ...noVersion } = B0;
    expect(parseSubmitBody(noVersion)).toBeNull();
    for (const version of [0, 1.5, '4', 2_147_483_648, -1]) {
      expect(parseSubmitBody({ ...B0, version }), String(version)).toBeNull();
    }
    expect(parseSubmitBody({ ...B0, version: 2_147_483_647 })?.version).toBe(2_147_483_647);
    expect(parseSubmitBody(null)).toBeNull();
    expect(parseSubmitBody([B0])).toBeNull();
    expect(parseSubmitBody('B0')).toBeNull();
    expect(parseSubmitBody({ version: 1 })).toStrictEqual({
      version: 1,
      checklist: [],
      declaration: false,
      place: undefined,
      language: 'en',
    });
    const getter = { ...B0 };
    Object.defineProperty(getter, 'place', { get: () => 'Kolkata', enumerable: true });
    expect(parseSubmitBody(getter)).toBeNull();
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
    const { checklist: _checklist, ...noChecklist } = B0;
    expect(parseSubmitBody(noChecklist)?.checklist).toEqual([]);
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
    const { declaration: _declaration, ...noDeclaration } = B0;
    expect(parseSubmitBody(noDeclaration)?.declaration).toBe(false);
    expect(parseSubmitBody({ ...B0, declaration: 'true' })).toBeNull();
    expect(parseSubmitBody({ ...B0, declaration: 1 })).toBeNull();
    expect(parseSubmitBody({ ...B0, declaration: null })).toBeNull();
  });

  it('TC-R1-16-28 the place and the language of the body', () => {
    expect(parseSubmitBody({ ...B0, place: 7 })).toBeNull();
    expect(parseSubmitBody({ ...B0, place: null })).toBeNull();
    // The body check keeps the text; parsePlace checks it.
    expect(parseSubmitBody({ ...B0, place: '   ' })?.place).toBe('   ');
    const { place: _place, ...noPlace } = B0;
    expect(parseSubmitBody(noPlace)?.place).toBeUndefined();
    expect(parseSubmitBody({ ...B0, language: 'hi' })).toBeNull();
    expect(parseSubmitBody({ ...B0, language: 'bn' })?.language).toBe('bn');
    expect(parseSubmitBody({ ...B0, language: 'en' })?.language).toBe('en');
  });
});
