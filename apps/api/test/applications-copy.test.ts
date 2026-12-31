// "My applications" during the summary copy (R1-23, design 6.4: the copy "can be some seconds
// late"). The read is 1 statement, so a read during a copy run gives the row before the run or the
// row after it, never a mix; the read takes no lock, so each copy run writes its row.
import { runSummaryCopy } from '@prb/summary';
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { apps } from './applications-world.js';
import { B0, T1, draftD4, setClock, submit, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const SILENT = { info: () => undefined, error: () => undefined };

interface Entry {
  paymentState: unknown;
  changedAt: string;
  kind: string;
}

// changed_at is a Date of the pg driver (milliseconds), as in the read of the API.
function entryOf(row: Row): Entry {
  return {
    paymentState: row.payment_state,
    changedAt: (row.changed_at as Date).toISOString(),
    kind: row.payment_state === 'pending' ? 'pay' : 'download',
  };
}

describe('GET /candidate/v1/applications during the summary copy', () => {
  it('TC-R1-23-18 a read during the summary copy gives 1 version of the row', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await draftD4(w, c);
    const submitted = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(submitted.status, submitted.text).toBe(200);
    const deps = { centralDatabaseUrl: w.pg.appUrl, logger: SILENT };
    await runSummaryCopy(deps);

    const summaryRow = (): Promise<Row> =>
      w.central(async (client) => {
        const result = await client.query<Row>(
          'select payment_state, changed_at, version::int as version from public.candidate_summary where candidate_id = $1 and drive_code = $2',
          [p1.id, DBW],
        );
        const row = result.rows[0];
        if (row === undefined) throw new Error('no summary row');
        return row;
      });

    expect((await summaryRow()).version).toBe(1);
    for (let i = 1; i <= 20; i += 1) {
      const before = await summaryRow();
      // As the superuser on the drive database: the version and outbox triggers run.
      await withAdmin(w.pg, driveDb(DBW), async (client) => {
        await client.query(
          'update public.application set payment_state = $1 where candidate_id = $2',
          [i % 2 === 1 ? 'paid' : 'pending', p1.id],
        );
      });
      const [res, copy] = await Promise.all([apps(c, p1.cookie), runSummaryCopy(deps)]);
      const after = await summaryRow();
      expect(res.status, res.text).toBe(200);
      const body = res.body as {
        applications: {
          driveCode: string;
          applicationNo: string | null;
          paymentState: unknown;
          changedAt: string;
          nextAction: { kind: string };
        }[];
      };
      const entry = body.applications.find((item) => item.driveCode === DBW);
      if (entry === undefined) throw new Error('no entry');
      expect(entry.applicationNo).toBe('WC240000001');
      const got: Entry = {
        paymentState: entry.paymentState,
        changedAt: entry.changedAt,
        kind: entry.nextAction.kind,
      };
      expect([entryOf(before), entryOf(after)]).toContainEqual(got);
      expect(copy.entries.find((item) => item.drive === DBW)).toMatchObject({
        status: 'copied',
        written: 1,
      });
    }
    expect((await summaryRow()).version).toBe(21);
  });
});
