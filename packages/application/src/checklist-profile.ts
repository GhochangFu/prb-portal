// The values of the profile boxes of the preview checklist (R1-61 P10, P11). In the entry `./form`:
// the portal shows them and the digest of both sides holds them.
import { PREVIEW_PROFILE } from '@prb/drives';
import type { PreviewProfileKey } from '@prb/drives';
import type { DraftAddress, DraftProfile } from './view-types.js';

/** The 7 values of the profile boxes, in the stored form (P11). */
export interface ChecklistProfile {
  fatherName: string | null;
  motherName: string | null;
  district: string | null;
  policeStation: string | null;
  postOffice: string | null;
  pinCode: string | null;
  community: string | null;
}

const PROFILE_KEYS = Object.keys(PREVIEW_PROFILE) as PreviewProfileKey[];

/** The key of a profile box, or null for an ID that is not a profile pseudo ID. */
export function profileKeyOf(id: string): PreviewProfileKey | null {
  return PROFILE_KEYS.find((key) => PREVIEW_PROFILE[key] === id) ?? null;
}

/**
 * The values of the profile boxes. The district and the police station are the master code, or
 * the free-text name of an address in another state (P11). With no address, the 4 address values
 * are null.
 */
export function checklistProfileOf(profile: DraftProfile): ChecklistProfile {
  const permanent: DraftAddress | null = profile.address?.permanent ?? null;
  return {
    fatherName: profile.personal.fatherName,
    motherName: profile.personal.motherName,
    district: permanent === null ? null : (permanent.district?.code ?? permanent.districtName),
    policeStation:
      permanent === null ? null : (permanent.policeStation?.code ?? permanent.policeStationName),
    postOffice: permanent?.postOffice ?? null,
    pinCode: permanent?.pinCode ?? null,
    community: profile.personal.community,
  };
}
