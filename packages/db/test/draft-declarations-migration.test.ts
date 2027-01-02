// R1-60 drive migration 0010: the column declarations of application_draft (lead decision L1). A
// JSON object with the stored upload declarations; the default {} makes the R1-14 code work on the
// migrated table. The runner keeps the audit triggers of the table.
// @prb/db cannot use @prb/test-world (it depends on @prb/db): the world of this package gives the
// state A of the plan (prb_central and the drive drive_a with all files).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

// 1 draft row with no declarations: candidate_id.
function insertDraft(client: pg.Client, candidateId: string): Promise<unknown> {
  return client.query(
    "insert into application_draft (candidate_id, config_version, rules_version) values ($1, 1, 'wbp_cons_2024.v1')",
    [candidateId],
  );
}

// An update of the declarations of a draft as JSON text.
function setDeclarations(client: pg.Client, candidateId: string, json: string): Promise<unknown> {
  return client.query(
    'update application_draft set declarations = $2::jsonb where candidate_id = $1',
    [candidateId, json],
  );
}

// The name of the constraint of a refused query.
async function constraintOf(promise: Promise<unknown>): Promise<unknown> {
  const error = await rejection(promise);
  return typeof error === 'object' && error !== null && 'constraint' in error
    ? error.constraint
    : undefined;
}

describe('R1-60 the column declarations of application_draft', () => {
  it('TC-R1-60-45 (migration) 0010 adds declarations with the default {}', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      // (b) 2 drafts with no declarations get {}.
      await withTestActor(client, () => insertDraft(client, 'cand-45a'));
      await withTestActor(client, () => insertDraft(client, 'cand-45b'));
      const rows = await client.query<{ candidate_id: string; declarations: unknown }>(
        "select candidate_id, declarations from application_draft where candidate_id in ('cand-45a', 'cand-45b') order by candidate_id",
      );
      expect(rows.rows).toEqual([
        { candidate_id: 'cand-45a', declarations: {} },
        { candidate_id: 'cand-45b', declarations: {} },
      ]);

      // (a) null, an array and a text of more than 2048 bytes are refused.
      expect(
        await sqlState(
          withTestActor(client, () =>
            client.query(
              "update application_draft set declarations = null where candidate_id = 'cand-45a'",
            ),
          ),
        ),
        'null',
      ).toBe('23502');
      expect(
        await constraintOf(withTestActor(client, () => setDeclarations(client, 'cand-45a', '[]'))),
        "'[]'",
      ).toBe('application_draft_declarations_check');
      // The check counts the text of jsonb: `{"x": "..."}` is 9 bytes plus the value.
      const sized = (bytes: number): string => JSON.stringify({ x: 'x'.repeat(bytes - 9) });
      expect(
        await constraintOf(
          withTestActor(client, () => setDeclarations(client, 'cand-45a', sized(2049))),
        ),
        '2049 bytes',
      ).toBe('application_draft_declarations_size');
      const limit = sized(2048);
      await withTestActor(client, () => setDeclarations(client, 'cand-45b', limit));
      const stored = await client.query<{ bytes: number }>(
        "select octet_length(declarations::text) as bytes from application_draft where candidate_id = 'cand-45b'",
      );
      expect(stored.rows).toEqual([{ bytes: 2048 }]);
    });
  });

  it('TC-R1-60-45 (migration) the history has 0010_draft_declarations after 0009 (R1-16 adds 0011)', async () => {
    await withAdmin(world, DRIVE, async (client) => {
      const names = (await historyOf(client)).map((r) => r.name);
      expect(names.indexOf('0010_draft_declarations')).toBe(
        names.indexOf('0009_audit_read_index') + 1,
      );
      expect(names.slice(names.indexOf('0010_draft_declarations'))).toEqual([
        '0010_draft_declarations',
        '0011_application_submit',
        '0012_application_fee_payment',
        '0014_draft_summary_outbox',
        '0015_application_document',
        '0016_application_hold',
        '0018_application_edit',
        '0032_admin_drive_login',
        '0039_summary_edit_count',
        '0043_application_draft_pdf',
        '0045_read_view_answers',
        '0046_read_file_records',
      ]);
    });
  });

  it('TC-R1-60-45 (migration) an update of declarations by prb_app makes 1 audit_change UPDATE row', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () => insertDraft(client, 'cand-45c'));
    });
    const before = await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from audit_change',
      );
      return r.rows[0]?.id ?? '0';
    });
    await withLogin(world, APP, DRIVE, async (client) => {
      await withTestActor(client, () =>
        setDeclarations(client, 'cand-45c', JSON.stringify({ photo: { textVersion: 1 } })),
      );
    });
    await withAdmin(world, DRIVE, async (client) => {
      const r = await client.query<{ operation: string; table_name: string; db_user: string }>(
        'select operation, table_name, db_user from audit_change where id > $1::bigint order by id',
        [before],
      );
      expect(r.rows).toEqual([
        { operation: 'UPDATE', table_name: 'application_draft', db_user: 'prb_app' },
      ]);
    });
  });
});
