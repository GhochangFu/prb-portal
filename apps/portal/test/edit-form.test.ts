// @vitest-environment jsdom
// R1-22 (plan Task 8, planner decision P22): the edit of a submitted application in layout A. The
// API client and next/navigation are mocks. The values are invented. Owner answer Q5 (b) of
// 2026-12-18: the page has 2 OTP fields (the code of the SMS and the code of the e-mail); both are
// necessary before the save.
import type { DraftView } from '@prb/application/form';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { loadSiteSettings } from '@prb/ui';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requestEditOtp: vi.fn(),
  verifyEditOtp: vi.fn(),
  saveEdit: vi.fn(),
  probePdf: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { EditForm } = await import('../components/apply/edit/EditForm.js');
const { ApplicationItemCard } = await import('../components/applications/ApplicationItemCard.js');
type EditView = import('../lib/edit-view.js').EditView;

const requestEditOtp = vi.mocked(client.requestEditOtp);
const verifyEditOtp = vi.mocked(client.verifyEditOtp);
const saveEdit = vi.mocked(client.saveEdit);

/** The 4 fields of the edit window of the fixture (invented, in the form of wbp_cons_2024). */
const FIELDS = ['category', 'service_years', 'class_x_year', 'hs_year'];
const TOKEN = 'tok-r1-22-test';
const EMAIL_TOKEN = 'tok-r1-22-mail';
const CODE = '246813';
const EMAIL_CODE = '975310';
/** The names of the boxes of the 2 OTP fields. */
const SMS_BOXES = 'input[name="edit-otp"]';
const EMAIL_BOXES = 'input[name="edit-otp-email"]';

/** The verify mock: a token for each channel. */
function verifiedByChannel(): void {
  verifyEditOtp.mockImplementation((_drive, channel) =>
    Promise.resolve({
      ok: true,
      value: { verificationToken: channel === 'sms' ? TOKEN : EMAIL_TOKEN },
    }),
  );
}

function boxesOf(container: HTMLElement, selector: string): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>(selector)];
}

/** A submitted application of an invented candidate. */
function submitted(): DraftView {
  const view = draftView('wbp_cons_2024');
  return {
    ...view,
    state: 'submitted',
    applicationNo: 'TE24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    paymentState: 'not_required',
    place: 'Barasat',
    values: {
      ...view.values,
      service_group: 'H',
      service_years: 3,
      service_months: 0,
      service_days: 0,
      nco: false,
      msp: false,
      class_x_year: 2011,
      hs_passed: true,
      hs_year: 2013,
    },
    visibleFields: view.form.fields
      .filter(
        (field) =>
          field.showIf === undefined ||
          [
            'service_years',
            'service_months',
            'service_days',
            'hs_year',
            'graduation_year',
          ].includes(field.id),
      )
      .map((field) => field.id),
    sections: view.sections.map((section) => ({ id: section.id, state: 'complete' as const })),
  };
}

function editView(changes: Partial<EditView> = {}): EditView {
  return {
    applicationNo: 'TE24000001',
    version: 1,
    window: 'open',
    held: false,
    cancelled: false,
    editsUsed: 0,
    editsLeft: 1,
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 1,
    fields: [...FIELDS],
    categoryChanges: [],
    uploads: [],
    view: submitted(),
    ...changes,
  };
}

function show(edit: EditView, lang: 'en' | 'bn' = 'en') {
  return render(createElement(EditForm, { lang, edit }));
}

/** The names of the form controls with a name (input, select, textarea). */
function names(container: HTMLElement): string[] {
  return [
    ...new Set(
      [...container.querySelectorAll<HTMLInputElement>('input[name], select[name], textarea[name]')]
        .map((element) => element.name)
        .filter((name) => name !== ''),
    ),
  ].sort();
}

function button(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((item) => item.textContent.trim() === text);
}

function input(container: HTMLElement, name: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (found === null) throw new Error(`no input ${name}`);
  return found;
}

