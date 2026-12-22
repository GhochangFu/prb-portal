// No profile value in a log line and no request to another host (R1-78, owner rule "Never log a
// candidate value"): TC-R1-78-49, in the form of TC-R1-62-38. The test data is synthetic.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1280 } from '../../helpers';
import { PORTAL_LOG } from '../../portal-server';
import { expect, test } from '../fixtures';
import { readState } from '../state';
import { AA1, AA2, ORIGIN, spaced } from '../world';
import { emptyA2, fullA1, loaded } from './world-a';

const PERSONAL_PUT = '/candidate/v1/profile/personal';

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

function saveButton(page: Page): Locator {
  return page.locator('main').getByRole('button', { name: t('en', 'profile.save'), exact: true });
}

/** Clicks the control and waits for the saved URL of the form. */
async function saveTo(page: Page, control: Locator, saved: string, anchor: string): Promise<void> {
  await control.click();
  await expect(page).toHaveURL(`${ORIGIN}/profile?saved=${saved}#${anchor}`);
}

/** The text without the time keys of a JSON log line (responseTime, durationMs, time). */
function withoutTimes(line: string): string {
  try {
    const value = JSON.parse(line) as unknown;
    const strip = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(strip);
      if (node !== null && typeof node === 'object') {
        return Object.fromEntries(
          Object.entries(node)
            .filter(([key]) => !['responseTime', 'durationMs', 'time'].includes(key))
            .map(([key, inner]) => [key, strip(inner)]),
        );
      }
      return node;
    };
    return JSON.stringify(strip(value));
  } catch {
    return line;
  }
}

test.describe('no profile value in a log', () => {
  test('TC-R1-78-49 no profile value in a log; no third-party request', async ({
    page,
    browser,
    world,
  }) => {
    test.setTimeout(240_000);
    const dir = readState()?.dir;
    if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
    const files = [
      ...['api.log', 'otp.log', 'worker.log'].map((name) => join(dir, name)),
      PORTAL_LOG,
    ];
    const read = (file: string): Promise<string> => readFile(file, 'utf8').catch(() => '');
    const before = await Promise.all(files.map(read));

    const messages: string[] = [];
    const urls: string[] = [];
    const listen = (target: Page): void => {
      target.on('console', (message) => messages.push(message.text()));
      target.on('pageerror', (error) =>
        messages.push(`${error.name} ${error.message} ${error.stack ?? ''}`),
      );
      target.on('request', (request) => urls.push(request.url()));
    };
    listen(page);

    await page.setViewportSize(V1280);
    await fullA1(page, world);
    await open(page, '/profile');
    const registration = (
      (await page.locator('header .rb-bar-user .rb-id').textContent()) ?? ''
    ).trim();
    expect(registration).toMatch(/^WBPRB\d{2}R\d{7}$/);

    // Each form saved with the changes of TC-R1-78-24.
    await open(page, '/profile?edit=personal');
    await page.locator('#motherName').fill('রহিমা বিবি');
    await saveTo(page, saveButton(page), 'personal', 'personal');
    await open(page, '/profile?edit=address');
    await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
    await page.locator('#permanent-pinCode').fill('713304');
    await saveTo(page, saveButton(page), 'address', 'address');
    await open(page, '/profile?edit=education');
    await page.locator('#items-1-grade').fill('B+');
    await saveTo(page, saveButton(page), 'education', 'education');
    await open(page, '/profile?edit=languages');
    await page
      .getByRole('group', { name: t('en', 'profile.language.nepali') })
      .getByLabel(t('en', 'profile.ability.read_write_speak'), { exact: true })
      .check();
    await saveTo(page, saveButton(page), 'languages', 'languages');
    await open(page, '/profile?edit=aadhaar');
    await page.locator('#aadhaar').fill(AA2);
    await saveTo(page, saveButton(page), 'aadhaar', 'personal');
    await open(page, '/profile?edit=aadhaar&remove=1');
    await saveTo(
      page,
      page
        .locator('main')
        .getByRole('button', { name: t('en', 'profile.aadhaar.removeConfirm'), exact: true }),
      'aadhaarRemoved',
      'personal',
    );

    // TC-R1-78-31 (1): Rajbansi with OBC.
    await open(page, '/profile?edit=personal');
    await page.locator('#community').selectOption('rajbansi');
    await saveButton(page).click();
    await expect(page.locator('#community-error')).toBeVisible();

    // The husband's name in Bengali.
    await open(page, '/profile?edit=personal');
    await expect(page.locator('#maritalStatus')).toHaveValue('married');
    await page.locator('#husbandName').fill('রাহুল দাস');
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await saveButton(page).click();
    expect((await answer).status()).toBe(200);

    // TC-R1-78-26: the 5 errors, in a second context with A2.
    const other = await browser.newContext({ baseURL: ORIGIN, viewport: V1280 });
    try {
      const page2 = await other.newPage();
      listen(page2);
      await emptyA2(page2, world);
      await open(page2, '/profile?edit=personal');
      await saveButton(page2).click();
      // R1-93: the state of permanent residence of the empty profile is the 6th error.
      await expect(page2.locator('main [role="alert"] a')).toHaveCount(6);
    } finally {
      await other.close();
    }

    const after = await Promise.all(files.map(read));
    const logs = after.map((text, index) => text.slice(before[index]?.length ?? 0)).join('\n');
    const words = [
      'ANANYA',
      'SUBRATA',
      'MITA',
      'RAHUL',
      'রাহুল',
      'রহিমা',
      '2003-08-14',
      '9876500001',
      'ananya@example.test',
      'Station Road',
      'rajbansi',
      'married',
      'hinduism',
      AA1,
      AA2,
      spaced(AA1),
      spaced(AA2),
      registration,
    ].map((word) => word.toLowerCase());
    const texts = [...messages.map((text) => `console: ${text}`), ...logs.split('\n')];
    for (const text of texts) {
      const lower = text.toLowerCase();
      for (const word of words) {
        expect.soft(lower.includes(word), `${word} in ${text.slice(0, 300)}`).toBe(false);
      }
      const line = withoutTimes(text);
      for (const pattern of [/\b713303\b/, /\b713304\b/, /(^|[^0-9.])78\.25([^0-9]|$)/]) {
        expect.soft(pattern.test(line), `${String(pattern)} in ${line.slice(0, 300)}`).toBe(false);
      }
    }
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('blob:')) continue;
      expect.soft(new URL(url).origin, url).toBe(ORIGIN);
      expect.soft(url, url).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });
});
