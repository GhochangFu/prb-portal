// The pair page of the duplicate check (R1-26 Task 12): the 2 candidates side by side with only the
// fields of the match rule, the confirm and the refusal of a PRB user, the unlink of a PRB admin,
// the form errors, and the page after a decision or an unlink of another staff member (409). Each
// test starts with dup.reset() (duplicate-world.ts) and ends with it too.
import { type Locator, type Page } from '@playwright/test';
import { R1, RB, T26, U1, duplicateWorld, type SeedCandidate } from './duplicate-world';
import { field, openPair, pairLink, pairUrl, sameQuery } from './duplicate-pages';
import { expect, test } from './fixtures';
import { navLinks, signInInBrowser, tableOf, tableTexts } from './pages';
import type { SeedName, World } from './world';

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

// The time of T26 on the pages.
const AT_T26 = '15 Dec 2026, 15:30:00 IST';

// The value of the term of a dl in the scope.
function valueOf(scope: Locator, term: string): Locator {
  return scope
    .locator('dt')
    .getByText(term, { exact: true })
    .locator('xpath=following-sibling::dd[1]');
}

function main(page: Page): Locator {
  return page.getByRole('main');
}

function region(page: Page, name: string): Locator {
  return page.getByRole('region', { name, exact: true });
}

// The notice after an action: it has the text and the focus.
async function expectNotice(page: Page, text: string): Promise<void> {
  const notice = main(page).getByRole('status');
  await expect(notice).toHaveText(text);
  await expect(notice).toBeFocused();
}

// No action form on the page.
async function expectNoForm(page: Page): Promise<void> {
  for (const name of [
    'Confirm: same person',
    'Refuse: not the same person',
    'Unlink the 2 accounts',
  ]) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }
  await expect(main(page).locator('form')).toHaveCount(0);
}

// The 2 candidates in the order of the registration number (Candidate 1, Candidate 2).
function inOrder(x: SeedCandidate, y: SeedCandidate): [SeedCandidate, SeedCandidate] {
  return x.registrationNo < y.registrationNo ? [x, y] : [y, x];
}

async function signIn(page: Page, world: World, name: SeedName): Promise<void> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  await signInInBrowser(page, world, name);
}

// The ErrorSummary of the page.
function summary(page: Page): Locator {
  return main(page).getByRole('alert');
}

test('TC-R1-26-60 the pair page shows the 2 candidates side by side with only the fields of the match rule', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c1, c2] = [await dup.named('C1'), await dup.named('C2')];
  const id = await dup.entry(c1, c2, { detectedAt: '2026-12-08T10:00:00.000Z' });
  await signIn(page, world, 'PU4');
  await page.goto('/duplicates?age=7');
  const [p1, p2] = inOrder(c1, c2);
  await openPair(page, pairLink(page, p1.registrationNo, p2.registrationNo), id);

  await expect(page).toHaveURL(pairUrl(id));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Duplicate pair');
  await expect(valueOf(main(page), 'State')).toHaveText('Open');
  await expect(valueOf(main(page), 'Detected')).toHaveText('8 Dec 2026, 15:30:00 IST');
  await expect(valueOf(main(page), 'Score')).toHaveText('95 of 100');

  const fathers: Record<string, string> = {
    'ANANYA MONDAL': 'SUBRATA MONDAL',
    'ANANYA MANDAL': 'SUBRATA MANDAL',
  };
  const { head, rows } = await tableTexts(tableOf(page, 'The 2 candidate accounts'));
  expect(head).toEqual(['Field', 'Candidate 1', 'Candidate 2', 'Match']);
  expect(rows).toEqual([
    ['Registration number', p1.registrationNo, p2.registrationNo, 'Not compared'],
    ['Name', p1.name, p2.name, 'Yes'],
    ['Date of birth', '14 Aug 2003', '14 Aug 2003', 'Yes'],
    ["Father's name", fathers[p1.name] ?? '', fathers[p2.name] ?? '', 'Yes'],
    ["Mother's name", 'MITA MONDAL', 'MITA MONDAL', 'Yes'],
  ]);
  await expect(region(page, 'Decision')).toContainText('No decision yet.');
  await expect(field(page, 'Reason for the confirm')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm: same person' })).toBeVisible();
  await expect(field(page, 'Reason for the refusal')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refuse: not the same person' })).toBeVisible();
  await expect(field(page, 'Reason for the unlink')).toHaveCount(0);

  // Only the data that the task needs (design §10): no mobile number, e-mail address, time of the
  // registration (T26), Aadhaar, address, gender or category.
  const text = await main(page).innerText();
  for (const absent of [
    '98765000',
    '@example.test',
    '15 Dec 2026',
    'Mobile',
    'E-mail',
    'Aadhaar',
    'Address',
    'Gender',
    'Category',
  ]) {
    expect(text.includes(absent), absent).toBe(false);
  }

  await page.getByRole('link', { name: 'Back to the queue' }).click();
  await expect(page).toHaveURL(/\/duplicates\?/);
  const back = new URL(page.url());
  expect(back.pathname).toBe('/duplicates');
  expect(back.searchParams.get('age')).toBe('7');
  expect(back.searchParams.get('status')).toBe('open');
});

