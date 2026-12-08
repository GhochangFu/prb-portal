// The registration number of an account: WBPRB, the 2 last digits of the IST year, R, and the
// sequence value with 7 digits.
import { istDay } from '@prb/audit';

export const REGISTRATION_NO_PATTERN = /^WBPRB[0-9]{2}R[0-9]{7}$/;
const SEQUENCE_MAX = 9_999_999;

// 'WBPRB' + the last 2 digits of the IST year of now + 'R' + the sequence value with 7 digits.
// Throws RangeError when sequence is not a whole number from 1 to 9999999.
export function registrationNumber(now: Date, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > SEQUENCE_MAX) {
    throw new RangeError('registration_sequence_out_of_range');
  }
  return `WBPRB${istDay(now).slice(2, 4)}R${String(sequence).padStart(7, '0')}`;
}
