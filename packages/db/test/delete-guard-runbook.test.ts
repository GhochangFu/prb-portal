// R1-42: the statements of the README section "Approved manual delete" work as written, and the
// person of the section is recorded in audit_change.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { executeMigrationSql } from '../src/migration-sql.js';
import {
  DRIVE_A,
  changesAfter,
  lastChangeId,
  seed,
  su,
  useGuardWorld,
  world,
} from './support/delete-guard.js';

const README = fileURLToPath(new URL('../../../README.md', import.meta.url));

useGuardWorld();

describe('R1-42 the runbook', () => {
  beforeEach(seed);

  it('TC-R1-42-64 the statements of the runbook work as written', async () => {
    const readme = await readFile(README, 'utf8');
    const start = readme.indexOf('### Approved manual delete');
    expect(start).toBeGreaterThan(0);
    const section = readme.slice(start, readme.indexOf('\n### ', start + 10));
    expect(section).toContain('audit_delete_context_missing');
    expect(section).toMatch(/is_local/);
    const block = /```sql\n([\s\S]*?)```/.exec(section)?.[1] ?? '';
    expect(block).toContain('begin;');
    expect(block).toContain('commit;');
    const values =
      /set_config\('prb\.actor_id', '([^']+)', true\)[\s\S]*set_config\('prb\.actor_role', '([^']+)', true\)[\s\S]*set_config\('prb\.reason', '([^']+)', true\)/.exec(
        block,
      );
    expect(values).not.toBeNull();
    const before = await lastChangeId(DRIVE_A);
    // The statements between begin; and commit; run in 1 transaction of the superuser.
    const inner = block.replace('begin;', '').replace('commit;', '');
    const url = new URL(world.adminUrl);
    url.pathname = `/${DRIVE_A}`;
    const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    try {
      await db
        .transaction()
        .execute((trx) => executeMigrationSql(trx, { name: 'runbook', sql: inner, checksum: '' }));
    } finally {
      await db.destroy();
    }
    const rows = (await changesAfter(DRIVE_A, before)).filter(
      (r) => r.table_name === 'application' && r.operation === 'DELETE',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      db_user: su,
      actor_id: values?.[1],
      actor_role: values?.[2],
      reason: values?.[3],
    });
  });
});
