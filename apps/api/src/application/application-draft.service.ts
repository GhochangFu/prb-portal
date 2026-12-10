// The application draft of the account of the session (R1-14): 1 draft for each candidate and
// drive, a row of application_draft in the drive database (lead decision L1). The form comes from
// the current configuration of the drive (L6, L7); the 5 profile values come from the profile
// (L4); the checks of a save come from @prb/application (L3, L8). The account comes from
// findAccountById (through sessionAccountOf), the profile from the store of @prb/profile, the
// drive from the read entry of the drive config package, the drive database from the drive
// connections. The time comes only from the service clock.
//
// The order of the checks of a start (planner decision P8): the body (400), the drive (404), the
// window (409 drive_not_open), the connection of the drive (404), a draft that exists (200), the
// profile (409 profile_incomplete), the advisory eligibility (409 not_eligible), the insert (201)
// in 1 transaction with the audit event. Each data change writes the audit event in the drive
// database (withAudit). A read writes nothing.
//
// The log lines (planner decision P15): application_draft_started, drive_config_unreadable (a
// version that is not readable: 404), drive_rule_text_missing, application_draft_failed (an error
// that is not an HttpException: 500). No line has a value of the form, of the profile or of the
// configuration.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import type { CandidateAccount } from '@prb/accounts';
import { buildDraftView, profileFormValues, type DraftView } from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { DRIVE_CODE_PATTERN, type DriveFacts } from '@prb/drives';
import {
  REQUIRED_SECTIONS,
  canStartOf,
  missingSectionsOf,
  precheckDrive,
  windowOf,
  type ProfileFacts,
  type ProfileInput,
} from '@prb/eligibility';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { RuleConfig } from '@prb/rules';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { profileInputOf } from '../drives/profile-input.js';
import {
  DriveConnectionsHolder,
  DriveNotFoundError,
  DriveNotReadyError,
  type DriveDb,
} from './drive-connections.provider.js';
import { readCurrentDrive } from './drive-reader.js';
import { insertDraft, readDraft, type DraftRow } from './draft.store.js';
import { DRIVE_CONNECTIONS } from './tokens.js';

const OBJECT_TYPE = 'application_draft';

// The drive of a request: its facts and rules of the current version.
interface Drive {
  code: string;
  facts: DriveFacts;
  rules: RuleConfig;
  version: number;
  rulesVersion: string;
}

// The row of a draft that the view needs.
type ViewRow = Pick<DraftRow, 'version' | 'fieldValues' | 'savedSections' | 'updatedAt'>;

