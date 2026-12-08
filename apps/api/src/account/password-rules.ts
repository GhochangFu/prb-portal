// The password rules of a request (owner answers Q8 and Q13) as HTTP errors. The registration, the
// password reset and the password change use the same mapping.
import { AccountRuleError } from '@prb/accounts';
import { CodedHttpException } from '@prb/http';

// The codes of the password rules. Each gives 422 with the code.
export const PASSWORD_RULE_CODES = [
  'password_too_short',
  'password_too_long',
  'password_personal_data',
] as const;

export type PasswordRuleCode = (typeof PASSWORD_RULE_CODES)[number];

function isPasswordRuleCode(code: string): code is PasswordRuleCode {
  return PASSWORD_RULE_CODES.some((known) => known === code);
}

// Runs the password rules (normalizePassword and checkPasswordRules of @prb/accounts) and gives
// the result. An AccountRuleError with a code of PASSWORD_RULE_CODES becomes
// CodedHttpException(422, code). Another error goes to the caller as it is. The error has no part
// of the password.
export function applyPasswordRules<T>(rules: () => T): T {
  try {
    return rules();
  } catch (error) {
    if (error instanceof AccountRuleError && isPasswordRuleCode(error.code)) {
      throw new CodedHttpException(422, error.code);
    }
    throw error;
  }
}
