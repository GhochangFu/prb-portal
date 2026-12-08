export type AccountRuleCode =
  | 'invalid_name'
  | 'invalid_date_of_birth'
  | 'invalid_login'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data';

// An error of an account rule. The message is the code. It never holds a value of the caller.
export class AccountRuleError extends Error {
  readonly code: AccountRuleCode;

  constructor(code: AccountRuleCode) {
    super(code);
    this.name = 'AccountRuleError';
    this.code = code;
  }
}
