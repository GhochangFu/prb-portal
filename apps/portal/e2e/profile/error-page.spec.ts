// The error page of the portal (design §16: an error answer shows no technical detail; all text
// comes from en.json and bn.json).
import { readFileSync } from 'node:fs';
import { A1 } from './world';
import { expect, test } from './fixtures';

type Messages = Record<string, string>;

// The text of the key in en.json or bn.json.
function message(lang: 'en' | 'bn', key: string): string {
  const file = new URL(`../../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  const value = (JSON.parse(readFileSync(file, 'utf8')) as Messages)[key];
  if (value === undefined) throw new Error(`no key ${key} in ${lang}.json`);
  return value;
}

// The texts of the built-in error pages of Next.js and of a technical error.
const TECHNICAL = [
  'digest',
  'Digest',
  'Application error',
  'server-side exception',
  'Internal Server Error',
  'candidate_api',
];

test('R1-12 base: an error of C shows the error page of the portal in the language of the path, with no technical detail', async ({
  page,
  world,
}) => {
  await world.seedAccount(A1);
  await world.logIn(page, A1);
  await world.api(page).full();
  // Each GET of the profile from C now gives 500.
  await world.breakProfileRead();
  expect((await page.request.get('/candidate/v1/profile')).status()).toBe(500);

  for (const [path, lang] of [
    ['/profile', 'en'],
    ['/bn/profile', 'bn'],
  ] as const) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(500);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(
      page.getByRole('heading', { level: 1, name: message(lang, 'error.serverTitle') }),
    ).toBeVisible();
    await expect(page.getByText(message(lang, 'error.serverBody'))).toBeVisible();
    await expect(page.getByRole('link', { name: message(lang, 'error.home') })).toHaveAttribute(
      'href',
      lang === 'en' ? '/' : '/bn',
    );
    // The page shows no technical detail. The main content has no profile data (since R1-44 the
    // header of a logged-in page shows the name of the candidate).
    const shown = await page.locator('body').innerText();
    for (const word of TECHNICAL) {
      expect(shown, `${path}: ${word}`).not.toContain(word);
    }
    const main = await page.locator('main').innerText();
    for (const word of ['ANANYA', 'XXXX']) {
      expect(main, `${path}: ${word}`).not.toContain(word);
    }
  }
});
