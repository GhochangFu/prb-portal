// R1-153 drive migration 0043: the table application_draft_pdf (the draft PDF of an application
// before the final submit). It holds the state and a digest, never an answer or a profile value.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTestActor } from './support/actor.js';
import { driveDb, withLogin } from './support/clients.js';
import { rejection, sqlState } from './support/errors.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const DRIVE = driveDb('drive_a');
const ID = 'abcdefghijklmnopqrstuvwx23';
const DIGEST = 'a'.repeat(64);

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

const NOW = '2026-01-02T06:30:00Z';
const COLUMNS = [
  'state',
  'made_at',
  'opened_at',
  'confirmed_at',
  'confirmed_kind',
  'removed_at',
] as const;

function insert(client: pg.Client, publicId: string, digest = DIGEST): Promise<unknown> {
  return client.query(
    "insert into application_draft_pdf (public_id, candidate_id, source_digest, config_version, state, requested_at) values ($1, 'cand-60', $2, 1, 'requested', now())",
    [publicId, digest],
  );
}

async function constraintOf(promise: Promise<unknown>): Promise<unknown> {
  const error = await rejection(promise);
  return typeof error === 'object' && error !== null && 'constraint' in error
    ? error.constraint
    : undefined;
}

describe('R1-153 the table application_draft_pdf', () => {
  it('TC-R1-153-60 prb_app reads, inserts and updates the state, and deletes nothing', async () => {
    await withLogin(world, APP, DRIVE, async (client) => {
      // 1 statement with each column as a parameter: null leaves the column as it is.
      const change = (values: Partial<Record<(typeof COLUMNS)[number], string>>) =>
        withTestActor(client, () =>
          client.query(
            'update application_draft_pdf set state = coalesce($1, state), made_at = coalesce($2::timestamptz, made_at), opened_at = coalesce($3::timestamptz, opened_at), confirmed_at = coalesce($4::timestamptz, confirmed_at), confirmed_kind = coalesce($5, confirmed_kind), removed_at = coalesce($6::timestamptz, removed_at)',
            COLUMNS.map((name) => values[name] ?? null),
          ),
        );
      await withTestActor(client, () => insert(client, ID));
      const before = await client.query(
        'select state, error_code, opened_at, confirmed_kind, removed_at from application_draft_pdf',
      );
      expect(before.rows).toEqual([
        {
          state: 'requested',
          error_code: null,
          opened_at: null,
          confirmed_kind: null,
          removed_at: null,
        },
      ]);
      const checks: [Parameters<typeof change>[0], string][] = [
        [{ state: 'made' }, 'application_draft_pdf_made_check'],
        [{ state: 'failed' }, 'application_draft_pdf_error_check'],
        [{ state: 'lost' }, 'application_draft_pdf_state_check'],
        [{ opened_at: NOW }, 'application_draft_pdf_opened_check'],
        [{ confirmed_at: NOW }, 'application_draft_pdf_confirmed_check'],
        [
          { confirmed_at: NOW, confirmed_kind: 'pdf' },
          'application_draft_pdf_confirmed_open_check',
        ],
      ];
      for (const [values, constraint] of checks) {
        expect(await constraintOf(change(values)), constraint).toBe(constraint);
      }
      await change({ state: 'made', made_at: NOW });
      await change({ opened_at: NOW });
      await change({ confirmed_at: NOW, confirmed_kind: 'pdf' });
      await change({ removed_at: NOW });
      // The content of a row never changes.
      expect(
        await sqlState(
          withTestActor(client, () =>
            client.query("update application_draft_pdf set source_digest = 'b'"),
          ),
        ),
      ).toBe('42501');
      expect(
        await sqlState(
          withTestActor(client, () => client.query('delete from application_draft_pdf')),
        ),
      ).toBe('42501');
      expect(await constraintOf(withTestActor(client, () => insert(client, ID)))).toBe(
        'application_draft_pdf_public_id_key',
      );
      expect(await constraintOf(withTestActor(client, () => insert(client, 'UPPER')))).toBe(
        'application_draft_pdf_public_id_check',
      );
      expect(
        await constraintOf(withTestActor(client, () => insert(client, `${ID.slice(1)}z`, 'x'))),
      ).toBe('application_draft_pdf_source_digest_check');
    });
  });
});
