// The difference between the stored values of a section and the values of a change (planner
// decision P12). The audit event of a change holds only the keys that change, with the old and the
// new value. No difference means that the save writes nothing (a retry after a lost answer).
import { sixKeyEducation, type ProfileRow, type SectionChange } from './store.js';

export interface SectionDiff {
  oldValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
}

type Values = Record<string, unknown>;

function isValues(value: unknown): value is Values {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 2 objects with the same keys and the same scalar value for each key. The order of the keys is
// not important: jsonb does not keep it.
function sameValues(a: Values, b: Values): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((key) => key in b && a[key] === b[key])
  );
}

// The same value: the same scalar, 2 addresses with the same values, or 2 lists of items with the
// same values in the same order.
function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length &&
      a.every((item: unknown, index) => {
        const other: unknown = b[index];
        return isValues(item) && isValues(other) && sameValues(item, other);
      })
    );
  }
  if (isValues(a) && isValues(b)) return sameValues(a, b);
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
      maritalStatus: row?.maritalStatus ?? null,
      husbandName: row?.husbandName ?? null,
      religion: row?.religion ?? null,
      religionOther: row?.religionOther ?? null,
      community: row?.community ?? null,
      obcCommunity: row?.obcCommunity ?? null,
    };
    const next: Record<string, unknown> = { ...change.values };
    // R1-93: the state of residence that the save stores goes into the same audit event.
    if (change.residenceStateCode !== undefined) {
      stored.residenceStateCode = row?.residenceStateCode ?? null;
      next.residenceStateCode = change.residenceStateCode;
    }
    return diffOf(stored, next);
  }
  if (change.section === 'address') {
    const stored: Record<string, unknown> = {
      permanent: row?.permanent ?? null,
      communicationSameAsPermanent: row?.communicationSameAsPermanent ?? null,
      communication: row?.communication ?? null,
    };
    const next: Record<string, unknown> = { ...change.values };
    // R1-93: the category and the community that the save sets go into the same audit event.
    if (change.personal !== undefined) {
      stored.category = row?.category ?? null;
      stored.community = row?.community ?? null;
      next.category = change.personal.category;
      next.community = change.personal.community;
      // R1-142: the category UR has no OBC community.
      stored.obcCommunity = row?.obcCommunity ?? null;
      next.obcCommunity = null;
    }
    // R1-93 (owner answer Q7 b): a row with no stored state of residence stores the state of the
    // address in the same write, so the audit event has it (item gate finding).
    if ((row?.residenceStateCode ?? null) === null) {
      stored.residenceStateCode = null;
      next.residenceStateCode = change.values.permanent.stateCode;
    }
    return diffOf(stored, next);
  }
  if (change.section === 'education') {
    // The items are compared in the 6-key form (planner decision P5): a stored item that has no
    // marks key and no grade key has null for both, so the old value is in the same form.
    return diffOf(
      { education: sixKeyEducation(row?.education ?? []) },
      { education: sixKeyEducation(change.items) },
    );
  }
  return diffOf({ languages: row?.languages ?? [] }, { languages: change.items });
}
