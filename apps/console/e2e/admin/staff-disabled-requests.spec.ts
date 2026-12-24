// The disable of a staff account ends its open contact change requests (R1-115, TC-R1-115-25), in the
// browser: the confirmation page tells the number, each open request ends (also 1 that came after
// the page), and the list and the detail show the reason.
import { expectNoAxeViolations } from '../helpers';
import { contactWorld, createRequest, valueOf } from './contact-world';
import { expect, test } from './fixtures';
import { session, signedIn, transitionsDone } from './helpdesk-pages';
import { tableOf, tableTexts } from './pages';
import { confirm, noticeOf, openAction, openPage, staffPath } from './staff-pages';

const LIST = '/contact-changes/requests';

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

test('TC-R1-115-25 the disable of an account ends its open contact change requests', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const api = await session(world, playwright, 'PA1');
  const first = await createRequest(api, {
    candidateId: ids.A1,
    lost: 'mobile',
    newMobile: '9876511111',
  });
  await createRequest(api, { candidateId: ids.A2, lost: 'mobile', newMobile: '9876522222' });

  const page = await signedIn(browser, world, 'SA1');
  try {
    const { id } = world.seeded('PA1');
    await openPage(page, staffPath(id));
    await openAction(page, id, 'disable');
    await expect(page.getByRole('main')).toContainText(
      '2 open contact change requests of this account end now.',
    );
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    // The number on the page is only information: this request ends too.
    await createRequest(api, { candidateId: ids.A3, lost: 'mobile', newMobile: '9876533333' });
    await confirm(page, 'disable');
    await expect(noticeOf(page)).toContainText('The account is disabled. Its sessions ended.');
    expect((await contact.rows()).map((row) => [row.state, row.end_reason])).toEqual(
      Array.from({ length: 3 }, () => ['invalid', 'staff_disabled']),
    );

    await openPage(page, LIST);
    await expect(page.getByText('There are no open requests.')).toBeVisible();
    await expect(page.getByRole('link', { name: /^View the request of / })).toHaveCount(0);
    await openPage(page, `${LIST}?view=all`);
    const { rows } = await tableTexts(tableOf(page, 'All requests'));
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.join(' ')).toMatch(/Not valid\s+The staff account was disabled/);
    }
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    await openPage(page, `${LIST}/${first}`);
    await expect(valueOf(page, 'State')).toContainText('Not valid');
    await expect(valueOf(page, 'State')).toContainText('The staff account was disabled');
  } finally {
    await api.dispose();
    await page.context().close();
  }
});
