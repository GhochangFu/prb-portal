// The server pages of the account screens (components/account/*-page.tsx): what each page does
// with and without a session. The cookie store, the redirect and the loaders of C are mocks; the
// pages return React elements, which the test reads (no render).
import { Fragment, isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class Redirect extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}

const cookieValue = vi.hoisted(() => ({ token: undefined as string | undefined }));
const applications = vi.hoisted(() => vi.fn());
const server = vi.hoisted(() => ({ loadAccountView: vi.fn(), loadSessionUser: vi.fn() }));

vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieValue.token !== undefined
          ? { name, value: cookieValue.token }
          : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock('../lib/account-api.server', () => server);
// R1-147: the list of the applications for the notice of the contact pages.
vi.mock('../lib/own-applications.server', () => ({ loadProfileApplications: applications }));

const { contactMetadata, contactPage } = await import('../components/account/contact-page.js');
const { logInMetadata, logInPage, logOutPage } =
  await import('../components/account/log-in-page.js');
const { resetMetadata, resetPage } = await import('../components/account/reset-page.js');
const { signUpDonePage, signUpMetadata, signUpPage } =
  await import('../components/account/sign-up-page.js');
const { ContactChangeFlow } = await import('../components/account/ContactChangeFlow.js');
const { SessionWarning } = await import('../components/account/SessionWarning.js');
const { LogInForm } = await import('../components/account/LogInForm.js');
const { LogOutForm } = await import('../components/account/LogOutForm.js');
const { ResetFlow } = await import('../components/account/ResetFlow.js');
const { SignUpFlow } = await import('../components/account/SignUpFlow.js');
const { AccountFrame } = await import('../components/account/AccountFrame.js');

const TOKEN = 'c'.repeat(43);
const VIEW = {
  registrationNumber: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2001-04-15',
  mobile: '9876500001',
  email: 'ananya@example.test',
};
const OK = { status: 'ok', value: VIEW } as const;
const NO_SESSION = { status: 'unauthorized' } as const;

async function redirectOf(page: Promise<unknown>): Promise<string> {
  try {
    await page;
  } catch (error) {
    if (error instanceof Redirect) return error.url;
    throw error;
  }
  throw new Error('no redirect');
}

// The elements of a value: an element, a fragment or a list (a fragment gives its children).
function elementsOf(value: unknown): ReactElement[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list.flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type !== Fragment) return [child];
    return elementsOf((child.props as { children?: unknown }).children);
  });
}

// The elements of a fragment (or the element itself). R1-62 (X9): an AccountFrame gives the parts
// of its head prop, then the parts of its children.
function partsOf(element: ReactElement): ReactElement[] {
  if (element.type === AccountFrame) {
    const props = element.props as { head?: unknown; children?: unknown };
    return [...elementsOf(props.head), ...elementsOf(props.children)];
  }
  const props = element.props as { children?: unknown };
  return elementsOf(props.children).flatMap((child) =>
    child.type === AccountFrame ? partsOf(child) : [child],
  );
}

function propsOf(element: ReactElement | undefined): Record<string, unknown> {
  return (element?.props ?? {}) as Record<string, unknown>;
}

const searchParams = (params: Record<string, string>) => Promise.resolve(params);

