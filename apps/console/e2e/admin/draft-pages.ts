// The states of the draft pages that the accessibility tests and the screenshots use (R1-108 Tasks 8
// and 23). Test support (no test).
import type { Page } from '@playwright/test';
import { control } from './control';
import { DRAFTS, type DraftSource, type DraftWorld, R, S1 } from './draft-world';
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

// Sends a change of a draft to a route of the admin group, as another client can do.
async function postByApi(page: Page, draft: string, route: string, body: object): Promise<void> {
  const answer = await page.request.post(
    `/admin/v1/drive-drafts/${draft.slice(DRAFTS.length + 1)}/${route}`,
    { headers: { origin: ORIGIN }, data: body },
  );
  if (answer.status() !== 200) {
    throw new Error(`${route} of a draft: ${String(answer.status())} ${await answer.text()}`);
  }
}

/** Saves a part through the route of the admin group. */
export const saveByApi = (page: Page, draft: string, body: object): Promise<void> =>
  postByApi(page, draft, 'basic', body);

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

// Sends the form of the input as "Save" does, but with no check of the script.
async function submitUnchecked(page: Page, id: string): Promise<void> {
  await page.locator(`[id="${id}"]`).evaluate((input) => {
    const { form } = input as HTMLInputElement;
    if (form === null) throw new Error('no form');
    const step = document.createElement('input');
    Object.assign(step, { type: 'hidden', name: 'step', value: 'save' });
    form.append(step);
    form.submit();
  });
}

/** The plain page of a refused save. submit() sends the form with no check of the script. */
export async function openRefused(page: Page, draft: string): Promise<void> {
  await page.goto(draft);
  await page.locator('[id="post-0-total"]').fill('one hundred');
  await page.locator('[id="post-1-total"]').fill('1,200');
  await submitUnchecked(page, 'post-0-total');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The values are not saved');
}

/** The posts of the draft `matrix`: more than 5, so their tables are folded. */
export const SIX_POSTS = [
  { code: 'con', nameEn: 'Constable', nameBn: 'কনস্টেবল' },
  { code: 'lcon', nameEn: 'Lady Constable', nameBn: 'মহিলা কনস্টেবল' },
  { code: 'driver', nameEn: 'Driver', nameBn: 'চালক' },
  { code: 'wo', nameEn: 'Wireless Operator', nameBn: 'বেতার অপারেটর' },
  { code: 'band', nameEn: 'Constable (Police Band)', nameBn: 'কনস্টেবল (পুলিশ ব্যান্ড)' },
  { code: 'tech', nameEn: 'Technical Constable', nameBn: 'কারিগরি কনস্টেবল' },
];
const KINDS = [
  { code: 'esm', nameEn: 'Ex-servicemen', nameBn: 'প্রাক্তন সৈনিক' },
  { code: 'msp', nameEn: 'Meritorious sportspersons', nameBn: 'কৃতী খেলোয়াড়' },
];
/** The fields with an error of the check of the draft `matrix`: a cell, 1 of its kinds, and a post. */
export const WRONG_SEATS = ['seat-0-2-seats', 'seat-0-2-h-0', 'seat-5'];

const CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];

export interface SendPaths {
  /** 6 posts with seats of 2 kinds and by gender. The check finds the errors of WRONG_SEATS. */
  matrix: string;
  /** Another fee: 150 changed results. */
  results: string;
  /** Equal to its source: the check passes. The drive has no database. */
  send: string;
}

/** Accepts the first `count` changed results of the draft. */
export async function acceptByApi(page: Page, draft: string, count: number): Promise<void> {
  await page.goto(`${draft}/results`);
  const ids = await page
    .getByRole('checkbox')
    .evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value));
  await postByApi(page, draft, 'results/accept', {
    revision: Number(await page.locator('input[name="revision"]').inputValue()),
    reason: 'Order 12/2026',
    candidateIds: ids.slice(0, count),
  });
}

