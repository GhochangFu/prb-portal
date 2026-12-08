// The JSON form of each request body. A form checks only the keys and the JSON types: the field
// rules are in the check functions. An unknown key, a missing key or a wrong JSON type gives
// { ok: false } with no detail (the API answers bad_request).
import { z } from 'zod';
import type { AddressValues } from './address.js';
import { MASTER_CODE_PATTERN } from './codes.js';
import type { FormResult } from './codes.js';

const version = z.number().int().min(0).max(2147483647);
const masterCode = z.string().regex(MASTER_CODE_PATTERN);

const addressValues = z.strictObject({
  line: z.string(),
  districtCode: masterCode,
  subdivisionCode: masterCode,
  policeStationCode: masterCode,
  postOffice: z.string(),
  pinCode: z.string(),
  railwayStation: z.string(),
});

const personalForm = z.strictObject({
  version,
  fatherName: z.string(),
  motherName: z.string(),
  gender: z.string(),
  category: z.string(),
});

const addressForm = z.strictObject({
  version,
  permanent: addressValues,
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
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
}> {
  return parseWith(personalForm, body);
}

export function parseAddressForm(body: unknown): FormResult<
  { version: number } & {
    permanent: AddressValues;
    communicationSameAsPermanent: boolean;
    communication: AddressValues | null;
  }
> {
  return parseWith(addressForm, body);
}

export function parseEducationForm(body: unknown): FormResult<{
  version: number;
  items: { level: string; board: string; year: number; rollNumber: string | null }[];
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
