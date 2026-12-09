// The profile of the account of the session (R1-12). The account comes from findAccountById of
// @prb/accounts (through sessionAccountOf); the row and the masters come from the store of
// @prb/profile. The stored Aadhaar number is decrypted at each read, and only its last 4 digits
// are kept.
//
// A change of a section has the steps of planner decision P10: the body form (400), the field
// rules (422 profile_invalid), the account and the row; then the same values give 200 with no
// write (a retry after a lost answer), a version that is not the stored version gives 409
// profile_changed, and else the write in 1 transaction with withAudit. The address also has the
// master checks (422 profile_invalid) after the read of the row, and again in the transaction
// after the shared lock of the masters (planner decision P11). An address has a state: an address
// in West Bengal (IN-WB) has the district and the police station codes, and the store takes the
// subdivision from the police station (owner answer Q6 B); an address in another state has the
// district and the police station names as free text. The Aadhaar number has its own
// checks (400, 422 aadhaar_invalid); it is the same when the decrypted stored number is the same,
// and only a change encrypts it with the active key. The log lines have the account ID, the
// section, the result and the request ID only: never a value of the profile, never the number.
// A stored number that does not decrypt (its key ID is not in the key ring, or the bytes or the
// row are not the bytes of the encryption) gives 1 log line aadhaar_decrypt_failed with the
// account ID, the stored key ID and the request ID. A read then gives 200 with the flag
// { unreadable: true } (AadhaarReader). A change still gives 500, and no write runs after it.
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
  AadhaarCryptoError,
  buildProfileView,
  checkAadhaar,
  checkAddress,
  checkAddressMasters,
  checkEducation,
  checkLanguages,
  checkPersonal,
  decryptAadhaar,
  encryptAadhaar,
  istYearOf,
  lockMastersShared,
  parseAadhaarForm,
  parseAddressForm,
  parseEducationForm,
  parseLanguagesForm,
  parsePersonalForm,
  readAddressMasters,
  readProfileRow,
  sectionDiff,
  writeSection,
  type AadhaarCipherText,
  type AadhaarView,
  type AddressSection,
  type FieldError,
  type ProfileRow,
  type ProfileView,
  type SectionChange,
  type SectionDiff,
} from '@prb/profile';
import type { CandidateAccount } from '@prb/accounts';
import type { Request } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { AadhaarReader, aadhaarViewOf } from './aadhaar-reader.js';

// A change of a section with a body form (all sections except Aadhaar).
type FormChange = Exclude<SectionChange, { section: 'aadhaar' }>;

// The audit action of each section.
const ACTIONS: Record<FormChange['section'], string> = {
  personal: 'profile.personal_update',
  address: 'profile.address_update',
  education: 'profile.education_update',
  languages: 'profile.languages_update',
};

const OBJECT_TYPE = 'candidate_profile';

// The value of a stored Aadhaar number in the audit event: the marker of the audit trigger for a
// redacted column. The audit event never holds the number, its digits or the ciphertext.
export const AADHAAR_AUDIT_MARKER = { redacted: true, changed: true } as const;

// The stored version moved between the read and the write (another change won): no row was
// written. The error rolls back the audit row too.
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

