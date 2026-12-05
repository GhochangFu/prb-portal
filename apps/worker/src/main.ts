import { pathToFileURL } from 'node:url';
import { ConfigError, loadConfig } from '@prb/config';
import { startWorker } from './worker.js';

export { startWorker } from './worker.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      // The message names the variables only, never a value.
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }
  const worker = await startWorker(config);
  const stop = () => {
    void worker.close().then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

// Run only when this file is the entry point, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
