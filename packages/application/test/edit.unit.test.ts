// R1-22 (design §8.6): the pure edit plan of a submitted application.
import { EDIT_PROFILE_FIELDS } from '@prb/drives';
import type { EditWindowFacts } from '@prb/drives';
import { PROFILE_FIELDS } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import {
  editedProfileValues,
  parseEditBody,
  parseEditChanges,
  planEdit,
  requiredDocumentsOfEdit,
} from '../src/edit.js';
import * as mainEntry from '../src/index.js';
import type { DraftValues, ProfileFormValues } from '../src/types.js';
import {
  EDU_W,
  SVC_N,
  crossSectionEditDrive,
  documentEditDrive,
  editDrive,
  profileOf,
  svcH,
} from './support/drives.js';

const DRIVE = editDrive();
const WINDOW = DRIVE.facts.editWindow as EditWindowFacts;

/** The personal answers of `A1` that are not profile values. */
const PERSONAL = {
  govt_employed: true,
  govt_organisation: 'Kolkata Police',
  criminal_case: false,
};

/** A submitted candidate: the profile of the snapshot and the stored values of the row. */
function candidate(
  profileValues: Partial<Record<string, string | boolean>>,
  answers: Record<string, string | number | boolean>,
): { profile: ProfileFormValues; stored: DraftValues } {
  const base = profileOf(profileValues);
  const stored: DraftValues = { ...base.values, ...answers };
  return { profile: editedProfileValues(base, stored, WINDOW.fields), stored };
}

/** `A1`: a Home Guard with 3 years of service, category G, 28 years on 2024-01-01. */
function a1(answers: Record<string, string | number | boolean> = {}) {
  return candidate({}, { ...PERSONAL, ...svcH(3, 0, 0), ...EDU_W, ...answers });
}

function plan(
  input: { profile: ProfileFormValues; stored: DraftValues },
  changes: Record<string, unknown>,
) {
  return planEdit({ rules: DRIVE.rules, editWindow: WINDOW, ...input, changes });
}

describe('planEdit (R1-22 P9)', () => {
  it('R1-22 P9 a an unknown key gives bad_request', () => {
    expect(plan(a1(), { xyz: 1 })).toEqual({ ok: false, code: 'bad_request' });
    expect(plan(a1(), { photo: 'x' })).toEqual({ ok: false, code: 'bad_request' });
  });

  it('R1-22 P9 b a field that is not in the list gives field_not_editable, in the body order', () => {
    expect(plan(a1(), { gender: 'F' })).toEqual({
      ok: false,
      code: 'field_not_editable',
      fields: ['gender'],
    });
    expect(
      plan(a1(), { service_years: 5, domicile_state: '10', birth_date: '1990-01-01' }),
    ).toEqual({ ok: false, code: 'field_not_editable', fields: ['domicile_state', 'birth_date'] });
  });

  it('R1-22 P9 c a value that fails the field check gives draft_invalid with 1 issue', () => {
    const result = plan(a1(), { service_years: 41 });
    expect(result.ok).toBe(false);
    if (result.ok || result.code !== 'draft_invalid') throw new Error('not draft_invalid');
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      fieldId: 'service_years',
      path: 'values.service_years',
    });
  });

  it('R1-22 P9 d a value of a hidden field gives draft_invalid', () => {
    const input = a1({ govt_employed: false });
    delete input.stored.govt_organisation;
    const result = plan(input, { govt_organisation: 'Kolkata Police' });
    expect(result).toMatchObject({ ok: false, code: 'draft_invalid' });
    if (result.ok || result.code !== 'draft_invalid') throw new Error('not draft_invalid');
    expect(result.issues.map((issue) => issue.fieldId)).toEqual(['govt_organisation']);
  });

  it('R1-22 P9 e a category pair that is not in the list gives category_change_not_allowed', () => {
    const input = candidate({ category: 'C' }, { ...PERSONAL, ...svcH(3, 0, 0), ...EDU_W });
    expect(plan(input, { category: 'G' })).toEqual({
      ok: false,
      code: 'category_change_not_allowed',
    });
  });

  it('R1-22 P9 e2 an empty category list permits no category change (deny by default)', () => {
    // Legacy MST_CategoryAllowedEdit: a pair that is not in the list is refused. A file that
    // has no pairs permits no change, not each change.
    const noPairs: EditWindowFacts = { ...WINDOW, categoryChanges: [] };
    const input = a1();
    expect(
      planEdit({ rules: DRIVE.rules, editWindow: noPairs, ...input, changes: { category: 'O' } }),
    ).toEqual({ ok: false, code: 'category_change_not_allowed' });
    // The same category is no change of the category: the other changes go on.
    const same = planEdit({
      rules: DRIVE.rules,
      editWindow: noPairs,
      ...a1(),
      changes: { category: 'G', service_years: 5 },
    });
    expect(same.ok).toBe(true);
  });

  it('R1-22 P9 f the stored value gives no_change; an NFD text of the stored NFC text also', () => {
    expect(plan(a1(), { service_years: 3 })).toEqual({ ok: false, code: 'no_change' });
    expect(plan(a1(), {})).toEqual({ ok: false, code: 'no_change' });
    const nfc = 'বোলপুর পুলিশ'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    expect(plan(a1({ govt_organisation: nfc }), { govt_organisation: nfd })).toEqual({
      ok: false,
      code: 'no_change',
    });
  });

  it('R1-22 P9 g 31 years, service group N, category O to G gives not_eligible with age', () => {
    const input = candidate(
      { birth_date: '1992-06-15', gender: 'F', category: 'O' },
      { ...PERSONAL, ...SVC_N, ...EDU_W },
    );
    expect(plan(input, { category: 'G' })).toEqual({
      ok: false,
      code: 'not_eligible',
      rules: ['age'],
    });
  });

  it('R1-22 P9 h a good change: the old and the new values hold only the changed field', () => {
    const result = plan(a1(), { service_years: 5 });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.oldValues).toEqual({ service_years: 3 });
    expect(result.newValues).toEqual({ service_years: 5 });
    expect(result.effective.service_years).toBe(5);
    expect(result.effective.category).toBe('G');
    expect(result.result.overall).toBe('eligible');
  });

  it('R1-22 P9 h a category change is in the effective values (O to G at 28 years)', () => {
    const input = candidate({ category: 'O' }, { ...PERSONAL, ...SVC_N, ...EDU_W });
    const result = plan(input, { category: 'G', class_x_year: 2012 });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.oldValues).toEqual({ category: 'O', class_x_year: 2011 });
    expect(result.newValues).toEqual({ category: 'G', class_x_year: 2012 });
    expect(result.effective.category).toBe('G');
  });
});

