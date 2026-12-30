// The profile of the account of the session (R1-12). The account comes from findAccountById of
// @prb/accounts (through sessionAccountOf); the row and the masters come from the store of
// @prb/profile. The stored Aadhaar number is read through 1 AadhaarReader for each request: the
// view has its last 4 digits, or the flag { unreadable: true } when it does not decrypt.
//
// A change of a section has the steps of planner decision P10: the body form (400), the field
// rules (422 profile_invalid), the account and the row; then the same values give 200 with no
// write (a retry after a lost answer), a version that is not the stored version gives 409
// profile_changed, and else the write in 1 transaction with withAudit. The address also has the
// master checks (422 profile_invalid) after the read of the row, and again in the transaction
// after the shared lock of the masters (planner decision P11). An address has a state: an address
// in West Bengal (IN-WB) has the district and the police station codes, and the store takes the
// subdivision from the police station (owner answer Q6 B); an address in another state has the
// district and the police station names as free text. The Aadhaar number has its own checks (400,
// 422 aadhaar_invalid); it is the same when the decrypted stored number is the same, and only a
// change encrypts it with the active key. The log lines have the account ID, the section, the
// result and the request ID only: never a value of the profile, never the number.
//
// A stored number that does not decrypt (its key ID is not in the key ring, or the bytes or the
// row are not the bytes of the encryption) is unreadable (owner answer Q11 B): the reader writes 1
// log line aadhaar_decrypt_failed with the account ID, the stored key ID and the request ID, and
// the request goes on. The removal of the number does not decrypt it; a new number replaces it; a
// save of another section does not touch the 2 Aadhaar columns. The decryption never gives 500.
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { errorFields, withAudit } from '@prb/audit';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import {
  CATEGORIES,
  COMMUNITIES,
  buildProfileView,
  categoryAfterAddress,
  checkAadhaar,
  checkAddress,
  checkAddressMasters,
  checkEducation,
  checkLanguages,
  checkPersonal,
  checkResidenceState,
  checkStateMaster,
  encryptAadhaar,
  istYearOf,
  lockMastersShared,
  lockedStateOf,
  parseAadhaarForm,
  parseAddressForm,
  parseEducationForm,
  parseLanguagesForm,
  parsePersonalForm,
  readAddressMasters,
  readProfileRow,
  readResidenceState,
  sectionDiff,
  writeSection,
  type AadhaarView,
  type AddressSection,
  type Category,
  type Community,
  type FieldError,
  type PersonalValues,
  type ProfileRow,
  type ProfileView,
  type SectionChange,
  type SectionDiff,
} from '@prb/profile';
import {
  findAccountById,
  updateIdentity,
  type CandidateAccount,
  type Identity,
} from '@prb/accounts';
import type { Request } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import {
  readyDriveCodes,
  type DriveConnectionsHolder,
} from '../application/drive-connections.provider.js';
import { DRIVE_CONNECTIONS } from '../application/tokens.js';
import { AadhaarReader, aadhaarViewOf, type StoredAadhaar } from './aadhaar-reader.js';
import { checkIdentity, withOpenIdentity } from './identity.js';

// A change of a section with a body form (all sections except Aadhaar).
type FormChange = Exclude<SectionChange, { section: 'aadhaar' }>;

// The audit action of each section.
const ACTIONS: Record<FormChange['section'], string> = {
  personal: 'profile.personal_update',
  address: 'profile.address_update',
  education: 'profile.education_update',
  languages: 'profile.languages_update',
};

// R1-152: a save of the personal details that changes the name or the date of birth.
const IDENTITY_ACTION = 'account.identity_change';
const IDENTITY_OBJECT_TYPE = 'candidate_account';

const OBJECT_TYPE = 'candidate_profile';

// The value of a stored Aadhaar number in the audit event: the marker of the audit trigger for a
// redacted column. The audit event never holds the number, its digits or the ciphertext.
export const AADHAAR_AUDIT_MARKER = { redacted: true, changed: true } as const;

// The stored version, or the name and the date of birth of the account (R1-152), moved between the
// read and the write (another change won, or a staff lock came): no row was written. The error rolls back the audit row too.
class VersionMoved extends Error {
  override readonly name = 'VersionMoved';
}

// The master checks of a change, with the pool or with the transaction of the write.
type MasterCheck = (db: Kysely<unknown> | Transaction<unknown>) => Promise<FieldError[]>;

// The master checks in the transaction found an error: a master load changed a row after the first
// check. The error rolls back the audit row too.
class MastersRefused extends Error {
  override readonly name = 'MastersRefused';
  constructor(readonly fields: FieldError[]) {
    super('MastersRefused');
  }
}

