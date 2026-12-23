// The contact change request (R1-105) at the top of the dashboard and of the profile page (server):
// the banner of an open request, or a notice when the read failed. The rest of the page still shows.
import { Notice, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { OpenContactRequest } from '../../lib/contact-request-view';
import { ContactRequestBanner } from './ContactRequestBanner';

/** The open request; 'failed' when the read failed; undefined when there is no open request. */
export type ContactRequestShown = OpenContactRequest | 'failed' | undefined;

export function ContactRequestPart({
  lang,
  request,
  returnTo,
  helpline,
}: {
  lang: Lang;
  request: ContactRequestShown;
  returnTo: string;
  helpline: string;
}): ReactElement | null {
  if (request === undefined) return null;
  if (request === 'failed') {
    return (
      <div className="rb-contact-banner">
        <Notice tone="warning">
          <p>{t(lang, 'contactRequest.banner.unavailable')}</p>
        </Notice>
      </div>
    );
  }
  return (
    <ContactRequestBanner lang={lang} request={request} returnTo={returnTo} helpline={helpline} />
  );
}
