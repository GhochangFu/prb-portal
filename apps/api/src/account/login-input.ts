// The login text of a request body (owner decision 9): a mobile number or a registration number.
// The login and the password reset use the same parser (Task 14 and later routes too).
import { BadRequestException } from '@nestjs/common';
import { AccountRuleError, parseLogin, type LoginId } from '@prb/accounts';

// The login text, or BadRequestException (400) when it is not a mobile number or a registration
// number. The error has no part of the value.
export function parseLoginInput(value: string): LoginId {
  try {
    return parseLogin(value);
  } catch (error) {
    if (error instanceof AccountRuleError) throw new BadRequestException();
    throw error;
  }
}
