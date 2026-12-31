// The final submit of the application of the account of the session (R1-16 lead decisions L4 to
// L6, L9). The route is POST /candidate/v1/drives/:driveCode/application/submit; LoginGuard gives
// 403 (Origin) and 401 (session) first.
//
// The order of the checks (TC-R1-16-31): the body (400), the drive (404 drive_not_found), the
// draft (404 draft_not_found), a submitted draft (200 with the stored result, no write), the
// window (409 drive_not_open), the version (409 draft_changed), the profile (409
// profile_incomplete: the start rule, then the pending sections of rule D5, R1-61 P9), the
// checklist values that the preview showed (409 profile_changed: the digest of the body is not
// the digest of the values of the profile and the draft now; owner decision OQ6), the form
// sections (409 section_incomplete), the uploads (409 upload_incomplete), the 2 upload
// declarations of R1-60 (422 upload_declarations_missing: a declaration that is not stored or
// that has an old text version; owner decision 2026-12-15: R1-60 owns them), the rules of the
// version of the draft (409 not_eligible), the checklist (400 for an ID that is not a box; 422
// checklist_not_ticked), the declaration (422 declaration_not_ticked), the place (422
// place_required, place_too_long, place_invalid), the draft PDF (R1-153: 409
// draft_pdf_not_confirmed: the latest draft PDF of the candidate is not confirmed, or its digest is
// not the digest of the content that this submit stores).
//
// 1 transaction (withAudit, read committed): the key of the account in the drive (R1-152:
// lockAccountInDrive) comes first, then the read of the account and the profile, so a change of the
// name or the date of birth and a submit run one after the other. The lock of the draft row (select
// ... for update) comes before each check that reads the draft, so 2 submits, or a save and a submit, cannot both
// write. Then the number of the sequence of the drive, the insert of the application row (the
// R1-04 trigger writes the summary_outbox row), the mark of the draft, and 1 audit event
// application.submitted with the id of the new row. The form, the rules, the checklist and the
// declaration are those of the version of the draft (owner decision OQ3 (b), design §8.4): a new
// published version changes a draft only through the corrigendum re-check (R1-54). The window is
// the window of the current version (versionDrive). No value of the body goes into a form
// column: the columns come from the stored draft and the profile of the central database. The
// profile snapshot is the profile that the server reads in the submit.
//
// The payment state of the row is paymentStateOf of the fee of the engine (R1-69): 'not_required'
// for an online fee total of 0, else 'pending'. The audit event records it; no log line has it.
//
// After the commit the submit adds the job of the application PDF (R1-155). An add that fails does
// not stop the submit: the sweep of the worker adds the job.
//
// The log lines: application_submitted, application_submit_repeated, application_submit_refused
// (the code), and the lines of the common error path of the draft service. No line has a value
// of the form, of the profile, the place, a declaration or the checklist digest.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  applicationColumnsOf,
  applicationNumberOf,
  applicationPrefixOf,
  checklistDigestOf,
  checklistOf,
  declarationOf,
  draftPdfDigestOf,
  driveYearOf,
  effectiveValues,
  isApplicationComplete,
  parsePlace,
  parseSubmitBody,
  paymentStateOf,
  profileFormValues,
  sectionStates,
  storedDeclarationsOf,
  uploadSlotsOf,
  DECLARATION_IDS,
  type DraftDeclarations,
  type DraftPdfKind,
  type DraftPdfSource,
  type DraftValues,
  type DraftView,
  type SubmitBody,
} from '@prb/application';
import type { CandidateAccount } from '@prb/accounts';
import { errorFields, withAudit } from '@prb/audit';
import { latestDraftPdf } from '@prb/documents/draft';
import { DRIVE_CODE_PATTERN, latestDayOf } from '@prb/drives';
import { windowOf } from '@prb/eligibility';
import {
  NO_HOLD_CHANGE,
  holdCheckOfAccount,
  lockHoldRuleOfAccount,
  type HoldRuleResult,
} from '@prb/holds';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { educationLevelOf, profileOf } from '../drives/profile-input.js';
import { lockAccountInDrive } from './account-lock.js';
import {
  ApplicationDraftService,
  draftProfileOf,
  submitFactsOf,
  type Drive,
} from './application-draft.service.js';
import { ApplicationPdfQueueHolder } from './application-pdf-queue.provider.js';
import {
  insertApplication,
  nextApplicationSeq,
  type DeclarationRecord,
} from './application.store.js';
import { DeclarationTextsHolder } from './declaration-texts.provider.js';
import type { DriveTrx } from './drive-connections.provider.js';
import { lockDraft, markDraftSubmitted, readDraft, type DraftRow } from './draft.store.js';
import { readCheckedFiles } from './file.store.js';
import { DECLARATION_TEXT_VERSIONS } from './tokens.js';

