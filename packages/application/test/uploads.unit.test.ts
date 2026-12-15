import { describe, expect, it } from 'vitest';
import { buildDraftView } from '../src/view.js';
import { parseDraftView } from '../src/view-schema.js';
import { profileFormValues } from '../src/profile-values.js';
import { parseSlot, PHOTO_LABEL, SIGNATURE_LABEL, uploadSlotsOf } from '../src/uploads.js';
import { editedDrive, renamed, repoDrive, rulesOf } from './support/drives.js';

const DOCS = [
  { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  {
    id: 'caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
  },
  {
    id: 'msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    requiredIf: { op: 'is_true', field: 'msp' },
  },
  {
    id: 'exsm_cert',
    label: { en: 'Ex-serviceman discharge certificate', bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র' },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  },
];

/** `t_docs_2024`: `wbp_cons_2024` with 4 documents and no `uploads` key. */
const DOCS_DRIVE = editedDrive('wbp_cons_2024', (config) => {
  renamed(config, 't_docs_2024');
  rulesOf(config).documents = JSON.parse(JSON.stringify(DOCS)) as unknown;
});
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
    { dateOfBirth: '1995-06-15', gender: 'male', category: 'UR', permanentStateCode: 'IN-WB' },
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
      },
      profile,
      birthDate: '1995-06-15',
      files,
      applicant: { name: 'ANANYA MONDAL', fatherName: null, motherName: null },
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
