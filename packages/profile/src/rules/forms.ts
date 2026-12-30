// The JSON form of each request body. A form checks only the keys and the JSON types: the field
// rules are in the check functions. An unknown key, a missing key or a wrong JSON type gives
// { ok: false } with no detail (the API answers bad_request).
import { z } from 'zod';
import type { AddressInput } from './address.js';
import { MASTER_CODE_PATTERN, STATE_CODE_PATTERN } from './codes.js';
import type { FormResult } from './codes.js';

const version = z.number().int().min(0).max(2147483647);
const masterCode = z.string().regex(MASTER_CODE_PATTERN).nullable();

// The 9 keys of an address, in this order. Each key is required; a code or a name can be null.
const addressValues = z.strictObject({
  stateCode: z.string().regex(STATE_CODE_PATTERN).nullable(),
  line: z.string(),
  districtCode: masterCode,
  districtName: z.string().nullable(),
  policeStationCode: masterCode,
  policeStationName: z.string().nullable(),
  postOffice: z.string(),
  pinCode: z.string(),
  railwayStation: z.string(),
});

const personalForm = z.strictObject({
  version,
  // R1-152: the name and the date of birth of the account. Optional: a body with no key does not
  // change them. The rules are in @prb/accounts (the API checks them).
  name: z.string().optional(),
  dateOfBirth: z.string().optional(),
  fatherName: z.string(),
  motherName: z.string(),
  gender: z.string(),
  category: z.string(),
  maritalStatus: z.string().nullable(),
  husbandName: z.string().nullable(),
  religion: z.string().nullable(),
  religionOther: z.string().nullable(),
  community: z.string().nullable(),
  // R1-142: optional, so that a page from before R1-142 gets the field error, not bad_request.
  obcCommunity: z.string().nullable().optional(),
  // R1-93 (owner answer Q7 b): the state of permanent residence and its confirmation. Optional: a
  // body with no state does not change the stored state.
  permanentStateCode: z.string().regex(STATE_CODE_PATTERN).nullable().optional(),
  confirmPermanentStateCode: z.string().regex(STATE_CODE_PATTERN).nullable().optional(),
});

const addressForm = z.strictObject({
  version,
  permanent: addressValues,
  confirmPermanentStateCode: z.string().regex(STATE_CODE_PATTERN).nullable(),
  communicationSameAsPermanent: z.boolean(),
  communication: addressValues.nullable(),
});

const educationForm = z.strictObject({
  version,
  items: z.array(
    z.strictObject({
      level: z.string(),
      board: z.string(),
      year: z.number().int(),
      rollNumber: z.string().nullable(),
      marks: z.number().nullable(),
      grade: z.string().nullable(),
    }),
  ),
});

const languagesForm = z.strictObject({
  version,
  items: z.array(z.strictObject({ language: z.string(), ability: z.string() })),
});

const aadhaarForm = z.strictObject({ version, aadhaar: z.string().nullable() });

// Only success or failure: an issue of Zod can hold the received value.
function parseWith<T>(schema: z.ZodType<T>, body: unknown): FormResult<T> {
  const result = schema.safeParse(body);
  return result.success ? { ok: true, value: result.data } : { ok: false };
}

export function parsePersonalForm(body: unknown): FormResult<{
  version: number;
  name?: string | undefined;
  dateOfBirth?: string | undefined;
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
  obcCommunity?: string | null | undefined;
  permanentStateCode?: string | null | undefined;
  confirmPermanentStateCode?: string | null | undefined;
}> {
  return parseWith(personalForm, body);
}

export function parseAddressForm(body: unknown): FormResult<{
  version: number;
  permanent: AddressInput;
  confirmPermanentStateCode: string | null;
  communicationSameAsPermanent: boolean;
  communication: AddressInput | null;
}> {
  return parseWith(addressForm, body);
}

export function parseEducationForm(body: unknown): FormResult<{
  version: number;
  items: {
    level: string;
    board: string;
    year: number;
    rollNumber: string | null;
    marks: number | null;
    grade: string | null;
  }[];
}> {
  return parseWith(educationForm, body);
}

export function parseLanguagesForm(
  body: unknown,
): FormResult<{ version: number; items: { language: string; ability: string }[] }> {
  return parseWith(languagesForm, body);
}

export function parseAadhaarForm(
  body: unknown,
): FormResult<{ version: number; aadhaar: string | null }> {
  return parseWith(aadhaarForm, body);
}
