'use client';
// 1 action form of the drive configuration (R1-29) with no field to fill: prepare, approve and
// publish. A plain form POST to the act route with the hidden fields action and token (and the
// content hash of the page for approve), so that it works with no JavaScript. The form is sent 1
// time only (SubmitOnceButton).
import type { ReactElement, ReactNode } from 'react';
import type { DriveAction } from '../../lib/admin-api.server';
import { SubmitOnceButton, useSubmitOnce } from './SubmitOnceButton';

export function ActionForm({
  url,
  action,
  token,
  label,
  variant = 'primary',
  contentHash,
  children,
}: {
  /** The act route of the version. */
  url: string;
  action: DriveAction;
  token: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'danger';
  contentHash?: string | undefined;
  children?: ReactNode;
}): ReactElement {
  const once = useSubmitOnce();
  return (
    <form method="post" action={url} className="rb-form" onSubmit={once.guard}>
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="token" value={token} />
      {contentHash === undefined ? null : (
        <input type="hidden" name="contentHash" value={contentHash} />
      )}
      {children}
      <div className="rb-actions">
        <SubmitOnceButton label={label} variant={variant} submitted={once.submitted} />
      </div>
    </form>
  );
}
