import { ConfigError } from '@prb/config';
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
  const app = await createApp(config);
  await app.listen(config.port);
}

void main();
