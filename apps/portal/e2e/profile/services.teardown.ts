// The teardown project of the profile tests: it stops the services process (SIGTERM; the process
// stops the proxy, O, C, W, Redis and PostgreSQL) and removes its temporary directory.
import { test as teardown } from '@playwright/test';
import { STOP_LIMIT_MS, stopServices } from './state';

teardown('stop the services of the profile tests', async () => {
  teardown.setTimeout(STOP_LIMIT_MS + 30_000);
  await stopServices();
});
