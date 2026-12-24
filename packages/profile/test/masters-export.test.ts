// The export of the master data (R1-107): the file of the loader, from 1 state of the tables.
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  MasterStateRefused,
  addMasterRow,
  exportMastersText,
  parseMastersFile,
  renameMasterRow,
} from '../src/index.js';
import { CENTRAL, fileRows, startMastersWorld, type MasterFile } from './masters-world.js';
import type { MastersWorld } from './masters-world.js';

let w: MastersWorld;

beforeAll(async () => {
  w = await startMastersWorld();
});

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.seed();
});

function exported(): Promise<string> {
  return w.adminDb.transaction().setIsolationLevel('repeatable read').execute(exportMastersText);
}

describe('the export of the master data', () => {
  it('TC-R1-107-52 (store) the text has the keys and the form of the file', async () => {
    const text = await exported();
    const file = JSON.parse(text) as MasterFile;
    expect(text).toBe(`${JSON.stringify(file, null, 2)}\n`);
    expect(text).not.toContain('\\u');
    expect(Object.keys(file)).toEqual([
      'states',
      'commissionerates',
      'districts',
      'subdivisions',
      'policeStations',
    ]);
    const base = ['nameEn', 'nameBn', 'active'];
    for (const rows of [file.states, file.commissionerates, file.districts]) {
      for (const row of rows) expect(Object.keys(row)).toEqual(['code', ...base]);
    }
    for (const row of file.subdivisions) {
      expect(Object.keys(row)).toEqual(['code', 'districtCode', ...base]);
    }
    for (const row of file.policeStations) {
      const unit = ['TP111', 'TP112'].includes(row.code) ? ['commissionerateCode'] : [];
      expect(Object.keys(row)).toEqual(['code', 'subdivisionCode', ...unit, ...base]);
    }
    expect(file.states.map((row) => row.code)).toEqual(['IN-AS', 'IN-DL', 'IN-LD', 'IN-WB']);
    expect(fileRows(file)).toEqual(await w.rows());
  });

  it('TC-R1-107-56 the export is 1 state of the tables', async () => {
    const names = { nameEn: 'New Area', nameBn: 'নতুন এলাকা', commissionerate: null };
    const added = ['TD3', 'TS31', 'TP311'];
    const text = await w.adminDb
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        // The first statement fixes the snapshot of the transaction.
        await sql`select code from district limit 1`.execute(trx);
        await w.asAdmin((other) =>
          addMasterRow(other, 'districts', { code: 'TD3', parent: null, ...names }),
        );
        await w.asAdmin((other) =>
          addMasterRow(other, 'subdivisions', { code: 'TS31', parent: 'TD3', ...names }),
        );
        await w.asAdmin((other) =>
          addMasterRow(other, 'police-stations', { code: 'TP311', parent: 'TS31', ...names }),
        );
        return exportMastersText(trx);
      });
    const codesOf = (value: string) =>
      Object.values(parseMastersFile(value))
        .flat()
        .map((row: { code: string }) => row.code);
    expect(codesOf(text)).toHaveLength(21);
    expect(codesOf(text).filter((code) => added.includes(code))).toEqual([]);
    const next = codesOf(await exported());
    expect(next).toHaveLength(24);
    expect(next).toEqual(expect.arrayContaining(added));
  });

  it('TC-R1-107-53 (store) a state that the loader refuses stops the export and each change', async () => {
    // Direct SQL makes the state: 2 police stations name an inactive commissionerate.
    await w.world.guardOff(CENTRAL, async (admin) => {
      await admin.query("update commissionerate set active = false where code = '17'");
    });
    const before = await w.state();
    const error: unknown = await exported().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MasterStateRefused);
    expect((error as Error).message).toBe('master_commissionerate_inactive');
    expect((error as Error).cause).toBeUndefined();

    const change: unknown = await w
      .asAdmin(async (trx) => {
        const row = await sql<{ version: string }>`
          select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as version
            from district where code = 'TD2'`.execute(trx);
        return renameMasterRow(trx, 'districts', 'TD2', {
          nameEn: 'Nadia A',
          nameBn: 'নদিয়া',
          version: row.rows[0]?.version ?? '',
        });
      })
      .catch((caught: unknown) => caught);
    expect(change).toBeInstanceOf(MasterStateRefused);
    expect(await w.state()).toEqual(before);
  });
});
