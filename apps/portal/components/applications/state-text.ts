// The state text and the badge tone of an application (R1-23 lead decision L6). "Complete" =
// submitted and payment state not_required or paid (shared values of R1-69). Exact match only: each
// other pair (for example "held" of R1-68, or null) is "In process", never the raw value. A
// cancelled application (the decision cancel of a held application, R1-68) is "Cancelled".
import { applicationKindOf, type ApplicationKind } from '@prb/summary/next-action';
import type { MessageKey } from '@prb/ui';

export type StateTone = 'neutral' | 'success' | 'warning' | 'info';

type StateKind = ApplicationKind;

const KEYS: Readonly<Record<StateKind, MessageKey>> = {
  draft: 'applications.state.draft',
  complete: 'applications.state.complete',
  feeDue: 'applications.state.feeDue',
  cancelled: 'applications.state.cancelled',
  other: 'applications.state.other',
};

const TONES: Readonly<Record<StateKind, StateTone>> = {
  draft: 'neutral',
  complete: 'success',
  feeDue: 'warning',
  cancelled: 'neutral',
  other: 'info',
};

export function stateKeyOf(state: string | null, paymentState: string | null): MessageKey {
  return KEYS[applicationKindOf(state, paymentState)];
}

export function stateToneOf(state: string | null, paymentState: string | null): StateTone {
  return TONES[applicationKindOf(state, paymentState)];
}
