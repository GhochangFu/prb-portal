// The audit acceptance test of the contact change by staff (R1-105) and of the staff lock of a
// candidate account (R1-116), of the search of the saved messages (R1-114), for the staff member and for the candidate (R1-36).
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import {
  CANDIDATE_PAGE,
  CANDIDATE_PASSWORD,
  CONTACT_REQUESTS,
  FIND,
  atSeconds,
  create,
  createBody,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import {
  PERSON_1,
  expectInvalid,
  postComplete,
  seedApplication,
  sendCodes,
} from './contact-request-world.js';
import {
  APP1,
  CODE,
  M1,
  MAIL1,
  N1_TEXT,
  eventsAfter,
  found as foundMessages,
  given,
} from './messages-world.js';

const world = useContactAdminWorld();
const log = useAcceptance('contact', () => world().pg);

const OWN_REQUEST = '/candidate/v1/account/contact-request';
const LOCKS = '/admin/v1/candidate-locks';

describe('the contact change by staff and the staff lock in the audit log', () => {
  it('TC-R1-36-04 (c) a request is made, read, cancelled, refused, completed and ended by a hold', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const staff = await w.signedIn(m, 'PA1');
    const admin = await w.signedIn(m, 'SA1');
    const c = await w.c();
    const made = async (seconds: number, newMobile: string): Promise<string> => {
      atSeconds(w, seconds);
      const res = await create(m, staff.cookie, createBody(a1.id, 'mobile', { newMobile }));
      expect(res.status, res.text).toBe(201);
      return (res.body as { id: string }).id;
    };

    const { cookie } = staff;
    const found = await m.send('post', FIND, {
      cookie,
      body: { kind: 'registration_no', value: PERSON_1.registrationNo },
    });
    expect(found.status, found.text).toBe(200);
    expect((await m.send('get', `${CANDIDATE_PAGE}/${a1.id}`, { cookie })).status).toBe(200);

    const first = await made(0, '9876511111');
    expect((await m.send('get', CONTACT_REQUESTS, { cookie: admin.cookie })).status).toBe(200);
    const one = await m.send('get', `${CONTACT_REQUESTS}/${first}`, { cookie: admin.cookie });
    expect(one.status, one.text).toBe(200);
    expect((await postComplete(c, PERSON_1, await sendCodes(w, c, PERSON_1))).status).toBe(204);

    const second = await made(60, '9876522222');
    const cancelled = await m.send('post', `${CONTACT_REQUESTS}/${second}/cancel`, {
      cookie: admin.cookie,
      body: { reason: 'Wrong person at the desk' },
    });
    expect(cancelled.status, cancelled.text).toBe(204);

    await made(120, '9876522222');
    const session = await w.login(c, PERSON_1.registrationNo, CANDIDATE_PASSWORD);
    expect((await c.send('get', OWN_REQUEST, { cookie: session })).status).toBe(200);
    expect((await c.send('post', `${OWN_REQUEST}/refuse`, { cookie: session })).status).toBe(204);

    await made(180, '9876522222');
    const codes = await sendCodes(w, c, PERSON_1);
    await seedApplication(w, a1.id, 'held');
    expectInvalid(await postComplete(c, PERSON_1, codes));
  });

  it('TC-R1-36-04 (d) a super admin reads, sets and ends the lock of a candidate account', async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    const lock = `${LOCKS}/${a1.id}`;
    expect((await m.send('get', lock, { cookie })).status).toBe(200);
    for (const kind of ['lock', 'unlock']) {
      const res = await m.send('post', `${lock}/${kind}`, {
        cookie,
        body: { reason: 'Taken over, ticket 7120' },
      });
      expect(res.status, res.text).toBe(204);
    }
  });

  it('TC-R1-36-09 (j) each kind of the message search shows, with no search text and no message', async () => {
    const w = world();
    const { m, pa1 } = await given(w);
    const events = await eventsAfter(w, async () => {
      expect((await foundMessages(m, pa1, 'mobile', M1)).items).toHaveLength(1);
      expect((await foundMessages(m, pa1, 'email', MAIL1)).items).toHaveLength(1);
      expect((await foundMessages(m, pa1, 'application_no', APP1)).items).toHaveLength(2);
    });
    expect(events).toHaveLength(3);
    const text = JSON.stringify(events);
    for (const secret of [M1, MAIL1, APP1, CODE, N1_TEXT]) expect(text).not.toContain(secret);
  });

  it('TC-R1-36-04 (e) each function of the contact change and of the lock is proved', () => {
    log.expectAreaProved();
  });
});
