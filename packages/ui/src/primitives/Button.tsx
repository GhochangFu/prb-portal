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
 * the browser submits the first click.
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
        aria-disabled={busy ? 'true' : undefined}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (busy) {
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
      aria-busy={busy ? 'true' : undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (busy) {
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
