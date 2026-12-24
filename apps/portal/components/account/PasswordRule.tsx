'use client';
// The live rule "At least 10 characters" below the password box of the sign-up and of the reset page
// (R1-97 D-14). It reads the box at each `input` event and keeps only if the rule is met, never the value. The check
// at the submit and the check of the server do not change.
import { PASSWORD_MIN } from '@prb/accounts/password';
import { formatNumber, Icon, type Lang } from '@prb/ui';
import { useEffect, useState, type ReactElement } from 'react';
import { passwordLengthMet } from '../../lib/account-rules';
import { at } from './messages';

// A screen reader hears a new state this time after the last key, and hears each state 1 time.
const ANNOUNCE_AFTER_MS = 500;

/**
 * The rule line (its ID goes to `describedBy` of the field) and, after it, the live region. The
 * line must be the next element after the field: the styles use this.
 */
export function PasswordRule({
  lang,
  inputId,
  ruleId,
}: {
  lang: Lang;
  inputId: string;
  ruleId: string;
}): ReactElement {
  const [met, setMet] = useState(false);
  // The state that the live region gave last; null before the first message.
  const [announced, setAnnounced] = useState<boolean | null>(null);

  useEffect(() => {
    const input = document.getElementById(inputId);
    if (!(input instanceof HTMLInputElement)) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (): void => {
      const next = passwordLengthMet(input.value);
      setMet(next);
      clearTimeout(timer);
      timer = setTimeout(() => {
        // "Not met" at the start is not a new state: no message.
        setAnnounced((last) => (last === null && !next ? null : next));
      }, ANNOUNCE_AFTER_MS);
    };
    input.addEventListener('input', read);
    return () => {
      clearTimeout(timer);
      input.removeEventListener('input', read);
    };
  }, [inputId]);

  const min = formatNumber(PASSWORD_MIN, lang);
  const rule = at(lang, 'account.password.rule.length', { min });
  const notMet = at(lang, 'account.password.rule.notMet');
  let message = '';
  if (announced === true) message = at(lang, 'account.password.rule.announce', { min });
  if (announced === false) message = `${rule}: ${notMet}`;

  return (
    <>
      <p className={met ? 'rb-pwrule rb-pwrule-met' : 'rb-pwrule'} id={ruleId}>
        <Icon name={met ? 'check' : 'info'} />
        <span>
          {rule}{' '}
          <span className="rb-pwrule-state">
            {met ? at(lang, 'account.password.rule.met') : notMet}
          </span>
        </span>
      </p>
      <p className="rb-sr" role="status">
        {message}
      </p>
    </>
  );
}