describe('planEdit checks the full value set (R1-22 gate finding)', () => {
  it('R1-22 P9 i a change that shows a required empty field of another section gives draft_invalid', () => {
    const cross = crossSectionEditDrive();
    const window = cross.facts.editWindow as EditWindowFacts;
    const base = profileOf({});
    const stored: DraftValues = {
      ...base.values,
      ...PERSONAL,
      govt_employed: false,
      ...svcH(3, 0, 0),
      ...EDU_W,
    };
    delete stored.govt_organisation;
    const profile = editedProfileValues(base, stored, window.fields);
    const result = planEdit({
      rules: cross.rules,
      editWindow: window,
      stored,
      profile,
      changes: { govt_employed: true },
    });
    expect(result).toMatchObject({ ok: false, code: 'draft_invalid' });
    if (result.ok || result.code !== 'draft_invalid') throw new Error('not draft_invalid');
    expect(result.issues).toEqual([
      expect.objectContaining({ fieldId: 'govt_organisation', path: 'values.govt_organisation' }),
    ]);
  });
});

describe('editedProfileValues (R1-22 P10)', () => {
  it('R1-22 P10 an editable profile field takes the stored value; the others stay', () => {
    const base = profileOf({ category: 'G' });
    const stored: DraftValues = { ...base.values, category: 'O' };
    const edited = editedProfileValues(base, stored, ['category']);
    expect(edited.values.category).toBe('O');
    expect(edited.values.birth_date).toBe(base.values.birth_date);
    expect(edited.fromProfile).not.toContain('category');
    expect(edited.fromProfile).toContain('birth_date');
    expect(editedProfileValues(base, stored, [])).toEqual(base);
    expect(base.values.category).toBe('G');
  });

  it('R1-22 P10 an editable field drops its allowed options', () => {
    const base: ProfileFormValues = {
      values: { birth_date: '1995-06-15' },
      fromProfile: ['birth_date'],
      allowedOptions: { category: ['A', 'B'] },
    };
    const edited = editedProfileValues(base, { category: 'A' }, ['category']);
    expect(edited.allowedOptions).toEqual({ category: ['A', 'B'] });
    const withCategory: ProfileFormValues = {
      ...base,
      values: { ...base.values, category: 'A' },
      fromProfile: ['birth_date', 'category'],
    };
    expect(editedProfileValues(withCategory, { category: 'B' }, ['category'])).toEqual({
      values: { birth_date: '1995-06-15', category: 'B' },
      fromProfile: ['birth_date'],
      allowedOptions: {},
    });
  });
});

