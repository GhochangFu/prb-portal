// @vitest-environment jsdom
// The save hook of the edit forms (components/profile/useSectionSave.ts) and the form helper
// textOf (components/profile/formData.ts). The router and the PUT call are replaced; the hook
// itself runs in React (renderHook) with a real form in the jsdom page.
import { t } from '@prb/ui';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveResult } from '../lib/candidate-api.client.js';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => ({ saveSection: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/candidate-api.client', () => ({ saveSection: api.saveSection }));

const { textOf } = await import('../components/profile/formData.js');
const { fieldIdOf, useSectionSave } = await import('../components/profile/useSectionSave.js');
const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { EducationForm } = await import('../components/profile/EducationForm.js');
type CheckResult = import('../components/profile/useSectionSave.js').CheckResult;

// A form with text inputs (in this order in the page) and the given values.
function formWith(fields: Readonly<Record<string, string>>): HTMLFormElement {
  const form = document.createElement('form');
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.name = name;
    input.id = fieldIdOf(name);
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  return form;
}

// A save that does not end until the test calls resolve.
function pendingSave(): (result: SaveResult) => void {
  let resolve: (result: SaveResult) => void = () => undefined;
  api.saveSection.mockImplementationOnce(
    () =>
      new Promise<SaveResult>((r) => {
        resolve = r;
      }),
  );
  return (result) => {
    resolve(result);
  };
}

const passes = (): CheckResult => ({ ok: true, body: { version: 3 } });

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  api.saveSection.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('textOf (the text value of a form field)', () => {
  it('gives the string value of the field', () => {
    const data = new FormData();
    data.set('fatherName', 'Ram Das');
    expect(textOf(data, 'fatherName')).toBe('Ram Das');
  });

  it('gives an empty string for a missing field', () => {
    expect(textOf(new FormData(), 'gender')).toBe('');
  });

  it('gives an empty string for a file value', () => {
    const data = new FormData();
    data.set('photo', new File(['x'], 'a.png'));
    expect(textOf(data, 'photo')).toBe('');
  });
});

describe('fieldIdOf', () => {
  it('joins the parts of a path with -', () => {
    expect(fieldIdOf('permanent.pinCode')).toBe('permanent-pinCode');
    expect(fieldIdOf('items.0.board')).toBe('items-0-board');
    expect(fieldIdOf('fatherName')).toBe('fatherName');
  });
});

describe('useSectionSave', () => {
  it('a check with errors shows them in the order of the fields and sends no request', () => {
    const form = formWith({ fatherName: '', 'permanent.pinCode': '12' });
    const check = vi.fn<(data: FormData) => CheckResult>(() => ({
      ok: false,
      // The rules give the pin code first; the page has the father name first.
      fields: [
        { path: 'permanent.pinCode', code: 'pin_invalid' },
        { path: 'fatherName', code: 'required' },
      ],
    }));
    const { result } = renderHook(() => useSectionSave({ lang: 'en', section: 'personal', check }));

    act(() => {
      result.current.submit(form);
    });

    expect(check).toHaveBeenCalledTimes(1);
    const data = check.mock.calls[0]?.[0];
    expect(data?.get('permanent.pinCode')).toBe('12');
    expect(api.saveSection).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual([
      { field: 'fatherName', message: t('en', 'profile.error.fatherName.required') },
      { field: 'permanent-pinCode', message: t('en', 'profile.error.pinCode.pin_invalid') },
    ]);
    expect(result.current.errorOf('permanent-pinCode')).toBe(
      t('en', 'profile.error.pinCode.pin_invalid'),
    );
    expect(result.current.errorOf('fatherName')).not.toBe(t('en', 'profile.error.generic'));
    expect(result.current.errorOf('motherName')).toBeUndefined();
    expect(result.current.busy).toBe(false);
  });

  it('the error text is in the language of the page, and fieldOf maps a path to its field', () => {
    const form = formWith({ line: '' });
    const { result } = renderHook(() =>
      useSectionSave({
        lang: 'bn',
        section: 'address',
        check: () => ({ ok: false, fields: [{ path: 'present.line', code: 'required' }] }),
        fieldOf: (path) => `x-${path}`,
      }),
    );
    act(() => {
      result.current.submit(form);
    });
    expect(result.current.errors).toEqual([
      { field: 'x-present.line', message: t('bn', 'profile.error.line.required') },
    ]);
  });

  it('a new submit first removes the old errors in a render of its own', () => {
    const form = formWith({ fatherName: '' });
    const seen: number[] = [];
    const { result } = renderHook(() => {
      const save = useSectionSave({
        lang: 'en',
        section: 'personal',
        check: () => ({ ok: false, fields: [{ path: 'fatherName', code: 'required' }] }),
      });
      seen.push(save.errors.length);
      return save;
    });
    act(() => {
      result.current.submit(form);
    });
    seen.length = 0;
    act(() => {
      result.current.submit(form);
    });
    // The error summary unmounts (0 errors) and mounts again (1 error): it then takes the focus.
    expect(seen).toEqual([0, 1]);
  });

  it('a save opens the read view with ?saved=<section> after onSaved', async () => {
    const form = formWith({ fatherName: 'Ram' });
    const order: string[] = [];
    api.saveSection.mockResolvedValueOnce({ status: 'saved' });
    router.push.mockImplementation(() => order.push('push'));
    router.refresh.mockImplementation(() => order.push('refresh'));
    const onSaved = vi.fn(() => order.push('onSaved'));
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'personal', check: passes, onSaved }),
    );

    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });

    expect(api.saveSection).toHaveBeenCalledWith('personal', { version: 3 });
    expect(onSaved).toHaveBeenCalledWith(form);
    expect(router.push).toHaveBeenCalledWith('/profile?saved=personal#personal');
    expect(order).toEqual(['onSaved', 'push', 'refresh']);
    expect(result.current.errors).toEqual([]);
    expect(result.current.notice).toBeUndefined();
  });

  it('savedAs and the Bengali page give the ?saved= value and the /bn path', async () => {
    const form = formWith({ aadhaar: '' });
    api.saveSection.mockResolvedValueOnce({ status: 'saved' });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'bn', section: 'aadhaar', check: passes, savedAs: 'aadhaarRemoved' }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    // The Aadhaar row is in the personal section: the page opens there.
    expect(router.push).toHaveBeenCalledWith('/bn/profile?saved=aadhaarRemoved#personal');
    expect(result.current.anchor).toBe('personal');
  });

  it('is busy during the save, and a second submit then sends no request', async () => {
    const form = formWith({ fatherName: 'Ram' });
    const finish = pendingSave();
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'personal', check: passes }),
    );

    act(() => {
      result.current.submit(form);
    });
    expect(result.current.busy).toBe(true);
    act(() => {
      result.current.submit(form);
    });
    expect(api.saveSection).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish({ status: 'failed' });
      await Promise.resolve();
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.notice).toBe('failed');
  });

  it('422 profile_invalid shows the field errors of the server', async () => {
    const form = formWith({ 'items.0.board': 'x' });
    api.saveSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [{ path: 'items.0.board', code: 'invalid_character' }],
    });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'education', check: passes }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    expect(result.current.errors).toEqual([
      { field: 'items-0-board', message: t('en', 'profile.error.board.invalid_character') },
    ]);
    expect(result.current.notice).toBeUndefined();
    expect(result.current.busy).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('422 aadhaar_invalid shows the invalid text under the Aadhaar field', async () => {
    const form = formWith({ aadhaar: '123412341234' });
    api.saveSection.mockResolvedValueOnce({ status: 'aadhaar_invalid' });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'aadhaar', check: passes }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    expect(result.current.errors).toEqual([
      { field: 'aadhaar', message: t('en', 'profile.error.aadhaar.invalid') },
    ]);
  });

  it('409 profile_changed shows the conflict notice and no field errors', async () => {
    const form = formWith({ fatherName: 'Ram' });
    api.saveSection.mockResolvedValueOnce({ status: 'conflict' });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'personal', check: passes }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    expect(result.current.notice).toBe('conflict');
    expect(result.current.errors).toEqual([]);
    expect(result.current.busy).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a failed save (500 or network) shows the failed notice; the next submit removes it', async () => {
    const form = formWith({ fatherName: 'Ram' });
    api.saveSection.mockResolvedValueOnce({ status: 'failed' });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'personal', check: passes }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    expect(result.current.notice).toBe('failed');
    expect(result.current.busy).toBe(false);

    const finish = pendingSave();
    act(() => {
      result.current.submit(form);
    });
    expect(result.current.notice).toBeUndefined();
    await act(async () => {
      finish({ status: 'saved' });
      await Promise.resolve();
    });
  });

  it('401 opens the log-in page with the return path of the profile page', async () => {
    const form = formWith({ fatherName: 'Ram' });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    api.saveSection.mockResolvedValueOnce({ status: 'unauthorized' });
    const { result } = renderHook(() =>
      useSectionSave({ lang: 'en', section: 'personal', check: passes }),
    );
    await act(async () => {
      result.current.submit(form);
      await Promise.resolve();
    });
    expect(assign).toHaveBeenCalledWith('/log-in?returnTo=%2Fprofile');
    expect(router.push).not.toHaveBeenCalled();
    // The page goes away: the form stays busy, so no second save starts.
    expect(result.current.busy).toBe(true);
  });

  it('clearErrors removes the errors that show', () => {
    const form = formWith({ fatherName: '' });
    const { result } = renderHook(() =>
      useSectionSave({
        lang: 'en',
        section: 'personal',
        check: () => ({ ok: false, fields: [{ path: 'fatherName', code: 'required' }] }),
      }),
    );
    act(() => {
      result.current.submit(form);
    });
    expect(result.current.errors).toHaveLength(1);
    act(() => {
      result.current.clearErrors();
    });
    expect(result.current.errors).toEqual([]);
    expect(result.current.errorOf('fatherName')).toBeUndefined();
  });
});

