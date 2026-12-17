'use client';
// The log-out page (planner decision P4): only the button ends the session (DELETE of C), never a
// GET of the page. After the log-out the browser opens the log-in page with the notice.
import { Button, languageHref, PageHeader, PORTAL_ROUTES, type Lang } from '@prb/ui';
import { useState, type SyntheticEvent, type ReactElement } from 'react';
import { logOut } from '../../lib/account-api.client';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { AccountFrame } from './AccountFrame';
import { FormAlert, NoScriptNotice } from './FormParts';
import { at } from './messages';
import { useDocumentTitle } from './useDocumentTitle';

function never(): Promise<void> {
  return new Promise<void>(() => undefined);
}

export function LogOutForm({ lang }: { lang: Lang }): ReactElement {
  const hydrated = useHydrated();
  const busyState = useBusy();
  const { busy } = busyState;
  const [failures, setFailures] = useState(0);
  const title = at(lang, 'account.logOut.title');
  useDocumentTitle([title], failures > 0);

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    busyState.run(async () => {
      const result = await logOut();
      // 401: the session ended already. The candidate is logged out in both cases.
      if (result.ok || (result.kind === 'code' && result.code === 'unauthorized')) {
        window.location.assign(logInHrefFor(lang, { notice: 'logged-out' }));
        return never();
      }
      setFailures((value) => value + 1);
    });
  }

  return (
    <AccountFrame
      head={
        <>
          <NoScriptNotice lang={lang} />
          <PageHeader title={title} />
        </>
      }
    >
      <FormAlert
        key={failures}
        lang={lang}
        errors={failures > 0 ? [{ message: at(lang, 'account.error.server') }] : []}
      />
      <p>{at(lang, 'account.logOut.text')}</p>
      <form
        method="post"
        action={languageHref(ACCOUNT_ROUTES.logOut, lang)}
        noValidate
        onSubmit={onSubmit}
      >
        <div className="rb-actions">
          <Button
            variant="primary"
            type="submit"
            busy={busy}
            busyLabel={at(lang, 'account.logOut.busy')}
            disabled={!hydrated}
          >
            {at(lang, 'account.logOut.submit')}
          </Button>
          <Button variant="secondary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
            {at(lang, 'account.logOut.stay')}
          </Button>
        </div>
      </form>
    </AccountFrame>
  );
}