describe('parseEditBody (R1-22 P14)', () => {
  // Owner answer Q5 (b): 1 token of the SMS code and 1 token of the e-mail code.
  const good = {
    version: 1,
    changes: { service_years: 5 },
    smsToken: 'token-1',
    emailToken: 'token-2',
  };

  it('R1-22 P14 a good body', () => {
    expect(parseEditBody(good)).toEqual(good);
    expect(parseEditBody({ ...good, changes: {} })).toEqual({ ...good, changes: {} });
    expect(
      parseEditBody({ ...good, changes: { a: 'x', b: 1.5, c: true, d: null, e: ['x', 'y'] } }),
    ).not.toBeNull();
  });

  it('R1-22 P14 parseEditBody refuses a wrong body (also 1 token of 2 and the old key verificationToken)', () => {
    const noChanges = { version: good.version, smsToken: good.smsToken, emailToken: 'token-2' };
    const noToken = { version: good.version, changes: good.changes };
    const noEmailToken = { version: good.version, changes: good.changes, smsToken: 'token-1' };
    const noSmsToken = { version: good.version, changes: good.changes, emailToken: 'token-2' };
    const bodies: unknown[] = [
      { ...good, applicationNo: 'TE24000002' },
      noChanges,
      noToken,
      noEmailToken,
      noSmsToken,
      { version: 1, changes: good.changes, verificationToken: 'token-1' },
      { ...good, verificationToken: 'token-1' },
      { ...good, version: 0 },
      { ...good, version: '1' },
      { ...good, version: 12 },
      { ...good, version: 1.5 },
      { ...good, smsToken: '' },
      { ...good, smsToken: 'x'.repeat(201) },
      { ...good, emailToken: '' },
      { ...good, emailToken: 'x'.repeat(201) },
      { ...good, changes: { a: 'x'.repeat(2001) } },
      { ...good, changes: { a: Number.POSITIVE_INFINITY } },
      { ...good, changes: { a: { b: 1 } } },
      { ...good, changes: [] },
      {
        ...good,
        changes: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${String(i)}`, 1])),
      },
      null,
      'x',
    ];
    for (const body of bodies) expect(parseEditBody(body)).toBeNull();
  });
});

describe('the entries (R1-22)', () => {
  it('R1-22 P4 the profile field IDs of @prb/drives are those of @prb/eligibility', () => {
    expect(EDIT_PROFILE_FIELDS.gender).toBe(PROFILE_FIELDS.gender);
    expect(EDIT_PROFILE_FIELDS.category).toBe(PROFILE_FIELDS.category);
  });

  it('R1-22 the main entry exports the edit functions', () => {
    expect(mainEntry.planEdit).toBe(planEdit);
    expect(mainEntry.parseEditBody).toBe(parseEditBody);
    expect(mainEntry.editedProfileValues).toBe(editedProfileValues);
    expect(mainEntry.parseEditChanges).toBe(parseEditChanges);
    expect(mainEntry.requiredDocumentsOfEdit).toBe(requiredDocumentsOfEdit);
  });
});

describe('TC-R1-22-91 an edit that needs a new document (owner review Q12)', () => {
  const DOC = documentEditDrive();
  const DOC_WINDOW = DOC.facts.editWindow as EditWindowFacts;
  const planOf = (uploadedSlots: readonly string[] | undefined, changes: Record<string, unknown>) =>
    planEdit({
      rules: DOC.rules,
      editWindow: DOC_WINDOW,
      ...a1(),
      changes,
      ...(uploadedSlots === undefined ? {} : { uploadedSlots }),
    });

  it('TC-R1-22-91 (a) G to O needs caste_cert, which the application does not have: document_needed', () => {
    expect(planOf(['photo', 'signature', 'document.madhyamik_admit'], { category: 'O' })).toEqual({
      ok: false,
      code: 'document_needed',
      documents: ['caste_cert'],
    });
    // No uploaded slot given: no document.
    expect(planOf(undefined, { category: 'O' })).toEqual({
      ok: false,
      code: 'document_needed',
      documents: ['caste_cert'],
    });
  });

  it('TC-R1-22-91 (b) the application has the document: the edit goes on', () => {
    const result = planOf(['document.madhyamik_admit', 'document.caste_cert'], { category: 'O' });
    expect(result.ok).toBe(true);
  });

  it('TC-R1-22-91 (c) a change that needs no new document goes on; a document that the values needed before the edit is not asked for', () => {
    expect(planOf(['document.madhyamik_admit'], { service_years: 5 }).ok).toBe(true);
    expect(planOf([], { service_years: 5 }).ok).toBe(true);
  });
});

describe('the documents of an edit (R1-85)', () => {
  it('TC-R1-85-14 (unit) parseEditChanges takes exactly the version and the changes', () => {
    const good = { version: 1, changes: { category: 'O', service_years: null } };
    expect(parseEditChanges(good)).toEqual(good);
    const bodies: unknown[] = [
      { ...good, smsToken: 'token-1' },
      { version: 1 },
      { changes: good.changes },
      { ...good, version: 12 },
      { ...good, changes: { a: { b: 1 } } },
      { ...good, changes: undefined },
      null,
    ];
    for (const body of bodies) expect(parseEditChanges(body)).toBeNull();
  });

  it('TC-R1-85-04 (unit) requiredDocumentsOfEdit gives the documents of the stored values', () => {
    const { rules, facts } = documentEditDrive();
    const editWindow = facts.editWindow as EditWindowFacts;
    const needed = (stored: Record<string, string>) => {
      const base = a1();
      const values = { ...base.stored, ...stored };
      const profile = editedProfileValues(profileOf({}), values, editWindow.fields);
      return requiredDocumentsOfEdit({ rules, editWindow, stored: values, profile });
    };
    expect(needed({})).not.toContain('caste_cert');
    // The stored category counts, not that of the profile snapshot.
    expect(needed({ category: 'O' })).toContain('caste_cert');
  });
});
