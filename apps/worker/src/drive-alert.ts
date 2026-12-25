// The alerts to the super admins (R1-108, owner answer Q8): 1 e-mail to each active super admin
// for each recorded version and each publish of a drive configuration. The database writes 1 row
// for each person in the transaction of the change, so the API cannot leave out an alert, and a
// fault of the e-mail never stops the change. The row ID is the job ID of the message: a person
// gets each alert 1 time.
import { errorFields, openAuditDatabases, type AuditLogger } from '@prb/audit';
import {
  ALERT_PURPOSE,
  markAlerts,
  pendingAlerts,
  type PendingAlert,
} from '@prb/drive-config/alert';
import {
  NotifyError,
  createNotificationLogStore,
  formatIndianTime,
  type EnqueueInput,
  type Notifier,
} from '@prb/notify';
import { activeSuperAdmins } from '@prb/staff';

/** The most rows of 1 run. The next run takes the rest. */
const ALERT_LIMIT = 200;
/** The longest wait for the queue: with a closed Redis, an add waits with no end. */
const ENQUEUE_LIMIT_MS = 10_000;

const TEMPLATE_CODES = {
  recorded: 'staff_config_recorded_email',
  published: 'staff_config_published_email',
} as const;

export interface DriveAlertDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  notifier: Notifier;
}

/** The counts of the rows of 1 run. Only the rows of `kept` stay for the next run. */
export interface DriveAlertRun {
  /** The message is in the queue. */
  added: number;
  /** The person is no active super admin now, or the message has its row in the message log. */
  skipped: number;
  /** The notifier refuses the address. */
  refused: number;
  /** A fault of the code, for example of a template. */
  kept: number;
}

/** The queue gave no answer in ENQUEUE_LIMIT_MS. */
class QueueTimeout extends Error {
  readonly code = 'drive_alert_queue_timeout';

  constructor() {
    super('drive_alert_queue_timeout');
    this.name = 'QueueTimeout';
  }
}

// An add that ends after the limit does no harm: BullMQ ignores a job ID that it has.
async function enqueueInTime(notifier: Notifier, input: EnqueueInput): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new QueueTimeout());
    }, ENQUEUE_LIMIT_MS);
  });
  try {
    await Promise.race([notifier.enqueue(input), limit]);
  } finally {
    clearTimeout(timer);
  }
}

function messageOf(alert: PendingAlert, recipient: string): EnqueueInput {
  return {
    templateCode: TEMPLATE_CODES[alert.kind],
    channel: 'email',
    recipient,
    variables: {
      driveCode: alert.driveCode,
      version: String(alert.version),
      time: `${formatIndianTime(alert.createdAt)} IST`,
    },
    purpose: ALERT_PURPOSE,
    jobId: alert.id,
  };
}

/**
 * 1 run: a message for each row that waits, the oldest first, then the mark of the row. A bad
 * address is marked too, because each new try gives the same error. An error of the queue or the
 * database ends the run: the row stays, and the next run tries again.
 */
export async function runDriveAlertJob(deps: DriveAlertDeps): Promise<DriveAlertRun> {
  const { logger, notifier } = deps;
  const run: DriveAlertRun = { added: 0, skipped: 0, refused: 0, kept: 0 };
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  try {
    const db = databases.central;
    const alerts = await pendingAlerts(db, ALERT_LIMIT);
    if (alerts.length === 0) return run;
    const messages = createNotificationLogStore(db);
    const emails = new Map((await activeSuperAdmins(db)).map((row) => [row.id, row.email]));
    for (const alert of alerts) {
      const email = emails.get(alert.staffId);
      let result: keyof DriveAlertRun = 'skipped';
      if (email !== undefined && !(await messages.exists(alert.id))) {
        try {
          await enqueueInTime(notifier, messageOf(alert, email));
          result = 'added';
        } catch (error) {
          if (!(error instanceof NotifyError)) throw error;
          result = error.code === 'invalid_recipient' ? 'refused' : 'kept';
          // Never the address.
          const event = result === 'refused' ? 'drive_alert_refused' : 'drive_alert_not_added';
          logger.error(
            { event, alertId: alert.id, staffId: alert.staffId, ...errorFields(error) },
            event,
          );
        }
      }
      if (result !== 'kept') await markAlerts(db, [alert.id]);
      run[result] += 1;
    }
    return run;
  } finally {
    await databases.close();
  }
}
