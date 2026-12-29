// The application page /drives/<code>/apply (R1-14, ux §5.2). The page only reads (lead decision
// L11): it reads the draft, and with no draft the drive list item. A draft of an open drive shows
// the form of its current section, or the upload step (R1-15), and the eligibility check; after
// the last date the stored answers and the checked files show with no control.
import { checklistDigestOf, type DraftView } from '@prb/application/form';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { Notice, formatDateTime, t, type Lang } from '@prb/ui';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import {
  SESSION_COOKIE,
  loadApplicationEdit,
  loadDraft,
  loadDrives,
} from '../../lib/candidate-api.server';
import { EDIT_STEP, PREVIEW_STEP, UPLOADS_STEP, applyLogInHref } from '../../lib/drive-paths';
import { loadGuide } from '../../lib/guides.server';
import { ApplyFrame, currentSectionOf } from './ApplyFrame';
import { ApplyLive } from './ApplyLive';
import { ClosedNotice } from './ClosedNotice';
import { DocumentTitle } from './DocumentTitle';
import { EditScreen } from './edit/EditScreen';
import { rowsOf } from '../drives/rows';
import { ruleText } from '../home/texts';
import { ruleRowText } from './messages';
import { PreviewStep } from './preview/PreviewStep';
import { SubmittedScreen } from './preview/SubmittedScreen';
import { ReadOnlyAnswers } from './ReadOnlyAnswers';
import { SectionForm } from './SectionForm';
import { stepPositionOf } from './steps';
import { ProfileNeededPanel, StartPanel, UnavailablePanel } from './StartPanel';
import { ReadOnlyFiles } from './upload/ReadOnlyFiles';
import { UploadStep } from './upload/UploadStep';

/** The page. No session: redirect(applyLogInHref). drive_not_found: notFound(). */
export async function applyPage(
  lang: Lang,
  driveCode: string,
  sectionParam: string | undefined,
): Promise<ReactElement> {
  // A text that is not a drive code is not sent to the API.
  if (!DRIVE_CODE_PATTERN.test(driveCode)) notFound();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const loaded = await loadDraft(token, driveCode);
  if (loaded.status === 'unauthorized') redirect(applyLogInHref(driveCode, lang));
  if (loaded.status === 'drive_not_found') notFound();
  if (loaded.status === 'unavailable') return <UnavailablePanel lang={lang} />;
  if (loaded.status === 'draft_not_found') {
    const drives = await loadDrives(token);
    if (drives.status !== 'ok') redirect(applyLogInHref(driveCode, lang));
    const item = drives.value.drives.find((drive) => drive.driveCode === driveCode);
    return (
      <StartPanel
        lang={lang}
        item={item}
        hasGuide={item !== undefined && (await loadGuide(driveCode)) !== null}
      />
    );
  }
  if (loaded.status === 'profile_incomplete') {
    // The draft needs a value of the profile: the page asks to complete the profile (item gate).
    const drives = await loadDrives(token);
    const item =
      drives.status === 'ok'
        ? drives.value.drives.find((drive) => drive.driveCode === driveCode)
        : undefined;
    return <ProfileNeededPanel lang={lang} item={item} missingSections={loaded.missingSections} />;
  }
  // R1-150: only the IDs of the steps go to the page.
  const guide = await loadGuide(driveCode);
  const guideSteps = guide === null ? null : guide.steps.map((step) => step.id);
  if (loaded.value.state === 'submitted' && sectionParam === EDIT_STEP) {
    // R1-22: the edit of a submitted application. An application that the API does not edit
    // (none, or not submitted) shows the page of the submitted application.
    const edit = await loadApplicationEdit(token, driveCode);
    if (edit.status === 'unauthorized') redirect(applyLogInHref(driveCode, lang));
    if (edit.status === 'drive_not_found') notFound();
    if (edit.status === 'unavailable') return <UnavailablePanel lang={lang} />;
    if (edit.status === 'ok') {
      return <EditScreen lang={lang} edit={edit.value} guideSteps={guideSteps} />;
    }
  }
  return (
    <ApplyScreen
      lang={lang}
      view={loaded.value}
      sectionParam={sectionParam}
      guideSteps={guideSteps}
    />
  );
}

export function ApplyScreen({
  lang,
  view,
  sectionParam,
  guideSteps,
}: {
  lang: Lang;
  view: DraftView;
  sectionParam: string | undefined;
  /** The step IDs of the guide of the drive (R1-150). */
  guideSteps?: readonly string[] | null | undefined;
}): ReactElement {
  // A submitted application: the same page for each URL (R1-16 planner decision P13).
  if (view.state === 'submitted') {
    return <SubmittedScreen lang={lang} view={view} guideSteps={guideSteps} />;
  }
  const current = currentSectionOf(view, sectionParam);
  const section = view.form.sections.find((item) => item.id === current);
  const title =
    current === UPLOADS_STEP
      ? t(lang, 'upload.stepTitle')
      : current === PREVIEW_STEP
        ? t(lang, 'apply.step.preview')
        : (section?.title[lang] ?? '');
  if (view.window !== 'open') {
    return (
      <ApplyFrame
        lang={lang}
        view={view}
        current={current}
        eligibility={[]}
        guideSteps={guideSteps}
      >
        {/* The live region stays: after a refusal drive_not_open the notice takes the focus. */}
        <ApplyLive>
          <DocumentTitle parts={[title, view.names[lang]]} />
          <ClosedNotice
            text={
              view.window === 'upcoming'
                ? t(lang, 'apply.notOpen')
                : t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) })
            }
          />
          <ReadOnlyAnswers
            lang={lang}
            view={view}
            sections={view.form.sections.map((item) => item.id)}
          />
          <ReadOnlyFiles lang={lang} view={view} />
        </ApplyLive>
      </ApplyFrame>
    );
  }
  const position = stepPositionOf(view, current);
  const rules = view.eligibility.rules;
  const rows = rowsOf(rules, lang).map((row, index) => {
    const rule = rules[index];
    return rule === undefined ? row : { ...row, rule: ruleText(ruleRowText(lang, rule)) };
  });
  return (
    <ApplyFrame
      lang={lang}
      view={view}
      current={current}
      eligibility={rows}
      guideSteps={guideSteps}
    >
      <ApplyLive>
        {/* R1-147, message 4: the draft uses the profile of today. */}
        {view.profileChanged === true ? (
          <div className="rb-apply-changed">
            <Notice tone="warning">{t(lang, 'apply.profileChanged')}</Notice>
          </div>
        ) : null}
        {current === PREVIEW_STEP ? (
          <PreviewStep
            // A new version or new values of the boxes (profile_changed) mount the preview again:
            // no box stays ticked.
            key={`preview:${String(view.version)}:${checklistDigestOf(view)}`}
            lang={lang}
            view={view}
            step={position.step}
            total={position.total}
          />
        ) : current === UPLOADS_STEP ? (
          <UploadStep
            key={current}
            lang={lang}
            view={view}
            step={position.step}
            total={position.total}
          />
        ) : (
          <SectionForm
            key={current}
            lang={lang}
            view={view}
            sectionId={current}
            step={position.step}
            total={position.total}
          />
        )}
      </ApplyLive>
    </ApplyFrame>
  );
}
