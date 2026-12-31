// The detail page of 1 candidate (R1-25 Task 11): the headers of the helpdesk pages (TC-R1-25-61),
// the detail of H1 from a search (-73), the error states (-77), the structure of the pages (-81),
// English pages with Bengali only in data (-83) and no candidate value after the sign-out (-84).
// Each test starts with hd.reset() and ends with it too (helpdesk-world.ts).
import type { APIResponse, Page } from '@playwright/test';
import { expectConsoleNavigation, expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import {
  NO_REDIRECT,
  kindField,
  openDetail,
  pageToken,
  resultTable,
  search,
  searchOf,
  session,
  signedIn,
  transitionsDone,
  valueField,
} from './helpdesk-pages';
import { CANDIDATE_VALUES, helpdeskWorld, type HIds, type HelpdeskE2e } from './helpdesk-world';
import { tableOf, tableTexts } from './pages';
import { E2E_ORIGIN } from './ports';
import type { World } from './world';

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

const SEARCH_TITLE = 'Helpdesk search – WBPRB Admin Console';
const H1_TITLE = 'Candidate WBPRB26R0000001 – WBPRB Admin Console';
const H1_NAME = 'ANANYA MONDAL';
const H3_NAME = 'রহিম শেখ'.normalize('NFC');

// HW with the part of the detail: the profiles, the file rows and the configuration of kpsi26.
async function detailWorld(world: World): Promise<{ hd: HelpdeskE2e; ids: HIds }> {
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  await hd.profiles(ids);
  await hd.files(ids);
  await hd.kpsi26Config();
  return { hd, ids };
}

// The dt and dd texts of the profile, in order (a nested group gives its term and its rows).
async function profileTerms(page: Page): Promise<string[]> {
  return (await page.getByRole('main').locator('dl dt').allInnerTexts()).map((t) => t.trim());
}

// The value of the term of the profile (the first dd after the dt with the text).
function profileValue(page: Page, term: string) {
  return page
    .getByRole('main')
    .locator('dl > div')
    .filter({ has: page.locator(':scope > dt').and(page.getByText(term, { exact: true })) })
    .locator(':scope > dd')
    .first();
}

function expectPageHeaders(res: APIResponse, label: string, page: boolean): void {
  const headers = res.headers();
  expect(headers['cache-control'], label).toContain('no-store');
  expect(headers['x-frame-options'], label).toBe('DENY');
  expect(headers['referrer-policy'], label).toBe('no-referrer');
  expect(headers['set-cookie'], label).toBeUndefined();
  if (!page) return;
  const csp = headers['content-security-policy'] ?? '';
  const scriptSrc =
    csp
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('script-src ')) ?? '';
  expect(scriptSrc, label).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
  expect(scriptSrc, label).not.toContain("'unsafe-inline'");
}

test('TC-R1-25-61 the helpdesk pages and the search answer have the headers of the console', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const { ids } = await detailWorld(world);
  const sa1 = await session(world, playwright, 'SA1');
  try {
    const form = await sa1.get('/helpdesk', NO_REDIRECT);
    expect(form.status()).toBe(200);
    expectPageHeaders(form, 'GET /helpdesk', true);

    // Test-case edit 12 (P11): the search is POST /helpdesk/search, a JSON answer on no new URL.
    const token = await pageToken(sa1);
    const done = await searchOf(sa1, { token, kind: 'mobile', value: '9876543210' });
    expect(done.status()).toBe(200);
    expect(done.headers().location).toBeUndefined();
    expect(done.headers()['content-type']).toContain('application/json');
    expect(done.url()).toBe(`${E2E_ORIGIN}/helpdesk/search`);
    expectPageHeaders(done, 'POST /helpdesk/search', false);

    const detail = await sa1.get(`/helpdesk/candidates/${ids.H1}`, NO_REDIRECT);
    expect(detail.status()).toBe(200);
    expectPageHeaders(detail, 'GET /helpdesk/candidates/<id(H1)>', true);
    expect(await detail.text()).toContain(`<title>${H1_TITLE}</title>`);
  } finally {
    await sa1.dispose();
  }
});

