'use client';
// The button "Start application" (R1-14 lead decision L11): the page itself only reads, and this
// button sends the POST that starts the draft. Then the page loads again and shows the form, or
// the cause when the API refuses the start.
import { Button, Notice, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useState, type ReactElement } from 'react';
import { startDraft } from '../../lib/candidate-api.client';
import { applyLogInHref } from '../../lib/drive-paths';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { requestSettle } from './ApplyLive';

export function StartButton({ lang, driveCode }: { lang: Lang; driveCode: string }): ReactElement {
  const router = useRouter();
  const hydrated = useHydrated();
  const busyState = useBusy();
  const [failed, setFailed] = useState(false);

  const start = async (): Promise<void> => {
    setFailed(false);
    const result = await startDraft(driveCode);
    switch (result.status) {
      case 'started':
        // The page shows the form; its heading takes the focus (the button is gone).
        requestSettle();
        router.refresh();
        return;
      case 'refused':
        // The page shows the cause of the refusal.
        router.refresh();
        return;
      case 'unauthorized':
        window.location.assign(applyLogInHref(driveCode, lang));
        return;
      case 'failed':
        setFailed(true);
        return;
    }
  };

  return (
    <>
      {failed ? (
        <Notice tone="danger" announce>
          {t(lang, 'apply.start.failed')}
        </Notice>
      ) : null}
      <p>
        <Button
          variant="primary"
          disabled={!hydrated}
          busy={busyState.busy}
          onClick={() => {
            busyState.run(start);
          }}
        >
          {t(lang, 'apply.start.button')}
        </Button>
      </p>
    </>
  );
}
