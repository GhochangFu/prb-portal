// The notices of the account changes (owner answer Q11): jobs of the queue `notification`, which
// the worker sends. The data change is already committed when a notice is added, so an error of
// the queue does not fail the answer (planner decision P12).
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
