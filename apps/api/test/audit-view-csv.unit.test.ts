// R1-28: the CSV writer of the audit export: the formula rule (lead decision Q5) before the RFC
// 4180 quotes, the BOM and the header line.
import { describe, expect, it } from 'vitest';
import type { AuditEventDetail } from '@prb/audit';
import {
  CHANGE_CSV_HEADER,
  CSV_BOM,
  EVENT_CSV_HEADER,
  csvCell,
  csvFileStart,
  csvLine,
  eventCsvLine,
} from '../src/audit-view/csv.js';

describe('the CSV writer of the audit export', () => {
  it('TC-R1-28-46: the CSV cells follow RFC 4180', () => {
    const cases: [string | null, string][] = [
      ['abc', 'abc'],
      ['a,b', '"a,b"'],
      ['say "hi"', '"say ""hi"""'],
      ['line1\nline2', '"line1\nline2"'],
      ['a\r\nb', '"a\r\nb"'],
      ['a\rb', '"a\rb"'],
      ['', ''],
      [null, ''],
      [' x ', ' x '],
      ['"', '""""'],
    ];
    for (const [value, expected] of cases) expect(csvCell(value), String(value)).toBe(expected);
    expect(csvLine(['abc', null, 'a,b'])).toBe('abc,,"a,b"\r\n');
  });

  it('TC-R1-28-47: a cell that starts with a formula sign gets a leading quote mark', () => {
    const cases: [string, string][] = [
      ['=1+1', "'=1+1"],
      ['+91 98300 00000', "'+91 98300 00000"],
      ['-5', "'-5"],
      ['@SUM(A1)', "'@SUM(A1)"],
      ['＠cmd', "'＠cmd"],
      ['=HYPERLINK("http://evil.example","x")', `"'=HYPERLINK(""http://evil.example"",""x"")"`],
      ['=a,b', `"'=a,b"`],
      ['=', "'="],
      ['-', "'-"],
      ['a=b', 'a=b'],
      ["'=1", "'=1"],
      [' =1', ' =1'],
      ['１', '１'],
      ['－1', "'－1"],
      ['＝1', "'＝1"],
      ['＋1', "'＋1"],
      ['\tx', "'\tx"],
      ['\rx', `"'\rx"`],
    ];
    for (const [value, expected] of cases)
      expect(csvCell(value), JSON.stringify(value)).toBe(expected);
  });

  it('TC-R1-28-48: a row with JSON values and Bengali text', () => {
    const row: AuditEventDetail = {
      id: '102',
      recordedAt: '2026-12-08T08:00:00.123999Z',
      actorId: 'sa1',
      actorRole: 'super_admin',
      action: 'staff.role_change',
      objectType: 'staff',
      objectId: 'pu1',
      ip: '2001:db8::1',
      device: 'prb-test/1.0',
      reason: 'শেখ রহমান, Sk. Rahaman',
      orderNo: null,
      requestId: 'req-1',
      linked: true,
      seq: '7',
      prevHash: '0'.repeat(64),
      hash: '1'.repeat(64),
      linkedAt: '2026-12-08T08:00:01.000Z',
      dbUser: 'prb_app',
      txid: '1000',
      oldValueText: '{"a": "=1"}',
      newValueText: '"-x"',
    };
    const line = eventCsvLine(row, 'central');
    expect(line).toBe(
      `102,2026-12-08T08:00:00.123Z,central,sa1,super_admin,2001:db8::1,prb-test/1.0,staff.role_change,staff,pu1,"শেখ রহমান, Sk. Rahaman",,req-1,"{""a"": ""=1""}","""-x"""\r\n`,
    );
    expect(Buffer.from(line, 'utf8').includes(Buffer.from('শেখ রহমান, Sk. Rahaman', 'utf8'))).toBe(
      true,
    );
    const start = Buffer.from(csvFileStart(EVENT_CSV_HEADER), 'utf8');
    expect([...start.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(start.subarray(3).toString('utf8')).toBe(
      'id,recorded_at,database,actor_id,actor_role,ip,device,action,object_type,object_id,reason,order_no,request_id,old_value,new_value\r\n',
    );
    expect(CSV_BOM).toBe('﻿');
    expect(CHANGE_CSV_HEADER.join(',')).toBe(
      'id,recorded_at,database,db_user,actor_id,actor_role,ip,device,table_name,operation,row_key,reason,order_no,request_id,old_row,new_row',
    );
  });
});
