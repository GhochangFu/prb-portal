// The profile of a candidate in the helpdesk detail (R1-25, lead decision L3): the only place of the
// module that makes the view. It reads with readProfileRow and readAddressMasters of @prb/profile
// and gives the ProfileView of buildProfileView with no change: it copies no key of the profile,
// so a new field of the view comes in with no change here. The Aadhaar number is only decrypted
// (AadhaarReader of the candidate profile): the view has the last 4 digits, the flag unreadable,
// or null.
import { Inject, Injectable } from '@nestjs/common';
import type { AccountContact } from '@prb/accounts';
import { LOGGER } from '@prb/http';
import {
  buildProfileView,
  readAddressMasters,
  readResidenceState,
  readProfileRow,
  type AadhaarKeyRing,
  type ProfileView,
} from '@prb/profile';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import { AadhaarReader, aadhaarViewOf } from '../profile/aadhaar-reader.js';
import { HELPDESK_KEYS } from './tokens.js';

@Injectable()
export class HelpdeskProfileReader {
  constructor(
    @Inject(HELPDESK_KEYS) private readonly keys: AadhaarKeyRing,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // `db`: prb_central as prb_app (the transaction of the detail). A stored number that does not
  // decrypt gives { unreadable: true } and 1 log line aadhaar_decrypt_failed of AadhaarReader.
  async read(
    db: Kysely<unknown> | Transaction<unknown>,
    account: AccountContact,
    requestId: string | null,
  ): Promise<ProfileView> {
    const row = await readProfileRow(db, account.id);
    const reader = new AadhaarReader(this.keys, this.logger, requestId, account.id);
    const aadhaar = aadhaarViewOf(reader.read(row?.aadhaar ?? null));
    const permanent = row?.permanent ?? null;
    const communication = row?.communication ?? null;
    const permanentMasters = permanent === null ? null : await readAddressMasters(db, permanent);
    const communicationMasters =
      communication === null ? null : await readAddressMasters(db, communication);
    return buildProfileView({
      account: {
        name: account.name,
        dateOfBirth: account.dateOfBirth,
        mobile: account.mobile,
        email: account.email,
      },
      row,
      permanentMasters,
      communicationMasters,
      aadhaar,
      // R1-93: the locked state of permanent residence (the same value as the candidate view).
      residenceState: await readResidenceState(db, row, permanentMasters),
    });
  }
}
