import { ConsoleShell, type DisplaySettings } from '@prb/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import { roleLabel } from '../lib/navigation.js';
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

const DISPLAY: DisplaySettings = { theme: 'light', textSize: 100 };

describe('console shell values', () => {
  it('TC-R1-24-37 gives a word for each role, and marks only the current function', () => {
    expect(
      ['super_admin', 'prb_admin', 'prb_user', 'vle_operator'].map((role) => roleLabel(role)),
    ).toEqual(['Super admin', 'PRB admin', 'PRB user', 'VLE operator']);

    const html = renderToStaticMarkup(
      <ConsoleShell
        path="/dashboard"
        display={DISPLAY}
        staff={{ name: 'ANITA ROY', role: roleLabel('prb_admin') }}
        items={['dashboard']}
        current="dashboard"
      >
        <h1>Dashboard</h1>
      </ConsoleShell>,
    );
    expect(html).toMatch(/<a href="\/dashboard" aria-current="page">.*?Dashboard<\/span><\/a>/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('PRB admin');
  });
});

describe('a role that the console does not know', () => {
  it('TC-R1-24-37 (role) the shell shows the code of the role and the log has 1 line', async () => {
    const unknown = vi.fn();
    expect(roleLabel('auditor', unknown)).toBe('auditor');
    expect(roleLabel('toString', unknown)).toBe('toString');
    expect(unknown).toHaveBeenCalledTimes(2);
    expect(roleLabel('prb_admin', unknown)).toBe('PRB admin');
    expect(unknown).toHaveBeenCalledTimes(2);

    const me: MeView = {
      id: '7d0c9a36-5a8e-4b3b-9d55-0c0c7a0f6b11',
      email: 'pa1@prb.example.test',
      name: 'ANITA ROY',
      role: 'auditor',
      passwordMustChange: false,
      permissions: [],
    };
    requestHeaders.set('x-prb-staff', encodeStaff(me));
    requestHeaders.set('x-prb-request-id', 'rid-7');
    requestHeaders.set('x-prb-path', '/sign-out');
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const html = renderToStaticMarkup(await RootLayout({ children: <h1>Sign out</h1> }));
    expect(html).toContain('ANITA ROY');
    expect(html).toContain('auditor');
    const lines = write.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(line).toMatchObject({
      event: 'staff_role_unknown',
      requestId: 'rid-7',
      role: 'auditor',
    });
    expect(lines[0]).not.toContain('pa1@prb.example.test');
  });
});
