// The file route of the helpdesk (R1-25 Task 12): GET /helpdesk/candidates/<id>/files/<drive>/
// <slot> answers 303 to a signed read link of the store S (TC-R1-25-62), the events of the link
// have the client address of the trusted hop (-65), a file opens from the detail page (-74), a PRB
// user gets no file of another drive (-75), a file with no clean virus scan shows a page in place
// of the file (TC-R1-173-21), and the flow works with the keyboard alone (-80). Each
// test starts with hd.reset() and ends with it too (helpdesk-world.ts).
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { APIResponse, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import {
  NO_ACCESS,
  NO_REDIRECT,
  kindField,
  openDetail,
  pageToken,
  resultsHeading,
  search,
  session,
  signedIn,
  transitionsDone,
} from './helpdesk-pages';
import {
  CANDIDATE_VALUES,
  FILE_BYTES,
  M_HELPDESK,
  MADHYAMIK,
  helpdeskWorld,
  type HIds,
  type HelpdeskE2e,
  type SeededFile,
} from './helpdesk-world';
import { control } from './control';
import { E2E_ORIGIN, NEXT_PORT, UA } from './ports';
import { STAFF_COOKIE, type MRequest, type World } from './world';

test.afterEach(async ({ world }) => {
  await helpdeskWorld(world).reset();
});

// The pictures of R1-173 for the pull request: the test writes them only with R1_173_SCREENS set.
const PICTURES = (process.env.R1_173_SCREENS ?? '') !== '';
const PICTURES_DIR = fileURLToPath(new URL('../../../../docs/reviews/R1-173/', import.meta.url));

const DRIVE_NOT_FOUND = 'Drive not found';
const BAD_ADDRESS = 'The file address is not valid';

// HW with the part of the detail and the objects of the checked files in S.
async function filesWorld(
  world: World,
): Promise<{ hd: HelpdeskE2e; ids: HIds; files: SeededFile[] }> {
  const hd = helpdeskWorld(world);
  await hd.reset();
  const ids = await hd.hw();
  await hd.profiles(ids);
  const files = await hd.files(ids);
  await hd.kpsi26Config();
  return { hd, ids, files };
}

function filePath(id: string, driveCode: string, slot: string): string {
  return `/helpdesk/candidates/${id}/files/${driveCode}/${slot}`;
}

// The link requests of M in the running test.
async function linkCalls(world: World): Promise<MRequest[]> {
  return (await world.mRequests()).filter(
    (line) => line.path.startsWith(`${M_HELPDESK}/candidates/`) && line.path.endsWith('/link'),
  );
}

function h1Of(html: string): string | undefined {
  return /<h1>([^<]*)<\/h1>/.exec(html)?.[1];
}

async function expectPlainPage(res: APIResponse, status: number, heading: string): Promise<void> {
  const label = `${String(status)} ${heading}`;
  expect(res.status(), label).toBe(status);
  expect(res.headers().location, label).toBeUndefined();
  expect(res.headers()['cache-control'], label).toContain('no-store');
  const html = await res.text();
  expect(h1Of(html), label).toBe(heading);
  for (const value of CANDIDATE_VALUES) {
    expect(html.includes(value), `${label} has ${value}`).toBe(false);
  }
}

test('TC-R1-25-62 the file route answers 303 to a signed link of 60 s; no link for another drive or a bad path', async ({
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await filesWorld(world);
  const sa1 = await session(world, playwright, 'SA1');
  const pu1 = await session(world, playwright, 'PU1');
  try {
    // SA1: 303 to the store, no-store, no-referrer, an empty body.
    const res = await sa1.get(filePath(ids.H1, 'kpsi26', 'photo'), NO_REDIRECT);
    expect(res.status()).toBe(303);
    const headers = res.headers();
    expect(headers['cache-control']).toContain('no-store');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(await res.body()).toHaveLength(0);
    const location = headers.location ?? '';
    const link = new URL(location);
    expect(link.origin).not.toBe(E2E_ORIGIN);
    expect(link.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(link.searchParams.get('response-content-type')).toBe('image/jpeg');
    expect(await hd.linkEvents()).toHaveLength(1);

    // The Location gives the bytes of FP (no cookie: the link alone).
    const file = await fetch(location);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(FILE_BYTES.FP()))).toBe(true);

    // PU1 (helpdesk.search in kpsi26) for wbpc26: the 403 page, no Location, no event.
    const refused = await pu1.get(filePath(ids.H1, 'wbpc26', 'photo'), NO_REDIRECT);
    await expectPlainPage(refused, 403, NO_ACCESS);
    expect(await hd.linkEvents()).toHaveLength(1);

    // SA1, a bad slot: the 400 page and M gets no link request.
    const before = (await linkCalls(world)).length;
    const bad = await sa1.get(filePath(ids.H1, 'kpsi26', 'photo%2F..'), NO_REDIRECT);
    await expectPlainPage(bad, 400, BAD_ADDRESS);
    expect(await linkCalls(world)).toHaveLength(before);

    // Test-case edit 16: zz99 has the form of a drive code, so M answers 404 drive_not_found and
    // writes no event; the console shows the 404 page "Drive not found".
    const unknown = await sa1.get(filePath(ids.H1, 'zz99', 'photo'), NO_REDIRECT);
    await expectPlainPage(unknown, 404, DRIVE_NOT_FOUND);
    const calls = await linkCalls(world);
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)).toMatchObject({ method: 'GET', status: 404 });
    expect(calls.at(-1)?.path).toContain('/files/zz99/photo/link');
    expect(await hd.linkEvents()).toHaveLength(1);

    // Lead ruling (2): the slot rule of parseSlot. document.Caste goes to M (404 file_not_found),
    // Photo and video too (404 slot_not_found); the console page is "File not found".
    for (const slot of ['document.Caste', 'Photo', 'video']) {
      const answer = await sa1.get(filePath(ids.H1, 'kpsi26', slot), NO_REDIRECT);
      await expectPlainPage(answer, 404, 'File not found');
    }
    expect(await linkCalls(world)).toHaveLength(before + 4);
    expect(await hd.linkEvents()).toHaveLength(1);

    // Lead ruling (4): HEAD, POST, PUT and DELETE on the file route: 405, no call, no event.
    const mark = (await world.mRequests()).length;
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE']) {
      const answer = await sa1.fetch(filePath(ids.H1, 'kpsi26', 'photo'), {
        method,
        headers: { origin: E2E_ORIGIN },
        ...NO_REDIRECT,
      });
      expect(answer.status(), method).toBe(405);
      expect(answer.headers().allow, method).toBe('GET');
      expect(answer.headers().location, method).toBeUndefined();
    }
    expect((await world.mRequests()).slice(mark)).toEqual([]);
    expect(await hd.linkEvents()).toHaveLength(1);
  } finally {
    await sa1.dispose();
    await pu1.dispose();
  }
});

