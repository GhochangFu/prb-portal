// The edit of a submitted application in the edit window of its drive version (R1-22, design
// §8.6). The routes are on the controller of the draft: GET and POST .../application/edit, POST
// .../application/edit/otp and POST .../application/edit/otp/verify. LoginGuard gives 403
// (Origin) and 401 (session) first. The account, the application and the mobile number come only
// from the session and the databases, never from the body.
//
// The edit facts (the window, the fields, the category pairs and maxEdits) are those of the
// version of the application (planner decision P11); versionDrive copies only the application
// window of the current version. The state of a version with no edit window or no field is
// 'none': no edit (P2).
//
// The order of the checks of the save (P14): the body (400), the drive (404), no application (404
// application_not_found) or only a draft (409 application_not_submitted), a key of changes that is
// not a form field (400), held or cancelled (409), the window (409), the count (409
// edit_limit_reached with maxEdits), the version (409 application_changed), then the plan of
// @prb/application (422 field_not_editable, draft_invalid, category_change_not_allowed, no_change;
// 409 document_needed with the checked files of the account), the token (422 verification_invalid:
// checked, not consumed), the rules (409 not_eligible), then the write. The save runs in 1 read
// committed transaction: the keys of the hold rule of R1-68 (lockHoldRuleOfAccount), then the lock
// of the row, then each check on the locked row. The update of the row, the edit record and 1 audit
// event application.edited with the old and the new values of the changed fields are in the
// transaction. The token (Redis) is consumed as the last step in the transaction, before its
// COMMIT: a refused edit or a failed write keeps the token; a token that is already used rolls the
// write back (422 verification_invalid); a failure of the COMMIT after the consume loses the token
// (a new OTP is necessary) and saves no edit, so no edit is saved without a consumed token. After
// the commit: 1 log line application_edited (account, drive, edit number, request); a coded
// refusal: 1 line application_edit_refused with the code. No line holds a value, a field ID of the
// body, a code or a token.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { CandidateAccount } from '@prb/accounts';
import {
  applicationColumnsOf,
  editedProfileValues,
  feeAfterEdit,
  formValuesOf,
  isApplicationComplete,
  isPaymentState,
  parseEditBody,
  planEdit,
  profileFormValues,
  type DraftView,
  type EditBody,
  type EditPlan,
  detailsSectionOf,
} from '@prb/application';
import { addAuditEvent, withAuditContext } from '@prb/audit';
import {
  DRIVE_CODE_PATTERN,
  editWindowStateOf,
  editsLeftOf,
  latestDayOf,
  type CategoryChange,
  type EditWindowFacts,
  type EditWindowState,
} from '@prb/drives';
import { RuleTextError, ruleText } from '@prb/eligibility';
import {
  NO_HOLD_CHANGE,
  holdCheckOfAccount,
  lockHoldRuleOfAccount,
  type HoldRuleResult,
} from '@prb/holds';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { LocalText, RuleConfig } from '@prb/rules';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { ApplicationDraftService, type Drive } from './application-draft.service.js';
import { editVerifyBodyOf, isEditOtpBody } from './application-edit.dto.js';
import {
  insertApplicationEdit,
  readApplication,
  readApplicationForEdit,
  updateEditedApplication,
  type ApplicationRow,
} from './application.store.js';
import { readCheckedFiles, type FileRow } from './file.store.js';
import type { DriveDb, DriveTrx } from './drive-connections.provider.js';
import { readDraft } from './draft.store.js';
import { parseSnapshot, snapshotFactsOf } from './snapshot.js';

/** The answer of EV and of a saved edit. */
export interface EditView {
  applicationNo: string;
  /** editCount + 1. */
  version: number;
  window: EditWindowState;
  held: boolean;
  /** The PRB admin cancelled the application (R1-68): no edit is possible. */
  cancelled: boolean;
  editsUsed: number;
  /** 0 when the window is 'none'. */
  editsLeft: number;
  opensAt?: string;
  closesAt?: string;
  maxEdits?: number;
  fields?: string[];
  categoryChanges?: CategoryChange[];
  /** The checked files of documents that the submitted application does not need (R1-85): the
   *  candidate uploaded them in the edit window, and no save uses them yet. No key, no link. */
  uploads: EditUpload[];
  /** R1-153: the texts of the rules that do not apply to the current values. A refused change can
   *  name one of them. Only for a drive with document details. */
  ruleTexts?: RuleText[];
  /** The view of the submitted application (the current values). */
  view: DraftView;
}

export interface RuleText {
  ruleId: string;
  text: LocalText;
}

