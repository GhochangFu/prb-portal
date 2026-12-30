// The exam year of the profile in an application (R1-152): the server sets the year from the
// education section of the profile, a body cannot send another year, and a submitted application
// keeps the year that it has.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { driveDb } from '@prb/test-world';
import { EDU_B, P1, expectInvalid, setYears } from './draft-world.js';
import {
  DE,
  E1,
  E_MID,
  EDIT_FIELDS,
  body as editBody,
  editDrive,
  editToken,
  ev,
  laterVersion,
  moveTo,
  save,
  submittedOn,
} from './edit-world.js';
import { seedVersion } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  T1,
  applicationOf,
  draftD4,
  draftRow,
  readDraft,
  saveSection,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';

interface View {
  version: number;
  values: Record<string, unknown>;
  fromProfile: string[];
  examYears?: Record<string, number | null>;
  sections: { id: string; state: string }[];
}

function viewOf(res: request.Response): View {
  expect(res.status, res.text).toBe(200);
  return res.body as View;
}

function educationOf(view: View): string | undefined {
  return view.sections.find((section) => section.id === 'education')?.state;
}

/** Writes a value into the stored fields of 1 row: a row of before R1-152 (a test change as the
 *  database owner, no trigger). */
async function typedYear(
  w: ProfileWorld,
  code: string,
  table: 'application' | 'application_draft',
  accountId: string,
  year: number,
): Promise<void> {
  await w.pg.guardOff(driveDb(code), async (c) => {
    const result =
      table === 'application'
        ? await c.query(
            "update public.application set extra_fields = jsonb_set(extra_fields, '{class_x_year}', to_jsonb($2::int)) where candidate_id = $1",
            [accountId, year],
          )
        : await c.query(
            "update public.application_draft set field_values = jsonb_set(field_values, '{class_x_year}', to_jsonb($2::int)) where candidate_id = $1",
            [accountId, year],
          );
    if (result.rowCount !== 1) throw new Error(`no row in ${table}`);
  });
}

describe('the exam year of a draft', () => {
  it('TC-R1-152-45 the view, the draft and the application have the year of the profile', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const made = await draftD4(w, c, P1);
    const view = viewOf(await readDraft(c, made.cookie, DBW));
    expect(view.values).toMatchObject({ class_x_year: 2011, hs_year: 2013, graduation_year: 2016 });
    expect(view.fromProfile).toEqual(expect.arrayContaining(['class_x_year', 'hs_year']));
    expect(view.examYears).toEqual({ class_x_year: 2011, hs_year: 2013, graduation_year: 2016 });

    // A changed request: also the same year is not an answer of the candidate.
    for (const year of [2005, 2011]) {
      expectInvalid(
        await saveSection(c, made.cookie, DBW, 'education', made.version, {
          ...EDU_B,
          class_x_year: year,
        }),
        [{ fieldId: 'class_x_year', code: 'from_profile' }],
      );
    }
    expect((await draftRow(w, DBW, made.id))?.field_values).toMatchObject({ class_x_year: 2011 });

    const sent = await submit(c, made.cookie, DBW, B0(made.version));
    expect(sent.status, sent.text).toBe(200);
    expect(sent.body).not.toHaveProperty('examYears');
    expect((await applicationOf(w, DBW, made.id))?.extra_fields).toMatchObject({
      class_x_year: 2011,
      hs_year: 2013,
      graduation_year: 2016,
    });
  });

  it('TC-R1-152-46 no Madhyamik in the profile: the step waits for the level', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const made = await draftD4(w, c, P1);
    await setYears(w, made.cookie, [null, 2013, 2016]);
    const view = viewOf(await readDraft(c, made.cookie, DBW));
    expect(view.examYears).toMatchObject({ class_x_year: null });
    expect(view.values).not.toHaveProperty('class_x_year');
    expect(educationOf(view)).toBe('incomplete');
    expectInvalid(await saveSection(c, made.cookie, DBW, 'education', made.version, EDU_B), [
      { fieldId: 'class_x_year', code: 'required' },
    ]);

    await setYears(w, made.cookie, [2010, 2013, 2016]);
    const saved = viewOf(await saveSection(c, made.cookie, DBW, 'education', made.version, EDU_B));
    expect(saved.values.class_x_year).toBe(2010);
    expect(educationOf(saved)).toBe('complete');
  });

  it('TC-R1-152-47 an old draft with another typed year: the year of the profile applies', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const made = await draftD4(w, c, P1);
    await typedYear(w, DBW, 'application_draft', made.id, 2009);
    const view = viewOf(await readDraft(c, made.cookie, DBW));
    expect(view.values.class_x_year).toBe(2011);
    expect(educationOf(view)).toBe('incomplete');
    const refused = await submit(c, made.cookie, DBW, B0(made.version));
    expect(refused.status, refused.text).toBe(409);
    expect(refused.body).toMatchObject({ error: 'section_incomplete', sections: ['education'] });

    const saved = viewOf(await saveSection(c, made.cookie, DBW, 'education', made.version, EDU_B));
    const sent = await submit(c, made.cookie, DBW, B0(saved.version));
    expect(sent.status, sent.text).toBe(200);
    expect((await applicationOf(w, DBW, made.id))?.extra_fields).toMatchObject({
      class_x_year: 2011,
    });
  });
});

describe('the exam year of a submitted application', () => {
  it('TC-R1-152-48 the typed year stays, and a version that lists the field can change it', async () => {
    const w = world();
    setClock(w, T1);
    await editDrive(w, DE);
    const c = await w.c();
    const made = await submittedOn(w, c, DE, E1);
    await typedYear(w, DE, 'application', made.id, 2009);

    const read = viewOf(await readDraft(c, made.cookie, DE));
    expect(read.values.class_x_year).toBe(2009);
    expect(read).not.toHaveProperty('examYears');

    await moveTo(w, c, made, E_MID);
    const edit = await ev(c, made.cookie, DE);
    expect(edit.status, edit.text).toBe(200);
    expect((edit.body as { view: View }).view.values.class_x_year).toBe(2009);
    const token = await editToken(w, c, made, DE);
    const first = await save(c, made.cookie, DE, editBody(token, { class_x_year: 2008 }));
    expect(first.status, first.text).toBe(200);
    expect((await applicationOf(w, DE, made.id))?.extra_fields).toMatchObject({
      class_x_year: 2008,
      hs_year: 2013,
    });

    // A later version with one more year field in the list still loads.
    await expect(
      seedVersion(w, {
        code: DE,
        version: 2,
        edit: laterVersion((config) => {
          (config.editWindow as { fields: string[] }).fields = [...EDIT_FIELDS, 'hs_year'];
        }),
      }),
    ).resolves.toBeUndefined();
  });
});
