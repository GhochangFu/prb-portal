// R1-93 (owner answer Q7 b, 2026-12-22): the state of permanent residence. The personal details
// ask the state and its confirmation before the category. After the first save the state is
// locked for ever: each form shows it read-only and the server refuses each change
// (state_locked). A row with an address from before this rule has no state of residence: the
// state of that address is the locked state.
import { describe, expect, it } from 'vitest';
import {
  buildProfileView,
  sectionDiff,
  type AddressValues,
  type MasterView,
  type ProfileRow,
} from '../src/index.js';
import {
  checkPersonal,
  checkResidenceState,
  lockedStateOf,
  parsePersonalForm,
  type AddressSection,
} from '../src/rules/index.js';

const PERS1 = {
  fatherName: 'SUBRATA MONDAL',
  motherName: 'MITA MONDAL',
  gender: 'female',
  category: 'OBC',
  maritalStatus: 'unmarried',
  husbandName: null,
  religion: null,
  religionOther: null,
  community: null,
  obcCommunity: 'kurmi',
};

const ADDR3: AddressValues = {
  stateCode: 'IN-AS',
  line: '45 Lake View Road',
  districtCode: null,
  districtName: 'Sample District',
  policeStationCode: null,
  policeStationName: 'Sample Town',
  postOffice: 'Sample Town',
  pinCode: '560001',
  railwayStation: 'Sample Town Halt',
};

