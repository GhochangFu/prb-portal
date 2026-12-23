'use client';
// The log-in form (ux p06). The browser checks the 2 fields, then sends the log-in to C (with the
// bot check after a 428). Each 401 and 400 shows the same text, so the page does not tell which
// value is wrong (Review Focus 5). After the log-in the browser opens the target that the server
// made from returnTo: the form never reads the query itself.
import { Button, languageHref, PageHeader, t, TextField, type Lang } from '@prb/ui';
import { useState, type SyntheticEvent, type ReactElement } from 'react';
import { logIn } from '../../lib/account-api.client';
import { ACCOUNT_ROUTES, type LogInNotice } from '../../lib/account-paths';
import { checkLogin, loginPasswordTooLong } from '../../lib/account-rules';
import { withBotCheck } from '../../lib/bot-check.client';
import { useUnmountSignal } from '../../lib/use-unmount-signal';
import { useBusy } from '../../lib/use-busy';
import { useHydrated } from '../../lib/use-hydrated';
import { AccountFrame } from './AccountFrame';
import { FormAlert, HelpLine, NoScriptNotice, StatusLine } from './FormParts';
import { accountErrorKey, at } from './messages';
import { useDocumentTitle } from './useDocumentTitle';

type Field = 'login' | 'password';

interface Errors {
  /** The texts under the fields (the browser checks). */
  fields: Partial<Record<Field, string>>;
  /** The lines of the error summary or of the alert. */
  items: { field?: Field; message: string }[];
}

const NO_ERRORS: Errors = { fields: {}, items: [] };

function valueOf(data: FormData, name: Field): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

// The errors of the browser checks, in the order of the fields.
function checkFields(lang: Lang, login: string, secret: string): Errors {
  const fields: Partial<Record<Field, string>> = {};
  const checked = checkLogin(login);
  if (!checked.ok) fields.login = at(lang, checked.key);
  if (secret === '') fields.password = at(lang, 'account.error.passwordRequired');
  const items = (['login', 'password'] as const).flatMap((field) => {
    const message = fields[field];
    return message === undefined ? [] : [{ field, message }];
  });
  if (items.length === 0 && loginPasswordTooLong(secret)) {
    return { fields, items: [{ field: 'login', message: at(lang, 'account.error.loginFailed') }] };
  }
  return { fields, items };
}

function never(): Promise<void> {
  return new Promise<void>(() => undefined);
}

export function LogInForm(props: {
  lang: Lang;
  /** safeReturnTo(...) from the server; the browser never reads returnTo. */
  target: string;
  notice?: LogInNotice | undefined;
  helpline: string;
}): ReactElement {
  const { lang, target, notice, helpline } = props;
  const hydrated = useHydrated();
  const busyState = useBusy();
  // Aborted when the page goes away: the bot check solver stops (TC-R1-44-35).
  const unmountSignal = useUnmountSignal();
  const { busy } = busyState;
  const [solving, setSolving] = useState(false);
  const [errors, setErrors] = useState<Errors>(NO_ERRORS);
  // +1 for each result: the alert mounts again and takes the focus also for the same text.
  const [attempt, setAttempt] = useState(0);
  // +1 after each refused log-in: the password field mounts again and is empty.
  const [passwordKey, setPasswordKey] = useState(0);
  const title = at(lang, 'account.logIn.title');
  useDocumentTitle([title], errors.items.length > 0);

  function show(next: Errors): void {
    setErrors(next);
    setAttempt((value) => value + 1);
  }

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const login = valueOf(data, 'login');
    const secret = valueOf(data, 'password');
    busyState.run(async () => {
      const checked = checkFields(lang, login, secret);
      if (checked.items.length > 0) {
        // A too-long password is refused like a wrong one, so the password field is emptied too
        // (TC-R1-44-42, TC-R1-44-78).
        if (loginPasswordTooLong(secret)) setPasswordKey((value) => value + 1);
        show(checked);
        return;
      }
      setErrors(NO_ERRORS);
      // The password stays in this function for the second call after a 428.
      const result = await withBotCheck(
        'login',
        (botCheck) => logIn({ login, password: secret, ...(botCheck ? { botCheck } : {}) }),
        setSolving,
        unmountSignal(),
      );
      if (result.ok) {
        window.location.assign(target);
        // The page goes away: the form stays busy, so no second log-in starts.
        return never();
      }
      const { key, params } = accountErrorKey(lang, 'login', result);
      const message = at(lang, key, params);
      // Each refused log-in empties the password field (TC-R1-44-42, TC-R1-44-78).
      setPasswordKey((value) => value + 1);
      if (key === 'account.error.loginFailed') {
        show({ fields: {}, items: [{ field: 'login', message }] });
      } else {
        show({ fields: {}, items: [{ message }] });
      }
    });
  }

  let status = '';
  if (solving) status = at(lang, 'account.status.botCheck');
  else if (notice === 'logged-out') status = at(lang, 'account.status.loggedOut');
  else if (notice === 'session-ended') status = at(lang, 'account.error.sessionEnded');

  return (
    <AccountFrame
      head={
        <>
          <NoScriptNotice lang={lang} />
          <PageHeader title={title} />
        </>
      }
    >
      <p>
        {at(lang, 'account.logIn.newUser')}{' '}
        <a href={languageHref(ACCOUNT_ROUTES.signUp, lang)}>{at(lang, 'account.logIn.signUp')}</a>
      </p>
      <StatusLine>{status}</StatusLine>
      <FormAlert key={attempt} lang={lang} errors={errors.items} />
      <form
        method="post"
        action={languageHref(ACCOUNT_ROUTES.logIn, lang)}
        noValidate
        onSubmit={onSubmit}
      >
        <TextField
          id="login"
          name="login"
          icon="user"
          lang={lang}
          label={at(lang, 'account.field.login')}
          hint={at(lang, 'account.logIn.hint')}
          error={errors.fields.login}
          autoComplete="username"
          spellCheck={false}
          required
          maxLength={30}
        />
        <TextField
          key={passwordKey}
          id="password"
          name="password"
          type="password"
          icon="key"
          showPassword
          lang={lang}
          label={at(lang, 'account.field.password')}
          error={errors.fields.password}
          autoComplete="current-password"
          required
          maxLength={512}
        />
        <Button
          variant="primary"
          type="submit"
          busy={busy}
          busyLabel={at(lang, 'account.logIn.busy')}
          disabled={!hydrated}
        >
          {at(lang, 'account.logIn.submit')}
        </Button>
      </form>
      <p>
        <a className="rb-account-link" href={languageHref(ACCOUNT_ROUTES.resetPassword, lang)}>
          {at(lang, 'account.logIn.forgot')}
        </a>
      </p>
      <p>
        <a className="rb-account-link" href={languageHref(ACCOUNT_ROUTES.contactRequest, lang)}>
          {t(lang, 'contactRequest.link')}
        </a>
      </p>
      <HelpLine lang={lang} text={at(lang, 'account.logIn.help')} helpline={helpline} />
    </AccountFrame>
  );
}
