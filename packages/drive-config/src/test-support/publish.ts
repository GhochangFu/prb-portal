// Seeds of the publish tests (R1-29, R1-13): 3 staff accounts and a published version written
// directly. For tests only; each write runs in withAudit of @prb/audit. The login needs the rights
// of prb_app or more.
import { randomBytes, randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { findStaffByEmail, insertStaffAccount } from '@prb/staff';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/** The 3 seed accounts: the e-mail, the name and the role. */
const SEED_STAFF = [
  {
    key: 'preparer',
    email: 'seed-preparer@prb.example.test',
    name: 'SEED PREPARER',
    role: 'super_admin',
  },
  {
    key: 'approver',
    email: 'seed-approver@prb.example.test',
    name: 'SEED APPROVER',
    role: 'super_admin',
  },
  {
    key: 'prbAdmin',
    email: 'seed-prb-admin@prb.example.test',
    name: 'SEED PRB ADMIN',
    role: 'prb_admin',
  },
] as const;

/** The first password of a seed account expires 1 day after `now`. */
const DAY_MS = 86_400_000;

export interface PublishStaff {
  preparer: string;
  approver: string;
  prbAdmin: string;
}

/**
 * A random text of the Argon2id form (PHC text, the parameters of design 16.1). It is not the hash
 * of a password, so no person can log in with it.
 */
function unusableHash(): string {
  const base64 = (bytes: number): string =>
    randomBytes(bytes).toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=19456,t=2,p=1$${base64(16)}$${base64(32)}`;
}

/**
 * Makes the 3 seed accounts when they do not exist (2 super admins and 1 PRB admin) and gives
 * their IDs.
 */
export async function seedPublishStaff(db: Kysely<unknown>, now: Date): Promise<PublishStaff> {
  const ids: Partial<Record<keyof PublishStaff, string>> = {};
  for (const seed of SEED_STAFF) {
    const found = await findStaffByEmail(db, seed.email);
    if (found !== undefined) {
      ids[seed.key] = found.id;
      continue;
    }
    const id = randomUUID();
    await withAudit(
      db,
      {
        actorId: null,
        actorRole: 'system',
        action: 'test.seed_staff',
        objectType: 'staff',
        objectId: id,
        ip: null,
      },
      (trx) =>
        insertStaffAccount(trx, {
          id,
          email: seed.email,
          name: seed.name,
          role: seed.role,
          passwordHash: unusableHash(),
          firstPasswordExpiresAt: new Date(now.getTime() + DAY_MS),
          now,
        }),
      { isolationLevel: 'read committed' },
    );
    ids[seed.key] = id;
  }
  const { preparer, approver, prbAdmin } = ids;
  if (preparer === undefined || approver === undefined || prbAdmin === undefined) {
    throw new Error('seed_staff_failed');
  }
  return { preparer, approver, prbAdmin };
}

/**
 * Writes a published version directly in 1 withAudit transaction (action `test.seed_publish`):
 * the published row of the drive becomes `superseded`, the row of the version `published`. It
 * does not run the test candidates (a seed can have a version with no test set).
 */
export async function publishForTest(
  db: Kysely<unknown>,
  input: { driveCode: string; version: number; now?: Date },
): Promise<void> {
  const { driveCode, version } = input;
  const now = input.now ?? new Date();
  const staff = await seedPublishStaff(db, now);
  await withAudit(
    db,
    {
      actorId: null,
      actorRole: 'system',
      action: 'test.seed_publish',
      objectType: 'drive_config',
      objectId: `${driveCode}/${String(version)}`,
      ip: null,
    },
    async (trx) => {
      const found = await sql<{
        content_hash: string;
      }>`select content_hash from drive_config_version
        where drive_code = ${driveCode} and version = ${version}`.execute(trx);
      const hash = found.rows[0]?.content_hash;
      if (hash === undefined) {
        throw new Error('seed_publish_no_version');
      }
      await sql`update drive_config_publish set state = 'superseded', superseded_at = ${now}
        where drive_code = ${driveCode} and state = 'published' and version <> ${version}`.execute(
        trx,
      );
      await sql`insert into drive_config_publish (drive_code, version, state, content_hash,
          prepared_by, prepared_at, decided_by, decided_at, published_by, published_at, live_at)
        values (${driveCode}, ${version}, 'published', ${hash}, ${staff.preparer}, ${now},
          ${staff.approver}, ${now}, ${staff.preparer}, ${now}, ${now})
        on conflict (drive_code, version) do update set state = 'published',
          content_hash = excluded.content_hash, prepared_by = excluded.prepared_by,
          prepared_at = excluded.prepared_at, decided_by = excluded.decided_by,
          decided_at = excluded.decided_at, refusal_reason = null,
          published_by = excluded.published_by, published_at = excluded.published_at,
          live_at = excluded.live_at, superseded_at = null`.execute(trx);
    },
    { isolationLevel: 'read committed' },
  );
}
