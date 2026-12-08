// Helpers of the profile e2e tests: the rows of the read view, and a recorder of the requests and
// answers of a page.
import type { Locator, Page } from '@playwright/test';

/** The dd of the row of the section `#id` whose dt is exactly the label. */
export function rowValue(page: Page, id: string, label: string): Locator {
  const area = page.locator(`#${id}`);
  return area
    .locator('.rb-review-row')
    .filter({ has: page.locator('dt').getByText(label, { exact: true }) })
    .locator('dd');
}

export interface Recorded {
  method: string;
  path: string;
  status: number;
}

/** Records each answer of the page: the method, the path of the URL and the status. */
export function recordAnswers(page: Page): Recorded[] {
  const answers: Recorded[] = [];
  page.on('response', (response) => {
    answers.push({
      method: response.request().method(),
      path: new URL(response.url()).pathname,
      status: response.status(),
    });
  });
  return answers;
}

/** Records the method and the path of each request of the page. */
export function recordRequests(page: Page): { method: string; path: string }[] {
  const requests: { method: string; path: string }[] = [];
  page.on('request', (request) => {
    requests.push({ method: request.method(), path: new URL(request.url()).pathname });
  });
  return requests;
}