test('TC-R1-25-65 the search and the link events have the client address of the trusted hop', async ({
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await filesWorld(world);
  const sa1 = await session(world, playwright, 'SA1');
  try {
    const token = await pageToken(sa1);
    const cookieValue = (await sa1.storageState()).cookies.find(
      (item) => item.name === STAFF_COOKIE,
    )?.value;
    if (cookieValue === undefined) throw new Error('no session cookie');
    const cookie = `${STAFF_COOKIE}=${cookieValue}`;
    // The trusted proxy hop in front of the console (as TC-R1-28-65): the request goes to next
    // start with the X-Forwarded-For of the hop.
    const direct = (
      path: string,
      forwardedFor: string,
      init: RequestInit = {},
    ): Promise<Response> =>
      fetch(`http://127.0.0.1:${String(NEXT_PORT)}${path}`, {
        ...init,
        headers: {
          cookie,
          'user-agent': UA,
          'x-forwarded-for': forwardedFor,
          ...(init.headers as Record<string, string> | undefined),
        },
        redirect: 'manual',
      });
    const searchBody = JSON.stringify({ token, kind: 'mobile', value: '9876543210' });
    const searchDirect = (forwardedFor: string): Promise<Response> =>
      direct('/helpdesk/search', forwardedFor, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: E2E_ORIGIN },
        body: searchBody,
      });

    for (const forwardedFor of ['203.0.113.7', '198.51.100.9, 203.0.113.7']) {
      const searches = (await hd.searchEvents()).length;
      const links = (await hd.linkEvents()).length;
      const found = await searchDirect(forwardedFor);
      expect(found.status, forwardedFor).toBe(200);
      await found.arrayBuffer();
      const file = await direct(filePath(ids.H1, 'kpsi26', 'photo'), forwardedFor);
      expect(file.status, forwardedFor).toBe(303);
      await file.arrayBuffer();
      const searchEvents = await hd.searchEvents();
      const linkEvents = await hd.linkEvents();
      expect(searchEvents, forwardedFor).toHaveLength(searches + 1);
      expect(linkEvents, forwardedFor).toHaveLength(links + 1);
      for (const event of [searchEvents.at(-1), linkEvents.at(-1)]) {
        expect(event, forwardedFor).toMatchObject({ ip: '203.0.113.7', device: UA });
      }
    }

    // (c) A last entry that is not an IP address: 400, no 500, no event, no SQL error.
    const counts = await world.auditCounts();
    const badHop = "1.2.3.4'; drop table audit_event--";
    const badSearch = await searchDirect(badHop);
    expect(badSearch.status).toBe(400);
    await badSearch.arrayBuffer();
    const badFile = await direct(filePath(ids.H1, 'kpsi26', 'photo'), badHop);
    expect(badFile.status).toBe(400);
    await badFile.arrayBuffer();
    const table = await world.central((client) =>
      client.query<{ name: string | null }>(
        "select to_regclass('public.audit_event')::text as name",
      ),
    );
    expect(table.rows[0]?.name).toBe('audit_event');
    expect(await world.auditCounts()).toEqual(counts);
    expect((await world.mRequests()).some((line) => line.status === 500)).toBe(false);
    const logs = JSON.stringify(await world.mLog()) + (await world.consoleLog()).join('\n');
    for (const text of ['42601', 'syntax error', 'drop table']) {
      expect(logs.includes(text), text).toBe(false);
    }
  } finally {
    await sa1.dispose();
  }
});

