'use client';
// The end of the preview of the profile (R1-152): the button "My details are correct", and after it
// the confirmation with the next step. It changes only the page: nothing is sent or stored.
import { Button, Notice, PORTAL_ROUTES, languageHref, t, type Lang } from '@prb/ui';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useHydrated } from '../../lib/use-hydrated';

export function ConfirmDetails({ lang }: { lang: Lang }): ReactElement {
  const [confirmed, setConfirmed] = useState(false);
  const hydrated = useHydrated();
  const done = useRef<HTMLDivElement>(null);
  // The button goes away, so the confirmation takes the focus.
  useEffect(() => {
    if (confirmed) done.current?.focus();
  }, [confirmed]);
  if (!confirmed) {
    return (
      <div className="rb-profile-actions">
        <Button
          variant="primary"
          disabled={!hydrated}
          onClick={() => {
            setConfirmed(true);
          }}
        >
          {t(lang, 'profile.preview.confirm')}
        </Button>
      </div>
    );
  }
  return (
    <div ref={done} tabIndex={-1}>
      <Notice tone="success">
        <p>{t(lang, 'profile.preview.confirmed')}</p>
        <p>
          <Button variant="primary" href={languageHref(PORTAL_ROUTES.adverts, lang)}>
            {t(lang, 'profile.preview.drives')}
          </Button>
        </p>
      </Notice>
    </div>
  );
}