function profileInvalid(fields: FieldError[]): CodedHttpException {
  return new CodedHttpException(422, 'profile_invalid', { fields });
}

// The errors of the master codes of the address: the permanent address, then the address for
// communication when it is not the same.
async function addressMasterErrors(
  db: Kysely<unknown> | Transaction<unknown>,
  values: AddressSection,
): Promise<FieldError[]> {
  const fields = await checkAddressMasters(db, 'permanent', values.permanent);
  if (values.communication !== null) {
    fields.push(...(await checkAddressMasters(db, 'communication', values.communication)));
  }
  return fields;
}

// The parts of a change that are not the same for each section.
interface SavePlan {
  section: SectionChange['section'];
  action: string;
  // The changed values for the audit event, or null when the values are the stored values.
  // stored: the stored number through the reader of the request. A plan calls it only when it
  // needs the number.
  diff(row: ProfileRow | undefined, stored: () => StoredAadhaar): SectionDiff | null;
  // The change to write. Only a change that writes calls it (the Aadhaar encryption). row: the
  // stored row of the read (R1-93: the address change reads the stored category).
  change(accountId: string, row: ProfileRow | undefined): SectionChange;
  // R1-93: the errors of the change for the stored row (422 profile_invalid), after the read of the
  // row. The version check of the write refuses a row that changed after the read (409).
  refuse?: (row: ProfileRow | undefined) => FieldError[];
  masters?: MasterCheck;
  // R1-152: the name and the date of birth of the body. An absent key is no change.
  identity?: Partial<Identity>;
  // The Aadhaar value of the answer after a write; undefined: the stored number does not change.
  aadhaarAfter?: AadhaarView | null;
}

// R1-152: the account after the change, and the changed values for the audit event (null: no change).
function identityChange(
  account: CandidateAccount,
  identity: Partial<Identity> = {},
): { next: CandidateAccount; diff: SectionDiff | null } {
  const next = { ...account, ...identity };
  const keys = (['name', 'dateOfBirth'] as const).filter((key) => next[key] !== account[key]);
  if (keys.length === 0) return { next: account, diff: null };
  const pick = (from: Identity): Record<string, string> =>
    Object.fromEntries(keys.map((key) => [key, from[key]]));
  return { next, diff: { oldValue: pick(account), newValue: pick(next) } };
}

// The 2 parts of a change as 1 audit value. null: the values are the stored values.
function joined(identity: SectionDiff | null, section: SectionDiff | null): SectionDiff | null {
  if (identity === null || section === null) return identity ?? section;
  return {
    oldValue: { ...identity.oldValue, ...section.oldValue },
    newValue: { ...identity.newValue, ...section.newValue },
  };
}

// The plan of a section with a body form.
function formPlan(change: FormChange, masters?: MasterCheck): SavePlan {
  return {
    section: change.section,
    action: ACTIONS[change.section],
    diff: (row) => sectionDiff(row, change),
    change: () => change,
    ...(masters === undefined ? {} : { masters }),
  };
}

// The change of an address. R1-93: an address in another state sets the category UR (and clears
// the community Rajbansi) when the stored category is not UR.
function addressChange(
  values: AddressSection,
  row: ProfileRow | undefined,
): Extract<SectionChange, { section: 'address' }> {
  const personal = categoryAfterAddress(
    values.permanent.stateCode,
    categoryOf(row?.category ?? null),
    communityOf(row?.community ?? null),
  );
  return personal === null
    ? { section: 'address', values }
    : { section: 'address', values, personal };
}

// R1-93 (owner answer Q7 b): the change of the personal details. The state of the body is stored
// only when the row has no locked state (a locked state never changes: the refuse step refuses
// another state).
function personalChange(
  values: PersonalValues,
  stateCode: string | null,
  row: ProfileRow | undefined,
): Extract<SectionChange, { section: 'personal' }> {
  return stateCode === null || lockedStateOf(row) !== null
    ? { section: 'personal', values }
    : { section: 'personal', values, residenceStateCode: stateCode };
}

// R1-93 (owner answer Q7 b): the error of an address whose state is not the locked state.
function addressStateErrors(values: AddressSection, row: ProfileRow | undefined): FieldError[] {
  const locked = lockedStateOf(row);
  return locked !== null && values.permanent.stateCode !== locked
    ? [{ path: 'permanent.stateCode', code: 'state_locked' }]
    : [];
}

// The stored category as a value of CATEGORIES, or null.
function categoryOf(value: string | null): Category | null {
  return CATEGORIES.find((item) => item === value) ?? null;
}

