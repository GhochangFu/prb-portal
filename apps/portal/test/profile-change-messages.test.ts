// @vitest-environment jsdom
// R1-147 (owner decision of 2026-12-29): the messages about a changed profile. Before a save, a form
// of the profile says which applications change; after a save, the saved text names the submitted
// application; a submitted application has the date of its details; a draft says that the profile
// changed after its start. The test data is invented.
import type { DraftView } from '@prb/application/form';
import type { ProfileView } from '@prb/profile';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { formatDate, t, type Lang } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfileApplications } from '../components/profile/applications.js';
import { ADDRESS_WB, draftView } from './apply-fixtures.js';

const cookieJar = vi.hoisted(() => ({ token: 'a'.repeat(43) }));
const server = vi.hoisted(() => ({
  loadProfile: vi.fn(),
  loadAccount: vi.fn(),
  loadContactRequest: vi.fn(),
  loadApplications: vi.fn(),
}));
const api = vi.hoisted(() => ({
  requestContactOtp: vi.fn(),
  verifyContactOtp: vi.fn(),
  changeContact: vi.fn(),
  // The session warning of the page reads the times after the page shows.
  readSessionTimes: () =>
    Promise.resolve({
      ok: true,
      value: { idleExpiresInSeconds: 1800, absoluteExpiresInSeconds: 28800 },
    }),
}));

vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => ({ value: cookieJar.token }) }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../lib/candidate-api.server', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...server,
}));
vi.mock('../lib/account-api.client', () => api);
vi.mock('../lib/account-api.server', () => ({
  loadAccountView: () =>
    Promise.resolve({
      status: 'ok',
      value: {
        registrationNumber: 'WBPRB26R0000001',
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        mobile: '9876500001',
        email: 'ananya@example.test',
      },
    }),
}));

const { profileApplicationsOf } = await import('../components/profile/applications.js');
const { ProfileScreen, profilePage } = await import('../components/profile/ProfileScreen.js');
const { ContactChangeFlow } = await import('../components/account/ContactChangeFlow.js');
const { contactPage } = await import('../components/account/contact-page.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');

const LANGS: readonly Lang[] = ['en', 'bn'];

const PROFILE: ProfileView = {
  version: 7,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender: 'female',
    category: 'SC',
    maritalStatus: 'unmarried',
    husbandName: null,
    religion: null,
    religionOther: null,
    community: null,
    obcCommunity: null,
  },
  contact: { mobile: '9876500001', email: 'ananya@example.test' },
  aadhaar: { last4: '2346' },
  address: { permanent: ADDRESS_WB, communicationSameAsPermanent: true, communication: null },
  permanentState: ADDRESS_WB.state,
  education: [
    {
      level: 'madhyamik',
      board: 'WBBSE',
      year: 2019,
      rollNumber: null,
      marks: 78.25,
      grade: null,
    },
  ],
  languages: [{ language: 'bengali', ability: 'read_write_speak' }],
  completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
  pendingSections: [],
};

function application(
  code: string,
  changes: Partial<ApplicationListItem> = {},
): ApplicationListItem {
  return {
    driveCode: code,
    names: { en: `Drive ${code}`, bn: `ড্রাইভ ${code}` },
    applicationNo: `ER26-${code}`,
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: '2024-03-10T06:30:00.000Z',
    nextAction: { kind: 'none' },
    ...changes,
  };
}
const OPEN_DRAFT = application('d5', {
  applicationNo: null,
  state: 'draft',
  paymentState: null,
  nextAction: { kind: 'continue', href: '/drives/d5/apply' },
});
const CLOSED_DRAFT = application('d6', {
  applicationNo: null,
  state: 'draft',
  paymentState: null,
});

const NONE: ProfileApplications = { submitted: [], inProgress: [] };
const ONE: ProfileApplications = {
  submitted: [{ name: 'Test Drive 2026', applicationNo: 'ER26000005' }],
  inProgress: [{ name: 'Open Drive 2027' }],
};
const THREE: ProfileApplications = {
  submitted: ['ER26000005', 'WC26000001', 'KS26000002'].map((applicationNo) => ({
    name: `Drive ${applicationNo}`,
    applicationNo,
  })),
  inProgress: [],
};

function screen(lang: Lang, extra: Record<string, unknown>): HTMLElement {
  return render(
    createElement(ProfileScreen, {
      lang,
      profile: PROFILE,
      registrationNumber: 'WBPRB26R0000001',
      ...extra,
    }),
  ).container;
}

