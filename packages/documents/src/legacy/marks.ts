// The security strings of the legacy form (R1-76, brief items 1 to 3): the watermark text, the
// barcode text, the checksum message and the checksum. Pure functions with no log line. An error
// holds a code and a field name, never a value.
import { createHmac } from 'node:crypto';
import { LegacyFormError } from './errors.js';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LETTERS = /\p{L}/gu;
const CODE39_TEXT = /^[0-9A-Z]+$/;
const ONE_CODE = /^[A-Z]$/;
const MOBILE = /^[0-9]{10}$/;
// The 19 characters that the checksum message removes from the name.
const NAME_REMOVED = /[;\\/:*?"<>|&'%`~^_()]/g;

/** The parts of a date YYYY-MM-DD. Else LegacyFormError('date_invalid', 'dateOfBirth'). */
function dateParts(date: string): { year: string; month: string; day: string } {
  const match = DATE.exec(date);
  if (match === null) throw new LegacyFormError('date_invalid', 'dateOfBirth');
  const [, year = '', month = '', day = ''] = match;
  return { year, month, day };
}

/** A letter a-z goes to upper case. Each other letter stays as it is (no normalization). */
function upperAscii(letter: string): string {
  return letter >= 'a' && letter <= 'z' ? letter.toUpperCase() : letter;
}

/**
 * First letter + category + YYMMDD + service group + last letter. The letters of the name are the
 * code points of class \p{L}. A name with no letter gives N and A.
 */
export function watermarkOf(input: {
  name: string;
  category: string;
  dateOfBirth: string;
  serviceGroup: string;
}): string {
  const { year, month, day } = dateParts(input.dateOfBirth);
  const letters = input.name.match(LETTERS) ?? [];
  const first = letters[0];
  const last = letters.at(-1);
  return (
    (first === undefined ? 'N' : upperAscii(first)) +
    input.category +
    year.slice(2) +
    month +
    day +
    input.serviceGroup +
    (last === undefined ? 'A' : upperAscii(last))
  );
}

/**
 * ApplicationNo + gender + category + YYMMDD + A (page 1) or B (page 2). A text with a character
 * outside 0-9 and A-Z is refused, never cleaned: LegacyFormError('barcode_text_invalid', field).
 */
export function barcodeTextOf(input: {
  applicationNo: string;
  gender: string;
  category: string;
  dateOfBirth: string;
  page: number;
}): string {
  if (!CODE39_TEXT.test(input.applicationNo)) {
    throw new LegacyFormError('barcode_text_invalid', 'applicationNo');
  }
  if (!ONE_CODE.test(input.gender)) throw new LegacyFormError('barcode_text_invalid', 'gender');
  if (!ONE_CODE.test(input.category)) {
    throw new LegacyFormError('barcode_text_invalid', 'category');
  }
  const { year, month, day } = dateParts(input.dateOfBirth);
  let pageLetter: string;
  if (input.page === 1) pageLetter = 'A';
  else if (input.page === 2) pageLetter = 'B';
  else throw new LegacyFormError('page_invalid', 'page');
  return (
    input.applicationNo + input.gender + input.category + year.slice(2) + month + day + pageLetter
  );
}

/** A part that is empty or has a | is refused: LegacyFormError('checksum_input_invalid', field). */
function checkedPart(value: string, field: string): string {
  if (value === '' || value.includes('|')) {
    throw new LegacyFormError('checksum_input_invalid', field);
  }
  return value;
}

/**
 * ApplicationNo|Name|DOB(ddMMyyyy)|Mobile|Category|Gender. The name loses the 19 characters of
 * NAME_REMOVED and nothing else (no trim); an empty result is NA. Mobile '' is 0000000000; a
 * mobile that is not 10 digits is refused, never cut or cleaned.
 */
export function checksumMessageOf(input: {
  applicationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  category: string;
  gender: string;
}): string {
  const applicationNo = checkedPart(input.applicationNo, 'applicationNo');
  const name = input.name.replace(NAME_REMOVED, '');
  const { year, month, day } = dateParts(input.dateOfBirth);
  let mobile = input.mobile;
  if (mobile === '') mobile = '0000000000';
  else if (!MOBILE.test(mobile)) throw new LegacyFormError('checksum_input_invalid', 'mobile');
  const category = checkedPart(input.category, 'category');
  const gender = checkedPart(input.gender, 'gender');
  return [
    applicationNo,
    name === '' ? 'NA' : name,
    day + month + year,
    mobile,
    category,
    gender,
  ].join('|');
}

/** HMAC-SHA256 of the UTF-8 message with the key, in upper-case hex (64 characters). */
export function checksumOf(key: string, message: string): string {
  return createHmac('sha256', key).update(message, 'utf8').digest('hex').toUpperCase();
}
