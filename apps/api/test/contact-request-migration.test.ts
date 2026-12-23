// R1-105: the self-service change of R1-06 stays as it is after the central migration
// 0031_contact_request (TC-R1-105-72, the part with the API): a change needs a used token for the
// old value and one for the new value. The trigger on candidate_account ends the open request of
// the account (lead decision L2).
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  P1,
  T0,
  expectError,
  useAccountWorld,
  type AccountWorld,
  type Row,
} from './account-world.js';
import { CONTACT_CHANGE, COOLDOWN_SECONDS, contactToken, sendOf } from './account-flows.js';

const world = useAccountWorld();

const OLD_MOBILE = '9876500001';
const NEW_MOBILE = '9876500003';

async function requestRow(w: AccountWorld): Promise<Row | undefined> {
  return w.central(async (client) => {
    const result = await client.query<Row>(
      'select r.state, r.end_reason, a.mobile from public.contact_request r join public.candidate_account a on a.id = r.account_id',
    );
    return result.rows[0];
  });
}

it('TC-R1-105-72 (self-service) 1 token of the new value gives 422, and 2 tokens give 204', async () => {
  const w = world();
  w.configure({ OTP_RECIPIENT_LIMIT: '20' });
  const account = await w.seedA1();
  await w.central(async (client) => {
    const staffId = randomUUID();
    const now = new Date(T0);
    await client.query(
      "insert into public.staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, 'Staff One', 'prb_admin', 'active', '$argon2id$v=19$m=19456,t=2,p=1$AAAA$AAAA', false, $3, $3)",
      [staffId, `${staffId}@prb.example.test`, now],
    );
    await client.query(
      "select public.contact_request_open($1, $2, 'mobile', '9876511111', null, 'madhyamik_admit', 'WB-REF-77812', 'Phone lost', $3, null, 10, $4)",
      [randomUUID(), account.id, staffId, now],
    );
  });
  await w.startW();
  const c = await w.c();
  const cookie = await w.login(c, OLD_MOBILE, P1);
  let seconds = 0;
  const token = (target: 'old' | 'new', oldToken?: string): Promise<string> =>
    contactToken(
      w,
      sendOf(c),
      cookie,
      {
        channel: 'sms',
        target,
        newValue: NEW_MOBILE,
        to: target === 'old' ? OLD_MOBILE : NEW_MOBILE,
        ...(oldToken === undefined ? {} : { oldToken }),
      },
      () => {
        seconds += COOLDOWN_SECONDS;
        w.at(seconds);
      },
    );
  const change = (oldToken: string, newToken: string) =>
    c.send('post', CONTACT_CHANGE, {
      cookie,
      body: { channel: 'sms', newValue: NEW_MOBILE, oldToken, newToken },
    });

  // The new value is verified 2 times, the old value is not used for the change.
  const one = await token('new', await token('old'));
  const two = await token('new', await token('old'));
  expectError(await change(one, two), 422, 'verification_invalid');
  expect(await requestRow(w)).toEqual({ state: 'waiting', end_reason: null, mobile: OLD_MOBILE });

  const old = await token('old');
  const done = await change(old, await token('new', old));
  expect(done.status).toBe(204);
  expect(await requestRow(w)).toEqual({
    state: 'invalid',
    end_reason: 'value_changed',
    mobile: NEW_MOBILE,
  });
});
