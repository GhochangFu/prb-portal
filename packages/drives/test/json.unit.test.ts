import { describe, expect, it } from 'vitest';
import { parseJson } from '../src/json.js';
import { decodeUtf8 } from '../src/utf8.js';

/** The value of a parse that must succeed. */
function valueOf(text: string): unknown {
  const result = parseJson(text);
  if (!result.ok) {
    throw new Error(`parse failed: ${result.code}`);
  }
  return result.value;
}

describe('parseJson: errors with line and column', () => {
  it('TC-R1-10-02 (parser) an empty text gives invalid_json at line 1, column 1', () => {
    expect(parseJson('')).toEqual({ ok: false, code: 'invalid_json', line: 1, column: 1 });
  });

  it('TC-R1-10-03 (parser) {"formatVersion": 1,} gives invalid_json at line 1, column 21', () => {
    expect(parseJson('{"formatVersion": 1,}')).toEqual({
      ok: false,
      code: 'invalid_json',
      line: 1,
      column: 21,
    });
  });

  it.each([
    ['{\n  "a": 1,\n  "b": x\n}', 3, 8],
    ['{\r\n  "a": tru\r\n}', 2, 8],
    ['[1,\r2,]', 2, 3],
    ['{"a": 1', 1, 8],
    ['"abc', 1, 5],
    ['{"ab', 1, 5],
    ['{"a" 1}', 1, 6],
    ['[1 2]', 1, 4],
    ['{1: 2}', 1, 2],
    ['1 2', 1, 3],
    ['-', 1, 2],
    ['01', 1, 2],
    ['1.', 1, 3],
    ['1e', 1, 3],
    ['"\\x"', 1, 2],
    ['"\\u12G4"', 1, 2],
    ['"a\tb"', 1, 3],
    ['nul', 1, 1],
    ['\u{1F600}x', 1, 1],
  ])('TC-R1-10-03 (parser) %j gives invalid_json at line %i, column %i', (text, line, column) => {
    expect(parseJson(text)).toEqual({ ok: false, code: 'invalid_json', line, column });
  });

  it('TC-R1-10-03 (parser) the column counts UTF-16 units', () => {
    expect(parseJson('["\u{1F600}", x]')).toEqual({
      ok: false,
      code: 'invalid_json',
      line: 1,
      column: 8,
    });
  });
});

describe('parseJson: duplicate keys', () => {
  it('TC-R1-10-03 (parser) a key 2 times gives its path in duplicates', () => {
    expect(parseJson('{"a":1,"a":2}')).toMatchObject({ ok: true, duplicates: ['a'] });
    expect(parseJson('{"rules":{"fee":{"rows":[{},{"x":1,"x":2}]}}}')).toMatchObject({
      ok: true,
      duplicates: ['rules.fee.rows[1].x'],
    });
  });

  it('TC-R1-10-03 (parser) each repeat gives 1 entry; a list at the root gives an index path', () => {
    expect(parseJson('{"a":1,"a":2,"a":3}')).toMatchObject({ duplicates: ['a', 'a'] });
    expect(parseJson('[{"b":[{"c":1,"c":1}]}]')).toMatchObject({ duplicates: ['[0].b[0].c'] });
    expect(parseJson('{"a":1,"b":2}')).toMatchObject({ duplicates: [] });
  });

  it('TC-R1-10-03 (parser) the path stops above a key longer than 64 units', () => {
    const long = 'k'.repeat(65);
    expect(parseJson(`{"x":{"${long}":1,"${long}":2}}`)).toMatchObject({ duplicates: ['x'] });
    expect(parseJson(`{"x":{"${long}":{"y":1,"y":2}}}`)).toMatchObject({ duplicates: ['x'] });
    expect(parseJson(`{"${long}":{"y":1,"y":2}}`)).toMatchObject({ duplicates: [''] });
  });
});

describe('decodeUtf8', () => {
  it('TC-R1-10-03 (encoding) decodeUtf8 gives null for the bytes C3 28, for a byte order mark, and for UTF-16LE text', () => {
    expect(decodeUtf8(new Uint8Array([0x7b, 0xc3, 0x28, 0x7d]))).toBeNull();
    expect(decodeUtf8(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]))).toBeNull();
    const utf16 = new Uint8Array([0x7b, 0x00, 0x7d, 0x00]);
    expect(decodeUtf8(utf16)).toBeNull();
    expect(decodeUtf8(new Uint8Array([0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00]))).toBeNull();
    expect(decodeUtf8(new Uint8Array([0x61, 0x00, 0x62]))).toBeNull();
  });

  it('TC-R1-10-03 (encoding) decodeUtf8 gives the text for valid UTF-8 with Bengali characters', () => {
    const text = '{"bn":"কলকাতা পুলিশ ২০২৪"}';
    expect(decodeUtf8(new TextEncoder().encode(text))).toBe(text);
    expect(decodeUtf8(new Uint8Array([]))).toBe('');
  });

  it('TC-R1-10-03 (encoding) decodeUtf8 gives null for an encoded lone surrogate and a cut sequence', () => {
    expect(decodeUtf8(new Uint8Array([0x22, 0xed, 0xa0, 0x80, 0x22]))).toBeNull();
    expect(decodeUtf8(new Uint8Array([0x22, 0xe0, 0xa6]))).toBeNull();
  });
});

