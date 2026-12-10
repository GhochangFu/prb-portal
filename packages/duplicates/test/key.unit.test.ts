// The keys of the name tokens (the section "The match rule" of the R1-08 plan, step 3).
import { describe, expect, it } from 'vitest';
import { joinedKey, nameTokens, tokenKey } from '../src/match/key.js';

const keys = (text: string, kind: 'name' | 'father' | 'mother' = 'name'): string[] =>
  nameTokens(text, kind).map((t) => t.key);

describe('the keys of the name tokens', () => {
  it('TC-R1-08-08 (keys) the keys of the examples of the plan', () => {
    expect(keys('SK. RAHAMAN')).toEqual(['SK', 'RHMN']);
    expect(keys('SHAIKH RAHMAN')).toEqual(['SK', 'RHMN']);
    expect(tokenKey('MOHAMMED')).toBe('MHMD');
    expect(tokenKey('CHATTOPADHYAY')).toBe('CTRJ');
    expect(keys('ANANYA')).toEqual(['ANNY']);
    expect(keys('ANUPAM')).toEqual(['ANPM']);
    expect(keys('অনন্যা')).toEqual(['ANNY']);
    expect(keys('মণ্ডল')).toEqual(['MNDL']);
    expect(keys('মন্ডল')).toEqual(['MNDL']);
    expect(keys('রহিম শেখ')).toEqual(['RHM', 'SK']);
    expect(keys('আব্দুল করিম')).toEqual(['ABDL', 'KRM']);
    expect(keys('ROY')).toEqual(['RY']);
    expect(keys('RAY')).toEqual(['RY']);
    expect(keys('রায়')).toEqual(['RY']);
    expect(joinedKey(nameTokens('ABDUL RAHAMAN', 'name'))).toBe('ABDLRHMN');
    expect(joinedKey(nameTokens('ABDULRAHAMAN', 'name'))).toBe('ABDLRHMN');

    // The short forms compare the token text, not the key.
    expect(tokenKey('MADHU')).toBe('MD');
    expect(nameTokens('MADHU DAS', 'name')[0]?.key).not.toBe('MHMD');
    expect(keys('MD. ALI')).toEqual(['MHMD', 'AL']);
    expect(keys('মোঃ আলী')).toEqual(['MHMD', 'AL']);

    // An initial is a Latin token of 1 letter; the honorifics go only from a father's name.
    expect(nameTokens('SUBRATA K. MONDAL', 'name')).toEqual([
      { key: 'SBRT', initial: false },
      { key: 'K', initial: true },
      { key: 'MNDL', initial: false },
    ]);
    expect(keys('LATE SUBRATA MONDAL', 'father')).toEqual(['SBRT', 'MNDL']);
    expect(keys('LATE SUBRATA MONDAL', 'name')).toEqual(['LT', 'SBRT', 'MNDL']);
    expect(keys('SRI', 'father')).toEqual(['SR']);
  });

  it('TC-R1-08-80 (keys) the forms of Ganguly have 1 key, and a mother name loses its honorifics', () => {
    for (const form of ['GANGULY', 'GANGULI', 'GANGOPADHYAY', 'গঙ্গোপাধ্যায়', 'গাঙ্গুলী']) {
      expect(tokenKey(form.normalize('NFC')), form).toBe('GNGL');
    }
    expect(keys('মিতা মণ্ডল')).toEqual(['MT', 'MNDL']);
    expect(keys('MITA MONDAL')).toEqual(['MT', 'MNDL']);
    expect(keys('SMT MITA MONDAL', 'mother')).toEqual(['MT', 'MNDL']);
    expect(keys('শ্রীমতী মিতা', 'mother')).toEqual(['MT']);
    expect(keys('SMT', 'mother')).toEqual(['SMT']);
  });
});