function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The notice: the last part of the body of the form, directly before the actions. */
function noticeOf(root: HTMLElement): HTMLElement {
  const foot = root.querySelector('form .rb-profile-sec-foot');
  expect(foot?.querySelector('button[type="submit"]')).not.toBeNull();
  const notice = foot?.previousElementSibling?.lastElementChild;
  expect(notice?.className).toBe('rb-notice rb-notice-info');
  // A form that opens does not announce it as a change.
  expect(notice?.hasAttribute('role')).toBe(false);
  return notice as HTMLElement;
}

const linesOf = (notice: HTMLElement): string[] =>
  Array.from(notice.querySelectorAll('p, li'), (line) => textOf(line));

const FORMS = ['personal', 'address', 'education', 'languages'] as const;

let written: string[] = [];
beforeEach(() => {
  written = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
    written.push(String(line));
    return true;
  });
  server.loadProfile.mockResolvedValue({ status: 'ok', value: PROFILE });
  server.loadAccount.mockResolvedValue({
    status: 'ok',
    value: { registrationNumber: 'WBPRB26R0000001' },
  });
  server.loadContactRequest.mockResolvedValue({ status: 'ok', value: { open: false } });
  server.loadApplications.mockResolvedValue({
    status: 'ok',
    value: { applications: [application('d1'), OPEN_DRAFT] },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [...Object.values(server), ...Object.values(api)]) mock.mockReset();
});

describe('the applications of the notice', () => {
  it('TC-R1-147-01 submitted: each application with a number; in progress: a draft of an open drive', () => {
    const items = [
      application('d1'),
      application('d2', { paymentState: 'pending', nextAction: { kind: 'pay', inactive: true } }),
      application('d3', { state: 'held' }),
      application('d4', { state: 'cancelled' }),
      OPEN_DRAFT,
      CLOSED_DRAFT,
    ];
    expect(profileApplicationsOf(items, 'en')).toStrictEqual({
      submitted: ['d1', 'd2', 'd3', 'd4'].map((code) => ({
        name: `Drive ${code}`,
        applicationNo: `ER26-${code}`,
      })),
      inProgress: [{ name: 'Drive d5' }],
    });
    expect(profileApplicationsOf(items, 'bn').inProgress).toStrictEqual([{ name: 'ড্রাইভ d5' }]);
  });
});

describe('message 1: before the save', () => {
  it('TC-R1-147-02 each form has the applications directly above the actions', () => {
    for (const lang of LANGS) {
      for (const edit of FORMS) {
        const notice = noticeOf(screen(lang, { edit, applications: ONE }));
        expect(linesOf(notice), `${lang} ${edit}`).toEqual([
          t(lang, 'profile.change.submitted'),
          'Test Drive 2026: ER26000005',
          t(lang, 'profile.change.inProgress'),
          'Open Drive 2027',
          t(lang, 'profile.change.new'),
        ]);
        expect(textOf(notice.querySelector('.rb-id'))).toBe('ER26000005');
        cleanup();
      }
    }
  });

  it('TC-R1-147-03 no application: only the line on new applications', () => {
    for (const edit of FORMS) {
      const notice = noticeOf(screen('en', { edit, applications: NONE }));
      expect(linesOf(notice)).toEqual(['New applications will use the new details.']);
      cleanup();
    }
  });

  it('TC-R1-147-04 a list that did not load: the general text, and never "no application"', () => {
    for (const lang of LANGS) {
      const notice = noticeOf(screen(lang, { edit: 'address', applications: null }));
      expect(linesOf(notice)).toEqual([
        t(lang, 'profile.change.unknown'),
        t(lang, 'profile.change.new'),
      ]);
      cleanup();
    }
  });

  it('TC-R1-147-05 the 2 Aadhaar forms say that an application has no Aadhaar number', () => {
    for (const lang of LANGS) {
      for (const removeAadhaar of [false, true]) {
        for (const applications of [ONE, NONE, null]) {
          const notice = noticeOf(screen(lang, { edit: 'aadhaar', removeAadhaar, applications }));
          expect(linesOf(notice)).toEqual([t(lang, 'profile.change.aadhaar')]);
          cleanup();
        }
      }
    }
  });
});

