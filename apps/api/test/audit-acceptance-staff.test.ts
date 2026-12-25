// The audit acceptance test of the staff accounts (R1-36): the log-in with the second factor, the
// own account, the password reset and the pages of the super admin.
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { step1Of, wrongCodes } from './login-lock-staff-world.js';
import { N1, resetApp, resetTo } from './staff-reset-world.js';
import {
  D1,
  ENROL,
  ENROL_VERIFY,
  ME,
  Q8,
  Q9,
  SECOND_FACTOR,
  SESSION,
  STAFF,
  code,
  useStaffWorld,
  type Seeded,
} from './staff-world.js';

const world = useStaffWorld();
const log = useAcceptance('staff', () => world().pg);

const RENEW = `${SECOND_FACTOR}/renew`;
const REASON = 'Order 12/2026';
const WRONG_LOGINS = 5; // the 5th sets a delay (R1-46)

function secretOf(seeded: Seeded): string {
  if (seeded.totpSecret === null) throw new Error('no 2FA');
  return seeded.totpSecret;
}

describe('the functions of the staff accounts in the audit log', () => {
  it('TC-R1-36-07 (a) the first log-in, the recovery code, the renew, the own password and the log out', async () => {
    const w = world();
    const m = await w.m();
    const seeded = await w.seedAccount({
      email: 'pu5@prb.example.test',
      name: 'PIYALI SEN',
      role: 'prb_user',
      enrolled: false,
      password: Q8,
    });
    const { pending: enrolling } = await w.step1(m, seeded);
    if (enrolling === undefined) throw new Error('no pending login');
    const begun = await m.send('post', ENROL, { cookie: enrolling, body: {} });
    expect(begun.status, begun.text).toBe(200);
    const { secret } = begun.body as { secret: string };
    const [bad = ''] = wrongCodes(secret, w.step(), 1);
    const notYet = await m.send('post', ENROL_VERIFY, { cookie: enrolling, body: { code: bad } });
    expect(notYet.status).toBe(401);
    const first = await w.enrol(m, seeded);
    const { cookie } = first;
    for (const path of [ME, SESSION, '/admin/v1/meta']) {
      expect((await m.send('get', path, { cookie })).status, path).toBe(200);
    }
    expect((await m.send('post', `${SESSION}/extend`, { cookie })).status).toBe(200);

    w.at(60);
    const [wrong = ''] = wrongCodes(first.secret, w.step(), 1);
    const refused = await m.send('post', RENEW, { cookie, body: { code: wrong } });
    expect(refused.status).toBe(401);
    const renewed = await m.send('post', RENEW, {
      cookie,
      body: { code: code(first.secret, w.step()) },
    });
    expect(renewed.status, renewed.text).toBe(204);

    const change = (currentPassword: string): ReturnType<typeof m.send> =>
      m.send('put', `${ME}/password`, { cookie, body: { currentPassword, newPassword: Q9 } });
    expect((await change(N1)).status).toBe(422);
    const changed = await change(Q8);
    expect(changed.status, changed.text).toBe(204);

    // A log-in with a recovery code, then the log out.
    w.at(120);
    const { pending } = await w.step1(m, seeded, { password: Q9 });
    if (pending === undefined) throw new Error('no pending login');
    const used = await m.send('post', SECOND_FACTOR, {
      cookie: pending,
      body: { recoveryCode: first.recoveryCodes[0] },
    });
    expect(used.status, used.text).toBe(204);
    const session = String(used.headers['set-cookie']).match(/__Host-prb_staff=[^;,]+/)?.[0] ?? '';
    expect((await m.send('delete', SESSION, { cookie: session })).status).toBe(204);
  });

  it('TC-R1-36-07 (b) the refused log-ins, the lock and the password reset', async () => {
    const w = world();
    const { m, jobs } = await resetApp(w);
    const pu1 = await w.seed('PU1');
    const sa1 = await w.seed('SA1');
    for (let n = 1; n <= WRONG_LOGINS; n += 1) {
      expect((await step1Of(m, pu1.account.email, Q9, '203.0.113.9')).status).toBe(401);
    }
    const { cookie } = { cookie: await w.login(m, sa1) };
    const unlocked = await m.send('post', `${STAFF}/${pu1.account.id}/login-unlock`, {
      cookie,
      body: { reason: REASON },
    });
    expect(unlocked.status, unlocked.text).toBe(204);
    const { pending } = await w.step1(m, pu1);
    if (pending === undefined) throw new Error('no pending login');
    const [wrong = ''] = wrongCodes(secretOf(pu1), w.step(), 1);
    const refused = await m.send('post', SECOND_FACTOR, {
      cookie: pending,
      body: { code: wrong },
    });
    expect(refused.status).toBe(401);
    const reset = await resetTo(m, jobs, pu1.account.email, N1);
    expect(reset.status, reset.text).toBe(204);
  });

  it('TC-R1-36-07 (c) a super admin makes, reads and changes a staff account', async () => {
    const w = world();
    const m = await w.m();
    const cookie = await w.login(m, await w.seed('SA1'));
    const made = await m.send('post', STAFF, {
      cookie,
      body: {
        email: 'pa9@prb.example.test',
        name: 'PALLAB DAS',
        role: 'prb_admin',
        reason: REASON,
      },
    });
    expect(made.status, made.text).toBe(201);
    const target = await w.seedAccount({
      email: 'pu6@prb.example.test',
      name: 'TAPAS ROY',
      role: 'prb_user',
      enrolled: true,
      password: Q8,
    });
    const one = `${STAFF}/${target.account.id}`;
    expect((await m.send('get', STAFF, { cookie })).status).toBe(200);
    expect((await m.send('get', one, { cookie })).status).toBe(200);
    const granted = await m.send('post', `${one}/permissions`, {
      cookie,
      body: { code: 'helpdesk.search', driveCode: D1, reason: REASON },
    });
    expect(granted.status, granted.text).toBe(201);
    const { grantId } = granted.body as { grantId: string };
    const steps: ['post' | 'put' | 'delete', string, Record<string, string>][] = [
      ['delete', `${one}/permissions/${grantId}`, {}],
      ['put', `${one}/role`, { role: 'prb_admin' }],
      ['post', `${one}/totp-reset`, {}],
      ['post', `${one}/disable`, {}],
      ['post', `${one}/enable`, {}],
    ];
    for (const [method, path, more] of steps) {
      const res = await m.send(method, path, { cookie, body: { reason: REASON, ...more } });
      expect(res.status, `${method} ${path} ${res.text}`).toBeLessThan(300);
    }
  });

  it('TC-R1-36-07 (d) each function of the staff accounts is proved', () => {
    log.expectAreaProved();
  });
});
