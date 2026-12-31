// The state of a row of the console (R1-161): a word with a tone. The word always says the state, so
// the colour is never the only sign.
import type { ReactElement } from 'react';

export type StateTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StateBadgeProps {
  tone: StateTone;
  children: string;
}

export function StateBadge({ tone, children }: StateBadgeProps): ReactElement {
  return <span className={`rb-badge rb-badge-${tone}`}>{children}</span>;
}
