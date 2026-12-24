// R1-22 (planner decision P11): the edit facts and the rules are those of the version of the
// application. A later version, an approved version that is not published and a withdrawn version
// do not change an edit; a move of the application to a new version (R1-54) does.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { seedVersion } from './drive-list-world.js';
import {
  B1,
  DE,
  E1,
  EDIT_FIELDS,
  E_MID,
  applicationOf,
  body,
  editDrive,
  editToken,
  expectCode,
  laterVersion,
  moveApplication,
  moveTo,
  rowsOf,
  save,
  submittedOn,
} from './edit-world.js';
import type { ProfileWorld } from './profile-world.js';
import { readDraft, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

type JsonObject = Record<string, unknown>;

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  await editDrive(w, DE);
  return { w, c: await w.c() };
}

function windowOf(config: JsonObject): JsonObject {
  return config.editWindow as JsonObject;
}

// Each band of the age rule with the upper age 25.
function upperAge25(config: JsonObject): void {
  const age = (config.rules as JsonObject).age as { bands: JsonObject[] };
  for (const band of age.bands) band.maxYears = 25;
}

function statusOf(res: request.Response): number {
  return res.status;
}

describe('the version of the application', () => {
  it('TC-R1-22-22 the field list is that of the version of the application', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, {
      code: DE,
      version: 2,
      edit: laterVersion((config) => {
        windowOf(config).fields = [...EDIT_FIELDS, 'hs_year'];
      }),
    });
    await moveTo(w, c, a, E_MID);
    const token = await editToken(w, c, a, DE);
    const row = await applicationOf(w, DE, a.id);
    const res = await save(c, a.cookie, DE, body(token, { hs_year: 2014 }));
    expectCode(res, 422, 'field_not_editable', { fields: ['hs_year'] });
    expect(await applicationOf(w, DE, a.id)).toStrictEqual(row);
    expect(await rowsOf(w, DE, 'application_edit')).toEqual([]);
  });

  it('TC-R1-22-71 a recorded version that is not published and a later published version do not change the rules of an edit', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1, { service: 'N' });
    // Test-case difference: v2 is only recorded (not published); the approval and the withdrawal
    // of R1-55/R1-56 do not change what the edit reads (the version of the application).
    await seedVersion(w, { code: DE, version: 2, publish: false, edit: laterVersion(upperAge25) });
    await seedVersion(w, { code: DE, version: 3, edit: laterVersion(upperAge25) });
    await moveTo(w, c, a, E_MID);
    const token = await editToken(w, c, a, DE);
    const res = await save(c, a.cookie, DE, body(token, { class_x_year: 2012 }));
    expect(statusOf(res), res.text).toBe(200);
    expect(await applicationOf(w, DE, a.id)).toMatchObject({
      config_version: 1,
      rules_version: `${DE}.v1`,
    });
  });

  it('TC-R1-22-72 an application moved to v3 uses the rules of v3', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1, { service: 'N' });
    await seedVersion(w, { code: DE, version: 2, publish: false, edit: laterVersion(upperAge25) });
    await seedVersion(w, { code: DE, version: 3, edit: laterVersion(upperAge25) });
    await moveApplication(w, DE, a.id, 3);
    await moveTo(w, c, a, E_MID);
    const token = await editToken(w, c, a, DE);
    const res = await save(c, a.cookie, DE, body(token, { class_x_year: 2012 }));
    expectCode(res, 409, 'not_eligible', { rules: ['age'] });
  });

  it('TC-R1-22-73 a later window applies only after the move of the application to its version', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, {
      code: DE,
      version: 2,
      edit: laterVersion((config) => {
        windowOf(config).closesAt = '2024-04-16T23:59:59+05:30';
        windowOf(config).maxEdits = 2;
      }),
    });
    const at = '2024-04-15T04:30:00.000Z';
    await moveTo(w, c, a, at);
    expectCode(await save(c, a.cookie, DE, B1('x'.repeat(43))), 409, 'edit_window_closed');
    await moveApplication(w, DE, a.id, 2);
    const token = await editToken(w, c, a, DE);
    expect(statusOf(await save(c, a.cookie, DE, B1(token))), 'after the move').toBe(200);
  });

  it('TC-R1-121-03 the edit dates of the submitted page are those of the version of the application', async () => {
    const { w, c } = await setup();
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, {
      code: DE,
      version: 2,
      edit: laterVersion((config) => {
        windowOf(config).closesAt = '2024-04-16T23:59:59+05:30';
        windowOf(config).maxEdits = 2;
      }),
    });
    await moveTo(w, c, a, E_MID);
    const shown = async () => {
      const res = await readDraft(c, a.cookie, DE);
      expect(res.status, res.text).toBe(200);
      return (res.body as { editWindow: unknown }).editWindow;
    };
    expect(await shown()).toMatchObject({ closesAt: '2024-04-14T23:59:59+05:30', maxEdits: 1 });
    await moveApplication(w, DE, a.id, 2);
    expect(await shown()).toMatchObject({ closesAt: '2024-04-16T23:59:59+05:30', maxEdits: 2 });
  });
});
