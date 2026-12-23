// The contact change requests in the helpdesk detail (R1-105, TC-R1-105-53): a super admin and a
// PRB user with the helpdesk search see each request of the candidate, with no action and no
// value of the request. The requests are made with the admin group.
import { expectNoAxeViolations } from '../helpers';
import { contactWorld, createRequest, E1, N1, NO_ACCESS, PROOF, REASON, T0 } from './contact-world';
import { expect, test } from './fixtures';
import { session, signedIn, transitionsDone } from './helpdesk-pages';
import { tableOf, tableTexts } from './pages';
import { SEEDS } from './world';

const HEADING = 'Contact change requests of this candidate';

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

test('TC-R1-105-53 the helpdesk detail shows the contact change requests of the candidate', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  expect(new Date(T0).toISOString()).toBe('2026-12-28T06:30:00.000Z');
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  await contact.application(ids.A1);
  const path = `/helpdesk/candidates/${ids.A1}`;

  // No request: the empty text.
  const before = await signedIn(browser, world, 'PU1');
  try {
    await before.goto(path);
    const main = before.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: HEADING })).toBeVisible();
    await expect(main).toContainText('This candidate has no contact change requests.');
  } finally {
    await before.context().close();
  }

  const api = await session(world, playwright, 'PA1');
  const first = await createRequest(api, { candidateId: ids.A1, lost: 'mobile', newMobile: N1 });
  await contact.completeYesterday(first);
  await createRequest(api, { candidateId: ids.A1, lost: 'both', newMobile: N1, newEmail: E1 });
  await api.dispose();

  const staff = SEEDS.PA1.name;
  for (const name of ['SA1', 'PU1'] as const) {
    const page = await signedIn(browser, world, name);
    try {
      await page.goto(path);
      const main = page.getByRole('main');
      expect(await tableTexts(tableOf(page, 'The newest request first')), name).toEqual({
        head: [
          'Requested at',
          'Lost',
          'State',
          'Requested by',
          'Can be confirmed from',
          'The request ends at',
          'Ended at',
        ],
        rows: [
          [
            '28 Dec 2026, 12:00 IST',
            'Both lost',
            'Waiting',
            staff,
            '29 Dec 2026, 12:00 IST',
            '31 Dec 2026, 12:00 IST',
            'Not ended',
          ],
          [
            '27 Dec 2026, 12:00 IST',
            'Mobile number',
            'Completed',
            staff,
            '27 Dec 2026, 12:00 IST',
            '30 Dec 2026, 12:00 IST',
            '27 Dec 2026, 13:00 IST',
          ],
        ],
      });
      // No action and no value of the request.
      await expect(main.getByRole('link', { name: /contact|request/i })).toHaveCount(0);
      await expect(main.getByRole('button')).toHaveCount(0);
      const html = await page.content();
      for (const secret of [N1, E1, PROOF, REASON]) expect(html, secret).not.toContain(secret);
      await transitionsDone(page);
      await expectNoAxeViolations(page);
    } finally {
      await page.context().close();
    }
  }

  // PA1 has no helpdesk detail (ruling R1): it reads the candidate page of the finder.
  const admin = await signedIn(browser, world, 'PA1');
  try {
    expect((await admin.goto(path))?.status()).toBe(403);
    await expect(admin.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    await admin.goto(`/contact-changes/candidates/${ids.A1}`);
    const { rows } = await tableTexts(tableOf(admin, 'The newest request first'));
    expect(rows.map((row) => row[2])).toEqual(['Waiting', 'Completed']);
  } finally {
    await admin.context().close();
  }
});
