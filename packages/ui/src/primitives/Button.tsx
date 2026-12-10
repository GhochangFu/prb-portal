'use client';
// The 4 button styles of the design system. With `href` the button is a link (`a`).
// A client component because of the busy guard (lead change L9). A server page can still render it
// with `href` or with no `onClick`; a host with state gives `busy` and `onClick`.
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { Icon, type IconName } from './Icon.js';

export interface ButtonProps {
  variant: 'primary' | 'secondary' | 'tertiary' | 'danger';
  size?: 'sm';
  block?: boolean;
  /** With href: an `a` element. */
  href?: string;
  /** Default 'button'. */
  type?: 'button' | 'submit';
  name?: string;
  value?: string;
  icon?: IconName;
  busy?: boolean;
  busyLabel?: string;
  /** The native attribute, for a button only (no href). Use it only before the page is hydrated. */
  disabled?: boolean;
  /** aria-disabled="true"; a click is cancelled as for busy. The button keeps the focus. */
  inactive?: boolean;
  /** The id of the element that tells why the button is inactive (aria-describedby). */
  describedBy?: string;
  onClick?: () => void;
  children: ReactNode;
}

function classes({ variant, size, block }: ButtonProps): string {
  return [
    'rb-btn',
    `rb-btn-${variant}`,
    size === 'sm' ? 'rb-btn-sm' : '',
    block === true ? 'rb-btn-block' : '',
  ]
    .filter((c) => c !== '')
    .join(' ');
}

/**
 * A busy button has `aria-busy`, the spinner and `busyLabel`. It is not disabled, so it keeps the
 * focus ("Never disable a submit button"). A click on a busy button is cancelled: it does not call
 * `onClick` and does not submit the form again (double submit). A busy link (with `href`) is the
 * same, and also has `aria-disabled`: a click does not navigate. The guard acts at the time of the
 * click; the type does not change, because a type that changes in the render can change before
 * the browser submits the first click. An `inactive` button (no action is possible now) has
 * `aria-disabled` and the same guard; `describedBy` names the text that tells why.
 */
export function Button(props: ButtonProps): ReactElement {
  const {
    href,
    type = 'button',
    name,
    value,
    icon,
    busy = false,
    busyLabel,
    disabled,
    inactive = false,
    describedBy,
    onClick,
    children,
  } = props;
  const content = busy ? (
    <>
      <span className="rb-spinner" aria-hidden="true" />
      {busyLabel ?? children}
    </>
  ) : (
    <>
      {icon === undefined ? null : <Icon name={icon} />}
      {children}
    </>
  );
  if (href !== undefined) {
    // A busy link is the same as a busy button: a click is cancelled, so it does not navigate and
    // does not call onClick. `aria-disabled` tells a screen reader that the link does nothing now.
    return (
      <a
        className={classes(props)}
        href={href}
        aria-busy={busy ? 'true' : undefined}
        aria-disabled={busy || inactive ? 'true' : undefined}
        aria-describedby={describedBy}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (busy || inactive) {
            event.preventDefault();
            return;
          }
          onClick?.();
        }}
      >
        {content}
      </a>
    );
  }
  return (
    <button
      type={type}
      className={classes(props)}
      name={name}
      value={value}
      disabled={disabled}
      aria-busy={busy ? 'true' : undefined}
      aria-disabled={inactive ? 'true' : undefined}
      aria-describedby={describedBy}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (busy || inactive) {
          event.preventDefault();
          return;
        }
        onClick?.();
      }}
    >
      {content}
    </button>
  );
}
