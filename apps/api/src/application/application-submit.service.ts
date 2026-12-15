// The final submit of the application of the account of the session (R1-16 lead decisions L4 to
// L6, L9). The route is POST /candidate/v1/drives/:driveCode/application/submit; LoginGuard gives
// 403 (Origin) and 401 (session) first.
//
// The order of the checks (TC-R1-16-31): the body (400), the drive (404 drive_not_found), the
// draft (404 draft_not_found), a submitted draft (200 with the stored result, no write), the
// window (409 drive_not_open), the version (409 draft_changed), the profile (409
// profile_incomplete), the form sections (409 section_incomplete), the uploads (409
// upload_incomplete), the rules of the current published version (409 not_eligible), the
// checklist (400 for an ID that is not a box; 422 checklist_not_ticked), the declaration (422
// declaration_not_ticked), the place (422 place_required, place_too_long, place_invalid).
//
// 1 transaction (withAudit, read committed): the lock of the draft row (select ... for update)
// comes before each check that reads the draft, so 2 submits, or a save and a submit, cannot both
// write. Then the number of the sequence of the drive, the insert of the application row (the
// R1-04 trigger writes the summary_outbox row), the mark of the draft, and 1 audit event
// application.submitted with the id of the new row. No value of the body goes into a form
// column: the columns come from the stored draft and the profile of the central database. The
// profile snapshot is the profile that the server reads in the submit.
//
// The log lines: application_submitted, application_submit_repeated, application_submit_refused
// (the code), and the lines of the common error path of the draft service. No line has a value
// of the form, of the profile, the place or a declaration.
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  applicationColumnsOf,
  applicationNumberOf,
  applicationPrefixOf,
  checklistOf,
  declarationOf,
  effectiveValues,
  parsePlace,
  parseSubmitBody,
  profileFormValues,
  sectionStates,
  uploadSlotsOf,
  type DraftValues,
  type DraftView,
  type SubmitBody,
} from '@prb/application';
import { withAudit } from '@prb/audit';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import {
  REQUIRED_SECTIONS,
  missingSectionsOf,
  windowOf,
  type ProfileFacts,
} from '@prb/eligibility';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { sessionAccountOf } from '../account/request.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import { auditContextOf } from '../audit/request-audit.js';
import { educationLevelOf, profileOf } from '../drives/profile-input.js';
import { ApplicationDraftService, type Drive } from './application-draft.service.js';
import {
  insertApplication,
  nextApplicationSeq,
  type DeclarationRecord,
} from './application.store.js';
import type { DriveTrx } from './drive-connections.provider.js';
import { lockDraft, markDraftSubmitted, readDraft } from './draft.store.js';
import { readCheckedFiles } from './file.store.js';
import { storedUploadDeclarations } from './upload-declarations.js';

export type { DeclarationRecord } from './application.store.js';

// The draft was submitted before the lock: the transaction rolls back (no audit event) and the
// answer is the stored result.
class AlreadySubmitted extends Error {
  override readonly name = 'AlreadySubmitted';

  constructor(readonly draftVersion: number) {
    super('AlreadySubmitted');
  }
}

// 1 read of the profile: the eligibility input and the snapshot.
type Profile = Awaited<ReturnType<typeof profileOf>>;

