import { describe, expect, it } from 'vitest';
import { buildDraftView } from '../src/view.js';
import { parseDraftView } from '../src/view-schema.js';
import { profileFormValues } from '../src/profile-values.js';
import {
  documentRowsOf,
  parseSlot,
  PHOTO_LABEL,
  SIGNATURE_LABEL,
  uploadSlotsOf,
} from '../src/uploads.js';
import { DOCS, docsDrive, draftProfileOf, repoDrive } from './support/drives.js';

/** `t_docs_2024`: `wbp_cons_2024` with 4 documents and no `uploads` key. */
const DOCS_DRIVE = docsDrive();
const CONS = repoDrive('wbp_cons_2024');
const A = { category: 'G', service_group: 'N', msp: false };
const DOC_LIMITS = { contentTypes: ['application/pdf'], minBytes: 102400, maxBytes: 307200 };

function slots(values: Record<string, unknown>, drive = DOCS_DRIVE): string[] {
  return uploadSlotsOf(drive.facts, drive.rules, values).map((slot) => slot.slot);
}

describe('uploadSlotsOf', () => {
  it('TC-R1-15-05 the slots follow the saved values', () => {
    expect(slots(A)).toEqual(['photo', 'signature', 'document.madhyamik_admit']);
    expect(slots({ ...A, category: 'O' })).toEqual([
      'photo',
      'signature',
      'document.madhyamik_admit',
      'document.caste_cert',
    ]);
    expect(slots({ ...A, msp: true })).toEqual([...slots(A), 'document.msp_cert']);
    expect(slots({ ...A, service_group: 'E' })).toEqual([...slots(A), 'document.exsm_cert']);
    expect(slots({ category: 'G' })).toEqual(slots(A));
    expect(slots({ ...A, category: 'O' }, CONS)).toEqual(['photo', 'signature']);
  });

  it('TC-R1-15-05 the labels and the limits of each slot', () => {
    const all = uploadSlotsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, {
      ...A,
      category: 'O',
      msp: true,
      service_group: 'E',
    });
    expect(all.map((slot) => slot.kind)).toEqual([
      'photo',
      'signature',
      'document',
      'document',
      'document',
      'document',
    ]);
    expect(all[0]?.label).toEqual({ en: 'Photograph', bn: 'ছবি' });
    expect(all[1]?.label).toEqual({ en: 'Signature', bn: 'স্বাক্ষর' });
    expect(PHOTO_LABEL).toEqual(all[0]?.label);
    expect(SIGNATURE_LABEL).toEqual(all[1]?.label);
    expect(all[2]?.label).toEqual(DOCS[0]?.label);
    expect(all[5]?.label).toEqual(DOCS[3]?.label);
    expect(all[0]?.limits).toEqual({
      contentTypes: ['image/jpeg'],
      minBytes: 10240,
      maxBytes: 51200,
      widthPx: 138,
      heightPx: 177,
    });
    expect(all[1]?.limits).toEqual({
      contentTypes: ['image/jpeg'],
      minBytes: 10240,
      maxBytes: 30720,
      widthPx: 350,
      heightPx: 90,
    });
    expect(all[2]?.limits).toEqual({ ...DOC_LIMITS, widthPx: null, heightPx: null });
    expect(all[5]?.limits).toEqual({
      contentTypes: ['application/pdf', 'image/jpeg'],
      minBytes: 51200,
      maxBytes: 512000,
      widthPx: null,
      heightPx: null,
    });
  });

  it('TC-R1-15-05 the limits are copies', () => {
    const first = uploadSlotsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, A);
    first[0]?.limits.contentTypes.push('x');
    expect(DOCS_DRIVE.facts.uploads.photo.contentTypes).toEqual(['image/jpeg']);
  });
});

describe('documentRowsOf', () => {
  it('TC-R1-60-51 (pure) each document of the drive in order, with needed and requiredIf', () => {
    const rows = documentRowsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, A);
    expect(rows.map((row) => row.slot)).toEqual([
      'document.madhyamik_admit',
      'document.caste_cert',
      'document.msp_cert',
      'document.exsm_cert',
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        ['label', 'limits', 'needed', 'requiredIf', 'slot'].sort(),
      );
    }
    expect(rows.map((row) => row.needed)).toEqual([true, false, false, false]);
    expect(rows.map((row) => row.requiredIf)).toEqual([
      null,
      { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
      { op: 'is_true', field: 'msp' },
      { op: 'eq', field: 'service_group', value: 'E' },
    ]);
    expect(rows.map((row) => row.label)).toEqual(DOCS.map((document) => document.label));
    expect(rows[0]?.limits).toEqual({ ...DOC_LIMITS, widthPx: null, heightPx: null });
    expect(rows[3]?.limits).toEqual({
      contentTypes: ['application/pdf', 'image/jpeg'],
      minBytes: 51200,
      maxBytes: 512000,
      widthPx: null,
      heightPx: null,
    });
    // `needed` follows the values; the list does not change.
    const all = documentRowsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, {
      ...A,
      category: 'O',
      msp: true,
      service_group: 'E',
    });
    expect(all.map((row) => row.needed)).toEqual([true, true, true, true]);
    // The condition is a copy of the drive file.
    const condition = rows[1]?.requiredIf as { values: string[] };
    condition.values.push('x');
    expect(documentRowsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, A)[1]?.requiredIf).toEqual({
      op: 'in',
      field: 'category',
      values: ['C', 'T', 'O'],
    });
  });

  it('TC-R1-60-51 (pure) a drive with no document gives []', () => {
    expect(documentRowsOf(CONS.facts, CONS.rules, A)).toEqual([]);
  });
});