test('TC-R1-25-73 the detail of H1 shows the profile, the applications and the file links', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await detailWorld(world);
  const page = await signedIn(browser, world, 'SA1');
  try {
    // The store requests of the page (no file loads with the page).
    const fileRequests: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.includes('/files/') || url.search.includes('X-Amz-')) {
        fileRequests.push(url.pathname);
      }
    });
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', '9876543210');
    await openDetail(page, 'WBPRB26R0000001', ids.H1);
    await expect(page).toHaveTitle(H1_TITLE);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1_NAME);
    await expect(main.getByText('Read only', { exact: true })).toBeVisible();

    // The profile: the full values, the Aadhaar number only with the last 4 digits.
    await expect(main.getByRole('heading', { level: 2, name: 'Profile' })).toBeVisible();
    await expect(profileValue(page, 'Mobile')).toHaveText('+91 98765 43210');
    await expect(profileValue(page, 'E-mail')).toHaveText('ananya.mondal@example.com');
    await expect(profileValue(page, 'Aadhaar number')).toHaveText('XXXX XXXX 0124');
    await expect(profileValue(page, 'Date of birth')).toHaveText('14 Aug 2003');
    await expect(profileValue(page, "Father's name")).toHaveText('SUBRATA MONDAL');
    const terms = await profileTerms(page);
    for (const label of [
      'Profile version',
      'Name',
      'Date of birth',
      "Father's name",
      "Mother's name",
      'Gender',
      'Category',
      'Mobile',
      'E-mail',
      'Aadhaar number',
      'Address',
      'Education',
      'Languages',
      'Complete sections',
    ]) {
      expect(terms, label).toContain(label);
    }
    expect(await main.innerText()).not.toContain('234567890124');

    // The applications, in the order of the answer.
    const table = tableOf(page, 'Applications');
    expect(await tableTexts(table)).toEqual({
      head: ['Drive', 'Application number', 'Application state', 'Payment state', 'Last change'],
      rows: [
        ['wbpc26', 'Not given yet', 'Draft', 'Not given', '16 Dec 2026, 13:30 IST'],
        ['kpsi26', 'KS26000001', 'Submitted', 'Not required', '15 Dec 2026, 15:30 IST'],
      ],
    });

    // The files of each drive.
    const kpsi = main.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: 'Files of kpsi26' }),
    });
    await expect(kpsi.getByRole('link')).toHaveText([
      'Open the photo',
      'Open the signature',
      'Download Madhyamik admit card',
    ]);
    const base = `/helpdesk/candidates/${ids.H1}/files/kpsi26`;
    const hrefs = await kpsi
      .getByRole('link')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(hrefs).toEqual([
      `${base}/photo`,
      `${base}/signature`,
      `${base}/document.madhyamik_admit`,
    ]);
    const wbpc = main.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: 'Files of wbpc26' }),
    });
    await expect(wbpc).toContainText('No files');
    await expect(wbpc.getByRole('link')).toHaveCount(0);

    // No form control; the only links of the content are the page strip, "New search" and the files.
    for (const tag of ['input', 'textarea', 'select', 'button', 'form', 'img']) {
      await expect(main.locator(tag), tag).toHaveCount(0);
    }
    await expect(main.getByRole('link')).toHaveText([
      'Helpdesk search',
      'New search',
      'Open the photo',
      'Open the signature',
      'Download Madhyamik admit card',
    ]);
    await expect(main.getByRole('link', { name: 'New search' })).toHaveAttribute(
      'href',
      '/helpdesk',
    );
    expect(fileRequests).toEqual([]);
    // 1 read event for the detail.
    await expect.poll(async () => (await hd.readEvents()).length).toBe(1);
    await transitionsDone(page);
    await expectNoAxeViolations(page);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-77 the error states show a notice with no technical detail', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await detailWorld(world);
  const page = await signedIn(browser, world, 'SA1');
  try {
    // (a) The audit event cannot be written: the search gives the notice with the request ID.
    await page.goto('/helpdesk');
    await hd.auditInsert(false);
    try {
      await kindField(page).selectOption({ label: 'Mobile number' });
      await valueField(page).fill('9876543210');
      await page.getByRole('main').getByRole('button', { name: 'Search', exact: true }).click();
      const notice = page
        .getByRole('main')
        .locator('.rb-notice')
        .filter({ hasText: 'The search cannot be done now. Try again later.' });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(/Request ID: [0-9a-f-]{36}/);
      await expect(resultTable(page)).toHaveCount(0);
      const text = await page.getByRole('main').innerText();
      for (const technical of ['internal_error', '    at ', 'SQL', 'insert into', 'audit_event']) {
        expect(text.includes(technical), technical).toBe(false);
      }
      await expect(kindField(page)).toHaveValue('mobile');
      await expect(valueField(page)).toHaveValue('9876543210');
      await transitionsDone(page);
      await expectNoAxeViolations(page);
    } finally {
      await hd.auditInsert(true);
    }

    // (b) kpc26 is ready but its port is closed.
    await hd.closedDrive(ids);
    await page.goto(`/helpdesk/candidates/${ids.H2}`);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('SHAIKH RAHMAN');
    await expect(profileValue(page, 'Mobile')).toHaveText('+91 98300 00002');
    const wbpc = main.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: 'Files of wbpc26' }),
    });
    await expect(wbpc.getByRole('link')).toHaveText(['Open the photo']);
    const kpc = main.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: 'Files of kpc26' }),
    });
    await expect(kpc).toContainText(
      'The files of drive kpc26 cannot be shown now. Try again later.',
    );
    await expect(kpc.getByRole('link')).toHaveCount(0);
    const text = await main.innerText();
    for (const technical of ['ECONNREFUSED', '127.0.0.1', 'prb_drive_kpc26', 'internal_error']) {
      expect(text.includes(technical), technical).toBe(false);
    }
    await transitionsDone(page);
    await expectNoAxeViolations(page);
  } finally {
    await page.context().close();
  }
});

