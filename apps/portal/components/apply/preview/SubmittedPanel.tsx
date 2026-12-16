'use client';
// The confirmation after the final submit (R1-16 lead decision L8): the application number, the
// name, the time of the submit, and "Pay the fee", which is inactive until the payment opens. The
// heading has the id of the heading of a step, so the focus goes to it after the submit.
// R1-69: an application with the payment state 'not_required' (fee 0) is complete at the submit:
// the panel says so and shows no "Pay the fee" button and no payment note.
import type { DraftView } from '@prb/application/form';
import { Button, formatDateTime, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { SECTION_HEADING_ID, useSettleOnMount } from '../ApplyLive';

const PAY_NOTE_ID = 'rb-pay-note';

export function SubmittedPanel({ lang, view }: { lang: Lang; view: DraftView }): ReactElement {
  useSettleOnMount();
  const complete = view.paymentState === 'not_required';
  return (
    <section className="rb-panel" aria-labelledby={SECTION_HEADING_ID}>
      <div className="rb-panel-head">
        <h2 id={SECTION_HEADING_ID}>{t(lang, 'submitted.title')}</h2>
      </div>
      <div className="rb-panel-body">
        <dl className="rb-kv">
          <div>
            <dt>{t(lang, 'submitted.number')}</dt>
            <dd>
              <span className="rb-id">{view.applicationNo}</span>
            </dd>
          </div>
          <div>
            <dt>{t(lang, 'profile.field.name')}</dt>
            <dd>{view.applicant.name}</dd>
          </div>
        </dl>
        {view.submittedAt === null ? null : (
          <p>{t(lang, 'submitted.on', { date: formatDateTime(view.submittedAt, lang) })}</p>
        )}
        {complete ? (
          <p>{t(lang, 'submitted.complete')}</p>
        ) : (
          <>
            <p>
              <Button variant="primary" inactive describedBy={PAY_NOTE_ID}>
                {t(lang, 'submitted.pay')}
              </Button>
            </p>
            <p id={PAY_NOTE_ID}>{t(lang, 'submitted.payNote')}</p>
          </>
        )}
      </div>
    </section>
  );
}
