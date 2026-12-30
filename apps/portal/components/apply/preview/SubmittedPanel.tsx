'use client';
// The confirmation after the final submit (R1-16 lead decision L8): the application number, the
// name, the time of the submit, and "Pay the fee", which is inactive until the payment opens. The
// heading has the id of the heading of a step, so the focus goes to it after the submit.
// R1-69: an application with the payment state 'not_required' (fee 0) is complete at the submit:
// the panel says so, with no word about a fee (R1-151). It has no "Pay the fee" button and no payment
// note.
// R1-97: the confirmation is a navy band with a tick, and the PDF link is its main action.
// R1-121: the period in which some answers can still change, when the server gives one.
import type { DraftView } from '@prb/application/form';
import { Button, Icon, formatDateTime, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { DateLine } from '../../dashboard/texts';
import { SECTION_HEADING_ID, useSettleOnMount } from '../ApplyLive';
import { ApplicationPdfLink } from './ApplicationPdfLink';
import { EditPeriod } from './EditPeriod';

const PAY_NOTE_ID = 'rb-pay-note';
const EDIT_KEYS = { one: 'submitted.edit.one', many: 'submitted.edit.many' } as const;

export function SubmittedPanel({ lang, view }: { lang: Lang; view: DraftView }): ReactElement {
  useSettleOnMount();
  const complete = view.paymentState === 'not_required';
  return (
    <section className="rb-submitted" aria-labelledby={SECTION_HEADING_ID}>
      <div className="rb-submitted-head">
        <span className="rb-submitted-tick">
          <Icon name="check" />
        </span>
        <h2 id={SECTION_HEADING_ID}>{t(lang, 'submitted.title')}</h2>
      </div>
      <dl className="rb-kv rb-submitted-facts">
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
        <p className="rb-dateline">
          <DateLine
            text={t(lang, 'submitted.on', { date: formatDateTime(view.submittedAt, lang) })}
          />
        </p>
      )}
      {complete ? <p className="rb-submitted-text">{t(lang, 'submitted.complete')}</p> : null}
      {view.editWindow === null ? null : (
        <div className="rb-submitted-edit">
          <EditPeriod lang={lang} view={view} edit={view.editWindow} keys={EDIT_KEYS} />
        </div>
      )}
      <div className="rb-submitted-actions">
        {complete ? null : (
          <div>
            <p>
              <Button variant="primary" inactive describedBy={PAY_NOTE_ID}>
                {t(lang, 'submitted.pay')}
              </Button>
            </p>
            <p id={PAY_NOTE_ID}>{t(lang, 'submitted.payNote')}</p>
          </div>
        )}
        <ApplicationPdfLink lang={lang} driveCode={view.driveCode} />
      </div>
    </section>
  );
}
