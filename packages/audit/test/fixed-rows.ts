// The fixed rows of TC-R1-03-52: one audit_event row (the row of the test-case file) and one
// audit_change row. A test support file (not a test): hash.unit.test.ts and hash.test.ts use it.

// The audit_event row of TC-R1-03-52, as in the test-case file.
export const EVENT_ROW: Readonly<Record<string, unknown>> = {
  id: '7007',
  seq: 7,
  prev_hash: '1'.repeat(64),
  linked_at: '2026-12-06T04:46:00.000000Z',
  recorded_at: '2026-12-06T04:45:30.123456Z',
  db_user: 'prb_app',
  actor_id: 'cand-0001',
  actor_role: 'candidate',
  action: 'application.update',
  object_type: 'application',
  object_id: 'A-0001',
  old_value: { b: 1, a: 'রহিম' },
  new_value: null,
  ip: '203.0.113.7',
  device: 'X',
  reason: 'ভুল সংশোধন',
  order_no: null,
  request_id: 'req-0001',
  txid: '1001',
};

// The same row as the database writes it (to_jsonb in time zone UTC): the argument of
// audit_row_hash('audit_event', $1::jsonb) that gave EXPECTED_EVENT.
export const EVENT_DB_JSON = JSON.stringify({
  ...EVENT_ROW,
  id: 7007,
  linked_at: '2026-12-06T04:46:00+00:00',
  recorded_at: '2026-12-06T04:45:30.123456+00:00',
  txid: 1001,
});

// An audit_change row: actor_role null, an IPv6 address, a fraction with a zero at the end.
export const CHANGE_ROW: Readonly<Record<string, unknown>> = {
  id: '7008',
  seq: 8,
  prev_hash: '2'.repeat(64),
  linked_at: '2026-12-06T04:47:00.500000Z',
  recorded_at: '2026-12-06T04:46:59.000001+00:00',
  db_user: 'prb_app',
  actor_id: 'cand-0001',
  actor_role: null,
  ip: '2001:db8::1',
  device: 'Mozilla/5.0',
  reason: 'ভুল সংশোধন',
  order_no: 'PRB/2026/ORD-17',
  request_id: 'req-0002',
  txid: '1002',
  table_name: 'application',
  operation: 'UPDATE',
  row_key: { application_no: 'A-0001' },
  old_row: { application_no: 'A-0001', name: 'Rahim Sk', fee: 100 },
  new_row: { application_no: 'A-0001', name: 'রহিম শেখ', fee: 100 },
};

// The argument of audit_row_hash('audit_change', $1::jsonb) that gave EXPECTED_CHANGE.
export const CHANGE_DB_JSON = JSON.stringify({
  ...CHANGE_ROW,
  id: 7008,
  linked_at: '2026-12-06T04:47:00.5+00:00',
  recorded_at: '2026-12-06T04:46:59.000001+00:00',
  txid: 1002,
});