// The draft was submitted before the lock: the transaction rolls back (no audit event) and the
// answer is the stored result.
class AlreadySubmitted extends Error {
  override readonly name = 'AlreadySubmitted';

  constructor(readonly draftVersion: number) {
    super('AlreadySubmitted');
  }
}

// The result of the transaction.
interface Submitted {
  /** The account as read after the lock. */
  account: CandidateAccount;
  applicationId: string;
  draftVersion: number;
  configVersion: number;
  audit: Record<string, unknown>;
  hold: HoldRuleResult;
}

type ProfileOfAccount = Awaited<ReturnType<typeof profileOf>>;

/** The content of a draft that passed the checks of `ready`. */
export interface ReadyDraft {
  drive: Drive;
  effective: DraftValues;
  result: ReturnType<typeof effectiveValues>['result'];
  items: ReturnType<typeof checklistOf>;
  declarations: DraftDeclarations;
  paymentState: ReturnType<typeof paymentStateOf>;
  /** The content of the draft PDF (R1-153). */
  sourceOf: (place: string, language: 'en' | 'bn') => DraftPdfSource;
}

// Each required slot has a checked file, else 409 upload_incomplete with the slots in order.
function checkUploads(
  drive: Drive,
  effective: DraftValues,
  files: readonly { slot: string }[],
): void {
  const checked = new Set(files.map((file) => file.slot));
  const slots = uploadSlotsOf(drive.facts, drive.rules, effective)
    .map((slot) => slot.slot)
    .filter((slot) => !checked.has(slot));
  if (slots.length > 0) {
    throw new CodedHttpException(409, 'upload_incomplete', { lists: { slots } });
  }
}

