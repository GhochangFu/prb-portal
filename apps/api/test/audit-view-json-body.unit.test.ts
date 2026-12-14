// R1-28 (planner decision D6): the JSON body with the JSON texts of PostgreSQL, with no parse.
import { describe, expect, it } from 'vitest';
import { jsonObjectText } from '../src/audit-view/json-body.js';

describe('the JSON body of the audit view', () => {
  it('R1-28 support: a raw JSON text keeps each digit', () => {
    expect(jsonObjectText({ id: '702' }, { newValue: '{"amount": 9007199254740993}' })).toBe(
      '{"id":"702","newValue":{"amount": 9007199254740993}}',
    );
    expect(jsonObjectText({ id: '1', linked: false, seq: null }, { oldValue: null })).toBe(
      '{"id":"1","linked":false,"seq":null,"oldValue":null}',
    );
    expect(jsonObjectText({ reason: 'শেখ "x"' }, {})).toBe('{"reason":"শেখ \\"x\\""}');
    expect(jsonObjectText({}, {})).toBe('{}');
    const parsed: unknown = JSON.parse(
      jsonObjectText({ a: 1 }, { b: '[1, {"c": "d"}]', e: 'null' }),
    );
    expect(parsed).toStrictEqual({ a: 1, b: [1, { c: 'd' }], e: null });
  });
});
