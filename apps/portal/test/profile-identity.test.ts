// @vitest-environment jsdom
// The name and the date of birth in the form of the personal details (R1-152): inputs until the
// first submitted application, read-only values with the reason after it. The router and fetch are
// replaced; the data is invented.
import type { ProfileView } from '@prb/profile';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADDRESS_WB } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { at } = await import('../components/account/messages.js');

const LANGS: readonly Lang[] = ['en', 'bn'];
const text = (lang: Lang, key: string): string => t(lang, key as MessageKey);

const PERSONAL: ProfileView['personal'] = {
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
};
const SENT = {
  submitted: [{ name: 'Test Drive 2026', applicationNo: 'ER26000005' }],
  inProgress: [],
};

const fetchMock = vi.fn<typeof fetch>();

function form(lang: Lang, extra: Record<string, unknown> = {}): HTMLElement {
  return render(
    createElement(PersonalForm, {
      lang,
      version: 7,
      personal: PERSONAL,
      permanentState: ADDRESS_WB.state,
      ...extra,
    }),
  ).container;
}

function input(root: HTMLElement, name: string): HTMLInputElement {
  const found = root.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (found === null) throw new Error(`no input ${name}`);
  return found;
}

async function submit(root: HTMLElement): Promise<void> {
  const element = root.querySelector('form');
  if (element === null) throw new Error('no form');
  await act(async () => {
    fireEvent.submit(element);
    await Promise.resolve();
  });
}

