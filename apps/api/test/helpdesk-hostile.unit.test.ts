// The parser of the helpdesk search with long hostile text (R1-35). flatStringObject has no limit
// of its own, so its test uses much more text than a request can have (HELPDESK_BODY_MAX_BYTES).
import { describe, expect, it } from 'vitest';
import {
  HELPDESK_BODY_MAX_BYTES,
  flatStringObject,
  parseSearchBody,
} from '../src/helpdesk/search-input.js';

const LIMIT_MS = 1000;
// A linear check needs some ms here. A check with quadratic growth needs much more than the limit.
const LONG = 250_000;

// The result and the time of the call.
function timed<T>(call: () => T): { result: T; ms: number } {
  const start = performance.now();
  const result = call();
  return { result, ms: performance.now() - start };
}

// JSON texts of a flat object with a key given 2 times: JSON.parse accepts them, so the text gets
// to the pattern that reads the string literals.
const MANY_KEYS = Array.from({ length: 20_000 }, (_, n) => `"k${String(n)}":"v"`).join(',');
const TWICE: [string, string][] = [
  ['a long value', `{"a":"${'x'.repeat(LONG)}","a":"1"}`],
  ['a long value of escaped backslashes', `{"a":"${'\\\\'.repeat(LONG)}","a":"1"}`],
  ['a long value of escaped quotes', `{"a":"${'\\"'.repeat(LONG)}","a":"1"}`],
  ['a long key', `{"${'k'.repeat(LONG)}":"1","${'k'.repeat(LONG)}":"2"}`],
  ['many keys', `{${MANY_KEYS},"k0":"v"}`],
];

const NOT_FLAT: [string, string][] = [
  ['an open string', `{"a":"${'x'.repeat(LONG)}`],
  ['an open string of backslashes', `{"a":"${'\\'.repeat(LONG)}`],
  ['many quotes', '"'.repeat(LONG)],
  ['deep lists', '['.repeat(LONG)],
  ['deep objects', '{"a":'.repeat(LONG)],
  ['white space', ' '.repeat(LONG)],
];

// The body of a search with a value that fills the largest body of a request.
function fullBody(kind: string, unit: string, end: string): Buffer {
  const [head, tail] = [`{"kind":"${kind}","value":"`, `${end}"}`];
  const room = HELPDESK_BODY_MAX_BYTES - Buffer.byteLength(head + tail);
  const body = Buffer.from(head + unit.repeat(Math.floor(room / Buffer.byteLength(unit))) + tail);
  expect(body.length).toBeGreaterThan(HELPDESK_BODY_MAX_BYTES - 10);
  expect(body.length).toBeLessThanOrEqual(HELPDESK_BODY_MAX_BYTES);
  return body;
}

describe('the parser of the helpdesk search with hostile text', () => {
  it.each([...TWICE, ...NOT_FLAT])(
    'TC-R1-35-34 (search) flatStringObject refuses %s in less than 1 s',
    (_name, text) => {
      const { result, ms } = timed(() => flatStringObject(text));
      expect(result).toBeNull();
      expect(ms).toBeLessThan(LIMIT_MS);
    },
  );

  it.each([
    ['email', 'a', '@'],
    ['email', '@a.', '!'],
    ['email', ' ', 'a b'],
    ['mobile', '+91', 'x'],
    ['mobile', '- ', '9'],
    ['application_no', 'KS26', '%'],
    ['registration_no', 'WBPRB26R0', '_'],
    ['name_dob', 'আ', '.'],
  ])('TC-R1-35-34 (search) a full body of %s with %j is refused in less than 1 s', (...parts) => {
    const body = fullBody(...parts);
    const { result, ms } = timed(() => parseSearchBody(body));
    expect(result).toBeNull();
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  it('TC-R1-35-34 (search, control) long good text and a full good body are read', () => {
    const long = timed(() => flatStringObject(`{"a":"${'x'.repeat(LONG)}","b":"1"}`));
    expect(long.result).toEqual({ a: 'x'.repeat(LONG), b: '1' });
    expect(long.ms).toBeLessThan(LIMIT_MS);
    const body = fullBody('mobile', ' ', '9876500001');
    expect(parseSearchBody(body)).toEqual({ kind: 'mobile', value: '9876500001' });
  });
});