const ASSAM: MasterView = { code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম', active: true };

function row(values: Partial<ProfileRow>): ProfileRow {
  return {
    accountId: '00000000-0000-4000-8000-000000000001',
    version: 1,
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender: 'female',
    category: 'UR',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: null,
    residenceStateCode: null,
    aadhaar: null,
    permanent: null,
    communicationSameAsPermanent: null,
    communication: null,
    education: [],
    languages: [],
    ...values,
  };
}

describe('R1-93 the locked state of permanent residence', () => {
  it('TC-R1-93-70 parsePersonalForm accepts the body with and without the 2 state keys', () => {
    expect(parsePersonalForm({ version: 0, ...PERS1 }).ok).toBe(true);
    const withState = parsePersonalForm({
      version: 0,
      ...PERS1,
      permanentStateCode: 'IN-AS',
      confirmPermanentStateCode: 'IN-AS',
    });
    expect(withState).toMatchObject({
      ok: true,
      value: { permanentStateCode: 'IN-AS', confirmPermanentStateCode: 'IN-AS' },
    });
    const nulls = parsePersonalForm({
      version: 0,
      ...PERS1,
      permanentStateCode: null,
      confirmPermanentStateCode: null,
    });
    expect(nulls.ok).toBe(true);
    for (const bad of ['WB', 'in-as', '', 7]) {
      expect(
        parsePersonalForm({ version: 0, ...PERS1, permanentStateCode: bad }).ok,
        String(bad),
      ).toBe(false);
    }
  });

  it('TC-R1-93-71 no locked state and a new state with the same confirmation: no error', () => {
    const input = { permanentStateCode: 'IN-WB', confirmPermanentStateCode: 'IN-WB' };
    expect(checkResidenceState(input, null, 'SC')).toStrictEqual([]);
    expect(checkResidenceState({}, null, 'SC')).toStrictEqual([]);
  });

  it('TC-R1-93-72 a new state needs its confirmation', () => {
    expect(
      checkResidenceState(
        { permanentStateCode: 'IN-WB', confirmPermanentStateCode: null },
        null,
        'UR',
      ),
    ).toStrictEqual([{ path: 'confirmPermanentStateCode', code: 'required' }]);
    expect(checkResidenceState({ permanentStateCode: 'IN-WB' }, null, 'UR')).toStrictEqual([
      { path: 'confirmPermanentStateCode', code: 'required' },
    ]);
    expect(
      checkResidenceState(
        { permanentStateCode: 'IN-WB', confirmPermanentStateCode: 'IN-AS' },
        null,
        'UR',
      ),
    ).toStrictEqual([{ path: 'confirmPermanentStateCode', code: 'confirm_mismatch' }]);
  });

  it('TC-R1-93-73 a locked state cannot change', () => {
    expect(
      checkResidenceState(
        { permanentStateCode: 'IN-AS', confirmPermanentStateCode: 'IN-AS' },
        'IN-WB',
        'UR',
      ),
    ).toStrictEqual([{ path: 'permanentStateCode', code: 'state_locked' }]);
    expect(
      checkResidenceState(
        { permanentStateCode: 'IN-WB', confirmPermanentStateCode: null },
        'IN-WB',
        'SC',
      ),
    ).toStrictEqual([]);
    expect(checkResidenceState({ permanentStateCode: null }, 'IN-WB', 'SC')).toStrictEqual([]);
    expect(checkResidenceState({}, 'IN-WB', 'SC')).toStrictEqual([]);
  });

  it('TC-R1-93-74 the UR rule uses the locked state, else the new state', () => {
    const newAssam = { permanentStateCode: 'IN-AS', confirmPermanentStateCode: 'IN-AS' };
    expect(checkResidenceState(newAssam, null, 'SC')).toStrictEqual([
      { path: 'category', code: 'other_state_ur_only' },
    ]);
    expect(checkResidenceState(newAssam, null, 'UR')).toStrictEqual([]);
    expect(checkResidenceState({}, 'IN-AS', 'ST')).toStrictEqual([
      { path: 'category', code: 'other_state_ur_only' },
    ]);
    expect(checkResidenceState({}, 'IN-WB', 'ST')).toStrictEqual([]);
    const personal = checkPersonal(
      { ...PERS1, category: 'SC', obcCommunity: null, ...newAssam },
      { permanentStateCode: null },
    );
    expect(personal).toStrictEqual({
      ok: false,
      fields: [{ path: 'category', code: 'other_state_ur_only' }],
    });
  });

  it('TC-R1-93-75 checkPersonal with no context does not run the state rules', () => {
    const result = checkPersonal({
      ...PERS1,
      category: 'SC',
      obcCommunity: null,
      permanentStateCode: 'IN-AS',
      confirmPermanentStateCode: null,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.keys(result.value)).not.toContain('permanentStateCode');
  });

  it('TC-R1-93-76 lockedStateOf: the state of residence, else the state of the address, else null', () => {
    expect(lockedStateOf(undefined)).toBeNull();
    expect(lockedStateOf(row({}))).toBeNull();
    expect(lockedStateOf(row({ residenceStateCode: 'IN-DL' }))).toBe('IN-DL');
    expect(lockedStateOf(row({ permanent: ADDR3 }))).toBe('IN-AS');
    expect(lockedStateOf(row({ residenceStateCode: 'IN-AS', permanent: ADDR3 }))).toBe('IN-AS');
  });

  it('TC-R1-93-77 the difference of a personal change that sets the state has residenceStateCode', () => {
    const values = {
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'UR',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    } as const;
    expect(
      sectionDiff(row({}), { section: 'personal', values, residenceStateCode: 'IN-AS' }),
    ).toStrictEqual({
      oldValue: { residenceStateCode: null },
      newValue: { residenceStateCode: 'IN-AS' },
    });
    expect(sectionDiff(row({}), { section: 'personal', values })).toBeNull();
  });

  it('TC-R1-93-97 the difference of an address save with no stored state has residenceStateCode', () => {
    const values = {
      permanent: ADDR3,
      communicationSameAsPermanent: true,
      communication: null,
    } satisfies AddressSection;
    // No stored state of residence: the save stores the state of the address (item gate finding).
    expect(sectionDiff(row({}), { section: 'address', values })).toMatchObject({
      oldValue: { residenceStateCode: null },
      newValue: { residenceStateCode: 'IN-AS' },
    });
    // A stored state: the key is not in the difference, and the same address gives no difference.
    const locked = row({
      residenceStateCode: 'IN-AS',
      permanent: ADDR3,
      communicationSameAsPermanent: true,
      communication: null,
    });
    expect(sectionDiff(locked, { section: 'address', values })).toBeNull();
  });

  it('TC-R1-93-78 the view has permanentState', () => {
    const account = {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      mobile: '9876500001',
      email: 'ananya@example.test',
    };
    const base = {
      account,
      permanentMasters: null,
      communicationMasters: null,
      aadhaar: null,
    };
    expect(buildProfileView({ ...base, row: undefined }).permanentState).toBeNull();
    expect(
      buildProfileView({
        ...base,
        row: row({ residenceStateCode: 'IN-AS' }),
        residenceState: ASSAM,
      }).permanentState,
    ).toStrictEqual(ASSAM);
    const withAddress = buildProfileView({
      ...base,
      row: row({ permanent: ADDR3 }),
      permanentMasters: { state: ASSAM, district: null, subdivision: null, policeStation: null },
    });
    expect(withAddress.permanentState).toStrictEqual(ASSAM);
    // The key is after address, not in personal (the snapshot of an application copies personal).
    const keys = Object.keys(withAddress);
    expect(keys.indexOf('permanentState')).toBe(keys.indexOf('address') + 1);
    expect(Object.keys(withAddress.personal)).not.toContain('permanentState');
  });
});
