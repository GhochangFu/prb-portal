import type { RuleConfig } from '@prb/rules';
import type { PublicFee } from './types.js';

/**
 * The lowest and the highest online total of the fee rows, or `null` when no row has the channel
 * `online`. No category is evaluated.
 */
export function publicFeeOf(rules: Pick<RuleConfig, 'fee'>): PublicFee | null {
  const totals = rules.fee.rows.flatMap((row) => {
    const online = row.channels.online;
    return online === undefined ? [] : [row.applicationFee + row.processingCharge + online];
  });
  return totals.length === 0
    ? null
    : { minPaise: Math.min(...totals), maxPaise: Math.max(...totals) };
}
