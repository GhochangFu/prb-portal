// The check "no secret is in the text" of the tests (R1-105): exact for a code of 6 digits, and a
// message with the place and with no value.
import { describe, expect, it } from 'vitest';
import { expectNoSecret, hasSecret } from './helpers.js';

const CODE = '482913';
const MOBILE = '9876511111';

// The message of the failure of the check.
function failureOf(text: string, secrets: readonly string[]): string {
  try {
    expectNoSecret(text, secrets);
  } catch (error) {
    return (error as Error).message;
  }
  return 'no failure';
}

describe('the check for a secret in a text', () => {
  it('TC-R1-105-63 (unit) a code inside a time, a UUID or a hash is no secret', () => {
    for (const text of [
      '{"time":1798448291300}',
      '{"requestId":"48291300-7c1a-4d2b-8e3f-9a0b1c2d3e4f"}',
      '{"requestId":"5f0e0b8e-7c1a-4d2b-8e3f-9a482913cd4f"}',
      `cr:pair:${'ab'.repeat(20)}${CODE}${'cd'.repeat(9)}`,
    ]) {
      expect(text.includes(CODE)).toBe(true);
      expect(hasSecret(text, CODE), text).toBe(false);
    }
  });

  it('TC-R1-105-63 (unit) a code in each other place is found', () => {
    for (const text of [
      `{"code":${CODE}}`,
      `{"code":"${CODE}"}`,
      `{"msg":"code${CODE}"}`,
      `{"msg":"${CODE}abc"}`,
      `{"msg":"${CODE}${CODE}"}`,
      `{"msg":"98765${CODE}"}`,
      `/verify?code=${CODE}&x=1`,
      `{"requestId":"5f0e0b8e-7c1a-4d2b-8e3f-9a0b1c2d3e4f-${CODE}"}`,
    ]) {
      expect(hasSecret(text, CODE), text).toBe(true);
    }
    // Another secret is found also inside a longer number.
    expect(hasSecret(`{"id":"1${MOBILE}2"}`, MOBILE)).toBe(true);
    expect(hasSecret(JSON.stringify({ a: 'x"y' }), 'x"y')).toBe(true);
  });

  it('TC-R1-105-63 (unit) the message has the event and the key, never the value', () => {
    const lines = [
      '{"event":"start"}',
      JSON.stringify({ event: 'sent', to: { list: ['a', `x ${MOBILE}`] } }),
      `a text ${CODE}`,
      JSON.stringify({ event: `code ${CODE}2`, [`k${MOBILE}7`]: 1 }),
    ];
    const first = failureOf(lines.join('\n'), [MOBILE]);
    expect(first).toContain('secret 0 is in the text (event sent, key to.list.1)');
    expect(failureOf(lines.join('\n'), ['none', CODE])).toContain(
      'secret 1 is in the text (line 3)',
    );
    const last = failureOf(lines[3] ?? '', [CODE, MOBILE]);
    expect(last).toContain('secret 0 is in the text (event none, key event)');
    const key = failureOf(lines[3] ?? '', [MOBILE, CODE]);
    expect(key).toContain('key <key>)');
    for (const message of [first, last, key]) {
      expect(message.includes(MOBILE) || message.includes(CODE)).toBe(false);
    }
  });
});
