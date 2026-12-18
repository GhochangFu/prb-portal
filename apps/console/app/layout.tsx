import '@prb/ui/styles.css';
import '@prb/ui/fonts.css';
import { CONSOLE_FUNCTIONS, ConsoleShell, htmlDisplayAttributes } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import type { ReactNode } from 'react';
import { BUILT_FUNCTIONS, consoleNavigation, langOf, roleLabel } from '../lib/navigation';
import { RequestIdProvider } from '../components/RequestId';
import { SessionWarning } from '../components/session/SessionWarning';
import { sessionWarningSeconds } from '../lib/console-env';
import { log } from '../lib/log';
import { readShellContext } from '../lib/shell-context';
import { requestIdOfRequest, staffOfRequest } from '../lib/staff-context';

// Each page is made for each request, so that Next.js puts the nonce of the
// Content-Security-Policy (proxy.ts) on its scripts.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'WBPRB Admin Console',
};

// The console shell. On a session page proxy.ts gives the staff member of the admin group
// (GET /admin/v1/me) in the header x-prb-staff: the shell then shows the name, the role and the
// functions of the role. With no staff member: the signed-out form. English only (owner answer 9).
export default async function RootLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const requestCookies = await cookies();
  const { path, display } = readShellContext(
    (name) => requestHeaders.get(name),
    (name) => requestCookies.get(name)?.value,
  );
  const me = staffOfRequest((name) => requestHeaders.get(name));
  const requestId = requestIdOfRequest((name) => requestHeaders.get(name));
  const items = me === undefined ? undefined : consoleNavigation(me, BUILT_FUNCTIONS);
  const pathname = path.split(/[?#]/, 1)[0];
  const current = CONSOLE_FUNCTIONS.find(
    (f) => items?.includes(f.key) === true && f.href === pathname,
  )?.key;
  return (
    <html lang="en" {...htmlDisplayAttributes(display)}>
      <body data-request-id={requestId}>
        <ConsoleShell
          path={path}
          display={display}
          staff={
            me === undefined
              ? undefined
              : {
                  name: me.name,
                  role: roleLabel(me.role, () => {
                    log({ event: 'staff_role_unknown', requestId: requestId ?? '', role: me.role });
                  }),
                  nameLang: langOf(me.name),
                }
          }
          items={items}
          current={current}
        >
          <RequestIdProvider value={requestId}>{children}</RequestIdProvider>
        </ConsoleShell>
        {/* R1-52: the warning before the end of the session, only on a page with a session. */}
        {me === undefined ? null : <SessionWarning warningSeconds={sessionWarningSeconds()} />}
      </body>
    </html>
  );
}