describe('parseJson: values', () => {
  it('TC-R1-10-05 (parser) the keys __proto__ and constructor are own keys of the result', () => {
    const value = valueOf('{"__proto__":{"polluted":true}}') as Record<string, unknown>;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(value)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(value)).toBeNull();
    const other = valueOf('{"constructor":{"prototype":{"polluted":true}}}') as Record<
      string,
      unknown
    >;
    expect(Object.keys(other)).toEqual(['constructor']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('TC-R1-10-18 (parser) 100,000 "[" characters give too_deep in less than 1 s, with no RangeError', () => {
    let text = '';
    for (let index = 0; index < 100_000; index += 1) {
      text += '[';
    }
    const started = performance.now();
    expect(parseJson(text)).toEqual({ ok: false, code: 'too_deep' });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('TC-R1-10-18 (parser) a nesting of 64 parses and a nesting of 65 gives too_deep', () => {
    expect(parseJson(`${'['.repeat(64)}${']'.repeat(64)}`).ok).toBe(true);
    expect(parseJson(`${'['.repeat(65)}${']'.repeat(65)}`)).toEqual({
      ok: false,
      code: 'too_deep',
    });
    expect(parseJson(`${'{"a":'.repeat(65)}1${'}'.repeat(65)}`)).toEqual({
      ok: false,
      code: 'too_deep',
    });
  });

  it('TC-R1-10-18 (parser) the values null, [], 42 and "text" parse', () => {
    expect(parseJson('null')).toEqual({ ok: true, value: null, duplicates: [] });
    expect(parseJson('[]')).toEqual({ ok: true, value: [], duplicates: [] });
    expect(parseJson('42')).toEqual({ ok: true, value: 42, duplicates: [] });
    expect(parseJson('"text"')).toEqual({ ok: true, value: 'text', duplicates: [] });
  });

  it('TC-R1-10-18 (parser) all JSON forms parse to their values', () => {
    expect(
      valueOf(
        ' \t\r\n{"a":[true,false,null,-0.5e1,1E+2,2e-1,0],"b":{},"c":"x\\"\\\\\\/\\b\\f\\n\\r\\t\\u0041\\ud83d\\ude00"}\n',
      ),
    ).toEqual({
      a: [true, false, null, -5, 100, 0.2, 0],
      b: {},
      c: 'x"\\/\b\f\n\r\tA\u{1F600}',
    });
    expect(valueOf('"কলকাতা"')).toBe('কলকাতা');
  });

  it('TC-R1-10-18 (parser) a lone surrogate escape and 1e400 give invalid_json', () => {
    for (const text of [
      '"\\ud800"',
      '"\\udc00"',
      '"\\ud800\\u0041"',
      '"\\ud800x"',
      '1e400',
      '-1e400',
    ]) {
      expect(parseJson(text), text).toMatchObject({ ok: false, code: 'invalid_json' });
    }
    expect(parseJson('"\ud800"')).toMatchObject({ ok: false, code: 'invalid_json' });
  });

  it('TC-R1-10-18 (parser) 1.0 gives the number 1', () => {
    expect(valueOf('1.0')).toBe(1);
    expect(valueOf('[1.0, 10.50]')).toEqual([1, 10.5]);
  });

  it('TC-R1-10-18 (parser) white space other than space, tab, LF and CR gives invalid_json', () => {
    for (const space of [' ', '\f', '\v', ' ', '﻿']) {
      expect(parseJson(`{${space}"a":1}`), JSON.stringify(space)).toEqual({
        ok: false,
        code: 'invalid_json',
        line: 1,
        column: 2,
      });
    }
  });
});

describe('TC-R1-10-91 an integer outside the safe range', () => {
  it('TC-R1-10-91 the safe limits and other numbers stay', () => {
    expect(valueOf('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    expect(valueOf('-9007199254740991')).toBe(Number.MIN_SAFE_INTEGER);
    expect(valueOf('1.5')).toBe(1.5);
    expect(valueOf('1e2')).toBe(100);
  });

  it.each([
    ['9007199254740992', 1],
    ['-9007199254740992', 1],
    ['9007199254740993', 1],
    ['12345678901234567890', 1],
    ['1e16', 1],
    ['[1, 9007199254740992]', 5],
  ])('TC-R1-10-91 %s gives invalid_json at the number', (text, column) => {
    expect(parseJson(text)).toEqual({ ok: false, code: 'invalid_json', line: 1, column });
  });
});
