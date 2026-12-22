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

/**
 * R1-93 (owner answer Q7 b): selects the state of permanent residence and its confirmation in the
 * personal form of a profile with no locked state.
 */
export async function chooseResidenceState(page: Page, stateCode = 'IN-WB'): Promise<void> {
  await page.locator('#permanentStateCode').selectOption(stateCode);
  await page.locator('#confirmPermanentStateCode').selectOption(stateCode);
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

// The content types of the answers whose body is text (HTML, JSON, the RSC payload, scripts).
const TEXT_TYPES = /text\/|json|javascript|x-component/;

/**
 * Records the text body of each answer of the page. Only a request that is finished has its full
 * body (a request that the browser stops, for example a prefetch, has none). bodies() waits for
 * each read.
 */
export function recordBodies(page: Page): { bodies: () => Promise<string[]> } {
  const reads: Promise<string>[] = [];
  page.on('requestfinished', (request) => {
    reads.push(
      request.response().then(async (response) => {
        const type = response?.headers()['content-type'] ?? '';
        if (response === null || !TEXT_TYPES.test(type)) return '';
        // A redirect has no body.
        return response.text().catch(() => '');
      }),
    );
  });
  return { bodies: () => Promise.all(reads) };
}
