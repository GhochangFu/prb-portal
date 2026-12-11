// The application page /drives/<code>/apply (R1-14, ux §5.2). The page only reads (lead decision
// L11): it reads the draft, and with no draft the drive list item. A draft of an open drive shows
// the form of its current section, or the upload step (R1-15), and the eligibility check; after
// the last date the stored answers and the checked files show with no control.
import type { DraftView } from '@prb/application/form';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { EligibilityList, Notice, formatDateTime, t, type Lang } from '@prb/ui';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadDraft, loadDrives } from '../../lib/candidate-api.server';
import { UPLOADS_STEP, applyLogInHref } from '../../lib/drive-paths';
import { ApplyFrame, currentSectionOf } from './ApplyFrame';
import { ApplyLive } from './ApplyLive';
import { DocumentTitle } from './DocumentTitle';
import { rowsOf } from '../drives/rows';
import { ruleRowText } from './messages';
import { ReadOnlyAnswers } from './ReadOnlyAnswers';
import { SectionForm } from './SectionForm';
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
    return <StartPanel lang={lang} item={item} />;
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
  return <ApplyScreen lang={lang} view={loaded.value} sectionParam={sectionParam} />;
}

export function ApplyScreen({
  lang,
  view,
  sectionParam,
}: {
  lang: Lang;
  view: DraftView;
  sectionParam: string | undefined;
}): ReactElement {
  const current = currentSectionOf(view, sectionParam);
  const section = view.form.sections.find((item) => item.id === current);
  const title =
    current === UPLOADS_STEP ? t(lang, 'upload.stepTitle') : (section?.title[lang] ?? '');
  if (view.window !== 'open') {
    return (
      <ApplyFrame lang={lang} view={view} current={current}>
        <DocumentTitle parts={[title, view.names[lang]]} />
        <Notice tone="info">
          {view.window === 'upcoming'
            ? t(lang, 'apply.notOpen')
            : t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) })}
        </Notice>
        <ReadOnlyAnswers
          lang={lang}
          view={view}
          sections={view.form.sections.map((item) => item.id)}
        />
        <ReadOnlyFiles lang={lang} view={view} />
      </ApplyFrame>
    );
  }
  const allSaved = view.sections.every((item) => item.state === 'complete');
  const rules = view.eligibility.rules;
  const rows = rowsOf(rules, lang).map((row, index) => {
    const rule = rules[index];
    return rule === undefined ? row : { ...row, rule: ruleRowText(lang, rule) };
  });
  return (
    <ApplyFrame lang={lang} view={view} current={current}>
      <ApplyLive>
        {allSaved ? <Notice tone="success">{t(lang, 'apply.allSaved')}</Notice> : null}
        {current === UPLOADS_STEP ? (
          <UploadStep key={current} lang={lang} view={view} />
        ) : (
          <SectionForm key={current} lang={lang} view={view} sectionId={current} />
        )}
      </ApplyLive>
      {rows.length === 0 ? null : (
        <section className="rb-panel" aria-labelledby="rb-apply-eligibility">
          <div className="rb-panel-head">
            <h2 id="rb-apply-eligibility">{t(lang, 'apply.eligibility.title')}</h2>
          </div>
          <div className="rb-panel-body">
            <EligibilityList lang={lang} rows={rows} />
          </div>
        </section>
      )}
    </ApplyFrame>
  );
}
