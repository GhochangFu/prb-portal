// The profile input of the eligibility of a drive (R1-13; R1-14 planner decision P14): the 4 values
// and the complete sections of the profile view of an account. The drive list and the application
// draft use it. No other value of the profile goes on. The Aadhaar number is not decrypted.
import type { CandidateAccount } from '@prb/accounts';
import type { ProfileInput } from '@prb/eligibility';
import { buildProfileView, readAddressMasters, readProfileRow } from '@prb/profile';
import type { AccountRuntime } from '../account/account.runtime.js';

/** `db`: prb_central as prb_app (the pool of the account runtime). */
export async function profileInputOf(
  db: AccountRuntime['db'],
  account: CandidateAccount,
): Promise<ProfileInput> {
  const row = await readProfileRow(db, account.id);
  const permanent = row?.permanent ?? null;
  const communication = row?.communication ?? null;
  const view = buildProfileView({
    account: {
      name: account.name,
      dateOfBirth: account.dateOfBirth,
      mobile: account.mobile,
      email: account.email,
    },
    row,
    permanentMasters: permanent === null ? null : await readAddressMasters(db, permanent),
    communicationMasters:
      communication === null ? null : await readAddressMasters(db, communication),
    aadhaar: null,
  });
  return {
    dateOfBirth: view.personal.dateOfBirth,
    gender: view.personal.gender,
    category: view.personal.category,
    permanentStateCode: view.address?.permanent.state.code ?? null,
    completeSections: view.completeSections,
  };
}
