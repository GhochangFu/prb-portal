// The privacy and the look of the dashboard (R1-97 Task B4): no value of the profile or of a draft
// in the page or in a log, and LOOK(dashboard) for a new candidate, with applications, with 1 failed
// part and with a drive name of 100 letters. Project `profile` (needs the services). The test data
// is synthetic.
import { testPassword } from '@prb/testing';
import type { BrowserContext, Page } from '@playwright/test';
import { V375 } from '../../helpers';
import { expectLook } from '../../look';
import { P1, T1, withRows } from '../applications/applications-world';
import { SVC_H } from '../drives/apply-world';
import { DL, E_SUBMIT, L_NAME, expect, test } from '../drives/edit-world';
import { EDUCATION } from '../drives/layout-world';
import { emptyA2 } from '../layout-a/world-a';
import { readLogs } from '../service-logs';
import {
  AA1,
  AA2,
  ADDR1,
  ADDR2,
  EDU1,
  LANG1,
  ORIGIN,
  PERS1,
  addressBody,
  spaced,
  type AccountInput,
} from '../world';
import { columnsOf, langPath, loaded } from './screens-world';

const V1366 = { width: 1366, height: 768 };

const PEOPLE = [
  {
    input: {
      name: 'TANIA SEN',
      dateOfBirth: '1995-06-15',
      mobile: '9876630001',
      email: 'tania@example.test',
      password: testPassword('candidate'),
    },
    father: 'BIKASH SEN',
    mother: 'RITA SEN',
    address: ADDR1,
    aadhaar: AA1,
    dates: ['1995-06-15', '15 June 1995', '15/06/1995'],
  },
  {
    input: {
      name: 'ARUN PAUL',
      dateOfBirth: '1994-02-21',
      mobile: '9876630002',
      email: 'arun@example.test',
      password: testPassword('candidate'),
    },
    father: 'DILIP PAUL',
    mother: 'SOMA PAUL',
    address: ADDR2,
    aadhaar: AA2,
    dates: ['1994-02-21', '21 February 1994', '21/02/1994'],
  },
] as const;
type Candidate = (typeof PEOPLE)[number];

/** The values of the profile: no page of the dashboard has one, also not in its script data. */
function profileValues({ input, father, mother, address, aadhaar, dates }: Candidate): string[] {
  return [
    father,
    mother,
    ...dates,
    input.mobile,
    input.email,
    address.line,
    address.postOffice,
    address.pinCode,
    address.railwayStation,
    aadhaar,
    spaced(aadhaar),
    aadhaar.slice(-4),
    // A result of a drive has the age of the candidate.
    'You are',
    // The fields of the draft.
    'service_group',
    'service_years',
    'class_x_year',
    'graduation_year',
  ];
}

function expectNone(text: string, values: readonly string[], label: string): void {
  const lower = text.toLowerCase();
  for (const value of values) {
    expect.soft(lower.includes(value.toLowerCase()), `${label}: ${value}`).toBe(false);
  }
}

test.beforeEach(async ({ drives }) => {
  await drives.seedD4();
  await drives.setClock(T1);
});

