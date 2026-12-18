// 1 application of the page My applications (R1-23): the drive name, the application number, the
// state, the time of the last change and the next action. A draft has no number (R1-23 L16) and
// no extra line: its badge says it is not submitted (lead fix 3 of 2026-12-16). "Pay
// the fee" is inactive with its reason, as on the confirmation of R1-16 (owner decision of
// 2026-12-15: no payment now). A complete application downloads its application PDF with the
// link of R1-17 (TC-R1-17-64, lead request of 2026-12-16). React writes each value as text.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { Button, Identifier, formatDateTime, t, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement } from 'react';
import { actionHref } from '../../lib/application-paths';
import { ApplicationPdfAction } from '../apply/preview/ApplicationPdfLink';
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
}: {
  lang: Lang;
  item: ApplicationListItem;
}): ReactElement {
  const name = item.names[lang];
  const headingId = `rb-app-${item.driveCode}`;
  return (
    <article className="rb-card" aria-labelledby={headingId}>
      <div className="rb-card-body">
        <div className="rb-card-top">
          <h2 className="rb-h3 rb-h3-first" id={headingId}>
            {name}
          </h2>
          <span className={`rb-badge rb-badge-${stateToneOf(item.state, item.paymentState)}`}>
            {t(lang, stateKeyOf(item.state, item.paymentState))}
          </span>
        </div>
        {item.applicationNo === null ? null : (
          <p className="rb-card-meta">
            {`${t(lang, 'submitted.number')} `}
            <Identifier>{item.applicationNo}</Identifier>
          </p>
        )}
        <p className="rb-small rb-muted">
          {t(lang, item.state === 'draft' ? 'applications.started' : 'applications.changed', {
            date: formatDateTime(item.changedAt, lang),
          })}
        </p>
      </div>
      <ActionFoot lang={lang} item={item} name={name} />
    </article>
  );
}
