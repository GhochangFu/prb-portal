// R1-41: the central migration 0006 adds the reason anchor_mismatch to audit_chain_check. The rows
// and the applied files that exist do not change, and prb_app keeps SELECT and INSERT only.
import { migrateCentral } from '@prb/db';
import { sqlState, startAuditWorld, testFolder, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAudit, type AuditContext } from '../src/index.js';

const CENTRAL = 'prb_central';
const CTX: AuditContext = {
  actorId: 'audit-chain-check',
  actorRole: 'system',
  action: 'audit.chain_check',
  ip: null,
};
const REASONS = [
  'anchor_mismatch',
  'hash_mismatch',
  'prev_hash_mismatch',
  'missing_row',
  'copy_mismatch',
  'trigger_missing',
  'unlinked_row_too_old',
];

let world: AuditWorld;

beforeAll(async () => {
  world = await startAuditWorld();
});

afterAll(async () => {
  await world.stop();
});

function insertCheck(reason: string): Promise<unknown> {
  return withAudit(world.appDb(CENTRAL), CTX, (trx) =>
    sql`insert into public.audit_chain_check (database_name, table_name, status,
        checked_rows, last_seq, first_broken_seq, reason)
      values ('prb_central', 'audit_event', 'broken', 0, null, null, ${reason})`.execute(trx),
  );
}

async function rowsOf(text: string): Promise<Record<string, unknown>[]> {
  return withAdmin(world, CENTRAL, async (c) => (await c.query(text)).rows);
}

describe('migration 0006_audit_anchor', () => {
  it('TC-R1-41-36 the migration 0006 adds the reason anchor_mismatch and keeps the rows', async () => {
    await world.stateP();
    const five = await testFolder('central', {}, undefined, {
      only: [
        '0001_platform',
        '0002_audit_log',
        '0003_outbox_summary',
        '0004_notification_log',
        '0005_audit_delete_guard',
      ],
    });
    expect(await migrateCentral({ url: world.migratorUrl, migrationsDir: five })).toEqual({
      applied: ['0003_outbox_summary', '0004_notification_log', '0005_audit_delete_guard'],
    });

    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query(
        `insert into audit_chain_check (database_name, table_name, status, reason) values
          ('prb_central', 'audit_event', 'ok', null),
          ('prb_central', 'audit_event', 'broken', 'hash_mismatch'),
          ('prb_central', 'audit_event', 'broken', 'copy_mismatch')`,
      );
    });
    const CHECK_ROWS =
      'select pg_catalog.to_jsonb(c)::text as row from audit_chain_check c order by id';
    const HISTORY =
      'select name, checksum, applied_by, applied_at from schema_migration order by name collate "C"';
    const checksBefore = await rowsOf(CHECK_ROWS);
    const historyBefore = await rowsOf(HISTORY);
    expect(checksBefore).toHaveLength(3);
    expect(historyBefore).toHaveLength(5);

    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: ['0006_audit_anchor'],
    });
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({ applied: [] });

    const historyAfter = await rowsOf(HISTORY);
    expect(historyAfter.filter((row) => row.name !== '0006_audit_anchor')).toEqual(historyBefore);
    expect((await rowsOf(CHECK_ROWS)).slice(0, 3)).toEqual(checksBefore);

    for (const reason of REASONS) {
      const lastId = async (): Promise<number> =>
        Number(
          (await rowsOf('select coalesce(max(id), 0)::int as id from audit_change'))[0]?.id ?? 0,
        );
      const before = await lastId();
      await expect(insertCheck(reason)).resolves.toBeDefined();
      const changes = await withAdmin(
        world,
        CENTRAL,
        async (c) =>
          (
            await c.query<Record<string, unknown>>(
              `select table_name, operation, actor_role, new_row->>'reason' as reason
               from audit_change where id > $1 order by id`,
              [before],
            )
          ).rows,
      );
      expect(changes, reason).toEqual([
        {
          table_name: 'audit_chain_check',
          operation: 'INSERT',
          actor_role: 'system',
          reason,
        },
      ]);
    }

    expect(await sqlState(insertCheck('anchor_mismatch '))).toBe('23514');
    expect(await sqlState(insertCheck('Anchor_Mismatch'))).toBe('23514');

    const rights = await withAdmin(world, CENTRAL, async (c) =>
      Object.fromEntries(
        await Promise.all(
          ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].map(
            async (right) => {
              const r = await c.query<{ ok: boolean }>(
                "select has_table_privilege('prb_app', 'public.audit_chain_check', $1) as ok",
                [right],
              );
              return [right, r.rows[0]?.ok] as const;
            },
          ),
        ),
      ),
    );
    expect(rights).toEqual({
      SELECT: true,
      INSERT: true,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
    });
  });
});
