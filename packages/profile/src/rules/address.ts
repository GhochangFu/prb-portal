// The rules of the address section: the permanent address, and the address for communication when
// it is not the same. An address has a state (planner decision P21). For West Bengal the address
// has the codes of the district and of the police station; for another state it has their names
// as free text. The master codes are not checked here: the API checks them against the master
// tables.
import type { FieldError, RuleResult } from './codes.js';
import { LIMITS, PIN_CODE_PATTERN, WEST_BENGAL_STATE_CODE } from './codes.js';
import { checkText } from './text.js';

// The address of a body, after the body form. The 9 keys of an address, in this order.
export interface AddressInput {
  stateCode: string | null;
  line: string;
  districtCode: string | null;
  districtName: string | null;
  policeStationCode: string | null;
  policeStationName: string | null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}

// The address after the rules: the same 9 keys; stateCode is not null.
export interface AddressValues extends AddressInput {
  stateCode: string;
}

export interface AddressSection {
  permanent: AddressValues;
  communicationSameAsPermanent: boolean;
  communication: AddressValues | null;
}

// Empty after the trim: required. Else not 6 digits with a first digit 1 to 9: pin_invalid.
function checkPin(
  input: string,
): { ok: true; value: string } | { ok: false; code: 'required' | 'pin_invalid' } {
  const value = input.trim();
  if (value === '') return { ok: false, code: 'required' };
  return PIN_CODE_PATTERN.test(value) ? { ok: true, value } : { ok: false, code: 'pin_invalid' };
}

// A master code: required for West Bengal, not allowed for another state. Gives the value.
function checkCode(
  input: string | null,
  westBengal: boolean,
  path: string,
  fields: FieldError[],
): string | null {
  if (westBengal) {
    if (input === null) fields.push({ path, code: 'required' });
    return input;
  }
  if (input !== null) fields.push({ path, code: 'not_allowed' });
  return null;
}

// A free-text name: not allowed for West Bengal, required for another state. Gives the value.
// undefined: an error.
function checkName(
  input: string | null,
  westBengal: boolean,
  max: number,
  path: string,
  fields: FieldError[],
): string | null | undefined {
  if (westBengal) {
    if (input === null) return null;
    fields.push({ path, code: 'not_allowed' });
    return undefined;
  }
  if (input === null) {
    fields.push({ path, code: 'required' });
    return undefined;
  }
  const result = checkText(input, max);
  if (result.ok) return result.value;
  fields.push({ path, code: result.code });
  return undefined;
}

// Adds the errors of 1 address to fields, with the prefix of the path, in the order of the 9 keys.
// Gives the value or null.
function checkOne(input: AddressInput, prefix: string, fields: FieldError[]): AddressValues | null {
  const count = fields.length;
  const { stateCode } = input;
  if (stateCode === null) fields.push({ path: `${prefix}.stateCode`, code: 'required' });
  const line = checkText(input.line, LIMITS.line);
  if (!line.ok) fields.push({ path: `${prefix}.line`, code: line.code });
  // No state: the 4 keys of the district and the police station are not checked.
  let districtCode: string | null = null;
  let districtName: string | null | undefined = null;
  let policeStationCode: string | null = null;
  let policeStationName: string | null | undefined = null;
  if (stateCode !== null) {
    const westBengal = stateCode === WEST_BENGAL_STATE_CODE;
    districtCode = checkCode(input.districtCode, westBengal, `${prefix}.districtCode`, fields);
    districtName = checkName(
      input.districtName,
      westBengal,
      LIMITS.districtName,
      `${prefix}.districtName`,
      fields,
    );
    policeStationCode = checkCode(
      input.policeStationCode,
      westBengal,
      `${prefix}.policeStationCode`,
      fields,
    );
    policeStationName = checkName(
      input.policeStationName,
      westBengal,
      LIMITS.policeStationName,
      `${prefix}.policeStationName`,
      fields,
    );
  }
  const postOffice = checkText(input.postOffice, LIMITS.postOffice);
  if (!postOffice.ok) fields.push({ path: `${prefix}.postOffice`, code: postOffice.code });
  const pinCode = checkPin(input.pinCode);
  if (!pinCode.ok) fields.push({ path: `${prefix}.pinCode`, code: pinCode.code });
  const railwayStation = checkText(input.railwayStation, LIMITS.railwayStation);
  if (!railwayStation.ok) {
    fields.push({ path: `${prefix}.railwayStation`, code: railwayStation.code });
  }
  if (
    fields.length > count ||
    stateCode === null ||
    !line.ok ||
    districtName === undefined ||
    policeStationName === undefined ||
    !postOffice.ok ||
    !pinCode.ok ||
    !railwayStation.ok
  ) {
    return null;
  }
  return {
    stateCode,
    line: line.value,
    districtCode,
    districtName,
    policeStationCode,
    policeStationName,
    postOffice: postOffice.value,
    pinCode: pinCode.value,
    railwayStation: railwayStation.value,
  };
}

// The confirmation of the state of the permanent address: it must be equal to the state. It is
// checked and not stored. It runs only when the permanent state has no error.
function checkConfirmation(
  confirmation: string | null,
  stateCode: string | null,
  fields: FieldError[],
): void {
  if (stateCode === null) return;
  const path = 'confirmPermanentStateCode';
  if (confirmation === null) fields.push({ path, code: 'required' });
  else if (confirmation !== stateCode) fields.push({ path, code: 'confirm_mismatch' });
}

export function checkAddress(input: {
  permanent: AddressInput;
  confirmPermanentStateCode: string | null;
  communicationSameAsPermanent: boolean;
  communication: AddressInput | null;
}): RuleResult<AddressSection> {
  const fields: FieldError[] = [];
  const permanent = checkOne(input.permanent, 'permanent', fields);
  checkConfirmation(input.confirmPermanentStateCode, input.permanent.stateCode, fields);
  let communication: AddressValues | null = null;
  if (input.communicationSameAsPermanent) {
    if (input.communication !== null) fields.push({ path: 'communication', code: 'not_allowed' });
  } else if (input.communication === null) {
    fields.push({ path: 'communication', code: 'required' });
  } else {
    communication = checkOne(input.communication, 'communication', fields);
  }
  if (permanent === null || fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      permanent,
      communicationSameAsPermanent: input.communicationSameAsPermanent,
      communication,
    },
  };
}
