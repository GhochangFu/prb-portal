// 1 drive of the list (R1-13, ux p09 and p10): the name, the advertisement number, the date line,
// the fee for the category (R1-151: only a known fee above 0), the result of each eligibility
// rule, and the action. React writes each value as text. R1-62 (revamp §6.5): a
// compact card of layout A with 1 overall eligibility badge under the name. R1-97: the card has the
// full width, with a head, a strip of facts (last date, fee, category), the rules and the action.
// R1-143: a drive with an application of the candidate shows the state of the application, its number
// and its link. After the submit, the fee, the category and the rules do not show: they come from the
// profile of today, not from the application. R1-150: each card has the link to the advertisement and,
// for a drive with a guide, the link to the guide.
import type { DriveListItem, Overall, ProfileSection } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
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
import { Fragment, type ReactElement } from 'react';
import { StartLink } from '../apply/StartLink';
import { advertHref, startHref } from '../../lib/drive-paths';
import { ApplicationNumber } from '../applications/ApplicationNumber';
import { ownApplicationLink } from '../applications/own-application';
import { stateKeyOf, stateToneOf, type StateTone } from '../applications/state-text';
import { keepTogether, ruleText } from '../home/texts';
import { GuideLink } from './GuideLink';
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

/**
 * A fact of the strip: the text of the key before its placeholder is the label, and the value is
 * below it, so the colon of the label is only for a screen reader. A text with nothing before the placeholder (Bengali "opens on") is only a value.
 */
function Fact({ text, value }: { text: string; value: string }): ReactElement {
  const [label = '', rest = ''] = text.split(/\{[a-z]+\}/);
  const colon = label.lastIndexOf(':');
  // A line can end between the date and the time, not in one of them.
  const parts = `${value}${rest}`.split(/(?<=,) /);
  return (
    <>
      {label === '' ? null : (
        <span className="rb-drive-label">
          {colon === -1 ? label : label.slice(0, colon)}
          {colon === -1 ? null : <span className="rb-sr">{label.slice(colon)}</span>}
        </span>
      )}
      <strong className="rb-drive-value">
        {parts.length === 1
          ? parts[0]
          : parts.map((part, index) => (
              <Fragment key={part}>
                {index === 0 ? '' : ' '}
                <span>{part}</span>
              </Fragment>
            ))}
      </strong>
    </>
  );
}

/** The badge of an application: only a complete one has an icon, as on My applications. */
function stateBadge({ state, paymentState }: ApplicationListItem): {
  key: MessageKey;
  tone: StateTone;
  icon?: IconName;
} {
  const tone = stateToneOf(state, paymentState);
  return {
    key: stateKeyOf(state, paymentState),
    tone,
    ...(tone === 'success' ? { icon: 'check' } : {}),
  };
}

export function DriveCard({
  lang,
  drive,
  application,
  hasGuide = false,
}: {
  lang: Lang;
  drive: DriveListItem;
  application?: ApplicationListItem | undefined;
  /** The drive has a guide "How to apply" (R1-150). */
  hasGuide?: boolean;
}): ReactElement {
  const name = drive.names[lang];
  const { overall, missingSections, rules } = drive.eligibility;
  const incomplete = overall === 'profile_incomplete';
  const badge = application === undefined ? BADGES[overall] : stateBadge(application);
  const sent = application !== undefined && application.state !== 'draft';
  const startLink = drive.canStart
    ? { key: 'drives.start' as const, href: startHref(drive.driveCode, lang) }
    : null;
  const link = application === undefined ? startLink : ownApplicationLink(application, lang);
  const profileHref = languageHref(PORTAL_ROUTES.profile, lang);
  // The number is in the mono font, so the text of the line is split at its placeholder.
  const [before = '', after = ''] = t(lang, 'drives.advertisementNo').split('{number}');
  const open = drive.window === 'open';
  // R1-151: only a known fee above 0 gives a fee text and "pay" in the date line. With no fee value
  // (a profile that is not complete), the card cannot tell that there is something to pay.
  const feePaise = drive.fee === null || drive.fee.onlinePaise === 0 ? null : drive.fee.onlinePaise;
  const lastDateKey = feePaise === null ? 'drives.lastDateNoFee' : 'drives.lastDate';
  const rows = rowsOf(incomplete ? [] : rules, lang).map((row) => ({
    ...row,
    rule: ruleText(row.rule),
    value: ruleText(row.value),
  }));
  const sectionsMissing = !incomplete && missingSections.length > 0;
  return (
    <article className="rb-card rb-compact rb-drive-card">
      <div className="rb-drive-head">
        <h2 className="rb-h3 rb-h3-first">{keepTogether(name)}</h2>
        <p className="rb-drive-badge">
          <span className={`rb-badge rb-badge-${badge.tone}`}>
            {badge.icon === undefined ? null : <Icon name={badge.icon} />}
            {t(lang, badge.key)}
          </span>
        </p>
        <p className="rb-card-meta">
          {before}
          <Identifier>{drive.advertisementNo}</Identifier>
          {after}
        </p>
        {application === undefined ? null : (
          <ApplicationNumber lang={lang} item={application} className="rb-card-meta" />
        )}
      </div>
      {sent || feePaise === null ? null : (
        <p className="rb-drive-fact">
          <Fact text={t(lang, 'drives.fee')} value={formatPaise(feePaise, lang)} />
        </p>
      )}
      {sent || drive.categoryLabel === null ? null : (
        <p className="rb-drive-fact">
          <Fact
            text={`${t(lang, 'frame.category')}: {category}`}
            value={drive.categoryLabel[lang]}
          />
        </p>
      )}
      {!sent && (rows.length > 0 || overall === 'not_eligible' || sectionsMissing) ? (
        <div className="rb-card-body">
          <EligibilityList lang={lang} rows={rows} />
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
          {sectionsMissing ? (
            <p className="rb-small rb-muted">
              {t(lang, 'drives.sectionsMissing', { sections: sectionNames(missingSections, lang) })}
            </p>
          ) : null}
        </div>
      ) : null}
      {/* After the rules, as before: portal.css shows it as the first fact. */}
      <p className="rb-deadline">
        <Fact
          text={t(lang, open ? lastDateKey : 'drives.opensOn')}
          value={formatDateTime(open ? drive.closesAt : drive.opensAt, lang)}
        />
      </p>
      <div className="rb-card-foot">
        {/* R1-150: each state has the quiet links; the main button stays the last one. */}
        <div className="rb-drive-links">
          <Button variant="tertiary" href={advertHref(drive.driveCode, lang)}>
            {t(lang, 'home.open.see')}
            <span className="rb-sr">: {name}</span>
          </Button>
          {hasGuide ? <GuideLink lang={lang} driveCode={drive.driveCode} name={name} /> : null}
        </div>
        {link === null ? null : application === undefined ? (
          <StartLink lang={lang} driveCode={drive.driveCode}>
            {t(lang, link.key)}
            <span className="rb-sr"> {name}</span>
          </StartLink>
        ) : (
          <Button variant={sent ? 'secondary' : 'primary'} href={link.href}>
            {t(lang, link.key)}
            <span className="rb-sr"> {name}</span>
          </Button>
        )}
      </div>
    </article>
  );
}
