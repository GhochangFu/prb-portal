// The application page /drives/<code>/apply (R1-14, ux §5.2). The page only reads (lead decision
// L11): it reads the draft, and with no draft the drive list item. A draft of an open drive shows
// its current section; after the last date the stored answers show as text.
import type { DraftView } from '@prb/application/form';
import { DRIVE_CODE_PATTERN } from '@prb/drives';
import { Button, Notice, PORTAL_ROUTES, formatDateTime, languageHref, t, type Lang } from '@prb/ui';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadDraft, loadDrives } from '../../lib/candidate-api.server';
import { applyLogInHref } from '../../lib/drive-paths';
import { ApplyFrame, currentSectionOf } from './ApplyFrame';
import { displayValue } from './display';
import { DocumentTitle } from './DocumentTitle';
import { ProfileValue } from './ProfileValue';
import { ReadOnlyAnswers } from './ReadOnlyAnswers';
import { StartPanel } from './StartPanel';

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
  if (loaded.status === 'draft_not_found') {
    const drives = await loadDrives(token);
    if (drives.status !== 'ok') redirect(applyLogInHref(driveCode, lang));
    const item = drives.value.drives.find((drive) => drive.driveCode === driveCode);
    return <StartPanel lang={lang} item={item} />;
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
  const title = section?.title[lang] ?? '';
  if (view.window !== 'open') {
    return (
      <ApplyFrame lang={lang} view={view} current={current}>
        <DocumentTitle parts={[title, view.names[lang]]} />
        <Notice tone="info">
          {t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) })}
        </Notice>
        <ReadOnlyAnswers
          lang={lang}
          view={view}
          sections={view.form.sections.map((item) => item.id)}
        />
      </ApplyFrame>
    );
  }
  const fromProfile = new Set(view.fromProfile);
  const visible = new Set(view.visibleFields);
  const fields = view.form.fields.filter(
    (field) => field.section === current && visible.has(field.id),
  );
  const profileFields = fields.filter((field) => fromProfile.has(field.id));
  const answers = fields.filter((field) => !fromProfile.has(field.id));
  return (
    <ApplyFrame lang={lang} view={view} current={current}>
      <DocumentTitle parts={[title, view.names[lang]]} />
      <section className="rb-panel" aria-labelledby="rb-apply-section">
        <div className="rb-panel-head">
          <h2 id="rb-apply-section">{title}</h2>
        </div>
        <div className="rb-panel-body">
          {profileFields.map((field) => (
            <ProfileValue key={field.id} lang={lang} field={field} view={view} />
          ))}
          {profileFields.length === 0 ? null : (
            <p>
              <Button variant="tertiary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
                {t(lang, 'apply.editProfile')}
              </Button>
            </p>
          )}
          <dl className="rb-kv">
            {answers.map((field) => (
              <div key={field.id}>
                <dt>{field.label[lang]}</dt>
                <dd>{displayValue(field, view.values[field.id], lang)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </ApplyFrame>
  );
}
