// Small parts that the form fields share: the required star, the optional text, the error message,
// the message of a correct value, the signs of a text box and the list of ids for `aria-describedby`. Not exported from the package.
import type { ReactElement } from 'react';
import { Icon, type IconName } from '../primitives/Icon.js';
import { t, type Lang } from '../text/i18n.js';

/** `*` for a required field, `(optional)` for a field that is not required, no mark for `oneOf`. */
export function RequiredMark({
  required,
  oneOf = false,
  lang,
}: {
  required: boolean;
  oneOf?: boolean | undefined;
  lang: Lang;
}): ReactElement | null {
  if (oneOf) return null;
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
  /** A text, or 1 element with the text: the message is a flex row. */
  children: string | ReactElement;
}): ReactElement {
  return (
    <p className={className === undefined ? 'rb-error-msg' : `rb-error-msg ${className}`} id={id}>
      <Icon name="alert" />
      {children}
    </p>
  );
}

/** The message of the state "correct" (R1-96): the check mark and the text. */
export function SuccessMessage({ id, children }: { id: string; children: string }): ReactElement {
  return (
    <p className="rb-ok-msg" id={id}>
      <Icon name="check" />
      {children}
    </p>
  );
}

/** The sign at the start (`rb-ctl-icon`) or at the end (`rb-ctl-mark`) of a text box (R1-96). */
export function BoxSign({ end = false, name }: { end?: boolean; name: IconName }): ReactElement {
  return (
    <span className={end ? 'rb-ctl-mark' : 'rb-ctl-icon'}>
      <Icon name={name} />
    </span>
  );
}

/** The ids of the hint and the error that exist, hint first; `undefined` when there is none. */
export function describedBy(...ids: (string | false | undefined)[]): string | undefined {
  const list = ids.filter((id): id is string => typeof id === 'string' && id !== '');
  return list.length === 0 ? undefined : list.join(' ');
}
