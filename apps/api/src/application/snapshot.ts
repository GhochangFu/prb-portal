// The profile snapshot of a submitted application (R1-16 planner decision P7). The read of a
// submitted application uses the snapshot, never the current profile.
import type { ProfileFacts } from '@prb/eligibility';
import { z } from 'zod';
import type { ProfileSnapshot } from '../drives/profile-input.js';

const MASTER = z.object({
  code: z.string(),
  nameEn: z.string(),
  nameBn: z.string(),
  active: z.boolean(),
});

const ADDRESS = z.object({
  state: MASTER,
  line: z.string(),
  district: MASTER.nullable(),
  districtName: z.string().nullable(),
  subdivision: MASTER.nullable(),
  policeStation: MASTER.nullable(),
  policeStationName: z.string().nullable(),
  postOffice: z.string(),
  pinCode: z.string(),
  railwayStation: z.string(),
});

const SNAPSHOT = z.object({
  profileVersion: z.number().int().min(0),
  personal: z.object({
    name: z.string(),
    dateOfBirth: z.string(),
    fatherName: z.string().nullable(),
    motherName: z.string().nullable(),
    gender: z.string().nullable(),
    category: z.string().nullable(),
    // R1-61 P9: a snapshot stored before R1-61 has no such key; it reads as null.
    maritalStatus: z.string().nullable().default(null),
    husbandName: z.string().nullable().default(null),
    religion: z.string().nullable().default(null),
    religionOther: z.string().nullable().default(null),
    community: z.string().nullable().default(null),
    // R1-142: a snapshot stored before R1-142 has no such key; it reads as null.
    obcCommunity: z.string().nullable().default(null),
  }),
  contact: z.object({ mobile: z.string(), email: z.string() }),
  address: z
    .object({
      permanent: ADDRESS,
      communicationSameAsPermanent: z.boolean().nullable(),
      communication: ADDRESS.nullable(),
    })
    .nullable(),
  education: z.array(
    z.object({
      level: z.string(),
      board: z.string(),
      year: z.number(),
      rollNumber: z.string().nullable(),
      marks: z.number().nullable().default(null),
      grade: z.string().nullable().default(null),
    }),
  ),
  languages: z.array(z.object({ language: z.string(), ability: z.string() })),
});

/** The stored snapshot (zod), or null for another shape. */
export function parseSnapshot(value: unknown): ProfileSnapshot | null {
  const parsed = SNAPSHOT.safeParse(value);
  // The codes of the levels, the languages and the abilities are the values that the submit
  // stored from the profile view: the type of the view is the type of the stored value.
  return parsed.success ? (parsed.data as ProfileSnapshot) : null;
}

/** The eligibility values of a snapshot, or null when one of the first 4 is missing. R1-87: the
 *  codes of the permanent district and subdivision of the snapshot (the active flag of the stored
 *  row is not read), else null. */
export function snapshotFactsOf(snapshot: ProfileSnapshot): ProfileFacts | null {
  const { dateOfBirth, gender, category } = snapshot.personal;
  const permanent = snapshot.address?.permanent ?? null;
  const permanentStateCode = permanent?.state.code ?? null;
  if (gender === null || category === null || permanentStateCode === null) return null;
  return {
    dateOfBirth,
    gender,
    category,
    permanentStateCode,
    permanentDistrictCode: permanent?.district?.code ?? null,
    permanentSubdivisionCode: permanent?.subdivision?.code ?? null,
  };
}
