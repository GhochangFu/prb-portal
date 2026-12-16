// The payment state of an application (design §6.2, change of 2026-12-15: zero-fee drives).
// Pure functions: safe for the browser (entry `@prb/application/form`).
import type { CandidateFee } from '@prb/drives';

/** The values of application.payment_state that the portal knows. Only R1-18 writes 'paid'. */
export const PAYMENT_STATES = ['pending', 'not_required', 'paid'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** True for 1 of the values of PAYMENT_STATES. */
export function isPaymentState(value: unknown): value is PaymentState {
  return typeof value === 'string' && (PAYMENT_STATES as readonly string[]).includes(value);
}

/**
 * The payment state of a new submitted application (design §6.2, change of 2026-12-15).
 * 'not_required' only when the engine gave a fee row and its online total is 0. No fee row gives
 * 'pending'. Throws RangeError('fee_invalid') when online is not a safe integer of 0 or more.
 */
export function paymentStateOf(fee: CandidateFee): 'not_required' | 'pending' {
  if (!('rowId' in fee)) return 'pending';
  if (!Number.isSafeInteger(fee.online) || fee.online < 0) throw new RangeError('fee_invalid');
  return fee.online === 0 ? 'not_required' : 'pending';
}

/** state 'submitted' and paymentState 'not_required' or 'paid' (for R1-68 and R1-23). */
export function isApplicationComplete(state: string | null, paymentState: string | null): boolean {
  return state === 'submitted' && (paymentState === 'not_required' || paymentState === 'paid');
}
