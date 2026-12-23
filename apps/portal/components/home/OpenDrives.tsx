// The panels of the open drives and the list of the drives that open soon. Each open drive has 1
// panel: the first is in the banner (HomeScreen), each other one is in the section "Open
// advertisements". React writes the name of a drive as text.
import { timeLeftOf, type PublicDrive } from '@prb/eligibility';
import {
  Button,
  formatDate,
  formatDateTime,
  type Lang,
  languageHref,
  PORTAL_ROUTES,
  t,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { feeText, keepTogether, timeLeftText } from './texts';

function AdvertisementNo({ lang, drive }: { lang: Lang; drive: PublicDrive }): ReactElement {
  // The number is in the mono font, so the text of the line is split at its placeholder.
  const [before = '', after = ''] = t(lang, 'drives.advertisementNo').split('{number}');
  return (
    <p className="rb-home-adv">
      {before}
      <span className="rb-id" lang="en">
        {drive.advertisementNo}
      </span>
      {after}
    </p>
  );
}

function Tile({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="rb-home-tile">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function DrivePanel({
  lang,
  signedIn,
  drive,
  now,
  level: Heading,
}: {
  lang: Lang;
  signedIn: boolean;
  drive: PublicDrive;
  now: Date;
  level: 'h2' | 'h3';
}): ReactElement {
  const name = drive.names[lang];
  const left = timeLeftOf(drive.closesAtInstant, now);
  const edit = drive.editWindow;
  return (
    <article className="rb-home-drive">
      <div className="rb-home-slab">
        <p className="rb-home-pill">{t(lang, 'home.open.pill')}</p>
        <Heading>{keepTogether(name)}</Heading>
        <AdvertisementNo lang={lang} drive={drive} />
        <p className="rb-home-last">
          {t(lang, 'home.open.lastDate')}
          <time dateTime={drive.closesAtInstant}>
            {keepTogether(formatDateTime(drive.closesAt, lang))}
          </time>
        </p>
        <Button variant="secondary" href={languageHref(PORTAL_ROUTES.adverts, lang)}>
          <span>
            {t(lang, signedIn ? 'home.open.see' : 'home.open.seeLogIn')}
            <span className="rb-sr">{`: ${name}`}</span>
          </span>
        </Button>
      </div>
      <dl className="rb-home-tiles">
        {left === null ? null : (
          <Tile label={t(lang, 'home.open.timeLeft')} value={timeLeftText(lang, left)} />
        )}
        {drive.fee === null ? null : (
          <Tile label={t(lang, 'home.open.fee')} value={feeText(lang, drive.fee)} />
        )}
        {/* null: the public data has no window. The advertisement can have one that the portal does
            not open, so the page does not say that there is none. */}
        {edit === null ? null : (
          <Tile
            label={t(lang, 'home.open.edit')}
            value={t(lang, 'home.edit.range', {
              from: formatDate(edit.opensAt, lang),
              to: formatDate(edit.closesAt, lang),
            })}
          />
        )}
      </dl>
    </article>
  );
}

/** The open drives after the first one. No section when there is none. */
export function OpenDrives({
  lang,
  signedIn,
  drives,
  now,
}: {
  lang: Lang;
  signedIn: boolean;
  drives: readonly PublicDrive[];
  now: Date;
}): ReactElement | null {
  if (drives.length === 0) return null;
  return (
    <section className="rb-home-sec" aria-labelledby="home-open">
      <h2 id="home-open">{t(lang, 'home.open.heading')}</h2>
      <div className="rb-home-drives">
        {drives.map((drive) => (
          <DrivePanel
            key={drive.driveCode}
            lang={lang}
            signedIn={signedIn}
            drive={drive}
            now={now}
            level="h3"
          />
        ))}
      </div>
    </section>
  );
}

export function OpensSoon({
  lang,
  drives,
}: {
  lang: Lang;
  drives: readonly PublicDrive[];
}): ReactElement | null {
  if (drives.length === 0) return null;
  return (
    <section className="rb-home-sec" aria-labelledby="home-soon">
      <h2 id="home-soon">{t(lang, 'home.soon.heading')}</h2>
      <ul className="rb-home-soon">
        {drives.map((drive) => (
          <li key={drive.driveCode}>
            <h3>{keepTogether(drive.names[lang])}</h3>
            <AdvertisementNo lang={lang} drive={drive} />
            <p>
              <time dateTime={drive.opensAtInstant}>
                {keepTogether(
                  t(lang, 'home.soon.opens', { date: formatDateTime(drive.opensAt, lang) }),
                )}
              </time>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
