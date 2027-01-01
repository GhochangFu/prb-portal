// The public page of 1 advertisement (R1-103): the banner with the state, the last date, the time
// left, the fee and the actions; then the dates, the posts, who can apply, the fee, the age limits, the
// rules and the files. The page shows only what the published version of the drive has. It is a server
// component with no script. Only the actions use values of the session: `signedIn` and, since R1-143,
// the application of the candidate in this drive (its state, number and link).
import { timeLeftOf, type PublicAdvertisement } from '@prb/eligibility';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import {
  Button,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatNumber,
  formatPaise,
  type Lang,
  languageHref,
  type MessageKey,
  Notice,
  PORTAL_ROUTES,
  t,
} from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { ViewRules } from '../../lib/guide-view';
import { applyLogInHref, guideHref, officialPdfHref } from '../../lib/drive-paths';
import { ApplicationNumber } from '../applications/ApplicationNumber';
import { ownApplicationLink } from '../applications/own-application';
import { stateKeyOf } from '../applications/state-text';
import { Rule } from '../home/KeepReady';
import { StartLink } from '../apply/StartLink';
import { RecruitmentRules } from '../guide/RecruitmentRules';
import { AdvertisementNo, Tile } from '../home/OpenDrives';
import { feeText, keepTogether, timeLeftText } from '../home/texts';

interface PartProps {
  lang: Lang;
  advertisement: PublicAdvertisement;
}

type LocalText = PublicAdvertisement['names'];

const STATE_KEYS: Readonly<Record<PublicAdvertisement['window'], MessageKey>> = {
  open: 'home.open.pill',
  upcoming: 'home.soon.heading',
  closed: 'advert.closed',
};

const EDIT_STATE_KEYS = {
  not_open: 'advert.editNotOpen',
  open: 'home.open.pill',
  closed: 'advert.closed',
} as const satisfies Record<string, MessageKey>;

/** The path in the banner: the home page, then this page. */
export function AdvertPath({ lang, name }: { lang: Lang; name: string }): ReactElement {
  return (
    <nav aria-label={t(lang, 'frame.breadcrumb')}>
      <ol className="rb-breadcrumb rb-compact">
        <li>
          <a href={languageHref(PORTAL_ROUTES.home, lang)}>{t(lang, 'nav.home')}</a>
        </li>
        <li aria-current="page">{name}</li>
      </ol>
    </nav>
  );
}

function Card({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="rb-la-card" aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      {children}
    </section>
  );
}

/** 1 line of a list: a name, its value and more lines below the value. */
interface Row {
  name: ReactNode;
  value: ReactNode;
  more?: readonly string[];
}

