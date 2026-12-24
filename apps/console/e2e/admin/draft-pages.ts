// The states of the draft pages that the accessibility test and the screenshots use (R1-108 Task 8).
// Test support (no test).
import type { Page } from '@playwright/test';
import { DRAFTS, type DraftWorld, R, S1 } from './draft-world';
import { expect } from './fixtures';
import { hydrated } from './master-world';
import { ORIGIN } from './world';

/** 3 posts. The total of the second and the code of the third are wrong. */
export const THREE_POSTS = [
  { code: 'con', nameEn: 'Constable', nameBn: 'কনস্টেবল', total: 100 },
  { code: 'lcon', nameEn: 'Lady Constable', nameBn: 'মহিলা কনস্টেবল', total: -1 },
  { code: 'D V', nameEn: 'Driver', nameBn: 'চালক', total: 40 },
];
/** The inputs of the 2 errors of THREE_POSTS, in the order of the page. */
export const WRONG_FIELDS = ['post-1-total', 'post-2-code'];

export interface DraftPaths {
  /** D1 with THREE_POSTS. */
  wrong: string;
  /** A draft of S1: 2 posts, a seat matrix, 1 document and 1 declaration. */
  good: string;
}

/** Saves a part through the route of the admin group, as another client can do. */
export async function saveByApi(page: Page, draft: string, body: object): Promise<void> {
  const answer = await page.request.post(
    `/admin/v1/drive-drafts/${draft.slice(DRAFTS.length + 1)}/basic`,
    { headers: { origin: ORIGIN }, data: body },
  );
  if (answer.status() !== 200) {
    throw new Error(`save a draft: ${String(answer.status())} ${await answer.text()}`);
  }
}

export async function makeDrafts(page: Page, drafts: DraftWorld): Promise<DraftPaths> {
  const wrong = `${DRAFTS}/${await drafts.startDraft(page, R, 'kp_cons_2027')}`;
  await saveByApi(page, wrong, {
    revision: 1,
    part: 'posts',
    posts: THREE_POSTS.map((post) => ({ from: null, ...post })),
  });
  const good = await drafts.startDraft(page, S1, 'kp_si_2027');
  await drafts.addDocumentAndDeclaration(good);
  return { wrong, good: `${DRAFTS}/${good}` };
}

/**
 * The plain page of a conflict: another client saved the names after the page was read. `other` is a
 * page of the person who saved them.
 */
export async function openConflict(page: Page, draft: string, other: Page = page): Promise<void> {
  await page.goto(draft);
  const form = page.locator('form', { has: page.locator('[id="names-nameEn"]') });
  const revision = Number(await form.locator('input[name="revision"]').inputValue());
  const names = { nameEn: 'KP Constable 2027', nameBn: 'কেপি কনস্টেবল ২০২৭' };
  await saveByApi(other, draft, {
    revision,
    part: 'names',
    names: { ...names, advertisementNo: 'KP/01/2027' },
  });
  await page.locator('[id="names-nameEn"]').fill('Constable of Kolkata Police 2027');
  await hydrated(page, 'Save the names');
  await page.getByRole('button', { name: 'Save the names', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This draft changed after you opened it',
  );
}

/** The plain page of a refused save. submit() sends the form with no check of the script. */
export async function openRefused(page: Page, draft: string): Promise<void> {
  await page.goto(draft);
  await page.locator('[id="post-0-total"]').fill('one hundred');
  await page.locator('[id="post-1-total"]').fill('1,200');
  await page.locator('[id="post-0-total"]').evaluate((input) => {
    const { form } = input as HTMLInputElement;
    if (form === null) throw new Error('no form');
    const step = document.createElement('input');
    Object.assign(step, { type: 'hidden', name: 'step', value: 'save' });
    form.append(step);
    form.submit();
  });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The values are not saved');
}
