// The pages /help, /about, /policies/<slug> and /sitemap, each also below /bn (server, R1-104). A
// text that the Board has not approved gives 404 in production.
import { type Lang, loadSiteSettings, pageTitle, POLICY_SLUGS, t } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import {
  committedTexts,
  publicPages,
  shownText,
  type ShownText,
  type TextName,
} from '../../lib/page-texts';
import { guideHref } from '../../lib/drive-paths';
import { drivesWithGuide } from '../../lib/guides.server';
import { showDrafts, textSettings } from '../../lib/portal-env';
import { loadAdvertisements } from '../../lib/public-drives.server';
import { compareAdvertisements } from '../drives/PublicList';
import { SitemapPage } from './SitemapPage';
import { type GuideItem, TextPage } from './TextPage';
import { TEXT_TITLES } from './titles';

function shownNow(name: TextName, lang: Lang): ShownText | undefined {
  return shownText(committedTexts(), name, lang, showDrafts());
}

export function textPage(
  name: TextName,
  lang: Lang,
  guides: readonly GuideItem[] = [],
): ReactElement {
  const shown = shownNow(name, lang);
  if (shown === undefined) notFound();
  return (
    <TextPage
      name={name}
      lang={lang}
      shown={shown}
      settings={loadSiteSettings()}
      times={textSettings()}
      guides={guides}
    />
  );
}

/**
 * The guides of the published drives that are open now or open soon, in the order of the public list
 * (R1-150). It reads no session. With no answer of the public list, and with no guide, it is empty.
 */
async function currentGuides(lang: Lang): Promise<GuideItem[]> {
  const loaded = await loadAdvertisements();
  if (loaded.status !== 'ok') return [];
  const current = loaded.advertisements
    .filter(({ window }) => window !== 'closed')
    .toSorted(compareAdvertisements);
  const guides = await drivesWithGuide(current.map(({ driveCode }) => driveCode));
  return current
    .filter(({ driveCode }) => guides.has(driveCode))
    .map(({ driveCode, names }) => ({ href: guideHref(driveCode, lang), name: names[lang] }));
}

/** The help page: its part "How to apply" has the links to the guides of the drives (R1-150). */
export async function helpPage(lang: Lang): Promise<ReactElement> {
  return textPage('help', lang, await currentGuides(lang));
}

export function textMetadata(name: TextName, lang: Lang): Metadata {
  const shown = shownNow(name, lang);
  if (shown === undefined) return {};
  const title = pageTitle([t(lang, TEXT_TITLES[name])]);
  return shown.draft ? { title, robots: 'noindex' } : { title };
}

export interface PolicyProps {
  params: Promise<{ slug: string }>;
}

/** Only a slug of the list has a page: no path comes from the address. */
export async function policyPage({ params }: PolicyProps, lang: Lang): Promise<ReactElement> {
  const { slug } = await params;
  const name = POLICY_SLUGS.find((each) => each === slug);
  if (name === undefined) notFound();
  return textPage(name, lang);
}

export async function policyMetadata({ params }: PolicyProps, lang: Lang): Promise<Metadata> {
  const { slug } = await params;
  const name = POLICY_SLUGS.find((each) => each === slug);
  return name === undefined ? {} : textMetadata(name, lang);
}

export function sitemapPage(lang: Lang): ReactElement {
  return <SitemapPage lang={lang} pages={publicPages(committedTexts(), showDrafts())} />;
}

export function sitemapMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'footer.linkSitemap')]) };
}
