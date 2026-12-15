import { describe, expect, it } from 'vitest';
import {
  DECLARATION_IDS,
  DECLARATION_TEXTS,
  declarationChangeOf,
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

  it('TC-R1-60-43, -44, -48, -55 (pure) the change of a declaration', () => {
    const T1 = new Date('2024-03-10T06:30:00.000Z');
    const T2 = new Date('2024-03-11T06:30:00.000Z');
    const text = DECLARATION_TEXTS.photo;
    const tick = (lang: 'en' | 'bn', textVersion = 1) => ({
      version: 4,
      textVersion,
      lang,
      ticked: true,
    });
    const untick = { version: 4, textVersion: 1, lang: 'en' as const, ticked: false };
    const signature = { ...STORED, textKey: 'upload.declaration.signature', lang: 'en' as const };
    const stored = { ...STORED, lang: 'bn' as const };

    // TC-R1-60-43: nothing stored, a tick in Bengali.
    expect(declarationChangeOf({}, 'photo', tick('bn'), text, T1)).toStrictEqual({
      kind: 'changed',
      action: 'application.declaration_ticked',
      next: { photo: stored },
      oldValue: null,
      newValue: {
        declaration: 'photo',
        textKey: 'upload.declaration.photo',
        textVersion: 1,
        lang: 'bn',
      },
    });

    // TC-R1-60-48: the same state again (the stored lang and time stay).
    expect(declarationChangeOf({ photo: stored }, 'photo', tick('en'), text, T2)).toStrictEqual({
      kind: 'unchanged',
    });
    expect(declarationChangeOf({}, 'photo', untick, text, T2)).toStrictEqual({
      kind: 'unchanged',
    });
    expect(
      declarationChangeOf(
        { photo: stored },
        'signature',
        { ...untick },
        DECLARATION_TEXTS.signature,
        T2,
      ),
    ).toStrictEqual({ kind: 'unchanged' });

    // TC-R1-60-44: an untick removes only the declaration of the ID.
    const both = { photo: stored, signature };
    expect(declarationChangeOf(both, 'photo', untick, text, T2)).toStrictEqual({
      kind: 'changed',
      action: 'application.declaration_unticked',
      next: { signature },
      oldValue: { declaration: 'photo', ...stored },
      newValue: { declaration: 'photo' },
    });
    // The input is not changed.
    expect(both).toStrictEqual({ photo: stored, signature });

    // TC-R1-60-55: a new text version makes the stored tick old; a tick stores the new version.
    const v2 = { textKey: 'upload.declaration.photo', textVersion: 2 };
    expect(declarationChangeOf(both, 'photo', tick('en', 2), v2, T2)).toStrictEqual({
      kind: 'changed',
      action: 'application.declaration_ticked',
      next: {
        photo: {
          textKey: 'upload.declaration.photo',
          textVersion: 2,
          lang: 'en',
          tickedAt: '2024-03-11T06:30:00.000Z',
        },
        signature,
      },
      oldValue: { declaration: 'photo', ...stored },
      newValue: {
        declaration: 'photo',
        textKey: 'upload.declaration.photo',
        textVersion: 2,
        lang: 'en',
      },
    });
  });
});
