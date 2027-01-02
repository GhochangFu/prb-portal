'use client';
// The upload step of the application page (R1-15; R1-60, revamp §6.2 item 4, §8): the R1-59 step
// card with "Step n of N" and the saved text in its head, the warning of the 3-month photo, the
// photo card, the signature card and the document table. The rules window opens from a card; its
// close enables the declaration of each tab that was shown (lead decision L5). A tick saves at once
// through the upload queue of the page (useDeclaration). "Save and continue" checks, in this order:
// the photo file, the photo declaration, the signature file, the signature declaration and each
// needed document. A missing file links to its field; a declaration that is not ticked links to
// its checkbox, or to "See the rules and samples" while the checkbox is disabled (a disabled
// checkbox cannot take the focus). No request goes out from "Save and continue"; with no problem,
// once each tick is stored, the page goes to the preview step (R1-16) and the live region reads
// upload.stepDone.
// R1-59 W6: the link of a file in the summary has the error that its field shows now.
import type { DeclarationId, DraftFile, DraftView } from '@prb/application/form';
import { ErrorSummary, Notice, StepCard, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { useDocumentTitle } from '../../account/useDocumentTitle';
import { PREVIEW_STEP, sectionHref, UPLOADS_STEP } from '../../../lib/drive-paths';
import { requestSettle, useSettleOnMount } from '../ApplyLive';
import { stepPositionOf } from '../steps';
import { brokenRulesOf, type BrokenRule, type ShownError } from '../useDraftSave';
import { useSavedShown } from '../useSavedShown';
import { tickedOf } from './declarations';
import { hasShownDetails, shownDetailsOf } from './details';
import { DetailsWarning } from './DetailsWarning';
import { DocumentTable } from './DocumentTable';
import {
  cardIdsOf,
  cardTitleOf,
  PictureCard,
  rulesSamplesOf,
  type PictureKind,
} from './PictureCard';
import { RulesWindow, type RulesTab } from './RulesWindow';
import { fieldIdOf } from './slot';
import { useDeclaration } from './useDeclaration';
import { useDetails } from './useDetails';
import { useEarlierDocuments } from './useEarlierDocuments';
import { useUploadQueue } from './useUpload';

/** The message with the rules that an answer of an earlier step breaks (R1-157). */
const RULES_ID = 'rb-upload-rules';

const KINDS: readonly PictureKind[] = ['photo', 'signature'];

interface StepError {
  field: string;
  /** The slot of a file: the link follows the error that its field shows now (W6). */
  slot: string | undefined;
  message: string;
}

/** The error of a detail in the summary: with the name of its document. */
function detailStepError(lang: Lang, view: DraftView, error: ShownError): StepError {
  const document = view.documents.find((item) => item.details?.includes(error.fieldId));
  return {
    field: error.field,
    slot: undefined,
    message: document === undefined ? error.message : `${document.label[lang]}: ${error.message}`,
  };
}

export function UploadStep({
  lang,
  view: serverView,
  step,
  total,
}: {
  lang: Lang;
  view: DraftView;
  /** The head shows "Step n of N"; the default is the place of the upload step in the view. */
  step?: number | undefined;
  total?: number | undefined;
}): ReactElement {
  // R1-172: the answer of a copy is the view of the page until the server gives the same version.
  const [answer, setAnswer] = useState<DraftView | undefined>(undefined);
  const view = answer !== undefined && answer.version > serverView.version ? answer : serverView;
  const [copies, setCopies] = useState<ReadonlyMap<string, number>>(() => new Map());
  const { queue: pageQueue, versionOf, setVersion } = useUploadQueue(view.version);
  const [errors, setErrors] = useState<readonly StepError[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  // The errors of the details (R1-153): each field shows its error, the summary names the document.
  const [detailErrors, setDetailErrors] = useState<readonly ShownError[]>([]);
  const onInvalid = useCallback(
    (found: ShownError[]) => {
      setDetailErrors(found);
      setErrors(found.map((error) => detailStepError(lang, view, error)));
    },
    [lang, view],
  );
  const details = useDetails({
    lang,
    view,
    form: formRef,
    queue: pageQueue,
    versionOf,
    setVersion,
    onInvalid,
    copies: [...copies.values()].reduce((sum, count) => sum + count, 0),
  });
  const queue = details.queue;
  const router = useRouter();
  const position = stepPositionOf(view, UPLOADS_STEP);
  // The slots that this page checked (the view of the server can come later).
  const [checked, setChecked] = useState<readonly string[]>([]);
  // The error that each field shows now (W6): the link of the field in the summary has it.
  const [current, setCurrent] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [complete, setComplete] = useState(false);
  // The declarations that the candidate can tick: the stored ones, and each tab of the rules
  // window that was shown before a close. The set only grows while the page is open.
  const [enabled, setEnabled] = useState<ReadonlySet<DeclarationId>>(
    () => new Set(KINDS.filter((kind) => tickedOf(view, kind))),
  );
  const [rules, setRules] = useState<RulesTab | undefined>(undefined);
  const declarations = {
    photo: useDeclaration({ lang, view, id: 'photo', queue, versionOf, setVersion }),
    signature: useDeclaration({ lang, view, id: 'signature', queue, versionOf, setVersion }),
  };
  const savedShown = useSavedShown(view.savedAt);
  const title = t(lang, 'upload.stepTitle');
  useDocumentTitle([title, view.names[lang]], errors.length > 0, lang);
  // A save of the last section comes here: the focus goes to the heading.
  useSettleOnMount();

  // The links of the error summary are the result of the last "Save and continue": an upload does
  // not change their count, because a change of the count gives the summary the focus (the user is
  // in a field). Only the message of a link follows its field (W6). The field of a checked slot
  // shows no error.
  const onChecked = useCallback((slot: string) => {
    setChecked((before) => (before.includes(slot) ? before : [...before, slot]));
  }, []);

  const earlierDocuments = useEarlierDocuments({
    lang,
    view,
    queue: details.queueIfSaved,
    versionOf,
    setVersion,
    onUsed: ({ slot, details: ids = [] }, next) => {
      setAnswer(next);
      setCopies((before) => new Map(before).set(slot, (before.get(slot) ?? 0) + 1));
      setDetailErrors((before) => before.filter(({ fieldId }) => !ids.includes(fieldId)));
      onChecked(slot);
    },
  });

  const onError = useCallback((slot: string, message: string | undefined) => {
    setCurrent((before) => {
      if (before.get(slot) === message) return before;
      const next = new Map(before);
      if (message === undefined) next.delete(slot);
      else next.set(slot, message);
      return next;
    });
  }, []);

  const onRulesClose = useCallback((viewed: readonly RulesTab[]) => {
    setRules(undefined);
    setEnabled((before) =>
      viewed.every((tab) => before.has(tab)) ? before : new Set([...before, ...viewed]),
    );
  }, []);

  const isChecked = (file: DraftFile | undefined): boolean =>
    file !== undefined && (file.state === 'checked' || checked.includes(file.slot));

  const pictureOf = (kind: PictureKind): DraftFile | undefined =>
    view.files.find((file) => file.slot === kind);

  const missingOf = (slot: string): string | undefined =>
    checked.includes(slot)
      ? undefined
      : errors.find((error) => error.field === fieldIdOf(slot))?.message;

  const problems = (wrong: readonly ShownError[]): StepError[] => {
    const found: StepError[] = [];
    for (const kind of KINDS) {
      const file = pictureOf(kind);
      const cardTitle = cardTitleOf(kind, lang);
      if (file !== undefined && !isChecked(file)) {
        found.push({
          field: fieldIdOf(file.slot),
          slot: file.slot,
          message: t(lang, 'upload.missing', { title: cardTitle }),
        });
      }
      if (!declarations[kind].ticked) {
        const ids = cardIdsOf(kind);
        found.push(
          enabled.has(kind)
            ? {
                field: ids.declaration,
                slot: undefined,
                message: t(lang, 'upload.declaration.tick', { title: cardTitle }),
              }
            : {
                field: ids.rules,
                slot: undefined,
                message: t(
                  lang,
                  kind === 'photo'
                    ? 'upload.declaration.openPhoto'
                    : 'upload.declaration.openSignature',
                ),
              },
        );
      }
    }
    for (const document of details.documents) {
      const file = view.files.find((item) => item.slot === document.slot);
      if (document.needed && file?.state !== 'checked' && !checked.includes(document.slot)) {
        found.push({
          field: fieldIdOf(document.slot),
          slot: document.slot,
          message: t(lang, 'upload.missing', { title: document.label[lang] }),
        });
      }
      const ids = shownDetailsOf(view, document, details.visible).map((field) => field.id);
      for (const error of wrong.filter(({ fieldId }) => ids.includes(fieldId))) {
        found.push(detailStepError(lang, view, error));
      }
    }
    return found;
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // The old errors go first, so the error summary mounts again and takes the focus.
    flushSync(() => {
      setErrors([]);
    });
    const wrong = details.check();
    setDetailErrors(wrong);
    const found = problems(wrong);
    if (found.length > 0) setErrors(found);
    // R1-157: the last check, after the save: each rule is met.
    const finish = (): void => {
      const broken = details.broken().map(ownWay);
      if (broken.length === 0) {
        setComplete(true);
        return;
      }
      setDetailErrors(broken);
      setErrors(broken.map((error) => detailStepError(lang, view, error)));
    };
    if (!details.active) {
      if (found.length === 0) finish();
      return;
    }
    // The good values of the details are saved, also when something is missing.
    void details.save().then((saved) => {
      if (saved && found.length === 0) finish();
    });
  };

  const detailIds = new Set(view.documents.flatMap((document) => document.details ?? []));
  // This page has no box for these: the summary links to the message at the top.
  const ownWay = (error: BrokenRule): ShownError =>
    detailIds.has(error.fieldId)
      ? error
      : {
          ...error,
          field: RULES_ID,
          message: t(lang, 'submit.error.rules', { rules: error.rule }),
        };
  const earlier = brokenRulesOf(lang, view)
    .filter(({ fieldId }) => !detailIds.has(fieldId))
    .map(ownWay);

  const tickError = declarations.photo.error ?? declarations.signature.error;
  // A tick that is still saving is not stored yet (item gate): the way to the preview waits for
  // its answer, and a failed tick stops it.
  const pending = declarations.photo.busy || declarations.signature.busy;
  const done = complete && !pending && tickError === undefined;
  useEffect(() => {
    if (!done) return;
    requestSettle(t(lang, 'upload.stepDone'));
    router.push(sectionHref(view.driveCode, PREVIEW_STEP, lang));
    router.refresh();
  }, [done, router, lang, view.driveCode]);
  useEffect(() => {
    if (tickError !== undefined) setComplete(false);
  }, [tickError]);
  return (
    <form
      id="rb-apply-form"
      ref={formRef}
      tabIndex={-1}
      method="post"
      noValidate
      onChange={details.active ? details.onChange : undefined}
      onSubmit={onSubmit}
    >
      <StepCard
        lang={lang}
        id="rb-apply-section"
        title={title}
        step={step ?? position.step}
        total={total ?? position.total}
        draftSavedAt={savedShown}
        busy={details.saving}
        onSaveDraft={
          details.active
            ? () => {
                void details.save();
              }
            : undefined
        }
      >
        {earlier.length === 0 ? null : (
          // R1-157: before the uploads: a rule that no detail of this page can change.
          <div className="rb-notice-wrap" id={RULES_ID} tabIndex={-1}>
            <Notice tone="danger">
              {earlier.map((error) => (
                <p key={error.message}>{error.message}</p>
              ))}
            </Notice>
          </div>
        )}
        {/* Not announced: the warning is not news. */}
        <Notice tone="danger">{t(lang, 'upload.warning.recentPhoto')}</Notice>
        {details.notice === undefined ? null : (
          <Notice
            key={details.notice}
            tone={details.notice === 'apply.changed' ? 'warning' : 'danger'}
            announce={details.notice !== 'apply.changed'}
          >
            {t(lang, details.notice)}
          </Notice>
        )}
        {tickError === undefined ? null : (
          <Notice key={tickError} tone="danger" announce>
            {tickError}
          </Notice>
        )}
        <ErrorSummary
          lang={lang}
          errors={errors.map((error) => ({
            field: error.field,
            message:
              error.slot === undefined ? error.message : (current.get(error.slot) ?? error.message),
          }))}
        />
        <div className="rb-uploads">
          {KINDS.map((kind) => {
            const file = pictureOf(kind);
            if (file === undefined) return null;
            const declaration = declarations[kind];
            return (
              <PictureCard
                key={kind}
                lang={lang}
                kind={kind}
                driveCode={view.driveCode}
                closesAt={view.closesAt}
                editLater={view.editWindow !== null}
                file={file}
                applicantName={view.applicantName}
                missing={missingOf(file.slot)}
                queue={queue}
                versionOf={versionOf}
                setVersion={setVersion}
                onChecked={onChecked}
                onError={onError}
                declaration={{
                  checked: declaration.ticked,
                  enabled: enabled.has(kind),
                  onChange: declaration.toggle,
                }}
                onOpenRules={() => {
                  setRules(kind);
                }}
              />
            );
          })}
          {hasShownDetails(view, details.visible) ? <DetailsWarning lang={lang} /> : null}
          <DocumentTable
            lang={lang}
            view={details.active ? { ...view, documents: details.documents } : view}
            editable
            details={
              details.active
                ? {
                    visible: details.visible,
                    errors: detailErrors,
                    epoch: details.epoch,
                    copies,
                  }
                : undefined
            }
            missingOf={missingOf}
            queue={queue}
            versionOf={versionOf}
            setVersion={setVersion}
            onChecked={onChecked}
            onError={onError}
            earlier={earlierDocuments}
          />
        </div>
        {rules === undefined ? null : (
          <RulesWindow
            lang={lang}
            initialTab={rules}
            applicantName={view.applicantName}
            samples={rulesSamplesOf(lang)}
            onClose={onRulesClose}
          />
        )}
      </StepCard>
    </form>
  );
}
