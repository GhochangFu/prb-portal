// The components of the duplicate-check pages (R1-26 Tasks 11 and 12), rendered on the server with
// no browser: the filter form and the list table of the queue page.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QueueFilterForm } from '../components/duplicates/QueueFilterForm.js';
import { QueueTable } from '../components/duplicates/QueueTable.js';
import type { DuplicateQueueAnswer } from '../lib/duplicate-view.js';

const ID_1 = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const ID_2 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';

const ITEMS: DuplicateQueueAnswer['items'] = [
  {
    id: ID_1,
    status: 'open',
    detectedAt: '2026-11-01T10:00:00.000Z',
    score: 95,
    accounts: [
      {
        registrationNo: 'R26-000001',
        name: 'ANANYA MONDAL',
        fatherName: 'SUBRATA MONDAL',
        motherName: 'MITA MONDAL',
      },
      {
        registrationNo: 'R26-000002',
        name: 'অনন্যা মণ্ডল',
        fatherName: null,
        motherName: null,
      },
    ],
  },
  {
    id: ID_2,
    status: 'not_duplicate',
    detectedAt: '2026-12-15T18:29:59.000Z',
    score: 81,
    accounts: [
      { registrationNo: 'R26-000003', name: '<b>X</b>', fatherName: null, motherName: null },
      { registrationNo: 'R26-000004', name: 'RAHIM SHEIKH', fatherName: null, motherName: null },
    ],
  },
];

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => (match[1] ?? '').replace(/<[^>]*>/g, ''));
}

describe('the components of the duplicate queue page', () => {
  it('TC-R1-26-56 (table) the list table shows each pair with its link', () => {
    const html = renderToStaticMarkup(<QueueTable items={ITEMS} />);
    expect(texts(html, /<caption[^>]*>(.*?)<\/caption>/g)).toEqual(['Duplicate pairs']);
    expect(texts(html, /<th scope="col"[^>]*>(.*?)<\/th>/g)).toEqual([
      'Detected',
      'Candidate 1',
      'Candidate 2',
      'Score',
      'State',
      'Pair',
    ]);
    expect(html.match(/<tbody[^>]*>.*<\/tbody>/s)?.[0].match(/<tr[\s>]/g)).toHaveLength(2);
    expect(html).toContain('1 Nov 2026, 15:30:00 IST');
    expect(html).toContain('15 Dec 2026, 23:59:59 IST');
    expect(html).toContain(`href="/duplicates/${ID_1}"`);
    expect(html).toContain(`href="/duplicates/${ID_2}"`);
    expect(texts(html, /<a [^>]*>(.*?)<\/a>/g)).toEqual([
      'View the pair of R26-000001 and R26-000002',
      'View the pair of R26-000003 and R26-000004',
    ]);
    expect(html).toContain('R26-000001');
    expect(html).toContain('ANANYA MONDAL');
    expect(html).toContain('95 of 100');
    expect(html).toContain('>Open<');
    expect(html).toContain('>Not the same person<');
    // lang="bn" only on the Bengali name.
    expect(Array.from(html.matchAll(/lang="bn"[^>]*>([^<]*)</g), (m) => m[1])).toEqual([
      'অনন্যা মণ্ডল',
    ]);
    // No value is used as HTML.
    expect(html).not.toContain('<b>X</b>');
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('TC-R1-26-57 (form) the filter form keeps the values and has the drive options', () => {
    const html = renderToStaticMarkup(
      <QueueFilterForm
        page={{ status: 'not_duplicate', drive: 'kpsi26', age: '7' }}
        drives={['kpsi26', 'wbpc26']}
      />,
    );
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/duplicates#results"');
    expect(texts(html, /<h2[^>]*>(.*?)<\/h2>/g)).toEqual(['Filters']);
    expect(texts(html, /<label[^>]*>(.*?)<\/label>/g)).toEqual([
      'State',
      'Drive',
      'Age of the pair',
    ]);
    for (const name of ['status', 'drive', 'age']) {
      expect(html).toContain(`for="${name}"`);
      expect(html).toContain(`<select class="rb-select" id="${name}" name="${name}"`);
    }
    const select = (name: string): string =>
      html.match(new RegExp(`<select[^>]*name="${name}"[^>]*>(.*?)</select>`, 's'))?.[1] ?? '';
    expect(texts(select('status'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Open',
      'Same person (linked)',
      'Not the same person',
    ]);
    expect(texts(select('drive'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'All drives',
      'kpsi26',
      'wbpc26',
    ]);
    expect(texts(select('age'), /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Any age',
      'Older than 7 days',
      'Older than 30 days',
    ]);
    // The selected options keep the values of the page.
    expect(texts(select('status'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Not the same person',
    ]);
    expect(texts(select('drive'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'kpsi26',
    ]);
    expect(texts(select('age'), /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Older than 7 days',
    ]);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Apply filters<\/button>/);
    expect(html).toMatch(/<a[^>]*href="\/duplicates"[^>]*>Clear filters<\/a>/);

    // The default filter: "Open", "All drives", "Any age".
    const plain = renderToStaticMarkup(
      <QueueFilterForm page={{ status: 'open', drive: null, age: null }} drives={[]} />,
    );
    expect(texts(plain, /<option[^>]*selected=""[^>]*>(.*?)<\/option>/g)).toEqual([
      'Open',
      'All drives',
      'Any age',
    ]);
  });
});
