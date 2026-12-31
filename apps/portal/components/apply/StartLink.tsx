'use client';
// "Start application" on the pages of the advertisements (R1-160). 1 press starts the application and
// opens its first step: the page of the start (StartPanel) has a button with the same name, so a
// candidate who can apply had to press 2 times. It is a link to that page, which shows the cause when
// the API refuses the start, and which also opens in a new tab and with no JavaScript. A prefetch or
// an open of a page still starts nothing (R1-14 L11): only this press sends the POST.
import type { Lang } from '@prb/ui';
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { startDraft } from '../../lib/candidate-api.client';
import { applyLogInHref, sectionHref, startHref } from '../../lib/drive-paths';
import { openPage } from '../../lib/open-page';

export function StartLink({
  lang,
  driveCode,
  children,
}: {
  lang: Lang;
  driveCode: string;
  children: ReactNode;
}): ReactElement {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const href = startHref(driveCode, lang);

  useEffect(() => {
    // "Back" can show this page from the memory of the browser, still busy.
    const onShow = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      running.current = false;
      setBusy(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  const start = async (): Promise<void> => {
    const result = await startDraft(driveCode);
    if (result.status === 'unauthorized') openPage(applyLogInHref(driveCode, lang));
    else if (result.status === 'started' && result.step !== null) {
      openPage(sectionHref(driveCode, result.step, lang));
    } else openPage(href);
  };

  return (
    <a
      className="rb-btn rb-btn-primary"
      href={href}
      aria-busy={busy ? 'true' : undefined}
      aria-disabled={busy ? 'true' : undefined}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        // It stays busy until the next page is there: a second press sends no second request.
        if (running.current) return;
        running.current = true;
        setBusy(true);
        void start();
      }}
    >
      {busy ? <span className="rb-spinner" aria-hidden="true" /> : null}
      {children}
    </a>
  );
}
