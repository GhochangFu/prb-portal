// One application of the candidate: the post, the number, the status, the next step and the one
// action. A finished application has no primary button (ApplicationCard README, owner decision 3).
import type { ReactElement } from 'react';
import { Button } from '../primitives/Button.js';
import { Identifier } from '../primitives/Identifier.js';
import { t, type Lang } from '../text/i18n.js';
import { StatusBadge, type Status } from './StatusBadge.js';

/** The statuses that end the application: no action. */
const FINISHED: ReadonlySet<Status> = new Set<Status>([
  'Not qualified',
  'Selected',
  'Rejected',
  'Absent',
]);

export interface ApplicationCardProps {
  lang?: Lang;
  post: string;
  /** No number: a draft that is not submitted. */
  applicationNo?: string;
  status: Status;
  /** The next action or event, with its date. */
  next?: string;
  action?: { label: string; href: string };
}

export function ApplicationCard({
  lang = 'en',
  post,
  applicationNo,
  status,
  next,
  action,
}: ApplicationCardProps): ReactElement {
  const showAction = action !== undefined && !FINISHED.has(status);
  return (
    <article className="rb-card">
      <div className="rb-card-body">
        <div className="rb-card-top">
          <h3>{post}</h3>
          <StatusBadge status={status} lang={lang} />
        </div>
        <p className="rb-card-meta">
          {applicationNo === undefined ? (
            t(lang, 'card.notSubmitted')
          ) : (
            <>
              {`${t(lang, 'frame.applicationNo')} `}
              <Identifier>{applicationNo}</Identifier>
            </>
          )}
        </p>
        {next === undefined ? null : (
          <div className="rb-next">
            <p>
              <strong>{next}</strong>
            </p>
          </div>
        )}
      </div>
      {showAction ? (
        <div className="rb-card-foot">
          <Button variant="primary" size="sm" href={action.href}>
            {action.label}
          </Button>
        </div>
      ) : null}
    </article>
  );
}