describe('server field errors of the legacy fields', () => {
  // Submits the form of the page and lets the save end.
  async function submit(container: HTMLElement): Promise<void> {
    const form = container.querySelector('form');
    if (form === null) throw new Error('no form');
    await act(async () => {
      fireEvent.submit(form);
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  function summaryLinks(container: HTMLElement): (string | null)[] {
    return [...container.querySelectorAll('.rb-errsum a')].map((a) => a.getAttribute('href'));
  }

  it('TC-R1-61-87 a 422 goes to the category field, then to the marks of qualification 2', async () => {
    api.saveSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [{ path: 'category', code: 'value_not_allowed' }],
    });
    const personal = render(
      createElement(PersonalForm, {
        lang: 'en',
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
        // R1-93: the locked state of permanent residence.
        permanentState: { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true },
      }),
    );
    await submit(personal.container);
    expect(api.saveSection).toHaveBeenCalledTimes(1);
    expect(personal.container.querySelector('#category-error')?.textContent).toBe(
      t('en', 'profile.error.category.value_not_allowed'),
    );
    expect(summaryLinks(personal.container)).toEqual(['#category']);
    cleanup();

    api.saveSection.mockResolvedValueOnce({
      status: 'invalid',
      fields: [{ path: 'items.1.marks', code: 'marks_out_of_range' }],
    });
    const item = (level: 'madhyamik' | 'higher_secondary', year: number) => ({
      level,
      board: 'WBBSE',
      year,
      rollNumber: null,
      marks: 60,
      grade: null,
    });
    const education = render(
      createElement(EducationForm, {
        lang: 'en',
        version: 7,
        items: [item('madhyamik', 2019), item('higher_secondary', 2021)],
      }),
    );
    await submit(education.container);
    expect(api.saveSection).toHaveBeenCalledTimes(2);
    expect(education.container.querySelector('#items-1-marks-error')?.textContent).toBe(
      t('en', 'profile.error.marks.marks_out_of_range'),
    );
    expect(education.container.querySelector('#items-0-marks-error')).toBeNull();
    expect(summaryLinks(education.container)).toEqual(['#items-1-marks']);
  });
});
