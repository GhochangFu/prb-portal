// The page /contact-request and /bn/contact-request (server, R1-105). It reads no session: the page
// is the same for each visitor, and a candidate who is logged in on another account can use it.
import { loadSiteSettings, pageTitle, t, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { ContactRequestFlow } from './ContactRequestFlow';

export function contactRequestPage(lang: Lang): ReactElement {
  return <ContactRequestFlow lang={lang} helpline={loadSiteSettings().helpline} />;
}

export function contactRequestMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'contactRequest.title')]), robots: 'noindex' };
}