test('TC-R1-26-61 a confirm links the 2 accounts and shows the decision', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await signIn(page, world, 'PU4');
  await page.goto(`/duplicates/${id}`);

  await field(page, 'Reason for the confirm').fill(R1);
  await page.getByRole('button', { name: 'Confirm: same person' }).click();

  await expect(page).toHaveURL(pairUrl(id, 'confirmed'));
  await expectNotice(page, 'The 2 accounts are linked.');
  await expect(valueOf(main(page), 'State')).toHaveText('Same person (linked)');
  const decision = region(page, 'Decision');
  await expect(valueOf(decision, 'Decision')).toHaveText('Same person');
  await expect(valueOf(decision, 'Decided by')).toHaveText('MOUMITA SEN');
  await expect(valueOf(decision, 'Decided at')).toHaveText(AT_T26);
  await expect(valueOf(decision, 'Reason')).toHaveText(R1);
  await expectNoForm(page);

  expect((await dup.entryRow(id))?.status).toBe('duplicate');
  const link = await dup.linkRow(id);
  expect(link).toBeDefined();
  expect(link?.unlinked_at).toBeNull();
  const events = await world.auditEvents('duplicate.decide');
  expect(events).toHaveLength(1);
  expect(events[0]?.actor_id).toBe(world.seeded('PU4').id);
});

test('TC-R1-26-62 a refusal with a Bengali reason', async ({ page, world, playwright }) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c8, c9] = [await dup.named('C8'), await dup.named('C9')];
  const id = await dup.entry(c8, c9);
  await signIn(page, world, 'PU4');
  await page.goto(`/duplicates/${id}`);

  await field(page, 'Reason for the refusal').fill(RB);
  await page.getByRole('button', { name: 'Refuse: not the same person' }).click();

  await expect(page).toHaveURL(pairUrl(id, 'refused'));
  await expectNotice(page, 'The pair is saved as not the same person.');
  await expect(valueOf(main(page), 'State')).toHaveText('Not the same person');
  const reason = valueOf(region(page, 'Decision'), 'Reason').locator('[lang="bn"]');
  await expect(reason).toHaveText(RB);
  expect(await reason.evaluate((element) => element.textContent)).toBe(RB);
  const names = tableOf(page, 'The 2 candidate accounts').locator('[lang="bn"]');
  const bengali = await names.allInnerTexts();
  expect(bengali).toContain('অনন্যা মণ্ডল');
  expect(bengali).toContain('অনন্যা মন্ডল');

  expect(await dup.linkRow(id)).toBeUndefined();
  expect((await dup.entryRow(id))?.decision_reason).toBe(RB);
});

test('TC-R1-26-63 a confirm with no reason or a too long reason shows the error', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await signIn(page, world, 'PU4');
  await page.goto(`/duplicates/${id}`);

  const reason = field(page, 'Reason for the confirm');
  for (const [text, message] of [
    ['', 'Enter the reason'],
    ['a'.repeat(1001), 'The reason must be 1000 characters or fewer'],
  ] as const) {
    await reason.fill(text);
    await page.getByRole('button', { name: 'Confirm: same person' }).click();
    await expect(summary(page).getByRole('heading')).toHaveText('There is a problem');
    await expect(summary(page).getByRole('link')).toHaveText([message]);
    await expect(summary(page)).toBeFocused();
    await expect(page).toHaveTitle(/^Error: /);
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    const describedBy = (await reason.getAttribute('aria-describedby')) ?? '';
    await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(message);
  }

  expect((await dup.entryRow(id))?.status).toBe('open');
  expect(await world.auditEvents('duplicate.decide')).toHaveLength(0);
});

