import { z } from 'zod';
import { ErrorList, childPath, echo } from './errors.js';
import { LIMITS } from './limits.js';
import type { SnapObject } from './snapshot.js';

/** An amount in paise: an integer from 0 to 100,000,000. */
export const paise = z.number().int().min(0).max(LIMITS.amount);
/** An age in years: an integer from 0 to 100. */
export const years = z.number().int().min(0).max(100);
/** The years, months and days of a service length. */
export const serviceYears = z.number().int().min(0).max(40);
export const serviceMonths = z.number().int().min(0).max(11);
export const serviceDays = z.number().int().min(0).max(29);
/** The id of a field. */
export const fieldId = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
/** The id of a section, a rule, a band, a fee row or a document. */
export const otherId = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
/** The code of an option. */
export const optionCode = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/);
/** The key of a fee channel. */
export const channelCode = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
/** The version text of a configuration. */
export const versionText = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
/** The `maxLength` of a text field. */
export const maxLength = z.number().int().min(1).max(LIMITS.maxLength);
/** The `decimals` of a number field. */
export const decimals = z.number().int().min(0).max(4);
/** The `min` or `max` of a number field. */
export const bound = z.number().min(-1e12).max(1e12);
/** The `offset` of a cross-field rule. */
export const offset = z.number().int().min(-1000).max(1000);

/** True when the value is valid for the schema. */
export function isValid(schema: z.ZodType, value: unknown): boolean {
  return schema.safeParse(value).success;
}

/**
 * Checks the keys of a node. A key that is not in `allowed` gives `unknown_key` at the key. A key
 * longer than 64 units gives 1 error at the node.
 */
export function checkKeys(
  node: SnapObject,
  allowed: readonly string[],
  path: string,
  errors: ErrorList,
): void {
  let longKey = false;
  for (const key of Object.keys(node)) {
    if (allowed.includes(key)) {
      continue;
    }
    if (echo(key) === undefined) {
      longKey = true;
    } else {
      errors.add(childPath(path, key), 'unknown_key');
    }
  }
  if (longKey) {
    errors.add(path, 'unknown_key');
  }
}
