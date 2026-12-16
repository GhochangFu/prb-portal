// 1 application of the page My applications (R1-23): the drive name, the application number, the
// state, the time of the last change and the next action. A draft has no number (R1-23 L16) and
// no extra line: its badge says it is not submitted (lead fix 3 of 2026-12-16). "Pay
// the fee" is inactive with its reason, as on the confirmation of R1-16 (owner decision of
// 2026-12-15: no payment now). React writes each value as text.
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { Button, Identifier, formatDateTime, t, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement } from 'react';
import { actionHref } from '../../lib/application-paths';
import { stateKeyOf, stateToneOf } from './state-text';

// Planner decision P2: the API gives the kind, the portal gives the text.
const ACTION_KEYS: Readonly<Record<'continue' | 'download', MessageKey>> = {
  continue: 'applications.action.continue',
  // Until R1-17 adds the PDF the link opens the confirmation page (owner decision of 2026-12-16).
  download: 'applications.action.view',
};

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
  if (action.kind === 'continue' || action.kind === 'download') {
    return (
      <div className="rb-card-foot">
        <Button variant="primary" href={actionHref(action.href, lang)}>
          {t(lang, ACTION_KEYS[action.kind])}
          <span className="rb-sr"> {name}</span>
        </Button>
      </div>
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