describe('parseSlot', () => {
  it('TC-R1-15-05 gives the form of a slot', () => {
    expect(parseSlot('photo')).toBe('photo');
    expect(parseSlot('signature')).toBe('signature');
    expect(parseSlot('document.exsm_cert')).toEqual({ documentId: 'exsm_cert' });
    expect(parseSlot('document.A1')).toEqual({ documentId: 'A1' });
    for (const bad of ['', 'Photo', 'document.', 'document.1a', 'document.a-b', 'document.a.b']) {
      expect(parseSlot(bad), bad).toBeNull();
    }
  });
});

describe('the files of the view', () => {
  const profile = profileFormValues(
    {
      dateOfBirth: '1995-06-15',
      gender: 'male',
      category: 'UR',
      permanentStateCode: 'IN-WB',
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
    },
    CONS.rules,
  );
  const CHECKED = new Date('2024-03-10T07:00:00.000Z');

  function view(files: Parameters<typeof buildDraftView>[0]['files']) {
    return buildDraftView({
      facts: CONS.facts,
      rules: CONS.rules,
      window: 'open',
      draft: {
        version: 2,
        fieldValues: profile.values,
        savedSections: [],
        updatedAt: new Date('2024-03-10T06:30:00.000Z'),
        declarations: {},
      },
      profile,
      birthDate: '1995-06-15',
      files,
      applicant: { name: 'ANANYA MONDAL', fatherName: null, motherName: null },
      draftProfile: draftProfileOf(),
      applicantName: 'ANANYA MONDAL',
    });
  }

  it('TC-R1-15-40 (view) the view has files and no key', () => {
    const draft = view([
      { slot: 'photo', sizeBytes: 20480, contentType: 'image/jpeg', checkedAt: CHECKED },
      {
        slot: 'document.msp_cert',
        sizeBytes: 1,
        contentType: 'application/pdf',
        checkedAt: CHECKED,
      },
    ]);
    expect(draft.files.map((file) => file.slot)).toEqual(['photo', 'signature']);
    const [photo, signature] = draft.files;
    expect(photo).toMatchObject({
      slot: 'photo',
      label: { en: 'Photograph', bn: 'ছবি' },
      required: true,
      state: 'checked',
      sizeBytes: 20480,
      contentType: 'image/jpeg',
      checkedAt: '2024-03-10T07:00:00.000Z',
    });
    expect(signature).toMatchObject({
      slot: 'signature',
      state: 'missing',
      sizeBytes: null,
      contentType: null,
      checkedAt: null,
    });
    for (const file of draft.files) {
      expect(Object.keys(file).sort()).toEqual(
        [
          'checkedAt',
          'contentType',
          'label',
          'limits',
          'required',
          'sizeBytes',
          'slot',
          'state',
        ].sort(),
      );
    }
    expect(draft.uploads).toEqual(CONS.facts.uploads);
    expect(draft.uploads).not.toBe(CONS.facts.uploads);
    expect(draft.uploads.photo).not.toBe(CONS.facts.uploads.photo);
    expect(JSON.stringify(draft)).not.toMatch(/files\/|X-Amz-|sha256/);
  });

  it('TC-R1-15-40 (schema) parseDraftView keeps uploads and files', () => {
    const draft = view([
      { slot: 'photo', sizeBytes: 20480, contentType: 'image/jpeg', checkedAt: CHECKED },
    ]);
    const json = JSON.parse(JSON.stringify(draft)) as { files: { state: string }[] };
    expect(parseDraftView(json)).toEqual(draft);
    const bad = { ...json, files: [{ ...json.files[0], state: 'x' }] };
    expect(parseDraftView(bad)).toBeNull();
    expect(parseDraftView({ ...json, uploads: undefined })).toBeNull();
  });
});
