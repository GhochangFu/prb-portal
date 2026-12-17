// The state confirmation of the permanent address (R1-61 Task 1).
import { describe, expect, it } from 'vitest';
import { checkAddress, parseAddressForm } from '../src/rules/index.js';

const ADDR1 = {
  stateCode: 'IN-WB' as string | null,
  line: '12/3 Station Road, Ushagram',
  districtCode: 'TD1' as string | null,
  districtName: null as string | null,
  policeStationCode: 'TP111' as string | null,
  policeStationName: null as string | null,
  postOffice: 'Ushagram',
  pinCode: '713303',
  railwayStation: 'Asansol Junction',
};
const ADDR3 = {
  stateCode: 'IN-JH' as string | null,
  line: '45 Lake View Road',
  districtCode: null,
  districtName: 'Sample District',
  policeStationCode: null,
  policeStationName: 'Sample Town',
  postOffice: 'Sample Town',
  pinCode: '560001',
  railwayStation: 'Sample Town Halt',
};

function ADDRC(confirmPermanentStateCode: string | null, permanent = ADDR1) {
  return {
    permanent,
    communicationSameAsPermanent: true,
    communication: null as typeof ADDR1 | null,
    confirmPermanentStateCode,
  };
}
function errorsOf(input: ReturnType<typeof ADDRC>) {
  const result = checkAddress(input);
  return result.ok ? null : result.fields;
}

describe('checkAddress state confirmation', () => {
  it('TC-R1-61-27 equal confirmation', () => {
    const result = checkAddress(ADDRC('IN-WB'));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value)).toEqual([
        'permanent',
        'communicationSameAsPermanent',
        'communication',
      ]);
    }
  });

  it('TC-R1-61-28 mismatch gives confirm_mismatch', () => {
    const mismatch = [{ path: 'confirmPermanentStateCode', code: 'confirm_mismatch' }];
    expect(errorsOf(ADDRC('IN-JH'))).toEqual(mismatch);
    expect(checkAddress(ADDRC('IN-JH', ADDR3)).ok).toBe(true);
    expect(errorsOf(ADDRC('IN-WB', ADDR3))).toEqual(mismatch);
  });

  it('TC-R1-61-29 empty values', () => {
    expect(errorsOf(ADDRC(null))).toEqual([
      { path: 'confirmPermanentStateCode', code: 'required' },
    ]);
    const noState = { ...ADDR1, stateCode: null, districtCode: null, policeStationCode: null };
    const onlyState = [{ path: 'permanent.stateCode', code: 'required' }];
    expect(errorsOf(ADDRC(null, noState))).toEqual(onlyState);
    expect(errorsOf(ADDRC('IN-WB', noState))).toEqual(onlyState);
    const withCommunication = {
      ...ADDRC('IN-WB'),
      communicationSameAsPermanent: false,
      communication: ADDR3,
    };
    expect(checkAddress(withCommunication).ok).toBe(true);
  });

  describe('TC-R1-61-30 body form of the address', () => {
    const body = (confirm: unknown) => ({
      version: 1,
      ...ADDRC(null),
      confirmPermanentStateCode: confirm,
    });
    it('refuses a missing key and a wrong state code form', () => {
      const without: Record<string, unknown> = { version: 1, ...ADDRC(null) };
      delete without.confirmPermanentStateCode;
      expect(parseAddressForm(without)).toEqual({ ok: false });
      expect(parseAddressForm(body('in-wb'))).toEqual({ ok: false });
      expect(parseAddressForm(body('WB'))).toEqual({ ok: false });
    });
    it('accepts null', () => {
      expect(parseAddressForm(body(null)).ok).toBe(true);
    });
  });
});
