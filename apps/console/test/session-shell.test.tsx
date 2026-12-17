// The warning before the end of the staff session in the shell of the console (R1-52 Task 11): the
// root layout renders SessionWarning only for a page with a staff session. The sign-in pages have
// no session: no warning and no read of the end of the session.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import { TEXT } from '../lib/messages.js';
import { encodeStaff } from '../lib/staff-context.js';

// The request headers of the root layout (proxy.ts sets them).
const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
const { default: RootLayout } = await import('../app/layout.js');

afterEach(() => {
  requestHeaders.clear();
  vi.restoreAllMocks();
});

const PA1: MeView = {
  id: '7d0c9a36-5a8e-4b3b-9d55-0c0c7a0f6b11',
  email: 'pa1@prb.example.test',
  name: 'ANITA ROY',
  role: 'prb_admin',
  passwordMustChange: false,
  permissions: [],
};

const SIGN_IN_PAGES = [
  '/sign-in',
  '/sign-in/code',
  '/sign-in/forgot',
  '/sign-in/forgot/code',
  '/sign-in/set-up',
];

async function render(path: string, me: MeView | undefined): Promise<string> {
  requestHeaders.set('x-prb-path', path);
  requestHeaders.set('x-prb-request-id', 'rid-52');
  if (me !== undefined) requestHeaders.set('x-prb-staff', encodeStaff(me));
  return renderToStaticMarkup(await RootLayout({ children: <h1>Page</h1> }));
}

describe('the session warning in the shell', () => {
  it('TC-R1-52-05 the shell of a session page has the warning (closed); the sign-in pages have none', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const html = await render('/dashboard', PA1);
    // The dialog of the warning is in the page, closed: no open attribute.
    expect(html).toMatch(/<dialog[^>]*role="alertdialog"/);
    expect(html).toContain(TEXT.warningTitle);
    expect(html).not.toMatch(/<dialog[^>]*\sopen/);

    for (const path of SIGN_IN_PAGES) {
      const page = await render(path, undefined);
      expect(page, path).not.toContain('alertdialog');
      expect(page, path).not.toContain(TEXT.warningTitle);
      requestHeaders.clear();
    }
    const sessionCalls = fetchSpy.mock.calls.filter(([input]) =>
      String(input instanceof Request ? input.url : input).includes('/admin/v1/session'),
    );
    expect(sessionCalls).toEqual([]);
  });
});
