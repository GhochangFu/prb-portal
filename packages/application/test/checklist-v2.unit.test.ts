// R1-61: the boxes of the preview checklist of the v2 drive files (owner decision OQ2 (b) of R1-16):
// the profile boxes (P10), the box of the exempted category (P22) and the digest (P11).
import { STANDARD_FIELDS } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import { checklistOf } from '../src/checklist.js';
import { checklistProfileOf, profileKeyOf } from '../src/checklist-profile.js';
import { checklistCanonicalOf, checklistDigestOf } from '../src/checklist-digest.js';
import { effectiveValues } from '../src/merge.js';
import type { ChecklistItem, DraftProfile } from '../src/view-types.js';
import type { LoadedDrive } from './support/drives.js';
import {
  ADDR1_VIEW,
  ADDR3_VIEW,
  EDU_W,
  draftProfileOf,
  editedDrive,
  profileOf,
  repoDrive,
} from './support/drives.js';

const P1 = profileOf();
const PROFILE_IDS = [
  'father_name',
  'mother_name',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'community',
];

/** The answers of a constable v2 draft; `nco` chooses the exempted category. */
function consValues(nco: boolean): Record<string, unknown> {
  return {
    ...P1.values,
    ...EDU_W,
    service_group: 'N',
    nco,
    ...(nco ? { nco_registration_no: 'LAB/2020/1234' } : {}),
    msp: false,
    govt_employed: false,
    criminal_case: false,
  };
}

const SI_VALUES = {
  ...P1.values,
  departmental: false,
  post_option: 'UB',
  paper_language: 'BN',
  class_x_year: 2011,
  hs_year: 2013,
  graduation_year: 2016,
  govt_employed: false,
  criminal_case: false,
};

function boxes(
  drive: LoadedDrive,
  values: Record<string, unknown>,
  community: string | null,
): ChecklistItem[] {
  const { result } = effectiveValues(drive.rules, values, P1);
  return checklistOf({
    previewChecklist: drive.facts.previewChecklist,
    rules: drive.rules,
    visibleFields: result.visibleFields,
    community,
  });
}

function idsOf(items: readonly ChecklistItem[]): string[] {
  return items.map((item) => item.id);
}

