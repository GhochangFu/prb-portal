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
// after the shared lock of the masters (planner decision P11). The log lines have the account ID,
// the section, the result and the request ID only: never a value of the profile.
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
  buildProfileView,
  checkAddress,
  checkAddressMasters,
  checkEducation,
  checkLanguages,
  checkPersonal,
  decryptAadhaar,
  istYearOf,
  lockMastersShared,
  parseAddressForm,
  parseEducationForm,
  parseLanguagesForm,
  parsePersonalForm,
  readAddressMasters,
  readProfileRow,
  sectionDiff,
  writeSection,
  type AddressSection,
  type FieldError,
  type ProfileRow,
  type ProfileView,
  type SectionChange,
} from '@prb/profile';
import type { CandidateAccount } from '@prb/accounts';
import type { Request } from 'express';
import type { Kysely, Transaction } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf, sessionOf } from '../account/request.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';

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
  change: FormChange,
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
  }
}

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
      const { account } = await sessionAccountOf(this.runtime, req);
      const row = await readProfileRow(this.runtime.db, account.id);
      return await this.viewOf(account, row, this.last4Of(account.id, row));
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
    return this.save(req, form.value.version, { section: 'personal', values: checked.value });
  }

  // The address, with the master checks. Throws BadRequestException (400), CodedHttpException
  // (422 profile_invalid, 409 profile_changed).
  saveAddress(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseAddressForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkAddress(form.value);
    if (!checked.ok) throw profileInvalid(checked.fields);
    const values = checked.value;
    return this.save(req, form.value.version, { section: 'address', values }, (db) =>
      addressMasterErrors(db, values),
    );
  }

  // The education list. A year after the year of the service clock in IST is refused. Throws
  // BadRequestException (400), CodedHttpException (422 profile_invalid, 409 profile_changed).
  saveEducation(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseEducationForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkEducation(form.value.items, istYearOf(this.runtime.now()));
    if (!checked.ok) throw profileInvalid(checked.fields);
    return this.save(req, form.value.version, { section: 'education', items: checked.value });
  }

  // The language list. Throws BadRequestException (400), CodedHttpException (422 profile_invalid,
  // 409 profile_changed).
  saveLanguages(req: Request, body: unknown): Promise<ProfileView> {
    const form = parseLanguagesForm(body);
    if (!form.ok) throw new BadRequestException();
    const checked = checkLanguages(form.value.items);
    if (!checked.ok) throw profileInvalid(checked.fields);
    return this.save(req, form.value.version, { section: 'languages', items: checked.value });
  }

  // The common steps of a change after the body form and the field rules (planner decision P10).
  // masters: the master checks of the change. An error that is not an HttpException gives 1 log
  // line profile_update_failed (the name and the code of the error, and changeCommitted) and
  // InternalServerErrorException (500).
  private async save(
    req: Request,
    version: number,
    change: FormChange,
    masters?: MasterCheck,
  ): Promise<ProfileView> {
    const { db } = this.runtime;
    const requestId = requestIdOf(req);
    const { section } = change;
    // The account ID of the session, for the log lines. No session gives 401.
    const accountId = sessionOf(req).record.accountId;
    let committed = false;
    try {
      const { account } = await sessionAccountOf(this.runtime, req);
      const row = await readProfileRow(db, account.id);
      const aadhaarLast4 = this.last4Of(account.id, row);
      if (masters !== undefined) {
        const fields = await masters(db);
        if (fields.length > 0) throw profileInvalid(fields);
      }

      const diff = sectionDiff(row, change);
      if (diff === null) return await this.unchanged(req, account, row, aadhaarLast4, section);
      if (version !== (row?.version ?? 0)) throw this.conflict(req, account.id, section);

      const context = auditContextOf(req, {
        action: ACTIONS[section],
        objectType: OBJECT_TYPE,
        objectId: account.id,
        oldValue: diff.oldValue,
        newValue: diff.newValue,
      });
      let written: number | undefined;
      try {
        written = await withAudit(db, context, async (trx) => {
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
        });
      } catch (error) {
        if (error instanceof MastersRefused) throw profileInvalid(error.fields);
        if (!(error instanceof VersionMoved)) throw error;
      }
      if (written === undefined) {
        // Another change won. The same values as the change give the answer of a retry; else 409.
        const fresh = await readProfileRow(db, account.id);
        if (sectionDiff(fresh, change) === null) {
          return await this.unchanged(
            req,
            account,
            fresh,
            this.last4Of(account.id, fresh),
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
      return await this.viewOf(account, changedRow(row, account.id, change, written), aadhaarLast4);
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
    section: FormChange['section'],
  ): Promise<ProfileView> {
    const view = await this.viewOf(account, row, aadhaarLast4);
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
    section: FormChange['section'],
  ): CodedHttpException {
    this.logger.info(
      { event: 'profile_conflict', accountId, section, requestId: requestIdOf(req) },
      'profile conflict',
    );
    return new CodedHttpException(409, 'profile_changed');
  }

  // The last 4 digits of the stored Aadhaar number, or null when the row has none.
  private last4Of(accountId: string, row: ProfileRow | undefined): string | null {
    const stored = row?.aadhaar ?? null;
    if (stored === null) return null;
    return decryptAadhaar(this.runtime.config.aadhaarKeys, accountId, stored).slice(-4);
  }

  // The view of the row, with the master rows of each stored address.
  private async viewOf(
    account: CandidateAccount,
    row: ProfileRow | undefined,
    aadhaarLast4: string | null,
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
      aadhaarLast4,
    });
  }
}