test('TC-R1-25-74 the photo opens in a new tab and the document downloads, each with 1 event', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await filesWorld(world);
  const page = await signedIn(browser, world, 'PU1');
  try {
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', '9876543210');
    await openDetail(page, 'WBPRB26R0000001', ids.H1);
    const detailUrl = page.url();
    const html = await page.content();
    expect(html.includes('X-Amz-'), 'X-Amz- in the detail page').toBe(false);

    // The photo: a new tab with the image of FP (image/jpeg); the console page does not change.
    const photo = page.getByRole('link', { name: 'Open the photo', exact: true });
    const [popup, image] = await Promise.all([
      page.waitForEvent('popup'),
      page.context().waitForEvent('response', (response) => response.url().includes('X-Amz-')),
      photo.click(),
    ]);
    await popup.waitForLoadState();
    expect(image.frame().page()).toBe(popup);
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toBe('image/jpeg');
    expect((await image.body()).equals(Buffer.from(FILE_BYTES.FP()))).toBe(true);
    // The browser shows the image (its natural size is the size of FP: 138 x 177).
    await expect
      .poll(() =>
        popup.evaluate(() => {
          const img = document.querySelector('img');
          return img === null ? null : [img.naturalWidth, img.naturalHeight];
        }),
      )
      .toEqual([138, 177]);
    await popup.close();
    expect(page.url()).toBe(detailUrl);

    // The document: 1 download with the bytes of FD; no tab shows the PDF.
    const pagesBefore = page.context().pages().length;
    const pdf = page.getByRole('link', { name: `Download ${MADHYAMIK.en}`, exact: true });
    const [download] = await Promise.all([page.waitForEvent('download'), pdf.click()]);
    const path = await download.path();
    expect((await readFile(path)).equals(Buffer.from(FILE_BYTES.FD()))).toBe(true);
    expect(page.context().pages()).toHaveLength(pagesBefore);
    expect(page.url()).toBe(detailUrl);

    // 2 new events helpdesk.file_link_issued: photo and document.madhyamik_admit.
    const events = await hd.linkEvents();
    expect(events).toHaveLength(2);
    expect(events.map((event) => (event.new_value as { slot: string }).slot)).toEqual([
      'photo',
      'document.madhyamik_admit',
    ]);
    expect((await page.content()).includes('X-Amz-')).toBe(false);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-173-21 a file opens only after a clean virus scan; before it, a page tells the reason', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { hd, ids, files } = await filesWorld(world);
  const key = files.find((file) => file.candidate === 'H1' && file.slot === 'photo')?.objectKey;
  if (key === undefined) throw new Error('no photo of H1');
  await control.mStart({ FILES_SCAN: 'required' });
  const page = await signedIn(browser, world, 'PU1');
  try {
    await page.goto(`/helpdesk/candidates/${ids.H1}`);
    const photo = page.getByRole('link', { name: 'Open the photo', exact: true });
    const press = async (): Promise<Page> => {
      const [popup] = await Promise.all([page.waitForEvent('popup'), photo.click()]);
      await popup.waitForLoadState();
      return popup;
    };
    const expectBlocked = async (name: string, title: string, text: string): Promise<void> => {
      const popup = await press();
      await expect(popup.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(popup.getByText(text, { exact: true })).toBeVisible();
      await expect(popup.locator('img')).toHaveCount(0);
      expect(popup.url()).toBe(`${E2E_ORIGIN}${filePath(ids.H1, 'kpsi26', 'photo')}`);
      await test.step(`axe on ${name}`, () => expectNoAxeViolations(popup));
      if (PICTURES) {
        await mkdir(PICTURES_DIR, { recursive: true });
        await popup.setViewportSize({ width: 900, height: 360 });
        await popup.screenshot({ path: join(PICTURES_DIR, `${name}.png`) });
      }
      await popup.close();
    };

    await expectBlocked(
      'scan-waits',
      'The virus scan is not finished',
      'Wait some minutes, then open the file again. If you still see this page after 1 hour, tell the technical team.',
    );
    await control.fileScan(key, 'THREATS_FOUND');
    await expectBlocked(
      'file-blocked',
      'This file is dangerous and is blocked',
      'The virus scan found a threat in this file. You cannot open it. Tell the technical team.',
    );
    expect(await hd.linkEvents()).toHaveLength(0);

    await control.fileScan(key, 'NO_THREATS_FOUND');
    const opened = await press();
    await expect
      .poll(() => opened.evaluate(() => document.querySelector('img')?.naturalWidth ?? 0))
      .toBe(138);
    await opened.close();
    expect(await hd.linkEvents()).toHaveLength(1);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-25-75 a PRB user sees only the data of the drive of the grant', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { ids } = await filesWorld(world);
  const page = await signedIn(browser, world, 'PU1');
  try {
    // H1 from a mobile search: only kpsi26 and its files; no text wbpc26.
    await page.goto('/helpdesk');
    await search(page, 'Mobile number', '9876543210');
    await openDetail(page, 'WBPRB26R0000001', ids.H1);
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 2, name: 'Files of kpsi26', exact: true }),
    ).toBeVisible();
    expect((await page.content()).includes('wbpc26')).toBe(false);

    // H2 (only wbpc26) by the address bar: 404 "Candidate not found", no name of H2.
    const missing = await page.goto(`/helpdesk/candidates/${ids.H2}`);
    expect(missing?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Candidate not found');
    for (const value of ['SHAIKH RAHMAN', 'Shaikh Rahman', '9830000002', 's.rahman@example.com']) {
      expect((await page.content()).includes(value), value).toBe(false);
    }
    await transitionsDone(page);
    await test.step('axe on the 404 page', () => expectNoAxeViolations(page));

    // The file of wbpc26: 403 "You do not have access to this page".
    const refused = await page.goto(filePath(ids.H1, 'wbpc26', 'photo'));
    expect(refused?.status()).toBe(403);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    expect(page.url()).toBe(`${E2E_ORIGIN}${filePath(ids.H1, 'wbpc26', 'photo')}`);
    await test.step('axe on the 403 page', () => expectNoAxeViolations(page));
  } finally {
    await page.context().close();
  }
});