/** Changes service_years to 5, sends the OTP and types the 2 codes. */
async function changeAndType(container: HTMLElement): Promise<void> {
  fireEvent.change(input(container, 'service_years'), { target: { value: '5' } });
  const send = button(container, 'Send OTP');
  if (send === undefined) throw new Error('no Send OTP');
  fireEvent.click(send);
  await waitFor(() => {
    expect(container.querySelectorAll('.rb-otp input')).toHaveLength(12);
  });
  boxesOf(container, SMS_BOXES).forEach((box, index) => {
    box.value = CODE[index] ?? '';
  });
  boxesOf(container, EMAIL_BOXES).forEach((box, index) => {
    box.value = EMAIL_CODE[index] ?? '';
  });
}

function saveButton(container: HTMLElement): HTMLButtonElement {
  const save = button(container, 'Save changes');
  if (save === undefined) throw new Error('no Save changes');
  return save;
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('the edit form of a submitted application', () => {
  it('R1-22 P22 a an open edit view has an input for each of the 4 fields and no other input', () => {
    const page = show(editView());
    expect(names(page.container)).toEqual([...FIELDS].sort());
    // The heading of the edit takes the focus at the load.
    const heading = page.container.querySelector('h2');
    expect(heading?.textContent).toBe('Edit your application');
    expect(document.activeElement).toBe(heading);
    expect(page.container.textContent).toContain(
      'You can edit your application 1 time. The edit window closes on 14 April 2024, 11:59 pm.',
    );
    expect(button(page.container, 'Send OTP')).toBeDefined();
    // The other values show as text.
    expect(page.container.textContent).toContain('State of domicile');
  });

  it('R1-22 P22 b a closed, not open, none, held, cancelled or used-up view has no input with a name and no Send OTP', () => {
    const cases: [EditView, string | null][] = [
      [editView({ window: 'closed' }), 'The edit window closed on 14 April 2024, 11:59 pm.'],
      [editView({ window: 'not_open' }), 'The edit window opens on 8 April 2024, 12:00 am.'],
      [
        editView({
          window: 'none',
          opensAt: undefined,
          closesAt: undefined,
          maxEdits: undefined,
          fields: undefined,
          categoryChanges: undefined,
          editsLeft: 0,
        }),
        null,
      ],
      [editView({ held: true }), 'You cannot edit this application now.'],
      [editView({ cancelled: true }), 'You cannot edit this application.'],
      [editView({ editsUsed: 1, editsLeft: 0, version: 2 }), 'You have used all your edits.'],
    ];
    for (const [edit, text] of cases) {
      const page = show(edit);
      expect(names(page.container), edit.window).toEqual([]);
      expect(button(page.container, 'Send OTP'), edit.window).toBeUndefined();
      expect(button(page.container, 'Save changes'), edit.window).toBeUndefined();
      if (text === null) {
        expect(page.container.textContent).not.toContain('edit window');
        expect(page.container.textContent).not.toContain('You can edit');
      } else {
        expect(page.container.textContent).toContain(text);
      }
      // The values show as text.
      expect(page.container.textContent).toContain('State of domicile');
      cleanup();
    }
  });

  it('R1-22 P22 c 2 fast clicks on Save changes send 1 save', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    let finish: (value: { ok: true; value: { verificationToken: string } }) => void = () => {};
    verifyEditOtp.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    saveEdit.mockResolvedValue({
      ok: true,
      value: editView({ version: 2, editsUsed: 1, editsLeft: 0 }),
    });
    const page = show(editView());
    await changeAndType(page.container);
    const save = saveButton(page.container);
    fireEvent.click(save);
    fireEvent.click(save);
    finish({ ok: true, value: { verificationToken: TOKEN } });
    await waitFor(() => {
      expect(saveEdit).toHaveBeenCalledTimes(1);
    });
    // 1 verify for each channel.
    expect(verifyEditOtp).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // The saved notice takes the focus.
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain(
        'Your changes are saved. We will send you a new application PDF.',
      );
    });
  });

  it('R1-22 P22 c 2 fast clicks on Send OTP send 1 request', async () => {
    let finish: (value: {
      ok: true;
      value: { expiresInSeconds: number; resendAfterSeconds: number };
    }) => void = () => {};
    requestEditOtp.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const page = show(editView());
    const send = button(page.container, 'Send OTP');
    if (send === undefined) throw new Error('no Send OTP');
    fireEvent.click(send);
    fireEvent.click(send);
    finish({ ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } });
    await waitFor(() => {
      expect(page.container.querySelectorAll('.rb-otp input')).toHaveLength(12);
    });
    expect(requestEditOtp).toHaveBeenCalledTimes(1);
    expect(requestEditOtp).toHaveBeenCalledWith('wbp_cons_2024');
    // The first box of the SMS OTP takes the focus; each field has the autofill hints.
    const first = boxesOf(page.container, SMS_BOXES)[0];
    expect(document.activeElement).toBe(first);
    for (const box of [first, boxesOf(page.container, EMAIL_BOXES)[0]]) {
      expect(box?.getAttribute('autocomplete')).toBe('one-time-code');
      expect(box?.getAttribute('inputmode')).toBe('numeric');
    }
    expect(page.container.textContent).toContain(
      'We sent 2 OTPs: 1 by SMS and 1 by e-mail. You need both to save your changes.',
    );
    expect(page.container.textContent).toContain('We sent an OTP to your mobile number by SMS.');
    expect(page.container.textContent).toContain('We sent another OTP to your e-mail address.');
    // The 2 fields have 2 names (their legends).
    const legends = [...page.container.querySelectorAll('.rb-otp')].map(
      (otp) => otp.closest('fieldset')?.querySelector('legend')?.textContent,
    );
    expect(legends).toEqual(['OTP from the SMS', 'OTP from the e-mail']);
  });

  it('TC-R1-163-05 (edit) the line about the Updates tab shows 1 time, after the e-mail code', async () => {
    const line =
      'Did the code not come? Look in the "Updates" tab and the spam folder of your e-mail.';
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    const page = show(editView());
    expect(page.container.textContent).not.toContain(line);
    const send = button(page.container, 'Send OTP');
    if (send === undefined) throw new Error('no Send OTP');
    fireEvent.click(send);
    await waitFor(() => {
      expect(page.container.querySelectorAll('.rb-otp input')).toHaveLength(12);
    });
    const text = page.container.textContent;
    expect(text.split(line)).toHaveLength(2);
    expect(text.indexOf(line)).toBeGreaterThan(text.indexOf('OTP from the e-mail'));
  });

  it('R1-22 P22 d after otp_invalid the OTP field is invalid and has the focus; the changed value stays', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    verifyEditOtp.mockResolvedValue({
      ok: false,
      answer: { status: 422, code: 'otp_invalid' },
      issues: [],
    });
    const page = show(editView());
    await changeAndType(page.container);
    fireEvent.click(saveButton(page.container));
    const first = boxesOf(page.container, SMS_BOXES)[0];
    await waitFor(() => {
      expect(first?.getAttribute('aria-invalid')).toBe('true');
    });
    expect(document.activeElement).toBe(first);
    expect(page.container.textContent).toContain(
      'The code is not correct or has expired. Check the SMS or send a new OTP.',
    );
    // Only the SMS field has the error.
    expect(boxesOf(page.container, EMAIL_BOXES)[0]?.hasAttribute('aria-invalid')).toBe(false);
    expect(input(page.container, 'service_years').value).toBe('5');
    expect(saveEdit).not.toHaveBeenCalled();
    // Send OTP stays active.
    const send = button(page.container, 'Send OTP');
    expect(send?.getAttribute('aria-disabled')).toBeNull();
    expect(send?.hasAttribute('disabled')).toBe(false);
  });

  it('R1-22 P22 e the body of the save holds only the changed fields and the 2 tokens; a refusal keeps the tokens', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    verifiedByChannel();
    saveEdit.mockResolvedValueOnce({
      ok: false,
      answer: { status: 409, code: 'not_eligible' },
      issues: [],
    });
    saveEdit.mockResolvedValueOnce({
      ok: true,
      value: editView({ version: 2, editsUsed: 1, editsLeft: 0 }),
    });
    const page = show(editView());
    await changeAndType(page.container);
    fireEvent.click(saveButton(page.container));
    await waitFor(() => {
      expect(saveEdit).toHaveBeenCalledTimes(1);
    });
    expect(verifyEditOtp).toHaveBeenCalledWith('wbp_cons_2024', 'sms', CODE);
    expect(verifyEditOtp).toHaveBeenCalledWith('wbp_cons_2024', 'email', EMAIL_CODE);
    expect(saveEdit).toHaveBeenCalledWith('wbp_cons_2024', {
      version: 1,
      changes: { service_years: 5 },
      smsToken: TOKEN,
      emailToken: EMAIL_TOKEN,
    });
    // The refusal: a notice with the focus; no code and no status number shows.
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain(
        'You cannot save this change. With it, you do not meet the rules of this recruitment.',
      );
    });
    expect(page.container.textContent).not.toMatch(/not_eligible|\b409\b/);
    // The next save uses the same token with no new verify.
    fireEvent.change(input(page.container, 'service_years'), { target: { value: '4' } });
    fireEvent.click(saveButton(page.container));
    await waitFor(() => {
      expect(saveEdit).toHaveBeenCalledTimes(2);
    });
    expect(verifyEditOtp).toHaveBeenCalledTimes(2);
    expect(saveEdit).toHaveBeenLastCalledWith('wbp_cons_2024', {
      version: 1,
      changes: { service_years: 4 },
      smsToken: TOKEN,
      emailToken: EMAIL_TOKEN,
    });
    // No token and no code in an attribute of the page.
    for (const secret of [TOKEN, EMAIL_TOKEN, CODE, EMAIL_CODE]) {
      expect(document.body.innerHTML).not.toContain(secret);
    }
  });

  it('R1-22 P22 e verification_invalid clears the 2 tokens: the next save verifies both codes again', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    verifiedByChannel();
    saveEdit.mockResolvedValue({
      ok: false,
      answer: { status: 422, code: 'verification_invalid' },
      issues: [],
    });
    const page = show(editView());
    await changeAndType(page.container);
    fireEvent.click(saveButton(page.container));
    await waitFor(() => {
      expect(page.container.textContent).toContain('The OTP check has expired. Send a new OTP.');
    });
    expect(verifyEditOtp).toHaveBeenCalledTimes(2);
    fireEvent.click(saveButton(page.container));
    // Both tokens are gone: both codes are verified again.
    await waitFor(() => {
      expect(verifyEditOtp).toHaveBeenCalledTimes(4);
    });
  });

  it('R1-22 P22 k the edit panel shows the application number in each state (TC-R1-22-81)', () => {
    const states: EditView[] = [
      editView(),
      editView({ window: 'closed' }),
      editView({ window: 'none', fields: undefined, editsLeft: 0 }),
    ];
    for (const [lang, label] of [
      ['en', 'Application number'],
      ['bn', 'আবেদন নম্বর'],
    ] as const) {
      for (const edit of states) {
        const page = show(edit, lang);
        const id = page.container.querySelector('.rb-id');
        expect(id?.textContent, edit.window).toBe('TE24000001');
        expect(page.container.textContent, edit.window).toContain(label);
        cleanup();
      }
    }
  });

  it('R1-22 P22 l after a wrong code the 6 boxes are empty, so a new code can be typed (TC-R1-22-83)', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    verifyEditOtp.mockResolvedValue({
      ok: false,
      answer: { status: 422, code: 'otp_invalid' },
      issues: [],
    });
    const page = show(editView());
    await changeAndType(page.container);
    fireEvent.click(saveButton(page.container));
    await waitFor(() => {
      expect(page.container.textContent).toContain(
        'The code is not correct or has expired. Check the SMS or send a new OTP.',
      );
    });
    const boxes = boxesOf(page.container, SMS_BOXES);
    expect(boxes).toHaveLength(6);
    expect(boxes.map((box) => box.value)).toEqual(['', '', '', '', '', '']);
    expect(document.activeElement).toBe(boxes[0]);
    // The changed value of the field stays.
    expect(input(page.container, 'service_years').value).toBe('5');
  });

  it('R1-22 P22 m new codes (Send OTP again) empty the boxes of both OTP fields', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 0 },
    });
    const page = show(editView());
    await changeAndType(page.container);
    const send = button(page.container, 'Send OTP');
    if (send === undefined) throw new Error('no Send OTP');
    fireEvent.click(send);
    await waitFor(() => {
      expect(requestEditOtp).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      const boxes = [...page.container.querySelectorAll<HTMLInputElement>('.rb-otp input')];
      expect(boxes.map((box) => box.value)).toEqual(Array.from({ length: 12 }, () => ''));
    });
    const first = boxesOf(page.container, SMS_BOXES)[0];
    expect(document.activeElement).toBe(first);
  });

  it('R1-22 P22 n Enter in a field before the OTP is sent asks for the OTP (1 request)', async () => {
    let finish: (value: {
      ok: true;
      value: { expiresInSeconds: number; resendAfterSeconds: number };
    }) => void = () => {};
    requestEditOtp.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const page = show(editView());
    const form = page.container.querySelector('form');
    if (form === null) throw new Error('no form');
    fireEvent.change(input(page.container, 'service_years'), { target: { value: '5' } });
    // 2 Enter keys (2 submits of the form) while the request runs.
    fireEvent.submit(form);
    fireEvent.submit(form);
    finish({ ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } });
    await waitFor(() => {
      expect(page.container.querySelectorAll('.rb-otp input')).toHaveLength(12);
    });
    expect(requestEditOtp).toHaveBeenCalledTimes(1);
    expect(verifyEditOtp).not.toHaveBeenCalled();
    expect(saveEdit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(boxesOf(page.container, SMS_BOXES)[0]);
    expect(input(page.container, 'service_years').value).toBe('5');
  });

  it('R1-22 P22 p a wrong e-mail code: the e-mail field has the error and the focus; the SMS token stays', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    verifyEditOtp.mockImplementation((_drive, channel) =>
      Promise.resolve(
        channel === 'sms'
          ? { ok: true as const, value: { verificationToken: TOKEN } }
          : { ok: false as const, answer: { status: 422, code: 'otp_invalid' }, issues: [] },
      ),
    );
    saveEdit.mockResolvedValue({
      ok: true,
      value: editView({ version: 2, editsUsed: 1, editsLeft: 0 }),
    });
    const page = show(editView());
    await changeAndType(page.container);
    fireEvent.click(saveButton(page.container));
    const email = boxesOf(page.container, EMAIL_BOXES);
    await waitFor(() => {
      expect(email[0]?.getAttribute('aria-invalid')).toBe('true');
    });
    expect(document.activeElement).toBe(email[0]);
    expect(page.container.textContent).toContain(
      'The code is not correct or has expired. Check the e-mail or send a new OTP.',
    );
    expect(boxesOf(page.container, SMS_BOXES)[0]?.hasAttribute('aria-invalid')).toBe(false);
    expect(email.map((box) => box.value)).toEqual(['', '', '', '', '', '']);
    expect(saveEdit).not.toHaveBeenCalled();
    // The next save verifies only the e-mail code; the SMS token of the first verify stays.
    verifiedByChannel();
    email.forEach((box, index) => {
      box.value = EMAIL_CODE[index] ?? '';
    });
    fireEvent.click(saveButton(page.container));
    await waitFor(() => {
      expect(saveEdit).toHaveBeenCalledTimes(1);
    });
    expect(verifyEditOtp).toHaveBeenCalledTimes(3);
    expect(verifyEditOtp).toHaveBeenLastCalledWith('wbp_cons_2024', 'email', EMAIL_CODE);
    expect(saveEdit).toHaveBeenCalledWith('wbp_cons_2024', {
      version: 1,
      changes: { service_years: 5 },
      smsToken: TOKEN,
      emailToken: EMAIL_TOKEN,
    });
  });

  it('R1-22 P22 q both codes are necessary: an empty e-mail field stops the save before any verify', async () => {
    requestEditOtp.mockResolvedValue({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    const page = show(editView());
    await changeAndType(page.container);
    for (const box of boxesOf(page.container, EMAIL_BOXES)) box.value = '';
    fireEvent.click(saveButton(page.container));
    const email = boxesOf(page.container, EMAIL_BOXES)[0];
    await waitFor(() => {
      expect(email?.getAttribute('aria-invalid')).toBe('true');
    });
    expect(document.activeElement).toBe(email);
    expect(verifyEditOtp).not.toHaveBeenCalled();
    expect(saveEdit).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'TC-R1-122-16 (edit, after a first code: %s) the limit of the day shows the helpdesk contact',
    async (after) => {
      const page = show(editView());
      if (after) {
        requestEditOtp.mockResolvedValueOnce({
          ok: true,
          value: { expiresInSeconds: 600, resendAfterSeconds: 0 },
        });
        await changeAndType(page.container);
      }
      requestEditOtp.mockResolvedValueOnce({
        ok: false,
        answer: { status: 429, code: 'daily_limit_reached' },
        issues: [],
      });
      const send = button(page.container, 'Send OTP');
      if (send === undefined) throw new Error('no Send OTP');
      fireEvent.click(send);
      const { helpline, email } = loadSiteSettings();
      await waitFor(() => {
        expect(document.activeElement?.textContent).toBe(
          'We cannot send more codes to your mobile number or e-mail address today. ' +
            `Try again tomorrow. If you need help now, contact the WBPRB helpdesk (${helpline}, ${email}).`,
        );
      });
    },
  );

  it('TC-R1-122-16 (edit, bn) the limit of the day shows the helpdesk contact in Bengali', async () => {
    requestEditOtp.mockResolvedValueOnce({
      ok: false,
      answer: { status: 429, code: 'daily_limit_reached' },
      issues: [],
    });
    const page = show(editView(), 'bn');
    const send = button(page.container, 'ওটিপি পাঠান');
    if (send === undefined) throw new Error('no Send OTP');
    fireEvent.click(send);
    const { helpline, email } = loadSiteSettings();
    await waitFor(() => {
      const text = document.activeElement?.textContent;
      expect(text).toContain('আজ আর কোনো কোড পাঠানো যাবে না। আগামীকাল আবার চেষ্টা করুন।');
      expect(text).toContain(`পর্ষদের হেল্পডেস্কে (${helpline}, ${email}) যোগাযোগ করুন।`);
    });
  });

  it('R1-22 P22 r an account with no e-mail address: Send OTP shows a notice with the focus', async () => {
    requestEditOtp.mockResolvedValue({
      ok: false,
      answer: { status: 409, code: 'email_required' },
      issues: [],
    });
    const page = show(editView());
    const send = button(page.container, 'Send OTP');
    if (send === undefined) throw new Error('no Send OTP');
    fireEvent.click(send);
    await waitFor(() => {
      expect(document.activeElement?.textContent).toContain(
        'Your account has no e-mail address, so we cannot send the second OTP. Call the helpline to add an e-mail address.',
      );
    });
    expect(page.container.querySelectorAll('.rb-otp input')).toHaveLength(0);
    expect(page.container.textContent).not.toMatch(/email_required|\b409\b/);
  });

  it('R1-22 P22 f the card of a complete application shows Edit the application only with the edit key', () => {
    const base: ApplicationListItem = {
      driveCode: 't_edit_2024',
      names: { en: 'Test edit drive 2024', bn: 'পরীক্ষা সংশোধন নিয়োগ ২০২৪' },
      applicationNo: 'TE24000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: '2024-03-10T06:30:00.000Z',
      nextAction: { kind: 'download', href: '/candidate/v1/drives/t_edit_2024/application/pdf' },
    };
    const withEdit: ApplicationListItem = {
      ...base,
      nextAction: {
        kind: 'download',
        href: '/candidate/v1/drives/t_edit_2024/application/pdf',
        edit: '/drives/t_edit_2024/apply?section=edit',
      },
    };
    for (const [lang, prefix, text] of [
      ['en', '', 'Edit the application'],
      ['bn', '/bn', 'আবেদন সংশোধন করুন'],
    ] as const) {
      const page = render(createElement(ApplicationItemCard, { lang, item: withEdit }));
      const links = within(page.container).getAllByRole('link');
      expect(links).toHaveLength(2);
      expect(links[0]?.getAttribute('href')).toBe(
        '/candidate/v1/drives/t_edit_2024/application/pdf',
      );
      expect(links[1]?.textContent.startsWith(text)).toBe(true);
      expect(links[1]?.getAttribute('href')).toBe(
        `${prefix}/drives/t_edit_2024/apply?section=edit`,
      );
      cleanup();
    }
    const page = render(createElement(ApplicationItemCard, { lang: 'en', item: base }));
    expect(within(page.container).getAllByRole('link')).toHaveLength(1);
  });
});
