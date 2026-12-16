// 1 drive of the list (R1-13, ux p09 and p10): the name, the advertisement number, the date line,
// the fee for the category (R1-69: "No fee for your category" for a fee of 0), the result of each
// eligibility rule, and the action. React writes each value as text.
import type { DriveListItem, ProfileSection } from '@prb/eligibility';
import {
  Button,
  EligibilityList,
  Icon,
  Identifier,
  Notice,
  PORTAL_ROUTES,
  formatDateTime,
  formatPaise,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { startHref } from '../../lib/drive-paths';
import { rowsOf } from './rows';

// The title of each profile section. "Language" and the key of the language switch have the same
// text (as on the profile page).
const SECTION_KEYS: Readonly<Record<ProfileSection, MessageKey>> = {
  personal: 'profile.section.personal',
  address: 'profile.section.address',
  education: 'profile.section.education',
  languages: 'shell.language',
};

/** The names of the sections, joined with ", ". */
export function sectionNames(sections: readonly ProfileSection[], lang: Lang): string {
  return sections.map((section) => t(lang, SECTION_KEYS[section])).join(', ');
}

export function DriveCard({ lang, drive }: { lang: Lang; drive: DriveListItem }): ReactElement {
  const name = drive.names[lang];
  const { overall, missingSections, rules } = drive.eligibility;
  const incomplete = overall === 'profile_incomplete';
  const profileHref = languageHref(PORTAL_ROUTES.profile, lang);
  // The number is in the mono font, so the text of the line is split at its placeholder.
  const [before = '', after = ''] = t(lang, 'drives.advertisementNo').split('{number}');
  const dateLine =
    drive.window === 'open'
      ? // R1-69 (owner answer Q5 of 2026-12-16): a zero-fee drive has no payment step.
        t(lang, drive.fee?.onlinePaise === 0 ? 'drives.lastDateNoFee' : 'drives.lastDate', {
          date: formatDateTime(drive.closesAt, lang),
        })
      : t(lang, 'drives.opensOn', { date: formatDateTime(drive.opensAt, lang) });
  return (
    <article className="rb-card">
      <div className="rb-card-body">
        <h2 className="rb-h3 rb-h3-first">{name}</h2>
        <p className="rb-card-meta">
          {before}
          <Identifier>{drive.advertisementNo}</Identifier>
          {after}
        </p>
        {drive.fee === null ? null : (
          <p>
            {drive.fee.onlinePaise === 0
              ? t(lang, 'drives.noFee')
              : t(lang, 'drives.fee', { amount: formatPaise(drive.fee.onlinePaise, lang) })}
          </p>
        )}
        {incomplete ? null : <EligibilityList lang={lang} rows={rowsOf(rules, lang)} />}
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
        {!incomplete && missingSections.length > 0 ? (
          <p className="rb-small rb-muted">
            {t(lang, 'drives.sectionsMissing', { sections: sectionNames(missingSections, lang) })}
          </p>
        ) : null}
      </div>
      <p className="rb-deadline">
        <Icon name="clock" />
        <span>{dateLine}</span>
      </p>
      {drive.canStart ? (
        <div className="rb-card-foot">
          <Button variant="primary" href={startHref(drive.driveCode, lang)}>
            {t(lang, 'drives.start')}
            <span className="rb-sr"> {name}</span>
          </Button>
        </div>
      ) : null}
    </article>
  );
}
