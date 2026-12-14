// The helpers that the read routes and the export of the audit log view share (R1-28): the object
// types of the read events, the empty work of a read event, and the time of a row with 3 decimals.
// Pure (no NestJS, no database).

export const EVENT_OBJECT = 'audit_event';
export const CHANGE_OBJECT = 'audit_change';
export const CHAIN_OBJECT = 'audit_chain';

// The work of a read or export event: no data change.
export function noWork(): Promise<void> {
  return Promise.resolve();
}

// The time with 3 decimals (cut) of a text with 6 decimals.
export function millisOf(recordedAt: string): string {
  return `${recordedAt.slice(0, 23)}Z`;
}