interface Focused {
  tag: string;
  name: string;
  outlineWidth: string;
  outlineStyle: string;
}

// The focused element: its name and its outline. A copy of the helper of keyboard.spec.ts (a spec
// file cannot import another spec file: it would add its tests).
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) {
      return { tag: 'body', name: '', outlineWidth: '', outlineStyle: '' };
    }
    const labels: NodeListOf<HTMLLabelElement> | null | undefined = (element as HTMLInputElement)
      .labels;
    const label: HTMLLabelElement | null = labels?.item(0) ?? null;
    const name = (
      element.getAttribute('aria-label') ??
      (label === null ? null : (label.firstChild?.textContent ?? label.textContent)) ??
      element.textContent
    )
      .replace(/\s+/g, ' ')
      .trim();
    const style = getComputedStyle(element);
    return {
      tag: element.tagName.toLowerCase(),
      name,
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
}

// Presses the key until the focused element has the name; checks the ring of 3 px on the way.
async function pressTo(page: Page, key: 'Tab' | 'Shift+Tab', name: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press(key);
    const element = await focused(page);
    if (element.tag !== 'body') {
      expect(element.outlineWidth, element.name).toBe('3px');
      expect(element.outlineStyle, element.name).not.toBe('none');
    }
    seen.push(element.name);
    if (element.name === name) return seen;
  }
  throw new Error(`no focus on "${name}" after: ${seen.join(' | ')}`);
}

