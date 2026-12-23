// R1-105: the end time that the console shows for a contact change request. A request that ended by
// time has no stored end time: the page shows the time at which it ended.
import { describe, expect, it } from 'vitest';
import { endedText } from '../lib/contact-view.js';
import { formatTime } from '../lib/helpdesk-view.js';

const EXPIRES = '2026-12-31T06:30:00.000Z';
const ENDED = '2026-12-29T06:30:00.000Z';

describe('the end time of a request', () => {
  it('TC-R1-105-53 a waiting request has not ended, and an expired request ended at its last time', () => {
    const base = { expiresAt: EXPIRES, endedAt: null };
    expect(endedText({ ...base, state: 'waiting' })).toBe('Not ended');
    expect(endedText({ ...base, state: 'expired' })).toBe(formatTime(EXPIRES));
    expect(endedText({ ...base, state: 'refused', endedAt: ENDED })).toBe(formatTime(ENDED));
  });
});
