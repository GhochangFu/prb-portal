export type StaffRuleCode =
  | 'invalid_email'
  | 'invalid_name'
  | 'password_too_short'
  | 'password_too_long'
  | 'password_personal_data';

// An error of a staff rule. The message is the code. It never holds a value of the caller.
export class StaffRuleError extends Error {
  readonly code: StaffRuleCode;

  constructor(code: StaffRuleCode) {
    super(code);
    this.name = 'StaffRuleError';
    this.code = code;
  }
}
