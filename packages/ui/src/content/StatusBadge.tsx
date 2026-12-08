// The fixed words of the application status, each with its tone (StatusBadge README). Owner
// decision 3 removes one state of the README from the list (question Q4).
import type { ReactElement } from 'react';
import { t, type Lang, type MessageKey } from '../text/i18n.js';

export const STATUSES = [
  'Draft',
  'Payment pending',
  'Submitted',
  'Under scrutiny',
  'Admit card issued',
  'Qualified',
  'Not qualified',
  'Absent',
  'Selected',
  'Rejected',
] as const;

export type Status = (typeof STATUSES)[number];

type Tone = 'neutral' | 'warning' | 'info' | 'brand' | 'success' | 'danger';

const BADGES: Readonly<Record<Status, { key: MessageKey; tone: Tone }>> = {
  Draft: { key: 'status.draft', tone: 'neutral' },
  'Payment pending': { key: 'status.paymentPending', tone: 'warning' },
  Submitted: { key: 'status.submitted', tone: 'info' },
  'Under scrutiny': { key: 'status.underScrutiny', tone: 'info' },
  'Admit card issued': { key: 'status.admitCardIssued', tone: 'brand' },
  Qualified: { key: 'status.qualified', tone: 'success' },
  'Not qualified': { key: 'status.notQualified', tone: 'danger' },
  Absent: { key: 'status.absent', tone: 'neutral' },
  Selected: { key: 'status.selected', tone: 'success' },
  Rejected: { key: 'status.rejected', tone: 'danger' },
};

/** The word and the tinted chip, no dot. A status outside STATUSES throws. */
export function StatusBadge({
  status,
  lang = 'en',
}: {
  status: Status;
  lang?: Lang;
}): ReactElement {
  if (!Object.hasOwn(BADGES, status)) throw new Error(`Unknown status: ${status}`);
  const { key, tone } = BADGES[status];
  return <span className={`rb-badge rb-badge-${tone}`}>{t(lang, key)}</span>;
}
