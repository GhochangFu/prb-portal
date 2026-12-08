// The global teardown of the profile tests: it stops the proxy, O, C, W, Redis and PostgreSQL of
// the global setup, and removes the temporary directory (the message file and the log files).
import { e2eServices } from './global-setup';

export default async function globalTeardown(): Promise<void> {
  const services = e2eServices();
  if (services === undefined) return;
  const errors: unknown[] = [];
  for (const stop of services.stops.splice(0)) {
    try {
      await stop();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'the e2e services did not stop');
}