describe('the checklist of the v2 drives', () => {
  it('TC-R1-61-124 shown boxes and their order', () => {
    for (const code of ['kp_cons_2024', 'wbp_cons_2024']) {
      const drive = repoDrive(code, 2);
      const list = drive.facts.previewChecklist ?? [];
      expect(list, code).toHaveLength(15);
      // (a) community null, nco false: 15 boxes.
      const a = boxes(drive, consValues(false), null);
      expect(idsOf(a), code).toEqual([
        ...list.filter((id) => id !== 'community' && id !== 'nco_registration_no'),
        'photo',
        'signature',
      ]);
      expect(a, code).toHaveLength(15);
      // (b) community garwali, nco true: 17 boxes in list order.
      const b = boxes(drive, consValues(true), 'garwali');
      expect(idsOf(b), code).toEqual([...list, 'photo', 'signature']);
      expect(b, code).toHaveLength(17);
      for (const item of b) {
        if (PROFILE_IDS.includes(item.id)) {
          expect(item, `${code}: ${item.id}`).toStrictEqual({
            id: item.id,
            kind: 'profile',
            fieldId: null,
          });
        }
      }
      expect(b.filter((item) => item.kind === 'profile')).toHaveLength(7);
      expect(b.find((item) => item.id === 'nco')).toStrictEqual({
        id: 'nco',
        kind: 'exempted',
        fieldId: STANDARD_FIELDS.exemptedCategory,
      });
      expect(b.find((item) => item.id === 'msp')).toStrictEqual({
        id: 'msp',
        kind: 'sportsPerson',
        fieldId: STANDARD_FIELDS.mspClaim,
      });
      expect(b.find((item) => item.id === 'nco_registration_no')).toStrictEqual({
        id: 'nco_registration_no',
        kind: 'field',
        fieldId: 'nco_registration_no',
      });
      expect(b[0]).toStrictEqual({ id: 'name', kind: 'name', fieldId: null });
    }
    const si = repoDrive('wbp_si_2024', 2);
    const siList = si.facts.previewChecklist ?? [];
    expect(siList).toHaveLength(12);
    // (c) community null: 13 boxes.
    const c = boxes(si, SI_VALUES, null);
    expect(idsOf(c)).toEqual([...siList.filter((id) => id !== 'community'), 'photo', 'signature']);
    expect(c).toHaveLength(13);
    // (d) community rajbansi, category SC: 14 boxes, community after perm_pin_code.
    const d = boxes(si, { ...SI_VALUES, category: 'SC' }, 'rajbansi');
    expect(d).toHaveLength(14);
    expect(d[11]).toStrictEqual({ id: 'community', kind: 'profile', fieldId: null });
    expect(d[10]?.id).toBe('perm_pin_code');
    expect(idsOf(d).slice(12)).toEqual(['photo', 'signature']);
  });

  it('R1-61 P22 the box of the exempted category shows only when its field is visible', () => {
    const drive = editedDrive('wbp_cons_2024', (config) => {
      config.previewChecklist = ['name', 'nco'];
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      const nco = rules.form.fields.find((field) => field.id === 'nco');
      if (nco === undefined) throw new Error('no nco field');
      nco.showIf = { op: 'is_true', field: 'msp' };
    });
    expect(idsOf(boxes(drive, consValues(false), null))).toEqual(['name', 'photo', 'signature']);
    expect(boxes(drive, { ...consValues(false), msp: true }, null)[1]).toStrictEqual({
      id: 'nco',
      kind: 'exempted',
      fieldId: STANDARD_FIELDS.exemptedCategory,
    });
  });

  it('R1-61 P22 the box of msp has the kind sportsPerson and shows only when its field is visible', () => {
    const drive = editedDrive('wbp_cons_2024', (config) => {
      config.previewChecklist = ['name', 'msp'];
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      const msp = rules.form.fields.find((field) => field.id === 'msp');
      if (msp === undefined) throw new Error('no msp field');
      msp.showIf = { op: 'is_true', field: 'nco' };
    });
    expect(idsOf(boxes(drive, consValues(false), null))).toEqual(['name', 'photo', 'signature']);
    expect(boxes(drive, consValues(true), null)[1]).toStrictEqual({
      id: 'msp',
      kind: 'sportsPerson',
      fieldId: STANDARD_FIELDS.mspClaim,
    });
  });

  it('R1-61 P10 a form field with the ID of a profile pseudo ID gives a field box', () => {
    const drive = editedDrive('wbp_cons_2024', (config) => {
      config.previewChecklist = ['father_name', 'community', 'mother_name'];
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      rules.form.fields.push({
        id: 'father_name',
        section: 'personal',
        type: 'text',
        maxLength: 50,
        required: false,
        label: { en: "Father's name", bn: 'পিতার নাম' },
      });
    });
    expect(boxes(drive, consValues(false), null)).toStrictEqual([
      { id: 'father_name', kind: 'field', fieldId: 'father_name' },
      { id: 'mother_name', kind: 'profile', fieldId: null },
      { id: 'photo', kind: 'photo', fieldId: null },
      { id: 'signature', kind: 'signature', fieldId: null },
    ]);
  });

  it('TC-R1-61-126 v1 drives keep the default list', () => {
    const defaults = ['name', 'birth_date', 'gender', 'category', 'domicile_state'];
    for (const code of ['kp_cons_2024', 'wbp_cons_2024']) {
      const drive = repoDrive(code, 1);
      expect(drive.facts.previewChecklist, code).toBeNull();
      expect(idsOf(boxes(drive, consValues(true), 'garwali')), code).toEqual([
        ...defaults,
        'photo',
        'signature',
      ]);
    }
    const si = repoDrive('wbp_si_2024', 1);
    expect(si.facts.previewChecklist).toBeNull();
    expect(idsOf(boxes(si, SI_VALUES, 'rajbansi'))).toEqual([
      ...defaults,
      'post',
      'photo',
      'signature',
    ]);
  });

  it('TC-R1-61-127 the checklist digest holds the new values', () => {
    const drive = repoDrive('wbp_cons_2024', 2);
    const values = consValues(true);
    const { effective } = effectiveValues(drive.rules, values, P1);
    const checklist = boxes(drive, values, 'garwali');
    const input = (profile: DraftProfile, vals = effective) => ({
      checklist,
      values: vals,
      applicant: { name: profile.personal.name },
      profile,
    });
    const full = draftProfileOf({ community: 'garwali' });
    const base = checklistDigestOf(input(full));
    const canonical = checklistCanonicalOf(input(full));
    for (const pair of [
      '["father_name","SUBRATA MONDAL"]',
      '["perm_district","WB-KOL"]',
      '["perm_police_station","WB-KOL-PS7"]',
      '["perm_post_office","Shyambazar"]',
      '["perm_pin_code","700004"]',
      '["community","garwali"]',
      '["msp",false]',
      '["nco",true]',
      '["nco_registration_no","LAB/2020/1234"]',
    ]) {
      expect(canonical).toContain(pair);
    }
    const father = checklistDigestOf(
      input(draftProfileOf({ community: 'garwali', fatherName: 'SUBRATA MANDAL' })),
    );
    const otherPermanent =
      ADDR1_VIEW === null ? null : { ...ADDR1_VIEW.permanent, postOffice: 'Baghbazar' };
    if (otherPermanent === null || ADDR1_VIEW === null) throw new Error('no address');
    const postOffice = checklistDigestOf(
      input(draftProfileOf({ community: 'garwali' }, { ...ADDR1_VIEW, permanent: otherPermanent })),
    );
    const community = checklistDigestOf(input(draftProfileOf({ community: 'gorkha' })));
    const all = [base, father, postOffice, community];
    expect(new Set(all).size).toBe(4);
    // The same values in another key order: the same digest.
    const reversed = <T extends object>(value: T): T =>
      Object.fromEntries(Object.entries(value).reverse()) as T;
    const reorderedProfile: DraftProfile = reversed({
      ...full,
      personal: reversed(full.personal),
      address:
        full.address === null
          ? null
          : reversed({ ...full.address, permanent: reversed(full.address.permanent) }),
    });
    expect(checklistDigestOf(input(reorderedProfile, reversed(effective)))).toBe(base);
  });

  it('R1-61 P11 the district value is the code or the free-text name', () => {
    expect(checklistProfileOf(draftProfileOf({ community: 'garwali' }))).toStrictEqual({
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      district: 'WB-KOL',
      policeStation: 'WB-KOL-PS7',
      postOffice: 'Shyambazar',
      pinCode: '700004',
      community: 'garwali',
    });
    expect(checklistProfileOf(draftProfileOf({}, ADDR3_VIEW))).toStrictEqual({
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      district: 'Dhanbad',
      policeStation: 'Bank More',
      postOffice: 'Bank More',
      pinCode: '826001',
      community: null,
    });
    expect(checklistProfileOf(draftProfileOf({ fatherName: null }, null))).toStrictEqual({
      fatherName: null,
      motherName: 'MITA MONDAL',
      district: null,
      policeStation: null,
      postOffice: null,
      pinCode: null,
      community: null,
    });
  });

  it('R1-61 P10 profileKeyOf knows the 7 profile pseudo IDs only', () => {
    expect(PROFILE_IDS.map(profileKeyOf)).toEqual([
      'fatherName',
      'motherName',
      'district',
      'policeStation',
      'postOffice',
      'pinCode',
      'community',
    ]);
    for (const id of ['name', 'post', 'nco', 'toString', 'constructor', '']) {
      expect(profileKeyOf(id), id).toBeNull();
    }
  });
});
