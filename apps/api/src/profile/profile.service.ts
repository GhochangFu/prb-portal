// The profile of the account of the session (R1-12). The account comes from findAccountById of
// @prb/accounts (through sessionAccountOf); the row and the masters come from the store of
// @prb/profile. The stored Aadhaar number is decrypted at each read, and only its last 4 digits
// are kept.
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { LOGGER, requestIdOf } from '@prb/http';
import {
  buildProfileView,
  decryptAadhaar,
  readAddressMasters,
  readProfileRow,
  type ProfileView,
} from '@prb/profile';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';

@Injectable()
export class ProfileService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // A session with no account gives 401. An error of the database, of Redis or of the decryption
  // gives 1 log line (the name and the code of the error) and 500: a database message can hold a
  // value.
  async read(req: Request): Promise<ProfileView> {
    try {
      return await this.view(req);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'profile_read_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'profile read failed',
      );
      throw new InternalServerErrorException();
    }
  }

  private async view(req: Request): Promise<ProfileView> {
    const { db, config } = this.runtime;
    const { account } = await sessionAccountOf(this.runtime, req);
    const row = await readProfileRow(db, account.id);
    const permanent = row?.permanent ?? null;
    const communication = row?.communication ?? null;
    const permanentMasters = permanent === null ? null : await readAddressMasters(db, permanent);
    const communicationMasters =
      communication === null ? null : await readAddressMasters(db, communication);
    const stored = row?.aadhaar ?? null;
    const aadhaarLast4 =
      stored === null ? null : decryptAadhaar(config.aadhaarKeys, account.id, stored).slice(-4);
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
      aadhaarLast4,
    });
  }
}