function Rows({ rows, wide = false }: { rows: readonly Row[]; wide?: boolean }): ReactElement {
  return (
    <dl className={wide ? 'rb-ad-rows rb-ad-wide' : 'rb-ad-rows'}>
      {rows.map(({ name, value, more = [] }, index) => (
        // The lines have no ID of their own: the position is the key.
        <div key={index}>
          <dt>{name}</dt>
          <dd>{value}</dd>
          {more.map((text) => (
            <dd key={text}>{text}</dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

function Time({ lang, instant }: { lang: Lang; instant: string }): ReactElement {
  return <time dateTime={instant}>{keepTogether(formatDateTime(instant, lang))}</time>;
}

/** Who a line is for: a condition, or all the candidates (all the others after another line). */
function whoText(lang: Lang, who: LocalText | null, index: number): string {
  return who === null ? t(lang, index === 0 ? 'advert.all' : 'advert.others') : who[lang];
}

function FirstRowNote({ lang, rows }: { lang: Lang; rows: readonly unknown[] }) {
  return rows.length < 2 ? null : <p className="rb-ad-note">{t(lang, 'advert.firstRow')}</p>;
}

/** The actions of an open advertisement. An advertisement that is not open has none. */
function Actions({
  lang,
  driveCode,
  signedIn,
}: {
  lang: Lang;
  driveCode: string;
  signedIn: boolean;
}): ReactElement {
  return (
    <div className="rb-home-hero-actions">
      {signedIn ? (
        <StartLink lang={lang} driveCode={driveCode}>
          {t(lang, 'drives.start')}
        </StartLink>
      ) : (
        <>
          <Button variant="primary" href={applyLogInHref(driveCode, lang)}>
            {t(lang, 'advert.apply')}
          </Button>
          <Button variant="secondary" href={languageHref(PORTAL_ROUTES.signUp, lang)}>
            {t(lang, 'shell.signUp')}
          </Button>
        </>
      )}
    </div>
  );
}

/** The application of the candidate in this drive, in place of the start link (R1-143). */
function OwnApplication({ lang, item }: { lang: Lang; item: ApplicationListItem }): ReactElement {
  const link = ownApplicationLink(item, lang);
  return (
    <>
      <p className="rb-ad-state">{t(lang, stateKeyOf(item.state, item.paymentState))}</p>
      <ApplicationNumber lang={lang} item={item} className="rb-home-adv" />
      {link === null ? null : (
        <div className="rb-home-hero-actions">
          <Button variant="primary" href={link.href}>
            {t(lang, link.key)}
          </Button>
        </div>
      )}
    </>
  );
}

function stateText(lang: Lang, { window, opensAtInstant, closesAtInstant }: PublicAdvertisement) {
  if (window === 'upcoming') {
    return t(lang, 'advert.from', { date: formatDateTime(opensAtInstant, lang) });
  }
  return window === 'closed'
    ? t(lang, 'apply.closed', { date: formatDateTime(closesAtInstant, lang) })
    : undefined;
}

function Banner({
  lang,
  advertisement,
  signedIn,
  application,
  now,
  hasGuide,
}: PartProps & {
  signedIn: boolean;
  application: ApplicationListItem | undefined;
  now: Date;
  hasGuide: boolean;
}): ReactElement {
  const { window, ageOn } = advertisement;
  const fee = feeText(lang, advertisement.fee);
  const name = advertisement.names[lang];
  const state = stateText(lang, advertisement);
  const left = window === 'open' ? timeLeftOf(advertisement.closesAtInstant, now) : null;
  return (
    <div className="rb-home-hero">
      <div className="rb-home-in">
        <div>
          <AdvertPath lang={lang} name={name} />
          <p className="rb-home-pill">{t(lang, STATE_KEYS[window])}</p>
          <h1>{keepTogether(name)}</h1>
          <AdvertisementNo lang={lang} drive={advertisement} />
          {state === undefined ? null : <p className="rb-ad-state">{keepTogether(state)}</p>}
          {application !== undefined ? (
            <OwnApplication lang={lang} item={application} />
          ) : window === 'open' ? (
            <Actions lang={lang} driveCode={advertisement.driveCode} signedIn={signedIn} />
          ) : null}
          {hasGuide ? (
            <div className="rb-home-hero-actions">
              <Button variant="secondary" href={guideHref(advertisement.driveCode, lang)}>
                {t(lang, 'guide.link')}
              </Button>
            </div>
          ) : null}
        </div>
        <dl className="rb-home-tiles">
          <Tile
            label={t(lang, 'home.open.lastDate')}
            value={<Time lang={lang} instant={advertisement.closesAtInstant} />}
          />
          {left === null ? null : (
            <Tile label={t(lang, 'home.open.timeLeft')} value={timeLeftText(lang, left)} />
          )}
          {fee === null ? null : <Tile label={t(lang, 'home.open.fee')} value={fee} />}
          {ageOn === null ? null : (
            <Tile label={t(lang, 'advert.ageOn')} value={formatDate(ageOn, lang)} />
          )}
        </dl>
      </div>
    </div>
  );
}

/** The official PDF (R1-131): 1 link that downloads the file. The unit is Latin text. */
function OfficialPdf({
  lang,
  driveCode,
  pdf,
}: {
  lang: Lang;
  driveCode: string;
  pdf: NonNullable<PublicAdvertisement['officialPdf']>;
}): ReactElement {
  const [size = '', unit = ''] = formatFileSize(pdf.sizeBytes, lang).split(' ');
  return (
    <Card id="ad-pdf" heading={t(lang, 'advert.pdf')}>
      <a className="rb-ad-pdf" href={officialPdfHref(driveCode, lang)}>
        {t(lang, 'advert.pdfLink')} ({t(lang, 'upload.chip.pdf')}, {size}{' '}
        <span lang="en">{unit}</span>)
      </a>
      <p className="rb-ad-note">
        {t(lang, 'advert.pdfDate', { date: formatDate(pdf.publishedAt, lang) })}
      </p>
    </Card>
  );
}

function Dates({ lang, advertisement }: PartProps): ReactElement {
  const { editWindow, ageOn, newVersionAt, fees } = advertisement;
  // A line with no amount (not paid online) does not make this a date to pay (R1-151).
  const pays = fees.some(({ paise }) => paise !== null && paise > 0);
  const rows: Row[] = [
    {
      name: t(lang, 'advert.opens'),
      value: <Time lang={lang} instant={advertisement.opensAtInstant} />,
    },
    {
      name: t(lang, pays ? 'advert.lastDatePay' : 'advert.lastDate'),
      value: <Time lang={lang} instant={advertisement.closesAtInstant} />,
    },
  ];
  if (editWindow !== null) {
    rows.push({
      name: t(lang, 'home.open.edit'),
      value: t(lang, 'home.edit.range', {
        from: formatDate(editWindow.opensAtInstant, lang),
        to: formatDate(editWindow.closesAtInstant, lang),
      }),
      more: [t(lang, EDIT_STATE_KEYS[editWindow.state])],
    });
  }
  if (ageOn !== null) rows.push({ name: t(lang, 'advert.ageOn'), value: formatDate(ageOn, lang) });
  if (newVersionAt !== null) {
    rows.push({ name: t(lang, 'advert.version'), value: formatDate(newVersionAt, lang) });
  }
  return (
    <Card id="ad-dates" heading={t(lang, 'advert.dates')}>
      <Rows rows={rows} />
    </Card>
  );
}

function Fees({ lang, advertisement: { fees } }: PartProps): ReactElement {
  return (
    <Card id="ad-fee" heading={t(lang, 'home.open.fee')}>
      <FirstRowNote lang={lang} rows={fees} />
      <Rows
        wide
        rows={fees.map(({ who, paise }, index) => ({
          name: whoText(lang, who, index),
          value:
            paise === null
              ? t(lang, 'advert.feeOffline')
              : paise === 0
                ? t(lang, 'home.fee.none')
                : formatPaise(paise, lang),
        }))}
      />
    </Card>
  );
}

/**
 * True when a line with a service rule is before a line with none. Then the first line does not always
 * apply: inside the age limits of the later line, that line applies (owner rule O4, `evaluateAge`).
 */
function laterLineCanApply(ages: PublicAdvertisement['ages']): boolean {
  const service = ages.map(
    (age) => age.minServiceYears !== null || age.minAgeAfterService !== null,
  );
  const first = service.indexOf(true);
  return first !== -1 && service.lastIndexOf(false) > first;
}

function Ages({ lang, advertisement: { ages, ageOn } }: PartProps): ReactElement {
  const number = (value: number): string => formatNumber(value, lang);
  return (
    <Card id="ad-age" heading={t(lang, 'advert.age')}>
      {ageOn === null ? null : (
        <p className="rb-ad-note">{t(lang, 'advert.ageLead', { date: formatDate(ageOn, lang) })}</p>
      )}
      <FirstRowNote lang={lang} rows={ages} />
      {laterLineCanApply(ages) ? <p className="rb-ad-note">{t(lang, 'advert.normalRow')}</p> : null}
      <Rows
        wide
        rows={ages.map((age, index) => ({
          name: whoText(lang, age.who, index),
          value: t(lang, 'advert.ageRange', {
            min: number(age.minYears),
            max: number(age.maxYears),
          }),
          more: [
            ...(age.note === undefined ? [] : [age.note[lang]]),
            ...(age.minServiceYears === null
              ? []
              : [t(lang, 'advert.service', { n: number(age.minServiceYears) })]),
            ...(age.minAgeAfterService === null
              ? []
              : [t(lang, 'advert.afterService', { n: number(age.minAgeAfterService) })]),
          ],
        }))}
      />
    </Card>
  );
}

function Rules({ lang, advertisement: { rules, moreRules } }: PartProps): ReactElement {
  return (
    <Card id="ad-rules" heading={t(lang, 'advert.rules')}>
      {rules.length === 0 ? null : (
        <ul className="rb-ad-rules">
          {rules.map((rule, index) => (
            <li key={index}>{rule[lang]}</li>
          ))}
        </ul>
      )}
      {moreRules ? <p className="rb-ad-note">{t(lang, 'advert.moreRules')}</p> : null}
    </Card>
  );
}

function Files({ lang, advertisement: { uploads, documents } }: PartProps): ReactElement {
  const rows: Row[] = [
    { name: t(lang, 'home.ready.photo'), value: <Rule lang={lang} rule={uploads.photo} /> },
    { name: t(lang, 'home.ready.signature'), value: <Rule lang={lang} rule={uploads.signature} /> },
    ...documents.map(({ label, when, caption, note, file }) => ({
      name: label[lang],
      value: <Rule lang={lang} rule={file} />,
      more: [when, caption, note].flatMap((text) => (text == null ? [] : [text[lang]])),
    })),
  ];
  return (
    <Card id="ad-files" heading={t(lang, 'advert.files')}>
      <Rows wide rows={rows} />
      {documents.length === 0 ? (
        <p className="rb-ad-note">{t(lang, 'advert.noDocuments')}</p>
      ) : null}
    </Card>
  );
}

export function AdvertScreen({
  lang,
  advertisement,
  signedIn,
  application,
  now,
  pdfFailed = false,
  hasGuide = false,
  clearRules = null,
}: PartProps & {
  signedIn: boolean;
  /** The application of the candidate in this drive (R1-143). */
  application?: ApplicationListItem | undefined;
  /** The time of the service clock. */
  now: Date;
  /** R1-131: the link to the official PDF did not open. */
  pdfFailed?: boolean;
  /** R1-144: the drive has a guide "How to apply". */
  hasGuide?: boolean;
  /** R1-160: the rules in clear words, from the guide. They replace the list of the rules. */
  clearRules?: ViewRules | null;
}): ReactElement {
  const { officialPdf, posts, choices, fees, ages, rules, moreRules } = advertisement;
  const part = { lang, advertisement };
  return (
    <div className="rb-home rb-ad">
      <Banner
        {...part}
        signedIn={signedIn}
        application={application}
        now={now}
        hasGuide={hasGuide}
      />
      <div className="rb-home-in rb-ad-main">
        {pdfFailed ? (
          <div className="rb-ad-full">
            <Notice tone="warning">{t(lang, 'advert.pdfFailed')}</Notice>
          </div>
        ) : null}
        {clearRules === null ? null : (
          <div className="rb-ad-full">
            <RecruitmentRules lang={lang} rules={clearRules} moreRules={moreRules} />
          </div>
        )}
        <div className="rb-ad-col">
          {officialPdf === null ? null : (
            <OfficialPdf lang={lang} driveCode={advertisement.driveCode} pdf={officialPdf} />
          )}
          <Dates {...part} />
          {posts.length === 0 ? null : (
            <Card id="ad-posts" heading={t(lang, 'advert.posts')}>
              <Rows
                rows={posts.map(({ names, total }) => ({
                  name: names[lang],
                  value: formatNumber(total, lang),
                }))}
              />
            </Card>
          )}
          {choices.length === 0 ? null : (
            <Card id="ad-who" heading={t(lang, 'advert.who')}>
              <Rows
                rows={choices.map(({ label, options }) => ({
                  name: label[lang],
                  value: options.map((option) => option[lang]).join(', '),
                }))}
              />
            </Card>
          )}
        </div>
        <div className="rb-ad-col">
          {/* R1-151: no fee card when there is no fee for each candidate. */}
          {fees.every(({ paise }) => paise === 0) ? null : <Fees {...part} />}
          {ages.length === 0 ? null : <Ages {...part} />}
          {clearRules !== null || (rules.length === 0 && !moreRules) ? null : <Rules {...part} />}
          <Files {...part} />
        </div>
        <p className="rb-ad-note">{t(lang, 'advert.check')}</p>
      </div>
    </div>
  );
}