beforeEach(() => {
  cookieValue.token = TOKEN;
  server.loadAccountView.mockResolvedValue(OK);
  applications.mockResolvedValue(null);
  server.loadSessionUser.mockResolvedValue({
    name: VIEW.name,
    registrationNo: VIEW.registrationNumber,
  });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('the server pages of the account screens', () => {
  it('TC-R1-44-47 (contact page) no session goes to the log-in page with the path of the page', async () => {
    server.loadAccountView.mockResolvedValue(NO_SESSION);
    expect(await redirectOf(contactPage('en', 'sms'))).toBe(
      '/log-in?returnTo=%2Faccount%2Fchange-mobile',
    );
    expect(await redirectOf(contactPage('bn', 'email'))).toBe(
      '/bn/log-in?returnTo=%2Fbn%2Faccount%2Fchange-email',
    );
    cookieValue.token = undefined;
    await redirectOf(contactPage('en', 'sms'));
    expect(server.loadAccountView).toHaveBeenLastCalledWith(undefined);
  });

  it('TC-R1-44-65 (contact page) the flow gets the current value of the session and the warning the path', async () => {
    vi.stubEnv('OTP_MAX_TRIES', '3');
    const mobile = partsOf(await contactPage('en', 'sms'));
    expect(server.loadAccountView).toHaveBeenCalledWith(TOKEN);
    const flow = mobile.find((part) => part.type === ContactChangeFlow);
    expect(propsOf(flow)).toStrictEqual({
      lang: 'en',
      channel: 'sms',
      current: '9876500001',
      maxTries: 3,
      applications: null,
    });
    expect(applications).toHaveBeenCalledWith(TOKEN, 'en');
    const warning = mobile.find((part) => part.type === SessionWarning);
    expect(propsOf(warning)).toStrictEqual({ lang: 'en', returnTo: '/account/change-mobile' });

    const email = partsOf(await contactPage('bn', 'email'));
    expect(propsOf(email.find((part) => part.type === ContactChangeFlow)).current).toBe(
      'ananya@example.test',
    );
    expect(propsOf(email.find((part) => part.type === SessionWarning)).returnTo).toBe(
      '/bn/account/change-email',
    );
  });

  it('TC-R1-44-81 (pages) each page has its title and robots noindex', () => {
    expect(contactMetadata('en', 'sms')).toStrictEqual({
      title: 'Change mobile number – WBPRB',
      robots: 'noindex',
    });
    expect(contactMetadata('en', 'email').title).toBe('Change email ID – WBPRB');
    expect(logInMetadata('en', 'logIn').robots).toBe('noindex');
    expect(logInMetadata('en', 'logOut').robots).toBe('noindex');
    expect(logInMetadata('en', 'logIn').title).not.toBe(logInMetadata('en', 'logOut').title);
    expect(resetMetadata('en')).toStrictEqual({
      title: 'Reset your password – WBPRB',
      robots: 'noindex',
    });
    expect(signUpMetadata('en', 'flow').title).toBe('Your details – Sign up – WBPRB');
    expect(signUpMetadata('en', 'done').robots).toBe('noindex');
  });

  it('TC-R1-44-46 (log-in page) a logged-in candidate goes to the safe return path', async () => {
    expect(
      await redirectOf(logInPage('en', searchParams({ returnTo: '/account/change-email' }))),
    ).toBe('/account/change-email');
    expect(
      await redirectOf(logInPage('en', searchParams({ returnTo: 'https://evil.example' }))),
    ).toBe('/profile');
    expect(await redirectOf(logInPage('bn', searchParams({})))).toBe('/bn/profile');
  });

  it('TC-R1-44-45 (log-in page) with no session, or an error of C, the form shows with the target and the notice', async () => {
    server.loadAccountView.mockResolvedValue(NO_SESSION);
    const form = await logInPage(
      'en',
      searchParams({ returnTo: '/profile', notice: 'session-ended' }),
    );
    expect(form.type).toBe(LogInForm);
    expect(propsOf(form)).toMatchObject({
      lang: 'en',
      target: '/profile',
      notice: 'session-ended',
    });

    server.loadAccountView.mockRejectedValue(new Error('candidate_api_500'));
    const again = await logInPage('en', searchParams({ returnTo: '//evil.example' }));
    expect(again.type).toBe(LogInForm);
    expect(propsOf(again).target).toBe('/profile');
  });

  it('TC-R1-44-50 (log-out page) a GET shows the form and ends no session; no session goes to the log-in page', async () => {
    const form = await logOutPage('en');
    expect(form.type).toBe(LogOutForm);
    expect(propsOf(form)).toStrictEqual({ lang: 'en' });

    server.loadAccountView.mockResolvedValue(NO_SESSION);
    expect(await redirectOf(logOutPage('bn'))).toBe('/bn/log-in');
  });

  it('TC-R1-44-46 (reset and sign-up pages) a logged-in candidate goes to the profile', async () => {
    expect(await redirectOf(resetPage('en'))).toBe('/profile');
    expect(await redirectOf(signUpPage('bn'))).toBe('/bn/profile');
    expect(server.loadSessionUser).toHaveBeenCalledWith(TOKEN);
  });

  it('TC-R1-44-55 (reset and sign-up pages) with no user the flow shows', async () => {
    server.loadSessionUser.mockResolvedValue(undefined);
    const reset = await resetPage('en');
    expect(reset.type).toBe(ResetFlow);
    expect(propsOf(reset)).toMatchObject({ lang: 'en', maxTries: 5 });
    const signUp = await signUpPage('bn');
    expect(signUp.type).toBe(SignUpFlow);
    expect(propsOf(signUp)).toStrictEqual({ lang: 'bn', maxTries: 5 });
  });

  it('TC-R1-44-20 (done page) shows the registration number and the name of the session, or goes to the log-in page', async () => {
    const parts = partsOf(await signUpDonePage('en'));
    const texts = JSON.stringify(parts.map((part) => propsOf(part).children ?? null));
    expect(texts).toContain('WBPRB26R0000001');
    expect(texts).toContain('ANANYA MONDAL');
    const button = parts.at(-1);
    expect(propsOf(button).href).toBe('/profile');

    server.loadAccountView.mockResolvedValue(NO_SESSION);
    expect(await redirectOf(signUpDonePage('en'))).toBe('/log-in');
  });
});
