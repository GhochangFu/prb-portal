import { evaluateCondition } from './conditions.js';
import type { UsableValue } from './conditions.js';
import type { RuleConfig } from './types.js';

/** The ids of the documents that are required, in configuration order. */
export function requiredDocuments(
  config: RuleConfig,
  used: ReadonlyMap<string, UsableValue>,
): string[] {
  const out: string[] = [];
  for (const document of config.documents) {
    if (evaluateCondition(document.requiredIf, used) === true) {
      out.push(document.id);
    }
  }
  return out;
}
