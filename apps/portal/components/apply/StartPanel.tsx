// The page of a drive with no draft (R1-14 lead decision L11; R1-59 layout A): the drive name with
// the strip (advertisement number, category of the drive for the candidate (R1-67), fee, last
// date), the result of each eligibility rule against the profile, and the button that starts the
// draft. A drive that is not open, a candidate who cannot apply and a profile that is not complete
// get no button. A drive that is not open has a link to the advertisements (R1-121).
import type { DriveListItem, ProfileSection } from '@prb/eligibility';
import {
  Button,
  EligibilityTable,
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  languageHref,
  t,
  type Lang,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { guideHref } from '../../lib/drive-paths';
import { rowsOf } from '../drives/rows';
import { ruleText } from '../home/texts';
import { ApplyHead } from './ApplyFrame';
import { DocumentTitle } from './DocumentTitle';
import { ProfileIncompleteNotice } from './ProfileIncompleteNotice';
import { StartButton } from './StartButton';
import { stripOfItem } from './steps';

export function StartPanel({
  lang,
  item,
  hasGuide = false,
}: {
  lang: Lang;
  /** The item of the drive in the drive list; undefined when the list does not have the drive. */
  item: DriveListItem | undefined;
  /** R1-144: the drive has a guide "How to apply". */
  hasGuide?: boolean;
}): ReactElement {
  const startTitle = t(lang, 'apply.start.title');
  if (item?.window !== 'open') {
    const title = item === undefined ? startTitle : item.names[lang];
    return (
      <>
        <DocumentTitle parts={[title]} />
        <div className="rb-inner-head">
          <PageHeader title={title} />
        </div>
        <Notice tone="info">
          <p>{t(lang, 'apply.notOpen')}</p>
          <p>
            <Button variant="tertiary" href={languageHref(PORTAL_ROUTES.adverts, lang)}>
              {t(lang, 'applications.empty.action')}
            </Button>
          </p>
        </Notice>
      </>
    );
  }
  const name = item.names[lang];
  const { overall, missingSections, rules } = item.eligibility;
  const incomplete = overall === 'profile_incomplete';
  const profileHref = languageHref(PORTAL_ROUTES.profile, lang);
  // Layout A (R1-59, revamp §6.5): the title line with the strip (advertisement number, category,
  // fee, last date), then 1 compact card with the eligibility table and the button. R1-97: the card
  // has a head, a body and a foot, as a step card.
  return (
    <>
      <DocumentTitle parts={[startTitle, name]} />
      <ApplyHead lang={lang} name={name} strip={stripOfItem(item, lang)} />
      <section className="rb-la-card rb-compact rb-start" aria-labelledby="rb-apply-start">
        <h2 id="rb-apply-start">{startTitle}</h2>
        <div className="rb-start-body">
          <p>{t(lang, 'apply.start.lead')}</p>
          {hasGuide ? (
            <p>
              <Button variant="tertiary" href={guideHref(item.driveCode, lang)}>
                {t(lang, 'guide.link')}
              </Button>
            </p>
          ) : null}
          {incomplete ? (
            <ProfileIncompleteNotice lang={lang} missingSections={missingSections} />
          ) : (
            <EligibilityTable
              lang={lang}
              rows={rowsOf(rules, lang).map((row) => ({
                ...row,
                rule: ruleText(row.rule),
                value: ruleText(row.value),
              }))}
            />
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
        </div>
        {item.canStart ? (
          <div className="rb-start-foot">
            <StartButton lang={lang} driveCode={item.driveCode} />
          </div>
        ) : null}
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
      <div className="rb-inner-head">
        <PageHeader title={title} />
      </div>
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
      <ApplyHead
        lang={lang}
        name={title}
        strip={item === undefined ? undefined : stripOfItem(item, lang)}
      />
      <ProfileIncompleteNotice lang={lang} missingSections={missingSections} />
    </>
  );
}
