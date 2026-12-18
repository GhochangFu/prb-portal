// The check of a LegacyFormError of the tests of R1-76: the error holds a code and a field name
// only, never a part of the value.
import { expect } from 'vitest';
import { LegacyFormError, type LegacyFormErrorCode } from '../../src/legacy/errors.js';

/** The error that `run` throws. The test fails when `run` throws nothing. */
export function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('no error');
}

/**
 * `run` throws a LegacyFormError with the code and the field. The message is the code, the error
 * has no cause and no other own key, and `message`, `String(error)` and `stack` have none of the
 * texts of `absent`.
 */
export function expectLegacyError(
  run: () => unknown,
  code: LegacyFormErrorCode,
  field: string,
  absent: readonly string[] = [],
): void {
  const error = thrownBy(run);
  expect(error).toBeInstanceOf(LegacyFormError);
  const legacy = error as LegacyFormError;
  expect(legacy.code).toBe(code);
  expect(legacy.field).toBe(field);
  expect(legacy.message).toBe(code);
  expect(legacy.cause).toBeUndefined();
  expect(Object.keys(legacy).sort()).toEqual(['code', 'field', 'name']);
  for (const text of absent) {
    expect(legacy.message.includes(text), text).toBe(false);
    expect(String(legacy).includes(text), text).toBe(false);
    expect((legacy.stack ?? '').includes(text), text).toBe(false);
  }
}
