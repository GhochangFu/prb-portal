// The missing profile sections of a 409 profile_incomplete body of the candidate group (R1-14 item
// gate): the server read of the draft and the save of a section in the browser use it.
// R1-152: the sections that the candidate must complete.
import type { ProfileSection } from '@prb/eligibility';
import type { SectionName } from '@prb/profile';

const PROFILE_SECTIONS: readonly ProfileSection[] = [
  'personal',
  'address',
  'education',
  'languages',
];

/** The known profile sections of the body, in their order; a body with no list gives []. */
export function missingSectionsOf(body: Readonly<Record<string, unknown>>): ProfileSection[] {
  const list: unknown = body.missingSections;
  if (!Array.isArray(list)) return [];
  return PROFILE_SECTIONS.filter((section) => list.includes(section));
}

const ALL_SECTIONS: readonly SectionName[] = [
  'personal',
  'contact',
  'address',
  'education',
  'languages',
];

function namesOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

/**
 * R1-152: the sections of a profile (or of the answer of a save) that are not complete, or that miss
 * a value of the final submit (R1-61 P19), in the order of the page.
 */
export function sectionsToComplete(profile: {
  readonly completeSections?: unknown;
  readonly pendingSections?: unknown;
}): SectionName[] {
  const complete = namesOf(profile.completeSections);
  const pending = namesOf(profile.pendingSections);
  return ALL_SECTIONS.filter((name) => !complete.includes(name) || pending.includes(name));
}
