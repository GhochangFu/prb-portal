// The dashboard of the console (design §11.2 item 3, §6.4): the drive statistics of R1-04 for 1
// ready drive of the scope of the staff member. proxy.ts checked the session and the function;
// the admin group checks each call again (the drive list and the statistics). The page works with
// no JavaScript: the select "Drive" is a GET form and "Refresh" is a link.
// R1-161: the name of the drive comes from the drive list of the drive configuration. The page asks
// for it only when the staff member can open that list; with no name the page shows the code only.
import { Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { DashboardFigures, type DashboardState } from '../../components/dashboard/DashboardFigures';
import { DashboardLive } from '../../components/dashboard/DashboardLive';
import { DriveForm } from '../../components/dashboard/DriveForm';
import { getDashboardDrives, getDrives, getDriveStatistics } from '../../lib/admin-api.server';
import { TEXT } from '../../lib/messages';
import { consoleTrustProxyHops } from '../../lib/console-env';
import { clientIpOf, STAFF_COOKIE, TOKEN_PATTERN, type Forward } from '../../lib/request-info';
import { endedPath } from '../../lib/session-ended';
import { consoleNavigation } from '../../lib/navigation';
import { requestIdOfRequest, staffOfRequest } from '../../lib/staff-context';

export const metadata: Metadata = {
  title: 'Dashboard – WBPRB Admin Console',
};

type SearchParams = Record<string, string | string[] | undefined>;

// The path of the page for the returnTo of the sign-in and for the link "Refresh".
function pathOf(drive: string | undefined): string {
  return drive === undefined ? '/dashboard' : `/dashboard?drive=${encodeURIComponent(drive)}`;
}

// The admin group ended the session after the check of proxy.ts: the proxy path /sign-in/ended
// clears the cookie (a page cannot set a cookie) and gives 303 to the sign-in page.
function sessionEnded(drive: string | undefined): never {
  redirect(endedPath(pathOf(drive)));
}

// The figures do not wait longer than this for the name of the drive.
const NAME_WAIT_MS = 1500;

interface DriveName {
  en: string;
  bn: string;
}

// The name of the drive; undefined for no right to the drive list, no recorded version, an error
// or a slow answer.
async function driveNameOf(
  code: string,
  token: string,
  forward: Forward,
  get: (name: string) => string | null,
): Promise<DriveName | undefined> {
  const me = staffOfRequest(get);
  if (me === undefined || consoleNavigation(me, ['drives']).length === 0) return undefined;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
    }, NAME_WAIT_MS);
  });
  const loaded = await Promise.race([getDrives(token, forward), late]);
  clearTimeout(timer);
  if (loaded?.status !== 'ok') return undefined;
  return loaded.value.drives.find((drive) => drive.driveCode === code)?.names ?? undefined;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  const params = await searchParams;
  const requestHeaders = await headers();
  const get = (name: string): string | null => requestHeaders.get(name);
  const asked = params.drive;
  const askedDrive = typeof asked === 'string' ? asked : undefined;

  const token = (await cookies()).get(STAFF_COOKIE)?.value;
  if (token === undefined || !TOKEN_PATTERN.test(token)) sessionEnded(askedDrive);
  const client = clientIpOf(get('x-forwarded-for'), consoleTrustProxyHops());
  const forward: Forward = {
    ip: client.ok ? client.ip : undefined,
    userAgent: get('user-agent') ?? undefined,
    requestId: requestIdOfRequest(get) ?? crypto.randomUUID(),
  };

  const listed = await getDashboardDrives(token, forward);
  if (listed.status === 'unauthorized') sessionEnded(askedDrive);
  if (listed.status === 'forbidden') forbidden();
  if (listed.status !== 'ok') {
    return (
      <>
        <PageStrip title="Dashboard" />
        <Notice tone="danger">
          <p>{TEXT.figuresError}</p>
          <p>
            <a href={pathOf(askedDrive)}>Refresh</a>
          </p>
        </Notice>
      </>
    );
  }
  const drives = listed.value.drives.map((drive) => drive.driveCode);
  const [first] = drives;
  if (first === undefined) {
    return (
      <>
        <PageStrip title="Dashboard" />
        <DashboardFigures state={{ kind: 'no-drives' }} now={new Date().toISOString()} />
      </>
    );
  }
  // A drive of the URL that is not in the list (also a value given 2 times): 404.
  if (asked !== undefined && (askedDrive === undefined || !drives.includes(askedDrive))) {
    notFound();
  }
  const code = askedDrive ?? first;

  const [loaded, name] = await Promise.all([
    getDriveStatistics(token, code, forward),
    driveNameOf(code, token, forward, get),
  ]);
  if (loaded.status === 'not_found') notFound();
  if (loaded.status === 'unauthorized') sessionEnded(askedDrive);
  const state: DashboardState =
    loaded.status === 'ok' ? { kind: 'figures', stats: loaded.value } : { kind: 'error' };

  return (
    <>
      <PageStrip title="Dashboard" />
      <DriveForm drives={drives} current={code} />
      <div className="rb-console-drive-head">
        <h2>Drive {code}</h2>
        {name === undefined ? null : (
          <p className="rb-console-drive-name">
            <span>{name.en}</span> <span lang="bn">{name.bn}</span>
          </p>
        )}
      </div>
      <DashboardLive key={code} driveCode={code} initial={state} now={new Date().toISOString()} />
    </>
  );
}