describe('message 2: after the save', () => {
  const SAVED = [
    'profile.saved.personal',
    'profile.saved.address',
    'profile.saved.addressCategoryUr',
    'profile.saved.education',
    'profile.saved.languages',
    'profile.saved.aadhaar',
    'profile.saved.aadhaarRemoved',
  ] as const;
  const statusOf = (root: HTMLElement): string => {
    const all = root.querySelectorAll('.rb-profile-saved[role="status"]');
    expect(all).toHaveLength(1);
    return textOf(all[0]);
  };

  it('TC-R1-147-06 1 submitted application: the saved text and its number', () => {
    for (const lang of LANGS) {
      for (const savedKey of SAVED) {
        const root = screen(lang, { savedKey, applications: ONE });
        expect(statusOf(root)).toBe(
          `${t(lang, savedKey)} ${t(lang, 'profile.savedKept.one', { number: 'ER26000005' })}`,
        );
        expect(textOf(root.querySelector('.rb-profile-saved .rb-id'))).toBe('ER26000005');
        cleanup();
      }
    }
    expect(statusOf(screen('en', { savedKey: SAVED[0], applications: ONE }))).toBe(
      'Personal details saved. Your submitted application ER26000005 did not change.',
    );
  });

  it('TC-R1-147-06 several: the count; none or not loaded: only the saved text', () => {
    const savedKey = 'profile.saved.personal';
    expect(statusOf(screen('en', { savedKey, applications: THREE }))).toBe(
      'Personal details saved. Your 3 submitted applications did not change.',
    );
    cleanup();
    expect(statusOf(screen('bn', { savedKey, applications: THREE }))).toBe(
      `${t('bn', savedKey)} ${t('bn', 'profile.savedKept.many', { count: '৩' })}`,
    );
    cleanup();
    for (const applications of [NONE, null, { ...NONE, inProgress: ONE.inProgress }]) {
      expect(statusOf(screen('en', { savedKey, applications }))).toBe('Personal details saved.');
      cleanup();
    }
  });

  it('TC-R1-147-06 the saved text above an open form has the number too', () => {
    const root = screen('en', { edit: 'address', savedKey: SAVED[1], applications: ONE });
    expect(statusOf(root)).toContain('ER26000005 did not change.');
  });
});

describe('the page of the profile', () => {
  const page = async (query: Record<string, string>): Promise<HTMLElement> =>
    render(await profilePage('en', Promise.resolve(query))).container;

  it('TC-R1-147-07 it reads the applications only for a form or a saved text', async () => {
    await page({});
    await page({ saved: 'constructor' });
    expect(server.loadApplications).not.toHaveBeenCalled();
    cleanup();
    const form = await page({ edit: 'education' });
    expect(linesOf(noticeOf(form))).toContain('Drive d1: ER26-d1');
    expect(linesOf(noticeOf(form))).toContain('Drive d5');
    cleanup();
    const saved = await page({ saved: 'education' });
    expect(textOf(saved.querySelector('.rb-profile-saved'))).toContain('ER26-d1 did not change.');
    expect(server.loadApplications).toHaveBeenCalledTimes(2);
    // The profile does not wait the full time of a page for this part.
    expect(server.loadApplications).toHaveBeenCalledWith(cookieJar.token, 4000);
  });

  it('TC-R1-147-07 a list that fails: the form works, with 1 log line and no value in it', async () => {
    server.loadApplications.mockRejectedValue(new Error('candidate_api_timeout'));
    const form = await page({ edit: 'personal' });
    expect(linesOf(noticeOf(form))[0]).toBe(t('en', 'profile.change.unknown'));
    const lines = written.filter((line) => line.includes('own_applications_failed'));
    expect(lines).toHaveLength(1);
    const { time, ...line } = JSON.parse(lines[0] ?? '{}') as Record<string, string>;
    expect(time).toMatch(/Z$/);
    expect(line).toStrictEqual({
      event: 'own_applications_failed',
      code: 'candidate_api_timeout',
    });
    cleanup();
    const saved = await page({ saved: 'personal' });
    expect(textOf(saved.querySelector('.rb-profile-saved'))).toBe('Personal details saved.');
  });
});

