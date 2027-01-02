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
// The profile (item gate): only a start that makes a new draft needs the complete profile
// sections (REQUIRED_SECTIONS). A draft that exists stays open when a section of the profile is no
// longer complete (for example, a master row of the address became inactive): the read, the save
// and a start that gives the draft that exists need only the 4 profile values of the eligibility.
// Only a missing value gives 409 profile_incomplete there.
//
// The context of a draft (R1-15 planner decision P7): contextOf gives the drive, the drive
// database, the account, the draft row, the drive at the version of the draft, the window and the
// profile values, with the checks of a read. The read, the save and the file service use it. Each
// view has the checked files of the account (readCheckedFiles).
//
// The lock after the final submit (R1-16 lead decision L7): the read and the start of a submitted
// draft give the view of the application row (the drive at the version of the application, the
// stored values and the profile snapshot; never the current profile). A save of a submitted
// draft gives 409 application_submitted (after the draft check, before the section check).
//
// The log lines (planner decision P15): application_draft_started, application_draft_saved (result
// changed or unchanged), application_declaration_saved (R1-60: result changed or unchanged; the
// declaration ID, never a value of the body), application_draft_conflict, drive_config_unreadable (a
// version that is not readable: 404), drive_rule_text_missing, application_draft_unavailable (the
// drive database does not answer: 503 drive_unavailable), application_draft_failed (another error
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
import {
  buildDraftView,
  checkSection,
  formValuesOf,
  declarationChangeOf,
  editedProfileValues,
  isDeclarationId,
  isPaymentState,
  parseDeclarationBody,
  parseSaveBody,
  storedDeclarationsOf,
  profileFormValues,
  type DraftProfile,
  type DraftView,
  type ProfileFormValues,
  type SectionCheck,
  auditValuesOf,
  effectiveValues,
  type DeclarationChange,
  type DeclarationId,
  type PaymentState,
} from '@prb/application';
import { errorFields, withAudit } from '@prb/audit';
import { DRIVE_CODE_PATTERN, editsLeftOf, latestDayOf, type DriveFacts } from '@prb/drives';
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
import { sql } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { profileOf, type ProfileSnapshot } from '../drives/profile-input.js';
import { areaNameReader } from '../drives/area-names.js';
import {
  DriveConnectionsHolder,
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
  type DriveDb,
} from './drive-connections.provider.js';
import { readApplication, type ApplicationRow } from './application.store.js';
import { DeclarationTextsHolder } from './declaration-texts.provider.js';
import { readCurrentDrive, readDriveVersion, type CurrentDrive } from './drive-reader.js';
import {
  insertDraft,
  readDraft,
  setDraftDeclarations,
  updateDraft,
  type DraftRow,
} from './draft.store.js';
import { readCheckedFiles, type FileRow } from './file.store.js';
import { parseSnapshot, snapshotFactsOf } from './snapshot.js';
import { DECLARATION_TEXT_VERSIONS, DRIVE_CONNECTIONS } from './tokens.js';

const OBJECT_TYPE = 'application_draft';

// The drive of a request: its facts and rules of 1 version (the current version for a new draft,
// the version of the draft for the read and the save).
export interface Drive {
  code: string;
  facts: DriveFacts;
  rules: RuleConfig;
  version: number;
  rulesVersion: string;
}

// The row of a draft that the view needs.
export type ViewRow = Pick<
  DraftRow,
  'version' | 'fieldValues' | 'savedSections' | 'createdAt' | 'updatedAt' | 'declarations'
>;

/** The names of the applicant for the preview (R1-16 P14), and the profile of the view (R1-61
 *  P12): both come from 1 profile snapshot (applicantOf). */
export interface Applicant {
  name: string;
  fatherName: string | null;
  motherName: string | null;
  profile: DraftProfile;
  /** R1-147: the last write of the current profile. None for a submitted application. */
  profileChangedAt?: Date | undefined;
}

// R1-61 P12: the profile snapshot without profileVersion is a DraftProfile (the typed copy in
// draftProfileOf, no cast), and both have the same keys at each level (the profile view narrows
// some codes to unions, so only the keys are compared in that direction). A key that one side
// adds or drops fails this type check.
type SnapshotProfile = Omit<ProfileSnapshot, 'profileVersion'>;
type KeysOf<T> = T extends readonly (infer U)[]
  ? KeysOf<NonNullable<U>>[]
  : T extends object
    ? { [K in keyof T]-?: KeysOf<NonNullable<T[K]>> }
    : unknown;
