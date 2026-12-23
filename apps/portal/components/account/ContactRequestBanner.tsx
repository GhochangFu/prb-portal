'use client';
// The banner of an open contact change request (R1-105) on the dashboard and the profile: the kind,
// the first possible time and "This was not me" with a question. It never shows a new value. After
// the answer of C the banner says that the request ended and gives the way to the helpdesk; the next
// read of the page has no banner.
import { Button, formatDateTime, Notice, t, type Lang, type MessageKey } from '@prb/ui';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { refuseContactRequest } from '../../lib/account-api.client';
import { logInHrefFor } from '../../lib/account-paths';
import type { LostKind, OpenContactRequest } from '../../lib/contact-request-view';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { FormAlert, HelpLine } from './FormParts';
import { accountErrorMessage } from './messages';

type Step = 'banner' | 'confirm' | 'ended' | 'gone';

const HEADING = 'contact-request-banner-h2';
const REFUSE = 'contact-request-refuse';

const KIND: Readonly<Record<LostKind, MessageKey>> = {
  mobile: 'contactRequest.banner.mobile',
  email: 'contactRequest.banner.email',
  both: 'contactRequest.banner.both',
};
const TITLE: Readonly<Record<Step, MessageKey>> = {
  banner: 'contactRequest.banner.title',
  confirm: 'contactRequest.confirm.title',
  ended: 'contactRequest.ended.title',
  gone: 'contactRequest.gone.title',
};

const MINUTE_MS = 60_000;

// The time goes up to the next full minute, as in the messages to the candidate: before the shown
// time no code goes out.
function firstTime(iso: string, lang: Lang): string {
  return formatDateTime(new Date(Math.ceil(Date.parse(iso) / MINUTE_MS) * MINUTE_MS), lang);
}

export function ContactRequestBanner(props: {
  lang: Lang;
  request: Pick<OpenContactRequest, 'lost' | 'completableFrom'>;
  /** The page of the banner: the log-in returns to it when the session ended. */
  returnTo: string;
  helpline: string;
}): ReactElement {
  const { lang, request, returnTo, helpline } = props;
  const hydrated = useHydrated();
  const submit = useBusy();
  const [step, setStep] = useState<Step>('banner');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // After a change of the step the focus goes to the heading, or back to the button.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const target =
      step === 'banner'
        ? document.querySelector<HTMLElement>(`button[name="${REFUSE}"]`)
        : document.getElementById(HEADING);
    target?.focus();
  }, [step]);

  function show(next: Step): void {
    setError(null);
    setStep(next);
  }

  function refuse(): void {
    submit.run(async () => {
      const result = await refuseContactRequest();
      if (result.ok) {
        show('ended');
        return;
      }
      if (result.kind === 'code' && result.code === 'request_not_open') {
        show('gone');
        return;
      }
      if (result.kind === 'code' && result.code === 'unauthorized') {
        window.location.assign(logInHrefFor(lang, { returnTo, notice: 'session-ended' }));
        return;
      }
      setAttempt((n) => n + 1);
      setError(accountErrorMessage(lang, 'session', result));
    });
  }

  return (
    <section aria-labelledby={HEADING} className="rb-contact-banner">
      <Notice tone={step === 'ended' ? 'success' : 'warning'}>
        <h2 id={HEADING} tabIndex={-1}>
          {t(lang, TITLE[step])}
        </h2>
        {step === 'banner' ? (
          <>
            <p>
              {t(lang, KIND[request.lost])}{' '}
              {request.completableFrom === null
                ? t(lang, 'contactRequest.banner.notYet')
                : t(lang, 'contactRequest.banner.from', {
                    time: firstTime(request.completableFrom, lang),
                  })}
            </p>
            <p>{t(lang, 'contactRequest.banner.ask')}</p>
            <div className="rb-actions">
              <Button
                variant="secondary"
                name={REFUSE}
                disabled={!hydrated}
                onClick={() => {
                  show('confirm');
                }}
              >
                {t(lang, 'contactRequest.refuse')}
              </Button>
            </div>
          </>
        ) : null}
        {step === 'confirm' ? (
          <>
            <p>{t(lang, 'contactRequest.confirm.text')}</p>
            <FormAlert
              key={attempt}
              lang={lang}
              errors={error === null ? [] : [{ message: error }]}
            />
            <div className="rb-actions">
              <Button
                variant="danger"
                busy={submit.busy}
                busyLabel={t(lang, 'contactRequest.confirm.busy')}
                onClick={refuse}
              >
                {t(lang, 'contactRequest.confirm.yes')}
              </Button>
              <Button
                variant="secondary"
                name="contact-request-keep"
                inactive={submit.busy}
                onClick={() => {
                  show('banner');
                }}
              >
                {t(lang, 'contactRequest.confirm.no')}
              </Button>
            </div>
          </>
        ) : null}
        {step === 'ended' || step === 'gone' ? (
          <>
            <p>{t(lang, `contactRequest.${step}.text`)}</p>
            <HelpLine
              lang={lang}
              text={t(lang, `contactRequest.${step}.help`)}
              helpline={helpline}
            />
          </>
        ) : null}
      </Notice>
    </section>
  );
}