// Another request made the draft between the read and the insert: the insert made no row. The
// error rolls back the audit event too.
class DraftExists extends Error {
  override readonly name = 'DraftExists';
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

// The 4 profile values of the eligibility. A profile that is not complete gives 409
// profile_incomplete with the missing sections (as R1-13).
function profileFactsOf(input: ProfileInput): ProfileFacts {
  const missingSections = missingSectionsOf(input.completeSections);
  const { gender, category, permanentStateCode } = input;
  if (
    REQUIRED_SECTIONS.some((section) => missingSections.includes(section)) ||
    gender === null ||
    category === null ||
    permanentStateCode === null
  ) {
    throw new CodedHttpException(409, 'profile_incomplete', { missingSections });
  }
  return { dateOfBirth: input.dateOfBirth, gender, category, permanentStateCode };
}

// The body of a start: no body, null or an object with no own key.
function isEmptyBody(body: unknown): boolean {
  if (body === undefined || body === null) return true;
  return typeof body === 'object' && !Array.isArray(body) && Reflect.ownKeys(body).length === 0;
}

@Injectable()
export class ApplicationDraftService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(DRIVE_CONNECTIONS) private readonly drives: DriveConnectionsHolder,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** POST: created true gives 201, false (the draft exists) gives 200. */
  start(
    req: Request,
    driveCode: string,
    body: unknown,
  ): Promise<{ created: boolean; view: DraftView }> {
    if (!isEmptyBody(body)) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const requestId = requestIdOf(req);
      const drive = await this.currentDrive(req, driveCode);
      const now = this.runtime.now();
      if (windowOf(drive.facts, now) !== 'open') {
        throw new CodedHttpException(409, 'drive_not_open');
      }
      const db = await this.driveDb(driveCode);
      const { account } = await sessionAccountOf(this.runtime, req);
      const input = await profileInputOf(this.runtime.db, account);
      const existing = await readDraft(db, account.id);
      const facts = profileFactsOf(input);
      if (existing !== undefined) {
        return { created: false, view: this.viewOf(req, drive, 'open', existing, facts) };
      }
      if (!canStartOf('open', precheckDrive(drive.rules, facts).overall)) {
        throw new CodedHttpException(409, 'not_eligible');
      }
      const values = profileFormValues(facts, drive.rules).values;
      const context = auditContextOf(req, {
        action: 'application.draft_started',
        objectType: OBJECT_TYPE,
        objectId: account.id,
        newValue: { driveCode, configVersion: drive.version },
      });
      try {
        await withAudit(
          db,
          context,
          async (trx) => {
            const made = await insertDraft(trx, {
              candidateId: account.id,
              configVersion: drive.version,
              rulesVersion: drive.rulesVersion,
              fieldValues: values,
              now,
            });
            if (!made) throw new DraftExists();
          },
          { isolationLevel: 'read committed' },
        );
      } catch (error) {
        if (!(error instanceof DraftExists)) throw error;
        return { created: false, view: await this.storedView(req, drive, db, account, facts) };
      }
      this.logger.info(
        {
          event: 'application_draft_started',
          accountId: account.id,
          driveCode,
          requestId,
        },
        'application draft started',
      );
      const row: ViewRow = { version: 1, fieldValues: values, savedSections: [], updatedAt: now };
      return { created: true, view: this.viewOf(req, drive, 'open', row, facts) };
    });
  }

  /** GET: the draft of the account in the drive, also after the close of the window. */
  read(req: Request, driveCode: string): Promise<DraftView> {
    return this.guarded(req, driveCode, async () => {
      const drive = await this.currentDrive(req, driveCode);
      const db = await this.driveDb(driveCode);
      const { account } = await sessionAccountOf(this.runtime, req);
      const row = await readDraft(db, account.id);
      if (row === undefined) throw new CodedHttpException(404, 'draft_not_found');
      const facts = profileFactsOf(await profileInputOf(this.runtime.db, account));
      return this.viewOf(req, drive, windowOf(drive.facts, this.runtime.now()), row, facts);
    });
  }

  // The view of the stored draft of an account (after a start that lost the insert).
  private async storedView(
    req: Request,
    drive: Drive,
    db: DriveDb,
    account: CandidateAccount,
    facts: ProfileFacts,
  ): Promise<DraftView> {
    const row = await readDraft(db, account.id);
    if (row === undefined) throw new Error('the draft is not stored');
    return this.viewOf(req, drive, 'open', row, facts);
  }

  // The current drive: 404 drive_not_found when it is not known, not ready or not readable.
  private async currentDrive(req: Request, driveCode: string): Promise<Drive> {
    const current = await readCurrentDrive(this.runtime.db, driveCode);
    if (current.ok) return { code: driveCode, ...current };
    if (current.unreadable !== undefined) {
      this.logger.warn(
        {
          event: 'drive_config_unreadable',
          driveCode,
          version: current.unreadable.version,
          code: current.unreadable.code,
          requestId: requestIdOf(req),
        },
        'drive config unreadable',
      );
    }
    throw driveNotFound();
  }

  // The connection of the drive database: 404 drive_not_found when the registry has no ready row.
  private async driveDb(driveCode: string): Promise<DriveDb> {
    try {
      return await this.drives.get(driveCode);
    } catch (error) {
      if (error instanceof DriveNotFoundError || error instanceof DriveNotReadyError) {
        throw driveNotFound();
      }
      throw error;
    }
  }

  private viewOf(
    req: Request,
    drive: Drive,
    window: 'open' | 'upcoming' | 'closed',
    row: ViewRow,
    facts: ProfileFacts,
  ): DraftView {
    return buildDraftView({
      facts: drive.facts,
      rules: drive.rules,
      window,
      draft: row,
      profile: profileFormValues(facts, drive.rules),
      birthDate: facts.dateOfBirth,
      onTextError: (ruleId) => {
        this.logger.warn(
          {
            event: 'drive_rule_text_missing',
            driveCode: drive.code,
            ruleId,
            requestId: requestIdOf(req),
          },
          'drive rule text missing',
        );
      },
    });
  }

  // The common error path: an HttpException goes to the caller; each other error gives 1 log line
  // application_draft_failed (the name and the code of the error, never its message) and 500.
  private async guarded<T>(req: Request, driveCode: string, run: () => Promise<T>): Promise<T> {
    // The account ID of the session, for the log line. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'application_draft_failed',
          accountId,
          driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
          ...errorFields(error),
          requestId: requestIdOf(req),
        },
        'application draft failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
