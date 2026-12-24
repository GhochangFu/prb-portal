// The configuration drafts of the console e2e tests (R1-108), in the pattern of master-world.ts.
// Test support (no test). open() makes `G1` of the R1-29 test-case file; reset() removes each draft
// as the superuser with no trigger, because no login of the portal can delete one. startDraft() uses
// the route of the admin group with the session of a signed-in page: 1 sign-in for each person (a
// second sign-in in the same 30 seconds has the same code, and M refuses it).
import type { Browser, Page } from '@playwright/test';
import { V1280 } from '../helpers';
import { guardOff } from './candidate-seed';
import { control } from './control';
import { signInInBrowser } from './pages';
import { T0, UA } from './ports';
import { ORIGIN, type SeedName, type World } from './world';

export const DRAFTS = '/drives/config-drafts';
const API = '/admin/v1/drive-drafts';

export interface DraftSource {
  code: string;
  version: number;
}

/** R: the source of D1. */
export const R: DraftSource = { code: 'kp_cons_2024', version: 1 };
/** S1: kp_si_2023 with the posts and the seat matrix of SM1. open() records it as version 2. */
export const S1: DraftSource = { code: 'kp_si_2023', version: 2 };

const DOCUMENT = { id: 'photo', label: { en: 'Photograph', bn: 'ছবি' } };
const DECLARATION = { id: 'truth', en: 'The data is true.', bn: 'তথ্য সত্য।' };

export interface DraftWorld {
  /** No draft, no candidate file of a draft and no writer. */
  reset(): Promise<void>;
  /** The drives and the staff of drivesWorld(), and S1. The clock of M is at T0. */
  open(): Promise<void>;
  /** Starts a draft as the person of the page. Gives the ID. */
  startDraft(page: Page, source: DraftSource, code: string): Promise<string>;
  /** Adds 1 document and 1 declaration to the draft: no drive file of the tests has them. */
  addDocumentAndDeclaration(id: string): Promise<void>;
}

export function draftWorld(world: World): DraftWorld {
  return {
    reset: () =>
      guardOff(async (c) => {
        await c.query('delete from public.drive_config_draft_writer');
        await c.query('delete from public.drive_config_draft_test_set');
        await c.query('delete from public.drive_config_draft');
      }),
    async open() {
      // The warnings of a draft compare its dates with the time now.
      await control.clock(T0);
      await world.drivesWorld();
      await world.recordEdited(S1.code, S1.version, 'SM2');
    },
    async startDraft(page, source, code) {
      const answer = await page.request.post(API, {
        headers: { origin: ORIGIN },
        data: { sourceDrive: source.code, sourceVersion: source.version, driveCode: code },
      });
      if (answer.status() !== 201) {
        throw new Error(`start a draft: ${String(answer.status())} ${await answer.text()}`);
      }
      return ((await answer.json()) as { id: string }).id;
    },
    addDocumentAndDeclaration: (id) =>
      guardOff(async (c) => {
        const { rows } = await c.query<{ config: string }>(
          'select config from public.drive_config_draft where id = $1',
          [id],
        );
        const config = JSON.parse(rows[0]?.config ?? '') as { rules: object };
        const changed = {
          ...config,
          rules: { ...config.rules, documents: [DOCUMENT] },
          declaration: { items: [DECLARATION] },
        };
        await c.query('update public.drive_config_draft set config = $2 where id = $1', [
          id,
          JSON.stringify(changed),
        ]);
      }),
  };
}

/**
 * A signed-in page of a person of open() in a new browser context. staffPage() of master-world.ts
 * also makes the account, but drivesWorld() made it already.
 */
export async function draftStaffPage(
  browser: Browser,
  world: World,
  name: SeedName,
  options: { javaScriptEnabled?: boolean; timezoneId?: string } = {},
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: ORIGIN,
    userAgent: UA,
    viewport: V1280,
    ...options,
  });
  const page = await context.newPage();
  // The sign-in form needs JavaScript: a context with no script gets the session through the API.
  if (options.javaScriptEnabled === false) await world.logIn(page, name);
  else await signInInBrowser(page, world, name);
  return page;
}