// The problems of the structure of the page (the pattern of TC-R1-26-76).
function structureProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) =>
      Number(h.tagName.slice(1)),
    );
    levels.forEach((level, i) => {
      const before = i === 0 ? 0 : (levels[i - 1] ?? 0);
      if (level > before + 1) {
        problems.push(`heading level ${String(level)} after ${String(before)}`);
      }
    });
    for (const control of Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        'main input:not([type="hidden"]), main select, main textarea',
      ),
    )) {
      const visible = Array.from(control.labels ?? []).some(
        (label) => label.checkVisibility() && label.textContent.trim() !== '',
      );
      if (!visible) problems.push(`no visible label: ${control.id}`);
    }
    for (const table of Array.from(document.querySelectorAll('table'))) {
      const caption = (table.querySelector('caption')?.textContent ?? '').trim();
      if (caption === '') problems.push('table with no caption');
      for (const th of Array.from(table.querySelectorAll('thead th'))) {
        if (th.getAttribute('scope') !== 'col') problems.push(`thead th: ${th.textContent}`);
      }
    }
    return problems;
  });
}

async function expectStructure(page: Page, title: string): Promise<void> {
  await expect(page).toHaveTitle(title);
  await expect(page.locator('h1')).toHaveCount(1);
  for (const role of ['banner', 'main', 'contentinfo'] as const) {
    await expect(page.getByRole(role), `${title} ${role}`).toHaveCount(1);
  }
  await expectConsoleNavigation(page, title);
  expect(await structureProblems(page), title).toEqual([]);
}

