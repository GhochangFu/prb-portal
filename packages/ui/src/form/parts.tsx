// Small parts that the form fields share: the required star, the optional text, the error message
// and the list of ids for `aria-describedby`. Not exported from the package.
import type { ReactElement } from 'react';
import { Icon } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

/** `*` for a required field, `(optional)` for a field that is not required. */
export function RequiredMark({ required, lang }: { required: boolean; lang: Lang }): ReactElement {
  if (required) {
    return (
      <span className="rb-req" aria-hidden="true">
        *
      </span>
    );
  }
  return (
    <>
      {' '}
      <span className="rb-optional">{t(lang, 'field.optional')}</span>
    </>
  );
}

/** The error under a control: bold, with the alert icon, starting with what to do. */
export function ErrorMessage({
  id,
  className,
  children,
}: {
  id?: string | undefined;
  className?: string | undefined;
  children: string;
}): ReactElement {
  return (
    <p className={className === undefined ? 'rb-error-msg' : `rb-error-msg ${className}`} id={id}>
      <Icon name="alert" />
      {children}
    </p>
  );
}

/** The ids of the hint and the error that exist, hint first; `undefined` when there is none. */
export function describedBy(...ids: (string | false | undefined)[]): string | undefined {
  const list = ids.filter((id): id is string => typeof id === 'string' && id !== '');
  return list.length === 0 ? undefined : list.join(' ');
}