// The stored community as a value of COMMUNITIES, or null.
function communityOf(value: string | null): Community | null {
  return COMMUNITIES.find((item) => item === value) ?? null;
}

// A row with no values: the base of the first write of an account.
function emptyRow(accountId: string): ProfileRow {
  return {
    accountId,
    version: 0,
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
    maritalStatus: null,
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: null,
    residenceStateCode: null,
    aadhaar: null,
    permanent: null,
    communicationSameAsPermanent: null,
    communication: null,
    education: [],
    languages: [],
  };
}

// The row after the change: the stored row (or an empty row) with the values of the section and
// the new version.
function changedRow(
  row: ProfileRow | undefined,
  accountId: string,
  change: SectionChange,
  version: number,
): ProfileRow {
  const base = { ...(row ?? emptyRow(accountId)), version };
  switch (change.section) {
    case 'personal':
      return {
        ...base,
        ...change.values,
        residenceStateCode: base.residenceStateCode ?? change.residenceStateCode ?? null,
      };
    case 'address':
      return {
        ...base,
        ...change.values,
        // R1-142: the category UR (another state) has no OBC community.
        ...(change.personal === undefined ? {} : { ...change.personal, obcCommunity: null }),
        residenceStateCode: base.residenceStateCode ?? change.values.permanent.stateCode,
      };
    case 'education':
      return { ...base, education: change.items };
    case 'languages':
      return { ...base, languages: change.items };
    case 'aadhaar':
      return { ...base, aadhaar: change.value };
  }
}