function bodyOf(call: number): Record<string, unknown> {
  return JSON.parse(fetchMock.mock.calls[call]?.[1]?.body as string) as Record<string, unknown>;
}

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the name and the date of birth in the personal form', () => {
  it('TC-R1-152-21 inputs with no submitted application; read only with the reason after it', async () => {
    for (const lang of LANGS) {
      for (const applications of [{ submitted: [], inProgress: [] }, null]) {
        const root = form(lang, { applications });
        expect(input(root, 'name').value).toBe('ANANYA MONDAL');
        expect(input(root, 'dateOfBirth-day').value).toBe('14');
        expect(input(root, 'dateOfBirth-month').value).toBe('08');
        expect(input(root, 'dateOfBirth-year').value).toBe('2003');
        expect(root.textContent).toContain(text(lang, 'profile.identity.hint'));
        expect(root.textContent).not.toContain(text(lang, 'profile.identity.locked'));
        cleanup();
      }
      const root = form(lang, { applications: SENT });
      expect(root.querySelector('[name="name"], [name^="dateOfBirth"]')).toBeNull();
      expect(root.textContent).toContain('ANANYA MONDAL');
      expect(root.textContent).toContain(text(lang, 'profile.identity.locked'));
      cleanup();
    }

    fetchMock.mockResolvedValue(answer(200, {}));
    await submit(form('en', { applications: SENT }));
    expect(bodyOf(0)).not.toHaveProperty('name');
    expect(bodyOf(0)).not.toHaveProperty('dateOfBirth');
    cleanup();

    const open = form('en');
    fireEvent.input(input(open, 'name'), { target: { value: 'Ananya Roy' } });
    fireEvent.input(input(open, 'dateOfBirth-day'), { target: { value: '15' } });
    await submit(open);
    expect(bodyOf(1)).toMatchObject({ name: 'ANANYA ROY', dateOfBirth: '2003-08-15' });
  });

  it('TC-R1-152-22 an error of each field is under it and in the summary, with no request', async () => {
    for (const lang of LANGS) {
      const cases: [Record<string, string>, string, Parameters<typeof at>[1]][] = [
        [{ name: '  ' }, 'name', 'account.error.nameRequired'],
        [{ name: 'A1!' }, 'name', 'account.error.name'],
        [
          { 'dateOfBirth-day': '31', 'dateOfBirth-month': '02' },
          'dateOfBirth-day',
          'account.error.dateOfBirth',
        ],
        [
          { 'dateOfBirth-day': '', 'dateOfBirth-month': '', 'dateOfBirth-year': '' },
          'dateOfBirth-day',
          'account.error.dateOfBirthRequired',
        ],
      ];
      for (const [values, target, key] of cases) {
        const root = form(lang);
        for (const [name, value] of Object.entries(values)) {
          fireEvent.input(input(root, name), { target: { value } });
        }
        await submit(root);
        const link = root.querySelector<HTMLAnchorElement>('.rb-errsum a');
        expect(link?.getAttribute('href')).toBe(`#${target}`);
        expect(link?.textContent).toBe(at(lang, key));
        expect(root.querySelector(`#${target}`)).not.toBeNull();
        expect(input(root, target).getAttribute('aria-invalid')).toBe('true');
        cleanup();
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();

    // The codes of the server have the same texts.
    fetchMock.mockResolvedValue(
      answer(422, {
        error: 'profile_invalid',
        fields: [
          { path: 'name', code: 'name_invalid' },
          { path: 'dateOfBirth', code: 'date_of_birth_invalid' },
        ],
      }),
    );
    const root = form('en');
    await submit(root);
    expect([...root.querySelectorAll('.rb-errsum a')].map((link) => link.textContent)).toEqual([
      at('en', 'account.error.name'),
      at('en', 'account.error.dateOfBirth'),
    ]);
  });

  it('TC-R1-159-10 a new name in Bengali letters is refused on the English page, a stored one stays', async () => {
    const BENGALI = 'রিনা রায়'.normalize('NFC');
    for (const name of ['name', 'fatherName', 'motherName']) {
      const root = form('en');
      fireEvent.input(input(root, name), { target: { value: BENGALI } });
      await submit(root);
      expect(input(root, name).getAttribute('aria-invalid'), name).toBe('true');
      const message = root.querySelector('.rb-errsum a')?.textContent ?? '';
      expect(message, name).toContain('English letters');
      expect(message, name).not.toContain('Bengali');
      cleanup();
    }
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(answer(200, {}));
    await submit(form('en', { personal: { ...PERSONAL, name: BENGALI, motherName: BENGALI } }));
    expect(bodyOf(0)).toMatchObject({ name: BENGALI, motherName: BENGALI });
  });

  it('TC-R1-152-23 409 identity_locked: read only with the stored values, the other answers stay', async () => {
    fetchMock.mockResolvedValue(answer(409, { error: 'identity_locked' }));
    const root = form('en');
    fireEvent.input(input(root, 'name'), { target: { value: 'ANANYA ROY' } });
    fireEvent.input(input(root, 'motherName'), { target: { value: 'MITA ROY' } });
    await submit(root);
    expect(root.querySelector('[name="name"], [name^="dateOfBirth"]')).toBeNull();
    expect(root.textContent).toContain('ANANYA MONDAL');
    expect(root.textContent).toContain(text('en', 'profile.identity.locked'));
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      text('en', 'profile.identity.refused'),
    );
    expect(root.textContent).not.toContain(t('en', 'profile.conflict'));
    expect(input(root, 'motherName').value).toBe('MITA ROY');

    fetchMock.mockResolvedValue(answer(200, {}));
    await submit(root);
    expect(bodyOf(1)).toMatchObject({ motherName: 'MITA ROY' });
    expect(bodyOf(1)).not.toHaveProperty('name');
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-152-27 503 drive_unavailable has its own text, and each answer stays', async () => {
    fetchMock.mockResolvedValue(answer(503, { error: 'drive_unavailable' }));
    const root = form('en');
    fireEvent.input(input(root, 'name'), { target: { value: 'ANANYA ROY' } });
    await submit(root);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      text('en', 'profile.identity.unavailable'),
    );
    expect(input(root, 'name').value).toBe('ANANYA ROY');
    // A 503 with another body has the general text.
    fetchMock.mockResolvedValue(answer(503, { error: 'not_ready' }));
    await submit(root);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(t('en', 'profile.failed'));
  });
});
