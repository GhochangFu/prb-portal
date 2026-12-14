// The types of the read functions of the audit log view (R1-28, design 14). The read functions
// only read: each statement is 1 fixed text, each request value is a parameter.
import type { ActorRole } from '../context.js';

// The time range of a read: ISO 8601 texts with Z. from is in the range, to is not.
export interface AuditReadRange {
  from: string;
  to: string;
}

export interface AuditEventFilter extends AuditReadRange {
  actorId: string | null;
  actorRole: ActorRole | null;
  action: string | null;
  objectType: string | null;
  objectId: string | null; // compared only when objectType is not null
}

export const AUDIT_CHANGE_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;
export type AuditChangeOperation = (typeof AUDIT_CHANGE_OPERATIONS)[number];

export interface AuditChangeFilter extends AuditReadRange {
  actorId: string | null;
  actorRole: ActorRole | null;
  tableName: string | null;
  operation: AuditChangeOperation | null;
  // A row matches when row_key is a JSON object with exactly 1 key and the text value of that key
  // is equal to rowId.
  rowId: string | null;
}

// The row after which the page starts. recordedAt: 'YYYY-MM-DDTHH:MM:SS.ffffffZ'. id: bigint text.
export type AuditReadPosition = { recordedAt: string; id: string } | null;

interface AuditReadCommon {
  id: string;
  recordedAt: string; // 6 decimals, Z
  actorId: string | null;
  actorRole: string | null;
  ip: string | null; // host(ip)
  device: string | null;
  reason: string | null;
  orderNo: string | null;
  requestId: string | null;
  linked: boolean;
}

interface AuditLinkFields {
  seq: string | null;
  prevHash: string | null;
  hash: string | null;
  linkedAt: string | null; // 3 decimals, Z
  dbUser: string;
  txid: string;
}

export interface AuditEventRow extends AuditReadCommon {
  action: string;
  objectType: string | null;
  objectId: string | null;
}

export interface AuditEventDetail extends AuditEventRow, AuditLinkFields {
  oldValueText: string | null; // jsonb::text
  newValueText: string | null; // jsonb::text
}

export interface AuditChangeRow extends AuditReadCommon {
  tableName: string;
  operation: string;
  rowKeyText: string | null; // jsonb::text
  dbUser: string;
}

export interface AuditChangeDetail extends AuditChangeRow, Omit<AuditLinkFields, 'dbUser'> {
  oldRowText: string | null; // jsonb::text
  newRowText: string | null; // jsonb::text
}
