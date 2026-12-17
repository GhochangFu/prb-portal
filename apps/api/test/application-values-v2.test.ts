// R1-61 TC-R1-61-83: the new form values of W2 (version 2) are in the application row, and the flat
// view v_application has a column for each of them after the operator step refreshFlatViews (P16:
// no product code calls it, so the test does).
import type { DraftView } from '@prb/application';
import { refreshFlatViews } from '@prb/db';
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { DBW, completeDraft, legacyAccount, publishW2, subBody } from './legacy-fields-world.js';
import { T1, applicationOf, readDraft, setClock, submit, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

// The 8 values of the test case, by the codes and texts of W2.
const VALUES = {
  msp: true,
  msp_from: '2021-06-01',
  msp_to: '2023-06-01',
  msp_area: 'national',
  msp_discipline: 'kabaddi',
  nco: true,
  nco_registration_no: 'REG123',
  govt_employed: true,
  govt_organisation: 'WB Transport Corporation',
  criminal_case: false,
};
const NEW_KEYS = [
  'msp_area',
  'msp_discipline',
  'nco_registration_no',
  'govt_employed',
  'govt_organisation',
  'criminal_case',
] as const;

describe('R1-61 the new form values in the application row', () => {
  it('TC-R1-61-83 new drive form values in the application row and the flat view', async () => {
    const w = world();
    setClock(w, T1);
    await publishW2(w);
    const c = await w.c();
    const a = await completeDraft(await legacyAccount(w, c, {}), VALUES);
    const view = (await readDraft(c, a.cookie, DBW)).body as DraftView;
    expect(view.configVersion).toBe(2);
    const res = await submit(
      c,
      a.cookie,
      DBW,
      subBody(
        a.version,
        view.checklist.map((item) => item.id),
      ),
    );
    expect(res.status, res.text).toBe(200);

    const row = await applicationOf(w, DBW, a.id);
    expect(row?.config_version).toBe(2);
    const stored = row?.extra_fields as Record<string, unknown>;
    expect(stored).toMatchObject({
      msp_area: 'national',
      msp_discipline: 'kabaddi',
      nco_registration_no: 'REG123',
      govt_employed: true,
      govt_organisation: 'WB Transport Corporation',
      criminal_case: false,
    });

    // The operator step of P16, then the view has a column for each key, with the value as text.
    await refreshFlatViews('wbp_cons_2024', [...NEW_KEYS], { url: w.pg.migratorUrl });
    const flat = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<Record<string, string | null>>(
        'select msp_area, msp_discipline, nco_registration_no, govt_employed, govt_organisation, criminal_case from v_application where application_no = $1',
        [row?.application_no],
      );
      return result.rows;
    });
    expect(flat).toStrictEqual([
      {
        msp_area: 'national',
        msp_discipline: 'kabaddi',
        nco_registration_no: 'REG123',
        govt_employed: 'true',
        govt_organisation: 'WB Transport Corporation',
        criminal_case: 'false',
      },
    ]);
  });
});
