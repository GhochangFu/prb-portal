// The pages of the orange and navy look (R1-96) with their accounts and drafts: the pictures of the
// pull request and the size and reflow tests use them. The accounts and the data are synthetic.
import type { Page } from '@playwright/test';
import { fullA1 } from '../layout-a/world-a';
import type { AccountInput } from '../world';
import { A1 } from '../world';
import { W, draftD3 } from './layout-world';
import { UD, docsDraft } from './legacy-world';
import { P1, P7, T1, T_DOCS, expect, type test } from './upload-world';

type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

export interface LookPage {
  readonly name: string;
  readonly path: string;
  readonly input?: AccountInput;
  /** What the page must show before a check or a picture. */
  readonly ready?: (page: Page) => Promise<void>;
}

/** Seeds the accounts and the drafts, and calls `visit` for each page at the correct clock. */
export async function eachLookPage(
  {
    page,
    world,
    drives,
    apply,
    upload,
  }: Pick<Fixtures, 'page' | 'world' | 'drives' | 'apply' | 'upload'>,
  visit: (item: LookPage) => Promise<void>,
): Promise<void> {
  await drives.setClock(T1);
  await visit({ name: 'home', path: '/' });
  await visit({ name: 'log-in', path: '/log-in' });

  const draft = await draftD3(page, drives, apply, P1);
  await visit({ name: 'dashboard', path: '/dashboard', input: draft });
  await visit({ name: 'advertisements', path: '/drives', input: draft });
  await visit({
    name: 'application-step-1',
    path: `${W}?section=personal`,
    input: draft,
    ready: async (shown) => {
      await expect(shown.locator('.rb-stepcard')).toBeVisible();
    },
  });

  await fullA1(page, world);
  await visit({
    name: 'profile-edit',
    path: '/profile?edit=personal',
    input: A1,
    ready: async (shown) => {
      await expect(shown.locator('#fatherName')).toBeVisible();
    },
  });

  // The documents step: the drive t_docs_2024 at its own clock, with no document uploaded yet.
  await drives.setClock(T_DOCS);
  const docs = await docsDraft(page, drives, apply, upload, P7, {
    service_group: 'N',
    nco: false,
    msp: false,
  });
  await visit({
    name: 'documents',
    path: UD,
    input: docs,
    ready: async (shown) => {
      await expect(shown.locator('table.rb-doctable')).toBeVisible();
    },
  });
}
