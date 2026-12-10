// The page helpers of the dashboard tests (R1-24 Task 10): the figures, the tables and the
// statistics requests of a page.
import type { Page, Request } from '@playwright/test';
import type { StatisticRow } from './world';
import { statRow } from './world';

// A request ID (a UUID). A body of a page can have one: its random hex digits can contain the
// digits of a figure.
const REQUEST_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * true when the text of a body has the figure as a number of its own (not a part of a longer
 * number, word or hex value). The request IDs of the text are removed first.
 */
export function hasFigure(body: string, figure: string): boolean {
  const text = body.replace(REQUEST_ID, '');
  const isWordChar = (char: string | undefined): boolean =>
    char !== undefined && /[0-9A-Za-z]/.test(char);
  for (let at = text.indexOf(figure); at !== -1; at = text.indexOf(figure, at + 1)) {
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + figure.length])) {
      return true;
    }
  }
  return false;
}

/** The path of a statistics request of the browser. */
export const STATISTICS_PATH = /^\/admin\/v1\/dashboard\/drives\/[^/]+\/statistics$/;

export function isStatisticsRequest(request: Request): boolean {
  return STATISTICS_PATH.test(new URL(request.url()).pathname);
}

/** Keeps each statistics request of the page from now on. */
export function collectStatisticsRequests(page: Page): Request[] {
  const requests: Request[] = [];
  page.on('request', (request) => {
    if (isStatisticsRequest(request)) requests.push(request);
  });
  return requests;
}

/** The figures of the figure row of the main element: [label, count]. */
export function figuresOf(page: Page): Promise<[string, string][]> {
  return page
    .locator('main dl')
    .evaluateAll((lists) =>
      lists.flatMap((list) =>
        Array.from(list.querySelectorAll('dt'), (dt) => [
          dt.textContent.trim(),
          (dt.nextElementSibling?.textContent ?? '').trim(),
        ]),
      ),
    ) as Promise<[string, string][]>;
}

/** The count of 1 figure, or undefined. */
export async function figureOf(page: Page, label: string): Promise<string | undefined> {
  return (await figuresOf(page)).find(([name]) => name === label)?.[1];
}

export interface TableView {
  caption: string;
  rows: string[][];
}

/** The tables of the main element: the caption and the cells of each body row. */
export function tablesOf(page: Page): Promise<TableView[]> {
  return page.locator('main table').evaluateAll((tables) =>
    tables.map((table) => ({
      caption: (table.querySelector('caption')?.textContent ?? '').trim(),
      rows: Array.from(table.querySelectorAll('tbody tr'), (row) =>
        Array.from(row.querySelectorAll('td'), (cell) => cell.textContent.trim()),
      ),
    })),
  );
}

/** 1 more row of kpsi26 (count 5): with ST the total is 170. */
export const EXTRA_KPSI26: StatisticRow[] = [
  statRow('application', 'submitted', 'GEN', 'M', 'KOL', 'SI', 5),
];

/** Sets the document visibility of the page and sends the event visibilitychange. */
export async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => value === 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}
