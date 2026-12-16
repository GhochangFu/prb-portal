// The new_value of the audit event of a search (R1-25): it has no search text.
import { describe, expect, it } from 'vitest';
import { SEARCH_KINDS } from '../src/helpdesk/search-input.js';
import { searchAuditValue } from '../src/helpdesk/audit-value.js';

// The inputs of TC-R1-25-04 to TC-R1-25-07 (the long ones; a short text can be in any ID).
const INPUTS = [
  '9876543210',
  '98765 43210',
  '+91 98765 43210',
  '+919876543210',
  '09876543210',
  '98765-43210',
  '6000000000',
  'KS26000001',
  'ks26000001',
  'KS2600000001',
  'WBPRB26R0000001',
  'ananya.mondal@example.com',
  'ANANYA.MONDAL@EXAMPLE.COM',
  'ANANYA MONDAL',
  'ananya mondal',
  'রহিম শেখ',
  '2003-08-14',
  '2004-02-29',
  '1998-05-02',
];

const id = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

describe('TC-R1-25-09 searchAuditValue', () => {
  const results: [string, string[], boolean][] = [
    ['no result', [], false],
    ['1 result', [id(1)], false],
    ['20 results and more', Array.from({ length: 20 }, (_, i) => id(i + 1)), true],
  ];

  describe.each([...SEARCH_KINDS])('kind %s', (kind) => {
    it.each(results)('TC-R1-25-09 %s', (_label, ids, more) => {
      const value = searchAuditValue(kind, ids, more);
      expect(Object.keys(value).sort()).toEqual(['candidateIds', 'kind', 'more', 'resultCount']);
      expect(value).toEqual({ kind, resultCount: ids.length, more, candidateIds: ids });
      const text = JSON.stringify(value);
      for (const input of INPUTS) expect(text).not.toContain(input);
      expect(text).not.toContain('@');
    });
  });

  it('TC-R1-25-09 the value has its own list of IDs', () => {
    const ids = [id(1)];
    const value = searchAuditValue('mobile', ids, false);
    ids.push(id(2));
    expect(value.candidateIds).toEqual([id(1)]);
  });
});