export interface EditUpload {
  /** `document.<id>`. */
  slot: string;
  sizeBytes: number;
  contentType: string;
  /** ISO. */
  checkedAt: string;
}

// P16 (owner answer Q5 (b) of 2026-12-18): 2 OTPs, 1 by SMS to the mobile number and 1 by e-mail
// to the e-mail address of the account of the session. EO sends both codes; EOV verifies the code
// of 1 channel; a save needs the verification token of each channel ("the token" of the file
// comment is these 2 tokens): both are checked, then both are consumed as the last step. 1 right
// token of 2 is not enough (legacy §5.5). An account with no e-mail address (an empty value, as a
// legacy account; the edit notice of P19 skips its e-mail) cannot get the e-mail code: each of the
// 3 routes gives 409 email_required before any OTP call.
const PURPOSE = 'application_edit';
const CHANNELS = ['sms', 'email'] as const;
const ACTION = 'application.edited';

type EditChannel = (typeof CHANNELS)[number];

/** The recipient of a channel: the value of the account, never a key of a body. */
function recipientOf(account: CandidateAccount, channel: EditChannel): string {
  return channel === 'sms' ? account.mobile : account.email;
}

/** 409 email_required for an account with no e-mail address (P16). */
function checkEmail(account: CandidateAccount): void {
  if (account.email === '') throw new CodedHttpException(409, 'email_required');
}

// dayLimit: the limit of the day of the codes; the portal then names the helpdesk (R1-122).
function tooMany(retryAfterSeconds: number, dayLimit = false): CodedHttpException {
  const code = dayLimit ? 'daily_limit_reached' : 'too_many_requests';
  return new CodedHttpException(429, code, { retryAfterSeconds });
}

// The reason of a rejected promise as an Error.
function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error('unexpected_rejection');
}

/** The account of a request, once the session is read. */
interface Seen {
  accountId: string | null;
}

/** The result of the transaction of a save. */
interface Saved {
  editNo: number;
  hold: HoldRuleResult;
}

