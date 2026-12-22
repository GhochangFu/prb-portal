// The login subjects of the candidates (R1-06, R1-46, R1-72). Each login takes 1 try on 2 layers of
// the login limit (common/login-limit):
// - the visible layer: 1 subject for each login text (login:<text>), for a known and for an unknown
//   text. Only this layer gives 429 with Retry-After.
// - the hidden layer: the subject of the account (account:<id>), or a decoy subject of the text
//   (decoy:<text>) when no account exists, so the Redis work is the same. A refusal of this layer
//   only gives the answer of a wrong password (401).
// Thus a 429 or a 401 does not show that the mobile number and the registration number are 1
// account, and the total of password checks of 1 account stays at the R1-46 limits.
import { loginText, type CandidateAccount, type LoginId } from '@prb/accounts';
import type { LoginLimit, NewLock } from '../../common/login-limit/login-limit.store.js';

// The subject of an account: the hidden layer of a known login text, and the subject of the
// password change.
export function accountSubject(accountId: string): string {
  return `account:${accountId}`;
}

// The visible subject of a login text (for a known and for an unknown text).
export function loginSubject(login: LoginId): string {
  return `login:${loginText(login)}`;
}

// The hidden subject of a login text with no account. It is not loginSubject(login) and it does not
// start with account:.
export function decoySubject(login: LoginId): string {
  return `decoy:${loginText(login)}`;
}

export interface LoginSubjects {
  visible: string; // loginSubject(login): the layer that gives 429
  hidden: string; // accountSubject(accountId), or decoySubject(login) with no account
}

// The 2 subjects of a login. accountId comes from the account row that the server read, never from
// the request.
export function loginSubjects(login: LoginId, accountId?: string): LoginSubjects {
  return {
    visible: loginSubject(login),
    hidden: accountId === undefined ? decoySubject(login) : accountSubject(accountId),
  };
}

// The 3 subjects of an account for the password reset: the account, the mobile number, the
// registration number.
export function accountSubjects(
  account: Pick<CandidateAccount, 'id' | 'mobile' | 'registrationNo'>,
): [string, string, string] {
  return [
    accountSubject(account.id),
    loginSubject({ kind: 'mobile', mobile: account.mobile }),
    loginSubject({ kind: 'registration_no', registrationNo: account.registrationNo }),
  ];
}

const SCOPES: NewLock['scope'][] = ['account_ip', 'account'];

// The new locks of the 2 layers of 1 request: at most 1 entry for each scope ('account_ip' first),
// with the longer seconds.
export function mergeLocks(visible: NewLock[], hidden: NewLock[]): NewLock[] {
  const merged: NewLock[] = [];
  for (const scope of SCOPES) {
    const seconds = [...visible, ...hidden]
      .filter((lock) => lock.scope === scope)
      .map((lock) => lock.seconds);
    if (seconds.length > 0) merged.push({ scope, seconds: Math.max(...seconds) });
  }
  return merged;
}

export type LayerTake =
  // passedAccountLock is present only when a trusted take of one of the layers passed an account
  // lock.
  | { allowed: true; locks: NewLock[]; passedAccountLock?: true }
  // The visible layer refused. The hidden take did not run. No counter changed.
  | { allowed: false; refusedBy: 'login'; retryAfterSeconds: number }
  // The visible take is counted, and locks has its new locks. The hidden take changed nothing.
  | { allowed: false; refusedBy: 'account'; locks: NewLock[] };

// 1 try on the 2 layers: the visible take, then, only when it is allowed, the hidden take. Both
// takes have the trusted flag (R1-70). An error of a take is thrown.
export async function takeLayers(
  limit: Pick<LoginLimit, 'take'>,
  subjects: LoginSubjects,
  ip: string,
  options?: { trusted?: boolean },
): Promise<LayerTake> {
  const visible = await limit.take(subjects.visible, ip, options);
  if (!visible.allowed) {
    return { allowed: false, refusedBy: 'login', retryAfterSeconds: visible.retryAfterSeconds };
  }
  const hidden = await limit.take(subjects.hidden, ip, options);
  if (!hidden.allowed) {
    return { allowed: false, refusedBy: 'account', locks: mergeLocks(visible.locks, []) };
  }
  const locks = mergeLocks(visible.locks, hidden.locks);
  return visible.passedAccountLock === true || hidden.passedAccountLock === true
    ? { allowed: true, locks, passedAccountLock: true }
    : { allowed: true, locks };
}

// After a verified right password: the clear of the 2 layers of the login text of the request (not
// of the other login text of the account).
export async function succeedLayers(
  limit: Pick<LoginLimit, 'succeed'>,
  subjects: LoginSubjects,
  ip: string,
): Promise<void> {
  await limit.succeed(subjects.visible, ip);
  await limit.succeed(subjects.hidden, ip);
}
