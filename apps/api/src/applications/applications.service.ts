// "My applications" of the account of the session (R1-23, design 6.4): the summary rows of the
// candidate (read by @prb/summary from the central database only), each with the drive names and
// the next action. The names and the window come from the published drive configuration (the
// read entry of the drive config package), only for the drives of the rows. No drive database is
// read. No write, so no audit row. The time comes only from the service clock.
//
// The log lines (no account ID and no row value: owner log rule):
// applications_drive_config_unreadable (a drive with no readable published configuration; the row
// shows with the drive code as the name and no action; at most once per drive code and read code
// per process), applications_failed (an error of the
// database or of Redis, then 500).
import { HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { listReadyDrives, readConfigVersion } from '@prb/drive-config/read';
import { LOGGER, requestIdOf } from '@prb/http';
import { readCandidateApplications } from '@prb/summary';
import type { ApplicationsResponse } from '@prb/summary/applications-response';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { applicationItemOf, type DriveInfo } from './application-item.js';

@Injectable()
export class ApplicationsService {
  /** Drive code and read code already logged: 1 warn line each per process (lead fix 2). */
  private readonly unreadableLogged = new Set<string>();

  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Throws UnauthorizedException (no session or no account), InternalServerErrorException. */
  async list(req: Request): Promise<ApplicationsResponse> {
    const requestId = requestIdOf(req);
    sessionOf(req); // No session gives 401 before the try block.
    try {
      const { account } = await sessionAccountOf(this.runtime, req);
      const now = this.runtime.now();
      const rows = await readCandidateApplications(this.runtime.db, account.id);
      if (rows.length === 0) return { applications: [] };
      const published = new Map(
        (await listReadyDrives(this.runtime.db)).map((ready) => [ready.driveCode, ready.version]),
      );
      const drives = new Map<string, DriveInfo>();
      for (const driveCode of new Set(rows.map((row) => row.driveCode))) {
        const version = published.get(driveCode);
        const read =
          version === undefined
            ? ({ ok: false, code: 'not_published' } as const)
            : await readConfigVersion(this.runtime.db, driveCode, version);
        if (read.ok) {
          drives.set(driveCode, read.facts);
          continue;
        }
        const logKey = `${driveCode}:${read.code}`;
        if (this.unreadableLogged.has(logKey)) continue;
        this.unreadableLogged.add(logKey);
        this.logger.warn(
          { event: 'applications_drive_config_unreadable', driveCode, code: read.code, requestId },
          'applications drive config unreadable',
        );
      }
      return {
        applications: rows.map((row) => applicationItemOf(row, drives.get(row.driveCode), now)),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // No account ID and no row value (owner log rule).
      this.logger.error(
        { event: 'applications_failed', ...errorFields(error), requestId },
        'applications failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
