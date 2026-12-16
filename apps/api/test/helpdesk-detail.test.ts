// The detail of 1 candidate in the helpdesk (R1-25, design §11.2 item 4): GET
// /admin/v1/helpdesk/candidates/:candidateId gives the profile view of @prb/profile with no change,
// and the visible applications with their checked files. Each read writes 1 audit event
// helpdesk.candidate_read; a refused read writes none.
import { checkAuditChain } from '@prb/audit';
import { sha } from '@prb/files/test-support';
import { MIGRATOR, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { contactToken, sendOf } from './account-flows.js';
import { CODE_PATTERN } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  FILE_SEEDS,
  G,
  HW,
  S,
  T0,
  useHelpdeskWorld,
  type HIds,
  type HelpdeskWorld,
  type SeededFile,
  type HFile,
} from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();

const CENTRAL = 'prb_central';
const CONTACT_CHANGE = '/candidate/v1/account/contact-change';
const NEW_MOBILE = '9876543299';

async function signedInSA1() {
  const w = world();
  const ids = await w.hw();
  const { m, cookie, seeded } = await w.signedIn('SA1');
  return { w, ids, m, cookie, seeded };
}

// The created_at of the account (ISO text).
async function registeredAtOf(w: HelpdeskWorld, id: string): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ at: Date }>(
      'select created_at as at from public.candidate_account where id = $1',
      [id],
    );
    const at = result.rows[0]?.at;
    if (at === undefined) throw new Error('no account');
    return at.toISOString();
  });
}

// The file item of a seeded file (the label of the slot).
function itemOf(name: HFile, label: { en: string; bn: string }) {
  const seed = FILE_SEEDS[name];
  return {
    slot: seed.slot,
    label,
    contentType: seed.contentType,
    sizeBytes: seed.bytes().length,
    checkedAt: seed.checkedAt,
  };
}

