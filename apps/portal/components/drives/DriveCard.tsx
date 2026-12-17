// 1 drive of the list (R1-13, ux p09 and p10): the name, the advertisement number, the date line,
// the fee for the category (R1-69: "No fee for your category" for a fee of 0), the result of each
// eligibility rule, and the action. React writes each value as text. R1-62 (revamp §6.5): a
// compact card of layout A with 1 overall eligibility badge under the name.
import type { DriveListItem, Overall, ProfileSection } from '@prb/eligibility';
import {
  Button,
  EligibilityList,
  Icon,
  Identifier,
  Notice,
  type IconName,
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

// The overall badge of each result (plan P5): the text, the tone class of the badge and the icon.
// The tone is not the only sign: the badge has a word and an icon.
const BADGES: Readonly<
  Record<
    Overall,
    { key: MessageKey; tone: 'success' | 'danger' | 'info' | 'warning'; icon: IconName }
  >
> = {
  eligible: { key: 'drives.badge.eligible', tone: 'success', icon: 'check' },
  not_eligible: { key: 'drives.badge.not_eligible', tone: 'danger', icon: 'alert' },
  unknown: { key: 'drives.badge.unknown', tone: 'info', icon: 'info' },
  profile_incomplete: { key: 'drives.badge.profile_incomplete', tone: 'warning', icon: 'user' },
};

/** The names of the sections, joined with ", ". */
export function sectionNames(sections: readonly ProfileSection[], lang: Lang): string {
  return sections.map((section) => t(lang, SECTION_KEYS[section])).join(', ');
}

export function DriveCard({ lang, drive }: { lang: Lang; drive: DriveListItem }): ReactElement {
  const name = drive.names[lang];
  const { overall, missingSections, rules } = drive.eligibility;
  const incomplete = overall === 'profile_incomplete';
  const badge = BADGES[overall];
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
    <article className="rb-card rb-compact rb-drive-card">
      <div className="rb-card-body">
        <h2 className="rb-h3 rb-h3-first">{name}</h2>
        <p className="rb-drive-badge">
          <span className={`rb-badge rb-badge-${badge.tone}`}>
            <Icon name={badge.icon} />
            {t(lang, badge.key)}
          </span>
        </p>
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