test('TC-R1-25-81 the results and the detail have 1 h1, ordered headings and landmarks', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const { ids } = await detailWorld(world);
  const page = await signedIn(browser, world, 'SA1');
  try {
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', '9876543210');
    await expectStructure(page, SEARCH_TITLE);
    await expect(page.getByRole('main').getByRole('search')).toHaveCount(1);
    await expect(resultTable(page).locator('caption')).toHaveText('1 candidate found');

    await openDetail(page, 'WBPRB26R0000001', ids.H1);
    await expectStructure(page, H1_TITLE);
    // The profile is a dl.
    const profile = page
      .getByRole('main')
      .locator('section')
      .filter({
        has: page.getByRole('heading', { level: 2, name: 'Profile' }),
      });
    await expect(profile.locator('dl').first()).toBeVisible();
    await expect(page.getByRole('main').locator('h2')).toHaveText([
      'Profile',
      'Applications',
      'Files of wbpc26',
      'Files of kpsi26',
      'Contact change requests of this candidate',
    ]);
  } finally {
    await page.context().close();
  }
});

// Outside the main part, only the Bengali name of the board in the brand of the console shell
// (R1-24) has lang="bn": it is a part of the shell, not a text of this item.
async function expectShellBengaliOnlyBrand(page: Page, label: string): Promise<void> {
  const outside = await page
    .locator('[lang="bn"]')
    .evaluateAll((all): string[] =>
      all
        .filter((element) => element.closest('main') === null)
        .map((element) => element.getAttribute('class') ?? ''),
    );
  expect(outside, label).toEqual(['rb-brand-name-bn rb-brand-sub']);
}

test('TC-R1-25-83 the pages are English; Bengali only in the data values', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const { ids } = await detailWorld(world);
  const page = await signedIn(browser, world, 'SA1');
  const bengaliOnly = async (label: string): Promise<void> => {
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const marked = await page
      .getByRole('main')
      .locator('[lang="bn"]')
      .evaluateAll((all) => all.map((element) => element.textContent.trim()));
    expect(marked.length, label).toBeGreaterThan(0);
    for (const text of marked) expect(text, label).toBe(H3_NAME);
    await expectShellBengaliOnlyBrand(page, label);
    // No language switch.
    await expect(page.getByRole('link', { name: /বাংলা|Bengali|Language/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /বাংলা|Bengali|Language/ })).toHaveCount(0);
  };
  try {
    await page.goto('/helpdesk');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('main').locator('[lang="bn"]')).toHaveCount(0);
    await expectShellBengaliOnlyBrand(page, '/helpdesk');

    await search(page, 'Name and date of birth', H3_NAME, '1998-05-02');
    await bengaliOnly('results');

    await openDetail(page, 'WBPRB26R0000003', ids.H3);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H3_NAME);
    await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'bn');
    await expect(profileValue(page, 'Aadhaar number')).toHaveText('Cannot be read');
    await bengaliOnly('detail');
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-84 after the sign-out no step shows a candidate value', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const { ids } = await detailWorld(world);
  const page = await signedIn(browser, world, 'PU1');
  const noCandidateValue = async (label: string): Promise<void> => {
    await expect(page, label).toHaveURL(/\/sign-in(\?|$)/);
    const text = await page.locator('body').innerText();
    for (const value of CANDIDATE_VALUES) {
      expect(text.includes(value), `${label}: ${value}`).toBe(false);
    }
  };
  try {
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', '9876543210');
    await openDetail(page, 'WBPRB26R0000001', ids.H1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(H1_NAME);

    await page.getByRole('banner').getByRole('link', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-out$/);
    await page.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?notice=signed-out`);

    await page.goBack();
    await noCandidateValue('back 1');
    await page.goBack();
    await noCandidateValue('back 2');

    const path = `/helpdesk/candidates/${ids.H1}`;
    await page.goto(path);
    await expect(page).toHaveURL(`${E2E_ORIGIN}/sign-in?returnTo=${encodeURIComponent(path)}`);
    await noCandidateValue('address bar');
  } finally {
    await page.context().close();
  }
});
