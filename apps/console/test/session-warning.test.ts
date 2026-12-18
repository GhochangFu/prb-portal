// The plan and the texts of the warning before the end of the staff session (R1-52).
import { describe, expect, it } from 'vitest';
import { TEXT } from '../lib/messages.js';
import { warningPlan, warningText, warningTimeText } from '../lib/session-warning.js';

describe('the plan of the session warning', () => {
  it('TC-R1-52-02 the show time, the end time and the button of each end', () => {
    expect(warningPlan({ expiresInSeconds: 900, endsBy: 'idle' }, 120)).toEqual({
      showAfterSeconds: 780,
      endAfterSeconds: 900,
      canStay: true,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 121, endsBy: 'idle' }, 120)).toMatchObject({
      showAfterSeconds: 1,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 120, endsBy: 'idle' }, 120)).toMatchObject({
      showAfterSeconds: 0,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 1, endsBy: 'idle' }, 120)).toMatchObject({
      showAfterSeconds: 0,
      endAfterSeconds: 1,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 0, endsBy: 'idle' }, 120)).toMatchObject({
      endAfterSeconds: 0,
      show: false,
    });
    expect(warningPlan({ expiresInSeconds: 900, endsBy: 'absolute' }, 120)).toMatchObject({
      showAfterSeconds: 780,
      endAfterSeconds: 900,
      canStay: false,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 60, endsBy: 'absolute' }, 120)).toMatchObject({
      showAfterSeconds: 0,
      canStay: false,
      show: true,
    });
    expect(warningPlan({ expiresInSeconds: 900, endsBy: 'idle' }, 600)).toMatchObject({
      showAfterSeconds: 300,
      endAfterSeconds: 900,
    });
  });
});

describe('the texts of the session warning', () => {
  it('TC-R1-52-03 the time text in minutes, rounded up, and the full texts', () => {
    expect([120, 119, 61, 60, 59, 1, 0].map((seconds) => warningTimeText(seconds))).toEqual([
      '2 minutes',
      '2 minutes',
      '2 minutes',
      '1 minute',
      'less than 1 minute',
      'less than 1 minute',
      'less than 1 minute',
    ]);
    expect(warningText({ expiresInSeconds: 120, endsBy: 'idle' })).toBe(
      'You did nothing in the console for some time. For your security, your session ends in 2 minutes.',
    );
    expect(warningText({ expiresInSeconds: 120, endsBy: 'absolute' })).toBe(
      'Your session reaches its time limit in 2 minutes. Save your work. Then sign in again.',
    );
    expect(warningText({ expiresInSeconds: 30, endsBy: 'idle' })).toBe(
      'You did nothing in the console for some time. For your security, your session ends in less than 1 minute.',
    );
    expect(TEXT).toMatchObject({
      warningTitle: 'Your session will end soon',
      warningStay: 'Stay signed in',
      warningSignOut: 'Sign out',
    });
  });
});