/** The drafts of the pages of the seat matrix, of the changed results and of the send. */
export async function makeSendDrafts(page: Page, drafts: DraftWorld): Promise<SendPaths> {
  const start = async (code: string): Promise<string> =>
    `${DRAFTS}/${await drafts.startDraft(page, R, code)}`;
  const matrix = await start('kp_six_2027');
  await saveByApi(page, matrix, {
    revision: 1,
    part: 'posts',
    posts: SIX_POSTS.map((post) => ({ from: null, ...post, total: 120 })),
  });
  await postByApi(page, matrix, 'seat-matrix', {
    revision: 2,
    kinds: KINDS,
    posts: SIX_POSTS.map(({ code }, p) => ({
      post: code,
      split: true,
      cells: CATEGORIES.map((category, c) => {
        // 1 seat too many in the last post, and too many seats of a kind in the first one.
        const seats = p === 5 && c === 0 ? 21 : 20;
        return {
          category,
          seats,
          horizontal: KINDS.map(({ code: kind }, k) => ({
            kind,
            seats: p === 0 && c === 2 && k === 0 ? 21 : 1,
          })),
          gender: { M: seats - 9, F: 8, T: 1 },
        };
      }),
    })),
  });
  const results = await start('kp_fee_2027');
  await page.goto(results);
  await page.locator('[id="fee-1-applicationFee"]').fill('160');
  await hydrated(page, 'Save the fees');
  await page.getByRole('button', { name: 'Save the fees', exact: true }).click();
  await expect(page).toHaveURL(/notice=fees-saved/);
  return { matrix, results, send: await start('kp_send_2027') };
}

export interface SentPaths {
  /** The recorder refused it: the drive has no database. */
  refused: string;
  recorded: string;
  /** It waits for the recorder. */
  queued: string;
  /** Prepared by SA1. SA2 and SA3 changed the draft, so nobody can approve it. */
  changedVersion: string;
  /** Recorded as version 4 from version 1. */
  oldSourceVersion: string;
}

/** The states of a send, and 2 versions from a draft. The pages are of SA1, SA2 and SA3. */
export async function makeSentDrafts(
  [sa1, ...writers]: readonly [Page, Page, Page],
  drafts: DraftWorld,
): Promise<SentPaths> {
  const start = async (source: DraftSource, code: string): Promise<string> =>
    `${DRAFTS}/${await drafts.startDraft(sa1, source, code)}`;
  const send = (draft: string): Promise<void> =>
    drafts.send(sa1, draft.slice(DRAFTS.length + 1), 'Order 12/2026');
  const record = async (draft: string, state: string): Promise<string> => {
    await send(draft);
    expect(await drafts.recordNow()).toMatchObject({ kind: 'done', state });
    return draft;
  };
  const refused = await record(await start(R, 'kp_new_2027'), 'refused');
  await control.createDrive('kp_rec_2027');
  const recorded = await record(await start(R, 'kp_rec_2027'), 'recorded');
  await record(await start(R, R.code), 'recorded');
  const changed = await start(S1, S1.code);
  for (const [index, writer] of writers.entries()) {
    await saveByApi(writer, changed, {
      revision: index + 1,
      part: 'names',
      names: {
        nameEn: `KP Sub-Inspector 2023 (${String(index + 1)})`,
        nameBn: 'কেপি সাব-ইন্সপেক্টর ২০২৩',
        advertisementNo: 'KP/SI/2023',
      },
    });
  }
  await record(changed, 'recorded');
  const changedVersion = `/drives/${S1.code}/versions/3`;
  await sa1.goto(changedVersion);
  await sa1.getByRole('button', { name: 'Prepare for publish', exact: true }).click();
  await sa1.waitForURL((url) => url.searchParams.get('notice') === 'prepared');
  const queued = await start(R, 'kp_wait_2027');
  await send(queued);
  return {
    refused,
    recorded,
    queued,
    changedVersion,
    oldSourceVersion: `/drives/${R.code}/versions/4`,
  };
}

/** Opens each folded table: a label in a closed one is not visible. */
export async function openFolds(page: Page): Promise<void> {
  const folds = page.locator('main details');
  for (let i = 0; i < (await folds.count()); i += 1) {
    const fold = folds.nth(i);
    if ((await fold.getAttribute('open')) === null) await fold.locator('summary').click();
  }
}

/** The last code of each person is then older than 5 minutes. */
export async function makeCodesOld(): Promise<void> {
  await control.clock((await control.now()) + 360_000);
}

/** The plain page of a send with an old code: it keeps the reason and asks for a new code. */
export async function openCodeNeeded(page: Page, send: string): Promise<void> {
  await page.goto(`${send}/send`);
  await page.locator('[id="send-reason"]').fill('Order 12/2026');
  await page.getByRole('button', { name: 'Send the draft', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The draft is not sent');
}

/** The plain page of a refused save of the seat matrix. submit() sends it with no check. */
export async function openSeatsRefused(page: Page, matrix: string): Promise<void> {
  await page.goto(`${matrix}/seat-matrix`);
  await openFolds(page);
  await page.locator('[id="seat-1-0-seats"]').fill('twenty');
  await submitUnchecked(page, 'seat-1-0-seats');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The values are not saved');
}
