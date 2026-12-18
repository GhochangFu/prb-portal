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

/** The fee and the payment state after an edit (R1-22, planner decision P17). */
export type FeeAfterEdit =
  | { kind: 'same' }
  | { kind: 'change'; fee: string; paymentState: PaymentState }
  | { kind: 'refused'; code: 'fee_change_not_supported' };

const RUPEES = /^(0|[1-9][0-9]{0,8})\.[0-9]{2}$/;
const REFUSED: FeeAfterEdit = { kind: 'refused', code: 'fee_change_not_supported' };

/** Paise of a rupees text of ApplicationColumns.fee ('170.00'), or null. Throws on a bad text. */
function paiseOf(fee: string | null): number | null {
  if (fee === null) return null;
  if (!RUPEES.test(fee)) throw new RangeError('fee_invalid');
  const [rupees = '0', paise = '0'] = fee.split('.');
  return Number(rupees) * 100 + Number(paise);
}

/**
 * The 1 place that decides a new fee after an edit (design §8.6; R1-18 hook). `fee`: rupees text
 * as ApplicationColumns.fee ('0.00'), or null (no fee row).
 * - The same fee: no change.
 * - A higher fee, or a fee that the engine cannot give: refused until R1-18 can take the
 *   difference (`fee_change_not_supported`). R1-18 replaces these refusals.
 * - A lower fee of an application that is not paid: the new fee and paymentStateOf of it.
 * - A lower fee of a paid application: no change (no refund; never fee 0 with paid).
 * The caller writes `fee` and `payment_state` in 1 statement (`application_fee_payment_check`).
 */
export function feeAfterEdit(
  current: { fee: string | null; paymentState: PaymentState },
  newFee: string | null,
): FeeAfterEdit {
  const before = paiseOf(current.fee);
  const after = paiseOf(newFee);
  if (before === after) return { kind: 'same' };
  if (after === null || (before ?? 0) < after) {
    return REFUSED;
  }
  if (current.paymentState === 'paid') return { kind: 'same' };
  return {
    kind: 'change',
    fee: newFee ?? '',
    paymentState: paymentStateOf({ rowId: 'edit', online: after }),
  };
}
