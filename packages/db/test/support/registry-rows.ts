// Puts drive_database rows with a given state into the central database (as prb_owner).
import type { World } from './world.js';
import { withAdmin } from './clients.js';

export async function insertDriveRows(
  world: World,
  rows: readonly (readonly [code: string, state: 'creating' | 'ready' | 'failed'])[],
): Promise<void> {
  await withAdmin(world, 'prb_central', async (client) => {
    await client.query('set role prb_owner');
    for (const [code, state] of rows) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      );
    }
  });
}
