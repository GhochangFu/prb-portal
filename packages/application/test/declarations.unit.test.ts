import { describe, expect, it } from 'vitest';
import {
  DECLARATION_IDS,
  DECLARATION_TEXTS,
  isDeclarationId,
  parseDeclarationBody,
  storedDeclarationsOf,
} from '../src/declarations.js';

const GOOD = { version: 1, textVersion: 1, lang: 'en', ticked: true };
const STORED = {
  textKey: 'upload.declaration.photo',
  textVersion: 1,
  lang: 'bn',
  tickedAt: '2024-03-10T06:30:00.000Z',
};

/** GOOD with 1 key changed (undefined removes the key). */
function body(key: keyof typeof GOOD, value: unknown): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...GOOD, [key]: value };
  return value === undefined
    ? Object.fromEntries(Object.entries(copy).filter(([name]) => name !== key))
    : copy;
}

describe('the upload declarations', () => {
  it('TC-R1-60-54 the body parser', () => {
    const bad: [string, unknown][] = [
      ['undefined', undefined],
      ['null', null],
      ['[]', []],
      ['{}', {}],
      ['no version', body('version', undefined)],
      ['no textVersion', body('textVersion', undefined)],
      ['no lang', body('lang', undefined)],
      ['no ticked', body('ticked', undefined)],
      ['extra key x', { ...GOOD, x: 1 }],
      ['version 0', body('version', 0)],
      ["version '4'", body('version', '4')],
      ['version 4.5', body('version', 4.5)],
      ['version 2147483648', body('version', 2147483648)],
      ['textVersion 0', body('textVersion', 0)],
      ["textVersion '1'", body('textVersion', '1')],
      ["lang 'hi'", body('lang', 'hi')],
      ["lang 'EN'", body('lang', 'EN')],
      ["lang ''", body('lang', '')],
      ["ticked 'true'", body('ticked', 'true')],
      ['ticked 1', body('ticked', 1)],
      ['ticked null', body('ticked', null)],
      ['a string', 'x'],
      ['a class object', new Date()],
    ];
    for (const [name, value] of bad) {
      expect(parseDeclarationBody(value), name).toBeNull();
    }
    expect(parseDeclarationBody(GOOD)).toEqual({
      version: 1,
      textVersion: 1,
      lang: 'en',
      ticked: true,
    });
    expect(
      parseDeclarationBody({ version: 2147483647, textVersion: 3, lang: 'bn', ticked: false }),
    ).toEqual({ version: 2147483647, textVersion: 3, lang: 'bn', ticked: false });
    // A key of the prototype is not a key of the body.
    expect(parseDeclarationBody(JSON.parse('{"__proto__":{"x":1},"version":1}'))).toBeNull();
  });

  it('TC-R1-60-54 the constant of the declarations', () => {
    expect(DECLARATION_IDS).toEqual(['photo', 'signature']);
    expect(Object.keys(DECLARATION_TEXTS)).toEqual(['photo', 'signature']);
    expect(DECLARATION_TEXTS.photo.textKey).toBe('upload.declaration.photo');
    expect(DECLARATION_TEXTS.signature.textKey).toBe('upload.declaration.signature');
    for (const id of DECLARATION_IDS) {
      const { textVersion } = DECLARATION_TEXTS[id];
      expect(Number.isInteger(textVersion) && textVersion >= 1, id).toBe(true);
    }
    expect(Object.isFrozen(DECLARATION_TEXTS)).toBe(true);
    expect(Object.isFrozen(DECLARATION_TEXTS.photo)).toBe(true);
    expect(isDeclarationId('photo')).toBe(true);
    expect(isDeclarationId('signature')).toBe(true);
    for (const id of [
      'Photo',
      'document',
      'sig',
      "photo'--",
      'x'.repeat(200),
      '__proto__',
      'constructor',
      'toString',
      '',
    ]) {
      expect(isDeclarationId(id), id).toBe(false);
    }
  });

  it('TC-R1-60-51 (stored) storedDeclarationsOf keeps only good entries', () => {
    expect(storedDeclarationsOf({})).toEqual({});
    expect(storedDeclarationsOf({ photo: STORED })).toEqual({ photo: STORED });
    expect(storedDeclarationsOf({ photo: STORED, signature: { ...STORED, textKey: 'x' } })).toEqual(
      { photo: STORED, signature: { ...STORED, textKey: 'x' } },
    );
    const missing: Record<string, unknown> = { ...STORED };
    delete missing.tickedAt;
    expect(storedDeclarationsOf({ photo: missing })).toEqual({});
    expect(storedDeclarationsOf({ photo: { ...STORED, extra: 1 } })).toEqual({});
    expect(storedDeclarationsOf({ document: STORED })).toEqual({});
    expect(storedDeclarationsOf({ photo: { ...STORED, lang: 'hi' } })).toEqual({});
    expect(storedDeclarationsOf({ photo: { ...STORED, textVersion: '1' } })).toEqual({});
    expect(storedDeclarationsOf({ photo: { ...STORED, textVersion: 0 } })).toEqual({});
    expect(storedDeclarationsOf({ photo: { ...STORED, tickedAt: 5 } })).toEqual({});
    // tickedAt is an ISO time (the portal schema refuses another text).
    expect(storedDeclarationsOf({ photo: { ...STORED, tickedAt: 'today' } })).toEqual({});
    expect(storedDeclarationsOf({ photo: null })).toEqual({});
    expect(storedDeclarationsOf(null)).toEqual({});
    expect(storedDeclarationsOf([])).toEqual({});
    expect(storedDeclarationsOf('x')).toEqual({});
    expect(storedDeclarationsOf(undefined)).toEqual({});
    // The result is a copy.
    const source = { photo: { ...STORED } };
    const result = storedDeclarationsOf(source);
    expect(result.photo).not.toBe(source.photo);
  });
});