@Injectable()
export class ApplicationSubmitService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(DECLARATION_TEXT_VERSIONS) private readonly texts: DeclarationTextsHolder,
    @Inject(ApplicationPdfQueueHolder) private readonly pdfQueue: ApplicationPdfQueueHolder,
  ) {}

  /** POST submit: 200 with the submitted view. */
  submit(req: Request, driveCode: string, body: unknown): Promise<DraftView> {
    const parsed = parseSubmitBody(body);
    if (parsed === null) throw new BadRequestException();
    return this.drafts.guarded(req, driveCode, async () => {
      let accountId: string | null = null;
      try {
        const current = await this.drafts.currentDrive(req, driveCode);
        const db = await this.drafts.driveDb(driveCode);
        const { account } = await sessionAccountOf(this.runtime, req);
        accountId = account.id;
        const log = (event: string, fields: object = {}): void => {
          this.logger.info(
            { event, accountId: account.id, driveCode, ...fields, requestId: requestIdOf(req) },
            event.replaceAll('_', ' '),
          );
        };
        const seen = await readDraft(db, account.id);
        if (seen === undefined) throw new CodedHttpException(404, 'draft_not_found');
        if (seen.submittedAt !== null) {
          log('application_submit_repeated');
          return await this.drafts.submittedView(req, current, db, account, seen.version);
        }
        const audit = auditContextOf(req, {
          action: 'application.submitted',
          objectType: 'application',
          objectId: account.id,
        });
        let done: Submitted;
        try {
          done = await withAudit(
            db,
            audit,
            (trx) => this.write(trx, { req, current, parsed, accountId: account.id }),
            {
              isolationLevel: 'read committed',
              objectId: (result) => result.applicationId,
              newValue: (result) => result.audit,
            },
          );
        } catch (error) {
          if (!(error instanceof AlreadySubmitted)) throw error;
          log('application_submit_repeated');
          return await this.drafts.submittedView(req, current, db, account, error.draftVersion);
        }
        log('application_submitted', { configVersion: done.configVersion });
        for (const held of done.hold.held) {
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
        try {
          await this.pdfQueue.add({ driveCode, applicationId: done.applicationId });
        } catch (error) {
          this.logger.warn(
            {
              event: 'application_pdf_not_queued',
              driveCode,
              ...errorFields(error),
              requestId: requestIdOf(req),
            },
            'application pdf not queued',
          );
        }
        return await this.drafts.submittedView(req, current, db, done.account, done.draftVersion);
      } catch (error) {
        if (error instanceof CodedHttpException) {
          this.logger.info(
            {
              event: 'application_submit_refused',
              accountId,
              driveCode: DRIVE_CODE_PATTERN.test(driveCode) ? driveCode : null,
              code: error.code,
              requestId: requestIdOf(req),
            },
            'application submit refused',
          );
        }
        throw error;
      }
    });
  }

  // The checks and the writes of the transaction, in the order of the file comment.
  private async write(
    trx: DriveTrx,
    input: {
      req: Request;
      current: Drive;
      parsed: SubmitBody;
      accountId: string;
    },
  ): Promise<Submitted> {
    const { req, parsed, accountId } = input;
    // R1-152: the key of the account is first, then the read of the account and the profile. A change
    // of the name or the date of birth that is in work ends before the read, and a later one waits
    // for this transaction and finds the application.
    await lockAccountInDrive(trx, accountId);
    const { account } = await sessionAccountOf(this.runtime, req);
    const profile = await profileOf(this.runtime.db, account);
    const row = await lockDraft(trx, accountId);
    if (row === undefined) throw new CodedHttpException(404, 'draft_not_found');
    if (row.submittedAt !== null) throw new AlreadySubmitted(row.version);
    // R1-68 lead review N1: the time of the submit (submitted_at and the window check) after the
    // keys of the hold rule, so "first" follows the commit order of linked submits.
    await lockHoldRuleOfAccount(trx, { central: this.runtime.db, accountId });
    const now = this.runtime.now();
    const ready = await this.ready(trx, {
      req,
      current: input.current,
      profile,
      draft: row,
      version: parsed.version,
      checklistDigest: parsed.checklistDigest,
      now,
    });
    const { drive, effective, result, items, declarations, paymentState } = ready;
    const { rules } = drive;
    const checklist = this.checkedList(
      items.map((item) => item.id),
      parsed,
    );
    if (!parsed.declaration) throw new CodedHttpException(422, 'declaration_not_ticked');
    const place = parsePlace(parsed.place);
    if (!place.ok) throw new CodedHttpException(422, place.code);
    // R1-153: before the number, so a refusal uses no number of the sequence.
    const draftPdf = await this.confirmedDraftPdf(
      trx,
      accountId,
      ready.sourceOf(place.place, parsed.language),
    );
    const seq = await nextApplicationSeq(trx);
    const applicationNo = applicationNumberOf(
      applicationPrefixOf(drive.code),
      driveYearOf(drive.facts),
      seq,
    );
    const declarationView = declarationOf(drive.facts, rules);
    const declaration: DeclarationRecord = {
      source: declarationView.source,
      set: declarationView.set,
      itemIds: declarationView.items.map((item) => item.id),
      language: parsed.language,
      tickedAt: now.toISOString(),
    };
    const { snapshot } = profile;
    const applicationId = await insertApplication(trx, {
      applicationNo,
      candidateId: accountId,
      name: snapshot.personal.name,
      columns: applicationColumnsOf(rules, effective, result.fee),
      educationLevel: educationLevelOf(snapshot),
      district: snapshot.address?.permanent.district?.code ?? null,
      configVersion: drive.version,
      rulesVersion: drive.rulesVersion,
      profileSnapshot: snapshot,
      place: place.place,
      declaration,
      checklist,
      declarations,
      paymentState,
      now,
    });
    const marked = await markDraftSubmitted(trx, {
      candidateId: accountId,
      applicationId,
      configVersion: drive.version,
      rulesVersion: drive.rulesVersion,
      now,
    });
    if (!marked) throw new Error('the draft is not locked');
    // R1-68: the first complete application of the linked accounts stays valid (design §7).
    const hold = isApplicationComplete('submitted', paymentState)
      ? await holdCheckOfAccount(trx, {
          central: this.runtime.db,
          accountId,
          trigger: 'submit',
          now,
          requestId: requestIdOf(req),
        })
      : NO_HOLD_CHANGE;
    return {
      account,
      hold,
      applicationId,
      draftVersion: row.version,
      configVersion: drive.version,
      audit: {
        applicationNo,
        paymentState,
        configVersion: drive.version,
        rulesVersion: drive.rulesVersion,
        place: place.place,
        checklist,
        declaration,
        declarations,
        ...(draftPdf === null ? {} : { draftPdf }),
      },
    };
  }

  /**
   * The checks of the content of a draft, from the window to the rules, in the order of the file
   * comment: for the submit and for the draft PDF (R1-153). The caller holds the lock of the draft.
   * `checklistDigest`: only the submit has it.
   */
  async ready(
    trx: DriveTrx,
    input: {
      req: Request;
      current: Drive;
      profile: ProfileOfAccount;
      draft: DraftRow;
      version: number;
      checklistDigest?: string;
      now: Date;
    },
  ): Promise<ReadyDraft> {
    const { profile, draft: row, now } = input;
    // The drive at the version of the draft, with the window of the current version.
    const drive = await this.drafts.versionDrive(input.req, input.current, row.configVersion);
    if (windowOf(drive.facts, now) !== 'open') {
      throw new CodedHttpException(409, 'drive_not_open');
    }
    if (input.version !== row.version) throw new CodedHttpException(409, 'draft_changed');
    // Rule D5 (R1-61 P9): a profile section that the final submit needs (the marital status,
    // marks or a grade) gives the same refusal as an incomplete profile, in 1 answer.
    const facts = submitFactsOf(profile.input);
    const { rules } = drive;
    const formProfile = profileFormValues(facts, rules);
    const { effective, result } = effectiveValues(
      rules,
      row.fieldValues,
      formProfile,
      // R1-153: no issue date after the day of the submit in India.
      latestDayOf(drive.facts, now),
    );
    const draftProfile = draftProfileOf(profile.snapshot);
    // The boxes and the values that the preview shows now (the same function as the portal).
    const items = checklistOf({
      previewChecklist: drive.facts.previewChecklist,
      rules,
      visibleFields: result.visibleFields,
      community: profile.snapshot.personal.community,
    });
    if (input.checklistDigest !== undefined) {
      const digest = checklistDigestOf({
        checklist: items,
        values: effective,
        applicant: { name: profile.snapshot.personal.name },
        profile: draftProfile,
      });
      if (digest !== input.checklistDigest) throw new CodedHttpException(409, 'profile_changed');
    }
    const states = sectionStates(rules, row.savedSections, row.fieldValues, formProfile, result);
    const sections = states.filter((state) => state.state !== 'complete').map((state) => state.id);
    if (sections.length > 0) {
      throw new CodedHttpException(409, 'section_incomplete', { lists: { sections } });
    }
    const files = (await readCheckedFiles(trx, row.candidateId)).filter(
      (file) => file.checkedAt !== null,
    );
    checkUploads(drive, effective, files);
    const declarations = this.currentDeclarations(row.declarations);
    if (result.overall !== 'eligible') {
      throw new CodedHttpException(409, 'not_eligible', {
        lists: { rules: [...result.failedRules, ...result.unknownRules] },
      });
    }
    // R1-69 P7: a bad amount throws here, before a number of the sequence.
    const paymentState = paymentStateOf(result.fee);
    return {
      drive,
      effective,
      result,
      items,
      declarations,
      paymentState,
      sourceOf: (place, language) => ({
        format: 1,
        configVersion: drive.version,
        columns: applicationColumnsOf(rules, effective, result.fee),
        profile: draftProfile,
        place,
        language,
        declarations,
        paymentState,
        files: files.map((file) => ({ slot: file.slot, sha256: file.sha256 })),
      }),
    };
  }

  // R1-153: the confirmed draft PDF of exactly this content, for the audit event. null: DRAFT_PDF is
  // off.
  private async confirmedDraftPdf(
    trx: DriveTrx,
    accountId: string,
    source: DraftPdfSource,
  ): Promise<{ id: string; kind: DraftPdfKind } | null> {
    if (this.runtime.config.draftPdf === 'off') return null;
    const row = await latestDraftPdf(trx, accountId);
    if (row?.confirmedKind == null || row.sourceDigest !== draftPdfDigestOf(source)) {
      throw new CodedHttpException(409, 'draft_pdf_not_confirmed');
    }
    return { id: row.publicId, kind: row.confirmedKind };
  }

  // The 2 upload declarations of the draft (R1-60), each at the current text version; else 422
  // upload_declarations_missing with the IDs in order. A copy for the application row.
  private currentDeclarations(stored: unknown): DraftDeclarations {
    const declarations = storedDeclarationsOf(stored);
    const texts = this.texts.get();
    const missing = DECLARATION_IDS.filter(
      (id) => declarations[id]?.textVersion !== texts[id].textVersion,
    );
    if (missing.length > 0) {
      throw new CodedHttpException(422, 'upload_declarations_missing', {
        lists: { declarations: missing },
      });
    }
    return declarations;
  }

  // The boxes of the checklist: an ID of the body that is not a box gives 400 (planner decision
  // P11); a box that is not ticked gives 422 checklist_not_ticked with the boxes in order.
  private checkedList(items: readonly string[], parsed: SubmitBody): string[] {
    if (parsed.checklist.some((id) => !items.includes(id))) throw new BadRequestException();
    const missing = items.filter((id) => !parsed.checklist.includes(id));
    if (missing.length > 0) {
      throw new CodedHttpException(422, 'checklist_not_ticked', { lists: { items: missing } });
    }
    return [...items];
  }
}
