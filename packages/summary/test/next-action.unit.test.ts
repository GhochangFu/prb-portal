// R1-23: the next action of an application on "My applications" (design 6.4, 6.2 zero-fee
// paragraph). The function reads only its input: no database, no clock.
import { describe, expect, it } from 'vitest';
import { parseApplicationsResponse } from '../src/applications-response.js';
import {
  applicationKindOf,
  editHref,
  nextActionOf,
  type NextActionInput,
} from '../src/next-action.js';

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

// R1-22 (item plan P21): the link "Edit the application" of a complete application while the edit
// window of its drive is open. The API gives `open` from the published facts and `editsLeft` =
// maxEdits (the summary has no edit count).
describe('the edit link of the next action (R1-22)', () => {
  const EDIT_COMPLETE: NextActionInput = { ...COMPLETE, driveCode: 't_edit_2024' };
  const EDIT_HREF = '/drives/t_edit_2024/apply?section=edit';
  const DOWNLOAD_EDIT = { kind: 'download', href: '/drives/t_edit_2024/apply?section=submitted' };

  it('TC-R1-22-80 a complete application in an open edit window with an edit left gets the edit link', () => {
    // (a)
    expect(nextActionOf({ ...EDIT_COMPLETE, edit: { open: true, editsLeft: 1 } })).toStrictEqual({
      ...DOWNLOAD_EDIT,
      edit: EDIT_HREF,
    });
    expect(editHref('t_edit_2024')).toBe(EDIT_HREF);
    // (b), (c): download with no key edit.
    for (const edit of [
      { open: true, editsLeft: 0 },
      { open: false, editsLeft: 1 },
    ]) {
      const out = nextActionOf({ ...EDIT_COMPLETE, edit });
      expect(out).toStrictEqual(DOWNLOAD_EDIT);
      expect('edit' in out).toBe(false);
    }
    // (d) a draft: continue with no key edit.
    const draft = nextActionOf({
      ...EDIT_COMPLETE,
      state: 'draft',
      paymentState: null,
      edit: { open: true, editsLeft: 1 },
    });
    expect(draft).toStrictEqual({ kind: 'continue', href: '/drives/t_edit_2024/apply' });
    // (e) a held application: none.
    expect(
      nextActionOf({ ...EDIT_COMPLETE, state: 'held', edit: { open: true, editsLeft: 1 } }),
    ).toStrictEqual({ kind: 'none' });
    // A fee that is due: no edit link.
    expect(
      nextActionOf({
        ...EDIT_COMPLETE,
        paymentState: 'pending',
        edit: { open: true, editsLeft: 1 },
      }),
    ).toStrictEqual({ kind: 'pay', inactive: true });
    // With no edit input each result of R1-23 stays.
    expect(nextActionOf(COMPLETE)).toStrictEqual(DOWNLOAD_CONF);
  });

  it('TC-R1-22-80 the answer schema takes the edit link of a download and refuses another site', () => {
    const item = {
      driveCode: 't_edit_2024',
      names: { en: 'T', bn: 'T' },
      applicationNo: 'TE24000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: '2024-04-10T06:30:00.000Z',
      nextAction: { ...DOWNLOAD_EDIT, edit: EDIT_HREF },
    };
    expect(parseApplicationsResponse({ applications: [item] })).toStrictEqual({
      applications: [item],
    });
    expect(
      parseApplicationsResponse({
        applications: [{ ...item, nextAction: { ...DOWNLOAD_EDIT, edit: '//evil.example/x' } }],
      }),
    ).toBeNull();
  });
});
