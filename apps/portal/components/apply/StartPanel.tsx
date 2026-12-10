// The page of a drive with no draft (R1-14 lead decision L11): the drive, the fee, the result of
// each eligibility rule against the profile, and the button that starts the draft. A drive that is
// not open, a candidate who cannot apply and a profile that is not complete get no button.
import type { DriveListItem, ProfileSection } from '@prb/eligibility';
import {
  Button,
  EligibilityList,
  Identifier,
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  formatDateTime,
  formatPaise,
  languageHref,
  t,
  type Lang,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { rowsOf } from '../drives/rows';
import { DocumentTitle } from './DocumentTitle';
import { ProfileIncompleteNotice } from './ProfileIncompleteNotice';
import { StartButton } from './StartButton';

export function StartPanel({
  lang,
  item,
}: {
  lang: Lang;
  /** The item of the drive in the drive list; undefined when the list does not have the drive. */
  item: DriveListItem | undefined;
}): ReactElement {
  const startTitle = t(lang, 'apply.start.title');
  if (item?.window !== 'open') {
    const title = item === undefined ? startTitle : item.names[lang];
    return (
      <>
        <DocumentTitle parts={[title]} />
        <PageHeader title={title} />
        <Notice tone="info">{t(lang, 'apply.notOpen')}</Notice>
      </>
    );
  }
  const name = item.names[lang];
  const { overall, missingSections, rules } = item.eligibility;
  const incomplete = overall === 'profile_incomplete';
  const profileHref = languageHref(PORTAL_ROUTES.profile, lang);
  // The number is in the mono font, so the text of the line is split at its placeholder.
  const [before = '', after = ''] = t(lang, 'drives.advertisementNo').split('{number}');
  return (
    <>
      <DocumentTitle parts={[startTitle, name]} />
      <PageHeader title={name} />
      <section className="rb-panel" aria-labelledby="rb-apply-start">
        <div className="rb-panel-head">
          <h2 id="rb-apply-start">{startTitle}</h2>
          <p>{t(lang, 'apply.start.lead')}</p>
        </div>
        <div className="rb-panel-body rb-stack">
          <p className="rb-card-meta">
            {before}
            <Identifier>{item.advertisementNo}</Identifier>
            {after}
          </p>
          <p>{t(lang, 'drives.lastDate', { date: formatDateTime(item.closesAt, lang) })}</p>
          {item.fee === null ? null : (
            <p>{t(lang, 'drives.fee', { amount: formatPaise(item.fee.onlinePaise, lang) })}</p>
          )}
          {incomplete ? (
            <ProfileIncompleteNotice lang={lang} missingSections={missingSections} />
          ) : (
            <EligibilityList lang={lang} rows={rowsOf(rules, lang)} />
          )}
          {overall === 'not_eligible' ? (
            <Notice tone="danger" title={t(lang, 'drives.cannotApply')}>
              <p>{t(lang, 'drives.cannotApplyHelp')}</p>
              <p>
                <Button variant="tertiary" href={profileHref}>
                  {t(lang, 'drives.editProfile')}
                </Button>
              </p>
            </Notice>
          ) : null}
          {item.canStart ? <StartButton lang={lang} driveCode={item.driveCode} /> : null}
        </div>
      </section>
    </>
  );
}

/**
 * A draft whose profile misses a value that the draft needs (item gate, 409 profile_incomplete of
 * the read): the drive name, the sections to complete and the link to the profile. No form.
 */
/** The drive database does not answer (503 drive_unavailable, R1-14 review nit 1): try again later. */
export function UnavailablePanel({ lang }: { lang: Lang }): ReactElement {
  const title = t(lang, 'apply.start.title');
  return (
    <>
      <DocumentTitle parts={[title]} />
      <PageHeader title={title} />
      <Notice tone="warning">{t(lang, 'apply.unavailable')}</Notice>
    </>
  );
}

export function ProfileNeededPanel({
  lang,
  item,
  missingSections,
}: {
  lang: Lang;
  item: DriveListItem | undefined;
  missingSections: readonly ProfileSection[];
}): ReactElement {
  const title = item === undefined ? t(lang, 'apply.start.title') : item.names[lang];
  return (
    <>
      <DocumentTitle parts={[title]} />
      <PageHeader title={title} />
      <ProfileIncompleteNotice lang={lang} missingSections={missingSections} />
    </>
  );
}
