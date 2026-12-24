// The provider tokens of the candidate accounts (R1-06).
import type { AccountAccess } from '@prb/accounts';
import type { SessionStore } from './session/session.store.js';

// The AccountRuntime: the parts that all account services use.
export const ACCOUNT_RUNTIME = Symbol('ACCOUNT_RUNTIME');
// The SessionCheck of LoginGuard. Only the candidate group has it: in the admin group, LoginGuard
// finds no session check and refuses each route that is not public.
export const SESSION_CHECK = Symbol('SESSION_CHECK');

export interface SessionCheck {
  sessions: SessionStore;
  portalOrigin: string; // PORTAL_ORIGIN
  // The state of the staff lock of the account in the database (R1-116). undefined: no account.
  accessOf(accountId: string): Promise<AccountAccess | undefined>;
  // Ends all sessions and trusted devices of the account in Redis.
  endAccess(accountId: string): Promise<void>;
}
