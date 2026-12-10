// The page helpers of the admin console tests. Tasks 9 and 10 of R1-24 add the helpers of the
// sign-in and dashboard screens here.
import { expect, type Page } from '@playwright/test';
import type { SeedName, World } from './world';

// Step 1 of "Sign in X in the browser": /sign-in, the e-mail and the password, "Sign in". The
// page then shows /sign-in/code (or /sign-in/set-up for an account with no 2FA).
export async function stepOneInBrowser(
  page: Page,
  world: World,
  name: SeedName,
  password?: string,
): Promise<void> {
  const account = world.seeded(name);
  if (!page.url().startsWith('http') || new URL(page.url()).pathname !== '/sign-in') {
    await page.goto('/sign-in');
  }
  await page.getByLabel('E-mail address').fill(account.email);
  await page
    .getByRole('textbox', { name: 'Password', exact: true })
    .fill(password ?? account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in\/(code|set-up)/);
}

// "Sign in X in the browser" of the test-case file: step 1, then the current code and "Continue".
// The page then shows the first page of the account.
export async function signInInBrowser(page: Page, world: World, name: SeedName): Promise<void> {
  await stepOneInBrowser(page, world, name);
  await page.getByRole('textbox', { name: 'Code', exact: true }).fill(await world.code(name));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
}
