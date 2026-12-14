// The small JSON scanner of the audit value table (R1-28 planner decision D17): it keeps the raw
// text of each member, so each digit of a number stays.
import { describe, expect, it } from 'vitest';
import { arrayElements, compactJson, jsonKind, objectMembers } from '../lib/json-text.js';

describe('the JSON text scanner', () => {
  it('R1-28 support: objectMembers keeps the raw text of each member', () => {
    expect(
      objectMembers(
        '{"n": 12345678901234567, "s": "a\\"b}c,d", "o": {"x": [1, {"y": null}]}, "t": true}',
      ),
    ).toEqual([
      { key: 'n', raw: '12345678901234567' },
      { key: 's', raw: '"a\\"b}c,d"' },
      { key: 'o', raw: '{"x": [1, {"y": null}]}' },
      { key: 't', raw: 'true' },
    ]);
    expect(objectMembers('{}')).toEqual([]);
    expect(objectMembers(' { "a\\u0062" : -1.5e3 } ')).toEqual([{ key: 'ab', raw: '-1.5e3' }]);
    expect(objectMembers('[1,2]')).toBeNull();
    expect(objectMembers('"x"')).toBeNull();
    expect(objectMembers('not json')).toBeNull();
    expect(objectMembers('{"a":1')).toBeNull();
    expect(objectMembers('{"a":1} x')).toBeNull();
    expect(objectMembers('{"a":01}')).toBeNull();
    expect(objectMembers('{a:1}')).toBeNull();
    expect(arrayElements('[1, "a,]", {"b": [2]}]')).toEqual(['1', '"a,]"', '{"b": [2]}']);
    expect(arrayElements('[]')).toEqual([]);
    expect(arrayElements('{}')).toBeNull();
  });

  it('R1-28 support: compactJson removes white space outside strings only', () => {
    expect(compactJson('{"a": [1, 2], "b": "x y\\" z"}')).toBe('{"a":[1,2],"b":"x y\\" z"}');
    expect(compactJson(' [ 1 ,\n 2 ] ')).toBe('[1,2]');
    expect(compactJson('"  "')).toBe('"  "');
    expect(jsonKind('null')).toBe('null');
    expect(jsonKind('"x"')).toBe('string');
    expect(jsonKind('-2')).toBe('number');
    expect(jsonKind('false')).toBe('boolean');
    expect(jsonKind(' {"a":1}')).toBe('object');
    expect(jsonKind('[1]')).toBe('array');
  });
});
