'use client';
// The button "Start application" (R1-14 lead decision L11): the page itself only reads, and this
// button sends the POST that starts the draft. Then the page goes to step 1 (R1-59 W3), or to the
// first step that is not complete when the draft exists already, and shows the form, or loads again and shows the cause when the API refuses the start.
import { Button, Notice, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactElement } from 'react';
import { startDraft } from '../../lib/candidate-api.client';
import { applyLogInHref, sectionHref } from '../../lib/drive-paths';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { requestSettle } from './ApplyLive';

export function StartButton({ lang, driveCode }: { lang: Lang; driveCode: string }): ReactElement {
  const router = useRouter();
  const hydrated = useHydrated();
  const busyState = useBusy();
  // The notice of a start that did not work: failed, or the drive database does not answer.
  const [failed, setFailed] = useState<'failed' | 'unavailable' | undefined>(undefined);
  // true after a start: the page goes to step 1, and a second press sends no second POST
  // (TC-R1-59-04).
  const started = useRef(false);

  const start = async (): Promise<void> => {
    setFailed(undefined);
    const result = await startDraft(driveCode);
    switch (result.status) {
      case 'started':
        // The page goes to the step and shows the form; its heading takes the focus (the button
        // is gone).
        started.current = true;
        requestSettle();
        if (result.step !== null) {
          router.push(sectionHref(driveCode, result.step, lang));
        }
        router.refresh();
        return;
      case 'refused':
        // The page shows the cause of the refusal.
        router.refresh();
        return;
      case 'unauthorized':
        window.location.assign(applyLogInHref(driveCode, lang));
        return;
      case 'unavailable':
      case 'failed':
        setFailed(result.status);
        return;
    }
  };

  return (
    <>
      {failed === undefined ? null : (
        <Notice tone="danger" announce>
          {t(lang, failed === 'unavailable' ? 'apply.unavailable' : 'apply.start.failed')}
        </Notice>
      )}
      <p>
        <Button
          variant="primary"
          disabled={!hydrated}
          busy={busyState.busy}
          onClick={() => {
            if (started.current) return;
            busyState.run(start);
          }}
        >
          {t(lang, 'apply.start.button')}
        </Button>
      </p>
    </>
  );
}
