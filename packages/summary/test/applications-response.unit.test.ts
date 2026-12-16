// R1-23 L4: the check of the answer of GET /candidate/v1/applications where the portal receives
// it. The portal does not cast an answer of another shape.
import { describe, expect, it } from 'vitest';
import { parseApplicationsResponse } from '../src/applications-response.js';

// The R1 entry of TC-R1-23-11.
const ITEM = {
  driveCode: 'wbp_cons_2024',
  names: {
    en: 'WBP Constable / Lady Constable 2024',
    bn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
  applicationNo: 'WC000001',
  state: 'submitted',
  paymentState: 'not_required',
  changedAt: '2024-03-10T06:30:00.000Z',
  nextAction: { kind: 'download', href: '/drives/wbp_cons_2024/apply?section=submitted' },
};

describe('parseApplicationsResponse', () => {
  it('R1-23 L4 a good answer passes and an unknown key is dropped', () => {
    expect(parseApplicationsResponse({ applications: [{ ...ITEM, extra: 1 }] })).toStrictEqual({
      applications: [ITEM],
    });
    const held = {
      ...ITEM,
      state: 'held',
      paymentState: null,
      applicationNo: null,
      nextAction: { kind: 'none' },
    };
    expect(parseApplicationsResponse({ applications: [held] })).toStrictEqual({
      applications: [held],
    });
    const pay = { ...ITEM, paymentState: 'pending', nextAction: { kind: 'pay', inactive: true } };
    expect(parseApplicationsResponse({ applications: [pay] })).toStrictEqual({
      applications: [pay],
    });
    expect(parseApplicationsResponse({ applications: [] })).toStrictEqual({ applications: [] });
  });

  it('R1-23 L4 another shape gives null', () => {
    const bad: unknown[] = [
      { items: [] },
      { applications: [{ driveCode: 'x' }] },
      { applications: [{ ...ITEM, changedAt: '10 March' }] },
      { applications: [{ ...ITEM, nextAction: { kind: 'open' } }] },
      { applications: [{ ...ITEM, nextAction: { kind: 'download' } }] },
      {
        applications: [{ ...ITEM, nextAction: { kind: 'continue', href: 'https://evil.example' } }],
      },
      { applications: [{ ...ITEM, nextAction: { kind: 'continue', href: '//evil.example' } }] },
      { applications: [{ ...ITEM, names: { en: 'A' } }] },
      null,
      'x',
    ];
    for (const value of bad) {
      expect(parseApplicationsResponse(value), JSON.stringify(value)).toBeNull();
    }
  });
});
