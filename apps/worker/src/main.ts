import { pathToFileURL } from 'node:url';
import { ConfigError } from '@prb/config';
import { startTelemetry } from '@prb/telemetry';
import { loadWorkerConfig } from './config.js';
import { createWorkerLogger } from './logger.js';
import { startWorker } from './worker.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadWorkerConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      // The message names the variables only, never a value.
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  // The signal handlers come first: the worker can take a job before the start ends (for example
  // while it registers the audit schedulers).
  const telemetry = startTelemetry(config.telemetry, {
    serviceName: 'prb-worker',
    logger: createWorkerLogger(config),
  });
  const started = startWorker(config, { telemetry });
  // The stop: close the workers, send the last spans (5 s at most), exit 0.
  const stop = () => {
    void started
      .then((worker) => worker.close())
      .then(() => telemetry.shutdown())
      .then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  await started;
}

// Run only when this file is the entry point, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