@Injectable()
export class ApplicationEditService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** GET edit: the edit facts of the application and its view. Refuses only when no application
   *  is submitted; the other states are in the view. */
  view(req: Request, driveCode: string): Promise<EditView> {
    return this.logged(req, driveCode, async (seen) => {
      const { current, db, account } = await this.contextOf(req, driveCode, seen);
      const row = await this.submittedRow(db, account.id);
      const drive = await this.driveOf(req, current, row);
      return this.viewOf(req, { current, db, account, row, drive });
    });
  }

  /** POST edit/otp: 1 OTP by SMS to the mobile number and 1 OTP by e-mail to the e-mail address
   *  of the account (P16). The SMS goes first; when the e-mail is limited, the answer is 429 with
   *  the wait after which both channels can send again. */
  requestOtp(
    req: Request,
    driveCode: string,
    body: unknown,
  ): Promise<{ expiresInSeconds: number; resendAfterSeconds: number }> {
    if (!isEditOtpBody(body)) throw new BadRequestException();
    return this.logged(req, driveCode, async (seen) => {
      const { current, db, account } = await this.contextOf(req, driveCode, seen);
      const row = await this.submittedRow(db, account.id);
      const drive = await this.driveOf(req, current, row);
      this.checkState(row, drive, this.runtime.now());
      checkEmail(account);
      const ip = clientIpOf(req);
      const sent = { expiresInSeconds: Number.POSITIVE_INFINITY, resendAfterSeconds: 0 };
      // In order: the SMS, then the e-mail. A limited channel stops the request; the wait is also
      // at least the resend time of a code that went out (the next EO sends both codes again).
      for (const channel of CHANNELS) {
        const result = await this.runtime.otp.requestOtp({
          purpose: PURPOSE,
          channel,
          recipient: recipientOf(account, channel),
          ip,
        });
        if (result.status === 'limited') {
          throw tooMany(
            Math.max(result.retryAfterSeconds, sent.resendAfterSeconds),
            result.dayLimit,
          );
        }
        sent.expiresInSeconds = Math.min(sent.expiresInSeconds, result.expiresInSeconds);
        sent.resendAfterSeconds = Math.max(sent.resendAfterSeconds, result.resendAfterSeconds);
      }
      return sent;
    });
  }

  /** POST edit/otp/verify: the verification token of the code of 1 channel. */
  verifyOtp(
    req: Request,
    driveCode: string,
    body: unknown,
  ): Promise<{ verificationToken: string }> {
    const input = editVerifyBodyOf(body);
    if (input === null) throw new BadRequestException();
    return this.logged(req, driveCode, async (seen) => {
      const { current, db, account } = await this.contextOf(req, driveCode, seen);
      const row = await this.submittedRow(db, account.id);
      const drive = await this.driveOf(req, current, row);
      this.checkState(row, drive, this.runtime.now());
      checkEmail(account);
      const result = await this.runtime.otp.verifyOtp({
        purpose: PURPOSE,
        channel: input.channel,
        recipient: recipientOf(account, input.channel),
        code: input.code,
        ip: clientIpOf(req),
      });
      if ('status' in result) throw tooMany(result.retryAfterSeconds);
      if (!result.verified) throw new CodedHttpException(422, 'otp_invalid');
      return { verificationToken: result.verificationToken };
    });
  }

  /** POST edit: the save of an edit. 200 with the new view. */
  save(req: Request, driveCode: string, body: unknown): Promise<EditView> {
    const parsed = parseEditBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.logged(req, driveCode, async (seen) => {
      const { current, db, account } = await this.contextOf(req, driveCode, seen);
      // A request with no application row gives its refusal before the transaction.
      await this.submittedRow(db, account.id);
      const audit = auditContextOf(req, { action: ACTION, objectType: 'application' });
      const saved = await withAuditContext(
        db,
        audit,
        (trx) => this.write(trx, { req, current, account, parsed }),
        { isolationLevel: 'read committed' },
      );
      // After the commit: 1 line with fixed keys; no value, no field ID of the body, no token.
      this.logger.info(
        {
          event: 'application_edited',
          accountId: account.id,
          driveCode,
          editNo: saved.editNo,
          requestId: requestIdOf(req),
        },
        'application edited',
      );
      for (const held of saved.hold.held) {
        this.logger.info(
          {
            event: 'application_held',
            driveCode,
            holdId: held.holdId,
            trigger: held.trigger,
            requestId: requestIdOf(req),
          },
          'application held',
        );
      }
      const row = await this.submittedRow(db, account.id);
      const drive = await this.driveOf(req, current, row);
      return this.viewOf(req, { current, db, account, row, drive });
    });
  }

  // The checks and the writes of the transaction of a save, in the order of the file comment.
  private async write(
    trx: DriveTrx,
    input: { req: Request; current: Drive; account: CandidateAccount; parsed: EditBody },
  ): Promise<Saved> {
    const { req, account, parsed } = input;
    await lockHoldRuleOfAccount(trx, { central: this.runtime.db, accountId: account.id });
    const row = await readApplicationForEdit(trx, account.id);
    if (row === undefined) throw new CodedHttpException(404, 'application_not_found');
    const now = this.runtime.now();
    const drive = await this.driveOf(req, input.current, row);
    const { rules } = drive;
    const fieldIds = new Set(rules.form.fields.map((field) => field.id));
    if (Object.keys(parsed.changes).some((key) => !fieldIds.has(key))) {
      throw new BadRequestException();
    }
    const editWindow = this.checkState(row, drive, now);
    if (parsed.version !== row.editCount + 1) {
      throw new CodedHttpException(409, 'application_changed');
    }
    // Owner review Q12: the checked files of the account, also those of the edit window (R1-85).
    const uploadedSlots = (await readCheckedFiles(trx, account.id)).map((file) => file.slot);
    const plan = planEdit({
      ...planValuesOf(row, rules, editWindow),
      changes: parsed.changes,
      uploadedSlots,
      day: latestDayOf(drive.facts, now),
    });
    if (!plan.ok && plan.code !== 'not_eligible') throw refusalOf(plan);
    // P16: the token of each channel; both are checked, none is consumed here.
    checkEmail(account);
    const tokens = CHANNELS.map(
      (channel) =>
        ({
          purpose: PURPOSE,
          channel,
          recipient: recipientOf(account, channel),
          token: channel === 'sms' ? parsed.smsToken : parsed.emailToken,
        }) as const,
    );
    const checked = await Promise.all(
      tokens.map((token) => this.runtime.otp.checkVerification(token)),
    );
    if (checked.includes(false)) throw new CodedHttpException(422, 'verification_invalid');
    if (!plan.ok) throw refusalOf(plan);
    if (!isPaymentState(row.paymentState)) throw new Error('the payment state is not readable');
    const columns = applicationColumnsOf(rules, plan.effective, plan.result.fee);
    // P17: the 1 place that decides the new fee (the R1-18 hook).
    const fee = feeAfterEdit({ fee: row.fee, paymentState: row.paymentState }, columns.fee);
    if (fee.kind === 'refused') throw new CodedHttpException(409, 'fee_change_not_supported');
    const paid =
      fee.kind === 'change'
        ? { fee: fee.fee, paymentState: fee.paymentState }
        : { fee: row.fee, paymentState: row.paymentState };
    const updated = await updateEditedApplication(trx, {
      id: row.id,
      expectedEditCount: row.editCount,
      columns,
      ...paid,
    });
    if (!updated) throw new CodedHttpException(409, 'application_changed');
    const editNo = row.editCount + 1;
    // R1-68: an application that becomes complete by the edit (a fee of 0) runs the hold rule as
    // the submit does.
    const hold =
      !isApplicationComplete(row.state, row.paymentState) &&
      isApplicationComplete(row.state, paid.paymentState)
        ? await holdCheckOfAccount(trx, {
            central: this.runtime.db,
            accountId: account.id,
            trigger: 'submit',
            now,
            requestId: requestIdOf(req),
          })
        : NO_HOLD_CHANGE;
    await insertApplicationEdit(trx, {
      applicationId: row.id,
      editNo,
      configVersion: row.configVersion,
      oldValues: plan.oldValues,
      newValues: plan.newValues,
      editedBy: account.id,
      editedAt: now,
    });
    await addAuditEvent(
      trx,
      auditContextOf(req, {
        action: ACTION,
        objectType: 'application',
        objectId: row.id,
        oldValue: plan.oldValues,
        newValue: { ...plan.newValues, editNo, version: editNo + 1 },
      }),
    );
    // Last, before the COMMIT of the transaction: the consume (Redis) is not in the transaction.
    // Both tokens are always consumed, also when 1 is no longer valid (as the contact change of
    // R1-06); then the first error is thrown. A used token throws and rolls the write back; a
    // failed COMMIT after the consume loses the tokens.
    const used = await Promise.allSettled(
      tokens.map((token) => this.runtime.otp.consumeVerification(token)),
    );
    for (const result of used) {
      if (result.status === 'rejected') throw toError(result.reason);
    }
    if (used.some((result) => result.status === 'fulfilled' && !result.value)) {
      throw new CodedHttpException(422, 'verification_invalid');
    }
    return { editNo, hold };
  }

  // The refusals of the state of the row (P12, P14): held, cancelled, no edit window, the window,
  // the count. The edit window of the version of the application.
  checkState(row: ApplicationRow, drive: Drive, now: Date): EditWindowFacts {
    if (row.state === 'held') throw new CodedHttpException(409, 'application_held');
    if (row.state === 'cancelled') throw new CodedHttpException(409, 'application_cancelled');
    const editWindow = drive.facts.editWindow;
    const state = editWindowStateOf(drive.facts, now);
    if (state === 'none' || editWindow === null) {
      throw new CodedHttpException(409, 'edit_not_available');
    }
    if (state === 'not_open') throw new CodedHttpException(409, 'edit_window_not_open');
    if (state === 'closed') throw new CodedHttpException(409, 'edit_window_closed');
    if (editsLeftOf(editWindow.maxEdits, row.editCount) === 0) {
      throw new CodedHttpException(409, 'edit_limit_reached', {
        details: { maxEdits: editWindow.maxEdits },
      });
    }
    return editWindow;
  }

  // The current drive, the drive database and the account of the session (also kept in `seen`
  // for the log line of a refusal).
  async contextOf(req: Request, driveCode: string, seen: Seen = { accountId: null }) {
    const current = await this.drafts.currentDrive(req, driveCode);
    const db = await this.drafts.driveDb(driveCode);
    const { account } = await sessionAccountOf(this.runtime, req);
    seen.accountId = account.id;
    return { current, db, account };
  }

  // Runs fn in the guard of the drive service. A coded refusal gives 1 log line
  // application_edit_refused with the code only.
  private logged<T>(req: Request, driveCode: string, fn: (seen: Seen) => Promise<T>): Promise<T> {
    return this.drafts.guarded(req, driveCode, async () => {
      const seen: Seen = { accountId: null };
      try {
        return await fn(seen);
      } catch (error) {
        if (error instanceof CodedHttpException) {
          this.logger.info(
            {
              event: 'application_edit_refused',
              accountId: seen.accountId,
              driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
              code: error.code,
              requestId: requestIdOf(req),
            },
            'application edit refused',
          );
        }
        throw error;
      }
    });
  }

  /** The drive at the version of the application. */
  driveOf(req: Request, current: Drive, row: ApplicationRow): Promise<Drive> {
    return this.drafts.versionDrive(req, current, row.configVersion);
  }

  // The submitted application of the account: else 409 application_not_submitted (a draft) or
  // 404 application_not_found.
  async submittedRow(db: DriveDb, accountId: string): Promise<ApplicationRow> {
    const row = await readApplication(db, accountId);
    if (row !== undefined) return row;
    const draft = await readDraft(db, accountId);
    if (draft !== undefined) throw new CodedHttpException(409, 'application_not_submitted');
    throw new CodedHttpException(404, 'application_not_found');
  }

  // The view of EV, of a saved edit and of a confirmed upload (R1-85).
  async viewOf(
    req: Request,
    input: {
      current: Drive;
      db: DriveDb;
      account: CandidateAccount;
      row: ApplicationRow;
      drive: Drive;
    },
  ): Promise<EditView> {
    const { current, db, account, row, drive } = input;
    const window = editWindowStateOf(drive.facts, this.runtime.now());
    const editWindow = drive.facts.editWindow;
    const draft = await readDraft(db, account.id);
    if (draft === undefined) throw new Error('the draft is not stored');
    const view = await this.drafts.submittedView(req, current, db, account, draft.version);
    const facts =
      window === 'none' || editWindow === null
        ? {}
        : {
            opensAt: editWindow.opensAt,
            closesAt: editWindow.closesAt,
            maxEdits: editWindow.maxEdits,
            fields: [...editWindow.fields],
            categoryChanges: editWindow.categoryChanges.map((pair) => ({
              from: pair.from,
              to: [...pair.to],
            })),
          };
    return {
      applicationNo: row.applicationNo,
      version: row.editCount + 1,
      window,
      held: row.state === 'held',
      cancelled: row.state === 'cancelled',
      editsUsed: row.editCount,
      editsLeft:
        window === 'none' || editWindow === null
          ? 0
          : editsLeftOf(editWindow.maxEdits, row.editCount),
      ...facts,
      uploads: uploadsOf(await readCheckedFiles(db, account.id), view),
      ...(detailsSectionOf(drive.rules) === null
        ? {}
        : { ruleTexts: otherRuleTextsOf(drive.rules, view) }),
      view,
    };
  }
}

