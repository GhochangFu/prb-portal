import { evaluateCondition, missingFields } from './conditions.js';
import type { UsableValue } from './conditions.js';
import type { FeeResult, RuleConfig } from './types.js';

/**
 * Gives the fee of the first row whose `when` is true. A row with no `when` is always true. When
 * the `when` of a row is unknown, the fee has no result and names the fields with no value.
 */
export function calculateFee(
  config: RuleConfig,
  used: ReadonlyMap<string, UsableValue>,
): FeeResult {
  for (const row of config.fee.rows) {
    const state = evaluateCondition(row.when, used);
    if (state === null) {
      const fields = row.when === undefined ? [] : missingFields(row.when, used);
      return { ok: false, code: 'missing_value', params: { fields } };
    }
    if (state) {
      return {
        ok: true,
        rowId: row.id,
        applicationFee: row.applicationFee,
        processingCharge: row.processingCharge,
        channels: Object.keys(row.channels).map((channel) => {
          const charge = row.channels[channel] ?? 0;
          return { channel, charge, total: row.applicationFee + row.processingCharge + charge };
        }),
      };
    }
  }
  return { ok: false, code: 'no_fee_rule', params: {} };
}