// The Aadhaar value of the view from the last 4 digits (the save of this task).
function last4View(last4: string | null): AadhaarView | null {
  return last4 === null ? null : { last4 };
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
  diff(row: ProfileRow | undefined, accountId: string): SectionDiff | null;
  // The change to write. Only a change that writes calls it (the Aadhaar encryption).
  change(accountId: string): SectionChange;
  masters?: MasterCheck;
  // The last 4 digits of the answer after a write; undefined: the stored number does not change.
  last4After?: string | null;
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

// A row with no values: the base of the first write of an account.
function emptyRow(accountId: string): ProfileRow {
  return {
    accountId,
    version: 0,
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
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
      return { ...base, ...change.values };
    case 'address':
      return { ...base, ...change.values };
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
  ) {}

  // A session with no account gives 401. A stored Aadhaar number that does not decrypt gives 1 log
  // line aadhaar_decrypt_failed and the flag { unreadable: true } in the view. An error of the database or of Redis gives 1 log line
  // profile_read_failed (the name and the code of the error) and 500: a database message can hold
  // a value.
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

  // The personal details. Throws BadRequestException (400), CodedHttpException (422
  // profile_invalid, 409 profile_changed).
  savePersonal(req: Request, body: unknown): Promise<ProfileView> {
    const form = parsePersonalForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkPersonal(form.value);
    if (!checked.ok) throw profileInvalid(checked.fields);
    return this.save(
      req,
      form.value.version,
      formPlan({ section: 'personal', values: checked.value }),
    );
  }

  // The address, with the master checks. Throws BadRequestException (400), CodedHttpException
  // (422 profile_invalid, 409 profile_changed).
  saveAddress(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseAddressForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkAddress(form.value);
    if (!checked.ok) throw profileInvalid(checked.fields);
    const values = checked.value;
    return this.save(
      req,
      form.value.version,
      formPlan({ section: 'address', values }, (db) => addressMasterErrors(db, values)),
    );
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
    const marker = (present: boolean) => (present ? AADHAAR_AUDIT_MARKER : null);
    return this.save(req, form.value.version, {
      section: 'aadhaar',
      action: number === null ? 'profile.aadhaar_remove' : 'profile.aadhaar_set',
      diff: (row, accountId) => {
        const stored = row?.aadhaar ?? null;
        const storedNumber = stored === null ? null : this.decrypt(req, accountId, stored);
        if (storedNumber === number) return null;
        return {
          oldValue: { aadhaar: marker(storedNumber !== null) },
          newValue: { aadhaar: marker(number !== null) },
        };
      },
      change: (accountId) => ({
        section: 'aadhaar',
        value: number === null ? null : encryptAadhaar(ring, accountId, number),
      }),
      last4After: number === null ? null : number.slice(-4),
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
      // Step 3: a stored number that does not decrypt stops the change here (500), before a write.
      const aadhaarLast4 = this.last4Of(req, account.id, row);
      if (masters !== undefined) {
        const fields = await masters(db);
        if (fields.length > 0) throw profileInvalid(fields);
      }

      const diff = plan.diff(row, account.id);
      if (diff === null) return await this.unchanged(req, account, row, aadhaarLast4, section);
      if (version !== (row?.version ?? 0)) throw this.conflict(req, account.id, section);

      const change = plan.change(account.id);
      const context = auditContextOf(req, {
        action: plan.action,
        objectType: OBJECT_TYPE,
        objectId: account.id,
        oldValue: diff.oldValue,
        newValue: diff.newValue,
      });
      let written: number | undefined;
      try {
        // Read committed, also when the database default is another level: the check of the
        // masters after the lock must see a load that committed while the save waited, and a
        // conditional update that lost the version must change no row (VersionMoved, then 409),
        // not fail with a serialization error.
        written = await withAudit(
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
            const next = await writeSection(trx, account.id, version, change);
            if (next === undefined) throw new VersionMoved();
            return next;
          },
          { isolationLevel: 'read committed' },
        );
      } catch (error) {
        if (error instanceof MastersRefused) throw profileInvalid(error.fields);
        if (!(error instanceof VersionMoved)) throw error;
      }
      if (written === undefined) {
        // Another change won. The same values as the change give the answer of a retry; else 409.
        const fresh = await readProfileRow(db, account.id);
        if (plan.diff(fresh, account.id) === null) {
          return await this.unchanged(
            req,
            account,
            fresh,
            this.last4Of(req, account.id, fresh),
            section,
          );
        }
        throw this.conflict(req, account.id, section);
      }
      committed = true;
      this.logger.info(
        { event: 'profile_updated', accountId, section, result: 'changed', requestId },
        'profile updated',
      );
      return await this.viewOf(
        account,
        changedRow(row, account.id, change, written),
        last4View(plan.last4After === undefined ? aadhaarLast4 : plan.last4After),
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
    aadhaarLast4: string | null,
    section: SectionChange['section'],
  ): Promise<ProfileView> {
    const view = await this.viewOf(account, row, last4View(aadhaarLast4));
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

  // The last 4 digits of the stored Aadhaar number, or null when the row has none.
  private last4Of(req: Request, accountId: string, row: ProfileRow | undefined): string | null {
    const stored = row?.aadhaar ?? null;
    if (stored === null) return null;
    return this.decrypt(req, accountId, stored).slice(-4);
  }

  // The stored Aadhaar number of the account. An AadhaarCryptoError gives exactly 1 log line
  // aadhaar_decrypt_failed (the account ID, the stored key ID and the request ID; no error field,
  // no other value) and InternalServerErrorException (500). The callers do not log it again.
  private decrypt(req: Request, accountId: string, stored: AadhaarCipherText): string {
    try {
      return decryptAadhaar(this.runtime.config.aadhaarKeys, accountId, stored);
    } catch (error) {
      if (!(error instanceof AadhaarCryptoError)) throw error;
      this.logger.error(
        {
          event: 'aadhaar_decrypt_failed',
          accountId,
          keyId: stored.keyId,
          requestId: requestIdOf(req),
        },
        'aadhaar decrypt failed',
      );
      throw new InternalServerErrorException();
    }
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
    });
  }
}
