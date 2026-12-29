// The check of the settings before the portal answers a request (R1-104). An error of `register`
// (instrumentation.ts) does not end the process: Next.js then gives 500 for each request. So a
// wrong setting writes its reason and ends the process. The reason has no value of a setting.
import { bengaliShown, guidesDir, showDrafts, textSettings } from './portal-env';

export function checkStart(): void {
  try {
    showDrafts();
    textSettings();
    guidesDir();
    bengaliShown();
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'a setting is wrong';
    process.stderr.write(`portal: the server does not start: ${reason}\n`);
    process.exit(1);
  }
}