test('TC-R1-26-64 a PRB admin sees no decision form and unlinks a confirmed pair', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c1, c2, c3, c4] = [
    await dup.named('C1'),
    await dup.named('C2'),
    await dup.named('C3'),
    await dup.named('C4'),
  ];
  const id12 = await dup.entry(c1, c2);
  const id34 = await dup.entry(c3, c4);
  await dup.decide('PU4', id12, 'duplicate');
  await signIn(page, world, 'PA1');

  await expect(navLinks(page)).toHaveText([
    'Dashboard',
    'Drive configuration',
    'Duplicate check',
    'Held applications',
    'Contact changes',
    'Messages',
    'Master data',
    'Audit log',
  ]);
  const menu = navLinks(page).filter({ hasText: 'Duplicate check' });
  await expect(async () => {
    if (new URL(page.url()).pathname !== '/duplicates') await menu.click();
    await expect(page).toHaveURL(/\/duplicates$/, { timeout: 1000 });
  }).toPass();

  const [p3, p4] = inOrder(c3, c4);
  await openPair(page, pairLink(page, p3.registrationNo, p4.registrationNo), id34);
  await expect(valueOf(main(page), 'State')).toHaveText('Open');
  await expectNoForm(page);

  await page.goto('/duplicates');
  await field(page, 'State').selectOption({ label: 'Same person (linked)' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/status=duplicate/);
  const [p1, p2] = inOrder(c1, c2);
  await openPair(page, pairLink(page, p1.registrationNo, p2.registrationNo), id12);
  await expect(field(page, 'Reason for the unlink')).toBeVisible();
  await expect(field(page, 'Reason for the confirm')).toHaveCount(0);

  await field(page, 'Reason code').selectOption({ label: 'Different persons' });
  await field(page, 'Reason for the unlink').fill(U1);
  await page.getByRole('button', { name: 'Unlink the 2 accounts' }).click();

  // The filter of the queue stays in the query (TC-R1-26-83).
  await expect(page).toHaveURL(pairUrl(id12, 'unlinked', { status: 'duplicate' }));
  await expectNotice(page, 'The 2 accounts are unlinked.');
  await expect(valueOf(main(page), 'State')).toHaveText('Not the same person (unlinked)');
  const decision = region(page, 'Decision');
  await expect(valueOf(decision, 'Decision')).toHaveText('Same person');
  await expect(valueOf(decision, 'Decided by')).toHaveText('MOUMITA SEN');
  await expect(valueOf(decision, 'Reason')).toHaveText(R1);
  const unlink = region(page, 'Unlink');
  await expect(valueOf(unlink, 'Unlinked by')).toHaveText('ANITA ROY');
  await expect(valueOf(unlink, 'Unlinked at')).toHaveText(AT_T26);
  await expect(valueOf(unlink, 'Reason code')).toHaveText('Different persons');
  await expect(valueOf(unlink, 'Reason')).toHaveText(U1);
  await expectNoForm(page);
});

test('TC-R1-26-65 an unlink of a pair that stays linked through other pairs says so', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c1, c2, c10] = [await dup.named('C1'), await dup.named('C2'), await dup.named('C10')];
  const id12 = await dup.entry(c1, c2);
  const id210 = await dup.entry(c2, c10);
  const id110 = await dup.entry(c1, c10);
  for (const id of [id12, id210, id110]) await dup.decide('PU4', id, 'duplicate');
  await signIn(page, world, 'PA1');
  await page.goto(`/duplicates/${id12}`);

  await field(page, 'Reason code').selectOption({ label: 'Wrong decision' });
  await field(page, 'Reason for the unlink').fill(U1);
  await page.getByRole('button', { name: 'Unlink the 2 accounts' }).click();

  await expectNotice(
    page,
    'The 2 accounts are unlinked. They are still linked through other confirmed pairs.',
  );
  await expect(valueOf(region(page, 'Unlink'), 'Reason code')).toHaveText('Wrong decision');
});

test('TC-R1-26-66 an unlink with no reason code and no reason shows 2 errors', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await dup.decide('PU4', id, 'duplicate');
  await signIn(page, world, 'PA1');
  await page.goto(`/duplicates/${id}`);

  await page.getByRole('button', { name: 'Unlink the 2 accounts' }).click();
  await expect(summary(page).getByRole('link')).toHaveText([
    'Select a reason code',
    'Enter the reason',
  ]);
  await expect(summary(page)).toBeFocused();
  await expect(field(page, 'Reason code')).toHaveAttribute('aria-invalid', 'true');
  await expect(field(page, 'Reason for the unlink')).toHaveAttribute('aria-invalid', 'true');

  await field(page, 'Reason code').selectOption({ label: 'Other' });
  await page.getByRole('button', { name: 'Unlink the 2 accounts' }).click();
  await expect(summary(page).getByRole('link')).toHaveText(['Enter the reason']);
  await expect(summary(page)).toBeFocused();

  const link = await dup.linkRow(id);
  expect(link?.unlinked_at).toBeNull();
  expect(await world.auditEvents('duplicate.unlink')).toHaveLength(0);
});