test('TC-R1-97-57 no personal value on the dashboard', async ({
  page,
  browser,
  world,
  apply,
  apps,
}) => {
  test.setTimeout(120_000);
  const before = await readLogs();
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  const registrations: string[] = [];
  try {
    for (const { input, father, mother, address, aadhaar } of PEOPLE) {
      const account: AccountInput = { ...input };
      registrations.push((await world.seedAccount(account)).registrationNo);
      const context = await browser.newContext({ baseURL: ORIGIN });
      contexts.push(context);
      const own = await context.newPage();
      pages.push(own);
      await world.logIn(own, account);
      const api = world.api(own);
      for (const [version, [section, body]] of (
        [
          ['personal', { ...PERS1, fatherName: father, motherName: mother, category: 'UR' }],
          ['address', addressBody(address)],
          ['education', { items: EDU1 }],
          ['languages', { items: LANG1 }],
          ['aadhaar', { aadhaar }],
        ] as const
      ).entries()) {
        const saved = await api.put(section, { version, ...body });
        expect(saved.status(), `${input.name} ${section}`).toBe(200);
      }
      expect((await apply.draft(own)).status()).toBe(201);
      expect((await apply.save(own, 'personal', 1, {})).status()).toBe(200);
      expect((await apply.save(own, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
      expect((await apply.save(own, 'education', 3, EDUCATION)).status()).toBe(200);
    }
    await apps.copy();

    for (const [index, person] of PEOPLE.entries()) {
      const other = PEOPLE[1 - index];
      const own = pages[index];
      if (other === undefined || own === undefined) throw new Error('2 candidates');
      for (const path of ['/dashboard', '/bn/dashboard']) {
        const label = `${person.input.name} ${path}`;
        const answer = await own.goto(path);
        expect(answer?.status(), label).toBe(200);
        expect(answer?.headers()['cache-control'], label).toContain('no-store');
        await loaded(own);
        await expect(own.locator('main .rb-dash-progress')).toHaveCount(1);
        const html = `${(await answer?.text()) ?? ''}${await own.content()}`;
        // The header has the name and the number of the candidate: the check can find a value.
        expect(html, label).toContain(registrations[index] ?? 'no number');
        expectNone(html, profileValues(person), label);
        const registration = registrations[1 - index] ?? '';
        expectNone(html, [other.input.name, registration, ...profileValues(other)], label);
        const main = own.locator('main');
        const own2 = [person.input.name, registrations[index] ?? ''];
        expectNone(await main.innerHTML(), own2, `${label} main`);
        // The years of the education in the draft.
        expectNone(await main.innerText(), ['2011', '2013', '2016'], `${label} text`);
      }
    }
  } finally {
    for (const context of contexts) await context.close();
  }

  const logs = (await readLogs()).map((text, index) => text.slice(before[index]?.length ?? 0));
  expect(logs[1]).toContain('/candidate/v1/applications');
  for (const [index, text] of logs.entries()) {
    for (const person of PEOPLE) {
      const { input, father, mother, address, aadhaar, dates } = person;
      expectNone(
        text,
        [
          input.name,
          father,
          mother,
          ...dates,
          input.mobile,
          input.email,
          address.line,
          address.railwayStation,
          aadhaar,
          spaced(aadhaar),
        ],
        `log ${String(index)}`,
      );
    }
    expectNone(text, registrations, `log ${String(index)}`);
  }
  await page.close();
});

/** The number of columns of the tiles, and the header relations of the table at the 2 widths. */
async function expectParts(page: Page, lang: 'en' | 'bn', rows: number): Promise<void> {
  await page.goto(langPath('/dashboard', lang));
  await loaded(page);
  for (const [viewport, columns] of [
    [V375, [1, 2]],
    [V1366, [4]],
  ] as const) {
    await page.setViewportSize(viewport);
    const label = `${lang} ${String(viewport.width)}`;
    expect(columns, label).toContain(await columnsOf(page.locator('main ul.rb-dash')));
    const table = page.locator('main').getByRole('table');
    await expect(table, label).toHaveCount(rows === 0 ? 0 : 1);
    if (rows === 0) continue;
    await expect(table.getByRole('columnheader'), label).toHaveCount(3);
    await expect(table.getByRole('row'), label).toHaveCount(rows + 1);
    await expect(table.getByRole('cell'), label).toHaveCount(rows * 3);
    // On a phone a name with a link has the same space around its text as a name with no link. A
    // name can have 1 or 2 lines, so the height of the text does not count.
    if (viewport === V375 && rows === 3) {
      const spaces = await table.locator('.rb-dash-app-name').evaluateAll((cells) =>
        cells.map((cell) => {
          const text = document.createRange();
          text.selectNodeContents(cell.querySelector('a') ?? cell);
          return cell.getBoundingClientRect().height - text.getBoundingClientRect().height;
        }),
      );
      expect(Math.max(...spaces) - Math.min(...spaces), `${label} rows`).toBeLessThanOrEqual(2);
    }
  }
}

for (const state of ['new candidate', 'applications', '1 failed part', 'long name'] as const) {
  test(`TC-R1-97-58 LOOK(dashboard), ${state}`, async ({
    page,
    context,
    world,
    drives,
    apply,
    apps,
    edit,
  }) => {
    test.setTimeout(420_000);
    let rows = 3;
    if (state === 'new candidate') {
      await emptyA2(page, world);
      rows = 0;
    } else if (state === 'long name') {
      expect(L_NAME.en).toHaveLength(100);
      expect(L_NAME.bn).toHaveLength(100);
      await edit.drive(DL);
      // The profile is saved at the real time: its education years are after the window.
      await drives.setClock('');
      const input = await drives.cand(page, P1);
      await edit.moveTo(page, input, E_SUBMIT);
      expect((await apply.draft(page, DL)).status()).toBe(201);
      await apps.copy();
      rows = 1;
    } else {
      await withRows(page, drives, apps, P1);
      expect((await apply.draft(page, 'wbp_si_2024')).status()).toBe(201);
    }
    if (state === '1 failed part') await world.breakProfileRead();

    await expectParts(page, 'en', rows);
    const failed = page.locator('main').getByText('Not available now', { exact: true });
    await expect(failed).toHaveCount(state === '1 failed part' ? 1 : 0);
    if (state === 'long name') {
      await expect(page.locator('main .rb-dash-next h2')).toContainText(L_NAME.en);
    }
    await expectParts(page, 'bn', rows);
    await expectLook(
      context,
      {
        origin: ORIGIN,
        path: (lang) => langPath('/dashboard', lang),
        inverse: '.rb-dash-next',
        bordered: '.rb-dash-next, .rb-dash-card, .rb-dash-card-icon, .rb-dash-sec',
      },
      state,
    );
  });
}
