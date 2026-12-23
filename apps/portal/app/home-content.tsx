// The home page in one language (R1-97). The drives and the user of the session load together, each
// with a limit of 2 s; the header shares the request of the user.
import type { Lang } from '@prb/ui';
import { cookies } from 'next/headers';
import type { ReactElement } from 'react';
import { HomeScreen } from '../components/home/HomeScreen';
import { homeSessionUser } from '../lib/account-api.server';
import { SESSION_COOKIE } from '../lib/candidate-api.server';
import { loadPublicDrives } from '../lib/public-drives.server';

export async function homePage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [data, user] = await Promise.all([loadPublicDrives(), homeSessionUser(token)]);
  return <HomeScreen lang={lang} signedIn={user !== undefined} data={data} />;
}
