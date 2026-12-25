// The search of the saved messages by the staff (R1-114, owner decision D2 of 2026-12-23): by the
// mobile number, the e-mail address and the application number. The code of an OTP shows only
// after it ended.
import { FIND_BY_NO_LIMIT } from '@prb/summary';
import { describe, expect, it } from 'vitest';
import { seedSummary } from './applications-world.js';
import { atSeconds, iso, useContactAdminWorld } from './contact-request-admin-world.js';
import {
  APP1,
  M1,
  MAIL1,
  N1_SUBJECT,
  N1_TEXT,
  OTHER,
  application,
  clearMessages,
  found,
  given,
  idsOf,
  saveMessages,
} from './messages-world.js';

const world = useContactAdminWorld();

// The item S1 of the answer at T0.
const s1Item = (id: string) => ({
  id,
  queuedAt: iso(-300),
  finishedAt: iso(-300),
  channel: 'sms',
  templateCode: 'otp_registration_sms',
  recipient: '98******01',
  status: 'sent',
  provider: 'fake',
  providerMessageId: 'fake-1',
  errorCode: null,
  subject: null,
  text: null,
  textState: 'code_live',
  codeEndsAt: iso(360),
});

describe('the search of the saved messages', () => {
  it('TC-R1-114-14 finds the messages to a mobile number in each form of the number', async () => {
    const { m, pa1, s1 } = await given(world());
    for (const value of [M1, '+91 98765-00001', `91${M1}`, `0${M1}`]) {
      expect(await found(m, pa1, 'mobile', value), value).toStrictEqual({
        kind: 'mobile',
        applicationFound: null,
        more: false,
        items: [s1Item(s1)],
      });
    }
  });

  it('TC-R1-114-15 finds the messages to an e-mail address, with the subject and the text', async () => {
    const { m, pa1, n1 } = await given(world());
    for (const value of [MAIL1, '  A1@Example.TEST ']) {
      expect(await found(m, pa1, 'email', value), value).toStrictEqual({
        kind: 'email',
        applicationFound: null,
        more: false,
        items: [
          {
            ...s1Item(n1),
            queuedAt: iso(-360),
            finishedAt: iso(-360),
            channel: 'email',
            templateCode: 'application_complete_email_en',
            recipient: 'a1***@example.test',
            subject: N1_SUBJECT,
            text: N1_TEXT,
            textState: 'shown',
            codeEndsAt: null,
          },
        ],
      });
    }
  });

  it('TC-R1-114-16 finds the messages to the candidate of an application number', async () => {
    const { m, pa1, s1, n1 } = await given(world());
    for (const value of [APP1, '  ks26000001 ']) {
      const answer = await found(m, pa1, 'application_no', value);
      expect(answer).toMatchObject({
        kind: 'application_no',
        applicationFound: true,
        more: false,
      });
      expect(idsOf(answer)).toEqual([s1, n1]);
    }
  });

  it('TC-R1-114-17 a number in 2 drives gives the messages of each candidate 1 time', async () => {
    const w = world();
    const { m, a1, a2, pa1, s1, n1 } = await given(w);
    const [other] = await saveMessages(w, { ...OTHER, queuedAt: iso(-320) });
    await seedSummary(w, [application(a2, { driveCode: 'wbpc26' })]);
    const both = await found(m, pa1, 'application_no', APP1);
    expect(idsOf(both).slice(1)).toEqual([s1, other, n1]);
    expect(both.items).toHaveLength(4);

    await w.pg.guardOff('prb_central', (c) => c.query('delete from public.candidate_summary'));
    await seedSummary(w, [application(a1), application(a1, { driveCode: 'wbpc26' })]);
    expect(idsOf(await found(m, pa1, 'application_no', APP1))).toEqual([s1, n1]);
  });

  it('TC-R1-114-18 an unknown number, a deleted row and a candidate with no message', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const a4 = await w.candidate('A4');
    await seedSummary(w, [
      application(null, { applicationId: 8, applicationNo: 'KS26000098', deleted: true }),
      application(a4.id, { applicationId: 4, applicationNo: 'KS26000004' }),
    ]);
    await saveMessages(w, { ...OTHER, recipient: '', masked: 'x' });
    for (const [value, applicationFound] of [
      ['KS26000099', false],
      ['KS26000098', false],
      ['KS26000004', true],
    ] as const) {
      expect(await found(m, pa1, 'application_no', value), value).toStrictEqual({
        kind: 'application_no',
        applicationFound,
        more: false,
        items: [],
      });
    }
  });

  it('TC-R1-114-19 an application number finds the messages to the present contacts only', async () => {
    const w = world();
    const { m, pa1, s1, n1 } = await given(w);
    // A1 had this number before: the account now has 9876500001.
    const [old] = await saveMessages(w, {
      ...OTHER,
      recipient: '9876500009',
      masked: '98******09',
    });
    expect(idsOf(await found(m, pa1, 'application_no', APP1))).toEqual([s1, n1]);
    expect(idsOf(await found(m, pa1, 'mobile', '9876500009'))).toEqual([old]);
  });

  it('TC-R1-114-43 more is true when the number is in more than 50 applications', async () => {
    const w = world();
    const { m, a1, pa1, s1, n1 } = await given(w);
    const add = (from: number, to: number) =>
      seedSummary(
        w,
        Array.from({ length: to - from + 1 }, (_, index) =>
          application(a1, { driveCode: `d${String(from + index)}` }),
        ),
      );
    await add(2, FIND_BY_NO_LIMIT);
    const all = await found(m, pa1, 'application_no', APP1);
    expect([all.more, idsOf(all)]).toEqual([false, [s1, n1]]);
    await add(FIND_BY_NO_LIMIT + 1, FIND_BY_NO_LIMIT + 1);
    const cut = await found(m, pa1, 'application_no', APP1);
    expect([cut.more, idsOf(cut)]).toEqual([true, [s1, n1]]);
  });

  it('TC-R1-114-30 the code that the real worker sent shows only after it ended', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    await clearMessages(w);
    await w.startW();
    const target = { purpose: 'password_reset', channel: 'sms', recipient: M1 } as const;
    const asked = await w.otpService().requestOtp({ ...target, ip: '203.0.113.9' });
    expect(asked.status).toBe('accepted');
    await w.idle();
    const sent = w.fs.sent.at(-1)?.text ?? '';
    const code = /[0-9]{6}/.exec(sent)?.[0] ?? '';
    expect(code).toMatch(/^[0-9]{6}$/);

    for (const [kind, value] of [
      ['mobile', M1],
      ['application_no', APP1],
    ] as const) {
      for (const seconds of [0, 659.999]) {
        atSeconds(w, seconds);
        const answer = await found(m, pa1, kind, value);
        expect(answer.items).toHaveLength(1);
        expect(answer.items[0]).toMatchObject({
          textState: 'code_live',
          text: null,
          codeEndsAt: iso(660),
        });
        expect(JSON.stringify(answer)).not.toContain(code);
        expect(JSON.stringify(answer)).not.toContain('Dear');
      }
      atSeconds(w, 660);
      const answer = await found(m, pa1, kind, value);
      expect(answer.items[0]).toMatchObject({
        textState: 'shown',
        text: sent,
        codeEndsAt: null,
      });
    }
  });
});
