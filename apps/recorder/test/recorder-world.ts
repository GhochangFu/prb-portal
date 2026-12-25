// A test support file (not a test): 1 PostgreSQL server with the version 1 of exam 32, the ready
// drive kp_cons_2027 and drafts that a super admin sent (R1-108).
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import { sendDraft, startDraft, type CentralTables } from '@prb/drive-config/draft';
import { CODE, seedPublishStaff } from '@prb/drive-config/test-support';
import { listAreaMasters } from '@prb/profile';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';

export const NEW_CODE = 'kp_cons_2027';
const CENTRAL = 'prb_central';
const SEND_REASON = 'Record the new drive of 2027';

export type Client = Awaited<ReturnType<AuditWorld['admin']>>;

export interface RequestRow {
  state: string;
  attempts: number;
  result_code: string | null;
}

export async function startRecorderWorld() {
  const pg = await startAuditWorld();
  await pg.stateA(NEW_CODE);
  const read = await readDriveFiles(
    join(DEFAULT_DRIVES_ROOT, CODE, 'v1.json'),
    DEFAULT_DRIVES_ROOT,
  );
  if (!read.ok) throw new Error('no drive files');
  const recorded = await recordDriveConfig({
    files: read.files,
    actor: 'staff-0001',
    reason: 'R1-108 test',
    url: pg.migratorUrl,
  });
  if (!recorded.ok) throw new Error(recorded.code);
  const app = pg.appDb(CENTRAL, 1);
  const { preparer } = await seedPublishStaff(app, new Date());
  const db = openDatabase<CentralTables>(parseConnectionUrl(pg.adminGroupUrl), 1);
  const masters = await listAreaMasters(app);
  const areaCodes = {
    districts: new Set(masters.districts.map((row) => row.code)),
    subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
  };

  // Runs fn with a client of the superuser and ends the client.
  async function superuser<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const client = await pg.admin(CENTRAL);
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  }

  // Sends a new draft of version 1 with the store functions of the API. Gives the request ID.
  function sent(): Promise<string> {
    const context = { actorId: preparer, actorRole: 'super_admin' as const, ip: '192.0.2.7' };
    return withAudit(
      db,
      { ...context, action: 'test.send' },
      async (trx) => {
        const started = await startDraft(trx, {
          sourceDrive: CODE,
          sourceVersion: 1,
          driveCode: NEW_CODE,
          actorId: preparer,
        });
        if (!started.ok) throw new Error(started.code);
        const { id, revision } = started.draft;
        const input = { id, revision, actorId: preparer, reason: SEND_REASON, areaCodes };
        const result = await sendDraft(trx, input);
        if (!result.ok) throw new Error(result.code);
        return result.requestId;
      },
      { isolationLevel: 'read committed' },
    );
  }

  function requestRow(id: string): Promise<RequestRow> {
    return superuser(async (client) => {
      const result = await client.query<RequestRow>(
        'select state, attempts, result_code from drive_config_record_request where id = $1',
        [id],
      );
      const [row] = result.rows;
      if (row === undefined) throw new Error('no request');
      return row;
    });
  }

  // The number of the recorded versions of the new drive.
  function versions(): Promise<number> {
    return superuser(async (client) => {
      const result = await client.query(
        'select 1 from drive_config_version where drive_code = $1',
        [NEW_CODE],
      );
      return result.rows.length;
    });
  }

  // A claim of a stopped process is old after 10 minutes: the next run takes the request.
  async function dueAgain(id: string): Promise<void> {
    await pg.guardOff(CENTRAL, (client) =>
      client.query(
        "update drive_config_record_request set next_attempt_at = now(), claimed_at = now() - interval '11 minutes' where id = $1 and state = 'running'",
        [id],
      ),
    );
  }

  // Removes the drafts, the requests and the versions of the new drive.
  async function clean(): Promise<void> {
    await pg.guardOff(CENTRAL, async (client) => {
      await client.query('delete from drive_config_alert');
      await client.query('delete from drive_config_record_request');
      await client.query('delete from drive_config_draft_writer');
      await client.query('delete from drive_config_draft_test_set');
      await client.query('delete from drive_config_draft');
      await client.query('delete from drive_config_test_set where drive_code = $1', [NEW_CODE]);
      await client.query('delete from drive_config_version where drive_code = $1', [NEW_CODE]);
    });
  }

  return {
    pg,
    superuser,
    sent,
    requestRow,
    versions,
    dueAgain,
    clean,
    async stop() {
      await db.destroy();
      await pg.stop();
    },
  };
}

export type RecorderWorld = Awaited<ReturnType<typeof startRecorderWorld>>;
