// The notice of a request page after a cancel (R1-105). The text comes only from the closed list of
// the notices, never from the query text.
import type { ReactElement } from 'react';
import type { ContactNoticeKey } from '../../lib/contact-view';
import { CONTACT_TEXT } from '../../lib/messages';
import { FocusNotice } from './FocusNotice';

export function ContactNotice({ notice }: { notice: ContactNoticeKey }): ReactElement {
  return (
    <FocusNotice
      tone={notice === 'cancelled' ? 'success' : 'warning'}
      text={CONTACT_TEXT.notices[notice]}
    />
  );
}
