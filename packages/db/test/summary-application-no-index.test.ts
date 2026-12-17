// R1-25 central migration 0026_summary_application_no_index: the partial index of the exact search
// by application number (design 11.2 item 4).
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const APP = { user: 'prb_app', password: APP_PASSWORD };
const CENTRAL_DIR = fileURLToPath(new URL('../migrations/central/', import.meta.url));
const INDEX = 'candidate_summary_application_no_idx';

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.stateC();
});

afterAll(async () => {
  await world.stop();
});

describe('R1-25 the index of candidate_summary.application_no', () => {
  it('TC-R1-25-85 the index candidate_summary_application_no_idx exists and is partial', async () => {
    const rows = await withAdmin(world, 'prb_central', async (client) => {
      const result = await client.query<{ indexdef: string }>(
        "select indexdef from pg_indexes where schemaname = 'public' and tablename = 'candidate_summary' and indexname = $1",
        [INDEX],
      );
      return result.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toContain('(application_no)');
    expect(rows[0]?.indexdef).toContain('WHERE ((application_no IS NOT NULL) AND (NOT deleted))');

    const files = (await readdir(CENTRAL_DIR))
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(0, -'.sql'.length))
      .sort();
    expect(files.at(-1)).toBe('0026_summary_application_no_index');

    // prb_app has no new right: the rights on the table are the ones of 0003 and no more.
    await withLogin(world, APP, 'prb_central', async (app) => {
      const rights = await app.query<{ privilege_type: string }>(
        "select privilege_type from information_schema.role_table_grants where grantee = 'prb_app' and table_schema = 'public' and table_name = 'candidate_summary' order by privilege_type collate \"C\"",
      );
      expect(rights.rows.map((row) => row.privilege_type)).toEqual(['INSERT', 'SELECT', 'UPDATE']);
    });
  });
});