type SameKeys<A, B> = [KeysOf<A>] extends [KeysOf<B>]
  ? [KeysOf<B>] extends [KeysOf<A>]
    ? true
    : false
  : false;
type MustBeTrue<T extends true> = T;
/** The type check of the keys (no value at run time). */
export type SnapshotProfileKeysCheck = MustBeTrue<SameKeys<SnapshotProfile, DraftProfile>>;

/** The profile of the draft view and of the checklist digest: the snapshot without
 *  profileVersion (R1-61 P11, P12). */
export function draftProfileOf(snapshot: ProfileSnapshot): DraftProfile {
  const profile: DraftProfile = {
    personal: snapshot.personal,
    contact: snapshot.contact,
    address: snapshot.address,
    education: snapshot.education,
    languages: snapshot.languages,
  };
  return profile;
}

// A stored JSON object, or {} for another value (the view reads it with storedDeclarationsOf).
function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// The names of the personal section and the profile of 1 profile snapshot.
function applicantOf(snapshot: ProfileSnapshot, profileChangedAt?: Date): Applicant {
  const { personal } = snapshot;
  return {
    name: personal.name,
    fatherName: personal.fatherName,
    motherName: personal.motherName,
    profile: draftProfileOf(snapshot),
    profileChangedAt,
  };
}

/** The values of a submitted application that the view needs (R1-16, R1-69). */
export interface SubmittedFacts {
  applicationNo: string;
  submittedAt: Date;
  place: string;
  paymentState: PaymentState;
  /** R1-121: 0 when the server refuses each edit of the application (held, cancelled, none left). */
  editsLeft: number;
  /** R1-147: the candidate saved an edit after the submit. */
  edited: boolean;
}

/** R1-172: the submitted application of the account in an earlier drive. */
export interface SubmittedSource {
  applicationNo: string;
  submittedAt: Date;
  /** The rules of the version of the application. */
  rules: RuleConfig;
  /** The effective values of the application. */
  values: Readonly<Record<string, unknown>>;
  files: FileRow[];
}

// The draft of the account of a request (planner decision P7).
export interface DraftContext {
  account: CandidateAccount;
  db: DriveDb;
  // The drive at the version of the draft, with the window dates of the current version.
  drive: Drive;
  row: DraftRow;
  window: 'open' | 'upcoming' | 'closed';
  facts: ProfileFacts;
  profile: ProfileFormValues;
  // The names of the profile (R1-16).
  applicant: Applicant;
  // R1-16: a submitted draft is locked; its context comes from the application row.
  state: 'draft' | 'submitted';
  /** Only for the state 'submitted'. */
  submitted?: SubmittedFacts;
  // The time of the request: 1 read of the service clock (the window uses it too).
  now: Date;
}

// Another request made the draft between the read and the insert: the insert made no row. The
// error rolls back the audit event too.
class DraftExists extends Error {
  override readonly name = 'DraftExists';
}

// Another request changed the draft between the read and the update: the update changed no row.
// The error rolls back the audit event too.
class VersionMoved extends Error {
  override readonly name = 'VersionMoved';
}

// The Retry-After of a drive database that does not answer (R1-14 review nit 1).
const DRIVE_RETRY_SECONDS = 30;

// The time limit of each query in an earlier drive (R1-172), in milliseconds.
const SOURCE_TIMEOUT = '2000';

// The check of migration 0007 that limits field_values to 64 KiB (R1-14 review).
const SIZE_CHECK = 'application_draft_field_values_size';

// A save that makes the stored values larger than the limit: the database refuses it (23514).
export function isTooLarge(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === '23514' && constraint === SIZE_CHECK;
}

// A change of a submitted draft (R1-16 lead decision L7).
export function applicationSubmitted(): CodedHttpException {
  return new CodedHttpException(409, 'application_submitted');
}

// The trigger application_draft_lock of migration 0010 refused an update of a submitted draft
// (planner decision P9, the second guard): 23514 with the constraint of the trigger.
export function isDraftLocked(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, constraint } = error as { code?: unknown; constraint?: unknown };
  return code === '23514' && constraint === 'application_draft_lock';
}

