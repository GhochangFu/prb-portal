'use client';
// The confirmation before a new request replaces the open one (R1-105, ruling R5): the open request
// with its staff member and its times, then the 2 buttons. The heading takes the focus.
import { Button, DetailCard } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import { lostWord, type OpenRequestView } from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';

const HEADING = 'contact-replace-heading';

export function ReplacePanel({
  open,
  busy,
  onReplace,
  onKeep,
}: {
  open: OpenRequestView;
  busy: boolean;
  onReplace: () => void;
  onKeep: () => void;
}): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [open]);
  return (
    <DetailCard
      headingId={HEADING}
      title={CONTACT_TEXT.replaceHeading}
      focusable
      titleRef={heading}
      tone="danger"
    >
      <p>{CONTACT_TEXT.replaceBody}</p>
      <DetailCard
        title={CONTACT_TEXT.openCaption}
        rows={[
          { label: CONTACT_TEXT.lost, value: lostWord(open.lost) },
          { label: CONTACT_TEXT.requestedBy, value: open.requestedByName },
          { label: CONTACT_TEXT.requestedAt, value: formatTime(open.requestedAt) },
          { label: CONTACT_TEXT.expiresAt, value: formatTime(open.expiresAt) },
        ]}
      />
      <div className="rb-actions">
        <Button variant="danger" onClick={onReplace} busy={busy} inactive={busy}>
          {CONTACT_TEXT.replace}
        </Button>
        <Button variant="secondary" onClick={onKeep}>
          {CONTACT_TEXT.keep}
        </Button>
      </div>
    </DetailCard>
  );
}
