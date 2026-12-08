// The difference between the stored values of a section and the values of a change (planner
// decision P12). The audit event of a change holds only the keys that change, with the old and the
// new value. No difference means that the save writes nothing (a retry after a lost answer).
import type { AddressValues } from '../rules/address.js';
import type { ProfileRow, SectionChange } from './store.js';

export interface SectionDiff {
  oldValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
}

// The 7 keys of an address, in a fixed order.
const ADDRESS_KEYS: readonly (keyof AddressValues)[] = [
  'line',
  'districtCode',
  'subdivisionCode',
  'policeStationCode',
  'postOffice',
  'pinCode',
  'railwayStation',
];

function isAddress(value: unknown): value is AddressValues {
  return typeof value === 'object' && value !== null;
}

// The same value: the same scalar, or 2 addresses with the same 7 values.
function sameValue(a: unknown, b: unknown): boolean {
  if (isAddress(a) && isAddress(b)) return ADDRESS_KEYS.every((key) => a[key] === b[key]);
  return a === b;
}

// Adds each key of next whose value is not the value of the same key of stored.
function diffOf(
  stored: Record<string, unknown>,
  next: Record<string, unknown>,
): SectionDiff | null {
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (sameValue(stored[key], next[key])) continue;
    oldValue[key] = stored[key];
    newValue[key] = next[key];
  }
  return Object.keys(newValue).length === 0 ? null : { oldValue, newValue };
}

// The changed keys of the section with the old and the new values, or null when the values of the
// section are the same as the stored values. No row: each stored value is null.
export function sectionDiff(
  row: ProfileRow | undefined,
  change: Exclude<SectionChange, { section: 'aadhaar' }>,
): SectionDiff | null {
  if (change.section === 'personal') {
    const stored: Record<string, unknown> = {
      fatherName: row?.fatherName ?? null,
      motherName: row?.motherName ?? null,
      gender: row?.gender ?? null,
      category: row?.category ?? null,
    };
    const next: Record<string, unknown> = { ...change.values };
    return diffOf(stored, next);
  }
  if (change.section === 'address') {
    const stored: Record<string, unknown> = {
      permanent: row?.permanent ?? null,
      communicationSameAsPermanent: row?.communicationSameAsPermanent ?? null,
      communication: row?.communication ?? null,
    };
    const next: Record<string, unknown> = { ...change.values };
    return diffOf(stored, next);
  }
  // The other sections come with their routes.
  throw new Error('profile_section_not_supported');
}
