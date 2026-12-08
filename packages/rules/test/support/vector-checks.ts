/**
 * Runs a vector against an engine and walks a result. This file uses no Node API: the browser
 * tests of Task 8 import it too.
 */
import type { Vector } from './vectors.js';

/** The 2 public functions of `@prb/rules`, from `src` or from `dist`. */
export interface Engine {
  parseRuleConfig(input: unknown): unknown;
  evaluateApplication(config: never, values: unknown): unknown;
}

/** A Bengali digit (U+09E6 to U+09EF). */
export const BENGALI_DIGIT = /[০-৯]/;

interface ParseLike {
  ok: boolean;
  config?: unknown;
}

/**
 * The actual results of a vector. `parse` is `{ ok: true }` or the full failure object. The
 * vector evaluates the values only when its `expected` has the key `result` and the parse is ok.
 */
export function runVector(engine: Engine, vector: Vector): { parse: unknown; result?: unknown } {
  const parsed = engine.parseRuleConfig(vector.config) as ParseLike;
  if (!parsed.ok) {
    return { parse: parsed };
  }
  if (!('result' in vector.expected)) {
    return { parse: { ok: true } };
  }
  return {
    parse: { ok: true },
    result: engine.evaluateApplication(parsed.config as never, vector.values),
  };
}

/**
 * Calls `visit` for each key and value in `result`, at all levels (a loop with a stack). The key
 * `valuesUsed` of the root and all that is in it are not visited. An array entry has its index as
 * the key.
 */
export function walkResult(result: unknown, visit: (key: string, value: unknown) => void): void {
  const stack: { value: unknown; root: boolean }[] = [{ value: result, root: true }];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const { value, root } = item;
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const entries: [string, unknown][] = Array.isArray(value)
      ? value.map((entry, index): [string, unknown] => [String(index), entry])
      : Object.entries(value);
    for (const [key, child] of entries) {
      if (root && key === 'valuesUsed') {
        continue;
      }
      visit(key, child);
      stack.push({ value: child, root: false });
    }
  }
}
