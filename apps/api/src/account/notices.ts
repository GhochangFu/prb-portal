// The notices of the account changes (owner answer Q11): jobs of the queue `notification`, which
// the worker sends. The data change is already committed when a notice is added, so an error of
// the queue does not fail the answer (planner decision P12).
import type { CandidateAccount } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import type { Channel, Notifier } from '@prb/notify';
import type { Logger } from 'pino';

export interface Notice {
  templateCode: string;
  channel: Channel;
  recipient: string;
  variables: Record<string, string>;
  purpose: string;
}

// The notices after a new password of a candidate (a change or a reset): the SMS to the mobile number
// and the e-mail to the address of the account (R1-122). A legacy account can have no address: ''.
export function passwordChangedNotices(
  account: Pick<CandidateAccount, 'mobile' | 'email' | 'registrationNo'>,
): Notice[] {
  const purpose = 'account_security_notice';
  const sms: Notice = {
    templateCode: 'account_password_changed_sms',
    channel: 'sms',
    recipient: account.mobile,
    variables: { registrationNumber: account.registrationNo },
    purpose,
  };
  if (account.email === '') return [sms];
  const email: Notice = {
    templateCode: 'account_security_notice_email',
    channel: 'email',
    recipient: account.email,
    variables: {},
    purpose,
  };
  return [sms, email];
}

// Adds the notice jobs. An error gives 1 log line notice_enqueue_failed (the template, the
// channel, the name and the code of the error; never the recipient) and is not thrown. runtime: the
// runtime of the candidate accounts or of the staff accounts (R1-45).
export async function sendNotices(
  runtime: { notifier: Notifier },
  logger: Logger,
  notices: readonly Notice[],
  requestId: string | null,
): Promise<void> {
  for (const notice of notices) {
    try {
      await runtime.notifier.enqueue(notice);
    } catch (error) {
      logger.error(
        {
          event: 'notice_enqueue_failed',
          templateCode: notice.templateCode,
          channel: notice.channel,
          ...errorFields(error),
          requestId,
        },
        'notice enqueue failed',
      );
    }
  }
}