function draftChanged(): CodedHttpException {
  return new CodedHttpException(409, 'draft_changed');
}

// The own value of a key of a stored map (undefined when the map has no such own key).
function ownOf(values: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(values, key) ? values[key] : undefined;
}

// The 2 maps have the same keys with the same values (the values are text, numbers or yes/no).
function sameValues(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => ownOf(a, key) === ownOf(b, key));
}

// Equal values (planner decision P7): the section is saved and no stored value changes. Such a
// save writes nothing. (The save uses the version of the draft, so the version never changes.)
function isUnchanged(row: DraftRow, check: SectionCheck, sectionId: string): boolean {
  return row.savedSections.includes(sectionId) && sameValues(row.fieldValues, check.stored);
}

function driveNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'drive_not_found');
}

// The 4 profile values of the eligibility (the read, the save, and a start that gives the draft
// that exists). Only a missing value gives 409 profile_incomplete with the missing sections.
function profileFactsOf(input: ProfileInput): ProfileFacts {
  const { gender, category, permanentStateCode } = input;
  if (gender === null || category === null || permanentStateCode === null) {
    throw new CodedHttpException(409, 'profile_incomplete', {
      missingSections: missingSectionsOf(input.completeSections),
    });
  }
  return {
    dateOfBirth: input.dateOfBirth,
    gender,
    category,
    permanentStateCode,
    permanentDistrictCode: input.permanentDistrictCode,
    permanentSubdivisionCode: input.permanentSubdivisionCode,
    ...(input.examYears === undefined ? {} : { examYears: input.examYears }),
  };
}

// The profile values of a start that makes a new draft and of the final submit: the required
// sections of the profile are complete (as R1-13), else 409 profile_incomplete with the missing
// sections.
export function newDraftFactsOf(input: ProfileInput): ProfileFacts {
  const missingSections = missingSectionsOf(input.completeSections);
  if (REQUIRED_SECTIONS.some((section) => missingSections.includes(section))) {
    throw new CodedHttpException(409, 'profile_incomplete', { missingSections });
  }
  return profileFactsOf(input);
}

