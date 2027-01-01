// The line after a code field of an e-mail (R1-163): where to look when the code does not come.
// Gmail puts the OTP e-mails in the tab "Updates" (checked on 2027-01-01).
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';

export function EmailCodeHint({ lang }: { lang: Lang }): ReactElement {
  return <p className="rb-hint">{t(lang, 'otp.emailWhere')}</p>;
}