test('TC-R1-26-67 a confirm after another decision shows the current decision', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await signIn(page, world, 'PU4');
  await page.goto(`/duplicates/${id}`);
  await expect(page.getByRole('button', { name: 'Confirm: same person' })).toBeVisible();

  await dup.decide('SA1', id, 'not_duplicate', U1, T26);
  await field(page, 'Reason for the confirm').fill(R1);
  await page.getByRole('button', { name: 'Confirm: same person' }).click();

  await expect(page).toHaveURL(pairUrl(id, 'already-decided'));
  await expectNotice(page, 'This pair was already decided. The page shows the current decision.');
  await expect(valueOf(main(page), 'State')).toHaveText('Not the same person');
  const decision = region(page, 'Decision');
  await expect(valueOf(decision, 'Decided by')).toHaveText('RINA DAS');
  await expect(valueOf(decision, 'Reason')).toHaveText(U1);
  await expectNoForm(page);
  expect(await dup.linkRow(id)).toBeUndefined();
  expect(await world.auditEvents('duplicate.decide')).toHaveLength(1);
});

test('TC-R1-26-68 an unlink after another unlink shows the current state', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await dup.decide('PU4', id, 'duplicate');
  await signIn(page, world, 'PA1');
  await page.goto(`/duplicates/${id}`);
  await expect(page.getByRole('button', { name: 'Unlink the 2 accounts' })).toBeVisible();

  await dup.unlink('SA1', id, { reasonCode: 'data_entry_error', reason: 'Wrong data' });
  await field(page, 'Reason code').selectOption({ label: 'Different persons' });
  await field(page, 'Reason for the unlink').fill(U1);
  await page.getByRole('button', { name: 'Unlink the 2 accounts' }).click();

  await expect(page).toHaveURL(pairUrl(id, 'not-linked'));
  await expectNotice(page, 'This pair is not linked now. The page shows the current state.');
  await expect(valueOf(main(page), 'State')).toHaveText('Not the same person (unlinked)');
  const unlink = region(page, 'Unlink');
  await expect(valueOf(unlink, 'Unlinked by')).toHaveText('RINA DAS');
  await expect(valueOf(unlink, 'Reason code')).toHaveText('Data entry error');
  await expect(valueOf(unlink, 'Reason')).toHaveText('Wrong data');
  await expectNoForm(page);
  expect(await world.auditEvents('duplicate.unlink')).toHaveLength(1);
});

test('TC-R1-26-83 "Back to the queue" keeps the queue filters after a confirm', async ({
  page,
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const [c1, c2] = [await dup.named('C1'), await dup.named('C2')];
  const id = await dup.entry(c1, c2, { detectedAt: '2026-12-08T10:00:00.000Z' });
  await signIn(page, world, 'PU4');
  await page.goto('/duplicates?status=open&age=7');
  const [p1, p2] = inOrder(c1, c2);
  await openPair(page, pairLink(page, p1.registrationNo, p2.registrationNo), id);

  await field(page, 'Reason for the confirm').fill(R1);
  await page.getByRole('button', { name: 'Confirm: same person' }).click();
  const queue = { status: 'open', age: '7' };
  await expect(page).toHaveURL(pairUrl(id, 'confirmed', queue));
  await expectNotice(page, 'The 2 accounts are linked.');

  const back = page.getByRole('link', { name: 'Back to the queue' });
  const href = new URL((await back.getAttribute('href')) ?? '', page.url());
  expect(href.origin).toBe(new URL(page.url()).origin);
  expect(href.pathname).toBe('/duplicates');
  expect(sameQuery(href.searchParams, new URLSearchParams(queue))).toBe(true);
  await back.click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/duplicates' && sameQuery(url.searchParams, new URLSearchParams(queue)),
  );
});

test('TC-R1-152-68 a pair that opened again shows the note and the earlier unlink', async ({
  page,
  world,
  playwright,
}) => {
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const id = await dup.entry(await dup.named('C1'), await dup.named('C2'));
  await dup.decide('SA1', id, 'duplicate');
  await dup.unlink('SA1', id);
  await dup.reopen(id);
  await signIn(page, world, 'PU4');
  await page.goto(`/duplicates/${id}`);
  await expect(main(page)).toContainText(
    'Staff decided before that these are 2 different persons.',
  );
  await expect(valueOf(main(page), 'Reason')).toHaveText(U1);
  await expect(page.getByRole('button', { name: 'Confirm: same person' })).toBeVisible();
});
