import { pathToFileURL } from 'node:url';
import { ConfigError } from '@prb/config';
import { startTelemetry, stopOnSignals } from '@prb/telemetry';
import { startRecorder } from './app.js';
import { loadRecorderConfig } from './config.js';
import { createRecorderLogger } from './logger.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadRecorderConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      // The message names the variables only, never a value.
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  const telemetry = startTelemetry(config.telemetry, {
    serviceName: 'prb-recorder',
    logger: createRecorderLogger(config),
  });
  const started = startRecorder(config, { telemetry });
  // The stop: the present run gets 8 s, send the last spans (5 s at most), exit 0.
  stopOnSignals(started, telemetry);
  const { finished } = await started;
  if ((await finished) === 'refused') {
    // The log line has the code. The login is wrong: a new try in this process does not help.
    await telemetry.shutdown();
    process.exit(1);
  }
}

// Run only when this file is the entry point, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