// The texts of the rules that the view does not have: their `when` is false for the current values.
function otherRuleTextsOf(rules: RuleConfig, view: DraftView): RuleText[] {
  const shown = new Set(view.eligibility.rules.map((rule) => rule.ruleId));
  return rules.eligibility.rules.flatMap(({ id }) => {
    if (shown.has(id)) return [];
    try {
      return [{ ruleId: id, text: ruleText(rules, id) }];
    } catch (error) {
      // A rule with no text (for example an area rule): the page shows the general text.
      if (error instanceof RuleTextError) return [];
      throw error;
    }
  });
}

// The checked files of the documents that the current values do not need.
function uploadsOf(files: readonly FileRow[], view: DraftView): EditUpload[] {
  const open = new Set(view.documents.filter((row) => !row.needed).map((row) => row.slot));
  return files.flatMap(({ slot, sizeBytes, contentType, checkedAt }) =>
    checkedAt === null || !open.has(slot)
      ? []
      : [{ slot, sizeBytes, contentType, checkedAt: checkedAt.toISOString() }],
  );
}

/** The values of a plan (planEdit): the rules and the edit window of the version of the
 *  application, its stored values and the values of its profile snapshot. */
export function planValuesOf(row: ApplicationRow, rules: RuleConfig, editWindow: EditWindowFacts) {
  const stored = formValuesOf(rules, row.columns);
  const snapshot = parseSnapshot(row.profileSnapshot);
  const facts = snapshot === null ? null : snapshotFactsOf(snapshot);
  if (facts === null) throw new Error('the snapshot is not readable');
  const profile = editedProfileValues(profileFormValues(facts, rules), stored, editWindow.fields);
  return { rules, editWindow, stored, profile };
}

/** The answer of a refused plan. */
export function refusalOf(plan: Extract<EditPlan, { ok: false }>): Error {
  switch (plan.code) {
    case 'bad_request':
      return new BadRequestException();
    case 'field_not_editable':
      return new CodedHttpException(422, 'field_not_editable', { lists: { fields: plan.fields } });
    case 'draft_invalid':
      return new CodedHttpException(422, 'draft_invalid', { fields: plan.issues });
    case 'category_change_not_allowed':
      return new CodedHttpException(422, 'category_change_not_allowed');
    case 'no_change':
      return new CodedHttpException(422, 'no_change');
    case 'document_needed':
      return new CodedHttpException(409, 'document_needed', {
        lists: { documents: plan.documents },
      });
    case 'not_eligible':
      return new CodedHttpException(409, 'not_eligible', { lists: { rules: plan.rules } });
  }
}
