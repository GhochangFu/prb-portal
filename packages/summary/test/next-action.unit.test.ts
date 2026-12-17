// R1-23: the next action of an application on "My applications" (design 6.4, 6.2 zero-fee
// paragraph). The function reads only its input: no database, no clock.
import { describe, expect, it } from 'vitest';
import { applicationKindOf, nextActionOf, type NextActionInput } from '../src/next-action.js';

const DRAFT_OPEN: NextActionInput = {
  driveCode: 'wbp_si_2024',
  state: 'draft',
  paymentState: null,
  windowOpen: true,
  pdfHref: null,
};

const COMPLETE: NextActionInput = {
  driveCode: 'wbp_cons_2024',
  state: 'submitted',
  paymentState: 'not_required',
  windowOpen: true,
  pdfHref: null,
};

const DOWNLOAD_CONF = { kind: 'download', href: '/drives/wbp_cons_2024/apply?section=submitted' };

describe('nextActionOf', () => {
  it('TC-R1-23-01 a draft in an open window gives continue', () => {
    expect(nextActionOf(DRAFT_OPEN)).toStrictEqual({
      kind: 'continue',
      href: '/drives/wbp_si_2024/apply',
    });
  });

  it('TC-R1-23-02 submitted and not_required gives download to the confirmation page', () => {
    const out = nextActionOf(COMPLETE);
    expect(out).toStrictEqual(DOWNLOAD_CONF);
    expect(out.kind).not.toBe('pay');
  });

  it('TC-R1-23-03 submitted and paid gives the same download', () => {
    expect(nextActionOf({ ...COMPLETE, paymentState: 'paid' })).toStrictEqual(DOWNLOAD_CONF);
  });

  it('TC-R1-23-04 the PDF link when it exists', () => {
    expect(
      nextActionOf({ ...COMPLETE, pdfHref: '/drives/wbp_cons_2024/application/pdf' }),
    ).toStrictEqual({ kind: 'download', href: '/drives/wbp_cons_2024/application/pdf' });
    expect(nextActionOf({ ...COMPLETE, pdfHref: '' })).toStrictEqual(DOWNLOAD_CONF);
  });

  it('R1-23 P3 a PDF link that is not a portal path is not used', () => {
    expect(nextActionOf({ ...COMPLETE, pdfHref: '//evil.example/x' })).toStrictEqual(DOWNLOAD_CONF);
    expect(nextActionOf({ ...COMPLETE, pdfHref: 'https://evil.example/x' })).toStrictEqual(
      DOWNLOAD_CONF,
    );
  });

  it('TC-R1-23-05 submitted and pending gives an inactive pay with no href', () => {
    const input: NextActionInput = {
      driveCode: 'kp_cons_2024',
      state: 'submitted',
      paymentState: 'pending',
      windowOpen: false,
      pdfHref: null,
    };
    const out = nextActionOf(input);
    expect(out).toStrictEqual({ kind: 'pay', inactive: true });
    expect('href' in out).toBe(false);
    expect(nextActionOf({ ...input, windowOpen: true })).toStrictEqual({
      kind: 'pay',
      inactive: true,
    });
  });

  it('TC-R1-23-06 a draft in a closed window gives none', () => {
    expect(nextActionOf({ ...DRAFT_OPEN, windowOpen: false })).toStrictEqual({ kind: 'none' });
  });

  it('TC-R1-23-08 a submitted application keeps download after the close', () => {
    expect(nextActionOf({ ...COMPLETE, windowOpen: false })).toStrictEqual(DOWNLOAD_CONF);
  });

  const UNKNOWN: readonly (readonly [string | null, string | null, boolean])[] = [
    ['held', 'not_required'],
    ['submitted', null],
    ['submitted', 'failed'],
    [null, null],
    ['', ''],
    ['SUBMITTED', 'not_required'],
    ['submitted', 'NOT_REQUIRED'],
  ].flatMap(([state, paymentState]) => [
    [state ?? null, paymentState ?? null, true] as const,
    [state ?? null, paymentState ?? null, false] as const,
  ]);

  it.each(UNKNOWN)(
    'TC-R1-23-09 an unknown state or payment state gives none (%j, %j, open %j)',
    (state, paymentState, windowOpen) => {
      let out: unknown;
      expect(() => {
        out = nextActionOf({ ...COMPLETE, state, paymentState, windowOpen });
      }).not.toThrow();
      expect(out).toStrictEqual({ kind: 'none' });
    },
  );

  it('TC-R1-23-10 (pure) the same input gives equal outputs and the input does not change', () => {
    for (const input of [DRAFT_OPEN, COMPLETE, { ...COMPLETE, paymentState: 'pending' }]) {
      const frozen = Object.freeze({ ...input });
      const copy = { ...frozen };
      const first = nextActionOf(frozen);
      const second = nextActionOf(frozen);
      expect(second).toStrictEqual(first);
      expect(second).not.toBe(first);
      expect(frozen).toStrictEqual(copy);
    }
  });
});

describe('applicationKindOf', () => {
  it('TC-R1-23-09 (kind) 1 rule for the state text and the next action', () => {
    expect(applicationKindOf('draft', null)).toBe('draft');
    expect(applicationKindOf('submitted', 'not_required')).toBe('complete');
    expect(applicationKindOf('submitted', 'paid')).toBe('complete');
    expect(applicationKindOf('submitted', 'pending')).toBe('feeDue');
    expect(applicationKindOf('submitted', null)).toBe('other');
    expect(applicationKindOf('submitted', 'PAID')).toBe('other');
    expect(applicationKindOf('held', 'not_required')).toBe('other');
    expect(applicationKindOf(null, null)).toBe('other');
  });
});

describe('the next action of a held, a cancelled and a released application (R1-68)', () => {
  it('TC-R1-68-75 held and cancelled have no action; a released application has the download', () => {
    for (const windowOpen of [true, false]) {
      const input = { ...COMPLETE, windowOpen };
      expect(nextActionOf({ ...input, state: 'held' })).toStrictEqual({ kind: 'none' });
      expect(nextActionOf({ ...input, state: 'cancelled' })).toStrictEqual({ kind: 'none' });
      expect(nextActionOf({ ...input, state: 'submitted' })).toStrictEqual(DOWNLOAD_CONF);
    }
    expect(applicationKindOf('cancelled', 'not_required')).toBe('cancelled');
    expect(applicationKindOf('held', 'not_required')).toBe('other');
  });
});
