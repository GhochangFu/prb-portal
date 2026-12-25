// The state of the OTP step of the account screens (lib/otp-state.ts): the tries, the waits and
// the error of each answer (owner answer 7: 5 tries, 600 s, 60 s).
import { describe, expect, it } from 'vitest';
import { at } from '../components/account/messages.js';
import { initialOtpState, type OtpEvent, otpReducer, type OtpState } from '../lib/otp-state.js';

const NOW = 1_000_000;

function run(
  events: readonly OtpEvent[],
  channel: 'sms' | 'email' = 'sms',
  start: OtpState = initialOtpState(5),
): OtpState[] {
  const reduce = otpReducer(5, 'en', channel);
  const states: OtpState[] = [];
  let state = start;
  for (const event of events) {
    state = reduce(state, event);
    states.push(state);
  }
  return states;
}

const SENT: OtpEvent = { type: 'sent', now: NOW, expiresInSeconds: 600, resendAfterSeconds: 60 };

function text(state: OtpState | undefined): string | undefined {
  const error = state?.error;
  return error === null || error === undefined ? undefined : at('en', error.key, error.params);
}

describe('the OTP state', () => {
  it('TC-R1-44-13 (a) each wrong code takes 1 try and the text names the tries left', () => {
    const invalid: OtpEvent = { type: 'invalid' };
    const sms = run([SENT, invalid, invalid, invalid, invalid]).slice(1);
    expect(sms.map((s) => s.triesLeft)).toEqual([4, 3, 2, 1]);
    expect(sms.map(text)).toEqual(
      [4, 3, 2, 1].map(
        (n) => `The code is wrong or expired. Check the SMS and try again. Tries left: ${n}.`,
      ),
    );
    const email = run([SENT, invalid], 'email');
    expect(text(email[1])).toBe(
      'The code is wrong or expired. Check the email and try again. Tries left: 4.',
    );
  });

  it('TC-R1-44-13 (b) the 5th wrong code leaves no try', () => {
    const invalid: OtpEvent = { type: 'invalid' };
    const states = run([SENT, invalid, invalid, invalid, invalid, invalid, invalid]);
    expect(states[5]?.triesLeft).toBe(0);
    expect(text(states[5])).toBe('You have no tries left for this code. Get a new code.');
    expect(states[6]?.triesLeft).toBe(0);
  });

  it('TC-R1-44-13 (c) an accepted send gives 5 tries and no error', () => {
    const states = run([SENT, { type: 'invalid' }, { ...SENT, now: NOW + 70_000 }]);
    const [first, , again] = states;
    expect(again?.triesLeft).toBe(5);
    expect(again?.error).toBeNull();
    expect(again?.sendId).toBe((first?.sendId ?? 0) + 1);
    expect(first).toMatchObject({
      phase: 'sent',
      expiresAt: NOW + 600_000,
      resendAt: NOW + 60_000,
      expired: false,
    });
  });

  it('TC-R1-44-13 (d) a limited verify shows the wait and keeps the tries', () => {
    const states = run([SENT, { type: 'invalid' }, { type: 'verifyLimited', retryAfter: '120' }]);
    expect(text(states[2])).toBe('Too many tries. Try again in 2 minutes.');
    expect(states[2]?.triesLeft).toBe(4);
    const later = run([SENT, { type: 'verifyLimited', retryAfter: null }]);
    expect(text(later[1])).toBe('Too many tries. Try again later.');
  });

  it('TC-R1-44-26 (state) a limited first send keeps the phase idle and sets the wait', () => {
    const [limited] = run([{ type: 'sendLimited', now: NOW, retryAfter: '900' }]);
    expect(limited?.phase).toBe('idle');
    expect(limited?.resendAt).toBe(NOW + 900_000);
    expect(text(limited)).toBe('You asked for too many codes. Try again in 15 minutes.');
    const [later] = run([{ type: 'sendLimited', now: NOW, retryAfter: 'x' }]);
    expect(later?.resendAt).toBeNull();
    expect(text(later)).toBe('You asked for too many codes. Try again later.');
  });

  it('TC-R1-122-16 (state) the limit of the day sets the wait and its own text', () => {
    const [first] = run([{ type: 'sendLimited', now: NOW, retryAfter: '900', dayLimit: true }]);
    expect(first?.phase).toBe('idle');
    expect(first?.resendAt).toBe(NOW + 900_000);
    // Also for a new code after an accepted send: the code step stays.
    const [, again] = run([
      SENT,
      { type: 'sendLimited', now: NOW, retryAfter: '900', dayLimit: true },
    ]);
    expect(again?.phase).toBe('sent');
    for (const state of [first, again]) {
      expect(text(state)).toMatch(/^We cannot send more codes .* today\. .*helpdesk \(/);
    }
  });

  it('TC-R1-44-24 (state) the expiry sets the text', () => {
    const states = run([SENT, { type: 'expired' }]);
    expect(states[1]?.expired).toBe(true);
    expect(text(states[1])).toBe('This code has expired. Get a new code.');
  });

  it('R1-44 otp state: a failure sets its key and reset keeps the send count', () => {
    const states = run([SENT, { type: 'failed', key: 'account.error.server' }, { type: 'reset' }]);
    expect(text(states[1])).toBe('We could not complete this now. Try again in a few minutes.');
    expect(states[2]).toEqual({ ...initialOtpState(5), sendId: states[0]?.sendId });
  });
});
