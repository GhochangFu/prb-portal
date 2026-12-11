// The script dev:sms-log (local development only): the worker of main.ts, but each SMS goes to the
// SMS log adapter, which appends it to SMS_LOG_FILE (default: prb-dev-sms.log in the temporary
// folder of the system). The fake adapter of SMS_ADAPTER=fake keeps each SMS in memory only, so a
// developer cannot read the OTP of a mobile number. The emails go to EMAIL_ADAPTER as usual (Mailpit
// in the dev stack). The file holds OTP codes: the script refuses a NODE_ENV that is not
// development and an SMS_ADAPTER that is not fake.
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConfigError } from '@prb/config';
import { startTelemetry, stopOnSignals } from '@prb/telemetry';
import { loadWorkerConfig } from './config.js';
import { createWorkerLogger } from './logger.js';
import { createSmsLogAdapter } from './sms-log-adapter.js';
import { startWorker } from './worker.js';

function fail(message: string): never {
  process.stderr.write(`dev:sms-log: ${message}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV !== 'development') fail('NODE_ENV must be development');
  let config;
  try {
    config = loadWorkerConfig(process.env);
  } catch (e) {
    // The message names the variables only, never a value.
    if (e instanceof ConfigError) fail(e.message);
    throw e;
  }
  if (config.notify?.smsAdapter !== 'fake') fail('SMS_ADAPTER must be fake');
  const setting = process.env.SMS_LOG_FILE;
  const file = resolve(
    setting === undefined || setting === '' ? join(tmpdir(), 'prb-dev-sms.log') : setting,
  );

  const telemetry = startTelemetry(config.telemetry, {
    serviceName: 'prb-worker',
    logger: createWorkerLogger(config),
  });
  const started = startWorker(config, { telemetry, smsAdapter: createSmsLogAdapter(file) });
  stopOnSignals(started, telemetry);
  await started;
  process.stdout.write(`dev:sms-log: each SMS goes to ${file}\n`);
}

// Run only when this file is the entry point.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
