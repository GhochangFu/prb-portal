import { ConfigError } from '@prb/config';
import { createLogger } from '@prb/http';
import { startTelemetry } from '@prb/telemetry';
import { createApp } from './app.factory.js';
import { loadApiConfig } from './config.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadApiConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      // The message names the variables only, never a value.
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  const telemetry = startTelemetry(config.telemetry, {
    serviceName: config.apiGroup === 'admin' ? 'prb-api-admin' : 'prb-api-candidate',
    logger: createLogger({ logLevel: config.logLevel, base: { group: config.apiGroup } }),
  });
  const app = await createApp(config, { telemetry, signals: false });
  // The stop (planner decision P9): close the app, send the last spans (5 s at most), exit 0.
  const stop = (): void => {
    void app
      .close()
      .catch(() => undefined)
      .then(() => telemetry.shutdown())
      .then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  await app.listen(config.port);
}

void main();