const PHOTOGRAPH = { en: 'Photograph', bn: 'ছবি' };
const SIGNATURE = { en: 'Signature', bn: 'স্বাক্ষর' };
const MADHYAMIK = { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' };

// The token of a Cookie header text <name>=<token>.
function tokenOfCookie(cookie: string): string {
  return cookie.slice(cookie.indexOf('=') + 1).split(';')[0] ?? '';
}

// The contact change of the mobile number of H1 (R1-06): the 2 tokens, then the change.
async function changeMobileOfH1(w: HelpdeskWorld): Promise<void> {
  await w.startW();
  const c = await w.c();
  const cookie = await w.login(c, HW.H1.mobile, CANDIDATE_PASSWORD);
  const send = sendOf(c);
  const oldToken = await contactToken(w, send, cookie, {
    channel: 'sms',
    target: 'old',
    newValue: NEW_MOBILE,
    to: HW.H1.mobile,
  });
  const newToken = await contactToken(w, send, cookie, {
    channel: 'sms',
    target: 'new',
    newValue: NEW_MOBILE,
    to: NEW_MOBILE,
    oldToken,
  });
  const done = await c.send('post', CONTACT_CHANGE, {
    cookie,
    body: { channel: 'sms', newValue: NEW_MOBILE, oldToken, newToken },
  });
  expect(done.status, done.text).toBe(204);
}

function expectDetail(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
}

describe('the helpdesk detail', () => {
  it('TC-R1-25-22 the candidate ID in the path: no account, no application, bad forms', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    const before = await w.counts();
    expectError(
      await G(m, cookie, '11111111-1111-4111-8111-111111111111'),
      404,
      'candidate_not_found',
    );
    const h4 = await G(m, cookie, ids.H4);
    expectDetail(h4);
    expect(h4.body).toMatchObject({ candidateId: ids.H4, applications: [] });
    expect(
      (h4.body as { profile: { personal: { fatherName: unknown } } }).profile.personal,
    ).toMatchObject({ fatherName: null });
    const upper = await G(m, cookie, ids.H1.toUpperCase());
    expectDetail(upper);
    expect((upper.body as { candidateId: string }).candidateId).toBe(ids.H1);
    for (const value of [
      'abc',
      `${ids.H1}%20`,
      encodeURIComponent("' or 1=1--"),
      '00000000-0000-0000-0000-000000000000',
    ]) {
      const res = await G(m, cookie, value);
      expectError(res, 400, 'bad_request');
    }
    // A query parameter: 400.
    expectError(await G(m, cookie, ids.H1, '?fields=all'), 400, 'bad_request');
    const after = await w.counts();
    expect(after['prb_central.audit_event']).toBe((before['prb_central.audit_event'] ?? 0) + 2);
    expect(after['prb_central.audit_change']).toBe(before['prb_central.audit_change']);
    expect((await w.helpdeskEvents()).map((row) => row.object_id)).toEqual([ids.H4, ids.H1]);
  });

  it('TC-R1-25-36 the detail of H1: the profile, the applications and the checked files', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    await w.profiles(ids);
    await w.files(ids);
    const res = await G(m, cookie, ids.H1);
    expectDetail(res);
    const body = res.body as {
      candidateId: string;
      registrationNo: string;
      registeredAt: string;
      profile: { contact: unknown; aadhaar: unknown };
      applications: unknown[];
    };
    expect(Object.keys(body)).toEqual([
      'candidateId',
      'registrationNo',
      'registeredAt',
      'profile',
      'applications',
    ]);
    expect(body.candidateId).toBe(ids.H1);
    expect(body.registrationNo).toBe('WBPRB26R0000001');
    expect(body.registeredAt).toBe(await registeredAtOf(w, ids.H1));
    expect(body.profile.contact).toStrictEqual({
      mobile: '9876543210',
      email: 'ananya.mondal@example.com',
    });
    expect(body.profile.aadhaar).toStrictEqual({ last4: '0124' });
    expect(body.applications).toStrictEqual([
      {
        driveCode: 'wbpc26',
        applicationNo: null,
        applicationState: 'draft',
        paymentState: null,
        changedAt: '2026-12-16T08:00:00.000Z',
        files: [],
      },
      {
        driveCode: 'kpsi26',
        applicationNo: 'KS26000001',
        applicationState: 'submitted',
        paymentState: 'not_required',
        changedAt: '2026-12-15T10:00:00.000Z',
        files: [itemOf('FP', PHOTOGRAPH), itemOf('FS', SIGNATURE), itemOf('FD', MADHYAMIK)],
      },
    ]);
    expect(itemOf('FP', PHOTOGRAPH)).toMatchObject({ sizeBytes: 38211, contentType: 'image/jpeg' });
    expect(itemOf('FS', SIGNATURE)).toMatchObject({ sizeBytes: 20480, contentType: 'image/jpeg' });
    expect(itemOf('FD', MADHYAMIK)).toMatchObject({
      sizeBytes: 204800,
      contentType: 'application/pdf',
    });
    expect(T0).toBe(Date.parse('2026-12-16T10:00:00.000Z'));
  });

  it('TC-R1-25-37 the profile of the detail is the body of GET /candidate/v1/profile of H1', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    const { h1Cookie } = await w.profiles(ids);
    const own = await w.getProfile(h1Cookie);
    expect(own.status, own.text).toBe(200);
    const res = await G(m, cookie, ids.H1);
    expectDetail(res);
    const profile = (res.body as { profile: unknown }).profile;
    expect(profile).toStrictEqual(own.body);
    // The same keys in the same order, at each depth.
    expect(JSON.stringify(profile)).toBe(JSON.stringify(own.body));
    expect((profile as { version: number }).version).toBe(
      (own.body as { version: number }).version,
    );
  });

  it('TC-R1-25-39 no body has a password hash, an OTP, a session token, a file key or a setting', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    const { h1Cookie } = await w.profiles(ids);
    const files = await w.files(ids);
    // H1 asks for an OTP of a contact change (R1-06) and has a session.
    await w.startW();
    const c = await w.c();
    const verificationToken = await contactToken(w, sendOf(c), h1Cookie, {
      channel: 'sms',
      target: 'old',
      newValue: NEW_MOBILE,
      to: HW.H1.mobile,
    });
    const codes = w.fs.sent
      .map((message) => CODE_PATTERN.exec(message.text)?.[1])
      .filter((code) => code !== undefined);
    expect(codes.length).toBeGreaterThanOrEqual(1);

    const detail = await G(m, cookie, ids.H1);
    expectDetail(detail);
    const search = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    expect(search.status, search.text).toBe(200);

    const settings = Object.entries({ ...process.env, ...w.env })
      .filter(([name]) => name.startsWith('FILES_S3_') || name.startsWith('AADHAAR_ENC_'))
      .flatMap(([, value]) => (value ?? '').split(/[,:]/))
      .filter((value) => value.length >= 8);
    const seeded: SeededFile[] = Object.values(files);
    const secrets = [
      '$argon2id$',
      'password',
      'files/',
      'X-Amz-',
      verificationToken,
      tokenOfCookie(h1Cookie),
      tokenOfCookie(cookie),
      ...codes,
      ...seeded.map((file) => file.objectKey.split('/')[2] ?? 'no upload ID'),
      ...seeded.map((file) => file.objectKey),
      ...settings,
    ];
    const shas = Object.values(FILE_SEEDS).map((seed) => sha(seed.bytes()));
    for (const res of [detail, search]) {
      for (const secret of [...secrets, ...shas]) {
        expect(res.text.includes(secret), secret.slice(0, 12)).toBe(false);
      }
    }
  });

  it('TC-R1-25-40 a deleted row does not show in the detail or the search', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    // As the copy job of R1-04 (a test change, no trigger runs).
    await w.pg.guardOff(CENTRAL, async (c) => {
      await c.query(
        "update public.candidate_summary set deleted = true, candidate_id = null where drive_code = 'kpsi26' and candidate_id = $1",
        [ids.H6],
      );
    });
    const detail = await G(m, cookie, ids.H6);
    expectDetail(detail);
    expect((detail.body as { applications: unknown[] }).applications).toEqual([]);
    const search = await S(m, cookie, { kind: 'application_no', value: 'KS26000003' });
    expect(search.status, search.text).toBe(200);
    expect((search.body as { items: unknown[] }).items).toEqual([]);
  });

  it('TC-R1-25-42 a read while the candidate saves the profile does not wait and gives 1 snapshot', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    await w.profiles(ids);
    const start = await G(m, cookie, ids.H1);
    expectDetail(start);
    const v = (start.body as { profile: { version: number } }).profile.version;
    const oldName = 'SUBRATA MONDAL';
    const newName = 'SUBHAS MONDAL';
    type Personal = { version: number; personal: { fatherName: string } };
    const first = await withLogin(w.pg, MIGRATOR, CENTRAL, async (client) => {
      await client.query('begin');
      try {
        await client.query(
          "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
        );
        await client.query(
          'update candidate_profile set father_name = $2, version = version + 1 where account_id = $1',
          [ids.H1, newName],
        );
        const startedAt = Date.now();
        const res = await G(m, cookie, ids.H1);
        expect(Date.now() - startedAt).toBeLessThan(2000);
        await client.query('commit');
        return res;
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    });
    expectDetail(first);
    const firstProfile = (first.body as { profile: Personal }).profile;
    expect(firstProfile.version).toBe(v);
    expect(firstProfile.personal.fatherName).toBe(oldName);
    const second = await G(m, cookie, ids.H1);
    expectDetail(second);
    const secondProfile = (second.body as { profile: Personal }).profile;
    expect(secondProfile.version).toBe(v + 1);
    expect(secondProfile.personal.fatherName).toBe(newName);
  });

  it('TC-R1-25-43 the detail and the search after a change of the mobile number', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    const first = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    expect(
      (first.body as { items: { candidateId: string }[] }).items.map((i) => i.candidateId),
    ).toEqual([ids.H1]);
    await changeMobileOfH1(w);
    const second = await S(m, cookie, { kind: 'mobile', value: '9876543210' });
    expect(second.status, second.text).toBe(200);
    expect((second.body as { items: unknown[] }).items).toEqual([]);
    const third = await S(m, cookie, { kind: 'mobile', value: NEW_MOBILE });
    expect(third.status, third.text).toBe(200);
    expect((third.body as { items: unknown[] }).items).toMatchObject([
      { candidateId: ids.H1, mobile: '98XXXXX299' },
    ]);
    const detail = await G(m, cookie, ids.H1);
    expectDetail(detail);
    expect(
      (detail.body as { profile: { contact: { mobile: string } } }).profile.contact.mobile,
    ).toBe(NEW_MOBILE);
    expect((await w.helpdeskEvents()).map((row) => row.action)).toEqual([
      'helpdesk.search',
      'helpdesk.search',
      'helpdesk.search',
      'helpdesk.candidate_read',
    ]);
  });

  it('TC-R1-25-52 a detail read of PU1 writes 1 audit event with the drives of the answer', async () => {
    const w = world();
    const ids: HIds = await w.hw();
    const { m, cookie, seeded } = await w.signedIn('PU1');
    const before = await w.counts();
    const res = await G(m, cookie, ids.H1);
    expectDetail(res);
    // PU1 sees only kpsi26.
    expect(
      (res.body as { applications: { driveCode: string }[] }).applications.map(
        (application) => application.driveCode,
      ),
    ).toEqual(['kpsi26']);
    const events = await w.helpdeskEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'helpdesk.candidate_read',
      object_type: 'candidate',
      object_id: ids.H1,
      new_value: { drives: ['kpsi26'] },
      old_value: null,
      actor_id: seeded.account.id,
      actor_role: 'prb_user',
      request_id: res.headers['x-request-id'],
    });
    const after = await w.counts();
    expect(after['prb_central.audit_event']).toBe((before['prb_central.audit_event'] ?? 0) + 1);
    expect(after['prb_central.audit_change']).toBe(before['prb_central.audit_change']);
  });

  it('TC-R1-25-56 10 requests at the same time give 10 events and a good hash chain', async () => {
    const w = world();
    const ids = await w.hw();
    const sa1 = await w.signedIn('SA1');
    const pu1 = await w.signedIn('PU1');
    const answers = await Promise.all([
      ...Array.from({ length: 5 }, () =>
        S(sa1.m, sa1.cookie, { kind: 'mobile', value: '9876543210' }),
      ),
      ...Array.from({ length: 5 }, () => G(pu1.m, pu1.cookie, ids.H1)),
    ]);
    for (const res of answers) expect(res.status, res.text).toBe(200);
    const searches = answers.slice(0, 5).map((res) => JSON.stringify(res.body));
    const details = answers.slice(5).map((res) => JSON.stringify(res.body));
    expect(new Set(searches).size).toBe(1);
    expect(new Set(details).size).toBe(1);
    const events = await w.helpdeskEvents();
    expect(events).toHaveLength(10);
    expect(new Set(events.map((row) => row.request_id)).size).toBe(10);
    expect(events.filter((row) => row.action === 'helpdesk.candidate_read')).toHaveLength(5);
    await w.pg.link();
    const check = await checkAuditChain({
      url: w.pg.appUrl,
      database: CENTRAL,
      table: 'audit_event',
    });
    expect(check).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  });
});
