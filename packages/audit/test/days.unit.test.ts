// The days of the daily copy (design 14.4): a day is an IST calendar day (UTC+05:30, no daylight
// saving time). The copy of a day is kept until the end of the day plus the retention days.
import { describe, expect, it } from 'vitest';
import { endOfIstDay, istDay, objectKeys, retainUntil } from '../src/index.js';

describe('days of the daily copy', () => {
  it('TC-R1-03-69 the day limits are IST', () => {
    expect(istDay(new Date('2026-12-05T18:29:59.999Z'))).toBe('2026-12-05');
    expect(istDay(new Date('2026-12-05T18:30:00Z'))).toBe('2026-12-06');
    expect(istDay(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(endOfIstDay('2026-12-06').toISOString()).toBe('2026-12-06T18:30:00.000Z');
    expect(endOfIstDay('2026-12-31').toISOString()).toBe('2026-12-31T18:30:00.000Z');
    expect(endOfIstDay('2028-02-28').toISOString()).toBe('2028-02-28T18:30:00.000Z');
    expect(retainUntil('2026-12-06', 3650).toISOString()).toBe('2036-12-03T18:30:00.000Z');
    expect(retainUntil('2026-12-06', 1).toISOString()).toBe('2026-12-07T18:30:00.000Z');
    expect(objectKeys('prb_drive_drive_a', 'audit_event', '2026-12-06')).toEqual({
      data: 'audit/prb_drive_drive_a/audit_event/2026/12/06.ndjson',
      manifest: 'audit/prb_drive_drive_a/audit_event/2026/12/06.manifest.json',
    });
    expect(objectKeys('prb_central', 'audit_change', '2027-01-01').data).toBe(
      'audit/prb_central/audit_change/2027/01/01.ndjson',
    );
  });
});