describe('the change of the mobile number and the email ID', () => {
  const buttonOf = (root: HTMLElement, name: string): HTMLButtonElement => {
    const found = [...root.querySelectorAll('button')].find((item) => textOf(item) === name);
    if (found === undefined) throw new Error(`no button ${name}`);
    return found;
  };
  const press = async (root: HTMLElement, name: string): Promise<void> => {
    const button = buttonOf(root, name);
    await act(async () => {
      if (button.type === 'submit' && button.form !== null) fireEvent.submit(button.form);
      else button.click();
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  const typeCode = async (root: HTMLElement): Promise<void> => {
    root.querySelectorAll('input[name="otp"]').forEach((box) => {
      fireEvent.input(box, { target: { value: '1' } });
    });
    await press(root, 'Verify');
  };

  it('TC-R1-147-08 the notice is above the button of the first step only; the end names the application', async () => {
    api.requestContactOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    api.verifyContactOtp.mockResolvedValue({ ok: true, value: { verificationToken: 'token-1' } });
    api.changeContact.mockResolvedValue({ ok: true, value: null });
    const root = render(
      createElement(ContactChangeFlow, {
        lang: 'en',
        channel: 'sms',
        current: '9876500001',
        maxTries: 5,
        applications: ONE,
      }),
    ).container;
    const notice = buttonOf(root, 'Continue').previousElementSibling as HTMLElement;
    expect(linesOf(notice)).toEqual([
      t('en', 'profile.change.submitted'),
      'Test Drive 2026: ER26000005',
      t('en', 'profile.change.inProgress'),
      'Open Drive 2027',
      t('en', 'profile.change.new'),
    ]);
    fireEvent.input(root.querySelector('#new-value') as Element, {
      target: { value: '9876500021' },
    });
    await press(root, 'Continue');
    expect(root.querySelector('.rb-notice-info')).toBeNull();
    await press(root, 'Send OTP');
    await typeCode(root);
    await press(root, 'Send OTP');
    await typeCode(root);
    await press(root, 'Change mobile number');
    expect(api.changeContact).toHaveBeenCalledTimes(1);
    const status = [...root.querySelectorAll('[role="status"]')].map((item) => textOf(item));
    expect(status).toContainEqual(
      expect.stringMatching(/ Your submitted application ER26000005 did not change\.$/),
    );
  });

  it('TC-R1-147-08 the page reads the applications; a failed list gives the general text', async () => {
    const ok = render(await contactPage('en', 'email')).container;
    expect(textOf(ok.querySelector('.rb-notice-info'))).toContain('Drive d1: ER26-d1');
    cleanup();
    server.loadApplications.mockRejectedValue(new Error('candidate_api_500'));
    const failed = render(await contactPage('bn', 'sms')).container;
    expect(textOf(failed.querySelector('.rb-notice-info'))).toContain(
      t('bn', 'profile.change.unknown'),
    );
  });
});

function applyText(lang: Lang, view: DraftView, section?: string): HTMLElement {
  return render(createElement(ApplyScreen, { lang, view, sectionParam: section })).container;
}

describe('message 3: a submitted application', () => {
  it('TC-R1-147-10 the date of the details is between the confirmation and the answers', () => {
    const submittedAt = '2024-03-10T06:30:00.000Z';
    const view = draftView('wbp_cons_2024', {
      state: 'submitted',
      applicationNo: 'WC24000001',
      submittedAt,
      place: 'Kolkata',
      paymentState: 'not_required',
    });
    for (const lang of LANGS) {
      const root = applyText(lang, view);
      const text = t(lang, 'submitted.asOn', { date: formatDate(submittedAt, lang) });
      const page = root.querySelector('.rb-submitted-page');
      expect(textOf(page?.children[1])).toBe(text);
      expect(page?.children[1]?.className).toBe('rb-notice rb-notice-info');
      expect(textOf(root).split(text)).toHaveLength(2);
      cleanup();
    }
    expect(textOf(applyText('en', view))).toContain(
      'This application has your details as on 10 March 2024. A later change of your profile does not change it.',
    );
  });

  it('TC-R1-147-12 after an edit of the application the text also names the saved changes', () => {
    const submittedAt = '2024-03-10T06:30:00.000Z';
    const view = draftView('wbp_cons_2024', {
      state: 'submitted',
      applicationNo: 'WC24000001',
      submittedAt,
      place: 'Kolkata',
      paymentState: 'not_required',
      edited: true,
    });
    for (const lang of LANGS) {
      const root = applyText(lang, view);
      const date = formatDate(submittedAt, lang);
      expect(textOf(root.querySelector('.rb-submitted-page')?.children[1])).toBe(
        t(lang, 'submitted.asOnEdited', { date }),
      );
      expect(textOf(root)).not.toContain(t(lang, 'submitted.asOn', { date }));
      cleanup();
    }
    expect(t('en', 'submitted.asOnEdited', { date: '10 March 2024' })).toBe(
      'This application has your details as on 10 March 2024 and the changes that you saved in this application after that. A later change of your profile does not change it.',
    );
  });
});

describe('message 4: an application in progress', () => {
  it('TC-R1-147-11 only an open draft with the key has the message, on each step', () => {
    for (const lang of LANGS) {
      const text = t(lang, 'apply.profileChanged');
      const view = draftView('wbp_cons_2024');
      for (const section of ['personal', 'education', 'uploads', 'preview']) {
        const root = applyText(lang, { ...view, profileChanged: true }, section);
        const notices = [...root.querySelectorAll('.rb-notice-warning')].map((n) => textOf(n));
        expect(
          notices.filter((notice) => notice === text),
          section,
        ).toHaveLength(1);
        cleanup();
        expect(textOf(applyText(lang, view, section))).not.toContain(text);
        cleanup();
      }
      const closed = applyText(lang, { ...view, window: 'closed', profileChanged: true });
      expect(textOf(closed)).not.toContain(text);
      cleanup();
    }
    expect(t('en', 'apply.profileChanged')).toBe(
      'Your profile changed after you started this application. Check your details before you submit.',
    );
  });
});