@Injectable()
export class ProfileService {
  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(DRIVE_CONNECTIONS) private readonly drives: DriveConnectionsHolder,
  ) {}

  // A session with no account gives 401. A stored Aadhaar number that does not decrypt gives 1 log
  // line aadhaar_decrypt_failed and the flag { unreadable: true } in the view. An error of the
  // database or of Redis gives 1 log line profile_read_failed (the name and the code of the
  // error) and 500: a database message can hold a value.
  async read(req: Request): Promise<ProfileView> {
    try {
      const { account } = await sessionAccountOf(this.runtime, req);
      const row = await readProfileRow(this.runtime.db, account.id);
      const reader = new AadhaarReader(
        this.runtime.config.aadhaarKeys,
        this.logger,
        requestIdOf(req),
        account.id,
      );
      return await this.viewOf(account, row, aadhaarViewOf(reader.read(row?.aadhaar ?? null)));
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'profile_read_failed', ...errorFields(error), requestId: requestIdOf(req) },
        'profile read failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // The personal details, with the name and the date of birth of the account (R1-152). Throws
  // BadRequestException (400), CodedHttpException (422 profile_invalid, 409 profile_changed, and for
  // a change of the name or the date of birth 409 identity_locked, 503 drive_unavailable).
  savePersonal(req: Request, body: unknown): Promise<ProfileView> {
    const form = parsePersonalForm(body);
    if (!form.ok) throw new BadRequestException();
    const identity = checkIdentity(form.value, this.runtime.now());
    const checked = checkPersonal(form.value);
    if (!checked.ok) throw profileInvalid([...identity.fields, ...checked.fields]);
    if (identity.fields.length > 0) throw profileInvalid(identity.fields);
    const values = checked.value;
    const stateCode = form.value.permanentStateCode ?? null;
    return this.save(req, form.value.version, {
      section: 'personal',
      action: ACTIONS.personal,
      identity: identity.values,
      diff: (row) => sectionDiff(row, personalChange(values, stateCode, row)),
      change: (_accountId, row) => personalChange(values, stateCode, row),
      // R1-93 (owner answer Q7 b): the confirmation of a new state, the lock of a stored state, and
      // UR only for another state.
      refuse: (row) => checkResidenceState(form.value, lockedStateOf(row), values.category),
      // The state of the body is a row of the state master, active.
      ...(stateCode === null
        ? {}
        : { masters: (db) => checkStateMaster(db, 'permanentStateCode', stateCode) }),
    });
  }

  // The address, with the master checks. Throws BadRequestException (400), CodedHttpException
  // (422 profile_invalid, 409 profile_changed).
  saveAddress(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseAddressForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkAddress(form.value);
    if (!checked.ok) throw profileInvalid(checked.fields);
    const values = checked.value;
    return this.save(req, form.value.version, {
      section: 'address',
      action: ACTIONS.address,
      diff: (row) => sectionDiff(row, addressChange(values, row)),
      change: (_accountId, row) => addressChange(values, row),
      // R1-93 (owner answer Q7 b): the state of the permanent address is the locked state.
      refuse: (row) => addressStateErrors(values, row),
      masters: (db) => addressMasterErrors(db, values),
    });
  }

  // The education list. A year after the year of the service clock in IST is refused. Throws
  // BadRequestException (400), CodedHttpException (422 profile_invalid, 409 profile_changed).
  saveEducation(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseEducationForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkEducation(form.value.items, istYearOf(this.runtime.now()));
    if (!checked.ok) throw profileInvalid(checked.fields);
    return this.save(
      req,
      form.value.version,
      formPlan({ section: 'education', items: checked.value }),
    );
  }

  // The language list. Throws BadRequestException (400), CodedHttpException (422 profile_invalid,
  // 409 profile_changed).
  saveLanguages(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseLanguagesForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkLanguages(form.value.items);
    if (!checked.ok) throw profileInvalid(checked.fields);
    return this.save(
      req,
      form.value.version,
      formPlan({ section: 'languages', items: checked.value }),
    );
  }

  // The Aadhaar number: a string sets or changes it, null removes it. The number is compared with
  // the decrypted stored number, and only a change encrypts it with the active key. Throws
  // BadRequestException (400), CodedHttpException (422 aadhaar_invalid, 409 profile_changed). No
  // error, log line or audit value holds the number.
  saveAadhaar(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseAadhaarForm(body);
    if (!form.ok) throw new BadRequestException();
    let number: string | null = null;
    if (form.value.aadhaar !== null) {
      const checked = checkAadhaar(form.value.aadhaar);
      if (!checked.ok) throw new CodedHttpException(422, 'aadhaar_invalid');
      number = checked.value;
    }
    const ring = this.runtime.config.aadhaarKeys;
    const change = (accountId: string): SectionChange => ({
      section: 'aadhaar',
      value: number === null ? null : encryptAadhaar(ring, accountId, number),
    });
    if (number === null) {
      // The removal does not decrypt the stored number: no stored number, no write.
      return this.save(req, form.value.version, {
        section: 'aadhaar',
        action: 'profile.aadhaar_remove',
        diff: (row) =>
          (row?.aadhaar ?? null) === null
            ? null
            : { oldValue: { aadhaar: AADHAAR_AUDIT_MARKER }, newValue: { aadhaar: null } },
        change,
        aadhaarAfter: null,
      });
    }
    return this.save(req, form.value.version, {
      section: 'aadhaar',
      action: 'profile.aadhaar_set',
      // The same readable number: no write and no new encryption. An unreadable number is never
      // the same.
      diff: (_row, stored) => {
        const current = stored();
        if (current.state === 'readable' && current.number === number) return null;
        return {
          oldValue: { aadhaar: current.state === 'none' ? null : AADHAAR_AUDIT_MARKER },
          newValue: { aadhaar: AADHAAR_AUDIT_MARKER },
        };
      },
      change,
      aadhaarAfter: { last4: number.slice(-4) },
    });
  }

  // The common steps of a change after the body form and the field rules (planner decision P10).
  // plan.masters: the master checks of the change. An error that is not an HttpException gives 1
  // log line profile_update_failed (the name and the code of the error, and changeCommitted) and
  // InternalServerErrorException (500).
  private async save(req: Request, version: number, plan: SavePlan): Promise<ProfileView> {
    const { db } = this.runtime;
    const requestId = requestIdOf(req);
    const { section, masters } = plan;
    // The account ID of the session, for the log lines. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    let committed = false;
    try {
      const { account } = await sessionAccountOf(this.runtime, req);
      const row = await readProfileRow(db, account.id);
      // The stored number of a row, through 1 reader for the request: it decrypts only when a plan
      // or a view needs the number, and it logs a number that does not decrypt 1 time.
      const reader = new AadhaarReader(
        this.runtime.config.aadhaarKeys,
        this.logger,
        requestId,
        account.id,
      );
      const storedOf = (from: ProfileRow | undefined) => () => reader.read(from?.aadhaar ?? null);
      const aadhaarOf = (from: ProfileRow | undefined) => aadhaarViewOf(storedOf(from)());
      const refused = plan.refuse?.(row) ?? [];
      if (refused.length > 0) throw profileInvalid(refused);
      if (masters !== undefined) {
        const fields = await masters(db);
        if (fields.length > 0) throw profileInvalid(fields);
      }

      const identity = identityChange(account, plan.identity);
      const diff = joined(identity.diff, plan.diff(row, storedOf(row)));
      if (diff === null) return await this.unchanged(req, account, row, aadhaarOf(row), section);
      if (version !== (row?.version ?? 0)) throw this.conflict(req, account.id, section);

      const change = plan.change(account.id, row);
      const context = auditContextOf(req, {
        action: identity.diff === null ? plan.action : IDENTITY_ACTION,
        objectType: identity.diff === null ? OBJECT_TYPE : IDENTITY_OBJECT_TYPE,
        objectId: account.id,
        oldValue: diff.oldValue,
        newValue: diff.newValue,
      });
      let written: number | undefined;
      const write = (): Promise<number> =>
        // Read committed, also when the database default is another level: the check of the
        // masters after the lock must see a load that committed while the save waited, and a
        // conditional update that lost the version must change no row (VersionMoved, then 409),
        // not fail with a serialization error.
        withAudit(
          db,
          context,
          async (trx) => {
            if (masters !== undefined) {
              // The lock comes first: a master load waits for this transaction, or this
              // transaction waits for the load and checks its rows.
              await lockMastersShared(trx);
              const fields = await masters(trx);
              if (fields.length > 0) throw new MastersRefused(fields);
            }
            const next = await writeSection(trx, account.id, version, change, this.runtime.now());
            if (next === undefined) throw new VersionMoved();
            if (identity.diff !== null) {
              const changed = await updateIdentity(trx, {
                id: account.id,
                old: account,
                next: identity.next,
                now: this.runtime.now(),
              });
              if (!changed) throw new VersionMoved();
            }
            return next;
          },
          { isolationLevel: 'read committed' },
        );
      try {
        // R1-152: only a change of the name or the date of birth reads the drives.
        written =
          identity.diff === null
            ? await write()
            : await withOpenIdentity(this.drives, await readyDriveCodes(db), account.id, write);
      } catch (error) {
        if (error instanceof MastersRefused) throw profileInvalid(error.fields);
        if (!(error instanceof VersionMoved)) throw error;
      }
      if (written === undefined) {
        // Another change won. The same values as the change give the answer of a retry; else 409.
        const fresh = await readProfileRow(db, account.id);
        const now = (await findAccountById(db, account.id)) ?? account;
        const same = joined(
          identityChange(now, plan.identity).diff,
          plan.diff(fresh, storedOf(fresh)),
        );
        if (same === null) {
          return await this.unchanged(req, now, fresh, aadhaarOf(fresh), section);
        }
        throw this.conflict(req, account.id, section);
      }
      committed = true;
      this.logger.info(
        { event: 'profile_updated', accountId, section, result: 'changed', requestId },
        'profile updated',
      );
      return await this.viewOf(
        identity.next,
        changedRow(row, account.id, change, written),
        plan.aadhaarAfter === undefined ? aadhaarOf(row) : plan.aadhaarAfter,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        {
          event: 'profile_update_failed',
          accountId,
          section,
          changeCommitted: committed,
          ...errorFields(error),
          requestId,
        },
        'profile update failed',
      );
      throw new InternalServerErrorException();
    }
  }

  // The values of the section are the stored values: no write, 1 log line, the current view.
  private async unchanged(
    req: Request,
    account: CandidateAccount,
    row: ProfileRow | undefined,
    aadhaar: AadhaarView | null,
    section: SectionChange['section'],
  ): Promise<ProfileView> {
    const view = await this.viewOf(account, row, aadhaar);
    this.logger.info(
      {
        event: 'profile_updated',
        accountId: account.id,
        section,
        result: 'unchanged',
        requestId: requestIdOf(req),
      },
      'profile updated',
    );
    return view;
  }

  // 1 log line profile_conflict and the error 409 profile_changed.
  private conflict(
    req: Request,
    accountId: string,
    section: SectionChange['section'],
  ): CodedHttpException {
    this.logger.info(
      { event: 'profile_conflict', accountId, section, requestId: requestIdOf(req) },
      'profile conflict',
    );
    return new CodedHttpException(409, 'profile_changed');
  }

  // The view of the row, with the master rows of each stored address.
  private async viewOf(
    account: CandidateAccount,
    row: ProfileRow | undefined,
    aadhaar: AadhaarView | null,
  ): Promise<ProfileView> {
    const { db } = this.runtime;
    const permanent = row?.permanent ?? null;
    const communication = row?.communication ?? null;
    const permanentMasters = permanent === null ? null : await readAddressMasters(db, permanent);
    const communicationMasters =
      communication === null ? null : await readAddressMasters(db, communication);
    // R1-93: the master row of the locked state.
    const residenceState = await readResidenceState(db, row, permanentMasters);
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
      residenceState,
    });
  }
}
