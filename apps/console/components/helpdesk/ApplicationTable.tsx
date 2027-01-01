// The applications of the helpdesk detail (R1-25, design §6.4): 1 row for each visible row of the
// candidate summary, in the order of the answer: the drive, the application number ("Not given
// yet" for a draft), the words of the states and the last change (IST). Each value is a React text
// child (no value is HTML).
import { ConsoleTable } from '@prb/ui';
import type { ReactElement } from 'react';
import type { HelpdeskApplication } from '../../lib/admin-api.server';
import { applicationStateWord, formatTime, paymentStateWord } from '../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../lib/messages';

export function ApplicationTable({
  applications,
}: {
  applications: readonly HelpdeskApplication[];
}): ReactElement {
  if (applications.length === 0) return <p>{HELPDESK_TEXT.noApplications}</p>;
  const columns = HELPDESK_TEXT.applicationColumns;
  return (
    <ConsoleTable
      caption={HELPDESK_TEXT.applicationsHeading}
      captionHidden
      columns={[
        { key: 'drive', label: columns.drive },
        { key: 'applicationNo', label: columns.applicationNo },
        { key: 'applicationState', label: columns.applicationState },
        { key: 'paymentState', label: columns.paymentState },
        { key: 'changedAt', label: columns.changedAt },
      ]}
      rows={applications.map((application) => ({
        drive: application.driveCode,
        applicationNo: application.applicationNo ?? HELPDESK_TEXT.applicationNoNone,
        applicationState: applicationStateWord(application.applicationState),
        paymentState: paymentStateWord(application.paymentState),
        changedAt: formatTime(application.changedAt),
      }))}
    />
  );
}
