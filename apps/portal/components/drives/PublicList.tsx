// The list of all the advertisements for a visitor (R1-132): open, coming and closed. It has only
// public facts. 1 card for each advertisement, with the link to its page: there is 1 page for each
// drive, and it always shows the newest published version.
import type { PublicAdvertisement, PublicWindow } from '@prb/eligibility';
import {
  Button,
  EmptyState,
  formatDateTime,
  Notice,
  PageHeader,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import type { ReactElement } from 'react';
import { advertHref } from '../../lib/drive-paths';
import type { AdvertisementsView } from '../../lib/public-drives.server';
import { AdvertisementNo } from '../home/OpenDrives';
import { feeText, keepTogether } from '../home/texts';

const STATES: Readonly<
  Record<PublicWindow, { order: number; key: MessageKey; tone: 'success' | 'info' | 'neutral' }>
> = {
  open: { order: 0, key: 'home.open.pill', tone: 'success' },
  upcoming: { order: 1, key: 'home.soon.heading', tone: 'info' },
  closed: { order: 2, key: 'advert.closed', tone: 'neutral' },
};

/** Open, coming, closed. The next last date is first; for the closed ones, the latest last date. */
export function compareAdvertisements(
  left: PublicAdvertisement,
  right: PublicAdvertisement,
): number {
  const dates = Date.parse(left.closesAtInstant) - Date.parse(right.closesAtInstant);
  return (
    STATES[left.window].order - STATES[right.window].order ||
    (left.window === 'closed' ? -dates : dates)
  );
}

function PublicCard({ lang, drive }: { lang: Lang; drive: PublicAdvertisement }): ReactElement {
  const { window } = drive;
  const fee = feeText(lang, drive.fee);
  const coming = window === 'upcoming';
  const name = drive.names[lang];
  return (
    <article className="rb-card rb-compact rb-drive-card">
      <div className="rb-drive-head">
        <h2 className="rb-h3 rb-h3-first">{keepTogether(name)}</h2>
        <p className="rb-drive-badge">
          <span className={`rb-badge rb-badge-${STATES[window].tone}`}>
            {t(lang, STATES[window].key)}
          </span>
        </p>
        <AdvertisementNo lang={lang} drive={drive} className="rb-card-meta" />
      </div>
      <p className="rb-deadline">
        <span className="rb-drive-label">
          {t(lang, coming ? 'advert.opens' : 'home.open.lastDate')}
        </span>
        <strong className="rb-drive-value">
          {keepTogether(
            formatDateTime(coming ? drive.opensAtInstant : drive.closesAtInstant, lang),
          )}
        </strong>
      </p>
      {fee === null ? null : (
        <p className="rb-drive-fact">
          <span className="rb-drive-label">{t(lang, 'home.open.fee')}</span>
          <strong className="rb-drive-value">{fee}</strong>
        </p>
      )}
      <div className="rb-card-foot">
        <Button
          variant={window === 'open' ? 'primary' : 'secondary'}
          href={advertHref(drive.driveCode, lang)}
        >
          {t(lang, 'home.open.see')}
          <span className="rb-sr">{`: ${name}`}</span>
        </Button>
      </div>
    </article>
  );
}

export function PublicList({ lang, data }: { lang: Lang; data: AdvertisementsView }): ReactElement {
  const drives = data.status === 'ok' ? data.advertisements.toSorted(compareAdvertisements) : [];
  return (
    <>
      <div className="rb-inner-head">
        <PageHeader title={t(lang, 'drives.title')} />
      </div>
      {data.status === 'unavailable' ? (
        <Notice tone="warning">{t(lang, 'home.open.unavailable')}</Notice>
      ) : drives.length === 0 ? (
        <EmptyState title={t(lang, 'drives.empty')} headingLevel={2} />
      ) : (
        <div className="rb-drive-grid">
          {drives.map((drive) => (
            <PublicCard key={drive.driveCode} lang={lang} drive={drive} />
          ))}
        </div>
      )}
    </>
  );
}
