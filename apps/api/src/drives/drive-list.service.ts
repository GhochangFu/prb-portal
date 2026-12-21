// The drive list of the account of the session (R1-13): the drives that are open now or open
// soon, each with the advisory result of each eligibility rule against the current profile, in
// English and in Bengali. The result is read-only: the form of R1-14 makes the final check.
//
// The account comes from findAccountById (through sessionAccountOf); the profile from the store of
// @prb/profile (the Aadhaar number is not decrypted: planner decision P11); the list of the ready
// drives and each configuration version from the read entry of the drive config package, which
// checks the content hash. Only 4 values and the complete sections of the profile go to
// @prb/eligibility. Each request reads the list again (no cache: planner decision P8). The time
// comes only from the service clock. No write, so no audit row.
//
// The log lines (planner decision P10): drive_config_unreadable (a version that is not readable;
// the drive is left out), drive_rule_text_missing (a rule got the generic text), drive_list_failed
// (an error of the database or of Redis, then 500). No line has a profile value or a part of a
// configuration.
//
// R1-87: a drive with an area field gets the master names for the text of its area rule; the
// reader reads the masters 1 time for the request, and only for such a drive (planner decision P4).
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import {
  buildDriveItem,
  orderDrives,
  windowOf,
  type DriveListItem,
  type DriveListResponse,
} from '@prb/eligibility';
import { LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { areaNameReader } from './area-names.js';
import { profileInputOf } from './profile-input.js';

@Injectable()
export class DriveListService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Throws UnauthorizedException (no session or no account), InternalServerErrorException. */
  async list(req: Request): Promise<DriveListResponse> {
    const requestId = requestIdOf(req);
    // The account ID of the session, for the log line. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    try {
      const { account } = await sessionAccountOf(this.runtime, req);
      const now = this.runtime.now();
      const profile = await profileInputOf(this.runtime.db, account);
      const items: DriveListItem[] = [];
      const names = areaNameReader(this.runtime.db);
      for (const ready of await listReadyDrives(this.runtime.db)) {
        const read = await readConfigVersion(this.runtime.db, ready.driveCode, ready.version);
        if (!read.ok) {
          this.logger.warn(
            {
              event: 'drive_config_unreadable',
              driveCode: ready.driveCode,
              version: ready.version,
              code: read.code,
              requestId,
            },
            'drive config unreadable',
          );
          continue;
        }
        const window = windowOf(read.facts, now);
        if (window === 'closed') continue;
        // A failure of 1 drive leaves out that drive only, with 1 warning line; the list goes on.
        try {
          const areaNames = await names.namesFor(read.rules);
          items.push(
            buildDriveItem(
              { facts: read.facts, rules: read.rules },
              profile,
              window,
              (ruleId) => {
                this.logger.warn(
                  {
                    event: 'drive_rule_text_missing',
                    driveCode: ready.driveCode,
                    ruleId,
                    requestId,
                  },
                  'drive rule text missing',
                );
              },
              areaNames,
            ),
          );
        } catch (error) {
          this.logger.warn(
            {
              event: 'drive_item_failed',
              driveCode: ready.driveCode,
              version: ready.version,
              ...errorFields(error),
              requestId,
            },
            'drive item failed',
          );
        }
      }
      return { drives: orderDrives(items) };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'drive_list_failed', accountId, ...errorFields(error), requestId },
        'drive list failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
