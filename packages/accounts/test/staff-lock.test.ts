// The staff lock of an account (R1-116): the store functions of the lock, and the writes of the
// account that a lock refuses.
import { randomUUID } from 'node:crypto';
import { openDatabase, parseConnectionUrl, withAudit, type AuditContext } from '@prb/audit';
import { withAdmin } from '@prb/test-world';
import type { Kysely, Transaction } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  endStaffLock,
  findAccountAccess,
  findAccountById,
  findStaffLock,
  hashPassword,
  holdAccountAccess,
  passwordEnded,
  sessionEnded,
  setStaffLock,
  updateContact,
  updatePasswordHash,
  type CandidateAccount,
} from '../src/index.js';
import {
  A1,
  CENTRAL,
  P2,
  PARAMS,
  T0,
  resetAccountsWorld,
  seedAccount,
  startAccountsWorld,
  type AccountsWorld,
} from './support/world.js';

const REASON = 'False contact change, ticket 5120';
const at = (seconds: number): Date => new Date(T0.getTime() + seconds * 1000);

let world: AccountsWorld;
let admin: Kysely<unknown>; // prb_admin on prb_central
let staffId: string;
let account: CandidateAccount;

beforeAll(async () => {
  world = await startAccountsWorld();
});

beforeEach(async () => {
  await resetAccountsWorld(world);
  admin = openDatabase(parseConnectionUrl(world.pg.adminGroupUrl), 4);
  staffId = randomUUID();
  await withAdmin(world.pg, CENTRAL, async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query(
      "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, 'sa1@prb.example.test', 'SUPER ADMIN', 'super_admin', 'active', '$argon2id$v=19$m=19456,t=2,p=1$AAAA$AAAA', false, now(), now())",
      [staffId],
    );
  });
  account = await seedAccount(world, A1);
});

afterEach(async () => {
  await admin.destroy();
});

afterAll(async () => {
  await world.pg.stop();
});

const context = (action: string): AuditContext => ({
  actorId: staffId,
  actorRole: 'super_admin',
  action,
  objectType: 'candidate_account',
  objectId: account.id,
  ip: '203.0.113.7',
  reason: REASON,
});
// The ends move by 1 ms when the clock is late.
const later = (date: Date, ms: number): Date => new Date(date.getTime() + ms);
const lock = (now: Date, reason = REASON) =>
  withAudit(admin, context('account.staff_lock'), (trx) =>
    setStaffLock(trx, { id: account.id, staffId, reason, now }),
  );
const unlock = (now: Date) =>
  withAudit(admin, context('account.staff_unlock'), (trx) =>
    endStaffLock(trx, { id: account.id, now }),
  );
const change = <T>(run: (trx: Transaction<unknown>) => Promise<T>) =>
  withAudit(
    world.db,
    { ...context('account.contact_change'), actorRole: 'candidate', actorId: account.id },
    run,
  );

