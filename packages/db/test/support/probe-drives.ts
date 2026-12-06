// The state of TC-R1-02-90 before the first run: 3 drives, a folder with 2 extra files, and a
// table x_block with an index of the same name as the second file's index in drive_b.
import { withAdmin, driveDb } from './clients.js';
import { testFolder } from './folders.js';
import type { World } from './world.js';

export const PROBE = { '9201_test_add_probe': 'alter table application add column probe text' };

export const PROBE_WITH_INDEX = {
  ...PROBE,
  '9202_test_add_probe_index': 'create index application_probe_idx on application (probe)',
};

export async function failingDriveState(world: World): Promise<string> {
  await world.drives('drive_a', 'drive_b', 'drive_c');
  const dir = await testFolder('drive', PROBE_WITH_INDEX);
  await withAdmin(world, driveDb('drive_b'), async (client) => {
    await client.query('set role prb_owner');
    await client.query(
      'create table x_block (v int); create index application_probe_idx on x_block (v);',
    );
  });
  return dir;
}
