// 1 application of the page My applications (R1-23): the drive name, the application number, the
// state, the time of the last change and the next action. A draft has no number (R1-23 L16) and
// no extra line: its badge says it is not submitted (lead fix 3 of 2026-12-16). "Pay
// the fee" is inactive with its reason, as on the confirmation of R1-16 (owner decision of
// 2026-12-15: no payment now). A complete application downloads its application PDF with the
// link of R1-17 (TC-R1-17-64, lead request of 2026-12-16). R1-97: a low card with a head (name, state, number) and
// 1 bar (date, actions). React writes each value as text.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { Button, Icon, formatDateTime, t, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement } from 'react';
import { actionHref } from '../../lib/application-paths';
import { DateLine } from '../dashboard/texts';
import { DriveName } from '../drives/DriveName';
import { GuideLink } from '../drives/GuideLink';
import { ApplicationPdfAction } from '../apply/preview/ApplicationPdfLink';
import { ApplicationNumber } from './ApplicationNumber';
import { stateKeyOf, stateToneOf } from './state-text';

// Planner decision P2: the API gives the kind, the portal gives the text.
const CONTINUE_KEY: MessageKey = 'applications.action.continue';

function ActionFoot({
  lang,
  item,
  name,
}: {
  lang: Lang;
  item: ApplicationListItem;
  name: string;
}): ReactElement | null {
  const action = item.nextAction;
  if (action.kind === 'continue') {
    return (
      <div className="rb-card-foot">
        <Button variant="primary" href={actionHref(action.href, lang)}>
          {t(lang, CONTINUE_KEY)}
          <span className="rb-sr"> {name}</span>
        </Button>
      </div>
    );
  }
  if (action.kind === 'download') {
    // The href of the API is the PDF route of the drive (R1-17): no language part.
    const pdf = (
      <ApplicationPdfAction lang={lang} driveCode={item.driveCode} href={action.href} name={name} />
    );
    if (action.edit === undefined) return pdf;
    // R1-22: while the edit window of the drive is open, a second link to the edit page.
    return (
      <>
        {pdf}
        <div className="rb-card-foot">
          <Button variant="secondary" href={actionHref(action.edit, lang)}>
            {t(lang, 'applications.action.edit')}
            <span className="rb-sr"> {name}</span>
          </Button>
        </div>
      </>
    );
  }
  if (action.kind === 'pay') {
    const noteId = `rb-app-pay-${item.driveCode}`;
    return (
      <div className="rb-card-foot">
        <Button variant="secondary" inactive describedBy={noteId}>
          {t(lang, 'submitted.pay')}
        </Button>
        <p id={noteId} className="rb-small">
          {t(lang, 'submitted.payNote')}
        </p>
      </div>
    );
  }
  return null;
}

export function ApplicationItemCard({
  lang,
  item,
  hasGuide = false,
}: {
  lang: Lang;
  item: ApplicationListItem;
  /** The drive has a guide "How to apply" (R1-150). Only a draft shows its link. */
  hasGuide?: boolean;
}): ReactElement {
  const name = item.names[lang];
  const headingId = `rb-app-${item.driveCode}`;
  const tone = stateToneOf(item.state, item.paymentState);
  return (
    <article className="rb-card rb-appcard" aria-labelledby={headingId}>
      <div className="rb-appcard-head">
        <h2 id={headingId}>
          <DriveName name={name} />
        </h2>
        <p className="rb-appcard-state">
          <span className={`rb-badge rb-badge-${tone}`}>
            {tone === 'success' ? <Icon name="check" /> : null}
            {t(lang, stateKeyOf(item.state, item.paymentState))}
          </span>
        </p>
        <ApplicationNumber lang={lang} item={item} className="rb-card-meta" />
      </div>
      <div className="rb-appcard-bar">
        <p className="rb-dateline">
          <DateLine
            text={t(
              lang,
              item.state === 'draft' ? 'applications.started' : 'applications.changed',
              {
                date: formatDateTime(item.changedAt, lang),
              },
            )}
          />
        </p>
        {hasGuide && item.state === 'draft' ? (
          <div className="rb-card-foot">
            <GuideLink lang={lang} driveCode={item.driveCode} name={name} />
          </div>
        ) : null}
        <ActionFoot lang={lang} item={item} name={name} />
      </div>
    </article>
  );
}
