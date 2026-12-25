// The catalog of the audit acceptance test (R1-36): 1 entry for each function of the portal, that
// is each route of the 2 API groups and of the OTP service (CATALOG), and each job and command
// (PROCESSES). An entry says what the audit log shows for a successful call, or why it shows
// nothing. A new route, job or command fails TC-R1-36-01 or -02 until it has an entry here.
// This file is test support (no test).

/** The test file that runs the function. */
export type Area =
  | 'account'
  | 'profile'
  | 'application'
  | 'staff'
  | 'drives'
  | 'console'
  | 'view'
  | 'jobs'
  | 'commands';

/** The user of the event. `staff`: a PRB user, a PRB admin or a super admin. */
export type Actor = 'candidate' | 'anonymous' | 'staff' | 'system';

interface EntryCommon {
  area: Area;
  /** The tables that a call changes: each one shows as a change of the audit log. */
  tables?: string[];
  /** The actions of a refused call that is still in the log, for example a wrong password. */
  refusals?: string[];
}

export interface AuditedEntry extends EntryCommon {
  kind: 'audited';
  actor: Actor;
  /** Each successful call writes 1 or more of these actions, and no other. */
  actions: string[];
  /** Why a successful call that changes nothing writes no event. */
  quiet?: string;
}

export interface UnloggedEntry extends EntryCommon {
  kind: 'unlogged';
  /** What the log misses, and why. */
  why: string;
  /** The place of the decision, or the owner question of the pull request ("Q1"). */
  decision: string;
}

/** A path that only answers 405 for a wrong method: there is no function. */
export interface RefusedEntry extends EntryCommon {
  kind: 'refused';
}

export type Entry = AuditedEntry | UnloggedEntry | RefusedEntry;

export const CATALOG: Record<string, Entry> = {};

export const PROCESSES: Record<string, Entry> = {};
