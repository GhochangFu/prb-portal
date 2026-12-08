// The rules of the address section: the permanent address, and the address for communication when
// it is not the same. The master codes are not checked here: the API checks them against the
// master tables.
import type { FieldError, RuleResult } from './codes.js';
import { LIMITS, PIN_CODE_PATTERN } from './codes.js';
import { checkText } from './text.js';

export interface AddressValues {
  line: string;
  districtCode: string;
  subdivisionCode: string;
  policeStationCode: string;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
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

// Adds the errors of 1 address to fields, with the prefix of the path. Gives the value or null.
function checkOne(
  input: AddressValues,
  prefix: string,
  fields: FieldError[],
): AddressValues | null {
  const line = checkText(input.line, LIMITS.line);
  if (!line.ok) fields.push({ path: `${prefix}.line`, code: line.code });
  const postOffice = checkText(input.postOffice, LIMITS.postOffice);
  if (!postOffice.ok) fields.push({ path: `${prefix}.postOffice`, code: postOffice.code });
  const pinCode = checkPin(input.pinCode);
  if (!pinCode.ok) fields.push({ path: `${prefix}.pinCode`, code: pinCode.code });
  const railwayStation = checkText(input.railwayStation, LIMITS.railwayStation);
  if (!railwayStation.ok) {
    fields.push({ path: `${prefix}.railwayStation`, code: railwayStation.code });
  }
  if (!line.ok || !postOffice.ok || !pinCode.ok || !railwayStation.ok) return null;
  return {
    line: line.value,
    districtCode: input.districtCode,
    subdivisionCode: input.subdivisionCode,
    policeStationCode: input.policeStationCode,
    postOffice: postOffice.value,
    pinCode: pinCode.value,
    railwayStation: railwayStation.value,
  };
}

export function checkAddress(input: {
  permanent: AddressValues;
  communicationSameAsPermanent: boolean;
  communication: AddressValues | null;
}): RuleResult<AddressSection> {
  const fields: FieldError[] = [];
  const permanent = checkOne(input.permanent, 'permanent', fields);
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