test('TC-R1-25-80 the search, the detail and a file open with the keyboard alone', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const { hd, ids } = await filesWorld(world);
  const page = await signedIn(browser, world, 'SA1');
  try {
    // "Helpdesk search" from the side navigation.
    await page.goto('/');
    await pressTo(page, 'Tab', 'Helpdesk search');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk`);
    await expect(kindField(page)).toBeVisible();

    // The Tab order of /helpdesk (with no result yet): the skip link, the navigation links, the
    // fields and "Search".
    await page.goto('/helpdesk');
    await expect(kindField(page)).toBeVisible();
    // A date field has 1 Tab stop for each of its parts and its calendar button: 1 name for each
    // field.
    const order = (await pressTo(page, 'Tab', 'Search')).filter(
      (name, i, all) => i === 0 || name !== all[i - 1],
    );
    expect(order[0]).toBe('Skip to main content');
    const nav = [
      'Dashboard',
      'Drive configuration',
      'Helpdesk search',
      'Duplicate check',
      'Audit log',
    ].map((name) => order.indexOf(name));
    expect(nav.every((index, i) => index > 0 && (i === 0 || index > (nav[i - 1] ?? 0)))).toBe(true);
    const fields = order.indexOf('Search by');
    expect(fields).toBeGreaterThan(nav.at(-1) ?? 0);
    expect(order.slice(fields)).toEqual([
      'Search by',
      'Search text',
      'Date of birth (only for a name search)',
      'Search',
    ]);

    // Choose "Mobile number" with the arrow keys, type the number, select "Search" with Enter.
    await pressTo(page, 'Shift+Tab', 'Search by');
    await expect(kindField(page)).toBeFocused();
    for (let i = 0; i < 5 && (await kindField(page).inputValue()) !== 'mobile'; i += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(kindField(page)).toHaveValue('mobile');
    await pressTo(page, 'Tab', 'Search text');
    await page.keyboard.type('9876543210');
    await pressTo(page, 'Tab', 'Search');
    await page.keyboard.press('Enter');
    await expect(resultsHeading(page)).toBeFocused();

    // After "Search": the "View" link of the row.
    await pressTo(page, 'Tab', 'View WBPRB26R0000001');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk/candidates/${ids.H1}`);

    // "Open the photo" with Enter: the new tab shows the photo; then back to the detail.
    await pressTo(page, 'Tab', 'Open the photo');
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
    await expect
      .poll(() => popup.evaluate(() => document.querySelector('img')?.naturalWidth ?? 0))
      .toBe(138);
    await popup.close();
    await page.bringToFront();
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk/candidates/${ids.H1}`);
    expect(await hd.linkEvents()).toHaveLength(1);

    // "New search" (before the file links: Shift+Tab).
    await pressTo(page, 'Shift+Tab', 'New search');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${E2E_ORIGIN}/helpdesk`);
    await expect(kindField(page)).toBeVisible();
  } finally {
    await page.context().close();
  }
});
