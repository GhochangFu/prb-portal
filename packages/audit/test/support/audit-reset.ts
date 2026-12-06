// A test support file (not a test): the start of each test of the chain check run. With the guard
// off, it empties both audit tables of prb_central, drive_a and drive_b and the table
// audit_chain_check, then writes SEED_ROWS linked rows in each audit table (seedLinkedRows). So
// each test starts from the same absolute numbers. The data change of each audit_change row is
// a change of application with a name and an IP address, so that a test can look for them.
import { CTX1, driveDb, seedLinkedRows, type AuditWorld, type SeedRow } from '@prb/test-world';
import { auditHash, parseAuditLine, type AuditTable } from '../../src/index.js';

export const CENTRAL = 'prb_central';
export const DRIVE_A = driveDb('drive_a');
export const DRIVE_B = driveDb('drive_b');
export const SEED_ROWS = 100;
export const ROW_NAME = 'Rahim Sk';
export const ROW_IP = CTX1.ip;

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const START = Date.parse('2026-01-01T00:00:00Z');

// The hash of the line of a row, as the link job computes it.
export function hashLine(line: string): string {
  return auditHash(parseAuditLine(line));
}

function values(table: AuditTable, seq: number): Record<string, unknown> {
  const actor = {
    actor_id: CTX1.actorId,
    actor_role: CTX1.actorRole,
    ip: ROW_IP,
    device: CTX1.device,
    request_id: CTX1.requestId,
    reason: 'seed',
  };
  if (table === 'audit_event') {
    return {
      ...actor,
      action: CTX1.action,
      object_type: 'application',
      object_id: `A-${String(seq).padStart(4, '0')}`,
      old_value: { payment_state: null },
      new_value: { payment_state: 'paid' },
    };
  }
  return {
    ...actor,
    table_name: 'application',
    operation: 'UPDATE',
    row_key: { id: seq },
    old_row: { id: seq, name: ROW_NAME, payment_state: null },
    new_row: { id: seq, name: ROW_NAME, payment_state: 'paid' },
  };
}

// Linked rows from seq `from` to seq `to`; linked_at goes up with seq (1 s for each seq).
export function seedRows(table: AuditTable, from: number, to: number): SeedRow[] {
  const rows: SeedRow[] = [];
  for (let seq = from; seq <= to; seq += 1) {
    rows.push({
      seq,
      linkedAt: new Date(START + seq * 1000).toISOString(),
      values: values(table, seq),
    });
  }
  return rows;
}

export async function resetAuditTables(world: AuditWorld): Promise<void> {
  for (const database of [CENTRAL, DRIVE_A, DRIVE_B]) {
    await world.guardOff(database, (admin) => admin.query('truncate audit_event, audit_change'));
  }
  await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_chain_check'));
  for (const database of [CENTRAL, DRIVE_A, DRIVE_B]) {
    for (const table of TABLES) {
      await seedLinkedRows(world, database, table, seedRows(table, 1, SEED_ROWS), hashLine);
    }
  }
}
