// @vitest-environment jsdom
// The preview of the full profile (R1-152): /profile/preview shows each section read only, with 1
// link "Change" for each section and 1 button "My details are correct". The data is invented.
import type { ProfileView } from '@prb/profile';
import { languageHref, t, type Lang, type MessageKey } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADDRESS_WB } from './apply-fixtures.js';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const server = vi.hoisted(() => ({ loadProfile: vi.fn(), loadApplications: vi.fn() }));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => ({ value: 'a'.repeat(43) }) }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('../lib/candidate-api.server', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...server,
}));

const { ProfileScreen } = await import('../components/profile/ProfileScreen.js');
const { ProfilePreview, profilePreviewPage } =
  await import('../components/profile/ProfilePreview.js');
const { LanguagesForm } = await import('../components/profile/LanguagesForm.js');

const LANGS: readonly Lang[] = ['en', 'bn'];
const SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'] as const;
const text = (lang: Lang, key: string): string => t(lang, key as MessageKey);

const PROFILE: ProfileView = {
  version: 7,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender: 'female',
    category: 'UR',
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
    { level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null, marks: 78, grade: null },
  ],
  languages: [{ language: 'bengali', ability: 'read_write_speak' }],
  completeSections: [...SECTIONS],
  pendingSections: [],
};

const fetchMock = vi.fn<typeof fetch>();

function preview(lang: Lang, profile: ProfileView = PROFILE): HTMLElement {
  return render(createElement(ProfilePreview, { lang, profile })).container;
}
function page(lang: Lang, profile: ProfileView = PROFILE): HTMLElement {
  return render(
    createElement(ProfileScreen, { lang, profile, registrationNumber: 'WBPRB26R0000001' }),
  ).container;
}
/** The label and the value of each row of a section; with no text of a button. */
function rowsOf(root: HTMLElement, section: string): string[] {
  return [...root.querySelectorAll(`#${section} .rb-review-row`)].map((row) => {
    const copy = row.cloneNode(true) as HTMLElement;
    for (const button of copy.querySelectorAll('.rb-btn')) button.remove();
    return (copy.textContent ?? '').trim();
  });
}
function confirmButton(root: HTMLElement): HTMLButtonElement | null {
  return root.querySelector('button.rb-btn-primary');
}

beforeEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  server.loadProfile.mockReset();
  server.loadApplications.mockReset();
  server.loadApplications.mockResolvedValue({ status: 'ok', value: { items: [] } });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the preview of the profile', () => {
  it('TC-R1-152-30 the same rows as the profile page, 1 link Change for each section, no input', () => {
    for (const lang of LANGS) {
      for (const aadhaar of [{ last4: '2346' }, { unreadable: true as const }, null]) {
        const profile = { ...PROFILE, aadhaar } as ProfileView;
        const profileRoot = page(lang, profile);
        const expected = SECTIONS.map((section) => rowsOf(profileRoot, section));
        cleanup();
        const root = preview(lang, profile);
        expect(SECTIONS.map((section) => rowsOf(root, section))).toEqual(expected);
        expect(expected[0]?.length).toBeGreaterThan(8);
        const path = languageHref('/profile', lang);
        expect(
          SECTIONS.map((section) =>
            [...root.querySelectorAll(`#${section} a`)].map((link) => link.getAttribute('href')),
          ),
        ).toEqual([
          [`${path}?edit=personal#personal`],
          [`${path}#contact`],
          [`${path}?edit=address#address`],
          [`${path}?edit=education#education`],
          [`${path}?edit=languages#languages`],
        ]);
        expect(root.querySelector('input, select, textarea')).toBeNull();
        expect(root.querySelectorAll('button')).toHaveLength(1);
        expect(confirmButton(root)?.textContent).toBe(text(lang, 'profile.preview.confirm'));
        if (aadhaar !== null && 'last4' in aadhaar) expect(root.textContent).toContain('2346');
        cleanup();
      }
    }
  });

  it('TC-R1-152-31 a profile that is not complete: the sections to complete and no button', () => {
    const missing: ProfileView = {
      ...PROFILE,
      languages: [],
      completeSections: ['personal', 'contact', 'address', 'education'],
      pendingSections: ['education'],
    };
    for (const lang of LANGS) {
      const root = preview(lang, missing);
      expect(root.textContent).toContain(t(lang, 'profile.notGiven'));
      const notice = root.querySelector('.rb-notice');
      expect(notice?.textContent).toContain(text(lang, 'profile.preview.missing'));
      const path = languageHref('/profile', lang);
      expect(
        [...(notice?.querySelectorAll('a') ?? [])].map((a) => [
          a.textContent,
          a.getAttribute('href'),
        ]),
      ).toEqual([
        [t(lang, 'profile.section.education'), `${path}?edit=education#education`],
        [t(lang, 'shell.language'), `${path}?edit=languages#languages`],
      ]);
      expect(confirmButton(root)).toBeNull();
      cleanup();
    }
  });

  it('TC-R1-152-32 the button gives the confirmation with the focus and the next step; no request', () => {
    for (const lang of LANGS) {
      const root = preview(lang);
      const button = confirmButton(root);
      if (button === null) throw new Error('no button');
      act(() => {
        fireEvent.click(button);
      });
      expect(confirmButton(root)).toBeNull();
      const done = document.activeElement as HTMLElement;
      expect(done.textContent).toContain(text(lang, 'profile.preview.confirmed'));
      expect([...root.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toContain(
        languageHref('/drives', lang),
      );
      cleanup();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-152-33 only the save that completes the profile opens the preview', async () => {
    const save = async (profileComplete: boolean, after: Partial<ProfileView>): Promise<string> => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ ...PROFILE, ...after }), { status: 200 }),
      );
      router.push.mockReset();
      const { container } = render(
        createElement(LanguagesForm, {
          lang: 'bn',
          version: 7,
          items: PROFILE.languages,
          profileComplete,
        }),
      );
      const form = container.querySelector('form');
      if (form === null) throw new Error('no form');
      await act(async () => {
        fireEvent.submit(form);
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(router.push).toHaveBeenCalledTimes(1);
      });
      cleanup();
      return String(router.push.mock.calls[0]?.[0]);
    };
    expect(await save(false, {})).toBe('/bn/profile/preview?saved=languages');
    const page = '/bn/profile?saved=languages#languages';
    expect(await save(true, {})).toBe(page);
    expect(await save(false, { pendingSections: ['education'] })).toBe(page);
    expect(await save(false, { completeSections: ['languages'] })).toBe(page);
  });

  it('TC-R1-152-33 (page) the preview shows the text of the save', async () => {
    server.loadProfile.mockResolvedValue({ status: 'ok', value: PROFILE });
    const element = await profilePreviewPage('en', Promise.resolve({ saved: 'languages' }));
    const { container } = render(element);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      t('en', 'profile.saved.languages'),
    );
  });

  it('TC-R1-152-34 the profile page has a link to the preview, complete or not', () => {
    for (const lang of LANGS) {
      for (const completeSections of [[...SECTIONS], ['contact' as const]]) {
        const root = page(lang, { ...PROFILE, completeSections });
        const links = [
          ...root.querySelectorAll(`a[href="${languageHref('/profile/preview', lang)}"]`),
        ];
        expect(links.map((link) => link.textContent)).toEqual([text(lang, 'profile.preview.open')]);
        cleanup();
      }
    }
  });

  it('TC-R1-152-35 no session: the log-in page with the way back; a failed read throws', async () => {
    server.loadProfile.mockResolvedValue({ status: 'unauthorized' });
    await expect(profilePreviewPage('en', Promise.resolve({}))).rejects.toThrow(
      'redirect /log-in?returnTo=%2Fprofile%2Fpreview',
    );
    await expect(profilePreviewPage('bn', Promise.resolve({}))).rejects.toThrow(
      'redirect /bn/log-in?returnTo=%2Fbn%2Fprofile%2Fpreview',
    );
    server.loadProfile.mockRejectedValue(new Error('api_unavailable'));
    await expect(profilePreviewPage('en', Promise.resolve({}))).rejects.toThrow('api_unavailable');
  });
});
