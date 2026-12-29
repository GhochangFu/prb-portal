// The route /drives/<code>/how-to-apply and /bn/... (server, R1-144). Everyone can open it, and it
// reads no session. A drive that is not published, or that has no guide, has no page (404).
import { type Lang, pageTitle, t } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { loadGuide } from '../../lib/guides.server';
import { loadAdvertisement } from '../../lib/public-drives.server';
import { Unavailable } from '../advert/page';
import { GuideScreen } from './GuideScreen';

export interface GuideProps {
  params: Promise<{ code: string }>;
}

export async function guidePage({ params }: GuideProps, lang: Lang): Promise<ReactElement> {
  const view = await loadAdvertisement((await params).code);
  if (view.status === 'not_found') notFound();
  if (view.status === 'unavailable') return <Unavailable lang={lang} />;
  const guide = await loadGuide(view.advertisement.driveCode);
  if (guide === null) notFound();
  return <GuideScreen lang={lang} advertisement={view.advertisement} guide={guide} />;
}

/** `How to apply – <name> – WBPRB`. A page that does not exist has the title of the 404 page. */
export async function guideMetadata({ params }: GuideProps, lang: Lang): Promise<Metadata> {
  const view = await loadAdvertisement((await params).code);
  if (view.status === 'not_found') return {};
  const title = t(lang, 'guide.title');
  if (view.status === 'unavailable') return { title: pageTitle([title]) };
  const { driveCode, names } = view.advertisement;
  if ((await loadGuide(driveCode)) === null) return {};
  return { title: pageTitle([title, names[lang]]) };
}
