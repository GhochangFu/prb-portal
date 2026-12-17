// @vitest-environment jsdom
// The drive list page (R1-13): the cards, the rows of the rules, the fee and the actions, written
// with fixture items of the answer of GET /candidate/v1/drives.
import type { DriveListItem, DriveRuleItem } from '@prb/eligibility';
import { cleanup, render, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const cookieJar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieJar.token !== undefined
          ? { name, value: cookieJar.token }
          : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const { DrivesScreen, drivesPage } = await import('../components/drives/DrivesScreen.js');
const { rowsOf } = await import('../components/drives/rows.js');
const { drivesLogInHref, startHref } = await import('../lib/drive-paths.js');

const AGE: DriveRuleItem = {
  ruleId: 'age',
  outcome: 'meets',
  reason: null,
  text: { en: 'Age on 1 January 2024: 18 to 30 years', bn: '১ জানুয়ারি ২০২৪ তারিখে বয়স' },
  value: { en: 'You are 28 years 6 months 17 days', bn: 'আপনার বয়স ২৮ বছর' },
};

function drive(code: string, changes: Partial<DriveListItem> = {}): DriveListItem {
  return {
    driveCode: code,
    version: 1,
    names: { en: `Drive ${code}`, bn: `ড্রাইভ ${code}` },
    advertisementNo: `ADV/${code}`,
    opensAt: '2024-03-01T06:00:01+05:30',
    closesAt: '2024-03-29T23:59:59+05:30',
    window: 'open',
    eligibility: { overall: 'eligible', missingSections: [], rules: [AGE] },
    fee: { onlinePaise: 17000 },
    canStart: true,
    categoryLabel: null,
    ...changes,
  };
}

function show(lang: 'en' | 'bn', drives: readonly DriveListItem[]) {
  return render(createElement(DrivesScreen, { lang, drives }));
}

afterEach(() => {
  cleanup();
  cookieJar.token = undefined;
});

describe('the drive list page', () => {
  it('TC-R1-13-32 (page) the fee shows in rupees', () => {
    const view = show('en', [
      drive('d1', { fee: { onlinePaise: 17000 } }),
      drive('d2', { fee: { onlinePaise: 27000 } }),
      drive('d3', { fee: { onlinePaise: 2000 } }),
    ]);
    const cards = view.getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(cards[0]?.textContent).toContain('Fee for your category: ₹170');
    expect(cards[1]?.textContent).toContain('Fee for your category: ₹270');
    expect(cards[2]?.textContent).toContain('Fee for your category: ₹20');
    const markup = view.container.innerHTML;
    expect(markup).not.toContain('₹17000');
    expect(markup).not.toContain('17000');
    expect(markup).not.toContain('27000');
  });

  it('R1-13 (support) 1 card for each drive in the order of the answer, with its name, number, last date and start link', () => {
    const view = show('en', [drive('d1'), drive('d2')]);
    expect(view.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe('Advertisements');
    const cards = view.getAllByRole('article');
    expect(
      cards.map((card) => within(card).getByRole('heading', { level: 2 }).textContent),
    ).toEqual(['Drive d1', 'Drive d2']);
    const first = within(cards[0] as HTMLElement);
    expect(first.getByText('ADV/d1').className).toBe('rb-id');
    expect(cards[0]?.querySelector('.rb-deadline')?.textContent).toBe(
      'Last date to apply and pay: 29 March 2024, 11:59 pm',
    );
    expect(cards[0]?.querySelector('.rb-rule-ok')?.textContent).toBe('Meets the rule');
    expect(first.getByText('You are 28 years 6 months 17 days')).toBeTruthy();
    const start = first.getAllByRole('link', { name: /Start application/ });
    expect(start).toHaveLength(1);
    expect(start[0]?.getAttribute('href')).toBe('/drives/d1/apply');
    expect(start[0]?.textContent).toBe('Start application Drive d1');
    expect(start[0]?.querySelector('.rb-sr')?.textContent).toBe(' Drive d1');
  });

  it('R1-13 (support) an unknown row shows the words of the form check and the reason text', () => {
    const view = show('en', [
      drive('d1', {
        eligibility: {
          overall: 'unknown',
          missingSections: [],
          rules: [
            {
              ruleId: 'post_gender',
              outcome: 'unknown',
              reason: 'depends_on_form',
              text: { en: 'The post fits your gender', bn: 'পদ' },
              value: null,
            },
          ],
        },
      }),
    ]);
    const unknown = view.container.querySelector('.rb-rule-unknown');
    expect(unknown?.textContent).toBe('Checked in the application form');
    expect(unknown?.querySelector('svg')).not.toBeNull();
    expect(view.getByText('The result depends on a choice in the application form.')).toBeTruthy();
  });

  it('R1-13 (support) a drive that the candidate cannot apply to has no start link and has the edit link', () => {
    const view = show('en', [
      drive('d1', {
        eligibility: {
          overall: 'not_eligible',
          missingSections: [],
          rules: [{ ...AGE, outcome: 'does_not_meet', reason: 'over_age' }],
        },
        canStart: false,
      }),
    ]);
    expect(view.queryByRole('link', { name: /Start application/ })).toBeNull();
    expect(view.getByRole('link', { name: 'Edit profile' }).getAttribute('href')).toBe('/profile');
    expect(view.getByText('You cannot apply to this advertisement.')).toBeTruthy();
    expect(view.container.querySelector('.rb-rule-no')?.textContent).toBe('Does not meet the rule');
    expect(
      view.getByText('You are 28 years 6 months 17 days. Your age is above the upper limit.'),
    ).toBeTruthy();
  });

  it('R1-13 (support) a drive before its window shows the opening time and no start link', () => {
    const view = show('en', [
      drive('d1', { window: 'upcoming', opensAt: '2024-03-09T06:00:01+05:30', canStart: false }),
    ]);
    expect(view.container.querySelector('.rb-deadline')?.textContent).toBe(
      'Opens on 9 March 2024, 6:00 am',
    );
    expect(view.queryByRole('link', { name: /Start application/ })).toBeNull();
  });

  it('R1-13 (support) Bengali gives the Bengali paths, names and words', () => {
    const view = show('bn', [
      drive('d1'),
      drive('d2', {
        eligibility: { overall: 'not_eligible', missingSections: [], rules: [AGE] },
        canStart: false,
      }),
    ]);
    const cards = view.getAllByRole('article');
    expect(within(cards[0] as HTMLElement).getByRole('heading', { level: 2 }).textContent).toBe(
      'ড্রাইভ d1',
    );
    const links = view.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain('/bn/drives/d1/apply');
    expect(links).toContain('/bn/profile');
    const deadline = cards[0]?.querySelector('.rb-deadline')?.textContent ?? '';
    expect(deadline).toContain('২৯ মার্চ ২০২৪');
    expect(deadline).not.toMatch(/[0-9]/);
  });

  it('R1-13 (support) no drive gives the empty state', () => {
    const view = show('en', []);
    expect(view.getByText('No advertisement is open now.')).toBeTruthy();
    expect(view.queryAllByRole('article')).toHaveLength(0);
  });

  it('R1-13 (support) a profile that is not complete gives 1 notice with the missing sections and no rule rows', () => {
    const incomplete = drive('d1', {
      eligibility: {
        overall: 'profile_incomplete',
        missingSections: ['address', 'education', 'languages'],
        rules: [],
      },
      fee: null,
      canStart: false,
    });
    const view = show('en', [incomplete, { ...incomplete, driveCode: 'd2' }]);
    const notices = view.container.querySelectorAll('.rb-notice-warning');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.textContent).toContain(
      'Your profile is not complete. Complete these sections to see if you can apply: Address, Education, Language.',
    );
    expect(
      within(notices[0] as HTMLElement)
        .getByRole('link', { name: 'Complete your profile' })
        .getAttribute('href'),
    ).toBe('/profile');
    expect(view.container.querySelector('.rb-checks')).toBeNull();
    expect(view.container.textContent).not.toContain('Fee for your category');
    expect(view.queryByRole('link', { name: /Start application/ })).toBeNull();
  });

  it('R1-13 (support) an eligible drive with missing sections names them', () => {
    const view = show('en', [
      drive('d1', {
        eligibility: {
          overall: 'eligible',
          missingSections: ['education', 'languages'],
          rules: [AGE],
        },
      }),
    ]);
    expect(
      view.getByText(
        'Complete these profile sections before you submit an application: Education, Language.',
      ),
    ).toBeTruthy();
  });
});

describe('the rows and the paths of the drive list', () => {
  it('R1-13 (support) rowsOf gives the rule ID, the text, the result and the value with the reason text', () => {
    const rules: DriveRuleItem[] = [
      AGE,
      { ...AGE, ruleId: 'a2', outcome: 'does_not_meet', reason: 'over_age' },
      { ...AGE, ruleId: 'a3', outcome: 'unknown', reason: 'depends_on_claim', value: null },
      { ...AGE, ruleId: 'a4', outcome: 'unknown', reason: null, value: null },
    ];
    expect(rowsOf(rules, 'en')).toStrictEqual([
      {
        id: AGE.ruleId,
        rule: AGE.text.en,
        result: 'meets',
        value: 'You are 28 years 6 months 17 days',
      },
      {
        id: 'a2',
        rule: AGE.text.en,
        result: 'fails',
        value: 'You are 28 years 6 months 17 days. Your age is above the upper limit.',
      },
      {
        id: 'a3',
        rule: AGE.text.en,
        result: 'unknown',
        value:
          'A service group or a departmental claim can give a higher age limit. The application form checks it.',
      },
      { id: 'a4', rule: AGE.text.en, result: 'unknown', value: '' },
    ]);
    expect(rowsOf([AGE], 'bn')).toStrictEqual([
      { id: AGE.ruleId, rule: AGE.text.bn, result: 'meets', value: 'আপনার বয়স ২৮ বছর' },
    ]);
  });

  it('TC-R1-59-59 (unit) (review) rowsOf ends the value with a full stop before the reason', () => {
    const over = { ...AGE, outcome: 'does_not_meet' as const, reason: 'over_age' as const };
    expect(rowsOf([over], 'en')[0]?.value).toBe(
      'You are 28 years 6 months 17 days. Your age is above the upper limit.',
    );
    expect(rowsOf([over], 'bn')[0]?.value).toBe('আপনার বয়স ২৮ বছর। আপনার বয়স ঊর্ধ্বসীমার বেশি।');
    // A value that ends with its full stop keeps 1 full stop.
    const ended = { ...over, value: { en: 'You are 31 years.', bn: 'আপনার বয়স ৩১ বছর।' } };
    expect(rowsOf([ended], 'en')[0]?.value).toBe(
      'You are 31 years. Your age is above the upper limit.',
    );
    expect(rowsOf([ended], 'bn')[0]?.value).toBe('আপনার বয়স ৩১ বছর। আপনার বয়স ঊর্ধ্বসীমার বেশি।');
    // A value with no reason does not change.
    expect(rowsOf([AGE], 'en')[0]?.value).toBe('You are 28 years 6 months 17 days');
  });

  it('R1-13 (support) the log-in path and the start path in each language', () => {
    expect(drivesLogInHref('en')).toBe('/log-in?returnTo=%2Fdrives');
    expect(drivesLogInHref('bn')).toBe('/bn/log-in?returnTo=%2Fbn%2Fdrives');
    expect(startHref('kp_x', 'en')).toBe('/drives/kp_x/apply');
    expect(startHref('kp_x', 'bn')).toBe('/bn/drives/kp_x/apply');
  });

  it('R1-13 (support) the page with no session goes to the log-in page', async () => {
    cookieJar.token = undefined;
    await expect(drivesPage('en')).rejects.toThrow('redirect /log-in?returnTo=%2Fdrives');
    await expect(drivesPage('bn')).rejects.toThrow('redirect /bn/log-in?returnTo=%2Fbn%2Fdrives');
  });
});
