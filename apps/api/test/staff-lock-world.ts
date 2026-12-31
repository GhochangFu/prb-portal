// The helpers of the tests of the staff lock (R1-116): a lock and an unlock of an account with the
// store of @prb/accounts and the login prb_admin (not with the admin API), a session in Redis that
// no login made, and the steps of a password reset. This file is test support (no test).
import { endStaffLock, setStaffLock } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit, type AuditContext } from '@prb/audit';
import type { Kysely } from 'kysely';
import type request from 'supertest';
import { afterAll } from 'vitest';
import { SESSION_COOKIE, type AccountWorld, type ApiApp } from './account-world.js';
import { RESET_COMPLETE } from './account-flows.js';
import { seedStaff } from './contact-request-world.js';
import { runtimeOf } from './login-lock-world.js';

export const LOCK_REASON = 'Taken over, ticket 7120';
export const STAFF_LOCKED = 'account_staff_locked';

export interface StaffLocks {
  lock(w: AccountWorld, id: string): Promise<void>;
  unlock(w: AccountWorld, id: string): Promise<void>;
  cycle(w: AccountWorld, id: string): Promise<void>; // a lock and an unlock
}

function contextOf(action: string, id: string): AuditContext {
  return {
    actorId: null,
    actorRole: 'system',
    action,
    objectType: 'candidate_account',
    objectId: id,
    ip: null,
  };
}

// Registers the end of its pools (1 for each server) after the file.
export function useStaffLocks(): StaffLocks {
  const pools = new Map<AccountWorld['pg'], Kysely<unknown>>();
  const poolOf = (w: AccountWorld): Kysely<unknown> => {
    const made =
      pools.get(w.pg) ?? openDatabase<unknown>(parseConnectionUrl(w.pg.adminGroupUrl), 2);
    pools.set(w.pg, made);
    return made;
  };
  afterAll(async () => {
    for (const pool of pools.values()) await pool.destroy();
    pools.clear();
  });
  const locks: StaffLocks = {
    async lock(w, id) {
      const staffId = await seedStaff(w);
      const { status } = await withAudit(poolOf(w), contextOf('test.staff_lock', id), (trx) =>
        setStaffLock(trx, { id, staffId, reason: LOCK_REASON, now: w.now() }),
      );
      if (status !== 'locked') throw new Error(status);
    },
    async unlock(w, id) {
      const { status } = await withAudit(poolOf(w), contextOf('test.staff_unlock', id), (trx) =>
        endStaffLock(trx, { id, now: w.now() }),
      );
      if (status !== 'unlocked') throw new Error(status);
    },
    async cycle(w, id) {
      await locks.lock(w, id);
      await locks.unlock(w, id);
    },
  };
  return locks;
}

// The Cookie header text of a new session of the account in Redis, made with no login and with no
// check of the account: as a session that stayed or that started at the same time as a lock.
export async function forcedSession(c: ApiApp, accountId: string): Promise<string> {
  const { sessions } = runtimeOf(c);
  const made = await sessions.create(accountId, await sessions.generation(accountId));
  if (made === undefined) throw new Error('no session');
  return `${SESSION_COOKIE}=${made.token}`;
}

// A right token of the password reset for the mobile number, from a code of now.
export function resetToken(w: AccountWorld, mobile: string): Promise<string> {
  return w.tok('password_reset', 'sms', mobile, { direct: true });
}

export function completeReset(
  c: ApiApp,
  login: string,
  verificationToken: string,
  newPassword: string,
  dateOfBirth = '2003-08-14',
): Promise<request.Response> {
  return c.send('post', RESET_COMPLETE, {
    body: { login, dateOfBirth, verificationToken, newPassword },
  });
}

// The parts of the row that a refused write must not change.
export async function rowOf(
  w: AccountWorld,
  id: string,
): Promise<{ password_hash: string; mobile: string; email: string; password_changed_at: Date }> {
  return w.central(async (client) => {
    const result = await client.query<{
      password_hash: string;
      mobile: string;
      email: string;
      password_changed_at: Date;
    }>(
      'select password_hash, mobile, email, password_changed_at from public.candidate_account where id = $1',
      [id],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('no account');
    return row;
  });
}
