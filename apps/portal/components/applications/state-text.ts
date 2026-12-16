// The state text and the badge tone of an application (R1-23 lead decision L6). "Complete" =
// submitted and payment state not_required or paid (shared values of R1-69). Exact match only: each
// other pair (for example "held" of R1-68, or null) is "In process", never the raw value.
import type { MessageKey } from '@prb/ui';

export type StateTone = 'neutral' | 'success' | 'warning' | 'info';

const COMPLETE_PAYMENT: readonly string[] = ['not_required', 'paid'];

type StateKind = 'draft' | 'complete' | 'feeDue' | 'other';

function kindOf(state: string | null, paymentState: string | null): StateKind {
  if (state === 'draft') return 'draft';
  if (state !== 'submitted' || paymentState === null) return 'other';
  if (COMPLETE_PAYMENT.includes(paymentState)) return 'complete';
  return paymentState === 'pending' ? 'feeDue' : 'other';
}

const KEYS: Readonly<Record<StateKind, MessageKey>> = {
  draft: 'applications.state.draft',
  complete: 'applications.state.complete',
  feeDue: 'applications.state.feeDue',
  other: 'applications.state.other',
};

const TONES: Readonly<Record<StateKind, StateTone>> = {
  draft: 'neutral',
  complete: 'success',
  feeDue: 'warning',
  other: 'info',
};

export function stateKeyOf(state: string | null, paymentState: string | null): MessageKey {
  return KEYS[kindOf(state, paymentState)];
}

export function stateToneOf(state: string | null, paymentState: string | null): StateTone {
  return TONES[kindOf(state, paymentState)];
}
