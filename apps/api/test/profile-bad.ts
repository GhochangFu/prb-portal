// BAD(k9), BAD(bit) and BAD(copy) of the test-case notes (R1-12): 3 ways to make the stored Aadhaar
// number of an account unreadable. The change runs as prb_migrator in 1 transaction with
// prb.actor_id dba-test and prb.reason test, so the audit trigger writes 1 audit_change row with
// the marker only. The version of the row does not change.
import type pg from 'pg';
import { withMigrator } from './profile-locks.js';
import type { ProfileWorld } from './profile-world.js';

export type BadKind = 'k9' | 'bit' | 'copy';

// The change of the kind in the open transaction of the client: 1 fixed statement. Gives the
// number of changed rows.
async function change(
  client: pg.Client,
  kind: BadKind,
  accountId: string,
  fromAccountId: string | undefined,
): Promise<number | null> {
  switch (kind) {
    case 'k9': {
      // A key ID that is not in the key ring.
      const result = await client.query(
        "update public.candidate_profile set aadhaar_key_id = 'k9' where account_id = $1::uuid",
        [accountId],
      );
      return result.rowCount;
    }
    case 'bit': {
      // 1 bit of byte 20 of the ciphertext.
      const result = await client.query(
        'update public.candidate_profile set aadhaar_ciphertext = set_byte(aadhaar_ciphertext, 20, get_byte(aadhaar_ciphertext, 20) # 1) where account_id = $1::uuid',
        [accountId],
      );
      return result.rowCount;
    }
    case 'copy': {
      // The bytes and the key ID of another account (the additional data does not agree).
      if (fromAccountId === undefined) throw new Error('copy needs fromAccountId');
      const result = await client.query(
        'update public.candidate_profile as target set aadhaar_ciphertext = source.aadhaar_ciphertext, aadhaar_key_id = source.aadhaar_key_id from public.candidate_profile as source where target.account_id = $1::uuid and source.account_id = $2::uuid',
        [accountId, fromAccountId],
      );
      return result.rowCount;
    }
  }
}

export async function bad(
  w: ProfileWorld,
  kind: BadKind,
  accountId: string,
  fromAccountId?: string, // required for 'copy'
): Promise<void> {
  await withMigrator(w, async (client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
    );
    const count = await change(client, kind, accountId, fromAccountId);
    if (count !== 1) throw new Error(`bad ${kind} changed ${String(count)} rows`);
    await client.query('commit');
  });
}
