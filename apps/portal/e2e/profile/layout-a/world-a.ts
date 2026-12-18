// The shared seeds and helpers of the e2e tests of the profile in layout A (R1-78): the states
// FULL, OLD and EMPTY of the test-case file (planner decision P17), the paths in the 2 languages,
// the audit counts, the recorder of the PUT requests, the 6 forms and the target sizes. The test
// data is synthetic.
import type { CandidateAccount } from '@prb/accounts';
import { expect, type Page } from '@playwright/test';
import { A1, A2, AA1, LANG1, type FullValues, type World } from '../world';

export {
  boxOf,
  cutTexts,
  contentBoxOf,
  loaded,
  openMenu,
  inFirstScreen,
  bottomOf,
  columnsOf,
  type Box,
} from '../screens/screens-world';

async function put(page: Page, world: World, section: 'languages' | 'aadhaar', body: unknown) {
  const res = await world.api(page).put(section, body);
  if (res.status() !== 200) throw new Error(`seed: ${section} gives ${String(res.status())}`);
}

/** A1 with FULL (P17): seedAccount, seedFull(id, changes), logIn, PUT languages LANG1 (version 5), PUT aadhaar AA1 (version 6). Returns the account. */
export async function fullA1(
  page: Page,
  world: World,
  changes?: Partial<FullValues>,
): Promise<CandidateAccount> {
  const account = await world.seedAccount(A1);
  await world.seedFull(account.id, changes);
  await world.logIn(page, A1);
  await put(page, world, 'languages', { version: 5, items: LANG1 });
  await put(page, world, 'aadhaar', { version: 6, aadhaar: AA1 });
  return account;
}

/** A1 with OLD: seedAccount, seedOld, logIn; with aadhaar true also PUT aadhaar AA1 (version 5). */
export async function oldA1(
  page: Page,
  world: World,
  options: { aadhaar?: boolean } = {},
): Promise<CandidateAccount> {
  const account = await world.seedAccount(A1);
  await world.seedOld(account.id);
  await world.logIn(page, A1);
  if (options.aadhaar === true) await put(page, world, 'aadhaar', { version: 5, aadhaar: AA1 });
  return account;
}

/** A2 with no profile row: seedAccount, logIn. */
export async function emptyA2(page: Page, world: World): Promise<CandidateAccount> {
  const account = await world.seedAccount(A2);
  await world.logIn(page, A2);
  return account;
}

/** '/bn' before the path for Bengali. */
export function langPath(path: string, lang: 'en' | 'bn'): string {
  return lang === 'bn' ? `/bn${path}` : path;
}

/** The count of audit_event rows of the account with the action. */
export async function auditCount(world: World, accountId: string, action: string): Promise<number> {
  const events = await world.auditEvents(accountId);
  return events.filter((event) => event.action === action).length;
}

/** The PUT requests of the page: path and JSON body. */
export function recordPuts(page: Page): { path: string; body: unknown }[] {
  const puts: { path: string; body: unknown }[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'PUT') return;
    let body: unknown;
    try {
      body = request.postDataJSON() as unknown;
    } catch {
      body = request.postData();
    }
    puts.push({ path: new URL(request.url()).pathname, body });
  });
  return puts;
}

/** The FORMS of the test-case file: query, anchor, saved value. */
export const FORMS: readonly { query: string; anchor: string; saved: string }[] = [
  { query: '?edit=personal', anchor: 'personal', saved: 'personal' },
  { query: '?edit=address', anchor: 'address', saved: 'address' },
  { query: '?edit=education', anchor: 'education', saved: 'education' },
  { query: '?edit=languages', anchor: 'languages', saved: 'languages' },
  { query: '?edit=aadhaar', anchor: 'personal', saved: 'aadhaar' },
  { query: '?edit=aadhaar&remove=1', anchor: 'personal', saved: 'aadhaarRemoved' },
];

/** As smallTargets of screens-world, but a radio is measured by the box of its label.rb-choice. */
export async function smallTargetsA(page: Page, min: number): Promise<string[]> {
  return page.evaluate((least) => {
    const small: string[] = [];
    const targets = document.querySelectorAll<HTMLElement>(
      'main a, main button, main input, main select',
    );
    for (const element of Array.from(targets)) {
      const radio = element instanceof HTMLInputElement && element.type === 'radio';
      const measured = radio
        ? (element.closest<HTMLElement>('label.rb-choice') ?? element)
        : element;
      if (measured.getClientRects().length === 0) continue;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden') continue;
      if (element.tagName === 'A') {
        const parent = element.parentElement;
        const own = element.textContent.trim();
        const all = (parent?.textContent ?? '').trim();
        if (parent !== null && all !== own) continue;
      }
      const box = measured.getBoundingClientRect();
      if (box.width < least - 0.5 || box.height < least - 0.5) {
        const name = element.textContent.trim() || (element.getAttribute('name') ?? '');
        small.push(
          `${element.tagName.toLowerCase()} ${name} ${String(box.width)}x${String(box.height)}`,
        );
      }
    }
    return small;
  }, min);
}

/**
 * After a load: waits until the top of the element is from -0.5 to 8 px in the viewport, or the
 * page is at its end and the top is in the viewport (the helper of anchors.spec.ts).
 */
export async function atTop(page: Page, selector: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const element = document.querySelector(sel);
          if (element === null) return `${sel} missing`;
          const top = element.getBoundingClientRect().top;
          if (top >= -0.5 && top <= 8) return 'ok';
          const end =
            Math.abs(window.scrollY + window.innerHeight - document.documentElement.scrollHeight) <=
            1;
          if (end && top >= -0.5 && top < window.innerHeight) return 'ok';
          return `${sel} top ${String(top)}, scrollY ${String(window.scrollY)}`;
        }, selector),
      { message: `${selector} at the top` },
    )
    .toBe('ok');
}
