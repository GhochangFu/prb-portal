import { expect } from 'vitest';
import { AccountRuleError } from '../../src/index.js';
import type { AccountRuleCode } from '../../src/index.js';

// Run the function and expect an AccountRuleError with the code. The message is exactly the code,
// so it holds no value of the caller.
export function expectRuleError(run: () => unknown, code: AccountRuleCode): void {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AccountRuleError);
  expect((caught as AccountRuleError).code).toBe(code);
  expect((caught as AccountRuleError).message).toBe(code);
}
