// The profile input of the eligibility of a drive (R1-13; R1-14 planner decision P14): the 4 values
// (R1-87: and the codes of the permanent district and subdivision)
// and the complete sections of the profile view of an account. The drive list and the application
// draft use it. The Aadhaar number is not decrypted.
//
// The profile snapshot of the final submit (R1-16 planner decision P7): the profile view of the
// same read without the Aadhaar value and without the complete and the pending sections (R1-61
// P9; personal and the education items have the new keys of R1-61). The application draft
// also takes the names of the applicant from it.
import type { CandidateAccount } from '@prb/accounts';
import type { ExamYears, ProfileInput } from '@prb/eligibility';
import {
  buildProfileView,
  highestEducationLevel,
  readAddressMasters,
  readProfileRow,
  type ProfileView,
} from '@prb/profile';
import type { AccountRuntime } from '../account/account.runtime.js';

/** The copy of the profile in a submitted application (P7): no Aadhaar value. */
export interface ProfileSnapshot {
  profileVersion: number;
  personal: ProfileView['personal'];
  contact: ProfileView['contact'];
  address: ProfileView['address'];
  education: ProfileView['education'];
  languages: ProfileView['languages'];
}

/** The highest education level of a snapshot (the column education_level), else null. */
export function educationLevelOf(snapshot: ProfileSnapshot): string | null {
  return highestEducationLevel(snapshot.education);
}

/** R1-152: the year of pass of the 3 levels that a drive form can ask for. */
function examYearsOf(education: ProfileView['education']): ExamYears {
  const yearOf = (level: string): number | null =>
    education.find((item) => item.level === level)?.year ?? null;
  return {
    madhyamik: yearOf('madhyamik'),
    higher_secondary: yearOf('higher_secondary'),
    graduation: yearOf('graduation'),
  };
}

/** The eligibility input and the snapshot of 1 read of the profile, and the time of its last write
 *  (R1-147; undefined: no profile row). `db`: prb_central as prb_app
 *  (the pool of the account runtime). */
export async function profileOf(
  db: AccountRuntime['db'],
  account: CandidateAccount,
): Promise<{ input: ProfileInput; snapshot: ProfileSnapshot; changedAt: Date | undefined }> {
  const row = await readProfileRow(db, account.id);
  const permanent = row?.permanent ?? null;
  const communication = row?.communication ?? null;
  const permanentMasters = permanent === null ? null : await readAddressMasters(db, permanent);
  const view = buildProfileView({
    account: {
      name: account.name,
      dateOfBirth: account.dateOfBirth,
      mobile: account.mobile,
      email: account.email,
    },
    row,
    permanentMasters,
    communicationMasters:
      communication === null ? null : await readAddressMasters(db, communication),
    aadhaar: null,
  });
  return {
    input: {
      dateOfBirth: view.personal.dateOfBirth,
      gender: view.personal.gender,
      category: view.personal.category,
      permanentStateCode: view.address?.permanent.state.code ?? null,
      // R1-87: the codes of the same view as the snapshot (never the police station code).
      permanentDistrictCode: view.address?.permanent.district?.code ?? null,
      permanentSubdivisionCode: view.address?.permanent.subdivision?.code ?? null,
      examYears: examYearsOf(view.education),
      completeSections: view.completeSections,
      // R1-61 D5 (P9): the sections that the final submit still needs.
      pendingSections: view.pendingSections,
    },
    snapshot: {
      profileVersion: view.version,
      personal: view.personal,
      contact: view.contact,
      address: view.address,
      education: view.education,
      languages: view.languages,
    },
    changedAt: row?.updatedAt,
  };
}

/** The eligibility input only. `db`: prb_central as prb_app (the pool of the account runtime). */
export async function profileInputOf(
  db: AccountRuntime['db'],
  account: CandidateAccount,
): Promise<ProfileInput> {
  return (await profileOf(db, account)).input;
}
