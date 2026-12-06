import { isIP } from 'node:net';
import { AuditError } from './errors.js';

export const ACTOR_ROLES = [
  'candidate',
  'prb_user',
  'prb_admin',
  'super_admin',
  'vle_operator',
  'anonymous',
  'system',
] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export interface AuditContext {
  actorId: string | null;
  actorRole: ActorRole;
  action: string;
  objectType?: string | null;
  objectId?: string | null;
  oldValue?: unknown; // JSON value
  newValue?: unknown; // JSON value
  ip: string | null; // null only with actorRole 'system'
  device?: string | null;
  reason?: string | null;
  orderNo?: string | null;
  requestId?: string | null;
  reasonRequired?: boolean;
}

const ACTION_MAX = 100;
const REASON_MAX = 1000;
const ORDER_NO_MAX = 100;
const DEVICE_MAX = 512;

// Length in code points, not in UTF-16 units or bytes.
function length(text: string): number {
  return Array.from(text).length;
}

function hasContent(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.trim() !== '';
}

// True when the value is an IP address that PostgreSQL inet accepts. A zone id (fe80::1%eth0)
// passes isIP, but inet refuses it. The API uses the same check (a 400, not a 500).
export function isAuditIp(value: unknown): boolean {
  return typeof value === 'string' && !value.includes('%') && isIP(value) !== 0;
}

// Checks the actor context before the transaction of withAudit starts. Returns a copy with
// `device` cut to 512 code points. Throws AuditError. It does not use the database.
export function validateAuditContext(context: AuditContext): AuditContext {
  const { actorRole, action, reason, orderNo, ip, device } = context;

  if (!(ACTOR_ROLES as readonly unknown[]).includes(actorRole)) {
    throw new AuditError('invalid_actor_role');
  }
  if (typeof action !== 'string' || length(action) < 1 || length(action) > ACTION_MAX) {
    throw new AuditError('invalid_action');
  }
  if (context.reasonRequired === true && !hasContent(reason) && !hasContent(orderNo)) {
    throw new AuditError('reason_required');
  }
  if (typeof reason === 'string' && length(reason) > REASON_MAX) {
    throw new AuditError('reason_too_long');
  }
  if (typeof orderNo === 'string' && length(orderNo) > ORDER_NO_MAX) {
    throw new AuditError('order_no_too_long');
  }
  if (ip === null ? actorRole !== 'system' : !isAuditIp(ip)) {
    throw new AuditError('invalid_ip');
  }

  const copy = { ...context };
  if (typeof device === 'string' && length(device) > DEVICE_MAX) {
    copy.device = Array.from(device).slice(0, DEVICE_MAX).join('');
  }
  return copy;
}
