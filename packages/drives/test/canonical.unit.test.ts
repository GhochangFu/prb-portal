import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalText } from '../src/canonical.js';
import type { Json } from '../src/json.js';
import { parseJson } from '../src/json.js';
import { encodeUtf8 } from '../src/utf8.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);

/** The value of a parse that must succeed. */
function valueOf(text: string): Json {
  const result = parseJson(text);
  if (!result.ok) {
    throw new Error(`parse failed: ${result.code}`);
  }
  return result.value;
}

describe('canonicalText (RFC 8785)', () => {
  it('TC-R1-10-19 (canonical) key order and white space do not change the text', () => {
    const a = valueOf('{\n  "b": [1, {"y": true, "x": null}],\n  "a": "t"\n}');
    const b = valueOf('{"a":"t","b":[1.0,{"x":null,"y":true}]}');
    expect(canonicalText(a)).toBe('{"a":"t","b":[1,{"x":null,"y":true}]}');
    expect(canonicalText(b)).toBe(canonicalText(a));
  });

  it('TC-R1-10-19 (canonical) list order changes the text', () => {
    expect(canonicalText(valueOf('[1,2]'))).toBe('[1,2]');
    expect(canonicalText(valueOf('[2,1]'))).toBe('[2,1]');
  });

  it('TC-R1-10-19 (canonical) a Bengali text stays as UTF-8, with no \\u09 escape', () => {
    const text = canonicalText(valueOf('{"bn":"\\u0995\\u09b2\\u0995\\u09be\\u09a4\\u09be"}'));
    expect(text).toBe('{"bn":"কলকাতা"}');
    expect(text).not.toContain('\\u09');
    expect(Array.from(encodeUtf8(text).slice(7, 10))).toEqual([0xe0, 0xa6, 0x95]);
  });

  it('TC-R1-10-19 (canonical) keys sort in UTF-16 code unit order, and texts and numbers as JSON.stringify gives them', () => {
    const value = valueOf(
      '{"b":1,"a":2,"\\u00e9":3,"\\ud83d\\ude00":4,"\\uff21":5,"B":6,"":7,"aa":8,"__proto__":9}',
    );
    expect(canonicalText(value)).toBe(
      '{"":7,"B":6,"__proto__":9,"a":2,"aa":8,"b":1,"é":3,"😀":4,"Ａ":5}',
    );
    expect(canonicalText(valueOf('[1e-7, -0, 0.1, 100, 1E2, 5e-324]'))).toBe(
      '[1e-7,0,0.1,100,100,5e-324]',
    );
    // TC-R1-10-91 (owner fix F2): the parser refuses 1e21 (an integer outside the safe range), so
    // the number form of a large value is checked on a value made in the test.
    expect(canonicalText([1e21])).toBe('[1e+21]');
    expect(canonicalText(valueOf('"a\\u0000\\u001f\\"\\\\\\/\\t\\u2028"'))).toBe(
      '"a\\u0000\\u001f\\"\\\\/\\t "',
    );
    expect(canonicalText(valueOf('[true,false,null,{},[]]'))).toBe('[true,false,null,{},[]]');
  });

  it('TC-R1-10-19 (canonical) minimal.json gives minimal.canonical.json byte for byte', () => {
    const source = readFileSync(new URL('minimal.json', FIXTURES), 'utf8');
    const expected = readFileSync(new URL('minimal.canonical.json', FIXTURES));
    expect(Buffer.from(encodeUtf8(canonicalText(valueOf(source)))).equals(expected)).toBe(true);
  });
});