describe('the staff lock of an account (R1-116)', () => {
  it('TC-R1-116-08 (store) the lock and the unlock change only the lock, and a repeat changes nothing', async () => {
    const view = { id: account.id, registrationNo: 'WBPRB26R0000001', name: 'ANANYA MONDAL' };
    expect(await findStaffLock(admin, account.id)).toEqual({ ...view, lock: null });
    expect(await unlock(at(1))).toEqual({ status: 'not_locked' });
    expect(await lock(at(10))).toEqual({ status: 'locked' });
    const state = { lockedAt: at(10), lockedBy: staffId, reason: REASON };
    expect(await findStaffLock(admin, account.id)).toEqual({ ...view, lock: state });
    expect(await lock(at(20), 'Another text')).toEqual({ status: 'already_locked' });
    expect(await findStaffLock(admin, account.id)).toEqual({ ...view, lock: state });
    expect(await unlock(at(60))).toEqual({ status: 'unlocked', before: state });
    expect(await findStaffLock(admin, account.id)).toEqual({ ...view, lock: null });
    expect(await findAccountById(world.db, account.id)).toEqual({
      ...account,
      access: { locked: false, endedAt: at(60), passwordEnded: true },
    });
    // No account.
    const none = randomUUID();
    expect(await findStaffLock(admin, none)).toBeUndefined();
    expect(await findStaffLock(admin, 'x')).toBeUndefined();
    const missing = { id: none, staffId, reason: REASON, now: T0 };
    await withAudit(admin, context('account.staff_lock'), async (trx) => {
      expect(await setStaffLock(trx, missing)).toEqual({ status: 'not_found' });
      expect(await endStaffLock(trx, missing)).toEqual({ status: 'not_found' });
      expect(await setStaffLock(trx, { ...missing, id: 'x' })).toEqual({ status: 'not_found' });
      expect(await endStaffLock(trx, { ...missing, id: 'x' })).toEqual({ status: 'not_found' });
    });
  });

  it('TC-R1-116-08 (clock) the end of the access always moves, also when the clock of a server is late', async () => {
    await lock(at(100));
    await unlock(at(50));
    expect(await findAccountAccess(world.db, account.id)).toEqual({
      locked: false,
      endedAt: later(at(100), 1),
      passwordEnded: true,
    });
    expect(await lock(at(60))).toEqual({ status: 'locked' });
    expect(await findAccountAccess(world.db, account.id)).toEqual({
      locked: true,
      endedAt: later(at(100), 2),
      passwordEnded: true,
    });
  });

  it('TC-R1-116-17 (rule) a session that started at or before the end of the access does not work', async () => {
    const open = { locked: false, endedAt: null, passwordEnded: false };
    expect(sessionEnded(open, 0)).toBe(false);
    const ended = { locked: false, endedAt: at(60), passwordEnded: false };
    expect(sessionEnded(ended, at(60).getTime() - 1)).toBe(true);
    expect(sessionEnded(ended, at(60).getTime())).toBe(true);
    expect(sessionEnded(ended, at(60).getTime() + 1)).toBe(false);
    expect(sessionEnded({ ...ended, locked: true }, at(90).getTime())).toBe(true);
    // No session is right before the candidate has a new password, also from a clock that is ahead.
    expect(sessionEnded({ ...ended, passwordEnded: true }, at(90).getTime())).toBe(true);
    expect(await findAccountAccess(world.db, account.id)).toEqual(open);
    expect(await findAccountAccess(world.db, randomUUID())).toBeUndefined();
    expect(await findAccountAccess(world.db, 'x')).toBeUndefined();
  });

  it('TC-R1-116-29 (store) a locked account gets no new password, and after the unlock only a new password is valid', async () => {
    const passwordHash = await hashPassword(P2, PARAMS);
    const reset = (now: Date) =>
      change((trx) =>
        updatePasswordHash(trx, {
          id: account.id,
          passwordHash,
          now,
          expected: { mobile: account.mobile },
          setChangedAt: true,
        }),
      );
    const stored = async (): Promise<CandidateAccount> => {
      const found = await findAccountById(world.db, account.id);
      if (found === undefined) throw new Error('no account');
      return found;
    };
    expect(passwordEnded(await stored())).toBe(false);
    await lock(at(10));
    expect(await reset(at(11))).toBe(false);
    expect((await stored()).passwordHash).toBe(account.passwordHash);
    expect(passwordEnded(await stored())).toBe(true);
    await unlock(at(60));
    expect((await stored()).passwordHash).toBe(account.passwordHash);
    expect(passwordEnded(await stored())).toBe(true);
    // The clock of the candidate group is 5 seconds late: the new password is valid all the same.
    expect(await reset(at(55))).toBe(true);
    expect(await stored()).toMatchObject({
      passwordHash,
      passwordChangedAt: new Date(at(60).getTime() + 1),
    });
    expect(passwordEnded(await stored())).toBe(false);
  });

  it('TC-R1-116-29 (clock) a password from a server with a clock that is ahead does not work after the unlock', async () => {
    const passwordHash = await hashPassword(P2, PARAMS);
    // The clock of the candidate group is 90 seconds ahead of the clock of the admin group.
    const reset = await change((trx) =>
      updatePasswordHash(trx, {
        id: account.id,
        passwordHash,
        now: at(100),
        expected: { mobile: account.mobile },
        setChangedAt: true,
      }),
    );
    expect(reset).toBe(true);
    await lock(at(10));
    expect(await findAccountAccess(world.db, account.id)).toEqual({
      locked: true,
      endedAt: at(100),
      passwordEnded: true,
    });
    await unlock(at(20));
    const found = await findAccountById(world.db, account.id);
    if (found === undefined) throw new Error('no account');
    expect(found).toMatchObject({ passwordHash, passwordChangedAt: at(100) });
    expect(passwordEnded(found)).toBe(true);
  });

  it('TC-R1-116-35 (store) a locked account refuses a change of a contact value, except for a staff request', async () => {
    const input = {
      id: account.id,
      channel: 'sms',
      oldValue: account.mobile,
      newValue: '9876533333',
      now: at(20),
    } as const;
    await lock(at(10));
    expect(await change((trx) => updateContact(trx, input))).toBe(false);
    expect((await findAccountById(world.db, account.id))?.mobile).toBe(account.mobile);
    expect(await change((trx) => updateContact(trx, { ...input, alsoLocked: true }))).toBe(true);
    expect(await findAccountById(world.db, account.id)).toMatchObject({
      mobile: '9876533333',
      access: { locked: true, endedAt: at(10), passwordEnded: true },
    });
  });

  it('TC-R1-116-34 (store) holdAccountAccess makes a lock wait for the transaction', async () => {
    let locked: Promise<unknown> | undefined;
    let done = false;
    await change(async (trx) => {
      expect(await holdAccountAccess(trx, account.id)).toEqual({
        locked: false,
        endedAt: null,
        passwordEnded: false,
      });
      locked = lock(at(10)).then(() => {
        done = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(done).toBe(false);
    });
    await locked;
    expect(done).toBe(true);
    await change(async (trx) => {
      expect(await holdAccountAccess(trx, account.id)).toEqual({
        locked: true,
        endedAt: at(10),
        passwordEnded: true,
      });
      expect(await holdAccountAccess(trx, randomUUID())).toBeUndefined();
      expect(await holdAccountAccess(trx, 'x')).toBeUndefined();
    });
  });
});
