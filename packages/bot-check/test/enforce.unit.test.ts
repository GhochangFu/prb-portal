// enforceBotCheck: the steps of the bot check that the OTP service and the candidate group share
// (pre-flight ruling S8 (c)). The gate is a stub: the gate itself has its tests with Redis.
import { CodedHttpException } from '@prb/http';
import { describe, expect, it } from 'vitest';
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE_SECONDS, enforceBotCheck } from '../src/index.js';
import type { BotCheckGate, BotCheckResult } from '../src/index.js';

const DEVICE = 'D'.repeat(43);
const SOLUTION = { challenge: 'payload.signature', nonce: 'n0nce' };

interface Call {
  input: Parameters<BotCheckGate['check']>[0];
}

function stubGate(result: BotCheckResult): { gate: BotCheckGate; calls: Call[] } {
  const calls: Call[] = [];
  const gate: BotCheckGate = {
    issue: () => {
      throw new Error('not used');
    },
    check(input) {
      calls.push({ input });
      return Promise.resolve(result);
    },
  };
  return { gate, calls };
}

interface Effects {
  cookies: string[];
  lines: { fields: object; message: string }[];
  effects: Parameters<typeof enforceBotCheck>[2];
}

function effectsOf(): Effects {
  const cookies: string[] = [];
  const lines: { fields: object; message: string }[] = [];
  return {
    cookies,
    lines,
    effects: {
      requestId: 'req-1',
      logger: {
        info(fields: object, message: string) {
          lines.push({ fields, message });
        },
      },
      setCookie(text) {
        cookies.push(text);
      },
    },
  };
}

const INPUT = {
  action: 'otp_request' as const,
  ip: '203.0.113.7',
  deviceId: 'bad',
  solution: SOLUTION,
};

describe('enforceBotCheck', () => {
  it('TC-R1-06-36 (enforce) a refused request gives 428 and 1 log line without a secret', async () => {
    for (const reason of ['required', 'failed'] as const) {
      const { gate, calls } = stubGate({
        allowed: false,
        reason,
        deviceId: DEVICE,
        newDevice: false,
      });
      const out = effectsOf();
      const rejected = await enforceBotCheck(gate, INPUT, out.effects).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(rejected).toBeInstanceOf(CodedHttpException);
      expect((rejected as CodedHttpException).getStatus()).toBe(428);
      expect((rejected as CodedHttpException).code).toBe('bot_check_required');
      expect(calls).toEqual([{ input: INPUT }]);
      expect(out.cookies).toEqual([]);
      expect(out.lines).toEqual([
        {
          fields: {
            event: `bot_check_${reason}`,
            action: 'otp_request',
            ip: '203.0.113.7',
            requestId: 'req-1',
          },
          message: 'bot check',
        },
      ]);
      const text = JSON.stringify(out.lines);
      for (const secret of [DEVICE, SOLUTION.challenge, SOLUTION.nonce]) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('TC-R1-06-37 (enforce) a new device gets the cookie, also on a refused request', async () => {
    const allowedNew = stubGate({ allowed: true, deviceId: DEVICE, newDevice: true });
    const a = effectsOf();
    await enforceBotCheck(allowedNew.gate, INPUT, a.effects);
    const cookie = `${DEVICE_COOKIE}=${DEVICE}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${String(DEVICE_COOKIE_MAX_AGE_SECONDS)}`;
    expect(a.cookies).toEqual([cookie]);
    expect(a.lines).toEqual([]);

    const allowedKnown = stubGate({ allowed: true, deviceId: DEVICE, newDevice: false });
    const b = effectsOf();
    await enforceBotCheck(allowedKnown.gate, { ...INPUT, deviceId: DEVICE }, b.effects);
    expect(b.cookies).toEqual([]);
    expect(b.lines).toEqual([]);

    const refusedNew = stubGate({
      allowed: false,
      reason: 'required',
      deviceId: DEVICE,
      newDevice: true,
    });
    const c = effectsOf();
    await expect(enforceBotCheck(refusedNew.gate, INPUT, c.effects)).rejects.toBeInstanceOf(
      CodedHttpException,
    );
    expect(c.cookies).toEqual([cookie]);
    expect(c.lines).toHaveLength(1);
  });

  it('TC-R1-06-122 (enforce) the device cookie is __Host-prb_device, with Path=/ and Secure and no Domain', async () => {
    expect(DEVICE_COOKIE).toBe('__Host-prb_device');
    const allowedNew = stubGate({ allowed: true, deviceId: DEVICE, newDevice: true });
    const a = effectsOf();
    await enforceBotCheck(allowedNew.gate, INPUT, a.effects);
    expect(a.cookies).toHaveLength(1);
    const [pair = '', ...attributes] = (a.cookies[0] ?? '').split('; ');
    expect(pair).toBe(`__Host-prb_device=${DEVICE}`);
    expect(attributes).toEqual(expect.arrayContaining(['Path=/', 'Secure']));
    expect(attributes.filter((text) => text.toLowerCase().startsWith('domain'))).toEqual([]);
  });
});