// The profile of the submit: the required sections and the 4 values of the eligibility, else 409
// profile_incomplete with the missing sections (planner decision P12).
function submitFactsOf(profile: Profile): ProfileFacts {
  const { input } = profile;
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

// The result of the transaction.
interface Submitted {
  applicationId: string;
  draftVersion: number;
  audit: Record<string, unknown>;
}

@Injectable()
export class ApplicationSubmitService {
  constructor(
    @Inject(ApplicationDraftService) private readonly drafts: ApplicationDraftService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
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
          return await this.drafts.submittedView(req, current, db, account.id, seen.version);
        }
        const profile = await profileOf(this.runtime.db, account);
        const now = this.runtime.now();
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
            (trx) => this.write(trx, { current, parsed, accountId: account.id, profile, now }),
            {
              isolationLevel: 'read committed',
              objectId: (result) => result.applicationId,
              newValue: (result) => result.audit,
            },
          );
        } catch (error) {
          if (!(error instanceof AlreadySubmitted)) throw error;
          log('application_submit_repeated');
          return await this.drafts.submittedView(req, current, db, account.id, error.draftVersion);
        }
        log('application_submitted', { configVersion: current.version });
        return await this.drafts.submittedView(req, current, db, account.id, done.draftVersion);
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
      current: Drive;
      parsed: SubmitBody;
      accountId: string;
      profile: Profile;
      now: Date;
    },
  ): Promise<Submitted> {
    const { current, parsed, accountId, profile, now } = input;
    const row = await lockDraft(trx, accountId);
    if (row === undefined) throw new CodedHttpException(404, 'draft_not_found');
    if (row.submittedAt !== null) throw new AlreadySubmitted(row.version);
    if (windowOf(current.facts, now) !== 'open') {
      throw new CodedHttpException(409, 'drive_not_open');
    }
    if (parsed.version !== row.version) throw new CodedHttpException(409, 'draft_changed');
    const facts = submitFactsOf(profile);
    const { rules } = current;
    const formProfile = profileFormValues(facts, rules);
    const { effective, result } = effectiveValues(rules, row.fieldValues, formProfile);
    const states = sectionStates(rules, row.savedSections, row.fieldValues, formProfile, result);
    const sections = states.filter((state) => state.state !== 'complete').map((state) => state.id);
    if (sections.length > 0) {
      throw new CodedHttpException(409, 'section_incomplete', { lists: { sections } });
    }
    await this.checkUploads(trx, current, accountId, effective);
    if (result.overall !== 'eligible') {
      throw new CodedHttpException(409, 'not_eligible', {
        lists: { rules: [...result.failedRules, ...result.unknownRules] },
      });
    }
    const checklist = this.checkedList(current, parsed, result.visibleFields);
    if (!parsed.declaration) throw new CodedHttpException(422, 'declaration_not_ticked');
    const place = parsePlace(parsed.place);
    if (!place.ok) throw new CodedHttpException(422, place.code);
    const seq = await nextApplicationSeq(trx);
    const applicationNo = applicationNumberOf(applicationPrefixOf(current.code), seq);
    const declarationView = declarationOf(current.facts, rules);
    const declaration: DeclarationRecord = {
      source: declarationView.source,
      set: declarationView.set,
      itemIds: declarationView.items.map((item) => item.id),
      language: parsed.language,
      tickedAt: now.toISOString(),
    };
    const uploadDeclarations = storedUploadDeclarations(row.uploadDeclarations);
    const { snapshot } = profile;
    const applicationId = await insertApplication(trx, {
      applicationNo,
      candidateId: accountId,
      name: snapshot.personal.name,
      columns: applicationColumnsOf(rules, effective, result.fee),
      educationLevel: educationLevelOf(snapshot),
      district: snapshot.address?.permanent.district?.code ?? null,
      configVersion: current.version,
      rulesVersion: current.rulesVersion,
      profileSnapshot: snapshot,
      place: place.place,
      declaration,
      checklist,
      uploadDeclarations,
      now,
    });
    const marked = await markDraftSubmitted(trx, {
      candidateId: accountId,
      applicationId,
      configVersion: current.version,
      rulesVersion: current.rulesVersion,
      now,
    });
    if (!marked) throw new Error('the draft is not locked');
    return {
      applicationId,
      draftVersion: row.version,
      audit: {
        applicationNo,
        configVersion: current.version,
        rulesVersion: current.rulesVersion,
        place: place.place,
        checklist,
        declaration,
        ...(uploadDeclarations === null ? {} : { uploadDeclarations }),
      },
    };
  }

  // Each required slot has a checked file, else 409 upload_incomplete with the slots in order.
  private async checkUploads(
    trx: DriveTrx,
    current: Drive,
    accountId: string,
    effective: DraftValues,
  ): Promise<void> {
    const checked = new Set(
      (await readCheckedFiles(trx, accountId))
        .filter((file) => file.checkedAt !== null)
        .map((file) => file.slot),
    );
    const slots = uploadSlotsOf(current.facts, current.rules, effective)
      .map((slot) => slot.slot)
      .filter((slot) => !checked.has(slot));
    if (slots.length > 0) {
      throw new CodedHttpException(409, 'upload_incomplete', { lists: { slots } });
    }
  }

  // The boxes of the checklist: an ID of the body that is not a box gives 400 (planner decision
  // P11); a box that is not ticked gives 422 checklist_not_ticked with the boxes in order.
  private checkedList(current: Drive, parsed: SubmitBody, visibleFields: readonly string[]) {
    const items = checklistOf({
      previewChecklist: current.facts.previewChecklist,
      rules: current.rules,
      visibleFields,
    }).map((item) => item.id);
    if (parsed.checklist.some((id) => !items.includes(id))) throw new BadRequestException();
    const missing = items.filter((id) => !parsed.checklist.includes(id));
    if (missing.length > 0) {
      throw new CodedHttpException(422, 'checklist_not_ticked', { lists: { items: missing } });
    }
    return items;
  }
}