// The profile values of the final submit (rule D5, R1-61 P9): the start rule of newDraftFactsOf,
// and no pending section. 1 refusal 409 profile_incomplete names the missing and the pending
// sections together (owner answer 2026-12-17), in the order of the profile sections, each 1 time.
export function submitFactsOf(input: ProfileInput): ProfileFacts {
  const pending = input.pendingSections;
  if (pending.length === 0) return newDraftFactsOf(input);
  const missing = missingSectionsOf(input.completeSections);
  const startRefuses = REQUIRED_SECTIONS.some((section) => missing.includes(section));
  // With the start rule met, only the pending sections. Else the missing sections of the start
  // rule and the pending sections: a pending section counts as not complete, and
  // missingSectionsOf gives the order.
  const missingSections = startRefuses
    ? missingSectionsOf(input.completeSections.filter((section) => !pending.includes(section)))
    : [...pending];
  throw new CodedHttpException(409, 'profile_incomplete', { missingSections });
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
    @Inject(DECLARATION_TEXT_VERSIONS) private readonly texts: DeclarationTextsHolder,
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
      const { input, snapshot, changedAt } = await profileOf(this.runtime.db, account);
      const applicant = applicantOf(snapshot, changedAt);
      const existing = await readDraft(db, account.id);
      if (existing?.submittedAt != null) {
        // R1-16: the view of the submitted application.
        return {
          created: false,
          view: await this.submittedView(req, drive, db, account, existing.version),
        };
      }
      if (existing !== undefined) {
        const known = profileFactsOf(input);
        const own = await this.versionDrive(req, drive, existing.configVersion);
        const window = windowOf(own.facts, now);
        const view = await this.viewOf(req, db, account, own, window, existing, known, applicant);
        return { created: false, view };
      }
      const facts = newDraftFactsOf(input);
      if (!canStartOf('open', precheckDrive(drive.rules, facts).overall)) {
        throw new CodedHttpException(409, 'not_eligible');
      }
      const values = profileFormValues(facts, drive.rules).values;
      const context = auditContextOf(req, {
        action: 'application.draft_started',
        objectType: OBJECT_TYPE,
        objectId: account.id,
        newValue: { driveCode, configVersion: drive.version, values },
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
        return {
          created: false,
          view: await this.storedView(req, drive, db, account, facts, applicant),
        };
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
      const row: ViewRow = {
        version: 1,
        fieldValues: values,
        savedSections: [],
        createdAt: now,
        updatedAt: now,
        declarations: {},
      };
      return {
        created: true,
        view: await this.viewOf(req, db, account, drive, 'open', row, facts, applicant),
      };
    });
  }

  /** GET: the draft of the account in the drive, also after the close of the window. */
  read(req: Request, driveCode: string): Promise<DraftView> {
    return this.guarded(req, driveCode, async () => {
      const context = await this.contextOf(req, driveCode);
      return this.viewOfContext(req, context);
    });
  }

  /**
   * The draft of the account of the session in the drive (planner decision P7). 404
   * drive_not_found, 404 draft_not_found, 409 profile_incomplete, as the read. The errors that are
   * not an HttpException go to the caller. A submitted draft (R1-16) gives the context of the
   * application row: the drive at the version of the application, the values of the row, the
   * profile snapshot, and the state 'submitted'. It does not read the current profile.
   */
  async contextOf(req: Request, driveCode: string): Promise<DraftContext> {
    const current = await this.currentDrive(req, driveCode);
    const db = await this.driveDb(driveCode);
    const { account } = await sessionAccountOf(this.runtime, req);
    const row = await readDraft(db, account.id);
    if (row === undefined) throw new CodedHttpException(404, 'draft_not_found');
    if (row.submittedAt !== null) {
      const read = await this.submittedOf(req, current, db, account.id);
      const { drive, facts, fieldValues, applicant, application, profile } = read;
      const now = this.runtime.now();
      return {
        account,
        db,
        drive,
        row: {
          ...row,
          fieldValues,
          savedSections: drive.rules.form.sections.map((section) => section.id),
          updatedAt: application.submittedAt,
          declarations: objectOf(application.declarations),
        },
        window: windowOf(drive.facts, now),
        facts,
        profile,
        applicant,
        now,
        state: 'submitted',
        submitted: read.submitted,
      };
    }
    // The draft keeps the version it started with (design §8.4): a new version changes the draft
    // only through the corrigendum re-check, after the approval of a PRB admin.
    const drive = await this.versionDrive(req, current, row.configVersion);
    const { input, snapshot, changedAt } = await profileOf(this.runtime.db, account);
    const facts = profileFactsOf(input);
    const profile = profileFormValues(facts, drive.rules);
    const now = this.runtime.now();
    const window = windowOf(drive.facts, now);
    const applicant = applicantOf(snapshot, changedAt);
    return { account, db, drive, row, window, facts, profile, applicant, now, state: 'draft' };
  }

  /** The view of a context (or of a newer row of the draft), with the checked files of the account. */
  viewOfContext(
    req: Request,
    context: DraftContext,
    row: ViewRow = context.row,
  ): Promise<DraftView> {
    const { db, account, drive, window, facts, applicant, submitted, profile } = context;
    return this.viewOf(req, db, account, drive, window, row, facts, applicant, submitted, profile);
  }

  /**
   * PUT of a section. The order of the checks (planner decision P8): the body (400), the drive
   * (404), the draft (404), the 4 profile values (409; contextOf, R1-15 P7), the section (404),
   * the window (409), the values (422), equal values (200, no write), the version (409
   * draft_changed), the update with the audit event in 1 transaction.
   */
  save(req: Request, driveCode: string, sectionId: string, body: unknown): Promise<DraftView> {
    const parsed = parseSaveBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const requestId = requestIdOf(req);
      // The save checks with the version of the draft (design §8.4).
      const context = await this.contextOf(req, driveCode);
      const { account, db, drive, row, profile } = context;
      if (context.state === 'submitted') throw applicationSubmitted();
      if (!drive.rules.form.sections.some((section) => section.id === sectionId)) {
        throw new CodedHttpException(404, 'section_not_found');
      }
      if (context.window !== 'open') {
        throw new CodedHttpException(409, 'drive_not_open');
      }
      const now = this.runtime.now();
      // R1-153: no issue date after this day in India.
      const day = latestDayOf(drive.facts, now);
      const check = checkSection(
        drive.rules,
        sectionId,
        parsed.values,
        row.fieldValues,
        profile,
        day,
      );
      if (check.issues.length > 0) {
        throw new CodedHttpException(422, 'draft_invalid', { fields: check.issues });
      }
      const log = (event: string, fields: object = {}): void => {
        this.logger.info(
          { event, accountId: account.id, driveCode, section: sectionId, ...fields, requestId },
          event.replaceAll('_', ' '),
        );
      };
      if (isUnchanged(row, check, sectionId)) {
        log('application_draft_saved', { result: 'unchanged' });
        return this.viewOfContext(req, context);
      }
      if (parsed.version !== row.version) {
        log('application_draft_conflict');
        throw draftChanged();
      }
      const savedSections = drive.rules.form.sections
        .map((section) => section.id)
        .filter((id) => id === sectionId || row.savedSections.includes(id));
      const audit = auditContextOf(req, {
        action: 'application.draft_saved',
        objectType: OBJECT_TYPE,
        objectId: account.id,
        ...auditValuesOf(drive.rules, sectionId, row.fieldValues, check.stored),
      });
      // undefined: another save came first (the update changed no row).
      const version = await withAudit(
        db,
        audit,
        async (trx) => {
          const updated = await updateDraft(trx, {
            candidateId: account.id,
            expectedVersion: row.version,
            configVersion: drive.version,
            rulesVersion: drive.rulesVersion,
            fieldValues: check.stored,
            savedSections,
            now,
          });
          if (updated === undefined) throw new VersionMoved();
          return updated;
        },
        { isolationLevel: 'read committed' },
      ).catch((error: unknown) => {
        if (error instanceof VersionMoved) return undefined;
        throw error;
      });
      if (version === undefined) {
        // Equal values give the view of the stored draft, else 409.
        const moved = await readDraft(db, account.id);
        if (moved === undefined) throw new Error('the draft is not stored');
        // The submit came first (R1-16).
        if (moved.submittedAt !== null) throw applicationSubmitted();
        const again = checkSection(
          drive.rules,
          sectionId,
          parsed.values,
          moved.fieldValues,
          profile,
          day,
        );
        if (again.issues.length === 0 && isUnchanged(moved, again, sectionId)) {
          log('application_draft_saved', { result: 'unchanged' });
          return this.viewOfContext(req, context, moved);
        }
        log('application_draft_conflict');
        throw draftChanged();
      }
      log('application_draft_saved', { result: 'changed' });
      const saved: ViewRow = {
        version,
        fieldValues: check.stored,
        savedSections,
        createdAt: row.createdAt,
        updatedAt: now,
        declarations: row.declarations,
      };
      return this.viewOfContext(req, context, saved);
    });
  }

  /**
   * PUT of an upload declaration (R1-60 lead decision L2). The order of the checks: the body
   * (400), the drive (404), the draft (404), a submitted application (409 application_submitted,
   * R1-16 lock), the 4 profile values (409; contextOf), the ID (404
   * declaration_not_found; the ID is compared with the constant list and is never in SQL text),
   * the window (409 drive_not_open), the text version (409 declaration_outdated), the same state
   * (200, no write; planner decision P8), the version (409 draft_changed), the update with the
   * audit event in 1 transaction.
   */
  saveDeclaration(
    req: Request,
    driveCode: string,
    declarationId: string,
    body: unknown,
  ): Promise<DraftView> {
    const parsed = parseDeclarationBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.guarded(req, driveCode, async () => {
      const requestId = requestIdOf(req);
      const context = await this.contextOf(req, driveCode);
      const { account, db, row } = context;
      // R1-16: a submitted application is locked, as for the save and the upload.
      if (context.state === 'submitted') throw applicationSubmitted();
      if (!isDeclarationId(declarationId)) {
        throw new CodedHttpException(404, 'declaration_not_found');
      }
      const id: DeclarationId = declarationId;
      if (context.window !== 'open') {
        throw new CodedHttpException(409, 'drive_not_open');
      }
      const text = this.texts.get()[id];
      if (parsed.textVersion !== text.textVersion) {
        throw new CodedHttpException(409, 'declaration_outdated');
      }
      // The line has no value of the body and no text of the declaration (TC-R1-60-53).
      const log = (event: string, fields: object = {}): void => {
        this.logger.info(
          { event, accountId: account.id, driveCode, declaration: id, ...fields, requestId },
          event.replaceAll('_', ' '),
        );
      };
      const changeOf = (stored: DraftRow): DeclarationChange =>
        declarationChangeOf(
          storedDeclarationsOf(stored.declarations),
          id,
          parsed,
          text,
          context.now,
        );
      const change = changeOf(row);
      if (change.kind === 'unchanged') {
        log('application_declaration_saved', { result: 'unchanged' });
        return this.viewOfContext(req, context);
      }
      if (parsed.version !== row.version) {
        log('application_draft_conflict');
        throw draftChanged();
      }
      // P7: no oldValue key when nothing was stored.
      const audit = auditContextOf(req, {
        action: change.action,
        objectType: OBJECT_TYPE,
        objectId: account.id,
        ...(change.oldValue === null ? {} : { oldValue: change.oldValue }),
        newValue: change.newValue,
      });
      // undefined: another request came first (the update changed no row).
      const version = await withAudit(
        db,
        audit,
        async (trx) => {
          const updated = await setDraftDeclarations(trx, {
            candidateId: account.id,
            expectedVersion: row.version,
            declarations: change.next,
            now: context.now,
          });
          if (updated === undefined) throw new VersionMoved();
          return updated;
        },
        { isolationLevel: 'read committed' },
      ).catch((error: unknown) => {
        if (error instanceof VersionMoved) return undefined;
        throw error;
      });
      if (version === undefined) {
        // The same state on the moved draft gives its view, else 409.
        const moved = await readDraft(db, account.id);
        if (moved === undefined) throw new Error('the draft is not stored');
        // The submit came first (R1-16).
        if (moved.submittedAt !== null) throw applicationSubmitted();
        if (changeOf(moved).kind === 'unchanged') {
          log('application_declaration_saved', { result: 'unchanged' });
          return this.viewOfContext(req, context, moved);
        }
        log('application_draft_conflict');
        throw draftChanged();
      }
      log('application_declaration_saved', { result: 'changed' });
      const saved: ViewRow = {
        version,
        fieldValues: row.fieldValues,
        savedSections: row.savedSections,
        createdAt: row.createdAt,
        updatedAt: context.now,
        declarations: { ...change.next },
      };
      return this.viewOfContext(req, context, saved);
    });
  }

  // The view of the stored draft of an account (after a start that lost the insert).
  private async storedView(
    req: Request,
    drive: Drive,
    db: DriveDb,
    account: CandidateAccount,
    facts: ProfileFacts,
    applicant: Applicant,
  ): Promise<DraftView> {
    const row = await readDraft(db, account.id);
    if (row === undefined) throw new Error('the draft is not stored');
    const own = await this.versionDrive(req, drive, row.configVersion);
    const window = windowOf(own.facts, this.runtime.now());
    return this.viewOf(req, db, account, own, window, row, facts, applicant);
  }

  /**
   * The view of the submitted application of a candidate (R1-16): the drive at the recorded
   * version, the values of the application row, the profile snapshot and the checked files. It
   * never reads the current profile. Throws when the row or the snapshot is missing.
   */
  async submittedView(
    req: Request,
    current: Drive,
    db: DriveDb,
    account: CandidateAccount,
    draftVersion: number,
  ): Promise<DraftView> {
    const read = await this.submittedOf(req, current, db, account.id);
    const { drive, facts, fieldValues, applicant, application } = read;
    const window = windowOf(drive.facts, this.runtime.now());
    const row: ViewRow = {
      version: draftVersion,
      fieldValues,
      savedSections: drive.rules.form.sections.map((section) => section.id),
      createdAt: application.submittedAt,
      updatedAt: application.submittedAt,
      // The copy of the upload declarations in the application row (R1-60 column of the draft).
      declarations: objectOf(application.declarations),
    };
    return this.viewOf(
      req,
      db,
      account,
      drive,
      window,
      row,
      facts,
      applicant,
      read.submitted,
      read.profile,
    );
  }

  /**
   * R1-172: the submitted application of the account in another drive, with its checked files, from
   * 1 snapshot of that drive. undefined: the drive is not on the server or not ready, or it has no
   * application of the account, or the application is cancelled. Each other failure is an error: the
   * caller must not think that there is no application. It reads only; each query has a time limit.
   */
  async submittedSource(
    req: Request,
    driveCode: string,
    candidateId: string,
  ): Promise<SubmittedSource | undefined> {
    const current = await readCurrentDrive(this.runtime.db, driveCode);
    // The newest application can be in this drive.
    if (!current.ok && current.unreadable !== undefined) {
      throw new Error('the drive configuration is not readable');
    }
    const found = await Promise.resolve()
      .then(() => this.driveOf(req, driveCode, current))
      .then(async (drive) => ({ drive, db: await this.driveDb(driveCode) }))
      .catch((error: unknown) => {
        if (error instanceof HttpException) return undefined;
        throw error;
      });
    if (found === undefined) return undefined;
    const { drive, db } = found;
    const stored = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .setAccessMode('read only')
      .execute(async (trx) => {
        await sql`select set_config('lock_timeout', ${SOURCE_TIMEOUT}, true),
          set_config('statement_timeout', ${SOURCE_TIMEOUT}, true)`.execute(trx);
        const application = await readApplication(trx, candidateId);
        if (application === undefined || application.state === 'cancelled') return undefined;
        return { application, files: await readCheckedFiles(trx, candidateId) };
      });
    if (stored === undefined) return undefined;
    const read = await this.submittedOf(req, drive, db, candidateId, stored.application);
    const { rules } = read.drive;
    return {
      applicationNo: stored.application.applicationNo,
      submittedAt: stored.application.submittedAt,
      rules,
      values: effectiveValues(rules, read.fieldValues, read.profile).effective,
      files: stored.files,
    };
  }

  // The reads of a submitted application: the row, the drive at its version, the snapshot.
  private async submittedOf(
    req: Request,
    current: Drive,
    db: DriveDb,
    candidateId: string,
    known?: ApplicationRow,
  ) {
    const application = known ?? (await readApplication(db, candidateId));
    if (application === undefined) throw new Error('the application is not stored');
    const drive = await this.versionDrive(req, current, application.configVersion);
    const snapshot = parseSnapshot(application.profileSnapshot);
    const facts = snapshot === null ? null : snapshotFactsOf(snapshot);
    if (snapshot === null || facts === null) throw new Error('the snapshot is not readable');
    // R1-69 P5: the API does not guess a payment state that the view does not know.
    if (!isPaymentState(application.paymentState)) {
      throw new Error('the payment state is not readable');
    }
    const fieldValues = formValuesOf(drive.rules, application.columns);
    const submitted: SubmittedFacts = {
      applicationNo: application.applicationNo,
      submittedAt: application.submittedAt,
      place: application.place,
      paymentState: application.paymentState,
      edited: application.editCount > 0,
      // As checkState of the edit service; the view checks the dates and the fields of the window.
      editsLeft:
        application.state === 'submitted'
          ? editsLeftOf(drive.facts.editWindow?.maxEdits ?? 0, application.editCount)
          : 0,
    };
    return {
      application,
      submitted,
      drive,
      facts,
      fieldValues,
      // R1-22 (P10): the profile values of the snapshot, except the editable fields of the version
      // of the application: for these the value of the row applies (an edited category shows).
      profile: editedProfileValues(
        profileFormValues(facts, drive.rules),
        fieldValues,
        drive.facts.editWindow?.fields ?? [],
      ),
      applicant: applicantOf(snapshot),
    };
  }

  /**
   * The drive at a recorded version (of a draft or an application): its form and rules. The
   * current drive when the versions are equal; else the recorded version (404 drive_not_found
   * when it cannot be read, as for the current version). The dates of the window are those of the
   * current version: the window is the window of the drive, so the start, the read, the save and
   * the submit use 1 window.
   */
  async versionDrive(req: Request, current: Drive, version: number): Promise<Drive> {
    if (version === current.version) return current;
    const own = this.driveOf(
      req,
      current.code,
      await readDriveVersion(this.runtime.db, current.code, version),
    );
    const { opensAt, closesAt, opensAtInstant, closesAtInstant } = current.facts;
    return { ...own, facts: { ...own.facts, opensAt, closesAt, opensAtInstant, closesAtInstant } };
  }

  /** The current drive: 404 drive_not_found when it is not known, not ready or not readable. */
  async currentDrive(req: Request, driveCode: string): Promise<Drive> {
    return this.driveOf(req, driveCode, await readCurrentDrive(this.runtime.db, driveCode));
  }

  private driveOf(req: Request, driveCode: string, current: CurrentDrive): Drive {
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

  /** The connection of the drive database: 404 drive_not_found when the registry has no ready
   *  row. */
  async driveDb(driveCode: string): Promise<DriveDb> {
    try {
      return await this.drives.get(driveCode);
    } catch (error) {
      if (error instanceof DriveNotFoundError || error instanceof DriveNotReadyError) {
        throw driveNotFound();
      }
      throw error;
    }
  }

  // The view of a row of the draft, with the checked files of the account (R1-15), its name
  // (R1-60 planner decision P5) and the names of the applicant; with `submitted`, the view of the
  // submitted application (R1-16).
  private async viewOf(
    req: Request,
    db: DriveDb,
    account: { id: string; name: string },
    drive: Drive,
    window: 'open' | 'upcoming' | 'closed',
    row: ViewRow,
    facts: ProfileFacts,
    applicant: Applicant,
    submitted?: SubmittedFacts,
    profile: ProfileFormValues = profileFormValues(facts, drive.rules),
  ): Promise<DraftView> {
    const files = (await readCheckedFiles(db, account.id)).flatMap((file) =>
      file.checkedAt === null
        ? []
        : [
            {
              slot: file.slot,
              sizeBytes: file.sizeBytes,
              contentType: file.contentType,
              checkedAt: file.checkedAt,
            },
          ],
    );
    const areaNames = await areaNameReader(this.runtime.db).namesFor(drive.rules);
    return buildDraftView({
      facts: drive.facts,
      rules: drive.rules,
      window,
      draft: row,
      profile,
      birthDate: facts.dateOfBirth,
      files,
      applicant: {
        name: applicant.name,
        fatherName: applicant.fatherName,
        motherName: applicant.motherName,
      },
      draftProfile: applicant.profile,
      applicantName: account.name,
      now: this.runtime.now(),
      // R1-147: strictly later, so a draft that starts at the time of the save has no message.
      profileChanged:
        applicant.profileChangedAt !== undefined && applicant.profileChangedAt > row.createdAt,
      ...(submitted === undefined ? {} : { submitted }),
      draftPdf:
        this.runtime.config.draftPdf === 'off'
          ? undefined
          : { fallback: this.runtime.config.draftPdf === 'fallback' },
      ...(areaNames === undefined ? {} : { areaNames }),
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

  /** The common error path: an HttpException goes to the caller; each other error gives 1 log
   *  line application_draft_failed (the name and the code of the error, never its message) and
   *  500. */
  async guarded<T>(req: Request, driveCode: string, run: () => Promise<T>): Promise<T> {
    // The account ID of the session, for the log line. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    try {
      return await run();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // The transaction rolled back: no row change and no audit event (R1-14 review).
      if (isTooLarge(error)) throw new CodedHttpException(422, 'draft_too_large');
      if (isDraftLocked(error)) throw applicationSubmitted();
      const driveCodeOfLog = DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null;
      if (error instanceof DriveUnavailableError) {
        // The drive database does not answer (R1-14 review nit 1): 503, try again later. The
        // line has the name and the code of the error only, never its message or the address.
        this.logger.warn(
          {
            event: 'application_draft_unavailable',
            accountId,
            driveCode: driveCodeOfLog,
            ...errorFields(error),
            requestId: requestIdOf(req),
          },
          'application draft: drive database unavailable',
        );
        throw new CodedHttpException(503, 'drive_unavailable', {
          retryAfterSeconds: DRIVE_RETRY_SECONDS,
        });
      }
      this.logger.error(
        {
          event: 'application_draft_failed',
          accountId,
          driveCode: driveCodeOfLog,
          ...errorFields(error),
          requestId: requestIdOf(req),
        },
        'application draft failed',
      );
      throw new InternalServerErrorException();
    }
  }
}
