// The recipient directory of apps/otp (R1-06, owner answer Q2): the login prb_otp_dir asks only
// candidate_has_mobile. The password reset uses only the mobile number (owner answer Q5), so an
// e-mail address gives false with no database call (TC-R1-06-67).
import { withAudit } from '@prb/audit';
import { OTP_DIR, rejection, sqlState, withAdmin, withLogin } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createAccountRecipientDirectory,
  createStoreRecipientDirectory,
  updateContact,
} from '../src/index.js';
import {
  A1,
  CENTRAL,
  REGISTER_CONTEXT,
  T0,
  resetAccountsWorld,
  seedAccount,
  startAccountsWorld,
  type AccountsWorld,
} from './support/world.js';

const CHANGE_CONTEXT = {
  ...REGISTER_CONTEXT,
  actorId: 'a1',
  actorRole: 'candidate' as const,
  action: 'account.contact_change',
};

let world: AccountsWorld;

beforeAll(async () => {
  world = await startAccountsWorld();
});

afterAll(async () => {
  await world.pg.stop();
});

interface Activity {
  backends: number;
  last: string | null;
}

// The backends of prb_otp_dir and the start time of their last query.
async function otpDirActivity(): Promise<Activity> {
  return withAdmin(world.pg, 'postgres', async (admin) => {
    const result = await admin.query<{ backends: number; last: string | null }>(
      "select count(*)::int as backends, max(query_start)::text as last from pg_stat_activity where usename = 'prb_otp_dir'",
    );
    return result.rows[0] ?? { backends: -1, last: null };
  });
}

describe('the recipient directory', () => {
  it('TC-R1-06-67 the directory of apps/otp answers only for a mobile number', async () => {
    const a1 = await seedAccount(world, A1);
    const directory = createAccountRecipientDirectory({ url: world.pg.otpDirUrl });
    try {
      // (a) and (b)
      expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500001' })).toBe(true);
      expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500003' })).toBe(false);

      // (c) No query of prb_otp_dir for an e-mail address.
      const before = await otpDirActivity();
      expect(before.backends).toBeGreaterThanOrEqual(1);
      expect(await directory.hasAccount({ channel: 'email', recipient: A1.email })).toBe(false);
      expect(await otpDirActivity()).toEqual(before);

      // (f) to (i) as prb_otp_dir, before the change.
      await withLogin(world.pg, OTP_DIR, CENTRAL, async (client) => {
        expect(await sqlState(client.query('select mobile from candidate_account'))).toBe('42501');
        const found = await client.query<{ found: boolean }>(
          "select candidate_has_mobile('9876500001') as found",
        );
        expect(found.rows[0]?.found).toBe(true);
        const injected = await client.query<{ found: boolean }>(
          'select candidate_has_mobile($1) as found',
          ["' OR '1'='1"],
        );
        expect(injected.rows[0]?.found).toBe(false);
        expect(
          await sqlState(
            client.query(
              "insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) values (gen_random_uuid(), 'WBPRB26R0000099', 'X', '2000-01-01', '9876500009', 'x@example.test', '$argon2id$x', now(), now(), now())",
            ),
          ),
        ).toBe('42501');
      });

      // (d) and (e) after A1 changed its mobile number.
      const changed = await withAudit(world.db, CHANGE_CONTEXT, (trx) =>
        updateContact(trx, {
          id: a1.id,
          channel: 'sms',
          oldValue: '9876500001',
          newValue: '9876500004',
          now: T0,
        }),
      );
      expect(changed).toBe(true);
      expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500001' })).toBe(false);
      expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500004' })).toBe(true);
    } finally {
      await directory.close();
    }
  });

  it('TC-R1-06-67 (lazy) the directory connects only at the first mobile number', async () => {
    // A port with no server: the directory starts, an e-mail address needs no connection, and only
    // a mobile number fails.
    const url = world.pg
      .urlFor(OTP_DIR.user, OTP_DIR.password, CENTRAL)
      .replace(`:${String(world.pg.port)}/`, ':1/');
    const directory = createAccountRecipientDirectory({ url, poolMax: 1 });
    expect(await directory.hasAccount({ channel: 'email', recipient: A1.email })).toBe(false);
    const error = await rejection(
      directory.hasAccount({ channel: 'sms', recipient: '9876500001' }),
    );
    expect(error).toBeInstanceOf(Error);
    await directory.close();

    // A directory that never connected closes at once.
    const unused = createAccountRecipientDirectory({ url: world.pg.otpDirUrl });
    const before = await otpDirActivity();
    await unused.close();
    expect((await otpDirActivity()).backends).toBe(before.backends);
  });

  it('TC-R1-06-67 (store) the directory of the candidate group reads candidate_account', async () => {
    await resetAccountsWorld(world);
    await seedAccount(world, A1);
    const directory = createStoreRecipientDirectory(world.db);
    expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500001' })).toBe(true);
    expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500003' })).toBe(false);
    expect(await directory.hasAccount({ channel: 'email', recipient: A1.email })).toBe(false);
  });
});
