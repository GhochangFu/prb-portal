// An inline message box with an icon first (Notice README). A notice that appears after an action
// is announced: role="status", or role="alert" for danger.
import type { ReactElement, ReactNode } from 'react';
import { Icon, type IconName } from '../primitives/Icon.js';

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger' | 'deadline';

export interface NoticeProps {
  tone: NoticeTone;
  title?: string;
  /** true: the notice appears after an action and is announced. */
  announce?: boolean;
  children: ReactNode;
}

const ICONS: Readonly<Record<NoticeTone, IconName>> = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  danger: 'alert',
  deadline: 'clock',
};

export function Notice({ tone, title, announce = false, children }: NoticeProps): ReactElement {
  const role = tone === 'danger' ? 'alert' : 'status';
  return (
    <div className={`rb-notice rb-notice-${tone}`} role={announce ? role : undefined}>
      <Icon name={ICONS[tone]} />
      <div>
        {title === undefined ? null : <p className="rb-notice-title">{title}</p>}
        {typeof children === 'string' ? <p>{children}</p> : children}
      </div>
    </div>
  );
}
