// @vitest-environment jsdom
// The banner of an open contact change request on the dashboard and the profile (R1-105,
// TC-R1-105-85), the read of the request on the server, and the server page /contact-request.
import { formatDateTime, t } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ refuseContactRequest: vi.fn() }));
vi.mock('../lib/account-api.client', () => api);
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => ({ value: 'session-token' }) }),
}));

const { ContactRequestBanner } = await import('../components/account/ContactRequestBanner.js');
const { contactRequestMetadata, contactRequestPage } =
  await import('../components/account/contact-request-page.js');
const { ContactRequestFlow } = await import('../components/account/ContactRequestFlow.js');
const { dashboardPage } = await import('../components/dashboard/DashboardScreen.js');
const { profilePage } = await import('../components/profile/ProfileScreen.js');
const { loadContactRequest } = await import('../lib/candidate-api.server.js');

const FROM = '2026-12-29T06:30:00.000Z';
const BODY = {
  open: true,
  lost: 'both',
  createdAt: '2026-12-28T06:30:00.000Z',
  completableFrom: FROM,
  expiresAt: '2026-12-31T06:30:00.000Z',
};
const VIEW = { open: true, lost: 'both', completableFrom: FROM } as const;

const assign = vi.fn();

beforeEach(() => {
  api.refuseContactRequest.mockResolvedValue({ ok: true, value: null });
  vi.stubGlobal('location', { assign, hash: '' });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function open(
  lang: 'en' | 'bn' = 'en',
  request: { lost: 'mobile' | 'email' | 'both'; completableFrom: string | null } = VIEW,
): HTMLElement {
  return render(
    createElement(ContactRequestBanner, { lang, request, returnTo: '/dashboard', helpline: '' }),
  ).container;
}

async function click(container: HTMLElement, text: string, times = 1): Promise<void> {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  if (found === undefined) throw new Error(`no button ${text}`);
  await act(async () => {
    for (let index = 0; index < times; index += 1) fireEvent.click(found);
    await Promise.resolve();
  });
}

describe('the banner of an open contact change request', () => {
  it('TC-R1-105-85 shows the kind and the first possible time in the 2 languages', () => {
    for (const lang of ['en', 'bn'] as const) {
      for (const lost of ['mobile', 'email', 'both'] as const) {
        const container = open(lang, { lost, completableFrom: FROM });
        const text = container.textContent;
        expect(text).toContain(t(lang, `contactRequest.banner.${lost}`));
        expect(text).toContain(formatDateTime(FROM, lang));
        expect(text).toContain(t(lang, 'contactRequest.refuse'));
        cleanup();
      }
      // Seconds: up to the next full minute, as in the SMS. Before the shown time no code goes out.
      const early = open(lang, { lost: 'both', completableFrom: '2026-12-29T06:30:00.001Z' });
      expect(early.textContent).toContain(formatDateTime('2026-12-29T06:31:00.000Z', lang));
      cleanup();
      const container = open(lang, { lost: 'mobile', completableFrom: null });
      expect(container.textContent).toContain(t(lang, 'contactRequest.banner.notYet'));
      cleanup();
    }
  });

  it('TC-R1-105-85 "This was not me" asks first, then sends 1 request and gives the helpdesk', async () => {
    const container = open();
    await click(container, 'This was not me');
    expect(api.refuseContactRequest).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe(t('en', 'contactRequest.confirm.title'));

    await click(container, t('en', 'contactRequest.confirm.no'));
    expect(container.textContent).toContain(t('en', 'contactRequest.banner.both'));
    expect(document.activeElement?.textContent).toBe('This was not me');

    await click(container, 'This was not me');
    await click(container, t('en', 'contactRequest.confirm.yes'), 2);
    expect(api.refuseContactRequest).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.textContent).toBe(t('en', 'contactRequest.ended.title'));
    expect(container.textContent).toContain(t('en', 'contactRequest.ended.help'));
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/help');
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('TC-R1-105-85 (not open) a request that is not open gives no false success', async () => {
    api.refuseContactRequest.mockResolvedValue({
      ok: false,
      kind: 'code',
      status: 409,
      code: 'request_not_open',
      retryAfter: null,
    });
    const container = open();
    await click(container, 'This was not me');
    await click(container, t('en', 'contactRequest.confirm.yes'));
    expect(document.activeElement?.textContent).toBe(t('en', 'contactRequest.gone.title'));
    expect(container.textContent).not.toContain(t('en', 'contactRequest.ended.text'));
  });

  it('TC-R1-105-85 (error) an error keeps the question; an ended session goes to the log-in', async () => {
    api.refuseContactRequest.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    const container = open();
    await click(container, 'This was not me');
    await click(container, t('en', 'contactRequest.confirm.yes'));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).toContain(t('en', 'contactRequest.confirm.title'));

    api.refuseContactRequest.mockResolvedValueOnce({
      ok: false,
      kind: 'code',
      status: 401,
      code: 'unauthorized',
      retryAfter: null,
    });
    await click(container, t('en', 'contactRequest.confirm.yes'));
    expect(assign).toHaveBeenCalledWith('/log-in?returnTo=%2Fdashboard&notice=session-ended');
  });
});

describe('the read of the own contact change request', () => {
  function answer(status: number, body: unknown): void {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
    );
  }

  it('TC-R1-105-85 (server) gives only the kind and the time; another answer throws', async () => {
    expect(await loadContactRequest(undefined)).toStrictEqual({ status: 'unauthorized' });
    answer(200, BODY);
    expect(await loadContactRequest('t')).toStrictEqual({ status: 'ok', value: VIEW });
    expect(fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:3104/candidate/v1/account/contact-request',
      expect.objectContaining({ cache: 'no-store' }),
    );
    answer(200, { open: false });
    expect(await loadContactRequest('t')).toStrictEqual({ status: 'ok', value: { open: false } });
    answer(401, {});
    expect(await loadContactRequest('t')).toStrictEqual({ status: 'unauthorized' });
    for (const bad of [
      null,
      {},
      { ...BODY, lost: 'x' },
      { ...BODY, completableFrom: 'x' },
      { ...BODY, completableFrom: undefined },
    ]) {
      answer(200, bad);
      await expect(loadContactRequest('t')).rejects.toThrow('candidate_api_bad_answer');
    }
    answer(500, {});
    await expect(loadContactRequest('t')).rejects.toThrow('candidate_api_500');
  });

  it('TC-R1-105-85 (dashboard) the page shows the banner only for an open request', async () => {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    let request: unknown = BODY;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              url.endsWith('/contact-request')
                ? request
                : { registrationNumber: 'WBPRB26R0000001' },
            ),
          ),
        ),
      ),
    );
    const shown = render(await dashboardPage('en')).container;
    expect(shown.textContent).toContain(t('en', 'contactRequest.banner.title'));
    cleanup();
    request = { open: false };
    const hidden = render(await dashboardPage('en')).container;
    expect(hidden.textContent).not.toContain(t('en', 'contactRequest.banner.title'));
  });

  // The answer of each request of the dashboard: only the contact request changes.
  function dashboard(contact: () => Response): void {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith('/contact-request')
            ? contact()
            : new Response(JSON.stringify({ applications: [] })),
        ),
      ),
    );
  }

  it('TC-R1-105-93 the banner is directly after the h1 and before the next action', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    dashboard(() => new Response(JSON.stringify(BODY)));
    const { container } = render(await dashboardPage('en'));
    const parts = [...(container.querySelector('.rb-dash-page')?.children ?? [])];
    expect(parts[0]?.querySelector('h1')).not.toBeNull();
    expect(parts[1]?.classList.contains('rb-contact-banner')).toBe(true);
    expect(parts[2]?.classList.contains('rb-dash-next')).toBe(true);
  });

  it('TC-R1-105-93 a failed read makes only the banner fail, and the page says it', async () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
      lines.push(String(line));
      return true;
    });
    for (const contact of [
      () => new Response('{}', { status: 500 }),
      () => new Response(JSON.stringify({ ...BODY, lost: 'x' })),
    ]) {
      for (const lang of ['en', 'bn'] as const) {
        lines.length = 0;
        dashboard(contact);
        const { container } = render(await dashboardPage(lang));
        expect(container.textContent).toContain(t(lang, 'contactRequest.banner.unavailable'));
        expect(container.textContent).not.toContain(t(lang, 'contactRequest.banner.title'));
        expect(container.querySelector('.rb-dash-next')).not.toBeNull();
        expect(container.querySelector('ul.rb-dash')).not.toBeNull();
        const own = lines.filter((line) => line.includes('"part":"contact_request"'));
        expect(own).toHaveLength(1);
        expect(own[0]).toContain('dashboard_part_failed');
        cleanup();
      }
    }
  });

  it('TC-R1-105-93 a 401 of the read goes to the log-in page', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    dashboard(() => new Response('{}', { status: 401 }));
    await expect(dashboardPage('en')).rejects.toThrow('NEXT_REDIRECT');
  });
});

