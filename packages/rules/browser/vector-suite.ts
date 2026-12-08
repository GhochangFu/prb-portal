/**
 * The shared vectors in a browser page (TC-R1-09-67, -68). The engine comes from `dist`, the
 * output of the build. The Vite server of Vitest serves it to the page with no Node polyfill.
 */
import { expect, it, vi } from 'vitest';
import { evaluateApplication, parseRuleConfig } from '../dist/index.js';
import { BENGALI_DIGIT, runVector } from '../test/support/vector-checks.js';
import type { Engine } from '../test/support/vector-checks.js';
import { VECTOR_COUNT, loadVectors } from '../test/support/vectors.js';
import type { Vector } from '../test/support/vectors.js';

const engine: Engine = { parseRuleConfig, evaluateApplication };

/** The time zone and the locale of 1 browser case. */
export interface SuiteOptions {
  tc: string;
  timeZone: string;
  locale: string;
  offsetMinutes: number;
  bengaliDigits: boolean;
}

/** The actual results of all vectors, from 1 loop with no `await` and no global `process`. */
function runAll(vectors: Vector[]): { actual: unknown[]; processType: string[] } {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'process');
  const actual: unknown[] = [];
  const processType: string[] = [];
  try {
    if (saved !== undefined) {
      Reflect.deleteProperty(globalThis, 'process');
    }
    for (const vector of vectors) {
      processType.push(typeof process);
      actual.push(runVector(engine, vector));
    }
  } finally {
    if (saved !== undefined) {
      Object.defineProperty(globalThis, 'process', saved);
    }
  }
  return { actual, processType };
}

/** A copy of an actual result without `result.valuesUsed` (the candidate values as given). */
function withoutValuesUsed(actual: unknown): unknown {
  const { parse, result } = actual as { parse: unknown; result?: unknown };
  if (typeof result !== 'object' || result === null) {
    return { parse, result };
  }
  const rest: Record<string, unknown> = { ...(result as Record<string, unknown>) };
  delete rest.valuesUsed;
  return { parse, result: rest };
}

/** Defines the 3 tests of 1 browser case. */
export function defineVectorSuite(options: SuiteOptions): void {
  const { tc } = options;

  it(`${tc} the page has the time zone and the locale of the case`, () => {
    // ICU can give an older name of the same zone (Asia/Calcutta for Asia/Kolkata).
    const zone = new Intl.DateTimeFormat('en', { timeZone: options.timeZone }).resolvedOptions()
      .timeZone;
    expect([options.timeZone, zone]).toContain(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(options.offsetMinutes);
    expect(navigator.language).toBe(options.locale);
    if (options.bengaliDigits) {
      expect(new Intl.NumberFormat(navigator.language).format(15)).toMatch(BENGALI_DIGIT);
    }
  });

  it(`${tc} each vector gives its expected result in the browser`, () => {
    const vectors = loadVectors();
    const errors = vi.spyOn(console, 'error');
    let run: { actual: unknown[]; processType: string[] };
    try {
      run = runAll(vectors);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
    console.log(`vectors: ${String(vectors.length)}`);
    expect(vectors.length).toBeGreaterThan(0);
    expect(vectors).toHaveLength(VECTOR_COUNT);
    expect(run.processType).toHaveLength(vectors.length);
    for (const type of run.processType) {
      expect(type).toBe('undefined');
    }
    vectors.forEach((vector, index) => {
      expect(run.actual[index], vector.id).toEqual(vector.expected);
    });
  });

  it(`${tc} no result has a Bengali digit`, () => {
    const vectors = loadVectors();
    expect(vectors.length).toBeGreaterThan(0);
    for (const vector of vectors) {
      const text = JSON.stringify(withoutValuesUsed(runVector(engine, vector)));
      expect(text, vector.id).not.toMatch(BENGALI_DIGIT);
    }
  });
}
