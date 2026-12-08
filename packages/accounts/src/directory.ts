// The recipient directories of R1-06 (R1-05 O16). The OTP service asks a directory only for a
// password reset, and the password reset uses only the mobile number (owner answer Q5): so each
// directory gives false for an e-mail address, with no database call.
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import type { RecipientDirectory } from '@prb/notify';
import { sql, type Kysely } from 'kysely';
import { accountHasMobile } from './store.js';

const DEFAULT_POOL_MAX = 5;

// For apps/otp: the login prb_otp_dir (owner answer Q2). It has only EXECUTE on
// candidate_has_mobile(text), a function with the rights of its owner that gives true or false.
// The pool is made at the first mobile number (pre-flight ruling M12): the service starts when the
// database is not there.
export function createAccountRecipientDirectory(options: {
  url: string;
  poolMax?: number; // default 5
}): RecipientDirectory & { close(): Promise<void> } {
  const target = parseConnectionUrl(options.url);
  const poolMax = options.poolMax ?? DEFAULT_POOL_MAX;
  let db: Kysely<unknown> | undefined;

  return {
    async hasAccount({ channel, recipient }) {
      if (channel !== 'sms') return false;
      db ??= openDatabase<unknown>(target, poolMax);
      const result = await sql<{
        found: boolean;
      }>`select public.candidate_has_mobile(${recipient}) as found`.execute(db);
      return result.rows[0]?.found === true;
    },
    async close() {
      const open = db;
      db = undefined;
      await open?.destroy();
    },
  };
}

// For the candidate group: the login prb_app reads candidate_account.
export function createStoreRecipientDirectory(db: Kysely<unknown>): RecipientDirectory {
  return {
    async hasAccount({ channel, recipient }) {
      if (channel !== 'sms') return false;
      return accountHasMobile(db, recipient);
    },
  };
}
