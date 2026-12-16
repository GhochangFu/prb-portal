// The login subjects of the candidates (R1-06, R1-46). The subject of a login is its account or,
// when no account exists, its login text: the login limit (common/login-limit) has the same rules
// for both, so the limit does not show which accounts exist.
import { loginText, type LoginId } from '@prb/accounts';

// The subject of an account.
export function accountSubject(accountId: string): string {
  return `account:${accountId}`;
}

// The subject of a login text with no account.
export function loginSubject(login: LoginId): string {
  return `login:${loginText(login)}`;
}
