// The events of a page for the report of a failed test: each call to the admin group M and each
// page load, with the real time from the start. It keeps only the method, the path and the status:
// never a query, a header or a body.
import type { Page, Request } from '@playwright/test';

const ADMIN = '/admin/v1/';

function nameOf(req: Request): string | undefined {
  const path = new URL(req.url()).pathname;
  if (!path.startsWith(ADMIN)) return undefined;
  const background = req.headers()['x-prb-background'] === '1' ? ' (background)' : '';
  return `${req.method()} ${path}${background}`;
}

/** Records from now on. The list grows while the page is open. */
export function recordPageEvents(page: Page): string[] {
  const start = Date.now();
  const events: string[] = [];
  const add = (text: string): void => {
    events.push(`+${String(Date.now() - start)} ms ${text}`);
  };
  page.on('request', (req) => {
    const name = nameOf(req);
    if (name !== undefined) add(`request ${name}`);
  });
  page.on('response', (res) => {
    const name = nameOf(res.request());
    if (name !== undefined) add(`response ${name} ${String(res.status())}`);
  });
  page.on('requestfailed', (req) => {
    const name = nameOf(req);
    if (name !== undefined) add(`failed ${name}`);
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) add(`page ${new URL(frame.url()).pathname}`);
  });
  return events;
}
