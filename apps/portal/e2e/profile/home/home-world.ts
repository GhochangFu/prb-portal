// The world of the home page tests in the browser (R1-97): before each test the D4 drives are
// published and the limit of the public route is empty (its window uses the clock of the service,
// which a test holds). Other tests can leave drives with other dates: count only the D4 drives.
import type { Locator, Page } from '@playwright/test';
import { test as base } from '../drives/drives-world';
import { asAdmin } from '../drives/submit-world';

// The clocks of the test-case file.
export const C0 = '2025-01-01T06:30:00.000Z';
export const C0U = '2024-02-20T06:30:00.000Z';
export const C1U = '2024-03-03T06:30:00.000Z';
export const C3 = '2024-03-10T06:30:00.000Z';
export const C2 = '2024-04-01T06:30:00.000Z';
export const C1 = '2024-04-06T06:30:00.000Z';

export const NAMES = {
  kp_cons_2024: 'KP Constable / Lady Constable 2024',
  wbp_cons_2024: 'WBP Constable / Lady Constable 2024',
  wbp_si_2024: 'WBP SI / LSI 2024',
} as const;

export interface Home {
  /** Removes the counts of the limit of GET /candidate/v1/public/drives. */
  clearLimit(): Promise<void>;
  /** GET /candidate/v1/account gives 500 until the end of `fn`. */
  withBrokenAccount(fn: () => Promise<void>): Promise<void>;
}

export const test = base.extend<{ home: Home }>({
  home: [
    async ({ drives, connections }, use) => {
      const home: Home = {
        async clearLimit() {
          const keys = await connections.redis.keys('public:drives:ip:*');
          if (keys.length > 0) await connections.redis.del(...keys);
        },
        async withBrokenAccount(fn) {
          await asAdmin('prb_central', (c) =>
            c.query('revoke select on public.candidate_account from prb_app'),
          );
          try {
            await fn();
          } finally {
            await asAdmin('prb_central', (c) =>
              c.query('grant select on public.candidate_account to prb_app'),
            );
          }
        },
      };
      await drives.seedD4();
      await home.clearLimit();
      await use(home);
      await home.clearLimit();
    },
    { auto: true },
  ],
});

/** The panels of the open drives: the panel of the banner, then those of the section below it. */
export function panels(page: Page): Locator {
  return page.locator('main article');
}

/** The value of the tile with this label. */
export function tile(panel: Locator, label: string): Locator {
  return panel.locator('.rb-home-tile').filter({ hasText: label }).locator('dd');
}

/** The accessible name of the link of a panel. Chromium puts a space before the hidden part. */
export function linkName(words: string, name: string): RegExp {
  return new RegExp(`^${words} ?: ${name}$`);
}

export { expect } from '@playwright/test';