describe('the contact request on the profile page', () => {
  const PROFILE = {
    version: 1,
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: null,
      motherName: null,
      gender: null,
      category: null,
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    },
    contact: { mobile: '9876500001', email: 'ananya@example.test' },
    aadhaar: null,
    address: null,
    permanentState: null,
    education: [],
    languages: [],
    completeSections: ['contact'],
    pendingSections: [],
  };

  // The answer of each request of the profile page: only the contact request changes.
  function profile(contact: () => Response | Promise<Response>): string[] {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.endsWith('/contact-request')) return Promise.resolve(contact());
        const body = url.endsWith('/profile') ? PROFILE : { registrationNumber: 'WBPRB26R0000001' };
        return Promise.resolve(new Response(JSON.stringify(body)));
      }),
    );
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((line) => {
      lines.push(String(line));
      return true;
    });
    return lines;
  }

  const page = async (lang: 'en' | 'bn'): Promise<HTMLElement> =>
    render(await profilePage(lang, Promise.resolve({}))).container;

  for (const [name, contact, code] of [
    ['a 500', () => new Response('{}', { status: 500 }), 'candidate_api_500'],
    [
      'an answer of another shape',
      () => new Response(JSON.stringify({ ...BODY, lost: 'x' })),
      'candidate_api_bad_answer',
    ],
    [
      'no answer in time',
      () => Promise.reject(new DOMException('late', 'TimeoutError')),
      'candidate_api_timeout',
    ],
  ] as const) {
    it(`TC-R1-105-93 (profile) ${name} makes only the banner fail, and the page says it`, async () => {
      for (const lang of ['en', 'bn'] as const) {
        const lines = profile(contact);
        const container = await page(lang);
        const notice = container.querySelector('.rb-contact-banner');
        expect(notice?.textContent).toContain(t(lang, 'contactRequest.banner.unavailable'));
        expect(container.textContent).not.toContain(t(lang, 'contactRequest.banner.title'));
        expect(container.querySelector('h1')?.textContent).toBe(t(lang, 'profile.title'));
        // The place of the banner: before the summary strip.
        const strip = container.querySelector('.rb-profile-layout');
        expect((notice as Element).compareDocumentPosition(strip as Element) & 4).toBeTruthy();
        expect(container.textContent).toContain('ANANYA MONDAL');
        expect(lines).toHaveLength(1);
        const { time, ...line } = JSON.parse(lines[0] ?? '{}') as Record<string, string>;
        expect(time).toMatch(/Z$/);
        expect(line).toStrictEqual({
          event: 'profile_part_failed',
          part: 'contact_request',
          code,
        });
        cleanup();
      }
    });
  }

  it('TC-R1-105-93 (profile) the read of the request stops after 4 s, each other read after 10 s', async () => {
    const limits = vi.spyOn(AbortSignal, 'timeout');
    profile(() => new Response(JSON.stringify({ open: false })));
    await page('en');
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url as string);
    const at = urls.findIndex((url) => url.endsWith('/contact-request'));
    expect(at).toBeGreaterThanOrEqual(0);
    const signal = vi.mocked(fetch).mock.calls[at]?.[1]?.signal;
    const made = limits.mock.results.findIndex((result) => result.value === signal);
    expect(limits.mock.calls[made]).toEqual([4000]);
    expect(limits.mock.calls.filter(([ms]) => ms === 4000)).toHaveLength(1);
  });

  it('TC-R1-105-93 (profile) an open request shows the banner, and no request shows nothing', async () => {
    const lines = profile(() => new Response(JSON.stringify(BODY)));
    expect((await page('en')).textContent).toContain(t('en', 'contactRequest.banner.title'));
    cleanup();
    profile(() => new Response(JSON.stringify({ open: false })));
    expect((await page('en')).querySelector('.rb-contact-banner')).toBeNull();
    expect(lines).toEqual([]);
  });

  it('TC-R1-105-93 (profile) a 401 of the read goes to the log-in page', async () => {
    profile(() => new Response('{}', { status: 401 }));
    await expect(profilePage('en', Promise.resolve({}))).rejects.toThrow('NEXT_REDIRECT');
  });
});

describe('the server page /contact-request', () => {
  it('TC-R1-105-83 (page) needs no session and has its title in each language', () => {
    const page = contactRequestPage('en');
    expect(page.type).toBe(ContactRequestFlow);
    expect((page.props as { lang: string }).lang).toBe('en');
    for (const lang of ['en', 'bn'] as const) {
      expect(contactRequestMetadata(lang)).toEqual({
        title: `${t(lang, 'contactRequest.title')} – WBPRB`,
        robots: 'noindex',
      });
    }
  });
});
