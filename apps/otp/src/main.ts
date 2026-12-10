import { ConfigError } from '@prb/config';
import { createLogger } from '@prb/http';
import { startTelemetry, stopOnSignals } from '@prb/telemetry';
import { createApp } from './app.factory.js';
import { loadOtpAppConfig } from './config.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadOtpAppConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      // The message names the variables only, never a value.
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  const telemetry = startTelemetry(config.telemetry, {
    serviceName: 'prb-otp',
    logger: createLogger({ logLevel: config.logLevel, base: { service: 'otp' } }),
  });
  const created = createApp(config, { telemetry, signals: false });
  // The stop (planner decision P9): the handlers come before the end of the start. Close the app,
  // send the last spans (5 s at most), exit 0.
  stopOnSignals(created, telemetry);
  const app = await created;
  await app.listen(config.port);
}

void main();
